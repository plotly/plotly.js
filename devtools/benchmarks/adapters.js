// One adapter per library. Each adapter turns the shared BenchData payload into
// the library's preferred input format in `prep` (not timed), then draws it in
// `render` (timed). Every library gets animation turned off and the large-data
// settings its own documentation recommends, so no library is measured with a
// handicap. A chart type a library cannot draw natively is left out (N/A).
(function () {
    const W = 1000;
    const H = 600;

    function sized(el, w, h) {
        el.style.width = (w || W) + 'px';
        el.style.height = (h || H) + 'px';
        return el;
    }

    // ------------------------------------------------------------------ plotly
    const plotlyConfig = {};
    function plotlyLines(list, opts) {
        const big = list.reduce((s, d) => s + d.x.length, 0) >= (opts.glAt || Infinity);
        return list.map((d, i) => {
            const t = {
                type: big ? 'scattergl' : 'scatter',
                mode: opts.markers ? 'markers' : 'lines',
                x: d.x,
                y: d.y,
                name: 's' + i
            };
            if (opts.stacked) t.stackgroup = 'one';
            if (opts.area && !opts.stacked) t.fill = 'tozeroy';
            if (opts.markers) t.marker = { size: 3 };
            return t;
        });
    }
    const plotly = {
        line: {
            prep: (d, o) => plotlyLines(d, o),
            render: (el, traces) => Plotly.newPlot(sized(el), traces, { width: W, height: H }, plotlyConfig)
        },
        bar: {
            prep: (d, o) => d.series.map((v, i) => ({ type: 'bar', x: d.categories, y: v, name: 's' + i })),
            render: (el, traces, o) =>
                Plotly.newPlot(
                    sized(el),
                    traces,
                    { width: W, height: H, barmode: o.stacked ? 'stack' : 'group' },
                    plotlyConfig
                )
        },
        heatmap: {
            prep: (d) => [{ type: 'heatmap', z: d.z }],
            render: (el, traces) => Plotly.newPlot(sized(el), traces, { width: W, height: H }, plotlyConfig)
        },
        pie: {
            prep: (d) => [{ type: 'pie', labels: d.categories, values: d.series[0] }],
            render: (el, traces) => Plotly.newPlot(sized(el), traces, { width: W, height: H }, plotlyConfig)
        },
        histogram: {
            prep: (d) => [{ type: 'histogram', x: d.x, nbinsx: 100 }],
            render: (el, traces) => Plotly.newPlot(sized(el), traces, { width: W, height: H }, plotlyConfig)
        },
        // one figure holding an n x n grid of subplots
        grid: {
            prep: (d) => {
                const n = Math.round(Math.sqrt(d.length));
                const traces = d.map((s, i) => ({
                    type: 'scatter',
                    mode: 'lines',
                    x: s.x,
                    y: s.y,
                    xaxis: 'x' + (i ? i + 1 : ''),
                    yaxis: 'y' + (i ? i + 1 : '')
                }));
                return {
                    traces,
                    layout: {
                        width: W,
                        height: H,
                        showlegend: false,
                        grid: { rows: n, columns: n, pattern: 'independent' }
                    }
                };
            },
            render: (el, p) => Plotly.newPlot(sized(el), p.traces, p.layout, plotlyConfig)
        },
        // update: replace the data of an existing chart
        update: {
            setup: (el, traces) => Plotly.newPlot(sized(el), traces, { width: W, height: H }, plotlyConfig),
            run: (el, traces, i) => {
                const next = traces.map((t) => ({ ...t, y: t.y.map((v) => v + i) }));
                return Plotly.react(el, next, { width: W, height: H }, plotlyConfig);
            },
            prepNext: true
        },
        // streaming: append k points to every trace
        stream: {
            setup: (el, traces) => Plotly.newPlot(sized(el), traces, { width: W, height: H }, plotlyConfig),
            run: (el, traces, i, k) => {
                const xs = [];
                const ys = [];
                const idx = [];
                for (let t = 0; t < traces.length; t++) {
                    const x0 = traces[t].x.length + i * k;
                    const nx = new Array(k);
                    const ny = new Array(k);
                    for (let j = 0; j < k; j++) {
                        nx[j] = x0 + j;
                        ny[j] = Math.sin((x0 + j) / 50);
                    }
                    xs.push(nx);
                    ys.push(ny);
                    idx.push(t);
                }
                return Plotly.extendTraces(el, { x: xs, y: ys }, idx);
            }
        },
        resize: {
            setup: (el, traces) => Plotly.newPlot(sized(el), traces, {}, plotlyConfig),
            // Plotly.Plots.resize waits out a fixed 100 ms debounce before it
            // redraws. Relayout with explicit dimensions measures the redraw itself.
            run: (el, traces, i) => {
                sized(el, i % 2 ? W : 700, i % 2 ? H : 400);
                return Plotly.relayout(el, { width: i % 2 ? W : 700, height: i % 2 ? H : 400 });
            }
        },
        destroy: (el) => Plotly.purge(el)
    };

    // ----------------------------------------------------------------- chartjs
    const cjsBase = {
        animation: false,
        responsive: false,
        maintainAspectRatio: false,
        parsing: false,
        normalized: true
    };
    function cjsCanvas(el, w, h) {
        sized(el, w, h);
        el.innerHTML = '';
        const c = document.createElement('canvas');
        c.width = w || W;
        c.height = h || H;
        el.appendChild(c);
        return c;
    }
    function cjsPoints(d) {
        const n = d.x.length;
        const out = new Array(n);
        for (let i = 0; i < n; i++) out[i] = { x: d.x[i], y: d.y[i] };
        return out;
    }
    function cjsLineCfg(list, o) {
        return {
            type: o.markers ? 'scatter' : 'line',
            data: {
                datasets: list.map((d, i) => ({
                    label: 's' + i,
                    data: cjsPoints(d),
                    pointRadius: o.markers ? 1.5 : 0,
                    borderWidth: o.markers ? 0 : 1,
                    fill: o.stacked ? (i ? '-1' : 'origin') : o.area ? 'origin' : false,
                    spanGaps: true
                }))
            },
            options: {
                ...cjsBase,
                scales: {
                    x: { type: 'linear' },
                    y: { type: 'linear', stacked: !!o.stacked }
                }
            }
        };
    }
    const chartjs = {
        line: {
            prep: cjsLineCfg,
            render: (el, cfg) => {
                el._chart = new Chart(cjsCanvas(el), cfg);
            }
        },
        bar: {
            prep: (d, o) => ({
                type: 'bar',
                data: {
                    labels: d.categories,
                    datasets: d.series.map((v, i) => ({ label: 's' + i, data: v }))
                },
                options: {
                    ...cjsBase,
                    parsing: true,
                    scales: { x: { stacked: !!o.stacked }, y: { stacked: !!o.stacked } }
                }
            }),
            render: (el, cfg) => {
                el._chart = new Chart(cjsCanvas(el), cfg);
            }
        },
        pie: {
            prep: (d) => ({
                type: 'pie',
                data: { labels: d.categories, datasets: [{ data: d.series[0] }] },
                options: { ...cjsBase, parsing: true }
            }),
            render: (el, cfg) => {
                el._chart = new Chart(cjsCanvas(el), cfg);
            }
        },
        grid: {
            prep: (d) => d.map((s) => cjsLineCfg([s], {})),
            render: (el, cfgs) => {
                sized(el);
                el.innerHTML = '';
                const n = Math.round(Math.sqrt(cfgs.length));
                el._charts = cfgs.map((cfg) => {
                    const box = document.createElement('div');
                    box.style.display = 'inline-block';
                    el.appendChild(box);
                    return new Chart(cjsCanvas(box, Math.floor(W / n), Math.floor(H / n)), cfg);
                });
            }
        },
        update: {
            setup: (el, cfg) => {
                el._chart = new Chart(cjsCanvas(el), cfg);
            },
            run: (el, cfg, i) => {
                const ds = el._chart.data.datasets;
                for (let k = 0; k < ds.length; k++) {
                    const src = cfg.data.datasets[k].data;
                    const n = src.length;
                    const next = new Array(n);
                    for (let j = 0; j < n; j++) next[j] = { x: src[j].x, y: src[j].y + i };
                    ds[k].data = next;
                }
                el._chart.update('none');
            }
        },
        stream: {
            setup: (el, cfg) => {
                el._chart = new Chart(cjsCanvas(el), cfg);
            },
            run: (el, cfg, i, k) => {
                const ds = el._chart.data.datasets;
                for (let t = 0; t < ds.length; t++) {
                    const data = ds[t].data;
                    const x0 = data.length;
                    for (let j = 0; j < k; j++) {
                        data.push({ x: x0 + j, y: Math.sin((x0 + j) / 50) });
                    }
                }
                el._chart.update('none');
            }
        },
        resize: {
            setup: (el, cfg) => {
                el._chart = new Chart(cjsCanvas(el), cfg);
            },
            run: (el, cfg, i) => {
                el._chart.resize(i % 2 ? W : 700, i % 2 ? H : 400);
            }
        },
        destroy: (el) => {
            if (el._chart) el._chart.destroy();
            if (el._charts) el._charts.forEach((c) => c.destroy());
            el._chart = el._charts = null;
            el.innerHTML = '';
        }
    };

    // ----------------------------------------------------------------- echarts
    function ecPairs(d) {
        const n = d.x.length;
        const out = new Array(n);
        for (let i = 0; i < n; i++) out[i] = [d.x[i], d.y[i]];
        return out;
    }
    function ecLineOpt(list, o) {
        return {
            animation: false,
            tooltip: { trigger: o.markers ? 'item' : 'axis' },
            legend: list.length <= 20 ? {} : undefined,
            xAxis: { type: 'value', scale: true },
            yAxis: { type: 'value', scale: true },
            series: list.map((d, i) => ({
                name: 's' + i,
                type: o.markers ? 'scatter' : 'line',
                data: ecPairs(d),
                showSymbol: false,
                symbolSize: 3,
                large: !!o.markers,
                progressive: 0,
                lineStyle: { width: 1 },
                stack: o.stacked ? 'one' : undefined,
                areaStyle: o.area || o.stacked ? {} : undefined
            }))
        };
    }
    function ecInit(el, w, h) {
        sized(el, w, h);
        return echarts.init(el, null, { renderer: 'canvas', width: w || W, height: h || H });
    }
    const ec = {
        line: {
            prep: ecLineOpt,
            render: (el, opt) => {
                el._chart = ecInit(el);
                el._chart.setOption(opt);
            }
        },
        bar: {
            prep: (d, o) => ({
                animation: false,
                tooltip: { trigger: 'axis' },
                legend: {},
                xAxis: { type: 'category', data: d.categories },
                yAxis: { type: 'value' },
                series: d.series.map((v, i) => ({
                    name: 's' + i,
                    type: 'bar',
                    data: v,
                    progressive: 0,
                    stack: o.stacked ? 'one' : undefined
                }))
            }),
            render: (el, opt) => {
                el._chart = ecInit(el);
                el._chart.setOption(opt);
            }
        },
        heatmap: {
            prep: (d) => {
                const data = new Array(d.nx * d.ny);
                let k = 0;
                let lo = Infinity;
                let hi = -Infinity;
                for (let j = 0; j < d.ny; j++) {
                    for (let i = 0; i < d.nx; i++) {
                        const v = d.z[j][i];
                        if (v < lo) lo = v;
                        if (v > hi) hi = v;
                        data[k++] = [i, j, v];
                    }
                }
                const xs = [];
                const ys = [];
                for (let i = 0; i < d.nx; i++) xs.push(i);
                for (let j = 0; j < d.ny; j++) ys.push(j);
                return {
                    animation: false,
                    tooltip: {},
                    xAxis: { type: 'category', data: xs },
                    yAxis: { type: 'category', data: ys },
                    visualMap: { min: lo, max: hi, calculable: true, right: 0, top: 'center' },
                    series: [{ type: 'heatmap', data, progressive: 0 }]
                };
            },
            render: (el, opt) => {
                el._chart = ecInit(el);
                el._chart.setOption(opt);
            }
        },
        pie: {
            prep: (d) => ({
                animation: false,
                tooltip: {},
                legend: {},
                series: [
                    {
                        type: 'pie',
                        data: d.categories.map((c, i) => ({ name: c, value: d.series[0][i] }))
                    }
                ]
            }),
            render: (el, opt) => {
                el._chart = ecInit(el);
                el._chart.setOption(opt);
            }
        },
        grid: {
            prep: (d) => d.map((s) => ecLineOpt([s], {})),
            render: (el, opts) => {
                sized(el);
                el.innerHTML = '';
                const n = Math.round(Math.sqrt(opts.length));
                el._charts = opts.map((opt) => {
                    const box = document.createElement('div');
                    box.style.display = 'inline-block';
                    el.appendChild(box);
                    const c = ecInit(box, Math.floor(W / n), Math.floor(H / n));
                    c.setOption(opt);
                    return c;
                });
            }
        },
        update: {
            setup: (el, opt) => {
                el._chart = ecInit(el);
                el._chart.setOption(opt);
            },
            run: (el, opt, i) => {
                el._chart.setOption({
                    series: opt.series.map((s) => ({
                        data: s.data.map((p) => [p[0], p[1] + i])
                    }))
                });
            }
        },
        stream: {
            setup: (el, opt) => {
                el._chart = ecInit(el);
                el._chart.setOption(opt);
                el._data = opt.series.map((s) => s.data.slice());
            },
            run: (el, opt, i, k) => {
                for (let t = 0; t < el._data.length; t++) {
                    const data = el._data[t];
                    const x0 = data.length;
                    for (let j = 0; j < k; j++) data.push([x0 + j, Math.sin((x0 + j) / 50)]);
                }
                el._chart.setOption({ series: el._data.map((data) => ({ data })) });
            }
        },
        resize: {
            setup: (el, opt) => {
                el._chart = ecInit(el);
                el._chart.setOption(opt);
            },
            run: (el, opt, i) => {
                el._chart.resize({ width: i % 2 ? W : 700, height: i % 2 ? H : 400 });
            }
        },
        destroy: (el) => {
            if (el._chart) el._chart.dispose();
            if (el._charts) el._charts.forEach((c) => c.dispose());
            el._chart = el._charts = null;
            el.innerHTML = '';
        }
    };
    // ECharts renders on the next animation frame unless told to flush.
    // Force a synchronous flush so the timer covers the full draw.
    for (const k of ['line', 'bar', 'heatmap', 'pie']) {
        const r = ec[k].render;
        ec[k].render = (el, opt) => {
            r(el, opt);
            el._chart.getZr().flush();
        };
    }

    // -------------------------------------------------------------- highcharts
    function hcLineOpt(list, o, w, h) {
        return {
            chart: {
                type: o.markers ? 'scatter' : o.stacked || o.area ? 'area' : 'line',
                animation: false,
                width: w || W,
                height: h || H
            },
            title: { text: undefined },
            credits: { enabled: false },
            legend: { enabled: list.length <= 20 },
            boost: { useGPUTranslations: true },
            plotOptions: {
                series: {
                    animation: false,
                    marker: { enabled: !!o.markers, radius: 1.5 },
                    stacking: o.stacked ? 'normal' : undefined,
                    turboThreshold: 0,
                    states: { inactive: { enabled: false } }
                }
            },
            series: list.map((d, i) => ({ name: 's' + i, data: ecPairs(d) }))
        };
    }
    const hc = {
        line: {
            prep: (d, o) => hcLineOpt(d, o),
            render: (el, opt) => {
                el._chart = Highcharts.chart(sized(el), opt);
            }
        },
        bar: {
            prep: (d, o) => ({
                chart: { type: 'column', animation: false, width: W, height: H },
                title: { text: undefined },
                credits: { enabled: false },
                xAxis: { categories: d.categories },
                plotOptions: {
                    series: {
                        animation: false,
                        stacking: o.stacked ? 'normal' : undefined,
                        turboThreshold: 0
                    }
                },
                series: d.series.map((v, i) => ({ name: 's' + i, data: v }))
            }),
            render: (el, opt) => {
                el._chart = Highcharts.chart(sized(el), opt);
            }
        },
        heatmap: {
            prep: (d) => {
                const data = new Array(d.nx * d.ny);
                let k = 0;
                for (let j = 0; j < d.ny; j++) {
                    for (let i = 0; i < d.nx; i++) data[k++] = [i, j, d.z[j][i]];
                }
                return {
                    chart: { type: 'heatmap', animation: false, width: W, height: H },
                    title: { text: undefined },
                    credits: { enabled: false },
                    colorAxis: {
                        stops: [
                            [0, '#3060cf'],
                            [0.5, '#fffbbc'],
                            [1, '#c4463a']
                        ]
                    },
                    boost: { useGPUTranslations: true },
                    plotOptions: { series: { animation: false, turboThreshold: 0 } },
                    series: [{ data, colsize: 1, rowsize: 1, boostThreshold: 100 }]
                };
            },
            render: (el, opt) => {
                el._chart = Highcharts.chart(sized(el), opt);
            }
        },
        pie: {
            prep: (d) => ({
                chart: { type: 'pie', animation: false, width: W, height: H },
                title: { text: undefined },
                credits: { enabled: false },
                plotOptions: { series: { animation: false } },
                series: [{ data: d.categories.map((c, i) => [c, d.series[0][i]]) }]
            }),
            render: (el, opt) => {
                el._chart = Highcharts.chart(sized(el), opt);
            }
        },
        grid: {
            prep: (d) => {
                const n = Math.round(Math.sqrt(d.length));
                return d.map((s) => hcLineOpt([s], {}, Math.floor(W / n), Math.floor(H / n)));
            },
            render: (el, opts) => {
                sized(el);
                el.innerHTML = '';
                el._charts = opts.map((opt) => {
                    const box = document.createElement('div');
                    box.style.display = 'inline-block';
                    el.appendChild(box);
                    return Highcharts.chart(box, opt);
                });
            }
        },
        update: {
            setup: (el, opt) => {
                el._chart = Highcharts.chart(sized(el), opt);
            },
            run: (el, opt, i) => {
                const s = el._chart.series;
                for (let k = 0; k < s.length; k++) {
                    s[k].setData(
                        opt.series[k].data.map((p) => [p[0], p[1] + i]),
                        false,
                        false,
                        false
                    );
                }
                el._chart.redraw(false);
            }
        },
        stream: {
            setup: (el, opt) => {
                el._chart = Highcharts.chart(sized(el), opt);
                el._data = opt.series.map((s) => s.data.slice());
            },
            run: (el, opt, i, k) => {
                const s = el._chart.series;
                for (let t = 0; t < s.length; t++) {
                    const data = el._data[t];
                    const x0 = data.length;
                    for (let j = 0; j < k; j++) data.push([x0 + j, Math.sin((x0 + j) / 50)]);
                    s[t].setData(data.slice(), false, false, false);
                }
                el._chart.redraw(false);
            }
        },
        resize: {
            setup: (el, opt) => {
                el._chart = Highcharts.chart(sized(el), opt);
            },
            run: (el, opt, i) => {
                el._chart.setSize(i % 2 ? W : 700, i % 2 ? H : 400, false);
            }
        },
        destroy: (el) => {
            if (el._chart) el._chart.destroy();
            if (el._charts) el._charts.forEach((c) => c.destroy());
            el._chart = el._charts = null;
            el.innerHTML = '';
        }
    };

    // ------------------------------------------------------------------- uplot
    // uPlot draws series that share one x array. It has no heatmap, pie,
    // or stacked area, so those cases are N/A.
    function upOpts(list, w, h, o) {
        return {
            width: w || W,
            height: h || H,
            scales: { x: { time: false } },
            legend: { show: list.length <= 20 },
            series: [{}].concat(
                list.map((d, i) => ({
                    label: 's' + i,
                    stroke: 'hsl(' + ((i * 47) % 360) + ',70%,45%)',
                    fill: o && o.area ? 'rgba(31,119,180,0.3)' : undefined,
                    points: { show: false }
                }))
            )
        };
    }
    function upData(list) {
        return [list[0].x].concat(list.map((d) => d.y));
    }
    const uplot = {
        line: {
            prep: (d, o) => {
                if (o.markers || o.stacked) return null;
                return { opts: upOpts(d, 0, 0, o), data: upData(d) };
            },
            render: (el, p) => {
                sized(el);
                el._chart = new uPlot(p.opts, p.data, el);
            }
        },
        bar: {
            prep: (d, o) => {
                if (o.stacked || d.series.length > 1) return null;
                const x = d.categories.map((c, i) => i);
                return {
                    opts: {
                        width: W,
                        height: H,
                        scales: { x: { time: false } },
                        series: [
                            {},
                            {
                                label: 's0',
                                fill: '#1f77b4',
                                paths: uPlot.paths.bars({ size: [0.8] }),
                                points: { show: false }
                            }
                        ]
                    },
                    data: [x, d.series[0]]
                };
            },
            render: (el, p) => {
                sized(el);
                el._chart = new uPlot(p.opts, p.data, el);
            }
        },
        grid: {
            prep: (d) => {
                const n = Math.round(Math.sqrt(d.length));
                return d.map((s) => ({
                    opts: upOpts([s], Math.floor(W / n), Math.floor(H / n)),
                    data: upData([s])
                }));
            },
            render: (el, ps) => {
                sized(el);
                el.innerHTML = '';
                el._charts = ps.map((p) => {
                    const box = document.createElement('div');
                    box.style.display = 'inline-block';
                    el.appendChild(box);
                    return new uPlot(p.opts, p.data, box);
                });
            }
        },
        update: {
            setup: (el, p) => {
                sized(el);
                el._chart = new uPlot(p.opts, p.data, el);
            },
            run: (el, p, i) => {
                el._chart.setData([p.data[0]].concat(p.data.slice(1).map((y) => y.map((v) => v + i))));
            }
        },
        stream: {
            setup: (el, p) => {
                sized(el);
                el._chart = new uPlot(p.opts, p.data, el);
                el._data = p.data.map((a) => a.slice());
            },
            run: (el, p, i, k) => {
                const data = el._data;
                const x0 = data[0].length;
                for (let j = 0; j < k; j++) {
                    data[0].push(x0 + j);
                    for (let t = 1; t < data.length; t++) data[t].push(Math.sin((x0 + j) / 50));
                }
                el._chart.setData(data);
            }
        },
        resize: {
            setup: (el, p) => {
                sized(el);
                el._chart = new uPlot(p.opts, p.data, el);
            },
            run: (el, p, i) => {
                el._chart.setSize({ width: i % 2 ? W : 700, height: i % 2 ? H : 400 });
            }
        },
        destroy: (el) => {
            if (el._chart) el._chart.destroy();
            if (el._charts) el._charts.forEach((c) => c.destroy());
            el._chart = el._charts = null;
            el.innerHTML = '';
        }
    };

    // -------------------------------------------------------------- apexcharts
    function apLineOpt(list, o, w, h) {
        return {
            chart: {
                type: o.markers ? 'scatter' : o.area || o.stacked ? 'area' : 'line',
                width: w || W,
                height: h || H,
                animations: { enabled: false },
                stacked: !!o.stacked,
                toolbar: { show: true },
                zoom: { enabled: true }
            },
            dataLabels: { enabled: false },
            legend: { show: list.length <= 20 },
            stroke: { width: o.markers ? 0 : 1 },
            markers: { size: o.markers ? 2 : 0 },
            xaxis: { type: 'numeric' },
            series: list.map((d, i) => ({ name: 's' + i, data: ecPairs(d) }))
        };
    }
    function apRender(el, opt) {
        sized(el, opt.chart.width, opt.chart.height);
        el._chart = new ApexCharts(el, opt);
        return el._chart.render();
    }
    const apex = {
        line: { prep: (d, o) => apLineOpt(d, o), render: apRender },
        bar: {
            prep: (d, o) => ({
                chart: {
                    type: 'bar',
                    width: W,
                    height: H,
                    stacked: !!o.stacked,
                    animations: { enabled: false }
                },
                dataLabels: { enabled: false },
                xaxis: { categories: d.categories },
                series: d.series.map((v, i) => ({ name: 's' + i, data: v }))
            }),
            render: apRender
        },
        heatmap: {
            prep: (d) => ({
                chart: { type: 'heatmap', width: W, height: H, animations: { enabled: false } },
                dataLabels: { enabled: false },
                series: d.z.map((row, j) => ({
                    name: 'r' + j,
                    data: row.map((v, i) => ({ x: 'c' + i, y: v }))
                }))
            }),
            render: apRender
        },
        pie: {
            prep: (d) => ({
                chart: { type: 'pie', width: W, height: H, animations: { enabled: false } },
                labels: d.categories,
                series: d.series[0]
            }),
            render: apRender
        },
        grid: {
            prep: (d) => {
                const n = Math.round(Math.sqrt(d.length));
                return d.map((s) => apLineOpt([s], {}, Math.floor(W / n), Math.floor(H / n)));
            },
            render: async (el, opts) => {
                sized(el);
                el.innerHTML = '';
                el._charts = [];
                const ps = opts.map((opt) => {
                    const box = document.createElement('div');
                    box.style.display = 'inline-block';
                    el.appendChild(box);
                    const c = new ApexCharts(box, opt);
                    el._charts.push(c);
                    return c.render();
                });
                await Promise.all(ps);
            }
        },
        update: {
            setup: apRender,
            run: (el, opt, i) =>
                el._chart.updateSeries(
                    opt.series.map((s) => ({ data: s.data.map((p) => [p[0], p[1] + i]) })),
                    false
                )
        },
        stream: {
            setup: (el, opt) => {
                el._data = opt.series.map((s) => s.data.slice());
                return apRender(el, opt);
            },
            run: (el, opt, i, k) => {
                for (let t = 0; t < el._data.length; t++) {
                    const data = el._data[t];
                    const x0 = data.length;
                    for (let j = 0; j < k; j++) data.push([x0 + j, Math.sin((x0 + j) / 50)]);
                }
                return el._chart.updateSeries(
                    el._data.map((data) => ({ data })),
                    false
                );
            }
        },
        resize: {
            setup: apRender,
            run: (el, opt, i) =>
                el._chart.updateOptions({ chart: { width: i % 2 ? W : 700, height: i % 2 ? H : 400 } }, false, false)
        },
        destroy: (el) => {
            if (el._chart) el._chart.destroy();
            if (el._charts) el._charts.forEach((c) => c.destroy());
            el._chart = el._charts = null;
            el.innerHTML = '';
        }
    };

    window.BenchAdapters = { plotly, chartjs, echarts: ec, highcharts: hc, uplot, apexcharts: apex };
})();
