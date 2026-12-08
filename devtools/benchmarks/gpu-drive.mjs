// Drive gpu.html in a headed Google Chrome on this machine's real GPU, with no npm dependencies.
// It talks to Chrome over the DevTools protocol with the WebSocket client built into Node 22.
// Serve this folder first: python3 -m http.server 8765 --bind 127.0.0.1
//
// Usage:
//   node gpu-drive.mjs [--plotly libs/x.min.js] [--preset quick|full] [--cases scatter:1e3,line:1e6]
//                      [--runs 5] [--libs plotly-webgl,chartjs] [--out results.json] [--trace trace.json]
//
// --cases makes a custom preset. --trace records a Chrome trace of the whole run with GPU process events;
// open it in the DevTools Performance panel or https://ui.perfetto.dev.
// Chrome runs with a throwaway profile and with background throttling off, so a covered window still paints.
// The display must stay awake: the script runs `caffeinate -d` while it works.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const arg = (name, def) => {
    const i = process.argv.indexOf('--' + name);
    return i > 0 ? process.argv[i + 1] : def;
};
const CHROME = arg('chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const BASE = arg('base', 'http://localhost:8765');
const PORT = +arg('port', 9333);
const plotly = arg('plotly');
const preset = arg('preset', 'quick');
const cases = arg('cases');
const runs = arg('runs', '5');
const libs = arg('libs');
const out = arg('out');
const traceOut = arg('trace');

const TRACE_CATEGORIES = [
    'devtools.timeline',
    'disabled-by-default-devtools.timeline',
    'disabled-by-default-devtools.timeline.frame',
    'disabled-by-default-devtools.screenshot',
    'v8.execute',
    'disabled-by-default-v8.cpu_profiler',
    'blink',
    'cc',
    'gpu',
    'disabled-by-default-gpu.service',
    'disabled-by-default-gpu.device',
    'viz',
    'toplevel',
    'webgl'
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-drive-'));
const caffeinate = spawn('caffeinate', ['-d'], { stdio: 'ignore' });
const chrome = spawn(
    CHROME,
    [
        `--remote-debugging-port=${PORT}`,
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--window-size=1280,1000',
        'about:blank'
    ],
    { stdio: 'ignore' }
);
const cleanup = () => {
    chrome.kill();
    caffeinate.kill();
};
process.on('exit', cleanup);
const shutdown = async (code) => {
    const exited = new Promise((r) => chrome.once('exit', r));
    cleanup();
    await Promise.race([exited, sleep(5000)]);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    process.exit(code);
};
process.on('SIGINT', () => process.exit(130));

async function json(p) {
    for (let i = 0; i < 100; i++) {
        try {
            return await (await fetch(`http://127.0.0.1:${PORT}${p}`)).json();
        } catch {
            await sleep(100);
        }
    }
    throw new Error('Chrome did not open the DevTools port');
}

// A small CDP client with flat sessions.
const { webSocketDebuggerUrl } = await json('/json/version');
const ws = new WebSocket(webSocketDebuggerUrl);
await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
let nextId = 1;
const pending = new Map();
const listeners = [];
ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
        const { resolve, reject } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
    } else for (const l of listeners) l(m);
};
const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
const once = (method) => new Promise((r) => listeners.push((m) => m.method === method && r(m.params)));

const { targetInfos } = await send('Target.getTargets');
const page = targetInfos.find((t) => t.type === 'page');
const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
};
await send('Page.enable', {}, sessionId);

const url = `${BASE}/gpu.html${plotly ? '?plotly=' + encodeURIComponent(plotly) : ''}`;
const loaded = once('Page.loadEventFired');
await send('Page.navigate', { url }, sessionId);
await loaded;
await evaluate(
    `new Promise((r) => { const t = setInterval(() => { if (gpuBenchState.env.gpu) { clearInterval(t); r(); } }, 50); })`
);
const env = await evaluate('gpuBenchState.env');
console.log(
    `GPU: ${env.gpu}, ${env.refreshHz} Hz, plotly ${env.libs.plotly}, ${env.userAgent.match(/Chrome\/[\d.]+/)}`
);
if (/SwiftShader|llvmpipe|no WebGL/i.test(env.gpu)) throw new Error('No hardware GPU: ' + env.gpu);

await evaluate(`(() => {
    const G = GpuBench, sel = document.getElementById('preset');
    const cases = ${JSON.stringify(cases || null)};
    if (cases) {
        G.CASES.custom = cases.split(',').map((c) => { const [k, n] = c.split(':'); return [k, +n]; });
        sel.add(new Option('custom', 'custom'));
        sel.value = 'custom';
    } else sel.value = ${JSON.stringify(preset)};
    const runs = document.getElementById('runs');
    if (![...runs.options].some((o) => o.value === ${JSON.stringify(runs)})) runs.add(new Option(${JSON.stringify(runs)}));
    runs.value = ${JSON.stringify(runs)};
    const libs = ${JSON.stringify(libs ? libs.split(',') : null)};
    if (libs) for (const i of document.querySelectorAll('#libs input')) i.checked = libs.includes(i.value);
})()`);

if (traceOut) {
    await send('Tracing.start', {
        transferMode: 'ReturnAsStream',
        traceConfig: { includedCategories: TRACE_CATEGORIES }
    });
}
const t0 = Date.now();
await evaluate(`document.getElementById('run').click()`);
let last = '';
for (;;) {
    await sleep(500);
    const s = await evaluate(
        `[document.getElementById('status').dataset.state, document.getElementById('status').textContent]`
    );
    if (s[1] !== last) process.stdout.write(`\r${s[1].slice(0, 100).padEnd(100)}`);
    last = s[1];
    if (s[0] === 'done') break;
}
console.log(`\nfinished in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

if (traceOut) {
    const complete = once('Tracing.tracingComplete');
    await send('Tracing.end');
    const { stream } = await complete;
    const fd = fs.openSync(traceOut, 'w');
    for (;;) {
        const r = await send('IO.read', { handle: stream, size: 1 << 20 });
        fs.writeSync(fd, r.base64Encoded ? Buffer.from(r.data, 'base64') : r.data);
        if (r.eof) break;
    }
    fs.closeSync(fd);
    await send('IO.close', { handle: stream });
    console.log('trace:', path.resolve(traceOut));
}

const result = JSON.parse(await evaluate(`document.getElementById('json').textContent`));
result.plotlyBuild = plotly || 'libs/plotly-current.min.js';
for (const r of result.results.filter((x) => !x.skipped)) {
    console.log(
        `${r.renderer.padEnd(15)} ${r.kind.padEnd(8)} ${String(r.n).padStart(8)}  ` +
            (r.error
                ? r.error
                : `first ${r.firstFrameMs} ms  js ${r.jsMs} ms  pan ${r.panFps} fps (js ${r.panJsMs} ms)`)
    );
}
if (out) {
    fs.writeFileSync(out, JSON.stringify(result, null, 1));
    console.log('results:', path.resolve(out));
}
ws.close();
await shutdown(0);
