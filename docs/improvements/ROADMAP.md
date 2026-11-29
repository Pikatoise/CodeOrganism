# CodeOrganism roadmap

P0: reliability and release readiness; P1: core product; P2: expansion. Complexity is relative, not a time estimate. Dependencies determine execution order; independent tasks may run in parallel. Original task IDs are retained for traceability; gaps are intentional.

## Stage 1. Stability and distribution

| Task | Priority | Complexity | Dependencies |
|---|---|---|---|
| [01. Synchronize branches and documentation](../../specs/backlog/01-sync-main.md) | P0 | Low | — |
| [02. Ready-to-run releases and simple launch](../../specs/backlog/02-release-packaging.md) | P0 | Medium | 01 |
| [03. CI/CD and compatibility matrix](../../specs/backlog/03-ci-cd.md) | P0 | Medium | 01 |
| [04. Optimize Canvas and adaptive rendering](../../specs/backlog/04-render-performance.md) | P0 | High | 03 |
| [05. Qualify the native CoreCLR profiler](../../specs/backlog/05-native-profiler-validation.md) | P0 | High | 03 |

## Stage 2. Investigation experience

| Task | Priority | Complexity | Dependencies |
|---|---|---|---|
| [06. Focus Mode and subgraph exploration](../../specs/backlog/06-focus-mode.md) | P1 | Medium | 04 |
| [07. Filter application code and libraries](../../specs/backlog/07-code-filters.md) | P1 | Low | 06 |
| [08. Callers/Callees and Inspector 2.0](../../specs/backlog/08-inspector.md) | P1 | Medium | 06, 07 |
| [09. Selected method history](../../specs/backlog/09-method-history.md) | P1 | Medium | 08 |
| [10. Timeline with range selection](../../specs/backlog/10-timeline.md) | P1 | Medium | 09, 11 (for extended history), 12 (event markers) |
| [11. Efficient telemetry and scalability](../../specs/backlog/11-telemetry-scaling.md) | P1 | High | 03, 04 |
| [12. GC, exceptions and runtime counters](../../specs/backlog/12-runtime-events.md) | P1 | Medium | 03, 11 (if protocol changes) |
| [13. Flexible diagnostic modes and collector reliability](../../specs/backlog/13-diagnostic-modes.md) | P1 | Medium | 03, 05 |

## Stage 3. Professional diagnostics

| Task | Priority | Complexity | Dependencies |
|---|---|---|---|
| [14. Selective exact instrumentation](../../specs/backlog/14-selective-instrumentation.md) | P1 | High | 05, 13 |
| [15. Reduce call-counting overhead](../../specs/backlog/15-call-count-overhead.md) | P1 | High | 05, 14 |
| [16. Self and Inclusive CPU](../../specs/backlog/16-self-inclusive-cpu.md) | P1 | Medium | 17 |
| [17. Stack Store and edge metrics](../../specs/backlog/17-stack-store.md) | P1 | High | 11, 13 |
| [18. Hot Path and Flame Graph](../../specs/backlog/18-hot-path-flame-graph.md) | P1 | High | 16, 17, 10 |
| [19. Waits, contention and thread context](../../specs/backlog/19-wait-contention.md) | P2 | High | 12, 17 |
| [30. Allocation details and memory pressure](../../specs/backlog/30-allocation-details.md) | P2 | Medium | 12, 13 |

## Stage 4. Recording and comparison

| Task | Priority | Complexity | Dependencies |
|---|---|---|---|
| [20. Stable method identity across runs](../../specs/backlog/20-stable-method-identity.md) | P1 | High | 11 |
| [21. Recording & Replay](../../specs/backlog/21-recording-replay.md) | P1 | High | 10, 11, 17, 20 |
| [22. Diff Mode and regressions](../../specs/backlog/22-comparison.md) | P1 | Medium | 20, 21 |
| [23. Import and export standard profiles](../../specs/backlog/23-profile-formats.md) | P2 | High | 17, 21 |

## Stage 5. Ecosystem

| Task | Priority | Complexity | Dependencies |
|---|---|---|---|
| [26. Linux and Docker](../../specs/backlog/26-linux-docker.md) | P2 | High | 11, 13 |
| [28. Connector SDK and ecosystem](../../specs/backlog/28-connector-sdk.md) | P2 | Medium | 11 |
| [29. First additional language: Python or Node.js](../../specs/backlog/29-second-language.md) | P2 | High | 28, 17 |

## Five product priorities

1. Timeline (10).
2. Focus and Callers/Callees (06, 08).
3. GC, exceptions and runtime counters (12).
4. Stack Store, Self/Inclusive CPU, Hot Path and Flame Graph (17, 16, 18).
5. Recording, Replay and Comparison (20–22).

Address P0 risks first. Do not expand scope merely to tick boxes.
