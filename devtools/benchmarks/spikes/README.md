# Spikes

These patches are experiments. They are not for release. Apply one with `git apply` to measure it.

| Patch | What it does | Result |
|---|---|---|
| `merged-markers.patch` | Draws all the markers of a `scatter` trace as one SVG path, when the markers are opaque, have no outline, and share one style. Set `window.PLOTLY_SPIKE_MERGE_MARKERS = true` before the plot call to turn it on. | 10,000 markers: 118 ms to 26 ms to the first frame. Hover, restyle and relayout work. During a zoom drag the markers stretch until mouse up, because plotly scales each point node there. |
| `compile-hints-spike.patch` | Adds V8 compile hints for the functions that run on the first plot. | No gain in time to the first chart, also with a throttled network. |
| `d3-spike.patch` | Replaces the hot `@plotly/d3` v3 selection methods with faster versions that keep the v3 behavior. | Within the noise. |
| `esm-lazy-core.patch` | Spike scripts for an ES module build with one entry per trace type, plus a prototype that loads the draw code of updatemenus, sliders, rangeselector, images, the mode bar and image export on first use (`src/core_lazy.js`, `src/lazy/lazy_component.ts`). The raw results are in `esm-lazy-core-results/`. | Core plus one trace type is about 1 MB minified, against 4.7 MB for the full bundle. A lazy core saves 250 to 450 KB against the basic bundle: load plus first chart goes from about 104 to 90 ms on localhost, and from 455 to 335 ms at 10 Mbit/s. ES module chunks need the eager-compile parentheses, or they load 20 to 25 ms slower. |
