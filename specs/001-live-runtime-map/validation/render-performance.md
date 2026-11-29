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
