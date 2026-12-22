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
 * Return the vertical center of the element that `selector` matches for the link from the node to `target`.
 *
 * @param gd - Graph div with a sankey plot
 * @param selector - `.sankey-link` or `.sankey-link-label`
 * @param target - Label of the target node
 */
function linkCenterY(gd: GraphDiv, selector: string, target: string) {
    const el = [...gd.querySelectorAll(selector)].find((e: any) => {
        const { source, target: t } = e.__data__.link;
        return source.label === label && t.label === target;
    });
    if (!el) throw new Error(`No ${selector} from ${label} to ${target}`);
    const { top, bottom } = el.getBoundingClientRect();
    return (top + bottom) / 2;
}

/**
 * Drag the node, and return its center before and after the drag.
 *
 * @param gd - Graph div with a sankey plot
 * @param waitForPointer - Hold the mouse button until the node reaches the pointer, for the force layout of `snap`
 * @param whileHeld - Called while the mouse button is down, before the release redraws the plot
 */
async function dragNode(gd: GraphDiv, waitForPointer = false, whileHeld?: () => void) {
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
    whileHeld?.();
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
            figure.data[0].link.textinfo = 'value';
            await Plotly.newPlot(gd, figure);

            // The release redraws the whole plot, so only a check during the drag sees a label left behind
            const assertLabelOnLink = () =>
                expect(linkCenterY(gd, '.sankey-link-label', 'Industry'), 'link label position').toBeCloseTo(
                    linkCenterY(gd, '.sankey-link', 'Industry'),
                    -1
                );
            const { before, after } = await dragNode(gd, arrangement === 'snap', assertLabelOnLink);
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

/**
 * Expect every node rect to lie inside the plot area.
 *
 * @param gd - Graph div with a sankey plot
 */
function expectNodesInPlotArea(gd: GraphDiv) {
    // Measure against `_size`, not the `.sankey` layer box. The layer box grows to contain any node that overflows.
    const size = gd._fullLayout?._size;
    if (!size) throw new Error('No plot area size');
    const { l, t, w, h } = size;
    const { left, top } = gd.getBoundingClientRect();
    const nodeRects = [...gd.querySelectorAll('.sankey-node .node-rect')];

    expect(nodeRects.length, 'node rects').toBeGreaterThan(0);
    nodeRects.forEach((el, i) => {
        const rect = el.getBoundingClientRect();
        expect(rect.top, `node ${i} top`).toBeGreaterThan(top + t - 1);
        expect(rect.bottom, `node ${i} bottom`).toBeLessThan(top + t + h + 1);
        expect(rect.left, `node ${i} left`).toBeGreaterThan(left + l - 1);
        expect(rect.right, `node ${i} right`).toBeLessThan(left + l + w + 1);
    });
}

describe('sankey explicit node positions', () => {
    const margin = { l: 10, r: 10, t: 10, b: 10 };

    test.for(['h', 'v'] as const)(
        'should keep a node near the edge inside the plot area - orientation %s',
        async (orientation, { gd }) => {
            // `fixed` skips the collision passes, so only the clamp of the node center acts
            await Plotly.newPlot(
                gd,
                [
                    {
                        type: 'sankey',
                        orientation,
                        arrangement: 'fixed',
                        node: { label: ['A', 'B', 'C'], x: [0.1, 0.1, 0.9], y: [0.3, 0.98, 0.5], pad: 10 },
                        link: { source: [0, 1], target: [2, 2], value: [10, 10] }
                    }
                ],
                // The cross axis is the short side, so a clamp against the flow axis fails
                orientation === 'h' ? { width: 600, height: 300, margin } : { width: 300, height: 600, margin }
            );
            expectNodesInPlotArea(gd);
        }
    );

    test('should keep a snapped column inside the plot area when collisions cascade', async ({ gd }) => {
        // Every y is at most 0.92, so the clamp alone cannot keep B, C and D inside. Only the upward collision pass can.
        await Plotly.newPlot(
            gd,
            [
                {
                    type: 'sankey',
                    arrangement: 'snap',
                    node: {
                        label: ['A', 'B', 'C', 'D', 'E'],
                        x: [0.1, 0.5, 0.5, 0.5, 0.9],
                        y: [0.5, 0.8, 0.86, 0.92, 0.5],
                        pad: 10
                    },
                    link: { source: [0, 0, 0, 1, 2, 3], target: [1, 2, 3, 4, 4, 4], value: [8, 8, 8, 8, 8, 8] }
                }
            ],
            { width: 600, height: 400, margin }
        );
        expectNodesInPlotArea(gd);
    });
});
