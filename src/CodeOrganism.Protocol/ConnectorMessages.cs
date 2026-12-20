using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace CodeOrganism.Protocol;

public enum Metric { Cpu, Allocation, Calls }
public enum Quality { Estimated, Exact, Unavailable }
public enum NodeKind { Module, Method, Unresolved }
public enum Evidence { StackAdjacency, InstrumentedCall }
public enum LossKind { SourceEvents, SourceGap, UnresolvedAttribution, TopologyLimit }
public enum EndReason { Detached, TargetExited, ProducerError }
public enum RuntimeCounter
{
    Exceptions, Gen0Collections, Gen1Collections, Gen2Collections, GcPauseMs, HeapBytes,
    ThreadPoolQueue, ThreadPoolThreads, MonitorContentions, ThreadPoolCompletedItems
}

public sealed record ConnectorSource(string Id, string Label, string? Target = null);
public sealed record MetricCapability(Metric Metric, string Unit, string Method, Quality Quality);
public sealed record Registration(string RequestId, int Version, ConnectorSource Source, MetricCapability[] Capabilities);
public sealed record ConnectorLimits(int MaxBatchBytes, int MaxNodes, int MaxRelationships, int MinIntervalMs, int InactivityMs);
public sealed record RegisteredSession(string SessionId, ConnectorLimits Limits);
public sealed record EndSession(EndReason Reason);
public sealed record ConnectorError(string Code, string Message);
public sealed record ConnectorMetric(Metric Metric, string Unit, Quality[] Qualities);
public sealed record ConnectorDescriptor(int[] Versions, ConnectorMetric[] Metrics, ConnectorLimits Limits);

public sealed record GraphNode(string Id, NodeKind Kind, string Label, string? ParentId = null, string? Library = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? TypeName = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Signature = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] MethodIdentity? Identity = null);
public sealed record MethodIdentity(string Assembly, string AssemblyVersion, string Culture, string PublicKeyToken,
    Guid ModuleVersionId, int MetadataToken, string TypeName, string Name, string Signature, int GenericArity);
public sealed record GraphRelationship(string SourceId, string TargetId, Evidence Evidence);
public sealed record Observation(string NodeId, Metric Metric, double? Value, Quality Quality, bool Complete);
public sealed record MeasurementLoss(LossKind Kind, Metric? Metric = null, long? Count = null);
public sealed record RuntimeCounterReading(RuntimeCounter Counter, long TimestampMs, double Value, double? IntervalMs = null);
public enum RuntimeEventKind { GcStarted, GcFinished, GcPause, MonitorWait }
public sealed record RuntimeEvent(RuntimeEventKind Kind, long TimestampMs, double? DurationMs = null);
public sealed record RuntimeWindow(RuntimeCounterReading[] Readings, bool Incomplete,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] RuntimeEvent[]? Events = null);
public sealed record WeightedStack(int[] Frames, int Samples);
public sealed record StackProfile(string?[] FrameIds, WeightedStack[] Stacks, int DroppedSamples, bool Incomplete);
public sealed record AllocationTypeReading(string TypeName, double Bytes);
public sealed record AllocationProfile(AllocationTypeReading[] Types, double UnresolvedBytes, double OtherBytes, bool Incomplete);
public sealed record ConnectorBatch(
    long Sequence,
    long StartMs,
    long EndMs,
    GraphNode[] Nodes,
    GraphRelationship[] Relationships,
    Observation[] Measurements,
    MeasurementLoss[] Loss,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] RuntimeWindow? Runtime = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] StackProfile? StackProfile = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] AllocationProfile? AllocationProfile = null);

public static class ConnectorMessages
{
    public const int Version = 1;
    public const int MaxStackFrames = 128;
    public const int MaxStackPaths = 256;
    public const int MaxStackReferences = 4_096;
    private const long MaxSafeInteger = 9_007_199_254_740_991;

    public static JsonSerializerOptions Json { get; } = new(JsonSerializerDefaults.Web)
    {
        NumberHandling = JsonNumberHandling.Strict,
        RespectRequiredConstructorParameters = true,
        RespectNullableAnnotations = true,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower, allowIntegerValues: false) }
    };

    public static ConnectorMetric[] DescribeMetrics() =>
        [.. Enum.GetValues<Metric>().Select(metric => new ConnectorMetric(metric, UnitFor(metric)!, [Quality.Estimated, Quality.Exact]))];

    public static string? Validate(Registration registration)
    {
        if (registration.Version != Version)
            return "unsupported-version";

        if (!HasText(registration.RequestId) || registration.Source is not { } source ||
            !HasText(source.Id) || !HasText(source.Label) || registration.Capabilities is not { Length: > 0 })
            return "invalid-registration";

        var declared = new HashSet<Metric>();
        foreach (var capability in registration.Capabilities)
        {
            if (capability is null || !HasText(capability.Method) ||
                UnitFor(capability.Metric) is not { } unit || capability.Unit != unit ||
                capability.Quality is not (Quality.Estimated or Quality.Exact) ||
                !declared.Add(capability.Metric))
                return "invalid-capability";
        }

        return null;
    }

    public static string? Validate(ConnectorBatch batch)
    {
        if (batch.Sequence is < 1 or > MaxSafeInteger ||
            batch.StartMs < 0 || batch.EndMs <= batch.StartMs || batch.EndMs > MaxSafeInteger ||
            batch.Nodes is null || batch.Relationships is null || batch.Measurements is null || batch.Loss is null)
            return "invalid-batch";

        var nodes = new HashSet<string>(StringComparer.Ordinal);
        foreach (var node in batch.Nodes)
        {
            if (!IsValidNode(node) || !nodes.Add(node.Id))
                return "invalid-node";
        }

        var relationships = new HashSet<GraphRelationship>();
        foreach (var relationship in batch.Relationships)
        {
            if (relationship is null || !HasText(relationship.SourceId) || !HasText(relationship.TargetId) ||
                !Enum.IsDefined(relationship.Evidence) || !relationships.Add(relationship))
                return "invalid-relationship";
        }

        var observations = new HashSet<(string NodeId, Metric Metric)>();
        foreach (var observation in batch.Measurements)
        {
            if (!IsValidObservation(observation))
                return "invalid-measurement";

            if (!observations.Add((observation.NodeId, observation.Metric)))
                return "duplicate-measurement";
        }

        foreach (var loss in batch.Loss)
        {
            if (loss is null || !Enum.IsDefined(loss.Kind) ||
                (loss.Metric is { } metric && !Enum.IsDefined(metric)) ||
                loss.Count is < 0 or > MaxSafeInteger)
                return "invalid-loss";
        }

        if (batch.Runtime is { } runtime && (runtime.Readings is not { Length: <= 64 } ||
            runtime.Readings.Any(row => row is null || !Enum.IsDefined(row.Counter) ||
                row.TimestampMs < batch.StartMs || row.TimestampMs >= batch.EndMs ||
                !double.IsFinite(row.Value) || row.Value < 0 ||
                row.IntervalMs is { } interval && (!double.IsFinite(interval) || interval <= 0))))
            return "invalid-runtime-window";
        if (batch.Runtime?.Events is { } events && (events.Length > 128 || events.Any(row => row is null ||
            !Enum.IsDefined(row.Kind) || row.TimestampMs < batch.StartMs || row.TimestampMs >= batch.EndMs ||
            (row.Kind is RuntimeEventKind.GcPause or RuntimeEventKind.MonitorWait
                ? row.DurationMs is not { } duration || !double.IsFinite(duration) || duration <= 0
                : row.DurationMs is not null))))
            return "invalid-runtime-window";

        if (batch.StackProfile is { } profile &&
            (profile.FrameIds is not { Length: > 0 and <= MaxStackReferences } || profile.FrameIds[0] is not null ||
            profile.DroppedSamples < 0 || profile.Stacks is not { Length: <= MaxStackPaths } ||
            profile.Stacks.Any(stack => stack is null || stack.Samples <= 0 || stack.Frames is not { Length: > 0 and <= MaxStackFrames } ||
                stack.Frames.Any(frame => frame < 0 || frame >= profile.FrameIds.Length)) ||
            profile.Stacks.Sum(stack => stack.Frames.Length) > MaxStackReferences))
            return "invalid-stack-profile";

        if (batch.AllocationProfile is { } allocation &&
            (!FiniteNonNegative(allocation.UnresolvedBytes) || !FiniteNonNegative(allocation.OtherBytes) ||
             allocation.Types is not { Length: <= 24 } || allocation.Types.Any(row => row is null ||
                 !Bounded(row.TypeName, 256) || !FiniteNonNegative(row.Bytes))))
            return "invalid-allocation-profile";

        return null;
    }

    private static string? UnitFor(Metric metric) => metric switch
    {
        Metric.Cpu => "ms",
        Metric.Allocation => "byte",
        Metric.Calls => "count",
        _ => null
    };

    private static bool IsValidNode([NotNullWhen(true)] GraphNode? node)
    {
        if (node is null || !HasText(node.Id) || !HasText(node.Label) || node.Id == node.ParentId ||
            node.TypeName is { Length: > 512 } || node.Signature is { Length: > 1_024 })
            return false;
        if (node.Identity is { } identity &&
            (node.Kind != NodeKind.Method || identity.ModuleVersionId == Guid.Empty ||
             (identity.MetadataToken & unchecked((int)0xff000000)) != 0x06000000 ||
             (identity.MetadataToken & 0xffffff) == 0 || identity.GenericArity is < 0 or > 1_024 ||
             !Bounded(identity.Assembly, 512) || !Bounded(identity.AssemblyVersion, 64) ||
             !Bounded(identity.TypeName, 512) || !Bounded(identity.Name, 512) || !Bounded(identity.Signature, 1_024) ||
             identity.Culture is null or { Length: > 64 } || identity.PublicKeyToken is null or { Length: > 16 }))
            return false;

        return node.Kind switch
        {
            NodeKind.Module => node.ParentId is null,
            NodeKind.Method => HasText(node.ParentId),
            NodeKind.Unresolved => node.ParentId is null || HasText(node.ParentId),
            _ => false
        };
    }

    private static bool IsValidObservation([NotNullWhen(true)] Observation? observation)
    {
        if (observation is null || !HasText(observation.NodeId) || !Enum.IsDefined(observation.Metric))
            return false;

        if (observation.Quality == Quality.Unavailable)
            return observation.Value is null && !observation.Complete;

        if (observation.Quality is not (Quality.Estimated or Quality.Exact) ||
            observation.Value is not { } value || !double.IsFinite(value) ||
            value < 0 || (value == 0 && !observation.Complete))
            return false;

        return observation.Metric != Metric.Calls || (value == Math.Truncate(value) && value <= MaxSafeInteger);
    }

    private static bool HasText(string? value) => !string.IsNullOrWhiteSpace(value);
    private static bool Bounded(string? value, int max) => value is not null && value.Length <= max && HasText(value);
    private static bool FiniteNonNegative(double value) => double.IsFinite(value) && value >= 0;
}
