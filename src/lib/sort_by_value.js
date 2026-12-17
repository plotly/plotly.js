'use strict';

// Below this length the comparator sort is as fast, so keep it.
var MIN_RADIX = 2048;

/**
 * Sort objects by a number in each of them, ascending, keeping the input order of equal
 * values, as a stable comparator sort does. Long arrays use an LSD radix sort over the
 * float64 bits of the values: four passes of 16 bits and no comparator calls, which is
 * several times faster than Array.sort on objects.
 *
 * @param {array} items: objects to sort in place
 * @param {function} getValue: returns the number of an item, never NaN
 * @return {array} items, sorted
 */
module.exports = function sortByValue(items, getValue) {
    var n = items.length;
    if(n < MIN_RADIX) {
        return items.sort(function(a, b) { return getValue(a) - getValue(b); });
    }

    // Map each float64 to two uint32 words that sort like the number:
    // flip all bits of negatives, and only the sign bit of the rest.
    // -0 + 0 is +0, so -0 and 0 tie, as they do for the comparator.
    var f64 = new Float64Array(1);
    var u32 = new Uint32Array(f64.buffer);
    var lo = new Uint32Array(n);
    var hi = new Uint32Array(n);
    for(var i = 0; i < n; i++) {
        f64[0] = getValue(items[i]) + 0;
        var h = u32[1];
        if(h & 0x80000000) {
            hi[i] = ~h >>> 0;
            lo[i] = ~u32[0] >>> 0;
        } else {
            hi[i] = (h | 0x80000000) >>> 0;
            lo[i] = u32[0];
        }
    }

    var order = new Uint32Array(n);
    var next = new Uint32Array(n);
    for(i = 0; i < n; i++) order[i] = i;
    var count = new Uint32Array(65536);

    for(var pass = 0; pass < 4; pass++) {
        var words = pass < 2 ? lo : hi;
        var shift = pass % 2 ? 16 : 0;
        count.fill(0);
        for(i = 0; i < n; i++) count[(words[i] >>> shift) & 0xffff]++;
        // a pass where every key has the same digit changes nothing
        if(count[(words[0] >>> shift) & 0xffff] === n) continue;
        var sum = 0;
        for(var d = 0; d < 65536; d++) {
            var c = count[d];
            count[d] = sum;
            sum += c;
        }
        for(i = 0; i < n; i++) {
            var k = order[i];
            next[count[(words[k] >>> shift) & 0xffff]++] = k;
        }
        var tmp = order;
        order = next;
        next = tmp;
    }

    var sorted = new Array(n);
    for(i = 0; i < n; i++) sorted[i] = items[order[i]];
    for(i = 0; i < n; i++) items[i] = sorted[i];
    return items;
};
