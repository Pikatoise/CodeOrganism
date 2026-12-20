using CodeOrganism.Protocol;

namespace CodeOrganism.Host;

internal sealed class SnapshotHistory
{
    private const long Budget = 8 * 1024 * 1024;
    private const int MaxSnapshots = 60;
    private readonly LinkedList<MapSnapshot> windows = new();
    private readonly Dictionary<Array, (int Uses, long Bytes)> arrays = new();
    private long bytes;

    internal MapSnapshot? Oldest => windows.First?.Value;

    internal void Clear()
    {
        windows.Clear();
        arrays.Clear();
        bytes = 0;
    }

    internal void Add(MapSnapshot snapshot)
    {
        windows.AddLast(snapshot);
        Track(snapshot, 1);
        while (windows.Count > MaxSnapshots || bytes > Budget && windows.Count > 1)
        {
            Track(windows.First!.Value, -1);
            windows.RemoveFirst();
        }
    }

    internal MapSnapshot? After(string session, long version)
    {
        if (windows.Last is not { } last || last.Value.SessionId != session) return null;
        for (var node = windows.First; node is not null; node = node.Next)
            if (node.Value.Version == version)
                return node.Next?.Value;
        return null;
    }

    private void Track(MapSnapshot snapshot, int change)
    {
        bytes += change * 1024;
        TrackArray(snapshot.Nodes, EstimateNode);
        TrackArray(snapshot.Relationships, relation => 96 + Text(relation.SourceId) + Text(relation.TargetId));
        TrackArray(snapshot.Measurements, reading => 80 + Text(reading.NodeId));
        TrackArray(snapshot.MethodPeaks, reading => 120 + Text(reading.Reading.NodeId));
        TrackArray(snapshot.ModuleLatest, reading => 120 + Text(reading.Reading.NodeId));
        TrackArray(snapshot.Loss, _ => 64);
        if (snapshot.Runtime is { } runtime)
        {
            TrackArray(runtime.Readings, _ => 64);
            if (runtime.Events is { } events) TrackArray(events, _ => 56);
        }
        if (snapshot.StackProfile is { } stacks)
        {
            TrackArray(stacks.FrameIds, id => 32 + Text(id));
            TrackArray(stacks.Stacks, stack => 64 + 4 * stack.Frames.Length);
        }
        if (snapshot.AllocationProfile is { } allocation) TrackArray(allocation.Types, type => 64 + Text(type.TypeName));

        void TrackArray<T>(T[] array, Func<T, long> size)
        {
            if (array.Length == 0) return;
            if (arrays.TryGetValue(array, out var retained))
            {
                if (retained.Uses + change > 0)
                    arrays[array] = (retained.Uses + change, retained.Bytes);
                else
                {
                    arrays.Remove(array);
                    bytes -= retained.Bytes;
                }
                return;
            }
            var estimate = 32 + array.Sum(size);
            arrays.Add(array, (1, estimate));
            bytes += estimate;
        }
    }

    private static long EstimateNode(GraphNode node)
    {
        var size = 144 + Text(node.Id) + Text(node.Label) + Text(node.ParentId) + Text(node.Library)
            + Text(node.TypeName) + Text(node.Signature);
        return node.Identity is { } identity ? size + 128 + Text(identity.Assembly) + Text(identity.AssemblyVersion)
            + Text(identity.Culture) + Text(identity.PublicKeyToken) + Text(identity.TypeName) + Text(identity.Name)
            + Text(identity.Signature) : size;
    }

    private static long Text(string? value) => value is null ? 0 : 24L + 2L * value.Length;
}
