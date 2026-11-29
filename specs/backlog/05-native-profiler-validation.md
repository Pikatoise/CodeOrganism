# 05. Qualify the native CoreCLR profiler

**Stage:** 1 · **Priority:** P0 · **Complexity:** High · **Status:** Proposed

## Problem and objective
Profiler.cpp uses ReJIT with limited method selection and coverage; inlining can cause partial readings. Separate native-mode benchmarks were not confirmed in reviewed reports.

## Proposed implementation
Test warm attach, tiered JIT, inlining, generic/async/iterator methods, exceptions, recursion, concurrency, unload, failure and reattach. Check privileges, nonce/shared memory, bounded detach and competing profilers. Mark unsupported/partial readings.

## Acceptance criteria
- [ ] Scenario matrix includes reference counts, overhead, errors and coverage; target survives detach; CPU/allocations degrade gracefully on profiler failure; reattach limitations visible.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
03

## References
- [src/CodeOrganism.Profiler/Profiler.cpp](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Profiler/Profiler.cpp)
- [src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
