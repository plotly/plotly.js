/**
 * The quadtree of `@plotly/point-cluster`, built by a wasm kernel, with the
 * `range(x0, y0, x1, y1)` query of point-cluster 3.1.9 (MIT). The query gives
 * the same ids in the same order as point-cluster's.
 */
import { clusterBuild } from './wasm_kernels';

export interface PointTree {
    range(x0: number, y0: number, x1: number, y1: number): number[];
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * @param positions - interleaved x, y, with NaN for a gap. The tree keeps a reference.
 * @returns the tree, or null when the wasm kernel is not available
 */
export function buildTree(positions: ArrayLike<number>): PointTree | null {
    const tree = clusterBuild(positions);
    if (!tree) return null;
    const { ids, sub, levelStarts, bounds } = tree;
    const levelCount = levelStarts.length - 1;
    const [lox, loy, hix, hiy] = bounds;
    const scaleX = 1 / (hix - lox);
    const scaleY = 1 / (hiy - loy);

    // point-cluster reads `sublevels[level][j]`: null for no child, undefined past the end.
    const offsetAt = (level: number, j: number) => {
        const start = levelStarts[level];
        if (j >= 4 * (levelStarts[level + 1] - start)) return undefined;
        const v = sub[4 * start + j];
        return v < 0 ? null : v;
    };
    const nextOffset = (level: number, from: number) => {
        const length = 4 * (levelStarts[level + 1] - levelStarts[level]);
        let offset: number | null | undefined = null;
        let i = 0;
        while (offset === null) {
            offset = offsetAt(level, from * 4 + i);
            i++;
            if (i > length) return null;
        }
        return offset;
    };

    const range = (x0: number, y0: number, x1: number, y1: number) => {
        const width = x1 - x0 || 0;
        const height = y1 - y0 || 0;
        const minX = Math.min(x0, x0 + width);
        const minY = Math.min(y0, y0 + height);
        const maxX = Math.max(x0, x0 + width);
        const maxY = Math.max(y0, y0 + height);
        const nminX = clamp01((minX - lox) * scaleX);
        const nminY = clamp01((minY - loy) * scaleY);
        const nmaxX = clamp01((maxX - lox) * scaleX);
        const nmaxY = clamp01((maxY - loy) * scaleY);
        const selection: number[] = [];

        const select = (
            lx: number,
            ly: number,
            d: number,
            level: number,
            from: number | null | undefined,
            to: number | null | undefined
        ) => {
            if (from === null || to === null) return;
            const hx = lx + d;
            const hy = ly + d;
            if (nminX > hx || nminY > hy || nmaxX < lx || nmaxY < ly) return;
            if (level >= levelCount) return;
            if (from === to) return;

            const start = levelStarts[level];
            if (to === undefined) to = levelStarts[level + 1] - start;
            for (let i = from as number; i < to; i++) {
                const id = ids[start + i];
                const px = positions[id * 2];
                const py = positions[id * 2 + 1];
                if (px >= minX && px <= maxX && py >= minY && py <= maxY) selection.push(id);
            }

            const off0 = offsetAt(level, (from as number) * 4);
            const off1 = offsetAt(level, (from as number) * 4 + 1);
            const off2 = offsetAt(level, (from as number) * 4 + 2);
            const off3 = offsetAt(level, (from as number) * 4 + 3);
            const end = nextOffset(level, (from as number) + 1);
            const d2 = d * 0.5;
            const next = level + 1;
            select(lx, ly, d2, next, off0, off1 || off2 || off3 || end);
            select(lx, ly + d2, d2, next, off1, off2 || off3 || end);
            select(lx + d2, ly, d2, next, off2, off3 || end);
            select(lx + d2, ly + d2, d2, next, off3, end);
        };
        select(0, 0, 1, 0, 0, 1);
        return selection;
    };
    return { range };
}
