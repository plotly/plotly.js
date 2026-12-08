// CPU-profile one gpu-frame.html case on this machine's real GPU, in a headed Google Chrome.
// Each repetition loads a fresh page, so every run pays for context creation and shader compiles.
// It serves this folder itself on localhost:8766. --base http://localhost:8765 uses another server instead.
//
// Usage:
//   node gpu-profile.mjs [--plotly libs/plotly-current-dev.js] [--case scatter:1e3] [--reps 10]
//                        [--top 30] [--save out.cpuprofile] [--trace trace.json] [--renderer plotly-webgl] [--pan]
// --pan also pans for two seconds after the first frame, inside the profile.
//
// Use an unminified build for readable names: node build-plotly.mjs libs/plotly-current-dev.js --no-minify
// The report gives the mean per repetition of self time by module and by function, and of
// inclusive time by function. Modules come from the `// path` comments in the unminified bundle.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { arg, serve, launchChrome } from './cdp-chrome.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = arg('base') || (await serve(+arg('serve-port', 8766)));
const plotly = arg('plotly', 'libs/plotly-current-dev.js');
const [kind, nStr] = arg('case', 'scatter:1e3').split(':');
const n = +nStr;
const reps = +arg('reps', 10);
const top = +arg('top', 30);
const renderer = arg('renderer', 'plotly-webgl');
const save = arg('save');
const traceOut = arg('trace');
const pan = process.argv.includes('--pan');

// Map bundle lines to source modules.
const bundleLines = fs.readFileSync(path.join(here, plotly), 'utf8').split('\n');
const marks = [];
bundleLines.forEach((l, i) => {
    const m = l.match(/^\s*\/\/ ((?:\.\.\/)*[\w@.-]+\/\S+\.(?:js|cjs|mjs|ts|json))$/);
    if (m) marks.push([i, m[1].replace(/^(\.\.\/)+/, '')]);
});
const moduleOf = (url, line) => {
    if (!url.includes(path.basename(plotly))) return url ? path.basename(url.split('?')[0]) : '(native)';
    let lo = 0;
    let hi = marks.length - 1;
    let best = '(bundle prelude)';
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (marks[mid][0] <= line) {
            best = marks[mid][1];
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return best;
};

const chrome = await launchChrome({ port: +arg('port', 9334) });
const { send, evaluate } = chrome;
await send('Profiler.enable');
await send('Profiler.setSamplingInterval', { interval: 100 });

const runCase = (pan) => `new Promise((resolve) => {
    addEventListener('message', (e) => { if (e.data && (e.data.result || e.data.error)) resolve(e.data.result || { error: e.data.error }); });
    postMessage({ gpuBenchRun: { renderer: ${JSON.stringify(renderer)}, kind: ${JSON.stringify(kind)}, n: ${n}, pan: ${pan}, panMs: 2000 } }, '*');
})`;
const url = `${BASE}/gpu-frame.html?plotly=${encodeURIComponent(plotly)}`;

// One warm-up load so V8 code caching and the GPU shader cache are in the same state for every repetition.
await chrome.navigate(url);
const gpu = await evaluate(
    `(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(e.UNMASKED_RENDERER_WEBGL); })()`
);
if (/SwiftShader|llvmpipe/i.test(gpu)) throw new Error('No hardware GPU: ' + gpu);
console.log(`GPU: ${gpu}\ncase: ${renderer} ${kind} ${n}, ${reps} reps, bundle ${plotly}`);
await evaluate(runCase(false));

const self = new Map();
const selfMod = new Map();
const incl = new Map();
const results = [];
let lastProfile;
for (let r = 0; r < reps; r++) {
    await chrome.navigate(url);
    if (traceOut && r === reps - 1) await chrome.startTrace();
    await send('Profiler.start');
    results.push(await evaluate(runCase(pan)));
    const { profile } = await send('Profiler.stop');
    if (traceOut && r === reps - 1) await chrome.endTrace(traceOut);
    lastProfile = profile;

    const byId = new Map(profile.nodes.map((x) => [x.id, x]));
    const parent = new Map();
    for (const x of profile.nodes) for (const c of x.children || []) parent.set(c, x.id);
    const dt = new Map();
    profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (profile.timeDeltas[i] || 0) / 1000));
    const key = (x) => {
        const f = x.callFrame;
        return `${f.functionName || '(anon)'}  ${moduleOf(f.url, f.lineNumber)}:${f.lineNumber + 1}`;
    };
    for (const [id, ms] of dt) {
        const x = byId.get(id);
        const f = x.callFrame;
        if (['(idle)', '(program)', '(garbage collector)'].includes(f.functionName)) {
            self.set(f.functionName, (self.get(f.functionName) || 0) + ms);
            continue;
        }
        self.set(key(x), (self.get(key(x)) || 0) + ms);
        const mod = moduleOf(f.url, f.lineNumber);
        selfMod.set(mod, (selfMod.get(mod) || 0) + ms);
        const seen = new Set();
        for (let p = id; p != null; p = parent.get(p)) {
            const k = key(byId.get(p));
            if (seen.has(k)) continue;
            seen.add(k);
            incl.set(k, (incl.get(k) || 0) + ms);
        }
    }
}

const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
console.log(
    `jsMs median ${med(results.map((x) => x.jsMs)).toFixed(1)}  firstFrameMs median ${med(results.map((x) => x.firstFrameMs)).toFixed(1)}  (runs: ${results.map((x) => x.jsMs.toFixed(0)).join(' ')})`
);
const print = (title, m) => {
    console.log(`\n${title} (ms per rep)`);
    for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, top))
        console.log(`${(v / reps).toFixed(2).padStart(8)}  ${k}`);
};
print('self time by module', selfMod);
print('self time by function', self);
print('inclusive time by function', incl);
if (save) {
    fs.writeFileSync(save, JSON.stringify(lastProfile));
    console.log('\nprofile of the last rep:', path.resolve(save));
}
if (traceOut) console.log('trace of the last rep:', path.resolve(traceOut));
await chrome.close();
process.exit(0);
