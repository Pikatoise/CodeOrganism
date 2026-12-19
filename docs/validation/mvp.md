# Live Runtime Map MVP Validation

Run date: 2026-11-28. Windows 11 Pro x64 build 28000, AMD Ryzen 5 5500U, .NET 10.0.15 runtime, .NET SDK 11.0.100, Node.js 26.8.1, Microsoft Edge 158.0.4370.45. Release builds throughout. The test runner used an elevated Windows session for automated ETW capture.

The final run passed 29 .NET tests and all 11 Playwright tests against the published package.

## Acceptance matrix

| Scenario | Result |
|---|---|
| CPU live and truthful | A warm console target ranked both alternating managed methods. The elevated integration test verified the waiting control and name resolution without PDBs. The buffer test verified unresolved CPU. A warm ASP.NET Core fixture also ranked a named method. The published UI used the common connector endpoint. |
| CPU speed and cost | Four live transitions took 1,870–1,887 ms. Ten CPU-only paired trials gave 2.19% median elapsed overhead. Both met the [reference targets](../development/testing.md#acceptance-matrix) on the measured profile. See the CPU performance section for the test conditions. |
| Allocation rate | Windows and browser tests followed both heavy/light phases. The checks covered weighted bytes against per-thread reference direction, unresolved work, estimates and missing versus covered zero readings. |
| Exact calls | Complete windows contained 200,000 ordinary, 600,000 recursive and 2,000 throwing entries. The test covered concurrent entry, initial and missing checkpoints, partial recovery and a covered zero. The live browser showed call rates through the first-party connector. [Call probe validation](call-probes.md) |
| UI and pause | Playwright verified ranking, grouping, selection, keyboard controls, pause and recovery, metric channels, reduced motion and no horizontal overflow at 1440 and 640 px. [Packaged browser acceptance](map-usability.md) |
| Open connector | The PowerShell example ran through the published host and displayed only calls. It received the expected responses for an invalid credential, an incompatible version and an occupied session. Its producer credential was rejected by the browser-control endpoint. |
| Failure paths | The Windows launch test supplied the results for access denied and a cancelled elevation. Live checks exercised disabled diagnostics, exit and detach. Store tests exercised rate limits, topology limits, measurement loss and a slow reader recovering the latest snapshot. The collectors use in-memory ETW and EventPipe sessions. |
| Offline distribution | The Windows x64 package started with the working directory outside the checkout. With all page requests outside its loopback origin blocked, Edge loaded local JS and CSS, discovered a running .NET target, attached, ranked a managed method and detached. The package included both license files. |

## CPU performance

The latency run used the published host, one Edge tab at 1440 × 900, and the warmed console fixture alternating three-second phases. It measured from each UTC phase marker to the first matching leader after two browser animation frames. This run measured steady-state transitions after attach.

The cost run used the same warm process for ten alternating pairs. Each trial executed `--benchmark 6500 --pipe`. For the observed trial, the published connector sent CPU-only measurements to the host and the workload began 1.3 seconds after collector launch. The browser stayed open.

The median of the ten paired ratios was **2.19% overhead**. The CPU limit applies to this CPU-only profile. Exact probe cost is tracked separately in the [probe validation](call-probes.md#probe-cost).

## Verification limits

The elevation tests covered Windows error handling with supplied launch errors in an elevated test shell. The native interactive UAC dialog was outside this run. The offline test blocked browser requests outside loopback and exercised real diagnostics using the installed ASP.NET Core 10 Runtime. The test machine kept its network connection.
