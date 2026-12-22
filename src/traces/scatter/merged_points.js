'use strict';

var d3 = require('@plotly/d3');

var Lib = require('../../lib');
var Color = require('../../components/color');
var Drawing = require('../../components/drawing');

// A trace with this many markers or more, all with one style, draws them as one SVG path.
// Below it, each marker keeps its own <path class="point">, so small plots keep the same DOM.
var MIN_POINTS = 2000;

/**
 * Whether the markers of a trace can be drawn as one path with the same pixels.
 * One path paints all the fills first and all the outlines after, and draws an overlap once,
 * so markers with an outline or with transparency must keep their own nodes.
 *
 * @param {object} trace: full trace
 * @param {number} n: number of markers to draw
 * @param {boolean} hasTransition: points that transition need their own nodes
 * @return {boolean}
 */
function canMerge(trace, n, hasTransition) {
    if(n < MIN_POINTS || hasTransition) return false;
    var marker = trace.marker || {};
    var mline = marker.line || {};
    var isArr = Lib.isArrayOrTypedArray;
    return !marker.maxdisplayed && trace.cliponaxis !== false && !trace.customdata &&
        !isArr(marker.color) && !isArr(marker.size) && !isArr(marker.symbol) &&
        !isArr(marker.opacity) && !isArr(marker.angle) && !isArr(marker.standoff) &&
        !isArr(mline.color) && !isArr(mline.width) && !isArr(mline.dash) &&
        (!marker.gradient || marker.gradient.type === 'none') &&
        !(marker.pattern && (marker.pattern.shape || marker.pattern.path)) &&
        (marker.opacity === undefined || marker.opacity === 1) &&
        Color.opacity(marker.color) === 1 && !mline.width;
}

/**
 * The pixel positions of the markers to draw, without the ones that have no position.
 *
 * @param {array} pts: calcdata points
 * @return {object} {pts, xs, ys}
 */
function positions(pts, xa, ya) {
    var keep = [];
    var xs = [];
    var ys = [];
    for(var i = 0; i < pts.length; i++) {
        var x = xa.c2p(pts[i].x);
        var y = ya.c2p(pts[i].y);
        if(isFinite(x) && isFinite(y)) {
            keep.push(pts[i]);
            xs.push(x);
            ys.push(y);
        }
    }
    return {pts: keep, xs: xs, ys: ys};
}

// Split a marker path into strings and coordinates [value, isY], so it can be placed at each point.
var PATH_TOKEN = /([MLHVACQSTZmlhvacqstz])|(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/g;
var PATH_COORDS = {
    M: [0, 1], L: [0, 1], T: [0, 1], H: [0], V: [1],
    A: [-1, -1, -1, -1, -1, 0, 1], C: [0, 1, 0, 1, 0, 1], S: [0, 1, 0, 1], Q: [0, 1, 0, 1]
};
var templates = new Map();

function pathTemplate(path) {
    var out = templates.get(path);
    if(out) return out;
    out = [];
    var cmd = '';
    var k = 0;
    var m;
    PATH_TOKEN.lastIndex = 0;
    while((m = PATH_TOKEN.exec(path))) {
        if(m[1]) {
            cmd = m[1];
            k = 0;
            out.push(cmd);
            continue;
        }
        var coords = PATH_COORDS[cmd];
        var axis = coords ? coords[k % coords.length] : -1;
        out.push(k ? ',' : '');
        out.push(axis === -1 ? m[2] : [Number(m[2]), axis]);
        k++;
    }
    if(templates.size > 100) templates.clear();
    templates.set(path, out);
    return out;
}

// One marker path per point, the marker offsets scaled by sx, sy as setPointGroupScale does.
function buildPath(tmpl, xs, ys, idx, sx, sy) {
    var out = '';
    for(var n = 0; n < idx.length; n++) {
        var i = idx[n];
        var x = xs[i];
        var y = ys[i];
        for(var j = 0; j < tmpl.length; j++) {
            var t = tmpl[j];
            if(typeof t === 'string') out += t;
            else if(t[1]) out += Math.round((y + t[0] * sy) * 100) / 100;
            else out += Math.round((x + t[0] * sx) * 100) / 100;
        }
    }
    return out;
}

/**
 * Draw the markers as one path, or two when a selection splits them into selected and not.
 * The <g class="points"> keeps the positions, so a restyle or a selection can draw again.
 *
 * @param {d3 selection} points: the <g class="points"> of the trace
 * @param {object} info: {pts, xs, ys}, or null to remove the merged paths
 */
function draw(points, info, trace, gd) {
    var node = points.node();
    node._merged = info;
    var groups = [];
    if(info) {
        if(trace.selectedpoints) {
            var sel = [];
            var unsel = [];
            for(var i = 0; i < info.pts.length; i++) (info.pts[i].selected ? sel : unsel).push(i);
            groups = [{key: 'unselected', idx: unsel, selected: 0}, {key: 'selected', idx: sel, selected: 1}];
        } else {
            var all = new Array(info.pts.length);
            for(var j = 0; j < all.length; j++) all[j] = j;
            groups = [{key: 'all', idx: all}];
        }
    }

    var join = points.selectAll('path.points-merged').data(groups, function(g) { return g.key; });
    join.enter().append('path').classed('points-merged', true);
    join.exit().remove();
    join.order();

    var fns = Drawing.makePointStyleFns(trace);
    join.each(function(g) {
        var el = this;
        var path = d3.select(el);
        // one point of the group stands for all of them, as they share one style
        var rep = Lib.extendFlat({}, info.pts[g.idx[0]] || info.pts[0] || {});
        if(g.selected !== undefined) rep.selected = g.selected;
        Drawing.singlePointStyle(rep, path, trace, fns, gd);
        if(trace.selectedpoints) Drawing.selectedPointStyle(path, trace);
        // hover reads the marker size and openness from each calcdata point
        for(var i = 0; i < g.idx.length; i++) {
            var pt = info.pts[g.idx[i]];
            pt.mrc = rep.mrc;
            pt.om = rep.om;
        }
        var tmpl = pathTemplate(path.attr('d'));
        el._mergedRescale = function(sx, sy) {
            el.setAttribute('d', buildPath(tmpl, info.xs, info.ys, g.idx, sx, sy));
        };
        el._mergedRescale(1, 1);
    });
}

module.exports = {
    MIN_POINTS: MIN_POINTS,
    canMerge: canMerge,
    positions: positions,
    draw: draw
};
