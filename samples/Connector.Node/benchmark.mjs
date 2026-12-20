import { Session } from "node:inspector/promises";
import { HotNodeWork } from "./workload.mjs";

const batches = 1_500;
const pairs = 7;
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
let result = 1;
for (let i = 0; i < 300; i++) result = HotNodeWork(result);
const baseline = [], profiled = [], samples = [];
for (let pair = 0; pair < pairs; pair++) {
  const modes = pair % 2 ? [true, false] : [false, true];
  for (const enabled of modes) {
    const session = enabled ? new Session() : undefined;
    try {
      if (session) {
        session.connect();
        await session.post("Profiler.enable");
        await session.post("Profiler.setSamplingInterval", { interval: 1000 });
        await session.post("Profiler.start");
      }
      const started = performance.now();
      for (let i = 0; i < batches; i++) result = HotNodeWork(result);
      (enabled ? profiled : baseline).push(performance.now() - started);
      if (session) {
        const { profile } = await session.post("Profiler.stop");
        samples.push(profile.samples.length);
      }
    } finally {
      session?.disconnect();
    }
  }
}
console.log(JSON.stringify({ batches, pairs, baselineMs: median(baseline), profiledMs: median(profiled),
  pairedOverheadPercent: median(profiled.map((time, index) => (time / baseline[index] - 1) * 100)),
  samples: median(samples), result }));
