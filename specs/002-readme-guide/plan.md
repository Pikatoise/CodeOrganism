# Implementation Plan: CodeOrganism README

**Branch**: `001-live-runtime-map` | **Date**: 2026-11-29 | **Spec**: [CodeOrganism README](spec.md)

## Summary

Replace the root README with an English entry point for Windows .NET developers. Use the current map in a screenshot and an animated fullscreen tour, then guide readers through a real attachment and the supported diagnostic modes.

## Technical Context

- **Format**: GitHub Markdown, Mermaid, PNG and GIF.
- **Capture**: Existing Playwright dependency, Microsoft Edge, local .NET host, Connector v1 and FFmpeg.
- **Target**: GitHub repository view and Windows 11 x64 for the commands.
- **Validation**: Inspect media and rendered layout, follow local links, and run the existing browser scenarios for live CPU capture and the fullscreen map.
- **Scope**: README and two media files. Diagnostic behavior and the connector contract stay in the existing implementation.

## Constitution Check

The repository constitution has template placeholders and defines no project-specific gates. The change uses the current public workflows and adds no application dependencies or interfaces.

## Project Structure

```text
README.md
docs/readme/
├── runtime-map.png
└── runtime-map-fullscreen.gif
specs/002-readme-guide/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
└── tasks.md
```

## Phase 0: Research

Confirm source startup, Windows publish requirements, metric semantics, and how to show a connected method network. See [research](research.md).

## Phase 1: Design

Use the [approved outline](spec.md#proposed-readme-outline). Capture a populated Combined view and a fullscreen sequence that reveals the method network and moves between activity hotspots. Include an alt description and a caption for each visual. Use the [existing ingestion contract](../001-live-runtime-map/contracts/connector-v1.md) and [measurement model](../001-live-runtime-map/data-model.md#measurement).

Run the [README acceptance checks](quickstart.md) after implementation. The design uses existing observation entities and adds no contract.
