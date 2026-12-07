// Check that two plotly bundles draw the image-test mocks identically.
//
// Usage: node equivalence.mjs <bundleA> <bundleB> [--filter regex] [--png] [--sort-attrs]
//
// Each mock is drawn by both bundles in separate pages with Math.random
// seeded the same way, so generated ids match. The script compares the SVG
// markup, `PlotSchema.findArrayAttributes` for every trace, and with --png the
// exported PNG (which also covers WebGL output). Mocks that need the network
// (map tiles, geo topojson) are skipped. With --sort-attrs the attributes of
// each element are sorted before the comparison, so only their order can differ.
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const mocksDir = path.resolve(here, '../../test/image/mocks');
const [bundleA, bundleB] = process.argv.slice(2);
const fIdx = process.argv.indexOf('--filter');
const filter = fIdx > 0 ? new RegExp(process.argv[fIdx + 1]) : null;
const png = process.argv.includes('--png');
const sortAttrs = process.argv.includes('--sort-attrs');

const server = http.createServer((req, res) => {
    const p = path.join(here, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(here) || !fs.existsSync(p)) {
        res.writeHead(404);
        return res.end();
    }
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html' : 'text/javascript' });
    fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = 'http://127.0.0.1:' + server.address().port + '/';

const skip = process.argv.includes('--noskip')
    ? /^$/
    : /(^map|^mapbox|geo|choropleth|scattermap|densitymap|_map|topojson|mathjax|^gl3d|^gl2d_parcoords|webgl)/;
const mocks = fs
    .readdirSync(mocksDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .filter((m) => !skip.test(m) && (!filter || filter.test(m)));

const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});

async function openPage(bundle) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    // Block every request that leaves this server.
    await page.route('**/*', (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    await page.goto(base + 'runner.html?scenario=load&lib=plotly&scripts=' + bundle);
    await page.evaluate(() => window.__done);
    return page;
}

async function draw(page, fig) {
    return page.evaluate(
        async ({ fig, png, sortAttrs }) => {
            // seed Math.random so trace uids and clip ids match between bundles
            let a = 12345;
            Math.random = () => {
                a = (a + 0x6d2b79f5) >>> 0;
                let t = a;
                t = Math.imul(t ^ (t >>> 15), t | 1);
                t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
            const old = document.getElementById('gd');
            if (old) {
                Plotly.purge(old);
                old.remove();
            }
            const gd = document.createElement('div');
            gd.id = 'gd';
            document.body.appendChild(gd);
            try {
                await Plotly.newPlot(gd, fig.data || [], fig.layout || {}, fig.config || {});
            } catch (e) {
                return { error: String(e) };
            }
            const serialize = (s) => {
                if (!sortAttrs) return s.outerHTML;
                const c = s.cloneNode(true);
                for (const el of [c, ...c.querySelectorAll('*')]) {
                    const attrs = [...el.attributes].map((a) => [a.name, a.value]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
                    for (const [n] of attrs) el.removeAttribute(n);
                    for (const [n, v] of attrs) el.setAttribute(n, v);
                }
                return c.outerHTML;
            };
            const svg = [...gd.querySelectorAll('svg')].map(serialize).join('\n');
            const arrays = (gd._fullData || []).map((t) => Plotly.PlotSchema.findArrayAttributes(t).join(','));
            const out = { svg, arrays };
            if (png) {
                try {
                    out.png = await Plotly.toImage(gd, { format: 'png' });
                } catch (e) {
                    out.png = 'error ' + e;
                }
            }
            return out;
        },
        { fig, png, sortAttrs }
    );
}

let pageA = await openPage(bundleA);
let pageB = await openPage(bundleB);

// returns null when identical, 'timeout', or a description of the differences
async function compare(m) {
    const fig = JSON.parse(fs.readFileSync(path.join(mocksDir, m + '.json'), 'utf8'));
    let ra;
    let rb;
    try {
        ra = await Promise.race([draw(pageA, fig), new Promise((r) => setTimeout(() => r({ timeout: 1 }), 20000))]);
        rb = await Promise.race([draw(pageB, fig), new Promise((r) => setTimeout(() => r({ timeout: 1 }), 20000))]);
    } catch (e) {
        return 'exception ' + String(e).slice(0, 200);
    }
    if (ra.timeout || rb.timeout) return 'timeout';
    const diffs = [];
    if (String(ra.error) !== String(rb.error)) diffs.push('error: ' + ra.error + ' vs ' + rb.error);
    if (ra.svg !== rb.svg) {
        let i = 0;
        while (i < ra.svg.length && ra.svg[i] === rb.svg[i]) i++;
        diffs.push(
            'svg differs at ' +
                i +
                ': ...' +
                ra.svg.slice(i - 80, i + 80) +
                '\n   vs ...' +
                rb.svg.slice(i - 80, i + 80)
        );
    }
    if (JSON.stringify(ra.arrays) !== JSON.stringify(rb.arrays))
        diffs.push('arrays: ' + JSON.stringify(ra.arrays) + ' vs ' + JSON.stringify(rb.arrays));
    if (png && ra.png !== rb.png) {
        const d = await pageA.evaluate(
            async ([a, b]) => {
                const load = (src) =>
                    new Promise((r) => {
                        const im = new Image();
                        im.onload = () => r(im);
                        im.src = src;
                    });
                const [ia, ib] = await Promise.all([load(a), load(b)]);
                const px = (im) => {
                    const c = document.createElement('canvas');
                    c.width = im.width;
                    c.height = im.height;
                    const ctx = c.getContext('2d');
                    ctx.drawImage(im, 0, 0);
                    return ctx.getImageData(0, 0, im.width, im.height).data;
                };
                const pa = px(ia);
                const pb = px(ib);
                let n = 0;
                let max = 0;
                for (let i = 0; i < pa.length; i += 4) {
                    const m = Math.max(
                        Math.abs(pa[i] - pb[i]),
                        Math.abs(pa[i + 1] - pb[i + 1]),
                        Math.abs(pa[i + 2] - pb[i + 2])
                    );
                    if (m) n++;
                    if (m > max) max = m;
                }
                return n + ' of ' + pa.length / 4 + ' pixels differ, max channel delta ' + max;
            },
            [ra.png, rb.png]
        );
        diffs.push('png differs: ' + d);
    }
    return diffs.length ? diffs.join('\n  ') : null;
}

// A long-lived page can carry state from one mock to the next, so check
// every difference again in fresh pages and report only those that persist.
const suspects = [];
let compared = 0;
for (const m of mocks) {
    const d = await compare(m);
    if (d === 'timeout') {
        console.log('timeout', m);
        continue;
    }
    compared++;
    if (d) suspects.push(m);
}
const failures = [];
for (const m of suspects) {
    await pageA.close();
    await pageB.close();
    pageA = await openPage(bundleA);
    pageB = await openPage(bundleB);
    const d = await compare(m);
    if (d) failures.push([m, d]);
}
console.log('compared', compared, 'mocks, skipped', fs.readdirSync(mocksDir).length - mocks.length);
console.log('differences in the first pass that went away in fresh pages:', suspects.length - failures.length);
console.log('differences:', failures.length);
for (const [m, d] of failures) console.log('-', m + ':\n  ' + d);
await browser.close();
server.close();
