import { expect } from "@playwright/test";
import { setTimeout as delay } from "node:timers/promises";
import { paths, test } from "./host-fixture";

test("delta stream restores topology and keeps a ten-thousand-node map bounded", async ({ page, host, request }, testInfo) => {
  test.setTimeout(65_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(host.url);
  const headers = { Authorization: `Bearer ${host.credential}` };
  const registration = await request.post(host.url + paths.api, { headers, data: {
    requestId: "scale", version: 1, source: { id: "scale", label: "Scale fixture" },
    capabilities: [{ metric: "cpu", unit: "ms", method: "sample-weighted", quality: "estimated" }]
  } });
  expect(registration.status()).toBe(201);
  const { sessionId, limits } = await registration.json();
  expect(limits.maxNodes).toBeGreaterThan(10_000);
  const endpoint = `${host.url}${paths.api}/${sessionId}/batches`;
  await page.evaluate(() => {
    const streams = { fullBytes: 0, deltaBytes: 0, fullVersion: 0, deltaVersion: 0, topologyUpdates: 0 };
    Object.assign(window, { scaleStreams: streams });
    const full = new EventSource("/api/view/v1/events");
    full.addEventListener("snapshot", event => {
      const snapshot = JSON.parse(event.data);
      streams.fullVersion = snapshot.version;
      streams.fullBytes += event.data.length;
    });
    const delta = new EventSource("/api/view/v1/events?format=delta");
    delta.addEventListener("snapshot", event => {
      streams.deltaVersion = JSON.parse(event.data).version;
      streams.deltaBytes += event.data.length;
    });
    delta.addEventListener("window", event => {
      const update = JSON.parse(event.data);
      streams.deltaVersion = update.window.version;
      streams.deltaBytes += event.data.length;
      streams.topologyUpdates += update.nodeUpdates.length;
    });
  });
  const streamStats = () => page.evaluate(() => (window as any).scaleStreams);
  await expect.poll(async () => (await streamStats()).deltaVersion).toBe(1);

  for (let sequence = 1; sequence <= 11; sequence++) {
    const start = (sequence - 1) * 920;
    const nodes = Array.from({ length: 920 }, (_, offset) => ({
      id: `dense-${start + offset}`, kind: "method", label: `Method${start + offset}`, parentId: "dense"
    }));
    const publish = await request.post(endpoint, { headers, data: {
      sequence, startMs: (sequence - 1) * 1000, endMs: sequence * 1000,
      nodes: sequence === 1 ? [{ id: "dense", kind: "module", label: "Dense module" }, ...nodes] : nodes,
      relationships: nodes.slice(1).map((node, i) => ({
        sourceId: nodes[i].id, targetId: node.id, evidence: "stack-adjacency"
      })),
      measurements: [], loss: []
    } });
    expect(publish.status()).toBe(202);
    await expect.poll(async () => (await streamStats()).deltaVersion).toBe(sequence + 1);
    await delay(limits.minIntervalMs + 10);
  }
  await expect.poll(async () => (await streamStats()).fullVersion).toBe(12);
  const topology = await streamStats();
  expect(topology.topologyUpdates).toBe(10_121);
  expect(topology.deltaBytes).toBeLessThan(topology.fullBytes * .35);
  await page.locator("#groups").getByRole("button", { name: /Dense module/ }).click();
  await expect(page.locator("#map-limit")).toContainText("600 / 10,121");
  await page.getByLabel("Ranking view").selectOption("current-methods");
  await expect(page.locator("#rank-limit")).toContainText("300 / 10,120");
  await page.getByLabel("Filter ranking").fill("Method10119");
  const result = page.locator("#cpu-ranking").getByRole("button", { name: /Method10119/ });
  await result.click();
  await expect(result).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#groups").getByRole("button", { name: "Method10119", exact: true })).toBeVisible();

  await page.reload();
  await page.getByLabel("Ranking view").selectOption("current-methods");
  await page.getByLabel("Filter ranking").fill("Method10119");
  await expect(result).toBeVisible();
  await testInfo.attach("telemetry-payload-characters", { body: JSON.stringify(topology), contentType: "application/json" });
});

test("delta SSE fills missed windows after reconnect", async ({ host, request }) => {
  const headers = { Authorization: `Bearer ${host.credential}` };
  const registration = await request.post(host.url + paths.api, { headers, data: {
    requestId: "recover", version: 1, source: { id: "recover", label: "Reconnect fixture" },
    capabilities: [{ metric: "cpu", unit: "ms", method: "sample-weighted", quality: "estimated" }]
  } });
  expect(registration.status()).toBe(201);
  const { sessionId, limits } = await registration.json();
  for (let sequence = 1; sequence <= 4; sequence++) {
    const published = await request.post(`${host.url}${paths.api}/${sessionId}/batches`, { headers, data: {
      sequence, startMs: (sequence - 1) * 1_000, endMs: sequence * 1_000,
      nodes: sequence === 1 ? [{ id: "one", kind: "module", label: "One" }] : [],
      relationships: [], measurements: [], loss: []
    } });
    expect(published.status()).toBe(202);
    await delay(limits.minIntervalMs + 20);
  }

  const response = await fetch(host.url + paths.view + "/events?format=delta", {
    headers: { "Last-Event-ID": `${sessionId}:2` }, signal: AbortSignal.timeout(5_000)
  });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const windows: string[] = [];
  let buffer = "";
  try {
    while (windows.length < 3) {
      const framed = await reader.read();
      expect(framed.done).toBe(false);
      buffer += decoder.decode(framed.value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const line = buffer.slice(0, end);
        if (line.startsWith("id:")) windows.push(line);
        buffer = buffer.slice(end + 2);
      }
    }
    expect(windows[0]).toContain(`id: ${sessionId}:3\nevent: snapshot`);
    expect(windows[1]).toContain(`id: ${sessionId}:4\nevent: window`);
    expect(windows[1]).toContain('"baseVersion":3');
    expect(windows[2]).toContain(`id: ${sessionId}:5\nevent: window`);
  } finally {
    await reader.cancel();
  }
});
