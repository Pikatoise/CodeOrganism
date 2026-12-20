using CodeOrganism.Protocol;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Parsers;
using Microsoft.Diagnostics.Tracing.Parsers.Clr;
using Microsoft.Diagnostics.Tracing.Session;

namespace CodeOrganism.Connector.DotNet;

public sealed class ManagedCodeIndex
{
    private readonly object gate = new();
    private readonly SortedList<ulong, (ulong End, CpuMethod Method)> methods = new();
    private readonly Dictionary<long, (string Name, string? Library, string Path, Lazy<ModuleIdentity?> Identity)> modules = new();
    private volatile bool truncated;
    public bool Truncated => truncated;

    internal void Track(TraceEventSession trace, TraceEventDispatcher source, int pid, CancellationToken stop)
    {
        var runtime = source.Clr;
        runtime.LoaderModuleLoad += IndexModule;
        runtime.LoaderModuleUnload += data =>
        {
            if (data.ProcessID == pid) RemoveModule(data.ModuleID);
        };
        runtime.MethodLoadVerbose += IndexMethod;
        runtime.MethodUnloadVerbose += data =>
        {
            if (data.ProcessID == pid) RemoveMethod((ulong)data.MethodStartAddress, data.MethodID);
        };
        var rundown = new ClrRundownTraceEventParser(source);
        rundown.LoaderModuleDCStart += IndexModule;
        rundown.MethodDCStartVerbose += IndexMethod;
        var options = new TraceEventProviderOptions { ProcessIDFilter = [pid] };
        trace.EnableProvider(ClrTraceEventParser.ProviderGuid, TraceEventLevel.Verbose,
            (ulong)(ClrTraceEventParser.Keywords.Jit | ClrTraceEventParser.Keywords.Loader), options);
        trace.EnableProvider(ClrRundownTraceEventParser.ProviderGuid, TraceEventLevel.Verbose,
            (ulong)(ClrRundownTraceEventParser.Keywords.Jit | ClrRundownTraceEventParser.Keywords.Loader |
                ClrRundownTraceEventParser.Keywords.StartEnumeration), options);

        void IndexModule(ModuleLoadUnloadTraceData data)
        {
            if (data.ProcessID == pid) AddModule(data.ModuleID, data.ModuleILPath);
        }

        void IndexMethod(MethodLoadUnloadVerboseTraceData data)
        {
            if (stop.IsCancellationRequested || data.ProcessID != pid || data.MethodSize <= 0) return;
            AddMethod((ulong)data.MethodStartAddress, data.MethodSize,
                new(data.ModuleID, data.MethodID, data.MethodName, data.MethodNamespace, data.MethodSignature,
                    MetadataToken: data.MethodToken));
        }
    }

    public void AddModule(long id, string path)
    {
        if (string.IsNullOrEmpty(path)) return;
        path = path.Replace('\\', '/');
        var library = path.Contains("/dotnet/shared/", StringComparison.OrdinalIgnoreCase) ? "framework"
            : path.Contains("/.nuget/packages/", StringComparison.OrdinalIgnoreCase) ? "third-party" : null;
        lock (gate)
        {
            if (modules.TryGetValue(id, out var module) && module.Path == path) return;
            if (modules.Count < 2_000 || modules.ContainsKey(id))
                modules[id] = (Path.GetFileNameWithoutExtension(path), library, path, new(() => ModuleIdentity.Read(path)));
            else
                truncated = true;
        }
    }

    internal MethodIdentity? Identity(CpuMethod method)
    {
        if ((method.MetadataToken & unchecked((int)0xff000000)) != 0x06000000 ||
            method.TypeName.Length is < 1 or > 512 || method.Name.Length is < 1 or > 512 ||
            method.Signature.Length is < 1 or > 1_024)
            return null;
        Lazy<ModuleIdentity?> metadata;
        lock (gate)
        {
            if (!modules.TryGetValue(method.ModuleId, out var module)) return null;
            metadata = module.Identity;
        }
        var identity = metadata.Value;
        var row = method.MetadataToken & 0xffffff;
        return identity is not null && row > 0 && row <= identity.Methods
            ? new(identity.Name, identity.Version, identity.Culture, identity.PublicKeyToken, identity.Mvid,
                method.MetadataToken, method.TypeName, method.Name, method.Signature, identity.GenericArities.GetValueOrDefault(row))
            : null;
    }

    public void RemoveModule(long id)
    {
        lock (gate)
        {
            modules.Remove(id);
            for (var index = methods.Count - 1; index >= 0; index--)
                if (methods.Values[index].Method.ModuleId == id) methods.RemoveAt(index);
        }
    }

    public void AddMethod(ulong address, int size, CpuMethod method)
    {
        if (size <= 0) return;
        lock (gate)
        {
            if (methods.Count >= 32_768 && !methods.ContainsKey(address))
                truncated = true;
            else
                methods[address] = (address + (ulong)size, method);
        }
    }

    public void RemoveMethod(ulong address, long id)
    {
        lock (gate)
        {
            if (methods.TryGetValue(address, out var range) && range.Method.MethodId == id)
                methods.Remove(address);
        }
    }

    public CpuMethod? Resolve(ulong address)
    {
        lock (gate)
        {
            var left = 0;
            var right = methods.Count;
            while (left < right)
            {
                var middle = left + (right - left) / 2;
                if (methods.Keys[middle] <= address) left = middle + 1;
                else right = middle;
            }

            if (left == 0 || address >= methods.Values[left - 1].End) return null;
            var range = methods.Values[left - 1];
            if (!modules.TryGetValue(range.Method.ModuleId, out var module) || module.Name == range.Method.ModuleName)
                return range.Method;

            var resolved = range.Method with { ModuleName = module.Name, Library = module.Library };
            methods[methods.Keys[left - 1]] = (range.End, resolved);
            return resolved;
        }
    }

    public CpuMethod? FindMethod(long methodId)
    {
        lock (gate)
        {
            foreach (var range in methods.Values)
            {
                if (range.Method.MethodId != methodId) continue;
                return modules.TryGetValue(range.Method.ModuleId, out var module)
                    ? range.Method with { ModuleName = module.Name, Library = module.Library }
                    : range.Method;
            }
            return null;
        }
    }
}
