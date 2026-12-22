'use strict';

// The same traces as lib/index.js, but each one loads when a figure first uses it.
// A bundler that splits code at `import()` puts them in files of their own.

var Plotly = require('./core');
var apiMethods = require('../src/registry').apiMethodRegistry;
var withLazyTraces = require('../src/lazy_traces').withLazyTraces;

module.exports = withLazyTraces(Plotly, {
    traces: {
        bar: () => import('./bar'),
        box: () => import('./box'),
        heatmap: () => import('./heatmap'),
        histogram: () => import('./histogram'),
        histogram2d: () => import('./histogram2d'),
        histogram2dcontour: () => import('./histogram2dcontour'),
        contour: () => import('./contour'),
        scatterternary: () => import('./scatterternary'),
        scatterternarygl: () => import('./scatterternarygl'),
        violin: () => import('./violin'),
        funnel: () => import('./funnel'),
        waterfall: () => import('./waterfall'),
        image: () => import('./image'),
        pie: () => import('./pie'),
        sunburst: () => import('./sunburst'),
        treemap: () => import('./treemap'),
        icicle: () => import('./icicle'),
        funnelarea: () => import('./funnelarea'),
        scatter3d: () => import('./scatter3d'),
        surface: () => import('./surface'),
        isosurface: () => import('./isosurface'),
        volume: () => import('./volume'),
        mesh3d: () => import('./mesh3d'),
        cone: () => import('./cone'),
        streamtube: () => import('./streamtube'),
        scattergeo: () => import('./scattergeo'),
        choropleth: () => import('./choropleth'),
        scattergl: () => import('./scattergl'),
        splom: () => import('./splom'),
        parcoords: () => import('./parcoords'),
        parcats: () => import('./parcats'),
        scattermap: () => import('./scattermap'),
        choroplethmap: () => import('./choroplethmap'),
        densitymap: () => import('./densitymap'),
        sankey: () => import('./sankey'),
        indicator: () => import('./indicator'),
        table: () => import('./table'),
        carpet: () => import('./carpet'),
        scattercarpet: () => import('./scattercarpet'),
        contourcarpet: () => import('./contourcarpet'),
        ohlc: () => import('./ohlc'),
        candlestick: () => import('./candlestick'),
        scatterpolar: () => import('./scatterpolar'),
        scatterpolargl: () => import('./scatterpolargl'),
        barpolar: () => import('./barpolar'),
        scattersmith: () => import('./scattersmith'),
        quiver: () => import('./quiver')
    },
    calendars: () => import('./calendars')
}, apiMethods);
