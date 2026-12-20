import { url } from "node:inspector";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

let result = 1;

export function HotNodeWork(seed) {
  let hash = seed;
  for (let i = 0; i < 60_000; i++) hash = (Math.imul(hash, 1664525) + 1013904223) | 0;
  return hash;
}

function ProcessNodeBatch() {
  for (let index = 0; index < 150; index++) result = HotNodeWork(result);
  setImmediate(ProcessNodeBatch);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify({ inspector: url() }));
  ProcessNodeBatch();
}
