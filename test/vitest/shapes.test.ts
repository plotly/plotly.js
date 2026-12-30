import { describe, expect } from 'vitest';
import Plotly from '../../lib/index';
import { fitEndLabel } from '../../src/components/shapes/extend_line';
import type { GraphDiv, Layout, Shape } from '../../src/types';
import { test } from './fixtures';

describe('Line shapes with extension', () => {
    // The plot area spans x 50-450 px and y 50-350 px, at 100 px per axis unit.
    // Each plot gets a new layout, because relayout changes the axis objects.
    const getLayout = (): Partial<Layout> => ({
        width: 500,
        height: 400,
        margin: { l: 50, r: 50, t: 50, b: 50 },
        xaxis: { range: [0, 4] },
        yaxis: { range: [0, 3] }
    });

    // A line on y = x from (1, 1) to (2, 2), which is (150, 250) to (250, 150) in px
    const diagonal: Shape = { type: 'line', x0: 1, y0: 1, x1: 2, y1: 2 };

    /** Return the start and end pixel positions of a line shape path */
    const linePoints = (gd: GraphDiv, index: number) =>
        gd
            .querySelector(`.shapelayer path[data-index="${index}"]`)
            ?.getAttribute('d')
            ?.match(/-?\d+(\.\d+)?/g)
            ?.map(Number);

    const closeTo = (values: number[]) => values.map((v) => expect.closeTo(v, 1));

    /** Return the page box of each shape label, in shape order */
    const labelBoxes = (gd: GraphDiv) =>
        Array.from(gd.querySelectorAll('.shape-label-text'), (node) => node.getBoundingClientRect());

    test('coerces extension.ends only for line shapes without array refs', async ({ gd }) => {
        await Plotly.newPlot(gd, [], {
            ...getLayout(),
            shapes: [
                diagonal,
                { ...diagonal, extension: { ends: 'end' } },
                { ...diagonal, type: 'rect', extension: { ends: 'start+end' } },
                { ...diagonal, xref: ['x', 'x'], extension: { ends: 'start+end' } }
            ]
        });
        expect(gd._fullLayout?.shapes?.map((shape) => shape.extension?.ends)).toEqual([
            'none',
            'end',
            undefined,
            undefined
        ]);
    });

    test('extends each flagged end to the edges of the plot area', async ({ gd }) => {
        await Plotly.newPlot(gd, [], {
            ...getLayout(),
            shapes: [
                diagonal,
                { ...diagonal, extension: { ends: 'start' } },
                { ...diagonal, extension: { ends: 'end' } },
                { ...diagonal, extension: { ends: 'start+end' } },
                {
                    type: 'line',
                    xref: 'paper',
                    yref: 'paper',
                    x0: 0.25,
                    y0: 0.5,
                    x1: 0.5,
                    y1: 0.5,
                    extension: { ends: 'start+end' }
                }
            ]
        });
        expect([0, 1, 2, 3, 4].map((i) => linePoints(gd, i))).toEqual([
            closeTo([150, 250, 250, 150]),
            closeTo([50, 350, 250, 150]),
            closeTo([150, 250, 350, 50]),
            closeTo([50, 350, 350, 50]),
            closeTo([50, 200, 450, 200])
        ]);

        await Plotly.relayout(gd, 'shapes[0].extension.ends', 'start+end');
        expect(linePoints(gd, 0)).toEqual(closeTo([50, 350, 350, 50]));

        // At 200 px per x unit, the line enters at (1, 1) and leaves at (3, 3)
        await Plotly.relayout(gd, 'xaxis.range', [1, 3]);
        expect(linePoints(gd, 0)).toEqual(closeTo([50, 250, 450, 50]));

        // (2, 2) is past the right edge. A flagged end stops at the edge, at (1.5, 1.5).
        await Plotly.relayout(gd, 'xaxis.range', [0, 1.5]);
        expect(linePoints(gd, 1)).toEqual(closeTo([50, 350, 583.33, 150]));
        expect(linePoints(gd, 2)).toEqual(closeTo([316.67, 250, 450, 200]));
    });

    test('puts the outline vertices of an active shape on the defining points', async ({ gd }) => {
        await Plotly.newPlot(gd, [], {
            ...getLayout(),
            shapes: [{ ...diagonal, extension: { ends: 'start+end' }, editable: true }]
        });
        gd.querySelector('.shapelayer path[data-index="0"]')?.dispatchEvent(new MouseEvent('click'));
        await expect.poll(() => gd._fullLayout?._activeShapeIndex).toBe(0);

        const vertices = Array.from(gd.querySelectorAll('.outline-controllers circle'), (node) => [
            Number(node.getAttribute('cx')),
            Number(node.getAttribute('cy'))
        ]);
        expect(vertices).toEqual([
            [150, 250],
            [250, 150]
        ]);
    });

    test('keeps a default end label inside the plot area', async ({ gd }) => {
        const label: Shape['label'] = { text: 'y = x', textposition: 'end' };
        await Plotly.newPlot(gd, [], {
            ...getLayout(),
            shapes: [
                { ...diagonal, extension: { ends: 'start+end' }, label },
                { ...diagonal, extension: { ends: 'start+end' }, label: { ...label, yanchor: 'bottom' } }
            ]
        });
        const [inside, outside] = labelBoxes(gd);

        // The extended line ends at (350, 50) px, on the top edge of the plot area
        expect(inside.right).toBeGreaterThan(300);
        expect(inside.top).toBeGreaterThan(50);

        // An explicit yanchor keeps the label on the outer side of the line
        expect(outside.right).toBeGreaterThan(300);
        expect(outside.top).toBeLessThan(50);
    });

    test('keeps an end label at the visible end of the line', async ({ gd }) => {
        const label: Shape['label'] = { text: 'y = x', textposition: 'end' };
        await Plotly.newPlot(gd, [], {
            ...getLayout(),
            shapes: [
                { ...diagonal, extension: { ends: 'start+end' }, label },
                // (4, 4) is past the top edge, so the visible line ends at (3, 3), like the line above
                { type: 'line', x0: 1, y0: 1, x1: 4, y1: 4, extension: { ends: 'start' }, label }
            ]
        });
        const [flagged, clipped] = labelBoxes(gd);
        expect(clipped.left).toBeCloseTo(flagged.left, 1);
        expect(clipped.top).toBeCloseTo(flagged.top, 1);
    });

    test('puts a middle label at the middle of the visible line', async ({ gd }) => {
        const label: Shape['label'] = { text: 'middle', textposition: 'middle' };

        // Shape 0 is a line without extension that matches the visible part of shape 1
        const expectSameLabelBox = () => {
            const [reference, extended] = labelBoxes(gd);
            expect(extended.left).toBeCloseTo(reference.left, 1);
            expect(extended.top).toBeCloseTo(reference.top, 1);
        };

        await Plotly.newPlot(gd, [], {
            ...getLayout(),
            shapes: [
                { type: 'line', x0: 1, y0: 1, x1: 3, y1: 3, label },
                { ...diagonal, extension: { ends: 'end' }, label }
            ]
        });
        // The extended line runs from (1, 1) to the top edge at (3, 3)
        expectSameLabelBox();

        // (1, 1) is past the left edge, so the visible line starts at (1.5, 1.5)
        await Plotly.relayout(gd, { 'xaxis.range': [1.5, 5.5], 'shapes[0].x0': 1.5, 'shapes[0].y0': 1.5 });
        expectSameLabelBox();
    });
});

describe('fitEndLabel', () => {
    // The area spans x 50-450 px and y 50-350 px. A label reaches 20 px from the line.
    const area = { xa: undefined, ya: undefined, gs: { l: 50, r: 50, t: 50, b: 50, w: 400, h: 300, p: 0 } };
    const reach = 20;
    const slide = 10 * Math.SQRT2;

    test.for([
        {
            name: 'keeps a label that fits',
            end: [250, 200],
            other: [150, 200],
            textAngle: 0,
            expected: { flip: false, dx: 0, dy: 0 }
        },
        {
            // The side above the text crosses the top edge, and the side below fits
            name: 'flips a label below the line at the top edge',
            end: [300, 50],
            other: [200, 150],
            textAngle: -45,
            expected: { flip: true, dx: 0, dy: 0 }
        },
        {
            // Each side crosses an edge and needs a 20 px slide, so the side above the text wins the tie
            name: 'slides a label back along the line at a corner',
            end: [450, 50],
            other: [350, 150],
            textAngle: -45,
            expected: { flip: false, dx: -slide, dy: slide }
        },
        {
            // The label is taller than the area, and a slide along a horizontal line cannot move it up or down
            name: 'leaves a label that cannot fit',
            end: [250, 200],
            other: [150, 200],
            textAngle: 0,
            reach: 400,
            expected: { flip: false, dx: 0, dy: 0 }
        }
    ] satisfies {
        name: string;
        end: [number, number];
        other: [number, number];
        textAngle: number;
        reach?: number;
        expected: { flip: boolean; dx: number; dy: number };
    }[])('$name', ({ end, other, textAngle, reach: caseReach = reach, expected }) => {
        const fit = fitEndLabel({ end, other, textAngle, reach: caseReach, ...area });
        expect(fit).toEqual({
            flip: expected.flip,
            dx: expect.closeTo(expected.dx, 6),
            dy: expect.closeTo(expected.dy, 6)
        });
    });
});
