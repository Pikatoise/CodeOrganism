using System.Buffers.Binary;
using System.Diagnostics;
using System.IO.MemoryMappedFiles;
using System.Runtime.Versioning;
using Microsoft.Diagnostics.NETCore.Client;

namespace CodeOrganism.Connector.DotNet;

[SupportedOSPlatform("windows")]
internal sealed class ProfilerCallCollector : IAsyncDisposable
{
    internal const string MeasurementMethod = "dotnet-coreclr-rejit-entry-checkpoints";
    private const string FileName = "CodeOrganism.Profiler.dll";
    private const int MaxMethods = 512;
    private const int HeaderSize = 32;
    private const int EntrySize = 432;
    private const int MappingSize = HeaderSize + MaxMethods * EntrySize;
    private const int StopOffset = 16;
    private const int StatusOffset = 20;
    private static readonly Guid ClassId = new("d0f24cb1-9a88-4205-b48c-ea57a23e913f");

    private readonly MemoryMappedFile mapping;
    private readonly MemoryMappedViewAccessor control;
    internal Guid Nonce { get; } = Guid.NewGuid();

    private ProfilerCallCollector()
    {
        mapping = MemoryMappedFile.CreateNew(MappingName(Nonce), MappingSize);
        try { control = mapping.CreateViewAccessor(); }
        catch
        {
            mapping.Dispose();
            throw;
        }
    }

    internal static async Task<(ProfilerCallCollector? Collector, string? Reason)> AttachAsync(Process target, DateTime startUtc,
        CancellationToken stop)
    {
        var path = Path.Combine(AppContext.BaseDirectory, FileName);
        if (!File.Exists(path))
            return (null, "Call profiling requires a bundle containing the native profiler.");

        ProfilerCallCollector? collector = null;
        var attached = false;
        try
        {
            stop.ThrowIfCancellationRequested();
            if (target.HasExited || target.StartTime.ToUniversalTime() != startUtc)
                throw new AttachException("target-exited", "The selected process exited.");

            collector = new();
            var request = new byte[40];
            BinaryPrimitives.WriteUInt32LittleEndian(request, 2);
            BinaryPrimitives.WriteInt32LittleEndian(request.AsSpan(4), target.Id);
            BinaryPrimitives.WriteInt64LittleEndian(request.AsSpan(8), startUtc.ToFileTimeUtc());
            BinaryPrimitives.WriteInt32LittleEndian(request.AsSpan(16), Environment.ProcessId);
            collector.Nonce.TryWriteBytes(request.AsSpan(24));
            await Task.Run(() => new DiagnosticsClient(target.Id).AttachProfiler(TimeSpan.FromSeconds(5),
                ClassId, path, request), stop);
            using var ready = CancellationTokenSource.CreateLinkedTokenSource(stop);
            ready.CancelAfter(TimeSpan.FromSeconds(3));
            while (collector.control.ReadInt32(StatusOffset) == 0 && !target.HasExited)
            {
                try { await Task.Delay(50, ready.Token); }
                catch (OperationCanceledException) when (!stop.IsCancellationRequested)
                {
                    return (null, "The call profiler did not start in time. CPU and allocations can still be collected.");
                }
            }
            if (target.HasExited) throw new AttachException("target-exited", "The selected process exited.");
            if (collector.control.ReadInt32(StatusOffset) != 1)
                return (null, "The call profiler could not start. CPU and allocations can still be collected.");
            stop.ThrowIfCancellationRequested();
            attached = true;
            return (collector, null);
        }
        catch (Exception error) when (error is DiagnosticsClientException or IOException or UnauthorizedAccessException or TimeoutException)
        {
            if (target.HasExited) throw new AttachException("target-exited", "The selected process exited.");
            Console.Error.WriteLine($"Call profiler attach failed ({error.GetType().Name}): {error.Message}");
            return (null, "Call profiling could not attach. Check .NET diagnostics permissions and whether a profiler is already active.");
        }
        finally
        {
            if (!attached && collector is not null) await collector.DisposeAsync();
        }
    }

    public async ValueTask DisposeAsync()
    {
        using (mapping)
        using (control)
        {
            control.Write(StopOffset, 1);
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(1));
            try
            {
                while (control.ReadInt32(StatusOffset) == 1)
                    await Task.Delay(50, timeout.Token);
            }
            catch (OperationCanceledException) when (timeout.IsCancellationRequested) { }
        }
    }

    private static string MappingName(Guid nonce) => $@"Local\CodeOrganism.Profiler.{nonce.ToString("B").ToUpperInvariant()}";

    internal sealed class Reader(Guid nonce) : IDisposable
    {
        private readonly MemoryMappedFile mapping = MemoryMappedFile.OpenExisting(MappingName(nonce), MemoryMappedFileRights.Read);
        private readonly byte[] payload = new byte[MaxMethods * EntrySize];
        private long previous;

        internal CallCheckpoint? Read()
        {
            using var view = mapping.CreateViewAccessor(0, MappingSize, MemoryMappedFileAccess.Read);
            var revision = view.ReadInt64(0);
            if (revision <= previous || (revision & 1) != 0) return null;
            Thread.MemoryBarrier();
            var timestamp = view.ReadInt64(8);
            var count = view.ReadInt32(24);
            if (count is < 0 or > MaxMethods) return null;
            view.ReadArray(HeaderSize, payload, 0, count * EntrySize);
            Thread.MemoryBarrier();
            if (view.ReadInt64(0) != revision) return null;
            previous = revision;

            var readings = new List<CallReading>(count);
            var identities = new HashSet<long>();
            for (var i = 0; i < count; i++)
            {
                var row = payload.AsSpan(i * EntrySize, EntrySize);
                var id = BinaryPrimitives.ReadInt64LittleEndian(row);
                var module = BinaryPrimitives.ReadInt64LittleEndian(row[8..]);
                var version = new Guid(row.Slice(16, 16));
                var value = BinaryPrimitives.ReadInt64LittleEndian(row[32..]);
                var complete = BinaryPrimitives.ReadUInt32LittleEndian(row[40..]) == 1;
                var moduleName = Name(row.Slice(44, 192));
                var methodName = Name(row.Slice(236, 192));
                if (id != 0 && module != 0 && version != Guid.Empty && value >= 0 &&
                    moduleName.Length > 0 && methodName.Length > 0 && identities.Add(id))
                    readings.Add(new(id, version, moduleName, methodName, value, complete, module));
            }
            return new(nonce.ToString("N"), revision / 2, timestamp, [.. readings]);
        }

        private static string Name(ReadOnlySpan<byte> bytes) => System.Text.Encoding.Unicode.GetString(bytes).TrimEnd('\0');

        public void Dispose() => mapping.Dispose();
    }
}
