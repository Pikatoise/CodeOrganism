using System.Text.Json.Serialization;

namespace CodeOrganism.Protocol;

public sealed record ProcessTarget(int Pid, string Name, DateTime StartedUtc);
public sealed record AttachTarget(int Pid, DateTime? StartedUtc = null, bool ProfileCalls = false, bool CpuOnly = false,
    CallProfileScope? CallScope = null)
{
    [JsonIgnore]
    public bool HasValidCallScope => ProfileCalls ? !CpuOnly && CallScope is { IsValid: true } : CallScope is null;
}

public sealed record CallProfileScope(string AssemblyFile, string? TypeName = null, Guid? ModuleVersion = null,
    int? MethodToken = null, int DurationSeconds = 30)
{
    [JsonIgnore]
    public bool IsValid =>
        AssemblyFile is { Length: > 4 and < 260 } &&
        AssemblyFile.EndsWith(".dll", StringComparison.OrdinalIgnoreCase) &&
        AssemblyFile.All(c => !char.IsControl(c) && c is not ('<' or '>' or ':' or '"' or '/' or '\\' or '|' or '?' or '*')) &&
        (TypeName is null || TypeName is { Length: > 0 and < 512 } && !TypeName.Any(char.IsControl)) &&
        (MethodToken is null || MethodToken is > 0x06000000 and <= 0x06ffffff && ModuleVersion is not null) &&
        ModuleVersion != Guid.Empty && DurationSeconds is >= 1 and <= 120;
}

public sealed record CallProfileCoverage(int Eligible, int Instrumented, int Partial, int Skipped, int Pending,
    bool LimitReached, bool Stopped);

public sealed record LocalAttachRequest(AttachTarget Target, string Origin, string ProducerToken);
public sealed record LocalAttachStatus(string State, string? Reason = null, int? Pid = null, string? CallsReason = null,
    CallProfileCoverage? CallCoverage = null);
