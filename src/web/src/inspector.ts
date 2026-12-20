import { isLibrary, windowDuration, type GraphNode, type Measurement, type Projection, type Snapshot, type WindowReading } from "./graph/layout";
import { displayedRate, methodLabel, metricDetails, toRate, type MetricId } from "./graph/metrics";
import { transitionText } from "./transition";
import { isRussian, nodeLabel, number, t } from "./language";
import { linkKey, summarize } from "./stack-profile";
import { stackWeight } from "./imported-profile";

const rank = document.querySelector<HTMLOListElement>("#cpu-ranking")!;
const name = document.querySelector<HTMLElement>("#selection-name")!;
const values = document.querySelector<HTMLElement>("#selection-values")!;
const metadata = document.querySelector<HTMLElement>("#selection-metadata")!;
const groups = document.querySelector<HTMLUListElement>("#groups")!;
const coverage = document.querySelector<HTMLElement>("#coverage")!;
const rankMetric = document.querySelector<HTMLElement>("#rank-metric")!;
const noMatches = document.querySelector<HTMLElement>("#rank-no-matches")!;
const rankLimit = document.querySelector<HTMLElement>("#rank-limit")!;
const hiddenSelection = document.querySelector<HTMLElement>("#selection-filtered")!;
const relationships = document.querySelector<HTMLElement>("#selection-relationships")!;
const callers = document.querySelector<HTMLUListElement>("#selection-callers")!;
const callees = document.querySelector<HTMLUListElement>("#selection-callees")!;
const noCallers = document.querySelector<HTMLElement>("#no-callers")!;
const noCallees = document.querySelector<HTMLElement>("#no-callees")!;
const rows = new Map<string, HTMLButtonElement>();
const callerRows = new Map<string, HTMLButtonElement>();
const calleeRows = new Map<string, HTMLButtonElement>();
const groupLists = new Map<string | null, { list: HTMLUListElement; buttons: Map<string, HTMLButtonElement> }>();
groupLists.set(null, { list: groups, buttons: new Map() });

export type RankingScope = "modules" | "methods" | "current-methods";

export function inspect(snapshot: Snapshot, graph: Projection, selected: string | undefined,
  expanded: ReadonlySet<string>, scope: RankingScope, filter: string, metric: MetricId, visibleMetrics: readonly MetricId[],
  choose: (node: GraphNode, toggle: boolean) => void, chooseNeighbor: (node: GraphNode) => void, allowed?: ReadonlySet<string>) {
  const interval = windowDuration(snapshot);
  const definition = metricDetails[metric];
  const capabilities = new Map(snapshot.capabilities.map(item => [item.metric, item]));
  const capability = capabilities.get(metric);
  const index = new Map(snapshot.nodes.map(node => [node.id, node]));
  const library = graph.nodes.find(node => node.kind === "library");
  if (library) index.set(library.id, library);
  else if (selected === graph.libraryId && snapshot.nodes.some(isLibrary)) {
    index.set(graph.libraryId, { id: graph.libraryId, kind: "library", label: "Libraries" });
  }
  const metrics = new Map(visibleMetrics.map(id => [id, new Map<string, Measurement>()]));
  for (const entry of snapshot.measurements) metrics.get(entry.metric as MetricId)?.set(entry.nodeId, entry);
  if (library) for (const [id, readings] of metrics) {
    const available = graph.libraryModules.map(key => readings.get(key)).filter(row => row?.value != null);
    const total = available.reduce((sum, entry) => sum + (entry?.value ?? 0), 0);
    const complete = available.length === graph.libraryModules.length && available.every(entry => entry?.complete);
    if (available.length && (total > 0 || complete) && Number.isFinite(total) && (id !== "calls" || Number.isSafeInteger(total))) {
      readings.set(library.id, {
        nodeId: library.id, metric: id, quality: available.some(item => item?.quality === "estimated") ? "estimated" : "exact",
        value: total, complete
      });
    }
  }
  const measurement = metrics.get(metric)!;

  const byMethod = scope !== "modules";
  const sessionPeaks = scope === "methods" && !snapshot.range;
  const imported = snapshot.stackProfile?.origin && snapshot.stackProfile;
  const profile = imported && summarize(imported);
  setText(rankMetric, imported ? t("Inclusive weight") :
    [t(snapshot.range ? "Selected range" : sessionPeaks ? "Session peaks" : byMethod ? "This window" : "Last available reading"),
    t(definition.description), capability?.quality === "estimated" && t("estimated")].filter(Boolean).join(" · "));
  const query = filter.trim().toLowerCase();
  const candidates = snapshot.nodes.filter(node => {
    if (allowed && !allowed.has(node.id)) return false;
    if (node.kind !== (byMethod ? "method" : "module")) return false;
    if (!query) return true;
    const parent = node.parentId ? index.get(node.parentId) : undefined;
    const label = [parent && nodeLabel(parent), qualifiedName(node), node.signature].filter(Boolean).join(" / ");
    return label.toLowerCase().includes(query);
  });
  noMatches.hidden = !(query || allowed) || candidates.length > 0 || snapshot.nodes.length === 0;
  setText(noMatches, t(query ? "No matching names." : "No nodes match the code filters."));
  const rankings = new Map<string, WindowReading>();
  const readings = (sessionPeaks ? snapshot.methodPeaks : byMethod ? undefined : snapshot.moduleLatest) ??
    [...measurement.values()].map(reading => ({ reading, startMs: snapshot.startMs ?? 0, endMs: snapshot.endMs ?? 0 }));
  for (const entry of readings) {
    if (entry.reading.metric === metric) rankings.set(entry.reading.nodeId, entry);
  }
  const duration = (entry: WindowReading) => snapshot.range?.coveredMs ?? entry.endMs - entry.startMs;
  const ranked = candidates.sort((a, b) => {
      if (profile) return (profile.inclusive.get(b.id) ?? 0) - (profile.inclusive.get(a.id) ?? 0);
      const left = rankings.get(a.id), right = rankings.get(b.id);
      if (left?.reading.value == null) return right?.reading.value == null ? 0 : 1;
      if (right?.reading.value == null) return -1;
      if (byMethod && metric === "calls") {
        if (left.reading.complete !== right.reading.complete) return Number(right.reading.complete) - Number(left.reading.complete);
        if (!left.reading.complete) return right.reading.value - left.reading.value;
      }
      return toRate(right.reading.value, duration(right)) - toRate(left.reading.value, duration(left));
    });

  const shown = ranked.slice(0, 300);
  if (selected && !shown.some(node => node.id === selected)) {
    const current = ranked.find(node => node.id === selected);
    if (current) shown[shown.length - 1] = current;
  }
  rankLimit.hidden = ranked.length === shown.length;
  if (!rankLimit.hidden) setText(rankLimit,
    `${t("Ranking entries shown")} ${number(shown.length)} / ${number(ranked.length)} · ${t("Use the ranking search to find more.")}`);
  syncButtons(rank, rows, shown, node => choose(node, false), button => {
    if (button.dataset.node === selected) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
    if (profile && imported) {
      const weight = byMethod ? profile.inclusive.get(button.dataset.node!) : profile.total;
      return weight === undefined ? t("Unavailable") : stackWeight(imported, weight, "sampled stacks");
    }
    const entry = rankings.get(button.dataset.node!);
    const rate = displayedRate(entry?.reading, metric, entry ? duration(entry) : 0);
    if (entry?.reading.value == null) return rate;
    const partial = !entry.reading.complete && metric !== "calls" ? ` ${t("(partial)")}` : "";
    const window = sessionPeaks ? "" : ` · ${t("Window")} ${number(entry.startMs)}–${number(entry.endMs)} ${t("ms")}`;
    return rate + partial + window;
  });
  syncGroups(graph, selected, expanded, choose);

  const picked = selected ? index.get(selected) : undefined;
  const parent = picked?.parentId ? index.get(picked.parentId) : undefined;
  hiddenSelection.hidden = !selected || !allowed || allowed.has(selected);
  transitionText(name, picked ? [parent && nodeLabel(parent), nodeLabel(picked)].filter(Boolean).join(" / ") : t("Select a node to inspect it."));
  const stats: string[][] = picked && !imported ? visibleMetrics.flatMap(id => {
    const row = metrics.get(id)?.get(picked.id);
    const label = t(metricDetails[id].label);
    const reading = displayedRate(row, id, interval);
    if (id !== "calls") {
      const qualifiers = row?.value == null ? [] : [
        row.quality === "estimated" ? t("estimated") : "",
        row.complete ? "" : t("(partial)")
      ].filter(Boolean);
      const method = capabilities.get(id)?.method;
      return [[label, [reading, ...qualifiers].join(" · ")],
        ...(method === "linux-process-cpu-time" || method === "linux-perf-user-cpu-clock"
          ? [[t("Measurement"), methodLabel(method)]] : [])];
    }
    const method = capabilities.get(id)?.method;
    const field = (title: string) => visibleMetrics.length === 1 ? t(title)
      : isRussian() ? `${t(title)} · ${label}` : `${label} ${title.toLowerCase()}`;
    const quality = row?.value == null ? "Unavailable" : row.quality === "estimated" ? "Estimated"
      : row.complete ? "Exact" : "Covered entries only";
    const scope = row?.complete ? "Complete checkpoint window" : "Partial checkpoint window";
    return [
      [label, reading],
      ...(row?.value != null && row.complete ? [[t("Entry count"), number(row.value)]] : []),
      [field("Measurement"), method ? methodLabel(method) : t("Unavailable")],
      [field("Quality"), t(quality)],
      [field("Coverage"), t(row?.value == null ? "Unavailable" : scope)],
      ...(row?.value != null ? [[field("Window"), `${number(snapshot.startMs!)}–${number(snapshot.endMs!)} ${t("ms")}`]] : [])
    ];
  }) : [];
  if (picked && !imported) stats.push([t("Interval"), interval > 0 ? `${number(interval)} ${t("ms")}` : t("Unavailable")]);
  if (picked?.kind === "module" && profile && imported)
    stats.push([t("Inclusive weight"), stackWeight(imported, profile.total, "sampled stacks")]);
  if (picked?.kind === "method" && visibleMetrics.includes("cpu") && snapshot.stackProfile) {
    const stacks = snapshot.stackProfile;
    const profile = summarize(stacks);
    const inclusive = profile.inclusive.get(picked.id);
    const sampleRate = (weight: number) => `${stackWeight(stacks, weight)} / ${stackWeight(stacks, profile.total)} · ${number(weight / profile.total * 100)}%`;
    stats.push([t(stacks.origin ? "Self weight" : "Self CPU samples"), inclusive == null ? t("Unavailable") : sampleRate(profile.self.get(picked.id) ?? 0)],
      [t(stacks.origin ? "Inclusive weight" : "Inclusive CPU samples"), inclusive == null ? t("Unavailable") : sampleRate(inclusive)]);
  }
  renderFields(metadata, picked?.kind === "method" ? [[t("Assembly"), parent?.label ?? t("Unavailable")],
    [t("Full method name"), qualifiedName(picked)], [t("Signature"), picked.signature ?? t("Unavailable")],
    ...(picked.identity ? [[t("Module version ID"), picked.identity.moduleVersionId],
      [t("Method token"), `0x${picked.identity.metadataToken.toString(16).padStart(8, "0")}`]] : [])] : []);
  renderFields(values, stats);
  renderRelationships(snapshot, picked, graph, index, allowed, chooseNeighbor);

  const messages: string[] = [];
  const relevantLoss = snapshot.loss.filter(item => item.metric == null || visibleMetrics.includes(item.metric as MetricId));
  if (relevantLoss.some(item => item.kind === "source-events")) messages.push(t("Measurement loss in this interval."));
  for (const id of visibleMetrics) {
    if (relevantLoss.some(item => item.kind === "unresolved-attribution" && (item.metric == null || item.metric === id)))
      messages.push(t(metricDetails[id].unresolved));
  }
  if (relevantLoss.some(item => item.kind === "topology-limit")) messages.push(t("Some branches could not fit on the map."));
  if (snapshot.stackProfile?.incomplete && visibleMetrics.includes("cpu")) messages.push(t("Partial stack coverage"));
  if (snapshot.gaps > 0) messages.push(isRussian() ? `Пропущено интервалов за сеанс: ${number(snapshot.gaps)}.`
    : `${snapshot.gaps} interval gap${snapshot.gaps === 1 ? "" : "s"} in this session.`);
  coverage.textContent = messages.join(" ") || (!imported && ![...measurement.values()].some(row => row.value != null) &&
    snapshot.state === "live" ? t(definition.missing) : "");
}

function renderFields(list: HTMLElement, fields: string[][]) {
  list.replaceChildren(...fields.flatMap(([key, value]) => {
    const term = document.createElement("dt"), description = document.createElement("dd");
    term.textContent = key;
    description.textContent = value;
    return [term, description];
  }));
}

function qualifiedName(node: GraphNode) {
  const label = nodeLabel(node);
  return node.typeName && !label.startsWith(node.typeName + ".") ? `${node.typeName}.${label}` : label;
}

function renderRelationships(snapshot: Snapshot, selected: GraphNode | undefined, graph: Projection,
  index: ReadonlyMap<string, GraphNode>, allowed: ReadonlySet<string> | undefined,
  choose: (node: GraphNode) => void) {
  relationships.hidden = !selected;
  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  if (selected) {
    const sampled = snapshot.stackProfile ? summarize(snapshot.stackProfile).links : undefined;
    const libraries = new Set(graph.libraryModules);
    const matches = (id: string) => id === selected.id ||
      (selected.kind === "module" && index.get(id)?.parentId === selected.id) ||
      (selected.kind === "library" && libraries.has(index.get(id)?.parentId ?? id));
    for (const edge of snapshot.relationships) {
      if (allowed && (!allowed.has(edge.sourceId) || !allowed.has(edge.targetId))) continue;
      const from = matches(edge.sourceId), to = matches(edge.targetId);
      if (selected.kind !== "method" && from && to) continue;
      let evidence = t(edge.evidence === "stack-adjacency" ? "Observed stack adjacency"
        : edge.evidence === "instrumented-call" ? "Instrumented caller-to-callee link" : "Unknown relationship evidence");
      const weight = edge.evidence === "stack-adjacency" ? sampled?.get(linkKey(edge.sourceId, edge.targetId)) : undefined;
      if (weight !== undefined && selected.kind === "method")
        evidence += ` · ${stackWeight(snapshot.stackProfile!, weight, "sampled stacks")}`;
      if (from) add(outgoing, edge.targetId, evidence);
      if (to) add(incoming, edge.sourceId, evidence);
    }
  }
  render(callers, noCallers, callerRows, incoming);
  render(callees, noCallees, calleeRows, outgoing);

  function add(target: Map<string, Set<string>>, id: string, evidence: string) {
    if (!index.has(id)) return;
    if (!target.has(id)) target.set(id, new Set());
    target.get(id)!.add(evidence);
  }

  function render(list: HTMLElement, empty: HTMLElement, existing: Map<string, HTMLButtonElement>, items: Map<string, Set<string>>) {
    const nodes = [...items.keys()].map(id => index.get(id)!).sort((a, b) => qualifiedName(a).localeCompare(qualifiedName(b)));
    empty.hidden = nodes.length > 0;
    syncButtons(list, existing, nodes, node => {
      choose(node);
      name.focus({ preventScroll: true });
    }, button => [...items.get(button.dataset.node!)!].join(" · "));
    for (const node of nodes) {
      const label = qualifiedName(node);
      const button = existing.get(node.id)!;
      setText(button.children[0], label);
      button.title = label;
    }
  }
}

function syncGroups(graph: Projection, selected: string | undefined, expanded: ReadonlySet<string>,
  choose: (node: GraphNode, toggle: boolean) => void) {
  const libraryIds = new Set(graph.libraryModules);
  const children = new Map<string | null, typeof graph.nodes>();
  const expandable = new Set(graph.nodes.filter(node => node.expandable).map(node => node.id));
  const active = document.activeElement;
  const ancestors: HTMLButtonElement[] = [];
  if (active instanceof HTMLButtonElement && groups.contains(active)) {
    ancestors.push(active);
    for (let list = active.closest("ul"); list && list !== groups; list = list.parentElement?.closest("ul") ?? null) {
      const parent = list.parentElement?.querySelector<HTMLButtonElement>(":scope > button");
      if (parent) ancestors.push(parent);
    }
  }
  const scrollTop = groups.scrollTop;
  for (const node of graph.nodes) {
    const parent = libraryIds.has(node.id) ? graph.libraryId : node.parentId ?? null;
    let siblings = children.get(parent);
    if (!siblings) children.set(parent, siblings = []);
    siblings.push(node);
  }
  const visited = new Set<string | null>();
  renderBranch(null);
  for (const [id, { list }] of groupLists) {
    if (!visited.has(id)) {
      list.remove();
      groupLists.delete(id);
    }
  }
  if (ancestors.length && document.activeElement !== active) {
    (ancestors.find(button => groups.contains(button)) ?? groups).focus({ preventScroll: true });
  }
  groups.scrollTop = scrollTop;

  function renderBranch(parent: string | null, item?: HTMLElement) {
    let branch = groupLists.get(parent);
    if (!branch) {
      branch = { list: document.createElement("ul"), buttons: new Map() };
      groupLists.set(parent, branch);
    }
    if (item && branch.list.parentElement !== item) item.append(branch.list);
    visited.add(parent);
    const nodes = children.get(parent) ?? [];
    syncButtons(branch.list, branch.buttons, nodes, node => choose(node, expandable.has(node.id)), button => {
      const id = button.dataset.node!;
      return expandable.has(id) ? t(expanded.has(id) ? "Collapse" : "Expand") : "";
    });
    for (const node of nodes) {
      const button = branch.buttons.get(node.id)!;
      if (expandable.has(node.id)) button.setAttribute("aria-expanded", String(expanded.has(node.id)));
      else button.removeAttribute("aria-expanded");
      if (selected === node.id) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
      if (children.has(node.id)) renderBranch(node.id, button.parentElement!);
    }
  }
}

function syncButtons(container: HTMLElement, existing: Map<string, HTMLButtonElement>, nodes: GraphNode[],
  onPick: (node: GraphNode) => void, summary: (button: HTMLButtonElement) => string) {
  const active = document.activeElement;
  const focusInside = active instanceof HTMLButtonElement && container.contains(active);
  const retained = new Set(nodes.map(node => node.id));
  const previous = [...existing.keys()];
  if (previous.length !== nodes.length || nodes.some((node, index) => node.id !== previous[index])) {
    const scrollTop = container.scrollTop;
    for (const [index, node] of nodes.entries()) {
      let button = existing.get(node.id);
      if (!button) {
        button = document.createElement("button");
        button.dataset.node = node.id;
        button.append(document.createElement("span"), document.createElement("span"));
        const item = document.createElement("li");
        item.append(button);
        existing.set(node.id, button);
      }
      const item = button.parentElement!;
      const reference = container.children[index] ?? null;
      if (item !== reference) {
        if (item.parentElement === container && typeof container.moveBefore === "function") {
          container.moveBefore(item, reference);
        } else container.insertBefore(item, reference);
      }
    }
    for (const [id, button] of existing) {
      if (!retained.has(id)) button.parentElement?.remove();
    }
    const ordered = nodes.map(node => [node.id, existing.get(node.id)!] as const);
    existing.clear();
    for (const [id, button] of ordered) existing.set(id, button);
    if (focusInside && document.activeElement !== active) {
      (container.contains(active) ? active : container).focus({ preventScroll: true });
    }
    container.scrollTop = scrollTop;
  }

  for (const node of nodes) {
    const button = existing.get(node.id)!;
    button.onclick = () => onPick(node);
    setText(button.children[0], nodeLabel(node));
    setText(button.children[1], summary(button));
  }
}

function setText(element: Element, value: string) {
  if (element.textContent !== value) element.textContent = value;
}
