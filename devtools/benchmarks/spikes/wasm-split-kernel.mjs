// Source of the WebAssembly kernels in wasm-split-positions.patch and line2d-split.patch.
// It writes the bytes of each module as a JavaScript array literal: node wasm-split-kernel.mjs
//
// splitBytes, for plotly.js: split(xp, yp, n, pp, hp, lp) reads n float64 values at xp and at yp.
// It writes:
//   pp: x0 y0 x1 y1 ... as float64 (the positions)
//   hp: the same values as float32 (the high parts)
//   lp: value - high part, as float32 (the low parts)
//   0..31: the bounds as float64: min x, min y, max x, max y. NaN does not move them.
//   32..35: the number of points with a NaN, as int32.
//
// normBytes, for regl-line2d: norm(pp, n, minX, minY, rangeX, rangeY, hp, lp) reads n float64 pairs
// at pp, scales them to 0..1 with the formula of array-normalize, and writes the float32 high and
// low parts of the result at hp and lp.
//
// Both use pointers that step forward, which gives the wasm baseline compiler fewer instructions.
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
const f64const = (v) => [0x44, ...new Uint8Array(new Float64Array([v]).buffer)];
const vec = (items) => [...leb(items.length), ...items.flat()];
const section = (id, bytes) => [id, ...leb(bytes.length), ...bytes];
const name = (s) => [...leb(s.length), ...Buffer.from(s)];

const I32 = 0x7f;
const F64 = 0x7c;
const op = {
    get: 0x20,
    set: 0x21,
    tee: 0x22,
    i32const: 0x41,
    i32add: 0x6a,
    i32or: 0x72,
    i32shl: 0x74,
    i32geu: 0x4f,
    i32store: 0x36,
    f64load: 0x2b,
    f64store: 0x39,
    f32store: 0x38,
    f64eq: 0x61,
    f64ne: 0x62,
    f64lt: 0x63,
    f64gt: 0x64,
    f64sub: 0xa1,
    f64div: 0xa3,
    demote: 0xb6,
    promote: 0xbb,
    select: 0x1b,
    block: 0x02,
    loop: 0x03,
    brIf: 0x0d,
    br: 0x0c,
    end: 0x0b,
    void: 0x40
};

const get = (i) => [op.get, i];
const set = (i) => [op.set, i];
const i32 = (v) => [op.i32const, ...sleb(v)];
const load64 = (off) => [op.f64load, 3, ...leb(off)];
const store64 = (off) => [op.f64store, 3, ...leb(off)];
const store32 = (off) => [op.f32store, 2, ...leb(off)];
const step = (l, k) => [...get(l), ...i32(k), op.i32add, ...set(l)];
const high = (v) => [...get(v), op.demote];
const low = (v) => [...get(v), ...get(v), op.demote, op.promote, op.f64sub, op.demote];
// b = v < b ? v : b (or >), so NaN leaves b as it is.
const keep = (v, b, cmp) => [...get(v), ...get(b), ...get(v), ...get(b), cmp, op.select, ...set(b)];
const isNaN = (v) => [...get(v), ...get(v), op.f64ne];
// The loop runs while the pointer in local p is below the end in local end.
const loop = (p, end, inner) => [
    op.block,
    op.void,
    op.loop,
    op.void,
    ...get(p),
    ...get(end),
    op.i32geu,
    op.brIf,
    1,
    ...inner,
    op.br,
    0,
    op.end,
    op.end
];

const moduleBytes = (exportName, params, locals, body) => {
    const code = [...vec(locals.map(([n, t]) => [...leb(n), t])), ...body, op.end];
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

// split. Params: 0 xp, 1 yp, 2 n, 3 pp, 4 hp, 5 lp.
// Locals: 6 xend, 7 x, 8 y, 9 x0, 10 y0, 11 x1, 12 y1, 13 nan.
export const splitBytes = moduleBytes(
    'split',
    [I32, I32, I32, I32, I32, I32],
    [
        [1, I32],
        [6, F64],
        [1, I32]
    ],
    [
        ...f64const(Infinity),
        ...set(9),
        ...f64const(Infinity),
        ...set(10),
        ...f64const(-Infinity),
        ...set(11),
        ...f64const(-Infinity),
        ...set(12),
        ...get(0),
        ...get(2),
        ...i32(3),
        op.i32shl,
        op.i32add,
        ...set(6),
        ...loop(0, 6, [
            ...get(0),
            ...load64(0),
            ...set(7),
            ...get(1),
            ...load64(0),
            ...set(8),
            ...get(3),
            ...get(7),
            ...store64(0),
            ...get(3),
            ...get(8),
            ...store64(8),
            ...get(4),
            ...high(7),
            ...store32(0),
            ...get(4),
            ...high(8),
            ...store32(4),
            ...get(5),
            ...low(7),
            ...store32(0),
            ...get(5),
            ...low(8),
            ...store32(4),
            ...keep(7, 9, op.f64lt),
            ...keep(8, 10, op.f64lt),
            ...keep(7, 11, op.f64gt),
            ...keep(8, 12, op.f64gt),
            ...get(13),
            ...isNaN(7),
            ...isNaN(8),
            op.i32or,
            op.i32add,
            ...set(13),
            ...step(0, 8),
            ...step(1, 8),
            ...step(3, 16),
            ...step(4, 8),
            ...step(5, 8)
        ]),
        ...i32(0),
        ...get(9),
        ...store64(0),
        ...i32(0),
        ...get(10),
        ...store64(8),
        ...i32(0),
        ...get(11),
        ...store64(16),
        ...i32(0),
        ...get(12),
        ...store64(24),
        ...i32(0),
        ...get(13),
        op.i32store,
        2,
        32
    ]
);

// norm. Params: 0 pp, 1 n, 2 minX, 3 minY, 4 rangeX, 5 rangeY, 6 hp, 7 lp. Locals: 8 pend, 9 v.
// v = isNaN(x) ? x : rangeX === 0 ? 0.5 : (x - minX) / rangeX, as normalizeInto in regl-line2d.
const scaled = (off, min, range) => [
    ...get(0),
    ...load64(off),
    ...set(9),
    ...get(9),
    ...f64const(0.5),
    ...get(9),
    ...get(min),
    op.f64sub,
    ...get(range),
    op.f64div,
    ...get(range),
    ...f64const(0),
    op.f64eq,
    op.select,
    ...isNaN(9),
    op.select,
    ...set(9)
];
export const normBytes = moduleBytes(
    'norm',
    [I32, I32, F64, F64, F64, F64, I32, I32],
    [
        [1, I32],
        [1, F64]
    ],
    [
        ...get(0),
        ...get(1),
        ...i32(4),
        op.i32shl,
        op.i32add,
        ...set(8),
        ...loop(0, 8, [
            ...scaled(0, 2, 4),
            ...get(6),
            ...high(9),
            ...store32(0),
            ...get(7),
            ...low(9),
            ...store32(0),
            ...scaled(8, 3, 5),
            ...get(6),
            ...high(9),
            ...store32(4),
            ...get(7),
            ...low(9),
            ...store32(4),
            ...step(0, 16),
            ...step(6, 8),
            ...step(7, 8)
        ])
    ]
);

if (import.meta.url === `file://${process.argv[1]}`) {
    for (const [label, bytes] of [
        ['split', splitBytes],
        ['norm', normBytes]
    ]) {
        console.log(`// ${label}: ${bytes.length} bytes`);
        const hex = [...bytes].map((b) => '0x' + b.toString(16).padStart(2, '0'));
        for (let i = 0; i < hex.length; i += 16) console.log('    ' + hex.slice(i, i + 16).join(', ') + ',');
    }
}
