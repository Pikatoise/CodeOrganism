<p align="center"><strong>English</strong> · <a href="README.ru.md">Русский</a></p>

<h1 align="center"><img src="docs/assets/codeorganism-128.png" width="46" height="46" align="absmiddle" alt=""> CodeOrganism</h1>

<p align="center">Find CPU hotspots and allocation spikes on a live map of your .NET application.</p>

<p align="center"><a href="https://github.com/Pikatoise/CodeOrganism/releases/latest"><img src="https://img.shields.io/badge/Download-Windows_x64-087F73?style=for-the-badge" alt="Download · Windows x64"></a></p>

<p align="center">
  <a href="https://github.com/Pikatoise/CodeOrganism/actions/workflows/windows-ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Pikatoise/CodeOrganism/windows-ci.yml?branch=master&amp;style=flat-square&amp;label=CI" alt="Release checks"></a>
  <a href="https://github.com/Pikatoise/CodeOrganism/releases/latest"><img src="https://img.shields.io/github/v/release/Pikatoise/CodeOrganism?style=flat-square" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="MIT license"></a>
</p>

<p align="center"><a href="https://pikatoise.github.io/CodeOrganism/">Website</a> · <a href="#quick-start">Quick start</a> · <a href="#screenshots">Screenshots</a> · <a href="#documentation">Documentation</a></p>

[![Roslyn methods and sampled stack links in the combined .NET runtime map](docs/assets/runtime-map.png)](docs/assets/runtime-map.png)

A close-up of [Roslyn](https://github.com/dotnet/roslyn) analyzing its own C# sources. Expand a module to see individual methods.

## Overview

CodeOrganism is a local .NET profiler for developers investigating a running process. Attach, reproduce the slowdown and pause the map to inspect the methods that were active together. A local connector sends measurements to a host that serves the browser interface.

The Windows workflow targets .NET 10 on Windows 11 x64. The [Linux connector](docs/guides/linux-docker.md) reports process CPU and sampled allocation types, with optional CPU sampling for JIT-compiled managed methods.

## Features

- **CPU, allocations, and calls.** Find CPU hotspots, follow managed allocation spikes, and count entries to covered methods. Combined mode shows all available signals together.
- **Investigation.** Focus on callers or callees, browse recent windows on the timeline, and inspect sampled hot paths and flame graphs.
- **Comparison and export.** Compare windows or saved snapshots, export map images and sampled stacks, and replay bounded local recordings.
- **Offline profiles.** Open speedscope and pprof files, select a thread or metric, and inspect the weight of each path. The bundled connector can [convert managed EventPipe traces](docs/guides/investigation.md#open-a-stack-profile) locally.
- **Extensibility.** Publish observations through Connector v1 using the C# SDK or an HTTP client. The sample connectors include PowerShell, C#, and Node.js.

## Tech stack

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://skillicons.dev/icons?i=dotnet,cs,cpp,ts,vite,docker&amp;theme=dark&amp;perline=6">
  <img src="https://skillicons.dev/icons?i=dotnet,cs,cpp,ts,vite,docker&amp;theme=light&amp;perline=6" alt=".NET, C#, C++, TypeScript, Vite, and Docker">
</picture>

## How to read the map

CPU time comes from Windows ETW stack samples. EventPipe samples estimate managed bytes allocated per second. A line can represent an observed stack link or an instrumented call. Only covered methods in complete checkpoint windows have exact entry counts. [Read the measurement guide](docs/guides/read-the-map.md).

## Screenshots

<details>
<summary>Explore Roslyn in five views</summary>

[![Combined view during compilation](docs/assets/runtime-map-fullscreen.gif)](docs/assets/runtime-map-fullscreen.gif)

Combined view during compilation. Pulses show sampled CPU activity and node size tracks the allocation rate.

[![The fullscreen map shows the busiest part of the compiler alongside runtime libraries](docs/assets/roslyn-fullscreen.png)](docs/assets/roslyn-fullscreen.png)

The fullscreen map shows the busiest part of the compiler alongside runtime libraries. The counter reports how much of the graph fits.

[![Focus on PreLex to follow three levels of observed stack links](docs/assets/roslyn-cpu.png)](docs/assets/roslyn-cpu.png)

Focus on PreLex to follow three levels of observed stack links. The ranking shows session peaks.

[![Inspect BindAssignment and compare allocation rates for nearby methods](docs/assets/roslyn-allocations.png)](docs/assets/roslyn-allocations.png)

Inspect BindAssignment and compare allocation rates for nearby methods.

[![The flame graph follows GetDiagnostics into symbol completion](docs/assets/roslyn-stacks.png)](docs/assets/roslyn-stacks.png)

The flame graph follows GetDiagnostics into symbol completion. Width represents sampled thread time.

The map captures use a live session, including paused windows. The flame graph uses a short EventPipe excerpt imported as speedscope with abbreviated frame names. [Reproduce the workload](samples/Roslyn.Workload/README.md).

</details>

## Quick start

1. On Windows 11 x64, download the **win-x64 ZIP** and matching **.zip.sha256** from [Releases](https://github.com/Pikatoise/CodeOrganism/releases/latest). [Compare the checksum](docs/guides/windows-release.md#run-the-self-contained-release) and extract the whole ZIP.
2. Run **Start CodeOrganism.cmd**. The local map opens in your default browser. The archive includes the .NET runtime and web assets.
3. Choose a running .NET 10 x64 process with diagnostics enabled and select **Attach**. Windows may prompt for permission to start the CPU collector. To inspect an existing profile instead, choose **Recording** → **Open recording**.
4. Select **Detach** to leave the target running. Press Ctrl+C in the launcher window to exit.

<details>
<summary>Build from source and attach to the sample on Windows</summary>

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

</details>

To create a self-contained ZIP for offline use, follow the [Windows packaging guide](docs/guides/windows-release.md). For Linux, see [Run on Linux or in Docker](docs/guides/linux-docker.md).

## FAQ

**Can I map a repository without running it?**

The map needs runtime observations. Attach to a process, replay a recording or open a supported stack profile. Paths that never ran may be absent.

**Does Unavailable mean zero?**

No. Inspector shows Unavailable when there is no measurement for that metric. A measured zero appears as zero.

## Documentation

| Goal | Guide |
| --- | --- |
| Interpret measurements and navigate the map | [Read the map](docs/guides/read-the-map.md) · [Investigate activity](docs/guides/investigation.md) |
| Publish observations from another process | [External connectors](docs/guides/external-connectors.md) · [Connector v1 contract](docs/reference/connector/connector-v1.md) |
| Work on the project | [Architecture](docs/development/architecture.md) · [Testing and acceptance](docs/development/testing.md) |
| Check tested platforms and limitations | [Release verification](docs/validation/release-0.1.0.md) · [Documentation index](docs/README.md) |

## License

CodeOrganism is licensed under [MIT](LICENSE). See the [third-party notices](THIRD-PARTY-NOTICES.md) for bundled dependencies.

<p align="center"><a href="https://github.com/Pikatoise"><img src="https://avatars.githubusercontent.com/u/89105378?v=4" width="48" alt="Pikatoise"></a></p>
<p align="center"><strong>Pikatoise</strong> · <a href="https://github.com/Pikatoise">GitHub</a></p>
