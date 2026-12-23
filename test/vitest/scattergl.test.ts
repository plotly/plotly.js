import { describe, expect } from 'vitest';
import Plotly from '../../lib/index';
import type { GraphDiv } from '../../src/types';
import { test } from './fixtures';

function linePositions(gd: GraphDiv): number[] {
    const stash = gd.calcdata?.[0][0].t;
    return stash._scene.lineOptions[stash.index].positions;
}

describe('scattergl splines', () => {
    test('matches the quadratic end segments of scatter and keeps the original marker positions', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [{ type: 'scattergl', mode: 'lines+markers', y: [0, 1, 0], line: { shape: 'spline' } }],
            {
                width: 500,
                height: 300,
                margin: { l: 50, r: 50, t: 50, b: 50 },
                xaxis: { range: [0, 2] },
                yaxis: { range: [0, 1] }
            }
        );
        const points = linePositions(gd);
        const original = [0, 0, 1, 1, 2, 0];
        expect(gd.calcdata?.[0][0].t.positions).toEqual(original);
        // The first quadratic has control point (2/3, 1) and midpoint (7/12, 3/4).
        const x = 7 / 12;
        const i = points.findIndex((v, j) => j % 2 === 0 && v >= x);
        const t = (x - points[i - 2]) / (points[i] - points[i - 2]);
        const y = points[i - 1] + t * (points[i + 1] - points[i - 1]);
        expect(Math.abs(y - 0.75) * 200).toBeLessThan(0.5);

        await Plotly.restyle(gd, { 'line.smoothing': 0 });
        expect(linePositions(gd)).toEqual(original);
    });

    test('ends a spline at a gap and joins valid points only when requested', async ({ gd }) => {
        await Plotly.newPlot(gd, [
            { type: 'scattergl', mode: 'lines', y: [null, 1, 2, null, 2, 1, null], line: { shape: 'spline' } }
        ]);
        const split = linePositions(gd);
        expect(split.slice(0, 4)).toEqual([1, 1, 2, 2]);
        expect(split[5]).toBeNaN();
        expect(split.slice(6)).toEqual([4, 2, 5, 1]);
        await Plotly.restyle(gd, { connectgaps: true });
        const points = linePositions(gd);
        expect(points.every(Number.isFinite)).toBe(true);
        expect(points.slice(0, 2)).toEqual([1, 1]);
        expect(points.slice(-2)).toEqual([5, 1]);
        expect(points.some((v, i) => i % 2 === 1 && v > 2)).toBe(true);
    });

    test('keeps a single point between two gaps', async ({ gd }) => {
        await Plotly.newPlot(gd, [
            { type: 'scattergl', mode: 'lines', y: [1, 2, null, 3, null, 2, 1], line: { shape: 'spline' } }
        ]);
        expect(linePositions(gd)).toEqual([0, 1, 1, 2, NaN, NaN, 3, 3, NaN, NaN, 5, 2, 6, 1]);
    });

    test('draws a valid spline next to a spline with no valid points', async ({ gd }) => {
        await Plotly.newPlot(gd, [
            { type: 'scattergl', mode: 'lines', y: [1, 3, 2], line: { shape: 'spline' } },
            { type: 'scattergl', mode: 'lines', y: [null, null], line: { shape: 'spline' } }
        ]);
        // The curve holds more vertices than the three data points.
        expect(linePositions(gd).length).toBeGreaterThan(6);
    });

    test('resamples a closed curve on zoom without adding marker or hover points', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                {
                    type: 'scattergl',
                    mode: 'lines+markers',
                    x: [1, 10, 100, 1],
                    y: [0, 2, 0, 0],
                    line: { shape: 'spline' }
                }
            ],
            { xaxis: { type: 'log', range: [2.5, -0.5] }, yaxis: { range: [-1, 3] } }
        );
        const before = linePositions(gd);
        expect(before.every(Number.isFinite)).toBe(true);
        expect(before.some((v, i) => i % 2 === 1 && v < 0)).toBe(true);
        expect(before.slice(0, 2)).toEqual(before.slice(-2));
        await Plotly.relayout(gd, { 'yaxis.range': [-0.5, 0.5] });
        expect(linePositions(gd)).not.toEqual(before);
        expect(gd.calcdata?.[0][0].t.positions).toEqual([0, 0, 1, 2, 2, 0, 0, 0]);
    });
});
