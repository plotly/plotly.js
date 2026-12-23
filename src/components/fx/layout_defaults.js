'use strict';

var Lib = require('../../lib');
const handleArrayContainerDefaults = require('../../plots/array_container_defaults');
var layoutAttributes = require('./layout_attributes');
var handleHoverModeDefaults = require('./hovermode_defaults');
var handleHoverLabelDefaults = require('./hoverlabel_defaults');

function handleRowDefaults(rowIn, rowOut) {
    const coerce = (attr) => Lib.coerce(rowIn, rowOut, layoutAttributes.hoverlabel.card.rows, attr);
    if(coerce('visible')) {
        coerce('label');
        coerce('value');
    }
}

module.exports = function supplyLayoutDefaults(layoutIn, layoutOut) {
    function coerce(attr, dflt) {
        return Lib.coerce(layoutIn, layoutOut, layoutAttributes, attr, dflt);
    }

    var hoverMode = handleHoverModeDefaults(layoutIn, layoutOut);
    if(hoverMode) {
        coerce('hoverdistance');
        coerce('spikedistance');
        if(hoverMode.indexOf('unified') !== -1) {
            coerce('hoversort');
        }
    }

    var dragMode = coerce('dragmode');
    if(dragMode === 'select') coerce('selectdirection');

    // if only map or geo subplots is present on graph,
    // reset 'zoom' dragmode to 'pan' until 'zoom' is implemented,
    // so that the correct modebar button is active
    var hasMap = layoutOut._has('map');
    var hasGeo = layoutOut._has('geo');
    var len = layoutOut._basePlotModules.length;

    if(layoutOut.dragmode === 'zoom' && (
        ((hasMap || hasGeo) && len === 1) ||
        (hasMap && hasGeo && len === 2)
    )) {
        layoutOut.dragmode = 'pan';
    }

    handleHoverLabelDefaults(layoutIn, layoutOut, coerce);
    const renderer = coerce('hoverlabel.renderer');
    if(renderer === 'html') {
        coerce('hoverlabel.card.title.text');
        coerce('hoverlabel.card.subtitle.text');
        coerce('hoverlabel.card.footer.text');
        handleArrayContainerDefaults(layoutIn.hoverlabel.card || {}, layoutOut.hoverlabel.card, {
            name: 'rows',
            handleItemDefaults: handleRowDefaults
        });
    }

    Lib.coerceFont(coerce, 'hoverlabel.grouptitlefont', layoutOut.hoverlabel.font);
};
