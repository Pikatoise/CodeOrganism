using System.Text.Json;

namespace CodeOrganism.Workload;

public static class WaitScenario
{
    public static async Task<int> RunAsync()
    {
        Console.WriteLine(JsonSerializer.Serialize(new { pid = Environment.ProcessId, ready = true }));
        while (await Console.In.ReadLineAsync() is { } command)
        {
            if (command == "wait")
                await Task.Delay(1_250);
            else if (command == "contend")
                Contend();
            else if (command == "pool")
                await Task.WhenAll(Enumerable.Range(0, 16).Select(_ => Task.Run(static () => Thread.Sleep(5))));
            else if (command == "gc")
                GC.Collect(2, GCCollectionMode.Forced, blocking: true);
            else
                return 2;
            Console.WriteLine(JsonSerializer.Serialize(new { completed = command }));
        }
        return 0;
    }

    private static void Contend()
    {
        var monitor = new object();
        var threads = new Thread[8];
        lock (monitor)
        {
            for (var i = 0; i < threads.Length; i++)
            {
                threads[i] = new Thread(() =>
                {
                    lock (monitor) { }
                });
                threads[i].Start();
            }
            Thread.Sleep(500);
        }
        foreach (var thread in threads) thread.Join();
    }
}
