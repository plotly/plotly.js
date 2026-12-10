import { describe, expect } from 'vitest';
import Plotly from '../../lib/index';
import { containerClassName } from '../../src/components/rangeslider/constants';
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

describe('Visible rangesliders', () => {
    test('should react to resizing the minimum handle', async ({ gd }) => {
        const start = 85;
        const end = 140;
        const { slider, sliderY } = await plotMock(gd);

        slide(start, end, sliderY);
        // The range slider applies the new range in an animation frame
        await expect.poll(() => gd.layout?.xaxis?.range).toEqual([4, 49].map((v) => expect.closeTo(v, -0.5)));
        const [, , maskMin, , , handleMin] = slider.children;
        expect(maskMin.getAttribute('width')).toBe(String(end - start));
        expect(handleMin.getAttribute('transform')).toBe(`translate(${end - start - 2.5},0.5)`);
    });

    test('should react to resizing the maximum handle', async ({ gd }) => {
        const start = 695;
        const end = 490;
        const { slider, sliderY } = await plotMock(gd);
        // `_fullLayout` axes carry the internal `rangeslider.d2p` conversion, which the `FullLayout` type does not declare
        const dataMaxStart = (gd._fullLayout as any).xaxis.rangeslider.d2p(49);

        slide(start, end, sliderY);
        // The range slider applies the new range in an animation frame
        await expect.poll(() => gd.layout?.xaxis?.range).toEqual([0, 32.77].map((v) => expect.closeTo(v, -0.5)));
        const [, , , maskMax, , , handleMax] = slider.children;
        expect(Number(maskMax.getAttribute('width'))).toBeCloseTo(start - end);
        const translateX = Number(handleMax.getAttribute('transform')?.match(/^translate\(([^,]+),0\.5\)$/)?.[1]);
        // The handle sits within a few pixels of the drag end, depending on its width and border
        expect(Math.abs(translateX - (dataMaxStart + end - start))).toBeLessThan(6);
    });
});
