# Feature Specification: CodeOrganism README

- **Feature directory**: `002-readme-guide`
- **Created**: 2026-11-29
- **Status**: Approved with fullscreen animation
- **Input**: Create a modern English README that explains CodeOrganism, how it works, and how to use it. Review and agree on the structure before implementation.

## User Scenarios & Testing

### User Story 1 - Understand the runtime map (P1)

A developer opening the repository wants to know whether CodeOrganism can help investigate a running application and see what that investigation looks like.

**Why this priority**: The reader needs to understand the product before choosing to install it.

**Independent test**: Read the opening and the metric guide. Identify the diagnostic questions the app answers, the supported target, and what the map's visual signals mean.

1. **Given** a first visit, **when** the developer reads the opening, **then** they can identify the app, supported target, and a way to try it.
2. **Given** any metric mode, **when** the developer checks the guide, **then** they can interpret the reading and recognize estimates, partial coverage, and unavailable values.
3. **Given** the screenshot and fullscreen GIF, **when** the developer inspects them, **then** they can read method names, trace connections across expanded modules, and see activity move through the network.

### User Story 2 - Try the app and observe a real workload (P1)

A Windows developer wants to run a sample, attach the map, and repeat the workflow with their own process.

**Why this priority**: The README is the repository entry point for the first run.

**Independent test**: Follow the source quick start from the repository root, run the console sample in a separate terminal, attach by PID, and observe changing CPU activity.

1. **Given** the listed prerequisites, **when** the developer follows the quick start, **then** the browser opens the local map and the console sample provides a process to attach to.
2. **Given** an attached sample, **when** the developer selects a metric, pauses, and detaches, **then** they know which changes to expect and that the target keeps running after detach.
3. **Given** a developer who needs method counts or offline use, **when** they follow the Windows bundle instructions, **then** they can find the full publish output and the supported profiling configuration.

### User Story 3 - Understand the data flow and extend it (P2)

A contributor wants to understand what happens between the running process and the browser, run the project's checks, or publish data from another connector.

**Why this priority**: The README should lead contributors to the sources, test instructions, and protocol they need.

**Independent test**: Trace the process-to-browser path in the diagram. Follow the repository and connector links to their targets.

1. **Given** a contributor exploring the design, **when** they read the data flow, **then** they can identify the roles of the connector, host, and browser and where activity data lives.
2. **Given** a contributor using the sample connector, **when** they follow the external connector section, **then** they can find the grant procedure and the ingestion contract.

### Edge Cases

- The native profiler may be unavailable in a source run, and some methods or sampling windows may have no reading. The guide must explain the supported bundle and the meaning of those states.
- The Windows CPU collector may request elevation. The guide must identify the component that prompts.
- Some earlier documentation assets have been deleted in the working tree. The README should use current captures tracked with the change.
- The in-repository quickstart already links to `#publish-for-offline-use`. Keep that anchor and verify other local paths and anchors.

## Requirements

### Functional Requirements

- **FR-001**: The README MUST explain the app's purpose, target audience, and supported platform before the quick start.
- **FR-002**: The README MUST give a working source-based quick start with prerequisites, commands, the attach workflow, and the expected change on the sample map.
- **FR-003**: The README MUST describe the four metric modes, the Inspector, rankings, pause and detach, and the supported conditions for method profiling.
- **FR-004**: The README MUST show how observations reach the browser and explain the local session and supported external connector path.
- **FR-005**: The README MUST document the offline bundle and link to development checks, repository references, and licensing.
- **FR-006**: The README MUST have scannable headings, a short navigation row, and a screenshot and fullscreen GIF captured from the current application. Both captures MUST show legible method names and relationships across expanded modules. The GIF MUST show the map responding over time. Identify sample observations in the captions.
- **FR-007**: The README MUST keep the existing offline publish anchor and resolve every repository-local link and image from the checkout.

## Proposed README Outline

| Section | Content |
| --- | --- |
| CodeOrganism | One-sentence purpose, platform, short navigation and a current screenshot of the expanded map. |
| What you can investigate | CPU hotspots, managed allocation spikes, covered method calls, and the Combined view. |
| Quick start | Windows prerequisites, source build, host and sample in separate terminals, attach by PID, expected CPU activity. |
| Read the map | Fullscreen GIF, metric table with visual signals and measurement limits, Inspector, ranking and pause controls. |
| How it works | Small data-flow diagram from the target through the connector and host to the browser. Local session and collector behavior. |
| Compatibility | Windows and runtime requirements, ETW elevation, optional native call profiling, partial coverage and detach behavior. |
| Publish for offline use | Native build prerequisites, publish command, destination runtime and portable bundle contents. |
| External connectors | Explicit local grant, one sample invocation path, and links to the example and protocol. |
| Development | Key directories, build and test commands or links to the canonical validation procedures. |
| License | MIT license and third-party notices. |

## Success Criteria

### Measurable Outcomes

- **SC-001**: The first screen identifies the product, supported platform, and quick start link, with one current screenshot and meaningful alt text.
- **SC-002**: The quick start gives every command through opening the map and starting the sample, plus a recognizable result for the first attachment.
- **SC-003**: The metric guide covers CPU, Allocations, Calls, and Combined. It explains estimated values and unavailable or partial readings where applicable.
- **SC-004**: Both media files and all local links resolve, the data-flow diagram renders, and the offline publish anchor remains intact.
- **SC-005**: The screenshot and GIF each show at least three expanded modules and two visible cross-module relationships. The GIF shows changing activity on the fullscreen map.

## Clarifications

### Session 2026-11-29

- Q: What should the visuals show? → A: Include a representative screenshot and a fullscreen GIF with visible networks of interacting methods. The remaining outline is approved.

## Assumptions

- English is the documentation language. The product's English interface labels will appear verbatim in the walkthrough.
- The README describes the current working tree and uses the existing product specification, source and validation evidence as references.
- Capture the Combined map at desktop width with a representative example workload.
- The README and its supporting media are the product deliverables. The repository's Spec Kit artifacts record the design decisions and implementation work.
