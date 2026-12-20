using System.Diagnostics;
using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Session;

namespace CodeOrganism.Connector.DotNet;

public sealed record CpuMethod(long ModuleId, long MethodId, string Name, string TypeName, string Signature,
    string? ModuleName = null, string? Library = null, int MetadataToken = 0);
public sealed record CpuSample(long TimestampMs, CpuMethod? Method, double CpuMilliseconds);
public sealed record CpuStack(long TimestampMs, CpuMethod?[] Frames);
public sealed record CpuCaptureResult(int Samples, int StackWalks, int LostEvents, bool TargetExited, bool MetadataTruncated,
    double? ObservedSampleIntervalMs = null);

public static class CpuCollector
{
    private const int SampleIntervalMs = 1;
    public static CpuCaptureResult Capture(int processId, DateTime expectedStartUtc, Action<CpuSample> publish,
        CancellationToken stop, Action<CpuStack>? publishStack = null, ManagedCodeIndex? code = null,
        Action<int>? observeEventsLost = null)
    {
        if (!OperatingSystem.IsWindows() || !Environment.Is64BitProcess)
            throw new PlatformNotSupportedException("CPU sampling requires a 64-bit Windows process.");

        stop.ThrowIfCancellationRequested();
        using var target = Process.GetProcessById(processId);
        if (target.StartTime.ToUniversalTime() != expectedStartUtc)
            throw new InvalidOperationException("The target process ID belongs to a different process.");

        using var trace = new TraceEventSession("CodeOrganism-" + Guid.NewGuid().ToString("N"))
        {
            StopOnDispose = true,
            BufferSizeMB = 32,
            CpuSampleIntervalMSec = SampleIntervalMs
        };

        trace.EnableKernelProvider(
            KernelTraceEventParser.Keywords.Profile | KernelTraceEventParser.Keywords.Process | KernelTraceEventParser.Keywords.Thread,
            KernelTraceEventParser.Keywords.Profile);
        using var source = trace.Source;
        using var halt = CancellationTokenSource.CreateLinkedTokenSource(stop);
        target.EnableRaisingEvents = true;
        target.Exited += TargetExited;
        using var observer = halt.Token.Register(source.StopProcessing);

        try
        {
            if (target.HasExited)
                return new(0, 0, 0, true, false);

            var index = code ?? new ManagedCodeIndex();
            var samples = 0;
            var stackWalks = 0;
            var nextLossCheck = Environment.TickCount64;
            double? observedSampleInterval = null;

            source.Kernel.PerfInfoCollectionStart += entry => ObserveInterval(entry.SampleSource, entry.NewInterval);
            source.Kernel.PerfInfoSetInterval += entry => ObserveInterval(entry.SampleSource, entry.NewInterval);
            source.Kernel.PerfInfoSample += sample =>
            {
                if (halt.IsCancellationRequested) return;
                // Only the session has a live loss count. Poll before PID filtering so idle targets see loss too.
                if (observeEventsLost is not null && Environment.TickCount64 >= nextLossCheck)
                {
                    observeEventsLost(trace.EventsLost);
                    nextLossCheck = Environment.TickCount64 + 100;
                }
                if (sample.ProcessID != processId || sample.NonProcess) return;

                samples++;
                var method = index.Resolve((ulong)sample.InstructionPointer);
                var timestamp = new DateTimeOffset(sample.TimeStamp).ToUnixTimeMilliseconds();
                publish(new(timestamp, method, Math.Max(1, sample.Count) * (observedSampleInterval ?? SampleIntervalMs)));
            };
            source.Kernel.StackWalkStack += stack =>
            {
                if (halt.IsCancellationRequested || stack.ProcessID != processId)
                    return;

                stackWalks++;
                if (publishStack is null || stack.FrameCount < 1)
                    return;

                var frames = new CpuMethod?[stack.FrameCount];
                for (var i = 0; i < frames.Length; i++)
                    frames[i] = index.Resolve((ulong)stack.InstructionPointer(i));

                // Only the kernel profile event requests stack walks in this session.
                var timestamp = new DateTimeOffset(stack.TimeStamp).ToUnixTimeMilliseconds();
                publishStack(new(timestamp, frames));
            };

            index.Track(trace, source, processId, halt.Token);

            if (!halt.IsCancellationRequested)
                source.Process();

            return new(samples, stackWalks, Math.Max(source.EventsLost, trace.EventsLost), target.HasExited, index.Truncated,
                observedSampleInterval);

            void ObserveInterval(int sourceId, int interval100Ns)
            {
                // The timer source reports its interval in 100 ns units. Other sources report counters.
                if (sourceId == 0 && interval100Ns is > 0 and <= 10_000_000)
                    observedSampleInterval = interval100Ns / 10_000d;
            }

        }
        finally
        {
            target.Exited -= TargetExited;
        }

        void TargetExited(object? sender, EventArgs args) => halt.Cancel();
    }

}
