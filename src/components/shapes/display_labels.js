'use strict';

var Lib = require('../../lib');
var Axes = require('../../plots/cartesian/axes');
var svgTextUtils = require('../../lib/svg_text_utils');

var Drawing = require('../drawing');

var readPaths = require('./draw_newshape/helpers').readPaths;
var helpers = require('./helpers');
const { extendLine, fitEndLabel } = require('./extend_line');
var getPathString = helpers.getPathString;
var shapeLabelTexttemplateVars = require('./label_texttemplate');

var FROM_TL = require('../../constants/alignment').FROM_TL;

module.exports = function drawLabel(gd, index, options, shapeGroup) {
    // Remove existing label
    shapeGroup.selectAll('.shape-label').remove();

    // If no label text or texttemplate, return
    if (!(options.label.text || options.label.texttemplate)) return;

    // Text template overrides text
    var text;
    if (options.label.texttemplate) {
        var templateValues = {};
        if (options.type !== 'path') {
            var _xa = Axes.getFromId(gd, options.xref);
            var _ya = Axes.getFromId(gd, options.yref);
            const isMultiAxisX = Array.isArray(options.xref);
            const isMultiAxisY = Array.isArray(options.yref);

            for (var key in shapeLabelTexttemplateVars) {
                // For multi-axis shapes, skip variables that require single-axis calculations
                // and let texttemplatefallback handle those cases.
                var isFunction = typeof shapeLabelTexttemplateVars[key] === 'function';
                var isValidForX = !isMultiAxisX || shapeLabelTexttemplateVars.simpleXVariables.includes(key);
                var isValidForY = !isMultiAxisY || shapeLabelTexttemplateVars.simpleYVariables.includes(key);

                if (isFunction && isValidForX && isValidForY) {
                    var val = shapeLabelTexttemplateVars[key](options, _xa, _ya);
                    if (val !== undefined) templateValues[key] = val;
                }
            }
        }
        text = Lib.texttemplateStringForShapes({
            data: [templateValues],
            fallback: options.label.texttemplatefallback,
            locale: gd._fullLayout._d3locale,
            template: options.label.texttemplate
        });
    } else {
        text = options.label.text;
    }

    var labelGroupAttrs = {
        'data-index': index
    };
    var font = options.label.font;

    var labelTextAttrs = {
        'data-notex': 1
    };

    var labelGroup = shapeGroup.append('g').attr(labelGroupAttrs).classed('shape-label', true);
    var labelText = labelGroup.append('text').attr(labelTextAttrs).classed('shape-label-text', true).text(text);

    // Get x and y bounds of shape
    var shapex0, shapex1, shapey0, shapey1;
    if (options.path) {
        // If shape is defined as a path, get the
        // min and max bounds across all polygons in path
        var d = getPathString(gd, options);
        var polygons = readPaths(d, gd);
        shapex0 = Infinity;
        shapey0 = Infinity;
        shapex1 = -Infinity;
        shapey1 = -Infinity;
        for (var i = 0; i < polygons.length; i++) {
            for (var j = 0; j < polygons[i].length; j++) {
                var p = polygons[i][j];
                for (var k = 1; k < p.length; k += 2) {
                    var _x = p[k];
                    var _y = p[k + 1];

                    shapex0 = Math.min(shapex0, _x);
                    shapex1 = Math.max(shapex1, _x);
                    shapey0 = Math.min(shapey0, _y);
                    shapey1 = Math.max(shapey1, _y);
                }
            }
        }
    } else {
        // Otherwise, we use the x and y bounds defined in the shape options
        // and convert them to pixel coordinates
        // Setup conversion functions, handling array refs for multi-axis shapes
        const isArrayXref = Array.isArray(options.xref);
        const isArrayYref = Array.isArray(options.yref);
        const xa0 = Axes.getFromId(gd, isArrayXref ? options.xref[0] : options.xref);
        const xa1 = Axes.getFromId(gd, isArrayXref ? options.xref[1] : options.xref);
        const ya0 = Axes.getFromId(gd, isArrayYref ? options.yref[0] : options.yref);
        const ya1 = Axes.getFromId(gd, isArrayYref ? options.yref[1] : options.yref);
        const xRefType0 = Axes.getRefType(isArrayXref ? options.xref[0] : options.xref);
        const xRefType1 = Axes.getRefType(isArrayXref ? options.xref[1] : options.xref);
        const yRefType0 = Axes.getRefType(isArrayYref ? options.yref[0] : options.yref);
        const yRefType1 = Axes.getRefType(isArrayYref ? options.yref[1] : options.yref);
        const x2p = (v, shift, xa, xRefType) => helpers.getDataToPixel(gd, xa, shift, false, xRefType)(v);
        const y2p = (v, shift, ya, yRefType) => helpers.getDataToPixel(gd, ya, shift, true, yRefType)(v);
        // When using pixel offset mode it's necessary to add the anchor position for the
        // correct final value
        if (options.xsizemode === 'pixel') {
            const xAnchorPos = x2p(options.xanchor, undefined, xa0, xRefType0);
            // Use xa0 for both shifts because in pixel mode x0/x1 are offsets from the
            // anchor, which is always on xa0 (pixel mode with array xref is unsupported)
            const xShift0 = helpers.getPixelShift(xa0, options.x0shift);
            const xShift1 = helpers.getPixelShift(xa0, options.x1shift);
            shapex0 = xAnchorPos + options.x0 + xShift0;
            shapex1 = xAnchorPos + options.x1 + xShift1;
        } else {
            shapex0 = x2p(options.x0, options.x0shift, xa0, xRefType0);
            shapex1 = x2p(options.x1, options.x1shift, xa1, xRefType1);
        }
        if (options.ysizemode === 'pixel') {
            const yAnchorPos = y2p(options.yanchor, undefined, ya0, yRefType0);
            // Both shifts use ya0 for the same reason as above
            const yShift0 = helpers.getPixelShift(ya0, options.y0shift);
            const yShift1 = helpers.getPixelShift(ya0, options.y1shift);
            shapey0 = yAnchorPos - options.y0 + yShift0;
            shapey1 = yAnchorPos - options.y1 + yShift1;
        } else {
            shapey0 = y2p(options.y0, options.y0shift, ya0, yRefType0);
            shapey1 = y2p(options.y1, options.y1shift, ya1, yRefType1);
        }
        // Labels follow the visible line, so a pan does not move a label off screen while its line is still visible
        [shapex0, shapey0, shapex1, shapey1] = extendLine({
            points: [shapex0, shapey0, shapex1, shapey1],
            xa: xa0,
            ya: ya0,
            gs: gd._fullLayout._size,
            ends: options.extension?.ends,
            clip: true
        });
    }

    // Handle `auto` angle
    var textangle = options.label.textangle;
    if (textangle === 'auto') {
        if (options.type === 'line') {
            // Auto angle for line is same angle as line
            textangle = calcTextAngle(shapex0, shapey0, shapex1, shapey1);
        } else {
            // Auto angle for all other shapes is 0
            textangle = 0;
        }
    }

    // Do an initial render so we can get the text bounding box height
    labelText.call(function (s) {
        s.call(Drawing.font, font).attr({});
        svgTextUtils.convertToTspans(s, gd);
        return s;
    });
    var textBB = Drawing.bBox(labelText.node());

    // On an extended line, an end label with the default anchors can cross the edge of the plot area
    const label = options.label;
    let yanchor = label.yanchor;
    let fit = { dx: 0, dy: 0 };
    if (
        label._yanchorDflt &&
        label.textangle === 'auto' &&
        label.xanchor === 'auto' &&
        options.extension?.ends &&
        options.extension.ends !== 'none' &&
        label.textposition !== 'middle'
    ) {
        const start = [shapex0, shapey0];
        const end = [shapex1, shapey1];
        const isStart = label.textposition === 'start';
        fit = fitEndLabel({
            end: isStart ? start : end,
            other: isStart ? end : start,
            textAngle: textangle,
            reach: textBB.height + label.padding,
            xa: Axes.getFromId(gd, options.xref),
            ya: Axes.getFromId(gd, options.yref),
            gs: gd._fullLayout._size
        });
        if (fit.flip) yanchor = 'top';
    }

    // Calculate correct (x,y) for text
    // We also determine true xanchor since xanchor depends on position when set to 'auto'
    const textPos = calcTextPosition(shapex0, shapey0, shapex1, shapey1, options, textangle, textBB, yanchor);
    const textx = textPos.textx + fit.dx;
    const texty = textPos.texty + fit.dy;
    var xanchor = textPos.xanchor;

    // Update (x,y) position, xanchor, and angle
    labelText
        .attr({
            'text-anchor': {
                left: 'start',
                center: 'middle',
                right: 'end'
            }[xanchor],
            y: texty,
            x: textx,
            transform: 'rotate(' + textangle + ',' + textx + ',' + texty + ')'
        })
        .call(svgTextUtils.positionText, textx, texty);
};

function calcTextAngle(shapex0, shapey0, shapex1, shapey1) {
    var dy, dx;
    dx = Math.abs(shapex1 - shapex0);
    if (shapex1 >= shapex0) {
        dy = shapey0 - shapey1;
    } else {
        dy = shapey1 - shapey0;
    }
    return (-180 / Math.PI) * Math.atan2(dy, dx);
}

const calcTextPosition = (shapex0, shapey0, shapex1, shapey1, shapeOptions, actualTextAngle, textBB, yanchor) => {
    var textPosition = shapeOptions.label.textposition;
    var textAngle = shapeOptions.label.textangle;
    var textPadding = shapeOptions.label.padding;
    var shapeType = shapeOptions.type;
    var textAngleRad = (Math.PI / 180) * actualTextAngle;
    var sinA = Math.sin(textAngleRad);
    var cosA = Math.cos(textAngleRad);
    var xanchor = shapeOptions.label.xanchor;

    var textx, texty, paddingX, paddingY;

    // Text position functions differently for lines vs. other shapes
    if (shapeType === 'line') {
        // Set base position for start vs. center vs. end of line (default is 'center')
        if (textPosition === 'start') {
            textx = shapex0;
            texty = shapey0;
        } else if (textPosition === 'end') {
            textx = shapex1;
            texty = shapey1;
        } else {
            // Default: center
            textx = (shapex0 + shapex1) / 2;
            texty = (shapey0 + shapey1) / 2;
        }

        // Set xanchor if xanchor is 'auto'
        if (xanchor === 'auto') {
            if (textPosition === 'start') {
                if (textAngle === 'auto') {
                    if (shapex1 > shapex0) xanchor = 'left';
                    else if (shapex1 < shapex0) xanchor = 'right';
                    else xanchor = 'center';
                } else {
                    if (shapex1 > shapex0) xanchor = 'right';
                    else if (shapex1 < shapex0) xanchor = 'left';
                    else xanchor = 'center';
                }
            } else if (textPosition === 'end') {
                if (textAngle === 'auto') {
                    if (shapex1 > shapex0) xanchor = 'right';
                    else if (shapex1 < shapex0) xanchor = 'left';
                    else xanchor = 'center';
                } else {
                    if (shapex1 > shapex0) xanchor = 'left';
                    else if (shapex1 < shapex0) xanchor = 'right';
                    else xanchor = 'center';
                }
            } else {
                xanchor = 'center';
            }
        }

        // Special case for padding when angle is 'auto' for lines
        // Padding should be treated as an orthogonal offset in this case
        // Otherwise, padding is just a simple x and y offset
        var paddingConstantsX = { left: 1, center: 0, right: -1 };
        var paddingConstantsY = { bottom: -1, middle: 0, top: 1 };
        if (textAngle === 'auto') {
            // Set direction to apply padding (based on `yanchor` only)
            var paddingDirection = paddingConstantsY[yanchor];
            paddingX = -textPadding * sinA * paddingDirection;
            paddingY = textPadding * cosA * paddingDirection;
        } else {
            // Set direction to apply padding (based on `xanchor` and `yanchor`)
            var paddingDirectionX = paddingConstantsX[xanchor];
            var paddingDirectionY = paddingConstantsY[yanchor];
            paddingX = textPadding * paddingDirectionX;
            paddingY = textPadding * paddingDirectionY;
        }
        textx = textx + paddingX;
        texty = texty + paddingY;
    } else {
        // Text position for shapes that are not lines
        // calc horizontal position
        // Horizontal needs a little extra padding to look balanced
        paddingX = textPadding + 3;
        if (textPosition.indexOf('right') !== -1) {
            textx = Math.max(shapex0, shapex1) - paddingX;
            if (xanchor === 'auto') xanchor = 'right';
        } else if (textPosition.indexOf('left') !== -1) {
            textx = Math.min(shapex0, shapex1) + paddingX;
            if (xanchor === 'auto') xanchor = 'left';
        } else {
            // Default: center
            textx = (shapex0 + shapex1) / 2;
            if (xanchor === 'auto') xanchor = 'center';
        }

        // calc vertical position
        if (textPosition.indexOf('top') !== -1) {
            texty = Math.min(shapey0, shapey1);
        } else if (textPosition.indexOf('bottom') !== -1) {
            texty = Math.max(shapey0, shapey1);
        } else {
            texty = (shapey0 + shapey1) / 2;
        }
        // Apply padding
        paddingY = textPadding;
        if (yanchor === 'bottom') {
            texty = texty - paddingY;
        } else if (yanchor === 'top') {
            texty = texty + paddingY;
        }
    }

    // Shift vertical (& horizontal) position according to `yanchor`
    var shiftFraction = FROM_TL[yanchor];
    // Adjust so that text is anchored at top of first line rather than at baseline of first line
    var baselineAdjust = shapeOptions.label.font.size;
    var textHeight = textBB.height;
    var xshift = (textHeight * shiftFraction - baselineAdjust) * sinA;
    var yshift = -(textHeight * shiftFraction - baselineAdjust) * cosA;

    return { textx: textx + xshift, texty: texty + yshift, xanchor: xanchor };
};
