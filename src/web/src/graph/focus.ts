import { nodeLabel, number, t } from "../language";
import type { GraphNode, Projection, Relationship, Snapshot, StableLayout } from "./layout";

const toggle = document.querySelector<HTMLButtonElement>("#toggle-focus")!;
const controls = document.querySelector<HTMLElement>("#focus-controls")!;
const trail = document.querySelector<HTMLElement>("#focus-trail")!;
const direction = document.querySelector<HTMLSelectElement>("#focus-direction")!;
const depth = document.querySelector<HTMLSelectElement>("#focus-depth")!;
const pin = document.querySelector<HTMLButtonElement>("#pin-focus")!;
const evidence = document.querySelector<HTMLElement>("#focus-evidence")!;
type Direction = "incoming" | "outgoing" | "both";

export class FocusMode {
  private history: string[] = [];
  private pinned = false;
  private cache?: { base: Projection; anchor: string; direction: string; depth: string; graph: Projection; links: number[] };

  constructor(private readonly changed: (center?: string) => void) {
    direction.addEventListener("change", () => changed());
    depth.addEventListener("change", () => changed());
    pin.addEventListener("click", () => {
      this.pinned = !this.pinned;
      pin.setAttribute("aria-pressed", String(this.pinned));
    });
  }

  get anchor() { return this.history.at(-1); }

  follow(id: string) {
    if (this.pinned || id === this.anchor) return;
    const earlier = this.history.indexOf(id);
    this.history = earlier < 0 ? [...this.history.slice(-7), id] : this.history.slice(0, earlier + 1);
  }

  clear() {
    this.history = [];
    this.pinned = false;
    pin.setAttribute("aria-pressed", "false");
    this.cache = undefined;
  }

  project(snapshot: Snapshot, base: Projection, layout: StableLayout, selection: string | undefined,
    allowed?: ReadonlySet<string>): Projection {
    const library = base.nodes.find(node => node.kind === "library");
    if (this.anchor && (allowed && !allowed.has(this.anchor) ||
        this.anchor !== library?.id && !snapshot.nodes.some(node => node.id === this.anchor))) this.clear();
    const active = Boolean(this.anchor);
    toggle.disabled = !active && (!selection || Boolean(allowed && !allowed.has(selection)));
    toggle.textContent = t(active ? "Full map" : "Focus");
    toggle.setAttribute("aria-pressed", String(active));
    controls.hidden = !active;
    if (!this.anchor) return base;

    const index = new Map(snapshot.nodes.map(node => [node.id, node]));
    if (library) index.set(library.id, library);
    const anchor = index.get(this.anchor)!;
    const crumbs = this.history.flatMap(id => index.has(id) && (!allowed || allowed.has(id)) ? [index.get(id)!] : []);
    this.renderTrail(crumbs);
    if (this.cache?.base !== base || this.cache.anchor !== this.anchor ||
        this.cache.direction !== direction.value || this.cache.depth !== depth.value) {
      this.cache = { base, anchor: this.anchor, direction: direction.value, depth: depth.value,
        ...subgraph(snapshot, base, layout, index, anchor, direction.value as Direction, Number(depth.value), allowed) };
    }
    const [sampled, instrumented, unknown] = this.cache.links;
    const labels = ["Observed stack links", "Instrumented links", "Unknown relationship evidence"];
    const details = [sampled, instrumented, unknown].flatMap((count, kind) =>
      count ? [`${t(labels[kind])}: ${number(count)}`] : []);
    const text = details.join(" · ") || t("No relationships in this direction.");
    if (evidence.textContent !== text) evidence.textContent = text;
    controls.setAttribute("aria-label", t("Focus options"));
    trail.setAttribute("aria-label", t("Focus history"));
    return this.cache.graph;
  }

  private renderTrail(nodes: GraphNode[]) {
    const buttons = Array.from(trail.querySelectorAll("button"));
    if (buttons.length === nodes.length && nodes.every((node, i) =>
      buttons[i].dataset.node === node.id && buttons[i].textContent === nodeLabel(node))) return;
    trail.replaceChildren(...nodes.map((node, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.node = node.id;
      button.textContent = button.title = nodeLabel(node);
      if (node.id === this.anchor) button.setAttribute("aria-current", "location");
      button.addEventListener("click", () => {
        this.history = this.history.slice(0, this.history.indexOf(node.id) + 1);
        this.changed(node.id);
        trail.querySelectorAll("button")[index]?.focus({ preventScroll: true });
      });
      return button;
    }));
  }
}

function subgraph(snapshot: Snapshot, base: Projection, layout: StableLayout, index: Map<string, GraphNode>,
  anchor: GraphNode, direction: Direction, depth: number, allowed?: ReadonlySet<string>) {
  const modulesOnly = anchor.kind === "module" || anchor.kind === "library";
  const libraryModules = new Set(base.libraryModules);
  function project(id: string) {
    const group = index.get(id)?.parentId ?? id;
    if (!modulesOnly) return id;
    return anchor.kind === "library" && libraryModules.has(group) ? base.libraryId : group;
  }
  const links = new Map<string, Relationship[]>();
  function add(id: string, edge: Relationship) {
    let list = links.get(id);
    if (!list) links.set(id, list = []);
    list.push(edge);
  }
  for (const item of snapshot.relationships) {
    if (allowed && (!allowed.has(item.sourceId) || !allowed.has(item.targetId))) continue;
    const sourceId = project(item.sourceId), targetId = project(item.targetId);
    if (sourceId === targetId && (modulesOnly || item.sourceId !== item.targetId)) continue;
    const edge = { sourceId, targetId, evidence: item.evidence };
    if (direction !== "incoming") add(sourceId, edge);
    if (direction !== "outgoing" && (sourceId !== targetId || direction === "incoming")) add(targetId, edge);
  }
  const visible = new Set([anchor.id]);
  const edges = new Map<string, Relationship>();
  const kinds = new Set<string>();
  const counts = [0, 0, 0];
  let frontier = [anchor.id];
  for (let distance = 0; distance < depth && frontier.length; distance++) {
    const next: string[] = [];
    for (const id of frontier) for (const edge of links.get(id) ?? []) {
      const neighbor = id === edge.sourceId ? edge.targetId : edge.sourceId;
      if (!visible.has(neighbor)) {
        visible.add(neighbor);
        next.push(neighbor);
      }
      const key = JSON.stringify([edge.sourceId, edge.targetId]);
      if (!edges.has(key)) edges.set(key, edge);
      const kind = JSON.stringify([key, edge.evidence]);
      if (!kinds.has(kind)) {
        kinds.add(kind);
        counts[edge.evidence === "stack-adjacency" ? 0 : edge.evidence === "instrumented-call" ? 1 : 2]++;
      }
    }
    frontier = next;
  }
  const shown = [...visible].flatMap(id => {
    const node = index.get(id);
    return node ? [{ ...node, point: id === base.libraryId ? { x: .15, y: .91 } : layout.position(id), expandable: false }] : [];
  });
  return { graph: { ...base, nodes: shown, edges: [...edges.values()] }, links: counts };
}
