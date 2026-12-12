'use strict';

const Lib = require('../../lib');
const { hasAutoTextPosition } = require('./subtypes');

/*
 * opts: object of flags to control features not all text users support
 *   noSelect: caller does not support selected/unselected attribute containers
 *   noAutoPosition: caller has no *auto* textposition, so no textrank
 */
module.exports = (traceIn, traceOut, layout, coerce, opts = {}) => {
    coerce('textposition');
    if (hasAutoTextPosition(traceOut) && !opts.noAutoPosition) coerce('textrank');
    Lib.coerceFont(coerce, 'textfont', opts.font || layout.font, opts);

    if (!opts.noSelect) {
        coerce('selected.textfont.color');
        coerce('unselected.textfont.color');
    }
};
