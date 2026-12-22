'use strict';

const subTypes = require('../scatter/subtypes');
const { styleTextSelection } = require('./edit_style');

/**
 * Set the selected and the unselected points of a trace, and the styles to draw them with.
 * With no points in either, the trace goes back to its base style.
 */
function updateBatches(cd, els, unels) {
    const { trace, t: { _scene: scene, index } } = cd[0];

    if(subTypes.hasMarkers(trace)) {
        const { scatter2d } = scene;

        if(!els.length && !unels.length) {
            // reset to base styles when clearing
            const baseOpts = new Array(scene.count);
            baseOpts[index] = scene.markerOptions[index];
            scatter2d.update(...baseOpts);
        } else if(!scene.selectBatch[index].length && !scene.unselectBatch[index].length) {
            // set unselected styles on 'context' canvas (if not done already)
            const unselOpts = new Array(scene.count);
            unselOpts[index] = scene.markerUnselectedOptions[index];
            scatter2d.update(...unselOpts);
            scene.markerStylesChanged = true;
        }
    }

    scene.selectBatch[index] = els;
    scene.unselectBatch[index] = unels;

    if(subTypes.hasText(trace)) styleTextSelection(cd);
}

/** The points of a trace with `len` points that are not in `selectedpoints`. */
function getUnselected(selectedpoints, len) {
    const isSelected = new Uint8Array(len);
    for(let i = 0; i < selectedpoints.length; i++) isSelected[selectedpoints[i]] = 1;

    const unselected = [];
    for(let i = 0; i < len; i++) {
        if(!isSelected[i]) unselected.push(i);
    }
    return unselected;
}

/**
 * Show a new `selectedpoints` without a new calc and plot.
 *
 * @return {boolean} false if the scene is not set up to show a selection yet: that takes a full plot
 */
function updateSelection(gd, cd) {
    const { trace, t: stash } = cd[0];
    const scene = stash._scene;
    if(!scene || !scene.select2d || !stash.xpx) return false;

    const { selectedpoints } = trace;
    if(selectedpoints) updateBatches(cd, selectedpoints, getUnselected(selectedpoints, trace._length));
    else updateBatches(cd, [], []);
    return true;
}

module.exports = { getUnselected, updateBatches, updateSelection };
