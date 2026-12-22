const Plotly = require('../../../lib/index');
const { layersPerCell, uncoveredPoints } = require('../../../src/traces/scattergl/covered_points');
const createGraphDiv = require('../assets/create_graph_div');
const destroyGraphDiv = require('../assets/destroy_graph_div');

describe('scattergl covered points', function() {
    const view = { range: [0, 0, 100, 100], width: 100, height: 100 };
    const kept = (points, v = view, layers = 1, ids = null) => Array.from(uncoveredPoints(points.flat(), ids, v, 6, layers));

    it('keeps the last point of each 1px cell, in draw order', function() {
        expect(kept([[5.1, 5.1], [50, 50], [5.9, 5.2], [6.1, 5.2]])).toEqual([1, 2, 3]);
    });

    it('keeps as many points per cell as it is told to', function() {
        const points = [[5, 5], [5, 5], [5, 5], [50, 50], [5, 5]];
        expect(kept(points, view, 2)).toEqual([2, 3, 4]);
        expect(kept(points, view, 3)).toEqual([1, 2, 3, 4]);
        expect(kept(points, view, 9)).toEqual([0, 1, 2, 3, 4]);
    });

    it('looks only at the given ids, and keeps their order', function() {
        const points = [[5, 5], [5, 5], [5, 5], [50, 50]];
        expect(kept(points, view, 1, [3, 1, 0])).toEqual([3, 0]);
        expect(kept(points, view, 1, Uint8Array.of(0, 1))).toEqual([1]);
        expect(kept(points, view, 1, [])).toEqual([]);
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
    const trace = { opacity: 1, _length: 1e6, marker };
    // two layers hide small errors between the cells. Transparent markers need more to add up to the same color.
    [
        ['one opaque color', {}, 2],
        ['an opaque colorscale', { color: colors, colorscale: [[0, 'red'], [1, 'blue']] }, 2],
        ['a transparent color', { color: 'rgba(255,0,0,0.5)' }, 4],
        ['marker opacity', { opacity: 0.2 }, 7],
        ['small and very transparent markers', { opacity: 0.05, size: 5 }, 27],
        ['a colorscale with transparency', { color: colors, colorscale: [[0, 'red'], [1, 'rgba(0,0,0,0.05)']] }, 23],
        ['an invisible color', { color: 'rgba(0,0,0,0)' }, 0],
        ['an array of color strings', { color: ['red', 'blue'] }, 0],
        ['an array of opacities', { opacity: [1, 1] }, 0],
        ['an open symbol', { symbol: 'circle-open' }, 0],
        ['an array of symbols', { symbol: ['circle', 'square'] }, 0],
        ['an array of sizes', { size: [6, 6] }, 0],
        ['small markers', { size: 2 }, 0],
        ['an opaque border', { line: { width: 1, color: 'blue' } }, 2],
        ['a transparent border', { line: { width: 1, color: 'rgba(0,0,0,0.2)' } }, 7]
    ].forEach(([name, change, expected]) => {
        it('draws ' + (expected || 'all') + ' points per cell for ' + name, function() {
            const changed = { ...trace, marker: { ...marker, ...change } };
            expect(layersPerCell(changed, undefined)).toBe(expected);
            expect(layersPerCell({ ...changed, _length: 1000 }, undefined)).toBe(0);
        });
    });

    it('takes the opacity of the trace and the style of a selection into account', function() {
        expect(layersPerCell({ ...trace, opacity: 0.2 }, undefined)).toBe(7);
        expect(layersPerCell(trace, { marker: { opacity: 0.2 } })).toBe(7);
        expect(layersPerCell(trace, { marker: { size: 2 } })).toBe(0);
        expect(layersPerCell(trace, { marker: { color: 'rgba(255,0,0,0.05)' } })).toBe(23);
        expect(layersPerCell({ ...trace, marker: { ...marker, color: colors, colorscale: [[0, 'rgba(0,0,0,0.05)'], [1, 'red']] } }, { marker: { color: 'red' } })).toBe(2);
    });

    [1, 0.3].forEach((opacity) => {
        it('@gl looks the same as with all points, also in a selection, for opacity ' + opacity, async function() {
            const n = 2e5;
            const x = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 1.3) * Math.cos(i * 0.7));
            const y = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) * Math.cos(i * 2.1));
            const selectedpoints = Array.from({ length: n / 4 }, (_, i) => 4 * i);
            const layout = { width: 300, height: 300, dragmode: 'select' };
            const trace = { type: 'scattergl', mode: 'markers', x, y, marker: { opacity, size: 6 }, selectedpoints };

            const gd = createGraphDiv();
            await Plotly.newPlot(gd, [trace], layout);
            const { _scene } = gd._fullLayout._plots.xy;
            const look = () => ['context', 'focus'].map((layer) => {
                const canvas = gd.querySelector('.gl-canvas-' + layer);
                const gl = canvas.getContext('webgl') || canvas.getContext('webgl2');
                gl.disable(gl.SCISSOR_TEST);
                gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
                _scene.draw();
                const out = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
                gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, out);
                return { data: out, width: gl.drawingBufferWidth };
            });
            const few = look();
            const { layers } = _scene.markerOptions[0];
            expect(Math.min(layers.base, layers.selected, layers.unselected)).toBeGreaterThan(1);
            _scene.markerOptions[0].layers = { base: 0, selected: 0, unselected: 0 };
            const all = look();
            destroyGraphDiv();

            // At the edge of a dense area the soft edges of all markers add up, so look inside it only
            few.forEach((pixels, k) => {
                const { data, width } = all[k];
                const isInside = (i) => [-3, 0, 3].every((dy) => [-3, 0, 3].every((dx) => data[i + 4 * (dy * width + dx)] > 0));
                let inside = 0;
                let off = 0;
                for (let i = 3; i < data.length; i += 4) {
                    if (!isInside(i)) continue;
                    inside++;
                    if (Math.abs(data[i] - pixels.data[i]) > 8) off++;
                }
                expect(inside).toBeGreaterThan(10000);
                expect(off / inside).toBeLessThan(0.005);
            });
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
