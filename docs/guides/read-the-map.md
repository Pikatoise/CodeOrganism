# Read the runtime map

| View | What changes on the map | How to read the value |
| --- | --- | --- |
| **CPU** | Pulse along active branches | CPU time per second, estimated from Windows ETW samples of running stacks. |
| **Allocations** | Node size | Managed bytes allocated per second, estimated from weighted .NET EventPipe allocation events. |
| **Calls** | Glow around nodes | Method entries per second. Complete checkpoint windows provide exact counts for covered methods. The Inspector labels partial windows and shows covered entries. |
| **Combined** | Pulse, size, and glow together | Compare the available signals. Choose a metric under **Rank by** to sort the list. |

Expand a module under **Groups** to reveal its methods. Select a node or ranking entry to see its value, unit, measurement window, and coverage in the **Inspector**. The map draws observed stack links and instrumented caller-to-callee links with the same style. The JSON snapshot includes the evidence for each relationship. **Unavailable** means the session has no reading for that node and metric. A measured zero is shown as zero.

**Top modules** ranks each module by its latest measured rate. **Top methods** ranks by session peaks, including methods in collapsed groups. Select **Pause** to inspect a frozen map while collection continues, then **Resume** to jump to the latest state. Use the button at the map's lower-right corner to enter fullscreen and move the Ranking, Inspector, and Groups panels. The settings gear controls theme, language, and animation quality.

Choose **Methods in this window** to rank methods by the readings on the map. Use **Filter ranking** to find a module or method by name. Selecting a method in the results reveals it on the map.

Select **Save snapshot** to download the displayed window as JSON, including the source, topology, measurement quality, and session peaks. Pause the map first to save a particular window. The browser creates the file locally. Treat it as diagnostic data if it contains private module or method names.

After a spike, select **Pause** and use **Recent windows** to revisit an interval. The map, Inspector, ranking, and **Save snapshot** use the selected window. Collection continues while you browse. **Gap before window** marks a break between received intervals or a gap reported by the source. **Resume** returns to the latest snapshot.

Open **Timeline** to compare an interval or select a range. The Inspector shows a history chart for the selected method, and **Stacks** opens the sampled hot paths and flame graph. Use **Focus** to follow callers or callees, and **Code filters** to narrow the graph and ranking. See the [investigation guide](investigation.md).

The tab retains up to 60 windows from one session within an 8 MiB budget measured as UTF-16 snapshot text. Windows can share topology. The host keeps its own bounded history, so a reload or reconnect can restore recent windows from the active session.

Open **Compare** to pick two retained windows or load saved snapshots. The table shows signed rate changes and percentages. **Show changes on map** colors methods by the direction of change. To compare saved snapshots from the terminal, pass the baseline first.

```powershell
node tools/compare-snapshots.mjs baseline.json current.json cpu
```

Choose `cpu` (default), `allocation`, or `calls`. The tool lists up to 20 methods with the largest absolute change in rate. A positive delta means the rate rose. Cross-session comparisons use stable identities where available and label cross-build signature matches. The report includes loss markers and counts methods skipped for missing readings, partial coverage, different measurement quality or ambiguous identity.

## Windows diagnostics compatibility

The built-in workflow runs on Windows 11 x64. Use a local .NET 10 process with diagnostics enabled for the quick start. Keep the host and browser unelevated during normal use and approve the Windows prompt for the separate ETW collector if it appears.

The **Calls** view can read entry checkpoints from a [prepared .NET workload](../validation/call-probes.md#qualified-scope). Start the workload, attach by PID, and open **Calls** when the connector discovers its checkpoints.

If your Windows x64 bundle exposes **Profile method calls**, enable it before selecting **Attach**. Enter one DLL file name and optionally narrow it to a declaring type or overload. Set a duration from 1 to 120 seconds. ReJIT adds work to instrumented entries, and the coverage line reports skipped and partial methods. Start a fresh target if CoreCLR blocks another profiler attach. See the [native call validation guide](investigation.md#native-call-validation).

For more workflows, see [Investigate runtime activity](investigation.md).
