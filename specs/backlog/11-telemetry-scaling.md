# 11. Efficient telemetry and scalability

**Stage:** 2 · **Priority:** P1 · **Complexity:** High · **Status:** Complete

## Problem and objective
Limits: 2,000 nodes, 6,000 edges, 256 KiB payload; full SSE snapshots repeat topology; early nodes may consume the cap.

## Proposed implementation
Separate topology revision/delta, metric window and event stream; initial snapshot and resync on sequence loss; bounded host ring buffer; top-K/overflow buckets rather than unbounded caps; hierarchical levels and visible subgraphs. Measure traffic, serialization CPU and memory. Preserve v1 compatibility or negotiate versions.

## Acceptance criteria
- [x] Reconnect restores retained windows. Slow clients read independently of ingestion. Verify visible limits and gaps for more than 10,000 stored nodes, and benchmark against the full v1 stream.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The stream fixture verified 10,121 admitted nodes and an 83% payload reduction while topology grew. The host retains up to 60 snapshots in an estimated 8 MiB budget and uses SSE event IDs to resume. The [scale report](../001-live-runtime-map/validation/advanced-diagnostics.md#scale-and-identity) records tests and encoding measurements.

## Dependencies
03, 04

## References
- [src/CodeOrganism.Host/SessionStore.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Host/SessionStore.cs)
- [src/CodeOrganism.Host/SnapshotStream.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Host/SnapshotStream.cs)
- [src/CodeOrganism.Protocol/ConnectorMessages.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Protocol/ConnectorMessages.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
