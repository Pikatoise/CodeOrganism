# 30. Allocation details and memory pressure

**Stage:** 3 · **Priority:** P2 · **Complexity:** Medium · **Status:** Complete for allocation types and heap context

## Problem and objective
Allocated bytes/s does not mean retained heap or a memory leak.

## Proposed implementation
Add allocation types and rates where supported by runtime events, process heap/GC metrics and window correlation; link/export to a dedicated heap profiler. Never label an allocation hotspot a leak.

## Acceptance criteria
- [x] Fixture allocates known types. Estimated and unknown values and loss are marked. The heap estimate is separate from the allocation rate. A paired benchmark measures collection cost.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The [allocation fixture report](../001-live-runtime-map/validation/advanced-diagnostics.md#allocation-types) lists verified type readings, unresolved data and the separate heap estimate.

## Dependencies
12, 13

## References
- [src/CodeOrganism.Connector.DotNet/AllocationCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/AllocationCollector.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
