'use strict';

var Lib = require('../../lib');

function calcSelection(cd, trace) {
    if(Lib.isArrayOrTypedArray(trace.selectedpoints)) {
        Lib.tagSelected(cd, trace);
    }
}

/**
 * Show a new `selectedpoints` without a new calc and plot.
 *
 * @param {function} stylePoints: styles all points of a trace, selected or not
 * @return {boolean} false if the trace is not drawn yet: that takes a full plot
 */
function updateSelection(gd, cd, stylePoints) {
    const { trace, node3, nodeRangePlot3 } = cd[0];
    if(!node3) return false;

    for(const di of cd) di.selected = 0;
    calcSelection(cd, trace);

    stylePoints(node3, trace, gd);
    if(nodeRangePlot3) stylePoints(nodeRangePlot3, trace, gd);
    return true;
}

module.exports = calcSelection;
module.exports.updateSelection = updateSelection;
