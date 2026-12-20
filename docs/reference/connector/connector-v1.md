# Connector Ingestion Contract v1

[Entity and validation rules](../data-model.md) are normative. All routes use HTTP on the host-provided IPv4 loopback origin. The host supplies the producer with an ephemeral bearer credential out of band. Pass it in the Authorization header. Send JSON, valid UTF-8, and no executable markup. Keep credentials out of URLs and logs.

## Lifecycle

| Method and path | Request and response |
|---|---|
| `POST /api/connector/v1/sessions` | Register via `requestId`, `version` (integer 1), `source` and `capabilities`. Returns 201 with `sessionId` and `limits`. Retrying with the same source ID, request ID and payload returns the same result while the session exists. Reusing the same source and request IDs with a changed payload returns 409 `registration-conflict`. |
| `POST /api/connector/v1/sessions/{sessionId}/batches` | Send one topology and measurement interval. Returns 202 after validating and atomically admitting the batch. |
| `POST /api/connector/v1/sessions/{sessionId}/end` | End with a typed reason (`detached`, `target-exited`, `producer-error`). Repeated end is idempotent. |

A new source receives 409 `session-in-use` while a source is active. Errors use `{ "code": "...", "message": "..." }`. Use 400 for invalid payload, 401/403 for invalid access, 404 for unknown session, 409 for incompatible versions or conflicts, 413 for oversized body and 429 for retryable overload. HTTP failures must not partially apply a batch. The host expires a silent source after its advertised inactivity bound. Browser detach ends its displayed session and stops a first-party collector without terminating the target.

## Example

Registration request:

```json
{
  "requestId": "62ae266b-d704-45c0-a029-096efbfbc8ea",
  "version": 1,
  "source": { "id": "fixture", "label": "Sample connector" },
  "capabilities": [{ "metric": "calls", "unit": "count", "method": "entry-counter", "quality": "exact" }]
}
```

First batch:

```json
{
  "sequence": 1,
  "startMs": 0,
  "endMs": 1000,
  "nodes": [
    { "id": "orders", "kind": "module", "label": "Orders" },
    { "id": "run", "kind": "method", "parentId": "orders", "label": "Run" }
  ],
  "relationships": [],
  "measurements": [
    { "nodeId": "run", "metric": "calls", "value": 12, "quality": "exact", "complete": true }
  ],
  "loss": []
}
```

Units are `ms` for CPU, `byte` for allocations and `count` for calls. Relationship entries contain `sourceId`, `targetId` and `evidence` (`stack-adjacency` or `instrumented-call`). Publish no more than one measurement per metric/node/interval. Omitted unsupported metrics are unavailable. Omitted measurements for a supported metric are unavailable unless explicitly published as zero. Loss entries carry `kind` (`source-events`, `source-gap`, `unresolved-attribution` or `topology-limit`), optional `metric` and optional `count`.

Optional method metadata includes `typeName`, `signature` and `identity`. The identity carries the assembly name, version, culture and public key token, the module version ID, the MethodDef token, the declaring type name, method name, signature and generic arity. Use the metadata from the method's own build. Leave it out when it is unavailable.

An optional `runtime` window carries process counters with relative `timestampMs`, `value` and, for increments, `intervalMs`. It can also carry up to 128 CoreCLR `events` with `kind` and `timestampMs`. GC suspensions and completed monitor waits include `durationMs` and are timestamped at completion. Every timestamp belongs to the batch's half-open window. The `incomplete` flag indicates runtime data loss. The window carries no node, thread or method attribution.

An optional `stackProfile` carries `frameIds`, `stacks`, `droppedSamples` and `incomplete`. The frame table begins with a null entry for an unresolved frame. Each stack references frame-table indices from root to leaf and has a positive `samples` weight. Up to 256 paths, 128 frames per path and 4,096 stored frame references are accepted. These weights describe sampled paths. Keep instrumented relationship evidence in `relationships`.

An optional `allocationProfile` carries up to 24 estimated type totals with `typeName` and `bytes`, plus `unresolvedBytes`, `otherBytes` and `incomplete`. The totals use process-wide sampled allocation ticks.

`GET /api/connector/versions` lists supported protocol versions, accepted metric units and qualities, and the current limits. A v1 client can still register directly if an older host returns 404. `ConnectorClient.DiscoverAsync` exposes this descriptor. Validate request shape using the [language-neutral JSON schema](connector-v1.schema.json). The host also validates interval ordering, uniqueness, references and request budgets.

Sequence starts at 1 and increases per source. Retrying the latest accepted sequence with the same batch is idempotent. A conflicting replay is rejected. Following overload, retry the unaccepted batch within the producer's bounded queue. If it must be dropped, skip its sequence and report the resulting gap on the next accepted batch. An exact cumulative interval may span missed checkpoints only when coverage and endpoints are both known. Do not split such a count into fabricated shorter windows.

Publish observations for methods and unresolved buckets. The host derives module totals. Node ID `$unresolved` is reserved for the host's overflow bucket. Include topology upserts again when referencing IDs that may have been skipped after a lost or truncated batch. The registration response advertises `maxBatchBytes`, `maxNodes`, `maxRelationships`, `minIntervalMs` and `inactivityMs` under `limits`.

## Local boundaries

Bind to `127.0.0.1` by default. The Docker image binds inside its own network namespace and publishes through a loopback-only host mapping with the same port. Validate the actual Host authority and reject cross-origin mutations. Protect browser control with a per-launch UI session and same-origin anti-CSRF mechanism. Producer credentials cannot issue browser control commands. The original browser SSE endpoint sends the latest full snapshot. Opt in with `?format=delta` for window deltas and SSE event IDs. A retained `Last-Event-ID` resumes the next window with a full snapshot. Clients with no cursor can add `history=1` to start at the oldest retained snapshot. Browser snapshots never include ingress credentials or raw diagnostic events. Distribute the producer endpoint and credential over a local process-owned channel for first-party connectors. The operator can authorize a third-party connector explicitly.

The browser listens on `GET /api/view/v1/events`. Each `snapshot` event contains a full snapshot with `sessionId` and per-session `version`. Treat a different `sessionId` as a replacement even when the version resets. Reconnection receives current state. `gaps` counts discontinuities seen since registration.
