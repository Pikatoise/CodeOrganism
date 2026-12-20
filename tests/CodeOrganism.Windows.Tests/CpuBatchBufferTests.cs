using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;
using System.Reflection;

namespace CodeOrganism.Windows.Tests;

public class CpuBatchBufferTests
{
    [Fact]
    public void FastCpuDeliveryDoesNotCloseTheWindowBeforeEventPipeArrives()
    {
        var buffer = new CpuBatchBuffer(0, collectRuntime: true);
        buffer.Add(new CpuSample(2_850, null, 1));
        var first = buffer.Take(3_000, 200)!;
        buffer.Add(new RuntimeCounterReading(RuntimeCounter.HeapBytes, 2_000, 65_536));
        buffer.Add(new AllocationSample(2_030, null, 100));
        var next = buffer.Take(4_600, 200)!;

        Assert.Equal(first.EndMs, next.StartMs);
        Assert.Equal(65_536, Assert.Single(next.Runtime!.Readings).Value);
        Assert.False(next.Runtime.Incomplete);
        Assert.Equal(100, Assert.Single(next.Measurements, x => x.Metric == Metric.Allocation).Value);
        Assert.False(next.AllocationProfile!.Incomplete);
    }

    [Fact]
    public void EventPipeFailuresStayVisibleWhileTransientLossClearsAndCpuContinues()
    {
        var buffer = new CpuBatchBuffer(0, collectRuntime: true, settlingDelayMs: 0);
        buffer.MarkRuntimeLoss();
        buffer.MarkAllocationLoss();
        var interrupted = buffer.Take(200, 200)!;
        Assert.True(interrupted.Runtime!.Incomplete);
        Assert.True(interrupted.AllocationProfile!.Incomplete);
        var recovered = buffer.Take(400, 200)!;
        Assert.False(recovered.Runtime!.Incomplete);
        Assert.False(recovered.AllocationProfile!.Incomplete);

        for (var time = 600; time <= 1_000; time += 200)
        {
            buffer.Add(new CpuSample(time - 100, null, 1));
            var batch = buffer.Take(time, 200, runtimeUnavailable: true, allocationUnavailable: time >= 800)!;
            Assert.True(batch.Runtime!.Incomplete);
            Assert.Equal(time >= 800, batch.AllocationProfile!.Incomplete);
            Assert.Equal(time >= 800, batch.Loss.Any(x => x.Kind == LossKind.SourceEvents && x.Metric == Metric.Allocation));
            Assert.True(Assert.Single(batch.Measurements).Complete);
        }
    }

    [Fact]
    public void LiveEtwLossIsReportedOncePerIncreaseAndOnlyAffectsCpuCoverage()
    {
        var buffer = new CpuBatchBuffer(0, settlingDelayMs: 0);
        var method = new CpuMethod(1, 2, "Busy", "Fixture", "()");
        for (var window = 0; window < 3; window++)
        {
            var time = window * 200 + 100;
            buffer.Add(new CpuSample(time, method, 1));
            buffer.Add(new CpuStack(time, [method]));
            buffer.Add(new AllocationSample(time, null, 100));
            buffer.ObserveCpuEventsLost(window == 2 ? 8 : 5);
            var batch = buffer.Take(time + 100, 200)!;

            var expected = window switch { 0 => 5, 1 => 0, _ => 3 };
            Assert.Equal(expected, batch.Loss.Where(loss => loss.Kind == LossKind.SourceEvents && loss.Metric == Metric.Cpu)
                .Sum(loss => loss.Count));
            Assert.Equal(expected == 0, batch.Measurements.Single(x => x.Metric == Metric.Cpu).Complete);
            Assert.Equal(expected > 0, batch.StackProfile!.Incomplete);
            Assert.True(batch.Measurements.Single(x => x.Metric == Metric.Allocation).Complete);
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void TruncatedMetadataRemainsVisibleAfterTheFirstAffectedWindow(bool modules)
    {
        var index = new ManagedCodeIndex();
        var method = new CpuMethod(1, 2, "Busy", "Fixture", "()");
        if (modules)
            for (var i = 1; i <= 2_001; i++) index.AddModule(i, "Fixture.dll");
        else
            for (ulong i = 1; i <= 32_769; i++) index.AddMethod(i, 1, method);
        var buffer = new CpuBatchBuffer(0, index, settlingDelayMs: 0);
        for (var time = 100; time < 400; time += 200)
        {
            buffer.Add(new CpuStack(time, [method]));
            var batch = buffer.Take(time + 100, 200)!;
            Assert.Contains(batch.Loss, loss => loss.Kind == LossKind.TopologyLimit);
            Assert.True(batch.StackProfile!.Incomplete);
        }
    }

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
