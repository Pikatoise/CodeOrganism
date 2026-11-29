# CodeOrganism — improvement package

Original audit: November 29, 2026. Working branch: [001-live-runtime-map](https://github.com/Pikatoise/CodeOrganism/tree/001-live-runtime-map).

The roadmap links to 27 proposed tasks. The audit, competitor review, architecture notes, and offline concepts provide background. The concepts use synthetic UI data, with repository benchmarks labeled where shown. The task IDs retain their original numbering.

## Start here
- [AUDIT.md](AUDIT.md) — current state, strengths, limitations and measurements.
- [ROADMAP.md](ROADMAP.md) — tasks, priorities and dependencies.
- [ARCHITECTURE.md](ARCHITECTURE.md) — current and proposed architecture, invariants.
- [COMPETITORS.md](COMPETITORS.md) — competing tools and relevant ideas.
- [Offline prototype catalog](prototypes/html/index.html) — prototype catalog.
- [Task backlog](../../specs/backlog/) — standalone task specifications for a coding agent.
- [Prototype images](prototypes/images/) — editable SVGs and PNG previews.

## Agent workflow
1. Read AUDIT, ARCHITECTURE and ROADMAP.
2. Select one task and verify its assumptions in the current checkout.
3. Agree on the UI reference from the HTML/images where relevant.
4. Implement only the chosen task, run acceptance checks and record results. Concepts are not approved requirements.

Limitations: original audit measurements were not independently reproduced; competitor research was carried forward rather than reverified during packaging. Ordering and formats are proposed decisions, subject to change.
