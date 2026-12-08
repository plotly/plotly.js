'use strict';

var Lib = require('../../lib');
var subTypes = require('../scatter/subtypes');
var helpers = require('./helpers');
var BADNUM = require('../../constants/numerical').BADNUM;

module.exports = function select(searchInfo, selectionTester) {
    var cd = searchInfo.cd;
    var trace = cd[0].trace;
    var stash = cd[0].t;
    var scene = searchInfo.scene;
    var cdata = scene.matrixOptions.cdata;
    var xa = searchInfo.xaxis;
    var ya = searchInfo.yaxis;
    var selection = [];

    if(!scene) return selection;

    var hasOnlyLines = (!subTypes.hasMarkers(trace) && !subTypes.hasText(trace));
    if(trace.visible !== true || hasOnlyLines) return selection;

    var xi = helpers.getDimIndex(trace, xa);
    var yi = helpers.getDimIndex(trace, ya);
    if(xi === false || yi === false) return selection;

    var xpx = stash.xpx[xi];
    var ypx = stash.ypx[yi];
    var x = cdata[xi];
    var y = cdata[yi];
    var els = (searchInfo.scene.selectBatch || []).slice();
    var unels = [];
    var len = x.length;
    // marks the points in els, so each test is one lookup instead of a search of els
    var inEls = new Uint8Array(len);
    for(var k = 0; k < els.length; k++) inEls[els[k]] = 1;

    // degenerate polygon does not enable selection
    // filter out points by visible scatter ones
    if(selectionTester !== false && !selectionTester.degenerate) {
        // A single polygon (a box or a lasso) has its points in pts.
        // Its contains() starts with this bounding box test, so do it here first.
        // In a box that test is all of contains().
        var isPolygon = selectionTester.pts && selectionTester.pts.length > 0;
        var isRect = isPolygon && selectionTester.isRect;
        var xmin = selectionTester.xmin;
        var xmax = selectionTester.xmax;
        var ymin = selectionTester.ymin;
        var ymax = selectionTester.ymax;

        for(var i = 0; i < len; i++) {
            var px = xpx[i];
            var py = ypx[i];
            var inside;
            if(isPolygon && (px < xmin || px > xmax || py < ymin || py > ymax)) inside = false;
            else if(isRect) inside = px !== BADNUM && py !== BADNUM;
            else inside = selectionTester.contains([px, py], null, i, searchInfo);

            if(inside) {
                selection.push({
                    pointNumber: i,
                    x: x[i],
                    y: y[i]
                });

                if(!inEls[i]) {
                    inEls[i] = 1;
                    els.push(i);
                }
            } else if(!inEls[i]) {
                unels.push(i);
            }
        }
    }

    var matrixOpts = scene.matrixOptions;

    if(!els.length && !unels.length) {
        scene.matrix.update(matrixOpts, null);
    } else if(!scene.selectBatch.length && !scene.unselectBatch.length) {
        scene.matrix.update(
            scene.unselectedOptions,
            Lib.extendFlat({}, matrixOpts, scene.selectedOptions, scene.viewOpts)
        );
    }

    scene.selectBatch = els;
    scene.unselectBatch = unels;

    return selection;
};
