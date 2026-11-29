# 04. Optimize Canvas and adaptive rendering

**Stage:** 1 · **Priority:** P0 · **Complexity:** High · **Status:** Proposed

## Problem and objective
Reference fixture (250 methods/750 edges): software Low at 1440 px has 33.4 ms frame p95, 10.6% missed refreshes, 140.8% of one logical CPU core; GPU High wheel p95 is 66.5 ms.

## Proposed implementation
Profile update/layout/paint/hit-testing separately; cache geometry and labels; split static and animated layers; add culling, spatial index, pointer throttling, reduced motion, adaptive DPR/effects. Evaluate Worker/OffscreenCanvas after measurement; WebGL only if justified.

## Acceptance criteria
- [ ] Repeat 1440/640 px GPU/software fixture; target frame p95 ≤18.3 ms, missed refreshes <5%, input p95 ≤50 ms; no settled-idle frames; compare CPU, memory and selection correctness with baseline.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
03

## References
- [src/web/src/graph/map.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/graph/map.ts)
- [src/web/src/graph/layout.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/graph/layout.ts)
- [specs/001-live-runtime-map/validation/render-performance.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/validation/render-performance.md)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
