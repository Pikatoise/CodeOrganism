# 22. Diff Mode and regressions

**Stage:** 4 · **Priority:** P1 · **Complexity:** Medium · **Status:** Complete

## Problem and objective
compare-snapshots.mjs compares windows within a session but lacks a UI and cross-session support.

## Proposed implementation
Reuse signed rate-delta algorithm; select baseline/current, scope, metric and range. Show absolute/relative delta, added/removed/ambiguous entries and quality/loss; diverging map colors and sortable table. Reject incompatible profiles.

## Acceptance criteria
- [x] Fixtures cover unequal durations and missing/partial data; zero baseline never yields false percentage; compare runs by stable ID; export report.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

## Dependencies
20, 21

**Compare** and the CLI share the same rate and identity rules. The browser fixture verifies a zero baseline, signed deltas, JSON export and the comparison map.

## References
- [tools/compare-snapshots.mjs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/tools/compare-snapshots.mjs)
- [tests/browser/compare-snapshots.spec.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/tests/browser/compare-snapshots.spec.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
