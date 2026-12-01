# Linux and Docker

The Linux connector reads the target's accumulated CPU time from the operating system and reports the difference between polls in milliseconds. **Whole process** covers all threads of that process. On a multicore workload the rate can exceed one CPU core. The source also collects estimated managed allocation types and numeric .NET process counters through EventPipe. Allocation events have unresolved method attribution. A separate opt-in perf capture profiles managed methods.

## Linux host

Use the .NET 10 SDK and Node.js 24 or later. Build the web assets, authorize the local connector, and start the host.

```sh
npm --prefix src/web ci
npm --prefix src/web run build
export CODEORGANISM_PRODUCER_TOKEN="$(openssl rand -hex 32)"
dotnet run --project src/CodeOrganism.Host -c Release
```

Start the target under the same account and note its PID and the host's printed loopback port. From another shell with the same credential, run:

```sh
printf '%s\n' "$CODEORGANISM_PRODUCER_TOKEN" |
  dotnet run --project src/CodeOrganism.Connector.DotNet -c Release -- \
    publish-linux <pid> http://127.0.0.1:<port> 30
```

Captures last 3–120 seconds and leave the target running. EventPipe requires a CoreCLR target with diagnostics enabled and access to its diagnostic socket. Use the same account and temporary-directory namespace. If allocation diagnostics are unavailable, the connector can still report process CPU time.

## Docker

The image runs as a non-root user. Publish its UI port only to loopback and keep the host and container port numbers the same. Start the .NET workload and connector in the same container so they share a PID namespace, user and diagnostic socket directory. This setup uses the default Docker security profile with all capabilities dropped. It needs neither host PID access nor perf or ptrace privileges.

```sh
dotnet build samples/Workload.Console -c Release
docker build -t codeorganism:local .
export CODEORGANISM_PRODUCER_TOKEN="$(openssl rand -hex 32)"
docker run --rm --init --name codeorganism --cap-drop=ALL --security-opt=no-new-privileges \
  -p 127.0.0.1:4100:4100 -e CODEORGANISM_PRODUCER_TOKEN \
  --mount "type=bind,source=$PWD/samples/Workload.Console/bin/Release/net10.0,target=/workload,readonly" \
  codeorganism:local
```

In a separate terminal, run the workload in the container and note the container PID from the first line.

```sh
docker exec codeorganism dotnet /workload/Workload.Console.dll --allocations
```

Then run the collector and open `http://127.0.0.1:4100`.

```sh
printf '%s\n' "$CODEORGANISM_PRODUCER_TOKEN" |
  docker exec -i codeorganism dotnet /app/connector/CodeOrganism.Connector.DotNet.dll \
    publish-linux <pid> http://127.0.0.1:4100 30
```

Run `node tests/linux/smoke.mjs` after building the image and sample. It checks busy and waiting CPU workloads, byte-array allocation types, GC suspension events, detach, local origin validation and non-root operation. The test takes an optional image name and path to the built sample directory.

The Docker smoke test ran on x86-64 with Docker Desktop's Linux engine and .NET 10.0.15. Both images distinguished the busy workload from the waiting workload, observed `System.Byte[]` allocations, kept collecting CPU with diagnostics disabled and left targets alive after detach.

| Runtime image | Distribution | Peak busy CPU | Median waiting CPU | Allocation windows with byte arrays |
| --- | --- | ---: | ---: | ---: |
| `mcr.microsoft.com/dotnet/aspnet:10.0` | Ubuntu 24.04.5 | 1.22 cores | 0.02 cores | 9 |
| `mcr.microsoft.com/dotnet/aspnet:10.0-alpine` | Alpine 3.24.4 | 1.19 cores | 0.02 cores | 9 |

The Dockerfile accepts `DOTNET_RUNTIME_IMAGE` as a build argument. The Linux GitHub workflow uses both bases. ARM64 and separate PID and mount namespaces are outside this validation.

## Managed method CPU sampling

Start a CoreCLR target with `DOTNET_PerfMapEnabled=3`. Install a compatible Linux `perf`, keep the target and collector in the same PID and temporary-directory namespaces, and use an account that can profile the target. Run `probe-linux-methods <pid> <seconds>` for JSON, or pass the producer credential on stdin and run `publish-linux-methods <pid> <loopback-origin> <seconds>` to show the completed capture in the map. Captures last 1–30 seconds and keep the target running.

The collector records Linux user-mode CPU-clock samples at 99 Hz and uses each sample's reported period. It resolves JIT instruction addresses through the target's perf map. Missing or ambiguous ranges remain unresolved. Recording stops at 16 MiB and reads at most 8 MiB of symbols. JSON reports show up to 512 methods. The viewer shows up to 256 and groups additional samples under **Other methods**. This scope provides leaf CPU estimates for JIT-managed methods. It excludes call stacks, kernel CPU, waits and method attribution for code outside the perf map.

For Docker validation, build the opt-in test image on an Ubuntu base:

```sh
docker build -t codeorganism:local .
docker build -f tests/linux/Dockerfile.perf -t codeorganism:local-perf .
CODEORGANISM_TEST_LINUX_PERF=1 node tests/linux/smoke.mjs codeorganism:local-perf
```

The opt-in smoke test drops all capabilities and adds `PERFMON` for its container. The default Docker security profile rejected the perf event without that capability. Ubuntu 24.04 x64 with .NET 10.0.15 observed 594 events over six seconds, resolved both busy methods and left about 10 ms unresolved. The publisher smoke check retrieved both method readings from the host and verified target survival.

Nine alternating pairs of 700-block trials in the Ubuntu container measured 35.25 ms median without perf and 35.26 ms with perf. Median paired change was −0.10%, with 29 samples during the intermittent fixture. This short run did not resolve a sampling overhead above noise. Perf on Alpine and ARM64 still needs qualification. [CoreCLR perf maps](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/debugging-profiling#perf-maps-and-jit-dumps)
