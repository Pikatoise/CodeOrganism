# 13. Flexible diagnostic modes and collector reliability

**Stage:** 2 · **Priority:** P1 · **Complexity:** Medium · **Status:** Complete for Windows x64 reference workloads

## Problem and objective
CPU interval is 1 ms; EventPipe parser rotates every minute, introducing gaps.

## Proposed implementation
Add CPU-only, CPU+allocation and opt-in calls presets. Qualify cadence/sample interval (actual ETW interval), buffer size, backpressure and cancellation. Test JIT/unload address resolution; measure rotation duration and loss; add reader shutdown watchdog.

## Acceptance criteria
- [x] Verify CPU-only and combined costs, the kernel's reported timer interval, loss signalling at rotation, bounded detach and target survival.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The [diagnostics report](../001-live-runtime-map/validation/advanced-diagnostics.md#diagnostics-modes-and-process-counters) records the ETW timer interval, a production EventPipe rotation and paired target timings. Allocation, runtime and call collection costs have separate measurements.

## Dependencies
03, 05

## References
- [src/CodeOrganism.Connector.DotNet/CpuCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/CpuCollector.cs)
- [src/CodeOrganism.Connector.DotNet/AllocationCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/AllocationCollector.cs)
- [src/CodeOrganism.Connector.DotNet/ManagedCodeIndex.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ManagedCodeIndex.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
