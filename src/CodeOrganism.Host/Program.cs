using System.ComponentModel;
using System.Diagnostics;
using System.Net;
using CodeOrganism.Host;
using CodeOrganism.Protocol;
using Microsoft.Extensions.FileProviders;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;

const string openBrowserOption = "--open-browser";
var grantExternal = args.Contains(ConnectorAuthorization.GrantOption, StringComparer.Ordinal);
var openBrowser = args.Contains(openBrowserOption, StringComparer.Ordinal);
var builder = WebApplication.CreateBuilder(args
    .Where(arg => arg != ConnectorAuthorization.GrantOption && arg != openBrowserOption).ToArray());
var containerPort = Environment.GetEnvironmentVariable("CODEORGANISM_CONTAINER_PORT");
var port = 0;
if (containerPort is not null && (!int.TryParse(containerPort, out port) || port is < 1024 or > 65535))
    throw new InvalidOperationException("CODEORGANISM_CONTAINER_PORT must be a port from 1024 to 65535.");
builder.WebHost.ConfigureKestrel(options =>
{
    if (containerPort is null) options.Listen(IPAddress.Loopback, 0);
    else options.ListenAnyIP(port);
});

var limits = new ConnectorLimits(256 * 1024, 12_000, 36_000, 100, 10_000);
var configuredToken = Environment.GetEnvironmentVariable(ConnectorAuthorization.TokenEnvironmentVariable);
if (containerPort is not null && grantExternal && string.IsNullOrWhiteSpace(configuredToken))
{
    Console.Error.WriteLine($"Set {ConnectorAuthorization.TokenEnvironmentVariable} to authorize an external connector in a container.");
    Environment.ExitCode = 2;
    return;
}
var credential = new ConnectorAuthorization(grantExternal, configuredToken);
if (credential.GeneratedExternalToken is { } externalToken)
    Console.WriteLine($"External producer credential: {externalToken}");
builder.Services.AddSingleton(new SessionStore(TimeProvider.System, limits));

var app = builder.Build();
app.Use(async (context, next) =>
{
    var request = context.Request;
    var origin = $"http://127.0.0.1:{context.Connection.LocalPort}";
    if (!string.Equals(request.Host.Value, $"127.0.0.1:{context.Connection.LocalPort}", StringComparison.Ordinal) ||
        (request.Headers.TryGetValue("Origin", out var claimedOrigin) && claimedOrigin != origin) ||
        request.Headers["Sec-Fetch-Site"] == "cross-site")
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }

    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
    await next(context);
});

var configuredAssets = Environment.GetEnvironmentVariable("CODEORGANISM_WEB_ROOT");
var candidates = new[]
{
    configuredAssets,
    Path.Combine(AppContext.BaseDirectory, "wwwroot"),
    Path.Combine(app.Environment.ContentRootPath, "src", "web", "dist"),
    Path.Combine(app.Environment.ContentRootPath, "..", "web", "dist"),
    app.Environment.WebRootPath
};
var webAssets = candidates.FirstOrDefault(path => path is not null && File.Exists(Path.Combine(path, "index.html")));
if (webAssets is not null)
{
    var assets = new PhysicalFileProvider(Path.GetFullPath(webAssets));
    app.Lifetime.ApplicationStopped.Register(assets.Dispose);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = assets });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = assets });
}

app.MapGet("/health", () => Results.Ok());
var store = app.Services.GetRequiredService<SessionStore>();
new ConnectorEndpoints(store, limits, credential).Map(app);
var supervisor = new FirstPartyConnector(FirstPartyConnector.FindExecutable(app.Environment), credential.FirstPartyToken, store);
new LocalViewControl(supervisor).Map(app);
app.Lifetime.ApplicationStopping.Register(supervisor.Detach);
app.MapGet("/api/view/v1/events", (HttpContext context) =>
    SnapshotStream.WriteAsync(context, store, app.Lifetime.ApplicationStopping));
if (openBrowser)
{
    app.Lifetime.ApplicationStarted.Register(() =>
    {
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>();
        var address = addresses?.Addresses.FirstOrDefault(value => value.StartsWith("http://127.0.0.1:", StringComparison.Ordinal));
        if (address is null) return;

        try { Process.Start(new ProcessStartInfo(address) { UseShellExecute = true })?.Dispose(); }
        catch (Exception error) when (error is Win32Exception or InvalidOperationException)
        {
            app.Logger.LogWarning("Open {Address} in your browser. The system could not open it automatically.", address);
        }
    });
}

try { await app.RunAsync(); }
finally { await supervisor.WaitForExitAsync(); }
