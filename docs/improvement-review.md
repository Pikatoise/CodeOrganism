# Runtime map improvement review

CodeOrganism already provides a live topology, three metrics with coverage information, a frozen view, and offline deployment. The most direct gap is the workflow from spotting activity to finding a method and saving the evidence. The live view uses an in-memory snapshot, so earlier intervals cannot be revisited after the displayed snapshot advances.

The last recorded dense-map benchmark also found that software rendering at 1440 px missed 10.6% of refreshes in Low quality. With GPU acceleration, High quality exceeded the 50 ms wheel input target at 1440 px. These measurements come from the existing reference run. [Render performance report](../specs/001-live-runtime-map/validation/render-performance.md)

## Profiling tools reviewed

| Tool | Relevant workflow | Implication for CodeOrganism |
| --- | --- | --- |
| [speedscope](https://github.com/jlfwong/speedscope) | Search frames, inspect callers and callees, and switch between chronological and aggregated views. | Search the existing ranking and keep node navigation on the map. Give the displayed window its own method ranking. |
| [JetBrains dotTrace](https://www.jetbrains.com/help/profiler/Comparison.html) | Open two snapshots and examine deltas with the same scope in both. | Preserve each snapshot's source, window, and measurement quality before designing a comparison view. |
| [Microsoft dotnet-trace](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace) | Capture for a requested duration and write a file for later analysis. | Start with an explicit download of the displayed snapshot. CodeOrganism's projected relationships and measurements are insufficient to reconstruct a sampled stack trace. |

## Tasks for this session

- [x] Add case-insensitive name filtering to the ranking. Methods also match their module name, including methods in collapsed groups.
- [x] Add a method ranking for the displayed window. Reuse the existing scope selector and rate formatting. Preserve session peaks as a separate selection and show unavailable readings as unavailable.
- [x] Download the displayed snapshot as a versioned JSON file. When the map is paused, save the frozen window. Keep the download local to the browser.
- [x] Document the workflow and cover ranking, search, and paused export with a browser regression test.

## Follow-up candidates

1. Add a bounded history of recent windows and a scrubber. Define the memory budget and show gaps before offering range selection.
2. Open saved snapshots and compare matching windows. Define cross-session node identity and comparable metric quality first.
3. Add a selected-node caller and callee list if the canvas becomes hard to navigate on dense graphs. Keep sampled stack adjacency and instrumented call relationships labeled by evidence.
4. Profile pan and zoom on the dense fixture before changing the renderer. Check whether reducing redraw work brings software rendering and High-quality wheel input within the existing budgets.
5. Add optional timed capture if users need repeatable profiling windows. Measure collector overhead and define what to persist before recording full sessions.
