// CPU-profile one scenario for one plotly bundle and print the hottest functions.
//
// Usage: node profile.mjs <bundle path relative to this folder> <scenario> [--top 40] [--save out.cpuprofile]
// Use an unminified bundle (libs/plotly-dev.js) to get readable names.
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const [bundle, scenario] = process.argv.slice(2);
const topIdx = process.argv.indexOf('--top');
const top = topIdx > 0 ? Number(process.argv[topIdx + 1]) : 40;
const saveIdx = process.argv.indexOf('--save');
const save = saveIdx > 0 ? process.argv[saveIdx + 1] : null;

const server = http.createServer((req, res) => {
    const p = path.join(here, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(here) || !fs.existsSync(p)) {
        res.writeHead(404);
        return res.end();
    }
    res.writeHead(200, { 'Cache-Control': 'no-store' });
    fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = 'http://127.0.0.1:' + server.address().port + '/';

const browser = await chromium.launch({
    args: [
        '--disable-gpu-vsync',
        '--disable-frame-rate-limit',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader'
    ]
});
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
await cdp.send('Profiler.start');
await page.goto(base + 'runner.html?' + new URLSearchParams({ lib: 'plotly', scenario, scripts: bundle }));
const result = await page.evaluate(() => window.__done);
const { profile } = await cdp.send('Profiler.stop');
console.log('result', JSON.stringify(result));
if (save) fs.writeFileSync(save, JSON.stringify(profile));

// self time per function
const dt = {};
const ids = profile.samples;
for (let i = 0; i < ids.length; i++) dt[ids[i]] = (dt[ids[i]] || 0) + (profile.timeDeltas[i] || 0);
const byNode = new Map(profile.nodes.map((n) => [n.id, n]));
const self = new Map();
const total = new Map();
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
function key(n) {
    const f = n.callFrame;
    return (f.functionName || '(anon)') + ' ' + path.basename(f.url || '') + ':' + (f.lineNumber + 1);
}
for (const n of profile.nodes) {
    const t = dt[n.id] || 0;
    if (!t) continue;
    const k = key(n);
    self.set(k, (self.get(k) || 0) + t);
    // inclusive time: add to each distinct ancestor key once
    const seen = new Set();
    let cur = n.id;
    while (cur != null) {
        const kk = key(byNode.get(cur));
        if (!seen.has(kk)) {
            seen.add(kk);
            total.set(kk, (total.get(kk) || 0) + t);
        }
        cur = parent.get(cur);
    }
}
const fmt = (m) =>
    [...m.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, top)
        .map(([k, v]) => (v / 1000).toFixed(1).padStart(8) + ' ms  ' + k)
        .join('\n');
console.log('\n--- self time ---\n' + fmt(self));
console.log('\n--- inclusive time ---\n' + fmt(total));
// --callers <name>: inclusive time of each call path into functions named <name>
const callersIdx = process.argv.indexOf('--callers');
if (callersIdx > 0) {
    const want = process.argv[callersIdx + 1];
    const paths = new Map();
    for (const n of profile.nodes) {
        if (n.callFrame.functionName !== want) continue;
        // inclusive time of this node
        let t = 0;
        const stack = [n.id];
        while (stack.length) {
            const id = stack.pop();
            t += dt[id] || 0;
            for (const c of byNode.get(id).children || []) stack.push(c);
        }
        const chain = [];
        let cur = parent.get(n.id);
        while (cur != null && chain.length < 4) {
            chain.push(key(byNode.get(cur)));
            cur = parent.get(cur);
        }
        const k = chain.join(' < ');
        paths.set(k, (paths.get(k) || 0) + t);
    }
    console.log('\n--- callers of ' + want + ' ---\n' + fmt(paths));
}
await browser.close();
server.close();
