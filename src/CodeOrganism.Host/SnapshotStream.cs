using System.Text.Json;
using System.Text.Json.Serialization;
using System.Globalization;
using CodeOrganism.Protocol;

namespace CodeOrganism.Host;

public sealed record MethodPeak(Observation Reading, long StartMs, long EndMs);
public sealed record ModuleReading(Observation Reading, long StartMs, long EndMs);

public sealed record MapSnapshot(
    string SessionId, long Version, SessionStatus State, ConnectorSource Source, MetricCapability[] Capabilities,
    long? StartMs, long? EndMs, GraphNode[] Nodes, GraphRelationship[] Relationships, Observation[] Measurements,
    MeasurementLoss[] Loss, long Gaps, DateTimeOffset LastUpdate, string? EndReason, MethodPeak[] MethodPeaks,
    ModuleReading[] ModuleLatest,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] RuntimeWindow? Runtime = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] StackProfile? StackProfile = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] AllocationProfile? AllocationProfile = null);

public static class SnapshotStream
{
    private sealed record WindowDelta(long BaseVersion, MapSnapshot Window, GraphNode[] NodeUpdates,
        GraphRelationship[] RelationshipAdditions, bool ReuseMethodPeaks, bool ReuseModuleLatest);

    public static Observation[] WithRollups(IEnumerable<GraphNode> nodes, List<Observation> observations, List<MeasurementLoss> loss)
    {
        var nodeIndex = nodes.ToDictionary(x => x.Id, StringComparer.Ordinal);
        var expected = nodeIndex.Values.Where(x => x.ParentId is not null)
            .ToLookup(x => x.ParentId!, StringComparer.Ordinal);
        var results = new List<Observation>(observations);
        foreach (var group in observations
            .Where(x => nodeIndex[x.NodeId].ParentId is not null)
            .GroupBy(x => (Parent: nodeIndex[x.NodeId].ParentId!, x.Metric)))
        {
            var complete = group.Count() == expected[group.Key.Parent].Count() &&
                !loss.Any(x => x.Kind is LossKind.TopologyLimit or LossKind.SourceEvents or LossKind.UnresolvedAttribution &&
                    (x.Metric is null || x.Metric == group.Key.Metric));
            results.Add(Aggregate(group.Key.Parent, group.Key.Metric, group, complete));
        }

        return [.. results];
    }

    public static Observation Aggregate(string id, Metric metric, IEnumerable<Observation> observations, bool complete)
    {
        var total = 0.0;
        var available = false;
        var quality = Quality.Exact;
        foreach (var observation in observations)
        {
            if (observation.Value is { } value)
            {
                available = true;
                total += value;
            }

            complete &= observation.Complete;
            if (observation.Quality == Quality.Estimated)
                quality = Quality.Estimated;
        }

        if (!available || (!complete && total == 0) || !double.IsFinite(total) ||
            (metric == Metric.Calls && total > 9_007_199_254_740_991))
            return new(id, metric, null, Quality.Unavailable, false);

        return new(id, metric, total, quality, complete);
    }

    public static async Task WriteAsync(HttpContext context, SessionStore store, CancellationToken shutdown = default)
    {
        var response = context.Response;
        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted, shutdown);
        var stop = lifetime.Token;
        response.ContentType = "text/event-stream";
        response.Headers.CacheControl = "no-store";
        var useDelta = context.Request.Query["format"] == "delta";
        var (session, version) = useDelta ? ParseCursor(context.Request.Headers["Last-Event-ID"].ToString()) : (null, 0L);
        var backfill = useDelta && session is null && context.Request.Query["history"] == "1";
        MapSnapshot? previous = null;

        try
        {
            await response.WriteAsync(": connected\n\n", stop);
            while (!stop.IsCancellationRequested)
            {
                var read = useDelta ? store.Read(session, version, backfill) : store.Read();
                if (read.Snapshot is { } snapshot &&
                    (session != snapshot.SessionId || version != snapshot.Version))
                {
                    var baseline = useDelta && previous?.SessionId == snapshot.SessionId ? previous : null;
                    var kind = baseline is null ? "snapshot" : "window";
                    var json = Encode(snapshot, baseline);
                    var id = useDelta ? $"id: {snapshot.SessionId}:{snapshot.Version.ToString(CultureInfo.InvariantCulture)}\n" : "";
                    await response.WriteAsync($"{id}event: {kind}\ndata: {json}\n\n", stop);
                    await response.Body.FlushAsync(stop);
                    previous = snapshot;
                    session = snapshot.SessionId;
                    version = snapshot.Version;
                    backfill = false;
                    if (useDelta) continue;
                }

                try
                {
                    await read.Changed.WaitAsync(TimeSpan.FromSeconds(2), stop);
                }
                catch (TimeoutException)
                {
                    await response.WriteAsync(": heartbeat\n\n", stop);
                    await response.Body.FlushAsync(stop);
                }
            }
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested)
        {
            // The browser disconnected or the host is shutting down.
        }
    }

    internal static string Encode(MapSnapshot snapshot, MapSnapshot? baseline) => baseline is null
        ? JsonSerializer.Serialize(snapshot, ConnectorMessages.Json)
        : JsonSerializer.Serialize(CreateDelta(baseline, snapshot), ConnectorMessages.Json);

    private static (string? Session, long Version) ParseCursor(string value)
    {
        if (value.Length is > 33 and <= 52 && value[32] == ':' &&
            Guid.TryParseExact(value.AsSpan(0, 32), "N", out _) &&
            long.TryParse(value.AsSpan(33), NumberStyles.None, CultureInfo.InvariantCulture, out var version) && version > 0)
            return (value[..32], version);
        return (null, 0);
    }

    private static WindowDelta CreateDelta(MapSnapshot previous, MapSnapshot current)
    {
        GraphNode[] updates = ReferenceEquals(previous.Nodes, current.Nodes) ? [] : ChangedNodes(previous.Nodes, current.Nodes);
        GraphRelationship[] additions = ReferenceEquals(previous.Relationships, current.Relationships) ? [] :
            [.. current.Relationships.Except(previous.Relationships)];
        var reusePeaks = ReferenceEquals(previous.MethodPeaks, current.MethodPeaks);
        var reuseModules = ReferenceEquals(previous.ModuleLatest, current.ModuleLatest);
        var window = current with
        {
            Nodes = [],
            Relationships = [],
            MethodPeaks = reusePeaks ? [] : current.MethodPeaks,
            ModuleLatest = reuseModules ? [] : current.ModuleLatest
        };
        return new(previous.Version, window, updates, additions, reusePeaks, reuseModules);
    }

    private static GraphNode[] ChangedNodes(GraphNode[] previous, GraphNode[] current)
    {
        var index = previous.ToDictionary(node => node.Id, StringComparer.Ordinal);
        return [.. current.Where(node => node != index.GetValueOrDefault(node.Id))];
    }
}
