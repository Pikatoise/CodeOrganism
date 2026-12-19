# Package CodeOrganism for Windows

Publishing the Windows x64 bundle compiles the native call profiler. In addition to the [quick-start tools](../../README.md#quick-start), install Visual Studio 2022 or later or its Build Tools with **Desktop development with C++**, the x64 MSVC toolset, a Windows 10 or 11 SDK, and the .NET Framework 4.8 SDK.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools/Publish-WindowsRelease.ps1 -Version 0.1.0
```

The script creates the self-contained ZIP, SHA-256 file and release notes in `build/releases`. To verify a downloaded ZIP, run `Get-FileHash -Algorithm SHA256 -LiteralPath <zip-path>` and compare the result with the accompanying SHA-256 file.

For a framework-dependent publish:

```powershell
dotnet publish src/CodeOrganism.Host -c Release -r win-x64 --self-contained false
```

Copy the entire `src/CodeOrganism.Host/bin/Release/net10.0/win-x64/publish` directory to a Windows 11 x64 machine with the **ASP.NET Core 10 Runtime** installed. Run `CodeOrganism.Host.exe` and open its printed URL in Edge. Keep `wwwroot`, `connector`, and both license files with the executable. The browser assets and diagnostic components run locally from the bundle.

To start the self-contained bundle on Windows 11 x64, extract the entire ZIP and double-click **Start CodeOrganism.cmd**. The launcher opens the loopback URL in the default browser. Press Ctrl+C in the launcher window to stop collection and exit. The ZIP includes the .NET runtime, web assets, connector, and native profiler.
