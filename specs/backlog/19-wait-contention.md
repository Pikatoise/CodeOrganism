# 19. Waits, contention and thread context

**Stage:** 3 · **Priority:** P2 · **Complexity:** High · **Status:** Proposed

## Problem and objective
High wall-clock latency is not necessarily a CPU hotspot.

## Proposed implementation
Investigate runtime contention, ThreadPool, thread scheduling/wait events and asynchronous execution context. Separate CPU time, wall time and off-CPU time; start with process metrics, then verified attribution. Never subtract incompatible measures to infer wait.

## Acceptance criteria
- [ ] CPU-bound, waiting and lock-contention fixtures are distinguishable; units, coverage and source visible; benchmark overhead and privacy.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
12, 17

## References
- [src/CodeOrganism.Connector.DotNet/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
