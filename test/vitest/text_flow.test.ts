import { describe, expect, vi } from 'vitest';
import Plotly from '../../lib/index';
import Lib from '../../src/lib';
import { wrapText } from '../../src/plots/text_flow';
import type { GraphDiv } from '../../src/types';
import { test } from './fixtures';

const x = [
    'Research & Development',
    'Customer Success Operations',
    'Information Technology',
    'Human Resources & Talent'
];
const data = ['Desktop and laptop', 'Mobile (iOS and Android)', 'Tablet'].map((name) => ({
    type: 'bar',
    name,
    x,
    y: [4, 3, 2, 1]
}));
const longText = 'A title that is long enough to need more than one line of text in a narrow figure';

const makeLayout = (options = {}): any => ({
    textmode: 'flow',
    title: { text: longText, subtitle: { text: longText } },
    legend: { orientation: 'h', y: -0.2 },
    caption: { text: longText },
    ...options
});
const plot = (gd: GraphDiv, options = {}) => Plotly.newPlot(gd, data as any, makeLayout(options));
const relayout = (gd: GraphDiv, update: any) => Plotly.relayout(gd, update);
const figureHeight = (gd: GraphDiv) => (gd._fullLayout as any).height;
const plotHeight = (gd: GraphDiv) => (gd._fullLayout as any)._size.h;

describe('Text flow', () => {
    test('should wrap text to a width and keep the tags', () => {
        const font = { family: 'Arial', size: 12 };
        const wrapped = wrapText('one <b>two three</b> four', font, 40);
        expect(wrapped).toContain('<br>');
        expect(wrapped.replace(/<br>/g, ' ').replace(/\s+/g, ' ')).toBe('one <b> two three</b> four');
        expect(wrapText('one two', font, 1000)).toBe('one two');
    });

    test('should keep the text above and below the plot', async ({ gd }) => {
        await plot(gd, { width: 380, height: 600 });
        const rect = (selector: string) => gd.querySelector(selector)!.getBoundingClientRect();
        const plotRect = rect('.nsewdrag');
        expect(rect('.gtitle').bottom).toBeLessThanOrEqual(rect('.gtitle-subtitle').top + 2);
        expect(rect('.gtitle-subtitle').bottom).toBeLessThanOrEqual(plotRect.top);
        expect(rect('.legend').top).toBeGreaterThanOrEqual(plotRect.bottom);
        expect(rect('.g-gcaption text').top).toBeGreaterThanOrEqual(rect('.legend').bottom - 2);
    });

    test('should settle in a narrow figure with a side legend', async ({ gd }) => {
        const warn = vi.spyOn(Lib, 'warn');
        await plot(gd, { width: 320, height: 320, legend: {} });
        expect(warn).not.toHaveBeenCalled();
    });

    describe('figure height', () => {
        test('should shrink the plot first if the layout sets the height', async ({ gd }) => {
            await plot(gd, { width: 700, height: 420 });
            expect(figureHeight(gd)).toBe(420);
            const before = plotHeight(gd);
            await relayout(gd, { 'caption.text': `${longText}<br>${longText}<br>${longText}` });
            expect(figureHeight(gd)).toBe(420);
            expect(plotHeight(gd)).toBeLessThan(before);
        });

        test('should become taller to keep the minimum plot height', async ({ gd }) => {
            await plot(gd, { width: 340, height: 300 });
            expect(figureHeight(gd)).toBeGreaterThan(300);
            expect(plotHeight(gd)).toBeCloseTo(120, -1);
            expect(gd.layout?.height).toBe(300);

            await relayout(gd, { minreducedheight: 200 });
            expect(plotHeight(gd)).toBeCloseTo(200, -1);
        });

        test('should go back to the height of the layout when the text gets shorter', async ({ gd }) => {
            await plot(gd, { width: 340, height: 300 });
            await relayout(gd, {
                'title.text': 'Short',
                'title.subtitle.text': '',
                'caption.text': '',
                showlegend: false
            });
            expect(figureHeight(gd)).toBe(300);
        });

        test('should keep a comfortable plot if nothing sets the height', async ({ gd }) => {
            await plot(gd, { width: 340 });
            expect(figureHeight(gd)).toBeGreaterThan(450);
            expect(plotHeight(gd)).toBeCloseTo(240, -1);
            expect(gd.layout?.height).toBeUndefined();

            await relayout(gd, { width: 900 });
            expect(figureHeight(gd)).toBe(450);
        });

        test('should not grow again on each autosize', async ({ gd }) => {
            gd.style.width = '340px';
            await plot(gd);
            const height = figureHeight(gd);
            expect(height).toBeGreaterThan(450);
            await Plotly.Plots.resize(gd);
            expect(figureHeight(gd)).toBe(height);
            gd.style.width = '900px';
            await Plotly.Plots.resize(gd);
            expect(figureHeight(gd)).toBe(450);
        });

        test('should keep the height of the layout after an autosize', async ({ gd }) => {
            gd.style.width = '340px';
            await plot(gd, { height: 300 });
            await Plotly.Plots.resize(gd);
            gd.style.width = '900px';
            await Plotly.Plots.resize(gd);
            expect(figureHeight(gd)).toBe(300);
        });

        test('should use the height of the container', async ({ gd }) => {
            gd.style.width = '700px';
            gd.style.height = '400px';
            await plot(gd);
            expect(figureHeight(gd)).toBe(400);
            gd.style.height = '500px';
            await Plotly.Plots.resize(gd);
            expect(figureHeight(gd)).toBe(500);
        });

        test('should not change in the default text mode', async ({ gd }) => {
            await plot(gd, { width: 340, height: 300 });
            await relayout(gd, { textmode: 'free' });
            expect(figureHeight(gd)).toBe(300);
        });
    });
});
