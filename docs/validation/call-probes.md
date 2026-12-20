# Exact Call Probe Validation

Windows 11 Pro x64 build 28000, AMD Ryzen 5 5500U, .NET 10.0.15 runtime, .NET SDK 11.0.100 and Microsoft Edge 158.0.4370.45. All fixtures used Release builds.

## Qualified scope

Use one `EntryCounters` instance per process. Register selected, non-generic synchronous managed methods and call the returned counter's `Enter()` as the first action in each method. Register before starting the workload. The checkpoint covers every registered counter at the same boundary. The collector discovers the provider at attach and uses its first checkpoint as the baseline. The count describes entries, including recursion and entries that throw. An uninstrumented method has no count.

Use the prepared console fixture from the repository root. The output path keeps the prepared build separate from the default build.

```powershell
$probeArtifacts = Join-Path $env:TEMP 'codeorganism-call-validation'
dotnet build samples/Workload.Console -c Release -p:EnableCallProbes=true --artifacts-path $probeArtifacts
$env:CODEORGANISM_TEST_CALL_TARGET = Join-Path $probeArtifacts 'bin/Workload.Console/release/Workload.Console.dll'
dotnet test tests/CodeOrganism.Windows.Tests -c Release --filter FullyQualifiedName~CallProbeTests
$env:CODEORGANISM_TEST_ETW = '1'
npm.cmd --prefix tests/browser test -- combined-map.spec.ts
```

Run the tests from an elevated Windows shell for ETW. To try the fixture interactively, run `dotnet $env:CODEORGANISM_TEST_CALL_TARGET --calls`. Attach in the browser, wait for the Calls tab, and enter a positive loop count in the fixture's terminal. An empty line exits the fixture.

## Counts and coverage

The test warmed the fixture with 1,000 iterations per worker before attach, waited for a complete zero-delta window, then ran 50,000 iterations on each of four workers. Complete published windows summed to the reference counts below.

| Method | Reference | Observed |
|---|---:|---:|
| `ConcurrentEntry` | 200,000 | 200,000 |
| `RecursiveEntry` | 600,000 | 600,000 |
| `ThrowingEntry` | 2,000 | 2,000 |

A deterministic replay verified an unavailable first boundary, a complete delta, a missed checkpoint, a partial recovery window and a complete zero. A zero from a partial window remains unavailable on the wire. The combined browser tests at 1440 and 640 px checked each ranking metric, visible channel labels, rendered call glow and partial-count wording.

## Probe cost

Run the same `--calls` workload in two warm processes, one with `EnableCallProbes=true` and one with the default build. Enable the allocation and checkpoint providers through EventPipe on both. Send `50000` once per trial, which covers four workers and 802,000 instrumented entries in the prepared build. Use three warmups per process, alternate order across ten pairs, and compare the fixture's reported `elapsedMs`. The measurement covers the workload itself with EventPipe active.

Median paired overhead was **359.48%** in this short, entry-heavy workload. The controlled fixture verifies count accuracy. Exact mode remains opt-in for selected methods.

### Counter implementation comparison

The Windows 11 x64 follow-up used .NET 10.0.15 and three fresh targets per benchmark. After three warmups, nine measured rounds rotated the order of the uninstrumented, previous and candidate targets. Median paired overhead compares each measured run with the uninstrumented run in the same round.

| Workload | Implementation | Median | Paired overhead | Entry throughput |
| --- | --- | ---: | ---: | ---: |
| One native overload, 2,000,000 invocations | Uninstrumented | 1.41 ms | — | 1,422 M/s |
| One native overload, 2,000,000 invocations | Shared lock and atomic increment | 145.21 ms | +10,170% | 13.8 M/s |
| One native overload, 2,000,000 invocations | 32 thread-ID stripes | 11.47 ms | +677% | 174.4 M/s |
| Three prepared methods, 802,000 invocations | Uninstrumented | 3.12 ms | — | 256.7 M/s |
| Three prepared methods, 802,000 invocations | Existing monitor stripes | 8.48 ms | +164% | 94.5 M/s |
| Three prepared methods, 802,000 invocations | Rejected `System.Threading.Lock` experiment | 43.85 ms | +1,309% | 18.3 M/s |

The native test attached ReJIT without ETW or allocation capture. Both native builds reported all 18 million measured entries after the warm-up checkpoint and emitted a complete reading for the selected overload. Native median time dropped 92.1%. Every checkpoint still takes all stripe locks before reading totals. The prepared test used the same EventPipe allocation and checkpoint providers in all three targets and verified 9,624,000 entries, including warmups, with no reported source loss. The monitor implementation remains in production.

Build both native revisions and point `CODEORGANISM_BENCH_NATIVE_PREVIOUS` and `CODEORGANISM_BENCH_NATIVE_CURRENT` at their profiler DLLs. Both DLLs need to understand the scoped attach handshake. For the prepared comparison, build the fixtures with `EnableCallProbes=true` and set `CODEORGANISM_BENCH_PREPARED_PREVIOUS` and `CODEORGANISM_BENCH_PREPARED_CURRENT` to their `Workload.Console.dll` files. Run `dotnet test tests/CodeOrganism.Windows.Tests -c Release --filter FullyQualifiedName~CallCounterBenchmarks --logger "console;verbosity=detailed"` to get the raw timings and totals. These results describe tight entry loops on one machine. The cost in an application depends on the profiled methods and how often they run.
