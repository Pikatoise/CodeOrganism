# 19. Waits, contention and thread context

**Stage:** 3 · **Priority:** P2 · **Complexity:** High · **Status:** Complete for monitor and qualified Windows scheduler capture

## Problem and objective
High wall-clock latency is not necessarily a CPU hotspot.

## Proposed implementation
Investigate runtime contention, ThreadPool, thread scheduling/wait events and asynchronous execution context. Separate CPU time, wall time and off-CPU time; start with process metrics, then verified attribution. Never subtract incompatible measures to infer wait.

## Acceptance criteria
- [x] Qualify CPU, managed contention and scheduler waits on controlled fixtures. Report coverage, timing units and measured collection cost.
- [x] Add tests for the process-counter workflow and missing data.
- [x] Update documentation and record verified limitations.

The timeline shows managed `Monitor` waits, contention counts and completed ThreadPool work items alongside CPU and queue readings. The Windows CLI separately tracks blocked and ready intervals for the selected process. An opt-in stack mode reports the managed method observed at switch-out when the stack resolves. The reference trace resolved one of 40 completed intervals. Other intervals remain unattributed. See [Windows scheduler capture](../001-live-runtime-map/validation/advanced-diagnostics.md#windows-scheduler-capture).

## Dependencies
12, 17

## References
- [src/CodeOrganism.Connector.DotNet/](https://github.com/Pikatoise/CodeOrganism/blob/001-live-runtime-map/src/CodeOrganism.Connector.DotNet/)

## Scope guardrails
Preserve the existing contract and local-first approach. Never treat missing data as zero, sampling as exact counts, or observed adjacency as a proven call sequence.
