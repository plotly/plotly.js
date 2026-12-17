/**
 * Per-point kernels compiled from Rust (`wasm/`) to WebAssembly.
 *
 * Each function returns `null` when WebAssembly is missing or blocked (a CSP
 * without `wasm-unsafe-eval`), or when the input holds a value the kernel does
 * not take. The caller then runs its JavaScript path. A kernel gives the same
 * numbers as that path.
 *
 * The page has one wasm memory. Browsers reserve a large address range for
 * each memory, so many memories run out of it. A memory cannot shrink, so the
 * instance is dropped after a call that grew it past `KEEP_BYTES`.
 */
import { WASM_KERNELS_BASE64 } from './wasm_kernels_bytes';

interface Exports {
    memory: WebAssembly.Memory;
    __heap_base: WebAssembly.Global;
    cluster_build(
        points: number,
        n: number,
        scratch: number,
        bounds: number,
        ids: number,
        sub: number,
        starts: number
    ): number;
    distinct_vals(vals: number, n: number, zeroSign: number, minDiff: number): number;
}

export interface ClusterTree {
    ids: Uint32Array;
    sub: Int32Array;
    levelStarts: Uint32Array;
    bounds: number[];
}

/** Below this length the JavaScript path is as fast, so the kernels leave it alone. */
export const WASM_MIN_LENGTH = 4096;
const KEEP_BYTES = 64 * 1024 * 1024;
const PAGE = 65536;

let wasmModule: WebAssembly.Module | null | undefined;
let instance: Exports | null = null;

function getExports(): Exports | null {
    if (wasmModule === undefined) {
        wasmModule = null;
        if (typeof WebAssembly === 'object') {
            try {
                const bin = atob(WASM_KERNELS_BASE64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                wasmModule = new WebAssembly.Module(bytes);
            } catch (e) {
                // CompileError from a CSP without 'wasm-unsafe-eval': keep the JavaScript path.
                wasmModule = null;
            }
        }
    }
    if (!wasmModule) return null;
    if (!instance) instance = new WebAssembly.Instance(wasmModule).exports as unknown as Exports;
    return instance;
}

/** Lay out buffers of the given byte sizes after the heap base, 16-byte aligned, and grow the memory to fit. */
function layout(ex: Exports, sizes: number[]): number[] {
    let p = ex.__heap_base.value as number;
    const ptrs = sizes.map((s) => {
        p = Math.ceil(p / 16) * 16;
        const at = p;
        p += s;
        return at;
    });
    const have = ex.memory.buffer.byteLength;
    if (p > have) ex.memory.grow(Math.ceil((p - have) / PAGE));
    return ptrs;
}

function release(ex: Exports) {
    if (ex.memory.buffer.byteLength > KEEP_BYTES) instance = null;
}

/**
 * Build the quadtree of `@plotly/point-cluster` for interleaved x, y positions.
 *
 * @param positions - 2 numbers per point, NaN for a gap
 * @returns the levels and sublevels for `clusterRange`, or null to use point-cluster
 */
export function clusterBuild(positions: ArrayLike<number>): ClusterTree | null {
    const n = positions.length >> 1;
    if (n < WASM_MIN_LENGTH) return null;
    const ex = getExports();
    if (!ex) return null;

    const [pPoints, pScratch, pBounds, pIds, pSub, pStarts] = layout(ex, [16 * n, 26 * n, 32, 4 * n, 16 * n, 4 * 258]);
    let mem = ex.memory.buffer;
    const pts = new Float64Array(mem, pPoints, 2 * n);
    for (let i = 0; i < 2 * n; i++) pts[i] = positions[i];
    const levels = ex.cluster_build(pPoints, n, pScratch, pBounds, pIds, pSub, pStarts);
    mem = ex.memory.buffer;
    const tree = {
        ids: new Uint32Array(mem, pIds, n).slice(),
        sub: new Int32Array(mem, pSub, 4 * n).slice(),
        levelStarts: new Uint32Array(mem, pStarts, levels + 1).slice(),
        bounds: Array.from(new Float64Array(mem, pBounds, 4))
    };
    release(ex);
    return tree;
}

/**
 * The sort and scan of `Lib.distinctVals`.
 *
 * @param valsIn - numbers, with `undefined` (BADNUM) for missing values
 * @returns the distinct values and the smallest gap, or null to use JavaScript
 */
export function distinctVals(valsIn: ArrayLike<unknown>): { vals: number[]; minDiff: number } | null {
    const total = valsIn.length;
    if (total < WASM_MIN_LENGTH) return null;
    const ex = getExports();
    if (!ex) return null;

    const [pVals, pMin] = layout(ex, [8 * total, 8]);
    const mem = ex.memory.buffer;
    const vals = new Float64Array(mem, pVals, total);
    let n = 0;
    let zeroSign = 0;
    for (let i = 0; i < total; i++) {
        const v = valsIn[i];
        if (v === undefined) continue;
        // NaN or a non-number makes the comparator sort inconsistent; leave that to JavaScript.
        if (typeof v !== 'number' || v !== v) return null;
        if (v === 0 && zeroSign === 0) zeroSign = 1 / v > 0 ? 1 : -1;
        vals[n++] = v;
    }
    const kept = ex.distinct_vals(pVals, n, zeroSign || 1, pMin);
    const out: number[] = new Array(kept);
    const res = new Float64Array(ex.memory.buffer, pVals, kept);
    for (let i = 0; i < kept; i++) out[i] = res[i];
    const minDiff = new Float64Array(ex.memory.buffer, pMin, 1)[0];
    release(ex);
    return { vals: out, minDiff };
}
