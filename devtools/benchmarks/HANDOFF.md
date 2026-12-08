# Handoff prompt: plotly.js performance research, WebGL on a real GPU

Paste this file into a local agent that runs on the MacBook Air (M1) and can control a browser. It holds the state of the research on branch `claude/keen-bell-foykk2`.

## Your job

You continue a performance research project for plotly.js. The maintainer will present the results to the team. The work so far ran in a cloud container with headless Chromium and a software GPU (SwiftShader). You have a real GPU. Your main task is to profile the WebGL path (`scattergl`) on that GPU and make it faster.

The story we want to tell, if the data supports it: WebGL is faster than canvas for large data. plotly.js is not slow because of SVG. SVG is only slow when you want vector output for many markers. Report what the data shows, also when it disagrees.

## Rules

- Do not open pull requests. Do not post comments on GitHub. This is research before a team presentation.
- Commit and push only to `claude/keen-bell-foykk2`. Never amend, reset `--hard`, rebase, or force push.
- Never edit `dist/`.
- Ask before you change the root `package.json` or `package-lock.json`.
- Do not run the karma or jasmine suites, and do not generate image baselines. Name the affected suites for the human.
- Run `npx biome format --write` only on files that you create.
- Report only what you ran. Give numbers with the machine, the browser, and the number of runs.
- Read `AGENTS.md` at the repository root first. It links the rest of the agent rules in `.agents/`.
- Writing style for anything the maintainer reads: plain, casual, concrete. No em dashes. Do not use the words delve, moreover, furthermore, albeit or indeed. No "not X but Y" phrasing, no rhetorical question and answer pairs, no lists of exactly three for effect, no clichés. Put times in ms, not in "x times faster".

## What is on the branch

Main is `a85f2415`. The branch adds these commits, oldest first:

| Commit | What it does |
|---|---|
| `f2630cba` | Wraps the UMD bundle factory in parentheses so V8 compiles it on the streaming thread. Load of `plotly.min.js`: about 390 ms to 260 ms headless. |
| `af6e35d1` | Loads maplibre-gl, stackgl_modules and the country table on first use. |
| `70781537` | Fixes quadratic time in bar text (`getZeroBarDir` per bar). |
| `0a9be5f7` | Caches parsed color strings for `Color.fill` and `Color.stroke`. |
| `f94419c0`, `3ab3221e` | A bBox shortcut for translated text, then its revert. |
| `cebc836b` | Caches the data array attributes per trace schema. |
| `92bc7439` | Builds the reversed scatter path only when a `tonext` fill needs it. |
| `fadfa809` | Builds the scattergl hover tree on the first hover. About 200 ms saved at 1M points. |
| `02aca4cb` and later | The benchmark harness in `devtools/benchmarks/` (`bench.mjs`, `profile.mjs`, `equivalence.mjs`, `channels.mjs`, `minify-variants.mjs`). |
| `8408d105` | Faster legends with many items and faster scatter markers. |
| `77e38e49` | Puts the maplibre-gl CSS only in bundles with map traces. |
| `072e37a3` | Saves the ESM and lazy core spike in `spikes/`. See `spikes/README.md`. |
| `87a4acb6` | Checks tick label overflow once per axis. |
| `8e7bb3fd` | Adds the GPU page: `gpu.html`, `gpu-frame.html`, `gpu-cases.js`. |
| `d67c0d3e` | Saves the M1 results in `gpu-results/m1-2026-12-07.json`. |
| `db1b7145` | Creates the WebGL focus context on the first selection. Adds `?plotly=libs/<file>.js` to the GPU page. |

The narrative doc for the team is at https://claude.ai/artifact/KkB5cq5SeJGX6pviXScrMv. It has the waterfall charts and the M1 results.

## What we know about WebGL so far

### M1 results (plotly 4.3.1 from the CDN, Chrome 156, 5 runs, `gpu-results/m1-2026-12-07.json`)

- WebGL wins from about 100k markers. At 100k, plotly WebGL pans at 60 fps, against 41 for ECharts and 20 for Chart.js.
- At 1M markers: plotly WebGL first frame 327 ms, canvas libraries about 740 ms. Pan 41 fps against 1 to 3 fps.
- WebGL loses on small data. The first frame has a fixed cost of about 50 ms (`jsMs` about 48) at 1k to 10k points. Canvas libraries reach the 33 ms floor (two frames at 60 Hz).
- plotly SVG scatter is slow because of the element count. 10k markers: 149 ms and 8.6 fps pan. ECharts SVG draws 10k markers as 53 elements: 33 ms and 60 fps. The `merged-markers.patch` spike takes plotly from 118 ms to 26 ms headless.
- plotly SVG lines are fine. 100k points: 36 ms, 60 fps. At 1M it ties Chart.js at 148 ms. uPlot at 1M: 20 ms, 60 fps.

### Headless profile of the scattergl first draw (SwiftShader, so GPU work is much slower than real)

The first draw costs about the same at 1k and at 100k points. The cost is setup, not points:

- WebGL context creation (`canvas.getContext`): the largest item, about 123 ms self time at 100k.
- regl shader code generation and compile (`compileProcedure`, `compileCommand`, `linkProgram`): about 57 ms.
- The SVG axes around the plot (`axes.draw`, `Drawing.bBox`): about 57 ms.
- regl hashes every generated procedure with a pure JS sha256 to look up its cache (`@plotly/regl/lib/util/codegen.js`, `key = SHA256(src)`). About 15 ms in total. A spike that used `key = src` saved about 5 ms of `newPlot`. It is not committed.
- `flattenVertexData`, `normalize` and `initBufferFromTypedArray` copy the data before upload. About 4 ms each at 100k. This grows with the point count.

### Commit `db1b7145`: one WebGL context per plot

Each scattergl and splom plot made two WebGL contexts (`contextLayer` and `focusLayer`). The focus context draws only selections. It is now made on the first selection with `prepareRegl.focus(gd)` in `src/lib/prepare_regl.js`. Parcoords still makes it at once.

- Headless, 10k points: `newPlot` median from about 146 ms to 69 ms. Contexts per plot from 2 to 1.
- With `selectedpoints`, the canvases and the `toImage` output are pixel-identical to the old build.
- SwiftShader makes context creation very slow, so the real gain on the M1 is unknown. That is the first thing to measure.
- Suites for the human to run: `scattergl_select_test`, `select_test`, `gl2d_click_test`, `gl2d_plot_interact_test`, `splom_test`, `parcoords_test`.

## Setup on the Mac

From the repository root:

```bash
git fetch origin claude/keen-bell-foykk2 && git checkout claude/keen-bell-foykk2 && npm ci
```

```bash
cd devtools/benchmarks && npm ci
```

Build a baseline without the focus change, then the branch build. `libs/` is gitignored, so you must build these yourself.

```bash
git checkout d67c0d3e -- ../../src/lib/prepare_regl.js ../../src/traces/scattergl/plot.js && node build-plotly.mjs libs/plotly-baseline.min.js && git checkout HEAD -- ../../src
```

```bash
node build-plotly.mjs libs/plotly-current.min.js
```

For readable names in profiles, also build an unminified copy: `node build-plotly.mjs libs/plotly-current-dev.js --no-minify`.

Serve the folder:

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

## How to drive the GPU page

- Open `http://localhost:8765/gpu.html`. On localhost it loads `libs/plotly-current.min.js` and the other libraries from `node_modules`.
- `?plotly=libs/plotly-baseline.min.js` loads another local plotly build. Use it for A/B runs.
- Pick the preset (`quick` or `full`), the run count, and the renderer check boxes. Then click Run.
- Wait until `#status` has `data-state="done"`. Then read the JSON from the `#json` element, or from `window.gpuBenchState` in the console.
- `#autorun` in the URL runs the quick preset at once.
- The env line must name the real GPU (Apple M1). If it says SwiftShader, the browser has no GPU access and the numbers are not valid.
- First frame means the draw call plus two animation frames. At 60 Hz, nothing can beat about 33 ms. Pan calls `Plotly.relayout` on the x range each frame, and vsync caps it at 60 fps.
- For stable numbers: plug in power, close other tabs, keep the window visible, and do not resize it during a run.

## Tasks, in order

1. **Measure `db1b7145` on the real GPU.** Run plotly WebGL only, full preset, 5 runs, with `?plotly=libs/plotly-baseline.min.js` and then without it. Report `jsMs` and `firstFrameMs` per case for both builds.
2. **Record a trace with GPU process time.** Use the DevTools Performance panel, or Playwright with CDP tracing in headed Chrome (`chromium.launch({ headless: false })`). Trace one plotly WebGL 1k case and one 1M case. Find how long context creation, shader compile on Metal, buffer upload and the first draw take. Save the trace files outside the repository and give the paths.
3. **Try `preserveDrawingBuffer: false`** in `src/lib/prepare_regl.js`. On real GPUs it can remove a buffer copy each frame. Measure pan fps at 1M points. `Plotly.toImage` and `downloadImage` read the WebGL canvases, so check that export still works. If it breaks, find a fix, for example a redraw right before the snapshot.
4. **Try the cheaper regl cache key.** Patch `node_modules/@plotly/regl` in a scratch copy only. `@plotly/regl` is our fork, so a real change goes there, not into this repository. Measure `jsMs` at 1k.
5. **Prototype one shared WebGL context for all GL plots on a page.** Shaders would then compile once per page. Browsers limit a page to about 16 contexts, so dashboards with many GL plots also gain. This is a large change. Spike it, measure with several plots on one page, and list what breaks.
6. **Look at the copies before upload** (`flattenVertexData`, `normalize`). Check whether typed arrays can go to the GPU directly. Measure at 1M points.
7. **Save the results.** Add the medians to `gpu-results/` as a new JSON file in the same format as `m1-2026-12-07.json`. Commit spikes that are not ready as patches in `spikes/` and add a row to `spikes/README.md`.
8. **Update the team doc** with the real-GPU numbers. If you cannot edit it, write the new text in a file and give the maintainer the path.

## Other open items

- Draw scatter markers as one SVG path per trace (`spikes/merged-markers.patch`), and do the same for bars. Zoom drag stretches the merged markers until mouse up.
- Measure tick label text without layout, and add a `Plotly.react` fast path for an unchanged layout.
- The waterfall data (load plus first chart, headless, 7 runs) is in the team doc. Line 1k: main 447 ms, branch 187 ms, basic bundle 90 ms, about 61 ms with all proposals. For comparison: Chart.js 41 ms, uPlot 28 ms, ECharts 86 ms.
