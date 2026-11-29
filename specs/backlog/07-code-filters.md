# 07. Filter application code and libraries

**Stage:** 2 · **Priority:** P1 · **Complexity:** Low · **Status:** Proposed

## Problem and objective
Module and library groups exist but navigation needs more flexibility.

## Proposed implementation
Add My code / dependencies / all; assembly, namespace, active-only and metric threshold filters. Define application code through user configuration/path/assembly rather than treating heuristics as certain. Preserve aggregate boundary edges when collapsing libraries.

## Acceptance criteria
- [ ] Map, ranking and inspector share filters; selected nodes never disappear without explanation; reset and hidden/unknown data indicators available.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
06

## References
- [src/web/src/graph/layout.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/graph/layout.ts)
- [src/web/src/inspector.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/inspector.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
