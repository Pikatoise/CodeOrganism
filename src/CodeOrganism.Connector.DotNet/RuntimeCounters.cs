using System.Diagnostics.Tracing;
using CodeOrganism.Protocol;
using Microsoft.Diagnostics.NETCore.Client;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Parsers.Clr;

namespace CodeOrganism.Connector.DotNet;

internal static class RuntimeCounters
{
    private static readonly EventPipeProvider Provider = new("System.Runtime", EventLevel.Informational, 0,
        new Dictionary<string, string> { ["EventCounterIntervalSec"] = "1" });
    private static readonly EventPipeProvider CoreClr = new(ClrTraceEventParser.ProviderName, EventLevel.Informational,
        (long)(ClrTraceEventParser.Keywords.GC | ClrTraceEventParser.Keywords.Contention));

    public static async Task CaptureAsync(int pid, Action<RuntimeCounterReading> publish, Action markLoss, CancellationToken stop,
        Action<RuntimeEvent>? publishEvent = null)
    {
        try
        {
            var client = new DiagnosticsClient(pid);
            using var session = await client.StartEventPipeSessionAsync(publishEvent is null ? [Provider] : [Provider, CoreClr],
                false, 4, stop);
            using var source = new EventPipeEventSource(session.EventStream);
            var lastLoss = 0;
            var suspensions = new Dictionary<int, double>();
            source.Dynamic.AddCallbackForProviderEvent(Provider.Name, "EventCounters", entry =>
            {
                CheckLoss();
                if (!stop.IsCancellationRequested) Read(entry, publish);
            });
            if (publishEvent is not null)
            {
                var clr = new ClrTraceEventParser(source);
                clr.GCStart += entry => Emit(RuntimeEventKind.GcStarted, entry);
                clr.GCStop += entry => Emit(RuntimeEventKind.GcFinished, entry);
                clr.GCSuspendEEStart += entry =>
                {
                    CheckLoss();
                    if (suspensions.Remove(entry.ClrInstanceID)) markLoss();
                    if (entry.Reason is not (GCSuspendEEReason.SuspendForGC or GCSuspendEEReason.SuspendForGCPrep)) return;
                    if (suspensions.Count < 16) suspensions[entry.ClrInstanceID] = entry.TimeStampRelativeMSec;
                    else markLoss();
                };
                clr.GCRestartEEStop += entry =>
                {
                    CheckLoss();
                    if (suspensions.Remove(entry.ClrInstanceID, out var start))
                        Emit(RuntimeEventKind.GcPause, entry, entry.TimeStampRelativeMSec - start);
                };
                clr.ContentionStop += entry =>
                {
                    if (entry.Version >= 1 && entry.ContentionFlags == ContentionFlags.Managed)
                        Emit(RuntimeEventKind.MonitorWait, entry, entry.DurationNs / 1_000_000);
                };
            }

            void Emit(RuntimeEventKind kind, TraceEvent entry, double? duration = null)
            {
                CheckLoss();
                if (!stop.IsCancellationRequested && (duration is null || double.IsFinite(duration.Value) && duration > 0))
                    publishEvent!(new(kind, Timestamp(entry), duration));
            }

            void CheckLoss()
            {
                if (source.EventsLost > lastLoss)
                {
                    lastLoss = source.EventsLost;
                    suspensions.Clear();
                    markLoss();
                }
            }
            var reader = Task.Factory.StartNew(source.Process, CancellationToken.None,
                TaskCreationOptions.LongRunning, TaskScheduler.Default);
            try
            {
                await reader.WaitAsync(stop);
                if (!stop.IsCancellationRequested) markLoss();
            }
            finally
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
                try
                {
                    if (!reader.IsCompleted) await session.StopAsync(timeout.Token);
                    await reader.WaitAsync(timeout.Token);
                }
                catch (OperationCanceledException) when (timeout.IsCancellationRequested) { }
            }
        }
        catch (Exception error) when (error is DiagnosticsClientException or IOException or InvalidDataException or
            UnauthorizedAccessException or TimeoutException or ObjectDisposedException or FormatException or OperationCanceledException)
        {
            if (!stop.IsCancellationRequested) markLoss();
        }
    }

    private static void Read(TraceEvent entry, Action<RuntimeCounterReading> publish)
    {
        if (entry.PayloadValue(0) is not IDictionary<string, object> payload) return;
        if (payload.TryGetValue("Payload", out var valueObject) && valueObject is IDictionary<string, object> nested)
            payload = nested;
        if (!payload.TryGetValue("Name", out var name)) return;

        (RuntimeCounter Counter, bool Increment, double Scale)? definition = name switch
        {
            "exception-count" => (RuntimeCounter.Exceptions, true, 1),
            "gen-0-gc-count" => (RuntimeCounter.Gen0Collections, true, 1),
            "gen-1-gc-count" => (RuntimeCounter.Gen1Collections, true, 1),
            "gen-2-gc-count" => (RuntimeCounter.Gen2Collections, true, 1),
            "total-pause-time-by-gc" => (RuntimeCounter.GcPauseMs, true, 1),
            "gc-heap-size" => (RuntimeCounter.HeapBytes, false, 1_000_000),
            "threadpool-queue-length" => (RuntimeCounter.ThreadPoolQueue, false, 1),
            "threadpool-thread-count" => (RuntimeCounter.ThreadPoolThreads, false, 1),
            "monitor-lock-contention-count" => (RuntimeCounter.MonitorContentions, true, 1),
            "threadpool-completed-items-count" => (RuntimeCounter.ThreadPoolCompletedItems, true, 1),
            _ => null
        };
        if (definition is not { } known || !payload.TryGetValue(known.Increment ? "Increment" : "Mean", out var raw) ||
            Number(raw) is not { } number)
            return;

        var value = number * known.Scale;
        var interval = known.Increment && payload.TryGetValue("IntervalSec", out var seconds) ? Number(seconds) * 1_000 : null;
        if (!double.IsFinite(value) || value < 0 || known.Increment && !(interval is > 0))
            return;
        publish(new(known.Counter, Timestamp(entry), value, interval));
    }

    private static long Timestamp(TraceEvent entry) => new DateTimeOffset(entry.TimeStamp).ToUnixTimeMilliseconds();

    private static double? Number(object value) => value switch
    {
        double number when double.IsFinite(number) => number,
        float number when float.IsFinite(number) => number,
        int number => number,
        long number => number,
        _ => null
    };
}
