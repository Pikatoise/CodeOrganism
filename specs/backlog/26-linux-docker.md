# 26. Linux and Docker

**Stage:** 5 · **Priority:** P2 · **Complexity:** High · **Status:** Complete for the verified Linux x64 configurations

## Problem and objective
Windows ETW is the primary CPU implementation; porting requires more than rebuilding.

## Proposed implementation
Extract platform-specific collector interface; qualify Linux .NET EventPipe/perf sampling and honest attribution. Check ptrace/perf privileges, PID namespaces, diagnostics sockets and least-privilege container use.

## Acceptance criteria
- [x] Verify unprivileged process collection in Ubuntu and Alpine, and opt-in managed method CPU sampling in Ubuntu. Cover waiting, allocations, permissions, detach and workload cost.
- [x] Add tests for the main workflow, disabled diagnostics and detach.
- [x] Update documentation and record verified limitations.

The Linux connector reports whole-process CPU time, EventPipe allocation types and process counters. The non-root Docker fixture verifies busy and waiting targets, allocation types, disabled diagnostics, local origin checks and target liveness after detach. An opt-in perf capture adds managed method attribution with a pre-enabled CoreCLR perf map. Linux off-CPU time, method sampling on Alpine and ARM64 qualification remain outside this verified scope. See [Linux and Docker setup](../001-live-runtime-map/validation/linux-docker.md).

## Dependencies
11, 13

## References
- [src/CodeOrganism.Connector.DotNet/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
