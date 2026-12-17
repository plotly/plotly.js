//! The sort and the scan of `Lib.distinctVals`.

/// Sort `n` values ascending and keep the distinct ones, as `Lib.distinctVals`.
///
/// `vals` holds the numbers (no NaN, no BADNUM), sorted in place.
/// `zero_sign` is -1 when the first zero of the input is -0, else 1, so a kept
/// zero has the sign the stable JavaScript sort gives it. The distinct values
/// go to the front of `vals`. `min_diff` gets the smallest gap. Returns the
/// count of distinct values.
#[no_mangle]
pub unsafe extern "C" fn distinct_vals(vals: *mut f64, n: usize, zero_sign: f64, min_diff: *mut f64) -> usize {
    let vals = core::slice::from_raw_parts_mut(vals, n);
    vals.sort_unstable_by(|a, b| a.total_cmp(b));
    // `last` in distinctVals indexes the last number; -1 when there are none.
    let last = n as isize - 1;
    let span = if n > 0 { vals[n - 1] - vals[0] } else { f64::NAN };
    let mut md = if span == 0.0 || span.is_nan() { 1.0 } else { span };
    let last_or_one = if last == 0 { 1.0 } else { last as f64 };
    let err_diff = md / last_or_one / 1e4;

    let mut kept = 0;
    let mut pre = 0.0;
    for i in 0..n {
        let v = vals[i];
        if i == 0 {
            vals[0] = if v == 0.0 { zero_sign * 0.0 } else { v };
            kept = 1;
            pre = v;
        } else {
            let diff = v - pre;
            if diff > err_diff {
                if diff < md { md = diff }
                vals[kept] = if v == 0.0 { zero_sign * 0.0 } else { v };
                kept += 1;
                pre = v;
            }
        }
    }
    *min_diff = md;
    kept
}
