import type { GraphNode, Snapshot } from "./graph/layout";
import { nodeLabel, number, t } from "./language";
import { summarize } from "./stack-profile";
import { exportSpeedscope } from "./speedscope";
import { exportPprof, pprofWeights } from "./pprof";
import { stackWeight } from "./imported-profile";
import { download } from "./download";

const open = document.querySelector<HTMLButtonElement>("#open-stacks")!;
const dialog = document.querySelector<HTMLDialogElement>("#stack-explorer")!;
const search = document.querySelector<HTMLInputElement>("#stack-search")!;
const reset = document.querySelector<HTMLButtonElement>("#reset-stacks")!;
const inspect = document.querySelector<HTMLButtonElement>("#inspect-stack-frame")!;
const save = document.querySelector<HTMLButtonElement>("#save-speedscope")!;
const pprof = document.querySelector<HTMLButtonElement>("#save-pprof")!;
const graph = document.querySelector<HTMLElement>("#flame-graph")!;
const paths = document.querySelector<HTMLOListElement>("#hot-paths")!;
const coverage = document.querySelector<HTMLElement>("#stack-coverage")!;

type Frame = { id: string | null; key: string; samples: number; children: Map<string | null, Frame> };

export class StackExplorer {
  private snapshot?: Snapshot;
  private zoom = "";
  private chosen?: GraphNode;

  constructor(select: (node: GraphNode) => void) {
    open.addEventListener("click", () => { dialog.showModal(); this.render(); });
    search.addEventListener("input", () => this.render());
    reset.addEventListener("click", () => { this.zoom = ""; this.render(); });
    save.addEventListener("click", () => {
      const blob = this.snapshot && exportSpeedscope(this.snapshot);
      if (blob) download(blob, "CodeOrganism.speedscope.json");
    });
    pprof.addEventListener("click", async () => {
      if (!this.snapshot) return;
      try { download(await exportPprof(this.snapshot), "CodeOrganism.pb.gz"); }
      catch { coverage.textContent = t("The profile could not be exported."); }
    });
    inspect.addEventListener("click", () => {
      if (!this.chosen) return;
      dialog.close();
      select(this.chosen);
    });
  }

  show(snapshot: Snapshot) {
    if (this.snapshot?.sessionId !== snapshot.sessionId) this.zoom = "";
    this.snapshot = snapshot;
    open.disabled = !snapshot.stackProfile;
    if (dialog.open) this.render();
  }

  private render() {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.frame : undefined;
    const profile = this.snapshot?.stackProfile;
    const summary = profile && summarize(profile);
    save.disabled = !summary?.total;
    pprof.disabled = !summary?.total || !profile || !pprofWeights(profile);
    pprof.title = pprof.disabled ? t("pprof needs positive whole samples, bytes or nanoseconds.") : "";
    this.chosen = undefined;
    inspect.disabled = true;
    reset.disabled = !this.zoom;
    if (!profile || !summary?.total) {
      coverage.textContent = t("No captured stacks in this window.");
      graph.replaceChildren();
      paths.replaceChildren();
      return;
    }
    const weighted = profile.origin && profile.origin.unit !== "none";
    coverage.textContent = [
      profile.origin && this.snapshot!.source.label,
      profile.origin?.metric,
      stackWeight(profile, summary.total, "retained stack samples"),
      weighted ? `${t("Unresolved leaves")} ${stackWeight(profile, summary.unresolvedLeaves)}`
        : stackWeight(profile, summary.unresolvedLeaves, "unresolved leaves"),
      profile.droppedSamples && `${number(profile.droppedSamples)} ${t("dropped stack samples")}`,
      profile.incomplete && t("Partial stack coverage")
    ].filter(Boolean).join(" · ");
    const index = new Map(this.snapshot!.nodes.map(node => [node.id, node]));
    const label = (id: string | null) => {
      const node = id ? index.get(id) : undefined;
      return node ? [node.typeName, nodeLabel(node)].filter(Boolean).join(".") : t("Unresolved frame");
    };
    const root: Frame = { id: null, key: "", samples: summary.total, children: new Map() };
    const frames = new Map<string, Frame>();
    for (const path of summary.paths) {
      let parent = root;
      for (const id of path.frames) {
        let frame = parent.children.get(id);
        if (!frame) {
          const key = `${parent.key}/${encodeURIComponent(id ?? "")}`;
          frame = { id, key, samples: 0, children: new Map() };
          parent.children.set(id, frame);
          frames.set(key, frame);
        }
        frame.samples += path.samples;
        parent = frame;
      }
    }
    const current = frames.get(this.zoom);
    if (!current) this.zoom = "";
    const start = current ?? root;
    this.chosen = current?.id ? index.get(current.id) : undefined;
    inspect.disabled = !this.chosen;
    reset.disabled = !current;
    const query = search.value.trim().toLowerCase();
    const rows: HTMLElement[] = [];
    let restore: HTMLButtonElement | undefined;
    const draw = (frame: Frame, left: number, depth: number) => {
      const width = frame.samples / start.samples * 100;
      if (!rows[depth]) {
        const row = document.createElement("div");
        row.className = "flame-row";
        rows[depth] = row;
      }
      const cell = document.createElement("button");
      cell.type = "button";
      cell.dataset.frame = frame.key;
      const name = label(frame.id);
      cell.textContent = name;
      cell.title = `${name} · ${stackWeight(profile, frame.samples, "sampled stacks")}`;
      cell.setAttribute("aria-label", cell.title);
      cell.style.left = `${left}%`;
      cell.style.width = `${width}%`;
      cell.dataset.match = String(Boolean(query && name.toLowerCase().includes(query)));
      cell.addEventListener("click", () => {
        this.zoom = frame.key;
        this.render();
      });
      if (frame.key === active) restore = cell;
      rows[depth].append(cell);
      for (const child of frame.children.values()) {
        draw(child, left, depth + 1);
        left += child.samples / start.samples * 100;
      }
    };
    if (current) draw(current, 0, 0);
    else {
      let offset = 0;
      for (const frame of root.children.values()) {
        draw(frame, offset, 0);
        offset += frame.samples / root.samples * 100;
      }
    }
    graph.replaceChildren(...rows);
    if (restore) restore.focus({ preventScroll: true });
    else if (active != null) search.focus({ preventScroll: true });
    paths.replaceChildren(...summary.paths.slice(0, 12).map(path => {
      const row = document.createElement("li");
      row.textContent = `${stackWeight(profile, path.samples)} · ${path.frames.map(label).join(" → ")}`;
      return row;
    }));
  }
}
