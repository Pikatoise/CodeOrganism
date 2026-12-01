# 18. Hot Path and Flame Graph

**Stage:** 3 · **Priority:** P1 · **Complexity:** High · **Status:** Complete for sampled stacks

## Problem and objective
Organic map provides an overview but cannot rank complete stacks.

## Proposed implementation
Build Hot Path from stack store and weighted Flame Graph with zoom/search/reset and callers/callees. Synchronize selection with Organism and Timeline. Add chronological mode only with ordered samples.

## Acceptance criteria
- [x] Widths match profile weights; recursion and unresolved contributions explained; frame selection opens method; incompatible intervals and metrics are never mixed.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

See the [verified workflow](../001-live-runtime-map/validation/advanced-diagnostics.md#sampled-stacks).

## Dependencies
16, 17, 10

## References
- [src/web/src/graph/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/graph/)
- [src/web/src/inspector.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/inspector.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
