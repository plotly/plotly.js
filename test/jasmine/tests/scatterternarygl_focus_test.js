const Plotly = require('../../../lib/index');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

describe('scatterternarygl layers', () => {
    let gd;

    beforeEach(() => {
        gd = createGraphDiv();
    });
    afterEach(() => {
        Plotly.purge(gd);
        destroyGraphDiv();
    });

    const ink = (layer) => {
        const canvas = gd.querySelector('.gl-canvas-' + layer);
        const gl = canvas.getContext('webgl');
        const data = new Uint8Array(4 * canvas.width * canvas.height);
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        return data.reduce((sum, v, i) => sum + (i % 4 === 3 && v > 0 ? 1 : 0), 0);
    };

    it('@gl draws the points, and draws the selected ones on the focus layer', async () => {
        const trace = { type: 'scatterternarygl', mode: 'markers', a: [1, 2, 3], b: [3, 2, 1], c: [1, 1, 1] };
        await Plotly.newPlot(gd, [trace], { width: 400, height: 400 });
        expect(ink('context')).toBeGreaterThan(50);
        expect(ink('focus')).toBe(0);

        await Plotly.restyle(gd, 'selectedpoints', [[0]]);
        expect(ink('focus')).toBeGreaterThan(10);
    });
});
