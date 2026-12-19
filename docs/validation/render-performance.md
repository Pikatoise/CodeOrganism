# Render performance

## Procedure and budget

Use a foreground tab at 1440 and 640 px. Target a frame interval p95 within 1.1 refresh periods (18.3 ms at 60 Hz), fewer than 5% missed refreshes, no main-thread tasks over 50 ms, and input-to-render p95 within three refresh periods (50 ms at 60 Hz).

Use the dense CPU fixture (12 modules, 250 methods and 750 relationships), one foreground Edge tab and five-second phases. Run from the repository root after installing browser test dependencies. Set `MAP_PROFILE_ASSETS` to the published bundle's `wwwroot`. Run all three presets with acceleration and repeat Low without it.

```powershell
$env:MAP_PROFILE_PRESETS = 'low,balanced,high'
$env:MAP_PROFILE_GPU_ONLY = '1'
node tests/browser/profile-map.mjs src/web/coverage/graphics-presets
Remove-Item Env:MAP_PROFILE_GPU_ONLY
$env:MAP_PROFILE_PRESETS = 'low'
$env:MAP_PROFILE_SOFTWARE_ONLY = '1'
node tests/browser/profile-map.mjs src/web/coverage/graphics-presets
```

The presets draw one, two or four halo strokes per active band and allow up to 32, 96 or 220 enhanced branches. Every preset draws the quiet branch core. The CPU fixture exercises branch halos and node lighting. Call-glow behavior is covered by browser scenarios with call measurements. [Packaged acceptance](map-usability.md)

The 2026-11-28 run used Windows 11 Pro build 28000 and Edge 158.0.4370.45 on the reference Ryzen 5 5500U laptop. The display ran at 60 Hz and DPR 2. The canvases measured 1363 × 549 and 592 × 450 CSS px at 1440 and 640 px. Low capped the backing scale at 1×. Balanced and High both used 2× on this display. Each row is one run. Missed refreshes and long tasks cover all three active phases. Live CPU sums Edge process times, where 100% is one logical core.

| Profile | Width (px) | Preset | Frame p95, live / wheel / pan (ms) | Missed refreshes | Long tasks | Live CPU | Wheel input p95 (ms) | Pan input p95 (ms) |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| GPU | 1440 | Low | 17.0 / 17.0 / 17.0 | 0.0% | 0 | 38.3% | 49.3 | 30.8 |
| GPU | 640 | Low | 17.0 / 17.0 / 17.0 | 0.0% | 0 | 34.5% | 49.8 | 32.0 |
| GPU | 1440 | Balanced | 17.0 / 17.0 / 17.0 | 0.0% | 0 | 40.5% | 48.7 | 30.9 |
| GPU | 640 | Balanced | 17.0 / 17.0 / 17.0 | 0.0% | 0 | 38.2% | 50.0 | 32.3 |
| GPU | 1440 | High | 17.0 / 17.0 / 17.0 | 0.0% | 0 | 40.9% | 66.5 | 31.7 |
| GPU | 640 | High | 17.0 / 17.0 / 17.0 | 0.0% | 0 | 37.6% | 49.7 | 32.2 |
| Software | 1440 | Low | 33.4 / 33.4 / 33.3 | 10.6% | 0 | 140.8% | 76.1 | 35.3 |
| Software | 640 | Low | 16.8 / 16.7 / 16.7 | 0.0% | 0 | 84.5% | 65.8 | 32.3 |

Low met the accelerated navigation budget at both widths. High kept frame p95 at 17.0 ms. At 1440 px, High's wheel input p95 was 17.2 ms higher than Low's and exceeded the 50 ms target. Pan stayed within budget. High used 2.6 and 3.1 percentage points more live CPU than Low at 1440 and 640 px respectively.

With software rendering, Low kept pan input below 36 ms at both widths. Wheel input exceeded the 50 ms target at both widths, and the 1440 px run exceeded the frame and missed-refresh targets. Every run drew zero canvas frames during settled idle.

## Backlog follow-up

The renderer now indexes edge hit tests by row, caches sampled curve points, culls offscreen effects, groups label collisions by row and honors reduced-motion preferences. The quiet branch raster is cached separately from animated effects. On larger canvases the backing bitmap is capped by pixel budget, with a lower budget for Low.

The 2026-11-29 run used the same 250-method and 750-relationship fixture on a 60 Hz, DPR 2 display. Each row is one run. Heap values are the maximum JavaScript heap reported after an active phase. They exclude graphics-process memory.

| Renderer | Width | Preset | Frame p95 live / wheel / pan (ms) | Missed | Wheel / pan input p95 (ms) | Live CPU | JS heap (MiB) |
| --- | ---: | --- | --- | ---: | --- | ---: | ---: |
| GPU | 1440 | Low | 17.1 / 17.1 / 17.0 | 0.0% | 50.9 / 32.4 | 14.0% | 9.55 |
| GPU | 640 | Low | 17.0 / 17.0 / 17.0 | 0.0% | 50.4 / 32.3 | 14.4% | 7.99 |
| GPU | 1440 | Balanced | 17.0 / 17.0 / 17.0 | 0.1% | 49.1 / 29.9 | 49.3% | 9.32 |
| GPU | 640 | Balanced | 17.0 / 17.0 / 17.0 | 0.0% | 49.7 / 31.0 | 38.9% | 10.28 |
| GPU | 1440 | High | 17.0 / 16.9 / 17.0 | 0.0% | 49.7 / 29.5 | 50.4% | 9.29 |
| GPU | 640 | High | 17.0 / 17.0 / 17.0 | 0.0% | 49.8 / 32.0 | 38.2% | 10.67 |
| Software | 1440 | Low | 16.8 / 33.3 / 16.8 | 3.5% | 68.1 / 33.9 | 22.5% | 9.59 |
| Software | 640 | Low | 16.8 / 16.8 / 16.7 | 0.0% | 66.1 / 32.5 | 17.8% | 7.55 |

An immediate comparison on the pre-change revision measured 66.7 ms for 1440 px GPU High wheel input and 12.0% missed refreshes for 1440 px software Low. The current run measured 49.7 ms and 3.5% respectively. The 1440 px software wheel phase still exceeds the frame and input targets. Software wheel input also exceeds the target at 640 px. Every row recorded zero settled-idle canvas draws. The paired JavaScript heap maxima for GPU High were 8.47 and 9.04 MiB before the changes at 1440 and 640 px. The software Low maxima were 7.43 and 9.09 MiB. The current graph and investigation features add heap at some widths. Browser checks cover reciprocal branches, self-links, hit testing and focus under both motion preferences.

Another software Low run tested retaining the previous zoom level's geometry and branch bitmap. Wheel input p95 went from 83.8 to 64.7 ms at 1440 px and from 67.2 to 82.6 ms at 640 px. Wheel frame p95 stayed between 16.7 and 16.8 ms. All four runs drew zero settled-idle frames. The change was removed after the 640 px regression.

### Wheel rendering follow-up

The renderer requests a desynchronized Canvas 2D context. A wheel event that changes zoom can draw immediately once per 16 ms during a burst and cancel a queued animation frame for that draw. Other events in the burst share the next animation frame.

The 2026-11-30 runs used the same machine, browser and fixture. Before this change, software Low wheel input p95 was 63.1 ms at 1440 px and 67.9 ms at 640 px on that workstation. In an initial three-second run, every configuration met the input target, and GPU Low and High at 1440 px recorded 18.4 ms frame p95 during wheel input. The table records the five-second acceptance runs against the extracted Windows bundle.

| Renderer | Width (px) | Preset | Frame p95 live / wheel / pan (ms) | Wheel / pan input p95 (ms) | Live CPU | Peak active JS heap (MiB) |
| --- | ---: | --- | --- | --- | ---: | ---: |
| GPU | 1440 | Low | 17.0 / 17.0 / 16.9 | 34.8 / 33.3 | 12.3% | 10.60 |
| GPU | 640 | Low | 17.0 / 17.0 / 16.9 | 34.9 / 33.5 | 12.1% | 9.45 |
| GPU | 1440 | Balanced | 17.0 / 17.0 / 17.0 | 36.2 / 33.4 | 28.2% | 9.87 |
| GPU | 640 | Balanced | 17.0 / 17.0 / 17.0 | 36.0 / 33.4 | 27.6% | 8.77 |
| GPU | 1440 | High | 17.0 / 17.0 / 17.0 | 34.4 / 33.5 | 28.9% | 9.91 |
| GPU | 640 | High | 17.1 / 17.1 / 17.1 | 34.9 / 33.4 | 27.8% | 10.11 |
| Software | 1440 | Low | 16.8 / 16.7 / 16.8 | 33.4 / 33.8 | 13.7% | 8.76 |
| Software | 640 | Low | 16.8 / 16.7 / 16.7 | 34.8 / 32.7 | 11.8% | 9.39 |

All eight acceptance runs met the frame and input targets. The six GPU runs missed zero refreshes. Software missed one refresh at 1440 px and two at 640 px, below 0.3% at each width. All eight runs recorded zero long tasks and zero settled-idle canvas draws. Compared with the 2026-11-29 runs, live CPU decreased in every configuration and peak active JavaScript heap varied by width and preset. Map navigation and selection passed at both widths with both motion preferences in the extracted Windows bundle.
