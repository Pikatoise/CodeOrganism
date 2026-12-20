# CodeOrganism documentation

Start with the [Windows quick start](../README.md#quick-start) or [Linux and Docker](guides/linux-docker.md).

## Use CodeOrganism

| Guide | Covers |
| --- | --- |
| [Read the runtime map](guides/read-the-map.md) | Metrics, ranking, fullscreen, snapshots, comparisons, and Windows compatibility |
| [Investigate runtime activity](guides/investigation.md) | Focus, code filters, time ranges, diagnostics modes, stacks, recordings, speedscope, pprof, and EventPipe conversion |
| [Run on Linux or in Docker](guides/linux-docker.md) | Runtime requirements, Docker configuration, and optional perf sampling |
| [Package for Windows](guides/windows-release.md) | Offline ZIP, checksum, and framework-dependent publish |
| [Publish from an external connector](guides/external-connectors.md) | Local authorization and PowerShell, C#, and Node.js examples |

## Develop and verify

| Document | Covers |
| --- | --- |
| [Architecture](development/architecture.md) | Process boundaries, data flow, and source layout |
| [Design decisions](development/design-decisions.md) | Rationale for sampling, instrumentation, transport, and rendering |
| [Map design](development/map-design.md) | Visual states, accessibility, and interaction behavior |
| [Testing and acceptance](development/testing.md) | Automated checks, browser fixtures, and manual acceptance |
| [Windows CI and compatibility](development/windows-ci.md) | Hosted checks, privileged ETW checks, and local verification |

## Protocol reference

- [Connector v1 HTTP contract](reference/connector/connector-v1.md)
- [Connector v1 JSON schema](reference/connector/connector-v1.schema.json)
- [Data model and measurement semantics](reference/data-model.md)

## Recorded results

- [Release 0.1.0 verification](validation/release-0.1.0.md)
- [Initial runtime map acceptance](validation/mvp.md)
- [Packaged browser acceptance](validation/map-usability.md)
- [Call probe counts and cost](validation/call-probes.md)
- [Rendering performance](validation/render-performance.md)
- [README walkthrough](validation/readme.md)

For the release scope, task history, audits, and offline concepts, see [Planning](planning/README.md).
