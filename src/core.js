'use strict';

require('./interaction').setParts(require('./interaction_parts'));

module.exports = require('./create_core')([
    require('./components/annotations'),
    require('./components/annotations3d'),
    require('./components/selections'),
    require('./components/shapes'),
    require('./components/images'),
    require('./components/updatemenus'),
    require('./components/sliders'),
    require('./components/rangeslider'),
    require('./components/rangeselector'),
    require('./components/grid'),
    require('./components/errorbars'),
    require('./components/colorscale'),
    require('./components/colorbar'),
    require('./components/legend'), // legend needs to come after shape | legend defaults depends on shapes
    require('./components/fx'), // fx needs to come after legend | unified hover defaults depends on legends
    require('./components/modebar')
]);
