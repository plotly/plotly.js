// Renderers and cases for the GPU benchmark page (gpu.html).
// Each renderer draws the same data with the same fixed axis ranges, then pans the
// x range once per frame. Data comes from data.js, the generators every benchmark uses.
(function () {
    const W = 900;
    const H = 520;

    // Served from this folder on localhost, the page uses the local builds, including
    // the plotly.js bundle built from this branch. Anywhere else, it loads pinned
    // releases from CDNs, so the page works with no build step.
    const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    const npm = (pkg, file) =>
        local ? `node_modules/${pkg.split('@')[0]}/${file}` : `https://cdn.jsdelivr.net/npm/${pkg}/${file}`;
    // On localhost, `?plotly=libs/other.min.js` picks another local build, for A/B runs.
    const pick = new URLSearchParams(location.search).get('plotly');
    // A build in a subfolder of libs/ works too. A pick that is not a path under libs/
    // stops the page, so an A/B run never measures the default build by mistake.
    const validPick = /^libs\/[\w.\/-]+\.js$/.test(pick || '') && !pick.includes('..');
    if (local && pick && !validPick) throw new Error(`?plotly=${pick} is not a .js file under libs/`);
    const plotlyFile = local && pick ? pick : 'libs/plotly-current.min.js';
    const LIBS = {
        plotly: {
            js: [local ? plotlyFile : 'https://cdn.plot.ly/plotly-4.3.1.min.js'],
            version: local ? plotlyFile.replace('libs/', '') : '4.3.1'
        },
        chartjs: { js: [npm('chart.js@4.6.3', 'dist/chart.umd.min.js')], version: '4.6.3' },
        echarts: { js: [npm('echarts@6.1.0', 'dist/echarts.min.js')], version: '6.1.0' },
        uplot: {
            js: [npm('uplot@1.6.32', 'dist/uPlot.iife.min.js')],
            css: [npm('uplot@1.6.32', 'dist/uPlot.min.css')],
            version: '1.6.32'
        },
        highcharts: { js: [npm('highcharts@13.1.1', 'highcharts.js')], version: '13.1.1' },
        // The Boost module draws series with WebGL. A separate lib, so the SVG cases never load it.
        'highcharts-boost': {
            js: [npm('highcharts@13.1.1', 'highcharts.js'), npm('highcharts@13.1.1', 'modules/boost.js')],
            version: '13.1.1'
        },
        agcharts: { js: [npm('ag-charts-community@14.3.0', 'dist/umd/ag-charts-community.min.js')], version: '14.3.0' },
        vega: { js: [npm('vega@6.4.0', 'build/vega.min.js')], version: '6.4.0' }
    };

    const pairs = (d) => d.x.map((x, i) => [x, d.y[i]]);
    const points = (d) => d.x.map((x, i) => ({ x, y: d.y[i] }));

    // typed: pass the data as Float64Arrays, as plotly.py and Dash send numpy arrays.
    function plotlyRenderer(gl, typed) {
        return {
            lib: 'plotly',
            tech: gl ? 'WebGL' : 'SVG',
            prep: (d, kind) => ({
                type: gl ? 'scattergl' : 'scatter',
                mode: kind === 'scatter' ? 'markers' : 'lines',
                x: typed ? Float64Array.from(d.x) : d.x,
                y: typed ? Float64Array.from(d.y) : d.y,
                marker: { size: 3 },
                line: { width: 1 }
            }),
            render: (el, trace, kind, xr, yr) =>
                Plotly.newPlot(
                    el,
                    [trace],
                    { width: W, height: H, showlegend: false, xaxis: { range: xr }, yaxis: { range: yr } },
                    {}
                ),
            pan: (el, xr) => Plotly.relayout(el, { 'xaxis.range': xr })
        };
    }

    // k plotly WebGL plots on one page, each with all n points, as on a dashboard.
    // Browsers keep about 16 WebGL contexts per page, so 20 plots also show what happens past that.
    // k plots in a grid. The pan moves every plot, or only the first one when panOne is set.
    function plotlyGrid(k, panOne) {
        const base = plotlyRenderer(true, true);
        const cols = Math.ceil(Math.sqrt(k));
        const rows = Math.ceil(k / cols);
        return {
            ...base,
            render: async (el, trace, kind, xr, yr) => {
                el.style.cssText = 'display:grid;grid-template-columns:repeat(' + cols + ',1fr)';
                el._plots = [];
                for (let i = 0; i < k; i++) {
                    const d = document.createElement('div');
                    el.appendChild(d);
                    el._plots.push(d);
                    await Plotly.newPlot(
                        d,
                        [trace],
                        {
                            width: Math.floor(W / cols),
                            height: Math.floor(H / rows),
                            margin: { l: 30, r: 5, t: 5, b: 20 },
                            showlegend: false,
                            xaxis: { range: xr },
                            yaxis: { range: yr }
                        },
                        {}
                    );
                }
            },
            pan: async (el, xr) => {
                for (const d of panOne ? el._plots.slice(0, 1) : el._plots) await Plotly.relayout(d, { 'xaxis.range': xr });
            }
        };
    }

    const chartjs = {
        lib: 'chartjs',
        tech: 'Canvas',
        prep: points,
        render: (el, data, kind, xr, yr) => {
            const c = document.createElement('canvas');
            c.width = W;
            c.height = H;
            el.appendChild(c);
            const scatter = kind === 'scatter';
            el._chart = new Chart(c, {
                type: scatter ? 'scatter' : 'line',
                data: {
                    datasets: [{ data, pointRadius: scatter ? 1.5 : 0, borderWidth: scatter ? 0 : 1 }]
                },
                options: {
                    animation: false,
                    responsive: false,
                    parsing: false,
                    normalized: true,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { type: 'linear', min: xr[0], max: xr[1] },
                        y: { type: 'linear', min: yr[0], max: yr[1] }
                    }
                }
            });
        },
        pan: (el, xr) => {
            const x = el._chart.options.scales.x;
            x.min = xr[0];
            x.max = xr[1];
            el._chart.update('none');
        }
    };

    function echartsRenderer(renderer) {
        return {
            lib: 'echarts',
            tech: renderer === 'svg' ? 'SVG' : 'Canvas',
            prep: pairs,
            render: (el, data, kind, xr, yr) => {
                el._chart = echarts.init(el, null, { renderer, width: W, height: H });
                el._chart.setOption({
                    animation: false,
                    xAxis: { type: 'value', min: xr[0], max: xr[1] },
                    yAxis: { type: 'value', min: yr[0], max: yr[1] },
                    series: [
                        {
                            type: kind === 'scatter' ? 'scatter' : 'line',
                            data,
                            showSymbol: false,
                            symbolSize: 3,
                            large: kind === 'scatter',
                            progressive: 0,
                            lineStyle: { width: 1 }
                        }
                    ]
                });
            },
            pan: (el, xr) => el._chart.setOption({ xAxis: { min: xr[0], max: xr[1] } })
        };
    }

    const uplot = {
        lib: 'uplot',
        tech: 'Canvas',
        kinds: ['line'],
        prep: (d) => [d.x, d.y],
        render: (el, data, kind, xr, yr) => {
            el._chart = new uPlot(
                {
                    width: W,
                    height: H,
                    legend: { show: false },
                    scales: { x: { time: false, auto: false, range: xr }, y: { auto: false, range: yr } },
                    series: [{}, { stroke: '#1f77b4', width: 1 }]
                },
                data,
                el
            );
        },
        pan: (el, xr) => el._chart.setScale('x', { min: xr[0], max: xr[1] })
    };

    function highchartsRenderer(boost) {
        return {
            lib: boost ? 'highcharts-boost' : 'highcharts',
            tech: boost ? 'WebGL' : 'SVG',
            prep: pairs,
            render: (el, data, kind, xr, yr) => {
                const scatter = kind === 'scatter';
                el._chart = Highcharts.chart(el, {
                    chart: { type: scatter ? 'scatter' : 'line', animation: false, width: W, height: H },
                    title: { text: undefined },
                    credits: { enabled: false },
                    legend: { enabled: false },
                    accessibility: { enabled: false },
                    // Boost every series, also small ones, as plotly's scattergl always uses WebGL.
                    boost: boost ? { useGPUTranslations: true, seriesThreshold: 1 } : undefined,
                    xAxis: { min: xr[0], max: xr[1], startOnTick: false, endOnTick: false },
                    yAxis: { min: yr[0], max: yr[1], startOnTick: false, endOnTick: false, title: { text: undefined } },
                    plotOptions: {
                        series: {
                            animation: false,
                            turboThreshold: 0,
                            boostThreshold: boost ? 1 : 0,
                            lineWidth: scatter ? 0 : 1,
                            marker: { enabled: scatter, radius: 1.5 },
                            states: { inactive: { enabled: false } }
                        }
                    },
                    series: [{ data }]
                });
            },
            pan: (el, xr) => el._chart.xAxis[0].setExtremes(xr[0], xr[1], true, false)
        };
    }

    // AG Charts draws on a canvas and renders asynchronously, so render and pan wait for the update.
    // By default a scatter series merges markers into blobs above 2000 points. maxRenderedItems turns
    // that off, so AG Charts draws every marker like the other libraries. A line series always reduces
    // the data to a min and max per pixel above 1000 points, and has no option to turn that off.
    const agcharts = {
        lib: 'agcharts',
        tech: 'Canvas',
        prep: points,
        render: async (el, data, kind, xr, yr) => {
            const scatter = kind === 'scatter';
            el._chart = agCharts.AgCharts.create({
                container: el,
                width: W,
                height: H,
                animation: { enabled: false },
                legend: { enabled: false },
                data,
                axes: {
                    x: { type: 'number', position: 'bottom', min: xr[0], max: xr[1], nice: false },
                    y: { type: 'number', position: 'left', min: yr[0], max: yr[1], nice: false }
                },
                series: [
                    scatter
                        ? { type: 'scatter', xKey: 'x', yKey: 'y', size: 3, maxRenderedItems: 1e9 }
                        : { type: 'line', xKey: 'x', yKey: 'y', strokeWidth: 1, marker: { enabled: false } }
                ]
            });
            await el._chart.waitForUpdate();
        },
        pan: (el, xr) => el._chart.updateDelta({ axes: { x: { min: xr[0], max: xr[1] } } })
    };

    // Vega, with the x domain in a signal so a pan only re-runs the scale and the marks.
    // Vega-Lite compiles to this kind of spec, so this times the runtime without the compile step.
    function vegaRenderer(renderer) {
        return {
            lib: 'vega',
            tech: renderer === 'svg' ? 'SVG' : 'Canvas',
            prep: points,
            render: (el, values, kind, xr, yr) => {
                const scatter = kind === 'scatter';
                const spec = {
                    width: W,
                    height: H,
                    autosize: { type: 'fit', contains: 'padding' },
                    signals: [{ name: 'xdom', value: xr }],
                    data: [{ name: 'd', values }],
                    scales: [
                        { name: 'x', type: 'linear', domain: { signal: 'xdom' }, range: 'width', zero: false, nice: false },
                        { name: 'y', type: 'linear', domain: yr, range: 'height', zero: false, nice: false }
                    ],
                    axes: [
                        { orient: 'bottom', scale: 'x' },
                        { orient: 'left', scale: 'y' }
                    ],
                    marks: [
                        {
                            type: scatter ? 'symbol' : 'line',
                            from: { data: 'd' },
                            clip: true,
                            encode: {
                                update: {
                                    x: { scale: 'x', field: 'x' },
                                    y: { scale: 'y', field: 'y' },
                                    ...(scatter
                                        ? { size: { value: 7 }, fill: { value: '#1f77b4' } }
                                        : { stroke: { value: '#1f77b4' }, strokeWidth: { value: 1 } })
                                }
                            }
                        }
                    ]
                };
                el._view = new vega.View(vega.parse(spec), { renderer, container: el, hover: false });
                return el._view.runAsync();
            },
            pan: (el, xr) => el._view.signal('xdom', xr).runAsync()
        };
    }

    const RENDERERS = {
        'plotly-svg': { label: 'plotly.js SVG', maxScatter: 1e5, ...plotlyRenderer(false) },
        'plotly-webgl': { label: 'plotly.js WebGL', ...plotlyRenderer(true) },
        'plotly-webgl-typed': { label: 'plotly.js WebGL, typed arrays', ...plotlyRenderer(true, true) },
        'plotly-webgl-grid4': { label: 'plotly.js WebGL, 4 plots', hidden: true, ...plotlyGrid(4) },
        'plotly-webgl-grid9': { label: 'plotly.js WebGL, 9 plots', hidden: true, ...plotlyGrid(9) },
        'plotly-webgl-grid20': { label: 'plotly.js WebGL, 20 plots', hidden: true, ...plotlyGrid(20) },
        'plotly-webgl-grid20-one': { label: 'plotly.js WebGL, 20 plots, pan one', hidden: true, ...plotlyGrid(20, true) },
        chartjs: { label: 'Chart.js', ...chartjs },
        'echarts-canvas': { label: 'ECharts canvas', ...echartsRenderer('canvas') },
        'echarts-svg': { label: 'ECharts SVG', maxScatter: 1e5, ...echartsRenderer('svg') },
        uplot: { label: 'uPlot', ...uplot },
        'highcharts-svg': { label: 'Highcharts SVG', maxN: 1e5, ...highchartsRenderer(false) },
        'highcharts-boost': { label: 'Highcharts Boost', ...highchartsRenderer(true) },
        agcharts: { label: 'AG Charts', ...agcharts },
        'vega-canvas': { label: 'Vega canvas', ...vegaRenderer('canvas') },
        'vega-svg': { label: 'Vega SVG', maxScatter: 1e5, ...vegaRenderer('svg') }
    };

    const CASES = {
        quick: [
            ['scatter', 1e4],
            ['scatter', 1e5],
            ['line', 1e5]
        ],
        full: [
            ['scatter', 1e3],
            ['scatter', 1e4],
            ['scatter', 1e5],
            ['scatter', 1e6],
            ['line', 1e4],
            ['line', 1e5],
            ['line', 1e6]
        ]
    };

    // A renderer skips a case it cannot draw, or one that would take minutes in SVG.
    function supports(r, kind, n) {
        if (r.kinds && !r.kinds.includes(kind)) return false;
        if (kind === 'scatter' && r.maxScatter && n > r.maxScatter) return false;
        if (r.maxN && n > r.maxN) return false;
        return true;
    }

    window.GpuBench = { W, H, LIBS, RENDERERS, CASES, supports };
})();
