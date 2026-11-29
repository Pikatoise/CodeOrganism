# 16. Self and Inclusive CPU

**Stage:** 3 · **Priority:** P1 · **Complexity:** Medium · **Status:** Proposed

## Problem and objective
CPU is attributed by instruction pointer; stack-frame pairs cannot reconstruct full stacks.

## Proposed implementation
Retain weighted timestamped sampled stacks. Self = leaf/exclusive; inclusive = method present in stack under explicit recursion policy. Separate unresolved frames and document percentage denominator.

## Acceptance criteria
- [ ] Deterministic stacks verify leaf, inclusive, recursion, unresolved frames and multiple threads; inclusive sums are not shown as total CPU; UI labels estimates.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
17

## References
- [src/CodeOrganism.Connector.DotNet/CpuCollector.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/CpuCollector.cs)
- [src/CodeOrganism.Connector.DotNet/ObservationPublisher.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ObservationPublisher.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
