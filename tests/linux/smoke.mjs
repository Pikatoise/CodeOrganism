import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { chmodSync, copyFileSync, mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const requested = process.argv[2] ?? "codeorganism:local";
const workload = process.argv[3] ?? "samples/Workload.Console/bin/Release/net10.0";
const port = Number(process.env.CODEORGANISM_TEST_CONTAINER_PORT ?? 4100);
assert(Number.isInteger(port) && port >= 1024 && port <= 65535);
const token = randomBytes(32).toString("hex");
const origin = `http://127.0.0.1:${port}`;
const perf = process.env.CODEORGANISM_TEST_LINUX_PERF === "1";
const run = promisify(execFile);
const dockerPath = process.platform === "win32" ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
  : process.platform === "darwin" ? "/usr/local/bin/docker" : "/usr/bin/docker";
const docker = (args, env = process.env) => execFileSync(dockerPath, args, { encoding: "utf8", env }).trim();
const dockerExec = ["exec", "-e", "CODEORGANISM_PRODUCER_TOKEN="];
// Run only an existing local image, pinned by ID even if its tag changes during the test.
const tags = docker(["image", "ls", "--no-trunc", "--format", "{{.Repository}}:{{.Tag}} {{.ID}}"]);
const image = tags.split(/\r?\n/).map(row => row.split(" ")).find(([tag]) =>
  tag === requested || tag === requested + ":latest")?.[1];
assert(image && /^sha256:[a-f0-9]{64}$/.test(image), "Build the requested Docker image first.");
// Never mount a caller-supplied directory. Share only the three files required by the sample.
const fixture = mkdtempDisposableSync(join(tmpdir(), "codeorganism-"));
let container;
try {
  assert(!/[,\r\n"]/.test(fixture.path), "Invalid temporary mount path.");
  for (const suffix of ["dll", "deps.json", "runtimeconfig.json"]) {
    const file = "Workload.Console." + suffix;
    copyFileSync(join(workload, file), join(fixture.path, file));
  }
  chmodSync(fixture.path, 0o755);
  container = docker(["run", "--rm", "--init", "-d", "--cap-drop=ALL", ...(perf ? ["--cap-add=PERFMON"] : []),
    "--security-opt=no-new-privileges",
    "-p", `127.0.0.1:${port}:${port}`, "-e", `CODEORGANISM_CONTAINER_PORT=${port}`,
    "-e", "CODEORGANISM_PRODUCER_TOKEN", "--mount", `type=bind,source=${fixture.path},target=/workload,readonly`, "--", image],
  { ...process.env, CODEORGANISM_PRODUCER_TOKEN: token });
  assert.match(container, /^[a-f0-9]{64}$/);
  for (let attempt = 0; ; attempt++) {
    const ready = await fetch(origin + "/health", { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false);
    if (ready) break;
    assert(attempt < 30, "The container did not start.");
    await delay(200);
  }
  assert.match(await (await fetch(origin)).text(), /CodeOrganism/);
  const rejected = await fetch(origin + "/health", { headers: { Origin: "https://example.invalid" } });
  assert.equal(rejected.status, 403);
  assert.notEqual(docker([...dockerExec, container, "sh", "-c", 'test -z "$CODEORGANISM_PRODUCER_TOKEN" && id -u']), "0");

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
    assert(noDiagnostics.some(window => cpuRatio(window) > 0.45) && noDiagnostics.every(window =>
      window.loss.some(item => item.metric === "allocation" && item.kind === "source-events") &&
      window.allocationProfile?.incomplete && window.runtime?.incomplete),
      "CPU should remain available and stopped EventPipe streams must stay incomplete.");
    console.log(JSON.stringify({
      busyPeakCores: Math.max(...busy.map(cpuRatio)),
      idleMedianCores: idleMedian,
      idlePeakCores: Math.max(...idleRatios),
      byteArrayWindows: allocation.filter(window => window.allocationProfile?.types.some(row => row.typeName === "System.Byte[]")).length
    }));
  }
} finally {
  try { if (container) docker(["stop", "--time", "3", container]); }
  finally { fixture.remove(); }
}

async function capture(args, flags = [], mode = "publish-linux") {
  const target = spawn(dockerPath, [...dockerExec, "-i", ...flags, container, "dotnet", "/workload/Workload.Console.dll", ...args], {
    stdio: ["pipe", "pipe", "inherit"]
  });
  const lines = createInterface({ input: target.stdout });
  const stop = new AbortController();
  let waits;
  try {
    const [line] = await once(lines, "line", { signal: AbortSignal.timeout(8_000) });
    const { pid } = JSON.parse(line);
    assert(Number.isSafeInteger(pid) && pid > 0);
    if (args.includes("--wait-validation")) waits = setInterval(() => target.stdin.write("wait\n"), 2_000);
    const methods = mode === "publish-linux-methods";
    if (methods) await delay(500);
    if (!methods && !flags.length && !args.includes("--allocations")) {
      await delay(350);
      const waiting = args.includes("--wait-validation");
      // Keep the wait command timer running during the probe. The runtime may start new threads for it.
      const seconds = waiting ? 3 : 1;
      const { stdout } = await run(dockerPath, [...dockerExec, container, "dotnet", "/app/connector/CodeOrganism.Connector.DotNet.dll",
        "probe-linux-scheduler", String(pid), String(seconds)]);
      const { threads: rows, unmatched, unreadable, incomplete } = JSON.parse(stdout);
      const maxThreads = 1_024;
      assert(rows.length > 0 && rows.length <= maxThreads);
      assert(rows.every((row, index) => row.thread === index + 1 && !("tid" in row) &&
        [row.elapsedMs, row.cpuMs, row.offCpuMs].every(Number.isFinite) &&
        row.elapsedMs >= seconds * 1_000 - 100 && row.cpuMs >= 0 && row.offCpuMs >= 0 &&
        Math.abs(row.elapsedMs - row.cpuMs - row.offCpuMs) < 0.001));
      assert([unmatched, unreadable].every(count => Number.isInteger(count) && count >= 0));
      assert(2 * rows.length + unmatched + unreadable <= 2 * maxThreads);
      assert.equal(typeof incomplete, "boolean");
      if (unmatched || unreadable) {
        assert(incomplete, "Skipped thread observations must mark coverage incomplete.");
      } else if (rows.length < maxThreads) {
        // At the limit an otherwise clean report may still have truncated either poll.
        assert(!incomplete, "All observed threads matched without loss.");
      }
      const peak = Math.max(...rows.map(row => row.cpuMs / row.elapsedMs));
      if (waiting) assert(peak < 0.25 && rows.some(row => row.offCpuMs > 0.9 * row.elapsedMs));
      else assert(peak > 0.25, "At least one busy thread should consume CPU.");
      console.log(JSON.stringify({ waiting, peakThreadCores: peak, matched: rows.length, unmatched, unreadable, incomplete }));
    }
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(20_000)]);
    const stream = await fetch(origin + "/api/view/v1/events", { signal });
    assert.equal(stream.status, 200);
    const producer = spawn(dockerPath, [...dockerExec, "-i", container, "dotnet", "/app/connector/CodeOrganism.Connector.DotNet.dll",
      mode, String(pid), origin, "7"], { stdio: ["pipe", "inherit", "inherit"] });
    const exited = once(producer, "exit", { signal }).then(([code, reason]) => {
      if (code !== 0) throw new Error(`${mode} exited with ${reason ?? "code " + code} for PID ${pid}.`);
    });
    producer.stdin.end(token + "\n");
    const [windows] = await Promise.all([readCapture(stream, pid, methods), exited]);
    docker([...dockerExec, container, "kill", "-0", String(pid)]);
    docker([...dockerExec, container, "kill", String(pid)]);
    return windows;
  } finally {
    stop.abort();
    clearInterval(waits);
    lines.close();
    target.stdin.end();
  }
}

async function readCapture(stream, pid, methods) {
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
        if (methods) {
          assert(window.capabilities.some(metric => metric.method === "linux-perf-user-cpu-clock"));
          assert(window.nodes.some(node => node.kind === "method"));
        } else assert(windows.length >= 3);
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
}
