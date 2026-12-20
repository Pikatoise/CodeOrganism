import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "./host-fixture";

if (process.env.CODEORGANISM_TEST_SOFTWARE === "1") {
  test.use({ launchOptions: { args: ["--disable-gpu", "--disable-gpu-compositing"] } });
}

const modules = [
  { id: "alpha", kind: "module", label: "Orders" },
  { id: "isolated", kind: "module", label: "Background" },
  { id: "beta", kind: "module", label: "Catalog" }
];
const methods = Array.from({ length: 15 }, (_, i) => ({
  id: `work-${i}`, kind: "method", label: i === 3 ? "ProcessOrderWithLongGenericArgumentNames".repeat(3) : `HandleOrder${i}`,
  parentId: i < 11 ? "alpha" : "beta"
}));
const nodes = [...modules, ...methods];
const relationships = [
  { sourceId: "work-0", targetId: "work-11", evidence: "stack-adjacency" },
  { sourceId: "work-11", targetId: "work-0", evidence: "stack-adjacency" },
  { sourceId: "work-0", targetId: "work-0", evidence: "stack-adjacency" }
];
const capabilities = [
  { metric: "cpu", quality: "estimated", unit: "ms", method: "windows-etw-on-cpu-sampling" },
  { metric: "calls", quality: "exact", unit: "count", method: "dotnet-eventpipe-entry-checkpoints" }
];

async function installStream(page: Page) {
  await page.addInitScript(() => {
    const instrument = window as any;
    instrument.mapDraw = { points: [], hovered: false, neighborhood: false, selectedBranch: false, active: 0, curves: [] };
    instrument.mapFrames = 0;
    window.EventSource = class extends EventTarget {
      onopen?: () => void;
      onerror?: () => void;
      constructor() {
        super();
        instrument.pushSnapshot = (data: object) => this.dispatchEvent(new MessageEvent("snapshot", { data: JSON.stringify(data) }));
        instrument.dropStream = () => this.onerror?.();
        queueMicrotask(() => this.onopen?.());
      }
    } as any;
    const prototype = CanvasRenderingContext2D.prototype;
    const clear = prototype.clearRect, arc = prototype.arc, stroke = prototype.stroke;
    prototype.clearRect = function (...args) {
      if (this.canvas.id === "runtime-map") {
        instrument.mapFrames++;
        instrument.mapDraw = { points: [], hovered: false, neighborhood: false, selectedBranch: false, active: 0, curves: instrument.mapDraw.curves };
      }
      return clear.apply(this, args);
    };
    const bezier = Path2D.prototype.bezierCurveTo;
    Path2D.prototype.bezierCurveTo = function (...args) {
      instrument.mapDraw.curves.push(args);
      return bezier.apply(this, args);
    };
    prototype.arc = function (...args) {
      if (this.canvas.id === "runtime-map" && [3.5, 6].includes(args[2])) {
        const transform = this.getTransform();
        instrument.mapDraw.points.push({ x: args[0] + transform.e / transform.a, y: args[1] + transform.f / transform.d });
      }
      return arc.apply(this, args);
    };
    prototype.stroke = function (...args: [Path2D?]) {
      if (this.canvas.id === "runtime-map" && this.strokeStyle === "#f3ddff") instrument.mapDraw.hovered = true;
      if (this.canvas.id === "runtime-map" && this.strokeStyle === "#c29ae2") instrument.mapDraw.neighborhood = true;
      if (this.canvas.id === "runtime-map" && args[0] && this.strokeStyle === "#edc8ff") instrument.mapDraw.selectedBranch = true;
      if (this.canvas.id === "runtime-map" && this.strokeStyle === "#e9c5ff") {
        instrument.mapDraw.active = Math.max(instrument.mapDraw.active, this.globalAlpha);
      }
      return args[0] ? stroke.call(this, args[0]) : stroke.call(this);
    };
  });
}

function update(page: Page, version: number, extra: object = {}) {
  return page.evaluate(snapshot => (window as any).pushSnapshot(snapshot), {
    sessionId: "fixture", version, state: "live", source: { label: "Map fixture", target: "PID 42" },
    startMs: (version - 1) * 1000, endMs: version * 1000, lastUpdate: new Date().toISOString(),
    nodes, relationships, capabilities,
    measurements: nodes.flatMap((node, i) => [
      { nodeId: node.id, metric: "cpu", value: (i * 100 + version * 401) % 1200, quality: "estimated", complete: true },
      { nodeId: node.id, metric: "calls", value: i * 350, quality: "exact", complete: true }
    ]),
    loss: [], gaps: 0, ...extra
  });
}

test("recent windows preserve gaps, export the selection and reset across sessions", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  await update(page, 1);
  await update(page, 3);
  await page.getByRole("button", { name: "Pause" }).click();
  const history = page.getByRole("combobox", { name: "Recent windows", exact: true });
  await expect(history.locator("option")).toHaveCount(2);
  await expect(history.locator("option").last()).toContainText("Gap before window");
  await history.selectOption("0");
  await update(page, 4);
  await update(page, 4);
  await expect(history.locator("option")).toHaveCount(3);
  await expect(history).toHaveValue("0");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save snapshot" }).click();
  const download = await downloading;
  expect(JSON.parse(await readFile(await download.path(), "utf8")).snapshot).toMatchObject({
    version: 1, startMs: 0, endMs: 1000
  });
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(history).toHaveValue("3000");
  await update(page, 1, { sessionId: "new" });
  await expect(history).toBeHidden();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(history.locator("option")).toHaveCount(1);
});

const draw = (page: Page) => page.evaluate(() => (window as any).mapDraw as {
  points: { x: number; y: number }[]; hovered: boolean; neighborhood: boolean; selectedBranch: boolean; active: number; curves: number[][];
});

test("module ranking keeps all admitted modules and their original windows", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  const fixture = Array.from({ length: 11 }, (_, i) => ({
    id: `module-${i}`, kind: "module", label: `Module ${i}`, library: i === 9 ? "third-party" : undefined
  }));
  const reading = (i: number, value: number, startMs: number, endMs: number, metric = "cpu") => ({
    reading: { nodeId: fixture[i].id, metric, value, quality: metric === "cpu" ? "estimated" : "exact", complete: true },
    startMs, endMs
  });
  const initial = fixture.slice(0, 10).map((_, i) => reading(i, i + 1, 0, 1000));
  const rank = page.locator("#cpu-ranking");
  const library = rank.locator('[data-node="module-9"]');
  await update(page, 1, { nodes: fixture, relationships: [], moduleLatest: initial, measurements: [] });
  await expect(rank.locator("button")).toHaveCount(11);
  await expect(rank.locator('[data-node="module-10"]')).toContainText("Unavailable");
  await expect(rank.locator('[data-node="@view:libraries"]')).toHaveCount(0);
  await library.click();
  await expect(page.locator("#selection-name")).toContainText("Module 9");
  await page.evaluate(() => (window as any).dropStream());
  await update(page, 4, { nodes: fixture, relationships: [], measurements: [],
    moduleLatest: [...initial.slice(0, 9), reading(9, 0, 3000, 4000), reading(9, 6, 1000, 3000, "calls")] });
  await expect(library).toContainText("0 ms/s");
  await expect(library).toContainText(/Window 3,?000–4,?000 ms/);
  await expect(rank.locator('[data-node="module-8"]')).toContainText(/Window 0–1,?000 ms/);
  await page.getByRole("button", { name: "Calls", exact: true }).click();
  await expect(library).toContainText("3 calls/s");
  await update(page, 1, { sessionId: "replacement", nodes: [], relationships: [], moduleLatest: [], measurements: [] });
  await expect(rank.locator("button")).toHaveCount(0);
});

test("ranking filters names and a paused snapshot preserves its displayed window", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  const save = page.getByRole("button", { name: "Save snapshot" });
  await expect(save).toBeDisabled();
  await update(page, 1, {
    methodPeaks: [{
      reading: { nodeId: "work-11", metric: "cpu", value: 5000, quality: "estimated", complete: true },
      startMs: 0, endMs: 1000
    }]
  });
  const scope = page.getByLabel("Ranking view");
  const filter = page.getByRole("searchbox", { name: "Filter ranking" });
  const rank = page.locator("#cpu-ranking");
  await scope.selectOption("methods");
  await expect(rank.getByRole("button").first()).toContainText("HandleOrder11");
  await scope.selectOption("current-methods");
  await expect(rank.getByRole("button").first()).toContainText("HandleOrder4");
  await expect(rank.getByRole("button").first()).toContainText(/Window 0–1,000 ms/);
  await filter.fill(" cAtAlOg ");
  await expect(rank.getByRole("button")).toHaveCount(4);
  await filter.fill("handleorder11");
  await rank.getByRole("button").click();
  await expect(page.locator("#selection-name")).toHaveText("Catalog / HandleOrder11");
  await filter.fill("no such method");
  await expect(page.getByText("No matching names.")).toBeVisible();
  await filter.clear();
  await expect(rank.getByRole("button")).toHaveCount(methods.length);

  await page.getByRole("button", { name: "Pause" }).click();
  await update(page, 2);
  const downloadPromise = page.waitForEvent("download");
  await save.click();
  const download = await downloadPromise;
  const file = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(file).toMatchObject({
    formatVersion: 1,
    snapshot: { sessionId: "fixture", version: 1, startMs: 0, endMs: 1000, nodes, relationships }
  });
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(rank.getByRole("button").first()).toContainText(/Window 1,000–2,000 ms/);
});

for (const width of [1440, 640]) {
  test(`session ranking and movable fullscreen panels at ${width}px`, async ({ page, host }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installStream(page);
    await page.goto(host.url);
    const fixture = nodes.map(node => node.id === "work-3" ? { ...node, label: "LongMethodName".repeat(125) } : node);
    const peak = (value: number, startMs = 0) => ({
      reading: { nodeId: "work-0", metric: "cpu", value, quality: "estimated", complete: true },
      startMs, endMs: startMs + 1_000
    });
    await update(page, 1, { nodes: fixture, methodPeaks: [peak(300)] });
    const ranking = page.locator("#cpu-ranking");
    const groups = page.locator("#groups");
    const group = groups.locator('[data-node="alpha"]');
    await group.press("Enter");
    await expect(groups.locator('[data-node="work-10"]')).toBeVisible();
    expect(await groups.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    await page.getByLabel("Ranking view").selectOption("methods");
    await expect(ranking.locator("button")).toHaveCount(methods.length);
    await expect(ranking.locator('[data-node="work-3"]')).toContainText("Unavailable");
    await page.getByRole("button", { name: "Collapse all" }).click();
    await expect(page.getByRole("heading", { name: "Top methods" })).toBeVisible();
    await expect(ranking.locator('[data-node="work-0"]')).toContainText("300 ms/s");
    await page.evaluate(() => (window as any).dropStream());
    await update(page, 4, { nodes: fixture, methodPeaks: [peak(800, 2_000)], measurements: [] });
    await expect(ranking.locator('[data-node="work-0"]')).toContainText("800 ms/s");
    await expect(ranking.locator("button")).toHaveCount(methods.length);

    await ranking.locator('[data-node="work-3"]').press("Enter");
    const inspector = page.locator("#details");
    await inspector.locator("summary").press("Enter");
    const selected = await page.locator("#selection-name").textContent();
    const zoom = page.getByLabel("Zoom percentage");
    await zoom.fill("160%");
    await zoom.press("Enter");
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    const toggle = page.locator("#fullscreen-map");
    await toggle.press("Enter");
    await expect(toggle).toHaveAccessibleName("Exit fullscreen map");
    const cards = page.locator("#fullscreen-panels > .inspector > .inspection-panel");
    await expect(cards).toHaveCount(3);
    const heading = cards.locator("#ranking-panel summary");
    await expect(heading).toHaveCSS("user-select", "none");
    await expect(zoom).toHaveCSS("user-select", "text");
    const headingBox = (await heading.boundingBox())!;
    await page.mouse.move(headingBox.x + 16, headingBox.y + 18);
    await page.mouse.down();
    await page.mouse.move(headingBox.x + 100, headingBox.y - 6, { steps: 8 });
    await page.mouse.up();
    expect(await page.evaluate(() => getSelection()?.toString())).toBe("");
    if (process.env.CODEORGANISM_MAP_CAPTURES) {
      await page.screenshot({ path: resolve(process.env.CODEORGANISM_MAP_CAPTURES, `fullscreen-${width}.png`) });
    }
    const sizes = () => cards.evaluateAll(elements => elements.map(element => {
      const { width, height } = element.getBoundingClientRect();
      return [width, height];
    }));
    const openSizes = await sizes();
    expect(openSizes.every(size => size.join() === openSizes[0].join())).toBe(true);
    for (let i = 0; i < 3; i++) {
      const card = cards.nth(i);
      const body = card.locator(".panel-content");
      await expect.poll(() => body.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
      await body.evaluate(element => { element.scrollTop = 40; });
      expect(await body.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      const positions = () => cards.evaluateAll(elements => elements.map(element => {
        const { x, y } = element.getBoundingClientRect();
        return [x, y];
      }));
      const before = await positions();
      const handle = card.locator(".panel-move");
      await handle.focus();
      if (i === 0) {
        const bounds = (await handle.boundingBox())!;
        await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        await page.mouse.down();
        await page.mouse.move(bounds.x + bounds.width / 2 + 28, bounds.y + bounds.height / 2 + 36);
        await page.mouse.up();
      } else {
        const layerLeft = (await page.locator("#fullscreen-panels").boundingBox())!.x;
        await handle.press(before[i][0] > layerLeft + 1 ? "ArrowLeft" : "ArrowRight");
      }
      const after = await positions();
      expect(after[i]).not.toEqual(before[i]);
      expect(after.filter((_, index) => index !== i)).toEqual(before.filter((_, index) => index !== i));
      await card.locator("summary").press("Enter");
      await expect(handle).toBeVisible();
    }
    const closedSizes = await sizes();
    expect(closedSizes.every(size => size.join() === closedSizes[0].join())).toBe(true);
    expect(closedSizes[0][1]).toBeLessThan(openSizes[0][1]);
    await cards.nth(1).locator("summary").press("Enter");
    await expect(page.locator("#selection-name")).toHaveText(selected!);
    await expect(zoom).toHaveValue("160%");
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    const canvasBox = (await page.locator("#runtime-map").boundingBox())!;
    await page.mouse.move(canvasBox.x + 24, canvasBox.y + canvasBox.height - 24);
    await page.mouse.wheel(0, -50);
    await expect(zoom).not.toHaveValue("160%");
    await zoom.fill("160%");
    await zoom.press("Enter");
    await toggle.press("Escape");
    await expect(toggle).toHaveAccessibleName("Open fullscreen map");
    await expect(toggle).toBeFocused();
    await expect(page.locator("main > .inspector #details")).toHaveJSProperty("open", true);
    await expect(page.locator("main > .inspector #ranking-panel")).toHaveJSProperty("open", false);
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Exit fullscreen map");
    await toggle.click();
    await expect(toggle).toHaveAccessibleName("Open fullscreen map");
    await page.getByRole("button", { name: "Resume" }).click();
    await page.locator("#ranking-panel summary").press("Enter");
    await update(page, 1, { sessionId: "next", nodes: modules, relationships: [], methodPeaks: [] });
    await expect(ranking.locator("button")).toHaveCount(0);
    await page.evaluate(() => {
      document.querySelector<HTMLElement>(".map-area")!.requestFullscreen = () => Promise.reject(new Error("Unavailable"));
    });
    await toggle.click();
    await expect(page.locator("#fullscreen-status")).toHaveText("Fullscreen is unavailable in this browser.");
    await expect(page.locator("main > .inspector")).toBeVisible();
  });
}

const viewports = [1440, 640].flatMap(width => (["no-preference", "reduce"] as const).map(motion => [width, motion] as const));
for (const [width, reducedMotion] of viewports) {
  test(`map navigation, activity and workspace at ${width}px with ${reducedMotion} motion`, async ({ page, host }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await installStream(page);
    await page.goto(host.url);
    const canvas = page.locator("#runtime-map");
    const ranking = page.locator("#ranking-panel summary");
    const groups = page.locator("#groups-panel summary");
    const inspector = page.locator("#details");
    expect(await page.evaluate(() => {
      const workspace = document.querySelector(".workspace")!.getBoundingClientRect();
      const inspection = document.querySelector(".inspector")!.getBoundingClientRect();
      return workspace.bottom < inspection.top && workspace.x === inspection.x &&
        workspace.width === inspection.width && document.documentElement.scrollWidth <= innerWidth;
    })).toBe(true);
    await update(page, 1);
    await expect(page.locator("#source-status")).toContainText("Map fixture");
    await expect.poll(async () => (await draw(page)).points.length).toBe(3);
    const overview = (await draw(page)).points;
    const distance = (a: { x: number; y: number }, b: typeof a) => Math.hypot(a.x - b.x, a.y - b.y);
    expect(distance(overview[0], overview[2])).toBeLessThan(distance(overview[0], overview[1]));
    const initialBounds = await canvas.boundingBox();

    await page.locator('#groups button[data-node="alpha"]').press("Enter");
    await page.locator('#groups button[data-node="beta"]').press("Enter");
    await page.getByLabel("Ranking view").selectOption("methods");
    await expect.poll(async () => (await draw(page)).points.length).toBe(nodes.length);
    const expanded = (await draw(page)).points;
    const first = expanded[3];
    const other = expanded[14];
    const dx = other.x - first.x, dy = other.y - first.y;
    const length = Math.hypot(dx, dy);
    const [forward, backward] = (await draw(page)).curves.slice(-3);
    for (const [from, curve, direction] of [[first, forward, 1], [other, backward, -1]] as const) {
      const x = curve[0] - from.x, y = curve[1] - from.y;
      expect((x * dx + y * dy) * direction / length ** 2).toBeCloseTo(1 / 3);
      expect((dx * y - dy * x) * direction / length).toBeCloseTo(Math.min(length * .16, 22));
    }
    await canvas.scrollIntoViewIfNeeded();
    const rect = (await canvas.boundingBox())!;
    await page.mouse.move(rect.x + first.x + 2.6, rect.y + first.y - 29.6);
    await expect.poll(async () => (await draw(page)).hovered).toBe(true);
    await expect.poll(async () => (await draw(page)).neighborhood).toBe(true);
    await page.mouse.click(rect.x + first.x + 2.6, rect.y + first.y - 29.6);
    await expect.poll(async () => (await draw(page)).selectedBranch).toBe(true);
    await expect(inspector).toHaveJSProperty("open", false);
    if (process.env.CODEORGANISM_MAP_CAPTURES && reducedMotion === "no-preference") {
      await canvas.screenshot({ path: resolve(process.env.CODEORGANISM_MAP_CAPTURES, `neighborhood-${width}.png`) });
    }
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => distance((await draw(page)).points[0], expanded[0])).toBeGreaterThan(2);
    const zoomed = (await draw(page)).points;
    const zoom = page.getByLabel("Zoom percentage");
    await expect(zoom).toHaveValue("115.03%");
    expect(distance(zoomed[3], { x: first.x + 2.6, y: first.y - 29.6 }) /
      distance(first, { x: first.x + 2.6, y: first.y - 29.6 })).toBeCloseTo(Math.exp(.14), 2);
    await page.mouse.down();
    await page.mouse.move(rect.x + first.x + 40, rect.y + first.y);
    await expect.poll(async () => (await draw(page)).hovered).toBe(false);
    await page.mouse.up();
    await page.getByRole("button", { name: "Reset view" }).click();
    await expect.poll(async () => (await draw(page)).points).toEqual(expanded);
    await canvas.scrollIntoViewIfNeeded();
    const resetBounds = (await canvas.boundingBox())!;
    await page.mouse.click(resetBounds.x + first.x, resetBounds.y + first.y);
    await expect(inspector).toHaveJSProperty("open", false);
    await expect(page.locator("#selection-name")).toHaveText("Orders / HandleOrder0");
    const loopTarget = page.locator('#cpu-ranking button[data-node="work-0"]');
    async function selectLoopAtCenter() {
      await canvas.scrollIntoViewIfNeeded();
      const box = (await canvas.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2 + 2.6, box.y + box.height / 2 - 29.6);
      await expect.poll(async () => (await draw(page)).selectedBranch).toBe(true);
    }
    await loopTarget.click();
    await zoom.fill("1%");
    await zoom.press("Enter");
    await expect(zoom).toHaveValue("7.78%");
    await selectLoopAtCenter();
    await loopTarget.click();
    await zoom.fill("5000");
    await zoom.press("Tab");
    await expect(zoom).toHaveValue("2474.87%");
    await selectLoopAtCenter();
    await zoom.fill("");
    await zoom.press("Enter");
    await expect(zoom).toHaveValue("2474.87%");
    await zoom.fill("Invalid");
    await zoom.press("Enter");
    await expect(zoom).toHaveValue("2474.87%");
    await zoom.fill("80,5%");
    await zoom.press("Enter");
    await expect(zoom).toHaveValue("80.5%");
    await canvas.press("+");
    await expect(zoom).toHaveValue("100.63%");
    await page.getByRole("button", { name: "Zoom out" }).click();
    await expect(zoom).toHaveValue("80.5%");
    await page.getByRole("button", { name: "Reset view" }).click();
    await expect(zoom).toHaveValue("100%");
    await expect.poll(async () => (await draw(page)).points).toEqual(expanded);

    await ranking.press("Enter");
    await groups.press("Enter");
    await update(page, 2, { source: { label: "Unusually long process name ".repeat(12), target: "PID 42" },
      loss: [{ kind: "source-events" }], gaps: 123 });
    await expect(page.locator("#ranking-panel")).toHaveJSProperty("open", false);
    await expect(page.locator("#groups-panel")).toHaveJSProperty("open", false);
    await expect(page.locator("#coverage")).toBeHidden();
    await expect.poll(() => canvas.evaluate(element => {
      const box = element.getBoundingClientRect();
      return { x: box.x + scrollX, y: box.y + scrollY, width: box.width, height: box.height };
    })).toEqual(initialBounds);
    expect((await draw(page)).points).toEqual(expanded);
    await ranking.press("Enter");
    await groups.press("Enter");
    await expect(page.locator("#coverage")).toBeVisible();
    await expect(page.locator("#coverage")).toContainText("123 interval gaps");
    const rank = page.locator("#cpu-ranking button").first();
    const focused = await rank.getAttribute("data-node");
    await rank.focus();
    const list = page.locator("#cpu-ranking");
    await expect(list.locator("button")).toHaveCount(methods.length);
    const scrollTop = await list.evaluate(element => {
      element.scrollTop = 30;
      return element.scrollTop;
    });
    await update(page, 3);
    await expect(rank).not.toHaveAttribute("data-node", focused!);
    await expect(page.locator(`#cpu-ranking button[data-node="${focused}"]`)).toBeFocused();
    expect(await list.evaluate(element => element.scrollTop)).toBe(scrollTop);
    await expect.poll(async () => (await draw(page)).active).toBeGreaterThan(.04);
    if (reducedMotion === "no-preference") {
      await expect.poll(async () => (await draw(page)).active, { timeout: 3_000 }).toBeLessThan(.04);
      await update(page, 4);
      await expect.poll(async () => (await draw(page)).active).toBeGreaterThan(.04);
    }
    await page.getByRole("button", { name: "Combined" }).click();
    await page.getByLabel("Rank by").selectOption("calls");
    await ranking.press("Enter");
    await page.getByRole("button", { name: "CPU", exact: true }).click();
    await page.getByRole("button", { name: "Combined" }).click();
    await expect(page.locator("#ranking-panel")).toHaveJSProperty("open", false);
    await ranking.press("Enter");
    await expect(page.getByLabel("Rank by")).toHaveValue("calls");
    await page.locator("#cpu-ranking button").first().click();
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const frozen = await draw(page);
    await update(page, 5);
    await page.waitForTimeout(250);
    expect((await draw(page)).active).toBe(frozen.active);

    if (process.env.CODEORGANISM_MAP_CAPTURES) {
      await page.evaluate(() => {
        document.querySelector("#groups")!.scrollTop = 0;
        scrollTo(0, 0);
      });
      await page.screenshot({
        path: resolve(process.env.CODEORGANISM_MAP_CAPTURES, `expanded-${width}-${reducedMotion}.png`), fullPage: true
      });
    }
    await page.getByRole("button", { name: "Reset view" }).click();
    await expect.poll(async () => (await draw(page)).points).toEqual(expanded);
    await canvas.scrollIntoViewIfNeeded();
    const pausedBounds = (await canvas.boundingBox())!;
    await page.mouse.move(pausedBounds.x + first.x + 2.6, pausedBounds.y + first.y - 29.6);
    await expect.poll(async () => (await draw(page)).hovered).toBe(true);
    await page.mouse.wheel(0, -100);
    await expect.poll(async () => distance((await draw(page)).points[0], expanded[0])).toBeGreaterThan(2);
    const pausedOverview = (await draw(page)).points.slice(0, 3);
    await page.getByRole("button", { name: "Collapse all" }).press("Enter");
    await expect(page.getByRole("button", { name: "Collapse all" })).toBeDisabled();
    await expect(canvas).toBeFocused();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await expect(page.locator("#selection-name")).toHaveText("Catalog");
    await expect.poll(async () => (await draw(page)).points).toEqual(pausedOverview);
  });

  test(`pending attach locks only the workspace at ${width}px with ${reducedMotion} motion`, async ({ page, host }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await installStream(page);
    let control: { state: string; pid?: number; reason?: string } = { state: "idle" };
    let outcome: "success" | "reject" | "restricted" | "exited" | "loss" = "success";
    await page.route("**/api/view/v1/control", route => route.fulfill({ json: { csrf: "test", status: control } }));
    await page.route("**/api/view/v1/attach", async route => {
      const { pid } = route.request().postDataJSON();
      await new Promise(done => setTimeout(done, 220));
      if (outcome === "reject") return route.fulfill({ status: 409, json: { message: "The source is busy." } });
      control = outcome === "restricted" ? { state: "restricted", pid, reason: "Elevation was denied." }
        : outcome === "exited" ? { state: "exited", pid, reason: "The process is no longer running." }
        : { state: "connecting", pid };
      return route.fulfill({ status: 202, json: {} });
    });
    await page.goto(host.url);
    await update(page, 1, { state: "ended" });
    const pid = page.getByLabel("Or enter PID");
    const attach = page.getByRole("button", { name: "Attach", exact: true });
    const overlay = page.locator("#attach-overlay");
    const workspace = page.locator("#map-content");
    const detach = page.getByRole("button", { name: "Detach" });
    await pid.fill("42");
    await attach.click();
    await expect(overlay).toBeVisible();
    await expect(workspace).toHaveJSProperty("inert", true);
    await expect(page.locator(".inspector")).toHaveJSProperty("inert", true);
    await expect(page.locator("#attach-progress")).toBeFocused();
    await update(page, 2); // Previous session, including a reused PID.
    await expect(detach).toBeEnabled();
    await expect(workspace).toHaveJSProperty("inert", true);
    await update(page, 1, { sessionId: "other", source: { label: "Other PID", target: "PID 43" } });
    await expect(workspace).toHaveJSProperty("inert", true);
    await update(page, 1, { sessionId: "requested", state: "connecting" });
    await expect(workspace).toHaveJSProperty("inert", true);
    await update(page, 2, { sessionId: "requested", source: { label: "Requested PID", target: "PID 42" } });
    await expect(overlay).toBeHidden();
    await expect(workspace).toHaveJSProperty("inert", false);
    await expect(detach).toBeFocused();
    await expect(page.locator("#source-status")).toContainText("Requested PID");

    control = { state: "idle" };
    await update(page, 3, { sessionId: "requested", state: "ended" });
    await pid.fill("43");
    await attach.click();
    await expect(workspace).toHaveJSProperty("inert", true);
    await expect(detach).toBeEnabled();
    await update(page, 1, { sessionId: "different", source: { label: "Different PID", target: "PID 43" } });
    await expect(overlay).toBeHidden();
    await expect(page.locator("#source-status")).toContainText("Different PID");

    for (const [failure, message] of [
      ["reject", "The source is busy."], ["restricted", "Elevation was denied."],
      ["exited", "The process is no longer running."], ["loss", ""]
    ] as const) {
      outcome = failure;
      control = { state: "idle" };
      await update(page, 2, { sessionId: "different", state: "ended" });
      await pid.fill("45");
      await attach.click();
      await expect(workspace).toHaveJSProperty("inert", true);
      if (failure === "loss") {
        await expect(detach).toBeEnabled();
        await page.evaluate(() => (window as any).dropStream());
      } else {
        await expect(page.locator("#control-message")).toHaveText(message);
      }
      await expect(overlay).toBeHidden();
      await expect(workspace).toHaveJSProperty("inert", false);
    }
  });
}

test("a tiny increase from zero lights the branch in every motion mode", async ({ page, host }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installStream(page);
  await page.goto(host.url);
  const reading = (version: number, value: number) => update(page, version, {
    measurements: [{ nodeId: "alpha", metric: "cpu", value, quality: "estimated", complete: true }]
  });
  await reading(1, 0);
  await expect(page.locator("#cpu-ranking")).toContainText("0 ms/s");
  await reading(2, .0001);
  await expect.poll(async () => (await draw(page)).active).toBeGreaterThan(.15);
  await expect.poll(async () => (await draw(page)).active).toBeLessThan(.04);

  await page.locator("#open-settings").click();
  await page.locator("#graphics-quality").selectOption("low");
  await page.locator("#close-settings").click();
  await reading(3, 0);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await reading(4, .0001);
  await expect.poll(async () => (await draw(page)).active).toBeGreaterThan(.3);
  const highlight = (await draw(page)).active;
  await page.waitForTimeout(300);
  expect((await draw(page)).active).toBe(highlight);
  await expect.poll(async () => (await draw(page)).active).toBeLessThan(.04);
});

test("reduced motion paints the update and stops drawing once it has settled", async ({ page, host }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installStream(page);
  await page.goto(host.url);
  await update(page, 1, { measurements: [
    { nodeId: "alpha", metric: "cpu", value: 1, quality: "estimated", complete: true }
  ] });
  await expect.poll(async () => (await draw(page)).active).toBeGreaterThan(0);
  const frames = () => page.evaluate(() => (window as any).mapFrames as number);
  const activeFrames = await frames();
  await page.waitForTimeout(250);
  expect(await frames()).toBe(activeFrames);
  await expect.poll(async () => (await draw(page)).active).toBe(0);
  const settledFrames = await frames();
  await page.waitForTimeout(250);
  expect(await frames()).toBe(settledFrames);
});

test("focus follows directed links, supports pinning and restores the full map", async ({ page, host }) => {
  await page.setViewportSize({ width: 640, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installStream(page);
  await page.goto(host.url);
  const extra = Array.from({ length: 233 }, (_, i) => ({
    id: `background-${i}`, kind: "method", label: `Background${i}`, parentId: "isolated"
  }));
  const noise = extra.flatMap(({ id }, i) => [1, 2, 3].map(offset => ({
    sourceId: id, targetId: extra[(i + offset) % extra.length].id, evidence: "stack-adjacency"
  })));
  await update(page, 1, { nodes: [...nodes, ...extra], relationships: [
    { sourceId: "work-0", targetId: "work-11", evidence: "stack-adjacency" },
    { sourceId: "work-0", targetId: "work-11", evidence: "instrumented-call" },
    { sourceId: "work-11", targetId: "work-12", evidence: "instrumented-call" },
    { sourceId: "work-12", targetId: "work-0", evidence: "stack-adjacency" },
    ...noise
  ] });
  await page.getByLabel("Ranking view").selectOption("methods");
  const rank = page.locator("#cpu-ranking");
  await rank.getByRole("button", { name: /^HandleOrder0/ }).press("Enter");
  const zoom = page.getByLabel("Zoom percentage");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const previousZoom = await zoom.inputValue();
  await page.getByRole("button", { name: "Focus", exact: true }).press("Enter");
  const trail = page.getByRole("navigation", { name: "Focus history" });
  await expect(trail.getByRole("button")).toHaveText("HandleOrder0");
  await page.getByLabel("Direction", { exact: true }).selectOption("outgoing");
  await expect(page.locator("#focus-evidence")).toHaveText("Observed stack links: 1 · Instrumented links: 1");
  await page.getByLabel("Depth", { exact: true }).selectOption("3");
  await expect(page.locator("#focus-evidence")).toHaveText("Observed stack links: 2 · Instrumented links: 2");
  await expect.poll(async () => (await draw(page)).points.length).toBeLessThanOrEqual(3);

  const pin = page.getByRole("button", { name: "Pin focus" });
  await pin.press("Enter");
  await rank.getByRole("button", { name: /^HandleOrder1(?:\s|$)/ }).press("Enter");
  await expect(trail.getByRole("button")).toHaveText("HandleOrder0");
  await pin.press("Enter");
  await rank.getByRole("button", { name: /^HandleOrder1(?:\s|$)/ }).press("Enter");
  await expect(trail.getByRole("button")).toHaveText(["HandleOrder0", "HandleOrder1"]);
  await expect(page.locator("#focus-evidence")).toHaveText("No relationships in this direction.");
  await trail.getByRole("button", { name: "HandleOrder0" }).press("Enter");
  await expect(trail.getByRole("button")).toHaveText("HandleOrder0");
  await page.getByRole("button", { name: "Full map", exact: true }).press("Escape");
  await expect(trail).toBeHidden();
  await expect(zoom).toHaveValue(previousZoom);
  await expect(page.getByRole("button", { name: "Focus", exact: true })).toBeFocused();
});

test("code filters apply to ranking and links, and Inspector keeps a hidden selection", async ({ page, host }) => {
  await page.setViewportSize({ width: 640, height: 900 });
  await installStream(page);
  await page.goto(host.url);
  const signature = "(System.Collections.Generic.Dictionary<System.String,System.String>)".repeat(4);
  const topology = [
    { ...modules[0] },
    { ...modules[1] },
    { ...modules[2], library: "third-party" },
    { ...methods[0], typeName: "Shop.Orders.Service", signature },
    { ...methods[1] },
    { ...methods[11], typeName: "Catalog.Client" }
  ];
  await update(page, 1, {
    nodes: topology,
    relationships: [
      { sourceId: "work-0", targetId: "work-11", evidence: "stack-adjacency" },
      { sourceId: "work-0", targetId: "work-11", evidence: "instrumented-call" }
    ],
    measurements: [
      { nodeId: "work-0", metric: "cpu", value: 52, complete: true, quality: "estimated" },
      { nodeId: "work-11", metric: "cpu", value: 100, complete: true, quality: "estimated" }
    ]
  });
  await page.getByLabel("Ranking view").selectOption("methods");
  const ranking = page.locator("#cpu-ranking");
  await ranking.getByRole("button", { name: /^HandleOrder0/ }).click();
  await page.locator("#details summary").click();
  await expect(page.locator("#selection-metadata")).toContainText("Shop.Orders.Service.HandleOrder0");
  await expect(page.locator("#selection-metadata")).toContainText(signature);
  const callee = page.getByRole("list", { name: "Callees" }).getByRole("button");
  await expect(callee).toContainText("Observed stack adjacency");
  await expect(callee).toContainText("Instrumented caller-to-callee link");
  await callee.press("Enter");
  await expect(page.locator("#selection-name")).toHaveText("Catalog / HandleOrder11");
  await expect(ranking.getByRole("button", { name: /^HandleOrder11/ })).toHaveAttribute("aria-current", "true");
  const caller = page.getByRole("list", { name: "Callers" }).getByRole("button");
  await expect(caller).toContainText("Shop.Orders.Service.HandleOrder0");
  await caller.click();

  await page.getByRole("button", { name: "Code filters" }).click();
  await page.getByLabel("Code", { exact: true }).selectOption("dependencies");
  await expect(page.locator("#selection-filtered")).toBeVisible();
  await expect(page.locator("#selection-name")).toHaveText("Orders / HandleOrder0");
  await expect(ranking.getByRole("button")).toHaveCount(1);
  await expect(ranking).toContainText("HandleOrder11");
  await expect(callee).toHaveCount(0);
  await expect(page.locator("#filter-status")).toContainText("Missing filter data");
  await page.getByLabel("My assemblies (comma-separated)").fill("Orders");
  await page.getByLabel("Code", { exact: true }).selectOption("application");
  await page.getByLabel("Namespace or type prefix").fill("Shop.Orders");
  await page.getByLabel("Active only").check();
  await page.getByLabel("Minimum rate").fill("50");
  await expect(ranking.getByRole("button")).toHaveCount(1);
  await expect(ranking).toContainText("HandleOrder0");
  await expect(page.locator("#selection-filtered")).toBeHidden();
  await page.getByLabel("Minimum rate").fill("53");
  await expect(ranking.getByRole("button")).toHaveCount(0);
  await expect(page.locator("#selection-filtered")).toBeVisible();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await page.getByLabel("Assembly", { exact: true }).selectOption("Catalog");
  await expect(ranking.getByRole("button")).toHaveCount(1);
  await expect(ranking).toContainText("HandleOrder11");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
});

test("method history seeks unequal windows and preserves missing readings and measured zeros", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  const send = (version: number, startMs: number, endMs: number, value: number | null) => update(page, version, {
    startMs, endMs, measurements: [
      ...(value == null ? [] : [{ nodeId: "work-0", metric: "cpu", value, complete: true, quality: "estimated" }]),
      { nodeId: "work-1", metric: "cpu", value: 50, complete: true, quality: "estimated" }
    ]
  });
  await send(1, 0, 500, 0);
  await send(2, 500, 1_700, null);
  await send(3, 2_000, 4_000, 120);
  await page.getByLabel("Ranking view").selectOption("current-methods");
  const ranking = page.locator("#cpu-ranking");
  await ranking.getByRole("button", { name: /^HandleOrder0/ }).click();
  await page.locator("#details summary").click();
  const cursor = page.getByLabel("History window");
  const reading = page.locator("#method-history-reading");
  await expect(reading).toHaveText("CPU · 2,000–4,000 ms · 60 ms/s · estimated · Gap before window");
  await expect(cursor).toBeVisible();
  await expect(cursor).toBeEnabled();
  await cursor.focus();
  await expect(cursor).toBeFocused();
  await cursor.press("ArrowLeft");
  await expect(reading).toHaveText("CPU · 500–1,700 ms · Unavailable");
  await expect(page.getByLabel("Recent windows")).toHaveValue("500");
  await cursor.press("Home");
  await expect(reading).toHaveText("CPU · 0–500 ms · 0 ms/s · estimated");
  await expect(page.getByLabel("Recent windows")).toHaveValue("0");
  await ranking.getByRole("button", { name: /^HandleOrder1(?:\s|$)/ }).click();
  await expect(reading).toHaveText("CPU · 0–500 ms · 100 ms/s · estimated");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(reading).toHaveText("CPU · 2,000–4,000 ms · 25 ms/s · estimated · Gap before window");
});

test("timeline weights unequal windows, marks gaps and rejects overlaps", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  const send = (version: number, startMs: number, endMs: number, value: number) => update(page, version, {
    startMs, endMs,
    measurements: [
      { nodeId: "work-0", metric: "cpu", value, complete: true, quality: "estimated" },
      ...(version === 1 ? [{ nodeId: "work-1", metric: "cpu", value: 200, complete: true, quality: "estimated" }] : [])
    ]
  });
  await send(1, 0, 500, 100);
  await send(2, 500, 2_000, 50);
  await send(3, 3_000, 4_000, 150);
  await page.getByLabel("Ranking view").selectOption("current-methods");
  await page.getByRole("button", { name: "Timeline" }).click();
  const rangeStart = page.getByLabel("From window");
  const rangeEnd = page.getByLabel("Through window");
  const show = page.getByRole("button", { name: "Show range" });
  const rank = page.locator("#cpu-ranking");
  const summary = page.locator("#timeline-status");
  await rangeStart.selectOption("0/500");
  await rangeEnd.selectOption("500/2000");
  await show.click();
  await expect(rank.getByRole("button", { name: /^HandleOrder0/ })).toContainText("75 ms/s");
  await expect(rank.getByRole("button", { name: /^HandleOrder1(?:\s|$)/ })).toContainText("Unavailable");
  await expect(summary).toContainText("2,000 / 2,000 ms");
  await rangeEnd.selectOption("3000/4000");
  await show.click();
  await expect(rank.getByRole("button", { name: /^HandleOrder0/ })).toContainText("100 ms/s (partial)");
  await expect(summary).toContainText("3,000 / 4,000 ms");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save snapshot" }).click();
  const exported = JSON.parse(await readFile((await (await download).path())!, "utf8")).snapshot;
  expect(exported.range).toEqual({ coveredMs: 3_000, windowCount: 3 });
  expect(exported.loss).toContainEqual({ kind: "source-gap" });
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const comparison = page.getByRole("dialog", { name: "Compare windows" });
  const load = (snapshot: object) => comparison.getByLabel("Load current snapshot").setInputFiles({
    name: "range.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ formatVersion: 1, snapshot }))
  });
  await load(exported);
  await expect(comparison.getByLabel("Current window", { exact: true })).toHaveValue("@file");
  await expect(comparison).toContainText("Partial readings 1");
  await load({ ...exported, range: { coveredMs: 1, windowCount: 3 } });
  await expect(comparison).toContainText("Invalid comparison file.");
  await comparison.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(rank.getByRole("button", { name: /^HandleOrder0/ })).toContainText("150 ms/s");
  await send(4, 3_500, 4_500, 100);
  await rangeEnd.selectOption("3500/4500");
  await show.click();
  await expect(summary).toHaveText("The range contains overlapping windows.");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

test("timeline evicts old windows and keeps the paused selection", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  for (let version = 1; version <= 60; version++) await update(page, version);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByLabel("Recent windows").selectOption("0");
  await update(page, 61);
  await update(page, 62);
  await page.getByRole("button", { name: "Timeline" }).click();
  const options = page.getByLabel("From window").locator("option");
  await expect(options).toHaveCount(60);
  await expect(options.first()).toHaveAttribute("value", "2000/3000");
  await expect(page.getByLabel("Recent windows")).toHaveValue("0");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.locator("#timeline-status")).toContainText("61,000–62,000 ms");
});

test("a full range of 4096 resolved stack frames exports without the unused sentinel", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  const frames = Array.from({ length: 4096 }, (_, i) => ({
    id: `frame-${i}`, kind: "method", label: `Call${i}`, parentId: "alpha"
  }));
  for (const version of [1, 2]) {
    const frameIds = [null, ...frames.slice((version - 1) * 2048, version * 2048).map(frame => frame.id)];
    const stacks = Array.from({ length: 16 }, (_, path) => ({
      frames: Array.from({ length: 128 }, (_, i) => path * 128 + i + 1), samples: 1
    }));
    await update(page, version, { nodes: [...nodes, ...frames],
      stackProfile: { frameIds, stacks, droppedSamples: 0, incomplete: false } });
  }
  await page.getByRole("button", { name: "Timeline" }).click();
  await page.getByLabel("From window").selectOption("0/1000");
  await page.getByLabel("Through window").selectOption("1000/2000");
  await page.getByRole("button", { name: "Show range" }).click();
  await page.getByRole("button", { name: "Stacks", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export speedscope" }).click();
  const buffer = await readFile(await (await download).path());
  const profile = JSON.parse(buffer.toString());
  expect(profile.shared.frames).toHaveLength(4096);
  expect(profile.shared.frames[profile.profiles[0].samples.at(-1).at(-1)].name).toBe("Call4095");
  await page.keyboard.press("Escape");
  await page.locator("#open-recording").click();
  await page.getByLabel("Open recording").setInputFiles({ name: "range.json", mimeType: "application/json", buffer });
  await expect(page.locator("#source-status")).toHaveText("Replay");
});

test("sampled stacks show self and inclusive counts and open frames in Inspector", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  await update(page, 1, {
    stackProfile: { frameIds: [null, "work-0", "work-11", "work-2"], droppedSamples: 1, incomplete: true,
      stacks: [{ frames: [1, 1, 2], samples: 6 }, { frames: [1], samples: 2 }, { frames: [3, 0], samples: 2 }] }
  });
  await page.getByLabel("Ranking view").selectOption("current-methods");
  await page.locator("#cpu-ranking").getByRole("button", { name: /^HandleOrder0/ }).click();
  await page.locator("#details summary").click();
  await expect(page.locator("#selection-values")).toContainText("Self CPU samples2 / 10 · 20%");
  await expect(page.locator("#selection-values")).toContainText("Inclusive CPU samples8 / 10 · 80%");
  await expect(page.getByRole("list", { name: "Callees" })).toContainText("6 sampled stacks");
  await page.getByRole("button", { name: "Stacks", exact: true }).click();
  const explorer = page.getByRole("dialog", { name: "Sampled stacks" });
  await expect(explorer).toContainText("2 unresolved leaves");
  await expect(explorer).toContainText("1 dropped stack samples");
  const exportFile = page.waitForEvent("download");
  await explorer.getByRole("button", { name: "Export speedscope" }).click();
  const speedscope = await readFile((await (await exportFile).path())!);
  const parsed = JSON.parse(speedscope.toString());
  expect(parsed.profiles[0]).toMatchObject({ type: "sampled", unit: "none", weights: [6, 2, 2], endValue: 10 });
  await expect(explorer.getByRole("list", { name: "Hot paths" })).toContainText("HandleOrder0 → HandleOrder0 → HandleOrder11");
  const root = explorer.locator(".flame-row").first().getByRole("button", { name: "HandleOrder0 · 8 sampled stacks" });
  await expect(root).toHaveCSS("width", /^\d+(?:\.\d+)?px$/);
  expect(await root.evaluate(node => node.style.width)).toBe("80%");
  await explorer.getByLabel("Find frame").fill("HandleOrder11");
  const frame = explorer.getByRole("button", { name: "HandleOrder11 · 6 sampled stacks" });
  await expect(frame).toHaveAttribute("data-match", "true");
  await frame.press("Enter");
  expect(await frame.evaluate(node => node.style.width)).toBe("100%");
  await explorer.getByRole("button", { name: "Inspect frame" }).click();
  await expect(explorer).toBeHidden();
  await expect(page.locator("#selection-name")).toHaveText("Catalog / HandleOrder11");
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  await page.getByLabel("Open recording").setInputFiles({
    name: "fixture.speedscope.json", mimeType: "application/json", buffer: speedscope
  });
  await expect(page.locator("#source-status")).toHaveText("Replay");
  await page.getByRole("button", { name: "Stacks", exact: true }).click();
  await expect(explorer).toContainText("10 retained stack samples");
  const savePng = page.waitForEvent("download");
  await explorer.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Save map PNG" }).click();
  const bitmap = await readFile((await (await savePng).path())!);
  expect(bitmap.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await page.locator("#groups").getByRole("button", { name: /speedscope/ }).click();
  const saveSvg = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save map SVG" }).click();
  const vector = await readFile((await (await saveSvg).path())!, "utf8");
  expect(vector).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(vector).toContain("<path");
  expect(vector).toContain("Line: observed stack link");
});

test("timeline exposes process counters without attributing them to methods", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  await update(page, 1, { runtime: { incomplete: true, readings: [
    { counter: "exceptions", timestampMs: 850, value: 7, intervalMs: 760 },
    { counter: "gc-pause-ms", timestampMs: 850, value: 1.5, intervalMs: 760 },
    { counter: "monitor-contentions", timestampMs: 850, value: 4, intervalMs: 760 },
    { counter: "thread-pool-completed-items", timestampMs: 850, value: 12, intervalMs: 760 }
  ], events: [
    { kind: "gc-started", timestampMs: 860 },
    { kind: "gc-finished", timestampMs: 861 },
    { kind: "gc-pause", timestampMs: 862, durationMs: 1.25 },
    { kind: "monitor-wait", timestampMs: 900, durationMs: 42 }
  ] }, allocationProfile: {
    incomplete: true, types: [{ typeName: "Shop.Order", bytes: 1024 }],
    unresolvedBytes: 256, otherBytes: 0
  } });
  await page.getByRole("button", { name: "Timeline" }).click();
  await expect(page.locator("#runtime-counter-source")).toContainText("Measurement loss in this interval.");
  await expect(page.locator("#timeline-status")).toContainText("Poll included GC activity or exceptions.");
  await expect(page.locator("#runtime-counter-values")).toContainText("Exceptions raised7 · 850 ms · Interval 760 ms");
  await expect(page.locator("#runtime-counter-values")).toContainText("GC pause time1.5 ms · 850 ms · Interval 760 ms");
  await expect(page.locator("#runtime-counter-values")).toContainText("Managed heap estimateUnavailable");
  await expect(page.locator("#runtime-counter-values")).toContainText(/Monitor lock contentions4.*Interval 760 ms/);
  await expect(page.locator("#runtime-counter-values")).toContainText(/ThreadPool work items completed12.*Interval 760 ms/);
  await expect(page.locator("#timeline-status")).toContainText("Markers show .NET runtime events.");
  await expect(page.locator("#runtime-event-values")).toContainText(/Monitor lock wait.*900 ms.*Duration 42 ms/);
  await expect(page.locator("#allocation-type-source")).toContainText("Measurement loss in this interval.");
  await expect(page.locator("#allocation-type-values")).toContainText("Shop.Order1 KiB/s");
  await expect(page.locator("#allocation-type-values")).toContainText("Unresolved types256 B/s");
});

test("recording stops if the source changes before the first window", async ({ page, host }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
  });
  await installStream(page);
  await page.goto(host.url);
  await update(page, 1);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Recording" });
  await dialog.getByLabel("Redact method, assembly and process names").uncheck();
  await dialog.getByRole("button", { name: "Start recording" }).click();
  await expect(dialog).toContainText("Recording in progress.");
  await update(page, 1, { sessionId: "unrelated", source: { label: "Different process" } });
  await expect(dialog).toContainText("No windows were recorded.");
  await expect(dialog.getByRole("button", { name: "Start recording" })).toBeEnabled();
});

test("recording aborts an outstanding save when its source closes", async ({ page, host }) => {
  await page.addInitScript(() => {
    const picker = window as any;
    picker.fileOperations = [];
    picker.showSaveFilePicker = async () => ({
      createWritable: () => new Promise(resolve => {
        picker.fileReady = () => resolve({
          write: async () => picker.fileOperations.push("write"),
          abort: async () => picker.fileOperations.push("abort"),
          close: async () => picker.fileOperations.push("close")
        });
      })
    });
  });
  await installStream(page);
  await page.goto(host.url);
  await update(page, 1);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Recording" });
  await dialog.getByRole("button", { name: "Start recording" }).click();
  await update(page, 2, { state: "ended" });
  await update(page, 1, { sessionId: "replacement" });
  await page.evaluate(() => (window as any).fileReady());
  await expect(dialog).toContainText("No windows were recorded.");
  expect(await page.evaluate(() => (window as any).fileOperations)).toEqual(["abort"]);
});

function recordingFile(window: object = {}, topology: object = {}) {
  const records = [
    { format: "codeorganism-session", version: 1, redacted: false },
    { kind: "window", topology: { nodes, relationships, ...topology }, window: {
      sessionId: "recorded", state: "live", version: 2, startMs: 0, endMs: 1000,
      source: { label: "Recorded process" }, lastUpdate: "2026-01-01T00:00:00Z",
      measurements: [], capabilities, loss: [], gaps: 0, ...window
    } },
    { kind: "end", windows: 1 }
  ];
  return { name: "fixture.cosession", mimeType: "application/octet-stream",
    buffer: Buffer.from(records.map(item => JSON.stringify(item)).join("\n")) };
}

async function rejectRecording(page: Page, input: ReturnType<typeof recordingFile>) {
  const dialog = page.getByRole("dialog", { name: "Recording" });
  const field = dialog.getByLabel("Open recording");
  await field.setInputFiles(input);
  await expect(field).toBeEnabled();
  await expect(dialog).toContainText("The recording is invalid");
}

test("recording import validates method identities and module hierarchy before opening replay", async ({ page, host }) => {
  await page.goto(host.url);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const identity = { assembly: "Orders", assemblyVersion: "1.0.0.0", culture: "", publicKeyToken: "",
    moduleVersionId: "07ca2025-a579-47f2-ba81-340db295f21d", metadataToken: 0x06000001,
    typeName: "Orders.Service", name: "HandleOrder0", signature: "()", genericArity: 0 };
  const withMethod = (extra: object) => recordingFile({}, {
    nodes: [modules[0], { ...methods[0], ...extra }], relationships: []
  });
  for (const extra of [
    { identity: {} },
    { identity: { ...identity, metadataToken: 0x06000000 } },
    { identity: { ...identity, moduleVersionId: "missing" } },
    { parentId: "work-0" },
    { parentId: null }
  ]) await rejectRecording(page, withMethod(extra));
  await page.getByLabel("Open recording").setInputFiles(withMethod({ identity }));
  await expect(page.locator("#source-status")).toHaveText("Replay");
  await page.locator("#groups").getByRole("button", { name: /Orders/ }).click();
  await page.locator("#groups").getByRole("button", { name: /HandleOrder0/ }).click();
  await expect(page.locator("#selection-metadata")).toContainText("0x06000001");
});

test("recording import bounds sampled stacks and keeps file profile units out of live data", async ({ page, host }) => {
  await page.goto(host.url);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const stackProfile = { frameIds: [null, "work-0"], stacks: [{ frames: [1], samples: 5 }],
    incomplete: false, droppedSamples: 0 };
  const deep = { frames: Array(128).fill(1), samples: 1 };
  for (const extra of [
    { origin: { format: "speedscope", unit: "seconds" } },
    { frameIds: ["work-0", null] },
    { frameIds: [null, "alpha"] },
    { frameIds: [null, "absent"] },
    { droppedSamples: -1 },
    { stacks: [{ frames: [2], samples: 1 }] },
    { stacks: [{ frames: [1], samples: 0.5 }] },
    { stacks: Array(33).fill(deep) }
  ]) await rejectRecording(page, recordingFile({ stackProfile: { ...stackProfile, ...extra } }));
  await page.getByLabel("Open recording").setInputFiles(recordingFile({ stackProfile }));
  await page.getByRole("button", { name: "Stacks", exact: true }).click();
  await expect(page.locator("#stack-coverage")).toContainText("5 retained stack samples");
});

test("recording import checks counter and event windows and allocation amounts", async ({ page, host }) => {
  await page.goto(host.url);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const counter = { counter: "exceptions", timestampMs: 0, value: 2, intervalMs: 1000 };
  const event = { kind: "monitor-wait", timestampMs: 999, durationMs: 125 };
  const runtime = { incomplete: false, readings: [counter], events: [event] };
  const allocationProfile = { incomplete: false, types: [], unresolvedBytes: 0, otherBytes: 1024 };
  for (const extra of [
    { readings: [{ ...counter, timestampMs: 1000 }] },
    { readings: [{ ...counter, intervalMs: 0 }] },
    { readings: [{ ...counter, value: -1 }] },
    { events: [{ ...event, durationMs: 0 }] },
    { events: [{ ...event, timestampMs: 1000 }] },
    { events: [{ ...event, kind: "gc-started" }] },
    { incomplete: "false" }
  ]) await rejectRecording(page, recordingFile({ runtime: { ...runtime, ...extra } }));
  await rejectRecording(page, recordingFile({ allocationProfile: { ...allocationProfile, otherBytes: -1 } }));
  await page.getByLabel("Open recording").setInputFiles(recordingFile({ runtime, allocationProfile }));
  await page.getByRole("button", { name: "Timeline" }).click();
  await expect(page.locator("#runtime-counter-values")).toContainText("Exceptions raised2 · 0 ms");
  await expect(page.locator("#runtime-event-values")).toContainText(/Monitor lock wait.*999 ms.*Duration 125 ms/);
  await expect(page.locator("#allocation-type-values")).toContainText("Other types1 KiB/s");
});

test("recording import rejects invalid coverage and keeps a measured zero distinct from unavailable", async ({ page, host }) => {
  await page.goto(host.url);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const zero = { nodeId: "work-0", metric: "calls", quality: "exact", value: 0, complete: true };
  const unavailable = { ...zero, nodeId: "work-1", quality: "unavailable", value: null, complete: false };
  for (const bad of [
    { measurements: [{ ...zero, complete: false }] },
    { measurements: [{ ...zero, value: 1.5 }] },
    { measurements: [{ ...zero, value: 2 ** 53 }] },
    { measurements: [{ ...zero, quality: "estimated" }] },
    { measurements: [{ ...zero, nodeId: "missing" }] },
    { measurements: [{ ...unavailable, complete: true }] },
    { measurements: [zero, zero] },
    { methodPeaks: [{ reading: zero, startMs: 0, endMs: 1001 }] },
    { capabilities: [capabilities[0], capabilities[0]] },
    { loss: [{ kind: "source-events", count: -1 }] },
    { gaps: -1 }
  ]) await rejectRecording(page, recordingFile(bad));
  await page.getByLabel("Open recording").setInputFiles(recordingFile({ measurements: [zero, unavailable] }));
  await page.getByRole("button", { name: "Calls", exact: true }).click();
  await page.getByLabel("Ranking view").selectOption("current-methods");
  await expect(page.locator('#cpu-ranking [data-node="work-0"]')).toContainText("0 calls/s");
  await expect(page.locator('#cpu-ranking [data-node="work-1"]')).toContainText("Unavailable");
});

test("recording import repairs incomplete module zeros saved by older hosts", async ({ page, host }) => {
  await page.goto(host.url);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const reading = { nodeId: "alpha", metric: "cpu", value: 0, quality: "estimated", complete: false };
  await page.getByLabel("Open recording").setInputFiles(recordingFile({
    measurements: [reading, { ...reading, nodeId: "work-0", complete: true }],
    moduleLatest: [{ reading, startMs: 0, endMs: 1000 }]
  }));
  await expect(page.locator("#source-status")).toHaveText("Replay");
  await expect(page.locator('#cpu-ranking [data-node="alpha"]')).toContainText("Unavailable");
  await page.getByLabel("Ranking view").selectOption("current-methods");
  await expect(page.locator('#cpu-ranking [data-node="work-0"]')).toContainText("0 ms/s");
});

test("recording import rejects mixed sessions and out-of-order versions", async ({ page, host }) => {
  await page.goto(host.url);
  await page.getByRole("button", { name: "Recording", exact: true }).click();
  const fixture = recordingFile();
  const [header, first] = fixture.buffer.toString().trim().split("\n");
  const initial = JSON.parse(first).window;
  for (const extra of [{ sessionId: "other" }, { version: initial.version }]) {
    const second = { kind: "window", window: { ...initial, startMs: 1000, endMs: 2000, version: 3, ...extra } };
    const lines = [header, first, JSON.stringify(second), JSON.stringify({ kind: "end", windows: 2 })];
    await rejectRecording(page, { ...fixture, buffer: Buffer.from(lines.join("\n")) });
  }
});

test("exit replay updates process controls when a live source ends in the background", async ({ page, host }) => {
  await installStream(page);
  await page.goto(host.url);
  await update(page, 1);
  const detach = page.getByRole("button", { name: "Detach", exact: true });
  await expect(detach).toBeEnabled();
  const open = page.getByRole("button", { name: "Recording", exact: true });
  const exit = page.getByRole("button", { name: "Exit replay" });
  await open.click();
  await page.getByLabel("Open recording").setInputFiles(recordingFile());
  await expect(exit).toBeVisible();
  await update(page, 2, { state: "ended" });
  await exit.click();
  await expect(detach).toBeDisabled();
  await open.click();
  await page.getByLabel("Open recording").setInputFiles(recordingFile());
  await expect(exit).toBeVisible();
  await update(page, 1, { sessionId: "replacement" });
  await exit.click();
  await expect(detach).toBeEnabled();
});

test("records a redacted session and replays it offline with gaps and recovery", async ({ page, host }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
  });
  await installStream(page);
  await page.context().route("**/*", route =>
    new URL(route.request().url()).origin === host.url ? route.continue() : route.abort());
  await page.goto(host.url);
  await update(page, 1);
  const open = page.getByRole("button", { name: "Recording", exact: true });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Recording" });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await expect(dialog.getByLabel("Redact method, assembly and process names")).toBeChecked();
  await dialog.getByRole("button", { name: "Start recording" }).click();
  await expect(dialog).toContainText("Recording in progress.");
  await close.click();
  await update(page, 2, { source: { label: "Private process path", target: "PID 4312" } });
  await update(page, 4);
  await open.click();
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Stop and save" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("CodeOrganism.cosession");
  const body = await readFile((await download.path())!, "utf8");
  expect(body).not.toContain("Private process path");
  expect(body).not.toContain("HandleOrder");
  expect(body).not.toContain('"work-0"');
  expect(body).not.toContain("PID 4312");
  expect(body).toContain('"windows":2');
  await page.reload();
  await open.click();
  const load = (content: string) => dialog.getByLabel("Open recording").setInputFiles({
    name: "sample.cosession", mimeType: "application/octet-stream", buffer: Buffer.from(content)
  });
  await load(body);
  await expect(page.locator("#source-status")).toHaveText("Replay");
  await expect(page.getByLabel("Recent windows").locator("option")).toHaveCount(2);
  await expect(page.getByLabel("Recent windows").locator("option").last()).toContainText("Gap before window");
  await page.getByLabel("Recent windows").selectOption("1000");
  await expect(page.getByLabel("Recent windows")).toHaveValue("1000");
  await page.getByRole("button", { name: "Exit replay" }).click();
  await open.click();
  const truncated = body.trimEnd().split("\n").slice(0, -1).join("\n") + '\n{"kind"';
  await load(truncated);
  await expect(page.locator("#source-status")).toContainText("Opened the recoverable part");
  await page.getByRole("button", { name: "Exit replay" }).click();
  await open.click();
  await load('{"format":"wrong","version":1}\n');
  await expect(dialog).toContainText("The recording is invalid");
});
