'use strict';

// Lean core: plot API, the scatter trace, hover and legend.
// Other components (modebar, shapes, selections, annotations, ...) are opt-in with register().
// toImage, downloadImage, validate, makeTemplate, PlotSchema and Snapshot are left out.

exports.version = require('./version').version;

require('../build/plotcss');

var Registry = require('./registry');
var register = (exports.register = Registry.register);

var plotApi = require('./plot_api/plot_api');
for (const name of Object.keys(plotApi)) {
    if (name.charAt(0) !== '_') exports[name] = plotApi[name];
    register({ moduleType: 'apiMethod', name, fn: plotApi[name] });
}

register(require('./traces/scatter'));

register([require('./components/colorscale'), require('./components/legend'), require('./components/fx')]);

register([require('./locale-en'), require('./locale-en-us')]);

var Plots = require('./plots/plots');
exports.Plots = { resize: Plots.resize };
