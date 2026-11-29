# 11. Efficient telemetry and scalability

**Stage:** 2 · **Priority:** P1 · **Complexity:** High · **Status:** Proposed

## Problem and objective
Limits: 2,000 nodes, 6,000 edges, 256 KiB payload; full SSE snapshots repeat topology; early nodes may consume the cap.

## Proposed implementation
Separate topology revision/delta, metric window and event stream; initial snapshot and resync on sequence loss; bounded host ring buffer; top-K/overflow buckets rather than unbounded caps; hierarchical levels and visible subgraphs. Measure traffic, serialization CPU and memory. Preserve v1 compatibility or negotiate versions.

## Acceptance criteria
- [ ] Reconnect restores client state; slow clients never block ingestion; limits and gaps visible; test 10k+ stored nodes with bounded visible subgraph and fixed budget; benchmark versus v1.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
03, 04

## References
- [src/CodeOrganism.Host/SessionStore.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Host/SessionStore.cs)
- [src/CodeOrganism.Host/SnapshotStream.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Host/SnapshotStream.cs)
- [src/CodeOrganism.Protocol/ConnectorMessages.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Protocol/ConnectorMessages.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
