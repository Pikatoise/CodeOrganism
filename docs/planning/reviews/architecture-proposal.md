# November 2026 architecture proposal

## Architecture at the time of the review
```mermaid
flowchart LR
    A[Running .NET process] --> B[ETW / EventPipe / CoreCLR]
    B --> C[Connector.DotNet]
    X[External connectors] --> D[HTTP JSON v1]
    C --> D
    D --> E[ASP.NET Core Host / SessionStore]
    E --> F[SSE snapshots]
    F --> G[TypeScript / Vite / Canvas 2D]
```
CPU sampling and allocation ticks are estimates. Exact calls apply only to covered methods and complete checkpoint windows. Sampled adjacency is not an exact call trace.

## Target architecture (incremental, not a rewrite)
```mermaid
flowchart TD
    A[Runtime connectors] --> B[Ingestion API]
    B --> C[Telemetry engine]
    C --> D[Metrics store]
    C --> E[Topology store]
    C --> F[Stack store]
    C --> G[Event store]
    D --> H[Analysis engine]
    E --> H
    F --> H
    G --> H
    H --> I[Live stream]
    H --> J[Session recorder]
    I --> K[Browser UI]
    J --> K
    K --> L[Organism]
    K --> M[Flame Graph]
    K --> N[Timeline]
    K --> O[Comparison]
```

All components can remain modules within one local ASP.NET Core host. Start with initial snapshots, deltas and a bounded ring buffer; then add a stack store and recording. Version the contract. Keep Canvas until evidence supports changing the renderer. Separate stable method identity from session IDs. Collectors own platform-specific telemetry; the host owns bounded storage and transport; the UI owns shared selection state.

## Invariants
- Local-first, no mandatory network; opt-in recordings and redaction before sharing.
- Loopback and separate producer authorization; least-privilege ETW worker; validate local paths and arguments.
- Unavailable ≠ zero; partial ≠ exact; sampling ≠ call counts; allocation ≠ leak; temporal overlap ≠ causal evidence.
- Bounded memory and queues, sequence and gap markers, snapshot resync and honest version compatibility.
- Measure collector, renderer and combined overhead separately using paired workloads; never generalize fixture results to every application.
- Validate UI at 1440 and 640 px, keyboard navigation and reduced motion.

## UX
Organic map at the center; groups, ranking and filters on the left; Inspector on the right; Timeline below. Tabs: Organism / Flame Graph / Timeline / Comparison. All views share selected node and range. Use the [map design](../../development/map-design.md) as a reference. CPU pulse, allocation size, call glow; GC and exceptions as separate events; legend and accessible text values are mandatory.
