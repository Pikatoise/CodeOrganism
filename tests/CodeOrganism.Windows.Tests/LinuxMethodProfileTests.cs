using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;
using System.Text.Json;

namespace CodeOrganism.Windows.Tests;

public sealed class LinuxMethodProfileTests
{
    [Fact]
    public void ReadsPrefixedAddressesAndDoesNotGuessAmongOverlappingMethods()
    {
        var map = LinuxPerfMap.Parse("""
            0x100 20 int [Fixture] Code::Run()[QuickJitted]
            0x110 10 int [Fixture] Code::Other()
            0x120 10 int [Fixture] Code::Run()[OptimizedTier1]
            fffffffffffffff0 20 int [Fixture] Code::Overflow()
            0x500 10 stub CallStub
            """);
        Assert.Equal("int [Fixture] Code::Run()", map.Resolve(0x10f));
        Assert.Null(map.Resolve(0x110));
        Assert.Equal("int [Fixture] Code::Run()", map.Resolve(0x120));
        Assert.Null(map.Resolve(0x130));
        Assert.Null(map.Resolve(0x503));
    }

    [Fact]
    public void PublishesEstimatedPeriodsAndSeparatesUnresolvedCpu()
    {
        var batch = LinuxMethodProfiler.ToBatch(new(4, 100, 5, 0, [new("Code::Run()", 23)], false));
        Assert.Null(ConnectorMessages.Validate(batch));
        Assert.Contains(batch.Measurements, row => row.Quality == Quality.Estimated && row.Value == 23 && row.Complete);
        Assert.Contains(batch.Loss, loss => loss.Kind == LossKind.UnresolvedAttribution);
        Assert.Contains(batch.Nodes, node => node.Kind == NodeKind.Unresolved && node.Id == "unresolved-cpu");
    }

    [Fact]
    public void ManyLongUnicodeMethodsFitTheDefaultHostIngressBudget()
    {
        var methods = Enumerable.Range(0, 512)
            .Select(i => new LinuxMethodCpu(new string('Ж', 244) + $"::Method{i}()", 1)).ToArray();
        var batch = LinuxMethodProfiler.ToBatch(new(512, 2_000, 0, 0, methods, false));
        Assert.True(JsonSerializer.SerializeToUtf8Bytes(batch, ConnectorMessages.Json).Length < 256 * 1024);
        Assert.Equal(256, batch.Measurements.Single(row => row.NodeId == "other-cpu").Value);
    }
}
