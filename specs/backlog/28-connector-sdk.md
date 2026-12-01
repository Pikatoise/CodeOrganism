# 28. Connector SDK and ecosystem

**Stage:** 5 · **Priority:** P2 · **Complexity:** Medium · **Status:** Complete for v1

## Problem and objective
Public v1 contract and PowerShell example already exist.

## Proposed implementation
Provide C# SDK, language-neutral JSON schema, version negotiation, capability registry, synthetic connector example, documentation and conformance tests. Preserve compatibility or publish a new contract version.

## Acceptance criteria
- [x] New author can publish one metric from docs; unavailable metrics visible; retries/auth/limits tested; examples run offline.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The [C# example](../../samples/Connector.DotNet.Example/README.md) uses v1 discovery and publishes one metric. The [JSON schema](../001-live-runtime-map/contracts/connector-v1.schema.json) describes the request shapes. The browser fixture verified credential failures, successful publication and unavailable channels.

## Dependencies
11

## References
- [src/CodeOrganism.Protocol/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Protocol/)
- [samples/Connector.Example/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/samples/Connector.Example/)
- [specs/001-live-runtime-map/contracts/connector-v1.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/contracts/connector-v1.md)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
