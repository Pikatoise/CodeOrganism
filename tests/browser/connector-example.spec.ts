import { expect } from "@playwright/test";
import { type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { lineValue, paths, test } from "./host-fixture";

test("stand-alone publisher exposes calls and reports contract conflicts", async ({ host, page, request }) => {
  test.skip(process.platform !== "win32", "Requires Windows PowerShell for the standalone example.");
  await page.goto(host.url);
  const startSample = (intervals: number, version = 1, credential = host.credential) => host.start(
    "powershell.exe", { CODEORGANISM_PRODUCER_TOKEN: credential },
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "samples/Connector.Example/publish.ps1",
      "-Origin", host.url, "-Intervals", String(intervals), "-Version", String(version)]);
  const unauthorized = await exitReport(startSample(1, 1, "invalid-token"));
  expect(unauthorized).toMatchObject({ code: 1, error: expect.stringContaining("HTTP 401, invalid-credential") });

  const publisher = exitReport(startSample(8));
  await expect(page.locator("#source-status")).toHaveText("PowerShell example · Live");
  await expect(page.getByRole("button", { name: "CPU", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Allocations", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Combined", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Calls", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator("#groups").getByRole("button", { name: /Example script/ }).click();
  await page.getByLabel("Ranking view").selectOption("methods");
  await page.locator("#cpu-ranking").getByRole("button", { name: /Invoke-ExampleWork.*calls\/s/ }).click();
  await expect(page.locator("#selection-values")).toContainText("Exact");
  await expect(page.locator("#selection-values")).toContainText("Complete checkpoint window");

  const response = await request.post(host.url + paths.view + "/detach", { headers: {
    Authorization: `Bearer ${host.credential}`, Origin: host.url
  } });
  expect(response.status()).toBe(403);

  const [incompatible, occupied] = await Promise.all([
    exitReport(startSample(1, 2)), exitReport(startSample(1))
  ]);
  expect(incompatible).toMatchObject({ code: 1, error: expect.stringContaining("HTTP 409, unsupported-version") });
  expect(occupied).toMatchObject({ code: 1, error: expect.stringContaining("HTTP 409, session-in-use") });
  expect(await publisher).toMatchObject({ code: 0, output: expect.stringContaining("Published 120 calls") });
  await expect(page.locator("#source-status")).toHaveText("Disconnected");
});

async function exitReport(process: ChildProcess) {
  let output = "", error = "";
  process.stdout?.on("data", chunk => { output += chunk; });
  process.stderr?.on("data", chunk => { error += chunk; });
  const [code] = await once(process, "close");
  return { code, output, error };
}

test("C# SDK example discovers v1 and publishes a single supported metric", async ({ host, page, request }) => {
  const descriptor = await request.get(host.url + "/api/connector/versions");
  expect(descriptor.ok()).toBe(true);
  expect(await descriptor.json()).toMatchObject({
    versions: [1], metrics: expect.arrayContaining([{ metric: "cpu", unit: "ms", qualities: ["estimated", "exact"] }])
  });
  await page.goto(host.url);
  const program = "samples/Connector.DotNet.Example/bin/Release/net10.0/Connector.DotNet.Example.dll";
  const failed = await exitReport(host.start(program, { CODEORGANISM_PRODUCER_TOKEN: "invalid-token" }, [host.url]));
  expect(failed).toMatchObject({ code: 1, error: expect.stringContaining("invalid-credential") });
  const accepted = await exitReport(host.start(program, { CODEORGANISM_PRODUCER_TOKEN: host.credential }, [host.url]));
  expect(accepted).toMatchObject({ code: 0, output: expect.stringContaining("Published one synthetic CPU reading") });
  await expect(page.getByRole("button", { name: "Allocations", exact: true })).toBeDisabled();
  await expect(page.locator("#cpu-ranking")).toContainText("250 ms/s");
});

test("Node connector starts and attaches to a loopback target and retains stable sampled stacks", async ({ host, page }, testInfo) => {
  await page.goto(host.url);
  const tool = "samples/Connector.Node/profile.mjs";
  const workload = "samples/Connector.Node/workload.mjs";
  const env = { CODEORGANISM_PRODUCER_TOKEN: host.credential };
  const published = async (args: string[]) => {
    const result = await exitReport(host.start(process.execPath, env, [tool, host.url, "1", ...args]));
    expect(result.code, result.error).toBe(0);
    expect(JSON.parse(result.output).captured).toBeGreaterThan(10);
    await testInfo.attach(args[0] === "--attach" ? "v8-attach-capture" : "v8-launch-capture", {
      body: result.output, contentType: "application/json"
    });
    await page.reload();
    await page.getByLabel("Ranking view").selectOption("current-methods");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save snapshot" }).click();
    return JSON.parse(await readFile((await (await download).path())!, "utf8")).snapshot;
  };
  const first = await published(["--", workload]);
  expect(first.stackProfile.stacks.length).toBeGreaterThan(0);
  const method = first.nodes.find((row: any) => row.label === "HotNodeWork");
  expect(method).toBeDefined();
  const target = host.start(process.execPath, {}, ["--inspect=127.0.0.1:0", workload]);
  const inspector = JSON.parse(await lineValue(target, line => line.includes('"inspector"') ? line : undefined)).inspector;
  const websocket = new URL(inspector);
  const later = await published(["--attach", `http://127.0.0.1:${websocket.port}`]);
  expect(later.sessionId).not.toBe(first.sessionId);
  expect(later.nodes).toContainEqual(method);
  expect(later.capabilities).toHaveLength(1);
  expect(target.exitCode).toBeNull();
});
