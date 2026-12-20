# 02. Ready-to-run releases and simple launch

**Stage:** 1 · **Priority:** P0 · **Complexity:** Medium · **Status:** Verified for the agreed Windows x64 scope

## Problem and objective
Users currently need to build from source or publish manually.

## Proposed implementation
Create a versioned win-x64 ZIP with web assets, connector, licenses and native profiler where applicable. Provide a launcher opening the loopback URL and shutting down child processes. Document ASP.NET Core runtime or qualify a self-contained build.

## Acceptance criteria
- [x] Verify the extracted self-contained ZIP on Windows 11 x64 with isolated runtime search paths. Cover offline assets, process discovery, attach and detach. Include a SHA-256 file and release notes in the publication job.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The maintainer selected an isolated run on the existing Windows 11 x64 workstation for this release. The test harness restricts the host's environment and checks for external browser requests. A pristine Windows installation and an interactive UAC prompt were outside this run. See the [release report](../../validation/release-0.1.0.md) and [published assets](https://github.com/Pikatoise/CodeOrganism/releases).

## Dependencies
01

## References
- [README.md](../../../README.md)
- [src/CodeOrganism.Host/CodeOrganism.Host.csproj](../../../src/CodeOrganism.Host/CodeOrganism.Host.csproj)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
