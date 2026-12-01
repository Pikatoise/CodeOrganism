import type { Snapshot } from "./graph/layout";
import { metricDetails, type MetricId } from "./graph/metrics";
import { compareWindows, profileWindow, type DiffReport } from "./compare-windows.mjs";
import type { WindowHistory } from "./window-history";
import { number, t } from "./language";
import { validTopology, validWindow } from "./recording";
import { download } from "./download";

const open = document.querySelector<HTMLButtonElement>("#open-diff")!;
const dialog = document.querySelector<HTMLDialogElement>("#diff-dialog")!;
const baseline = document.querySelector<HTMLSelectElement>("#diff-baseline")!;
const current = document.querySelector<HTMLSelectElement>("#diff-current")!;
const metric = document.querySelector<HTMLSelectElement>("#diff-metric")!;
const sort = document.querySelector<HTMLSelectElement>("#diff-sort")!;
const filter = document.querySelector<HTMLInputElement>("#diff-filter")!;
const status = document.querySelector<HTMLElement>("#diff-status")!;
const table = document.querySelector<HTMLTableSectionElement>("#diff-rows")!;
const save = document.querySelector<HTMLButtonElement>("#diff-export")!;
const map = document.querySelector<HTMLButtonElement>("#diff-map")!;
const maxFileBytes = 8 * 1024 * 1024;
type Comparison = { metric: MetricId; baseline: Snapshot; current: Snapshot; report: DiffReport };

export class DiffMode {
  private history?: WindowHistory;
  private displayed?: Snapshot;
  private readonly files = new Map<HTMLSelectElement, { name: string; snapshot: Snapshot }>();
  private comparison?: Comparison;

  constructor(showMap: (snapshot: Snapshot, metric: MetricId, values: ReadonlyMap<string, number>) => void) {
    open.addEventListener("click", () => {
      this.options();
      this.render();
      dialog.showModal();
    });
    for (const field of [baseline, current, metric, sort, filter]) field.addEventListener("input", () => this.render());
    for (const [id, field] of [["diff-baseline-file", baseline], ["diff-current-file", current]] as const) {
      const file = document.querySelector<HTMLInputElement>(`#${id}`)!;
      file.addEventListener("change", async () => {
        const loaded = file.files?.[0];
        file.value = "";
        if (!loaded) return;
        try {
          if (loaded.size > maxFileBytes) throw new Error();
          const { formatVersion, snapshot } = JSON.parse(await loaded.text());
          if (formatVersion !== 1 || !snapshot || !validTopology(snapshot) || !validWindow(snapshot)) throw new Error();
          this.files.set(field, { snapshot, name: loaded.name });
          this.options();
          field.value = "@file";
          this.render();
        } catch {
          status.textContent = t("Invalid comparison file.");
          this.comparison = undefined;
          table.replaceChildren();
          map.disabled = save.disabled = true;
        }
      });
    }
    map.addEventListener("click", () => {
      if (!this.comparison) return;
      const { current, metric, report } = this.comparison;
      dialog.close();
      showMap(current, metric, new Map(report.rows.map(row => [row.id, row.delta])));
    });
    save.addEventListener("click", () => {
      if (!this.comparison) return;
      const { metric, baseline, current, report } = this.comparison;
      const window = (snapshot: Snapshot) => ({
        source: snapshot.source.label, sessionId: snapshot.sessionId, startMs: snapshot.startMs, endMs: snapshot.endMs,
        range: snapshot.range, loss: snapshot.loss
      });
      download(new Blob([JSON.stringify({ formatVersion: 1, metric,
        baseline: window(baseline), current: window(current), ...report }, null, 2)], { type: "application/json" }), "CodeOrganism-comparison.json");
    });
  }

  show(history: WindowHistory, displayed: Snapshot) {
    this.history = history;
    this.displayed = displayed;
    if (dialog.open) {
      this.options();
      this.render();
    }
  }

  private options() {
    const windows = this.history?.windows ?? [];
    for (const field of [baseline, current]) {
      const previous = field.value;
      const options = windows.map(entry => new Option(`${number(entry.start)}–${number(entry.end)} ${t("ms")}`, windowKey(entry)));
      if (this.displayed?.startMs != null && this.displayed.endMs != null)
        options.push(new Option(t("Displayed interval"), "@displayed"));
      const loaded = this.files.get(field);
      if (loaded) options.push(new Option(loaded.name, "@file"));
      field.replaceChildren(...options);
      if (options.some(option => option.value === previous)) field.value = previous;
      else if (windows.length) {
        const entry = windows.at(field === baseline && windows.length > 1 ? -2 : -1)!;
        field.value = windowKey(entry);
      }
    }
  }

  private selected(field: HTMLSelectElement) {
    if (field.value === "@file") return this.files.get(field)?.snapshot;
    if (field.value === "@displayed") return this.displayed;
    return this.history?.windows.find(entry => windowKey(entry) === field.value)?.read();
  }

  private render() {
    const base = this.selected(baseline), next = this.selected(current);
    this.comparison = undefined;
    save.disabled = map.disabled = true;
    if (!base || !next) {
      status.textContent = t("Choose a baseline and current window.");
      table.replaceChildren();
      return;
    }
    const id = metric.value as MetricId;
    try {
      const left = profileWindow(base, id), right = profileWindow(next, id);
      const report = compareWindows(left, right);
      this.comparison = { baseline: base, current: next, metric: id, report };
      const query = filter.value.trim().toLowerCase();
      const rows = report.rows.filter(row => row.method.toLowerCase().includes(query));
      if (sort.value !== "magnitude")
        rows.sort((a, b) => sort.value === "increase" ? b.delta - a.delta : a.delta - b.delta);
      const { identities: { added, removed, ambiguous, unknown }, missing, partial, differentQuality } = report;
      const details = [[t("Comparable methods"), rows.length], [t("Missing readings"), missing],
        [t("Partial readings"), partial], [t("Quality mismatch"), differentQuality],
        [t("Added"), added], [t("Removed"), removed], [t("Ambiguous"), ambiguous], [t("Unknown identity"), unknown]];
      status.textContent = details.map(([label, value]) => `${label} ${number(value as number)}`).join(" · ") +
        (left.losses.length || right.losses.length ? ` · ${t("Loss markers")} ${[...new Set([...left.losses, ...right.losses])].join(", ")}` : "");
      const format = metricDetails[id].formatRate;
      const signed = (value: number) => (value > 0 ? "+" : value < 0 ? "−" : "") + format(Math.abs(value));
      table.replaceChildren(...rows.slice(0, 300).map(row => {
        const item = document.createElement("tr");
        const label = [row.method, row.match && t(row.match), row.version, t(row.quality)].filter(Boolean).join(" · ");
        for (const value of [label, format(row.baseline), format(row.current), signed(row.delta),
          row.relative == null ? t("Unavailable") : (row.relative > 0 ? "+" : "") + number(row.relative * 100) + "%"]) {
          const cell = document.createElement("td");
          cell.textContent = value;
          item.append(cell);
        }
        return item;
      }));
      save.disabled = false;
      map.disabled = !report.rows.length;
    } catch (error) {
      status.textContent = error instanceof Error ? t(error.message) : t("Invalid comparison file.");
      table.replaceChildren();
    }
  }
}

function windowKey(window: { start: number; end: number }) { return `${window.start}/${window.end}`; }
