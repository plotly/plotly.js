// The benchmark dimensions. Each scenario names an adapter kind, a data
// generator, and options. `iters` marks a repeated operation on an existing
// chart (update, stream, resize): the reported time is the median per step.
(function () {
    const D = window.BenchData;
    const S = (count, n, seed, gen) => () => D.series(count, n, seed || 1, gen);

    window.BenchScenarios = {
        load: { kind: 'load', desc: 'Script load, parse and evaluate' },

        'line-1k': { kind: 'line', data: S(1, 1e3), desc: 'Line, 1 series x 1,000 points' },
        'line-100k': { kind: 'line', data: S(1, 1e5), desc: 'Line, 1 series x 100,000 points' },
        'line-1m': {
            kind: 'line',
            data: S(1, 1e6),
            opts: { glAt: 1 },
            desc: 'Line, 1 series x 1,000,000 points'
        },
        'lines-10x10k': {
            kind: 'line',
            data: S(10, 1e4),
            desc: 'Line, 10 series x 10,000 points'
        },
        'traces-100x100': {
            kind: 'line',
            data: S(100, 100),
            desc: 'Many series: 100 series x 100 points'
        },
        'traces-1000x10': {
            kind: 'line',
            data: S(1000, 10),
            desc: 'Many series: 1,000 series x 10 points'
        },
        'scatter-10k': {
            kind: 'line',
            data: S(1, 1e4, 7, D.cloud),
            opts: { markers: true },
            desc: 'Scatter markers, 10,000 points'
        },
        'scatter-100k': {
            kind: 'line',
            data: S(1, 1e5, 7, D.cloud),
            opts: { markers: true, glAt: 1 },
            desc: 'Scatter markers, 100,000 points'
        },
        'area-stacked-10x1k': {
            kind: 'line',
            data: S(10, 1e3, 3),
            opts: { stacked: true },
            desc: 'Stacked area, 10 series x 1,000 points'
        },
        'bar-100': { kind: 'bar', data: () => D.bars(1, 100, 5), desc: 'Bar, 100 bars' },
        'bar-10k': { kind: 'bar', data: () => D.bars(1, 1e4, 5), desc: 'Bar, 10,000 bars' },
        'bar-stacked-20x50': {
            kind: 'bar',
            data: () => D.bars(20, 50, 5),
            opts: { stacked: true },
            desc: 'Stacked bar, 20 series x 50 categories'
        },
        'heatmap-100': {
            kind: 'heatmap',
            data: () => D.grid(100, 100, 9),
            desc: 'Heatmap, 100 x 100 cells'
        },
        'heatmap-1000': {
            kind: 'heatmap',
            data: () => D.grid(1000, 1000, 9),
            desc: 'Heatmap, 1000 x 1000 cells'
        },
        'pie-50': { kind: 'pie', data: () => D.bars(1, 50, 11), desc: 'Pie, 50 slices' },
        'grid-16': {
            kind: 'grid',
            data: S(16, 1e3, 13),
            desc: 'Small multiples, 4 x 4 grid of 1,000-point lines'
        },
        'update-10k': {
            kind: 'update',
            base: 'line',
            data: S(1, 1e4, 17),
            iters: 20,
            desc: 'Replace data of a 10,000-point line (per update)'
        },
        'stream-100': {
            kind: 'stream',
            base: 'line',
            data: S(1, 1e3, 19),
            iters: 50,
            k: 100,
            desc: 'Append 100 points to a growing line (per append)'
        },
        resize: {
            kind: 'resize',
            base: 'line',
            data: S(3, 1e4, 23),
            iters: 10,
            desc: 'Resize a 3 x 10,000-point line chart (per resize)'
        }
    };
})();
