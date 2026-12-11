import type { MockInstance } from 'vitest';
import { describe, expect, vi } from 'vitest';
import Plotly from '../../lib/index';
import Plots from '../../src/plots/plots';
import Registry from '../../src/registry';
import type { GraphDiv } from '../../src/types';
import { test } from './fixtures';

// Stands in for the graph div in call logs, because a failure diff would print the whole div
const GD = '<gd>';

/**
 * Spy on the functions that a transition calls, and return a function that checks the calls.
 *
 * The returned function waits for as many spied calls as `expected` holds, compares them with `expected`, then clears them for the next step.
 * Its `orderedCount` gives the number of leading calls that must come in the order of `expected`. The remaining calls can come in any order.
 *
 * @param gd - Graph div with a plot
 * @param registryMethods - API methods to log from `Registry.call`, which runs every API method
 */
function spyOnTransitions(gd: GraphDiv, registryMethods = ['relayout']) {
    const basePlotModule = gd._fullLayout?._basePlotModules?.[0];
    const spies: Record<string, MockInstance> = {
        // `plots.js` adds its methods to an empty exports object, so TypeScript sees none of them
        transitionFromReact: vi.spyOn(Plots as any, 'transitionFromReact'),
        transitionAxes: vi.spyOn(basePlotModule, 'transitionAxes'),
        plot: vi.spyOn(basePlotModule, 'plot'),
        'Registry.call': vi.spyOn(Registry, 'call')
    };

    /** Return the spied calls since the last check, in invocation order, as `[name, ...args]` */
    function spiedCalls() {
        const calls: { order: number; call: unknown[] }[] = [];
        for (const [name, spy] of Object.entries(spies)) {
            spy.mock.calls.forEach((args, i) => {
                if (name === 'Registry.call' && !registryMethods.includes(args[0] as string)) return;
                calls.push({
                    order: spy.mock.invocationCallOrder[i],
                    call: [name, ...args.map((a) => (a === gd ? GD : a))]
                });
            });
        }
        return calls.sort((a, b) => a.order - b.order).map((c) => c.call);
    }

    return async (message: string, expected: unknown[][], orderedCount = expected.length) => {
        // A transition finishes after the `Plotly.react` promise resolves
        await expect.poll(() => spiedCalls().length, { message }).toBe(expected.length);
        const calls = spiedCalls();
        expect(calls.slice(0, orderedCount), message).toEqual(expected.slice(0, orderedCount));
        expect(calls.slice(orderedCount), message).toEqual(expect.arrayContaining(expected.slice(orderedCount)));
        for (const spy of Object.values(spies)) spy.mockClear();
    };
}

describe('Plotly.react transitions:', () => {
    test('should only transition the layout when both traces and layout have animatable changes by default', async ({
        gd
    }) => {
        const data: any[] = [{ y: [1, 2, 1] }];
        const layout: any = {
            transition: { duration: 10 },
            xaxis: { range: [0, 3] },
            yaxis: { range: [0, 3] }
        };
        const fn = expect.any(Function);

        await Plotly.react(gd, data, layout);
        const expectCalls = spyOnTransitions(gd);

        data[0].marker = { color: 'red' };
        await Plotly.react(gd, data, layout);
        await expectCalls('just trace transition', [
            ['transitionFromReact', ...Array(4).fill(expect.anything())],
            ['plot', GD, [0], { duration: 10, easing: 'cubic-in-out', ordering: 'layout first' }, fn]
        ]);

        layout.xaxis.range = [-2, 2];
        await Plotly.react(gd, data, layout);
        await expectCalls('just layout transition', [
            ['transitionFromReact', ...Array(4).fill(expect.anything())],
            ['transitionAxes', ...Array(4).fill(expect.anything())],
            ['Registry.call', 'relayout', GD, { 'xaxis.range': [-2, 2] }],
            ['plot', GD]
        ]);

        data[0].marker.color = 'black';
        layout.xaxis.range = [-1, 1];
        await Plotly.react(gd, data, layout);
        // The instantaneous trace transition waits on a timer, and the end of the axis transition waits on an
        // animation frame. Either one can come first, so only the first two calls have a fixed order.
        await expectCalls(
            'both trace and layout transitions',
            [
                ['transitionFromReact', ...Array(4).fill(expect.anything())],
                ['transitionAxes', ...Array(4).fill(expect.anything())],
                // One instantaneous transition to halt other trace transitions, if any
                ['plot', GD, null, { duration: 0, easing: 'cubic-in-out', ordering: 'layout first' }, fn],
                ['Registry.call', 'relayout', GD, { 'xaxis.range': [-1, 1] }],
                ['plot', GD]
            ],
            2
        );

        data[0].marker.color = 'red';
        layout.xaxis.range = [-2, 2];
        layout.transition.ordering = 'traces first';
        await Plotly.react(gd, data, layout);
        await expectCalls('both trace and layout transitions under *ordering:traces first*', [
            ['transitionFromReact', ...Array(4).fill(expect.anything())],
            ['plot', GD, [0], { duration: 10, easing: 'cubic-in-out', ordering: 'traces first' }, fn],
            // An instantaneous axis transition, because the traces used the whole duration
            ['transitionAxes', ...Array(4).fill(expect.anything())],
            ['Registry.call', 'relayout', GD, { 'xaxis.range': [-2, 2] }],
            ['plot', GD]
        ]);
    });

    test('should not transition layout when axis auto-ranged value do not changed', async ({ gd }) => {
        const data: any[] = [{ y: [1, 2, 1] }];
        const layout = { transition: { duration: 10 } };
        const expectAutorange = (message: string, value: boolean) => {
            expect(gd.layout?.yaxis?.autorange, message).toBe(value);
            expect(gd._fullLayout?.yaxis?.autorange, message).toBe(value);
        };
        const storeGUIEdit = (edit: Record<string, unknown>) => [
            'Registry.call',
            '_storeDirectGUIEdit',
            gd.layout,
            gd._fullLayout?._preGUI,
            edit
        ];
        const xAutorange = { 'xaxis.range': [-0.12852664576802508, 2.128526645768025], 'xaxis.autorange': true };
        const yRange = [9.26751592356688, 20.73248407643312];

        await Plotly.react(gd, data, layout);
        const expectCalls = spyOnTransitions(gd, ['relayout', '_storeDirectGUIEdit']);
        expectAutorange('y-axis is autorange:true by default', true);

        // Different coordinates, but the same auto-range value
        data[0].y = [2, 1, 2];
        await Plotly.react(gd, data, layout);
        await expectCalls('do not transition autoranged axes, just the traces', [
            storeGUIEdit(xAutorange),
            storeGUIEdit({ 'yaxis.range': [0.9267515923566879, 2.073248407643312], 'yaxis.autorange': true }),
            ['transitionFromReact', ...Array(4).fill(expect.anything())],
            ['plot', GD, [0], { duration: 10, easing: 'cubic-in-out', ordering: 'layout first' }, expect.any(Function)]
        ]);
        expectAutorange('y-axis is still autorange:true', true);

        // Different coordinates with a different auto-range value
        data[0].y = [20, 10, 20];
        await Plotly.react(gd, data, layout);
        // The instantaneous trace transition waits on a timer, and the end of the axis transition waits on an
        // animation frame. Either one can come first, so only the first four calls have a fixed order.
        await expectCalls(
            'both trace and layout transitions',
            [
                storeGUIEdit(xAutorange),
                storeGUIEdit({ 'yaxis.range': yRange, 'yaxis.autorange': true }),
                ['transitionFromReact', ...Array(4).fill(expect.anything())],
                ['transitionAxes', ...Array(4).fill(expect.anything())],
                [
                    'plot',
                    GD,
                    null,
                    { duration: 0, easing: 'cubic-in-out', ordering: 'layout first' },
                    expect.any(Function)
                ],
                ['Registry.call', 'relayout', GD, { 'yaxis.range': yRange }],
                // The x-axis is still autorange:true, so the relayout stores its range again
                storeGUIEdit(xAutorange),
                ['plot', GD]
            ],
            4
        );
        expectAutorange('y-axis is now autorange:false', false);
    });
});
