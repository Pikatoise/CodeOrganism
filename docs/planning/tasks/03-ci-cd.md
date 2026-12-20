# 03. CI/CD and compatibility matrix

**Stage:** 1 · **Priority:** P0 · **Complexity:** Medium · **Status:** Hosted checks for Windows and Linux

## Problem and objective
No CI workflow was found in the working branch; local reports are not a reproducible build.

## Proposed implementation
Add Windows CI for .NET unit tests, TypeScript check/build, Playwright with synthetic connector, and a separate C++ build job. Run real ETW/UAC tests on a dedicated appropriately privileged Windows runner. Check packaging, dependencies and license notices.

## Acceptance criteria
- [x] Require passing Windows and Linux checks on pull requests to `master`. Mark skipped ETW tests explicitly in the source job, run the elevated suite separately and upload the test reports.
- [x] Add tests for the main workflow, error handling and regressions.
- [x] Update documentation and record verified limitations.

The [compatibility matrix](../../development/windows-ci.md) lists the three Windows jobs and four Linux jobs. The [release PR](https://github.com/Pikatoise/CodeOrganism/pull/2/checks) records their results. The [active rules for master](https://github.com/Pikatoise/CodeOrganism/rules?ref=refs%2Fheads%2Fmaster) identify required checks.

## Dependencies
01

## References
- [tests/](../../../tests/)
- [mvp.md](../../../docs/validation/mvp.md)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
