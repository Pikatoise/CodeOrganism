# 05. Qualify the native CoreCLR profiler

**Stage:** 1 · **Priority:** P0 · **Complexity:** High · **Status:** Qualified on Windows x64 fixtures

## Problem and objective
Profiler.cpp uses ReJIT with limited method selection and coverage; inlining can cause partial readings. Separate native-mode benchmarks were not confirmed in reviewed reports.

## Proposed implementation
Test warm attach, tiered JIT, inlining, generic/async/iterator methods, exceptions, recursion, concurrency, unload, failure and reattach. Check privileges, nonce/shared memory, bounded detach and competing profilers. Mark unsupported/partial readings.

## Acceptance criteria
- [x] Scenario matrix includes reference counts, overhead, errors and coverage. Targets survive detach. The browser keeps CPU and allocations available when native attach is blocked and explains reattach limitations.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The [native fixture report](../001-live-runtime-map/validation/advanced-diagnostics.md#native-call-validation) records exact references, observed coverage, detach, reattach and timings. The isolated counter benchmark also verifies stale target rejection, an already-active profiler, and uninterrupted counting by the original profiler.

## Dependencies
03

## References
- [src/CodeOrganism.Profiler/Profiler.cpp](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Profiler/Profiler.cpp)
- [src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
