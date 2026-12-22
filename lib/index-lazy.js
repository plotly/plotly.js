'use strict';

// The same traces and components as lib/index.js, but most of them load when a figure first uses it.
// A bundler that splits code at `import()` puts them in files of their own.

var Plotly = require('../src/core_lazy');
var Registry = require('../src/registry');
var interaction = require('../src/interaction');
var withLazyTraces = require('../src/lazy_traces').withLazyTraces;

interaction.setLoader(() => import('../src/interaction_parts'));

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
        // sankey uses what the hover code returns, so it cannot draw without that code
        sankey: () => Promise.all([import('./sankey'), interaction.load()]).then(([sankey]) => sankey),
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
    components: {
        calendars: () => import('./calendars'),
        annotations: () => import('../src/components/annotations'),
        annotations3d: () => import('../src/components/annotations3d'),
        selections: () => import('../src/components/selections'),
        shapes: () => import('../src/components/shapes'),
        images: () => import('../src/components/images'),
        updatemenus: () => import('../src/components/updatemenus'),
        sliders: () => import('../src/components/sliders'),
        rangeslider: () => import('../src/components/rangeslider'),
        rangeselector: () => import('../src/components/rangeselector'),
        errorbars: () => import('../src/components/errorbars'),
        colorbar: () => import('../src/components/colorbar')
    }
}, Registry);
