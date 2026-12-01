import { readFile } from "node:fs/promises";
import { compareWindows, profileWindow } from "../src/web/src/compare-windows.mjs";

const units = new Map([["cpu", "ms/s"], ["allocation", "B/s"], ["calls", "calls/s"]]);
const usage = "Usage: node tools/compare-snapshots.mjs BASE.json CURRENT.json [cpu|allocation|calls]";

async function readWindow(path, metric) {
  try {
    const { formatVersion, snapshot } = JSON.parse(await readFile(path, "utf8"));
    if (formatVersion !== 1) throw new Error("Expected a version 1 snapshot export.");
    return profileWindow(snapshot, metric);
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

async function compare(basePath, currentPath, metric = "cpu") {
  if (!basePath || !currentPath || !units.has(metric)) throw new Error(usage);
  const [base, current] = await Promise.all([readWindow(basePath, metric), readWindow(currentPath, metric)]);
  const { rows, missing, partial, differentQuality, identities: matches } = compareWindows(base, current);
  for (const [name, window] of [["Baseline", base], ["Current", current]]) {
    console.log(`${name}: ${window.startMs}..${window.endMs} ms; loss: ${window.losses.join(", ") || "none"}`);
  }
  console.log(`${metric} (${units.get(metric)}), current minus baseline. Showing ${Math.min(20, rows.length)} of ${rows.length} comparable methods.`);
  if (rows.length) console.table(rows.slice(0, 20));
  console.log(`Skipped methods: ${missing} missing, ${partial} partial, ${differentQuality} quality mismatch.`);
  if (base.sessionId !== current.sessionId)
    console.log(`Cross-session identities: ${matches.added} added, ${matches.removed} removed, ${matches.ambiguous} ambiguous entries, ${matches.unknown} unavailable.`);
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
