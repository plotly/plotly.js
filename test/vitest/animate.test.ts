import { describe, expect, vi } from 'vitest';
import Plotly from '../../lib/index';
import Registry from '../../src/registry';
import type { GraphDiv } from '../../src/types';
import { test } from './fixtures';

describe('Animating multiple axes', () => {
    test('updates ranges of secondary axes (date + category case)', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                { x: ['2018-01-01', '2019-01-01', '2020-01-01'], y: [1, 2, 3] },
                { x: ['a', 'b', 'c'], y: [1, 2, 3], xaxis: 'x2', yaxis: 'y2' }
            ],
            {
                grid: { rows: 1, columns: 2, pattern: 'independent' },
                xaxis: { range: ['2018-01-01', '2020-01-01'] },
                yaxis: { range: [0, 4] },
                xaxis2: { range: [0, 2] },
                yaxis2: { range: [0, 4] }
            }
        );
        // Read the axes fresh each time, because a relayout replaces `_fullLayout`. The axis objects carry
        // internal conversion methods such as `r2l`, which the `FullLayout` type does not declare.
        const axis = (name: string): any => (gd._fullLayout as any)[name];
        expect(axis('xaxis').range).toEqual(['2018-01-01', '2020-01-01']);
        expect(axis('xaxis2').range).toEqual([0, 2]);

        const animation = Plotly.animate(
            gd,
            [{ layout: { xaxis: { range: ['2018-06-01', '2019-06-01'] }, xaxis2: { range: [0.5, 1.5] } } }],
            { frame: { redraw: false, duration: 500 }, transition: { duration: 500 } }
        );

        // Each range end lies strictly between its start and end values only partway through the animation
        await expect
            .poll(() => {
                const xa = axis('xaxis');
                const [x0, x1] = xa.range.map((v: string) => xa.r2l(v));
                const [x20, x21] = axis('xaxis2').range;
                return {
                    xaxis:
                        x0 > xa.r2l('2018-01-01') &&
                        x0 < xa.r2l('2018-06-01') &&
                        x1 > xa.r2l('2019-06-01') &&
                        x1 < xa.r2l('2020-01-01'),
                    xaxis2: x20 > 0 && x20 < 0.5 && x21 > 1.5 && x21 < 2
                };
            })
            .toEqual({ xaxis: true, xaxis2: true });

        await animation;
        expect(axis('xaxis').range).toEqual(['2018-06-01', '2019-06-01']);
        expect(axis('xaxis2').range).toEqual([0.5, 1.5]);
    });
});

describe('animating scatter traces', () => {
    /** Return the translation that `Cartesian.transitionAxes` applies to the xy subplot */
    function subplotTranslate(gd: GraphDiv) {
        const transform = gd.querySelector('.subplot.xy > .overplot .xy')?.getAttribute('transform') ?? '';
        return transform.split('translate(')[1].split(')')[0].split(',').map(Number);
    }

    function expectPointCounts(gd: GraphDiv) {
        expect(gd.querySelectorAll('.scatterlayer .point'), 'scatter points').toHaveLength(3);
        expect(gd.querySelectorAll('.barlayer .point'), 'bars').toHaveLength(3);
    }

    test('should animate axis ranges using the less number of steps', async ({ gd }) => {
        await Plotly.newPlot(gd, [{ y: [1, 2, 1] }, { type: 'bar', y: [2, 1, 2] }]);
        expect(subplotTranslate(gd)).toEqual([80, 100]);

        // Trace modules are internal, so `FullData` does not type `_module`
        const fullData: any[] = gd._fullData ?? [];
        const [scatter, bar] = fullData;
        const transitionAxes = vi.spyOn(scatter._module.basePlotModule, 'transitionAxes');
        const scatterPlot = vi.spyOn(scatter._module, 'plot');
        const barPlot = vi.spyOn(bar._module, 'plot');
        const registryCall = vi.spyOn(Registry, 'call');

        const animation = Plotly.animate(
            gd,
            { layout: { xaxis: { range: [0.45, 0.55] }, yaxis: { range: [0.45, 0.55] } } },
            { transition: { duration: 500 }, frame: { redraw: false } }
        );

        // The axis transition moves the subplot and keeps the traces drawn
        await expect.poll(() => subplotTranslate(gd).every((v, i) => v < [80, 100][i])).toBe(true);
        expectPointCounts(gd);

        await animation;
        // The only redraw comes from the relayout at the end of `Cartesian.transitionAxes`
        // `Registry.call` reads `arguments`, so TypeScript gives it no parameters
        await expect.poll(() => registryCall.mock.calls.map((args: unknown[]) => args[0])).toEqual(['relayout']);
        expectPointCounts(gd);
        expect(subplotTranslate(gd)).toEqual([80, 100]);
        expect(transitionAxes).toHaveBeenCalledTimes(1);
        expect(scatterPlot).toHaveBeenCalledTimes(1);
        expect(barPlot).toHaveBeenCalledTimes(1);
    });
});
