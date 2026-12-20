[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$')]
    [string]$Version,
    [ValidateScript({ (Test-Path -LiteralPath $_ -PathType Leaf) -and [IO.Path]::GetFileName($_) -eq 'CodeOrganism.Profiler.dll' })]
    [string]$ProfilerPath
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$name = "CodeOrganism-$Version-win-x64"
$output = [IO.Path]::GetFullPath((Join-Path $root 'build/releases'))
$staging = Join-Path $output ([Guid]::NewGuid().ToString('N'))
$bundle = Join-Path $staging $name
$archive = Join-Path $staging "$name.zip"
$checksum = Join-Path $staging "$name.zip.sha256"
$notes = Join-Path $staging "$name.md"

New-Item -ItemType Directory -Path $bundle -Force | Out-Null
try {
    # Publish into a fresh directory so an old dependency cannot leak into a newer release.
    $connector = Join-Path $staging 'connector'
    $properties = @("-p:Version=$Version", "-p:ConnectorPublish=$connector",
        '-p:CopyOutputSymbolsToPublishDirectory=false', '-p:PublishReferencesSymbols=false')
    if ($ProfilerPath) {
        $profiler = (Resolve-Path -LiteralPath $ProfilerPath).ProviderPath
        $dumpbin = Get-Command dumpbin.exe -CommandType Application -ErrorAction SilentlyContinue
        if (-not $dumpbin) { throw 'Use a Visual Studio developer shell with dumpbin.exe to validate -ProfilerPath.' }
        $headers = & $dumpbin.Source /nologo /headers /exports $profiler
        if ($LASTEXITCODE -ne 0 -or -not ($headers -match '^\s*8664\s+.*\(x64\)') -or
            -not ($headers -cmatch '^\s*\d+\s+[0-9A-Fa-f]+\s+[0-9A-Fa-f]+\s+DllGetClassObject\s*$')) {
            throw 'Expected a Windows x64 native profiler exporting DllGetClassObject.'
        }
        $properties += "-p:ProfilerBinary=$profiler"
    }
    dotnet publish (Join-Path $root 'src/CodeOrganism.Host') -c Release -r win-x64 --self-contained true -o $bundle @properties
    if ($LASTEXITCODE -ne 0) { throw 'Windows release publish failed.' }

    foreach ($file in @(
        'CodeOrganism.Host.exe', 'hostfxr.dll', 'coreclr.dll', 'wwwroot/index.html',
        'CodeOrganism.Host.runtimeconfig.json', 'connector/CodeOrganism.Connector.DotNet.runtimeconfig.json',
        'connector/CodeOrganism.Connector.DotNet.exe', 'connector/hostfxr.dll', 'connector/coreclr.dll',
        'connector/CodeOrganism.Profiler.dll', 'connector/amd64/KernelTraceControl.dll',
        'Start CodeOrganism.cmd', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'licenses/protobuf-es.txt',
        'licenses/Microsoft.NETCore.App/LICENSE.txt', 'licenses/Microsoft.NETCore.App/THIRD-PARTY-NOTICES.txt',
        'licenses/Microsoft.AspNetCore.App/LICENSE.txt', 'licenses/Microsoft.AspNetCore.App/THIRD-PARTY-NOTICES.txt'
    )) {
        if (-not (Test-Path -LiteralPath (Join-Path $bundle $file) -PathType Leaf)) {
            throw "Missing release file: $file"
        }
    }
    foreach ($assembly in @('CodeOrganism.Host.dll', 'connector/CodeOrganism.Connector.DotNet.dll')) {
        $product = [Diagnostics.FileVersionInfo]::GetVersionInfo((Join-Path $bundle $assembly)).ProductVersion
        if ($product.Split('+')[0] -ne $Version) { throw "Unexpected version of ${assembly}: $product" }
    }
    foreach ($extension in @('js', 'css')) {
        $files = Get-ChildItem -LiteralPath (Join-Path $bundle 'wwwroot/assets') -Filter "*.$extension" -File
        if (-not $files) { throw "The browser bundle has no $extension assets." }
    }

    @"
# CodeOrganism $Version for Windows x64

## Get started

1. Download **$name.zip** and compare its SHA-256 hash with **$name.zip.sha256**.
2. Extract the entire ZIP on Windows 11 x64 and run **Start CodeOrganism.cmd**.
   It opens a local map in your default browser. The runtime and the web assets are included.
3. Choose a running .NET 10 x64 process with diagnostics enabled and select **Attach**.
   Windows may ask for elevation for CPU sampling. Select **Detach** to leave the target running.
4. Press Ctrl+C in the launcher window to stop the local host.

## What's included

- Explore CPU and allocation hotspots, scoped method entry counts, runtime counters and GC pauses.
- Investigate callers, callees, timelines and sampled stacks. Compare windows and save bounded local recordings.
- Open speedscope and pprof profiles offline. Use the bundled connector's **convert-nettrace** command for EventPipe traces.

## Scope and limitations

Sampling estimates activity. Exact call counts require eligible methods and complete coverage.
Native profiling changes instrumented code, can add overhead and may require restarting the target
before another profiler can attach. Review names and paths in saved profiles before sharing them.

See the [investigation guide](https://github.com/Pikatoise/CodeOrganism/blob/v$Version/docs/guides/investigation.md)
and [Linux and Docker instructions](https://github.com/Pikatoise/CodeOrganism/blob/v$Version/docs/guides/linux-docker.md).
"@ | Set-Content -LiteralPath $notes -Encoding utf8
    Copy-Item -LiteralPath $notes -Destination (Join-Path $bundle 'RELEASE-NOTES.md')

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($bundle, $archive, [IO.Compression.CompressionLevel]::Optimal, $true)
    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $name.zip" | Set-Content -LiteralPath $checksum -Encoding ascii
    foreach ($item in @($archive, $checksum, $notes)) {
        $resolved = (Resolve-Path -LiteralPath $item).ProviderPath
        if ((Split-Path -Parent $resolved) -ne $staging) { throw 'Unexpected staging path.' }
        Move-Item -LiteralPath $resolved -Destination $output -Force
    }
    Write-Output (Join-Path $output "$name.zip")
}
finally {
    $resolvedStaging = (Resolve-Path -LiteralPath $staging).ProviderPath
    if ((Split-Path -Parent $resolvedStaging) -eq $output) {
        Remove-Item -LiteralPath $resolvedStaging -Recurse -Force
    }
}
