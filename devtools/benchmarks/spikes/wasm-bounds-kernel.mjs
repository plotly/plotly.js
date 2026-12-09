// Source of the WebAssembly SIMD kernel in columns-split.patch. It writes the bytes of the module
// as a JavaScript array literal: node wasm-bounds-kernel.mjs
//
// b32(p, end) reads the float32 values from p to end, 8 at a time, and b64(p, end) the float64
// values, 4 at a time. Each keeps a running min, max and NaN count in memory, as v128 lanes:
//   0..15 min, 16..31 max of b32 (4 float32 lanes), 64..79 its NaN counts (4 int32 lanes, negative)
//   32..47 min, 48..63 max of b64 (2 float64 lanes), 80..95 its NaN counts (2 int64 lanes, negative)
// The caller sets the min to +Infinity, the max to -Infinity and the counts to 0 first, and takes
// the min and max of the lanes and minus the sum of the counts after the last call. pmin and pmax
// keep the running value when the new value is NaN, so the caller pads a short last chunk with NaN
// and takes the padding off the count. A NaN lane of ne is all ones, which is -1 as an integer.
import { pathToFileURL } from 'url';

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
const V128 = 0x7b;
const get = (i) => [0x20, i];
const set = (i) => [0x21, i];
const i32 = (v) => [0x41, ...sleb(v)];
const simd = (code) => [0xfd, ...leb(code)];
const load = (off) => [...simd(0x00), 4, ...leb(off)];
const store = (off) => [...simd(0x0b), 4, ...leb(off)];
const OPS = {
    32: { pmin: simd(0xea), pmax: simd(0xeb), ne: simd(0x42), add: simd(0xae) },
    64: { pmin: simd(0xf6), pmax: simd(0xf7), ne: simd(0x48), add: simd(0xce) }
};

// locals: 0 p, 1 end, 2 min a, 3 max a, 4 min b, 5 max b, 6 value, 7 NaN count
const kernel = (bits, acc, nanAt) => {
    const { pmin, pmax, ne, add } = OPS[bits];
    const keep = (v, mn, mx) => [
        ...get(mn),
        ...get(v),
        ...pmin,
        ...set(mn),
        ...get(mx),
        ...get(v),
        ...pmax,
        ...set(mx),
        ...get(7),
        ...get(v),
        ...get(v),
        ...ne,
        ...add,
        ...set(7)
    ];
    return [
        ...i32(0),
        ...load(acc),
        ...set(2),
        ...i32(0),
        ...load(acc + 16),
        ...set(3),
        ...i32(0),
        ...load(nanAt),
        ...set(7),
        ...get(2),
        ...set(4),
        ...get(3),
        ...set(5),
        0x02,
        0x40, // block
        0x03,
        0x40, // loop
        ...get(0),
        ...get(1),
        0x4f,
        0x0d,
        1, // br_if 1 when p >= end (unsigned)
        ...get(0),
        ...load(0),
        ...set(6),
        ...keep(6, 2, 3),
        ...get(0),
        ...load(16),
        ...set(6),
        ...keep(6, 4, 5),
        ...get(0),
        ...i32(32),
        0x6a,
        ...set(0),
        0x0c,
        0, // br 0
        0x0b,
        0x0b,
        ...i32(0),
        ...get(2),
        ...get(4),
        ...pmin,
        ...store(acc),
        ...i32(0),
        ...get(3),
        ...get(5),
        ...pmax,
        ...store(acc + 16),
        ...i32(0),
        ...get(7),
        ...store(nanAt),
        0x0b
    ];
};

const body = (code) => {
    const locals = vec([[6, V128]]);
    const b = [...locals, ...code];
    return [...leb(b.length), ...b];
};

export const boundsBytes = [
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...section(1, vec([[0x60, ...vec([[I32], [I32]]), 0]])),
    ...section(2, vec([[...name('m'), ...name('mem'), 0x02, 0x00, 0x01]])),
    ...section(3, vec([[0], [0]])),
    ...section(
        7,
        vec([
            [...name('b32'), 0x00, 0],
            [...name('b64'), 0x00, 1]
        ])
    ),
    ...section(10, vec([body(kernel(32, 0, 64)), body(kernel(64, 32, 80))]))
];

const literal = (bytes) => {
    const rows = [];
    for (let i = 0; i < bytes.length; i += 16) {
        rows.push(
            '    ' +
                bytes
                    .slice(i, i + 16)
                    .map((b) => '0x' + b.toString(16).padStart(2, '0'))
                    .join(', ')
        );
    }
    return '[\n' + rows.join(',\n') + '\n]';
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    console.log(`// boundsBytes, ${boundsBytes.length} bytes`);
    console.log(literal(boundsBytes));
}
