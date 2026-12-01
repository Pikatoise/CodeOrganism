# 08. Callers/Callees and Inspector 2.0

**Stage:** 2 · **Priority:** P1 · **Complexity:** Medium · **Status:** Complete

## Problem and objective
Inspector shows metrics and quality, but neighbors are hard to explore on dense maps.

## Proposed implementation
Add full name/signature, assembly, relationship evidence, clickable incoming/outgoing edges, history, quality and coverage. Show Self/Inclusive after task 16. Do not show edge intensity before it is measured.

## Acceptance criteria
- [x] Selecting a neighbor focuses the node and synchronizes ranking; evidence always visible; long labels, partial/unavailable readings and empty lists handled; narrow layout remains usable.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

See the [verified workflow](../001-live-runtime-map/validation/advanced-diagnostics.md#explore-a-neighborhood).

## Dependencies
06, 07

## References
- [src/web/src/inspector.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/inspector.ts)
- [src/web/src/graph/map.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/graph/map.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
