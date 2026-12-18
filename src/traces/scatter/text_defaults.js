'use strict';

const Lib = require('../../lib');
const { hasAutoTextPosition } = require('./subtypes');

// px that the default font of *auto* labels is smaller than the layout font, so that more labels fit
const AUTO_FONT_SHRINK = 2;

/*
 * opts: object of flags to control features not all text users support
 *   noSelect: caller does not support selected/unselected attribute containers
 *   noAutoPosition: caller has no *auto* textposition, so no textrank
 */
module.exports = (traceIn, traceOut, layout, coerce, opts = {}) => {
    coerce('textposition');
    const font = opts.font || layout.font;
    let fontOpts = opts;
    if (hasAutoTextPosition(traceOut) && !opts.noAutoPosition) {
        coerce('textrank');
        if (font?.size > 0) {
            const size = Math.max(1, font.size - AUTO_FONT_SHRINK);
            fontOpts = { ...opts, overrideDflt: { ...opts.overrideDflt, size } };
        }
    }
    Lib.coerceFont(coerce, 'textfont', font, fontOpts);

    if (!opts.noSelect) {
        coerce('selected.textfont.color');
        coerce('unselected.textfont.color');
    }
};
