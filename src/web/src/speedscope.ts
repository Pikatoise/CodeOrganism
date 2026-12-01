import type { GraphNode, Relationship, Snapshot, StackProfile } from "./graph/layout";

const schema = "https://www.speedscope.app/file-format-schema.json";
const unresolved = "[unresolved frame]";
const maxBytes = 8 * 1024 * 1024;

export function exportSpeedscope(snapshot: Snapshot): Blob | undefined {
  const profile = snapshot.stackProfile;
  if (!profile?.stacks.length) return undefined;
  const index = new Map(snapshot.nodes.map(node => [node.id, node]));
  const frames = profile.frameIds.map(id => {
    const node = id === null ? undefined : index.get(id);
    return { name: node ? [node.typeName, node.label].filter(Boolean).join(".") : unresolved };
  });
  const weights = profile.stacks.map(stack => stack.samples);
  return new Blob([JSON.stringify({
    $schema: schema, exporter: "CodeOrganism", name: snapshot.source.label,
    codeOrganism: { incomplete: profile.incomplete, droppedSamples: profile.droppedSamples },
    shared: { frames },
    profiles: [{ type: "sampled", name: snapshot.source.label, unit: "none", startValue: 0,
      endValue: weights.reduce((sum, weight) => sum + weight, 0), samples: profile.stacks.map(stack => stack.frames), weights }]
  }, null, 2)], { type: "application/json" });
}

export async function importSpeedscope(file: File): Promise<Snapshot> {
  const invalid = () => new Error("Invalid or unsupported sampled speedscope profile.");
  if (!file.size || file.size > maxBytes) throw invalid();
  const data = JSON.parse(await file.text());
  const frames = data.shared?.frames;
  const profile = data.profiles?.[data.activeProfileIndex ?? 0];
  if (data.$schema !== schema || !Array.isArray(frames) || frames.length > 4_095 ||
      !frames.every(frame => typeof frame?.name === "string" && frame.name.length <= 1_024) ||
      profile?.type !== "sampled" || profile.unit !== "none" || typeof profile.name !== "string" ||
      !Array.isArray(profile.samples) || profile.samples.length > 256 ||
      !Array.isArray(profile.weights) || profile.weights.length !== profile.samples.length ||
      !profile.weights.every((weight: number) => Number.isSafeInteger(weight) && weight > 0))
    throw invalid();

  const nodes: GraphNode[] = [{ id: "profile", kind: "module", label: "speedscope" }];
  const frameIds: (string | null)[] = [null];
  for (const [index, frame] of frames.entries()) {
    if (frame.name === unresolved) frameIds.push(null);
    else {
      const id = `frame-${index}`;
      frameIds.push(id);
      nodes.push({ id, kind: "method", label: frame.name || "Unnamed frame", parentId: "profile" });
    }
  }
  const relationships = new Map<string, Relationship>();
  const retained: StackProfile["stacks"] = [];
  let references = 0, weightTotal = 0;
  for (const [index, path] of profile.samples.entries()) {
    if (!Array.isArray(path) || !path.length || path.length > 128 ||
        !path.every(frame => Number.isInteger(frame) && frame >= 0 && frame < frames.length)) throw invalid();
    references += path.length;
    weightTotal += profile.weights[index];
    if (references > 4_096 || !Number.isSafeInteger(weightTotal)) throw invalid();
    retained.push({ frames: path.map((frame: number) => frame + 1), samples: profile.weights[index] });
    for (let i = 1; i < path.length; i++) {
      const from = frameIds[path[i - 1] + 1], to = frameIds[path[i] + 1];
      if (from !== null && to !== null)
        relationships.set(JSON.stringify([from, to]), { sourceId: from, targetId: to, evidence: "stack-adjacency" });
    }
  }
  if (!retained.length || !Number.isFinite(profile.startValue) || !Number.isFinite(profile.endValue) ||
      profile.endValue - profile.startValue !== weightTotal) throw invalid();
  const dropped = data.codeOrganism?.droppedSamples;
  return { sessionId: `replay-${crypto.randomUUID()}`, version: 1, state: "live", source: { label: profile.name },
    startMs: null, endMs: null, nodes, relationships: [...relationships.values()], measurements: [],
    capabilities: [], loss: [], gaps: 0, lastUpdate: new Date().toISOString(),
    stackProfile: { frameIds, stacks: retained, incomplete: data.codeOrganism?.incomplete === true,
      droppedSamples: Number.isSafeInteger(dropped) && dropped >= 0 ? dropped : 0 } };
}
