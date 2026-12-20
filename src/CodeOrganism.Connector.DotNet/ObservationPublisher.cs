using System.Diagnostics;
using System.Net;
using System.Runtime.Versioning;
using System.Text.Json;
using CodeOrganism.CallProbes;
using CodeOrganism.Protocol;
using Microsoft.Diagnostics.NETCore.Client;

namespace CodeOrganism.Connector.DotNet;

public static class ObservationPublisher
{
    public static Task<CpuCaptureResult> RunAsync(ConnectorClient client, int pid, DateTime startUtc, CancellationToken stop,
        Func<int, Func<ConnectorBatch, CancellationToken, Task>, CancellationToken, Task<CpuCaptureResult>>? collect = null,
        bool includeAllocations = false, string? callMeasurementMethod = null,
        string cpuMeasurementMethod = "windows-etw-on-cpu-sampling") =>
        RunAsync(client, pid, startUtc, stop, collect, includeAllocations, () => callMeasurementMethod, cpuMeasurementMethod);

    internal static async Task<CpuCaptureResult> RunAsync(ConnectorClient client, int pid, DateTime startUtc, CancellationToken stop,
        Func<int, Func<ConnectorBatch, CancellationToken, Task>, CancellationToken, Task<CpuCaptureResult>>? collect,
        bool includeAllocations, Func<string?> getCallMeasurementMethod,
        string cpuMeasurementMethod = "windows-etw-on-cpu-sampling")
    {
        using var target = Process.GetProcessById(pid);
        var cpu = new MetricCapability(Metric.Cpu, "ms", cpuMeasurementMethod, Quality.Estimated);
        MetricCapability[] capabilities = includeAllocations
            ? [cpu, new(Metric.Allocation, "byte", AllocationCollector.MeasurementMethod, Quality.Estimated)]
            : [cpu];
        var requestId = Guid.NewGuid().ToString("N");
        var source = new ConnectorSource($"dotnet-{pid}-{startUtc.Ticks}", target.ProcessName, $"PID {pid}");
        RegisteredSession? session = collect is null && !includeAllocations ? await RegisterAsync(null, stop) : null;
        var reason = EndReason.ProducerError;
        var cadence = Math.Max(200, session?.Limits.MinIntervalMs ?? 0);
        long? lastAccepted = null;
        long? previousSequence = null;
        var previousDelivered = true;
        var carryGap = false;
        try
        {
            var result = collect is null
                ? await CollectBatchesAsync(pid, startUtc, cadence, Publish, stop, includeAllocations)
                : await collect(cadence, Publish, stop);
            reason = result.TargetExited ? EndReason.TargetExited : EndReason.Detached;
            return result;
        }
        catch (AttachException error) when (error.Code == "target-exited")
        {
            reason = EndReason.TargetExited;
            throw;
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested)
        {
            reason = EndReason.Detached;
            throw;
        }
        finally
        {
            using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            try
            {
                if (session is not null)
                    await client.EndAsync(session.SessionId, new(reason), cleanup.Token);
            }
            catch (OperationCanceledException) when (cleanup.IsCancellationRequested) { }
        }

        async Task Publish(ConnectorBatch batch, CancellationToken active)
        {
            if (session is null)
            {
                var method = getCallMeasurementMethod();
                if (batch.Loss.Any(x => x.Metric == Metric.Calls) || batch.Measurements.Any(x => x.Metric == Metric.Calls))
                    method ??= CallCollector.MeasurementMethod;
                session = await RegisterAsync(method, active);
            }
            if (lastAccepted is { } accepted)
            {
                // Private-pipe frames can queue while an HTTP request is retried.
                var wait = TimeSpan.FromMilliseconds(session.Limits.MinIntervalMs + 15) - Stopwatch.GetElapsedTime(accepted);
                if (wait > TimeSpan.Zero) await Task.Delay(wait, active);
            }
            // Include the client's gap in the byte budget. Retries of the same sequence must stay identical.
            if (previousSequence != batch.Sequence)
            {
                previousSequence = batch.Sequence;
                carryGap = !previousDelivered;
            }
            if (carryGap && !batch.Loss.Any(loss => loss.Kind == LossKind.SourceGap))
                batch = batch with { Loss = [.. batch.Loss, new(LossKind.SourceGap)] };
            var outgoing = FitBatch(batch, session.Limits.MaxBatchBytes);
            if (outgoing is null)
            {
                previousDelivered = false;
                return;
            }
            var published = await client.PublishAsync(session.SessionId, outgoing, active);
            previousDelivered = published.IsSuccess;
            if (published.IsSuccess) lastAccepted = Stopwatch.GetTimestamp();
            else if (published.Status != HttpStatusCode.TooManyRequests && (int)published.Status < 500)
                throw ConnectionError(published);
        }

        async Task<RegisteredSession> RegisterAsync(string? callMethod, CancellationToken active)
        {
            var registration = new Registration(requestId, ConnectorMessages.Version, source, callMethod is not null
                ? [.. capabilities, new(Metric.Calls, "count", callMethod, Quality.Exact)]
                : capabilities);
            var reply = await client.RegisterAsync(registration, active);
            return reply.Session ?? throw ConnectionError(reply);
        }
    }

    public static async Task<CpuCaptureResult> CollectBatchesAsync(int pid, DateTime startUtc, int cadence,
        Func<ConnectorBatch, CancellationToken, Task> publish, CancellationToken stop, bool includeAllocations = false)
        => await CollectBatchesAsync(pid, startUtc, cadence, publish, stop, includeAllocations, null);

    internal static async Task<CpuCaptureResult> CollectBatchesAsync(int pid, DateTime startUtc, int cadence,
        Func<ConnectorBatch, CancellationToken, Task> publish, CancellationToken stop, bool includeAllocations,
        Guid? profilerNonce)
    {
        var index = new ManagedCodeIndex();
        var buffer = new CpuBatchBuffer(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), index, includeAllocations,
            profilerCalls: profilerNonce.HasValue, collectRuntime: includeAllocations);
        using var profiler = OperatingSystem.IsWindows() && profilerNonce is { } nonce ? OpenProfilerReader(nonce) : null;
        using var captureStop = CancellationTokenSource.CreateLinkedTokenSource(stop);
        var capture = Task.Factory.StartNew(
            () => CpuCollector.Capture(pid, startUtc, buffer.Add, captureStop.Token, buffer.Add, index, buffer.ObserveCpuEventsLost),
            CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
        var allocations = includeAllocations
            ? CollectAllocationsAsync(pid, buffer, captureStop.Token, discoverCalls: !profilerNonce.HasValue) : Task.CompletedTask;
        var runtime = includeAllocations
            ? RuntimeCounters.CaptureAsync(pid, buffer.Add, buffer.MarkRuntimeLoss, captureStop.Token, buffer.Add) : Task.CompletedTask;
        try
        {
            using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(cadence));
            while (!capture.IsCompleted && await WaitForTickAsync(timer, stop))
            {
                if (OperatingSystem.IsWindows() && profiler?.Read() is { } checkpoint) buffer.Add(checkpoint);
                if (buffer.Take(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), cadence,
                    runtimeUnavailable: includeAllocations && runtime.IsCompleted,
                    allocationUnavailable: includeAllocations && allocations.IsCompleted) is { } batch)
                    await publish(batch, stop);
            }

            return await capture;
        }
        finally
        {
            captureStop.Cancel();
            if (!capture.IsCompleted)
            {
                try { await capture; }
                catch (OperationCanceledException) when (captureStop.IsCancellationRequested) { }
            }
            await Task.WhenAll(allocations, runtime);
        }
    }

    internal static async Task CollectAllocationsAsync(int pid, CpuBatchBuffer buffer, CancellationToken stop,
        bool discoverCalls = false)
    {
        try
        {
            await AllocationCollector.CaptureAsync(pid, buffer.Add, buffer.MarkAllocationLoss, stop,
                discoverCalls ? buffer.Add : null);
        }
        catch (Exception error) when (error is DiagnosticsClientException or IOException or InvalidDataException or
            UnauthorizedAccessException or TimeoutException or ObjectDisposedException or FormatException or OperationCanceledException)
        {
            // CPU owns the target lifecycle. A completed reader makes every later allocation window incomplete.
            if (!stop.IsCancellationRequested) buffer.MarkAllocationLoss();
        }
    }

    [SupportedOSPlatform("windows")]
    private static ProfilerCallCollector.Reader? OpenProfilerReader(Guid nonce)
    {
        try { return new(nonce); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException) { return null; }
    }

    private static async Task<bool> WaitForTickAsync(PeriodicTimer timer, CancellationToken stop)
    {
        try { return await timer.WaitForNextTickAsync(stop); }
        catch (OperationCanceledException) when (stop.IsCancellationRequested) { return false; }
    }

    private static InvalidOperationException ConnectionError(ConnectorReply reply) =>
        new($"The local visualizer rejected the connector request ({(int)reply.Status}, {reply.Error?.Code ?? "unknown"}).");

    private static ConnectorBatch? FitBatch(ConnectorBatch batch, int maxBytes)
    {
        bool Fits() => JsonSerializer.SerializeToUtf8Bytes(batch, ConnectorMessages.Json).Length <= maxBytes;

        if (Fits()) return batch;
        batch = batch with
        {
            Nodes = [.. batch.Nodes.Select(node => node with { TypeName = null, Signature = null, Identity = null })],
            Loss = batch.Loss.Any(x => x.Kind == LossKind.TopologyLimit) ? batch.Loss : [.. batch.Loss, new(LossKind.TopologyLimit)]
        };
        if (batch.StackProfile is { } profile && !Fits())
        {
            batch = batch with
            {
                StackProfile = new([null], [], profile.DroppedSamples + profile.Stacks.Sum(stack => stack.Samples), true)
            };
        }
        if (batch.Runtime is { Events.Length: > 0 } runtime && !Fits())
            batch = batch with { Runtime = runtime with { Events = [], Incomplete = true } };
        if (batch.Relationships.Length > 0 && !Fits())
            batch = batch with { Relationships = [] };
        if (Fits()) return batch;

        // Keep the interval's observed work even when individual identities will not fit.
        const string overflow = "batch-overflow";
        var totals = new List<Observation>();
        foreach (var group in batch.Measurements.GroupBy(x => x.Metric))
        {
            var value = group.Sum(x => x.Value ?? 0);
            var quality = group.Any(x => x.Quality == Quality.Estimated) ? Quality.Estimated : Quality.Exact;
            totals.Add(value > 0 && double.IsFinite(value) && (group.Key != Metric.Calls || value <= 9_007_199_254_740_991)
                ? new(overflow, group.Key, value, quality, false)
                : new(overflow, group.Key, null, Quality.Unavailable, false));
        }
        batch = batch with
        {
            Nodes = totals.Count == 0 ? [] : [new(overflow, NodeKind.Unresolved, "Unresolved (batch size limit)")],
            Measurements = [.. totals]
        };
        if (Fits()) return batch;

        var gap = batch.Loss.Any(loss => loss.Kind == LossKind.SourceGap);
        batch = new(batch.Sequence, batch.StartMs, batch.EndMs, [], [], [],
            gap ? [new(LossKind.SourceGap), new(LossKind.SourceEvents)] : [new(LossKind.SourceEvents)]);
        return Fits() ? batch : null;
    }
}

public sealed class CpuBatchBuffer(long epochMs, ManagedCodeIndex? code = null, bool discoverCalls = false,
    bool profilerCalls = false, bool collectRuntime = false, int settlingDelayMs = 1_600)
{
    private const int MaxBufferedEvents = 12_000;
    private const int MaxNodesPerBatch = 300;
    private const int MaxEdgesPerBatch = 500;
    private readonly object gate = new();
    private readonly List<CpuSample> samples = [];
    private readonly List<CpuStack> stacks = [];
    private readonly List<AllocationSample> allocations = [];
    private readonly List<RuntimeCounterReading> runtimeCounters = [];
    private readonly List<RuntimeEvent> runtimeEvents = [];
    private readonly List<CallCheckpoint> checkpoints = [];
    private readonly Dictionary<long, (string ModuleId, string ModuleName)> probeModules = new();
    private CallCheckpoint? latestCheckpoint;
    private bool callDiscoveryClosed;
    private long newest;
    private long end;
    private long sequence;
    private long dropped;
    private int observedCpuLoss;
    private bool allocationLoss;
    private bool runtimeLoss;

    public void Add(EntryCounters.Checkpoint checkpoint) => Add(CallCollector.FromProbe(checkpoint));

    internal void Add(CallCheckpoint checkpoint)
    {
        lock (gate)
        {
            if ((!profilerCalls && (!discoverCalls || (callDiscoveryClosed && latestCheckpoint is null))) ||
                checkpoint.TimestampMs < epochMs ||
                (latestCheckpoint is { } last && (last.SourceId != checkpoint.SourceId || last.Sequence >= checkpoint.Sequence ||
                    last.TimestampMs >= checkpoint.TimestampMs)))
                return;

            latestCheckpoint = checkpoint;
            if (checkpoints.Count == 64) checkpoints.RemoveAt(0);
            checkpoints.Add(checkpoint);
        }
    }

    public void Add(AllocationSample sample)
    {
        lock (gate)
        {
            if (sample.TimestampMs - epochMs < end || allocations.Count == MaxBufferedEvents)
                allocationLoss = true;
            else
                allocations.Add(sample);
        }
    }

    public void MarkAllocationLoss()
    {
        lock (gate)
            allocationLoss = true;
    }

    public void MarkRuntimeLoss()
    {
        lock (gate)
            runtimeLoss = true;
    }

    public void Add(RuntimeCounterReading reading)
    {
        lock (gate)
        {
            if (reading.TimestampMs - epochMs < end || runtimeCounters.Count >= 64)
                runtimeLoss = true;
            else
                runtimeCounters.Add(reading);
        }
    }

    public void Add(RuntimeEvent entry)
    {
        lock (gate)
        {
            if (entry.TimestampMs - epochMs < end || runtimeEvents.Count >= 128)
                runtimeLoss = true;
            else
                runtimeEvents.Add(entry);
        }
    }

    public void ObserveCpuEventsLost(int total)
    {
        lock (gate)
        {
            if (total <= observedCpuLoss) return;
            dropped += total - observedCpuLoss;
            observedCpuLoss = total;
        }
    }

    public void Add(CpuSample sample)
    {
        lock (gate)
        {
            if (sample.TimestampMs - epochMs < end || samples.Count == MaxBufferedEvents)
                dropped++;
            else
            {
                samples.Add(sample);
                newest = Math.Max(newest, sample.TimestampMs);
            }
        }
    }

    public void Add(CpuStack stack)
    {
        lock (gate)
        {
            if (stack.TimestampMs - epochMs < end || stacks.Count == MaxBufferedEvents)
                dropped++;
            else
                stacks.Add(stack);
        }
    }

    public ConnectorBatch? Take(long now, int cadenceMs, bool runtimeUnavailable = false, bool allocationUnavailable = false)
    {
        CpuSample[] ready;
        CpuStack[] walks;
        AllocationSample[] allocated;
        RuntimeWindow? runtime = null;
        CallCheckpoint? baseline = null, boundary = null, probeIdentity = null;
        bool hasCalls;
        bool allocationsIncomplete;
        long from, through, next, lost;
        lock (gate)
        {
            // Fast ETW samples cannot advance an independent EventPipe stream's delivery deadline.
            var watermark = now - settlingDelayMs - epochMs;
            if (!collectRuntime) watermark = Math.Max(watermark, newest - 150 - epochMs);
            hasCalls = latestCheckpoint is not null;
            if (discoverCalls && !hasCalls && now - epochMs < 3_000)
                return null;

            if (hasCalls)
            {
                // Keep the accepted interval on a checkpoint boundary while the stream can keep up.
                var previous = checkpoints.LastOrDefault(x => x.TimestampMs <= epochMs + end);
                var latestEligible = checkpoints.LastOrDefault(x => x.TimestampMs >= epochMs + end + cadenceMs &&
                    x.TimestampMs <= epochMs + watermark);
                if (latestEligible is not null)
                {
                    watermark = latestEligible.TimestampMs - epochMs;
                    boundary = latestEligible;
                    baseline = previous?.TimestampMs == epochMs + end ? previous :
                        checkpoints.FirstOrDefault(x => x.TimestampMs >= epochMs + end && x.TimestampMs < latestEligible.TimestampMs);
                }
                else
                {
                    watermark -= 750;
                }

                probeIdentity = boundary ?? latestCheckpoint;
            }
            if (watermark - end < cadenceMs)
                return null;

            callDiscoveryClosed = true;
            from = end;
            end = through = watermark;
            var retain = checkpoints.FindLastIndex(x => x.TimestampMs <= epochMs + through);
            if (retain > 0) checkpoints.RemoveRange(0, retain);
            next = ++sequence;
            lost = dropped;
            dropped = 0;
            allocationsIncomplete = allocationLoss || allocationUnavailable;
            allocationLoss = false;
            ready = [.. samples.Where(x => x.TimestampMs - epochMs < through)];
            walks = [.. stacks.Where(x => x.TimestampMs - epochMs < through)];
            allocated = [.. allocations.Where(x => x.TimestampMs - epochMs < through)];
            samples.RemoveAll(x => x.TimestampMs - epochMs < through);
            stacks.RemoveAll(x => x.TimestampMs - epochMs < through);
            allocations.RemoveAll(x => x.TimestampMs - epochMs < through);
            if (collectRuntime)
            {
                runtime = new([.. runtimeCounters.Where(x => x.TimestampMs - epochMs < through)
                    .Select(x => x with { TimestampMs = x.TimestampMs - epochMs })], runtimeLoss || runtimeUnavailable,
                    [.. runtimeEvents.Where(x => x.TimestampMs - epochMs < through)
                        .Select(x => x with { TimestampMs = x.TimestampMs - epochMs })]);
                runtimeCounters.RemoveAll(x => x.TimestampMs - epochMs < through);
                runtimeEvents.RemoveAll(x => x.TimestampMs - epochMs < through);
                runtimeLoss = false;
            }
        }

        var nodes = new Dictionary<string, GraphNode>(StringComparer.Ordinal);
        var edges = new HashSet<GraphRelationship>();
        var totals = new Dictionary<(string Node, Metric Metric), double>();
        var unattributed = new HashSet<Metric>();
        var truncated = code?.Truncated == true;
        var calls = new List<Observation>();
        var callsIncomplete = false;
        if (!profilerCalls) AddCalls();
        foreach (var sample in ready)
            AddValue(sample.Method, Metric.Cpu, sample.CpuMilliseconds);
        foreach (var sample in allocated)
            AddValue(sample.Address is { } address ? code?.Resolve(address) : null, Metric.Allocation, sample.Bytes);

        void AddCalls()
        {
            if (probeIdentity is null)
            {
                callsIncomplete = profilerCalls;
                return;
            }
            var deltas = CallCollector.Deltas(baseline, boundary).ToDictionary(x => x.MethodId);
            var windowComplete = baseline?.TimestampMs == epochMs + from;
            callsIncomplete = !windowComplete || (!profilerCalls && deltas.Count != probeIdentity.Entries.Length);
            foreach (var entry in probeIdentity.Entries)
            {
                if (IncludeProbe(entry) is not { } id)
                {
                    if (!profilerCalls) callsIncomplete = true;
                    continue;
                }

                var hasDelta = deltas.TryGetValue(entry.MethodId, out var delta);
                var complete = !callsIncomplete && (delta?.Complete ?? false);
                calls.Add(hasDelta && (delta!.Count > 0 || complete)
                    ? new(id, Metric.Calls, delta!.Count, Quality.Exact, complete)
                    : new(id, Metric.Calls, null, Quality.Unavailable, false));
            }
        }

        void AddValue(CpuMethod? method, Metric metric, double value)
        {
            var id = method is not null ? Include(method) : null;
            if (id is null)
            {
                id = metric == Metric.Cpu ? "unmapped-cpu" : "unmapped-allocation";
                nodes.TryAdd(id, new(id, NodeKind.Unresolved, metric == Metric.Cpu ? "Unresolved CPU" : "Unresolved allocations"));
                unattributed.Add(metric);
            }

            var key = (id, metric);
            totals[key] = totals.GetValueOrDefault(key) + value;
        }

        var stackStore = new WindowStacks();
        foreach (var walk in walks)
        {
            var path = new string?[walk.Frames.Length];
            for (var i = 0; i < walk.Frames.Length; i++)
                path[i] = walk.Frames[^(i + 1)] is { } method ? Include(method) : null;
            stackStore.Add(path);
            for (var i = 1; i < path.Length; i++)
            {
                if (path[i - 1] is not { } fromId || path[i] is not { } toId) continue;

                if (edges.Count < MaxEdgesPerBatch)
                    edges.Add(new(fromId, toId, Evidence.StackAdjacency));
                else
                    truncated = true;
            }
        }
        if (profilerCalls) AddCalls();

        var loss = new List<MeasurementLoss>();
        if (lost > 0)
            loss.Add(new(LossKind.SourceEvents, Metric.Cpu, lost));
        if (allocationsIncomplete)
            loss.Add(new(LossKind.SourceEvents, Metric.Allocation));
        if (callsIncomplete)
            loss.Add(new(LossKind.SourceEvents, Metric.Calls));
        if (truncated)
            loss.Add(new(LossKind.TopologyLimit));
        foreach (var metric in unattributed)
            loss.Add(new(LossKind.UnresolvedAttribution, metric));

        var observations = totals.Select(x => new Observation(x.Key.Node, x.Key.Metric, x.Value, Quality.Estimated,
            x.Key.Metric == Metric.Allocation ? !allocationsIncomplete : lost == 0)).ToArray();
        var profile = walks.Length > 0 ? stackStore.Build(lost > 0 || truncated) : null;
        var allocationProfile = collectRuntime ? SummarizeAllocationTypes(allocated, allocationsIncomplete) : null;
        return new(next, from, through, [.. nodes.Values], [.. edges], [.. observations, .. calls], [.. loss], runtime,
            profile, allocationProfile);

        string? Include(CpuMethod method)
        {
            if (probeModules.TryGetValue(method.MethodId, out var probe))
                return IncludeMethod(probe.ModuleId, probe.ModuleName, method.MethodId, method.Name, method.Library, method);

            var moduleName = method.ModuleName ?? (string.IsNullOrWhiteSpace(method.TypeName)
                ? "Managed module" : method.TypeName.Split('.')[0]);
            return IncludeMethod($"{method.ModuleId:x}", moduleName, method.MethodId, method.Name, method.Library, method);
        }

        string? IncludeProbe(CallReading entry)
        {
            if (entry.RuntimeModuleId is { } module)
            {
                var resolved = code?.FindMethod(entry.MethodId);
                return IncludeMethod($"{module:x}", entry.ModuleName, entry.MethodId,
                    resolved?.Name ?? entry.MethodName, resolved?.Library, resolved);
            }
            if (probeModules.TryGetValue(entry.MethodId, out var probe))
                return IncludeMethod(probe.ModuleId, probe.ModuleName, entry.MethodId, entry.MethodName, null);

            if (code?.FindMethod(entry.MethodId) is { } method)
                return Include(method);

            var moduleId = $"probe-{entry.ModuleVersion:N}";
            if (probeModules.Count < EntryCounters.MaxMethods)
                probeModules.Add(entry.MethodId, (moduleId, entry.ModuleName));
            return IncludeMethod(moduleId, entry.ModuleName, entry.MethodId, entry.MethodName, null);
        }

        string? IncludeMethod(string moduleKey, string moduleName, long methodId, string methodName, string? library,
            CpuMethod? metadata = null)
        {
            var moduleId = $"module-{moduleKey}";
            var id = $"method-{moduleKey}-{methodId:x}";
            if (nodes.ContainsKey(id))
                return id;
            if (nodes.Count >= MaxNodesPerBatch - 2)
            {
                truncated = true;
                return null;
            }

            nodes.TryAdd(moduleId, new(moduleId, NodeKind.Module, ShortLabel(moduleName), Library: library));
            var methodLabel = string.IsNullOrWhiteSpace(methodName) ? id : methodName;
            nodes.Add(id, new(id, NodeKind.Method, ShortLabel(methodLabel), moduleId,
                TypeName: BoundedMetadata(metadata?.TypeName, 512), Signature: BoundedMetadata(metadata?.Signature, 1_024),
                Identity: metadata is not null ? code?.Identity(metadata) : null));
            return id;
        }
    }

    private static string ShortLabel(string value) => value.Length > 96 ? value[..96] : value;
    private static string? BoundedMetadata(string? value, int limit) =>
        string.IsNullOrWhiteSpace(value) || value.Length > limit ? null : value;

    private static AllocationProfile SummarizeAllocationTypes(AllocationSample[] samples, bool incomplete)
    {
        var byType = new Dictionary<string, double>(StringComparer.Ordinal);
        double unresolved = 0, other = 0;
        foreach (var sample in samples)
        {
            if (sample.Bytes <= 0) continue;
            if (BoundedMetadata(sample.TypeName, 256) is not { } name) unresolved += sample.Bytes;
            else if (byType.Count < 256 || byType.ContainsKey(name))
                byType[name] = byType.GetValueOrDefault(name) + sample.Bytes;
            else other += sample.Bytes;
        }
        var types = byType.OrderByDescending(row => row.Value).ThenBy(row => row.Key, StringComparer.Ordinal).ToArray();
        return new([.. types.Take(24).Select(row => new AllocationTypeReading(row.Key, row.Value))],
            unresolved, other + types.Skip(24).Sum(row => row.Value), incomplete);
    }
}
