# Investigate runtime activity

## Explore a neighborhood

Select a method or module and choose **Focus**. Pick callers, callees or both, and choose a depth from one to three. The graph keeps its original node positions and centers the focus. The history buttons return to earlier anchors. **Pin focus** holds the anchor while you inspect other nodes. **Full map** restores the previous pan and zoom. The relationship summary distinguishes sampled stack adjacency from instrumented call links.

Open **Code filters** to filter by assembly, namespace or declaring type prefix, activity, and minimum rate. Enter assembly names under **My assemblies** and select **My code** to show them. **Dependencies** uses library hints supplied by the connector. Assemblies without a user classification or source hint remain unknown. Active and rate filters use complete readings from the displayed window, in the current ranking metric. The Inspector retains a hidden selection and explains why the map and ranking omit it. With libraries collapsed on the full map, cross-boundary links continue to use the library group.

The Inspector shows the assembly, declaring type and signature when the source supplies that metadata. The callers and callees lists display each relationship's evidence and open the neighbor in the map and ranking. A source can supply a short method label alone. In that case the Inspector reports the unavailable signature.

## Browse measurement windows

Select a method to see the history for the ranking metric. The sparkline positions samples by each interval's midpoint, breaks at gaps and unavailable readings, and shows a measured zero on the baseline. Move the keyboard cursor or click a sample to pause at that window. **Recent windows** follows the selection. **Resume** returns to live collection.

The **Timeline** displays CPU, allocations and call activity in separate lanes. Select a window on the plot or choose the first and last windows and select **Show range**. The map, ranking, Inspector and snapshot export use the result. A range adds values from complete compatible windows and divides by their measured duration. Intervals with missing readings or source loss leave the corresponding aggregate unavailable. Gaps reduce observed duration and mark aggregate readings partial. Overlapping intervals are rejected.

The browser retains up to 60 windows with an 8 MiB UTF-16 JSON budget. Windows sharing the same topology count its serialized size once. Reloads and reconnects recover the windows the host still retains. Range snapshot exports include `range.coveredMs` and `range.windowCount`.

## Diagnostics modes and process counters

**CPU only** uses the ETW worker. **CPU and allocations** adds EventPipe for allocation ticks, prepared method probes and process counters. Enable **Profile method calls** to opt into the native profiler. ReJIT rewrites eligible method bodies and adds work on instrumented entries. The ordinary diagnostic streams remain available when native attach fails.

In the timeline, **Process counters** shows the .NET runtime's one-second EventCounter polls. Exception and GC counts and pause milliseconds are increments over the reported polling interval. Heap bytes are an estimate of managed heap size. The ThreadPool queue length and thread count are point readings. Each row includes its timestamp. Runtime data stays at process scope. The collector publishes numeric counter data and no exception messages or exception stacks. The timeline marks windows with observed GC activity or exceptions at their polling timestamp. A window without a poll displays unavailable readings.

**Monitor lock contentions** counts unsuccessful immediate attempts to acquire managed monitors. **ThreadPool work items completed** counts work items that finished during the poll interval. Both come from the target's `System.Runtime` EventCounters. The Windows fixture observed zero contentions during a timed asynchronous delay and at least eight during a controlled monitor hold, then detected work items from a separate ThreadPool workload.

**Runtime events** shows CoreCLR GC start and finish timestamps, GC suspension spans and completed managed monitor waits. Timestamp values are milliseconds relative to the session. Suspension duration covers the observed suspension-start to restart-stop interval. Monitor duration is reported by the runtime for a completed wait. It can overlap another thread's wait. CPU, GC duration, lock waits and exception increments are separate measurements.

The Windows fixture observed paired start and finish events for an induced blocking GC and a positive suspension span. It also measured roughly 503 ms for each waiter in a controlled half-second monitor hold. The connector retains up to 128 runtime events in the pending buffer, marks loss when events overflow and exports only event kinds, timestamps and durations. The browser fixture covers missing gauges, source loss and duration markers. Exception activity retains poll-level resolution. The [allocation benchmark](#allocation-types) measures runtime events and polls separately from allocation ticks.

The Windows CPU collector uses the timer interval from ETW's profile start and interval-change events. The requested 1 ms is the fallback before the kernel reports it. A seven-second probe observed a 1 ms timer interval, 5,534 CPU samples, 5,569 stack walks and zero reported ETW loss.

The Windows allocation fixture rotated the production EventPipe stream at 60.08 seconds. The gap between the last and next allocation samples was 153 ms, with one loss signal at the transition. Cancelling after the resumed sample stopped the reader in 112 ms and left the target running. The measured gap includes the fixture's ordinary spacing between sample ticks. Run the test with `CODEORGANISM_BENCH_ROTATION=1` and filter for `RotatesLiveEventPipe`.

The allocation benchmark compared seven paired trials in each mode. Trials allocated 80,000 arrays apiece, alternated order and disabled tiered compilation in both warm targets. Combined CPU, allocation and runtime collection took a median 73.09 ms versus 35.23 ms unobserved. Median paired overhead was 101%. The CPU-only pair measured 20.89 ms observed versus 38.02 ms unobserved. The fixture was faster with CPU sampling in this run. That result needs an independent reproduction before assigning a CPU-only overhead figure. Set `CODEORGANISM_BENCH_MODES=1` and filter for `BenchmarksCpuOnly` from an elevated shell.

[Microsoft System.Runtime counters](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/available-counters) · [CoreCLR garbage collection events](https://learn.microsoft.com/en-us/dotnet/fundamentals/diagnostics/runtime-garbage-collection-events) · [CoreCLR contention events](https://learn.microsoft.com/en-us/dotnet/fundamentals/diagnostics/runtime-contention-events)

## Windows scheduler capture

Run `CodeOrganism.Connector.DotNet probe-scheduler <pid> <seconds>` from an elevated Windows x64 shell. The command captures 1–30 seconds and prints JSON. Add `--methods` to request switch-out stacks. Raw operating-system thread IDs, addresses and stacks stay inside the collector. The report uses capture-local thread numbers and sends no data to the host.

The collector matches ETW switch-out, ready and switch-in events for the same thread. `waitingMs` counts intervals from blocked switch-out to a recorded ready event. `readyMs` counts runnable time before the next switch-in. `otherMs` covers observed off-CPU intervals whose state could not be split. The report excludes open intervals from totals and includes their count. It signals discarded spans and source loss. Thread intervals can overlap.

Eight workers in the controlled monitor fixture each waited about 512 ms. The optional stack mode resolved one of 40 completed intervals to a managed frame. A resolved frame identifies where the thread switched out. Missing stacks and unresolved code remain unattributed. The CLI does not infer a blocking method from an earlier CPU sample.

In nine alternating pairs of 700-block trials, scheduler collection alone measured 35.47 ms median versus 35.91 ms unobserved. With switch-out stacks, the medians were 35.53 and 35.72 ms. Median paired changes were −1.48% and −1.03%, within the variation of this fixture. Both trials reported zero ETW event loss.

## Native call validation

Select **Profile method calls** and enter the target DLL's file name. Enter an exact declaring type to narrow the scope, using `+` between nested types. To select one overload, enter its module version ID and hexadecimal method token. The Inspector shows these fields when ETW and assembly metadata resolve the method. You can also read them from the same build's assembly metadata.

Each session lasts 1–120 seconds and considers up to 512 candidates from the selected scope. The coverage line shows eligible candidates, fully instrumented methods, partial coverage, skipped methods and methods still waiting for ReJIT. In scope mode the profiler requests ReJIT for selected methods only. Previously inlined entries can be missing, so those methods have partial coverage. Unsupported IL, generic methods or declaring types, and dynamic or collectible modules cannot supply exact counts. A stale MVID can leave zero candidates. When the timer stops call profiling, CPU and allocations continue. CoreCLR may keep the profiler loaded after detaching. If it blocks a second attach, use a fresh target.

The scoped fixture selected the `int` overload and verified 4,000 complete entries while also exercising the `long` overload 8,000 times. No additional method exported a numeric call reading. The test exercised expiry, manual detach, a new attach with a stale MVID, and target liveness after detach.

The isolated native benchmark rejects a stale target start time before opening the profiler mapping and verifies that a second profiler attach returns an actionable reason while the first profiler keeps counting. Tests cover Windows elevation denial and target-exit states. Long-lived profiler sessions and runtimes outside the supported .NET 10 x64 scope require separate qualification.

The elevated browser suite covers console and ASP.NET Core targets, warm attach, the 37-entry reference cycle, reattach and normal detach. The dedicated fixture adds tiered JIT, concurrent recursion, exceptions, async and iterator entry wrappers, and a collectible module. Five batches of 2,000 iterations per worker across four workers produce 120,000 recursive entries, 400 throwing entries and five entries each into the async and iterator wrappers. Generic methods and bodies with exception-handling sections have no exact reading. Inline candidates can report covered entries. The fixture checks that the target keeps running after detach and the collectible context unloads.

The native fixture attaches timing samples to the Playwright report. On the older implementation, five runs before attach had a median of 0.587 ms, and five runs with native profiling and the normal collection streams active had a median of 4.897 ms. The separate [counter benchmark](../validation/call-probes.md#probe-cost) isolates ReJIT on one selected method and compares the two native counter implementations.

## Sampled stacks

ETW profile stack walks provide the full observed paths, ordered from root to leaf in each retained stack. The connector interns frame IDs and counts repeated paths. Each window retains up to 256 paths with at most 128 frames per path and 4,096 stored frame references. The profile flags dropped samples and partial coverage. Unresolved frames remain in place so a missing frame cannot create a false adjacency link.

The Inspector reports self samples where a method was the resolved leaf and inclusive samples where the method appeared anywhere in the path. Recursion counts once per stack in the inclusive value. The denominator is all retained stacks, including those with an unresolved leaf. The percentages describe the sample distribution. The existing CPU estimate in milliseconds per second comes from ETW instruction-pointer samples and remains a separate reading.

Open **Stacks** to see the most frequent paths and a flame graph weighted by sample count. Select a frame to zoom, use **Find frame** to highlight matching names, or choose **Inspect frame** to open the method in the map and Inspector. Stack order describes call depth. The flame graph groups samples without chronological ordering.

The deterministic sample fixture verifies recursive contributions, self counts, unresolved leaves, frame widths and navigation. The buffer fixture verifies depth and cardinality handling, path deduplication and preservation of unresolved frames. The browser preserves full v1 topology and readings for connectors that omit stack profiles.

## Scale and identity

The viewer requests versioned snapshot deltas. An initial snapshot contains the complete topology. Later frames carry changed nodes, new relationships and the latest measurement window. A stream on the original URL continues to receive full snapshots. The host admits up to 12,000 nodes and 36,000 relationships. Additional readings use the existing unresolved overflow rows. The browser draws up to 600 nodes and 1,800 relationships per projection. Ranking shows up to 300 entries, and ranking search considers every admitted node.

The host retains up to 60 snapshots per current session and evicts old snapshots against an estimated 8 MiB memory budget. Shared arrays count once. The newest snapshot remains available even if it exceeds the budget. The delta stream uses SSE event IDs to resume from retained cursors. Older cursors get a full snapshot. A reload can request the retained history. Serialization and writing happen outside the store lock.

The scale fixture checks 10,121 stored nodes, delta payload size, browser reload and navigation to a method outside the map limit. At version 12, the full stream sent 10,275,255 JSON characters and the delta stream sent 1,722,103, a reduction of about 83%. A second fixture resumes from an earlier SSE event ID and verifies the missed versions are sent in order. Store tests cover history eviction, topology memory and switching sessions.

An isolated encoding benchmark on Windows 11 x64 serialized 80 steady windows for the same 10,121-node topology. Full snapshots averaged 12.47 ms of elapsed encoding time, 3,567,264 managed bytes allocated and 1,783,380 UTF-8 bytes per frame. Deltas averaged 0.058 ms, 22,760 allocated bytes and 11,086 UTF-8 bytes. This benchmark measures encoding with stable topology. It excludes ingestion, topology changes, client rendering and network time.

File-backed .NET methods can carry an identity assembled from local metadata and ETW method descriptions. Comparison uses module MVID and metadata token for the same build. For different builds it matches unique assembly identities and type, method, signature and generic arity. The report labels cross-build matches and counts added, removed, ambiguous and missing identities. Dynamic modules, missing files, and methods with incomplete metadata can lack an identity. File metadata is read from the path reported by ETW.

**Compare** accepts retained windows, the displayed range and saved snapshots. Its table and CLI share the rate calculation and identity rules. The table shows signed and percentage changes, and reports unavailable percentages for zero baselines. **Show changes on map** uses orange for increases and blue for decreases. **Export comparison** saves rates, changes and both windows' loss markers as JSON.

## Local recordings and export

Open **Recording** and select **Start recording** to capture an active source. Name redaction is on by default and replaces module, method, process and allocation-type identifiers. A recording stores metric windows, topology changes, process counters and sampled stacks in a versioned `.cosession` file. Recording stops at 300 windows, 8 MiB, five minutes, or the end of the source. Edge can stream to a selected file. Browsers without that picker offer a bounded download when recording stops.

Open the file from the same dialog after restarting the local host. The replay uses the recorded timeline and method history without a target process or an internet connection. A truncated final record can be recovered from the preceding complete records. Replay uses a separate history and **Exit replay** returns to the live source. The browser keeps recordings local.

**Save map PNG** exports the displayed canvas with its metric legend. **Save map SVG** exports vector branches, nodes, labels and a legend.

### Open a stack profile

In **Recording**, use **Open recording** to select a local file. If the file contains multiple threads or sample types, choose one under **Profile or sample type** and select **Open profile**. The map ranks methods by inclusive weight. The stack explorer shows the contribution of each path. A thread-time sample can include time spent waiting. No imported weight establishes an exact call count or an on-CPU measurement.

| Input | Supported data |
| --- | --- |
| [speedscope JSON](https://www.speedscope.app/file-format-schema.json) | Sampled stacks with positive count, byte or time weights. Counts and bytes must be integers. Balanced open and close events contribute elapsed time once per active stack. Gaps without an active frame mark coverage partial. |
| [pprof](https://github.com/google/pprof/blob/main/proto/profile.proto) | Raw or gzip-compressed protobuf with count, byte or time samples. Choose one metric at a time. The reader expands inline frames, retains unresolved locations and rejects negative weights. |
| EventPipe `.nettrace` | Convert a short managed thread-time capture to speedscope locally, then open the resulting JSON. |

From the extracted Windows ZIP, run the following in PowerShell with a trace you trust. Choose a new output filename.

```powershell
.\connector\CodeOrganism.Connector.DotNet.exe convert-nettrace .\workload.nettrace .\workload.speedscope.json
```

The command accepts up to 64 MiB, limits processing to one million events, and rejects lost or truncated traces. It uses local symbols and leaves the input intact. Keep the original for event-level investigation. [dotnet-trace conversion](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace#dotnet-trace-convert) also produces speedscope files.

The browser accepts up to 8 MiB per file, including decompressed data. A profile can contain up to 4,096 frames. The selected metric must fit 256 distinct paths, 128 frames per path and 4,096 frame references across those paths. Time units range from seconds to nanoseconds. Capture a shorter interval if a profile exceeds the limits.

In the stack explorer, **Export speedscope** saves a sampled profile and **Export pprof** saves a compressed profile with time weights rounded to nanoseconds. Export groups identical stacks and keeps only the selected metric and referenced frames. It discards event ordering and unrelated thread data. Check names and source paths before sharing. Recording redaction applies to `.cosession` files only.

## Allocation types

The timeline lists up to 24 allocated types per measurement window using weighted EventPipe allocation ticks. It shows unresolved and other-type estimates separately and marks allocation-event loss. The process counter reports the estimated managed heap size independently. Use the heap dump link in the timeline to inspect retained objects with a dedicated tool. The Windows allocation fixture observes `System.Byte[]` and the browser fixture checks estimated rates, unknown types and loss. [dotnet-gcdump](https://learn.microsoft.com/dotnet/core/diagnostics/dotnet-gcdump)

On Windows 11 x64 with .NET 10.0.15, a paired benchmark allocated 80,000 arrays and measured 657,280,000 managed bytes per trial. Three warm targets rotated over seven rounds. Median times were 32.6 ms without collection, 58.7 ms with allocation ticks and 41.7 ms with runtime events and polls. Median paired overhead was 78% for allocation ticks and 25% for runtime diagnostics. The allocation source observed typed byte-array estimates. The runtime reader observed three polls and 7,895 events across warmups and measurements. Both readers reported zero source loss signals. This allocation-heavy run measures target execution time without ETW CPU sampling or the host.

Set `CODEORGANISM_BENCH_ALLOCATIONS=1` and run `dotnet test tests/CodeOrganism.Windows.Tests -c Release --filter FullyQualifiedName~MeasuresAllocationAndRuntimeCounterCostSeparately --logger "console;verbosity=detailed"` to reproduce the measurement.
