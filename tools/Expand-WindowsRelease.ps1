[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$Archive,
    [Parameter(Mandatory)]
    [string]$Destination
)

$ErrorActionPreference = 'Stop'
$zip = Get-Item -LiteralPath $Archive
$checksum = (Get-Content -LiteralPath "$($zip.FullName).sha256" -Raw).TrimEnd()
$hash = (Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash
if ($checksum -ine "$hash  $($zip.Name)") { throw 'Release archive checksum mismatch.' }

$bundle = Join-Path $Destination $zip.BaseName
if (Test-Path -LiteralPath $bundle) { throw "Bundle directory already exists: $bundle" }
Expand-Archive -LiteralPath $zip.FullName -DestinationPath $Destination
if (-not (Test-Path -LiteralPath (Join-Path $bundle 'CodeOrganism.Host.exe') -PathType Leaf)) {
    throw 'The release archive has no host in the expected directory.'
}
(Resolve-Path -LiteralPath $bundle).ProviderPath
