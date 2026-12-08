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
    const plotlyFile = local && /^libs\/[\w.-]+\.js$/.test(pick || '') ? pick : 'libs/plotly-current.min.js';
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
        }
    };

    const pairs = (d) => d.x.map((x, i) => [x, d.y[i]]);
    const points = (d) => d.x.map((x, i) => ({ x, y: d.y[i] }));

    function plotlyRenderer(gl) {
        return {
            lib: 'plotly',
            tech: gl ? 'WebGL' : 'SVG',
            prep: (d, kind) => ({
                type: gl ? 'scattergl' : 'scatter',
                mode: kind === 'scatter' ? 'markers' : 'lines',
                x: d.x,
                y: d.y,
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

    const RENDERERS = {
        'plotly-svg': { label: 'plotly.js SVG', maxScatter: 1e5, ...plotlyRenderer(false) },
        'plotly-webgl': { label: 'plotly.js WebGL', ...plotlyRenderer(true) },
        chartjs: { label: 'Chart.js', ...chartjs },
        'echarts-canvas': { label: 'ECharts canvas', ...echartsRenderer('canvas') },
        'echarts-svg': { label: 'ECharts SVG', maxScatter: 1e5, ...echartsRenderer('svg') },
        uplot: { label: 'uPlot', ...uplot }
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
        return true;
    }

    window.GpuBench = { W, H, LIBS, RENDERERS, CASES, supports };
})();
