using System.Diagnostics;
using System.Text.Json;
using System.Threading.Channels;
using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;
using CodeOrganism.Workload;
using Xunit.Abstractions;

namespace CodeOrganism.Windows.Tests;

[Collection("Windows capture")]
public sealed class RuntimeWaitTests(ITestOutputHelper output)
{
    [Fact]
    public void SchedulerCountsOnlyPairedBoundariesAndSeparatesReusedThreadIds()
    {
        var intervals = new SchedulerIntervals();
        intervals.SwitchIn(7, 1);
        intervals.SwitchOut(7, 2, SchedulerState.Waiting);
        intervals.Ready(7, 11);
        intervals.SwitchIn(7, 12);
        intervals.SwitchOut(7, 13, SchedulerState.Ready);
        intervals.SwitchIn(7, 15);
        intervals.Forget(7);
        intervals.SwitchOut(7, 20, SchedulerState.Other);
        intervals.SwitchIn(7, 23);
        intervals.SwitchOut(8, 24, SchedulerState.Waiting);
        var report = intervals.Report(1, false);
        Assert.True(report.Incomplete);
        Assert.Equal(1, report.OpenIntervals);
        Assert.Equal([new(1, 2, 9, 3, 0), new(2, 1, 0, 0, 3)], report.Threads);

        var methods = new SchedulerIntervals(includeMethods: true);
        methods.SwitchOut(7, 1, SchedulerState.Ready, "Fixture.Run()");
        methods.SwitchIn(7, 3);
        methods.SwitchOut(7, 4, SchedulerState.Waiting);
        methods.SwitchIn(7, 8);
        var attributed = methods.Report(0, false);
        Assert.Equal(new SchedulerMethod("Fixture.Run()", 1, 0, 2, 0), Assert.Single(attributed.SwitchOutMethods!));
        Assert.Equal(1, attributed.UnattributedIntervals);
    }

    [ElevatedWindowsFact]
    public async Task ObservesWindowsSchedulerWaitsWithoutExportingOsThreadIds()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        using var captureStop = new CancellationTokenSource(TimeSpan.FromSeconds(6));
        using var target = StartFixture();
        try
        {
            Assert.Contains("\"ready\":true", await target.StandardOutput.ReadLineAsync(timeout.Token));
            var capture = Task.Run(() => SchedulerCollector.Capture(target.Id, target.StartTime.ToUniversalTime(),
                captureStop.Token, includeMethods: true));
            await Task.Delay(1_500, timeout.Token);
            await target.StandardInput.WriteLineAsync("contend");
            Assert.Contains("\"completed\":\"contend\"", await target.StandardOutput.ReadLineAsync(timeout.Token));
            var report = await capture.WaitAsync(timeout.Token);
            Assert.False(report.TargetExited);
            Assert.True(report.Threads.Count(thread => thread.WaitingMs >= 350) >= 4,
                JsonSerializer.Serialize(report));
            Assert.Equal(report.Threads.Sum(thread => thread.Intervals),
                report.UnattributedIntervals.GetValueOrDefault() + report.SwitchOutMethods!.Sum(method => method.Intervals));
            Assert.False(target.HasExited);
            output.WriteLine(JsonSerializer.Serialize(report));
        }
        finally
        {
            if (!target.HasExited) target.Kill();
            await target.WaitForExitAsync();
        }
    }

    [Fact]
    public async Task EventPipeSeparatesAnAsyncDelayFromMonitorContention()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var stop = timeout.Token;
        using var target = StartFixture();
        try
        {
            Assert.Contains("\"ready\":true", await target.StandardOutput.ReadLineAsync(stop));
            var reports = Channel.CreateUnbounded<RuntimeCounterReading>();
            var events = Channel.CreateUnbounded<RuntimeEvent>();
            var lost = 0;
            using var captureStop = CancellationTokenSource.CreateLinkedTokenSource(stop);
            var capture = RuntimeCounters.CaptureAsync(target.Id, reading => reports.Writer.TryWrite(reading),
                () => Interlocked.Increment(ref lost), captureStop.Token, entry =>
                {
                    output.WriteLine($"{entry.Kind} {entry.TimestampMs} {entry.DurationMs}");
                    events.Writer.TryWrite(entry);
                });
            try
            {
                await Until(RuntimeCounter.MonitorContentions, _ => true);
                var waitStart = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                await Run("wait");
                var waited = await Until(RuntimeCounter.MonitorContentions, item => item.TimestampMs >= waitStart + 1_250);
                Assert.Equal(0, waited.Value);
                Assert.True(waited.IntervalMs > 0);

                var contentionStart = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                await Run("contend");
                double counted = 0;
                var contended = await Until(RuntimeCounter.MonitorContentions,
                    item => item.TimestampMs >= contentionStart && (counted += item.Value) >= 8);
                Assert.True(contended.IntervalMs > 0);
                var lockWait = await FindEvent(entry => entry.Kind == RuntimeEventKind.MonitorWait && entry.TimestampMs >= contentionStart);
                Assert.True(lockWait.DurationMs > 300);
                await Run("pool");
                await Until(RuntimeCounter.ThreadPoolCompletedItems, item => item.Value > 0 && item.IntervalMs > 0);

                var gcStart = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                output.WriteLine($"Inducing GC at {gcStart}");
                await Run("gc");
                var gc = await FindEvent(entry => entry.Kind == RuntimeEventKind.GcStarted && entry.TimestampMs >= gcStart - 100);
                var end = await FindEvent(entry => entry.Kind == RuntimeEventKind.GcFinished);
                var pause = await FindEvent(entry => entry.Kind == RuntimeEventKind.GcPause);
                Assert.True(end.TimestampMs >= gc.TimestampMs);
                Assert.True(pause.TimestampMs >= gc.TimestampMs && pause.DurationMs > 0);
                Assert.Equal(0, Volatile.Read(ref lost));
            }
            finally
            {
                await captureStop.CancelAsync();
                await capture;
            }
            Assert.False(target.HasExited);

            async Task<RuntimeCounterReading> Until(RuntimeCounter name, Func<RuntimeCounterReading, bool> predicate)
            {
                while (true)
                {
                    var reading = await reports.Reader.ReadAsync(stop);
                    if (reading.Counter == name && predicate(reading)) return reading;
                }
            }

            async Task Run(string command)
            {
                await target.StandardInput.WriteLineAsync(command);
                Assert.Contains($"\"completed\":\"{command}\"", await target.StandardOutput.ReadLineAsync(stop));
            }

            async Task<RuntimeEvent> FindEvent(Func<RuntimeEvent, bool> predicate)
            {
                while (true)
                {
                    var entry = await events.Reader.ReadAsync(stop);
                    if (predicate(entry)) return entry;
                }
            }
        }
        finally
        {
            if (!target.HasExited) target.Kill();
            await target.WaitForExitAsync();
        }
    }

    private static Process StartFixture()
    {
        var start = new ProcessStartInfo(Environment.GetEnvironmentVariable("DOTNET_HOST_PATH") ?? "dotnet")
        {
            UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true, CreateNoWindow = true
        };
        foreach (var argument in new[] { "exec", "--runtimeconfig",
            Path.Combine(AppContext.BaseDirectory, "CodeOrganism.Windows.Tests.runtimeconfig.json"),
            typeof(WaitScenario).Assembly.Location, "--wait-validation" })
            start.ArgumentList.Add(argument);
        return Process.Start(start)!;
    }
}
