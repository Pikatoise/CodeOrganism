import type { GraphNode, Measurement, Snapshot } from "./graph/layout";
import { t } from "./language";
import { WindowHistory } from "./window-history";
import { download } from "./download";
import { importSpeedscope } from "./speedscope";

type Topology = Pick<Snapshot, "nodes" | "relationships">;
type SessionWindow = Omit<Snapshot, keyof Topology>;
type Writer = { write(data: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void>; abort(): Promise<void> };
type RecordState = {
  redact: boolean; aliases: Map<string, string>; session?: string; topology?: Topology;
  parts: Uint8Array<ArrayBuffer>[]; bytes: number; count: number; timer: number;
  writer?: Writer; pending: Promise<void>; queued: number; failed: boolean; last?: string;
};
const maxBytes = 8 * 1024 * 1024;
const maxWindows = 300;
const maxPending = 3 * 1024 * 1024;
const format = "codeorganism-session";
const button = document.querySelector<HTMLButtonElement>("#open-recording")!;
const dialog = document.querySelector<HTMLDialogElement>("#recording-dialog")!;
const start = document.querySelector<HTMLButtonElement>("#start-recording")!;
const stop = document.querySelector<HTMLButtonElement>("#stop-recording")!;
const scrub = document.querySelector<HTMLInputElement>("#redact-recording")!;
const file = document.querySelector<HTMLInputElement>("#open-session")!;
const status = document.querySelector<HTMLElement>("#recording-status")!;
const encoder = new TextEncoder();
export type Replay = { history: WindowHistory; latest: Snapshot; recovered: boolean };

export class Recording {
  private state?: RecordState;
  private available = false;
  private busy = false;

  constructor(openReplay: (replay: Replay) => void) {
    button.addEventListener("click", () => { this.update(); dialog.showModal(); });
    start.addEventListener("click", () => void this.begin());
    stop.addEventListener("click", () => void this.finish());
    file.addEventListener("change", async () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (!chosen || this.state || this.busy) return;
      this.busy = true;
      this.update();
      try {
        const replay = chosen.name.toLowerCase().endsWith(".json")
          ? { history: new WindowHistory(), latest: await importSpeedscope(chosen), recovered: false }
          : await readSession(chosen);
        status.textContent = replay.recovered ? t("Opened the recoverable part of the recording.") : "";
        openReplay(replay);
        dialog.close();
      } catch {
        status.textContent = t("The recording is invalid or exceeds the size limit.");
      } finally {
        this.busy = false;
        this.update();
      }
    });
  }

  show(snapshot: Snapshot | undefined, replay: boolean) {
    this.available = !replay && snapshot?.state === "live";
    this.update();
  }

  capture(snapshot: Snapshot) {
    const recording = this.state;
    if (!recording) return;
    if (recording.failed || recording.session && (recording.session !== snapshot.sessionId || snapshot.state !== "live")) {
      void this.finish();
      return;
    }
    if (snapshot.state !== "live" || snapshot.startMs == null || snapshot.endMs == null || !snapshot.nodes.length) return;
    const key = `${snapshot.startMs}/${snapshot.endMs}`;
    if (recording.last === key) return;
    recording.session = snapshot.sessionId;
    const { nodes, relationships, ...window } = snapshot;
    const topology = { nodes, relationships };
    const changed = recording.topology?.nodes !== nodes || recording.topology?.relationships !== relationships;
    const data = recording.redact ? redactWindow(window, recording.aliases) : window;
    const records = changed ? { kind: "window", window: data,
      topology: recording.redact ? redactTopology(topology, recording.aliases) : topology } : { kind: "window", window: data };
    const chunk = encoder.encode(JSON.stringify(records) + "\n");
    if (recording.count >= maxWindows || recording.bytes + chunk.length + 128 > maxBytes ||
        recording.queued + chunk.length > maxPending) {
      void this.finish();
      return;
    }
    recording.topology = topology;
    recording.last = key;
    recording.count++;
    this.write(recording, chunk);
  }

  private async begin() {
    if (!this.available || this.busy || this.state) return;
    const picker = (window as Window & { showSaveFilePicker?: (options: {
      suggestedName: string; types: { description: string; accept: Record<string, string[]> }[];
    }) => Promise<{ createWritable(): Promise<Writer> }> }).showSaveFilePicker;
    this.busy = true;
    this.update();
    let writer: Writer | undefined;
    try {
      writer = picker && await (await picker.call(window, {
        suggestedName: "CodeOrganism.cosession",
        types: [{ description: "CodeOrganism recording", accept: { "application/octet-stream": [".cosession"] } }]
      })).createWritable();
      const recording: RecordState = { redact: scrub.checked, aliases: new Map(), parts: [], bytes: 0,
        count: 0, timer: window.setTimeout(() => void this.finish(), 300_000), writer,
        pending: Promise.resolve(), queued: 0, failed: false };
      this.state = recording;
      this.write(recording, encoder.encode(JSON.stringify({ format, version: 1, redacted: recording.redact }) + "\n"));
      status.textContent = t("Recording in progress.");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        status.textContent = t("The recording could not be saved.");
    } finally {
      this.busy = false;
      this.update();
    }
  }

  private write(recording: RecordState, chunk: Uint8Array<ArrayBuffer>) {
    recording.bytes += chunk.length;
    if (!recording.writer) { recording.parts.push(chunk); return; }
    recording.queued += chunk.length;
    recording.pending = recording.pending.then(async () => {
      if (!recording.failed) await recording.writer!.write(chunk);
    }).catch(() => { recording.failed = true; }).finally(() => { recording.queued -= chunk.length; });
  }

  private async finish() {
    const recording = this.state;
    if (!recording || this.busy) return;
    this.state = undefined;
    this.busy = true;
    window.clearTimeout(recording.timer);
    this.update();
    try {
      if (!recording.count) {
        await recording.pending;
        await recording.writer?.abort();
        status.textContent = t("No windows were recorded.");
        return;
      }
      this.write(recording, encoder.encode(JSON.stringify({ kind: "end", windows: recording.count }) + "\n"));
      await recording.pending;
      if (recording.failed) throw new Error("Recording write failed.");
      if (recording.writer) await recording.writer.close();
      else download(new Blob(recording.parts, { type: "application/octet-stream" }), "CodeOrganism.cosession");
      status.textContent = t("Recording saved.");
    } catch {
      try { await recording.writer?.abort(); } catch { /* A failed writer may already be closed. */ }
      status.textContent = t("The recording could not be saved.");
    } finally {
      this.busy = false;
      this.update();
    }
  }

  private update() {
    const active = Boolean(this.state);
    start.disabled = this.busy || active || !this.available;
    stop.disabled = this.busy || !active;
    scrub.disabled = file.disabled = this.busy || active;
    button.setAttribute("aria-pressed", String(active));
  }
}

function alias(aliases: Map<string, string>, id: string) {
  let value = aliases.get(id);
  if (!value) { value = `node-${aliases.size + 1}`; aliases.set(id, value); }
  return value;
}

function redactTopology(topology: Topology, aliases: Map<string, string>): Topology {
  return {
    nodes: topology.nodes.map(node => {
      const id = alias(aliases, node.id);
      return { id, label: id, kind: node.kind, parentId: node.parentId ? alias(aliases, node.parentId) : null,
        library: node.library === "framework" || node.library === "third-party" ? node.library : undefined };
    }),
    relationships: topology.relationships.map(edge => ({ evidence: edge.evidence,
      sourceId: alias(aliases, edge.sourceId), targetId: alias(aliases, edge.targetId) }))
  };
}

function redactWindow(window: SessionWindow, aliases: Map<string, string>): SessionWindow {
  const reading = (row: Measurement) => ({ ...row, nodeId: alias(aliases, row.nodeId) });
  const windows = (items: SessionWindow["methodPeaks"]) => items?.map(item => ({ ...item, reading: reading(item.reading) }));
  return { ...window, sessionId: "redacted", source: { label: "Recorded process" }, endReason: undefined,
    measurements: window.measurements.map(reading), methodPeaks: windows(window.methodPeaks), moduleLatest: windows(window.moduleLatest),
    capabilities: window.capabilities.map(item => ({ ...item, method: "redacted-connector" })),
    allocationProfile: window.allocationProfile && { ...window.allocationProfile,
      types: window.allocationProfile.types.map(row => ({ ...row, typeName: alias(aliases, "\0type:" + row.typeName) })) },
    stackProfile: window.stackProfile && { ...window.stackProfile, frameIds: window.stackProfile.frameIds.map(id => id && alias(aliases, id)) }
  };
}

async function readSession(file: File): Promise<Replay> {
  const invalid = () => new Error("Invalid recording.");
  if (!file.size || file.size > maxBytes) throw invalid();
  const lines = (await file.text()).trimEnd().split("\n");
  const header = JSON.parse(lines.shift() ?? "") as { format?: unknown; version?: unknown };
  if (header.format !== format || header.version !== 1 || lines.length > maxWindows + 1) throw invalid();
  const sessionId = `replay-${crypto.randomUUID()}`;
  const history = new WindowHistory(maxWindows, maxBytes * 2);
  let last: Snapshot | undefined, topology: Topology | undefined, complete = false;
  for (const [index, line] of lines.entries()) {
    let entry: any;
    try { entry = JSON.parse(line); }
    catch (error) {
      if (index === lines.length - 1 && last) break;
      throw error;
    }
    if (entry.kind === "end" && index === lines.length - 1 && entry.windows === history.windows.length) {
      complete = true;
      break;
    }
    if (entry.kind !== "window") throw invalid();
    if (entry.topology) {
      if (!validTopology(entry.topology)) throw invalid();
      topology = entry.topology;
    }
    if (!topology || !validWindow(entry.window) || last && entry.window.startMs < last.endMs!) throw invalid();
    const snapshot: Snapshot = { ...entry.window, ...topology, sessionId, state: "live", range: undefined };
    last = snapshot;
    history.record(snapshot);
  }
  if (!last || !history.windows.length) throw invalid();
  return { history, latest: last, recovered: !complete };
}

export function validTopology(value: Topology) {
  const validNode = (node: GraphNode) => node && typeof node.id === "string" && typeof node.label === "string" &&
    ["module", "method", "unresolved"].includes(node.kind) && (node.parentId == null || typeof node.parentId === "string") &&
    (node.typeName == null || typeof node.typeName === "string") && (node.signature == null || typeof node.signature === "string");
  if (!Array.isArray(value.nodes) || value.nodes.length > 12_000 || !value.nodes.every(validNode) ||
      !Array.isArray(value.relationships) || value.relationships.length > 36_000) return false;
  const ids = new Set(value.nodes.map(node => node.id));
  return ids.size === value.nodes.length && value.nodes.every(node => !node.parentId || ids.has(node.parentId)) &&
    value.relationships.every(edge => edge && ids.has(edge.sourceId) && ids.has(edge.targetId) &&
      (edge.evidence == null || typeof edge.evidence === "string"));
}

export function validWindow(value: SessionWindow) {
  const readings = (rows: Measurement[]) => Array.isArray(rows) && rows.length <= 36_000 && rows.every(row =>
    row && typeof row.nodeId === "string" && typeof row.metric === "string" && typeof row.quality === "string" &&
    typeof row.complete === "boolean" && (row.value === null || Number.isFinite(row.value) && row.value >= 0));
  const stored = (rows: SessionWindow["moduleLatest"]) => rows == null || Array.isArray(rows) && rows.length <= 36_000 &&
    rows.every(row => row && Number.isSafeInteger(row.startMs) && Number.isSafeInteger(row.endMs) && row.startMs < row.endMs &&
      readings([row.reading]));
  if (!value || !Number.isSafeInteger(value.startMs) || !Number.isSafeInteger(value.endMs) ||
      value.startMs! < 0 || value.endMs! <= value.startMs! || !Number.isSafeInteger(value.version) ||
      typeof value.source?.label !== "string" || typeof value.lastUpdate !== "string" || !Number.isSafeInteger(value.gaps) ||
      !Array.isArray(value.capabilities) || value.capabilities.length > 3 || !value.capabilities.every(item =>
        item && typeof item.metric === "string" && typeof item.method === "string" && typeof item.unit === "string" &&
        typeof item.quality === "string") || !readings(value.measurements) || !stored(value.methodPeaks) || !stored(value.moduleLatest) ||
      !Array.isArray(value.loss) || value.loss.length > 512 || !value.loss.every(item => item && typeof item.kind === "string"))
    return false;
  const stack = value.stackProfile;
  if (stack && (!Array.isArray(stack.frameIds) || stack.frameIds.length > 4_096 ||
      !stack.frameIds.every(id => id === null || typeof id === "string") || !Array.isArray(stack.stacks) || stack.stacks.length > 256 ||
      !stack.stacks.every(path => path && Number.isSafeInteger(path.samples) && path.samples > 0 &&
        Array.isArray(path.frames) && path.frames.length > 0 && path.frames.length <= 128 &&
        path.frames.every(index => Number.isInteger(index) && index >= 0 && index < stack.frameIds.length))))
    return false;
  const runtime = value.runtime;
  if (runtime && (!Array.isArray(runtime.readings) || runtime.readings.length > 64 || !runtime.readings.every(row =>
    row && typeof row.counter === "string" && Number.isSafeInteger(row.timestampMs) && Number.isFinite(row.value)))) return false;
  const events = runtime?.events;
  if (events != null && (!Array.isArray(events) || events.length > 128 || !events.every(row => {
    if (!row || !Number.isSafeInteger(row.timestampMs) || row.timestampMs < value.startMs! ||
      row.timestampMs >= value.endMs!) return false;
    return row.kind === "gc-pause" || row.kind === "monitor-wait"
      ? typeof row.durationMs === "number" && Number.isFinite(row.durationMs) && row.durationMs > 0
      : (row.kind === "gc-started" || row.kind === "gc-finished") && row.durationMs == null;
  }))) return false;
  const allocations = value.allocationProfile;
  return !allocations || Array.isArray(allocations.types) && allocations.types.length <= 24 && allocations.types.every(row =>
    row && typeof row.typeName === "string" && Number.isFinite(row.bytes) && row.bytes >= 0) &&
    Number.isFinite(allocations.unresolvedBytes) && Number.isFinite(allocations.otherBytes);
}
