using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Etlx;
using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Session;

namespace CodeOrganism.Connector.DotNet;

internal sealed record SchedulerThread(int Thread, int Intervals, double WaitingMs, double ReadyMs, double OtherMs);
internal sealed record SchedulerMethod(string Method, int Intervals, double WaitingMs, double ReadyMs, double OtherMs);
internal sealed record SchedulerReport(SchedulerThread[] Threads, int LostEvents, int DiscardedIntervals,
    int OpenIntervals, bool TargetExited, bool LossCountUnavailable, SchedulerMethod[]? SwitchOutMethods = null,
    int? UnattributedIntervals = null)
{
    public bool Incomplete => LossCountUnavailable || LostEvents > 0 || DiscardedIntervals > 0;
}

internal enum SchedulerState { Waiting, Ready, Other }

internal static class SchedulerCollector
{
    public static SchedulerReport Capture(int pid, DateTime startedUtc, CancellationToken stop, bool includeMethods = false)
    {
        if (!OperatingSystem.IsWindows() || !Environment.Is64BitProcess)
            throw new PlatformNotSupportedException("Scheduler capture requires 64-bit Windows.");

        using var target = Process.GetProcessById(pid);
        if (target.StartTime.ToUniversalTime() != startedUtc)
            throw new InvalidOperationException("The target process ID belongs to a different process.");
        using var trace = new TraceEventSession("CodeOrganism-Scheduler-" + Guid.NewGuid().ToString("N"))
        {
            StopOnDispose = true,
            BufferSizeMB = 32
        };
        trace.EnableKernelProvider(KernelTraceEventParser.Keywords.Process | KernelTraceEventParser.Keywords.Thread |
            KernelTraceEventParser.Keywords.ContextSwitch | KernelTraceEventParser.Keywords.Dispatcher,
            includeMethods ? KernelTraceEventParser.Keywords.ContextSwitch : KernelTraceEventParser.Keywords.None);
        using TraceEventDispatcher source = includeMethods ? TraceLog.CreateFromTraceEventSession(trace) : trace.Source;
        using var halt = CancellationTokenSource.CreateLinkedTokenSource(stop);
        target.EnableRaisingEvents = true;
        target.Exited += TargetExited;
        var sessionLost = 0;
        var lossCountUnavailable = false;
        using var observer = halt.Token.Register(() =>
        {
            if (includeMethods)
            {
                try { Volatile.Write(ref sessionLost, trace.EventsLost); }
                catch (COMException) { Volatile.Write(ref lossCountUnavailable, true); }
                try { trace.Stop(); }
                catch (COMException)
                {
                    Volatile.Write(ref lossCountUnavailable, true);
                    source.StopProcessing();
                }
            }
            else source.StopProcessing();
        });
        try
        {
            var intervals = new SchedulerIntervals(includeMethods);
            var code = includeMethods ? new ManagedCodeIndex() : null;
            code?.Track(trace, source, pid, halt.Token);
            source.Kernel.ThreadStart += entry => intervals.Forget(entry.ThreadID);
            source.Kernel.ThreadStop += entry => intervals.Forget(entry.ThreadID);
            source.Kernel.DispatcherReadyThread += entry =>
            {
                if (!halt.IsCancellationRequested)
                    intervals.Ready(entry.AwakenedThreadID, entry.TimeStampRelativeMSec);
            };
            source.Kernel.ThreadCSwitch += entry =>
            {
                if (halt.IsCancellationRequested) return;
                if (entry.NewProcessID == pid)
                    intervals.SwitchIn(entry.NewThreadID, entry.TimeStampRelativeMSec);
                if (entry.OldProcessID == pid)
                {
                    var state = entry.OldThreadState switch
                    {
                        System.Diagnostics.ThreadState.Wait => SchedulerState.Waiting,
                        System.Diagnostics.ThreadState.Ready => SchedulerState.Ready,
                        _ => SchedulerState.Other
                    };
                    string? method = null;
                    if (code is not null)
                    {
                        for (var frame = entry.CallStack(); frame is not null; frame = frame.Caller)
                        {
                            if (frame.CodeAddress.Method is { MethodToken: var token } known &&
                                (token & unchecked((int)0xff000000)) == 0x06000000)
                            {
                                method = known.FullMethodName;
                                break;
                            }
                            if (code.Resolve((ulong)frame.CodeAddress.Address) is { } resolved)
                            {
                                method = $"{resolved.TypeName}.{resolved.Name}{resolved.Signature}";
                                break;
                            }
                        }
                    }
                    intervals.SwitchOut(entry.OldThreadID, entry.TimeStampRelativeMSec, state, method);
                }
            };
            if (!target.HasExited && !halt.IsCancellationRequested) source.Process();
            var lost = Math.Max(source.EventsLost, includeMethods ? Volatile.Read(ref sessionLost) : trace.EventsLost);
            return intervals.Report(lost, target.HasExited, Volatile.Read(ref lossCountUnavailable));
        }
        finally
        {
            target.Exited -= TargetExited;
        }

        void TargetExited(object? sender, EventArgs args) => halt.Cancel();
    }
}

internal sealed class SchedulerIntervals(bool includeMethods = false)
{
    private const int MaxThreads = 4096;
    private readonly Dictionary<int, SchedulerThread> threads = [];
    private readonly Dictionary<int, PendingSwitch> pending = [];
    private readonly List<SchedulerThread> completedThreads = [];
    private readonly Dictionary<string, SchedulerMethod> methods = new(StringComparer.Ordinal);
    private int nextOrdinal;
    private int discarded;
    private int unattributed;

    internal void SwitchOut(int tid, double time, SchedulerState state, string? method = null)
    {
        if (!threads.ContainsKey(tid))
        {
            if (nextOrdinal >= MaxThreads)
            {
                discarded++;
                return;
            }
            threads.Add(tid, new(++nextOrdinal, 0, 0, 0, 0));
        }
        var entry = new PendingSwitch(time, state, Method: method is { Length: <= 300 } ? method : null);
        if (!pending.TryAdd(tid, entry))
        {
            discarded++;
            pending[tid] = entry;
        }
    }

    internal void Ready(int tid, double time)
    {
        if (pending.TryGetValue(tid, out var entry) && entry.State == SchedulerState.Waiting &&
            time >= entry.Time && (entry.Ready is null || time < entry.Ready))
            pending[tid] = entry with { Ready = time };
    }

    internal void SwitchIn(int tid, double time)
    {
        if (!pending.Remove(tid, out var start)) return;
        if (time <= start.Time)
        {
            discarded++;
            return;
        }
        var duration = time - start.Time;
        var wait = start is { State: SchedulerState.Waiting, Ready: { } ready } && ready <= time ? ready - start.Time : 0;
        var runnable = start.State == SchedulerState.Ready ? duration
            : start.Ready is { } awakened && awakened <= time ? time - awakened : 0;
        var other = Math.Max(0, duration - wait - runnable);
        var entry = threads[tid];
        threads[tid] = entry with
        {
            Intervals = entry.Intervals + 1,
            WaitingMs = entry.WaitingMs + wait,
            ReadyMs = entry.ReadyMs + runnable,
            OtherMs = entry.OtherMs + other
        };
        if (includeMethods)
        {
            if (start.Method is { } name && (methods.Count < 512 || methods.ContainsKey(name)))
            {
                var method = methods.GetValueOrDefault(name) ?? new(name, 0, 0, 0, 0);
                methods[name] = method with
                {
                    Intervals = method.Intervals + 1, WaitingMs = method.WaitingMs + wait,
                    ReadyMs = method.ReadyMs + runnable, OtherMs = method.OtherMs + other
                };
            }
            else unattributed++;
        }
    }

    internal void Forget(int tid)
    {
        if (pending.Remove(tid)) discarded++;
        if (threads.Remove(tid, out var thread) && thread.Intervals > 0) completedThreads.Add(thread);
    }

    internal SchedulerReport Report(int lost, bool exited, bool lossCountUnavailable = false) =>
        new([.. completedThreads.Concat(threads.Values.Where(thread => thread.Intervals > 0)).OrderBy(thread => thread.Thread)],
            lost, discarded, pending.Count, exited, lossCountUnavailable,
            includeMethods ? [.. methods.Values.OrderByDescending(method => method.WaitingMs)] : null,
            includeMethods ? unattributed : null);

    private sealed record PendingSwitch(double Time, SchedulerState State, double? Ready = null,
        string? Method = null);
}
