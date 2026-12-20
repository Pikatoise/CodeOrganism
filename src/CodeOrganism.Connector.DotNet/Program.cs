using System.ComponentModel;
using System.Diagnostics;
using System.Text.Json;
using CodeOrganism.Connector.DotNet;
using CodeOrganism.Protocol;

if (args is ["convert-nettrace", var input, var output])
{
    try
    {
        NetTraceConverter.Convert(input, output);
        Console.WriteLine($"Open {output} in Recording to inspect sampled thread time.");
        return 0;
    }
    catch (Exception error) when (error is not OutOfMemoryException)
    {
        Console.Error.WriteLine($"Trace conversion failed: {error.Message}");
        return 1;
    }
}

if (args is ["list-targets"])
{
    if (!OperatingSystem.IsWindows())
        return 2;
    Console.WriteLine(JsonSerializer.Serialize(AttachSession.Discover(), ConnectorMessages.Json));
    return 0;
}

if (args is ["attach-stdio"])
    return OperatingSystem.IsWindows() ? await AttachSession.SuperviseAsync() : 2;

if (args is ["probe-scheduler", var schedulerPid, var schedulerDuration, ..] &&
    (args.Length == 3 || args.Length == 4 && args[3] == "--methods") &&
    int.TryParse(schedulerPid, out var scheduledTarget) && scheduledTarget > 0 &&
    int.TryParse(schedulerDuration, out var schedulingSeconds) && schedulingSeconds is >= 1 and <= 30)
{
    try
    {
        using var target = Process.GetProcessById(scheduledTarget);
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(schedulingSeconds));
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; stop.Cancel(); };
        var result = SchedulerCollector.Capture(target.Id, target.StartTime.ToUniversalTime(), stop.Token,
            includeMethods: args.Length == 4);
        Console.WriteLine(JsonSerializer.Serialize(result, JsonSerializerOptions.Web));
        return 0;
    }
    catch (Exception error) when (error is UnauthorizedAccessException or Win32Exception or InvalidOperationException or
        ArgumentException or PlatformNotSupportedException)
    {
        Console.Error.WriteLine($"Scheduler probe failed: {error.Message}");
        return 1;
    }
}

if (args is ["probe-linux-scheduler", var threadPid, var threadDuration] &&
    int.TryParse(threadPid, out var threadTarget) && threadTarget > 0 &&
    int.TryParse(threadDuration, out var threadSeconds) && threadSeconds is >= 1 and <= 30)
{
    try
    {
        using var target = Process.GetProcessById(threadTarget);
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(threadSeconds + 8));
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; stop.Cancel(); };
        var report = await LinuxSchedulerProbe.CaptureAsync(target, threadSeconds, stop.Token);
        Console.WriteLine(JsonSerializer.Serialize(report, JsonSerializerOptions.Web));
        return 0;
    }
    catch (Exception error) when (error is UnauthorizedAccessException or IOException or Win32Exception or
        InvalidOperationException or ArgumentException or PlatformNotSupportedException or OperationCanceledException)
    {
        Console.Error.WriteLine($"Linux scheduler probe failed: {error.Message}");
        return 1;
    }
}

if (args is ["probe-linux-methods", var profilePid, var profileDuration] &&
    int.TryParse(profilePid, out var profileTarget) && profileTarget > 0 &&
    int.TryParse(profileDuration, out var profileSeconds) && profileSeconds is >= 1 and <= 30)
{
    try
    {
        using var target = Process.GetProcessById(profileTarget);
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(profileSeconds + 8));
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; stop.Cancel(); };
        var result = await LinuxMethodProfiler.CaptureAsync(target, profileSeconds, stop.Token);
        Console.WriteLine(JsonSerializer.Serialize(new { source = LinuxMethodProfiler.MeasurementMethod, result },
            JsonSerializerOptions.Web));
        return 0;
    }
    catch (Exception error) when (error is UnauthorizedAccessException or IOException or Win32Exception or
        InvalidOperationException or ArgumentException or PlatformNotSupportedException or OperationCanceledException)
    {
        Console.Error.WriteLine($"Linux method probe failed: {error.Message}");
        return 1;
    }
}

if (args is ["publish-linux-methods", var methodPid, var methodOrigin, var methodDuration] &&
    int.TryParse(methodPid, out var methodTarget) && methodTarget > 0 &&
    Uri.TryCreate(methodOrigin, UriKind.Absolute, out var methodHost) &&
    int.TryParse(methodDuration, out var methodSeconds) && methodSeconds is >= 1 and <= 30)
{
    try
    {
        using var target = Process.GetProcessById(methodTarget);
        using var client = new ConnectorClient(methodHost, await Console.In.ReadLineAsync() ?? "");
        using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(methodSeconds + 10));
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; stop.Cancel(); };
        await ObservationPublisher.RunAsync(client, target.Id, target.StartTime.ToUniversalTime(), stop.Token,
            async (_, publish, active) =>
            {
                var result = await LinuxMethodProfiler.CaptureAsync(target, methodSeconds, active);
                await publish(LinuxMethodProfiler.ToBatch(result), active);
                return new(result.Samples, 0, result.Incomplete ? 1 : 0, false, false);
            }, cpuMeasurementMethod: LinuxMethodProfiler.MeasurementMethod);
        return 0;
    }
    catch (Exception error) when (error is UnauthorizedAccessException or IOException or Win32Exception or
        InvalidOperationException or ArgumentException or PlatformNotSupportedException or OperationCanceledException)
    {
        Console.Error.WriteLine($"Linux method collection failed: {error.Message}");
        return 1;
    }
}

if (args is ["etw-worker", var pipe, var nonce, var pidArg, var ticksArg, var cadenceArg, var supervisorArg] &&
    int.TryParse(pidArg, out var workerPid) && long.TryParse(ticksArg, out var workerTicks) &&
    workerTicks > 0 && workerTicks <= DateTime.MaxValue.Ticks &&
    int.TryParse(cadenceArg, out var workerCadence) && int.TryParse(supervisorArg, out var supervisorPid))
    return OperatingSystem.IsWindows()
        ? await EtwWorker.RunAsync(pipe, nonce, workerPid, new DateTime(workerTicks, DateTimeKind.Utc), workerCadence, supervisorPid)
        : 2;

if (args is [("publish-cpu" or "publish-linux") and var command, var targetText, var originText, var durationText] &&
    int.TryParse(targetText, out var targetPid) && targetPid > 0 &&
    Uri.TryCreate(originText, UriKind.Absolute, out var origin) &&
    int.TryParse(durationText, out var duration) && duration is >= 3 and <= 120)
{
    var linux = command == "publish-linux";
    if (linux ? !OperatingSystem.IsLinux() : !OperatingSystem.IsWindows())
    {
        Console.Error.WriteLine(linux ? "publish-linux requires Linux." : "publish-cpu requires Windows ETW.");
        return 2;
    }
    // Read the ephemeral credential from the supervisor's pipe.
    var token = await Console.In.ReadLineAsync();
    try
    {
        using var target = Process.GetProcessById(targetPid);
        using var client = new ConnectorClient(origin, token ?? "");
        using var lifetime = new CancellationTokenSource(TimeSpan.FromSeconds(duration));
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; lifetime.Cancel(); };
        var result = await ObservationPublisher.RunAsync(client, targetPid, target.StartTime.ToUniversalTime(), lifetime.Token,
            linux ? (cadence, publish, stop) => LinuxProcessCollector.CollectAsync(target, cadence, publish, stop) : null,
            includeAllocations: linux, cpuMeasurementMethod: linux ? LinuxProcessCollector.MeasurementMethod : "windows-etw-on-cpu-sampling");
        Console.WriteLine(linux ? JsonSerializer.Serialize(new { targetExited = result.TargetExited, scope = "process" })
            : JsonSerializer.Serialize(result, JsonSerializerOptions.Web));
        return 0;
    }
    catch (Exception error) when (error is UnauthorizedAccessException or Win32Exception or InvalidOperationException or ArgumentException)
    {
        Console.Error.WriteLine($"Collection failed: {error.Message}");
        return 1;
    }
    catch (OperationCanceledException)
    {
        return 0;
    }
}

if (args is not ["probe-cpu", var pidText, var secondsText] ||
    !int.TryParse(pidText, out var pid) || pid <= 0 ||
    !int.TryParse(secondsText, out var seconds) || seconds is < 1 or > 30)
{
    Console.Error.WriteLine("Usage: CodeOrganism.Connector.DotNet probe-cpu <pid> <seconds from 1 to 30>");
    Console.Error.WriteLine("   or: CodeOrganism.Connector.DotNet convert-nettrace <input.nettrace> <output.speedscope.json>");
    Console.Error.WriteLine("   or: CodeOrganism.Connector.DotNet publish-cpu <pid> <loopback-origin> <seconds from 3 to 120>");
    Console.Error.WriteLine("   or: CodeOrganism.Connector.DotNet publish-linux <pid> <loopback-origin> <seconds from 3 to 120>");
    Console.Error.WriteLine("   or: CodeOrganism.Connector.DotNet probe-scheduler <pid> <seconds from 1 to 30> [--methods]");
    Console.Error.WriteLine("   or: CodeOrganism.Connector.DotNet probe-linux-methods <pid> <seconds from 1 to 30>");
    Console.Error.WriteLine("   or: CodeOrganism.Connector.DotNet probe-linux-scheduler <pid> <seconds from 1 to 30>");
    Console.Error.WriteLine("   or: CodeOrganism.Connector.DotNet publish-linux-methods <pid> <loopback-origin> <seconds from 1 to 30>");
    return 2;
}

try
{
    using var target = Process.GetProcessById(pid);
    using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
    var methods = new Dictionary<string, double>();
    var maxDispatchMs = 0L;
    var result = CpuCollector.Capture(pid, target.StartTime.ToUniversalTime(), sample =>
    {
        var name = sample.Method is { } method ? $"{method.TypeName}.{method.Name}" : "(unresolved)";
        methods[name] = methods.GetValueOrDefault(name) + sample.CpuMilliseconds;
        var dispatchMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - sample.TimestampMs;
        maxDispatchMs = Math.Max(dispatchMs, maxDispatchMs);
    }, stop.Token);

    Console.WriteLine(JsonSerializer.Serialize(new { result, maxDispatchMs, methods }, JsonSerializerOptions.Web));
    return 0;
}
catch (Exception error) when (error is UnauthorizedAccessException or Win32Exception or InvalidOperationException or ArgumentException)
{
    Console.Error.WriteLine($"CPU probe failed: {error.Message}");
    return 1;
}
