'use strict';

var isNumeric = require('fast-isnumeric');
var Lib = require('../../lib');

var Axes = require('../../plots/cartesian/axes');
var alignPeriod = require('../../plots/cartesian/align_period');
var BADNUM = require('../../constants/numerical').BADNUM;

var subTypes = require('./subtypes');
const svgTextUtils = require('../../lib/svg_text_utils');
const Drawing = require('../../components/drawing');
var calcColorscale = require('./colorscale_calc');
var arraysToCalcdata = require('./arrays_to_calcdata');
var calcSelection = require('./calc_selection');

function calc(gd, trace) {
    var fullLayout = gd._fullLayout;
    var xa = trace._xA = Axes.getFromId(gd, trace.xaxis || 'x', 'x');
    var ya = trace._yA = Axes.getFromId(gd, trace.yaxis || 'y', 'y');
    var origX = xa.makeCalcdata(trace, 'x');
    var origY = ya.makeCalcdata(trace, 'y');
    var xObj = alignPeriod(trace, xa, 'x', origX);
    var yObj = alignPeriod(trace, ya, 'y', origY);
    var x = xObj.vals;
    var y = yObj.vals;

    var serieslen = trace._length;
    var cd = new Array(serieslen);
    var ids = trace.ids;
    var stackGroupOpts = getStackOpts(trace, fullLayout, xa, ya);
    var interpolateGaps = false;
    var isV, i, j, k, interpolate, vali;

    setFirstScatter(fullLayout, trace);

    var xAttr = 'x';
    var yAttr = 'y';
    var posAttr;
    if(stackGroupOpts) {
        Lib.pushUnique(stackGroupOpts.traceIndices, trace.index);
        isV = stackGroupOpts.orientation === 'v';

        // size, like we use for bar
        if(isV) {
            yAttr = 's';
            posAttr = 'x';
        } else {
            xAttr = 's';
            posAttr = 'y';
        }
        interpolate = stackGroupOpts.stackgaps === 'interpolate';
    } else {
        var ppad = calcMarkerSize(trace, serieslen);
        calcAxisExpansion(gd, trace, xa, ya, x, y, ppad);
    }

    var hasPeriodX = !!trace.xperiodalignment;
    var hasPeriodY = !!trace.yperiodalignment;

    for(i = 0; i < serieslen; i++) {
        var cdi = cd[i] = {};
        var xValid = isNumeric(x[i]);
        var yValid = isNumeric(y[i]);
        if(xValid && yValid) {
            cdi[xAttr] = x[i];
            cdi[yAttr] = y[i];

            if(hasPeriodX) {
                cdi.orig_x = origX[i]; // used by hover
                cdi.xEnd = xObj.ends[i];
                cdi.xStart = xObj.starts[i];
            }
            if(hasPeriodY) {
                cdi.orig_y = origY[i]; // used by hover
                cdi.yEnd = yObj.ends[i];
                cdi.yStart = yObj.starts[i];
            }
        } else if(stackGroupOpts && (isV ? xValid : yValid)) {
            // if we're stacking we need to hold on to all valid positions
            // even with invalid sizes

            cdi[posAttr] = isV ? x[i] : y[i];
            cdi.gap = true;
            if(interpolate) {
                cdi.s = BADNUM;
                interpolateGaps = true;
            } else {
                cdi.s = 0;
            }
        } else {
            cdi[xAttr] = cdi[yAttr] = BADNUM;
        }

        if(ids) {
            cdi.id = String(ids[i]);
        }
    }

    arraysToCalcdata(cd, trace);
    calcColorscale(gd, trace);
    calcSelection(cd, trace);

    if(stackGroupOpts) {
        // remove bad positions and sort
        // note that original indices get added to cd in arraysToCalcdata
        i = 0;
        while(i < cd.length) {
            if(cd[i][posAttr] === BADNUM) {
                cd.splice(i, 1);
            } else i++;
        }

        Lib.sort(cd, function(a, b) {
            return (a[posAttr] - b[posAttr]) || (a.i - b.i);
        });

        if(interpolateGaps) {
            // first fill the beginning with constant from the first point
            i = 0;
            while(i < cd.length - 1 && cd[i].gap) {
                i++;
            }
            vali = cd[i].s;
            if(!vali) vali = cd[i].s = 0; // in case of no data AT ALL in this trace - use 0
            for(j = 0; j < i; j++) {
                cd[j].s = vali;
            }
            // then fill the end with constant from the last point
            k = cd.length - 1;
            while(k > i && cd[k].gap) {
                k--;
            }
            vali = cd[k].s;
            for(j = cd.length - 1; j > k; j--) {
                cd[j].s = vali;
            }
            // now interpolate internal gaps linearly
            while(i < k) {
                i++;
                if(cd[i].gap) {
                    j = i + 1;
                    while(cd[j].gap) {
                        j++;
                    }
                    var pos0 = cd[i - 1][posAttr];
                    var size0 = cd[i - 1].s;
                    var m = (cd[j].s - size0) / (cd[j][posAttr] - pos0);
                    while(i < j) {
                        cd[i].s = size0 + (cd[i][posAttr] - pos0) * m;
                        i++;
                    }
                }
            }
        }
    }

    return cd;
}

/**
 * `pointIndex` maps an index of `x` and `y` to the index of the point in the trace arrays.
 * A stack sorts its points, so it gives the map. Other callers leave it out, as their points keep their order.
 */
function calcAxisExpansion(gd, trace, xa, ya, x, y, ppad, pointIndex) {
    var serieslen = trace._length;
    var fullLayout = gd._fullLayout;
    var xId = xa._id;
    var yId = ya._id;
    var firstScatter = fullLayout._firstScatter[firstScatterGroup(trace)] === trace.uid;
    var stackOrientation = (getStackOpts(trace, fullLayout, xa, ya) || {}).orientation;
    var fill = trace.fill;

    // cancel minimum tick spacings (only applies to bars and boxes)
    xa._minDtick = 0;
    ya._minDtick = 0;

    // check whether bounds should be tight, padded, extended to zero...
    // most cases both should be padded on both ends, so start with that.
    var xOptions = {padded: true};
    var yOptions = {padded: true};

    if(ppad) {
        xOptions.ppad = yOptions.ppad = ppad;
    }

    // make room beside the line ends for the end labels that *auto* text stacks there
    const endPad = endLabelPadding(gd, trace, xa, x, y, ppad, pointIndex);
    // `autoTextPosition` stacks the labels of these points, so it reads the same ends as the range
    trace._endLabels = endPad ? { lo: endPad.lo, hi: endPad.hi } : null;
    if (endPad) {
        xOptions.ppadplus = endPad.plus;
        xOptions.ppadminus = endPad.minus;
    }

    var openEnded = serieslen < 2 || (x[0] !== x[serieslen - 1]) || (y[0] !== y[serieslen - 1]);

    if(openEnded && (
        (fill === 'tozerox') ||
        ((fill === 'tonextx') && (firstScatter || stackOrientation === 'h'))
    )) {
        // include zero (tight) and extremes (padded) if fill to zero
        // (unless the shape is closed, then it's just filling the shape regardless)

        xOptions.tozero = true;
    } else if(!(trace.error_y || {}).visible && (
        // if no error bars, markers or text, or fill to y=0 remove x padding

            (fill === 'tonexty' || fill === 'tozeroy') ||
            (!subTypes.hasMarkers(trace) && !subTypes.hasText(trace))
        )) {
        xOptions.padded = false;
        xOptions.ppad = 0;
    }

    if(openEnded && (
        (fill === 'tozeroy') ||
        ((fill === 'tonexty') && (firstScatter || stackOrientation === 'v'))
    )) {
        // now check for y - rather different logic, though still mostly padded both ends
        // include zero (tight) and extremes (padded) if fill to zero
        // (unless the shape is closed, then it's just filling the shape regardless)

        yOptions.tozero = true;
    } else if(fill === 'tonextx' || fill === 'tozerox') {
        // tight y: any x fill

        yOptions.padded = false;
    }

    // N.B. asymmetric splom traces call this with blank {} xa or ya
    if (xId) {
        trace._extremes[xId] = Axes.findExtremes(xa, x, xOptions);
        // The room for an end label replaces the 5% padding on its side of the range.
        // An end label sits at the extreme x of its trace, so its side is the whole `min` or `max` list.
        if (endPad) {
            const { min, max } = trace._extremes[xId];
            if (endPad.lo >= 0) for (const item of min) item.extrapad = false;
            if (endPad.hi >= 0) for (const item of max) item.extrapad = false;
        }
    }
    if(yId) trace._extremes[yId] = Axes.findExtremes(ya, y, yOptions);
}

// average glyph width of the default fonts, as a fraction of the font size,
// to estimate the width of a label before it is drawn
const CHAR_WIDTH = 0.55;

// px between a line end and its end label, plus the padding of the label and 2 px to spare
const END_LABEL_GAP = 12;

/**
 * The pixel padding that the end labels of a trace need on the x axis.
 *
 * On a trace with lines and `cliponaxis: false`, *auto* text stacks the labels of the first
 * and last points beside the line ends, away from the line. An end gets a label there only when
 * it is also the extreme x of the line on its side: a line that turns back ends inside its own range.
 * So that the labels stay inside the plot area, the end with the larger x gets the label width as padding
 * on the side of larger values, and the end with the smaller x gets it on the other side.
 * The other points keep the marker padding `ppad`.
 * `pointIndex` maps an index of `x` to the index of the text of that point, as in `calcAxisExpansion`.
 *
 * @returns `{plus, minus, lo, hi}`: the arrays of pixel padding for the `ppadplus` and `ppadminus`
 *   options of `Axes.findExtremes`, and the indices of the end points with the smaller and the larger x
 *   that got room for a label, or -1; or undefined when no end gets a label
 */
function endLabelPadding(gd, trace, xa, x, y, ppad, pointIndex) {
    if (!subTypes.hasLines(trace) || !subTypes.hasText(trace) || trace.cliponaxis !== false) return;
    if (!subTypes.hasAutoTextPosition(trace)) return;

    let first = -1;
    let last = -1;
    let iMin = -1;
    let iMax = -1;
    for (let i = 0; i < x.length; i++) {
        if (!isNumeric(x[i]) || !isNumeric(y[i])) continue;
        if (first < 0) first = i;
        last = i;
        if (iMin < 0 || x[i] < x[iMin]) iMin = i;
        if (iMax < 0 || x[i] > x[iMax]) iMax = i;
    }
    if (first < 0 || first === last) return;

    const [lo, hi] = x[last] < x[first] ? [last, first] : [first, last];
    const tp = trace.textposition;
    // a point that a stack adds has no index, so it has no label
    const textIndex = (i) => (pointIndex ? pointIndex[i] : i);
    const hasEndLabel = (i, extreme) => {
        const k = textIndex(i);
        return x[i] === x[extreme] && k !== null && (Lib.isArrayOrTypedArray(tp) ? tp[k] : tp) === 'auto';
    };
    const hiWidth = hasEndLabel(hi, iMax) ? labelWidth(gd, trace, textIndex(hi)) : 0;
    const loWidth = hasEndLabel(lo, iMin) ? labelWidth(gd, trace, textIndex(lo)) : 0;
    // an end without text keeps its usual padding
    if (!hiWidth && !loWidth) return;

    const maxSide = new Array(x.length);
    const minSide = new Array(x.length);
    for (let i = 0; i < x.length; i++) maxSide[i] = minSide[i] = Lib.isArrayOrTypedArray(ppad) ? ppad[i] : ppad || 0;
    if (hiWidth) maxSide[hi] += hiWidth + END_LABEL_GAP;
    if (loWidth) minSide[lo] += loWidth + END_LABEL_GAP;
    const ends = { lo: loWidth ? lo : -1, hi: hiWidth ? hi : -1 };
    // `findExtremes` swaps `ppadplus` and `ppadminus` on an axis with a negative scale, so swap them first.
    // It sets the scale of an axis that has none yet, so do the same before the sign is read.
    if (!xa._m) xa.setScale();
    return xa._m > 0 ? { plus: maxSide, minus: minSide, ...ends } : { plus: minSide, minus: maxSide, ...ends };
}

/**
 * The width in px of the text of point `i`, measured in the tester like the drawn label.
 * A `texttemplate` is not filled in yet, and MathJax renders later, so those are estimated
 * from their longest line.
 */
function labelWidth(gd, trace, i) {
    const pick = (v) => (Lib.isArrayOrTypedArray(v) ? v[i] : v);
    const template = pick(trace.texttemplate);
    const raw = template || pick(trace.text);
    if (raw === undefined || raw === null || raw === '') return 0;
    const text = String(raw);

    const font = trace.textfont || {};
    const size = isNumeric(pick(font.size)) ? +pick(font.size) : gd._fullLayout.font.size;

    if (!template && Drawing.tester && !svgTextUtils.matchTex(text)) {
        const node = Drawing.tester
            .append('text')
            .call(Drawing.font, {
                family: pick(font.family),
                size,
                weight: pick(font.weight),
                style: pick(font.style),
                variant: pick(font.variant)
            })
            .text(text)
            .call(svgTextUtils.convertToTspans, gd);
        const width = Drawing.bBox(node.node(), true).width;
        node.remove();
        return width;
    }

    const lines = text.split(svgTextUtils.BR_TAG_ALL).filter((line) => typeof line === 'string');
    const chars = Math.max(0, ...lines.map((line) => line.replace(/<[^>]*>/g, '').length));
    return chars * size * CHAR_WIDTH;
}

function calcMarkerSize(trace, serieslen) {
    if(!subTypes.hasMarkers(trace)) return;

    // Treat size like x or y arrays --- Run d2c
    // this needs to go before ppad computation
    var marker = trace.marker;
    var sizeref = 1.6 * (trace.marker.sizeref || 1);
    var markerTrans;

    if(trace.marker.sizemode === 'area') {
        markerTrans = function(v) {
            return Math.max(Math.sqrt((v || 0) / sizeref), 3);
        };
    } else {
        markerTrans = function(v) {
            return Math.max((v || 0) / sizeref, 3);
        };
    }

    if(Lib.isArrayOrTypedArray(marker.size)) {
        // I tried auto-type but category and dates dont make much sense.
        var ax = {type: 'linear'};
        Axes.setConvert(ax);

        var s = ax.makeCalcdata(trace.marker, 'size');

        var sizeOut = new Array(serieslen);
        for(var i = 0; i < serieslen; i++) {
            sizeOut[i] = markerTrans(s[i]);
        }
        return sizeOut;
    } else {
        return markerTrans(marker.size);
    }
}

/**
 * mark the first scatter trace for each subplot
 * note that scatter and scattergl each get their own first trace
 * note also that I'm doing this during calc rather than supplyDefaults
 * so I don't need to worry about transforms, but if we ever do
 * per-trace calc this will get confused.
 */
function setFirstScatter(fullLayout, trace) {
    var group = firstScatterGroup(trace);
    var firstScatter = fullLayout._firstScatter;
    if(!firstScatter[group]) firstScatter[group] = trace.uid;
}

function firstScatterGroup(trace) {
    var stackGroup = trace.stackgroup;
    return trace.xaxis + trace.yaxis + trace.type +
        (stackGroup ? '-' + stackGroup : '');
}

function getStackOpts(trace, fullLayout, xa, ya) {
    var stackGroup = trace.stackgroup;
    if(!stackGroup) return;
    var stackOpts = fullLayout._scatterStackOpts[xa._id + ya._id][stackGroup];
    var stackAx = stackOpts.orientation === 'v' ? ya : xa;
    // Allow stacking only on numeric axes
    // calc is a little late to be figuring this out, but during supplyDefaults
    // we don't know the axis type yet
    if(stackAx.type === 'linear' || stackAx.type === 'log') return stackOpts;
}

module.exports = {
    calc: calc,
    calcMarkerSize: calcMarkerSize,
    calcAxisExpansion: calcAxisExpansion,
    setFirstScatter: setFirstScatter,
    getStackOpts: getStackOpts
};
