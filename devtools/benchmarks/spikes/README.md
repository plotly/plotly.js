# Spikes

These patches are experiments. They are not for release. Apply one with `git apply` to measure it.

| Patch | What it does | Result |
|---|---|---|
| `merged-markers.patch` | Draws all the markers of a `scatter` trace as one SVG path, when the markers are opaque, have no outline, and share one style. Set `window.PLOTLY_SPIKE_MERGE_MARKERS = true` before the plot call to turn it on. | 10,000 markers: 118 ms to 26 ms to the first frame. Hover, restyle and relayout work. During a zoom drag the markers stretch until mouse up, because plotly scales each point node there. |
| `compile-hints-spike.patch` | Adds V8 compile hints for the functions that run on the first plot. | No gain in time to the first chart, also with a throttled network. |
| `d3-spike.patch` | Replaces the hot `@plotly/d3` v3 selection methods with faster versions that keep the v3 behavior. | Within the noise. |
| `esm-lazy-core.patch` | Spike scripts for an ES module build with one entry per trace type, plus a prototype that loads the draw code of updatemenus, sliders, rangeselector, images, the mode bar and image export on first use (`src/core_lazy.js`, `src/lazy/lazy_component.ts`). The raw results are in `esm-lazy-core-results/`. | Core plus one trace type is about 1 MB minified, against 4.7 MB for the full bundle. A lazy core saves 250 to 450 KB against the basic bundle: load plus first chart goes from about 104 to 90 ms on localhost, and from 455 to 335 ms at 10 Mbit/s. ES module chunks need the eager-compile parentheses, or they load 20 to 25 ms slower. |
| `regl-source-key.patch` | For `@plotly/regl` (`dist/regl.unchecked.js`; the source is `lib/util/codegen.js` in the fork). Keys the generated-code cache by the source string, which V8 hashes natively. It computes the sha256 key only when the cache holds precompiled code, as in the strict bundle. Build with `--alias @plotly/regl=<patched file>`. The regl codegen tool in `devtools/regl_codegen` reads the cache keys and must hash them itself after this change. | M1, Chrome 158, 15 runs, scattergl `jsMs`: 1k 35.9 to 19.2 ms, 100k 45.1 to 32.0 ms, 1M 111.9 to 90.9 ms. At 1k the hash was 16 ms of the 38 ms `newPlot`. The strict bundle still makes no `Function` calls. WebGL pixels identical for all 91 gl2d mocks. |
| `scatter2d-fast.patch` | For `regl-scatter2d` (`bundle.js`). Uses a `Float64Array` of positions without a copy, computes the bounds and the float32 low parts in one pass, and replaces `discard` in both fragment shaders with a transparent color, which the blend function leaves out. `discard` is slow on tile-based GPUs such as Apple's. | M1, Chrome 158, 15 runs, typed arrays: 1M markers `jsMs` 48.3 to 44.1 ms, pan 53.9 to 57.7 fps. WebGL pixels identical for all 91 gl2d mocks. |
| `line2d-fast.patch` | For `regl-line2d` (`index.js`). Uses a `Float64Array` of positions without a copy, and normalizes them straight into the buffer data in a small function that V8 optimizes. | M1, Chrome 158, 15 runs, typed arrays: 1M line `jsMs` 74.7 to 67.6 ms. The first frame does not move (80 ms), so the first line frame is bound elsewhere. WebGL pixels identical for all 91 gl2d mocks. |

## Tried on the M1 with no gain

- `preserveDrawingBuffer: false` in `src/lib/prepare_regl.js`. 1M markers pan at 53.6 fps with it on and 53.8 fps with it off, 12 runs. Not worth the risk to image export.
- Removing `invariant gl_Position` from the marker vertex shaders: 53.7 against 53.6 fps at 1M, 19.0 against 18.9 fps at 3M.
- What bounds a 1M marker pan: a trace shows the GPU process waiting on Metal backpressure for 1912 ms of a 2 s pan. With a flat fragment shader 3M markers pan at 29 fps, with 1 px points at 36 fps, against 18.9 fps shipped. The work splits between fragment shading and vertex plus raster work.
