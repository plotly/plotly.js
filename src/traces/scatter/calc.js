'use strict';

var isNumeric = require('fast-isnumeric');
var Lib = require('../../lib');

var Axes = require('../../plots/cartesian/axes');
var alignPeriod = require('../../plots/cartesian/align_period');
var BADNUM = require('../../constants/numerical').BADNUM;

var subTypes = require('./subtypes');
var svgTextUtils = require('../../lib/svg_text_utils');
var Drawing = require('../../components/drawing');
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

function calcAxisExpansion(gd, trace, xa, ya, x, y, ppad) {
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
    var endPad = endLabelPadding(gd, trace, xa, x, y, ppad);
    if(endPad) {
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
    if(xId) {
        trace._extremes[xId] = Axes.findExtremes(xa, x, xOptions);
        // the room for an end label replaces the 5% padding on its side of the range
        if(endPad) dropExtraPad(trace._extremes[xId], endPad.ends);
    }
    if(yId) trace._extremes[yId] = Axes.findExtremes(ya, y, yOptions);
}

// average glyph width of the default fonts, as a fraction of the font size,
// to estimate the width of a label before it is drawn
var CHAR_WIDTH = 0.55;

// px between a line end and its end label, plus the padding of the label
var END_LABEL_GAP = 6;

/**
 * The pixel padding that the end labels of a trace need on the x axis.
 *
 * On a trace with lines and `cliponaxis: false`, *auto* text stacks the labels of the first
 * and last points beside the line ends. So that they stay inside the plot area, the last point
 * on the right gets the estimated label width as padding on the right, and the first point on
 * the left gets it on the left. The other points keep the marker padding `ppad`.
 *
 * @returns `{plus, minus, ends}`: arrays of pixel padding to the right and to the left of each point,
 *   and the x values of the points that got room for a label; or undefined
 */
function endLabelPadding(gd, trace, xa, x, y, ppad) {
    if(!subTypes.hasLines(trace) || !subTypes.hasText(trace) || trace.cliponaxis !== false) return;

    var first = -1;
    var last = -1;
    for(var i = 0; i < x.length; i++) {
        if(!isNumeric(x[i]) || !isNumeric(y[i])) continue;
        if(first < 0) first = i;
        last = i;
    }
    if(first < 0 || first === last) return;

    var left = first;
    var right = last;
    if((x[last] < x[first]) !== (xa.isReversed && xa.isReversed())) {
        left = last;
        right = first;
    }

    var isAuto = function(i) {
        var tp = Lib.isArrayOrTypedArray(trace.textposition) ? trace.textposition[i] : trace.textposition;
        return tp === 'auto';
    };
    if(!isAuto(left) && !isAuto(right)) return;

    var base = function(i) {
        return Lib.isArrayOrTypedArray(ppad) ? ppad[i] : (ppad || 0);
    };
    var plus = new Array(x.length);
    var minus = new Array(x.length);
    for(i = 0; i < x.length; i++) plus[i] = minus[i] = base(i);
    // an end without text keeps its usual padding
    var ends = [];
    var rightWidth = isAuto(right) ? labelWidth(gd, trace, right) : 0;
    var leftWidth = isAuto(left) ? labelWidth(gd, trace, left) : 0;
    if(rightWidth) {
        plus[right] += rightWidth + END_LABEL_GAP;
        ends.push(x[right]);
    }
    if(leftWidth) {
        minus[left] += leftWidth + END_LABEL_GAP;
        ends.push(x[left]);
    }
    if(!ends.length) return;
    return {plus: plus, minus: minus, ends: ends};
}

// turn off the 5% padding of the extremes at the given values
function dropExtraPad(extremes, vals) {
    var lists = [extremes.min, extremes.max];
    for(var k = 0; k < lists.length; k++) {
        for(var j = 0; j < lists[k].length; j++) {
            if(vals.indexOf(lists[k][j].val) !== -1) lists[k][j].extrapad = false;
        }
    }
}

/**
 * The width in px of the text of point `i`, measured in the tester like the drawn label.
 * A `texttemplate` is not filled in yet, and MathJax renders later, so those are estimated
 * from their longest line.
 */
function labelWidth(gd, trace, i) {
    var pick = function(v) { return Lib.isArrayOrTypedArray(v) ? v[i] : v; };
    var template = pick(trace.texttemplate);
    var text = template || pick(trace.text);
    if(text === undefined || text === null || text === '') return 0;
    text = String(text);

    var font = trace.textfont || {};
    var size = pick(font.size);
    size = isNumeric(size) ? +size : 12;

    if(!template && Drawing.tester && !svgTextUtils.matchTex(text)) {
        var node = Drawing.tester.append('text')
            .call(Drawing.font, {
                family: pick(font.family),
                size: size,
                weight: pick(font.weight),
                style: pick(font.style),
                variant: pick(font.variant)
            })
            .text(text)
            .call(svgTextUtils.convertToTspans, gd);
        var width = Drawing.bBox(node.node(), true).width;
        node.remove();
        return width;
    }

    var lines = text.split(svgTextUtils.BR_TAG_ALL);
    var chars = 0;
    for(var k = 0; k < lines.length; k++) {
        if(typeof lines[k] !== 'string') continue;
        chars = Math.max(chars, lines[k].replace(/<[^>]*>/g, '').length);
    }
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
