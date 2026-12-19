# Roadmap

## Open follow-ups

| Area | Remaining work |
| --- | --- |
| [Windows package](tasks/02-release-packaging.md) | Verify the self-contained ZIP on a clean Windows 11 x64 machine and publish the bundle with its release notes and checksum. |
| [GitHub checks](tasks/03-ci-cd.md) | Configure required checks and the elevated Windows runner. |
| [Profile formats](tasks/23-profile-formats.md) | Qualify time-weighted speedscope, .nettrace, and pprof adapters. |
| [Linux support](tasks/26-linux-docker.md) | Qualify perf sampling on Alpine and ARM64 and investigate Linux off-CPU time. |

## Delivery history

The original task IDs, priorities, and dependencies are retained for reference. Statuses describe the scope documented in each task and its validation notes.

### Stage 1. Stability and distribution

| Task | Priority | Complexity | Dependencies | Recorded status |
|---|---|---|---|---|
| [01. Synchronize branches and documentation](tasks/01-sync-main.md) | P0 | Low | — | Complete |
| [02. Ready-to-run releases and simple launch](tasks/02-release-packaging.md) | P0 | Medium | 01 | Implemented, clean-machine verification pending |
| [03. CI/CD and compatibility matrix](tasks/03-ci-cd.md) | P0 | Medium | 01 | Implemented, GitHub setup pending |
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
| [23. Import and export standard profiles](tasks/23-profile-formats.md) | P2 | High | 17, 21 | Complete for sample-count speedscope and map images |

### Stage 5. Ecosystem

| Task | Priority | Complexity | Dependencies | Recorded status |
|---|---|---|---|---|
| [26. Linux and Docker](tasks/26-linux-docker.md) | P2 | High | 11, 13 | Complete for the verified Linux x64 configurations |
| [28. Connector SDK and ecosystem](tasks/28-connector-sdk.md) | P2 | Medium | 11 | Complete for v1 |
| [29. First additional language: Python or Node.js](tasks/29-second-language.md) | P2 | High | 28, 17 | Complete for the Node.js connector |
