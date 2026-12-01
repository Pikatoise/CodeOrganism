using System.Diagnostics;
using System.Globalization;
using System.Text;
using CodeOrganism.Protocol;

namespace CodeOrganism.Connector.DotNet;

internal sealed record LinuxMethodCpu(string Name, double CpuMilliseconds);
internal sealed record LinuxMethodProfile(int Samples, long DurationMs, double UnresolvedCpuMilliseconds,
    double OtherCpuMilliseconds, LinuxMethodCpu[] Methods, bool Incomplete);

internal static class LinuxMethodProfiler
{
    private const int MaxMapBytes = 8 * 1024 * 1024;
    private const int MaxMethods = 512;
    public const string MeasurementMethod = "linux-perf-user-cpu-clock";

    internal static async Task<LinuxMethodProfile> CaptureAsync(Process target, int seconds, CancellationToken stop)
    {
        if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException("This profiler requires Linux perf.");
        var startedUtc = target.StartTime.ToUniversalTime();
        var mapPath = Path.Combine(Path.GetTempPath(), $"perf-{target.Id}.map");
        var scratch = Directory.CreateTempSubdirectory("codeorganism-perf-");
        try
        {
            var data = Path.Combine(scratch.FullName, "perf.data");
            var pid = target.Id.ToString(CultureInfo.InvariantCulture);
            var started = Stopwatch.GetTimestamp();
            await RunAsync(["record", "-q", "-e", "cpu-clock:u", "-F", "99", "--max-size", "16M", "-p", pid,
                "-o", data, "--", "sleep", seconds.ToString(CultureInfo.InvariantCulture)], null, stop);
            var duration = Math.Max(1, (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
            target.Refresh();
            if (target.HasExited || target.StartTime.ToUniversalTime() != startedUtc)
                throw new InvalidOperationException("The target exited during profiling.");
            var map = await ReadMapAsync(mapPath, stop);
            var names = new Dictionary<string, double>(StringComparer.Ordinal);
            var samples = 0;
            var unresolved = 0d;
            var incomplete = new FileInfo(data).Length >= 16 * 1024 * 1024;
            await RunAsync(["script", "-i", data, "--show-lost-events", "-F", "pid,period,ip"], line =>
            {
                if (line.Contains("PERF_RECORD_LOST", StringComparison.Ordinal)) incomplete = true;
                var fields = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                if (fields is not [var process, var weight, var ip] || process != pid ||
                    !long.TryParse(weight, NumberStyles.None, CultureInfo.InvariantCulture, out var periodNs) ||
                    periodNs <= 0 || !Hex(ip, out var address)) return;

                samples++;
                var cpuMs = periodNs / 1_000_000d;
                if (map.Resolve(address) is { } name)
                    names[name] = names.GetValueOrDefault(name) + cpuMs;
                else
                    unresolved += cpuMs;
            }, stop);

            if (samples == 0) throw new InvalidOperationException("perf captured no user-mode CPU samples for the target.");
            var ranked = names.OrderByDescending(entry => entry.Value).ThenBy(entry => entry.Key, StringComparer.Ordinal);
            return new(samples, duration, unresolved, ranked.Skip(MaxMethods).Sum(entry => entry.Value),
                [.. ranked.Take(MaxMethods).Select(entry => new LinuxMethodCpu(entry.Key, entry.Value))], incomplete);
        }
        finally
        {
            scratch.Delete(recursive: true);
        }
    }

    internal static ConnectorBatch ToBatch(LinuxMethodProfile profile)
    {
        const string root = "managed-methods";
        const int maxPublishedMethods = 256;
        var nodes = new List<GraphNode> { new(root, NodeKind.Module, "Managed methods") };
        var measurements = new List<Observation>();
        foreach (var method in profile.Methods.Take(maxPublishedMethods))
        {
            var id = $"perf-method-{measurements.Count}";
            var label = method.Name.Length > 96 ? $"{method.Name[..38]}…{method.Name[^57..]}" : method.Name;
            nodes.Add(new(id, NodeKind.Method, label, root));
            measurements.Add(new(id, Metric.Cpu, method.CpuMilliseconds, Quality.Estimated, !profile.Incomplete));
        }
        AddUnresolved("unresolved-cpu", "Unresolved CPU", profile.UnresolvedCpuMilliseconds);
        var other = profile.OtherCpuMilliseconds + profile.Methods.Skip(maxPublishedMethods).Sum(method => method.CpuMilliseconds);
        AddUnresolved("other-cpu", "Other methods", other);
        var loss = new List<MeasurementLoss>();
        if (profile.Incomplete) loss.Add(new(LossKind.SourceEvents, Metric.Cpu));
        if (profile.UnresolvedCpuMilliseconds > 0) loss.Add(new(LossKind.UnresolvedAttribution, Metric.Cpu));
        if (other > 0) loss.Add(new(LossKind.TopologyLimit, Metric.Cpu));
        return new(1, 0, profile.DurationMs, [.. nodes], [], [.. measurements], [.. loss]);

        void AddUnresolved(string id, string label, double ms)
        {
            if (ms <= 0) return;
            nodes.Add(new(id, NodeKind.Unresolved, label));
            measurements.Add(new(id, Metric.Cpu, ms, Quality.Estimated, !profile.Incomplete));
        }
    }

    private static async Task<LinuxPerfMap> ReadMapAsync(string path, CancellationToken stop)
    {
        if (!File.Exists(path))
            throw new InvalidOperationException("Start the target with DOTNET_PerfMapEnabled=3 before collecting methods.");
        await using var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        var length = stream.Length;
        if (length <= 0 || length > MaxMapBytes)
            throw new InvalidOperationException("The target's perf map is empty or exceeds 8 MiB.");
        var bytes = new byte[(int)length];
        await stream.ReadExactlyAsync(bytes, stop);
        return LinuxPerfMap.Parse(Encoding.UTF8.GetString(bytes));
    }

    private static async Task RunAsync(string[] args, Action<string>? read, CancellationToken stop)
    {
        var start = new ProcessStartInfo("perf")
        {
            UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true
        };
        start.Environment["LC_ALL"] = "C";
        foreach (var arg in args) start.ArgumentList.Add(arg);
        using var process = Process.Start(start)!;
        var diagnostics = process.StandardError.ReadToEndAsync();
        try
        {
            while (await process.StandardOutput.ReadLineAsync(stop) is { } line) read?.Invoke(line);
            await process.WaitForExitAsync(stop);
            if (process.ExitCode != 0)
                throw new InvalidOperationException($"perf {args[0]} failed: {(await diagnostics).Trim()}");
        }
        finally
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync();
            }
            await diagnostics;
        }
    }

    internal static bool Hex(string field, out ulong value) =>
        ulong.TryParse(field.StartsWith("0x", StringComparison.OrdinalIgnoreCase) ? field.AsSpan(2) : field.AsSpan(),
            NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out value);
}

internal sealed class LinuxPerfMap
{
    private readonly (ulong Start, ulong End, string Name, ulong EarlierEnd)[] ranges;

    private LinuxPerfMap(List<(ulong Start, ulong End, string Name)> entries)
    {
        ulong earlierEnd = 0;
        ranges = [.. entries.OrderBy(entry => entry.Start).Select(entry =>
        {
            var range = (entry.Start, entry.End, entry.Name, earlierEnd);
            earlierEnd = Math.Max(earlierEnd, entry.End);
            return range;
        })];
    }

    internal static LinuxPerfMap Parse(string contents)
    {
        using var reader = new StringReader(contents);
        var entries = new List<(ulong Start, ulong End, string Name)>();
        while (reader.ReadLine() is { } line)
        {
            if (line.Split(' ', 3, StringSplitOptions.RemoveEmptyEntries) is [var address, var size, var name] &&
                LinuxMethodProfiler.Hex(address, out var start) && LinuxMethodProfiler.Hex(size, out var length) &&
                start > 0 && length > 0 && start <= ulong.MaxValue - length && name.Length <= 1_024 &&
                name.Contains("::", StringComparison.Ordinal))
            {
                var tier = name.LastIndexOf('[');
                if (tier > name.LastIndexOf(')') && name.EndsWith(']'))
                    name = name[..tier];
                entries.Add((start, start + length, name));
            }
        }
        return new(entries);
    }

    internal string? Resolve(ulong address)
    {
        var left = 0;
        var right = ranges.Length;
        while (left < right)
        {
            var middle = left + (right - left) / 2;
            if (ranges[middle].Start <= address) left = middle + 1;
            else right = middle;
        }
        if (left == 0) return null;
        var range = ranges[left - 1];
        return address < range.End && address >= range.EarlierEnd ? range.Name : null;
    }
}
