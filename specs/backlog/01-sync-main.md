# 01. Synchronize branches and documentation

**Stage:** 1 · **Priority:** P0 · **Complexity:** Low · **Status:** Complete

## Problem and objective
Master contains early specifications; implementation is in 001-live-runtime-map.

## Proposed implementation
Review differences, build and review the working branch, update README and merge verified implementation through a PR. Clarify SDK, Node.js and native build requirements; preserve specification history.

## Acceptance criteria
- [x] A clean checkout of the main branch builds following README; checks pass and documentation describes the published features.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

## Dependencies
—

## References
- [README.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/README.md)
- [CodeOrganism.slnx](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/CodeOrganism.slnx)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.

## Validation

- The pull request uses a merge commit to keep the implementation history.
- A clean Windows 11 x64 checkout built in Release with .NET SDK 10.0.404 and Node.js 26.8.1. The source host served the map and its local assets, and the Windows x64 publish built the native profiler with MSVC.
- All 32 .NET tests passed with the prepared call workload enabled. The elevated packaged browser suite passed all 30 scenarios across two runs, including the two prepared-workload scenarios. The new [source launch test](../../tests/browser/offline-bundle.spec.ts) passed and verified process discovery through the first-party connector.
- The map uses the same line style for both relationship types. It draws one branch per visible endpoint pair and retains the original evidence in the JSON export. [Inspector follow-up](08-inspector.md)
