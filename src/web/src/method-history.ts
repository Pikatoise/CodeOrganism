import type { Measurement, Snapshot } from "./graph/layout";
import { displayedRate, metricDetails, toRate, type MetricId } from "./graph/metrics";
import { number, t } from "./language";
import type { HistoryWindow, WindowHistory } from "./window-history";

const container = document.querySelector<HTMLElement>("#method-history")!;
const chart = document.querySelector<HTMLCanvasElement>("#method-history-chart")!;
const cursor = document.querySelector<HTMLInputElement>("#method-history-cursor")!;
const output = document.querySelector<HTMLOutputElement>("#method-history-reading")!;
const context = chart.getContext("2d")!;
const inset = 6;
type Point = { start: number; end: number; gap: boolean; lost: boolean; reading?: Measurement; rate?: number };

export class MethodHistory {
  private key?: string;
  private readings = new WeakMap<HistoryWindow, Point>();
  private points: Point[] = [];

  constructor(select: (start: number, end: number) => void) {
    const seek = (index: number) => {
      const point = this.points[index];
      if (point) select(point.start, point.end);
    };
    cursor.addEventListener("input", () => seek(cursor.valueAsNumber));
    chart.addEventListener("click", event => {
      const rect = chart.getBoundingClientRect();
      if (!rect.width || !this.points.length) return;
      const x = (event.clientX - rect.left) * chart.width / rect.width;
      const first = this.points[0].start, last = Math.max(...this.points.map(point => point.end));
      const timestamp = first + (x - inset) / (chart.width - inset * 2) * (last - first);
      let nearest = 0;
      for (let i = 1; i < this.points.length; i++) {
        if (Math.abs(midpoint(this.points[i]) - timestamp) < Math.abs(midpoint(this.points[nearest]) - timestamp)) nearest = i;
      }
      seek(nearest);
    });
  }

  show(history: WindowHistory, displayed: Snapshot, id: string | undefined, metric: MetricId) {
    container.hidden = !id || displayed.startMs == null || displayed.endMs == null;
    if (container.hidden || !id) return;
    const key = JSON.stringify([displayed.sessionId, id, metric]);
    if (this.key !== key) {
      this.readings = new WeakMap();
      this.key = key;
    }
    const windows = history.sessionId === displayed.sessionId ? history.windows : [];
    const points = windows.map(entry => {
      let point = this.readings.get(entry);
      if (!point) {
        point = readPoint(entry.read(), id, metric, entry.gap);
        this.readings.set(entry, point);
      }
      return point;
    });
    let selected = displayed.range
      ? points.findIndex(point => point.end === displayed.endMs)
      : points.findIndex(point => point.start === displayed.startMs && point.end === displayed.endMs);
    if (displayed.range && selected < 0) {
      container.hidden = true;
      return;
    }
    if (selected < 0) {
      points.push(readPoint(displayed, id, metric, false));
      points.sort((a, b) => a.start - b.start || a.end - b.end);
      selected = points.findIndex(point => point.start === displayed.startMs && point.end === displayed.endMs);
    }
    this.points = points;
    cursor.max = String(points.length - 1);
    cursor.value = String(selected);
    cursor.disabled = points.length < 2;
    const current = points[selected];
    const qualifiers = current.reading?.value != null
      ? [current.reading.quality === "estimated" && t("estimated"), !current.reading.complete && t("(partial)")].filter(Boolean)
      : [];
    const label = [t(metricDetails[metric].label), `${number(current.start)}–${number(current.end)} ${t("ms")}`,
      displayedRate(current.reading, metric, current.end - current.start), ...qualifiers,
      current.gap && t("Gap before window"), current.lost && t("Measurement loss in this interval.")].filter(Boolean).join(" · ");
    if (output.textContent !== label) output.textContent = label;
    cursor.setAttribute("aria-valuetext", label);
    draw(points, selected);
  }
}

function midpoint(point: Point) { return point.start + (point.end - point.start) / 2; }

function readPoint(snapshot: Snapshot, id: string, metric: MetricId, gap: boolean): Point {
  const start = snapshot.startMs!, end = snapshot.endMs!;
  const reading = snapshot.measurements.find(row => row.nodeId === id && row.metric === metric);
  const lost = snapshot.loss.some(item => (item.kind === "source-events" || item.kind === "topology-limit") &&
    (item.metric == null || item.metric === metric));
  const rate = reading?.value != null && reading.complete && end > start && !lost ? toRate(reading.value, end - start) : undefined;
  return { start, end, gap: gap || snapshot.loss.some(item => item.kind === "source-gap"), lost,
    reading, rate: Number.isFinite(rate) ? rate : undefined };
}

function draw(points: Point[], cursorIndex: number) {
  const { width, height } = chart;
  const first = points[0].start, span = Math.max(1, ...points.map(point => point.end - first));
  const max = Math.max(0, ...points.map(point => point.rate ?? 0));
  const x = (time: number) => inset + (time - first) / span * (width - inset * 2);
  const y = (rate: number) => height - inset - (max ? rate / max : 0) * (height - inset * 2);
  const style = getComputedStyle(chart);
  context.clearRect(0, 0, width, height);
  context.strokeStyle = style.getPropertyValue("--graph-active").trim();
  context.fillStyle = context.strokeStyle;
  context.lineWidth = 2;
  let previous: Point | undefined;
  for (const point of points) {
    if (point.rate === undefined) { previous = undefined; continue; }
    const px = x(midpoint(point)), py = y(point.rate);
    if (previous?.rate !== undefined && !point.gap && previous.end === point.start) {
      context.beginPath();
      context.moveTo(x(midpoint(previous)), y(previous.rate));
      context.lineTo(px, py);
      context.stroke();
    }
    context.fillRect(px - 2, py - 2, 4, 4);
    previous = point;
  }
  const current = x(midpoint(points[cursorIndex]));
  context.strokeStyle = style.getPropertyValue("--graph-ring").trim();
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(current, inset);
  context.lineTo(current, height - inset);
  context.stroke();
}
