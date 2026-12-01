# 17. Stack Store and edge metrics

**Stage:** 3 · **Priority:** P1 · **Complexity:** High · **Status:** Complete

## Problem and objective
Observed adjacency sets cannot reconstruct paths or exact per-edge calls.

## Proposed implementation
Introduce interned frame IDs and a stack trie or stack-to-weight dictionary per window with bounded retention. Keep sampled edge weight separate from verified instrumented call counts; include provenance and loss.

## Acceptance criteria
- [x] Fixture reconstructs observed paths without inventing sequences; test memory/cardinality limits and overflow; v1 remains functional.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

See the [verified workflow](../001-live-runtime-map/validation/advanced-diagnostics.md#sampled-stacks).

## Dependencies
11, 13

## References
- [src/CodeOrganism.Connector.DotNet/ObservationPublisher.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ObservationPublisher.cs)
- [src/CodeOrganism.Protocol/ConnectorMessages.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Protocol/ConnectorMessages.cs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
