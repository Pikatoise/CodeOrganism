import { expect } from "@playwright/test";
import { setTimeout as delay } from "node:timers/promises";
import { consoleDll, lineValue, paths, test } from "./host-fixture";

for (const width of [1440, 640]) {
  test(`combined channels, ranking and partial calls at ${width}px`, async ({ page, host, request }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      const prototype = CanvasRenderingContext2D.prototype;
      const gradient = prototype.createRadialGradient;
      const marker = window as Window & { callGlowRadius?: number };
      prototype.createRadialGradient = function (...args) {
        marker.callGlowRadius = args[5] - args[2];
        return gradient.apply(this, args);
      };
    });
    await page.goto(host.url);
    const headers = { Authorization: `Bearer ${host.credential}` };
    const created = await request.post(host.url + paths.api, { headers, data: {
      requestId: "combined", version: 1, source: { id: "fixture", label: "Combined fixture" },
      capabilities: [
        { metric: "cpu", unit: "ms", method: "windows-etw-on-cpu-sampling", quality: "estimated" },
        { metric: "allocation", unit: "byte", method: "dotnet-eventpipe-allocation-ticks", quality: "estimated" },
        { metric: "calls", unit: "count", method: "dotnet-eventpipe-entry-checkpoints", quality: "exact" }
      ]
    } });
    expect(created.status()).toBe(201);
    const { sessionId, limits } = await created.json();
    const nodes = [
      { id: "module", label: "Workloads", kind: "module" },
      ...["Compute", "Allocate", "Dispatch"].map(label => ({ id: label, label, kind: "method", parentId: "module" }))
    ];
    async function publish(sequence: number, complete: boolean) {
      const response = await request.post(`${host.url}${paths.api}/${sessionId}/batches`, { headers, data: {
        sequence, startMs: (sequence - 1) * 1000, endMs: sequence * 1000,
        nodes: sequence === 1 ? nodes : [], relationships: [],
        measurements: [
          { nodeId: "Compute", metric: "cpu", value: 800, quality: "estimated", complete: true },
          { nodeId: "Allocate", metric: "allocation", value: 32 * 1024 ** 2, quality: "estimated", complete: true },
          { nodeId: "Dispatch", metric: "cpu", value: 25, quality: "estimated", complete: true },
          { nodeId: "Dispatch", metric: "allocation", value: 1024 ** 2, quality: "estimated", complete: true },
          { nodeId: "Dispatch", metric: "calls", value: complete ? 8000 : 17, quality: "exact", complete }
        ], loss: complete ? [] : [{ kind: "source-events", metric: "calls" }]
      } });
      expect(response.status()).toBe(202);
    }

    await publish(1, true);
    await page.getByRole("button", { name: "Combined", exact: true }).click();
    await page.locator("#groups").getByRole("button", { name: /Workloads/ }).click();
    await page.getByLabel("Ranking view").selectOption("methods");
    const rank = page.locator("#cpu-ranking button").first();
    await expect(rank).toContainText("Compute");
    await page.getByLabel("Rank by").selectOption("allocation");
    await expect(rank).toContainText("Allocate");
    await page.getByLabel("Rank by").selectOption("calls");
    await expect(rank).toContainText("Dispatch");
    await rank.click();
    const readings = page.locator("#selection-values");
    for (const value of ["25 ms/s", "1 MiB/s", "8,000 calls/s", "Exact", "Complete checkpoint window"])
      await expect(readings).toContainText(value);
    for (const channel of ["Pulse:", "Size:", "Glow:"])
      await expect(page.locator("#metric-legend")).toContainText(channel);
    await expect.poll(() => page.evaluate(() => (window as Window & { callGlowRadius?: number }).callGlowRadius ?? 0))
      .toBeGreaterThan(10);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await delay(limits.minIntervalMs + 25);
    await publish(2, false);
    await expect(readings).toContainText("17 covered calls");
    await expect(readings).toContainText("Partial checkpoint window");
    await expect(readings).toContainText("Covered entries only");
    await expect(rank).toContainText("8,000 calls/s");
    await expect(readings).not.toContainText("Exact");
    await page.getByRole("button", { name: "Calls", exact: true }).click();
    await expect(page.getByLabel("Rank by")).toBeHidden();
    await expect(readings).not.toContainText("MiB/s");
  });
}

test("prepared target exposes calls through the first-party connector", async ({ page, host }) => {
  const prepared = process.env.CODEORGANISM_TEST_CALL_TARGET;
  test.skip(process.platform !== "win32" || process.env.CODEORGANISM_TEST_ETW !== "1" || !prepared,
    "Set CODEORGANISM_TEST_ETW=1 and CODEORGANISM_TEST_CALL_TARGET from an elevated Windows test shell.");
  const workload = host.start(prepared!, {}, ["--calls"]);
  const pid = await lineValue(workload, line => /"pid":(\d+)/.exec(line)?.[1]);
  workload.stdin!.write("1000\n");
  await lineValue(workload, line => line.includes("elapsedMs") ? line : undefined);
  await page.goto(host.url);
  await page.getByLabel("Process", { exact: true }).selectOption(pid);
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.getByRole("button", { name: "Calls", exact: true }).click({ timeout: 12_000 });
  await expect(page.locator("#cpu-ranking button").first()).toContainText("0 calls/s");
  await page.getByRole("button", { name: "Combined", exact: true }).click();
  await expect(page.getByLabel("Rank by")).toHaveValue("calls");
  await page.locator("#groups").getByRole("button", { name: /Workload.Console/ }).first().click();
  await page.getByLabel("Ranking view").selectOption("methods");
  const rank = page.locator("#cpu-ranking button").first();
  await expect(rank).toContainText("0 calls/s");
  const feed = setInterval(() => workload.stdin!.write("50000\n"), 125);
  try {
    await expect(rank).toContainText(/RecursiveEntry\s*[1-9][\d,]*(?:\.\d+)? calls\/s/, { timeout: 8_000 });
  } finally {
    clearInterval(feed);
  }
  await page.getByRole("button", { name: "Detach", exact: true }).click();
  await expect(page.locator("#source-status")).toHaveText("Detached", { timeout: 10_000 });
  expect(workload.exitCode).toBeNull();
});

test("live profiler counts an ordinary console build and detaches", async ({ page, host }) => {
  test.skip(process.env.CODEORGANISM_TEST_ETW !== "1" || !process.env.CODEORGANISM_TEST_BUNDLE,
    "Run against the packaged Windows x64 build from an elevated shell.");
  const workload = host.start(consoleDll, {}, ["--benchmark", "37", "--pipe"]);
  const pid = await lineValue(workload, line => /"pid":(\d+)/.exec(line)?.[1]);
  await page.goto(host.url);
  await page.evaluate(() => {
    const snapshots: Array<{ sequence: number; measurements: { nodeId: string; metric: string; value: number | null; complete: boolean }[] }> = [];
    Object.assign(window, { profilerSnapshots: snapshots });
    const events = new EventSource("/api/view/v1/events");
    events.addEventListener("snapshot", (event: MessageEvent) => snapshots.push(JSON.parse(event.data)));
  });
  await page.getByLabel("Process", { exact: true }).selectOption(pid);
  const option = page.getByRole("checkbox", { name: "Profile method calls" });
  await expect(option).not.toBeChecked();
  await option.check();
  await page.getByLabel("DLL file name").fill("Workload.Console.dll");
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.getByRole("button", { name: "Calls", exact: true }).click({ timeout: 15_000 });
  const run = async () => {
    const reply = lineValue(workload, line => line.includes('"blocks":37') ? line : undefined);
    workload.stdin!.write("run\n");
    await reply;
  };
  await run();
  await page.getByLabel("Ranking view").selectOption("methods");
  const alpha = page.locator("#cpu-ranking").getByRole("button", { name: /BusyAlpha/ });
  await alpha.click({ timeout: 10_000 });
  const id = await alpha.getAttribute("data-node");
  await page.locator("#details summary").click();
  const inspector = page.locator("#selection-values");
  await expect(inspector).toContainText(".NET CoreCLR ReJIT entry counters");
  await expect(inspector).toContainText("0 calls/s", { timeout: 10_000 });
  await page.evaluate(() => { (window as any).profilerSnapshots.length = 0; });
  await run();
  await expect.poll(() => page.evaluate(id => (window as any).profilerSnapshots.flatMap((snapshot: any) =>
    snapshot.measurements.filter((row: any) => row.nodeId === id && row.metric === "calls" && row.complete)
      .map((row: any) => row.value)).reduce((sum: number, value: number) => sum + value, 0), id)).toBe(37);
  await page.getByRole("button", { name: "Detach", exact: true }).click();
  await expect(page.locator("#source-status")).toHaveText("Detached", { timeout: 10_000 });
  await run();
  expect(workload.exitCode).toBeNull();

  // ReJIT with inliners can leave the CLR profiler loaded. A second opt-in must
  // either work or keep ordinary telemetry live with an actionable reason.
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await expect(page.locator("#source-status")).toContainText("Live", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Allocations", exact: true })).toBeEnabled();
  const calls = page.getByRole("button", { name: "Calls", exact: true });
  if (await calls.isDisabled()) {
    await expect(page.locator("#control-message")).toContainText("Check .NET diagnostics permissions");
    await expect(calls).toHaveAttribute("title", /whether a profiler is already active/);
  }
  await page.getByRole("button", { name: "Detach", exact: true }).click();
  await expect(page.locator("#source-status")).toHaveText("Detached", { timeout: 10_000 });
  await run();
});

test("live profiler shows Calls and Combined for ordinary ASP.NET Core", async ({ page, host }) => {
  test.skip(process.env.CODEORGANISM_TEST_ETW !== "1" || !process.env.CODEORGANISM_TEST_BUNDLE,
    "Run against the packaged Windows x64 build from an elevated shell.");
  const workload = host.start("samples/Workload.Web/bin/Release/net10.0/Workload.Web.dll");
  const url = await lineValue(workload, line => /Now listening on: (http:\/\/127\.0\.0\.1:\d+)/.exec(line)?.[1]);
  await page.goto(host.url);
  await page.getByLabel("Process", { exact: true }).selectOption(String(workload.pid));
  await page.getByRole("checkbox", { name: "Profile method calls" }).check();
  await page.getByLabel("DLL file name").fill("Workload.Web.dll");
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.getByRole("button", { name: "Calls", exact: true }).click({ timeout: 15_000 });
  await page.getByLabel("Ranking view").selectOption("methods");
  await expect(page.locator("#cpu-ranking").getByRole("button", { name: /BusyAlpha/ }))
    .toContainText(/[1-9][\d,]*(?:\.\d+)? calls\/s/, { timeout: 12_000 });
  await page.getByRole("button", { name: "Combined", exact: true }).click();
  await expect(page.locator("#metric-legend")).toContainText("Glow:");
  await page.getByRole("button", { name: "Detach", exact: true }).click();
  await expect(page.locator("#source-status")).toHaveText("Detached", { timeout: 10_000 });
  expect((await fetch(url + "/cpu-phase")).ok).toBe(true);
});

test("native profiler qualifies concurrent entries and unsupported method bodies", async ({ page, host }, testInfo) => {
  test.skip(process.env.CODEORGANISM_TEST_ETW !== "1" || !process.env.CODEORGANISM_TEST_BUNDLE,
    "Run against the packaged Windows x64 build from an elevated shell.");
  test.setTimeout(70_000);
  const workload = host.start(consoleDll, { DOTNET_TieredCompilation: "1" }, ["--profiler-validation"]);
  const pid = await lineValue(workload, line => /"pid":(\d+)/.exec(line)?.[1]);
  async function command(input: string, field: string) {
    const response = lineValue(workload, line => line.includes(`"${field}":`) ? line : undefined);
    workload.stdin!.write(input + "\n");
    return JSON.parse(await response);
  }
  const iterations = 2_000;
  const baseline: number[] = [];
  for (let i = 0; i < 5; i++) baseline.push((await command(String(iterations), "elapsedMs")).elapsedMs);

  await page.goto(host.url);
  await page.evaluate(() => {
    type ProfileWindow = {
      startMs: number; nodes: { id: string; label: string }[];
      measurements: { nodeId: string; metric: string; value: number | null; complete: boolean }[];
    };
    const windows = new Map<number, ProfileWindow>();
    Object.assign(window, { nativeProfileWindows: windows });
    const events = new EventSource("/api/view/v1/events");
    events.addEventListener("snapshot", event => {
      const snapshot = JSON.parse(event.data);
      if (snapshot.state !== "live" || snapshot.startMs == null) return;
      windows.set(snapshot.startMs, snapshot);
      if (windows.size > 64) windows.delete(windows.keys().next().value!);
    });
  });
  await page.getByLabel("Process", { exact: true }).selectOption(pid);
  await page.getByRole("checkbox", { name: "Profile method calls" }).check();
  await page.getByLabel("DLL file name").fill("Workload.Console.dll");
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await expect(page.getByRole("button", { name: "Calls", exact: true })).toBeEnabled({ timeout: 15_000 });

  const counts = () => page.evaluate(() => {
    const windows: Map<number, { nodes: { id: string; label: string }[];
      measurements: { nodeId: string; metric: string; value: number | null; complete: boolean }[] }> =
      (window as any).nativeProfileWindows;
    const counters: Record<string, { entries: number; windows: number }> = {};
    for (const { nodes, measurements } of windows.values()) {
      const labels = new Map(nodes.map(node => [node.id, node.label]));
      for (const reading of measurements) {
        if (reading.metric !== "calls" || reading.value == null || !reading.complete) continue;
        const label = labels.get(reading.nodeId);
        const method = label?.match(/(?:^|[.:])(RecursiveNative|ThrowNative|CatchNative|GenericNative|InlineNative|AsyncNative|IteratorNative)(?:[<(]|$)/)?.[1];
        if (!method) continue;
        const counter = counters[method] ??= { entries: 0, windows: 0 };
        counter.entries += reading.value;
        counter.windows++;
      }
    }
    return counters;
  });
  await command("100", "iterations");
  await expect.poll(async () => (await counts()).RecursiveNative?.windows ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).nativeProfileWindows.clear());
  const attached: number[] = [];
  for (let i = 0; i < 5; i++) attached.push((await command(String(iterations), "elapsedMs")).elapsedMs);
  const reference = { RecursiveNative: 5 * 4 * iterations * 3, ThrowNative: 5 * 4 * iterations / 100,
    AsyncNative: 5, IteratorNative: 5 };
  await expect.poll(async () => {
    const actual = await counts();
    return Object.fromEntries(Object.keys(reference).map(name => [name, actual[name]?.entries]));
  }, { timeout: 12_000 }).toEqual(reference);
  const observed = await counts();
  for (const excluded of ["CatchNative", "GenericNative", "InlineNative"]) {
    expect(observed[excluded]).toBeUndefined();
  }
  expect((await command("unload", "unloaded")).unloaded).toBe(true);
  await page.getByRole("button", { name: "Detach", exact: true }).click();
  await expect(page.locator("#source-status")).toHaveText("Detached", { timeout: 10_000 });
  expect((await command("1", "iterations")).iterations).toBe(1);
  await testInfo.attach("native-profiler-qualification", {
    body: JSON.stringify({ iterations, baselineMs: baseline, attachedMs: attached, reference, observed }),
    contentType: "application/json"
  });
});

test("scoped call profiler measures one overload, expires, and can be started again", async ({ page, host }) => {
  test.skip(process.env.CODEORGANISM_TEST_ETW !== "1" || !process.env.CODEORGANISM_TEST_BUNDLE,
    "An elevated Windows shell and published bundle are required for CoreCLR profiler attach.");
  test.setTimeout(65_000);
  async function startWorkload() {
    const target = host.start(consoleDll, {}, ["--profiler-validation"]);
    const ready = JSON.parse(await lineValue(target, line => line.includes('"ready":true') ? line : undefined));
    const command = (input: string, response: string) => {
      const output = lineValue(target, line => line.includes(`"${response}":`) ? line : undefined);
      target.stdin!.write(input + "\n");
      return output.then(line => JSON.parse(line));
    };
    return { target, pid: ready.pid, command };
  }

  const first = await startWorkload();
  const scope = await first.command("scope", "mvid");
  await page.goto(host.url);
  await page.evaluate(() => {
    const seen = new Map();
    Object.assign(window, { scopedWindows: seen });
    new EventSource("/api/view/v1/events").addEventListener("snapshot", (event: MessageEvent) => {
      const snapshot = JSON.parse(event.data);
      if (snapshot.state === "live" && snapshot.startMs != null) seen.set(snapshot.startMs, snapshot);
    });
  });
  const coverage = page.locator("#call-coverage");
  const attach = page.getByRole("button", { name: "Attach", exact: true });
  const detach = page.getByRole("button", { name: "Detach", exact: true });
  await page.getByLabel("Or enter PID").fill(String(first.pid));
  await page.getByRole("checkbox", { name: "Profile method calls" }).check();
  await page.getByLabel("DLL file name").fill("Workload.Console.dll");
  await page.getByLabel("Full type name (optional)").fill("CodeOrganism.Workload.NativeProfilerScenario");
  await page.getByLabel("Method token (optional)").fill(scope.token);
  await attach.click();
  await expect(page.locator("#control-message")).toContainText("module ID and method token");
  await page.getByLabel("Module version ID (optional)").fill(scope.mvid);
  await page.getByLabel("Duration (seconds)").fill("15");
  await attach.click();
  await first.command("100", "iterations");
  await expect.poll(async () => {
    const text = await coverage.textContent();
    if (!text?.includes("Instrumented 1")) await first.command("100", "iterations");
    return text;
  }, { timeout: 8_000 }).toContain("Instrumented 1");

  const entries = () => page.evaluate(() => {
    const snapshots: Map<number, {
      nodes: { id: string; kind: string; label: string }[];
      measurements: { nodeId: string; metric: string; value: number | null; complete: boolean }[];
    }> = (window as any).scopedWindows;
    const totals: Record<string, number> = {};
    for (const { nodes, measurements } of snapshots.values()) {
      const labels = new Map(nodes.filter(node => node.kind === "method").map(node => [node.id, node.label]));
      for (const reading of measurements) {
        if (reading.metric !== "calls" || reading.value == null || !labels.has(reading.nodeId)) continue;
        const name = labels.get(reading.nodeId)?.includes("ScopedNative") ? "ScopedNative" : reading.nodeId;
        totals[name] = (totals[name] ?? 0) + (reading.complete ? reading.value : -1);
      }
    }
    return totals;
  });
  await expect.poll(entries, { timeout: 6_000 }).toEqual({ ScopedNative: expect.any(Number) });
  await delay(1_200);
  const before = (await entries()).ScopedNative;
  await first.command("1000", "iterations");
  await expect.poll(entries, { timeout: 6_000 }).toEqual({ ScopedNative: before + 4_000 });
  await expect(coverage).toContainText("Call profiling stopped.", { timeout: 18_000 });
  await expect(detach).toBeEnabled();
  await detach.click();
  await expect(page.locator("#source-status")).toHaveText("Detached", { timeout: 10_000 });
  expect(await first.command("1", "iterations")).toHaveProperty("iterations", 1);

  const second = await startWorkload();
  await page.getByLabel("Or enter PID").fill(String(second.pid));
  await page.getByLabel("Module version ID (optional)").fill("11111111-1111-1111-1111-111111111111");
  await page.getByLabel("Duration (seconds)").fill("120");
  await attach.click();
  await expect(coverage).toContainText("Eligible 0");
  await detach.click();
  await expect(page.locator("#source-status")).toHaveText("Detached", { timeout: 10_000 });
  expect(await second.command("1", "iterations")).toHaveProperty("iterations", 1);
});

test("repeating call demo supplies entries without terminal input", async ({ page, host }) => {
  const prepared = process.env.CODEORGANISM_TEST_CALL_TARGET;
  test.skip(process.platform !== "win32" || process.env.CODEORGANISM_TEST_ETW !== "1" || !prepared,
    "Set CODEORGANISM_TEST_ETW=1 and CODEORGANISM_TEST_CALL_TARGET from an elevated Windows test shell.");
  const workload = host.start(prepared!, {}, ["--calls", "--repeat"]);
  const pid = await lineValue(workload, line => /"pid":(\d+)/.exec(line)?.[1]);
  await page.goto(host.url);
  await page.getByLabel("Process", { exact: true }).selectOption(pid);
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.getByRole("button", { name: "Calls", exact: true }).click({ timeout: 15_000 });
  await page.locator("#groups").getByRole("button", { name: /Workload.Console/ }).first().click();
  await page.getByLabel("Ranking view").selectOption("methods");
  await expect(page.locator("#cpu-ranking").getByRole("button", { name: /RecursiveEntry/ }))
    .toContainText(/[1-9][\d,]*(?:\.\d+)? calls\/s/, { timeout: 12_000 });
});
