import { describe, expect } from 'vitest';
import Plotly from '../../lib/index';
import type { GraphDiv } from '../../src/types';
import mouseEvent from '../jasmine/assets/mouse_event';
import { test } from './fixtures';

const MINUS = '\u2212';
const size = { width: 500, height: 500, margin: { l: 50, r: 50, t: 50, b: 50 } };
const closeTo = (values: number[], precision?: number) => values.map((v) => expect.closeTo(v, precision));

/** Return the full x or y axis with the internal methods that the `FullLayout` type does not declare */
const fullAxis = (gd: GraphDiv, name = 'yaxis') => (gd._fullLayout as any)[name];

function tickLabels(gd: GraphDiv, name?: string): string[] {
    return fullAxis(gd, name)
        ._vals.filter((tick: any) => !tick.minor)
        .map((tick: any) => tick.text);
}

function minorTickValues(gd: GraphDiv): number[] {
    const ax = fullAxis(gd);
    return ax._vals.filter((tick: any) => tick.minor).map((tick: any) => ax.l2c(tick.x));
}

async function plotAxis(gd: GraphDiv, axis: any, data: any[] = [{ y: [0, 1] }]) {
    await Plotly.newPlot(gd, data, { ...size, xaxis: { range: [0, 1] }, yaxis: { type: 'arcsinh', ...axis } } as any);
}

function drag(x0: number, y0: number, x1: number, y1: number) {
    mouseEvent('mousemove', x0, y0);
    mouseEvent('mousedown', x0, y0);
    mouseEvent('mousemove', x1, y1);
    mouseEvent('mouseup', x1, y1);
}

describe('arcsinh axis conversions', () => {
    test('put opposite values at opposite sides of zero, and invert exactly', async ({ gd }) => {
        await plotAxis(gd, { range: [-1000, 1000], linearthreshold: 10 });
        const ax = fullAxis(gd);

        expect(ax.c2p(0)).toBe(200);
        expect(ax.c2p(-1000)).toBe(400);
        expect(ax.c2p(50) + ax.c2p(-50)).toBeCloseTo(400);
        for (const v of [-1000, -3, 0, 0.5, 200]) {
            expect(ax.l2c(ax.c2l(v))).toBeCloseTo(v);
            expect(ax.r2l(v)).toBe(ax.c2l(v));
        }
        expect(ax.c2p('not a number')).toBeUndefined();
    });

    test('replace a threshold that is not positive with the default', async ({ gd }) => {
        await plotAxis(gd, { linearthreshold: 0 });
        expect(fullAxis(gd).linearthreshold).toBe(1);
        await Plotly.relayout(gd, 'yaxis.linearthreshold', -5);
        expect(fullAxis(gd).linearthreshold).toBe(1);
    });

    test('share one threshold between matching axes', async ({ gd }) => {
        const axis = { type: 'arcsinh', range: [-100, 100] };
        await Plotly.newPlot(gd, [{ y: [1, 2] }, { y: [1, 2], yaxis: 'y2' }], {
            yaxis: { ...axis, linearthreshold: 5 },
            yaxis2: { ...axis, matches: 'y', overlaying: 'y' }
        } as any);
        expect(fullAxis(gd, 'yaxis2').linearthreshold).toBe(5);
    });
});

describe('arcsinh axis ticks', () => {
    test.for<[string, any, string[]]>([
        ['powers of 10', { dtick: 1, range: [-150, 150] }, ['-100', '-10', '-1', '0', '1', '10', '100']],
        [
            'every second power, without ticks close to zero',
            { dtick: 2, range: [-2e4, 2e4] },
            ['-10k', '-100', '0', '100', '10k']
        ],
        ['small digits', { dtick: 'D2', range: [-12, 12] }, ['-10', '-5', '-2', '-1', '0', '1', '2', '5', '10']],
        ['linear steps', { dtick: 'L250', tick0: 100, range: [-200, 700] }, ['-150', '100', '350', '600']],
        [
            'no powers below the threshold',
            { dtick: 1, linearthreshold: 50, range: [-2000, 2000] },
            ['-1000', '-100', '0', '100', '1000']
        ],
        ['a reversed range', { dtick: 1, range: [20, -20] }, ['10', '1', '0', '-1', '-10']],
        ['a range far from zero', { range: [100, 500], nticks: 5 }, ['100', '200', '300', '400', '500']],
        ['a range below the threshold', { range: [-0.01, 0.01], nticks: 5 }, ['-0.01', '-0.005', '0', '0.005', '0.01']],
        ['a range over many decades', { range: [-1e5, 1e5] }, ['-10k', '-100', '0', '100', '10k']],
        ['tickvals', { tickvals: [-50, -3.3, 0, 77], range: [-100, 100] }, ['-50', '-3.3', '0', '77']],
        ['tickformat', { dtick: 1, tickformat: '.1f', range: [-10, 10] }, ['-10.0', '-1.0', '0.0', '1.0', '10.0']]
    ])('for %s', async ([, axis, expected], { gd }) => {
        await plotAxis(gd, axis);
        expect(tickLabels(gd)).toEqual(expected.map((label) => label.replace('-', MINUS)));
    });

    test('keep the labels of ticklabelstep on the same ticks when the range moves', async ({ gd }) => {
        await plotAxis(gd, { dtick: 1, ticklabelstep: 2, range: [-150, 150] });
        expect(tickLabels(gd)).toEqual(['', `${MINUS}10`, '', '0', '', '10', '']);
        await Plotly.relayout(gd, 'yaxis.range', [-15, 1500]);
        expect(tickLabels(gd)).toEqual([`${MINUS}10`, '', '0', '', '10', '', '1000']);
    });

    test('add minor ticks one decade below the threshold', async ({ gd }) => {
        await plotAxis(gd, { dtick: 1, range: [0, 10], minor: { ticks: 'outside' } });
        const below = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
        expect(minorTickValues(gd)).toEqual(closeTo([...below, 2, 3, 4, 5, 6, 7, 8, 9]));

        await Plotly.relayout(gd, 'yaxis.dtick', 'L5');
        expect(minorTickValues(gd)).toEqual(closeTo([1, 2, 3, 4, 6, 7, 8, 9]));
    });
});

describe('arcsinh axis autorange', () => {
    const data = [{ y: [-400, 3, 5000], mode: 'lines' }];

    test('covers negative, zero and positive data in data units', async ({ gd }) => {
        await plotAxis(gd, {}, data);
        const { range, c2p } = fullAxis(gd);
        expect(range[0]).toBeLessThan(-400);
        expect(range[1]).toBeGreaterThan(5000);
        // the usual padding of 5% of the axis length on the two sides
        expect([c2p(5000), c2p(-400)]).toEqual(closeTo([20, 380], 1));
    });

    test('starts bars at zero', async ({ gd }) => {
        await plotAxis(gd, {}, [{ type: 'bar', y: [20, 3000] }]);
        expect(fullAxis(gd).range[0]).toBe(0);
    });

    test.for<[string, any, number, number]>([
        ['a partial range', { range: [null, 1e5] }, 1, 1e5],
        ['minallowed', { autorangeoptions: { minallowed: -10 } }, 0, -10],
        ['clipmax', { autorangeoptions: { clipmax: 100 } }, 1, 100],
        ['include', { autorangeoptions: { include: [-1e6] } }, 0, -1e6],
        ['rangemode', { rangemode: 'nonnegative' }, 0, 0]
    ])('respects %s', async ([, axis, end, expected], { gd }) => {
        await plotAxis(gd, axis, data);
        expect(fullAxis(gd).range[end]).toBeCloseTo(expected);
    });
});

describe('arcsinh axis interactions', () => {
    const data = [{ x: [0.5, 0.5, 0.5], y: [-100, 0, 100], mode: 'markers' }];

    test('zoom to the values under the zoom box', async ({ gd }) => {
        await plotAxis(gd, { range: [-1000, 1000] }, data);
        const { c2p } = fullAxis(gd);
        drag(100, 50 + c2p(200), 400, 50 + c2p(-20));
        await expect.poll(() => gd.layout?.yaxis?.range).toEqual([expect.closeTo(-20, 0), expect.closeTo(200, -1)]);
    });

    test('pan by the same number of pixels at the two ends', async ({ gd }) => {
        await plotAxis(gd, { range: [-1000, 1000] }, data);
        await Plotly.relayout(gd, 'dragmode', 'pan');
        const { p2c } = fullAxis(gd);
        const expected = [p2c(350), p2c(-50)];
        drag(200, 200, 200, 250);
        await expect.poll(() => gd.layout?.yaxis?.range).toEqual(closeTo(expected, 3));
    });

    test('show the data value on hover', async ({ gd }) => {
        await plotAxis(gd, { range: [-1000, 1000] }, [{ ...data[0], y: [-123.4, 0, 100], hoverinfo: 'y' }]);
        mouseEvent('mousemove', 250, 50 + fullAxis(gd).c2p(-123.4));
        await expect.poll(() => gd.querySelector('.hovertext')?.textContent).toBe(`${MINUS}123.4`);
    });

    test('keep annotations and the range at the same data value when the type changes from or to log', async ({
        gd
    }) => {
        await plotAxis(gd, { type: 'log', range: [0, 3] }, data);
        await Plotly.relayout(gd, 'annotations[0]', { x: 0.5, y: 2, text: 'at 100' });

        await Plotly.relayout(gd, 'yaxis.type', 'arcsinh');
        expect(gd.layout?.annotations?.[0].y).toBeCloseTo(100);
        expect(gd.layout?.yaxis?.range).toEqual(closeTo([1, 1000]));

        await Plotly.relayout(gd, 'yaxis.type', 'log');
        expect(gd.layout?.annotations?.[0].y).toBeCloseTo(2);
        expect(gd.layout?.yaxis?.range).toEqual(closeTo([0, 3]));
    });

    test('move the y range through the transformed values in a transition', async ({ gd }) => {
        await plotAxis(gd, { range: [-10, 10] }, data);
        const upperEnds: number[] = [];
        const record = () => {
            upperEnds.push(fullAxis(gd).range[1]);
            if (upperEnds[upperEnds.length - 1] < 1000) requestAnimationFrame(record);
        };
        requestAnimationFrame(record);
        await Plotly.animate(gd, { layout: { yaxis: { range: [-1000, 1000] } } } as any, {
            transition: { duration: 100 },
            frame: { duration: 100 }
        });
        await expect.poll(() => upperEnds[upperEnds.length - 1]).toBeCloseTo(1000);
        expect(Math.min(...upperEnds)).toBeCloseTo(10);
        expect(fullAxis(gd).range).toEqual(closeTo([-1000, 1000]));
    });
});

describe('traces on arcsinh axes', () => {
    test('histogram bins are uniform in data values and reconcile explicit starts', async ({ gd }) => {
        const x = [-35, -25, -4, 2, 15, 38];
        await Plotly.newPlot(
            gd,
            [
                { type: 'histogram', x, xbins: { start: -40, end: 40, size: 10 } },
                { type: 'histogram', x, xbins: { start: -20, end: 40, size: 10 } }
            ] as any,
            { xaxis: { type: 'arcsinh' }, barmode: 'overlay' } as any
        );
        expect(gd.calcdata?.[0].map(({ p }: any) => p)).toEqual([-35, -25, -15, -5, 5, 15, 25, 35]);
        expect(gd.calcdata?.[1].map(({ p }: any) => p)).toEqual([-5, 5, 15, 25, 35]);
    });

    test('heatmap brick edges are halfway between the centers on screen', async ({ gd }) => {
        await Plotly.newPlot(gd, [{ type: 'heatmap', x: [-100, 0, 100], z: [[1, 2, 3]] }], {
            xaxis: { type: 'arcsinh' }
        } as any);
        const { c2p } = fullAxis(gd, 'xaxis');
        const edges = (gd.calcdata as any)[0][0].x;
        expect(c2p(edges[1])).toBeCloseTo((c2p(-100) + c2p(0)) / 2, 1);
        expect(c2p(edges[2])).toBeCloseTo((c2p(0) + c2p(100)) / 2, 1);
    });
});
