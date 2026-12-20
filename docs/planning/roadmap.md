# Roadmap

## Version 0.1.0

The [release report](../validation/release-0.1.0.md) describes the checks and the boundaries of the supported configurations.

| Area | Delivery |
| --- | --- |
| [Windows package](tasks/02-release-packaging.md) | A self-contained ZIP with a launcher, notices, SHA-256 and release notes. Verification uses isolated runtime discovery on Windows 11 x64 and hosted Windows runners. |
| [GitHub checks](tasks/03-ci-cd.md) | Managed and browser tests, packaging, elevated Windows diagnostics and four Linux jobs gate the release. |
| [Profile formats](tasks/23-profile-formats.md) | Time-weighted and evented speedscope input, pprof import and export, and local conversion of managed EventPipe traces. |
| [Linux support](tasks/26-linux-docker.md) | Ubuntu and Alpine on x64 and ARM64, optional perf method sampling and a per-thread off-CPU estimate. |

## Delivery history

The original task IDs, priorities, and dependencies are retained for reference. Statuses describe the scope documented in each task and its validation notes.

### Stage 1. Stability and distribution

| Task | Priority | Complexity | Dependencies | Recorded status |
|---|---|---|---|---|
| [01. Synchronize branches and documentation](tasks/01-sync-main.md) | P0 | Low | — | Complete |
| [02. Ready-to-run releases and simple launch](tasks/02-release-packaging.md) | P0 | Medium | 01 | Verified with isolated runtime paths |
| [03. CI/CD and compatibility matrix](tasks/03-ci-cd.md) | P0 | Medium | 01 | Hosted checks for Windows and Linux |
| [04. Optimize Canvas and adaptive rendering](tasks/04-render-performance.md) | P0 | High | 03 | Qualified on the Windows reference fixture |
| [05. Qualify the native CoreCLR profiler](tasks/05-native-profiler-validation.md) | P0 | High | 03 | Qualified on Windows x64 fixtures |

### Stage 2. Investigation experience

| Task | Priority | Complexity | Dependencies | Recorded status |
|---|---|---|---|---|
| [06. Focus Mode and subgraph exploration](tasks/06-focus-mode.md) | P1 | Medium | 04 | Complete |
| [07. Filter application code and libraries](tasks/07-code-filters.md) | P1 | Low | 06 | Complete |
| [08. Callers/Callees and Inspector 2.0](tasks/08-inspector.md) | P1 | Medium | 06, 07 | Complete |
| [09. Selected method history](tasks/09-method-history.md) | P1 | Medium | 08 | Complete |
| [10. Timeline with range selection](tasks/10-timeline.md) | P1 | Medium | 09, 11 (for extended history), 12 (event markers) | Implemented for retained windows |
| [11. Efficient telemetry and scalability](tasks/11-telemetry-scaling.md) | P1 | High | 03, 04 | Complete |
| [12. GC, exceptions and runtime counters](tasks/12-runtime-events.md) | P1 | Medium | 03, 11 (if protocol changes) | Complete for process-level runtime events |
| [13. Flexible diagnostic modes and collector reliability](tasks/13-diagnostic-modes.md) | P1 | Medium | 03, 05 | Complete for Windows x64 reference workloads |

### Stage 3. Professional diagnostics

| Task | Priority | Complexity | Dependencies | Recorded status |
|---|---|---|---|---|
| [14. Selective exact instrumentation](tasks/14-selective-instrumentation.md) | P1 | High | 05, 13 | Complete |
| [15. Reduce call-counting overhead](tasks/15-call-count-overhead.md) | P1 | High | 05, 14 | Complete |
| [16. Self and Inclusive CPU](tasks/16-self-inclusive-cpu.md) | P1 | Medium | 17 | Complete for retained stack samples |
| [17. Stack Store and edge metrics](tasks/17-stack-store.md) | P1 | High | 11, 13 | Complete |
| [18. Hot Path and Flame Graph](tasks/18-hot-path-flame-graph.md) | P1 | High | 16, 17, 10 | Complete for sampled stacks |
| [19. Waits, contention and thread context](tasks/19-wait-contention.md) | P2 | High | 12, 17 | Complete for monitor and qualified Windows scheduler capture |
| [30. Allocation details and memory pressure](tasks/30-allocation-details.md) | P2 | Medium | 12, 13 | Complete for allocation types and heap context |

### Stage 4. Recording and comparison

| Task | Priority | Complexity | Dependencies | Recorded status |
|---|---|---|---|---|
| [20. Stable method identity across runs](tasks/20-stable-method-identity.md) | P1 | High | 11 | Complete for file-backed methods |
| [21. Recording & Replay](tasks/21-recording-replay.md) | P1 | High | 10, 11, 17, 20 | Complete for bounded local recordings |
| [22. Diff Mode and regressions](tasks/22-comparison.md) | P1 | Medium | 20, 21 | Complete |
| [23. Import and export standard profiles](tasks/23-profile-formats.md) | P2 | High | 17, 21 | Complete for bounded profiles and map images |

### Stage 5. Ecosystem

| Task | Priority | Complexity | Dependencies | Recorded status |
|---|---|---|---|---|
| [26. Linux and Docker](tasks/26-linux-docker.md) | P2 | High | 11, 13 | Covered by the Linux matrix and scheduler tests |
| [28. Connector SDK and ecosystem](tasks/28-connector-sdk.md) | P2 | Medium | 11 | Complete for v1 |
| [29. First additional language: Python or Node.js](tasks/29-second-language.md) | P2 | High | 28, 17 | Complete for the Node.js connector |
