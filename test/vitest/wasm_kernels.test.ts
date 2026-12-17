import cluster from '@plotly/point-cluster';
import { describe, expect, test } from 'vitest';
import { buildTree } from '../../src/lib/cluster_tree';
import { distinctVals } from '../../src/lib/wasm_kernels';

const N = 70001;

function rng(seed: number) {
    let s = seed >>> 0;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

// The JavaScript `Lib.distinctVals` that the kernel replaces
function distinctValsJs(valsIn: ArrayLike<number | undefined>) {
    const vals = Array.from(valsIn);
    vals.sort((a, b) => (a as number) - (b as number));
    let last;
    for (last = vals.length - 1; last > -1; last--) {
        if (vals[last] !== undefined) break;
    }
    let minDiff = (vals[last] as number) - (vals[0] as number) || 1;
    const errDiff = minDiff / (last || 1) / 10000;
    const newVals: number[] = [];
    let preV: number | undefined;
    for (let i = 0; i <= last; i++) {
        const v = vals[i] as number;
        const diff = v - (preV as number);
        if (preV === undefined) {
            newVals.push(v);
            preV = v;
        } else if (diff > errDiff) {
            minDiff = Math.min(minDiff, diff);
            newVals.push(v);
            preV = v;
        }
    }
    return { vals: newVals, minDiff };
}

describe('wasm distinctVals', () => {
    const r = rng(1);
    test.each([
        { name: 'random', vals: Array.from({ length: N }, () => r() * 100) },
        { name: 'integers', vals: Array.from({ length: N }, () => Math.floor(r() * 50)) },
        { name: 'BADNUM', vals: Array.from({ length: N }, (_, i) => (i % 7 ? r() : undefined)) },
        { name: 'all BADNUM', vals: Array.from({ length: N }, () => undefined) },
        { name: 'signed zeros', vals: [-0, ...Array.from({ length: N }, (_, i) => (i % 3 ? 0 : -1))] },
        { name: 'near duplicates', vals: Array.from({ length: N }, (_, i) => Math.floor(i / 10) + (i % 10) * 1e-12) },
        { name: 'Float64Array', vals: Float64Array.from({ length: N }, () => r() - 0.5) }
    ])('$name gives the JavaScript result', ({ vals }) => {
        const got = distinctVals(vals);
        expect(got).not.toBeNull();
        expect(got).toStrictEqual(distinctValsJs(vals));
    });

    test('leaves NaN and short arrays to JavaScript', () => {
        expect(distinctVals([...Array(N).fill(1), NaN])).toBeNull();
        expect(distinctVals([3, 1, 2])).toBeNull();
    });
});

describe('wasm cluster tree', () => {
    const r = rng(2);
    test.each([
        { name: 'random', pos: Array.from({ length: 2 * N }, () => r() * 100 - 50) },
        { name: 'gaps', pos: Array.from({ length: 2 * N }, (_, i) => (i % 101 ? r() : NaN)) },
        { name: 'duplicates', pos: Array.from({ length: 2 * N }, (_, i) => (i % 2 ? 3 : 7)) },
        { name: 'constant x', pos: Array.from({ length: 2 * N }, (_, i) => (i % 2 ? r() : 4)) },
        { name: 'all NaN', pos: Array.from({ length: 2 * N }, () => NaN) }
    ])('$name: range() gives the ids of point-cluster', ({ pos }) => {
        const tree = buildTree(pos);
        const reference = cluster(pos);
        expect(tree).not.toBeNull();
        const q = rng(9);
        const boxes = [
            [-1e9, -1e9, 1e9, 1e9],
            [3, 7, 3, 7],
            ...Array.from({ length: 30 }, () => {
                const x0 = q() * 120 - 60;
                const y0 = q() * 120 - 60;
                return [x0, y0, x0 + q() * 40, y0 + q() * 40];
            })
        ];
        for (const [x0, y0, x1, y1] of boxes) {
            expect(tree!.range(x0, y0, x1, y1)).toStrictEqual(reference.range(x0, y0, x1, y1));
        }
    });
});
