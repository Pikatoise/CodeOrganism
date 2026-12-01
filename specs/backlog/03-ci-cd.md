# 03. CI/CD and compatibility matrix

**Stage:** 1 · **Priority:** P0 · **Complexity:** Medium · **Status:** Implemented, GitHub setup pending

## Problem and objective
No CI workflow was found in the working branch; local reports are not a reproducible build.

## Proposed implementation
Add Windows CI for .NET unit tests, TypeScript check/build, Playwright with synthetic connector, and a separate C++ build job. Run real ETW/UAC tests on a dedicated appropriately privileged Windows runner. Check packaging, dependencies and license notices.

## Acceptance criteria
- [ ] Required checks block failing PRs; skipped ETW tests are explicitly marked; artifacts and compatibility matrix logs are published.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The repository includes hosted PR checks and an opt-in elevated Windows workflow. The [compatibility matrix](../001-live-runtime-map/validation/windows-ci.md) records local results and the required GitHub setup.

## Dependencies
01

## References
- [tests/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/tests/)
- [specs/001-live-runtime-map/validation/mvp.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/validation/mvp.md)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
