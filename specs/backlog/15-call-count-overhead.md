# 15. Reduce call-counting overhead

**Stage:** 3 · **Priority:** P1 · **Complexity:** High · **Status:** Proposed

## Problem and objective
Prepared probes added 359.48% median overhead in a short entry-heavy fixture; this is not a native ReJIT benchmark.

## Proposed implementation
Profile EntryCounters/native counter hot paths; experiment with thread-local counters and periodic merging, batching and narrower scope. Claim exact totals only with a verified consistent checkpoint; otherwise mark partial.

## Acceptance criteria
- [ ] Repeat paired benchmarks separately for prepared and native modes; publish overhead, counts, throughput and coverage; no unmarked losses; demonstrate improvement versus corresponding baseline.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
05, 14

## References
- [src/CodeOrganism.CallProbes/EntryCounters.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.CallProbes/EntryCounters.cs)
- [specs/001-live-runtime-map/validation/call-probes.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/validation/call-probes.md)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
