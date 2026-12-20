using System.Diagnostics;
using System.Globalization;

namespace CodeOrganism.Connector.DotNet;

internal sealed record LinuxThreadTime(int Thread, double ElapsedMs, double CpuMs, double OffCpuMs);
internal sealed record LinuxSchedulerReport(LinuxThreadTime[] Threads, int Unmatched, int Unreadable, bool Incomplete);

internal static class LinuxSchedulerProbe
{
    private const int MaxThreads = 1_024;
    private readonly record struct ThreadKey(int Tid, ulong Started);
    private readonly record struct Sample(long Timestamp, ulong CpuNs);
    private sealed record Poll(Dictionary<ThreadKey, Sample> Entries, int Unreadable, bool Truncated);

    public static async Task<LinuxSchedulerReport> CaptureAsync(Process target, int seconds, CancellationToken stop)
    {
        if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException("This probe requires Linux procfs.");
        var started = target.StartTime.ToUniversalTime();
        var before = Read(target.Id, stop);
        await Task.Delay(TimeSpan.FromSeconds(seconds), stop);
        var after = Read(target.Id, stop);
        target.Refresh();
        if (target.HasExited || target.StartTime.ToUniversalTime() != started)
            throw new InvalidOperationException("The target exited during the scheduler probe.");

        var threads = new List<LinuxThreadTime>();
        var unmatched = before.Entries.Count + after.Entries.Count;
        var unreadable = before.Unreadable + after.Unreadable;
        foreach (var (key, start) in before.Entries)
        {
            if (!after.Entries.TryGetValue(key, out var end)) continue;
            unmatched -= 2;
            var elapsed = Stopwatch.GetElapsedTime(start.Timestamp, end.Timestamp).TotalMilliseconds;
            // A scheduler update can straddle a poll. Reject a large discrepancy instead of reporting negative time.
            if (end.CpuNs < start.CpuNs || elapsed <= 0 || (end.CpuNs - start.CpuNs) / 1e6 > elapsed + 10)
            {
                unreadable++;
                continue;
            }
            var cpu = Math.Min(elapsed, (end.CpuNs - start.CpuNs) / 1e6);
            threads.Add(new(threads.Count + 1, elapsed, cpu, elapsed - cpu));
        }
        if (threads.Count == 0)
            throw new InvalidOperationException("No stable thread counters. Check access to /proc/<pid>/task/*/schedstat.");
        return new([.. threads], unmatched, unreadable,
            before.Truncated || after.Truncated || unmatched != 0 || unreadable != 0);
    }

    private static Poll Read(int pid, CancellationToken stop)
    {
        var entries = new Dictionary<ThreadKey, Sample>();
        var unreadable = 0;
        foreach (var task in Directory.EnumerateDirectories($"/proc/{pid}/task"))
        {
            stop.ThrowIfCancellationRequested();
            if (entries.Count + unreadable >= MaxThreads) return new(entries, unreadable, true);
            if (!int.TryParse(Path.GetFileName(task), CultureInfo.InvariantCulture, out var tid)) continue;
            try
            {
                // stat field 22 is starttime. The parenthesized thread name can contain spaces and ')'.
                var stat = File.ReadAllText(Path.Combine(task, "stat"));
                var fields = stat[(stat.LastIndexOf(')') + 1)..].Split(' ', StringSplitOptions.RemoveEmptyEntries);
                var counters = File.ReadAllText(Path.Combine(task, "schedstat")).Split((char[]?)null,
                    StringSplitOptions.RemoveEmptyEntries);
                var time = Stopwatch.GetTimestamp();
                if (fields.Length > 19 && counters.Length >= 3 &&
                    ulong.TryParse(fields[19], CultureInfo.InvariantCulture, out var start) &&
                    ulong.TryParse(counters[0], CultureInfo.InvariantCulture, out var cpu) &&
                    ulong.TryParse(counters[2], CultureInfo.InvariantCulture, out var slices) && (slices > 0 || cpu > 0))
                    entries.Add(new(tid, start), new(time, cpu));
                else unreadable++;
            }
            catch (Exception error) when (error is IOException or UnauthorizedAccessException)
            {
                // An individual task can exit between enumeration and reading.
                unreadable++;
            }
        }
        return new(entries, unreadable, false);
    }
}
