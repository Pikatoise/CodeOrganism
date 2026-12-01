# 06. Focus Mode and subgraph exploration

**Stage:** 2 · **Priority:** P1 · **Complexity:** Medium · **Status:** Complete

## Problem and objective
Dense graphs make the relevant neighborhood difficult to isolate.

## Proposed implementation
Center the selected node; callers/callees/both, depth 1–3, pin/unpin; dim or hide unrelated graph; preserve layout and breadcrumbs. Distinguish sampled adjacency from instrumented relationships.

## Acceptance criteria
- [x] Selection reveals a bounded subgraph with return to full graph; cycles and isolated nodes work; keyboard accessibility and dense-fixture tests pass.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

See the [verified workflow](../001-live-runtime-map/validation/advanced-diagnostics.md#explore-a-neighborhood).

## Dependencies
04

## References
- [src/web/src/graph/layout.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/graph/layout.ts)
- [src/web/src/graph/map.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/graph/map.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
