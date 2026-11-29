# Research: CodeOrganism README

## First run

**Decision**: Show a source build with the console sample as the first run. Describe the Windows package separately for native call profiling and offline use.

**Rationale**: The host can serve the Vite build and find the Release connector from the repository. The Windows publish target additionally builds and packages the native profiler. The console sample prints its PID and alternates CPU phases every three seconds.

**Alternative considered**: Lead with the package workflow. It adds C++ build prerequisites before readers can observe a CPU hotspot.

## Representative media

**Decision**: Capture the current browser UI with deterministic example observations over Connector v1. Show expanded modules in the screenshot and their relationships and changing activity in fullscreen. Label the example in the README.

**Rationale**: A controlled workload can show a legible cross-module network and predictable shifts in activity across multiple frames. The actual host, snapshot stream, graph layout, controls, and canvas render the captures.

**Alternative considered**: Use the small console fixture as the hero. It serves the live quick start, and its alternating methods make the first CPU check easy to reproduce. A broader example can illustrate interactions across several modules.

## Measurement wording

**Decision**: Describe CPU and managed allocations as estimates, covered checkpoint windows as the basis for exact call counts, and topology links as observed relationships. Preserve `#publish-for-offline-use`.

**Rationale**: These labels match the implementation and help readers interpret missing or partial data. The existing acceptance guide links to the publish heading.
