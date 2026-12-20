using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

if (args.Length != 1 || !Directory.Exists(args[0]))
{
    Console.Error.WriteLine("Pass the path to Roslyn's src/Compilers directory.");
    return 1;
}

var sources = new[] { "Core/Portable", "CSharp/Portable" }
    .SelectMany(folder => Directory.EnumerateFiles(Path.Combine(args[0], folder), "*.cs", SearchOption.AllDirectories))
    .Order(StringComparer.Ordinal).Select(File.ReadAllText).ToArray();
var references = ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!)
    .Split(Path.PathSeparator).Select(path => MetadataReference.CreateFromFile(path)).ToArray();
var options = new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, concurrentBuild: false);
Console.WriteLine($"PID {Environment.ProcessId} | {sources.Length} files | Ctrl+C to stop");
while (true)
{
    foreach (var batch in sources.Chunk(80))
    {
        var trees = batch.Select(source => CSharpSyntaxTree.ParseText(source)).ToArray();
        var compilation = CSharpCompilation.Create("Analysis", trees, references, options);
        // Partial source sets intentionally include unresolved dependencies.
        _ = compilation.GetDiagnostics();
        // Compile independent source units without executing the emitted code.
        var standalone = trees.Where(tree => !compilation.GetSemanticModel(tree).GetDiagnostics()
            .Any(diagnostic => diagnostic.Severity == DiagnosticSeverity.Error)).ToArray();
        if (standalone.Length > 0)
            compilation.RemoveAllSyntaxTrees().AddSyntaxTrees(standalone).Emit(Stream.Null);
    }
    Console.WriteLine("Analysis pass complete");
}
