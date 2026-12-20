# Run and package CodeOrganism for Windows

## Run the self-contained release

Download the ZIP and its matching `.zip.sha256` file from [GitHub Releases](https://github.com/Pikatoise/CodeOrganism/releases). Save them in the same folder. Open PowerShell in that folder and verify the archive before extracting it.

```powershell
$zip = 'CodeOrganism-0.1.0-win-x64.zip'
$expected = (Get-Content -LiteralPath "$zip.sha256" -Raw).Split(' ')[0]
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ine $expected) {
    throw 'Archive checksum mismatch.'
}
Expand-Archive -LiteralPath $zip -DestinationPath .
```

Open the extracted folder on Windows 11 x64 and double-click **Start CodeOrganism.cmd**. Keep the folder intact. The launcher opens a loopback URL in the default browser. If the browser does not open, copy the printed URL into Edge. The ZIP includes the .NET runtime, browser assets, connector and native profiler.

Select a running .NET 10 x64 target with diagnostics enabled. Click **Attach** and approve elevation for the CPU collector if Windows prompts you. Use **Detach** to leave the target running. Press Ctrl+C in the launcher window to stop the local host. See [Read the map](read-the-map.md) for profiling limits and [release verification](../validation/release-0.1.0.md) for the tested environments.

## Build the ZIP

Publishing the Windows x64 bundle compiles the native call profiler. In addition to the [quick-start tools](../../README.md#quick-start), install Visual Studio 2022 or later or its Build Tools with **Desktop development with C++**, the x64 MSVC toolset, a Windows 10 or 11 SDK, and the .NET Framework 4.8 SDK.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/Publish-WindowsRelease.ps1 -Version 0.1.0
```

The script creates the self-contained ZIP, SHA-256 file and release notes in `build/releases`. It publishes the host and connector into new directories and verifies both versions, the web assets and runtime notices. The GitHub workflow builds the profiler from source.

If a separate native step compiled the Release x64 profiler from the same checkout, pass `-ProfilerPath <path-to-CodeOrganism.Profiler.dll>` from a Visual Studio developer shell. The script uses `dumpbin.exe` to check the architecture and the `DllGetClassObject` export. Only use a trusted build because the profiler runs inside the target process.

## Build a framework-dependent folder

```powershell
dotnet publish src/CodeOrganism.Host -c Release -r win-x64 --self-contained false
```

Copy the entire `src/CodeOrganism.Host/bin/Release/net10.0/win-x64/publish` directory to a Windows 11 x64 machine with the **ASP.NET Core 10 Runtime** installed. Run `CodeOrganism.Host.exe` and open its printed URL in Edge. Keep `wwwroot`, `connector`, and both license files with the executable. The browser assets and diagnostic components run locally from the bundle.
