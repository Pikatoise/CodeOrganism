# 20. Stable method identity across runs

**Stage:** 4 · **Priority:** P1 · **Complexity:** High · **Status:** Complete for file-backed methods

## Problem and objective
CLI compares only one session; runtime IDs change.

## Proposed implementation
Separate session ID from canonical identity: assembly identity, full type, method signature and generic arity. Use MVID/token for exact within-build matching; handle cross-version matching, ambiguity and renamed methods separately.

## Acceptance criteria
- [x] Two runs of same build match; overloads and different assemblies remain separate; version changes and ambiguity marked; synthetic ID tests.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

See the [verified workflow](../001-live-runtime-map/validation/advanced-diagnostics.md#scale-and-identity).

## Dependencies
11

## References
- [src/CodeOrganism.Protocol/ConnectorMessages.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Protocol/ConnectorMessages.cs)
- [src/CodeOrganism.Connector.DotNet/ObservationPublisher.cs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/ObservationPublisher.cs)
- [tools/compare-snapshots.mjs](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/tools/compare-snapshots.mjs)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
