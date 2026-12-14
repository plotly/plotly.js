import { describe, expect, vi } from 'vitest';
import Plotly from '../../lib/index';
import {
    containerClassName,
    grabberMaxClassName,
    grabberMinClassName,
    slideBoxClassName
} from '../../src/components/rangeslider/constants';
import type { GraphDiv } from '../../src/types';
import mock from '../image/mocks/range_slider.json';
import mouseEvent from '../jasmine/assets/mouse_event';
import { test } from './fixtures';

/** Plot the range slider mock, and return the range slider node with the y position of its middle */
async function plotMock(gd: GraphDiv) {
    // The JSON type of the mock has strings that are too wide for `Data`
    const figure: any = structuredClone(mock);
    await Plotly.newPlot(gd, figure.data, figure.layout);
    const slider = gd.querySelector(`.${containerClassName}`);
    if (!slider) throw new Error('No range slider');
    const { top, height } = slider.getBoundingClientRect();
    const sliderY = top + height / 2;
    expect(sliderY).toBeCloseTo(387, -1);
    expect(gd.layout?.xaxis?.range).toEqual([0, 49].map((v) => expect.closeTo(v)));
    return { slider, sliderY };
}

/** Drag the mouse along the range slider from `fromX` to `toX` */
function slide(fromX: number, toX: number, y: number) {
    mouseEvent('mousemove', fromX, y);
    mouseEvent('mousedown', fromX, y);
    mouseEvent('mousemove', toX, y);
    mouseEvent('mouseup', toX, y);
}

/** Return the page position of the middle of a range slider handle */
function sliderHandleCenter(gd: GraphDiv, className: string) {
    const handle = gd.querySelector(`.${className}`);
    if (!handle) throw new Error(`No ${className}`);
    const { x, y, width, height } = handle.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
}

/** Return the x translation of a range slider handle */
function handleX(handle: Element) {
    return Number(handle.getAttribute('transform')?.match(/^translate\(([^,]+),0\.5\)$/)?.[1]);
}

/** Return the pixel position of a data value on the range slider */
function sliderPosition(gd: GraphDiv, value: number): number {
    // `_fullLayout` axes carry the internal `rangeslider.d2p` conversion, which the `FullLayout` type does not declare
    return (gd._fullLayout as any).xaxis.rangeslider.d2p(value);
}

const closeTo = (range: number[], precision?: number) => range.map((v) => expect.closeTo(v, precision));
const xRangeWidth = (gd: GraphDiv) => {
    const [x0, x1] = (gd._fullLayout?.xaxis?.range ?? []) as number[];
    return x1 - x0;
};

describe('Visible rangesliders', () => {
    test('should react to resizing the minimum handle', async ({ gd }) => {
        const start = 85;
        const end = 140;
        const { slider, sliderY } = await plotMock(gd);

        slide(start, end, sliderY);
        // The range slider applies the new range in an animation frame
        await expect.poll(() => gd.layout?.xaxis?.range).toEqual(closeTo([4, 49], -0.5));
        const [, , maskMin, , , handleMin] = slider.children;
        expect(maskMin.getAttribute('width')).toBe(String(end - start));
        expect(handleMin.getAttribute('transform')).toBe(`translate(${end - start - 2.5},0.5)`);
    });

    test('should react to resizing the maximum handle', async ({ gd }) => {
        const start = 695;
        const end = 490;
        const { slider, sliderY } = await plotMock(gd);
        const dataMaxStart = sliderPosition(gd, 49);

        slide(start, end, sliderY);
        await expect.poll(() => gd.layout?.xaxis?.range).toEqual(closeTo([0, 32.77], -0.5));
        const [, , , maskMax, , , handleMax] = slider.children;
        expect(Number(maskMax.getAttribute('width'))).toBeCloseTo(start - end);
        // The handle sits within a few pixels of the drag end, depending on its width and border
        expect(Math.abs(handleX(handleMax) - (dataMaxStart + end - start))).toBeLessThan(6);
    });

    test('should react to moving the slidebox left to right', async ({ gd }) => {
        const start = 250;
        const end = 300;
        const { slider, sliderY } = await plotMock(gd);
        const dataMinStart = sliderPosition(gd, 0);

        slide(start, end, sliderY);
        await expect.poll(() => gd.layout?.xaxis?.range).toEqual(closeTo([3.96, 49], -0.5));
        const [, , maskMin, , , handleMin] = slider.children;
        expect(Number(maskMin.getAttribute('width'))).toBeCloseTo(end - start);
        expect(Math.abs(handleX(handleMin) - (dataMinStart + end - start - 3))).toBeLessThan(6);
    });

    test('should react to moving the slidebox right to left', async ({ gd }) => {
        const start = 300;
        const end = 250;
        const { slider, sliderY } = await plotMock(gd);
        const dataMaxStart = sliderPosition(gd, 49);

        slide(start, end, sliderY);
        await expect.poll(() => gd.layout?.xaxis?.range).toEqual(closeTo([0, 45.04], -0.5));
        const [, , , maskMax, , , handleMax] = slider.children;
        expect(Number(maskMax.getAttribute('width'))).toBeCloseTo(start - end);
        expect(Math.abs(handleX(handleMax) - (dataMaxStart + end - start))).toBeLessThan(6);
    });

    test.for([
        { name: 'left to right', className: grabberMaxClassName, move: 50 },
        { name: 'right to left', className: grabberMinClassName, move: -50 }
    ])('should not exceed slider bounds $name', async ({ className, move }, { gd }) => {
        await plotMock(gd);
        // `GraphDiv` declares `emit` as optional
        const emit = vi.spyOn(gd as Required<GraphDiv>, 'emit');

        const { x, y } = sliderHandleCenter(gd, className);
        slide(x, x + move, y);
        await expect.poll(() => emit).toHaveBeenCalledWith('plotly_relayout', expect.anything());
        expect(gd.layout?.xaxis?.range).toEqual(closeTo([0, 49], -0.5));
    });

    test('should not react to any interactions when staticPlot is set', async ({ gd }) => {
        const figure: any = structuredClone(mock);
        await Plotly.newPlot(gd, figure.data, figure.layout, { staticPlot: true });

        for (const [className, move] of [
            [grabberMinClassName, 50],
            [grabberMaxClassName, -50]
        ] as const) {
            const { x, y } = sliderHandleCenter(gd, className);
            slide(x, x + move, y);
        }
        expect(gd.querySelector(`.${slideBoxClassName}`)).toBeNull();
        expect(gd.layout?.xaxis?.range).toEqual(closeTo([0, 49]));
    });

    test('should update correctly when moving slider on an axis with rangebreaks', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                {
                    mode: 'lines',
                    x: [
                        '1970-01-01 00:00:00.000',
                        '1970-01-01 00:00:00.010',
                        '1970-01-01 00:00:00.050',
                        '1970-01-01 00:00:00.090',
                        '1970-01-01 00:00:00.100',
                        '1970-01-01 00:00:00.150',
                        '1970-01-01 00:00:00.190',
                        '1970-01-01 00:00:00.200'
                    ]
                }
            ],
            {
                xaxis: {
                    rangebreaks: [
                        { bounds: ['1970-01-01 00:00:00.011', '1970-01-01 00:00:00.089'] },
                        { bounds: ['1970-01-01 00:00:00.101', '1970-01-01 00:00:00.189'] }
                    ],
                    rangeslider: { visible: true }
                },
                width: 800
            }
        );
        const { top, height } = gd.querySelector(`.${containerClassName}`)!.getBoundingClientRect();
        expect(gd._fullLayout?.xaxis?.range, 'base range').toEqual(['1970-01-01', '1970-01-01 00:00:00.2']);

        slide(250, 300, top + height / 2);
        // Without the rangebreaks, the range would be about [15.625, 200] ms
        await expect
            .poll(() => gd._fullLayout?.xaxis?.range, { message: 'range after the slide' })
            .toEqual(['1970-01-01 00:00:00.0027', '1970-01-01 00:00:00.2']);
    });

    test('should resize the main plot when rangeslider has moved', async ({ gd }) => {
        const { sliderY } = await plotMock(gd);
        const width1 = xRangeWidth(gd);

        slide(300, 400, sliderY);
        await expect.poll(() => xRangeWidth(gd)).toBeLessThan(width1);
        const width2 = xRangeWidth(gd);

        slide(400, 200, sliderY);
        await expect.poll(() => xRangeWidth(gd)).toBeLessThan(width2);
    });
});
