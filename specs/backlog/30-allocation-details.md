# 30. Allocation details and memory pressure

**Stage:** 3 · **Priority:** P2 · **Complexity:** Medium · **Status:** Proposed

## Problem and objective
Allocated bytes/s does not mean retained heap or a memory leak.

## Proposed implementation
Add allocation types and rates where supported by runtime events, process heap/GC metrics and window correlation; link/export to a dedicated heap profiler. Never label an allocation hotspot a leak.

## Acceptance criteria
- [ ] Fixture allocates known types; estimated/unknown values and loss marked; heap growth separated from allocation rate; controlled benchmark.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
12, 13

## References
- [src/CodeOrganism.Connector.DotNet/AllocationCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/AllocationCollector.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
