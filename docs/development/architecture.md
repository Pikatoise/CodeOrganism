# Architecture

```mermaid
flowchart LR
    A["Running .NET process"] --> B[".NET connector"]
    B --> C["Connector v1 over HTTP"]
    X["External connector"] --> C
    C --> D["Local ASP.NET Core host"]
    D -->|SSE| E["TypeScript browser UI"]
```

The host manages one active source and session. The browser receives topology, measurements, quality, and coverage from the session stream. Normal local runs bind to IPv4 loopback. The [Docker guide](../guides/linux-docker.md) describes the container port and loopback publishing configuration.

The host starts the installed first-party connector and sends process selection and attach commands over private standard I/O. Runtime-specific discovery, attribution, and collection live in the connector. On Windows, the dedicated ETW worker handles the elevated trace when required. The host, browser, and main connector run unelevated in normal use. The connector detaches from the target without terminating it.

Both first-party and external connectors publish through the [versioned ingestion contract](../reference/connector/connector-v1.md). External connectors register independently and need an explicit producer grant. The host validates incoming observations and maintains bounded session state. The stream uses event IDs and bounded history to recover recent windows after reconnection. Snapshot downloads and recordings are initiated in the browser.

The UI retains topology and keeps node positions stable during metric-only updates. The Inspector and ranking provide text values, units, and coverage alongside the Canvas rendering. A measured zero, an unavailable metric, and partial coverage each have distinct representations. Observed stack adjacency and instrumented calls carry separate evidence in the [data model](../reference/data-model.md).

## Source layout

| Location | Responsibility |
| --- | --- |
| [src/CodeOrganism.Host](../../src/CodeOrganism.Host/) | Loopback HTTP host, attach control, ingestion, session store, and snapshot stream |
| [src/CodeOrganism.Protocol](../../src/CodeOrganism.Protocol/) | Wire types and reference connector client |
| [src/CodeOrganism.Connector.DotNet](../../src/CodeOrganism.Connector.DotNet/) | Windows and Linux collection, attribution, and publishing |
| [src/CodeOrganism.Profiler](../../src/CodeOrganism.Profiler/) | Native Windows profiler for opt-in CoreCLR ReJIT and scoped call counting |
| [src/CodeOrganism.CallProbes](../../src/CodeOrganism.CallProbes/) | Entry checkpoints for prepared workloads |
| [src/web](../../src/web/) | Canvas map, ranking, Inspector, and offline investigation tools |
| [samples](../../samples/) | Workloads and external connector examples |
| [tests](../../tests/) | Protocol, Windows diagnostics, browser, and Linux fixtures |

See [Design decisions](design-decisions.md) for the rationale and [Testing and acceptance](testing.md) for verification.
