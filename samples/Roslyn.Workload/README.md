# Roslyn profiling workload

Run from the CodeOrganism root with Git and the .NET 10 SDK or a compatible later SDK. Use an empty checkout destination.

```powershell
git clone --filter=blob:none --sparse https://github.com/dotnet/roslyn.git build/roslyn
git -C build/roslyn sparse-checkout set src/Compilers/Core/Portable src/Compilers/CSharp/Portable
git -C build/roslyn checkout 73470d978c7389401c92365a7161ebe6efef58ba
dotnet run --project samples/Roslyn.Workload -c Release -- build/roslyn/src/Compilers
```

Start [CodeOrganism](../../README.md#quick-start), attach to the printed PID with CPU and allocations enabled, then choose Combined. Expand Microsoft.CodeAnalysis.CSharp and Microsoft.CodeAnalysis under Groups. Pause early to keep the number of visible methods manageable. Select Top methods and Focus to explore a particular branch. Detach and stop the workload with Ctrl+C. It continuously consumes CPU and memory until stopped.

The sample uses Microsoft.CodeAnalysis.CSharp 5.0.0 to parse 2,088 [Roslyn source files](https://github.com/dotnet/roslyn/tree/73470d978c7389401c92365a7161ebe6efef58ba/src/Compilers) in batches of 80, request diagnostics and attempt emission for a subset. Missing dependencies are expected in partial compilations. No output assembly is executed. This measures the compiler API workload, not a complete Roslyn build or a benchmark.

The README flame graph uses a separate three-second dotnet-trace capture with the dotnet-sampled-thread-time profile, converted with [convert-nettrace](../../docs/guides/investigation.md#open-a-stack-profile). To fit the importer, we took 75 consecutive positive-duration intervals starting at index 80 on the busy thread after excluding stacks with only the four process/thread wrapper frames. We removed those wrappers, retained elapsed weights and shortened names to type and method without signatures. Abbreviated labels can coincide. Thread time is distinct from ETW CPU time.
