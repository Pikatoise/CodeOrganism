import { number, t } from "../language";
import { isLibrary, projectRelationships, windowDuration, type Projection, type Snapshot } from "./layout";
import { toRate, type MetricId } from "./metrics";

const button = document.querySelector<HTMLButtonElement>("#toggle-filters")!;
const controls = document.querySelector<HTMLElement>("#map-filters")!;
const scope = document.querySelector<HTMLSelectElement>("#code-scope")!;
const application = document.querySelector<HTMLInputElement>("#app-assemblies")!;
const assembly = document.querySelector<HTMLSelectElement>("#assembly-filter")!;
const namespace = document.querySelector<HTMLInputElement>("#namespace-filter")!;
const active = document.querySelector<HTMLInputElement>("#active-filter")!;
const threshold = document.querySelector<HTMLInputElement>("#threshold-filter")!;
const unit = document.querySelector<HTMLElement>("#threshold-unit")!;
const status = document.querySelector<HTMLElement>("#filter-status")!;
const reset = document.querySelector<HTMLButtonElement>("#reset-filters")!;
export type FilteredGraph = { graph: Projection; allowed?: ReadonlySet<string> };

export class CodeFilters {
  private cache?: { base: Projection; key: string; result: FilteredGraph };

  constructor(change: () => void) {
    button.addEventListener("click", () => {
      controls.hidden = !controls.hidden;
      button.setAttribute("aria-expanded", String(!controls.hidden));
    });
    for (const field of [scope, application, assembly, namespace, active, threshold]) {
      field.addEventListener("input", change);
    }
    reset.addEventListener("click", () => {
      scope.value = "all";
      application.value = assembly.value = namespace.value = threshold.value = "";
      active.checked = false;
      change();
    });
  }

  project(snapshot: Snapshot, base: Projection, metric: MetricId): FilteredGraph {
    button.disabled = !snapshot.nodes.length;
    const modules = new Map(snapshot.nodes.filter(node => node.kind === "module").map(node => [node.id, node]));
    const assemblies = Array.from(new Set(Array.from(modules.values(), module => module.label))).sort((a, b) => a.localeCompare(b));
    const previous = assembly.value;
    if (assembly.options[0]?.text !== t("All assemblies") ||
        assemblies.length !== assembly.options.length - 1 || assemblies.some((label, i) => assembly.options[i + 1].value !== label)) {
      const options = assemblies.map(label => new Option(label, label));
      if (previous && !assemblies.includes(previous)) options.push(new Option(previous, previous));
      assembly.replaceChildren(new Option(t("All assemblies"), ""), ...options);
      assembly.value = previous;
    }
    unit.textContent = t({ cpu: "ms/s", allocation: "B/s", calls: "calls/s" }[metric]);
    const prefix = namespace.value.trim().toLowerCase();
    const minimum = Math.max(0, threshold.valueAsNumber || 0);
    const metricFilter = active.checked || minimum > 0;
    if (scope.value === "all" && !assembly.value && !prefix && !metricFilter) {
      status.textContent = "";
      this.cache = undefined;
      return { graph: base };
    }

    const index = new Map(snapshot.nodes.map(node => [node.id, node]));
    const app = new Set(application.value.split(",").map(name => name.trim().toLowerCase()).filter(Boolean));
    const readings = metricFilter
      ? new Map(snapshot.measurements.filter(row => row.metric === metric).map(row => [row.nodeId, row])) : undefined;
    const duration = windowDuration(snapshot);
    const allowed = new Set<string>();
    let unknown = 0;
    for (const node of snapshot.nodes) {
      const parent = node.parentId ? modules.get(node.parentId) : node.kind === "module" ? node : undefined;
      if (assembly.value && parent?.label !== assembly.value) continue;
      if (scope.value !== "all") {
        const belongs = parent && app.has(parent.label.toLowerCase());
        const dependency = parent && isLibrary(parent) && !belongs;
        if (!(belongs || dependency)) unknown++;
        if (scope.value === "application" ? !belongs : !dependency) continue;
      }
      if (node.kind === "module" && (prefix || metricFilter)) continue;
      if (prefix) {
        if (!node.typeName) { unknown++; continue; }
        const type = node.typeName.toLowerCase();
        if (type !== prefix && !type.startsWith(prefix + ".") && !type.startsWith(prefix + "+")) continue;
      }
      if (metricFilter) {
        const reading = readings?.get(node.id);
        if (reading?.value == null || duration <= 0 || !reading.complete) { unknown++; continue; }
        if ((active.checked && reading.value === 0) || toRate(reading.value, duration) < minimum) continue;
      }
      allowed.add(node.id);
      if (node.parentId) allowed.add(node.parentId);
    }
    const libraryModules = base.libraryModules.filter(id => allowed.has(id));
    if (libraryModules.length) allowed.add(base.libraryId);
    const descriptions = [`${t("Hidden nodes")}: ${number(snapshot.nodes.length - [...allowed].filter(id => index.has(id)).length)}`];
    if (unknown) descriptions.push(`${t("Missing filter data")}: ${number(unknown)}`);
    if (scope.value === "dependencies") descriptions.push(t("Dependencies use library hints from the source."));
    const text = descriptions.join(" · ");
    if (status.textContent !== text) status.textContent = text;
    const key = JSON.stringify([...allowed].sort((a, b) => a.localeCompare(b)));
    if (this.cache?.base === base && this.cache.key === key) return this.cache.result;

    const graph = { ...base, libraryModules, nodes: base.nodes.filter(node => allowed.has(node.id)) };
    graph.edges = projectRelationships(snapshot.relationships.filter(edge =>
      allowed.has(edge.sourceId) && allowed.has(edge.targetId)), index, graph);
    const result = { graph, allowed };
    this.cache = { base, key, result };
    return result;
  }
}
