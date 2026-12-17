'use strict';

var Lib = require('../../lib');

// Maybe add kernels more down the road,
// but note that the default `spanmode: 'soft'` bounds might have
// to become kernel-dependent
var kernels = {
    gaussian: function(v) {
        return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * v * v);
    }
};

exports.makeKDE = function(calcItem, trace, vals) {
    var len = vals.length;
    var kernel = kernels.gaussian;
    var bandwidth = calcItem.bandwidth;
    var factor = 1 / (len * bandwidth);

    // don't use Lib.aggNums to skip isNumeric checks
    return function(x) {
        var sum = 0;
        for(var i = 0; i < len; i++) {
            sum += kernel((x - vals[i]) / bandwidth);
        }
        return factor * sum;
    };
};

// Past this many bandwidths, a value adds less than exp(-40.5), about 3e-18, of the peak
// kernel to the density, below the rounding of the sum.
var KDE_REACH = 9;

/**
 * The KDE of makeKDE on the grid t = t0 + k * step, k = 0 to n, in one pass over the values.
 * Each value adds to the grid points within KDE_REACH bandwidths of it. Along the grid the
 * kernel is a geometric sequence with a ratio that changes by a constant factor:
 * exp(-(u + d)^2 / 2) = exp(-u^2 / 2) * exp(-u d - d^2 / 2), so one exp per value replaces
 * one exp per value and grid point. Relative difference from makeKDE: below 1e-10.
 *
 * @param {object} calcItem: with the bandwidth
 * @param {array} vals: the values
 * @param {number} t0, step, n: the grid
 * @return {Float64Array} the density at each of the n + 1 grid points
 */
exports.kdeOnGrid = function(calcItem, vals, t0, step, n) {
    var len = vals.length;
    var h = calcItem.bandwidth;
    var out = new Float64Array(n + 1);
    var d = step / h;
    var stepFactor = Math.exp(-d * d);
    var reach = KDE_REACH * h;

    for(var i = 0; i < len; i++) {
        var v = vals[i];
        var k0 = Math.max(0, Math.ceil((v - reach - t0) / step));
        var k1 = Math.min(n, Math.floor((v + reach - t0) / step));
        if(k1 < k0) continue;
        var u = (t0 + k0 * step - v) / h;
        var term = Math.exp(-0.5 * u * u);
        var ratio = Math.exp(-u * d - 0.5 * d * d);
        for(var k = k0; k <= k1; k++) {
            out[k] += term;
            term *= ratio;
            ratio *= stepFactor;
        }
    }

    var factor = 1 / (len * h * Math.sqrt(2 * Math.PI));
    for(var j = 0; j <= n; j++) out[j] *= factor;
    return out;
};

exports.getPositionOnKdePath = function(calcItem, trace, valuePx) {
    var posLetter, valLetter;

    if(trace.orientation === 'h') {
        posLetter = 'y';
        valLetter = 'x';
    } else {
        posLetter = 'x';
        valLetter = 'y';
    }

    var pointOnPath = Lib.findPointOnPath(
        calcItem.path,
        valuePx,
        valLetter,
        {pathLength: calcItem.pathLength}
    );

    var posCenterPx = calcItem.posCenterPx;
    var posOnPath0 = pointOnPath[posLetter];
    var posOnPath1 = trace.side === 'both' ?
        2 * posCenterPx - posOnPath0 :
        posCenterPx;

    return [posOnPath0, posOnPath1];
};

exports.getKdeValue = function(calcItem, trace, valueDist) {
    var vals = calcItem.pts.map(exports.extractVal);
    var kde = exports.makeKDE(calcItem, trace, vals);
    return kde(valueDist) / calcItem.posDensityScale;
};

exports.extractVal = function(o) { return o.v; };
