'use strict';

var BADNUM = require('../constants/numerical').BADNUM;

/**
 * Whether the minDiff that Lib.distinctVals(data) would return is surely below a limit,
 * found in linear time without sorting. The values go into buckets of width w over their
 * range. If two values in one bucket differ by more than the tolerance that distinctVals
 * uses to merge near-equal values, then distinctVals keeps two values at most
 * w + tolerance apart, so its minDiff is at most that.
 *
 * @param {array} data: numbers and BADNUM, as distinctVals takes
 * @param {number} limit
 * @return {boolean} true only if minDiff < limit; false when that is unknown
 */
module.exports = function minDiffBelow(data, limit) {
    if(!(limit > 0)) return false;
    var len = data.length;
    var count = 0;
    var min = Infinity;
    var max = -Infinity;
    var i, v;
    for(i = 0; i < len; i++) {
        v = data[i];
        if(v === BADNUM) continue;
        if(typeof v !== 'number' || !isFinite(v)) return false;
        if(v < min) min = v;
        if(v > max) max = v;
        count++;
    }
    var range = max - min;
    if(count < 2 || !(range > 0)) return false;

    // the tolerance of distinctVals for this data
    var errDiff = range / (count - 1) / 10000;
    var w = range / count;
    // a margin for the rounding of the bucket index
    if(!(w * 1.000001 + errDiff < limit)) return false;

    var first = new Float64Array(count + 1).fill(NaN);
    for(i = 0; i < len; i++) {
        v = data[i];
        if(v === BADNUM) continue;
        var b = Math.floor((v - min) / w);
        var f = first[b];
        if(f !== f) first[b] = v;
        else if(Math.abs(v - f) > errDiff) return true;
    }
    return false;
};
