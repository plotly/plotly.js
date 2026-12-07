# Spikes

These patches are experiments. They are not for release. Apply one with `git apply` to measure it.

| Patch | What it does | Result |
|---|---|---|
| `merged-markers.patch` | Draws all the markers of a `scatter` trace as one SVG path, when the markers are opaque, have no outline, and share one style. Set `window.PLOTLY_SPIKE_MERGE_MARKERS = true` before the plot call to turn it on. | 10,000 markers: 118 ms to 26 ms to the first frame. Hover, restyle and relayout work. During a zoom drag the markers stretch until mouse up, because plotly scales each point node there. |
| `compile-hints-spike.patch` | Adds V8 compile hints for the functions that run on the first plot. | No gain in time to the first chart, also with a throttled network. |
| `d3-spike.patch` | Replaces the hot `@plotly/d3` v3 selection methods with faster versions that keep the v3 behavior. | Within the noise. |
