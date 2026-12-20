# CodeOrganism project site

From the repository root run `node site/build.mjs` with Node.js 24 or later. No dependencies are required. Serve `build/pages` locally, for example with `python -m http.server 8080 --bind 127.0.0.1 --directory build/pages`. Check both / and /ru/. Only the generated output belongs on Pages.

The canonical base is https://pikatoise.github.io/CodeOrganism/. The workflow validates builds on relevant pull requests and pushes. Deployment is opt-in. After repository owner approval, select GitHub Actions as the Pages source, set the repository variable `PAGES_ENABLED` to `true` and run Project site from master. Subsequent site or asset changes on master will deploy automatically. Verify both language routes, sitemap, images and GitHub links before adding the homepage to About and the READMEs. No root robots.txt is managed by this project.

## Proposed GitHub settings

On 2026-12-20 the public repository had no homepage, topics, custom social image or Pages deployment. Its description was “A live runtime map for understanding application performance”. The following are proposals only.

- About — Interactive runtime map for .NET applications. Visualize CPU hotspots, memory allocations and method calls in real time.
- Add topics — `dotnet`, `profiler`, `performance`, `diagnostics`, `visualization`, `profiling`, `csharp`, `memory-profiling`, `cpu-profiling`, `eventpipe`. No removals.
- Social Preview — [1280 × 640 PNG](../docs/assets/social.png). The site also uses a [Russian card](../docs/assets/social-ru.png).

## Search and comparison notes

Public web search sample, 2026-12-20. Queries are hypotheses, with no volume, ranking or AI recommendation measurements.

| Intent | English query | Russian query | Destination and evidence |
| --- | --- | --- | --- |
| Identify the project | CodeOrganism Pikatoise .NET profiler | CodeOrganism Pikatoise профилировщик .NET | Name the ecosystem and category in the header. [EN](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/profilers) and [RU](https://learn.microsoft.com/ru-ru/dotnet/core/diagnostics/profilers) results also cover general profiling tools. |
| Investigate CPU | open source .NET profiler inspect CPU hot paths PerfView github | профилировщик .NET как найти горячие методы процессора dotTrace | Show PreLex and Focus in the gallery. [PerfView](https://github.com/Microsoft/perfview/blob/main/README.md) leads with CPU and memory investigations. [dotTrace](https://www.jetbrains.com/help/profiler/Starting_Local_Profiling_Session.html) explains attaching and its mode limitations. |
| Get a first trace | dotnet trace collect process id | как подключиться к процессу .NET | Quick start covers diagnostics, permissions and detach. [dotnet-trace](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace) collects by PID. |
| Explore an existing profile | speedscope drag drop local | как открыть профиль speedscope | FAQ and [investigation guide](../docs/guides/investigation.md#open-a-stack-profile) identify the file workflow. [speedscope](https://github.com/jlfwong/speedscope) starts from opening a file. |

The last two Russian phrases are proposed localizations, not independently measured queries. The first screen and FAQ explain what must be running, how observations reach the browser and why a repository alone cannot produce a runtime map. The Linux caveat is linked to the [platform guide](../docs/guides/linux-docker.md).
