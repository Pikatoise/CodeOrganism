# 14. Selective exact instrumentation

**Stage:** 3 · **Priority:** P1 · **Complexity:** High · **Status:** Complete

## Problem and objective
Native checkpoints cover up to 512 methods; prepared probes cover registered methods.

## Proposed implementation
Add assembly/type/signature allowlists, exclude system/libraries by default, time-limit sessions, opt-in and cost warning. Use reliable identity and show eligible, instrumented, partial and skipped coverage.

## Acceptance criteria
- [x] Users select a bounded set. Uncovered methods are unavailable. Controlled tests verify counts, cancellation, reattach and isolation from other methods.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The browser accepts one DLL, an optional exact declaring type and an optional MVID/token pair for an overload. Scoped ReJIT excludes inliners, stops after 1–120 seconds and reports coverage for up to 512 candidates. The Windows test selects one overload, verifies exactly 4,000 entries while invoking the second overload 8,000 times, exercises timer expiry and cancellation, and verifies the target remains running. A second session with an unrelated MVID reports zero eligible methods. See [native call validation](../001-live-runtime-map/validation/advanced-diagnostics.md#native-call-validation).

## Dependencies
05, 13

## References
- [src/CodeOrganism.Profiler/Profiler.cpp](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Profiler/Profiler.cpp)
- [src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
