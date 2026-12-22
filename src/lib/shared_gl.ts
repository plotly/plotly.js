/**
 * WebGL contexts that many plots draw with.
 *
 * Browsers keep only about 16 WebGL contexts for each page, and drop the oldest one when a page
 * makes more: that plot goes blank. So when a page has many, the next plots share one context for
 * each layer. Such a plot draws on the hidden canvas of that context, and then copies the picture
 * to its own canvas, which has a 2D context.
 */

import { traceIs } from '../registry';

/** This leaves room for the shared contexts, and for a few 3D plots or maps. */
const MAX_OWN_CONTEXTS = 10;

interface Regl {
    poll: () => void;
}

/** The data of one of the canvases of a plot: see `_glcanvas` in plot_api.js. */
interface Layer {
    key: string;
    regl?: Regl;
    shared?: SharedContext;
}

interface SharedContext {
    canvas: HTMLCanvasElement;
    regl: Regl;
}

/** The other WebGL traces draw in several steps, or read the size of their canvas. */
export function canShareContext(fullData: { type: string }[]): boolean {
    return fullData.every((trace) => trace.type === 'scattergl' || !traceIs(trace, 'regl'));
}

const ownCanvases = new Set<HTMLCanvasElement>();
const sharedContexts: Record<string, SharedContext> = {};

export function hasRoomForContext(): boolean {
    for (const canvas of ownCanvases) {
        if (!canvas.isConnected) ownCanvases.delete(canvas);
    }
    return ownCanvases.size < MAX_OWN_CONTEXTS;
}

export function countOwnContext(canvas: HTMLCanvasElement): void {
    ownCanvases.add(canvas);
}

/** Get the shared context for a layer, and make it with `create` on first use. */
export function getSharedContext(key: string, create: (canvas: HTMLCanvasElement) => Regl): SharedContext {
    if (!sharedContexts[key]) {
        const canvas = document.createElement('canvas');
        sharedContexts[key] = { canvas, regl: create(canvas) };
        // plots that still use it stay blank, as with a lost context of their own. New plots get a new one.
        canvas.addEventListener('webglcontextlost', () => delete sharedContexts[key]);
    }
    return sharedContexts[key];
}

/** Make the hidden canvas big enough for a plot. This can clear it, so call it before a plot draws. */
export function fitSharedCanvas({ shared }: Layer, { width, height }: HTMLCanvasElement): void {
    if (!shared) return;
    const { canvas, regl } = shared;
    if (canvas.width >= width && canvas.height >= height) return;
    canvas.width = Math.max(canvas.width, width);
    canvas.height = Math.max(canvas.height, height);
    regl.poll();
}

/** Copy the picture of a plot, which is in the bottom left of the hidden canvas, to its own canvas. */
export function copyFromShared({ shared }: Layer, own: HTMLCanvasElement): void {
    if (!shared) return;
    const { width, height } = own;
    const ctx = own.getContext('2d') as CanvasRenderingContext2D;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(shared.canvas, 0, shared.canvas.height - height, width, height, 0, 0, width, height);
}
