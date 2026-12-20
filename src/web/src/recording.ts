import type { GraphNode, Measurement, Snapshot } from "./graph/layout";
import { t } from "./language";
import { WindowHistory } from "./window-history";
import { download } from "./download";
import { readSpeedscope } from "./speedscope";
import { readPprof } from "./pprof";
import type { ProfileSelection } from "./imported-profile";

type Topology = Pick<Snapshot, "nodes" | "relationships">;
type SessionWindow = Omit<Snapshot, keyof Topology>;
type Writer = { write(data: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void>; abort(): Promise<void> };
type RecordState = {
  redact: boolean; aliases: Map<string, string>; session: string; topology?: Topology;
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
  private liveSession?: string;
  private busy = false;

  constructor(openReplay: (replay: Replay) => void) {
    const picker = document.querySelector<HTMLElement>("#profile-picker")!;
    const index = document.querySelector<HTMLSelectElement>("#profile-index")!;
    const open = document.querySelector<HTMLButtonElement>("#open-profile")!;
    let profiles: ProfileSelection | undefined;
    function clearProfiles() {
      profiles = undefined;
      picker.hidden = true;
      index.replaceChildren();
    }
    function showProfile() {
      if (!profiles) return;
      try {
        const latest = profiles.open(index.selectedIndex);
        status.textContent = "";
        openReplay({ history: new WindowHistory(), latest, recovered: false });
        dialog.close();
      } catch {
        status.textContent = t("The profile is invalid or exceeds the size limit.");
      }
    }
    dialog.addEventListener("close", clearProfiles);
    open.addEventListener("click", showProfile);
    button.addEventListener("click", () => { this.update(); dialog.showModal(); });
    start.addEventListener("click", () => { clearProfiles(); void this.begin(); });
    stop.addEventListener("click", () => void this.finish());
    file.addEventListener("change", async () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (!chosen || this.state || this.busy) return;
      this.busy = true;
      clearProfiles();
      status.textContent = "";
      this.update();
      const pprof = /\.(pprof|pb|gz|prof)$/i.test(chosen.name);
      const isProfile = pprof || chosen.name.toLowerCase().endsWith(".json");
      try {
        if (isProfile) {
          const selection = await (pprof ? readPprof(chosen) : readSpeedscope(chosen));
          if (!dialog.open) return;
          profiles = selection;
          index.replaceChildren(...selection.names.map((name, i) => new Option(name || String(i + 1), String(i))));
          index.selectedIndex = selection.active;
          if (selection.names.length === 1) showProfile();
          else { picker.hidden = false; index.focus(); }
          return;
        }
        const replay = await readSession(chosen);
        if (!dialog.open) return;
        status.textContent = replay.recovered ? t("Opened the recoverable part of the recording.") : "";
        openReplay(replay);
        dialog.close();
      } catch {
        status.textContent = t(isProfile ? "The profile is invalid or exceeds the size limit." :
          "The recording is invalid or exceeds the size limit.");
      } finally {
        this.busy = false;
        this.update();
      }
    });
  }

  show(snapshot: Snapshot | undefined, replay: boolean) {
    this.liveSession = !replay && snapshot?.state === "live" ? snapshot.sessionId : undefined;
    this.update();
  }

  capture(snapshot: Snapshot) {
    const recording = this.state;
    if (!recording) return;
    if (recording.failed || recording.session !== snapshot.sessionId || snapshot.state !== "live") {
      void this.finish();
      return;
    }
    if (snapshot.startMs == null || snapshot.endMs == null || !snapshot.nodes.length) return;
    const key = `${snapshot.startMs}/${snapshot.endMs}`;
    if (recording.last === key) return;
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
    const session = this.liveSession;
    if (!session || this.busy || this.state) return;
    const redact = scrub.checked;
    const picker = (window as Window & { showSaveFilePicker?: (options: {
      suggestedName: string; types: { description: string; accept: Record<string, string[]> }[];
    }) => Promise<{ createWritable(): Promise<Writer> }> }).showSaveFilePicker;
    this.busy = true;
    this.update();
    try {
      const handle = picker && await picker.call(window, {
        suggestedName: "CodeOrganism.cosession",
        types: [{ description: "CodeOrganism recording", accept: { "application/octet-stream": [".cosession"] } }]
      });
      const writer = this.liveSession === session ? await handle?.createWritable() : undefined;
      if (this.liveSession !== session) {
        await writer?.abort();
        status.textContent = t("No windows were recorded.");
        return;
      }
      const recording: RecordState = { session, redact, aliases: new Map(), parts: [], bytes: 0,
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
    start.disabled = this.busy || active || !this.liveSession;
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
  const lines = (await file.text()).trimEnd().split("\n", maxWindows + 3);
  const header = JSON.parse(lines.shift() ?? "") as { format?: unknown; version?: unknown };
  if (header.format !== format || header.version !== 1 || lines.length > maxWindows + 1) throw invalid();
  const sessionId = `replay-${crypto.randomUUID()}`;
  const history = new WindowHistory(maxWindows, maxBytes * 2);
  let originalSession: string | undefined;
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
    if (entry.kind !== "window" || index >= maxWindows) throw invalid();
    if (entry.topology) {
      if (!validTopology(entry.topology)) throw invalid();
      topology = { nodes: entry.topology.nodes, relationships: entry.topology.relationships };
    }
    if (!topology || !entry.window || entry.window.range != null || entry.window.state !== "live") throw invalid();
    const snapshot: Snapshot = { ...entry.window, ...topology };
    originalSession ??= snapshot.sessionId;
    if (!validWindow(snapshot) || originalSession !== snapshot.sessionId ||
        last && (snapshot.version <= last.version || snapshot.startMs! < last.endMs!)) throw invalid();
    last = { ...snapshot, sessionId };
    history.record(last);
    if (history.windows.length !== index + 1) throw invalid();
  }
  if (!last || !history.windows.length) throw invalid();
  return { history, latest: last, recovered: !complete };
}

function text(value: unknown, limit = Infinity): value is string {
  return typeof value === "string" && value.length <= limit && /\S/.test(value);
}

function validIdentity(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const id = value as Record<string, unknown>;
  return text(id.moduleVersionId) && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id.moduleVersionId) &&
    id.moduleVersionId !== "00000000-0000-0000-0000-000000000000" &&
    typeof id.metadataToken === "number" && Number.isInteger(id.metadataToken) &&
    id.metadataToken > 0x06000000 && id.metadataToken <= 0x06ffffff &&
    text(id.assembly, 512) && text(id.assemblyVersion, 64) && text(id.typeName, 512) &&
    text(id.name, 512) && text(id.signature, 1024) && typeof id.culture === "string" && id.culture.length <= 64 &&
    typeof id.publicKeyToken === "string" && id.publicKeyToken.length <= 16 &&
    typeof id.genericArity === "number" && Number.isInteger(id.genericArity) && id.genericArity >= 0 && id.genericArity <= 1024;
}

export function validTopology(value: Topology) {
  if (!Array.isArray(value.nodes) || value.nodes.length > 12_000 ||
      !Array.isArray(value.relationships) || value.relationships.length > 36_000) return false;
  const kinds = new Map<string, GraphNode["kind"]>();
  for (const node of value.nodes) {
    if (!node || !text(node.id) || kinds.has(node.id) || !text(node.label) ||
        !["module", "method", "unresolved"].includes(node.kind) ||
        (node.library != null && typeof node.library !== "string") ||
        (node.typeName != null && (typeof node.typeName !== "string" || node.typeName.length > 512)) ||
        (node.signature != null && (typeof node.signature !== "string" || node.signature.length > 1024)) ||
        (node.identity != null && (node.kind !== "method" || !validIdentity(node.identity)))) return false;
    kinds.set(node.id, node.kind);
  }
  return value.nodes.every(node => node.parentId == null ? node.kind !== "method" :
    node.kind !== "module" && kinds.get(node.parentId) === "module") &&
    value.relationships.every(edge => edge && kinds.has(edge.sourceId) && kinds.has(edge.targetId) &&
      (edge.evidence == null || edge.evidence === "stack-adjacency" || edge.evidence === "instrumented-call"));
}

function validStacks(value: Snapshot, kinds: ReadonlyMap<string, GraphNode["kind"]>) {
  const profile = value.stackProfile;
  if (profile == null) return true;
  // A merged range can combine multiple Int32 counts and add an unresolved slot to 4,096 distinct frames.
  const maxCount = value.range ? Number.MAX_SAFE_INTEGER : 2_147_483_647;
  if (profile.origin !== undefined || typeof profile.incomplete !== "boolean" ||
      !Number.isSafeInteger(profile.droppedSamples) || profile.droppedSamples < 0 || profile.droppedSamples > maxCount ||
      !Array.isArray(profile.frameIds) || profile.frameIds.length > (value.range ? 4_097 : 4_096) ||
      profile.frameIds[0] !== null || !profile.frameIds.every(id => id === null || kinds.get(id) === "method") ||
      !Array.isArray(profile.stacks) || profile.stacks.length > 256) return false;
  let references = 0, total = 0;
  for (const path of profile.stacks) {
    if (!path || !Number.isSafeInteger(path.samples) || path.samples < 1 || path.samples > maxCount ||
        !Array.isArray(path.frames) || !path.frames.length || path.frames.length > 128 ||
        !path.frames.every(index => Number.isInteger(index) && index >= 0 && index < profile.frameIds.length)) return false;
    references += path.frames.length;
    total += path.samples;
  }
  return references <= 4_096 && Number.isSafeInteger(total);
}

const units = new Map([["cpu", "ms"], ["calls", "count"], ["allocation", "byte"]]);
const lossKinds = new Set(["source-events", "source-gap", "unresolved-attribution", "topology-limit"]);

function validMeasurements(value: Snapshot, kinds: ReadonlyMap<string, GraphNode["kind"]>) {
  if (!Array.isArray(value.capabilities) || !value.capabilities.length || value.capabilities.length > units.size) return false;
  const qualities = new Map<string, string>();
  for (const item of value.capabilities) {
    if (!item || qualities.has(item.metric) || !text(item.method) || !units.has(item.metric) ||
        units.get(item.metric) !== item.unit || !["exact", "estimated"].includes(item.quality)) return false;
    qualities.set(item.metric, item.quality);
  }
  const seen = new Set<string>();
  function reading(row: Measurement) {
    if (!row || !kinds.has(row.nodeId) || !qualities.has(row.metric) || typeof row.complete !== "boolean") return false;
    const key = row.metric + "/" + row.nodeId;
    if (seen.has(key)) return false;
    seen.add(key);
    if (row.quality === "unavailable") return row.value === null && !row.complete;
    if (row.quality !== qualities.get(row.metric) || row.value == null || !nonNegative(row.value) ||
        (row.metric === "calls" && !Number.isSafeInteger(row.value))) return false;
    if (row.value === 0 && !row.complete) {
      // Early hosts saved incomplete zeros for module and topology overflow rollups.
      const kind = kinds.get(row.nodeId);
      if (kind !== "module" && !(kind === "unresolved" && value.loss.some(loss => loss.kind === "topology-limit"))) return false;
      row.value = null;
      row.quality = "unavailable";
    }
    return true;
  }
  function stored(rows: Snapshot["methodPeaks"], kind: GraphNode["kind"]) {
    seen.clear();
    return rows == null || Array.isArray(rows) && rows.length <= 36_000 &&
      rows.every(row => row && Number.isSafeInteger(row.startMs) && Number.isSafeInteger(row.endMs) &&
        row.startMs >= 0 && row.startMs < row.endMs && row.endMs <= value.endMs! &&
        reading(row.reading) && kinds.get(row.reading.nodeId) === kind);
  }
  return Array.isArray(value.measurements) && value.measurements.length <= 36_000 && value.measurements.every(reading) &&
    stored(value.methodPeaks, "method") && stored(value.moduleLatest, "module");
}

function validLoss(item: Snapshot["loss"][number] & { count?: number | null }) {
  return item && lossKinds.has(item.kind) && (item.metric == null || units.has(item.metric)) &&
    (item.count == null || Number.isSafeInteger(item.count) && item.count >= 0);
}

export function validWindow(value: Snapshot) {
  if (!value || !text(value.sessionId) || !text(value.source?.label) || typeof value.lastUpdate !== "string" ||
      !Number.isSafeInteger(value.version) || value.version < 1 || !Number.isSafeInteger(value.gaps) || value.gaps < 0 ||
      !Array.isArray(value.loss) || value.loss.length > 512 || !value.loss.every(validLoss)) return false;
  const { startMs, endMs, range } = value;
  if (startMs == null || endMs == null || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) ||
      startMs < 0 || endMs <= startMs) return false;
  if (range != null && (!Number.isSafeInteger(range.windowCount) || range.windowCount < 1 || range.windowCount > maxWindows ||
      !Number.isSafeInteger(range.coveredMs) || range.coveredMs < range.windowCount || range.coveredMs > endMs - startMs)) return false;
  const kinds = new Map(value.nodes.map(node => [node.id, node.kind]));
  return validMeasurements(value, kinds) && validStacks(value, kinds) &&
    validRuntime(value.runtime, startMs, endMs) && validAllocations(value.allocationProfile);
}

const counters = new Set(["exceptions", "gen0-collections", "gen1-collections", "gen2-collections",
  "gc-pause-ms", "heap-bytes", "thread-pool-queue", "thread-pool-threads", "monitor-contentions", "thread-pool-completed-items"]);

function nonNegative(value: number) {
  return Number.isFinite(value) && value >= 0;
}

function validRuntime(runtime: Snapshot["runtime"], startMs: number, endMs: number) {
  if (runtime == null) return true;
  const inWindow = (time: number) => Number.isSafeInteger(time) && time >= startMs && time < endMs;
  if (typeof runtime.incomplete !== "boolean" || !Array.isArray(runtime.readings) || runtime.readings.length > 64 ||
      !runtime.readings.every(row => row && counters.has(row.counter) && inWindow(row.timestampMs) &&
        nonNegative(row.value) && (row.intervalMs == null || Number.isFinite(row.intervalMs) && row.intervalMs > 0))) return false;
  const { events } = runtime;
  return events == null || Array.isArray(events) && events.length <= 128 && events.every(row => {
    if (!row || !inWindow(row.timestampMs)) return false;
    return row.kind === "gc-pause" || row.kind === "monitor-wait"
      ? typeof row.durationMs === "number" && Number.isFinite(row.durationMs) && row.durationMs > 0
      : (row.kind === "gc-started" || row.kind === "gc-finished") && row.durationMs == null;
  });
}

function validAllocations(profile: Snapshot["allocationProfile"]) {
  return profile == null || typeof profile.incomplete === "boolean" &&
    Array.isArray(profile.types) && profile.types.length <= 24 &&
    profile.types.every(row => row && text(row.typeName, 256) && nonNegative(row.bytes)) &&
    nonNegative(profile.unresolvedBytes) && nonNegative(profile.otherBytes);
}
