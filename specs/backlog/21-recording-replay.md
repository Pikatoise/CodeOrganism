# 21. Recording & Replay

**Stage:** 4 · **Priority:** P1 · **Complexity:** High · **Status:** Complete for bounded local recordings

## Problem and objective
Browser history disappears on reload; JSON snapshots lack complete stacks.

## Proposed implementation
Optional versioned .cosession format: manifest, topology, metric windows, events, stacks, environment/quality. Stream writes, chunk index, size/time limits, recovery and offline replay; redact names/paths and obtain explicit recording consent.

## Acceptance criteria
- [x] Record a repeatable scenario, close target/host and reopen offline; gaps and seeking correct; malformed files do not crash host; bounded writes and no automatic upload.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

See the [verified workflow](../001-live-runtime-map/validation/advanced-diagnostics.md#local-recordings-and-export).

## Dependencies
10, 11, 17, 20

## References
- [src/CodeOrganism.Host/SnapshotStream.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Host/SnapshotStream.cs)
- [src/web/src/window-history.ts](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/web/src/window-history.ts)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
