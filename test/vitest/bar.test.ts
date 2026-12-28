import { expect } from 'vitest';
import Plotly from '../../lib/index';
import Fx from '../../src/components/fx';
import type { Data } from '../../src/types';
import { test } from './fixtures';

const DASH = '9px, 9px';
const DOT = '3px, 3px';
const LONGDASH = '15px, 15px';
const SOLID = '';

const markerWithDash = <T extends string | string[]>(dash?: T) => ({ marker: { line: { width: 3, dash } } });

const dashCases: { name: string; trace: Data; bars: string[]; legend: string[] }[] = [
    {
        name: 'bar without a dash',
        trace: { type: 'bar', y: [3, 2, 1], ...markerWithDash() },
        bars: [SOLID, SOLID, SOLID],
        legend: [SOLID]
    },
    {
        name: 'bar with a dash array',
        trace: { type: 'bar', y: [3, 2, 1], ...markerWithDash(['dash', 'dot', 'solid']) },
        bars: [DASH, DOT, SOLID],
        legend: [DASH]
    },
    {
        name: 'bar with a dash length list',
        trace: { type: 'bar', y: [3, 2, 1], ...markerWithDash('5px,10px,2px,2px') },
        bars: Array(3).fill('5px, 10px, 2px, 2px'),
        legend: ['5px, 10px, 2px, 2px']
    },
    {
        name: 'funnel with a dash array',
        trace: { type: 'funnel', x: [3, 2, 1], ...markerWithDash(['dash', 'dot', 'solid']) },
        bars: [DASH, DOT, SOLID],
        legend: [DASH]
    },
    {
        name: 'waterfall with a dash per direction',
        trace: {
            type: 'waterfall',
            y: [10, -5, 5],
            measure: ['relative', 'relative', 'total'],
            increasing: markerWithDash('dash'),
            decreasing: markerWithDash('dot'),
            totals: markerWithDash('longdash')
        },
        bars: [DASH, DOT, LONGDASH],
        // The legend icon draws the increasing, totals and decreasing pieces in this order
        legend: [DASH, LONGDASH, DOT]
    }
];

test.for(dashCases)('draws the marker line dash: $name', async ({ trace, bars, legend }, { gd }) => {
    await Plotly.newPlot(gd, [trace], { showlegend: true });

    const dashes = (selector: string) =>
        [...gd.querySelectorAll<SVGPathElement>(selector)].map((path) => path.style.strokeDasharray);
    expect(dashes('.point > path')).toEqual(bars);
    expect(dashes('.legendpoints path')).toEqual(legend);
});

test('unified hover swatch uses the dash of the hovered bar', async ({ gd }) => {
    // The last two bars have no entry in the dash array, so they draw solid
    await Plotly.newPlot(
        gd,
        [{ type: 'bar', y: [4, 3, 2, 1], marker: { line: { width: 3, dash: ['dash', 'dot'] } } }],
        { width: 600, height: 400, hovermode: 'x unified' }
    );

    for (const [xval, dasharray] of [DASH, DOT, SOLID, SOLID].entries()) {
        Fx.hover(gd, { xval }, 'xy');
        await expect.poll(() => gd.querySelector('.hoverlayer .legendtitletext')?.textContent).toBe(String(xval));

        const swatch = gd.querySelector<SVGPathElement>('.hoverlayer .legendpoints path');
        expect(swatch?.style.strokeDasharray, `bar ${xval}`).toBe(dasharray);
    }
});
