<h1 align="center">CodeOrganism</h1>

<p align="center">A live runtime map for .NET diagnostics.</p>

<p align="center">
  <a href="https://github.com/Pikatoise/CodeOrganism/releases"><img src="https://img.shields.io/badge/Download-Windows_x64-0969DA?style=for-the-badge" alt="Download for Windows x64"></a>
</p>

<p align="center">
  <a href="https://github.com/Pikatoise/CodeOrganism/actions/workflows/windows-ci.yml"><img src="https://github.com/Pikatoise/CodeOrganism/actions/workflows/windows-ci.yml/badge.svg?branch=master" alt="Release checks on master"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/guides/read-the-map.md">Read the map</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

[![Combined view with expanded Orders, Inventory, Payments, and Shipping modules](docs/assets/runtime-map.png)](docs/assets/runtime-map.png)

## Overview

Attach to a running .NET process and use the browser map to find active methods and follow their observed relationships. A local connector collects measurements and streams them through the host. You can detach while the target keeps running.

The preview uses scripted observations from a demo connector for Orders, Inventory, Payments, and Shipping.

## Features

- **CPU, allocations, and calls.** Find CPU hotspots, follow managed allocation spikes, and count entries to covered methods. Combined mode shows all available signals together.
- **Investigation.** Focus on callers or callees, browse recent windows on the timeline, and inspect sampled hot paths and flame graphs.
- **Comparison and export.** Compare windows or saved snapshots, export map images and sampled stacks, and replay bounded local recordings.
- **Offline profiles.** Open speedscope and pprof files, select a thread or metric, and inspect the weight of each path. The bundled connector can [convert managed EventPipe traces](docs/guides/investigation.md#open-a-stack-profile) locally.
- **Extensibility.** Publish observations through Connector v1 using the C# SDK or an HTTP client. The sample connectors include PowerShell, C#, and Node.js.

The built-in Windows workflow supports .NET 10 on Windows 11 x64. The Linux connector reports whole-process CPU and sampled .NET allocation types and can optionally sample CPU for JIT-compiled managed methods. [Linux and Docker setup](docs/guides/linux-docker.md)

## Tech stack

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://skillicons.dev/icons?i=dotnet,cs,cpp,ts,vite,docker&amp;theme=dark&amp;perline=6">
  <img src="https://skillicons.dev/icons?i=dotnet,cs,cpp,ts,vite,docker&amp;theme=light&amp;perline=6" alt=".NET, C#, C++, TypeScript, Vite, and Docker">
</picture>

## Screenshots

[![Fullscreen map with an activity pulse moving between Orders, Inventory, Payments, and Shipping](docs/assets/runtime-map-fullscreen.gif)](docs/assets/runtime-map-fullscreen.gif)

The fullscreen view keeps ranking, Inspector, and Groups accessible in movable panels.

## Quick start

1. On Windows 11 x64, download the **win-x64 ZIP** and matching **.zip.sha256** from [Releases](https://github.com/Pikatoise/CodeOrganism/releases). [Compare the checksum](docs/guides/windows-release.md#run-the-self-contained-release) and extract the whole ZIP.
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
