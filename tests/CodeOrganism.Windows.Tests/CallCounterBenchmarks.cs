using System.Diagnostics;
using System.Runtime.Versioning;
using System.Text.Json;
using System.Threading.Channels;
using CodeOrganism.CallProbes;
using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;
using CodeOrganism.Workload;
using Xunit.Abstractions;

namespace CodeOrganism.Windows.Tests;

[Collection("Windows capture")]
public sealed class CallCounterBenchmarks(ITestOutputHelper output)
{
    private const int Iterations = 500_000;
    private const int Rounds = 9;
    private const int Entries = 4 * Iterations;
    private static readonly string Bench = $"bench:{Iterations}";

    [NativeCounterBenchmarkFact]
    [SupportedOSPlatform("windows")]
    public async Task CompareScopedCollectorsWithAnUninstrumentedTarget()
    {
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        using var plain = Start();
        using var previous = Start();
        using var current = Start();
        Process[] targets = [plain, previous, current];
        try
        {
            foreach (var target in targets)
            {
                Assert.True((await Read(target, stop.Token)).GetProperty("ready").GetBoolean());
                for (var i = 0; i < 3; i++) await Command(target, Bench, stop.Token);
            }

            await using var old = await Attach(previous, "CODEORGANISM_BENCH_NATIVE_PREVIOUS", stop.Token);
            await using var updated = await Attach(current, "CODEORGANISM_BENCH_NATIVE_CURRENT", stop.Token);
            var nativePath = Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_NATIVE_CURRENT");
            var stale = await Assert.ThrowsAsync<AttachException>(() => ProfilerCallCollector.AttachAsync(current,
                current.StartTime.ToUniversalTime().AddSeconds(-1), null, stop.Token, nativePath));
            Assert.Equal("target-exited", stale.Code);
            var (duplicate, reason) = await ProfilerCallCollector.AttachAsync(current,
                current.StartTime.ToUniversalTime(), null, stop.Token, nativePath);
            await using (duplicate)
            {
                Assert.Null(duplicate);
                Assert.Contains("profiler is already active", reason);
            }
            using var oldReader = new ProfilerCallCollector.Reader(old.Nonce);
            using var updatedReader = new ProfilerCallCollector.Reader(updated.Nonce);
            await Task.Delay(500, stop.Token);
            await Command(previous, Bench, stop.Token);
            await Command(current, Bench, stop.Token);
            Assert.Equal(Entries, await ReadCount(oldReader, Entries, stop.Token));
            Assert.Equal(Entries, await ReadCount(updatedReader, Entries, stop.Token));

            var milliseconds = new[] { new double[Rounds], new double[Rounds], new double[Rounds] };
            for (var round = 0; round < Rounds; round++)
                for (var offset = 0; offset < targets.Length; offset++)
                {
                    var target = (round + offset) % targets.Length;
                    var result = await Command(targets[target], Bench, stop.Token);
                    Assert.Equal(Entries, result.GetProperty("entries").GetInt32());
                    milliseconds[target][round] = result.GetProperty("elapsedMs").GetDouble();
                }

            var expected = Entries * Rounds;
            Assert.Equal(Entries + expected, await ReadCount(oldReader, Entries + expected, stop.Token));
            Assert.Equal(Entries + expected, await ReadCount(updatedReader, Entries + expected, stop.Token));
            output.WriteLine(JsonSerializer.Serialize(new
            {
                entriesPerTrial = Entries, verifiedEntries = expected,
                plainMs = milliseconds[0], previousMs = milliseconds[1], currentMs = milliseconds[2]
            }));
        }
        finally
        {
            foreach (var target in targets)
            {
                if (!target.HasExited) target.Kill();
                await target.WaitForExitAsync();
            }
        }
    }

    [PreparedCounterBenchmarkFact]
    public async Task ComparePreparedCollectorsWithAnUninstrumentedTarget()
    {
        const int loops = 50_000;
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(40));
        using var plain = Start("--calls");
        using var previous = Start("--calls", Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_PREPARED_PREVIOUS"));
        using var current = Start("--calls", Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_PREPARED_CURRENT"));
        Process[] targets = [plain, previous, current];
        var checkpoints = targets.Select(_ => Channel.CreateUnbounded<EntryCounters.Checkpoint>()).ToArray();
        var lost = 0;
        Task[] capture = [];
        try
        {
            foreach (var target in targets) Assert.True((await Read(target, stop.Token)).GetProperty("ready").GetBoolean());
            capture = targets.Select((target, index) => AllocationCollector.CaptureAsync(target.Id, _ => { },
                () => Interlocked.Increment(ref lost), stop.Token, checkpoint => checkpoints[index].Writer.TryWrite(checkpoint))).ToArray();
            await Task.Delay(750, stop.Token);
            foreach (var target in targets)
                for (var warm = 0; warm < 3; warm++) await Command(target, "50000", stop.Token);

            var milliseconds = new[] { new double[Rounds], new double[Rounds], new double[Rounds] };
            for (var round = 0; round < Rounds; round++)
                for (var offset = 0; offset < targets.Length; offset++)
                {
                    var target = (round + offset) % targets.Length;
                    var result = await Command(targets[target], "50000", stop.Token);
                    milliseconds[target][round] = result.GetProperty("elapsedMs").GetDouble();
                }

            var expected = new Dictionary<string, long>
            {
                ["ConcurrentEntry"] = 4 * loops * (Rounds + 3),
                ["RecursiveEntry"] = 12 * loops * (Rounds + 3),
                ["ThrowingEntry"] = 4 * loops / 100 * (Rounds + 3)
            };
            foreach (var source in checkpoints.Skip(1))
            {
                EntryCounters.Checkpoint checkpoint;
                do { checkpoint = await source.Reader.ReadAsync(stop.Token); }
                while (checkpoint.Entries.Single(row => row.MethodName == "ConcurrentEntry").Count < expected["ConcurrentEntry"]);
                Assert.Equal(expected.OrderBy(row => row.Key), checkpoint.Entries
                    .ToDictionary(row => row.MethodName, row => row.Count).OrderBy(row => row.Key));
            }
            Assert.Equal(0, Volatile.Read(ref lost));
            output.WriteLine(JsonSerializer.Serialize(new
            {
                entriesPerTrial = 16 * loops + 4 * loops / 100, verifiedEntries = expected.Values.Sum(),
                plainMs = milliseconds[0], previousMs = milliseconds[1], currentMs = milliseconds[2]
            }));
        }
        finally
        {
            await stop.CancelAsync();
            try { await Task.WhenAll(capture); }
            finally
            {
                foreach (var target in targets)
                {
                    if (!target.HasExited) target.Kill();
                    await target.WaitForExitAsync();
                }
            }
        }
    }

    private static Process Start(string mode = "--profiler-validation", string? fixture = null)
    {
        var start = new ProcessStartInfo(Environment.GetEnvironmentVariable("DOTNET_HOST_PATH") ?? "dotnet")
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true
        };
        var arguments = fixture is null ? new[] { "exec", "--runtimeconfig",
            Path.Combine(AppContext.BaseDirectory, "CodeOrganism.Windows.Tests.runtimeconfig.json"),
            typeof(NativeProfilerScenario).Assembly.Location, mode } : [fixture, mode];
        foreach (var argument in arguments)
            start.ArgumentList.Add(argument);
        return Process.Start(start)!;
    }

    private static async Task<JsonElement> Command(Process target, string line, CancellationToken stop)
    {
        await target.StandardInput.WriteLineAsync(line);
        return await Read(target, stop);
    }

    private static async Task<JsonElement> Read(Process target, CancellationToken stop)
    {
        using var document = JsonDocument.Parse((await target.StandardOutput.ReadLineAsync(stop))!);
        return document.RootElement.Clone();
    }

    [SupportedOSPlatform("windows")]
    private static async Task<ProfilerCallCollector> Attach(Process target, string profilerVariable, CancellationToken stop)
    {
        var identity = await Command(target, "scope", stop);
        var scope = new CallProfileScope("Workload.Console.dll", "CodeOrganism.Workload.NativeProfilerScenario",
            identity.GetProperty("mvid").GetGuid(), Convert.ToInt32(identity.GetProperty("token").GetString(), 16),
            DurationSeconds: 60);
        var (collector, reason) = await ProfilerCallCollector.AttachAsync(target, target.StartTime.ToUniversalTime(),
            scope, stop, Environment.GetEnvironmentVariable(profilerVariable));
        Assert.True(collector is not null, reason);
        return collector!;
    }

    [SupportedOSPlatform("windows")]
    private static async Task<long> ReadCount(ProfilerCallCollector.Reader reader, long minimum, CancellationToken stop)
    {
        while (true)
        {
            if (reader.Read() is { Entries.Length: > 0 } checkpoint)
            {
                var entry = Assert.Single(checkpoint.Entries);
                Assert.True(entry.Complete);
                if (entry.Count >= minimum) return entry.Count;
            }
            await Task.Delay(25, stop);
        }
    }
}

public sealed class PreparedCounterBenchmarkFactAttribute : FactAttribute
{
    public PreparedCounterBenchmarkFactAttribute()
    {
        if (!File.Exists(Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_PREPARED_PREVIOUS")) ||
            !File.Exists(Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_PREPARED_CURRENT")))
            Skip = "Set CODEORGANISM_BENCH_PREPARED_PREVIOUS and CODEORGANISM_BENCH_PREPARED_CURRENT to the prepared workload DLLs.";
    }
}

public sealed class NativeCounterBenchmarkFactAttribute : FactAttribute
{
    public NativeCounterBenchmarkFactAttribute()
    {
        if (!OperatingSystem.IsWindows() || !Environment.Is64BitProcess ||
            !File.Exists(Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_NATIVE_PREVIOUS")) ||
            !File.Exists(Environment.GetEnvironmentVariable("CODEORGANISM_BENCH_NATIVE_CURRENT")))
            Skip = "Set CODEORGANISM_BENCH_NATIVE_PREVIOUS and CODEORGANISM_BENCH_NATIVE_CURRENT to the two Windows x64 profiler DLLs.";
    }
}
