# 22. Diff Mode and regressions

**Stage:** 4 · **Priority:** P1 · **Complexity:** Medium · **Status:** Proposed

## Problem and objective
compare-snapshots.mjs compares windows within a session but lacks a UI and cross-session support.

## Proposed implementation
Reuse signed rate-delta algorithm; select baseline/current, scope, metric and range. Show absolute/relative delta, added/removed/ambiguous entries and quality/loss; diverging map colors and sortable table. Reject incompatible profiles.

## Acceptance criteria
- [ ] Fixtures cover unequal durations and missing/partial data; zero baseline never yields false percentage; compare runs by stable ID; export report.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
20, 21

## References
- [tools/compare-snapshots.mjs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/tools/compare-snapshots.mjs)
- [tests/browser/compare-snapshots.spec.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/tests/browser/compare-snapshots.spec.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
