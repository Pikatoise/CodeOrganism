import type { Snapshot } from "./graph/layout";

// Budget the retained SSE text at two bytes per UTF-16 code unit.
const maxBytes = 8 * 1024 * 1024;
const maxWindows = 60;

export class WindowHistory {
  sessionId?: string;
  readonly windows: { start: number; end: number; gap: boolean; json: string }[] = [];
  private bytes = 0;

  record(snapshot: Snapshot, json: string) {
    if (this.sessionId !== snapshot.sessionId) {
      this.windows.length = 0;
      this.bytes = 0;
      this.sessionId = snapshot.sessionId;
    }
    const { startMs, endMs } = snapshot;
    if (startMs === null || endMs === null || endMs <= startMs || !snapshot.nodes.length) return;
    const previous = this.windows.at(-1);
    if (previous?.start === startMs && previous.end === endMs) return;
    const size = json.length * 2;
    if (size > maxBytes) return;
    const gap = (previous !== undefined && previous.end < startMs) ||
      snapshot.loss.some(item => item.kind === "source-gap");
    while (this.windows.length >= maxWindows || this.bytes + size > maxBytes) {
      this.bytes -= this.windows.shift()!.json.length * 2;
    }
    this.windows.push({ start: startMs, end: endMs, gap, json });
    this.bytes += size;
  }
}
