using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;
using System.Reflection;

namespace CodeOrganism.Windows.Tests;

public class CpuBatchBufferTests
{
    [Fact]
    public void AttributesOnlyExecutingMethodAndDoesNotBridgeUnknownFrames()
    {
        var buffer = new CpuBatchBuffer(10_000);
        var leaf = new CpuMethod(1, 2, "Busy", "Harness", "", "Workload");
        var caller = leaf with { MethodId = 3, Name = "Caller" };
        buffer.Add(new CpuSample(10_030, leaf, 2));
        buffer.Add(new CpuSample(10_040, null, 1));
        buffer.Add(new CpuStack(10_030, [leaf, caller]));
        buffer.Add(new CpuStack(10_040, [leaf, null, caller with { MethodId = 4 }]));

        var first = buffer.Take(12_000, 200)!;

        var edge = Assert.Single(first.Relationships);
        Assert.Equal("method-1-3", edge.SourceId);
        Assert.Equal("method-1-2", edge.TargetId);
        Assert.Equal(Evidence.StackAdjacency, edge.Evidence);
        Assert.Contains(first.Measurements, x => x.Value == 2 && x.NodeId == edge.TargetId);
        Assert.DoesNotContain(first.Measurements, x => x.NodeId == edge.SourceId);
        Assert.Contains(first.Loss, x => x.Kind == LossKind.UnresolvedAttribution);
        Assert.NotNull(first.StackProfile);
        var paths = first.StackProfile.Stacks.Select(stack => stack.Frames.Select(i => first.StackProfile.FrameIds[i]).ToArray()).ToArray();
        Assert.Equal<string?>(["method-1-3", "method-1-2"], paths[0].AsEnumerable());
        Assert.Equal<string?>(["method-1-4", null, "method-1-2"], paths[1].AsEnumerable());

        buffer.Add(new CpuSample(10_040, leaf, 1));
        buffer.Add(new CpuSample(10_420, leaf, 1));
        var second = buffer.Take(12_300, 200)!;
        Assert.Equal(first.EndMs, second.StartMs);
        Assert.Contains(second.Loss, x => x.Kind == LossKind.SourceEvents && x.Count == 1);
        Assert.False(Assert.Single(second.Measurements).Complete);
    }

    [Fact]
    public void StackStoreCombinesIdenticalPathsAndBoundsDiverseSamples()
    {
        var store = new WindowStacks();
        for (var i = 0; i < ConnectorMessages.MaxStackPaths + 5; i++)
            store.Add(["root", $"method-{i}", null]);
        store.Add(["root", "method-0", null]);
        var result = store.Build(false);
        Assert.Equal(ConnectorMessages.MaxStackPaths, result.Stacks.Length);
        Assert.Equal(5, result.DroppedSamples);
        Assert.True(result.Incomplete);
        Assert.Equal(2, result.Stacks[0].Samples);
        Assert.Equal<string?>(["root", "method-0", null], result.Stacks[0].Frames.Select(i => result.FrameIds[i]));
    }

    [Fact]
    public void FileMetadataKeepsMethodIdentityAcrossRuntimeHandlesAndSeparatesOverloads()
    {
        var type = typeof(CpuBatchBufferTests);
        var methods = type.GetMethods(BindingFlags.Static | BindingFlags.NonPublic)
            .Where(method => method.Name == nameof(IdentityFixture)).ToArray();
        Assert.Equal(2, methods.Length);
        var first = new ManagedCodeIndex();
        var second = new ManagedCodeIndex();
        first.AddModule(1, type.Assembly.Location);
        second.AddModule(500, type.Assembly.Location);

        CpuMethod Describe(MethodInfo method, long module, long handle) =>
            new(module, handle, method.Name, type.FullName!, method.ToString()!, MetadataToken: method.MetadataToken);
        var baseline = first.Identity(Describe(methods[0], 1, 10));
        var current = second.Identity(Describe(methods[0], 500, 123));
        var other = second.Identity(Describe(methods[1], 500, 124));
        Assert.NotNull(baseline);
        Assert.NotNull(other);
        Assert.Equal(baseline, current);
        Assert.Equal(type.Module.ModuleVersionId, current!.ModuleVersionId);
        Assert.NotEqual(current.MetadataToken, other.MetadataToken);
        Assert.Equal(1, new[] { current, other }.Sum(identity => identity.GenericArity));
    }

    private static int IdentityFixture(int value) => value;
    private static T IdentityFixture<T>(T value) => value;

    [Fact]
    public void ModuleUnloadRemovesStaleAddressesBeforeTheyAreReused()
    {
        var index = new ManagedCodeIndex();
        var before = new CpuMethod(1, 2, "Before", "Test", "()");
        index.AddMethod(100, 10, before);
        index.RemoveModule(1);
        Assert.Null(index.Resolve(105));
        var after = before with { ModuleId = 3, MethodId = 4, Name = "After" };
        index.AddMethod(100, 10, after);
        index.RemoveMethod(100, before.MethodId);
        Assert.Equal(after, index.Resolve(105));
    }
}
