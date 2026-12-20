using System.Diagnostics;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Loader;
using System.Text.Json;

namespace CodeOrganism.Workload;

public static class NativeProfilerScenario
{
    private static int sink;

    public static async Task<int> RunAsync()
    {
        await ExerciseAsync(1_000);
        Console.WriteLine(JsonSerializer.Serialize(new { pid = Environment.ProcessId, ready = true }));
        while (await Console.In.ReadLineAsync() is { } line)
        {
            if (line == "scope")
            {
                var method = typeof(NativeProfilerScenario).GetMethod(nameof(ScopedNative),
                    BindingFlags.NonPublic | BindingFlags.Static, [typeof(int)])!;
                Console.WriteLine(JsonSerializer.Serialize(new { mvid = method.Module.ModuleVersionId, token = $"0x{method.MetadataToken:X8}" }));
                continue;
            }
            if (line == "unload")
            {
                var weak = LoadCollectible();
                for (var attempt = 0; attempt < 10 && weak.IsAlive; attempt++)
                {
                    GC.Collect();
                    GC.WaitForPendingFinalizers();
                }
                Console.WriteLine(JsonSerializer.Serialize(new { unloaded = !weak.IsAlive }));
                continue;
            }
            if (line.StartsWith("bench:", StringComparison.Ordinal) &&
                int.TryParse(line.AsSpan(6), out var entries) && entries is >= 1 and <= 5_000_000)
            {
                var elapsedMs = MeasureEntries(entries);
                Console.WriteLine(JsonSerializer.Serialize(new { entries = 4 * entries, elapsedMs }));
                continue;
            }
            if (!int.TryParse(line, out var iterations) || iterations is < 1 or > 1_000_000)
                return 2;

            var start = Stopwatch.GetTimestamp();
            await ExerciseAsync(iterations);
            Console.WriteLine(JsonSerializer.Serialize(new { iterations, elapsedMs = Stopwatch.GetElapsedTime(start).TotalMilliseconds }));
        }
        return 0;
    }

    private static double MeasureEntries(int iterations)
    {
        var start = Stopwatch.GetTimestamp();
        Parallel.For(0, 4, _ =>
        {
            var sum = 0;
            for (var i = 0; i < iterations; i++) sum += ScopedNative(i);
            Interlocked.Add(ref sink, sum);
        });
        return Stopwatch.GetElapsedTime(start).TotalMilliseconds;
    }

    private static async Task ExerciseAsync(int iterations)
    {
        Parallel.For(0, 4, _ =>
        {
            for (var i = 0; i < iterations; i++)
            {
                RecursiveNative(2);
                CatchNative(i);
                Interlocked.Add(ref sink, GenericNative(i) + InlineNative(i));
                Interlocked.Add(ref sink, ScopedNative(i) + ScopedNative((long)i) + ScopedNative((long)i + 1));
            }
        });
        Interlocked.Add(ref sink, await AsyncNative());
        foreach (var value in IteratorNative()) Interlocked.Add(ref sink, value);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void RecursiveNative(int depth)
    {
        if (depth > 0) RecursiveNative(depth - 1);
        GC.KeepAlive(depth);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void CatchNative(int iteration)
    {
        if (iteration % 100 != 0) return;
        try { ThrowNative(); }
        catch (InvalidOperationException) { }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void ThrowNative() => throw new InvalidOperationException("Expected profiler fixture exception.");

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static T GenericNative<T>(T value) => value;

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private static int InlineNative(int value) => value & 7;

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static int ScopedNative(int value) => value & 7;

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static int ScopedNative(long value) => (int)value & 7;

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static async Task<int> AsyncNative()
    {
        await Task.Yield();
        return 1;
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static IEnumerable<int> IteratorNative()
    {
        yield return 1;
        yield return 2;
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static WeakReference LoadCollectible()
    {
        var context = new AssemblyLoadContext("Profiler validation", isCollectible: true);
        var assembly = context.LoadFromAssemblyPath(typeof(NativeProfilerScenario).Assembly.Location);
        assembly.GetType(typeof(NativeProfilerScenario).FullName!)!.GetMethod(nameof(CollectibleNative))!.Invoke(null, null);
        context.Unload();
        return new WeakReference(context);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    public static void CollectibleNative() => Interlocked.Increment(ref sink);
}
