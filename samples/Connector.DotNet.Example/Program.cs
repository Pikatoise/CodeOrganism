using CodeOrganism.Protocol;

if (args is not [var address] || !Uri.TryCreate(address, UriKind.Absolute, out var origin))
{
    Console.Error.WriteLine("Usage: Connector.DotNet.Example <HTTP loopback origin>");
    return 2;
}

var token = Environment.GetEnvironmentVariable("CODEORGANISM_PRODUCER_TOKEN");
if (string.IsNullOrWhiteSpace(token))
{
    Console.Error.WriteLine("Set CODEORGANISM_PRODUCER_TOKEN to the host's producer credential.");
    return 2;
}

using var lifetime = new CancellationTokenSource(TimeSpan.FromSeconds(15));
try
{
    using var client = new ConnectorClient(origin, token);
    var descriptor = await client.DiscoverAsync(lifetime.Token);
    if (descriptor is not null && !descriptor.Versions.Contains(ConnectorMessages.Version))
        throw new InvalidOperationException("The host does not support connector v1.");

    var registration = await client.RegisterAsync(new(Guid.NewGuid().ToString("N"), ConnectorMessages.Version,
        new("csharp-example", "C# example"), [new(Metric.Cpu, "ms", "synthetic", Quality.Estimated)]), lifetime.Token);
    var session = registration.Session ?? throw new InvalidOperationException($"Registration failed ({registration.Error?.Code}).");
    var reason = EndReason.ProducerError;
    try
    {
        var reply = await client.PublishAsync(session.SessionId, new(1, 0, 1_000,
            [new("example", NodeKind.Module, "Example"), new("work", NodeKind.Method, "Synthetic work", "example")],
            [], [new("work", Metric.Cpu, 250, Quality.Estimated, true)], []), lifetime.Token);
        if (!reply.IsSuccess) throw new InvalidOperationException($"Publish failed ({reply.Error?.Code}).");
        Console.WriteLine($"Published one synthetic CPU reading to {session.SessionId}.");
        reason = EndReason.Detached;
        return 0;
    }
    finally
    {
        using var end = new CancellationTokenSource(TimeSpan.FromSeconds(3));
        await client.EndAsync(session.SessionId, new(reason), end.Token);
    }
}
catch (Exception error) when (error is ArgumentException or InvalidOperationException or HttpRequestException or OperationCanceledException)
{
    Console.Error.WriteLine(error.Message);
    return 1;
}
