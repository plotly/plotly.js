'use strict';

const Registry = require('./registry');
const plotApi = require('./plot_api');
const Fx = require('./components/fx');
const Plots = require('./plots/plots');

/**
 * Make the Plotly object, with the scatter trace, the en and en-US locales and the given components.
 *
 * Legend needs to come after shapes: its defaults depend on shapes. Fx needs to come after legend:
 * the defaults of the unified hover depend on legends.
 */
module.exports = function createCore(components) {
    const { register } = Registry;
    const Plotly = { version: require('./version').version, register };

    // inject plot css
    require('../build/plotcss');

    // expose plot api methods
    for (const name of Object.keys(plotApi)) {
        // _ -> private API methods, but still registered for internal use
        if (name.charAt(0) !== '_') Plotly[name] = plotApi[name];
        register({ moduleType: 'apiMethod', name, fn: plotApi[name] });
    }

    // scatter is the only trace included by default
    register(require('./traces/scatter'));

    register(components);

    // locales en and en-US are required for default behavior
    register([require('./locale-en'), require('./locale-en-us')]);

    // locales that are present in the window should be loaded
    if (window.PlotlyLocales && Array.isArray(window.PlotlyLocales)) {
        register(window.PlotlyLocales);
        delete window.PlotlyLocales;
    }

    // plot icons
    Plotly.Icons = require('./fonts/ploticon');

    // unofficial 'beta' plot methods, use at your own risk
    Plotly.Plots = {
        resize: Plots.resize,
        graphJson: Plots.graphJson,
        sendDataToCloud: Plots.sendDataToCloud
    };
    Plotly.Fx = {
        hover: Fx.hover,
        unhover: Fx.unhover,
        loneHover: Fx.loneHover,
        loneUnhover: Fx.loneUnhover
    };
    Plotly.Snapshot = require('./snapshot');
    Plotly.PlotSchema = require('./plot_api/plot_schema');

    return Plotly;
};
