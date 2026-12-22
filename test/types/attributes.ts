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
