const Plotly = require('../../../lib/index');
const { hidesCoveredPoints, uncoveredPoints } = require('../../../src/traces/scattergl/covered_points');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

describe('scattergl covered points', function() {
    const view = { range: [0, 0, 100, 100], width: 100, height: 100 };
    const kept = (points, v = view) => Array.from(uncoveredPoints(points.flat(), v, 6));

    it('keeps the last point of each 1px cell, in draw order', function() {
        expect(kept([[5.1, 5.1], [50, 50], [5.9, 5.2], [6.1, 5.2]])).toEqual([1, 2, 3]);
    });

    it('skips missing points and points too far out to show', function() {
        expect(kept([[NaN, 1], [-20, 50], [-3, 50], [103, 50], [120, 50]])).toEqual([2, 3]);
    });

    it('handles reversed ranges', function() {
        expect(kept([[5.1, 5.1], [5.3, 5.3], [50, 50]], { ...view, range: [100, 100, 0, 0] })).toEqual([1, 2]);
    });

    it('keeps the same points after a pan', function() {
        const points = Array.from({ length: 500 }, (_, i) => [40 + ((i * 7919) % 1000) / 100, 40 + ((i * 104729) % 1000) / 100]);
        const panned = { ...view, range: [10.37, -7.81, 110.37, 92.19] };
        expect(kept(points, panned)).toEqual(kept(points));
        expect(kept(points).length).toBeLessThan(points.length);
    });

    const marker = { color: 'red', line: { width: 0 }, opacity: 1, size: 6, symbol: 'circle' };
    const colors = [1, 2];
    [
        ['one opaque color', {}, true],
        ['an opaque colorscale', { color: colors, colorscale: [[0, 'red'], [1, 'blue']] }, true],
        ['a colorscale with transparency', { color: colors, colorscale: [[0, 'red'], [1, 'rgba(0,0,0,0)']] }, false],
        ['an array of color strings', { color: ['red', 'blue'] }, false],
        ['a transparent color', { color: 'rgba(255,0,0,0.5)' }, false],
        ['marker opacity', { opacity: 0.5 }, false],
        ['an array of opacities', { opacity: [1, 1] }, false],
        ['an open symbol', { symbol: 'circle-open' }, false],
        ['an array of symbols', { symbol: ['circle', 'square'] }, false],
        ['an array of sizes', { size: [6, 6] }, false],
        ['small markers', { size: 2 }, false],
        ['an opaque border', { line: { width: 1, color: 'blue' } }, true],
        ['a transparent border', { line: { width: 1, color: 'rgba(0,0,0,0.2)' } }, false]
    ].forEach(([name, change, expected]) => {
        it((expected ? 'hides' : 'does not hide') + ' covered points for ' + name, function() {
            const trace = { opacity: 1, _length: 1e6, marker: { ...marker, ...change } };
            expect(hidesCoveredPoints(trace)).toBe(expected);
            expect(hidesCoveredPoints({ ...trace, _length: 1000 })).toBe(false);
            expect(hidesCoveredPoints({ ...trace, opacity: 0.5 })).toBe(false);
        });
    });

    it('@gl draws the first and the last point of a big trace', function(done) {
        const gd = createGraphDiv();
        const n = 2e5;
        const x = new Float64Array(n);
        x[0] = -1;
        x[n - 1] = 1;
        const inkAt = (gl, xVal) => {
            const { _length, l2p } = gd._fullLayout.xaxis;
            const ratio = gl.drawingBufferWidth / gd._fullLayout.width;
            const { l, b } = gd._fullLayout._size;
            const px = new Uint8Array(4);
            expect(_length).toBeGreaterThan(0);
            gl.readPixels((l + l2p(xVal)) * ratio, (b + gd._fullLayout.yaxis._length / 2) * ratio, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px[3];
        };

        Plotly.newPlot(gd, [{ type: 'scattergl', mode: 'markers', x, y: new Float64Array(n) }], { width: 500, height: 400 })
            .then(function() {
                const canvas = gd.querySelector('.gl-canvas-context');
                const gl = canvas.getContext('webgl') || canvas.getContext('webgl2');
                expect([-1, 0, 1].map((v) => inkAt(gl, v))).toEqual([255, 255, 255]);
                expect(inkAt(gl, 0.5)).toBe(0);
                return Plotly.relayout(gd, 'xaxis.range', [-1.5, 0.5]);
            })
            .then(function() {
                const canvas = gd.querySelector('.gl-canvas-context');
                const gl = canvas.getContext('webgl') || canvas.getContext('webgl2');
                expect([-1, 0].map((v) => inkAt(gl, v))).toEqual([255, 255]);
            })
            .then(() => destroyGraphDiv())
            .then(done, done.fail);
    });
});
