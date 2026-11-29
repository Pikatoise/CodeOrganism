# 12. GC, exceptions and runtime counters

**Stage:** 2 · **Priority:** P1 · **Complexity:** Medium · **Status:** Proposed

## Problem and objective
Three metrics cannot explain GC pauses, errors, heap growth or ThreadPool starvation.

## Proposed implementation
Extend EventPipe for GC start/stop and pause duration, heap size, exception counts, ThreadPool queue/thread count and process counters. Separate process events from method attribution. Add exception markers, GC wave and timeline markers; no payloads/stacks by default; rate limits.

## Acceptance criteria
- [ ] Controlled workloads generate expected events; timestamp, units and quality documented; loss and capability changes visible; overhead measured separately.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
03, 11 (if protocol changes)

## References
- [src/CodeOrganism.Connector.DotNet/AllocationCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/AllocationCollector.cs)
- [specs/001-live-runtime-map/contracts/connector-v1.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/contracts/connector-v1.md)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
