// Measure how long a page takes to show its first plotly.js chart, for each
// way that pages load plotly.js: a plain script tag, an inlined bundle, eval,
// and app bundles that webpack, Vite and esbuild build from the npm dist file.
//
// Usage: node channels.mjs name=path/to/plotly.min.js [name=path ...] [--throttle Mbit/s]
//            [--channels a,b] [--runs 7] [--out results/channels.json]
//
// The time is from navigation start to one animation frame after the first
// `Plotly.newPlot` of a 1,000-point line resolves. `ready` is when the
// Plotly object first exists, where the channel lets the page see that.
import http from 'http';
import zlib from 'zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const work = path.join(here, 'results', 'channels-build');

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
    const i = argv.indexOf('--' + name);
    return i < 0 ? dflt : argv[i + 1];
};
const runs = +arg('runs', 7);
const variants = argv
    .filter((a, i) => a.includes('=') && !argv[i - 1]?.startsWith('--'))
    .map((a) => {
        const [name, file] = a.split('=');
        return { name, file: path.resolve(file) };
    });

// The app code that every channel runs once Plotly exists.
const APP = `
const x = [], y = [];
let v = 0;
for (let i = 0; i < 1000; i++) { v += Math.sin(i * 0.37) + Math.cos(i * 0.11); x.push(i); y.push(v); }
Plotly.newPlot('root', [{ x, y, type: 'scatter', mode: 'lines' }], { width: 1000, height: 600 })
    .then(() => requestAnimationFrame(() => setTimeout(() => { window.__done = performance.now(); })));
`;
const READY = 'window.__ready = window.__ready || performance.now();';
const page = (head, tail = '') =>
    `<!doctype html><html><head><meta charset="utf-8">${head}</head><body><div id="root"></div>${tail}</body></html>`;

// Each channel returns the HTML of its page. `v` is the variant.
const channels = {
    // <script src> in the head: parser blocking, streamed and compiled off the main thread.
    script: (v) => page(`<script src="/v/${v.name}/plotly.js"></script>`, `<script>${READY}${APP}</script>`),
    // <script defer>: also streamed, runs after parsing.
    defer: (v) =>
        page(
            `<script defer src="/v/${v.name}/plotly.js"></script><script defer src="data:text/javascript,${encodeURIComponent(READY + APP)}"></script>`
        ),
    // document.createElement('script'): what loaders, requirejs and the benchmark runner do.
    dynamic: (v) =>
        page(
            '',
            `<script>const s = document.createElement('script'); s.src = '/v/${v.name}/plotly.js'; s.onload = () => { ${READY}${APP} }; document.head.appendChild(s);</script>`
        ),
    // The whole bundle inline in the HTML: plotly.py include_plotlyjs=True, offline HTML export, Jupyter.
    inline: (v) => page(`<script>${fs.readFileSync(v.file, 'utf8')}</script>`, `<script>${READY}${APP}</script>`),
    // Indirect eval of the fetched text: some notebook front ends and loaders do this.
    eval: (v) =>
        page(
            '',
            `<script>fetch('/v/${v.name}/plotly.js').then(r => r.text()).then(t => { (0, eval)(t); ${READY}${APP} });</script>`
        ),
    // new Function(text)(): another loader pattern.
    function: (v) =>
        page(
            '',
            `<script>fetch('/v/${v.name}/plotly.js').then(r => r.text()).then(t => { new Function(t)(); ${READY}${APP} });</script>`
        ),
    // App bundles built from the npm dist file (plotly.js-dist-min), as Dash, Streamlit and React apps do.
    webpack: (v) => page('', `<script src="/v/${v.name}/webpack/app.js"></script>`),
    vite: (v) => fs.readFileSync(path.join(work, v.name, 'vite', 'index.html'), 'utf8'),
    esbuild: (v) => page('', `<script src="/v/${v.name}/esbuild/app.js"></script>`)
};
const selected = (arg('channels') || Object.keys(channels).join(',')).split(',');

// The app entry that the bundlers start from.
const ENTRY = (file) => `import Plotly from ${JSON.stringify(file)};\n${READY}\nwindow.Plotly = Plotly;\n${APP}`;

async function buildApps(v) {
    const dir = path.join(work, v.name);
    fs.mkdirSync(dir, { recursive: true });
    const entry = path.join(dir, 'entry.js');
    fs.writeFileSync(entry, ENTRY(v.file));

    if (selected.includes('webpack')) {
        const webpack = require('webpack');
        await new Promise((resolve, reject) =>
            webpack(
                {
                    mode: 'production',
                    entry,
                    output: { path: path.join(dir, 'webpack'), filename: 'app.js' },
                    performance: { hints: false },
                    stats: 'errors-only'
                },
                (err, stats) => (err || stats.hasErrors() ? reject(err || stats.toString()) : resolve())
            )
        );
    }
    if (selected.includes('vite')) {
        const { build } = await import('vite');
        const root = path.join(dir, 'vite-src');
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, 'main.js'), ENTRY(v.file));
        fs.writeFileSync(path.join(root, 'index.html'), page('<script type="module" src="./main.js"></script>'));
        await build({
            root,
            base: `/v/${v.name}/vite/`,
            logLevel: 'error',
            build: { outDir: path.join(dir, 'vite'), emptyOutDir: true, chunkSizeWarningLimit: 1e9 }
        });
    }
    if (selected.includes('esbuild')) {
        const esbuild = require('esbuild');
        await esbuild.build({
            entryPoints: [entry],
            outfile: path.join(dir, 'esbuild', 'app.js'),
            bundle: true,
            minify: true,
            format: 'iife',
            logLevel: 'error'
        });
    }
}

// --throttle <Mbit/s> emulates a network with that download speed and 20 ms latency.
const throttle = +arg('throttle', 0);
const gzipCache = new Map();
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const m = url.pathname.match(/^\/v\/([^/]+)\/(.*)$/);
    let body;
    let file;
    let type = 'text/javascript';
    if (url.pathname === '/page') {
        const v = variants.find((x) => x.name === url.searchParams.get('v'));
        body = channels[url.searchParams.get('c')](v);
        type = 'text/html';
    } else if (m) {
        const v = variants.find((x) => x.name === m[1]);
        const p = m[2] === 'plotly.js' ? v.file : path.join(work, v.name, m[2]);
        if (!fs.existsSync(p)) {
            res.writeHead(404);
            return res.end();
        }
        body = fs.readFileSync(p);
        file = p;
        if (p.endsWith('.html')) type = 'text/html';
    } else {
        res.writeHead(404);
        return res.end();
    }
    // Cacheable, so that repeat visits can use the HTTP cache and V8's code cache.
    const headers = { 'Content-Type': type, 'Cache-Control': 'max-age=3600' };
    // With --throttle, send gzip like a CDN does. Compress once per file, before timing starts.
    if (throttle && /gzip/.test(req.headers['accept-encoding'] || '')) {
        const key = file || body;
        if (!gzipCache.has(key)) gzipCache.set(key, zlib.gzipSync(body));
        body = gzipCache.get(key);
        headers['Content-Encoding'] = 'gzip';
    }
    res.writeHead(200, headers);
    res.end(body);
});
await new Promise((r) => server.listen(0, r));
const base = 'http://127.0.0.1:' + server.address().port;

// Minifiers rewrite the UMD wrapper in different ways, so the timings, not the
// text of the output, show whether a bundle kept the eager compile.
const out = { date: new Date().toISOString(), runs, data: {} };
for (const v of variants) await buildApps(v);

const browser = await chromium.launch({
    args: [
        '--disable-gpu-vsync',
        '--disable-frame-rate-limit',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader'
    ]
});
const median = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return s[s.length >> 1];
};

async function visit(context, url) {
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    if (throttle) {
        const cdp = await context.newCDPSession(p);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 20,
            downloadThroughput: (throttle * 1e6) / 8,
            uploadThroughput: (throttle * 1e6) / 8
        });
    }
    await p.goto(url);
    try {
        await p.waitForFunction(() => window.__done || null, null, { timeout: 30000 });
    } catch (e) {
        throw new Error('timeout on ' + url + ': ' + (errors.join('; ') || 'no page error'));
    }
    const r = await p.evaluate(() => ({ ready: window.__ready, done: window.__done }));
    await p.close();
    if (errors.length) r.errors = errors;
    return r;
}

for (const c of selected) {
    for (const v of variants) {
        const url = `${base}/page?c=${c}&v=${v.name}`;
        const first = [];
        const repeat = [];
        let failed;
        for (let i = 0; i < runs && !failed; i++) {
            const context = await browser.newContext();
            try {
                first.push(await visit(context, url));
                // A third visit is the first one that can use V8's code cache.
                if (c === 'script' || c === 'webpack' || c === 'vite') {
                    await visit(context, url);
                    repeat.push(await visit(context, url));
                }
            } catch (e) {
                failed = e.message;
            }
            await context.close();
        }
        if (failed) {
            (out.data[c] ||= {})[v.name] = { failed };
            console.log(c.padEnd(9), v.name.padEnd(12), 'FAILED', failed);
            continue;
        }
        const errs = first.flatMap((r) => r.errors || []);
        const row = {
            ready: median(first.map((r) => r.ready)),
            done: median(first.map((r) => r.done)),
            ...(repeat.length ? { repeatDone: median(repeat.map((r) => r.done)) } : {}),
            ...(errs.length ? { errors: [...new Set(errs)] } : {})
        };
        (out.data[c] ||= {})[v.name] = row;
        console.log(
            c.padEnd(9),
            v.name.padEnd(12),
            'ready',
            row.ready.toFixed(1).padStart(7),
            'done',
            row.done.toFixed(1).padStart(7),
            row.repeatDone != null ? 'repeat visit done ' + row.repeatDone.toFixed(1) : '',
            errs.length ? 'ERRORS ' + errs[0] : ''
        );
    }
}
await browser.close();
server.close();
if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(out, null, 1));
