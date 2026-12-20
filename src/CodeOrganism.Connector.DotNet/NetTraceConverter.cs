using System.Text.Json;
using Microsoft.Diagnostics.Symbols;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Etlx;
using Microsoft.Diagnostics.Tracing.Stacks;
using Microsoft.Diagnostics.Tracing.Stacks.Formats;

namespace CodeOrganism.Connector.DotNet;

// Trace parsing is an explicit local CLI operation. The web host never accepts a trace or a file path.
internal static class NetTraceConverter
{
    public static void Convert(string input, string output)
    {
        if (File.Exists(output)) throw new IOException("The output file already exists. Choose a new file.");
        if (!input.EndsWith(".nettrace", StringComparison.OrdinalIgnoreCase) ||
            !output.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Use a .nettrace input and a .json output.");
        using var source = File.OpenRead(input);
        Span<byte> signature = stackalloc byte[8];
        if (source.Length is < 16 or > 64 * 1024 * 1024)
            throw new InvalidDataException("Choose a non-empty EventPipe trace of up to 64 MiB.");
        source.ReadExactly(signature);
        if (!signature.SequenceEqual("Nettrace"u8)) throw new InvalidDataException("Invalid EventPipe file header.");

        var scratch = Directory.CreateTempSubdirectory("codeorganism-trace-");
        try
        {
            var etlx = Path.Combine(scratch.FullName, "trace.etlx");
            var json = Path.Combine(scratch.FullName, "trace.speedscope.json");
            var options = new TraceLogOptions
            {
                LocalSymbolsOnly = true, ContinueOnError = false, MaxEventCount = 1_000_000,
                ShouldResolveSymbols = _ => false
            };
            TraceLog.CreateFromEventPipeDataFile(input, etlx, options);
            using var log = new TraceLog(etlx);
            if (log.Truncated || log.EventsLost > 0)
                throw new InvalidDataException("The trace has missing events. Capture a shorter interval.");
            using var symbols = new SymbolReader(TextWriter.Null, scratch.FullName)
            {
                Options = SymbolReaderOptions.CacheOnly | SymbolReaderOptions.NoNGenSymbolCreation
            };
            var stacks = new MutableTraceEventStackSource(log) { OnlyManagedCodeStacks = true };
            var computer = new SampleProfilerThreadTimeComputer(log, symbols);
            computer.GenerateThreadTimeStacks(stacks);
            if (stacks.SampleIndexLimit == 0)
                throw new InvalidDataException("No managed samples. Collect the dotnet-sampled-thread-time profile.");
            SpeedScopeStackSourceWriter.WriteStackViewAsJson(stacks, json);
            if (new FileInfo(json).Length > 8 * 1024 * 1024)
                throw new InvalidDataException("The converted profile exceeds 8 MiB. Capture a shorter interval.");
            using var document = JsonDocument.Parse(File.ReadAllBytes(json));
            if (document.RootElement.GetProperty("profiles").GetArrayLength() is 0 or > 256 ||
                document.RootElement.GetProperty("shared").GetProperty("frames").GetArrayLength() > 4_096)
                throw new InvalidDataException("Choose a smaller trace with sampled managed stacks.");
            File.Copy(json, output, overwrite: false);
        }
        finally
        {
            scratch.Delete(recursive: true);
        }
    }
}
