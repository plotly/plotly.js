// Drive gpu.html in a headed Google Chrome on this machine's real GPU, with no npm dependencies.
// It serves this folder itself on localhost:8766. --base http://localhost:8765 uses another server instead.
//
// Usage:
//   node gpu-drive.mjs [--plotly libs/x.min.js] [--preset quick|full] [--cases scatter:1e3,line:1e6]
//                      [--runs 5] [--libs plotly-webgl,chartjs] [--out results.json] [--trace trace.json]
//
// --cases makes a custom preset. --trace records a Chrome trace of the whole run with GPU process events;
// open it in the DevTools Performance panel or https://ui.perfetto.dev.
import path from 'path';
import fs from 'fs';
import { arg, serve, launchChrome, sleep } from './cdp-chrome.mjs';

const BASE = arg('base') || (await serve(+arg('serve-port', 8766)));
const plotly = arg('plotly');
const preset = arg('preset', 'quick');
const cases = arg('cases');
const runs = arg('runs', '5');
const libs = arg('libs');
const out = arg('out');
const traceOut = arg('trace');

const chrome = await launchChrome({ port: +arg('port', 9333) });
const { evaluate } = chrome;

await chrome.navigate(`${BASE}/gpu.html${plotly ? '?plotly=' + encodeURIComponent(plotly) : ''}`);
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

if (traceOut) await chrome.startTrace();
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
    await chrome.endTrace(traceOut);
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
await chrome.close();
process.exit(0);
