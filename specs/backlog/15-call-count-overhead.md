# 15. Reduce call-counting overhead

**Stage:** 3 · **Priority:** P1 · **Complexity:** High · **Status:** Complete

## Problem and objective
Prepared probes added 359.48% median overhead in a short entry-heavy fixture; this is not a native ReJIT benchmark.

## Proposed implementation
Profile EntryCounters/native counter hot paths; experiment with thread-local counters and periodic merging, batching and narrower scope. Claim exact totals only with a verified consistent checkpoint; otherwise mark partial.

## Acceptance criteria
- [x] Repeat paired benchmarks separately for prepared and native modes. Record overhead, counts, throughput and coverage, and verify the native improvement against its baseline.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

Native entries use thread-ID stripes. Checkpoints briefly lock every stripe before aggregating counts, preserving a common boundary. The benchmark verified 18 million measured entries in each native version and improved median throughput from 13.8 to 174.4 million entries per second. The prepared benchmark rejected a slower lock experiment and retained the existing implementation. See [probe cost](../001-live-runtime-map/validation/call-probes.md#probe-cost).

## Dependencies
05, 14

## References
- [src/CodeOrganism.CallProbes/EntryCounters.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.CallProbes/EntryCounters.cs)
- [specs/001-live-runtime-map/validation/call-probes.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/validation/call-probes.md)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
