import type { Snapshot } from "./graph/layout";

// Measure the payload and shared topology as UTF-16 JSON.
type Topology = Pick<Snapshot, "nodes" | "relationships">;
type Revision = { topology: Topology; bytes: number; windows: number };
export type HistoryWindow = { start: number; end: number; gap: boolean; read(): Snapshot };
type StoredWindow = HistoryWindow & { bytes: number; revision: Revision };

export class WindowHistory {
  constructor(private readonly maxWindows = 60, private readonly maxBytes = 8 * 1024 * 1024) {}
  sessionId?: string;
  private readonly retained: StoredWindow[] = [];
  get windows(): readonly HistoryWindow[] { return this.retained; }
  private bytes = 0;
  private revision?: Revision;

  record(snapshot: Snapshot) {
    if (this.sessionId !== snapshot.sessionId) {
      this.retained.length = 0;
      this.bytes = 0;
      this.revision = undefined;
      this.sessionId = snapshot.sessionId;
    }
    const { startMs, endMs } = snapshot;
    if (startMs === null || endMs === null || endMs <= startMs || !snapshot.nodes.length) return;
    const previous = this.retained.at(-1);
    if (previous?.start === startMs && previous.end === endMs) return;
    const { nodes, relationships, ...window } = snapshot;
    const topology = { nodes, relationships };
    if (this.revision?.topology.nodes !== nodes || this.revision.topology.relationships !== relationships) {
      this.revision = { topology, bytes: JSON.stringify(topology).length * 2, windows: 0 };
    }
    const revision = this.revision;
    const json = JSON.stringify(window);
    const bytes = json.length * 2;
    if (bytes + revision.bytes > this.maxBytes) return;
    const gap = (previous !== undefined && previous.end < startMs) ||
      snapshot.loss.some(item => item.kind === "source-gap");
    while (this.retained.length >= this.maxWindows ||
      this.bytes + bytes + (revision.windows ? 0 : revision.bytes) > this.maxBytes) {
      const evicted = this.retained.shift()!;
      this.bytes -= evicted.bytes;
      if (--evicted.revision.windows === 0) this.bytes -= evicted.revision.bytes;
    }
    if (revision.windows++ === 0) this.bytes += revision.bytes;
    this.retained.push({ start: startMs, end: endMs, gap, bytes, revision,
      read: () => ({ ...JSON.parse(json), ...revision.topology }) as Snapshot });
    this.bytes += bytes;
  }
}
