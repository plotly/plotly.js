'use strict';

var showNoWebGlMsg = require('./show_no_webgl_msg');

// Note that this module should be ONLY required into
// files corresponding to regl trace modules
// so that bundles with non-regl only don't include
// regl and all its bytes.
var createRegl = require('@plotly/regl');

// Trace modules register extensions that they can require after another trace creates the shared instance.
const registeredExtensions = new Set();

function registerExtensions(extensions) {
    for(const extension of extensions) {
        registeredExtensions.add(extension.toLowerCase());
    }
}

function hasExtensions(regl, extensions) {
    for(const extension of extensions) {
        if(!regl.hasExtension(extension)) return false;
    }
    return true;
}

/**
 * Idempotent version of createRegl. Create regl instances
 * in the correct canvases with the correct attributes and
 * options
 *
 * @param {DOM node or object} gd : graph div object
 * @param {array} extensions : list of extension to pass to createRegl
 *
 * @return {boolean} true if all createRegl calls succeeded, false otherwise
 */
function prepareRegl(gd, extensions, reglPrecompiled) {
    var fullLayout = gd._fullLayout;
    const requiredExtensions = extensions || [];
    const optionalExtensions = Array.from(registeredExtensions).filter(extension =>
        requiredExtensions.every(requiredExtension => requiredExtension.toLowerCase() !== extension)
    );
    var success = true;

    fullLayout._glcanvas.each(function(d) {
        if(d.regl) {
            d.regl.preloadCachedCode(reglPrecompiled);
            if(!hasExtensions(d.regl, requiredExtensions)) success = false;
            return;
        }
        // only parcoords needs pick layer
        if(d.pick && !fullLayout._has('parcoords')) return;

        try {
            d.regl = createRegl({
                canvas: this,
                attributes: {
                    antialias: !d.pick,
                    preserveDrawingBuffer: true
                },
                pixelRatio: gd._context.plotGlPixelRatio || global.devicePixelRatio,
                extensions: requiredExtensions,
                optionalExtensions: optionalExtensions,
                cachedCode: reglPrecompiled || {}
            });
        } catch(e) {
            success = false;
        }

        if(!d.regl) success = false;

        if(success) {
            this.addEventListener('webglcontextlost', function(event) {
                if(gd && gd.emit) {
                    gd.emit('plotly_webglcontextlost', {
                        event: event,
                        layer: d.key
                    });
                }
            }, false);
        }
    });

    if(!success) {
        showNoWebGlMsg({container: fullLayout._glcontainer.node()});
    }
    return success;
}

module.exports = prepareRegl;
module.exports.registerExtensions = registerExtensions;
