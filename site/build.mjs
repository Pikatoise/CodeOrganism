import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const output = fileURLToPath(new URL('../build/pages/', import.meta.url))
const origin = 'https://pikatoise.github.io/CodeOrganism/'
const repo = 'https://github.com/Pikatoise/CodeOrganism'
const gallery = [
  ['roslyn-fullscreen.png', 'The compiler at work', 'Компилятор в работе',
    'Expand both Roslyn assemblies to see sampled connections across modules.', 'Раскройте обе сборки Roslyn, чтобы увидеть связи между модулями по выборкам стеков.'],
  ['roslyn-cpu.png', 'Follow a hot method', 'Горячий метод',
    'Pick PreLex in Top methods and follow its callers and callees three levels deep.', 'Выберите PreLex в Top methods и проследите цепочки вызовов на три уровня.'],
  ['roslyn-allocations.png', 'Track allocations', 'Выделение памяти',
    'Compare node sizes and inspect the estimated allocation rate for BindAssignment.', 'Сравните размеры узлов и оцените скорость выделения памяти для BindAssignment.'],
  ['roslyn-stacks.png', 'Read a flame graph', 'Разбор Flame Graph',
    'Explore a short EventPipe excerpt in speedscope format. Width represents sampled thread time. Frame names are shortened.', 'Изучите фрагмент EventPipe в формате speedscope. Ширина отражает время потока по выборкам. Имена кадров сокращены.']
]
mkdirSync(output + 'ru', {recursive:true})
mkdirSync(output + 'assets', {recursive:true})
copyFileSync(new URL('style.css',import.meta.url),output+'style.css')
for (const file of ['codeorganism.svg','codeorganism-32.png','social.png','social-ru.png',
  'runtime-map.png','roslyn-modules.png','runtime-map-fullscreen.gif',...gallery.map(row=>row[0])]) {
  copyFileSync(new URL('../docs/assets/'+file,import.meta.url),output+'assets/'+file)
}
for (const ru of [false,true]) {
  const t = (en,local) => ru ? local : en
  const lang = t('en','ru')
  const path = t('','ru/')
  const base = t('./','../')
  const title = t('CodeOrganism · Live .NET profiler and runtime map','CodeOrganism · Профилировщик .NET с картой вызовов')
  const description = t('Profile a running .NET 10 process on Windows 11 x64. Explore CPU hotspots, managed allocations and method calls in your browser.',
    'Подключитесь к процессу .NET 10 в Windows 11 x64. Изучайте загрузку CPU, выделение управляемой памяти и вызовы методов в браузере.')
  const card = origin+'assets/social'+t('','-ru')+'.png'
  const download = `<a class="cta" href="${repo}/releases/latest">↓ &nbsp;${t('Download','Скачать')} · Windows x64</a>`
  const readme = repo+'/blob/master/README'+t('','.ru')+'.md'
  const data = {'@context':'https://schema.org','@type':'SoftwareApplication',name:'CodeOrganism',
    url:origin+path,description,operatingSystem:'Windows 11 x64',applicationCategory:'DeveloperApplication',
    inLanguage:lang,license:repo+'/blob/master/LICENSE',screenshot:origin+'assets/runtime-map.png'}
  writeFileSync(output+path+'index.html',`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${origin+path}">
<link rel="alternate" hreflang="en" href="${origin}">
<link rel="alternate" hreflang="ru" href="${origin}ru/">
<link rel="alternate" hreflang="x-default" href="${origin}">
<link rel="icon" href="${base}assets/codeorganism-32.png">
<link rel="stylesheet" href="${base}style.css">
<meta property="og:type" content="website">
<meta property="og:locale" content="${t('en_US','ru_RU')}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${origin+path}">
<meta property="og:image" content="${card}">
<meta property="og:image:alt" content="${t('CodeOrganism live .NET runtime map','Карта активности .NET в CodeOrganism')}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(data)}</script>
<script async data-project="1781c6e3baa785e0" referrerpolicy="no-referrer" src="https://functions.yandexcloud.net/d4ek82u5jhlro2fc9mns?tracker=1"></script>
</head>
<body>
<header><a class="brand" href="./"><img src="${base}assets/codeorganism.svg" width="38" height="38" alt="">CodeOrganism</a>
<nav><a href="#tour">${t('Screenshots','Скриншоты')}</a><a href="#start">${t('Get started','Запуск')}</a><a href="${repo}">GitHub ↗</a>
<a class="lang" hreflang="${t('ru','en')}" lang="${t('ru','en')}" href="${t('ru/','../')}">${t('Русский','English')}</a></nav></header>
<main>
<section class="hero">
<div class="eyebrow"><i></i> ${t('Local .NET profiler','Локальный профилировщик .NET')}</div>
<h1>${t('See where your code<br> <em>spends its time.</em>','Где ваш код<br> <em>тратит время?</em>')}</h1>
<p>${description}</p>
<div class="actions">${download}<a href="#tour">${t('Explore the map','Посмотреть карту')} ↓</a></div>
</section>
<figure class="hero-map">
<a href="${base}assets/runtime-map.png"><img src="${base}assets/runtime-map.png" alt="${t('Roslyn compiler methods in Combined view','Методы компилятора Roslyn в режиме Combined')}" width="1920" height="1080"></a>
<figcaption><b>01 / Roslyn</b> ${t('The C# compiler analyzing its own source files.','Компилятор C# анализирует собственные исходники.')} <a href="${repo}/tree/master/samples/Roslyn.Workload">${t('Run this example','Повторить пример')} ↗</a></figcaption>
</figure>
<section id="tour"><h2>${t('From modules to methods','От модулей к методам')}</h2>
<p>${t('A pulse marks sampled CPU activity. Node size reflects the allocation rate. With call profiling enabled, a glow shows entries to covered methods.','Импульсы показывают активность CPU по выборкам, размер узла — скорость выделения памяти. При включённом профилировании вызовов свечение показывает входы в отслеживаемые методы.')}</p>
<div class="grid">${gallery.map(([file,en,local,a,b],i)=>`<article>
<a href="${base}assets/${file}"><img loading="lazy" width="1920" height="1080" src="${base}assets/${file}" alt="${t(a,b)}"></a>
<h3><small>0${i+2}</small> ${t(en,local)}</h3><p>${t(a,b)}</p></article>`).join('')}</div>
<details><summary>${t('View the live session animation','Открыть анимацию живого сеанса')}</summary>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="${base}assets/roslyn-modules.png"><img loading="lazy" src="${base}assets/runtime-map-fullscreen.gif" alt="${t('Activity between compiler modules','Активность между модулями компилятора')}"></picture></details>
</section>
<section id="start"><h2>${t('Your first session','Первый сеанс')}</h2>
<ol>
<li>${t('Download the win-x64 ZIP and its .sha256 file.','Скачайте архив win-x64 ZIP и файл .sha256.')} <a href="${repo}/blob/master/docs/guides/windows-release.md#run-the-self-contained-release">${t('Verify the checksum','Сверьте контрольную сумму')}</a>.</li>
<li>${t('Extract the entire archive and run','Распакуйте архив целиком и запустите')} <strong>Start CodeOrganism.cmd</strong>. ${t('The map opens in your browser.','Карта откроется в браузере.')}</li>
<li>${t('Select a diagnostics-enabled .NET 10 x64 process and click','Выберите процесс .NET 10 x64 с доступной диагностикой и нажмите')} <strong>Attach</strong>. ${t('Windows may request permission for CPU collection.','Windows может запросить разрешение на сбор данных CPU.')}</li>
<li>${t('Reproduce the slowdown and expand a module under Groups. Detach leaves your process running.','Воспроизведите замедление и раскройте модуль в Groups. После Detach процесс продолжит работу.')}</li>
</ol>${download}</section>
<section><h2>FAQ</h2>
<details><summary>${t('Can I analyze a folder of code?','Можно открыть папку с кодом?')}</summary><p>${t('The map needs runtime measurements. Attach to a process or use Recording → Open recording for a saved session, speedscope or pprof file.','Для карты нужны измерения. Подключитесь к процессу или откройте запись сеанса, speedscope или pprof через Recording → Open recording.')}</p></details>
<details><summary>${t('Does it work on Linux?','Есть поддержка Linux?')}</summary><p>${t('The Linux connector reports process CPU and sampled allocation types. JIT method CPU sampling is optional.','Коннектор Linux показывает загрузку CPU процессом и типы объектов по выборкам аллокаций. Для методов JIT можно включить сбор выборок CPU.')} <a href="${repo}/blob/master/docs/guides/linux-docker.md">Linux / Docker ↗</a></p></details>
</section></main>
<footer>CodeOrganism · <a href="${repo}/blob/master/LICENSE">MIT</a> <a href="${readme}">${t('Documentation','Документация')} ↗</a></footer>
</body></html>`)
}
writeFileSync(output+'sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${origin}</loc></url><url><loc>${origin}ru/</loc></url>
</urlset>`)
