# CodeOrganism 0.1.0 verification

The [release page](https://github.com/Pikatoise/CodeOrganism/releases/tag/v0.1.0) is the source for the Windows x64 ZIP, its SHA-256 digest and the matching notes. Use [these instructions](../guides/windows-release.md#run-the-self-contained-release) to check the archive. A build from a different commit or toolchain can have a different digest.

## Windows

Local validation used Windows 11 x64, .NET SDK 11.0.101 with runtime 10.0.16, Node.js 26.8.1, Microsoft Edge and MSVC 14.52. The workstation had a split Visual Studio installation. The local x64 DLL was compiled from the same sources with the static runtime, C++20 and warnings as errors, then supplied to the packaging script. The hosted package job uses the Visual C++ project directly.

| Test | Evidence |
| --- | --- |
| Managed code and diagnostics | 66 tests passed locally, including 29 host and protocol tests and 37 Windows tests. The run enabled ETW, prepared call probes, one-minute stream rotation and five opt-in benchmarks. |
| Counter integrity | The native and prepared workload comparisons used separate builds of the earlier scoped collector revision `e3cdb89` and the release sources. They verify entry totals. The counter implementations are unchanged between those builds, so this run establishes no speedup. |
| Offline startup | The host and connector loaded the runtime from the extracted folder outside the repository. The fixture restricted runtime lookup and the executable search path. Edge fetched local scripts and styles with external requests blocked. |
| Browser coverage | Edge passed 64 scenarios against the extracted ZIP and 54 against the source build. Both runs together exercised all 65 distinct scenarios. |
| Real workloads | The browser suite exercises process discovery, CPU and allocation collection, CPU-only mode, scoped ReJIT, prepared probes, detach and target survival. The source-only startup scenario runs in a separate pass. |
| Archive checks | A substituted managed DLL failed the native profiler check. An archive with the wrong checksum failed before extraction. |

The Windows 11 run isolates the application environment on the existing PC. The harness and workloads use installed development tools. The run did not exercise a pristine installation or the interactive UAC prompt. Use the [CI matrix](../development/windows-ci.md) for the separate hosted environments.

## Profiles and recordings

The browser tests exercise sampled and evented speedscope, multiple threads, inline pprof frames, metric selection, unresolved locations and loss reporting. They reject corrupt profiles and oversized gzip output. A full range with 4,096 referenced frames round-trips through speedscope. Recording tests cover source changes during the file picker, malformed windows, redaction, gaps and recovery.

A .NET workload with startup EventPipe tracing supplied the input for the connector's local conversion test. A fixture generated with the Go pprof library resolved 9 µs to an inline function and 1 µs to an unknown leaf. Go's `pprof -top` read the exported 2.5 ms fixture and attributed 1,875 µs to Query and 625 µs to Route. See the [supported formats and limits](../guides/investigation.md#open-a-stack-profile).

## Linux

The x64 Docker run used the non-root user with all capabilities dropped for ordinary collection. It detected allocation types, a GC suspension and incomplete EventPipe coverage when diagnostics were disabled. The target stayed alive after detach. Both scheduler probes marked coverage incomplete when four additional thread observations could not be paired.

| Runtime | Peak busy process (cores) | Median waiting process (cores) | Matched busy threads | Matched waiting threads |
| --- | ---: | ---: | ---: | ---: |
| Ubuntu | 1.10 | 0.02 | 10 | 8 |
| Alpine | 1.15 | 0.00 | 10 | 8 |

Separate x64 containers with `PERFMON` and a CoreCLR perf map resolved both `BusyAlpha` and `BusyBeta` in each distribution. These readings describe the test workloads. Off-CPU time cannot identify a blocking method. See the [Linux instructions](../guides/linux-docker.md) and [GitHub checks](https://github.com/Pikatoise/CodeOrganism/actions/workflows/windows-ci.yml) for the architecture matrix.
