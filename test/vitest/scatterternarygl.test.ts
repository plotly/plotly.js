import { assert, describe, expect, vi } from 'vitest';
import Plotly from '../../lib/index';
import { makeEventData } from '../../src/components/fx/helpers';
import Lib from '../../src/lib';
import { TOO_MANY_POINTS } from '../../src/traces/scattergl/constants';
import drag from '../jasmine/assets/drag';
import mouseEvent from '../jasmine/assets/mouse_event';
import { test } from './fixtures';

describe('scatterternarygl', () => {
    test.for([
        { missing: 'a', data: { b: [3], c: [5] } },
        { missing: 'b', data: { a: [2], c: [5] } },
        { missing: 'c', data: { a: [2], b: [3] } }
    ])('infers $missing from trace.sum before normalization', async ({ data }, { gd }) => {
        await Plotly.newPlot(gd, [{ type: 'scatterternarygl', sum: 10, ...data }], { ternary: { sum: 100 } });

        const stash = gd.calcdata?.[0][0].t;
        expect([stash.a[0], stash.b[0], stash.c[0]]).toEqual([20, 30, 50]);
    });

    test('infers the missing component from layout.ternary.sum when trace.sum is absent', async ({ gd }) => {
        await Plotly.newPlot(gd, [{ type: 'scatterternarygl', a: [2], b: [3] }], { ternary: { sum: 10 } });
        expect(gd.calcdata?.[0][0].t.c[0]).toBe(5);
    });

    test('disables traces without two nonempty components', async ({ gd }) => {
        await Plotly.newPlot(gd, [
            { type: 'scatterternarygl', a: [1] },
            { type: 'scatterternarygl', a: [], b: [1] }
        ]);
        expect(gd._fullData?.map((trace) => trace.visible)).toEqual([false, false]);
    });

    test('projects only complete triplets and preserves point numbers after invalid data', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                {
                    type: 'scatterternarygl',
                    mode: 'markers',
                    a: new Float64Array([2, 0, NaN, 3, 4]),
                    b: [3, 0, 1, 3],
                    c: [5, 0, 1, 4, 1]
                }
            ],
            { ternary: { sum: 100 } }
        );

        const cd = gd.calcdata?.[0];
        const trace = cd?.[0].trace;
        assert.isDefined(cd);
        assert.isDefined(trace);

        // Each point occupies two consecutive positions: x = c - b and y = a
        expect(cd[0].t.positions).toEqual([20, 20, NaN, NaN, NaN, NaN, 10, 30]);
        expect(makeEventData({ index: 3 }, trace, cd)).toMatchObject({
            pointNumber: 3,
            a: 30,
            b: 30,
            c: 40
        });
    });

    test.for([
        { axis: 'aaxis', x: [NaN, -4, 4], y: [NaN, 5, 5] },
        { axis: 'baxis', x: [4, -4, NaN], y: [1, 5, NaN] },
        { axis: 'caxis', x: [4, NaN, 4], y: [1, NaN, 5] }
    ])(
        'filters both interaction coordinates at the $axis minimum and restores them on reset',
        async ({ axis, x, y }, { gd }) => {
            await Plotly.newPlot(
                gd,
                [{ type: 'scatterternarygl', mode: 'markers', a: [1, 5, 5], b: [3, 5, 1], c: [7, 1, 5] }],
                { ternary: { sum: 11 } }
            );
            const coordinates = () => {
                const stash = gd.calcdata?.[0][0].t;
                return [Array.from(stash.x), Array.from(stash.y)];
            };

            expect(coordinates()).toEqual([
                [4, -4, 4],
                [1, 5, 5]
            ]);

            const key = 'ternary.' + axis + '.min';
            await Plotly.relayout(gd, key, 3);
            expect(coordinates()).toEqual([x, y]);

            await Plotly.relayout(gd, key, 0);
            expect(coordinates()).toEqual([
                [4, -4, 4],
                [1, 5, 5]
            ]);
        }
    );

    test('shows normalized values and all three spikes when hovering a WebGL point', async ({ gd }) => {
        const axis = { showspikes: true, hoverformat: '.1f' };
        await Plotly.newPlot(gd, [{ type: 'scatterternarygl', mode: 'markers', a: [2, 2], b: [3, 1], c: [5, 1] }], {
            width: 500,
            height: 500,
            margin: { l: 50, r: 50, t: 50, b: 50 },
            ternary: { sum: 100, aaxis: axis, baxis: axis, caxis: axis }
        });
        // The second point lies halfway up the triangle with equal b and c
        mouseEvent('mousemove', 250, 250);
        await expect.poll(() => gd._hoverdata?.[0]?.pointNumber).toBe(1);
        expect(gd._hoverdata?.[0]).toMatchObject({ a: 50, b: 25, c: 25 });
        expect(gd.querySelectorAll('.ternary-spikes line')).toHaveLength(3);
        expect(Array.from(gd.querySelectorAll('.ternary-spikelabel text'), (node) => node.textContent)).toEqual([
            '50.0',
            '25.0',
            '25.0'
        ]);
        mouseEvent('mouseout', 250, 250);
        await expect.poll(() => gd.querySelectorAll('.ternary-spikes').length).toBe(0);
    });

    test.for([
        {
            dragmode: 'select',
            path: [
                [220, 220],
                [280, 280]
            ]
        },
        {
            dragmode: 'lasso',
            path: [
                [220, 220],
                [280, 220],
                [280, 280],
                [220, 280],
                [220, 220]
            ]
        }
    ] as const)('selects only the enclosed marker with $dragmode', async ({ dragmode, path }, { gd }) => {
        await Plotly.newPlot(gd, [{ type: 'scatterternarygl', mode: 'markers', a: [2, 2], b: [3, 1], c: [5, 1] }], {
            width: 500,
            height: 500,
            margin: { l: 50, r: 50, t: 50, b: 50 },
            dragmode
        });
        await drag({ path });
        await expect.poll(() => gd.data?.[0]).toMatchObject({ selectedpoints: [1] });

        const stash = gd.calcdata?.[0][0].t;
        expect(stash._scene.selectBatch).toEqual([[1]]);
        expect(stash._scene.unselectBatch).toEqual([[0]]);
    });

    test("releases only the removed subplot's clipping framebuffers", async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                { type: 'scatterternarygl', a: [0.2], b: [0.3] },
                { type: 'scatterternarygl', subplot: 'ternary2', a: [2], b: [3] }
            ],
            { ternary: { domain: { x: [0, 0.45] } }, ternary2: { sum: 10, domain: { x: [0.55, 1] } } }
        );
        const first = gd.calcdata?.[0][0].t._scene;
        const second = gd.calcdata?.[1][0].t._scene;

        expect(first).not.toBe(second);
        expect(gd.calcdata?.[1][0].t.c[0]).toBe(5);

        // ternaryClip stores framebuffers for the context and focus layers, respectively.
        const firstContext = vi.spyOn(first.ternaryClip[0].framebuffer, 'destroy');
        const firstFocus = vi.spyOn(first.ternaryClip[1].framebuffer, 'destroy');

        const secondContext = vi.spyOn(second.ternaryClip[0].framebuffer, 'destroy');
        const secondFocus = vi.spyOn(second.ternaryClip[1].framebuffer, 'destroy');

        await Plotly.deleteTraces(gd, [1]);

        expect(firstContext).not.toHaveBeenCalled();
        expect(firstFocus).not.toHaveBeenCalled();

        expect(secondContext).toHaveBeenCalledOnce();
        expect(secondFocus).toHaveBeenCalledOnce();

        expect(gd.calcdata?.[0][0].t._scene).toBe(first);
    });

    test('keeps the selection on the correct trace after removing an earlier trace', async ({ gd }) => {
        await Plotly.newPlot(gd, [
            { type: 'scatterternarygl', mode: 'markers', a: [0.1], b: [0.2] },
            { type: 'scatterternarygl', mode: 'markers', a: [0.2, 0.3], b: [0.3, 0.4], selectedpoints: [1] }
        ]);

        // Traces on the same subplot share one selection batch per trace
        const scene = gd.calcdata?.[0][0].t._scene;
        expect(gd.calcdata?.[1][0].t._scene).toBe(scene);
        expect(scene.selectBatch).toEqual([[], [1]]);

        await Plotly.deleteTraces(gd, [0]);
        expect(gd.calcdata?.[0][0].t._scene.selectBatch).toEqual([[1]]);
    });

    test('updates marker and line opacity when only trace opacity changes', async ({ gd }) => {
        await Plotly.newPlot(gd, [
            {
                type: 'scatterternarygl',
                mode: 'lines+markers',
                marker: { opacity: 0.5 },
                a: [2, 3],
                b: [3, 3],
                c: [5, 4]
            }
        ]);
        await Plotly.restyle(gd, { opacity: 0.4 });

        const scene = gd.calcdata?.[0][0].t._scene;
        expect(scene.markerOptions[0].opacity).toBe(0.2);
        expect(scene.lineOptions[0].opacity).toBe(0.4);
    });

    test('keeps marker snap equal to the point count after react', async ({ gd }) => {
        const a = Array.from({ length: TOO_MANY_POINTS }, (_, i) => i / (2 * TOO_MANY_POINTS));
        const b = new Float64Array(TOO_MANY_POINTS).fill(0.3);
        await Plotly.newPlot(gd, [{ type: 'scatterternarygl', mode: 'markers', a, b }]);
        expect(gd.calcdata?.[0][0].t._scene.scatter2d.groups[0].snap).toBe(TOO_MANY_POINTS);

        await Plotly.react(gd, [{ type: 'scatterternarygl', mode: 'markers', a: [0.2], b: [0.3] }]);
        expect(gd.calcdata?.[0][0].t._scene.scatter2d.groups[0].snap).toBe(1);
    });

    test('updates ternary labels when the axis format, template or fallback changes', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                {
                    type: 'scatterternarygl',
                    mode: 'markers+text',
                    a: [0.2],
                    b: [0.3],
                    text: ['A'],
                    texttemplate: '%{a}'
                }
            ],
            { ternary: { aaxis: { hoverformat: '.2f' } } }
        );
        const text = () => gd.calcdata?.[0][0].t._scene.textOptions[0].text;
        expect(text()).toEqual(['0.20']);

        await Plotly.relayout(gd, 'ternary.aaxis.hoverformat', '.3f');
        expect(text()).toEqual(['0.200']);

        await Plotly.restyle(gd, { texttemplate: '' });
        expect(text()).toEqual(['A']);

        await Plotly.restyle(gd, { texttemplate: '%{b:.1f}' });
        expect(text()).toEqual(['0.3']);

        // Omit customdata to test the fallback without logging the expected warning
        const warn = Lib.warn;
        vi.spyOn(Lib, 'warn').mockImplementation((...args: unknown[]) => {
            if (!String(args[0]).startsWith("Variable 'customdata' in texttemplate could not be found")) {
                warn(...args);
            }
        });
        await Plotly.restyle(gd, { texttemplate: '%{c:.1f} %{customdata}', texttemplatefallback: 'missing' });
        expect(text()).toEqual(['0.5 missing']);

        await Plotly.restyle(gd, { texttemplatefallback: 'N/A' });
        expect(text()).toEqual(['0.5 N/A']);
    });
});
