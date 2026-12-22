'use strict';

var showNoWebGlMsg = require('./show_no_webgl_msg');

// Note that this module should be ONLY required into
// files corresponding to regl trace modules
// so that bundles with non-regl only don't include
// regl and all its bytes.
var createRegl = require('@plotly/regl');
const { canShareContext, countOwnContext, fitSharedCanvas, getSharedContext, hasRoomForContext } = require('./shared_gl');

function createLayerRegl(gd, ownCanvas, d, extensions, reglPrecompiled) {
    const pixelRatio = gd._context.plotGlPixelRatio || global.devicePixelRatio;
    const create = (canvas) => createRegl({
        canvas,
        attributes: {
            antialias: !d.pick,
            preserveDrawingBuffer: true
        },
        pixelRatio,
        extensions: extensions || [],
        cachedCode: reglPrecompiled || {}
    });
    let canvas = ownCanvas;

    try {
        if(hasRoomForContext() || !canShareContext(gd._fullData)) {
            d.regl = create(canvas);
            countOwnContext(canvas);
        } else {
            d.shared = getSharedContext(d.key + pixelRatio, create);
            canvas = d.shared.canvas;
            d.regl = d.shared.regl;
            d.regl.preloadCachedCode(reglPrecompiled || {});
            // the picture of another plot can still be on it
            fitSharedCanvas(d, ownCanvas);
            d.regl.clear({ color: [0, 0, 0, 0], depth: 1 });
        }
    } catch(e) {
        return null;
    }

    canvas.addEventListener('webglcontextlost', (event) => {
        if(gd && gd.emit) {
            gd.emit('plotly_webglcontextlost', {
                event,
                layer: d.key
            });
        }
    }, false);

    return d.regl;
}

function createLayerRegl(gd, canvas, d, extensions, reglPrecompiled) {
    const fullLayout = gd._fullLayout;
    let regl;

    try {
        regl = createRegl({
            canvas,
            attributes: {
                antialias: !d.pick,
                preserveDrawingBuffer: true
            },
            pixelRatio: gd._context.plotGlPixelRatio || global.devicePixelRatio,
            extensions: extensions || [],
            cachedCode: reglPrecompiled || {}
        });
    } catch(e) {
        regl = null;
    }

    if(!regl) return null;

    d.regl = regl;
    canvas.addEventListener('webglcontextlost', (event) => {
        if(gd && gd.emit) {
            gd.emit('plotly_webglcontextlost', {
                event,
                layer: d.key
            });
        }
    }, false);

    return regl;
}

/**
 * Idempotent version of createRegl. Create regl instances
 * in the correct canvases with the correct attributes and
 * options
 *
 * Only parcoords draws to the focus layer on every render. Other regl
 * traces draw selections there, so they create that context on the
 * first selection with `prepareRegl.focus`. Each WebGL context costs
 * time to create, and browsers limit how many a page can hold.
 *
 * @param {DOM node or object} gd : graph div object
 * @param {array} extensions : list of extension to pass to createRegl
 *
 * @return {boolean} true if all createRegl calls succeeded, false otherwise
 */
function prepareRegl(gd, extensions, reglPrecompiled) {
    var fullLayout = gd._fullLayout;
    var hasParcoords = fullLayout._has('parcoords');
    var success = true;

    fullLayout._glcanvas.each(function(d) {
        if(d.regl) {
            d.regl.preloadCachedCode(reglPrecompiled);
            return;
        }
        // only parcoords needs pick layer
        if(d.pick && !hasParcoords) return;

        if(d.key === 'focusLayer' && !hasParcoords) {
            d.reglArgs = { extensions, reglPrecompiled };
            return;
        }

        if(!createLayerRegl(gd, this, d, extensions, reglPrecompiled)) success = false;
    });

    if(!success) {
        showNoWebGlMsg({container: fullLayout._glcontainer.node()});
    }
    return success;
}

/**
 * Return the focus layer regl instance, and create it on first use.
 *
 * @param {DOM node or object} gd : graph div object
 *
 * @return {object|null} the regl instance, or null if WebGL failed
 */
prepareRegl.focus = (gd) => {
    const canvas = gd._fullLayout._glcanvas.filter((d) => d.key === 'focusLayer').node();
    const d = canvas.__data__;
    if(d.regl) return d.regl;

    const { extensions, reglPrecompiled } = d.reglArgs || {};
    return createLayerRegl(gd, canvas, d, extensions, reglPrecompiled);
};

module.exports = prepareRegl;
