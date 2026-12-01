# Windows CI and compatibility

| Check | Environment | Coverage and results |
| --- | --- | --- |
| Managed and browser | GitHub-hosted Windows Server 2025 x64, .NET 10 runtime, Node.js 24, Edge | .NET unit and connector contract tests, TypeScript and Vite, synthetic browser sessions, source-build process discovery, NuGet and npm advisory checks. ETW tests report explicit skips. The job uploads TRX and Playwright reports. |
| Native and package | GitHub-hosted Windows Server 2025 x64, MSVC, .NET 10 and Node.js 24 for the build | C++ profiler build, runtime and project notices, versioned ZIP, SHA-256 check, offline assets and process discovery from the extracted self-contained bundle. The job uploads the package and browser report. |
| Windows ETW qualification | Dedicated elevated Windows 11 x64 runner with Edge, MSVC and the .NET Framework 4.8 SDK | Real ETW and EventPipe attach, detach, allocation hotspots, native profiler and prepared call probes. The workflow uploads TRX and Playwright reports. |

The two hosted jobs run for pull requests and pushes to `master`. Set **Managed and browser** and **Native and package** as required status checks in the default branch ruleset after their first GitHub run. A pushed `v<version>` tag builds and tests that version, then publishes the ZIP and checksum to GitHub Releases with the generated notes.

The privileged workflow runs on demand from `master`. Use a dedicated runner labeled `codeorganism-etw` in the `codeorganism-etw` group. Restrict the group to `.github/workflows/windows-etw.yml@refs/heads/master` before adding the runner. If your GitHub plan cannot restrict the group to a single workflow, run the checks from an elevated local shell using the [validation guide](../quickstart.md). The job checks for an elevated Windows token. In normal use the app starts unelevated and Windows may prompt for permission to start the ETW worker.

## Local verification

A Windows 11 x64 build with .NET SDK 11.0.100, .NET runtime 10.0.15, Node.js 26.8.1 and Edge 158.0.4370.45 passed 28 .NET tests with the four privileged scenarios explicitly skipped. npm and NuGet found no vulnerable dependencies. The native profiler compiled with MSVC. Edge served both bundled assets from the loopback host with outside requests blocked, discovered the target, and completed an elevated attach and detach from the extracted ZIP.

The package test starts the host outside the repository with its `PATH` limited to Windows system tools and `DOTNET_ROOT` set to a temporary directory. This checks the bundled host and connector runtime on a development installation. A separate pristine Windows 11 run is still needed to qualify the one-click launch and elevation prompt on a machine without development tools.

The follow-up validation passed 35 .NET tests with prepared probes and elevated Windows capture enabled. Playwright verified 46 scenarios against the extracted release and one source-launch scenario. Coverage included CPU-only attach, allocation types, runtime counters, native call profiling, and the external C# and Node.js connectors. Windows Sandbox was disabled on that workstation.

The next local validation added ETW timer calibration, allocation-stream rotation and Windows scheduler probes. It also verified Linux perf method profiles in a separate Ubuntu container. The workstation has Hyper-V installed and no configured VM. Windows Sandbox remains disabled. GitHub reports zero repository runners, no workflows on the default branch and no branch protection on `master`. The local Windows and Linux workflow files passed actionlint. Hosted jobs still need the workflow files on GitHub.

The rebuilt `0.1.0-local` Windows x64 ZIP matched its SHA-256 sidecar. Eight Playwright checks passed against the extracted bundle, covering offline assets, process discovery, attach and detach, CPU-only diagnostics, settings and map navigation at both widths and motion preferences.
