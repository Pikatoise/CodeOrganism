# Node.js connector example

Use Node.js 24 or later. Start CodeOrganism as described in the [external connector guide](../../docs/guides/external-connectors.md) and set `CODEORGANISM_PRODUCER_TOKEN` in the connector shell.

```powershell
node samples/Connector.Node/profile.mjs http://127.0.0.1:<port> 3 -- samples/Connector.Node/workload.mjs
```

The connector starts the script with a random loopback Inspector port and closes its child when the capture ends. To collect from a running Node.js process that already has its Inspector listening on loopback:

```powershell
node samples/Connector.Node/profile.mjs http://127.0.0.1:<port> 3 --attach http://127.0.0.1:9229
```

That process stays running. Captures last from one to ten seconds. The connector reports the elapsed time, captured samples and retained stack paths, and sends the results to the local host. Exposure of the Inspector stays on loopback.

The CPU reading estimates sampled time from V8 time deltas for non-idle leaves. Stack profiles use sample counts. Code locations use a stable hash of script URL, name, line and column. The connector publishes no allocation or exact call readings. The method IDs stay stable at the same source location. Cross-build .NET identity matching does not apply.

Run `node samples/Connector.Node/benchmark.mjs` to measure the sampler on the fixture. It warms the same work function and alternates the order of seven pairs with and without a one-millisecond V8 sampler. In a Windows 11 x64 run with Node.js 26.8.1, the median was 107.4 ms without sampling and 129.9 ms with sampling. Median paired overhead was 26.4%, and the profiled trials collected a median of 109 samples. The timings cover the work loop. Inspector setup and transport are outside the timed interval.

[Node.js Inspector API](https://nodejs.org/api/inspector.html)
