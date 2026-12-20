# README walkthrough validation

This report records the original walkthrough and media checks for the Windows reference build.

## First run

Follow the README commands from the repository root on Windows 11 x64. Start the host and console sample separately. Open the printed loopback URL, select the printed PID and attach. Verify the alternating CPU hotspots, pause and resume the view, then detach and confirm that the sample remains running.

## Publish

Run the [Windows publish command](../guides/windows-release.md). Check that the resulting directory contains the host executable, browser assets, managed connector, and both license files. Launch the bundle and use the [prepared workload](call-probes.md#qualified-scope) to check call counts. For builds that include the native profiler, also test attaching to an ordinary supported process with **Profile method calls** enabled.

## Read and inspect

1. Open the README in a GitHub Markdown preview at desktop and narrow widths. Follow the quick start navigation and inspect the data-flow diagram.
2. Inspect the screenshot and decoded GIF frames. Check three expanded modules, legible method names, at least two cross-module links, fullscreen controls and visible activity changes.
3. Verify that every repository-local link resolves, including the links to the Windows packaging guide.
4. Verify the metric descriptions, local connector grant, and call profiler limits against the current implementation and connector contract.

## Verification results

| Check | Result |
| --- | --- |
| Source quick start | The current source built. The host opened in Edge, both CPU methods and both allocation methods led their respective sample readings, and Detach left both targets running. Pause and Resume were exercised in the CPU run. The machine used SDK 11.0.100 with the .NET 10 runtime and Node.js 26.8.1. |
| Windows package | The local development checkout built a Windows x64 bundle with the native profiler. Browser tests against that package verified live profiling on ordinary console and ASP.NET Core builds. |
| .NET tests | 32 passed, including the prepared-target test run separately with its fixture. |
| Browser checks | 22 Playwright scenarios passed across CPU capture, method counts, Combined, fullscreen, and responsive map interaction. The two prepared-target checks ran separately with the prepared console fixture. |
| README preview | A local GitHub-style preview at 1100 and 390 px rendered the Mermaid diagram and both images with no page overflow. Local links also resolve against the documentation commit, including the publish anchor. |
| Media | The PNG and decoded GIF frames show four expanded modules, 16 named methods, and four cross-module links. The 72-frame fullscreen GIF runs for 7.2 seconds and shows three distinct hotspots. Both captures use the current application with scripted observations sent through Connector v1. |
