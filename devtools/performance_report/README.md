# Performance investigations

A slide deck on the speed and the bundle size of plotly.js, from December 2026. Open [index.html](index.html) in a browser. To get a PDF, print that page.

- Each slide names its branch. Each branch has one idea, with the diff, the times against `main` and ECharts, and the risk.
- `perf/combined-all-3` has all the ideas that work together.
- The karma suites and the image tests were not run. Each slide names the suites to run.

The slides are in `slides/`, in the order of `order.json`. After an edit, run `node devtools/performance_report/build.mjs`.
