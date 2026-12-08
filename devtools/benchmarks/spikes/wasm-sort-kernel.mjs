// Source of the WebAssembly kernels in wasm-spatial-sort.patch. They sort the float32 high and low
// parts of n points into a 32 by 32 grid, row by row, in two passes. The point order inside a cell
// stays as it was. Both read the cell of point i from its high parts at hp:
//   cx = clamp(trunc((x - x0) * sx), 0, G - 1), cy = the same for y, cell = cy * G + cx, with G = 32
// NaN gives 0.
//
// count(hp, n, x0, y0, sx, sy, cp) adds 1 to the int32 at cp + 4 * (cell + 1) for each point.
// After a prefix sum of those counts, cp + 4 * cell holds where each cell starts.
//
// scatter(hp, lp, n, x0, y0, sx, sy, cp, hq, lq, op, i) moves point i to j = the int32 at cp + 4 * cell,
// which it then adds 1 to. It writes i at op + 4 * j, and the 8 bytes of the high and low parts
// at hq + 8 * j and lq + 8 * j.
//
// node wasm-sort-kernel.mjs writes the bytes of each module as a JavaScript array literal.
const leb = (n) => {
    const o = [];
    do {
        let b = n & 0x7f;
        n >>>= 7;
        if (n) b |= 0x80;
        o.push(b);
    } while (n);
    return o;
};
const sleb = (n) => {
    const o = [];
    for (;;) {
        const b = n & 0x7f;
        n >>= 7;
        if ((n === 0 && !(b & 0x40)) || (n === -1 && b & 0x40)) {
            o.push(b);
            return o;
        }
        o.push(b | 0x80);
    }
};
const vec = (items) => [...leb(items.length), ...items.flat()];
const section = (id, bytes) => [id, ...leb(bytes.length), ...bytes];
const name = (s) => [...leb(s.length), ...Buffer.from(s)];

const I32 = 0x7f;
const F32 = 0x7d;
const get = (i) => [0x20, i];
const set = (i) => [0x21, i];
const tee = (i) => [0x22, i];
const i32 = (v) => [0x41, ...sleb(v)];
const add = [0x6a];
const mul = [0x6c];
const shl = [0x74];
const ltS = [0x48];
const gtS = [0x4a];
const geU = [0x4f];
const select = [0x1b];
const f32load = (off) => [0x2a, 2, ...leb(off)];
const f32sub = [0x93];
const f32mul = [0x94];
const truncSat = [0xfc, 0x00];
const i32load = (off) => [0x28, 2, ...leb(off)];
const i32store = (off) => [0x36, 2, ...leb(off)];
const i64load = (off) => [0x29, 3, ...leb(off)];
const i64store = (off) => [0x37, 3, ...leb(off)];
const step = (l, k) => [...get(l), ...i32(k), ...add, ...set(l)];

// Cells per side of the grid
const G = +(process.env.SORT_GRID || 32);

const loop = (p, end, inner) => [
    0x02,
    0x40,
    0x03,
    0x40,
    ...get(p),
    ...get(end),
    ...geU,
    0x0d,
    1,
    ...inner,
    0x0c,
    0,
    0x0b,
    0x0b
];

// clamp(trunc((v - v0) * s), 0, G - 1), left on the stack. v is the f32 at local p + off.
// Uses local t as scratch.
const axisCell = (p, off, v0, s, t) => [
    ...get(p),
    ...f32load(off),
    ...get(v0),
    ...f32sub,
    ...get(s),
    ...f32mul,
    ...truncSat,
    ...set(t),
    ...i32(0),
    ...get(t),
    ...get(t),
    ...i32(0),
    ...ltS,
    ...select,
    ...set(t),
    ...i32(G - 1),
    ...get(t),
    ...get(t),
    ...i32(G - 1),
    ...gtS,
    ...select
];
// The cell of the point at local p, times 4, plus local cp: the address of its int32
const cellAddr = (p, x0, y0, sx, sy, t, cp) => [
    ...axisCell(p, 4, y0, sy, t),
    ...i32(G),
    ...mul,
    ...axisCell(p, 0, x0, sx, t),
    ...add,
    ...i32(2),
    ...shl,
    ...get(cp),
    ...add
];

const moduleBytes = (exportName, params, locals, body) => {
    const code = [...vec(locals.map(([n, t]) => [...leb(n), t])), ...body, 0x0b];
    return new Uint8Array([
        0x00,
        0x61,
        0x73,
        0x6d,
        1,
        0,
        0,
        0,
        ...section(1, vec([[0x60, ...vec(params.map((t) => [t])), 0]])),
        ...section(2, vec([[...name('m'), ...name('mem'), 0x02, 0x00, ...leb(1)]])),
        ...section(3, vec([[0]])),
        ...section(7, vec([[...name(exportName), 0x00, 0]])),
        ...section(10, vec([[...leb(code.length), ...code]]))
    ]);
};

// count. Params: 0 hp, 1 n, 2 x0, 3 y0, 4 sx, 5 sy, 6 cp. Locals: 7 end, 8 t, 9 a.
export const countBytes = moduleBytes(
    'count',
    [I32, I32, F32, F32, F32, F32, I32],
    [[3, I32]],
    [
        ...get(0),
        ...get(1),
        ...i32(3),
        ...shl,
        ...add,
        ...set(7),
        ...loop(0, 7, [
            ...cellAddr(0, 2, 3, 4, 5, 8, 6),
            ...tee(9),
            ...get(9),
            ...i32load(4),
            ...i32(1),
            ...add,
            ...i32store(4),
            ...step(0, 8)
        ])
    ]
);

// scatter. Params: 0 hp, 1 lp, 2 n, 3 x0, 4 y0, 5 sx, 6 sy, 7 cp, 8 hq, 9 lq, 10 op, 11 i (the index
// of the point at hp, so that the caller can run it in chunks). Locals: 12 end, 13 t, 14 a, 15 j.
export const scatterBytes = moduleBytes(
    'scatter',
    [I32, I32, I32, F32, F32, F32, F32, I32, I32, I32, I32, I32],
    [[4, I32]],
    [
        ...get(0),
        ...get(2),
        ...i32(3),
        ...shl,
        ...add,
        ...set(12),
        ...loop(0, 12, [
            // j = start of the cell, then the start moves on by one
            ...cellAddr(0, 3, 4, 5, 6, 13, 7),
            ...tee(14),
            ...get(14),
            ...i32load(0),
            ...tee(15),
            ...i32(1),
            ...add,
            ...i32store(0),
            // order[j] = i
            ...get(10),
            ...get(15),
            ...i32(2),
            ...shl,
            ...add,
            ...get(11),
            ...i32store(0),
            // the high and low pairs, 8 bytes each
            ...get(15),
            ...i32(3),
            ...shl,
            ...set(14),
            ...get(8),
            ...get(14),
            ...add,
            ...get(0),
            ...i64load(0),
            ...i64store(0),
            ...get(9),
            ...get(14),
            ...add,
            ...get(1),
            ...i64load(0),
            ...i64store(0),
            ...step(0, 8),
            ...step(1, 8),
            ...step(11, 1)
        ])
    ]
);

if (import.meta.url === `file://${process.argv[1]}`) {
    for (const [label, bytes] of [
        ['count', countBytes],
        ['scatter', scatterBytes]
    ]) {
        console.log(`// ${label}: ${bytes.length} bytes`);
        const hex = [...bytes].map((b) => '0x' + b.toString(16).padStart(2, '0'));
        for (let i = 0; i < hex.length; i += 16) console.log('    ' + hex.slice(i, i + 16).join(', ') + ',');
    }
}
