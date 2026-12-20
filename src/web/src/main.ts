import "./style.css";
import { WindowHistory } from "./window-history";
import { RuntimeMap, zoomStep, type MapView } from "./graph/map";
import { FocusMode } from "./graph/focus";
import { CodeFilters } from "./graph/code-filters";
import { MethodHistory } from "./method-history";
import { Timeline } from "./timeline";
import { StackExplorer } from "./stack-explorer";
import { Recording, type Replay } from "./recording";
import { download } from "./download";
import { DiffMode } from "./diff-mode";
import { BoundedProjection, isLibrary, StableLayout, type GraphNode, type Snapshot } from "./graph/layout";
import { inspect, type RankingScope } from "./inspector";
import { connectControls, type ControlStatus } from "./control";
import { metricDetails, metricIds, type MapMode, type MetricId } from "./graph/metrics";
import { transitionText } from "./transition";
import { number, t } from "./language";
import { connectSettings } from "./settings";
import { connectFullscreenPanels } from "./fullscreen-panels";

const status = document.querySelector<HTMLElement>("#source-status")!;
const empty = document.querySelector<HTMLElement>("#map-empty")!;
const pauseButton = document.querySelector<HTMLButtonElement>("#pause")!;
const liveHistory = new WindowHistory();
let history = liveHistory;
const historyControl = document.querySelector<HTMLLabelElement>("#history-control")!;
const historyWindow = document.querySelector<HTMLSelectElement>("#history-window")!;
const saveSnapshotButton = document.querySelector<HTMLButtonElement>("#save-snapshot")!;
const saveMapImage = document.querySelector<HTMLButtonElement>("#save-map-image")!;
const saveMapSvg = document.querySelector<HTMLButtonElement>("#save-map-svg")!;
const collapseAll = document.querySelector<HTMLButtonElement>("#collapse-all")!;
const focusToggle = document.querySelector<HTMLButtonElement>("#toggle-focus")!;
const exitReplay = document.querySelector<HTMLButtonElement>("#exit-replay")!;
const attachForm = document.querySelector<HTMLFormElement>("#attach-form")!;
const clearDiff = document.querySelector<HTMLButtonElement>("#clear-diff")!;
const diffLegend = document.querySelector<HTMLElement>("#diff-legend")!;
const buttons = {
  cpu: document.querySelector<HTMLButtonElement>("#metric-cpu")!,
  allocation: document.querySelector<HTMLButtonElement>("#metric-allocation")!,
  calls: document.querySelector<HTMLButtonElement>("#metric-calls")!,
  combined: document.querySelector<HTMLButtonElement>("#metric-combined")!
};
const rankingControl = document.querySelector<HTMLElement>("#ranking-control")!;
const rankingMetric = document.querySelector<HTMLSelectElement>("#ranking-metric")!;
const rankingScope = document.querySelector<HTMLSelectElement>("#ranking-scope")!;
const rankingTitle = document.querySelector<HTMLElement>("#ranking-title")!;
const rankFilter = document.querySelector<HTMLInputElement>("#rank-filter")!;
const metricCaption = document.querySelector<HTMLElement>("#metric-caption")!;
const metricLegend = document.querySelector<HTMLElement>("#metric-legend")!;
const mapLimit = document.querySelector<HTMLElement>("#map-limit")!;
const mapContent = document.querySelector<HTMLElement>("#map-content")!;
const inspector = document.querySelector<HTMLElement>(".inspector")!;
const fullscreen = connectFullscreenPanels(
  document.querySelector<HTMLElement>(".map-area")!, inspector,
  document.querySelector<HTMLElement>("#fullscreen-panels")!,
  document.querySelector<HTMLButtonElement>("#fullscreen-map")!,
  document.querySelector<HTMLElement>("#fullscreen-status")!
);
const overlay = document.querySelector<HTMLElement>("#attach-overlay")!;
const attachProgress = document.querySelector<HTMLElement>("#attach-progress")!;
const canvas = document.querySelector<HTMLCanvasElement>("#runtime-map")!;
const zoomField = document.querySelector<HTMLInputElement>("#zoom-level")!;
const layout = new StableLayout();
const mapBounds = new BoundedProjection();
const groupBounds = new BoundedProjection();
const expanded = new Set<string>();
let zoomText = zoomField.value;
const map = new RuntimeMap(canvas, (node, fromBranch) => choose(node, !fromBranch && node.expandable, !fromBranch),
  scale => { zoomField.value = zoomText = `${Number((scale * 100).toFixed(2))}%`; });
let latest: Snapshot | undefined;
let displayed: Snapshot | undefined;
let selected: string | undefined;
let paused = false;
let replay: Replay | undefined;
let online = false;
let mode: MapMode = "cpu";
let rankBy: MetricId = "cpu";
let combinedRank: MetricId | undefined;
let control: ControlStatus = { state: "idle" };
let attaching: { pid: number; previousSession?: string; focus: Element | null } | undefined;
let snapshotFrame = 0;
let fullView: MapView | undefined;
const focusMode = new FocusMode(center => {
  if (center) selected = center;
  render();
  if (center) map.focus(center);
});
const codeFilters = new CodeFilters(render);
const methodHistory = new MethodHistory(seekWindow);
const timeline = new Timeline(seekWindow, showPausedSnapshot);
const stackExplorer = new StackExplorer(node => {
  rankingScope.value = "current-methods";
  rankFilter.value = "";
  choose(node, false);
  document.querySelector<HTMLDetailsElement>("#details")!.open = true;
});
const recording = new Recording(openReplay);
const diff = new DiffMode((snapshot, metric, values) => {
  mode = rankBy = metric;
  if (history.sessionId !== snapshot.sessionId) {
    const archive = new WindowHistory();
    archive.record(snapshot);
    openReplay({ history: archive, latest: snapshot, recovered: false });
  } else showPausedSnapshot(snapshot);
  map.showComparison(values);
  clearDiff.hidden = diffLegend.hidden = false;
});

const controls = connectControls(next => {
  const callsAvailabilityChanged = control.callsReason !== next.callsReason;
  control = next;
  if (attaching?.pid === next.pid && ["exited", "detached", "restricted", "unsupported", "failed"].includes(next.state)) {
    finishAttach();
  }
  updateStatus();
  if (callsAvailabilityChanged) render();
}, pid => {
  attaching = { pid, previousSession: latest?.sessionId, focus: document.activeElement };
  mapContent.inert = inspector.inert = true;
  overlay.inert = false;
  overlay.hidden = false;
  map.setLocked(true);
  attachProgress.focus({ preventScroll: true });
  updateStatus();
}, finishAttach);
openStream();
function openStream(backfill = true) {
  const stream = new EventSource("/api/view/v1/events?format=delta" + (backfill ? "&history=1" : ""));
  stream.onopen = () => { online = true; updateStatus(); };
  stream.onerror = () => { online = false; finishAttach(); updateStatus(); };
  stream.addEventListener("snapshot", (event: MessageEvent<string>) => receive(JSON.parse(event.data) as Snapshot));
  stream.addEventListener("window", (event: MessageEvent<string>) => {
    const delta = JSON.parse(event.data) as {
      baseVersion: number; window: Snapshot; nodeUpdates: GraphNode[]; relationshipAdditions: Snapshot["relationships"];
      reuseMethodPeaks: boolean; reuseModuleLatest: boolean;
    };
    if (!latest || latest.sessionId !== delta.window.sessionId || latest.version !== delta.baseVersion) {
      stream.close();
      online = false;
      updateStatus();
      openStream(false);
      return;
    }
    let nodes = latest.nodes;
    if (delta.nodeUpdates.length) {
      const index = new Map(nodes.map(node => [node.id, node]));
      for (const node of delta.nodeUpdates) index.set(node.id, node);
      nodes = [...index.values()];
    }
    receive({ ...delta.window, nodes,
      relationships: delta.relationshipAdditions.length ? [...latest.relationships, ...delta.relationshipAdditions] : latest.relationships,
      methodPeaks: delta.reuseMethodPeaks ? latest.methodPeaks : delta.window.methodPeaks,
      moduleLatest: delta.reuseModuleLatest ? latest.moduleLatest : delta.window.moduleLatest });
  });
}

function receive(snapshot: Snapshot) {
  if (latest?.sessionId === snapshot.sessionId && latest.version > snapshot.version) return;
  latest = snapshot;
  liveHistory.record(snapshot);
  recording.capture(snapshot);
  recording.show(snapshot, Boolean(replay));
  online = true;
  controls.externalLive(snapshot.state === "live" || snapshot.state === "connecting");
  if (replay) return;
  if (paused) {
    updateHistory();
    updateMethodHistory();
    if (displayed) timeline.show(history, displayed);
  }
  const requestedSource = attaching && snapshot.sessionId !== attaching.previousSession &&
    snapshot.source.target === `PID ${attaching.pid}`;
  if (requestedSource && snapshot.state === "live" && paused) {
    paused = false;
    pauseButton.textContent = t("Pause");
    historyControl.hidden = true;
    map.pause(false);
  }
  if (!paused && requestedSource) apply(snapshot);
  else if (!paused && !attaching && !snapshotFrame) snapshotFrame = requestAnimationFrame(() => {
    snapshotFrame = 0;
    if (!paused && !attaching && latest && (displayed?.sessionId !== latest.sessionId || displayed.version !== latest.version)) {
      apply(latest);
    }
  });
  if (requestedSource && snapshot.state !== "connecting") finishAttach();
  updateStatus();
}
window.setInterval(updateStatus, 250);

pauseButton.addEventListener("click", () => {
  clearComparison();
  if (replay) {
    showPausedSnapshot(replay.latest);
    return;
  }
  paused = !paused;
  map.pause(paused);
  pauseButton.textContent = t(paused ? "Resume" : "Pause");
  updateHistory();
  if (!paused && latest) {
    if (displayed?.range || displayed?.version !== latest.version || displayed.sessionId !== latest.sessionId) apply(latest, true);
    else render();
  }
});
clearDiff.addEventListener("click", clearComparison);
function clearComparison() {
  if (clearDiff.hidden) return;
  clearDiff.hidden = diffLegend.hidden = true;
  map.showComparison();
}
exitReplay.addEventListener("click", () => {
  replay = undefined;
  history = liveHistory;
  attachForm.inert = false;
  exitReplay.hidden = true;
  paused = false;
  map.pause(false);
  pauseButton.textContent = t("Pause");
  if (latest) apply(latest, true);
  else apply({ sessionId: "", version: 0, state: "ended", source: { label: "" }, startMs: null, endMs: null,
    nodes: [], relationships: [], measurements: [], capabilities: [], gaps: 0, loss: [], lastUpdate: new Date().toISOString() });
  updateHistory();
  updateStatus();
  recording.show(latest, false);
});

function openReplay(archive: Replay) {
  replay = archive;
  history = archive.history;
  paused = true;
  map.pause(true);
  pauseButton.textContent = t("Last recorded window");
  attachForm.inert = true;
  exitReplay.hidden = false;
  apply(archive.latest, true);
  updateHistory();
  updateStatus();
  recording.show(latest, true);
}
function updateHistory() {
  historyControl.hidden = !paused || displayed?.startMs == null || displayed.endMs == null ||
    displayed.sessionId !== history.sessionId;
  if (historyControl.hidden || displayed?.startMs == null || displayed.endMs == null) return;
  const windows = history.windows.map(({ start, end, gap }) => ({ start, end, gap }));
  if (!displayed.range && !windows.some(window => window.start === displayed!.startMs)) {
    windows.push({ start: displayed.startMs, end: displayed.endMs,
      gap: displayed.loss.some(item => item.kind === "source-gap") });
    windows.sort((a, b) => a.start - b.start);
  }
  historyWindow.replaceChildren(...windows.map(({ start, end, gap }, index) => {
    const skipped = index > 0 && windows[index - 1].end < start;
    const hint = gap || skipped ? " · " + t("Gap before window") : "";
    return new Option(`${start}–${end} ${t("ms")}${hint}`, String(start));
  }));
  historyWindow.value = displayed.range ? "" : String(displayed.startMs);
}
historyWindow.addEventListener("change", () => {
  if (paused) seekWindow(Number(historyWindow.value));
});

function seekWindow(start: number, end?: number) {
  if (displayed?.sessionId !== history.sessionId) return;
  const entry = history.windows.find(item => item.start === start && (end === undefined || item.end === end));
  if (!entry) return;
  showPausedSnapshot(entry.read());
}

function showPausedSnapshot(snapshot: Snapshot) {
  if (!paused) {
    paused = true;
    pauseButton.textContent = t("Resume");
    map.pause(true);
  }
  apply(snapshot, true);
  updateHistory();
}
saveSnapshotButton.addEventListener("click", () => {
  if (!displayed?.nodes.length) return;
  const file = new Blob([JSON.stringify({ formatVersion: 1, snapshot: displayed }, null, 2)], {
    type: "application/json"
  });
  download(file, `codeorganism-snapshot-${displayed.version}.json`);
});
saveMapImage.addEventListener("click", () => {
  if (!displayed?.nodes.length) return;
  const image = document.createElement("canvas");
  const footer = 36;
  image.width = canvas.width;
  image.height = canvas.height + footer;
  const context = image.getContext("2d")!;
  const style = getComputedStyle(document.documentElement);
  context.fillStyle = style.getPropertyValue("--map-edge").trim();
  context.fillRect(0, 0, image.width, image.height);
  context.drawImage(canvas, 0, 0);
  context.font = "14px system-ui";
  context.textBaseline = "middle";
  context.fillStyle = style.getPropertyValue("--text").trim();
  context.fillText(imageLegend(true), 12, canvas.height + footer / 2, Math.max(1, image.width - 24));
  image.toBlob(blob => { if (blob) download(blob, "CodeOrganism-map.png"); }, "image/png");
});
saveMapSvg.addEventListener("click", () => {
  if (!displayed?.nodes.length) return;
  const svg = map.exportSvg(imageLegend(false));
  if (svg) download(svg, "CodeOrganism-map.svg");
});
function imageLegend(effects: boolean) {
  if (displayed?.stackProfile?.origin) return [t("Stack profile"), t("Line: observed stack link")].join(" · ");
  const metrics = mode === "combined" ? metricIds.filter(metric => displayed?.capabilities.some(row => row.metric === metric)) : [mode];
  return [...metrics.filter(metric => effects || metric === "allocation").map(metric => t(metricDetails[metric].legend)),
    t("Line: observed stack link"), !diffLegend.hidden && t("Orange: higher rate · Blue: lower rate")].filter(Boolean).join(" · ");
}
document.querySelector("#zoom-in")!.addEventListener("click", () => map.zoomBy(zoomStep));
document.querySelector("#zoom-out")!.addEventListener("click", () => map.zoomBy(1 / zoomStep));
document.querySelector("#reset-view")!.addEventListener("click", () => map.reset());
function applyZoomText() {
  const input = zoomField.value.trim().replace(/%$/, "").trim().replace(",", ".");
  if (zoomField.value === zoomText || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(input)) {
    zoomField.value = zoomText;
    return;
  }
  map.setZoom(Number(input) / 100);
}
zoomField.addEventListener("blur", applyZoomText);
zoomField.addEventListener("keydown", event => {
  if (event.key === "Enter") {
    event.preventDefault();
    applyZoomText();
  }
});
collapseAll.addEventListener("click", () => {
  const restore = document.activeElement === collapseAll;
  expanded.clear();
  render();
  if (restore) canvas.focus({ preventScroll: true });
});
focusToggle.addEventListener("click", () => {
  if (focusMode.anchor) {
    leaveFocus();
  } else if (selected) {
    fullView = map.getView();
    focusMode.follow(selected);
    render();
    map.focus(selected);
  }
});
mapContent.addEventListener("keydown", event => {
  if (event.key === "Escape" && focusMode.anchor && !document.fullscreenElement) {
    leaveFocus();
    focusToggle.focus({ preventScroll: true });
  }
});
for (const id of Object.keys(buttons) as MapMode[]) {
  buttons[id].addEventListener("click", () => {
    clearComparison();
    mode = id;
    if (id !== "combined") rankBy = id;
    render();
  });
}
rankingMetric.addEventListener("change", () => {
  combinedRank = rankingMetric.value as MetricId;
  render();
});
rankingScope.addEventListener("change", render);
rankFilter.addEventListener("input", render);
connectSettings((quality, languageChanged) => {
  map.configure(quality);
  if (languageChanged) {
    fullscreen.localize();
    updateHistory();
    pauseButton.textContent = t(replay ? "Last recorded window" : paused ? "Resume" : "Pause");
    controls.localize();
    updateStatus();
    render();
  }
});

function choose(node: GraphNode, toggle: boolean, center = true) {
  if (!displayed) return;
  const current = layout.project(displayed, expanded);
  if (toggle) {
    if (expanded.has(node.id)) expanded.delete(node.id);
    else expanded.add(node.id);
  } else if (!focusMode.anchor && node.kind === "module" && isLibrary(node)) {
    expanded.add(current.libraryId);
  } else if (!focusMode.anchor && node.parentId) {
    expanded.add(node.parentId);
    const parent = displayed.nodes.find(item => item.id === node.parentId);
    if (parent && isLibrary(parent)) expanded.add(current.libraryId);
  }
  selected = node.id;
  const previousAnchor = focusMode.anchor;
  if (previousAnchor) focusMode.follow(node.id);
  render();
  if ((!toggle && center) || (previousAnchor && previousAnchor !== focusMode.anchor)) map.focus(node.id);
}

function leaveFocus() {
  focusMode.clear();
  render();
}

function apply(snapshot: Snapshot, replay = false) {
  clearComparison();
  if (displayed?.sessionId !== snapshot.sessionId) {
    selected = undefined;
    expanded.clear();
    focusMode.clear();
    fullView = undefined;
  }
  displayed = snapshot;
  map.update(snapshot, replay);
  render();
}

function render() {
  const scope = rankingScope.value as RankingScope;
  const title = t(scope === "modules" ? "Top modules" : scope === "methods" ? "Top methods" : "Methods in this window");
  if (rankingTitle.textContent !== title) rankingTitle.textContent = title;
  if (!displayed) return;
  const available = metricIds.filter(id => displayed?.capabilities.some(item => item.metric === id));
  if (mode === "combined" ? available.length < 2 : !available.includes(mode)) mode = available[0] ?? "cpu";
  if (mode !== "combined") rankBy = mode;
  else if (combinedRank && available.includes(combinedRank)) rankBy = combinedRank;
  else if (!available.includes(rankBy)) rankBy = available[0];
  for (const id of Object.keys(buttons) as MapMode[]) {
    const enabled = id === "combined" ? available.length > 1 : available.includes(id);
    buttons[id].disabled = !enabled;
    buttons[id].setAttribute("aria-pressed", String(id === mode));
    buttons[id].title = enabled ? "" : t(id === "combined" ? "Combined view requires at least two metrics."
      : id === "calls" ? (displayed.source.target === `PID ${control.pid}` ? control.callsReason : null) ??
        "This source does not provide call counts. Enable call profiling when attaching to a supported .NET process."
      : "This source does not provide the metric.");
  }
  const visibleMetrics = mode === "combined" ? available : [mode];
  rankingControl.hidden = mode !== "combined";
  if ([...rankingMetric.options].map(option => option.value).join() !== available.join()) {
    rankingMetric.replaceChildren(...available.map(id => new Option(t(metricDetails[id].label), id)));
  }
  for (const option of rankingMetric.options) {
    const label = t(metricDetails[option.value as MetricId].label);
    if (option.text !== label) option.text = label;
  }
  rankingMetric.value = rankBy;
  const imported = displayed.stackProfile?.origin;
  transitionText(metricCaption, imported ? [t("Stack profile"), imported.metric, displayed.source.label].filter(Boolean).join(" · ")
    : t(mode === "combined" ? "Combined activity" : metricDetails[mode].description));
  transitionText(metricLegend, imported ? t("Open Stacks for the flame graph and hot paths.")
    : visibleMetrics.map(id => t(metricDetails[id].legend)).join(" · "));
  empty.hidden = displayed.nodes.length > 0;
  pauseButton.disabled = displayed.nodes.length === 0 || Boolean(imported);
  saveSnapshotButton.disabled = displayed.nodes.length === 0 || Boolean(imported);
  saveMapImage.disabled = displayed.nodes.length === 0;
  saveMapSvg.disabled = displayed.nodes.length === 0;
  rankFilter.disabled = displayed.nodes.length === 0;
  collapseAll.disabled = expanded.size === 0;
  const graph = layout.project(displayed, expanded);
  const filtered = codeFilters.project(displayed, graph, rankBy);
  const focused = focusMode.project(displayed, filtered.graph, layout, selected, filtered.allowed);
  if (!focusMode.anchor && fullView) {
    map.restoreView(fullView);
    fullView = undefined;
  }
  if (selected && !focusMode.anchor && !graph.nodes.some(node => node.id === selected)) {
    const node = displayed.nodes.find(node => node.id === selected);
    const parentId = node?.parentId ?? node?.id;
    selected = graph.nodes.some(node => node.id === parentId) ? parentId
      : parentId && graph.libraryModules.includes(parentId) ? graph.libraryId : undefined;
  }
  const highlighted = focused.nodes.some(node => node.id === selected) ? selected : focusMode.anchor;
  const visible = mapBounds.project(focused, highlighted);
  mapLimit.hidden = visible === focused;
  if (!mapLimit.hidden) mapLimit.textContent =
    `${t("Nodes shown")} ${number(visible.nodes.length)} / ${number(focused.nodes.length)} · ${t("Relationships shown")} ${number(visible.edges.length)} / ${number(focused.edges.length)}`;
  map.show(visible, highlighted, visibleMetrics);
  inspect(displayed, groupBounds.project(filtered.graph, selected), selected, expanded, scope, rankFilter.value, rankBy, visibleMetrics, choose, node => {
    if (node.kind === "method" && rankingScope.value === "modules") rankingScope.value = "current-methods";
    rankFilter.value = "";
    choose(node, false);
  }, filtered.allowed);
  updateMethodHistory();
  timeline.show(history, displayed);
  stackExplorer.show(displayed);
  diff.show(history, displayed);
}

function updateMethodHistory() {
  if (!displayed) return;
  const method = selected && displayed.nodes.find(node => node.id === selected && node.kind === "method");
  methodHistory.show(history, displayed, method ? method.id : undefined, rankBy);
}

function updateStatus() {
  if (replay) {
    const label = replay.recovered ? `${t("Replay")} · ${t("Opened the recoverable part of the recording.")}` : "Replay";
    return showStatus("idle", label);
  }
  if (!online) return showStatus("connecting", "Connecting to the local visualizer");
  if (control.state === "detaching") return showStatus("connecting", "Detaching");
  if (attaching) return showStatus("connecting", "Connecting to process");
  if (control.state === "connecting" && latest?.state !== "live") return showStatus("connecting", "Connecting to process");
  if (latest?.state === "live") {
    const stale = Date.now() - Date.parse(latest.lastUpdate) > 2_500;
    return showStatus(stale ? "stale" : "live", `${latest.source.label} · ${t(stale ? "Waiting for updates" : "Live")}`);
  }
  const terminal: Record<string, string> = {
    exited: "Process exited", detached: "Detached", restricted: "Access restricted",
    unsupported: "Unsupported process", failed: "Source unavailable"
  };
  if (terminal[control.state]) return showStatus(control.state, terminal[control.state]);
  if (latest?.endReason === "target-exited") return showStatus("exited", "Process exited");
  if (latest?.state === "failed") return showStatus("failed", latest.endReason === "source-timeout" ? "Source stopped sending updates" : "Source unavailable");
  if (latest?.state === "connecting") return showStatus("connecting", "Connecting to process");
  return showStatus("idle", latest ? "Disconnected" : "No source connected");
}

function finishAttach() {
  if (!attaching) return;
  const { focus } = attaching;
  attaching = undefined;
  const restore = document.activeElement === attachProgress;
  if (restore) attachProgress.blur();
  overlay.inert = true;
  overlay.hidden = true;
  mapContent.inert = inspector.inert = false;
  map.setLocked(false);
  updateStatus();
  if (!restore) return;
  requestAnimationFrame(() => {
    if (attaching || document.activeElement !== document.body) return;
    if (focus instanceof HTMLElement && focus.isConnected && !focus.matches(":disabled") && focus !== document.body) {
      focus.focus({ preventScroll: true });
    } else {
      (document.querySelector<HTMLElement>("#detach:not(:disabled)") ??
        document.querySelector<HTMLElement>("#pid"))?.focus({ preventScroll: true });
    }
  });
}

function showStatus(state: string, label: string) {
  status.dataset.state = state;
  const text = t(label);
  if (status.textContent !== text) status.textContent = text;
}
