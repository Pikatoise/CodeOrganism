[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$')]
    [string]$Version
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
    dotnet publish (Join-Path $root 'src/CodeOrganism.Host') -c Release -r win-x64 --self-contained true -o $bundle "-p:Version=$Version"
    if ($LASTEXITCODE -ne 0) { throw 'Windows release publish failed.' }

    foreach ($file in @(
        'CodeOrganism.Host.exe', 'hostfxr.dll', 'coreclr.dll', 'wwwroot/index.html',
        'connector/CodeOrganism.Connector.DotNet.exe', 'connector/coreclr.dll',
        'connector/CodeOrganism.Profiler.dll', 'connector/amd64/KernelTraceControl.dll',
        'Start CodeOrganism.cmd', 'LICENSE', 'THIRD-PARTY-NOTICES.md',
        'licenses/Microsoft.NETCore.App/LICENSE.txt', 'licenses/Microsoft.NETCore.App/THIRD-PARTY-NOTICES.txt',
        'licenses/Microsoft.AspNetCore.App/LICENSE.txt', 'licenses/Microsoft.AspNetCore.App/THIRD-PARTY-NOTICES.txt'
    )) {
        if (-not (Test-Path -LiteralPath (Join-Path $bundle $file) -PathType Leaf)) {
            throw "Missing release file: $file"
        }
    }

    @"
# CodeOrganism $Version for Windows x64

Extract the entire archive on Windows 11 x64 and run **Start CodeOrganism.cmd**.
The bundle includes the .NET runtime, local web assets, the connector and the
native call profiler. Press Ctrl+C in the launcher window to stop collection.

The Windows CPU collector may ask for elevation when you attach. Native call
profiling covers eligible CoreCLR .NET 10 x64 methods. After native profiling,
CoreCLR may require a fresh target process for another profiler attach.

The SHA-256 file applies to $name.zip.
"@ | Set-Content -LiteralPath $notes -Encoding utf8
    Copy-Item -LiteralPath $notes -Destination (Join-Path $bundle 'RELEASE-NOTES.md')

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($bundle, $archive, [IO.Compression.CompressionLevel]::Optimal, $true)
    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $name.zip" | Set-Content -LiteralPath $checksum -Encoding ascii
    Move-Item -LiteralPath $archive, $checksum, $notes -Destination $output -Force
    Write-Output (Join-Path $output "$name.zip")
}
finally {
    $resolvedStaging = (Resolve-Path -LiteralPath $staging).ProviderPath
    if ((Split-Path -Parent $resolvedStaging) -eq $output) {
        Remove-Item -LiteralPath $resolvedStaging -Recurse -Force
    }
}
