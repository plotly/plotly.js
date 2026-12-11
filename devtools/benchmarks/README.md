# Rendering benchmarks

These scripts measure plotly.js against itself and against other charting libraries in headless Chromium. They are not part of the plotly.js build, and they have their own `package.json` so the other libraries never enter the plotly.js dependency tree.

## Setup

```bash
cd devtools/benchmarks
npm install
```

```bash
node build-plotly.mjs libs/plotly-current.min.js
```

`build-plotly.mjs` builds a minified bundle from the current source tree the same way `npm run bundle` builds `dist/plotly.min.js`. To compare two versions, check out the old version, build it into `libs/plotly-baseline.min.js`, then check out the new version and build `libs/plotly-current.min.js`.

Playwright comes from the global install of the machine. The scripts load it with `require`.

## Before and after demo

`demo.html` runs the cases of the speed work doc on release 4.3.1 and on the branch with the spike patches, side by side. The top table puts the measured numbers next to the runs on your machine. After a case runs, both charts stay live, so you can pan, zoom and select them.

```bash
./build-demo.sh
python3 -m http.server 8765 --bind 127.0.0.1
```

Then open http://localhost:8765/demo.html in Chrome.

For a live demo, open http://localhost:8765/stage.html instead. It shows one case at a time, with the two charts side by side and a timer on each. Press Run or the space bar, and use the arrow keys to switch cases. Open it at `localhost`, not `127.0.0.1`: the charts then load from the other name, so Chrome runs them in their own process, and a slow draw does not stop the timers.

The Versus button at the top switches the stage page to the renderers of the GPU page, for scatter and line charts of 1k to 1M points. Pick a renderer for each side. The timer runs from the draw call until the GPU is done, and then the x axis pans for 2 s with a live frame rate. Run `npm ci` in this folder first, so the page finds the packages it loads.

`build-demo.sh` downloads release 4.3.1 into `libs/` and builds `libs/demo-after.min.js`. It makes the patched dependency copies in `libs/patched/` from the spike patches if they are missing. The cases are in `demo-cases.js`, and `demo-frame.html` runs one case in a fresh frame.

## Scripts

| Script | Purpose |
|---|---|
| `bench.mjs` | Run every scenario for every library and print the median time. `--libs`, `--scenarios`, `--runs`, `--warm`, `--out`. |
| `table.mjs` | Print one or more result files as a markdown table. |
| `profile.mjs` | CPU-profile one scenario for one plotly bundle. `--callers <name>` shows the call paths into a function. Use an unminified bundle for readable names. |
| `equivalence.mjs` | Draw every image-test mock with two bundles and compare the SVG markup, the data array attributes, and with `--png` the exported image. |

Examples:

```bash
node bench.mjs --runs 5 --out results/all.json
```

```bash
node bench.mjs --libs plotly-baseline,plotly:libs/plotly-next.min.js --scenarios load,bar-10k
```

```bash
node equivalence.mjs libs/plotly-baseline.min.js libs/plotly-current.min.js --png
```

## Method

- Each run opens a fresh browser context. So every number is a first chart on a page that has just loaded the library, with no warm JIT and no code cache.
- The timer covers the library call plus one animation frame and one task, so it includes work that a library defers to the next frame. ECharts is flushed explicitly for the same reason.
- Data is generated and converted to each library's preferred input format before the timer starts.
- Every library runs with animation off. Each library gets the large-data settings that its documentation recommends: Highcharts loads the boost module, ECharts uses `large` for scatter, Chart.js uses `parsing: false`.
- Plotly uses `scattergl` where its documentation recommends it: the 1,000,000-point line and the 100,000-point scatter.
- A library without a native chart type for a scenario shows `n/a`.
- `update`, `stream`, and `resize` report the median time per step over many steps on one chart.
- Plotly's resize scenario calls `Plotly.relayout` with explicit sizes. `Plotly.Plots.resize` waits out a fixed 100 ms debounce before it redraws, and that wait is not drawing work.

## GPU page

`gpu.html` runs in a normal browser on a machine with a real GPU. It draws the same scatter and line data with plotly.js (SVG and WebGL), Chart.js, ECharts (canvas and SVG) and uPlot. For each case it records the time to the first painted frame and the frame rate while the x axis pans. Each case runs in a fresh `gpu-frame.html`, and the page shows the results as two tables and as JSON.

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Then open `http://localhost:8765/gpu.html` from this folder. On localhost, the page loads the local builds, including `libs/plotly-current.min.js`. From any other host, it loads pinned releases from CDNs.

To compare two plotly.js builds, add `?plotly=libs/<file>.js` to the URL. For example, open `gpu.html?plotly=libs/plotly-baseline.min.js` and then `gpu.html`, and compare the two JSON results.

`gpu-results/` keeps the medians from runs on real machines.

To run the page without a person at the keyboard, use `gpu-drive.mjs`. It opens a headed Google Chrome with a throwaway profile, drives the page over the DevTools protocol, and needs no npm packages. Chrome runs with background throttling off, and `caffeinate -d` keeps the display awake. The script stops if the GPU is SwiftShader.

```bash
node gpu-drive.mjs --plotly libs/plotly-baseline.min.js --preset full --runs 5 --libs plotly-webgl --out baseline.json
```

`--cases scatter:1e3,scatter:1e6` runs a custom list of cases. `--trace trace.json` records a Chrome trace of the run with GPU process events. Open the trace in the DevTools Performance panel or in Perfetto.

Keep the tab in front and the laptop on power while it runs. The browser caps the frame rate at the display's refresh rate, and first-frame times move in steps of one display frame.

## Caveats

- Headless Chromium has no GPU here. WebGL runs on SwiftShader, a software renderer, so WebGL results (plotly's `scattergl`) are much slower than on a real GPU. Canvas libraries are also rasterized on the CPU, but they lose less.
- The numbers come from one machine. Compare libraries within one run, not across runs.
- First-chart times include V8 compiling each library's code on first use. A repeat visit with a code cache is faster for every library.
