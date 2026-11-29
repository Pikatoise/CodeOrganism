# CodeOrganism audit — November 29, 2026

Repository: https://github.com/Pikatoise/CodeOrganism. Working branch `001-live-runtime-map`, reviewed commit `0e3c41a9258fe310a1dbeb083e0b32620e4fb266`. At the time of the audit, master contained early specifications.

## Implemented
.NET 10 / Windows 11 x64; MIT; process attach/detach, ETW CPU sampling, EventPipe allocation ticks, prepared entry counters and native CoreCLR ReJIT (limited coverage), organic Canvas 2D graph, module/method/library groups, CPU pulse, allocation size, call glow, combined view, latest/peak ranking, search, Inspector, pause, recent windows, JSON snapshots, CLI within-session diff, local SSE, public HTTP JSON connector v1, offline bundle, themes, languages, quality presets and fullscreen.

## Strengths
Independent connector contract, local operation, ETW privilege separation, honest estimated/exact/partial/unavailable states, bounded ingestion, slow-browser recovery, measurable quality criteria and test fixtures.

## Repository-reported measurements
| Metric | Result |
|---|---|
| Recorded MVP run | 29 .NET + 11 Playwright tests |
| CPU-only median overhead | +2.19% (10 paired trials) |
| CPU transition latency | 1870–1887 ms; target ≤2000 ms |
| Prepared call probes overhead | +359.48% (802,000 entries in short test; not native ReJIT) |
| GPU High 1440 wheel p95 | 66.5 ms; target ≤50 ms |
| Software Low 1440 frame p95 | 33.4 ms; target ≤18.3 ms |
| Software Low 1440 missed refreshes | 10.6%; target <5% |
| Software Low 1440 browser CPU | 140.8% of one logical core |

Limits: 2,000 nodes, 6,000 edges, 256 KiB batch, 300 nodes/500 edges per first-party connector batch, native checkpoint up to 512 methods, history 60 windows or 8 MiB of text (dense fixture: 38 out of 100), one session.

## Weaknesses
High overhead for prepared exact probes, partial native coverage, observed-adjacency graph limitations, lack of complete retained stacks, Self/Inclusive CPU and edge metrics; full SSE snapshots; topology caps and early admission; no long-term recording or visual comparison; insufficient runtime counters/GC/exceptions/wait/retained-memory analysis; EventPipe rotation gaps; visualizer overhead; no visible CI workflow in reviewed tree. These are not all verified runtime bugs: some are risks requiring further validation.

## Sources
- [README](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/README.md)
- [MVP validation](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/validation/mvp.md)
- [Render performance](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/validation/render-performance.md)
- [Call probes](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/specs/001-live-runtime-map/validation/call-probes.md)
- [Existing improvement review](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/docs/improvement-review.md)


## Limitations
Audit based on both branch trees, selected key source files and reports. Application and competitors were not independently run. Archive contains proposals, not completed changes. Complexity ratings are subjective.
