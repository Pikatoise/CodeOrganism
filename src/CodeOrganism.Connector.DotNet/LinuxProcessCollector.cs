using System.ComponentModel;
using System.Diagnostics;
using Microsoft.Diagnostics.NETCore.Client;
using CodeOrganism.Protocol;

namespace CodeOrganism.Connector.DotNet;

internal static class LinuxProcessCollector
{
    public const string MeasurementMethod = "linux-process-cpu-time";
    private const int EventDeliveryDelayMs = 1_600;
    private const string CpuNode = "target-process-cpu";

    public static async Task<CpuCaptureResult> CollectAsync(Process target, int cadence,
        Func<ConnectorBatch, CancellationToken, Task> publish, CancellationToken stop)
    {
        var previous = Read();
        var sampledThrough = previous.Time;
        var buffer = new CpuBatchBuffer(previous.Time, collectRuntime: true, settlingDelayMs: 0);
        var anchors = new Queue<(long Time, double CpuMs)>();
        using var captureStop = CancellationTokenSource.CreateLinkedTokenSource(stop);
        var allocationUnavailable = false;
        var runtime = RuntimeCounters.CaptureAsync(target.Id, buffer.Add, buffer.MarkRuntimeLoss, captureStop.Token, buffer.Add);
        var allocations = CaptureAllocations();
        var exited = false;
        try
        {
            using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(Math.Max(500, cadence * 2)));
            while (await timer.WaitForNextTickAsync(stop))
            {
                target.Refresh();
                if (target.HasExited)
                {
                    exited = true;
                    break;
                }
                var current = Read();
                if (current.Time <= sampledThrough)
                    throw new InvalidOperationException("The Linux system clock moved backwards during capture.");
                sampledThrough = current.Time;
                anchors.Enqueue(current);
                while (anchors.TryPeek(out var end) && end.Time <= current.Time - EventDeliveryDelayMs)
                {
                    anchors.Dequeue();
                    if (Volatile.Read(ref allocationUnavailable)) buffer.MarkAllocationLoss();
                    if (buffer.Take(end.Time, cadence) is not { } batch) continue;
                    var delta = end.CpuMs - previous.CpuMs;
                    previous = end;
                    await publish(batch with
                    {
                        Nodes = [new(CpuNode, NodeKind.Unresolved, "Whole process"), .. batch.Nodes],
                        Measurements = [delta >= 0 ? new(CpuNode, Metric.Cpu, delta, Quality.Estimated, true)
                            : new(CpuNode, Metric.Cpu, null, Quality.Unavailable, false), .. batch.Measurements]
                    }, stop);
                }
            }
        }
        catch (Exception error) when ((error is InvalidOperationException or Win32Exception) && target.HasExited)
        {
            exited = true;
        }
        finally
        {
            await captureStop.CancelAsync();
            await Task.WhenAll(runtime, allocations);
        }
        return new(0, 0, 0, exited, false);

        (long Time, double CpuMs) Read() =>
            (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), target.TotalProcessorTime.TotalMilliseconds);

        async Task CaptureAllocations()
        {
            try
            {
                await AllocationCollector.CaptureAsync(target.Id, buffer.Add, buffer.MarkAllocationLoss, captureStop.Token);
                if (!captureStop.IsCancellationRequested) Volatile.Write(ref allocationUnavailable, true);
            }
            catch (OperationCanceledException) when (captureStop.IsCancellationRequested) { }
            catch (Exception error) when (error is DiagnosticsClientException or IOException or UnauthorizedAccessException or FormatException)
            {
                Volatile.Write(ref allocationUnavailable, true);
            }
        }
    }
}
