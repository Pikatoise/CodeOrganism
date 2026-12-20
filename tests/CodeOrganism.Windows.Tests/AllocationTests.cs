using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text.Json;
using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;
using CodeOrganism.Workload;
using Xunit.Abstractions;

namespace CodeOrganism.Windows.Tests;

[Collection("Windows capture")]
public class AllocationTests(ITestOutputHelper output)
{
    [Fact]
    public void UsesWeightedBytesOnceAndPreservesUnresolvedAndAbsentData()
    {
        var index = new ManagedCodeIndex();
        index.AddModule(1, @"C:\fixtures\Workload.dll");
        index.AddMethod(100, 10, new(1, 2, "Allocate", "Fixture", "()"));
        var buffer = new CpuBatchBuffer(10_000, index, collectRuntime: true);
        buffer.Add(new AllocationSample(10_030, 105, 131_072, "Fixture.Order"));
        buffer.Add(new AllocationSample(10_040, 200, 40_000));
        buffer.Add(new AllocationSample(10_050, null, 12_000));
        buffer.Add(new CpuSample(10_075, index.Resolve(105), 3));

        var first = buffer.Take(12_000, 200)!;
        var method = first.Nodes.Single(x => x.Kind == NodeKind.Method);
        Assert.Contains(first.Measurements, x => x.NodeId == method.Id && x.Metric == Metric.Allocation &&
            x.Value == 131_072 && x.Quality == Quality.Estimated && x.Complete);
        Assert.Contains(first.Measurements, x => x.NodeId == method.Id && x.Metric == Metric.Cpu && x.Value == 3);
        var unresolved = first.Nodes.Single(x => x.Kind == NodeKind.Unresolved);
        Assert.Equal(52_000, first.Measurements.Single(x => x.NodeId == unresolved.Id).Value);
        Assert.Contains(first.Loss, x => x.Kind == LossKind.UnresolvedAttribution && x.Metric == Metric.Allocation);
        Assert.NotNull(first.AllocationProfile);
        Assert.Equal(new AllocationTypeReading("Fixture.Order", 131_072), Assert.Single(first.AllocationProfile.Types));
        Assert.Equal(52_000, first.AllocationProfile.UnresolvedBytes);

        buffer.MarkAllocationLoss();
        var second = buffer.Take(12_300, 200)!;
        Assert.DoesNotContain(second.Measurements, x => x.Metric == Metric.Allocation);
        Assert.Contains(second.Loss, x => x.Kind == LossKind.SourceEvents && x.Metric == Metric.Allocation);
    }

    [ElevatedWindowsFact]
    public async Task FindsBothAllocationHotspotsAndMatchesReferenceDirection()
    {
        using var fixture = StartFixture();
        using var drain = new CancellationTokenSource();
        var references = new ConcurrentQueue<AllocationPhase>();
        var sink = ReadReferencesAsync();
        try
        {
            using var readiness = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            while (references.Count < 6)
                await Task.Delay(50, readiness.Token);

            using var duration = new CancellationTokenSource(TimeSpan.FromSeconds(9));
            var batches = new List<ConnectorBatch>();
            var result = await ObservationPublisher.CollectBatchesAsync(fixture.Id,
                fixture.StartTime.ToUniversalTime(), 200, (batch, _) =>
                {
                    batches.Add(batch);
                    return Task.CompletedTask;
                }, duration.Token, includeAllocations: true);

            Assert.True(result.Samples > 0);
            foreach (var method in new[] { "AllocateOrders", "AllocateInvoices" })
            {
                var reference = references.Where(x => x.Method == method).ToArray();
                Assert.True(reference.Where(x => x.Heavy).Average(x => x.Bytes) >
                    reference.Where(x => !x.Heavy).Average(x => x.Bytes) * 20);
            }

            var windows = batches.Select(batch =>
            {
                double Sum(string name)
                {
                    var ids = batch.Nodes.Where(x => x.Label == name).Select(x => x.Id).ToHashSet();
                    return batch.Measurements.Where(x => x.Metric == Metric.Allocation && ids.Contains(x.NodeId))
                        .Sum(x => x.Value ?? 0);
                }
                return (Orders: Sum("AllocateOrders"), Invoices: Sum("AllocateInvoices"));
            }).ToArray();
            var diag = string.Join(", ", windows.Select(x => $"{x.Orders:F0}/{x.Invoices:F0}"));
            Assert.True(windows.Count(x => x.Orders > 1_000_000 && x.Orders > 2 * x.Invoices) >= 2, diag);
            Assert.True(windows.Count(x => x.Invoices > 1_000_000 && x.Invoices > 2 * x.Orders) >= 2, diag);
            Assert.All(batches.SelectMany(x => x.Measurements).Where(x => x.Metric == Metric.Allocation),
                row => Assert.Equal(Quality.Estimated, row.Quality));
            var counters = batches.SelectMany(x => x.Runtime?.Readings ?? []).ToArray();
            Assert.Contains(counters, x => x.Counter == RuntimeCounter.HeapBytes && x.Value > 0 && x.IntervalMs is null);
            Assert.Contains(counters, x => x.Counter == RuntimeCounter.GcPauseMs && x.IntervalMs > 0);
            Assert.Contains(counters, x => x.Counter == RuntimeCounter.ThreadPoolThreads && x.IntervalMs is null);
            Assert.Contains(batches.SelectMany(x => x.AllocationProfile?.Types ?? []),
                x => x.TypeName == "System.Byte[]" && x.Bytes > 0);
        }
        finally
        {
            drain.Cancel();
            if (!fixture.HasExited) fixture.Kill();
            await fixture.WaitForExitAsync();
            try { await sink; }
            catch (OperationCanceledException) when (drain.IsCancellationRequested) { }
        }

        async Task ReadReferencesAsync()
        {
            while (await fixture.StandardOutput.ReadLineAsync(drain.Token) is { } line)
            {
                if (line.Contains("\"method\"", StringComparison.Ordinal))
                    references.Enqueue(JsonSerializer.Deserialize<AllocationPhase>(line, JsonSerializerOptions.Web)!);
            }
        }
    }

    [ElevatedWindowsFact]
    public async Task TargetExitClosesTheConcurrentAllocationSession()
    {
        using var fixture = StartFixture();
        using var duration = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        Task? drain = null;
        try
        {
            Assert.NotNull(await fixture.StandardOutput.ReadLineAsync(duration.Token));
            drain = fixture.StandardOutput.ReadToEndAsync();
            var result = await ObservationPublisher.CollectBatchesAsync(fixture.Id,
                fixture.StartTime.ToUniversalTime(), 200, (batch, _) =>
                {
                    if (!fixture.HasExited && batch.Measurements.Any(row => row.Metric == Metric.Allocation))
                        fixture.Kill();
                    return Task.CompletedTask;
                }, duration.Token, includeAllocations: true);

            Assert.True(result.TargetExited);
        }
        finally
        {
            if (!fixture.HasExited) fixture.Kill();
            await fixture.WaitForExitAsync();
            if (drain is not null) await drain;
        }
    }

    [AllocationBenchmarkFact]
    public async Task MeasuresAllocationAndRuntimeCounterCostSeparately()
    {
        const int rounds = 7;
        const int arrays = 80_000;
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(50));
        using var plain = StartFixture("--allocation-benchmark");
        using var allocations = StartFixture("--allocation-benchmark");
        using var runtime = StartFixture("--allocation-benchmark");
        Process[] fixtures = [plain, allocations, runtime];
        long typedBytes = 0;
        var lost = 0;
        var polls = 0;
        var eventCount = 0;
        var firstPoll = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var secondPoll = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task[] collectors = [];
        try
        {
            foreach (var fixture in fixtures)
                Assert.Contains("\"ready\":true", await fixture.StandardOutput.ReadLineAsync(stop.Token));
            collectors = [AllocationCollector.CaptureAsync(allocations.Id, sample =>
            {
                if (sample.TypeName == "System.Byte[]") Interlocked.Add(ref typedBytes, sample.Bytes);
            }, () => Interlocked.Increment(ref lost), stop.Token), RuntimeCounters.CaptureAsync(runtime.Id, reading =>
            {
                if (reading.Counter != RuntimeCounter.HeapBytes) return;
                if (Interlocked.Increment(ref polls) >= 2) secondPoll.TrySetResult();
                firstPoll.TrySetResult();
            }, () => Interlocked.Increment(ref lost), stop.Token, _ => Interlocked.Increment(ref eventCount))];
            await firstPoll.Task.WaitAsync(stop.Token);
            foreach (var fixture in fixtures)
                for (var warmup = 0; warmup < 3; warmup++) await Run(fixture);

            var durations = new[] { new double[rounds], new double[rounds], new double[rounds] };
            var measuredBytes = 0L;
            for (var round = 0; round < rounds; round++)
                for (var offset = 0; offset < fixtures.Length; offset++)
                {
                    var fixture = (round + offset) % fixtures.Length;
                    var phase = await Run(fixtures[fixture]);
                    Assert.InRange(phase.Bytes, 8_192L * arrays, 8_256L * arrays);
                    measuredBytes = phase.Bytes;
                    durations[fixture][round] = phase.DurationMs;
                }

            Assert.True(Interlocked.Read(ref typedBytes) > 0);
            await secondPoll.Task.WaitAsync(stop.Token);
            Assert.True(Volatile.Read(ref eventCount) > 0);
            output.WriteLine(JsonSerializer.Serialize(new
            {
                arrays, bytesPerTrial = measuredBytes, previousMs = durations[0], allocationsMs = durations[1],
                runtimeMs = durations[2], observedTypedBytes = Interlocked.Read(ref typedBytes),
                runtimePolls = Volatile.Read(ref polls), runtimeEvents = Volatile.Read(ref eventCount),
                lossSignals = Volatile.Read(ref lost)
            }));
        }
        finally
        {
            await stop.CancelAsync();
            try { await Task.WhenAll(collectors); }
            finally
            {
                foreach (var fixture in fixtures)
                {
                    if (!fixture.HasExited) fixture.Kill();
                    await fixture.WaitForExitAsync();
                }
            }
        }

        async Task<AllocationPhase> Run(Process fixture)
        {
            await fixture.StandardInput.WriteLineAsync(arrays.ToString());
            var line = await fixture.StandardOutput.ReadLineAsync(stop.Token);
            return JsonSerializer.Deserialize<AllocationPhase>(line!, JsonSerializerOptions.Web)!;
        }
    }

    [AllocationRotationFact]
    public async Task RotatesLiveEventPipeCollectionAndMarksTheBoundary()
    {
        using var fixture = StartFixture();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(85));
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(timeout.Token);
        Task<string>? drain = null;
        Task? capture = null;
        long firstTick = 0, lastTick = 0;
        long lastBeforeRotation = 0;
        int lossSignals = 0;
        var resumed = new TaskCompletionSource<(long Previous, long Next)>(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            Assert.NotNull(await fixture.StandardOutput.ReadLineAsync(timeout.Token));
            drain = fixture.StandardOutput.ReadToEndAsync();
            capture = AllocationCollector.CaptureAsync(fixture.Id, sample =>
            {
                Interlocked.CompareExchange(ref firstTick, sample.TimestampMs, 0);
                Interlocked.Exchange(ref lastTick, sample.TimestampMs);
                var previous = Interlocked.Read(ref lastBeforeRotation);
                if (previous > 0 && sample.TimestampMs > previous)
                    resumed.TrySetResult((previous, sample.TimestampMs));
            }, () =>
            {
                // Discard any early loss signals. The production parser rotates after one minute.
                if (Interlocked.Read(ref lastTick) - Interlocked.Read(ref firstTick) < 55_000) return;
                Interlocked.Increment(ref lossSignals);
                Interlocked.CompareExchange(ref lastBeforeRotation, Interlocked.Read(ref lastTick), 0);
            }, stop.Token);
            var gap = await resumed.Task.WaitAsync(timeout.Token);
            var cancelStarted = Stopwatch.GetTimestamp();
            await stop.CancelAsync();
            await capture.WaitAsync(TimeSpan.FromSeconds(5));
            Assert.False(fixture.HasExited);
            output.WriteLine(JsonSerializer.Serialize(new
            {
                lossSignals, allocationTickGapMs = gap.Next - gap.Previous,
                elapsedToRotationMs = gap.Previous - Interlocked.Read(ref firstTick),
                shutdownMs = Stopwatch.GetElapsedTime(cancelStarted).TotalMilliseconds
            }));
        }
        finally
        {
            await stop.CancelAsync();
            if (!fixture.HasExited) fixture.Kill();
            await fixture.WaitForExitAsync();
            if (drain is not null) await drain;
            if (capture is not null) await capture;
        }
    }

    [ElevatedWindowsFact("CODEORGANISM_BENCH_MODES")]
    public async Task BenchmarksCpuOnlyAndCombinedCollectionOnTheSameWorkload()
    {
        const int trials = 7;
        const int arrays = 80_000;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(55));
        using var plain = StartFixture("--allocation-benchmark", steadyTiming: true);
        using var profiled = StartFixture("--allocation-benchmark", steadyTiming: true);
        try
        {
            foreach (var target in new[] { plain, profiled })
            {
                Assert.Contains("\"ready\":true", await target.StandardOutput.ReadLineAsync(timeout.Token));
                for (var i = 0; i < 3; i++) await Run(target);
            }
            foreach (var combined in new[] { false, true })
            {
                using var stop = CancellationTokenSource.CreateLinkedTokenSource(timeout.Token);
                var samplesReceived = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                var capture = ObservationPublisher.CollectBatchesAsync(profiled.Id, profiled.StartTime.ToUniversalTime(),
                    200, (batch, _) =>
                    {
                        if (batch.Measurements.Any(row => row.Metric == Metric.Cpu && row.Value > 0) &&
                            (!combined || batch.AllocationProfile?.Types.Any(row => row.TypeName == "System.Byte[]") == true))
                            samplesReceived.TrySetResult();
                        return Task.CompletedTask;
                    }, stop.Token, includeAllocations: combined);
                try
                {
                    while (!samplesReceived.Task.IsCompleted)
                    {
                        if (capture.IsCompleted) throw new InvalidOperationException("The live collector stopped before publishing.");
                        await Run(profiled);
                        await Run(plain);
                        await Task.WhenAny(samplesReceived.Task, Task.Delay(200, timeout.Token));
                    }
                    var unobserved = new double[trials];
                    var observed = new double[trials];
                    for (var index = 0; index < trials; index++)
                    {
                        if (index % 2 == 0) unobserved[index] = await Run(plain);
                        observed[index] = await Run(profiled);
                        if (index % 2 != 0) unobserved[index] = await Run(plain);
                    }
                    output.WriteLine(JsonSerializer.Serialize(new { combined, arrays, unobserved, observed }));
                }
                finally
                {
                    await stop.CancelAsync();
                    await capture;
                }
                Assert.False(profiled.HasExited);
            }
        }
        finally
        {
            foreach (var target in new[] { plain, profiled })
            {
                if (!target.HasExited) target.Kill();
                await target.WaitForExitAsync();
            }
        }

        async Task<double> Run(Process target)
        {
            await target.StandardInput.WriteLineAsync(arrays.ToString());
            var phase = JsonSerializer.Deserialize<AllocationPhase>(
                (await target.StandardOutput.ReadLineAsync(timeout.Token))!, JsonSerializerOptions.Web)!;
            Assert.InRange(phase.Bytes, 8_192L * arrays, 8_256L * arrays);
            return phase.DurationMs;
        }
    }

    private static Process StartFixture(string mode = "--allocations", bool steadyTiming = false)
    {
        var start = new ProcessStartInfo(Environment.GetEnvironmentVariable("DOTNET_HOST_PATH") ?? "dotnet")
        {
            CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true,
            RedirectStandardInput = mode == "--allocation-benchmark"
        };
        if (steadyTiming) start.Environment["DOTNET_TieredCompilation"] = "0";
        var runtime = Path.Combine(AppContext.BaseDirectory, "CodeOrganism.Windows.Tests.runtimeconfig.json");
        foreach (var arg in new[] { "exec", "--runtimeconfig", runtime, typeof(AllocationScenario).Assembly.Location, mode })
            start.ArgumentList.Add(arg);
        return Process.Start(start)!;
    }
}

public sealed class AllocationBenchmarkFactAttribute : FactAttribute
{
    public AllocationBenchmarkFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_ALLOCATIONS") != "1")
            Skip = "Set CODEORGANISM_BENCH_ALLOCATIONS=1 to run the allocation benchmark.";
    }
}

public sealed class AllocationRotationFactAttribute : FactAttribute
{
    public AllocationRotationFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_ROTATION") != "1")
            Skip = "Set CODEORGANISM_BENCH_ROTATION=1 to verify the production one-minute rotation.";
    }
}
