import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { gzipSync, gunzipSync } from "node:zlib";
import { consoleDll, test } from "./host-fixture";

const schema = "https://www.speedscope.app/file-format-schema.json";
const sampled = {
  type: "sampled", name: "Request", unit: "milliseconds", startValue: 12, endValue: 14.5,
  samples: [[0, 1], [0]], weights: [1.875, 0.625]
};
const fixture = {
  $schema: schema, shared: { frames: [{ name: "Route" }, { name: "Query", file: "sql.cs", line: 42 }] },
  profiles: [sampled]
};

async function openFile(page: Page, source: object | Buffer, name = "fixture.speedscope.json") {
  if (!await page.locator("#recording-dialog").isVisible()) await page.locator("#open-recording").click();
  await page.getByLabel("Open recording").setInputFiles({
    name, mimeType: "application/octet-stream", buffer: Buffer.isBuffer(source) ? source : Buffer.from(JSON.stringify(source))
  });
}

async function exportProfile(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export speedscope" }).click();
  return JSON.parse(await readFile(await (await download).path(), "utf8"));
}

test("time-weighted stacks keep units, frame locations and percentages across a local round trip", async ({ page, host }) => {
  const external: string[] = [];
  await page.context().route("**/*", route => {
    if (new URL(route.request().url()).origin === host.url) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto(host.url);
  await openFile(page, fixture);
  await expect(page.locator("#source-status")).toHaveText("Replay");
  await expect(page.locator("#metric-caption")).toContainText("Stack profile");
  await expect(page.getByRole("button", { name: "Save snapshot", exact: true })).toBeDisabled();
  await page.getByLabel("Ranking view").selectOption("methods");
  await expect(page.locator("#cpu-ranking").getByRole("button").first()).toContainText("Route2.5 ms");
  await expect(page.locator("#rank-metric")).toHaveText("Inclusive weight");
  await page.locator("#open-stacks").click();
  await expect(page.locator("#stack-coverage")).toContainText("2.5 ms");
  await expect(page.locator("#stack-coverage")).not.toContainText("samples");
  const query = page.getByRole("button", { name: "Query · 1.875 ms" });
  expect(await query.evaluate(button => button.style.width)).toBe("75%");
  const copy = await exportProfile(page);
  expect(copy.profiles[0]).toMatchObject(sampled);
  expect(copy.shared.frames).toEqual(fixture.shared.frames);
  await query.click();
  await page.getByRole("button", { name: "Inspect frame" }).click();
  await expect(page.locator("#selection-values")).toContainText("1.875 ms / 2.5 ms · 75%");
  await expect(page.locator("#selection-values")).not.toContainText("CPU samples");
  await expect(page.locator("#metric-calls")).toBeDisabled();
  await page.locator("#exit-replay").click();
  await openFile(page, copy);
  await page.locator("#open-stacks").click();
  expect((await exportProfile(page)).shared.frames).toEqual(fixture.shared.frames);
  expect(external).toEqual([]);
});

test("choose an evented trace thread and count each elapsed interval once", async ({ page, host }) => {
  await page.goto(host.url);
  const thread = {
    type: "evented", name: "Thread (6)", unit: "milliseconds", startValue: 10, endValue: 20,
    events: [
      { type: "O", frame: 0, at: 10 }, { type: "O", frame: 1, at: 11 },
      { type: "C", frame: 1, at: 14.5 }, { type: "O", frame: 1, at: 15 },
      { type: "C", frame: 1, at: 18.5 }, { type: "C", frame: 0, at: 20 }
    ]
  };
  await openFile(page, { ...fixture, shared: { frames: [...fixture.shared.frames, { name: "PrivateOtherThread" }] },
    activeProfileIndex: 1, profiles: [{ ...sampled, samples: [[2], [2]] }, thread] });
  await expect(page.getByLabel("Profile or sample type")).toHaveValue("1");
  await page.getByRole("button", { name: "Open profile" }).click();
  await page.locator("#open-stacks").click();
  await expect(page.locator("#stack-coverage")).toContainText("Thread (6) · 10 ms");
  await expect(page.getByRole("button", { name: "Query · 7 ms" })).toBeVisible();
  const copy = await exportProfile(page);
  expect(copy.shared.frames).toEqual(fixture.shared.frames);
  expect(copy.profiles[0]).toMatchObject({
    type: "sampled", unit: "milliseconds", startValue: 10, endValue: 20, samples: [[0], [0, 1]], weights: [3, 7]
  });
  await page.keyboard.press("Escape");
  await page.locator("#exit-replay").click();
  thread.events[2].frame = 0;
  await openFile(page, { ...fixture, profiles: [thread] });
  await expect(page.locator("#recording-status")).toContainText("invalid");
});

test("convert a real local EventPipe trace and inspect a workload thread without modifying the input", async ({ page, host }, info) => {
  const run = promisify(execFile);
  const root = resolve(__dirname, "../..");
  const dotnet = process.env.CODEORGANISM_TEST_DOTNET || "dotnet";
  const trace = info.outputPath("workload.nettrace");
  const json = info.outputPath("workload.speedscope.json");
  await run(dotnet, [resolve(root, consoleDll), "--benchmark", "18000"], { env: { ...process.env,
    DOTNET_EnableEventPipe: "1", DOTNET_EventPipeOutputPath: trace,
    DOTNET_EventPipeConfig: "Microsoft-DotNETCore-SampleProfiler:0x0:4,Microsoft-Windows-DotNETRuntime:0x18:5"
  } });
  const original = await readFile(trace);
  expect(original.length).toBeGreaterThan(100);
  const bundle = process.env.CODEORGANISM_TEST_BUNDLE;
  const convert = () => bundle
    ? run(resolve(bundle, "connector/CodeOrganism.Connector.DotNet.exe"), ["convert-nettrace", trace, json])
    : run(dotnet, [resolve(root, "src/CodeOrganism.Connector.DotNet/bin/Release/net10.0/CodeOrganism.Connector.DotNet.dll"),
        "convert-nettrace", trace, json]);
  await convert();
  const converted = await readFile(json);
  const data = JSON.parse(converted.toString());
  const workload = data.profiles.findIndex((p: any) => p.events.some((e: any) =>
    /BusyAlpha|BusyBeta/.test(data.shared.frames[e.frame].name)));
  expect(workload).toBeGreaterThanOrEqual(0);
  await page.goto(host.url);
  await openFile(page, converted);
  if (data.profiles.length > 1) {
    await page.locator("#profile-index").selectOption(String(workload));
    await page.locator("#open-profile").click();
  }
  await page.locator("#open-stacks").click();
  await expect(page.locator("#stack-coverage")).toContainText("ms");
  await expect(page.locator("#flame-graph")).toContainText(/BusyAlpha|BusyBeta/);
  expect((await readFile(trace)).equals(original)).toBe(true);
  await expect(convert()).rejects.toThrow(/exists/i);
  expect((await readFile(json)).equals(converted)).toBe(true);
});

// Created with github.com/google/pprof/profile. Go reports 9 us in Query (inline) and 1 us unresolved.
const pprof = Buffer.from(
  "H4sIAAAAAAAA/wTAMW6DMBQG4AI2/m0yPDExIk8VA1Le2r17u3SmYKEqiR/FoDY36pCD5CRVj9HP" +
  "KWSUO4WClFPQVNYOLWytip/nx9rhCFur7M98e8B6hYkOntB6jVtOjde4Z1R6jWPz+9QBE5nGtOgs" +
  "7hnZxraus7jlVDVVe+AHNmm4LOeQWI+yx42Lcdm5ikOUFEaJU2KdlmEMrN+vW0isXkU2NpfhI/az" +
  "cPkm6ymsbL5kPfWzsH7Zw3rlMn2e+1mW4n8ASp7HpNAAAAA=", "base64");

test("pprof lets the user select a metric and preserves inline order and unknown leaves", async ({ page, host }) => {
  await page.goto(host.url);
  await openFile(page, pprof, "cpu.pb.gz");
  const select = page.getByLabel("Profile or sample type");
  await expect(select).toHaveValue("1");
  await expect(select.locator("option")).toHaveText(["samples · count", "cpu · nanoseconds", "space · bytes"]);
  await page.locator("#open-profile").click();
  await page.locator("#open-stacks").click();
  await expect(page.locator("#stack-coverage")).toContainText("10,000 ns · Unresolved leaves 1,000 ns");
  await expect(page.locator("#hot-paths")).toContainText("9,000 ns · Root → Worker → Query");
  const exported = await exportProfile(page);
  expect(exported.profiles[0]).toMatchObject({ unit: "nanoseconds", weights: [9_000, 1_000] });
  expect(exported.shared.frames).toContainEqual({ name: "Query", file: "sql.go", line: 24 });
  await page.keyboard.press("Escape");
  await page.locator("#exit-replay").click();
  await openFile(page, gunzipSync(pprof), "memory.pprof");
  await select.selectOption("2");
  await page.locator("#open-profile").click();
  await page.locator("#open-stacks").click();
  await expect(page.locator("#stack-coverage")).toContainText("160 B · Unresolved leaves 120 B");
  expect((await exportProfile(page)).profiles[0]).toMatchObject({ unit: "bytes", weights: [40, 120] });
});

test("pprof rejects corrupt files and bounds expanded gzip data", async ({ page, host }) => {
  await page.goto(host.url);
  for (const bytes of [pprof.subarray(0, 24), gunzipSync(pprof).subarray(0, 50),
    gzipSync(Buffer.alloc(8 * 1024 * 1024 + 1))]) {
    await openFile(page, bytes, "invalid.pprof");
    await expect(page.locator("#recording-status")).toContainText("The profile is invalid");
  }
});

test("pprof export preserves sampled time without inventing call counts", async ({ page, host }, info) => {
  await page.goto(host.url);
  await openFile(page, { ...fixture, exporter: "CodeOrganism", codeOrganism: { incomplete: true, droppedSamples: 7 } });
  await page.locator("#open-stacks").click();
  const button = page.getByRole("button", { name: "Export pprof" });
  await expect(button).toBeEnabled();
  const download = page.waitForEvent("download");
  await button.click();
  const path = info.outputPath("time.pb.gz");
  await (await download).saveAs(path);
  const bytes = await readFile(path);
  expect(gunzipSync(bytes).length).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.locator("#exit-replay").click();
  await openFile(page, bytes, "time.pb.gz");
  await page.locator("#open-stacks").click();
  await expect(page.locator("#stack-coverage")).toContainText("2,500,000 ns");
  expect((await exportProfile(page)).codeOrganism).toMatchObject({ incomplete: true, droppedSamples: 7 });
  await expect(page.locator("#hot-paths")).toContainText("1,875,000 ns · Route → Query");
  await expect(page.locator("#metric-calls")).toBeDisabled();
});
