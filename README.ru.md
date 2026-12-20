<p align="center"><a href="README.md">English</a> · <strong>Русский</strong></p>

<h1 align="center"><img src="docs/assets/codeorganism-128.png" width="46" height="46" align="absmiddle" alt=""> CodeOrganism</h1>

<p align="center">Находите горячие методы и всплески выделения памяти на живой карте .NET-приложения.</p>

<p align="center"><a href="https://github.com/Pikatoise/CodeOrganism/releases/latest"><img src="https://img.shields.io/badge/%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C-Windows_x64-087F73?style=for-the-badge" alt="Скачать · Windows x64"></a></p>

<p align="center">
  <a href="https://github.com/Pikatoise/CodeOrganism/actions/workflows/windows-ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Pikatoise/CodeOrganism/windows-ci.yml?branch=master&amp;style=flat-square&amp;label=CI" alt="Проверки релиза"></a>
  <a href="https://github.com/Pikatoise/CodeOrganism/releases/latest"><img src="https://img.shields.io/github/v/release/Pikatoise/CodeOrganism?style=flat-square" alt="Последний релиз"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748B?style=flat-square" alt="Лицензия MIT"></a>
</p>

<p align="center"><a href="https://pikatoise.github.io/CodeOrganism/ru/">Сайт</a> · <a href="#быстрый-старт">Быстрый старт</a> · <a href="#скриншоты">Скриншоты</a> · <a href="#документация">Документация</a></p>

[![Методы Roslyn и связи из стеков вызовов на карте .NET в режиме Combined](docs/assets/runtime-map.png)](docs/assets/runtime-map.png)

Крупный план работы [Roslyn](https://github.com/dotnet/roslyn) при анализе собственных исходников на C#. Раскройте модуль, чтобы увидеть отдельные методы.

## О проекте

CodeOrganism — локальный профилировщик .NET для разработчиков. Подключитесь к процессу, воспроизведите замедление и приостановите карту, чтобы изучить методы, которые работали одновременно. Коннектор передаёт измерения локальному серверу, а интерфейс открывается в браузере.

В Windows поддерживаются процессы .NET 10 на Windows 11 x64. [Коннектор для Linux](docs/guides/linux-docker.md) показывает загрузку CPU всем процессом и типы объектов по выборкам аллокаций. Для методов, скомпилированных JIT, можно включить сбор выборок CPU.

## Возможности

- **CPU, память и вызовы.** Находите горячие методы, отслеживайте выделение управляемой памяти и считайте входы в методы с включённым отслеживанием. В режиме Combined видны все доступные сигналы.
- **Поиск причин.** Изучайте вызывающие и вызываемые методы, последние интервалы на шкале времени, горячие пути и Flame Graph.
- **Сравнение и экспорт.** Сравнивайте интервалы и снимки, сохраняйте изображения карты и выборки стеков, воспроизводите локальные записи ограниченной длительности.
- **Анализ файлов.** Открывайте speedscope и pprof, выбирайте поток или метрику и изучайте вес каждого пути. Встроенный коннектор умеет [конвертировать трассы EventPipe](docs/guides/investigation.md#open-a-stack-profile).
- **Собственные коннекторы.** Передавайте наблюдения через Connector v1 с помощью C# SDK или HTTP. Есть примеры на PowerShell, C# и Node.js.

## Технологии

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://skillicons.dev/icons?i=dotnet,cs,cpp,ts,vite,docker&amp;theme=dark&amp;perline=6">
  <img src="https://skillicons.dev/icons?i=dotnet,cs,cpp,ts,vite,docker&amp;theme=light&amp;perline=6" alt=".NET, C#, C++, TypeScript, Vite и Docker">
</picture>

## Как читать карту

В Windows время CPU оценивается по выборкам стеков ETW, а скорость выделения управляемой памяти — по событиям EventPipe. Линия показывает связь в стеке или зарегистрированный вызов. Точное число входов доступно только для отслеживаемых методов в полных интервалах измерения. [Подробнее о метриках](docs/guides/read-the-map.md).

## Скриншоты

<details>
<summary>Пять режимов просмотра на примере Roslyn</summary>

[![Компиляция в режиме Combined](docs/assets/runtime-map-fullscreen.gif)](docs/assets/runtime-map-fullscreen.gif)

Компиляция в режиме Combined. Импульсы показывают активность CPU по выборкам, размер узла отражает скорость выделения памяти.

[![Полноэкранная карта показывает активные методы компилятора и библиотеки среды выполнения](docs/assets/roslyn-fullscreen.png)](docs/assets/roslyn-fullscreen.png)

Полноэкранная карта показывает активные методы компилятора и библиотеки среды выполнения. Счётчик под картой показывает, какая часть графа поместилась.

[![Фокус на PreLex раскрывает три уровня связей из стеков вызовов](docs/assets/roslyn-cpu.png)](docs/assets/roslyn-cpu.png)

Фокус на PreLex раскрывает три уровня связей из стеков вызовов. В рейтинге видны пиковые значения за сеанс.

[![В Inspector выбран BindAssignment](docs/assets/roslyn-allocations.png)](docs/assets/roslyn-allocations.png)

В Inspector выбран BindAssignment. Размеры узлов помогают сравнить скорость выделения памяти у соседних методов.

[![Flame Graph показывает путь от GetDiagnostics к обработке символов](docs/assets/roslyn-stacks.png)](docs/assets/roslyn-stacks.png)

Flame Graph показывает путь от GetDiagnostics к обработке символов. Ширина соответствует времени потока по выборкам.

Карта снята во время живого сеанса, в том числе на паузе. Для Flame Graph использован короткий фрагмент EventPipe в формате speedscope с сокращёнными именами кадров. [Как воспроизвести нагрузку](samples/Roslyn.Workload/README.md).

</details>

## Быстрый старт

1. Для Windows 11 x64 скачайте **win-x64 ZIP** и соответствующий файл **.zip.sha256** из [релиза](https://github.com/Pikatoise/CodeOrganism/releases/latest). [Сверьте контрольную сумму](docs/guides/windows-release.md#run-the-self-contained-release) и распакуйте архив целиком.
2. Запустите **Start CodeOrganism.cmd**. Карта откроется в браузере. Среда .NET и веб-интерфейс уже в архиве.
3. Выберите запущенный процесс .NET 10 x64 с доступной диагностикой и нажмите **Attach**. Windows может запросить разрешение для сбора данных CPU. Чтобы изучить сохранённый профиль, выберите **Recording → Open recording**.
4. Нажмите **Detach**, чтобы оставить приложение работающим. Для выхода нажмите Ctrl+C в окне запуска.

<details>
<summary>Сборка из исходников и подключение к примеру в Windows</summary>

Понадобятся Windows 11 x64, PowerShell, Microsoft Edge, .NET 10 SDK и Node.js 24 или новее. Выполните из корня репозитория.

```powershell
dotnet build CodeOrganism.slnx -c Release
npm.cmd --prefix src/web ci
npm.cmd --prefix src/web run build
dotnet run --project src/CodeOrganism.Host -c Release
```

Оставьте сервер запущенным. Во втором терминале запустите пример.

```powershell
dotnet run --project samples/Workload.Console -c Release
```

1. Откройте адрес `http://127.0.0.1:<port>` из вывода сервера.
2. В списке **Process** выберите PID примера или введите его в **Or enter PID**. Нажмите **Attach** и при необходимости разрешите сбор данных CPU.
3. Выберите **CPU**, раскройте **Workload.Console** в **Groups**. В **Ranking view → Top methods** найдите `BusyAlpha` и `BusyBeta`. Нагрузка переключается каждые три секунды, а рейтинг сохраняет пиковые значения за сеанс.
4. Нажмите **Detach**. Пример продолжит работу.

Для проверки памяти запустите `dotnet run --project samples/Workload.Console -c Release -- --allocations`. Подключитесь к новому PID и выберите **Allocations**. Нагрузка будет переключаться между `AllocateOrders` и `AllocateInvoices`.

</details>

См. [сборку автономного ZIP](docs/guides/windows-release.md) и [запуск в Linux или Docker](docs/guides/linux-docker.md).

## FAQ

**Можно ли построить карту по папке с кодом?**

Для карты нужны данные выполнения. Подключитесь к процессу, воспроизведите запись или откройте профиль стеков. Ветви, которые не выполнялись, могут отсутствовать.

**Означает ли Unavailable ноль?**

Нет. Inspector показывает Unavailable, когда для метрики нет измерения. Измеренный ноль отображается числом.

## Документация

| Задача | Руководство |
| --- | --- |
| Понять метрики | [Карта](docs/guides/read-the-map.md) · [Исследование активности](docs/guides/investigation.md) |
| Подключить источник данных | [Внешние коннекторы](docs/guides/external-connectors.md) · [Контракт Connector v1](docs/reference/connector/connector-v1.md) |
| Участвовать в разработке | [Архитектура](docs/development/architecture.md) · [Тестирование](docs/development/testing.md) |
| Проверить платформы и ограничения | [Проверка релиза](docs/validation/release-0.1.0.md) · [Вся документация](docs/README.md) |

## Лицензия

CodeOrganism распространяется по лицензии [MIT](LICENSE). См. [уведомления о сторонних компонентах](THIRD-PARTY-NOTICES.md).

<p align="center"><a href="https://github.com/Pikatoise"><img src="https://avatars.githubusercontent.com/u/89105378?v=4" width="48" alt="Pikatoise"></a></p>
<p align="center"><strong>Pikatoise</strong> · <a href="https://github.com/Pikatoise">GitHub</a></p>
