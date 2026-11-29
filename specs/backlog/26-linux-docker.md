# 26. Linux and Docker

**Stage:** 5 · **Priority:** P2 · **Complexity:** High · **Status:** Proposed

## Problem and objective
Windows ETW is the primary CPU implementation; porting requires more than rebuilding.

## Proposed implementation
Extract platform-specific collector interface; qualify Linux .NET EventPipe/perf sampling and honest attribution. Check ptrace/perf privileges, PID namespaces, diagnostics sockets and least-privilege container use.

## Acceptance criteria
- [ ] Linux distro/runtime/container matrix; CPU/wait, allocation and detach fixtures; overhead and limitations documented; Windows remains functional.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
11, 13

## References
- [src/CodeOrganism.Connector.DotNet/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
