import { describe, expect } from 'vitest';
import Plotly from '../../lib/index';
import type { GraphDiv } from '../../src/types';
import mock from '../image/mocks/sankey_energy.json';
import drag from '../jasmine/assets/drag';
import { test } from './fixtures';

const label = 'Solid';
const move = [50, -50];

/** Return the on-screen center of the node with the given label */
function nodeCenter(gd: GraphDiv) {
    const node = [...gd.querySelectorAll('.sankey-node')].find((n) => n.textContent === label);
    if (!node) throw new Error(`No sankey node with the label ${label}`);
    const { left, right, top, bottom } = node.getBoundingClientRect();
    return { node, x: (left + right) / 2, y: (top + bottom) / 2 };
}

/**
 * Drag the node, and return its center before and after the drag.
 *
 * @param gd - Graph div with a sankey plot
 * @param waitForPointer - Hold the mouse button until the node reaches the pointer, for the force layout of `snap`
 */
async function dragNode(gd: GraphDiv, waitForPointer = false) {
    const before = nodeCenter(gd);
    // TypeScript infers `{}` for the return value of the JavaScript helper
    const { start, end }: Record<'start' | 'end', () => Promise<unknown>> = drag.makeFns({
        node: before.node,
        dpos: move,
        nsteps: 10
    }) as any;
    await start();
    if (waitForPointer) {
        await expect.poll(() => nodeCenter(gd).y).toBeCloseTo(before.y + move[1], 0);
    }
    await end();
    return { before, after: nodeCenter(gd) };
}

describe('sankey drag interactions', () => {
    test.for(['freeform', 'perpendicular', 'snap'])(
        'should change the position of a node on drag in arrangement %s',
        async (arrangement, { gd }) => {
            // The JSON type of the mock has no `arrangement`, and its strings are too wide for `Data`
            const figure: any = structuredClone(mock);
            figure.data[0].arrangement = arrangement;
            await Plotly.newPlot(gd, figure);

            const { before, after } = await dragNode(gd, arrangement === 'snap');
            // Only `freeform` lets the node leave its column
            if (arrangement === 'freeform') expect(after.x, 'final x position').toBeCloseTo(before.x + move[0], 0);
            expect(after.y, 'final y position').toBeCloseTo(before.y + move[1], 0);
        }
    );

    test.for([
        { orientation: 'h', direction: 'reversed' },
        { orientation: 'v', direction: 'reversed' }
    ])(
        'should change the position of a node on drag - orientation $orientation, direction $direction',
        async ({ orientation, direction }, { gd }) => {
            // The JSON type of the mock has no `arrangement`, and its strings are too wide for `Data`
            const figure: any = structuredClone(mock);
            Object.assign(figure.data[0], { arrangement: 'freeform', orientation, direction });
            await Plotly.newPlot(gd, figure);

            // The mirror transform must not change where the node lands on screen
            const { before, after } = await dragNode(gd);
            expect(after.x, 'final x position').toBeCloseTo(before.x + move[0], 0);
            expect(after.y, 'final y position').toBeCloseTo(before.y + move[1], 0);
        }
    );
});
