import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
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
        ...["Work", "Partial", "Missing", "Zero"].map(id => ({ id, label: id, kind: "method", parentId: "module" }))
      ] : [],
      relationships: [], loss: [], measurements: [
        { nodeId: "Work", metric: "cpu", value, quality: "estimated", complete: true },
        { nodeId: "Partial", metric: "cpu", value: 1, quality: "estimated", complete: false },
        { nodeId: "Zero", metric: "cpu", value: sequence === 1 ? 0 : 2, quality: "estimated", complete: true }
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
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Compare windows" });
  await dialog.getByLabel("Baseline window").selectOption("0/1000");
  await dialog.getByLabel("Current window").selectOption("1000/3000");
  const work = dialog.getByRole("row").filter({ hasText: "Sample / Work" });
  await expect(work).toContainText("+200 ms/s");
  await expect(work).toContainText("+200%");
  const zero = dialog.getByRole("row").filter({ hasText: "Sample / Zero" });
  await expect(zero.getByRole("cell").last()).toHaveText("Unavailable");
  const exporting = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export comparison" }).click();
  const report = JSON.parse(await readFile((await (await exporting).path())!, "utf8"));
  expect(report.rows[0]).toMatchObject({ id: "Work", delta: 200, relative: 2 });
  expect(report.rows[1]).toMatchObject({ id: "Zero", relative: null });
  await dialog.getByRole("button", { name: "Show changes on map" }).click();
  await expect(page.locator("#diff-legend")).toBeVisible();
  await page.getByRole("button", { name: "Clear comparison" }).click();
  await expect(page.locator("#diff-legend")).toBeHidden();
});

test("stable identities match across sessions and mark overloads and ambiguous rows", async ({}, testInfo) => {
  const version1 = "194014f0-811c-4fd6-94fd-6fd127a54c43";
  const version2 = "36def067-ad5e-4074-a52d-cf69d010f714";
  const node = (id: string, token: number, group: string, signature: string, mvid = version1,
    assembly = "Workload", assemblyVersion = "1.0.0.0") => ({
    id, kind: "method", label: group, parentId: "module", identity: { assembly, assemblyVersion, culture: "", publicKeyToken: "",
      moduleVersionId: mvid, metadataToken: 0x06000000 + token, typeName: "Test.Service", name: group, signature, genericArity: 0 }
  });
  const baseline = [
    node("old-work", 1, "Work", "(int)"),
    node("old-overload", 2, "Work", "(string)"),
    node("before-ambiguous", 3, "Ambiguous", "()"),
    node("old-foreign", 4, "OtherAssembly", "()")
  ];
  const current = [
    node("new-work", 1, "Work", "(int)"),
    node("new-overload", 7, "Work", "(string)", version2, "Workload", "2.0.0.0"),
    node("duplicate-a", 3, "Ambiguous", "()"),
    node("duplicate-b", 3, "Ambiguous", "()"),
    node("unrelated", 4, "OtherAssembly", "()", version2, "AnotherAssembly")
  ];
  const basePath = testInfo.outputPath("baseline.json"), currentPath = testInfo.outputPath("current.json");
  for (const [file, methods, value] of [[basePath, baseline, 10], [currentPath, current, 20]] as const) {
    await writeFile(file, JSON.stringify({ formatVersion: 1, snapshot: {
      sessionId: file === basePath ? "before" : "after", startMs: 0, endMs: 1000,
      capabilities: [{ metric: "cpu", unit: "ms", method: "sampled", quality: "estimated" }],
      nodes: [{ id: "module", kind: "module", label: "Sample" }, ...methods], loss: [],
      measurements: methods.map(method => ({ nodeId: method.id, metric: "cpu", value, quality: "estimated", complete: true }))
    } }));
  }
  const script = resolve(__dirname, "../../tools/compare-snapshots.mjs");
  const output = execFileSync(process.execPath, [script, basePath, currentPath], { encoding: "utf8" });
  expect(output).toContain("same build");
  expect(output).toContain("cross-build signature");
  expect(output).toContain("1.0.0.0 -> 2.0.0.0");
  expect(output).toContain("1 added, 1 removed, 3 ambiguous entries, 0 unavailable");
  expect(output).toContain("Showing 2 of 2 comparable methods");
});
