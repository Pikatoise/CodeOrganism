import type { GraphNode, Measurement, Relationship, Snapshot } from "./graph/layout";
import type { HistoryWindow } from "./window-history";
import { mergeProfiles } from "./stack-profile";

export function aggregateRange(entries: readonly HistoryWindow[]): Snapshot | string {
  if (!entries.length) return "Choose a retained range.";
  const windows = entries.map(entry => entry.read());
  const last = windows.at(-1)!;
  const signature = (snapshot: Snapshot) => JSON.stringify(snapshot.capabilities.map(capability =>
    JSON.stringify([capability.metric, capability.method, capability.unit, capability.quality])).sort((a, b) => a.localeCompare(b)));
  const expected = signature(last);
  const nodes = new Map<string, GraphNode>();
  const relationships = new Map<string, Relationship>();
  const loss = new Map<string, Snapshot["loss"][number]>();
  const readings = new Map<string, { row: Measurement; count: number }>();
  let coveredMs = 0, endMs: number | undefined;
  let dropped = false;
  for (const [index, snapshot] of windows.entries()) {
    const start = snapshot.startMs!, end = snapshot.endMs!;
    if (snapshot.sessionId !== last.sessionId || expected !== signature(snapshot)) return "The range uses incompatible measurements.";
    if (endMs !== undefined && endMs > start) return "The range contains overlapping windows.";
    if (endMs !== undefined && (endMs < start || entries[index].gap)) dropped = true;
    endMs = end;
    coveredMs += end - start;
    for (const node of snapshot.nodes) nodes.set(node.id, node);
    for (const edge of snapshot.relationships) relationships.set(JSON.stringify([edge.sourceId, edge.targetId, edge.evidence]), edge);
    for (const item of snapshot.loss) {
      if (index > 0 || item.kind !== "source-gap") loss.set(JSON.stringify([item.kind, item.metric ?? null]), item);
    }
    for (const row of snapshot.measurements) {
      if (row.value == null || !row.complete) continue;
      const interrupted = snapshot.loss.some(item => (item.kind === "source-events" || item.kind === "topology-limit") &&
        (item.metric == null || item.metric === row.metric));
      if (interrupted) continue;
      const key = JSON.stringify([row.nodeId, row.metric, row.quality]);
      const item = readings.get(key);
      if (item) {
        item.row.value! += row.value;
        item.count++;
      } else {
        readings.set(key, { row: { ...row }, count: 1 });
      }
    }
  }
  const startMs = windows[0].startMs!;
  if (coveredMs <= 0) return "Choose a retained range.";
  if (dropped) loss.set('["source-gap",null]', { kind: "source-gap" });
  const measurements = [...readings.values()].flatMap(({ row, count }) => {
    if (count !== windows.length || !Number.isFinite(row.value) ||
        (row.metric === "calls" && !Number.isSafeInteger(row.value))) return [];
    if (dropped && row.value === 0) return [];
    return [{ ...row, complete: !dropped }];
  });
  return { ...last, startMs, endMs: last.endMs, range: { coveredMs, windowCount: windows.length },
    nodes: [...nodes.values()], relationships: [...relationships.values()],
    measurements, methodPeaks: undefined, moduleLatest: undefined, runtime: undefined, allocationProfile: undefined,
    stackProfile: mergeProfiles(windows.map(snapshot => snapshot.stackProfile), dropped), loss: [...loss.values()] };
}
