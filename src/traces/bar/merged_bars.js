'use strict';

var d3 = require('@plotly/d3');

var Lib = require('../../lib');
var Color = require('../../components/color');
var Drawing = require('../../components/drawing');

// A bar trace with this many bars or more, all with one style and no text, draws them as one SVG path.
// Below it, each bar keeps its own <g class="point">, so small plots keep the same DOM.
var MIN_BARS = 2000;

/**
 * Whether the bars of a trace can be drawn as one path with the same pixels.
 * One path paints all fills first and all outlines after, and an overlap once,
 * so bars with an outline or with transparency keep their own nodes.
 *
 * @param {object} trace: full trace
 * @param {number} n: number of bars
 * @param {boolean} hasTransition: bars that transition need their own nodes
 * @return {boolean}
 */
function canMerge(trace, n, hasTransition) {
    if(n < MIN_BARS || hasTransition) return false;
    if(trace.type !== 'bar' && trace.type !== 'histogram') return false;
    var marker = trace.marker || {};
    var mline = marker.line || {};
    var isArr = Lib.isArrayOrTypedArray;
    return !trace.text && !trace.texttemplate && !trace.selectedpoints && trace.cliponaxis !== false &&
        !isArr(marker.color) && !isArr(marker.opacity) && !isArr(mline.color) && !isArr(mline.width) &&
        !(marker.pattern && (marker.pattern.shape || marker.pattern.path)) &&
        (marker.opacity === undefined || marker.opacity === 1) &&
        Color.opacity(marker.color) === 1 && !mline.width;
}

/**
 * Draw the bars as one path, or two when a selection splits them into selected and not.
 * The <g class="points"> keeps the bar paths, so a selection can draw again.
 *
 * @param {d3 selection} points: the <g class="points"> of the trace
 * @param {object} info: {cd, paths, clipId} with one path string per bar, or null to remove the merged path
 */
function draw(points, info, trace, gd) {
    var node = points.node();
    node._mergedBars = info;
    var groups = [];
    if(info) {
        var all = [];
        var sel = [];
        var unsel = [];
        for(var i = 0; i < info.paths.length; i++) {
            if(!info.paths[i]) continue;
            all.push(i);
            (info.cd[i].selected ? sel : unsel).push(i);
        }
        groups = trace.selectedpoints ?
            [{key: 'unselected', idx: unsel, selected: 0}, {key: 'selected', idx: sel, selected: 1}] :
            [{key: 'all', idx: all}];
    }

    var join = points.selectAll('path.bars-merged').data(groups, function(g) { return g.key; });
    join.enter().append('path').classed('bars-merged', true);
    join.exit().remove();
    join.order();

    var fns = Drawing.makePointStyleFns(trace);
    join.each(function(g) {
        var path = d3.select(this);
        var d = '';
        for(var i = 0; i < g.idx.length; i++) d += info.paths[g.idx[i]];
        path.style('vector-effect', 'non-scaling-stroke')
            .attr('d', d || 'M0,0Z')
            .call(Drawing.setClipUrl, info.clipId, gd);
        // one bar of the group stands for all of them, as they share one style
        var rep = Lib.extendFlat({}, info.cd[g.idx[0]] || info.cd[0]);
        if(g.selected !== undefined) rep.selected = g.selected;
        Drawing.singlePointStyle(rep, path, trace, fns, gd);
        if(trace.selectedpoints) Drawing.selectedPointStyle(path, trace);
    });
}

module.exports = {
    MIN_BARS: MIN_BARS,
    canMerge: canMerge,
    draw: draw
};
