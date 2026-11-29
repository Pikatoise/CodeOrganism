# 14. Selective exact instrumentation

**Stage:** 3 · **Priority:** P1 · **Complexity:** High · **Status:** Proposed

## Problem and objective
Native checkpoints cover up to 512 methods; prepared probes cover registered methods.

## Proposed implementation
Add assembly/type/signature allowlists, exclude system/libraries by default, time-limit sessions, opt-in and cost warning. Use reliable identity and show eligible, instrumented, partial and skipped coverage.

## Acceptance criteria
- [ ] Users select a bounded set; uncovered methods are unavailable; controlled tests verify counts, cancellation, reattach and no intervention outside scope.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
05, 13

## References
- [src/CodeOrganism.Profiler/Profiler.cpp](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Profiler/Profiler.cpp)
- [src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
