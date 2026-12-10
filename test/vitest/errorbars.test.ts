import { describe, expect } from 'vitest';
import Plotly from '../../lib/index';
import type { GraphDiv } from '../../src/types';
import { test } from './fixtures';

function expectBarCounts(gd: GraphDiv, xCount: number, yCount: number) {
    expect(gd.querySelectorAll('.xerror')).toHaveLength(xCount);
    expect(gd.querySelectorAll('.yerror')).toHaveLength(yCount);
}

function expectAxisRanges(gd: GraphDiv, xrange: number[], yrange: number[]) {
    const closeTo = (range: number[]) => range.map((v) => expect.closeTo(v, 3));
    expect(gd._fullLayout?.xaxis?.range).toEqual(closeTo(xrange));
    expect(gd._fullLayout?.yaxis?.range).toEqual(closeTo(yrange));
}

/** Return the error bar ends of each point of the first trace, without the ends that the point lacks */
function errorBarEnds(gd: GraphDiv) {
    return gd.calcdata?.[0].map(({ xs, xh, ys, yh }: any) =>
        Object.fromEntries(Object.entries({ xs, xh, ys, yh }).filter(([, v]) => v !== undefined))
    );
}

describe('errorbar plotting', () => {
    test('should autorange to the visible bars and remove invisible bars', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                {
                    y: [1, 2, 3],
                    error_x: { type: 'constant', value: 0.5 },
                    error_y: { type: 'sqrt' }
                }
            ],
            { width: 400, height: 400 }
        );
        expectAxisRanges(gd, [-0.6667, 2.6667], [-0.2629, 4.9949]);
        expectBarCounts(gd, 3, 3);

        await Plotly.restyle(gd, { 'error_x.visible': false });
        expectAxisRanges(gd, [-0.1511, 2.1511], [-0.2629, 4.9949]);
        expectBarCounts(gd, 0, 3);

        await Plotly.restyle(gd, { 'error_y.visible': false });
        expectAxisRanges(gd, [-0.1511, 2.1511], [0.8451, 3.1549]);
        expectBarCounts(gd, 0, 0);

        await Plotly.restyle(gd, { 'error_x.visible': true, 'error_y.visible': true });
        expectAxisRanges(gd, [-0.6667, 2.6667], [-0.2629, 4.9949]);
        expectBarCounts(gd, 3, 3);
    });

    test('shows half errorbars and removes individual bars that disappear', async ({ gd }) => {
        await Plotly.newPlot(gd, [
            {
                x: [0, 10, 20],
                y: [30, 40, 50],
                error_x: { type: 'data', array: [2, 3], visible: true, symmetric: false },
                error_y: { type: 'data', arrayminus: [4], visible: true, symmetric: false }
            }
        ]);
        expectBarCounts(gd, 2, 1);
        expect(errorBarEnds(gd)).toEqual([{ xs: 0, xh: 2, ys: 26, yh: 30 }, { xs: 10, xh: 13 }, {}]);

        await Plotly.restyle(gd, { 'error_x.array': [[1]], 'error_y.arrayminus': [[5, 6]] });
        expectBarCounts(gd, 1, 2);
        expect(errorBarEnds(gd)).toEqual([{ xs: 0, xh: 1, ys: 25, yh: 30 }, { ys: 34, yh: 40 }, {}]);

        await Plotly.restyle(gd, { 'error_x.array': [[7, 8]], 'error_y.arrayminus': [[9]] });
        expectBarCounts(gd, 2, 1);
        expect(errorBarEnds(gd)).toEqual([{ xs: 0, xh: 7, ys: 21, yh: 30 }, { xs: 10, xh: 18 }, {}]);
    });
});
