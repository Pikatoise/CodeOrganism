# Competitors and ideas to adopt

Summary of the original audit. Links lead to projects or documentation; current availability, licenses, pricing and compatibility were not independently reverified for this package. Unconfirmed features are not necessarily absent. Verify licenses before reusing code.

| Product | Type | Relevant ideas | Tasks |
|---|---|---|---|
| [Glassbox](https://github.com/acidvegas/glassbox) | Python, open source | Runtime map, heatmap, flame graph | 06, 18 |
| [Luciole](https://pypi.org/project/luciole/) | Python | Neural-style graph | 06, 29 |
| [CodePerspective](https://github.com/swax/CodePerspective) | .NET, open source | Instrumentation and architecture overview | 14 |
| [Cinder](https://github.com/Fortitude-Group/Cinder) | .NET research reference | Visualize memory events | 12, 30 |
| [ExplorViz](https://explorviz.dev/) | Open source | Hierarchical software city | 11 |
| [JetBrains dotTrace](https://www.jetbrains.com/profiler/) | Commercial | Timeline, call tree, hotspots, comparison | 10, 16, 18, 22 |
| [JetBrains dotMemory](https://www.jetbrains.com/dotmemory/) | Commercial | Allocation vs retained memory, snapshots | 12, 30 |
| [Visual Studio Profiler](https://learn.microsoft.com/visualstudio/profiling/) | IDE tools, partly free | Profiling mode selection, I/O | 13, 14, 19 |
| [Dynatrace](https://www.dynatrace.com/) | Commercial | Continuous profiling and hotspots | 21 |
| [Datadog Profiler](https://docs.datadoghq.com/profiler/) | Commercial | Continuous profiling | 21 |
| [PerfView](https://github.com/microsoft/perfview) | Open source | TraceEvent, stack aggregation, ETW | 13, 17, 18 |
| [Speedscope](https://github.com/jlfwong/speedscope) | Open source | Time Order / Left Heavy / Sandwich | 18, 23 |
| [Pyroscope](https://github.com/grafana/pyroscope) | Open source | Long-term profiles, diff | 21, 22 |
| [dotnet-trace](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-trace) | Open source | Recording and exchanging profiles | 21, 23 |
| [dotnet-counters](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-counters) | Open source | Runtime counters | 12 |
| [pprof](https://github.com/google/pprof) | Open source | Comparing compatible profiles | 22, 23 |

## Positioning
Do not compete with enterprise observability in scale. Keep the live map central, with professional views as complements. Local-first, .NET-first, honest telemetry and fast exploration.

## Out of scope for now
3D before usable 2D navigation; AI chat before reliable telemetry; cloud SaaS, user accounts, microservices, Redis/Kafka; supporting all languages simultaneously; a full heap dump analyzer; migrating Canvas/TypeScript without measurement.
