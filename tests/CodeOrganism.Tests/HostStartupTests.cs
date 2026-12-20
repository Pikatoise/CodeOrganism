using System.Diagnostics;

namespace CodeOrganism.Tests;

public class HostStartupTests
{
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task OnlyDesktopLaunchesCanPrintAGeneratedExternalCredential(bool container)
    {
        var start = new ProcessStartInfo("dotnet")
        {
            ArgumentList = { Path.Combine(AppContext.BaseDirectory, "CodeOrganism.Host.dll"), "--allow-external-connector" },
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        if (container) start.Environment["CODEORGANISM_CONTAINER_PORT"] = "4100";
        else start.Environment.Remove("CODEORGANISM_CONTAINER_PORT");
        start.Environment.Remove("CODEORGANISM_PRODUCER_TOKEN");
        using var host = Process.Start(start)!;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        try
        {
            var firstLine = await host.StandardOutput.ReadLineAsync(timeout.Token);
            if (!container)
            {
                Assert.True(firstLine?.StartsWith("External producer credential: ", StringComparison.Ordinal) == true,
                    "Expected a generated credential on the desktop.");
                return;
            }
            Assert.True(firstLine is null, "The host wrote to stdout before rejecting the grant.");
            var diagnostic = await host.StandardError.ReadToEndAsync(timeout.Token);
            await host.WaitForExitAsync(timeout.Token);
            Assert.NotEqual(0, host.ExitCode);
            Assert.True(diagnostic.Contains("CODEORGANISM_PRODUCER_TOKEN") &&
                !diagnostic.Contains("External producer credential"), "Expected a token configuration error without a credential.");
        }
        finally
        {
            if (!host.HasExited) host.Kill(entireProcessTree: true);
            await host.WaitForExitAsync(timeout.Token);
        }
    }
}
