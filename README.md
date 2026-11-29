# CodeOrganism

**A live runtime map for .NET on Windows.** Attach to a running process to see which methods are using CPU, allocating managed memory, or being called most often. Expand modules to follow the observed connections between methods.

[Quick start](#quick-start) · [Read the map](#read-the-map) · [How it works](#how-it-works) · [Publish for offline use](#publish-for-offline-use)

[![CodeOrganism in Combined mode showing expanded Orders, Inventory, Payments, and Shipping modules with labeled methods and cross-module connections](docs/readme/runtime-map.png)](docs/readme/runtime-map.png)

*An order-processing example captured in the app. A demo connector sends scripted observations for Orders, Inventory, Payments, and Shipping.*

## What you can investigate

- **Find a CPU hotspot.** See which methods account for CPU activity when a request or background job gets busy.
- **Follow an allocation spike.** Find the methods responsible for a rise in managed allocation rate.
- **Check a frequently called method.** Count entries for covered methods, then use **Combined** to compare call frequency with CPU and allocations in the same view.

## Quick start

To build from source, use Windows 11 x64, PowerShell, Microsoft Edge, the .NET 10 SDK, and Node.js 24 or later. Run these commands from the repository root.

```powershell
dotnet build CodeOrganism.slnx -c Release
npm.cmd --prefix src/web ci
npm.cmd --prefix src/web run build
dotnet run --project src/CodeOrganism.Host -c Release
```

Leave the host running. In a second terminal, start the console sample.

```powershell
dotnet run --project samples/Workload.Console -c Release
```

1. Open the `http://127.0.0.1:<port>` URL printed by the host.
2. Select the sample's printed PID under **Process**, or enter it under **Or enter PID**. Select **Attach**. Windows may request elevation for the dedicated CPU collector.
3. Select **CPU** and expand **Workload.Console** under **Groups**. Switch **Ranking view** to **Top methods** to find `BusyAlpha` and `BusyBeta`. The sample alternates between them every three seconds. The map responds to the current phase, while the method ranking retains session peaks.
4. Select **Detach** when done. The sample keeps running.

To try allocation tracking, start the sample with `dotnet run --project samples/Workload.Console -c Release -- --allocations`. Attach to the new PID, select **Allocations**, and watch `AllocateOrders` and `AllocateInvoices` alternate as the heavier allocator.

## Read the map

[![Fullscreen CodeOrganism map showing activity shift from inventory reservation to payment and shipping through connected method branches](docs/readme/runtime-map-fullscreen.gif)](docs/readme/runtime-map-fullscreen.gif)

*Fullscreen capture of the same example. Follow the highlighted branches from order validation to inventory reservation, payment, and shipping.*

| View | What changes on the map | How to read the value |
| --- | --- | --- |
| **CPU** | Pulse along active branches | CPU time per second, estimated from Windows ETW samples of running stacks. |
| **Allocations** | Node size | Managed bytes allocated per second, estimated from weighted .NET EventPipe allocation events. |
| **Calls** | Glow around nodes | Method entries per second. Complete checkpoint windows provide exact counts for covered methods. The Inspector labels partial windows and shows covered entries. |
| **Combined** | Pulse, size, and glow together | Compare the available signals. Choose a metric under **Rank by** to sort the list. |

Expand a module under **Groups** to reveal its methods. Select a node or ranking entry to see its value, unit, measurement window, and coverage in the **Inspector**. The map draws observed stack links and instrumented caller-to-callee links with the same style. The JSON snapshot includes the evidence for each relationship. **Unavailable** means the session has no reading for that node and metric. A measured zero is shown as zero.

**Top modules** ranks each module by its latest measured rate. **Top methods** ranks by session peaks, including methods in collapsed groups. Select **Pause** to inspect a frozen map while collection continues, then **Resume** to jump to the latest state. Use the button at the map's lower-right corner to enter fullscreen and move the Ranking, Inspector, and Groups panels. The settings gear controls theme, language, and animation quality.

Choose **Methods in this window** to rank methods by the readings on the map. Use **Filter ranking** to find a module or method by name. Selecting a method in the results reveals it on the map.

Select **Save snapshot** to download the displayed window as JSON, including the source, topology, measurement quality, and session peaks. Pause the map first to save a particular window. The browser creates the file locally. Treat it as diagnostic data if it contains private module or method names.

After a spike, select **Pause** and use **Recent windows** to revisit an interval. The map, Inspector, ranking, and **Save snapshot** use the selected window. Collection continues while you browse. **Gap before window** marks a break between received intervals or a gap reported by the source. **Resume** returns to the latest snapshot.

The tab retains up to 60 windows from one session within an 8 MiB budget for snapshot text. Larger windows shorten the history. A single window over budget is available live and while paused. Reloading the page clears the history.

To compare two windows, pause and save each window from the list. From the repository root, pass the baseline first and the window you want to investigate second.

```powershell
node tools/compare-snapshots.mjs baseline.json current.json cpu
```

Choose `cpu` (default), `allocation`, or `calls`. The tool lists up to 20 methods with the largest absolute change in rate. A positive delta means the rate rose. Both snapshots must come from the same session. The report includes each window's loss markers and counts methods skipped for missing readings, partial coverage, or different measurement quality.

## How it works

```mermaid
flowchart LR
    A["Running .NET process"] -->|"Runtime observations"| B["Windows .NET connector"]
    B -->|"Connector v1 batches"| C["Local ASP.NET Core host"]
    C -->|"Server-sent snapshots"| D["Interactive browser map"]
```

The connector turns runtime observations into methods, relationships, and measurements. The host maintains one active session in memory and sends the latest snapshot to the browser over loopback. The browser keeps node positions steady during metric updates so you can follow the same branches across spikes.

## Compatibility

The built-in workflow runs on Windows 11 x64. Use a local .NET 10 process with diagnostics enabled for the quick start. Keep the host and browser unelevated during normal use and approve the Windows prompt for the separate ETW collector if it appears.

The **Calls** view can read entry checkpoints from a [prepared .NET workload](specs/001-live-runtime-map/validation/call-probes.md#qualified-scope). Start the workload, attach by PID, and open **Calls** when the connector discovers its checkpoints.

If your Windows x64 bundle exposes **Profile method calls**, enable it before selecting **Attach** to profile an ordinary CoreCLR .NET 10 x64 process with local diagnostics access. The profiler covers eligible managed methods and reports partial windows. After detach, CoreCLR can keep it loaded until the target exits. Start a fresh target if another profiler attach is blocked.

## Publish for offline use

Publishing the Windows x64 bundle compiles the native call profiler. In addition to the quick-start tools, install Visual Studio 2022 or later or its Build Tools with **Desktop development with C++**, the x64 MSVC toolset, a Windows 10 or 11 SDK, and the .NET Framework 4.8 SDK.

```powershell
dotnet publish src/CodeOrganism.Host -c Release -r win-x64 --self-contained false
```

Copy the entire `src/CodeOrganism.Host/bin/Release/net10.0/win-x64/publish` directory to a Windows 11 x64 machine with the **ASP.NET Core 10 Runtime** installed. Run `CodeOrganism.Host.exe` and open its printed URL in Edge. Keep `wwwroot`, `connector`, and both license files with the executable. The browser assets and diagnostic components run locally from the bundle.

## External connectors

The host accepts observations from a local connector that implements the [Connector v1 contract](specs/001-live-runtime-map/contracts/connector-v1.md). Start the host with an explicit grant from a private terminal.

```powershell
dotnet run --project src/CodeOrganism.Host -c Release -- --allow-external-connector
```

Open the printed loopback URL. Pass the printed credential as an `Authorization: Bearer` header from your connector, or paste it into the masked prompt in the [PowerShell example](samples/Connector.Example/README.md). Stopping the host revokes its generated credential. For automation, set `CODEORGANISM_PRODUCER_TOKEN` to the same randomly generated secret in the host and connector processes.

## Development

| Project area | Directory |
| --- | --- |
| Local host and session stream | [`src/CodeOrganism.Host`](src/CodeOrganism.Host/) |
| Windows collectors | [`src/CodeOrganism.Connector.DotNet`](src/CodeOrganism.Connector.DotNet/) |
| Connector messages | [`src/CodeOrganism.Protocol`](src/CodeOrganism.Protocol/) |
| Browser UI and canvas renderer | [`src/web`](src/web/) |
| Example workloads and connector | [`samples`](samples/) |

```powershell
dotnet test CodeOrganism.slnx -c Release
npm.cmd --prefix src/web run check
```

Use the [browser validation guide](specs/001-live-runtime-map/quickstart.md) for Playwright, real ETW capture, and bundle checks. See the [product specification](specs/001-live-runtime-map/spec.md) for feature scope.

See the [improvement proposals](docs/improvements/README.md) for the roadmap, task backlog, and offline prototypes.

## License

CodeOrganism is licensed under [MIT](LICENSE). See the [third-party notices](THIRD-PARTY-NOTICES.md) for bundled dependencies.
