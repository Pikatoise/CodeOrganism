# Packaged browser acceptance

The Windows x64 reference package passed all 27 Playwright tests and all 32 .NET tests. The suite covers live CPU and allocation attach, exact call counting in prepared and ordinary builds, offline use, and the map at 1440 and 640 px. See the [reproduction steps](../development/testing.md#browser-validation) and [renderer measurements](render-performance.md).

## Map and activity

Hover or select a branch to highlight its immediate incoming and outgoing relationships without moving the graph. The selected branch shows direction. A transition from measured zero to positive load is visible in every preset. Low uses a temporary static highlight. Balanced and High animate on the live map, including when the system requests reduced motion. Interface transitions follow the system preference. Pause freezes map animation.

## Persistent ranking and fullscreen panels

At 1440 and 640 px, the ranking retained all 15 fixture methods when the map collapsed and the stream skipped snapshots. A higher peak updated its row, a method without a reading remained visible, and replacing the session cleared the previous rows. Expanded Groups used page scrolling in the normal layout.

Fullscreen opened from the keyboard and closed with Escape or the map button. The panels moved independently using pointer and keyboard controls. The tests checked matching sizes in open and closed states, scrolling in each opened panel, wheel zoom outside the panels, and restoration of focus, selection, pause and disclosure state on exit. A rejected fullscreen request left the panels in the page and displayed a status message.

The overflow fixture includes an unusually long method name to exercise Inspector scrolling. [1440 px capture](map-usability-captures/fullscreen-1440.png) · [640 px capture](map-usability-captures/fullscreen-640.png)

## Follow-up acceptance

The Release Windows x64 package ran on Windows 11 Pro build 28000 with CoreCLR 10.0.15 and Edge 158.0.4370.45. Playwright launched the packaged host from outside the repository. The test shell was elevated for ETW.

| Check | Observed result |
|---|---|
| Top modules | Eleven rows included a collapsed third-party module and an unmeasured module. The synthetic Libraries group stayed out of the ranking. A skipped stream update preserved the earlier reading and its window. A covered zero replaced the previous value. Switching metrics showed that metric's saved reading. Replacing the session cleared the rows. |
| Fullscreen text selection | Dragging from a ranking heading produced no text selection at 1440 and 640 px. The zoom input allowed text selection. Pointer and keyboard panel movement, disclosure, scrolling, pause and selection passed. |
| Ordinary .NET 10 console | The target was running before attach. After a warm call and a covered zero, a 37-block command produced exactly 37 complete `BusyAlpha` entries across accepted snapshots. The target responded to a new command after detach. A second attach kept CPU and allocation collection available. |
| Ordinary ASP.NET Core | An already running `Workload.Web` showed positive call rates and the call glow legend in Combined. Its `/cpu-phase` endpoint responded after detach. |
| Ordinary and prepared attach | The regular CPU and allocation tests passed with the profiling option off. The prepared entry-probe fixture still exposed exact calls through EventPipe with the option off and stayed running after detach. |

Live ReJIT counts carry complete coverage for eligible `NoInlining` methods with both checkpoint endpoints. Inlineable methods show covered entries only. CoreCLR can defer unloading the profiler after inliner instrumentation, so a second live profiler attach may require a fresh target process.
