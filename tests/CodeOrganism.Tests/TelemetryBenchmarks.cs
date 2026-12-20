using System.Diagnostics;
using System.Text;
using System.Text.Json;
using CodeOrganism.Host;
using CodeOrganism.Protocol;
using Xunit.Abstractions;

namespace CodeOrganism.Tests;

public sealed class TelemetryBenchmarks(ITestOutputHelper output)
{
    [Fact]
    public void ComparesFullAndDeltaEncodingForStableDenseTopology()
    {
        var nodes = Enumerable.Range(0, 10_120)
            .Select(i => new GraphNode($"method-{i}", NodeKind.Method, $"Method{i}", "module"))
            .Prepend(new("module", NodeKind.Module, "Dense fixture")).ToArray();
        var relationships = nodes.Skip(2).Select((node, i) =>
            new GraphRelationship(nodes[i + 1].Id, node.Id, Evidence.StackAdjacency)).ToArray();
        var readings = nodes.Skip(1).Take(120)
            .Select(node => new Observation(node.Id, Metric.Cpu, 123, Quality.Estimated, true)).ToArray();
        var previous = new MapSnapshot("test", 10, SessionStatus.Live, new("test", "Scale benchmark"),
            [new(Metric.Cpu, "ms", "sample-weighted", Quality.Estimated)], 9_000, 10_000,
            nodes, relationships, readings, [], 0, DateTimeOffset.UnixEpoch, null,
            [.. readings.Select(row => new MethodPeak(row, 9_000, 10_000))], []);
        var current = previous with { Version = 11, StartMs = 10_000, EndMs = 11_000 };
        for (var warmup = 0; warmup < 8; warmup++)
        {
            SnapshotStream.Encode(current, null);
            SnapshotStream.Encode(current, previous);
        }

        var full = Measure(null);
        var delta = Measure(previous);
        Assert.True(delta.Bytes < full.Bytes / 10);
        Assert.True(delta.AllocatedBytes < full.AllocatedBytes);
        output.WriteLine(JsonSerializer.Serialize(new { full, delta }));

        EncodingStats Measure(MapSnapshot? baseline)
        {
            const int rounds = 80;
            var start = Stopwatch.GetTimestamp();
            var initialBytes = GC.GetAllocatedBytesForCurrentThread();
            string encoded = "";
            for (var i = 0; i < rounds; i++) encoded = SnapshotStream.Encode(current, baseline);
            var allocated = GC.GetAllocatedBytesForCurrentThread() - initialBytes;
            return new(Stopwatch.GetElapsedTime(start).TotalMilliseconds / rounds, allocated / rounds,
                Encoding.UTF8.GetByteCount(encoded));
        }
    }

    private sealed record EncodingStats(double ElapsedMs, long AllocatedBytes, int Bytes);
}
