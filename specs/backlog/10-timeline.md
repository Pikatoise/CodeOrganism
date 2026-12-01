# 10. Timeline with range selection

**Stage:** 2 · **Priority:** P1 · **Complexity:** Medium · **Status:** Implemented for retained windows

## Problem and objective
Recent windows are capped at 60 windows and 8 MiB of text; no unified timeline exists.

## Proposed implementation
Show CPU, allocations and calls lanes; cursor, live/pause, range selection, zoom and event/loss markers. Aggregate compatible windows by sums and durations into weighted rates; expose incomplete coverage. Do not invent values for overlaps or incomplete windows.

## Acceptance criteria
- [x] Map, ranking, inspector and export share a range; resume returns to live; replay gaps are not filled with zero; tests cover unequal windows, eviction and event loss.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The [investigation guide](../001-live-runtime-map/validation/advanced-diagnostics.md#browse-measurement-windows) describes the retention and range rules.

## Dependencies
09, 11 (for extended history), 12 (event markers)

## References
- [src/web/src/window-history.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/window-history.ts)
- [src/web/src/main.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/main.ts)
- [src/CodeOrganism.Host/SnapshotStream.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Host/SnapshotStream.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
