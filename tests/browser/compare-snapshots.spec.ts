import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { paths, test } from "./host-fixture";

test("compare two downloaded windows with different durations", async ({ host, page, request }) => {
  const headers = { Authorization: `Bearer ${host.credential}` };
  const registration = await request.post(host.url + paths.api, { headers, data: {
    requestId: "comparison", version: 1, source: { id: "fixture", label: "Comparison" },
    capabilities: [{ metric: "cpu", method: "sampled", unit: "ms", quality: "estimated" }]
  } });
  expect(registration.status()).toBe(201);
  const { sessionId, limits } = await registration.json();
  await page.goto(host.url);

  async function saveWindow(sequence: number, value: number, expectedRate: string) {
    const response = await request.post(`${host.url}${paths.api}/${sessionId}/batches`, { headers, data: {
      sequence, startMs: sequence === 1 ? 0 : 1000, endMs: sequence === 1 ? 1000 : 3000,
      nodes: sequence === 1 ? [
        { id: "module", label: "Sample", kind: "module" },
        ...["Work", "Partial", "Missing"].map(id => ({ id, label: id, kind: "method", parentId: "module" }))
      ] : [],
      relationships: [], loss: [], measurements: [
        { nodeId: "Work", metric: "cpu", value, quality: "estimated", complete: true },
        { nodeId: "Partial", metric: "cpu", value: 1, quality: "estimated", complete: false }
      ]
    } });
    expect(response.status()).toBe(202);
    await page.getByLabel("Ranking view").selectOption("current-methods");
    await expect(page.locator("#cpu-ranking")).toContainText(expectedRate);
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save snapshot" }).click();
    return (await downloading).path();
  }
  const baseline = await saveWindow(1, 100, "100 ms/s");
  await delay(limits.minIntervalMs + 25);
  const current = await saveWindow(2, 600, "300 ms/s");
  const script = resolve(__dirname, "../../tools/compare-snapshots.mjs");
  const output = execFileSync(process.execPath, [script, baseline, current], { encoding: "utf8" });
  expect(output).toMatch(/Sample \/ Work[^\n]+100[^\n]+300[^\n]+200/);
  expect(output).toContain("1 missing, 1 partial, 0 quality mismatch");
});
