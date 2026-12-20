# 26. Linux and Docker

**Stage:** 5 · **Priority:** P2 · **Complexity:** High · **Status:** Complete for the Docker matrix and bounded scheduler probe

## Problem and objective
Windows ETW is the primary CPU implementation; porting requires more than rebuilding.

## Proposed implementation
Extract platform-specific collector interface; qualify Linux .NET EventPipe/perf sampling and honest attribution. Check ptrace/perf privileges, PID namespaces, diagnostics sockets and least-privilege container use.

## Acceptance criteria
- [x] Verify unprivileged process collection and opt-in managed method CPU sampling in Ubuntu and Alpine. Cover waiting, allocations, permissions, detach and workload cost.
- [x] Add tests for the main workflow, disabled diagnostics and detach.
- [x] Update documentation and record verified limitations.

The Linux connector reports whole-process CPU time, EventPipe allocation types and process counters. The non-root Docker fixture verifies busy and waiting targets, allocation types, disabled diagnostics, local origin checks and target liveness after detach. An opt-in perf capture adds managed method attribution with a pre-enabled CoreCLR perf map. The scheduler probe estimates off-CPU time per stable thread without assigning causes or methods. See [Linux and Docker setup](../../guides/linux-docker.md) and the [release matrix](../../development/windows-ci.md).

## Dependencies
11, 13

## References
- [src/CodeOrganism.Connector.DotNet/](../../../src/CodeOrganism.Connector.DotNet/)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
