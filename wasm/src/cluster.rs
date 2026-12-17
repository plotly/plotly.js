//! The quadtree of `@plotly/point-cluster` 3.1.9 (`quad.js`), as scattergl hover
//! uses it. Builds the same levels and sublevels. Groups are not kept, since
//! only `tree.range(x0, y0, x1, y1)` reads the tree, and that needs no groups.

const MAX_DEPTH: usize = 255;
const MAX_GROUP_ID: i64 = 1_073_741_824;
const NONE: i32 = -1;

/// point-cluster's `clamp` package: NaN stays NaN.
#[inline]
fn clamp01(v: f64) -> f64 {
    if v < 0.0 { 0.0 } else if v > 1.0 { 1.0 } else { v }
}

struct Tree<'a> {
    points: &'a [f64],
    ids: &'a mut [u32],
    tmp: &'a mut [u32],
    level_of: &'a mut [u16],
    sub: &'a mut [i32],
    counts: [u32; MAX_DEPTH + 2],
}

impl Tree<'_> {
    /// point-cluster `sort()`. The segment `[lo, hi)` of `ids` is this node; on
    /// return it holds the node in depth-first order, so a point's place in
    /// `ids` is also its place in the order the levels were pushed.
    fn sort(&mut self, x: f64, y: f64, diam: f64, lo: usize, hi: usize, level: usize, group: i64) -> i32 {
        if lo == hi {
            return NONE;
        }
        let offset = self.counts[level] as i32;
        let next = level + 1;
        if next > MAX_DEPTH || group > MAX_GROUP_ID {
            for p in lo..hi {
                self.emit(p, level);
            }
            return offset;
        }
        self.emit(lo, level);
        if hi - lo <= 1 {
            return offset;
        }
        let d2 = diam * 0.5;
        let (cx, cy) = (x + d2, y + d2);

        // Stable four-way partition of [lo + 1, hi), in the order lolo, lohi, hilo, hihi.
        let mut sizes = [0usize; 4];
        for p in lo + 1..hi {
            let id = self.ids[p];
            let (px, py) = (self.points[2 * id as usize], self.points[2 * id as usize + 1]);
            let q = if px < cx { if py < cy { 0 } else { 1 } } else if py < cy { 2 } else { 3 };
            sizes[q] += 1;
            self.tmp[p] = id | (q as u32) << 30;
        }
        let mut starts = [lo + 1, 0, 0, 0];
        for q in 1..4 {
            starts[q] = starts[q - 1] + sizes[q - 1];
        }
        let bounds = [starts[0], starts[1], starts[2], starts[3], hi];
        for p in lo + 1..hi {
            let v = self.tmp[p];
            let q = (v >> 30) as usize;
            self.ids[starts[q]] = v & 0x3fff_ffff;
            starts[q] += 1;
        }

        // `group <<= 2` in JavaScript is an int32 shift.
        let g = ((group as i32).wrapping_shl(2)) as i64;
        let r0 = self.sort(x, y, d2, bounds[0], bounds[1], next, g);
        let r1 = self.sort(x, cy, d2, bounds[1], bounds[2], next, g + 1);
        let r2 = self.sort(cx, y, d2, bounds[2], bounds[3], next, g + 2);
        let r3 = self.sort(cx, cy, d2, bounds[3], bounds[4], next, g + 3);
        let s = &mut self.sub[4 * lo..4 * lo + 4];
        s[0] = r0;
        s[1] = r1;
        s[2] = r2;
        s[3] = r3;
        offset
    }

    #[inline]
    fn emit(&mut self, p: usize, level: usize) {
        self.level_of[p] = level as u16;
        self.sub[4 * p..4 * p + 4].fill(NONE);
        self.counts[level] += 1;
    }
}

/// Build the tree of `n` points.
///
/// `points` holds `2 * n` interleaved x, y values (NaN for a gap); the kernel
/// normalizes them in place. `scratch` holds `11 * n` bytes, 8-byte aligned.
/// `bounds_out` gets 4 numbers, the bounds after point-cluster's fix for a zero
/// width. `ids_out` gets `n` ids, level by level. `sub_out` gets `4 * n`
/// sublevel offsets in the same order, -1 for null. `level_starts` gets up to
/// 258 starts; the return value is the number of levels.
#[no_mangle]
pub unsafe extern "C" fn cluster_build(
    points: *mut f64,
    n: usize,
    scratch: *mut u8,
    bounds_out: *mut f64,
    ids_out: *mut u32,
    sub_out: *mut i32,
    level_starts: *mut u32,
) -> usize {
    let points = core::slice::from_raw_parts_mut(points, 2 * n);
    let bounds = core::slice::from_raw_parts_mut(bounds_out, 4);

    // array-bounds: comparisons skip NaN.
    let (mut lox, mut loy, mut hix, mut hiy) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for i in 0..n {
        let (x, y) = (points[2 * i], points[2 * i + 1]);
        if x > hix { hix = x }
        if x < lox { lox = x }
        if y > hiy { hiy = y }
        if y < loy { loy = y }
    }
    if lox == hix { hix += 1.0 }
    if loy == hiy { hiy += 1.0 }
    bounds.copy_from_slice(&[lox, loy, hix, hiy]);

    let (sx, sy) = (1.0 / (hix - lox), 1.0 / (hiy - loy));
    for i in 0..n {
        points[2 * i] = clamp01((points[2 * i] - lox) * sx);
        points[2 * i + 1] = clamp01((points[2 * i + 1] - loy) * sy);
    }

    let sub = core::slice::from_raw_parts_mut(scratch as *mut i32, 4 * n);
    let ids = core::slice::from_raw_parts_mut(scratch.add(16 * n) as *mut u32, n);
    let tmp = core::slice::from_raw_parts_mut(scratch.add(20 * n) as *mut u32, n);
    let level_of = core::slice::from_raw_parts_mut(scratch.add(24 * n) as *mut u16, n);
    for (i, id) in ids.iter_mut().enumerate() {
        *id = i as u32;
    }
    let mut tree = Tree { points, ids, tmp, level_of, sub, counts: [0; MAX_DEPTH + 2] };
    tree.sort(0.0, 0.0, 1.0, 0, n, 0, 1);

    let levels = tree.counts.iter().position(|&c| c == 0).unwrap_or(MAX_DEPTH + 2);
    let starts = core::slice::from_raw_parts_mut(level_starts, levels + 1);
    starts[0] = 0;
    for l in 0..levels {
        starts[l + 1] = starts[l] + tree.counts[l];
    }
    // Counting sort by level; depth-first order is kept within a level.
    let ids_out = core::slice::from_raw_parts_mut(ids_out, n);
    let sub_out = core::slice::from_raw_parts_mut(sub_out, 4 * n);
    let mut cursor = [0u32; MAX_DEPTH + 2];
    cursor[..levels].copy_from_slice(&starts[..levels]);
    for p in 0..n {
        let l = tree.level_of[p] as usize;
        let k = cursor[l] as usize;
        cursor[l] += 1;
        ids_out[k] = tree.ids[p];
        sub_out[4 * k..4 * k + 4].copy_from_slice(&tree.sub[4 * p..4 * p + 4]);
    }
    levels
}
