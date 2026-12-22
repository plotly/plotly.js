import { opacity as alpha } from '../../components/color';
import { isArrayOrTypedArray } from '../../lib/array';
import { isOpenSymbol } from './helpers';

/** With fewer points the GPU is as fast as the search for covered points. */
const MIN_POINTS = 2e5;
/** Covered points can be 1px off the point that covers them. In a smaller marker that shows. */
const MIN_SIZE = 4;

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

const isOpaque = (color: unknown) => alpha(color as string) === 1;

/** Whether each marker fully hides an earlier marker at the same place. */
export function hidesCoveredPoints(trace: { marker: Marker; opacity: number; _length: number }): boolean {
    const { color, colorscale, line, opacity, size, symbol } = trace.marker;
    if (trace._length < MIN_POINTS || trace.opacity !== 1 || opacity !== 1) return false;
    if (typeof size !== 'number' || size < MIN_SIZE) return false;
    if (isArrayOrTypedArray(symbol) || isOpenSymbol(symbol)) return false;
    if (line.width !== 0 && (isArrayOrTypedArray(line.width) || isArrayOrTypedArray(line.color) || !isOpaque(line.color))) {
        return false;
    }
    if (isArrayOrTypedArray(color)) return !!colorscale && colorscale.every(([, stop]) => isOpaque(stop));
    return isOpaque(color);
}

/**
 * The points to draw, in order, without the ones that a later point covers.
 *
 * The last point is on top. So this goes from last to first, and keeps a point only if no
 * later point is in the same 1px cell. The cells start at the origin of the data, not at the
 * edge of the plot, so that a pan does not change which points are kept.
 *
 * @param positions [x0, y0, x1, y1, ...], linearized
 * @param margin how far outside the plot a marker can still show, in CSS pixels
 */
export function uncoveredPoints(positions: ArrayLike<number>, view: View, margin: number): Uint32Array {
    const [x0, y0, x1, y1] = view.range;
    const xScale = view.width / (x1 - x0);
    const yScale = view.height / (y1 - y0);
    const xFirst = Math.floor(x0 * xScale - margin);
    const yFirst = Math.floor(y0 * yScale - margin);
    const cols = Math.ceil(view.width + 2 * margin) + 1;
    const rows = Math.ceil(view.height + 2 * margin) + 1;

    const covered = new Uint8Array(cols * rows);
    const count = positions.length / 2;
    const ids = new Uint32Array(Math.min(count, cols * rows));
    let first = ids.length;

    for (let i = count - 1; i >= 0; i--) {
        const col = Math.floor(positions[2 * i] * xScale) - xFirst;
        const row = Math.floor(positions[2 * i + 1] * yScale) - yFirst;
        // also false for the NaN of a missing point
        if (!(col >= 0 && col < cols && row >= 0 && row < rows)) continue;

        const cell = row * cols + col;
        if (covered[cell]) continue;
        covered[cell] = 1;
        ids[--first] = i;
    }
    return ids.subarray(first);
}
