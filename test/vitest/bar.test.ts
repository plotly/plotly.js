import { expect } from 'vitest';
import Plotly from '../../lib/index';
import Fx from '../../src/components/fx';
import { test } from './fixtures';

test('unified hover swatch uses the dash of the hovered bar', async ({ gd }) => {
    // The last two bars have no entry in the dash array, so they draw solid
    await Plotly.newPlot(
        gd,
        [{ type: 'bar', y: [4, 3, 2, 1], marker: { line: { width: 3, dash: ['dash', 'dot'] } } }],
        { width: 600, height: 400, hovermode: 'x unified' }
    );

    for (const [xval, dasharray] of ['9px, 9px', '3px, 3px', '', ''].entries()) {
        Fx.hover(gd, { xval }, 'xy');
        await expect.poll(() => gd.querySelector('.hoverlayer .legendtitletext')?.textContent).toBe(String(xval));

        const swatch = gd.querySelector<SVGPathElement>('.hoverlayer .legendpoints path');
        expect(swatch?.style.strokeDasharray, `bar ${xval}`).toBe(dasharray);
    }
});
