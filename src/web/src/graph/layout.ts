import type { ProfileOrigin } from "../imported-profile";

export type GraphNode = {
  id: string; kind: "module" | "method" | "unresolved" | "library"; label: string;
  parentId?: string | null; library?: string | null; typeName?: string | null; signature?: string | null;
  identity?: { moduleVersionId: string; metadataToken: number } | null;
};
export type Relationship = { sourceId: string; targetId: string; evidence?: string };
export type Measurement = { nodeId: string; metric: string; value: number | null; complete: boolean; quality: string };
export type WindowReading = { reading: Measurement; startMs: number; endMs: number };
export type RuntimeReading = { counter: string; timestampMs: number; value: number; intervalMs?: number | null };
export type RuntimeEvent = { kind: "gc-started" | "gc-finished" | "gc-pause" | "monitor-wait";
  timestampMs: number; durationMs?: number | null };
export type StackProfile = { frameIds: (string | null)[]; stacks: { frames: number[]; samples: number }[]; origin?: ProfileOrigin;
  droppedSamples: number; incomplete: boolean };
export type Snapshot = {
  sessionId: string; version: number; state: "connecting" | "live" | "ended" | "failed";
  source: { label: string; target?: string | null }; startMs: number | null; endMs: number | null;
  nodes: GraphNode[]; relationships: Relationship[]; measurements: Measurement[];
  methodPeaks?: WindowReading[];
  moduleLatest?: WindowReading[];
  capabilities: { metric: string; method: string; unit: string; quality: string }[];
  loss: { kind: string; metric?: string | null }[]; gaps: number; lastUpdate: string; endReason?: string | null;
  range?: { coveredMs: number; windowCount: number };
  runtime?: { readings: RuntimeReading[]; incomplete: boolean; events?: RuntimeEvent[] | null };
  stackProfile?: StackProfile;
  allocationProfile?: { types: { typeName: string; bytes: number }[];
    unresolvedBytes: number; otherBytes: number; incomplete: boolean };
};
export const windowDuration = (snapshot: Snapshot) => snapshot.range?.coveredMs ?? (snapshot.endMs ?? 0) - (snapshot.startMs ?? 0);
export type Point = { x: number; y: number };
export type PositionedNode = GraphNode & { point: Point; expandable: boolean };
export type Projection = { nodes: PositionedNode[]; edges: Relationship[]; libraryId: string; libraryModules: string[] };

export const isLibrary = (node: GraphNode) => node.library === "framework" || node.library === "third-party";

export class StableLayout {
  private positions = new Map<string, Point>();
  private topology = "";
  private metadata = "";
  private visibility = "";
  private projected?: Projection;
  private sourceNodes?: GraphNode[];
  private sourceEdges?: Relationship[];
  private session = "";

  position(id: string) { return this.positions.get(id) ?? { x: .15, y: .91 }; }

  project(snapshot: Snapshot, expanded: ReadonlySet<string>): Projection {
    if (this.session !== snapshot.sessionId) {
      this.session = snapshot.sessionId;
      this.positions.clear();
      this.topology = "";
      this.projected = undefined;
    }

    const visibility = JSON.stringify([...expanded].sort());
    if (this.projected && this.sourceNodes === snapshot.nodes && this.sourceEdges === snapshot.relationships &&
        this.visibility === visibility) return this.projected;
    this.sourceNodes = snapshot.nodes;
    this.sourceEdges = snapshot.relationships;
    const nodeKeys = snapshot.nodes.map(node => JSON.stringify([node.id, node.kind, node.parentId ?? null])).sort();
    const edgeKeys = snapshot.relationships.map(edge => JSON.stringify([edge.sourceId, edge.targetId, edge.evidence])).sort();
    const topology = JSON.stringify([nodeKeys, edgeKeys]);
    const metadata = JSON.stringify(snapshot.nodes.map(node =>
      JSON.stringify([node.id, node.label, node.library, node.typeName, node.signature])).sort((a, b) => a.localeCompare(b)));
    if (this.projected && topology === this.topology && metadata === this.metadata && visibility === this.visibility) {
      return this.projected;
    }
    const index = new Map(snapshot.nodes.map(node => [node.id, node]));
    const modules = snapshot.nodes.filter(node => node.kind === "module");
    const libraryModules = modules.filter(isLibrary).map(node => node.id);
    const librarySet = new Set(libraryModules);
    let libraryId = "@view:libraries";
    while (index.has(libraryId)) libraryId += ":";
    const library: GraphNode = { id: libraryId, kind: "library", label: "Libraries" };
    if (topology !== this.topology) {
      const targets = placeNodes(index, modules, snapshot.relationships);
      for (const [id, target] of targets) {
        const previous = this.positions.get(id);
        if (!previous) continue;
        const dx = target.x - previous.x, dy = target.y - previous.y;
        const fraction = Math.min(1, .045 / Math.hypot(dx, dy));
        targets.set(id, { x: previous.x + dx * fraction, y: previous.y + dy * fraction });
      }
      this.positions = targets;
    }
    this.topology = topology;
    this.metadata = metadata;
    this.visibility = visibility;

    const availableChildren = new Set(snapshot.nodes.flatMap(node => node.parentId ? [node.parentId] : []));

    const visible = new Map<string, PositionedNode>();
    for (const node of [...snapshot.nodes, ...(libraryModules.length ? [library] : [])]) {
      if (node.kind === "module" && librarySet.has(node.id) && !expanded.has(libraryId)) continue;
      if (node.parentId && (!expanded.has(node.parentId) ||
          (librarySet.has(node.parentId) && !expanded.has(libraryId)))) continue;

      visible.set(node.id, { ...node, point: this.position(node.id),
        expandable: node.kind === "library" || availableChildren.has(node.id) });
    }

    const graph = { nodes: [...visible.values()], edges: [], libraryId, libraryModules };
    this.projected = { ...graph, edges: projectRelationships(snapshot.relationships, index, graph) };
    return this.projected;
  }
}

const maxVisibleNodes = 600;
const maxVisibleEdges = 1_800;

export class BoundedProjection {
  private cache?: { input: Projection; selected?: string; output: Projection };

  project(graph: Projection, selected: string | undefined) {
    if (graph.nodes.length <= maxVisibleNodes && graph.edges.length <= maxVisibleEdges) return graph;
    if (this.cache?.input === graph && this.cache.selected === selected) return this.cache.output;
    const index = new Map(graph.nodes.map(node => [node.id, node]));
    const importance = new Map<string, number>();
    for (const edge of graph.edges) {
      importance.set(edge.sourceId, (importance.get(edge.sourceId) ?? 0) + 1);
      importance.set(edge.targetId, (importance.get(edge.targetId) ?? 0) + 1);
    }
    const parent = selected ? index.get(selected)?.parentId : undefined;
    const priority = (node: GraphNode) => node.id === selected || node.id === parent || node.id === graph.libraryId
      ? 2 : node.kind !== "method" ? 1 : 0;
    const keep = new Set([...graph.nodes].sort((left, right) => priority(right) - priority(left) ||
      (importance.get(right.id) ?? 0) - (importance.get(left.id) ?? 0) || left.id.localeCompare(right.id))
      .slice(0, maxVisibleNodes).map(node => node.id));
    const output: Projection = { ...graph, nodes: graph.nodes.filter(node => keep.has(node.id)) };
    const edges = projectRelationships(graph.edges, index, output);
    const meetsSelection = (edge: Relationship) => Number(edge.sourceId === selected || edge.targetId === selected);
    output.edges = edges.sort((left, right) => meetsSelection(right) - meetsSelection(left)).slice(0, maxVisibleEdges);
    this.cache = { input: graph, selected, output };
    return output;
  }
}

export function projectRelationships(relationships: readonly Relationship[], index: ReadonlyMap<string, GraphNode>,
  graph: Projection) {
  const visible = new Set(graph.nodes.map(node => node.id));
  const library = new Set(graph.libraryModules);
  const endpoint = (id: string) => {
    if (visible.has(id)) return id;
    const parent = index.get(id)?.parentId ?? id;
    return visible.has(parent) ? parent : library.has(parent) && visible.has(graph.libraryId) ? graph.libraryId : undefined;
  };
  const seen = new Set<string>();
  const edges: Relationship[] = [];
  for (const edge of relationships) {
    const sourceId = endpoint(edge.sourceId), targetId = endpoint(edge.targetId);
    if (!sourceId || !targetId || (sourceId === targetId && !(
      edge.sourceId === edge.targetId && sourceId === edge.sourceId))) continue;
    const key = JSON.stringify([sourceId, targetId]);
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ ...edge, sourceId, targetId });
  }
  return edges;
}

type Adjacency = Map<string, Set<string>>;
type Cell = Point & { width: number; height: number };

function placeNodes(index: Map<string, GraphNode>, modules: GraphNode[], edges: Relationship[]) {
  const moduleLinks: Adjacency = new Map(modules.map(node => [node.id, new Set()]));
  const children = new Map(modules.map(node => [node.id, new Map<string, Set<string>>()]));
  const positions = new Map<string, Point>();
  const roots: string[] = [];
  for (const node of index.values()) {
    if (node.kind === "module") continue;
    const siblings = node.parentId ? children.get(node.parentId) : undefined;
    if (siblings) siblings.set(node.id, new Set());
    else roots.push(node.id);
  }
  for (const edge of edges) {
    const from = index.get(edge.sourceId), to = index.get(edge.targetId);
    if (!from || !to) continue;
    const a = from.parentId ?? from.id, b = to.parentId ?? to.id;
    if (a === b) {
      const siblings = children.get(a);
      if (siblings) link(siblings, from.id, to.id);
    } else link(moduleLinks, a, b);
  }

  let offset = .04;
  for (const group of components(moduleLinks)) {
    const width = .92 * group.length / modules.length;
    const margin = Math.min(.016, width * .12);
    placeGrid(group, { x: offset + margin, y: .09, width: width - 2 * margin, height: .76 }, (id, cell) => {
      const center = { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 };
      positions.set(id, center);
      const ordered = components(children.get(id)!).flat();
      placeGrid(ordered, {
        x: cell.x + cell.width * .09, y: cell.y + cell.height * .13,
        width: cell.width * .82, height: cell.height * .74
      }, (child, slot) => {
        const point = { x: slot.x + slot.width / 2, y: slot.y + slot.height / 2 };
        if (ordered.length === 1) point.y -= cell.height * .21;
        else if (Math.abs(point.y - center.y) < cell.height * .06) point.y += cell.height * .075;
        positions.set(child, point);
      });
    });
    offset += width;
  }
  roots.sort().forEach((id, i) => positions.set(id, { x: .84 - i * .52 / roots.length, y: .91 }));
  return positions;
}

function link(adjacency: Adjacency, a: string, b: string) {
  if (a === b || !adjacency.has(a) || !adjacency.has(b)) return;
  adjacency.get(a)!.add(b);
  adjacency.get(b)!.add(a);
}

function components(adjacency: Adjacency): string[][] {
  const remaining = new Set([...adjacency.keys()].sort());
  const groups: string[][] = [];
  for (const id of remaining) {
    const group = [id];
    remaining.delete(id);
    for (const current of group) {
      for (const neighbor of [...adjacency.get(current)!].sort()) {
        if (remaining.delete(neighbor)) group.push(neighbor);
      }
    }
    groups.push(group);
  }
  return groups;
}

function placeGrid(ids: string[], bounds: Cell, place: (id: string, cell: Cell) => void) {
  if (!ids.length) return;
  const columns = Math.ceil(Math.sqrt(ids.length));
  const width = bounds.width / columns;
  const height = bounds.height / Math.ceil(ids.length / columns);
  ids.forEach((id, i) => place(id, {
    x: bounds.x + i % columns * width, y: bounds.y + Math.floor(i / columns) * height, width, height
  }));
}
