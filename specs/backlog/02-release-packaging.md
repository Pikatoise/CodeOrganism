# 02. Ready-to-run releases and simple launch

**Stage:** 1 · **Priority:** P0 · **Complexity:** Medium · **Status:** Proposed

## Problem and objective
Users currently need to build from source or publish manually.

## Proposed implementation
Create a versioned win-x64 ZIP with web assets, connector, licenses and native profiler where applicable. Provide a launcher opening the loopback URL and shutting down child processes. Document ASP.NET Core runtime or qualify a self-contained build.

## Acceptance criteria
- [ ] Release runs on clean Windows 11 x64 without SDK or Node.js; attach/detach, offline assets and no mandatory network verified; publish SHA-256 and release notes.
- [ ] Add tests for the main workflow, error handling and regressions.
- [ ] Update documentation and record verified limitations.

## Dependencies
01

## References
- [README.md](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/README.md)
- [src/CodeOrganism.Host/CodeOrganism.Host.csproj](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Host/CodeOrganism.Host.csproj)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
