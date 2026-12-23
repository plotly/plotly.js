/**
 * Consumer-side checks for the trace and layout attribute types.
 *
 * Nothing here runs. See `update_api.ts`.
 */

import type { Data, Layout } from '../../lib/index';

// ---------------------------------------------------------------------------
// Dash patterns
// ---------------------------------------------------------------------------

const namedDash: Data = { type: 'scatter', line: { dash: 'dot' } };
const customDash: Data = { type: 'scatter', line: { dash: '5px,10px,2px,2px' } };
const customGridDash: Partial<Layout> = { xaxis: { griddash: '3px,3px' } };
const customShapeDash: Partial<Layout> = { shapes: [{ type: 'line', line: { dash: '5px,10px' } }] };

// @ts-expect-error a dash pattern is a string, not an array of lengths
const arrayDash: Data = { type: 'scatter', line: { dash: [5, 10] } };

// The WebGL traces look up the dash name in a table, so they accept only the dash names
const namedGlDash: Data = { type: 'scattergl', line: { dash: 'longdash' } };
// @ts-expect-error scattergl does not draw a custom dash pattern
const customGlDash: Data = { type: 'scattergl', line: { dash: '5px,10px' } };

// ---------------------------------------------------------------------------
// 2-D arrays
// ---------------------------------------------------------------------------

const sankeyGroups: Data = { type: 'sankey', node: { groups: [[0, 1], [2]] } };
// @ts-expect-error each group is an array of node indices
const flatSankeyGroups: Data = { type: 'sankey', node: { groups: [0, 1] } };

const gridSubplots: Partial<Layout> = {
    grid: {
        rows: 2,
        columns: 2,
        subplots: [
            ['xy', 'x2y'],
            ['', 'x2y2']
        ]
    }
};
// @ts-expect-error the subplot grid is a 2-D array
const flatGridSubplots: Partial<Layout> = { grid: { subplots: ['xy', 'x2y'] } };

// ---------------------------------------------------------------------------
// 3-D arrays
// ---------------------------------------------------------------------------

const imagePixels: Data = {
    type: 'image',
    z: [
        [
            [255, 0, 0],
            [0, 255, 0]
        ]
    ]
};
const imageGap: Data = { type: 'image', z: [[[255, 0, 0], null, new Uint8Array([0, 0, 255])]] };
const typedImagePixels: Data = { type: 'image', z: [[new Uint8Array([255, 0, 0])]] };
const encodedImage: Data = { type: 'image', z: { dtype: 'u1', bdata: '/wAA', shape: '1,1,3' } };
// @ts-expect-error each pixel is an array of color components
const flatImage: Data = { type: 'image', z: [[255, 0, 0]] };
// @ts-expect-error a color component is a number
const stringComponent: Data = { type: 'image', z: [[['red', 0, 0]]] };

// ---------------------------------------------------------------------------
// Image color limits
// ---------------------------------------------------------------------------

const rgbLimits: Data = { type: 'image', zmin: [0, 0, 0], zmax: [255, 255, 255] };
const rgbaLimits: Data = { type: 'image', colormodel: 'rgba', zmin: [0, 0, 0, 0], zmax: [255, 255, 255, 1] };
// @ts-expect-error each color model has at least three components
const shortLimits: Data = { type: 'image', zmax: [255, 255] };

// ---------------------------------------------------------------------------
// Encoded typed arrays
// ---------------------------------------------------------------------------

const encodedX: Data = { type: 'scatter', x: { dtype: 'f8', bdata: 'AAAAAAAA8D8=' } };
const encodedZ: Data = { type: 'heatmap', z: { dtype: 'int16', bdata: new ArrayBuffer(8), shape: '2,2' } };
const encodedSize: Data = { type: 'scatter', marker: { size: { dtype: 'u1', bdata: 'CgoK' } } };
const encodedCustomdata: Data = { type: 'scatter', customdata: { dtype: 'f4', bdata: 'AACAPw==' } };
// @ts-expect-error the decoder throws on an unknown dtype
const unknownDtype: Data = { type: 'scatter', x: { dtype: 'f16', bdata: 'AAA=' } };
// @ts-expect-error as with `TypedArray`, only attributes that take numbers accept an encoded array
const encodedText: Data = { type: 'scatter', text: { dtype: 'f8', bdata: 'AAAAAAAA8D8=' } };
