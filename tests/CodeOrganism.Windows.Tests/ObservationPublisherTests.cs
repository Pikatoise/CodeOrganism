using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;

namespace CodeOrganism.Windows.Tests;

public class ObservationPublisherTests
{
    [Theory]
    [InlineData(190)]
    [InlineData(70)]
    public async Task NeverPostsOverBudgetWhenEvenTheSummaryIsTooLarge(int maxBytes)
    {
        var batch = new ConnectorBatch(1, 0, 200, [new("sample", NodeKind.Unresolved, "Native")], [],
            [new("sample", Metric.Cpu, 18, Quality.Estimated, true)], [], new([], true));
        var host = new Host(maxBytes);

        await Publish(host, batch);

        if (maxBytes == 70) Assert.Empty(host.Batches);
        else
        {
            var bytes = Assert.Single(host.Batches);
            Assert.InRange(bytes.Length, 1, maxBytes);
            var sent = JsonSerializer.Deserialize<ConnectorBatch>(bytes, ConnectorMessages.Json)!;
            Assert.Null(ConnectorMessages.Validate(sent));
            Assert.Contains(sent.Loss, x => x.Kind == LossKind.SourceEvents);
            Assert.Empty(sent.Measurements);
        }
    }

    [Fact]
    public async Task TightLimitsKeepMeasuredTotalsAndReportLostAttribution()
    {
        var nodes = Enumerable.Range(1, 100).Select(i => new GraphNode($"n{i}", NodeKind.Unresolved, $"Unknown {i}")).ToArray();
        var original = new ConnectorBatch(1, 0, 200, nodes, [],
            [.. nodes.Select(node => new Observation(node.Id, Metric.Cpu, 1, Quality.Estimated, true))], []);
        var host = new Host(1_024);

        await Publish(host, original, new(2, 200, 400, [], [], [], []));

        Assert.Equal(2, host.Batches.Count);
        Assert.All(host.Batches, bytes => Assert.InRange(bytes.Length, 1, 1_024));
        var sent = JsonSerializer.Deserialize<ConnectorBatch>(host.Batches[0], ConnectorMessages.Json)!;
        Assert.Null(ConnectorMessages.Validate(sent));
        Assert.Equal(100, sent.Measurements.Sum(x => x.Value));
        Assert.All(sent.Measurements, x => Assert.Contains(sent.Nodes, n => n.Id == x.NodeId && n.Kind == NodeKind.Unresolved));
        Assert.Contains(sent.Loss, loss => loss.Kind == LossKind.TopologyLimit);
        Assert.Equal(100, original.Nodes.Length);
        Assert.Equal(100, original.Measurements.Length);
    }

    [Fact]
    public async Task RetryingTheSameSequenceKeepsThePayloadAtTheLimitByteIdentical()
    {
        var batch = new ConnectorBatch(1, 0, 200,
            [new("module", NodeKind.Module, "Workload"),
                new("method", NodeKind.Method, "Busy", "module", Signature: new string('q', 300))],
            [], [new("method", Metric.Cpu, 10, Quality.Estimated, true)], []);
        var original = JsonSerializer.SerializeToUtf8Bytes(batch, ConnectorMessages.Json);
        var host = new Host(original.Length, rejectFirst: true);

        await Publish(host, batch, batch);

        Assert.Equal(2, host.Batches.Count);
        Assert.All(host.Batches, bytes => Assert.Equal(original, bytes));
    }

    [Fact]
    public async Task RetriesLeaveRoomForTheClientToReportAGap()
    {
        var skipped = new ConnectorBatch(1, 0, 200, [], [], [], []);
        var next = new ConnectorBatch(2, 200, 400,
            [new("module", NodeKind.Module, "Workload"),
                new("method", NodeKind.Method, "Busy", "module", Signature: new string('q', 300))],
            [], [new("method", Metric.Cpu, 10, Quality.Estimated, true)], []);
        var maxBytes = JsonSerializer.SerializeToUtf8Bytes(next, ConnectorMessages.Json).Length;
        var host = new Host(maxBytes, rejectFirst: true);

        await Publish(host, skipped, next);

        Assert.Equal(2, host.Batches.Count);
        var bytes = host.Batches[1];
        Assert.InRange(bytes.Length, 1, maxBytes);
        var sent = JsonSerializer.Deserialize<ConnectorBatch>(bytes, ConnectorMessages.Json)!;
        Assert.Equal(next.Measurements, sent.Measurements);
        Assert.Single(sent.Loss, loss => loss.Kind == LossKind.SourceGap);
        Assert.Empty(next.Loss);
    }

    [Fact]
    public async Task EscapedMethodNamesDoNotBreakTheSessionOrDiscardMeasurements()
    {
        var buffer = new CpuBatchBuffer(0);
        var methods = Enumerable.Range(1, 297).Select(id =>
            new CpuMethod(long.MaxValue, long.MaxValue - id, new string('Я', 96), "Workload", "()")).ToArray();
        foreach (var method in methods) buffer.Add(new CpuSample(100, method, 1));
        for (var i = 0; i < 500; i++)
            buffer.Add(new CpuStack(100, [methods[i % methods.Length], methods[i / methods.Length]]));
        var batch = buffer.Take(2_000, 200)!;
        const int maxBytes = 256 * 1024;
        var host = new Host(maxBytes);

        await Publish(host, batch);

        var bytes = Assert.Single(host.Batches);
        Assert.InRange(bytes.Length, 1, maxBytes);
        var sent = JsonSerializer.Deserialize<ConnectorBatch>(bytes, ConnectorMessages.Json)!;
        Assert.Null(ConnectorMessages.Validate(sent));
        Assert.Equal(batch.Measurements, sent.Measurements);
        Assert.All(sent.Measurements, reading => Assert.Contains(sent.Nodes, node => node.Id == reading.NodeId));
        Assert.Contains(sent.Loss, loss => loss.Kind == LossKind.TopologyLimit);
        Assert.True(sent.StackProfile!.Incomplete);
        Assert.Equal(500, sent.StackProfile.DroppedSamples);
    }

    private static async Task Publish(Host host, params ConnectorBatch[] batches)
    {
        using var target = Process.GetCurrentProcess();
        using var client = new ConnectorClient(new Uri("http://127.0.0.1:9001"), "test-token", host);
        await ObservationPublisher.RunAsync(client, target.Id, target.StartTime.ToUniversalTime(), CancellationToken.None,
            async (_, publish, stop) =>
            {
                foreach (var batch in batches) await publish(batch, stop);
                return new(0, 0, 0, false, false);
            });
    }

    private sealed class Host(int maxBytes, bool rejectFirst = false) : HttpMessageHandler
    {
        public List<byte[]> Batches { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken stop)
        {
            if (request.RequestUri!.AbsolutePath.EndsWith("/sessions", StringComparison.Ordinal))
                return new(HttpStatusCode.Created)
                {
                    Content = JsonContent.Create(new RegisteredSession("session", new(maxBytes, 12_000, 36_000, 100, 10_000)),
                        options: ConnectorMessages.Json)
                };
            if (request.RequestUri.AbsolutePath.EndsWith("/batches", StringComparison.Ordinal))
            {
                Batches.Add(await request.Content!.ReadAsByteArrayAsync(stop));
                if (rejectFirst && Batches.Count == 1)
                    return new(HttpStatusCode.TooManyRequests) { Headers = { RetryAfter = new(TimeSpan.FromSeconds(5)) } };
            }
            return new(HttpStatusCode.Accepted);
        }
    }
}
