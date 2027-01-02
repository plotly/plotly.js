import { describe, expect, vi } from 'vitest';
import Plotly from '../../../lib/index';
import type { GraphDiv } from '../../../src/types';
import selectButton from '../../jasmine/assets/modebar_button';
import mouseEvent from '../../jasmine/assets/mouse_event';
import { test } from '../fixtures';

const orthographic = { projection: { type: 'orthographic' as const } };

function scroll(gd: GraphDiv, delta: WheelEventInit, sceneId = 'scene') {
    const canvas = gd.querySelector(`.gl-container #${sceneId} canvas`);
    canvas?.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...delta }));
}

function closeToRatio(x: number, y: number, z: number) {
    return { x: expect.closeTo(x, 3), y: expect.closeTo(y, 3), z: expect.closeTo(z, 3) };
}

function hoverLabel(gd: GraphDiv) {
    const text = (selector: string) =>
        Array.from(gd.querySelectorAll(`g.hovertext ${selector}`), (node) => node.textContent);
    return { name: text('text.name'), lines: text('text.nums tspan.line') };
}

describe('gl3d orthographic scroll zoom', () => {
    test('scales with the scroll distance', async ({ gd }) => {
        await Plotly.newPlot(gd, [{ type: 'scatter3d', x: [1, 2, 3], y: [2, 3, 1], z: [3, 1, 2] }], {
            scene: { camera: orthographic }
        });
        const aspectratio = () => gd._fullLayout?.scene?.aspectratio;
        expect(aspectratio()).toEqual({ x: 1, y: 1, z: 1 });

        // A trackpad swipe sends many small events
        for (let i = 0; i < 10; i++) scroll(gd, { deltaY: -4 });
        expect(aspectratio()).toEqual(closeToRatio(1.221, 1.221, 1.221));

        for (let i = 0; i < 10; i++) scroll(gd, { deltaY: 4 });
        expect(aspectratio()).toEqual(closeToRatio(1, 1, 1));

        // The camera rotates the scene on a sideways scroll
        scroll(gd, { deltaX: 4 });
        expect(aspectratio()).toEqual(closeToRatio(1, 1, 1));
        scroll(gd, { deltaX: -4 });
        expect(aspectratio()).toEqual(closeToRatio(1, 1, 1));
    });

    test('updates aspectmode and aspectratio of the scrolled scene until a camera reset', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                { type: 'scatter3d', x: [1, 2, 3], y: [2, 3, 1], z: [3, 1, 2] },
                {
                    type: 'surface',
                    scene: 'scene2',
                    x: [1, 2],
                    y: [2, 1],
                    z: [
                        [1, 2],
                        [2, 1]
                    ]
                }
            ],
            {
                scene: { camera: orthographic },
                scene2: { camera: orthographic, aspectratio: { x: 3, y: 2, z: 1 } }
            }
        );
        const onRelayout = vi.fn();
        gd.on('plotly_relayout', onRelayout);
        const { scene, scene2 } = gd._fullLayout as any;
        expect(scene.aspectratio).toEqual({ x: 1, y: 1, z: 1 });
        expect(scene2.aspectratio).toEqual({ x: 3, y: 2, z: 1 });

        scroll(gd, { deltaY: 100 });
        expect(onRelayout).toHaveBeenCalledTimes(1);
        expect(onRelayout).toHaveBeenLastCalledWith(
            expect.objectContaining({
                'scene.aspectratio': closeToRatio(0.905, 0.905, 0.905),
                'scene.aspectmode': 'manual'
            })
        );
        expect(scene._scene.fullSceneLayout.aspectmode).toBe('manual');

        scroll(gd, { deltaY: 100 }, 'scene2');
        expect(onRelayout).toHaveBeenCalledTimes(2);
        expect(onRelayout).toHaveBeenLastCalledWith(
            expect.objectContaining({
                'scene2.aspectratio': closeToRatio(2.7145, 1.81, 0.905),
                'scene2.aspectmode': 'manual'
            })
        );
        expect(scene2._scene.fullSceneLayout.aspectmode).toBe('manual');

        selectButton(gd._fullLayout?._modeBar, 'resetCameraDefault3d').click();
        await expect.poll(() => scene._scene.glplot.getAspectratio()).toEqual(closeToRatio(1, 1, 1));
    });

    test('keeps the zoomed aspectratio after a restyle', async ({ gd }) => {
        await Plotly.newPlot(
            gd,
            [
                { type: 'scatter3d', mode: 'markers', x: [1, 2, 10, 4, 5], y: [10, 2, 4, 4, 2], z: [10, 2, 4, 8, 16] },
                { type: 'scatter3d', mode: 'markers', x: [1], y: [10], z: [10] }
            ],
            { width: 400, height: 400, scene: { camera: orthographic } }
        );
        const onRelayout = vi.fn();
        gd.on('plotly_relayout', onRelayout);
        expect(gd._fullLayout?.scene?.aspectratio).toEqual(closeToRatio(0.898, 0.798, 1.396));

        scroll(gd, { deltaY: 100 });
        const zoomed = closeToRatio(0.812, 0.722, 1.263);
        expect(onRelayout).toHaveBeenCalledTimes(1);
        expect(onRelayout).toHaveBeenLastCalledWith(
            expect.objectContaining({ 'scene.aspectratio': zoomed, 'scene.aspectmode': 'manual' })
        );

        await Plotly.restyle(gd, { x: [[10]], y: [[4]], z: [[4]] }, [1]);
        expect(gd._fullLayout?.scene?.aspectratio).toEqual(zoomed);
    });

    const cubeColors = ['#000', '#00F', '#0F0', '#0FF', '#F00', '#F0F', '#FF0', '#FFF'];
    test.for([
        {
            type: 'mesh3d',
            name: 'vertex color',
            attrs: {
                i: [0, 3, 4, 7, 0, 6, 1, 7, 0, 5, 2, 7],
                j: [1, 2, 5, 6, 2, 4, 3, 5, 4, 1, 6, 3],
                k: [3, 0, 7, 4, 6, 0, 7, 1, 5, 0, 7, 2],
                vertexcolor: cubeColors,
                flatshading: true,
                hovertemplate: 'x: %{x}<br>y: %{y}<br>z: %{z}<br>vertex color: %{vertexcolor}'
            }
        },
        {
            type: 'scatter3d',
            name: 'marker color',
            attrs: {
                mode: 'markers',
                marker: { color: cubeColors },
                hovertemplate: 'x: %{x}<br>y: %{y}<br>z: %{z}<br>marker color: %{marker.color}'
            }
        }
    ] as const)('hover picks the correct $type points after zoom', async ({ type, name, attrs }, { gd }) => {
        await Plotly.newPlot(
            gd,
            [
                {
                    type,
                    name,
                    x: [0, 1, 0, 1, 0, 1, 0, 1],
                    y: [0, 0, 1, 1, 0, 0, 1, 1],
                    z: [0, 0, 0, 0, 1, 1, 1, 1],
                    ...attrs
                } as any
            ],
            { width: 600, height: 400, scene: { camera: { ...orthographic, eye: { x: 1, y: 1, z: 1 } } } },
            { scrollZoom: 'gl3d' }
        );
        const expectHover = async (y: number, point: number[], color: string) => {
            await expect
                .poll(() => {
                    // The scene picks a point only when the mouse moves, and misses it before the pick buffer is ready
                    mouseEvent('mouseover', 300, y + 1);
                    mouseEvent('mouseover', 300, y);
                    return hoverLabel(gd);
                })
                .toEqual({
                    name: [name],
                    lines: [`x: ${point[0]}`, `y: ${point[1]}`, `z: ${point[2]}`, `${name}: ${color}`]
                });
        };

        await expectHover(200, [1, 1, 1], '#FFF');

        scroll(gd, { deltaY: -100 });
        scroll(gd, { deltaY: -100 });
        await expectHover(100, [0, 0, 1], '#F00');
        await expectHover(300, [1, 1, 0], '#0FF');
    });
});
