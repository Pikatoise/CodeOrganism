# 29. First additional language: Python or Node.js

**Stage:** 5 · **Priority:** P2 · **Complexity:** High · **Status:** Proposed

## Problem and objective
Supporting all languages at once is unnecessary; one independent connector validates the architecture.

## Proposed implementation
Choose based on demand and low-overhead sampling availability; Python sampling or Node.js Inspector CPU profiles. Convert only supported metrics and stacks to the contract; allow missing capabilities.

## Acceptance criteria
- [ ] One connector supports attach/start, bounded data, stable identity, samples and benchmark; UI has no language-specific special cases.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
28, 17

## References
- [samples/Connector.Example/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/samples/Connector.Example/)
- [src/CodeOrganism.Protocol/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Protocol/)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
