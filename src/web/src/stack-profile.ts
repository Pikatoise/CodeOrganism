import type { StackProfile } from "./graph/layout";

export type Path = { frames: (string | null)[]; samples: number };
type Summary = { paths: Path[]; total: number; unresolvedLeaves: number; inclusive: Map<string, number>;
  self: Map<string, number>; links: Map<string, number> };
const cache = new WeakMap<StackProfile, Summary>();
export const linkKey = (caller: string, callee: string) => JSON.stringify([caller, callee]);

export function summarize(profile: StackProfile): Summary {
  const cached = cache.get(profile);
  if (cached) return cached;
  const summary: Summary = { paths: [], total: 0, unresolvedLeaves: 0, inclusive: new Map(),
    self: new Map(), links: new Map() };
  for (const stack of profile.stacks) {
    const frames = stack.frames.map(index => profile.frameIds[index] ?? null);
    summary.total += stack.samples;
    summary.paths.push({ frames, samples: stack.samples });
    for (const id of new Set(frames)) if (id !== null) {
      summary.inclusive.set(id, (summary.inclusive.get(id) ?? 0) + stack.samples);
    }
    const leaf = frames.at(-1);
    if (leaf == null) summary.unresolvedLeaves += stack.samples;
    else summary.self.set(leaf, (summary.self.get(leaf) ?? 0) + stack.samples);
    const seen = new Set<string>();
    for (let i = 1; i < frames.length; i++) {
      const caller = frames[i - 1], callee = frames[i];
      if (caller === null || callee === null) continue;
      seen.add(linkKey(caller, callee));
    }
    for (const key of seen) summary.links.set(key, (summary.links.get(key) ?? 0) + stack.samples);
  }
  summary.paths.sort((a, b) => b.samples - a.samples);
  cache.set(profile, summary);
  return summary;
}

export function mergeProfiles(profiles: readonly (StackProfile | undefined)[], gaps: boolean): StackProfile | undefined {
  if (!profiles.some(Boolean)) return undefined;
  const result: StackProfile = { frameIds: [null], stacks: [], droppedSamples: 0, incomplete: gaps };
  const frames = new Map<string, number>();
  const paths = new Map<string, StackProfile["stacks"][number]>();
  let references = 0;
  for (const profile of profiles) {
    if (!profile) { result.incomplete = true; continue; }
    result.incomplete ||= profile.incomplete;
    result.droppedSamples += profile.droppedSamples;
    for (const path of summarize(profile).paths) {
      const key = JSON.stringify(path.frames);
      const known = paths.get(key);
      if (known) { known.samples += path.samples; continue; }
      if (paths.size >= 256 || references + path.frames.length > 4_096) {
        result.droppedSamples += path.samples;
        result.incomplete = true;
        continue;
      }
      const indices = path.frames.map(id => {
        if (id === null) return 0;
        let index = frames.get(id);
        if (index === undefined) {
          index = result.frameIds.length;
          result.frameIds.push(id);
          frames.set(id, index);
        }
        return index;
      });
      references += indices.length;
      const stack = { frames: indices, samples: path.samples };
      paths.set(key, stack);
      result.stacks.push(stack);
    }
  }
  return result;
}
