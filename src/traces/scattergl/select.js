'use strict';

var subTypes = require('../scatter/subtypes');
var BADNUM = require('../../constants/numerical').BADNUM;
const { updateBatches } = require('./update_selection');

module.exports = function select(searchInfo, selectionTester) {
    var cd = searchInfo.cd;
    var xa = searchInfo.xaxis;
    var ya = searchInfo.yaxis;
    var selection = [];
    var trace = cd[0].trace;
    var stash = cd[0].t;
    var len = trace._length;
    var x = stash.x;
    var y = stash.y;
    var scene = stash._scene;

    if(!scene) return selection;

    var hasText = subTypes.hasText(trace);
    var hasMarkers = subTypes.hasMarkers(trace);
    var hasOnlyLines = !hasMarkers && !hasText;

    if(trace.visible !== true || hasOnlyLines) return selection;

    var els = [];
    var unels = [];

    // degenerate polygon does not enable selection
    // filter out points by visible scatter ones
    if(selectionTester !== false && !selectionTester.degenerate) {
        var xpx = stash.xpx;
        var ypx = stash.ypx;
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
            else inside = selectionTester.contains([px, py], false, i, searchInfo);

            if(inside) {
                els.push(i);
                selection.push({
                    pointNumber: i,
                    x: xa.c2d(x[i]),
                    y: ya.c2d(y[i])
                });
            } else {
                unels.push(i);
            }
        }
    }

    updateBatches(cd, els, unels);

    return selection;
};
