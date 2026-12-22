const Plotly = require('../../../lib/index');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

describe('Many WebGL plots on one page', function() {
    const N = 18;
    let gds;

    beforeEach(() => {
        gds = Array.from({ length: N }, (_, i) => createGraphDiv('plot' + i));
    });
    afterEach(() => {
        gds.forEach((gd, i) => {
            Plotly.purge(gd);
            destroyGraphDiv('plot' + i);
        });
    });

    /** The pixels that the user sees, also when the canvas has a 2D context. */
    const pixels = (gd, layer) => {
        const canvas = gd.querySelector('.gl-canvas-' + layer);
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const ctx = copy.getContext('2d');
        ctx.drawImage(canvas, 0, 0);
        return ctx.getImageData(0, 0, copy.width, copy.height).data;
    };
    const ink = (data) => data.reduce((sum, v, i) => sum + (i % 4 === 3 && v > 0 ? 1 : 0), 0);

    const figure = (change) => [
        [{ type: 'scattergl', mode: 'lines+markers+text', x: [1, 2, 3], y: [2, 1, 3], text: ['a', 'b', 'c'], fill: 'tozeroy', error_y: { array: [1, 1, 1] }, ...change }],
        { width: 300, height: 250, margin: { l: 30, r: 10, t: 10, b: 30 }, dragmode: 'select' }
    ];
    const isShared = (gd, layer) => gd._fullLayout._glcanvas.data().some((d) => d.key === layer + 'Layer' && d.shared);

    it('@gl draws all of them, and the shared ones look the same', async () => {
        for(const gd of gds) await Plotly.newPlot(gd, ...figure());
        // the browser drops the oldest contexts in a later task
        await new Promise((resolve) => setTimeout(resolve, 200));

        expect(isShared(gds[0], 'context')).toBe(false);
        expect(isShared(gds[N - 1], 'context')).toBe(true);
        const first = pixels(gds[0], 'context');
        expect(ink(first)).toBeGreaterThan(1000);
        for(const gd of gds) expect(pixels(gd, 'context')).toEqual(first);
    });

    it('@gl keeps the plots apart when one of them zooms, resizes or shows a selection', async () => {
        for(const gd of gds) await Plotly.newPlot(gd, ...figure());
        const last = gds[N - 1];
        const other = pixels(gds[N - 2], 'context');
        const before = pixels(last, 'context');

        await Plotly.restyle(last, 'selectedpoints', [[0]]);
        expect(isShared(last, 'focus')).toBe(true);
        expect(ink(pixels(last, 'focus'))).toBeGreaterThan(10);
        await Plotly.restyle(last, 'selectedpoints', null);
        expect(ink(pixels(last, 'focus'))).toBe(0);
        expect(pixels(last, 'context')).toEqual(before);

        await Plotly.relayout(last, { 'xaxis.range': [0, 10], width: 600, height: 500 });
        expect(ink(pixels(last, 'context'))).toBeGreaterThan(1000);
        await Plotly.relayout(gds[N - 3], { 'xaxis.range': [0, 10] });
        expect(pixels(gds[N - 2], 'context')).toEqual(other);
    });

    it('@gl gives a plot its own contexts when it gets a trace type that cannot share', async () => {
        for(const gd of gds) await Plotly.newPlot(gd, ...figure());
        const last = gds[N - 1];
        const parcoords = { type: 'parcoords', dimensions: [{ values: [1, 2, 3] }, { values: [3, 1, 2] }] };
        await Plotly.react(last, [parcoords], { width: 300, height: 250 });
        expect(isShared(last, 'context')).toBe(false);
        expect(last.querySelector('.gl-canvas-context').getContext('webgl')).not.toBe(null);
    });

    it('@gl does not count plots that are gone', async () => {
        const [gd] = gds;
        for(let i = 0; i < 30; i++) await Plotly.newPlot(gd, ...figure());
        expect(isShared(gd, 'context')).toBe(false);
    });
});
