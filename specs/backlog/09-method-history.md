# 09. Selected method history

**Stage:** 2 · **Priority:** P1 · **Complexity:** Medium · **Status:** Proposed

## Problem and objective
Recent windows exist but there is no compact time series for an individual node metric.

## Proposed implementation
Extract selected-node series from bounded history; add sparklines and cursor values; show gaps/loss as breaks and measured zero separately; respect unequal intervals and quality.

## Acceptance criteria
- [ ] Node selection changes the chart; pause and recent windows synchronize; missing data never becomes zero; memory is bounded.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
08

## References
- [src/web/src/window-history.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/window-history.ts)
- [src/web/src/inspector.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/inspector.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
