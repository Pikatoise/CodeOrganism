import type { Snapshot } from "./graph/layout";
import { metricDetails, metricIds, toRate } from "./graph/metrics";
import { number, t } from "./language";
import type { HistoryWindow, WindowHistory } from "./window-history";
import { aggregateRange } from "./window-range";

const toggle = document.querySelector<HTMLButtonElement>("#toggle-timeline")!;
const panel = document.querySelector<HTMLElement>("#timeline")!;
const chart = document.querySelector<HTMLCanvasElement>("#timeline-chart")!;
const zoom = document.querySelector<HTMLSelectElement>("#timeline-zoom")!;
const from = document.querySelector<HTMLSelectElement>("#range-start")!;
const through = document.querySelector<HTMLSelectElement>("#range-end")!;
const apply = document.querySelector<HTMLButtonElement>("#apply-range")!;
const status = document.querySelector<HTMLElement>("#timeline-status")!;
const context = chart.getContext("2d")!;
const processCounters = document.querySelector<HTMLElement>("#runtime-counters")!;
const counterValues = document.querySelector<HTMLElement>("#runtime-counter-values")!;
const counterSource = document.querySelector<HTMLElement>("#runtime-counter-source")!;
const runtimeEvents = document.querySelector<HTMLElement>("#runtime-events")!;
const eventValues = document.querySelector<HTMLElement>("#runtime-event-values")!;
const allocationTypes = document.querySelector<HTMLElement>("#allocation-types")!;
const allocationSource = document.querySelector<HTMLElement>("#allocation-type-source")!;
const allocationValues = document.querySelector<HTMLElement>("#allocation-type-values")!;
type LaneWindow = { rates: (number | undefined)[]; lost: boolean; runtimePoll?: number; runtimeEvents: number[] };
const counterLabels = {
  exceptions: "Exceptions raised", "gen0-collections": "Gen 0 collections", "gen1-collections": "Gen 1 collections",
  "gen2-collections": "Gen 2 collections", "gc-pause-ms": "GC pause time", "heap-bytes": "Managed heap estimate",
  "thread-pool-queue": "ThreadPool queue length", "thread-pool-threads": "ThreadPool thread count",
  "monitor-contentions": "Monitor lock contentions", "thread-pool-completed-items": "ThreadPool work items completed"
};
const eventLabels = {
  "gc-started": "GC started", "gc-finished": "GC finished", "gc-pause": "GC suspension",
  "monitor-wait": "Monitor lock wait"
};

export class Timeline {
  private history?: WindowHistory;
  private displayed?: Snapshot;
  private visible: HistoryWindow[] = [];
  private stats = new WeakMap<HistoryWindow, LaneWindow>();
  private optionsKey = "";
  private session?: string;

  constructor(seek: (start: number, end: number) => void, showRange: (snapshot: Snapshot) => void) {
    toggle.addEventListener("click", () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute("aria-expanded", String(!panel.hidden));
      this.render();
    });
    zoom.addEventListener("change", () => this.render());
    from.addEventListener("change", () => this.draw());
    through.addEventListener("change", () => this.draw());
    apply.addEventListener("click", () => {
      const first = this.visible.findIndex(window => key(window) === from.value);
      const last = this.visible.findIndex(window => key(window) === through.value);
      if (first < 0 || last < first) {
        status.textContent = t("Choose a retained range.");
        return;
      }
      const snapshot = aggregateRange(this.visible.slice(first, last + 1));
      if (typeof snapshot === "string") {
        status.textContent = t(snapshot);
        return;
      }
      showRange(snapshot);
    });
    chart.addEventListener("click", event => {
      if (!this.visible.length) return;
      const box = chart.getBoundingClientRect();
      const [first, last] = extent(this.visible);
      const time = first + (event.clientX - box.left) / box.width * (last - first);
      const entry = this.visible.find(window => window.start <= time && time < window.end);
      if (entry) seek(entry.start, entry.end);
      else status.textContent = t("No data at this point.");
    });
  }

  show(history: WindowHistory, displayed: Snapshot) {
    if (this.session !== displayed.sessionId) {
      this.session = displayed.sessionId;
      this.optionsKey = "";
      from.replaceChildren();
      through.replaceChildren();
    }
    this.history = history;
    this.displayed = displayed;
    const recorded = displayed.sessionId.startsWith("replay-");
    zoom.options[3].hidden = !recorded;
    if (!recorded && zoom.value === "300") zoom.value = "60";
    toggle.disabled = history.sessionId !== displayed.sessionId || !history.windows.length;
    this.render();
  }

  private render() {
    if (panel.hidden || !this.displayed) return;
    const windows = this.history?.sessionId === this.displayed.sessionId ? this.history?.windows ?? [] : [];
    this.visible = windows.slice(-Number(zoom.value));
    const options = JSON.stringify([t("ms"), ...this.visible.map(key)]);
    if (options !== this.optionsKey) {
      this.optionsKey = options;
      for (const field of [from, through]) {
        const previous = field.value;
        field.replaceChildren(...this.visible.map(window => new Option(
          `${number(window.start)}–${number(window.end)} ${t("ms")}`, key(window))));
        if (this.visible.some(window => key(window) === previous)) field.value = previous;
        else if (field === through) field.selectedIndex = this.visible.length - 1;
      }
    }
    apply.disabled = !this.visible.length;
    const { startMs, endMs, range } = this.displayed;
    const description = range
      ? `${t("Selected range")} ${number(startMs!)}–${number(endMs!)} ${t("ms")} · ${t("Observed duration")} ${number(range.coveredMs)} / ${number(endMs! - startMs!)} ${t("ms")}`
      : startMs != null && endMs != null ? `${t("Window")} ${number(startMs)}–${number(endMs)} ${t("ms")}` : "";
    const markers = this.draw();
    const text = [description, markers?.loss && t("Markers show gaps or measurement loss."),
      markers?.runtime && t("Poll included GC activity or exceptions."),
      markers?.events && t("Markers show .NET runtime events.")].filter(Boolean).join(" · ");
    if (status.textContent !== text) status.textContent = text;
    renderCounters(this.displayed);
    renderAllocationTypes(this.displayed);
  }

  private draw() {
    const { width, height } = chart;
    context.clearRect(0, 0, width, height);
    if (!this.visible.length) return;
    const [first, last] = extent(this.visible);
    const x = (time: number) => width * (time - first) / Math.max(1, last - first);
    const start = this.visible.find(window => key(window) === from.value)?.start;
    const end = this.visible.find(window => key(window) === through.value)?.end;
    const displayed = this.displayed!;
    const style = getComputedStyle(chart);
    if (start !== undefined && end !== undefined && end > start) {
      context.globalAlpha = .35;
      context.fillStyle = style.getPropertyValue("--accent").trim();
      context.fillRect(x(start), 0, x(end) - x(start), height);
      context.globalAlpha = 1;
    }
    const lanes = this.visible.map(window => {
      let stats = this.stats.get(window);
      if (!stats) {
        const snapshot = window.read();
        const rows = snapshot.measurements.filter(row => row.value != null && row.complete);
        const nodes = new Set(snapshot.nodes.filter(node => node.kind !== "module").map(node => node.id));
        const rates = metricIds.map(metric => {
          const used = rows.filter(row => row.metric === metric && nodes.has(row.nodeId));
          const total = used.reduce((sum, row) => sum + row.value!, 0);
          return used.length && Number.isFinite(total) ? toRate(total, window.end - window.start) : undefined;
        });
        stats = { rates, lost: snapshot.loss.length > 0 || snapshot.runtime?.incomplete === true,
          runtimeEvents: snapshot.runtime?.events?.map(event => event.timestampMs) ?? [],
          runtimePoll: snapshot.runtime?.readings.find(row =>
            row.counter !== "thread-pool-completed-items" && row.counter !== "monitor-contentions" &&
            row.intervalMs != null && row.value > 0)?.timestampMs };
        this.stats.set(window, stats);
      }
      return stats;
    });
    const laneHeight = height / metricIds.length;
    for (let i = 0; i < metricIds.length; i++) {
      const limit = Math.max(0, ...lanes.map(value => value.rates[i] ?? 0));
      const color = ["--graph-active", "--graph-node-light", "--graph-calls"][i];
      context.fillStyle = style.getPropertyValue(color).trim();
      for (const [index, window] of this.visible.entries()) {
        const rate = lanes[index].rates[i];
        if (rate === undefined) continue;
        const bar = Math.max(2, limit ? rate / limit * (laneHeight - 4) : 0);
        context.fillRect(x(window.start), (i + 1) * laneHeight - bar, Math.max(1, x(window.end) - x(window.start) - 1), bar);
      }
    }
    context.fillStyle = style.getPropertyValue("--warning").trim();
    let loss = false, runtime = false, events = false;
    for (const [index, window] of this.visible.entries()) {
      if (window.gap || lanes[index].lost) {
        loss = true;
        context.fillRect(x(window.start), 0, 2, height);
      }
      const { runtimePoll, runtimeEvents } = lanes[index];
      if (runtimePoll !== undefined) {
        runtime = true;
        context.save();
        context.fillStyle = style.getPropertyValue("--graph-calls").trim();
        context.fillRect(x(runtimePoll), 0, 3, 7);
        context.restore();
      }
      if (runtimeEvents.length) {
        events = true;
        context.save();
        context.fillStyle = style.getPropertyValue("--graph-ring").trim();
        for (const timestamp of runtimeEvents) context.fillRect(x(timestamp), 8, 2, 7);
        context.restore();
      }
    }
    if (displayed.startMs != null && displayed.endMs != null) {
      context.strokeStyle = style.getPropertyValue("--graph-ring").trim();
      context.strokeRect(x(displayed.startMs), .5, x(displayed.endMs) - x(displayed.startMs), height - 1);
    }
    return { loss, runtime, events };
  }
}

function renderAllocationTypes(snapshot: Snapshot) {
  const profile = snapshot.allocationProfile;
  allocationTypes.hidden = !profile;
  if (!profile) return;
  const interval = (snapshot.endMs ?? 0) - (snapshot.startMs ?? 0);
  const rows = [...profile.types,
    ...(profile.unresolvedBytes > 0 ? [{ typeName: t("Unresolved types"), bytes: profile.unresolvedBytes }] : []),
    ...(profile.otherBytes > 0 ? [{ typeName: t("Other types"), bytes: profile.otherBytes }] : [])];
  allocationSource.textContent = t("Estimated rates from allocation samples") +
    (profile.incomplete ? " · " + t("Measurement loss in this interval.") : "");
  allocationValues.replaceChildren(...(rows.length && interval > 0
    ? rows.map(row => [row.typeName, metricDetails.allocation.formatRate(toRate(row.bytes, interval))])
    : [[t("Allocation rate"), t("Unavailable")]]).flatMap(([key, detail]) => {
    const term = document.createElement("dt"), value = document.createElement("dd");
    term.textContent = key;
    value.textContent = detail;
    return [term, value];
  }));
}

function renderCounters(snapshot: Snapshot) {
  processCounters.hidden = !snapshot.runtime;
  if (!snapshot.runtime) return;
  const events = snapshot.runtime.events ?? [];
  runtimeEvents.hidden = events.length === 0;
  eventValues.replaceChildren(...[...events].sort((left, right) => left.timestampMs - right.timestampMs).map(event => {
    const row = document.createElement("li");
    const duration = event.durationMs == null ? "" : event.durationMs < .1 ? `<${number(.1)}` : number(event.durationMs);
    row.textContent = [t(eventLabels[event.kind]), `${number(event.timestampMs)} ${t("ms")}`,
      duration && `${t("Duration")} ${duration} ${t("ms")}`].filter(Boolean).join(" · ");
    return row;
  }));
  const readings = new Map<string, NonNullable<Snapshot["runtime"]>["readings"][number]>();
  for (const reading of snapshot.runtime.readings) {
    if ((readings.get(reading.counter)?.timestampMs ?? -1) <= reading.timestampMs) readings.set(reading.counter, reading);
  }
  counterSource.textContent = "System.Runtime EventCounters" +
    (snapshot.runtime.incomplete ? " · " + t("Measurement loss in this interval.") : "");
  counterValues.replaceChildren(...Object.entries(counterLabels).flatMap(([counter, label]) => {
    const term = document.createElement("dt"), value = document.createElement("dd");
    term.textContent = t(label);
    const reading = readings.get(counter);
    const unit = counter === "gc-pause-ms" ? " " + t("ms") : counter === "heap-bytes" ? " B" : "";
    value.textContent = reading ?
      [number(reading.value) + unit,
        `${number(reading.timestampMs)} ${t("ms")}`,
        reading.intervalMs && `${t("Interval")} ${number(reading.intervalMs)} ${t("ms")}`,
        counter === "heap-bytes" && t("estimated")].filter(Boolean).join(" · ") : t("Unavailable");
    return [term, value];
  }));
}

function key(window: HistoryWindow) { return `${window.start}/${window.end}`; }
function extent(windows: HistoryWindow[]): [number, number] {
  return [windows[0].start, Math.max(...windows.map(window => window.end))];
}
