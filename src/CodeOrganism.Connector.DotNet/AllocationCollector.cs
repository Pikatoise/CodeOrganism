using System.Diagnostics.Tracing;
using CodeOrganism.CallProbes;
using Microsoft.Diagnostics.NETCore.Client;
using Microsoft.Diagnostics.Tracing.Etlx;
using Microsoft.Diagnostics.Tracing.Parsers;

namespace CodeOrganism.Connector.DotNet;

public sealed record AllocationSample(long TimestampMs, ulong? Address, long Bytes, string? TypeName = null);

public static class AllocationCollector
{
    public const string MeasurementMethod = "dotnet-eventpipe-allocation-ticks";
    private static readonly EventPipeProvider Provider = new(ClrTraceEventParser.ProviderName, EventLevel.Verbose,
        (long)ClrTraceEventParser.Keywords.GC);

    public static async Task CaptureAsync(int pid, Action<AllocationSample> publish, Action markLoss,
        CancellationToken stop, Action<EntryCounters.Checkpoint>? checkpoint = null)
    {
        var client = new DiagnosticsClient(pid);
        while (!stop.IsCancellationRequested)
        {
            EventPipeProvider[] providers = checkpoint is null ? [Provider] : [Provider, CallCollector.Provider];
            using var session = await client.StartEventPipeSessionAsync(providers, false, 16, stop);
            // TraceLog exposes EventPipe stack instruction addresses. ETW provides the shared managed-code identities.
            using var source = TraceLog.CreateFromEventPipeSession(session);
            var lastLoss = 0;
            if (checkpoint is not null)
                source.AllEvents += entry => CallCollector.Read(entry, checkpoint);
            source.Clr.GCAllocationTick += entry =>
            {
                if (stop.IsCancellationRequested || entry.AllocationAmount64 <= 0)
                    return;

                var leaf = entry.CallStack()?.CodeAddress;
                publish(new(new DateTimeOffset(entry.TimeStamp).ToUnixTimeMilliseconds(),
                    leaf is null ? null : (ulong)leaf.Address, entry.AllocationAmount64,
                    entry.TypeName is { Length: > 0 and <= 256 } name ? name : null));
                DetectLoss();
            };

            var reader = Task.Factory.StartNew(source.Process, CancellationToken.None,
                TaskCreationOptions.LongRunning, TaskScheduler.Default);
            // Rotate the parser to bound its retained stack metadata even in a long session.
            using var rotation = CancellationTokenSource.CreateLinkedTokenSource(stop);
            var expiry = Task.Delay(TimeSpan.FromMinutes(1), rotation.Token);
            if (await Task.WhenAny(reader, expiry) == reader)
            {
                rotation.Cancel();
                await reader;
                if (!stop.IsCancellationRequested) markLoss();
                return;
            }

            using var shutdown = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            try
            {
                await session.StopAsync(shutdown.Token);
                await reader.WaitAsync(shutdown.Token);
            }
            catch (Exception error) when (error is DiagnosticsClientException or IOException or FormatException or OperationCanceledException) { }
            finally { session.Dispose(); }
            try { await reader.WaitAsync(TimeSpan.FromSeconds(2)); }
            catch (TimeoutException)
            {
                if (!stop.IsCancellationRequested) markLoss();
                return;
            }
            catch (Exception error) when (error is IOException or ObjectDisposedException or FormatException) { }
            if (!stop.IsCancellationRequested) markLoss();

            void DetectLoss()
            {
                if (source.EventsLost <= lastLoss) return;
                lastLoss = source.EventsLost;
                markLoss();
            }
        }
    }
}
