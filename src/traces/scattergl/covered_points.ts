import { opacity as alpha } from '../../components/color';
import { isArrayOrTypedArray } from '../../lib/array';
import { isOpenSymbol } from './helpers';

/** With fewer points the GPU is as fast as the search for covered points. */
const MIN_POINTS = 1e5;
/** Covered points can be 1px off the points that cover them. In a smaller marker that shows. */
const MIN_SIZE = 4;
/** With two points in each cell, the small errors at the edge of a marker no longer show. */
const MIN_LAYERS = 2;
/** The part of its color that a covered point can still add to a pixel. */
const VISIBLE = 0.002;

interface Marker {
    color?: unknown;
    colorscale?: [number, string][];
    line: { color?: unknown; width?: unknown };
    opacity?: unknown;
    size?: unknown;
    symbol?: unknown;
}

export interface View {
    /** size of the subplot in CSS pixels */
    height: number;
    /** linearized [x0, y0, x1, y1] */
    range: number[];
    width: number;
}

interface Trace {
    marker: Marker;
    opacity: number;
    _length: number;
}

const alphaOf = (color: unknown) => alpha(color as string);

/** The opacity of the most transparent part of a marker, or 0 if that is not known. */
function lowestAlpha({ color, colorscale, line }: Marker): number {
    let lowest = 1;
    if (line.width !== 0) {
        if (isArrayOrTypedArray(line.width) || isArrayOrTypedArray(line.color)) return 0;
        lowest = alphaOf(line.color);
    }
    if (!isArrayOrTypedArray(color)) return Math.min(lowest, alphaOf(color));
    return colorscale ? Math.min(lowest, ...colorscale.map(([, stop]) => alphaOf(stop))) : 0;
}

/**
 * How many points to draw in each 1px cell of the plot, so that the points below them do not show.
 *
 * An opaque marker hides what is below it. Transparent ones do so together: n of them let
 * (1 - opacity)^n through. A pixel gets the markers of the cells around it. If the points are on a
 * line, that is about one cell for each pixel of the marker size.
 *
 * @param selection the `selected` or `unselected` container of the trace, if the points have that style
 * @returns 0 if all points need to be drawn
 */
export function layersPerCell(trace: Trace, selection: { marker?: Partial<Marker> } | undefined): number {
    const changes = selection?.marker ?? {};
    const marker = { ...trace.marker, ...changes };
    const { size, symbol } = marker;
    if (trace._length < MIN_POINTS) return 0;
    if (typeof size !== 'number' || size < MIN_SIZE) return 0;
    if (isArrayOrTypedArray(symbol) || isOpenSymbol(symbol)) return 0;

    const opacities = [trace.opacity, trace.marker.opacity, changes.opacity ?? 1];
    if (opacities.some((v) => typeof v !== 'number')) return 0;
    const opacity = (opacities as number[]).reduce((a, b) => a * b) * lowestAlpha(marker);
    if (!opacity) return 0;

    const markers = opacity === 1 ? 0 : Math.log(VISIBLE) / Math.log(1 - opacity);
    return MIN_LAYERS + Math.ceil(markers / size);
}

/**
 * The points to draw, in order, without the ones that later points cover.
 *
 * The last point is on top. So this goes from last to first, and keeps the first `layers`
 * points that it finds in each 1px cell. The cells start at the origin of the data, not at the
 * edge of the plot, so that a pan does not change which points are kept.
 *
 * @param positions [x0, y0, x1, y1, ...], linearized
 * @param ids the points to look at, or null for all points
 * @param margin how far outside the plot a marker can still show, in CSS pixels
 * @param layers see layersPerCell
 */
export function uncoveredPoints(
    positions: ArrayLike<number>,
    ids: ArrayLike<number> | null,
    view: View,
    margin: number,
    layers: number
): Uint32Array {
    const [x0, y0, x1, y1] = view.range;
    const xScale = view.width / (x1 - x0);
    const yScale = view.height / (y1 - y0);
    const xFirst = Math.floor(x0 * xScale - margin);
    const yFirst = Math.floor(y0 * yScale - margin);
    const cols = Math.ceil(view.width + 2 * margin) + 1;
    const rows = Math.ceil(view.height + 2 * margin) + 1;

    const pointsIn = new Uint16Array(cols * rows);
    const count = ids ? ids.length : positions.length / 2;
    const kept = new Uint32Array(Math.min(count, cols * rows * layers));
    let first = kept.length;

    for (let k = count - 1; k >= 0; k--) {
        const i = ids ? ids[k] : k;
        const col = Math.floor(positions[2 * i] * xScale) - xFirst;
        const row = Math.floor(positions[2 * i + 1] * yScale) - yFirst;
        // also false for the NaN of a missing point
        if (!(col >= 0 && col < cols && row >= 0 && row < rows)) continue;

        const cell = row * cols + col;
        if (pointsIn[cell] === layers) continue;
        pointsIn[cell]++;
        kept[--first] = i;
    }
    return kept.subarray(first);
}
