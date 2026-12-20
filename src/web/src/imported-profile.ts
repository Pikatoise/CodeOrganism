import type { GraphNode, Relationship, Snapshot, StackProfile } from "./graph/layout";
import { isRussian, number, t } from "./language";

export const maxProfileBytes = 8 * 1024 * 1024;
export const profileUnits = ["none", "nanoseconds", "microseconds", "milliseconds", "seconds", "bytes"] as const;
export type ProfileUnit = typeof profileUnits[number];
export type ProfileFrame = { name: string; file?: string; line?: number; col?: number };
export type ProfileOrigin = {
  format: "speedscope" | "pprof";
  unit: ProfileUnit;
  startValue: number;
  frames: ProfileFrame[];
  metric?: string;
};
export type ProfileSelection = {
  names: string[];
  active: number;
  open(index: number): Snapshot;
};

const units = { none: "", seconds: "s", milliseconds: "ms", microseconds: "µs", nanoseconds: "ns", bytes: "B" };
const precision = {
  en: new Intl.NumberFormat("en-US", { maximumSignificantDigits: 12 }),
  ru: new Intl.NumberFormat("ru-RU", { maximumSignificantDigits: 12 })
};

export function stackWeight(profile: StackProfile, weight: number, suffix?: string) {
  const unit = profile.origin?.unit;
  if (!unit || unit === "none") return suffix ? `${number(weight)} ${t(suffix)}` : number(weight);
  return `${precision[isRussian() ? "ru" : "en"].format(weight)} ${units[unit]}`;
}

export function requireProfile(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid or unsupported stack profile.");
}

// Repeated paths share space. Refuse profiles we cannot represent without discarding weight.
export class ProfilePaths {
  private readonly paths = new Map<string, StackProfile["stacks"][number]>();
  private references = 0;

  add(frames: number[], weight: number) {
    requireProfile(frames.length > 0 && frames.length <= 128 && Number.isFinite(weight) && weight > 0);
    const key = frames.join(",");
    const path = this.paths.get(key);
    if (path) path.samples += weight;
    else {
      this.references += frames.length;
      requireProfile(this.references <= 4_096 && this.paths.size < 256);
      this.paths.set(key, { frames: frames.slice(), samples: weight });
    }
  }

  get stacks() { return [...this.paths.values()]; }
}

// A shared table may contain other threads' symbols or an unused null slot from Connector v1.
function compactFrames<T>(table: T[], stacks: StackProfile["stacks"]) {
  const used = new Set(stacks.flatMap(stack => stack.frames));
  const remap = new Map<number, number>();
  const frames = table.filter((_, i) => {
    if (!used.has(i)) return false;
    remap.set(i, remap.size);
    return true;
  });
  requireProfile(remap.size === used.size);
  stacks = stacks.map(path => ({ ...path, frames: path.frames.map(frame => remap.get(frame)!) }));
  return { frames, stacks, remap };
}

export function profileForExport(profile: StackProfile): StackProfile {
  if (profile.origin) return profile;
  const { frames, stacks } = compactFrames(profile.frameIds, profile.stacks);
  return { ...profile, frameIds: frames, stacks };
}

// File imports stay separate from live Connector v1 data. Their weights may be durations or bytes.
export function importedSnapshot(name: string, origin: ProfileOrigin, unresolved: Set<number>,
  paths: StackProfile["stacks"], incomplete = false, droppedSamples = 0): Snapshot {
  requireProfile(name.length <= 1_024 && origin.frames.length <= 4_096 && paths.length > 0 && paths.length <= 256);
  const { frames, stacks, remap } = compactFrames(origin.frames, paths);
  const missing = new Set([...unresolved].map(i => remap.get(i)));
  const nodes: GraphNode[] = [{ id: "profile", kind: "module", label: origin.format }];
  const frameIds = frames.map((frame, index) => {
    if (missing.has(index)) return null;
    const id = `frame-${index}`;
    nodes.push({ id, kind: "method", label: frame.name || "Unnamed frame", parentId: "profile" });
    return id;
  });
  const relationships = new Map<string, Relationship>();
  let references = 0, total = 0;
  for (const { frames, samples } of stacks) {
    references += frames.length;
    total += samples;
    requireProfile(references <= 4_096 && frames.length > 0 && frames.length <= 128 &&
      frames.every(frame => Number.isInteger(frame) && frame >= 0 && frame < frameIds.length) &&
      Number.isFinite(samples) && samples > 0 && total <= Number.MAX_SAFE_INTEGER &&
      (origin.unit !== "none" && origin.unit !== "bytes" || Number.isSafeInteger(samples)));
    for (let i = 1; i < frames.length; i++) {
      const sourceId = frameIds[frames[i - 1]], targetId = frameIds[frames[i]];
      if (sourceId !== null && targetId !== null)
        relationships.set(`${sourceId}/${targetId}`, { sourceId, targetId, evidence: "stack-adjacency" });
    }
  }
  return { sessionId: `replay-${crypto.randomUUID()}`, version: 1, state: "live", source: { label: name },
    startMs: null, endMs: null, nodes, relationships: [...relationships.values()], measurements: [],
    capabilities: [], loss: [], gaps: 0, lastUpdate: new Date().toISOString(),
    stackProfile: { frameIds, stacks, incomplete, droppedSamples, origin: { ...origin, frames } } };
}
