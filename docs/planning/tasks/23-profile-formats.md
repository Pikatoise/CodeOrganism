# 23. Import and export standard profiles

**Stage:** 4 · **Priority:** P2 · **Complexity:** High · **Status:** Complete for bounded speedscope, pprof, EventPipe conversion and map images

## Problem and objective
JSON snapshots cannot reconstruct stack traces.

## Proposed implementation
After stack store, support weighted sampled speedscope JSON; investigate .nettrace and pprof adapters; retain units/metadata and never fabricate exact calls from samples. Export map PNG/SVG with legend.

## Acceptance criteria
- [x] Export opens in external tool; import fixture with known stacks; schema/size validation and no external requests.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The [export guide](../../guides/investigation.md#open-a-stack-profile) covers sampled and evented speedscope profiles, pprof metric selection, and local conversion of managed thread-time traces. The [profile tests](../../../tests/browser/profiles.spec.ts) exercise time weights, frame locations, malformed input, round trips and a real EventPipe recording. Export combines equal paths and omits unselected threads.

## Dependencies
17, 21

## References
- [tools/compare-snapshots.mjs](../../../tools/compare-snapshots.mjs)
- [src/CodeOrganism.Protocol/](../../../src/CodeOrganism.Protocol/)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
