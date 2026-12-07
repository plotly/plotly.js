// Run every scenario against every library in headless Chromium.
//
// Usage:
//   node bench.mjs [--libs a,b] [--scenarios x,y] [--runs 5] [--warm] [--out results/name.json]
//
// --libs takes names from LIBS below, or `plotly:<path>` for any plotly bundle.
//
// Each run gets a fresh page, so every number is a cold first chart on a page
// that has just loaded the library. The reported number is the median of runs.
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

// CommonJS require finds a globally installed playwright, ESM import does not.
const { chromium } = createRequire(import.meta.url)('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));

const LIBS = {
    'plotly-baseline': { adapter: 'plotly', scripts: ['libs/plotly-baseline.min.js'] },
    'plotly-current': { adapter: 'plotly', scripts: ['libs/plotly-current.min.js'] },
    // Partial bundle with scatter, bar and pie only. It has no heatmap and no WebGL trace,
    // so run it only on the scenarios it can draw.
    'plotly-basic': { adapter: 'plotly', scripts: ['libs/plotly-basic.min.js'] },
    chartjs: { adapter: 'chartjs', scripts: ['node_modules/chart.js/dist/chart.umd.min.js'] },
    echarts: { adapter: 'echarts', scripts: ['node_modules/echarts/dist/echarts.min.js'] },
    highcharts: {
        adapter: 'highcharts',
        scripts: [
            'node_modules/highcharts/highcharts.js',
            'node_modules/highcharts/modules/heatmap.js',
            'node_modules/highcharts/modules/boost.js'
        ]
    },
    uplot: { adapter: 'uplot', scripts: ['node_modules/uplot/dist/uPlot.iife.min.js'] },
    apexcharts: { adapter: 'apexcharts', scripts: ['node_modules/apexcharts/dist/apexcharts.min.js'] }
};
// uPlot needs its stylesheet for the legend layout; it does not change timing much,
// but load it so the chart is what a user would see.
const EXTRA_CSS = { uplot: 'node_modules/uplot/dist/uPlot.min.css' };

function arg(name, dflt) {
    const i = process.argv.indexOf('--' + name);
    if (i < 0) return dflt;
    const v = process.argv[i + 1];
    return v === undefined || v.startsWith('--') ? true : v;
}

const libNames = String(
    arg(
        'libs',
        Object.keys(LIBS)
            .filter((k) => k !== 'plotly-basic')
            .join(',')
    )
).split(',');
// `plotly:<path>` benchmarks any plotly bundle, for example `plotly:libs/plotly-next.min.js`
for (const name of libNames) {
    if (name.startsWith('plotly:')) LIBS[name] = { adapter: 'plotly', scripts: [name.slice(7)] };
}
const runs = Number(arg('runs', 5));
const warm = !!arg('warm', false);
const timeoutMs = Number(arg('timeout', 60000));
const outFile = arg('out', null);

const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' };
const server = http.createServer((req, res) => {
    const p = path.join(here, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(here) || !fs.existsSync(p)) {
        res.writeHead(404);
        return res.end();
    }
    res.writeHead(200, {
        'Content-Type': MIME[path.extname(p)] || 'application/octet-stream',
        'Cache-Control': 'no-store'
    });
    fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = 'http://127.0.0.1:' + server.address().port + '/';

const browser = await chromium.launch({
    args: [
        '--disable-gpu-vsync',
        '--disable-frame-rate-limit',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--js-flags=--expose-gc'
    ]
});

// Read the scenario list from the browser-side file so both sides agree.
const listPage = await browser.newPage();
await listPage.goto(base + 'runner.html?scenario=load&lib=plotly&scripts=data.js');
const allScenarios = await listPage.evaluate(() =>
    Object.fromEntries(Object.entries(window.BenchScenarios).map(([k, v]) => [k, v.desc]))
);
// Scenarios that time repeated updates. Load plus first chart does not apply to them.
const iterScenarios = new Set(
    await listPage.evaluate(() =>
        Object.entries(window.BenchScenarios)
            .filter(([, v]) => v.iters)
            .map(([k]) => k)
    )
);
await listPage.close();
const scenarioNames = String(arg('scenarios', Object.keys(allScenarios).join(','))).split(',');

function median(a) {
    const s = a.slice().sort((x, y) => x - y);
    return s[s.length >> 1];
}

async function runOnce(lib, scenario) {
    const spec = LIBS[lib];
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const url =
        base +
        'runner.html?' +
        new URLSearchParams({
            lib: spec.adapter,
            scenario,
            scripts: spec.scripts.join(','),
            ...(warm ? { warm: '1' } : {})
        });
    try {
        if (EXTRA_CSS[lib]) {
            await page.route('**/runner.html*', async (route) => {
                const resp = await route.fetch();
                const body = (await resp.text()).replace(
                    '</head>',
                    '<link rel="stylesheet" href="' + EXTRA_CSS[lib] + '"></head>'
                );
                route.fulfill({ response: resp, body });
            });
        }
        await page.goto(url);
        const r = await Promise.race([
            page.evaluate(() => window.__done),
            new Promise((res) => setTimeout(() => res({ timeout: true }), timeoutMs))
        ]);
        if (errors.length && !r.error) r.pageErrors = errors.slice(0, 3);
        return r;
    } catch (e) {
        return { error: String(e).slice(0, 300) };
    } finally {
        await ctx.close().catch(() => {});
    }
}

const results = { date: new Date().toISOString(), runs, scenarios: allScenarios, data: {} };
for (const scenario of scenarioNames) {
    results.data[scenario] = {};
    for (const lib of libNames) {
        const samples = [];
        let status = null;
        for (let i = 0; i < runs; i++) {
            const r = await runOnce(lib, scenario);
            if (r.na || r.timeout || r.error) {
                status = r;
                break;
            }
            samples.push(r);
        }
        const key = scenario === 'load' ? 'loadMs' : 'renderMs';
        const entry = status
            ? { status: status.na ? 'n/a' : status.timeout ? 'timeout' : 'error', detail: status.error }
            : {
                  ms: median(samples.map((s) => s[key])),
                  min: Math.min(...samples.map((s) => s[key])),
                  loadMs: median(samples.map((s) => s.loadMs)),
                  // Load plus first chart, from the same page, so it is what a visitor waits for.
                  ...(scenario === 'load' || iterScenarios.has(scenario)
                      ? {}
                      : { totalMs: median(samples.map((s) => s.loadMs + s.renderMs)) }),
                  ...(warm && samples[0].warmMs != null ? { warmMs: median(samples.map((s) => s.warmMs)) } : {}),
                  ...(samples[0].pageErrors ? { pageErrors: samples[0].pageErrors } : {})
              };
        results.data[scenario][lib] = entry;
        const shown = entry.ms != null ? entry.ms.toFixed(1) + ' ms' : entry.status;
        console.log(
            scenario.padEnd(20),
            lib.padEnd(16),
            shown.padStart(12),
            entry.warmMs != null ? ('warm ' + entry.warmMs.toFixed(1)).padStart(12) : '',
            entry.detail ? entry.detail.split('\n')[0].slice(0, 120) : '',
            entry.pageErrors ? 'PAGE ERRORS: ' + entry.pageErrors[0].slice(0, 120) : ''
        );
    }
}

if (outFile) {
    fs.mkdirSync(path.dirname(path.resolve(here, outFile)), { recursive: true });
    fs.writeFileSync(path.resolve(here, outFile), JSON.stringify(results, null, 2));
}
await browser.close();
server.close();
