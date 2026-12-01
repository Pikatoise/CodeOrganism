using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;

namespace CodeOrganism.Connector.DotNet;

internal sealed record ModuleIdentity(string Name, string Version, string Culture, string PublicKeyToken,
    Guid Mvid, int Methods, IReadOnlyDictionary<int, int> GenericArities)
{
    internal static ModuleIdentity? Read(string path)
    {
        if (!Path.IsPathFullyQualified(path) || path.StartsWith("//", StringComparison.Ordinal) ||
            path.StartsWith(@"\\", StringComparison.Ordinal)) return null;
        try
        {
            using var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var pe = new PEReader(stream, PEStreamOptions.PrefetchMetadata);
            if (!pe.HasMetadata) return null;
            var metadata = pe.GetMetadataReader();
            if (!metadata.IsAssembly || metadata.MethodDefinitions.Count > 100_000) return null;
            var mvid = metadata.GetGuid(metadata.GetModuleDefinition().Mvid);
            var assembly = metadata.GetAssemblyDefinition();
            var name = metadata.GetString(assembly.Name);
            var culture = metadata.GetString(assembly.Culture);
            if (mvid == Guid.Empty || name.Length is < 1 or > 512 || culture.Length > 64) return null;
            var strongName = new AssemblyName();
            if (!assembly.PublicKey.IsNil)
                strongName.SetPublicKey(metadata.GetBlobBytes(assembly.PublicKey));
            var publicKeyToken = Convert.ToHexString(strongName.GetPublicKeyToken() ?? []);
            var generics = new Dictionary<int, int>();
            foreach (var handle in metadata.MethodDefinitions)
            {
                var arity = metadata.GetMethodDefinition(handle).GetGenericParameters().Count;
                if (arity > 0) generics.Add(MetadataTokens.GetRowNumber(handle), arity);
            }
            return new(name, assembly.Version.ToString(), culture, publicKeyToken, mvid,
                metadata.MethodDefinitions.Count, generics);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or BadImageFormatException or ArgumentException)
        {
            return null;
        }
    }
}
