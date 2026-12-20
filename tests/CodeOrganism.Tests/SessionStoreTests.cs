using CodeOrganism.Host;
using CodeOrganism.Protocol;

namespace CodeOrganism.Tests;

public class SessionStoreTests
{
    private static readonly ConnectorLimits Limits = new(100_000, 5, 3, 100, 1_000);
    private static readonly Registration Source = new("request", 1, new("publisher", "Publisher"),
        [new(Metric.Calls, "count", "entry", Quality.Exact)]);
    private static readonly GraphNode Module = new("module", NodeKind.Module, "Module");
    private static readonly GraphNode Method = new("method", NodeKind.Method, "Method", "module");

    [Fact]
    public void RejectsCompetingSourceAndRetriesRegistrationAndEnd()
    {
        var store = new SessionStore(new TestClock(), Limits);
        var session = store.Register(Source).Value!;
        Assert.Equal(session, store.Register(Source).Value);
        Assert.Equal("registration-conflict", store.Register(Source with { Source = Source.Source with { Label = "Changed" } }).Code);
        Assert.Equal("session-in-use", store.Register(Source with { RequestId = "other" }).Code);
        Assert.Null(store.End(session.SessionId, new(EndReason.Detached)).Code);
        Assert.Null(store.End(session.SessionId, new(EndReason.Detached)).Code);
        Assert.Equal(SessionStatus.Ended, store.Read().Snapshot!.State);
        Assert.NotEqual(session.SessionId, store.Register(Source with { RequestId = "other" }).Value!.SessionId);
    }

    [Fact]
    public void ReplayAndInvalidBatchesDoNotChangeSnapshot()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits);
        var session = store.Register(Source).Value!.SessionId;
        var first = Batch(1, 0, [Module, Method]);
        Assert.Null(store.Publish(session, first).Code);
        var accepted = store.Read().Snapshot;

        Assert.Null(store.Publish(session, Batch(1, 0, [Module, Method])).Code);
        Assert.Equal("sequence-conflict", store.Publish(session, first with { EndMs = 150 }).Code);
        clock.Advance(100);
        Assert.Equal("invalid-reference", store.Publish(session, Batch(2, 100, [Method with { Id = "new", ParentId = "unknown" }])).Code);
        Assert.Equal(accepted, store.Read().Snapshot);
        Assert.Null(store.Publish(session, Batch(2, 100, [])).Code);
    }

    [Fact]
    public async Task SlowReaderGetsOnlyLatestSnapshotAndGapRemainsVisible()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits);
        var session = store.Register(Source).Value!.SessionId;
        var reader = store.Read();
        Assert.Null(store.Publish(session, Batch(1, 0, [Module, Method])).Code);
        clock.Advance(100);
        var skipped = Batch(3, 200, []) with { Loss = [new(LossKind.SourceGap)] };
        Assert.Null(store.Publish(session, skipped).Code);
        await reader.Changed.WaitAsync(TimeSpan.FromSeconds(1));

        var snapshot = store.Read().Snapshot!;
        Assert.Equal(200, snapshot.StartMs);
        Assert.Equal(1, snapshot.Gaps);
        Assert.True(snapshot.Measurements.Single(x => x.NodeId == "method").Complete);
        Assert.Equal(2, snapshot.Nodes.Length);

        clock.Advance(100);
        Assert.Null(store.Publish(session, Batch(4, 300, [])).Code);
        Assert.Equal(1, store.Read().Snapshot!.Gaps);
    }

    [Fact]
    public void KeepsBestCompleteRateAcrossWindowsAndMissedReads()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits);
        var session = store.Register(Source).Value!.SessionId;
        Publish(1, 0, 100, 1_000, false, [Module, Method]);
        Publish(2, 100, 200, 10, true, []);
        Publish(3, 200, 2_200, 40, true, []);
        Publish(4, 2_200, 2_300, 12, true, []);
        Publish(5, 2_300, 2_400, null, false, []);
        var peak = Assert.Single(store.Read().Snapshot!.MethodPeaks);
        Assert.Equal(12, peak.Reading.Value);
        Assert.Equal(2_200, peak.StartMs);
        Assert.Equal(2_300, peak.EndMs);
        Assert.True(peak.Reading.Complete);
        store.End(session, new(EndReason.Detached));
        store.Register(Source with { RequestId = "next" });
        Assert.Empty(store.Read().Snapshot!.MethodPeaks);

        void Publish(long sequence, long start, long end, double? value, bool complete, GraphNode[] nodes)
        {
            var observation = new Observation("method", Metric.Calls, value,
                value is null ? Quality.Unavailable : Quality.Exact, complete);
            Assert.Equal(202, store.Publish(session, new(sequence, start, end, nodes, [], [observation], [])).Status);
            clock.Advance(100);
        }
    }

    [Fact]
    public void RetainsLatestModuleReadingPerMetricAcrossSkippedSnapshots()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits with { MaxNodes = 32 });
        var source = Source with { Capabilities = [.. Source.Capabilities, new(Metric.Cpu, "ms", "sampling", Quality.Estimated)] };
        var session = store.Register(source).Value!.SessionId;
        var modules = Enumerable.Range(0, 10).Select(i => Module with { Id = $"module-{i}" }).ToArray();
        var methods = modules.Select(module => Method with { Id = $"{module.Id}-method", ParentId = module.Id }).ToArray();
        Publish(1, 0, 100, [.. modules, .. methods],
            [.. methods.Select(method => new Observation(method.Id, Metric.Calls, 2, Quality.Exact, true)),
                new(methods[0].Id, Metric.Cpu, 10, Quality.Estimated, true)]);
        var first = store.Read().Snapshot!;
        Publish(2, 100, 300, [], [new(methods[0].Id, Metric.Calls, null, Quality.Unavailable, false)]);
        Publish(3, 300, 600, [], [new(methods[1].Id, Metric.Calls, 0, Quality.Exact, true)]);

        var latest = store.Read().Snapshot!;
        Assert.Equal(first.Version + 2, latest.Version);
        Assert.Equal(11, latest.ModuleLatest.Length);
        Assert.Contains(latest.ModuleLatest, item => item.Reading.NodeId == modules[0].Id &&
            item.Reading.Metric == Metric.Calls && item.Reading.Value == 2 && item.EndMs == 100);
        Assert.Contains(latest.ModuleLatest, item => item.Reading.NodeId == modules[0].Id &&
            item.Reading.Metric == Metric.Cpu && item.Reading.Value == 10 && item.EndMs == 100);
        Assert.Contains(latest.ModuleLatest, item => item.Reading.NodeId == modules[1].Id &&
            item.Reading is { Metric: Metric.Calls, Value: 0, Complete: true } && item.StartMs == 300 && item.EndMs == 600);
        Assert.DoesNotContain(latest.Measurements, item => item.NodeId == modules[0].Id);
        Assert.Equal(first.MethodPeaks, latest.MethodPeaks);
        store.End(session, new(EndReason.Detached));
        store.Register(source with { RequestId = "next" });
        Assert.Empty(store.Read().Snapshot!.ModuleLatest);

        void Publish(long sequence, long start, long end, GraphNode[] nodes, Observation[] readings)
        {
            Assert.Equal(202, store.Publish(session, new(sequence, start, end, nodes, [], readings, [])).Status);
            clock.Advance(100);
        }
    }

    [Fact]
    public void OnlyAZeroCoveringEveryMethodCanReplaceTheLastModuleReading()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits);
        var session = store.Register(Source).Value!.SessionId;
        var zero = new Observation("method", Metric.Calls, 0, Quality.Exact, true);
        var other = zero with { NodeId = "other" };
        var first = Batch(1, 0, [Module, Method, Method with { Id = "other" }]);
        Assert.Equal(202, store.Publish(session, first with { Measurements = [.. first.Measurements, other] }).Status);

        clock.Advance(100);
        Assert.Equal(202, store.Publish(session, Batch(2, 100, []) with { Measurements = [zero] }).Status);
        var partial = store.Read().Snapshot!;
        Assert.Contains(partial.Measurements, row => row.NodeId == "module" &&
            row is { Value: null, Quality: Quality.Unavailable, Complete: false });
        Assert.Equal(new ModuleReading(new("module", Metric.Calls, 2, Quality.Exact, true), 0, 100),
            Assert.Single(partial.ModuleLatest));

        clock.Advance(100);
        Assert.Equal(202, store.Publish(session, Batch(3, 200, []) with { Measurements = [zero, other] }).Status);
        Assert.Equal(new ModuleReading(new("module", Metric.Calls, 0, Quality.Exact, true), 200, 300),
            Assert.Single(store.Read().Snapshot!.ModuleLatest));
    }

    [Fact]
    public void RollsUpCoveredMethodsAndReportsTruncation()
    {
        var store = new SessionStore(new TestClock(), Limits);
        var session = store.Register(Source).Value!.SessionId;
        var other = Method with { Id = "other" };
        var batch = Batch(1, 0, [Module, Method, other, Method with { Id = "third" }, Method with { Id = "discarded" }]);
        batch = batch with { Measurements = [.. batch.Measurements, new("discarded", Metric.Calls, 3, Quality.Exact, true)] };
        Assert.Null(store.Publish(session, batch).Code);

        var snapshot = store.Read().Snapshot!;
        Assert.Equal(5, snapshot.Nodes.Length);
        Assert.Contains(snapshot.Loss, x => x.Kind == LossKind.TopologyLimit);
        Assert.Contains(snapshot.Measurements, x => x.NodeId == "module" && x.Value == 2 && !x.Complete);
        Assert.Contains(snapshot.Measurements, x => x.NodeId == "$unresolved" && x.Value == 3 && !x.Complete);
    }

    [Fact]
    public void EnforcesCadenceAndReleasesAnExpiredSource()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits);
        var session = store.Register(Source).Value!.SessionId;
        Assert.Null(store.Publish(session, Batch(1, 0, [Module, Method])).Code);
        Assert.Equal("ingress-busy", store.Publish(session, Batch(2, 100, [])).Code);
        clock.Advance(1_000);
        Assert.Equal(SessionStatus.Failed, store.Read().Snapshot!.State);
        Assert.NotNull(store.Register(Source with { RequestId = "second" }).Value);
    }

    [Fact]
    public void ResumesARecentCursorAndResynchronizesExpiredOrForeignCursors()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits);
        var session = store.Register(Source).Value!.SessionId;
        for (var sequence = 1; sequence <= 65; sequence++)
        {
            var batch = Batch(sequence, (sequence - 1) * 100, sequence == 1 ? [Module, Method] : []);
            Assert.Equal(202, store.Publish(session, batch).Status);
            clock.Advance(100);
        }

        Assert.Equal(7, store.Read(oldest: true).Snapshot!.Version);
        Assert.Equal(63, store.Read(session, 62).Snapshot!.Version);
        Assert.Equal(66, store.Read(session, 2).Snapshot!.Version);
        Assert.Equal(66, store.Read(session, 66).Snapshot!.Version);
        Assert.Equal(66, store.Read(Guid.NewGuid().ToString("N"), 50).Snapshot!.Version);

        store.End(session, new(EndReason.Detached));
        var next = store.Register(Source with { RequestId = "new-session" }).Value!;
        Assert.Equal(next.SessionId, store.Read(session, 65).Snapshot!.SessionId);
        Assert.Equal(next.SessionId, store.Read(oldest: true).Snapshot!.SessionId);
    }

    [Fact]
    public void CapsHistoryWithChangingTopologyMetadata()
    {
        var clock = new TestClock();
        var store = new SessionStore(clock, Limits with { MaxNodes = 10_000 });
        var session = store.Register(Source).Value!.SessionId;
        for (var sequence = 1; sequence <= 12; sequence++)
        {
            var methods = Enumerable.Range(0, 64).Select(i => Method with
            {
                Id = $"method-{sequence}-{i}", Signature = new string('S', 1_024), TypeName = new string('T', 512)
            });
            var topology = sequence == 1 ? new[] { Module, Method }.Concat(methods).ToArray() : methods.ToArray();
            Assert.Equal(202, store.Publish(session, Batch(sequence, (sequence - 1) * 100, topology)).Status);
            clock.Advance(100);
        }

        Assert.True(store.Read(oldest: true).Snapshot!.Version > 1);
        Assert.Equal(13, store.Read(session, 1).Snapshot!.Version);
        Assert.Equal(770, store.Read().Snapshot!.Nodes.Length);
    }

    private static ConnectorBatch Batch(long sequence, long start, GraphNode[] nodes) =>
        new(sequence, start, start + 100, nodes, [], [new("method", Metric.Calls, 2, Quality.Exact, true)], []);

    private sealed class TestClock : TimeProvider
    {
        private DateTimeOffset now = DateTimeOffset.UnixEpoch;
        public override DateTimeOffset GetUtcNow() => now;
        public void Advance(int milliseconds) => now = now.AddMilliseconds(milliseconds);
    }
}
