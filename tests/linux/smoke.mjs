import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const image = process.argv[2] ?? "codeorganism:local";
const workload = resolve(process.argv[3] ?? "samples/Workload.Console/bin/Release/net10.0");
const port = Number(process.env.CODEORGANISM_TEST_CONTAINER_PORT ?? 4100);
assert(Number.isInteger(port) && port >= 1024 && port <= 65535);
const token = randomBytes(32).toString("hex");
const origin = `http://127.0.0.1:${port}`;
const perf = process.env.CODEORGANISM_TEST_LINUX_PERF === "1";
const docker = (args, env = process.env) => execFileSync("docker", args, { encoding: "utf8", env }).trim();
const container = docker(["run", "--rm", "--init", "-d", "--cap-drop=ALL", ...(perf ? ["--cap-add=PERFMON"] : []),
  "--security-opt=no-new-privileges",
  "-p", `127.0.0.1:${port}:${port}`, "-e", `CODEORGANISM_CONTAINER_PORT=${port}`,
  "-e", "CODEORGANISM_PRODUCER_TOKEN", "--mount", `type=bind,source=${workload},target=/workload,readonly`, image],
{ ...process.env, CODEORGANISM_PRODUCER_TOKEN: token });

try {
  for (let attempt = 0; ; attempt++) {
    const ready = await fetch(origin + "/health", { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false);
    if (ready) break;
    assert(attempt < 30, "The container did not start.");
    await delay(200);
  }
  assert.match(await (await fetch(origin)).text(), /CodeOrganism/);
  const rejected = await fetch(origin + "/health", { headers: { Origin: "http://example.invalid" } });
  assert.equal(rejected.status, 403);
  assert.notEqual(docker(["exec", container, "id", "-u"]), "0");

  if (perf) {
    const [profile] = await capture([], ["-e", "DOTNET_PerfMapEnabled=3"], "publish-linux-methods");
    const hot = profile.measurements.filter(row => row.value > 0).map(row => profile.nodes.find(node => node.id === row.nodeId)?.label);
    assert(hot.some(name => name?.includes("BusyAlpha")) && hot.some(name => name?.includes("BusyBeta")));
    console.log(JSON.stringify({ methodSamples: hot, method: profile.capabilities[0].method }));
  } else {
    const busy = await capture([]);
    const waiting = await capture(["--wait-validation"]);
    const allocation = await capture(["--allocations"]);
    const noDiagnostics = await capture([], ["-e", "DOTNET_EnableDiagnostics=0"]);
    const cpuRatio = ({ measurements, startMs, endMs }) =>
      measurements.find(row => row.nodeId === "target-process-cpu")?.value / (endMs - startMs);
    assert(busy.some(window => cpuRatio(window) > 0.45), "The busy process should consume CPU.");
    const idleRatios = waiting.slice(2).map(cpuRatio).sort((left, right) => left - right);
    const idleMedian = idleRatios[Math.floor(idleRatios.length / 2)];
    assert(idleMedian < 0.075 && idleRatios.at(-1) < 0.25,
      `The waiting process should use little CPU after startup. Observed ${idleRatios.join(", ")}`);
    assert(allocation.some(window => window.allocationProfile?.types.some(row => row.typeName === "System.Byte[]" && row.bytes > 0)),
      "The .NET allocation fixture should produce sampled byte arrays.");
    assert(allocation.some(window => window.runtime?.events?.some(row => row.kind === "gc-pause" && row.durationMs > 0)),
      "The allocation fixture should include a recorded GC suspension.");
    assert(noDiagnostics.some(window => cpuRatio(window) > 0.45 &&
      window.loss.some(item => item.metric === "allocation" && item.kind === "source-events")),
      "CPU should remain available when the target disables diagnostics.");
    console.log(JSON.stringify({
      busyPeakCores: Math.max(...busy.map(cpuRatio)),
      idleMedianCores: idleMedian,
      idlePeakCores: Math.max(...idleRatios),
      byteArrayWindows: allocation.filter(window => window.allocationProfile?.types.some(row => row.typeName === "System.Byte[]")).length
    }));
  }
} finally {
  docker(["stop", "--time", "3", container]);
}

async function capture(args, flags = [], mode = "publish-linux") {
  const target = spawn("docker", ["exec", "-i", ...flags, container, "dotnet", "/workload/Workload.Console.dll", ...args], {
    stdio: ["pipe", "pipe", "inherit"]
  });
  const lines = createInterface({ input: target.stdout });
  let waits;
  try {
    const [line] = await once(lines, "line", { signal: AbortSignal.timeout(8_000) });
    const { pid } = JSON.parse(line);
    assert(Number.isInteger(pid));
    if (args.includes("--wait-validation")) waits = setInterval(() => target.stdin.write("wait\n"), 2_000);
    const methods = mode === "publish-linux-methods";
    if (methods) await delay(500);
    const stream = await fetch(origin + "/api/view/v1/events", { signal: AbortSignal.timeout(20_000) });
    assert.equal(stream.status, 200);
    const producer = spawn("docker", ["exec", "-i", container, "dotnet", "/app/connector/CodeOrganism.Connector.DotNet.dll",
      mode, String(pid), origin, "7"], { stdio: ["pipe", "inherit", "inherit"] });
    const exited = once(producer, "exit");
    producer.stdin.end(token + "\n");

    const decoder = new TextDecoder();
    let buffer = "";
    const windows = [];
    for await (const bytes of stream.body) {
      buffer += decoder.decode(bytes, { stream: true });
      let boundary;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const lines = buffer.slice(0, boundary).split("\n");
        buffer = buffer.slice(boundary + 2);
        const data = lines.find(line => line.startsWith("data: "));
        if (!data) continue;
        const window = JSON.parse(data.slice(6));
        if (window.source.target !== `PID ${pid}`) continue;
        if (window.state === "ended") {
          assert.equal(window.endReason, "detached");
          const [code] = await exited;
          assert.equal(code, 0);
          if (methods) {
            assert(window.capabilities.some(metric => metric.method === "linux-perf-user-cpu-clock"));
            assert(window.nodes.some(node => node.kind === "method"));
          } else assert(windows.length >= 3);
          docker(["exec", container, "kill", "-0", String(pid)]);
          docker(["exec", container, "kill", String(pid)]);
          return methods ? [window] : windows;
        }
        if (window.state !== "live") continue;
        if (!methods) {
          assert(window.capabilities.some(metric => metric.method === "linux-process-cpu-time"));
          assert(window.nodes.every(node => node.kind !== "method"));
        }
        windows.push(window);
      }
    }
    throw new Error("The Linux source did not detach.");
  } finally {
    clearInterval(waits);
    lines.close();
    target.stdin.end();
  }
}
