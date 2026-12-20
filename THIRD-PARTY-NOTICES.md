# Third-Party Notices

The browser bundle uses [@bufbuild/protobuf 2.17.0](https://github.com/bufbuild/protobuf-es/tree/v2.17.0) for pprof wire encoding. The [Apache 2.0 and BSD 3-Clause notices](licenses/protobuf-es.txt) accompany the Windows and Docker distributions.

The Windows x64 distribution includes the following .NET Foundation components under the MIT license below.

- [TraceEvent and FastSerialization](https://github.com/microsoft/perfview/blob/main/LICENSE.TXT), distributed in `Microsoft.Diagnostics.Tracing.TraceEvent`.
- [Microsoft.Diagnostics.NETCore.Client](https://github.com/dotnet/diagnostics/blob/main/LICENSE.TXT).
- [Microsoft.Extensions.DependencyInjection.Abstractions and Microsoft.Extensions.Logging.Abstractions](https://github.com/dotnet/runtime/blob/main/LICENSE.TXT).

`connector/amd64/KernelTraceControl.dll` is a Microsoft Windows Performance Toolkit component. The Windows SDK terms govern redistribution of that binary. [Microsoft Windows SDK license](https://github.com/microsoft/win32metadata/blob/main/licenses/sdk_license.txt)

The self-contained bundle includes the .NET and ASP.NET Core runtimes. Their licenses and notices ship in the `licenses` directory. A framework-dependent publish uses a separately installed ASP.NET Core runtime.

## MIT License

Copyright (c) .NET Foundation and Contributors

All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
