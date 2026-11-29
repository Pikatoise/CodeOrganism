# Tasks: Live Runtime Map follow-up

**Input**: [Specification](spec.md), [plan](plan.md), [data model](data-model.md), [connector contract](contracts/connector-v1.md), [research](research.md) and [quickstart](quickstart.md).

## Phase 1: Setup

The existing solution, Windows x64 bundle and browser workspace provide the shared setup.

## Phase 2: Foundation

The stories use the existing session store, full snapshots and process-selection flow. No shared prerequisite changes are required.

## Phase 3: US5 - Compare modules across a session (P1)

**Goal**: Compare the latest available readings for every admitted module, including library modules.

**Independent check**: Feed more than eight modules across successive intervals, omit a previous reading, publish an explicit covered zero, and skip an SSE update. Verify that reconnect restores every row with its correct window, switching metrics restores each metric's own readings, and a new session clears the old rows.

- [X] T001 [US5] Retain accepted per-metric module rollups in `src/CodeOrganism.Host/SessionStore.cs` and carry them in `src/CodeOrganism.Host/SnapshotStream.cs`. Apply the [snapshot rules](data-model.md#view-snapshot) for `Snapshot.moduleLatest`, `Snapshot.version` and `Snapshot.methodPeaks`, the [session rules](data-model.md#session) for `Session.id` and `Session.limits`, and the [measurement rules](data-model.md#measurement) for `Measurement.interval`, `Measurement.metric`, `Measurement.value`, `Measurement.quality` and `Measurement.attribution`. Preserve current readings and method peaks.
- [X] T002 [US5] Consume the retained rollups in `src/web/src/graph/layout.ts` and render Top modules in `src/web/src/inspector.ts` from all admitted module nodes, even when a library group is collapsed. Remove the eight-row cutoff, keep the scroll area and selection, and label the last reading and its window in `src/web/src/language.ts`. Keep synthetic groups out of the module comparison. See [node rules](data-model.md#node) for `Node.id`, `Node.kind`, `Node.label` and `Node.library` and the [snapshot rule](data-model.md#view-snapshot) for `Snapshot.moduleLatest`.

## Phase 4: US6 - Interact with the map without selecting text (P2)

**Goal**: Prevent text highlighting when using the fullscreen graph or its panels.

**Independent check**: Enter fullscreen, drag across graph controls and panel headings, move and toggle panels, and scroll their contents. Verify no text selection appears. Verify keyboard controls, editable zoom, and normal selection outside fullscreen.

- [X] T003 [P] [US6] Scope text-selection suppression to the fullscreen map and panels in `src/web/src/style.css`. Preserve selection and editing in editable form fields and preserve native disclosure and keyboard behavior. Apply the [snapshot view rules](data-model.md#view-snapshot) for `Snapshot.renderState` without changing pause or selection state.

## Phase 5: US3 - Count calls on a running application (P3)

**Goal**: Enable Calls during attach to any user-selected eligible local Windows x64 / CoreCLR .NET 10 x64 process, using its ordinary build.

**Independent check**: Attach to an already-running ordinary console workload and verify an exact count for a known covered method. Repeat with an ordinary ASP.NET Core process and verify live Calls and Combined. Verify unavailable or partial states for unsupported methods and denied attach, and confirm the original process survives detach. No throughput benchmark is required.

- [X] T004 [P] [US3] Create the Windows x64 native CoreCLR profiler project in `src/CodeOrganism.Profiler/CodeOrganism.Profiler.vcxproj` and implement the runtime entry points, loaded-module tracking and bounded selection of eligible application methods in `src/CodeOrganism.Profiler/Profiler.cpp`. Use the verified process identity and stable module/method identities, preserving the [session rule](data-model.md#session) for `Session.source` and the [node rules](data-model.md#node) for `Node.id` and `Node.kind`.
- [X] T005 [US3] Implement ReJIT entry instrumentation with inliner handling and cumulative thread-safe counters in `src/CodeOrganism.Profiler/Profiler.cpp`. Expose bounded process-local checkpoints with timestamps and method-level coverage. Disable counting and revert instrumentation on detach, accounting for active or inlined code before claiming coverage. Apply the [measurement rules](data-model.md#measurement) for `Measurement.interval`, `Measurement.value` and `Measurement.quality`.
- [X] T006 [US3] Attach the native profiler through `DiagnosticsClient.AttachProfiler` in `src/CodeOrganism.Connector.DotNet/ProfilerCallCollector.cs` and manage lifetime in `src/CodeOrganism.Connector.DotNet/AttachSession.cs`. Verify PID and start time, read checkpoints through a private session channel, and handle unavailable diagnostics, an existing profiler, timeouts, target exit and detach. Keep CPU and allocations available when possible. Apply the [session rules](data-model.md#session) for `Session.source` and `Session.state`.
- [X] T007 [US3] Integrate the profiler checkpoints in `src/CodeOrganism.Connector.DotNet/ObservationPublisher.cs` and `src/CodeOrganism.Connector.DotNet/CallCollector.cs`. Align deltas to accepted windows, publish correct provenance, and distinguish uncovered methods, incomplete windows and covered zeros. Resolve methods to the same node IDs as CPU and allocations. Preserve the public [v1 contract](contracts/connector-v1.md) and prepared-fixture path. Apply the [session rule](data-model.md#session) for `Session.capabilities`, the [measurement rules](data-model.md#measurement) for `Measurement.metric`, `Measurement.interval`, `Measurement.value`, `Measurement.quality`, `Measurement.attribution` and `Measurement.loss`, and the [relationship rule](data-model.md#relationship) for `Relationship.identity`.
- [X] T008 [P] [US3] Add an explicit call-profiling option to the existing process picker in `src/web/index.html` and `src/web/src/control.ts`. Carry it through the typed local attach command in `src/CodeOrganism.Host/FirstPartyConnector.cs`. Keep the existing authorization and ordinary attach defaults, and show profiler availability and actionable errors.
- [X] T009 [US3] Connect Calls and Combined to the profiler capability in `src/web/src/main.ts`, `src/web/src/graph/metrics.ts` and `src/web/src/language.ts`. Display the profiling method and covered windows, and keep Calls unavailable on unsupported targets with a reason. Apply [session capabilities](data-model.md#session) for `Session.capabilities` and [measurement quality](data-model.md#measurement) for `Measurement.quality`.
- [X] T010 [US3] Package the x64 profiler DLL with the local connector using `src/CodeOrganism.Host/CodeOrganism.Host.csproj`. Document the native build prerequisites, supported target matrix and ordinary-build attach workflow in `README.md` and `specs/001-live-runtime-map/quickstart.md`.

## Phase 6: Cross-cutting verification

- [X] T011 Run the three independent checks against the packaged Windows x64 build using `specs/001-live-runtime-map/quickstart.md` and record the results in `specs/001-live-runtime-map/validation/map-usability.md`. Exercise both measurement attach paths and verify detach leaves the target running.

## Dependencies and execution order

- **US5**: T001 precedes T002. Start here for the first independently useful increment.
- **US6**: T003 is independent of US5 and the profiler work.
- **US3**: T004 -> T005 -> T006 -> T007 -> T009. T008 can begin in parallel with T004. Integrate the attach option from T008 with the collector in T006 before checking T009. Start T010 once the native project and attach flow are ready.
- T011 follows all three stories.

## Parallel examples

- Start T001, T003 and T004 together. They touch the host read model, fullscreen CSS and native profiler project respectively.
- Within US3, develop T004 and T008 in parallel. Finish their interfaces before wiring the native attach flow.
