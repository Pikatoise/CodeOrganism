import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";

const [originText, secondsText, action, ...targetArgs] = process.argv.slice(2);
const token = process.env.CODEORGANISM_PRODUCER_TOKEN;
const seconds = Number(secondsText);
let child;
let socket;
try {
  const origin = loopback(originText, "http:");
  if (!token || !Number.isInteger(seconds) || seconds < 1 || seconds > 10 ||
    !(action === "--attach" && targetArgs.length === 1 || action === "--" && targetArgs.length >= 1)) {
    throw new Error("Usage: node profile.mjs <host-origin> <1–10 seconds> --attach <inspector-origin> | -- <script> [args]. Set CODEORGANISM_PRODUCER_TOKEN.");
  }
  const versions = await getJson(new URL("/api/connector/versions", origin), 64_000);
  if (!versions.versions.includes(1)) throw new Error("The host does not support connector v1.");

  const endpoint = action === "--attach" ? await discover(loopback(targetArgs[0], "http:")) : await launch(targetArgs);
  socket = new WebSocket(endpoint);
  await once(socket, "open", { signal: AbortSignal.timeout(5_000) });
  const send = inspectorClient(socket);
  await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 1000 });
  await send("Profiler.start");
  const began = performance.now();
  await wait(seconds * 1_000);
  const { profile } = await send("Profiler.stop");
  const wallMs = performance.now() - began;
  await send("Profiler.disable");
  socket.close();
  const { batch, captured } = convert(profile);
  const session = await post("/api/connector/v1/sessions", {
    version: 1, requestId: randomUUID(), source: { id: "node-v8", label: "Node.js V8" },
    capabilities: [{ metric: "cpu", unit: "ms", method: "v8-sampled-time-deltas", quality: "estimated" }]
  });
  const path = `/api/connector/v1/sessions/${encodeURIComponent(session.sessionId)}`;
  let reason = "producer-error";
  try {
    if (Buffer.byteLength(JSON.stringify(batch)) > session.limits.maxBatchBytes) throw new Error("Profile exceeds the host batch budget.");
    await post(path + "/batches", batch);
    reason = "detached";
    console.log(JSON.stringify({ windowMs: batch.endMs, wallMs, captured, storedPaths: batch.stackProfile.stacks.length }));
  } finally {
    await post(path + "/end", { reason });
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  socket?.close();
  if (child && child.exitCode === null && child.signalCode === null) child.kill();
}

function loopback(text, protocol) {
  const url = new URL(text);
  if (url.protocol !== protocol || url.hostname !== "127.0.0.1" || !url.port ||
      url.username || url.password || url.search || url.hash || protocol === "http:" && url.pathname !== "/")
    throw new Error("Use a port on 127.0.0.1.");
  return url;
}

async function getJson(url, limit) {
  const response = await fetch(url, { signal: AbortSignal.timeout(4_000), redirect: "error" });
  if (!response.ok) throw new Error(`Discovery failed with HTTP ${response.status}.`);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > limit) throw new Error("Discovery response exceeds the byte limit.");
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function discover(origin) {
  const targets = await getJson(new URL("/json/list", origin), 64_000);
  if (!Array.isArray(targets) || targets.length !== 1) throw new Error("Choose an inspector port with one Node.js target.");
  const websocket = loopback(targets[0].webSocketDebuggerUrl, "ws:");
  if (websocket.port !== origin.port) throw new Error("Inspector discovery returned another port.");
  return websocket;
}

async function launch(args) {
  const env = { ...process.env };
  delete env.CODEORGANISM_PRODUCER_TOKEN;
  child = spawn(process.execPath, ["--inspect=127.0.0.1:0", ...args], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stderr });
  try {
    return await new Promise((resolve, reject) => {
      const expired = setTimeout(() => finish(new Error("Node.js did not start its inspector.")), 5_000);
      const failure = error => finish(error instanceof Error ? error : new Error("Node.js exited before opening its inspector."));
      child.once("exit", failure);
      child.once("error", failure);
      function finish(error, value) {
        clearTimeout(expired);
        child.off("exit", failure);
        child.off("error", failure);
        if (error) reject(error);
        else resolve(value);
      }
      lines.on("line", line => {
        const address = /^Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/\S+)$/.exec(line)?.[1];
        if (address) finish(null, loopback(address, "ws:"));
      });
    });
  } finally {
    lines.close();
    child.stderr.resume();
  }
}

function inspectorClient(ws) {
  let sequence = 0;
  return (method, params) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => finish(new Error(`${method} timed out.`)), 5_000);
    function finish(error, data) {
      clearTimeout(timeout);
      ws.removeEventListener("message", reply);
      if (error) reject(error);
      else resolve(data);
    }
    function reply(event) {
      try {
        if (typeof event.data !== "string" || Buffer.byteLength(event.data) > 8 * 1024 * 1024)
          return finish(new Error("Inspector reply exceeds the byte limit."));
        const result = JSON.parse(event.data);
        if (result.id === id) finish(result.error ? new Error(`${method} failed.`) : null, result.result);
      } catch (error) { finish(error); }
    }
    ws.addEventListener("message", reply);
    try { ws.send(JSON.stringify({ id, method, params })); }
    catch (error) { finish(error); }
  });
}

function hash(value) { return createHash("sha256").update(value).digest("hex").slice(0, 24); }

function convert(profile) {
  if (!Array.isArray(profile?.nodes) || profile.nodes.length > 20_000 || !Array.isArray(profile.samples) ||
      profile.samples.length > 20_000 || !Array.isArray(profile.timeDeltas) || profile.samples.length !== profile.timeDeltas.length)
    throw new Error("Inspector returned an unsupported CPU profile.");
  const byId = new Map(profile.nodes.map(node => [node.id, node]));
  const parents = new Map(profile.nodes.flatMap(node => (node.children ?? []).map(childId => [childId, node.id])));
  const nodes = new Map(), relationships = new Map(), totals = new Map(), frames = [null], frameIndex = new Map();
  const stacks = new Map();
  let captured = 0, unresolved = 0, dropped = 0, badSamples = 0, references = 0, truncated = false;
  const endMs = Math.ceil((profile.endTime - profile.startTime) / 1000);
  if (!Number.isSafeInteger(endMs) || endMs <= 0) throw new Error("Inspector returned an invalid sample interval.");

  for (let i = 0; i < profile.samples.length; i++) {
    const leaf = byId.get(profile.samples[i]);
    const ticks = profile.timeDeltas[i];
    if (!leaf || !Number.isFinite(ticks) || ticks < 0) { badSamples++; continue; }
    if (leaf.callFrame.functionName === "(idle)") continue;
    const path = [];
    let node = leaf;
    while (node && node.callFrame.functionName !== "(root)" && path.length < 128) {
      path.push(include(node.callFrame));
      node = byId.get(parents.get(node.id));
    }
    if (!path.length || node && node.callFrame.functionName !== "(root)") { badSamples++; continue; }
    captured++;
    const leafId = path[0];
    if (leafId === null) unresolved++;
    if (ticks > 0) totals.set(leafId, (totals.get(leafId) ?? 0) + ticks / 1000);
    path.reverse();
    for (let j = 1; j < path.length; j++) {
      const from = path[j - 1], to = path[j];
      if (!from || !to) continue;
      if (relationships.size < 500) relationships.set(JSON.stringify([from, to]), { sourceId: from, targetId: to, evidence: "stack-adjacency" });
      else truncated = true;
    }
    const key = JSON.stringify(path);
    const existing = stacks.get(key);
    if (existing) { existing.samples++; continue; }
    if (stacks.size >= 256 || references + path.length > 4_096) { dropped++; continue; }
    references += path.length;
    stacks.set(key, { frames: path.map(id => {
      if (!id) return 0;
      if (!frameIndex.has(id)) { frameIndex.set(id, frames.length); frames.push(id); }
      return frameIndex.get(id);
    }), samples: 1 });
  }
  if (totals.has(null)) nodes.set("unresolved", { id: "unresolved", kind: "unresolved", label: "Unresolved CPU" });
  return { captured, batch: { sequence: 1, startMs: 0, endMs, nodes: [...nodes.values()], relationships: [...relationships.values()],
    measurements: [...totals].map(([id, value]) => ({ nodeId: id ?? "unresolved", metric: "cpu", value, quality: "estimated", complete: true })),
    loss: [...(truncated ? [{ kind: "topology-limit" }] : []), ...(badSamples ? [{ kind: "source-events", metric: "cpu", count: badSamples }] : []),
      ...(unresolved ? [{ kind: "unresolved-attribution", metric: "cpu", count: unresolved }] : [])],
    stackProfile: { frameIds: frames, stacks: [...stacks.values()], droppedSamples: dropped + badSamples,
      incomplete: dropped + badSamples > 0 || truncated } } };

  function include(frame) {
    if (typeof frame.url !== "string" || !frame.url) return null;
    const module = "module-" + hash(frame.url);
    const id = "method-" + hash(JSON.stringify([frame.url, frame.functionName, frame.lineNumber, frame.columnNumber]));
    if (nodes.has(id)) return id;
    if (nodes.size >= 599) { truncated = true; return null; }
    if (!nodes.has(module)) nodes.set(module, { id: module, kind: "module", label: frame.url.split("/").at(-1).slice(0, 96) || "Node.js script",
      library: frame.url.startsWith("node:") ? "framework" : frame.url.includes("/node_modules/") ? "third-party" : undefined });
    nodes.set(id, { id, kind: "method", parentId: module, label: (frame.functionName || "(anonymous)").slice(0, 96) });
    return id;
  }
}

async function post(path, body) {
  const origin = loopback(originText, "http:");
  const text = JSON.stringify(body);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(new URL(path, origin), { method: "POST", body: text, redirect: "error",
      signal: AbortSignal.timeout(4_000), headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    if (response.ok) return response.status === 201 ? await response.json() : undefined;
    if (attempt < 2 && (response.status === 429 || response.status >= 500)) {
      await response.body?.cancel();
      await wait(1_000);
      continue;
    }
    throw new Error(`Host rejected ${path}: HTTP ${response.status}.`);
  }
}
