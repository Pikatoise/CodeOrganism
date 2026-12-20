using CodeOrganism.Protocol;

namespace CodeOrganism.Connector.DotNet;

internal sealed class WindowStacks
{
    private readonly Dictionary<string, int> indices = new(StringComparer.Ordinal);
    private readonly List<string?> frameIds = [null];
    private readonly Dictionary<string, WeightedStack> stacks = new(StringComparer.Ordinal);
    private int references;
    private int dropped;

    public void Add(string?[] path)
    {
        if (path.Length is < 1 or > ConnectorMessages.MaxStackFrames)
        {
            dropped++;
            return;
        }
        var key = string.Join('|', path);
        if (stacks.TryGetValue(key, out var existing))
        {
            stacks[key] = existing with { Samples = existing.Samples + 1 };
            return;
        }
        if (stacks.Count >= ConnectorMessages.MaxStackPaths || references + path.Length > ConnectorMessages.MaxStackReferences)
        {
            dropped++;
            return;
        }

        var frames = new int[path.Length];
        for (var i = 0; i < path.Length; i++)
        {
            if (path[i] is not { } id) continue;
            if (!indices.TryGetValue(id, out var index))
            {
                index = frameIds.Count;
                frameIds.Add(id);
                indices.Add(id, index);
            }
            frames[i] = index;
        }
        references += frames.Length;
        stacks.Add(key, new(frames, 1));
    }

    public StackProfile Build(bool incomplete) => new([.. frameIds], [.. stacks.Values], dropped, incomplete || dropped > 0);
}
