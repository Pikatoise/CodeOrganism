import type { Snapshot } from "./graph/layout";
import { importedSnapshot, maxProfileBytes, profileForExport, ProfilePaths, profileUnits, requireProfile,
  type ProfileFrame, type ProfileSelection } from "./imported-profile";

const schema = "https://www.speedscope.app/file-format-schema.json";
const unresolved = "[unresolved frame]";

export function exportSpeedscope(snapshot: Snapshot): Blob | undefined {
  if (!snapshot.stackProfile?.stacks.length) return undefined;
  const profile = profileForExport(snapshot.stackProfile);
  const index = new Map(snapshot.nodes.map(node => [node.id, node]));
  const frames = profile.origin?.frames ?? profile.frameIds.map(id => {
    const node = id === null ? undefined : index.get(id);
    return { name: node ? [node.typeName, node.label].filter(Boolean).join(".") : unresolved };
  });
  const weights = profile.stacks.map(stack => stack.samples);
  const startValue = profile.origin?.startValue ?? 0;
  const unit = profile.origin?.unit ?? "none";
  return new Blob([JSON.stringify({
    $schema: schema, exporter: "CodeOrganism", name: snapshot.source.label,
    codeOrganism: { incomplete: profile.incomplete, droppedSamples: profile.droppedSamples,
      metric: profile.origin?.metric, unresolvedFrames: profile.frameIds.flatMap((id, i) => id === null ? [i] : []) },
    shared: { frames },
    profiles: [{ type: "sampled", name: snapshot.source.label, unit, startValue,
      endValue: startValue + weights.reduce((sum, weight) => sum + weight, 0),
      samples: profile.stacks.map(stack => stack.frames), weights }]
  }, null, 2)], { type: "application/json" });
}

export async function readSpeedscope(file: File): Promise<ProfileSelection> {
  requireProfile(file.size && file.size <= maxProfileBytes);
  const data = JSON.parse(await file.text());
  const shared = data?.shared?.frames;
  const active = data?.activeProfileIndex ?? 0;
  requireProfile(data?.$schema === schema && Array.isArray(shared) && shared.length <= 4_096 &&
    Array.isArray(data.profiles) && data.profiles.length <= 256 && Number.isInteger(active) &&
    active >= 0 && active < data.profiles.length);
  const frames: ProfileFrame[] = shared.map(frame => {
    requireProfile(typeof frame?.name === "string" && frame.name.length <= 1_024 &&
      (frame.file === undefined || typeof frame.file === "string" && frame.file.length <= 2_048) &&
      [frame.line, frame.col].every(n => n === undefined || Number.isSafeInteger(n) && n >= 0));
    return { name: frame.name, file: frame.file, line: frame.line, col: frame.col };
  });
  const metadata = data.exporter === "CodeOrganism" ? data.codeOrganism : undefined;
  const missing = metadata?.unresolvedFrames ??
    (metadata ? frames.flatMap((frame, i) => frame.name === unresolved ? [i] : []) : []);
  const dropped = metadata?.droppedSamples ?? 0;
  requireProfile(Array.isArray(missing) && missing.length <= frames.length &&
    missing.every(i => Number.isInteger(i) && i >= 0 && i < frames.length) &&
    Number.isSafeInteger(dropped) && dropped >= 0 &&
    (metadata?.metric === undefined || typeof metadata.metric === "string" && metadata.metric.length <= 128));
  const names = data.profiles.map((profile: { name: string }) => {
    requireProfile(typeof profile?.name === "string" && profile.name.length <= 1_024);
    return profile.name;
  });
  return { names, active, open(index) {
    const profile = data.profiles[index];
    requireProfile(profile && profileUnits.includes(profile.unit) && Number.isFinite(profile.startValue) &&
      Number.isFinite(profile.endValue) && profile.endValue > profile.startValue);
    const { unit, startValue, endValue, samples, weights, events } = profile;
    const paths = new ProfilePaths();
    const frameIndex = (i: number) => Number.isInteger(i) && i >= 0 && i < frames.length;
    let partial = metadata?.incomplete === true || dropped > 0;
    if (profile.type === "sampled") {
      requireProfile(Array.isArray(samples) && samples.length <= 100_000 && Array.isArray(weights) &&
        weights.length === samples.length);
      let total = 0;
      for (const [i, path] of samples.entries()) {
        const weight = weights[i];
        requireProfile(Array.isArray(path) && path.every(frameIndex) &&
          (unit !== "none" && unit !== "bytes" || Number.isSafeInteger(weight)));
        paths.add(path, weight);
        total += weight;
      }
      const tolerance = unit === "none" || unit === "bytes" ? 0 :
        Number.EPSILON * (Math.abs(startValue) * 2 + total * (samples.length + 2));
      requireProfile(Math.abs(endValue - startValue - total) <= tolerance);
    } else {
      requireProfile(profile.type === "evented" && unit !== "none" && unit !== "bytes" &&
        Array.isArray(events) && events.length <= 100_000);
      const stack: number[] = [];
      let previous = startValue;
      for (const event of events) {
        requireProfile(frameIndex(event?.frame) && Number.isFinite(event.at) && event.at >= previous && event.at <= endValue);
        // Each interval belongs to the stack active just before this edge.
        if (event.at > previous) {
          if (stack.length) paths.add(stack, event.at - previous);
          else partial = true;
        }
        if (event.type === "O") {
          requireProfile(stack.length < 128);
          stack.push(event.frame);
        } else requireProfile(event.type === "C" && stack.pop() === event.frame);
        previous = event.at;
      }
      requireProfile(stack.length === 0);
      partial ||= previous !== endValue;
    }
    return importedSnapshot(profile.name, { format: "speedscope", unit, frames, startValue, metric: metadata?.metric },
      new Set(missing), paths.stacks, partial, dropped);
  }};
}
