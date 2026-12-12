'use strict';

module.exports = function destroyGraphDiv() {
    // remove both plain graphs and shadow DOM graph containers
    ['graph', 'shadowcontainer'].forEach(function(id) {
        var el = document.getElementById(id);
        if(el) {
            // release a drag that a failed spec left active, so it cannot affect the next spec
            if(el._activeDragElement) el._activeDragElement._cancelDrag();
            document.body.removeChild(el);
        }
    });
};
