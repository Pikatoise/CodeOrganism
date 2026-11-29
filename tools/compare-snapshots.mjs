import { readFile } from "node:fs/promises";

const units = new Map([["cpu", "ms/s"], ["allocation", "B/s"], ["calls", "calls/s"]]);
const usage = "Usage: node tools/compare-snapshots.mjs BASE.json CURRENT.json [cpu|allocation|calls]";

async function readWindow(path, metric) {
  try {
    const { formatVersion, snapshot } = JSON.parse(await readFile(path, "utf8"));
    if (formatVersion !== 1) throw new Error("Expected a version 1 snapshot export.");
    const { startMs, endMs, sessionId, nodes, measurements, capabilities, loss } = snapshot;
    if (!sessionId || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs)
      throw new Error("The snapshot has no measurement window.");
    const capability = capabilities.find(row => row.metric === metric);
    if (!capability) throw new Error(`The session does not collect ${metric}.`);

    const labels = new Map(nodes.map(node => [node.id, node.label]));
    const methods = new Map(nodes.filter(node => node.kind === "method").map(node =>
      [node.id, `${labels.get(node.parentId)} / ${node.label}`]));
    const readings = new Map();
    for (const row of measurements) {
      if (row.metric === metric && methods.has(row.nodeId)) readings.set(row.nodeId, row);
    }
    const losses = loss.filter(item => item.metric == null || item.metric === metric).map(item => item.kind);
    return { sessionId, startMs, endMs, methods, readings, capability, losses };
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

function rate(window, reading) {
  return reading.value / (window.endMs - window.startMs) * 1000;
}

async function compare(basePath, currentPath, metric = "cpu") {
  if (!basePath || !currentPath || !units.has(metric)) throw new Error(usage);
  const [base, current] = await Promise.all([readWindow(basePath, metric), readWindow(currentPath, metric)]);
  if (base.sessionId !== current.sessionId) throw new Error("Choose two windows from the same session.");
  if (base.capability.method !== current.capability.method || base.capability.unit !== current.capability.unit)
    throw new Error("The windows use different measurement methods or units.");

  const methods = new Map([...base.methods, ...current.methods]);
  const rows = [];
  let missing = 0;
  let partial = 0;
  let differentQuality = 0;
  for (const [id, method] of methods) {
    const before = base.readings.get(id);
    const after = current.readings.get(id);
    if (!Number.isFinite(before?.value) || !Number.isFinite(after?.value)) {
      missing++;
      continue;
    }
    if (!before.complete || !after.complete) {
      partial++;
      continue;
    }
    if (before.quality !== after.quality) {
      differentQuality++;
      continue;
    }
    const baseline = rate(base, before);
    const value = rate(current, after);
    rows.push({ method, id, quality: after.quality, baseline, current: value, delta: value - baseline });
  }
  rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.id.localeCompare(b.id));
  for (const [name, window] of [["Baseline", base], ["Current", current]]) {
    console.log(`${name}: ${window.startMs}..${window.endMs} ms; loss: ${window.losses.join(", ") || "none"}`);
  }
  console.log(`${metric} (${units.get(metric)}), current minus baseline. Showing ${Math.min(20, rows.length)} of ${rows.length} comparable methods.`);
  if (rows.length) console.table(rows.slice(0, 20));
  console.log(`Skipped methods: ${missing} missing, ${partial} partial, ${differentQuality} quality mismatch.`);
}

if (process.argv.length === 3 && process.argv[2] === "--help") {
  console.log(usage);
} else {
  try {
    if (process.argv.length > 5) throw new Error(usage);
    await compare(...process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
