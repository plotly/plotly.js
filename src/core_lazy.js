'use strict';

// The core without the components that lib/index-lazy.js loads when a figure first uses them.
module.exports = require('./create_core')([
    require('./components/grid'),
    require('./components/colorscale'),
    require('./components/legend'),
    require('./components/fx'),
    require('./components/modebar')
]);
