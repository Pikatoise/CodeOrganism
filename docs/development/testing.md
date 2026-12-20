# Testing and acceptance

Run these checks to validate the live runtime map. See the [release acceptance](../validation/mvp.md) and [packaged browser acceptance](../validation/map-usability.md).

## Setup

Use Windows 11 x64, the .NET 10 SDK, and Microsoft Edge. Use Node.js 24 for frontend build and browser tests. The CPU collector may need elevation for ETW. Keep the host and browser unelevated during normal use.

Run these commands from the repository root:

```powershell
dotnet build CodeOrganism.slnx -c Release
dotnet test CodeOrganism.slnx -c Release
npm.cmd --prefix src/web ci
npm.cmd --prefix src/web run build
dotnet run --project src/CodeOrganism.Host -c Release
dotnet run --project samples/Workload.Console -c Release
```

The host prints its loopback address. Open it and choose the started workload by process name and PID. Repeat warm attach with the web fixture and verify a release fixture with debug symbols removed. Use the [visible design states](map-design.md) and [metric model](../reference/data-model.md#measurement) during validation.

## Browser validation

Build the solution so the connector examples and workload fixtures are available. Install Microsoft Edge for the browser suite.

```powershell
dotnet build CodeOrganism.slnx -c Release
npm.cmd --prefix src/web ci
npm.cmd --prefix src/web run build
npm.cmd --prefix tests/browser ci
npm.cmd --prefix tests/browser test
```

Run the browser suite from an elevated Windows test shell with `CODEORGANISM_TEST_ETW=1` to exercise real capture and detach. The regular suite covers the responsive map, pause and resume, CPU coverage, process error handling and request authorization. In normal use, the browser and host can run unelevated. Approve the Windows prompt for the collector when attaching.

Set `CODEORGANISM_TEST_CALL_TARGET` to the prepared console DLL to include the live call tests. [Build and run the prepared workload](../validation/call-probes.md#qualified-scope).

To exercise Calls on the demo stand, run the prepared workload with `dotnet $env:CODEORGANISM_TEST_CALL_TARGET --calls --repeat`. Keep it running, refresh the process list and attach to the printed PID. The Calls button becomes available after the connector discovers entry checkpoints. The demo alternates two call loads automatically.

To check allocation ranking on a live target, run `dotnet run --project samples/Workload.Console -c Release -- --allocations`. Attach, select **Allocations**, and verify that `AllocateOrders` and `AllocateInvoices` alternate as the leading method.

The Windows connector estimates CPU from ETW on-CPU stack sampling and managed allocation rate from weighted .NET EventPipe allocation ticks. The Inspector displays the unit, window and any estimate or partial coverage beside the current reading. The method ranking shows the highest observed rates during the session, with covered-only call counts shown separately from complete rates.

Set `CODEORGANISM_TEST_BUNDLE` to the absolute extracted directory to run Playwright against the offline bundle from outside the repository. Set `CODEORGANISM_TEST_SELF_CONTAINED=1` to restrict the host's runtime search paths. The harness and sample workloads still use the development tools. See the [Windows packaging guide](../guides/windows-release.md) and [CI matrix](windows-ci.md).

Run `npm.cmd --prefix tests/browser test -- profiles.spec.ts` to check offline speedscope and pprof imports, exports, invalid inputs and conversion of an actual EventPipe recording. The same suite exercises the built connector DLL in source mode and the packaged executable in bundle mode.

## Acceptance matrix

| Scenario | Procedure and pass condition |
|---|---|
| CPU live and truthful | Warm the process first. Alternate long enough compute bursts in two named methods while a third method waits. Start the observer after warmup. Both busy phases identify the expected method and the waiting method ranks below the corresponding busy method. Verify readable managed names, one common connector path and an unresolved case. |
| CPU speed and cost | Run at least 10 paired baseline/capture trials with the same fixture, machine and warmup. Compute median elapsed-time overhead from paired ratios. Compare scenario transitions with the browser paint timestamp through a shared test timing reference. Record each transition for the reference foreground profile (12 modules, up to 250 visible methods and 750 relationships). The reference targets are at most 10% median elapsed-time overhead and at most 2 seconds from each load change to paint. |
| Allocation rate | Alternate light and heavy allocation phases on known methods. Compare direction and ranking with per-thread allocated-byte reference deltas. Verify estimation labels and the unattributed case. |
| Exact calls | Start the ordinary .NET 10 console workload before attaching. Opt in to call profiling and compare complete interval counts with the known total. Check Calls and Combined on the ordinary ASP.NET Core workload. Repeat with the prepared build for concurrent entries, recursion and exceptions. Verify uninstrumented methods and partial intervals are labeled. |
| UI and pause | Inspect the three [design states](map-design.md#reference-states) at 1440 and 640 px. Check connected and disconnected groups, self-loop hover, wheel zoom under the pointer, pan, and Collapse all. Verify that metric updates preserve coordinates, focus, list scroll and disclosure state. Pause across a workload change, explore the frozen view, then resume. Check the relationship halo and the combined metric channels. |
| Open connector | Start the stand-alone example, grant it a producer credential and publish one metric. Verify missing metrics, incompatible version and a competing source. Confirm the first-party connector uses the same path. |
| Failure paths | Exercise denied privileges, disabled diagnostics, target exit and measurement gaps. Verify that a valid Attach locks the map and inspector while pending. Keep Detach available when the host permits it. Check that an older session cannot unlock the workspace, and that live data for the requested PID or a terminal failure releases it and restores focus. Stall the browser and overload ingestion separately. Verify bounded memory, current-state recovery, accurate loss status, no persisted telemetry and that detach leaves the target running. |
| Offline distribution | After packaging, run the bundle offline and verify its browser assets and diagnostics work without external network services. |

Record the environment, workload, measurements, limitations, and visual captures in [docs/validation](../validation/). Use the complete matrix when qualifying a release.

## Workspace checks

For the workspace and graphics follow-up, run `npm.cmd --prefix tests/browser test -- cpu-map.spec.ts map-usability.spec.ts settings.spec.ts` against the Windows bundle. At 1440 and 640 px, check that the map spans the workspace and the three disclosures sit below it. Refresh the process list by keyboard and verify the selected process remains selected. Close the ranking and Inspector, interact with nodes and branches, then reopen both to check the current readings and loss messages.

Check wheel zoom under the pointer and the zoom buttons and keyboard shortcuts. Type a percentage and press Enter, then try another and leave the field with Tab. Verify the field clamps to approximately 7.78% and 2474.87%, restores the last percentage after invalid input, and returns to 100% on Reset view.

Open Settings with a live or paused map. A small increase from measured zero must be visible in every preset. Low shows a temporary static highlight. Balanced animates the pulse and glow. High lights more branches and adds wider halos and stronger node lighting. In Combined, check that CPU still pulses, allocation changes node size, and calls use a separate halo. Hover or select a branch to highlight its immediate neighbors without shifting the graph. Repeat in the White, Dark and Purple themes. Enable system reduced motion and verify that interface transitions respect it. On the live map, Low uses static emphasis and Balanced and High animate. Pause freezes the visual phase in all three presets. Use the [render performance procedure](../validation/render-performance.md) for the dense foreground comparison by preset.

Select **Top methods** under **Ranking view** to see every method observed in the session. Collapse all groups and verify the same rows and peaks remain. A row without a reading for the selected metric shows **Unavailable**. In the page layout, expand Groups and scroll the page to reach the last child.

Open fullscreen using the button at the lower-right corner of the map. Drag each panel by its handle or focus the handle and use the arrow keys. Hold Shift for a larger step. Open or close each panel by its heading and scroll inside any panel whose content exceeds its height. Exit with Escape or the map button and verify the same panels return beneath the map with their disclosure state, selected node and zoom intact.

## Additional scenarios

- **Top modules**: Publish measurements for more than eight modules in alternating windows. Omit a prior module reading and reconnect after a later window. Verify the row retains its value and original interval. Publish a covered zero, then switch metrics and start a new session.
- **Fullscreen selection**: Drag from the map and its panel headings, move and toggle each panel, and verify no browser text selection appears. Exercise zoom input, scrolling and keyboard navigation.
- **Live call profiler**. Publish the [Windows x64 bundle](../guides/windows-release.md) with the C++ toolset and .NET Framework 4.8 SDK installed. Start the ordinary Release console workload with `--benchmark 37 --pipe`. Choose its PID, check **Profile method calls**, enter `Workload.Console.dll` under **DLL file name**, and attach. Enter `run` once to let the profiler instrument the first calls. Wait for complete idle windows, enter `run` again, and verify that complete counts for `BusyAlpha` and `BusyBeta` each sum to 37. Detach and enter `run` to verify the target still responds. Repeat with the ordinary `Workload.Web` build, selecting `Workload.Web.dll`. Verify Calls and Combined while its CPU phases run.

The live profiler selects up to 512 file-backed managed methods. It skips generic methods and IL bodies with exception-handling sections. A complete window requires two covered checkpoints for a method marked `NoInlining`. Other instrumented methods report covered entries only because old inlined native code can remain active. If the profiler cannot attach, the control panel reports the reason and attempts CPU and allocation collection. CoreCLR may keep the profiler loaded after ReJIT with inliners, which can block another profiler attach until process exit.

Build both sample applications in Release, then set `CODEORGANISM_TEST_BUNDLE` to the absolute publish directory and `CODEORGANISM_TEST_ETW=1` in an elevated shell. Run `npm.cmd --prefix tests/browser test -- map-usability.spec.ts combined-map.spec.ts` to automate the ranking, fullscreen and ordinary-build profiler checks.

## Relationship captures

With the browser test dependencies and Edge installed, run `node tests/browser/capture-relationship-views.mjs` from the repository root. The script writes six synthetic relationship diagrams at 1440 and 640 px to `build/relationship-captures/`. Pass an output directory as the first argument to use a different location.
