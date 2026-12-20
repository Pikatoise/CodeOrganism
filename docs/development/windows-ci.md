# Release checks and compatibility

[Release checks](../../.github/workflows/windows-ci.yml) runs on pull requests, pushes to `master`, version tags, and manual dispatch. Each job starts on a fresh GitHub-hosted runner. The Windows diagnostics workflow verifies its elevated token before attaching to test workloads. It uses the exact archive built by the package job. No self-hosted runner is required.

| Check | Environment | Evidence |
| --- | --- | --- |
| Managed and browser | Windows Server 2025 x64, .NET 10, Node.js 24, Edge | Solution build, unit and connector API tests, TypeScript, Vite, source-mode Playwright tests and dependency audits. TRX and HTML reports show explicit skips for scenarios requiring the package, ETW or prepared probes. |
| Native and package | Windows Server 2025 x64, Visual C++, .NET 10, Node.js 24, Edge | Builds the profiler, publishes the self-contained ZIP, checks versions, licenses and SHA-256, then tests offline assets, discovery, profile imports and EventPipe conversion. Uploads the archive, digest, notes and Playwright report. |
| [Windows ETW](../../.github/workflows/windows-etw.yml) | Elevated Windows Server 2025 x64, .NET 10, Edge | Revalidates the archive digest. Exercises real ETW and EventPipe, attach and detach, native profiling, prepared probes, allocations and CPU-only mode. Uploads TRX and HTML reports. |
| [Docker](../../.github/workflows/linux-ci.yml) | Ubuntu and Alpine images on native x64 and ARM64 Linux runners | Records runtime details, non-root smoke tests, scheduler observations and opt-in perf results in one artifact per combination. |

The required checks for `master` cover the three Windows jobs and the four Docker combinations. Optional benchmark comparisons need explicit fixtures and run separately. In normal use, start the host unelevated. Windows can prompt for permission to start the ETW worker.

## Tagged releases

Only the publication job has permission to write repository contents. A pushed `v<version>` tag must pass the same Windows and Linux checks before publication. The job downloads the tested artifact, checks SHA-256 again and attaches the ZIP, checksum and Markdown notes to the [release](https://github.com/Pikatoise/CodeOrganism/releases). The same notes appear in the archive. Pull requests and branch builds skip publication.

## Reproduce locally

Follow [Testing and acceptance](testing.md) for source, bundle and prepared workload checks. The bundle fixture starts the host from a temporary working directory, restricts `PATH` to Windows system tools, redirects both .NET root variables and disables multilevel lookup. Edge blocks external requests during the offline asset test. This isolates runtime discovery on a development installation. It does not simulate a fresh Windows install or an interactive elevation prompt. See the [0.1.0 results](../validation/release-0.1.0.md).
