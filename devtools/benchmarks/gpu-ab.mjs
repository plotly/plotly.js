// Compare plotly.js builds on this machine's real GPU, in a headed Google Chrome.
// Builds take turns in rounds (A B A B ...), so a laptop that heats up slows every build the same way.
// Every run loads a fresh gpu-frame.html, as the GPU page does. The last run of each round also pans.
//
// Usage:
//   node gpu-ab.mjs --builds libs/a.min.js,libs/b.min.js [--cases scatter:1e3,scatter:1e6]
//                   [--runs 5] [--rounds 3] [--renderer plotly-webgl] [--out ab.json] [--gpu-sync]
// --gpu-sync waits for the GPU after the draw and after each pan step (see gpu-frame.html).
// It adds the gpu column: the draw call plus the wait for the GPU.
import fs from 'fs';
import path from 'path';
import { arg, serve, launchChrome } from './cdp-chrome.mjs';

const BASE = arg('base') || (await serve(+arg('serve-port', 8767)));
const builds = arg('builds', 'libs/plotly-current.min.js').split(',');
const cases = arg('cases', 'scatter:1e3,scatter:1e5,scatter:1e6,line:1e6')
    .split(',')
    .map((c) => {
        const [kind, n] = c.split(':');
        return { kind, n: +n };
    });
const runs = +arg('runs', 5);
const rounds = +arg('rounds', 3);
const renderer = arg('renderer', 'plotly-webgl');
const out = arg('out');
const gpuSync = process.argv.includes('--gpu-sync');

const chrome = await launchChrome({ port: +arg('port', 9336) });
const { evaluate } = chrome;
const runOnce = async (plotly, c, pan) => {
    await chrome.navigate(`${BASE}/gpu-frame.html?plotly=${encodeURIComponent(plotly)}`);
    return evaluate(`new Promise((resolve) => {
        addEventListener('message', (e) => { if (e.data && (e.data.result || e.data.error)) resolve(e.data.result || { error: e.data.error }); });
        postMessage({ gpuBenchRun: { renderer: ${JSON.stringify(renderer)}, kind: '${c.kind}', n: ${c.n}, pan: ${pan}, panMs: 2000, gpuSync: ${gpuSync} } }, '*');
    })`);
};

const gpu = await evaluate(
    `(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(e.UNMASKED_RENDERER_WEBGL); })()`
);
if (/SwiftShader|llvmpipe/i.test(gpu)) throw new Error('No hardware GPU: ' + gpu);
const ua = await evaluate('navigator.userAgent');
console.log(`GPU: ${gpu}, ${ua.match(/Chrome\/[\d.]+/)}, ${renderer}, ${runs} runs x ${rounds} rounds${gpuSync ? ', GPU sync' : ''}`);

const raw = {};
for (const b of builds) await runOnce(b, { kind: 'scatter', n: 1e4 }, false); // warm-up
for (let r = 0; r < rounds; r++) {
    for (const c of cases) {
        for (const b of builds) {
            const k = `${b}|${c.kind}|${c.n}`;
            raw[k] ||= [];
            for (let i = 0; i < runs; i++) {
                const res = await runOnce(b, c, i === runs - 1);
                if (res.error) throw new Error(`${k}: ${res.error}`);
                raw[k].push(res);
            }
        }
        process.stdout.write(`\rround ${r + 1} of ${rounds}: ${c.kind} ${c.n} done`.padEnd(60));
    }
}
console.log('');

const med = (a) => {
    const s = a.filter((v) => v != null).sort((x, y) => x - y);
    return s.length ? s[s.length >> 1] : null;
};
const rows = [];
for (const c of cases) {
    console.log(`\n${c.kind} ${c.n}`);
    for (const b of builds) {
        const rs = raw[`${b}|${c.kind}|${c.n}`];
        const row = {
            build: b,
            kind: c.kind,
            n: c.n,
            jsMs: med(rs.map((x) => x.jsMs)),
            firstFrameMs: med(rs.map((x) => x.firstFrameMs)),
            gpuDoneMs: med(rs.map((x) => x.gpuDoneMs)),
            panFps: med(rs.map((x) => x.panFps)),
            panJsMs: med(rs.map((x) => x.panJsMs)),
            runs: rs.length
        };
        rows.push(row);
        console.log(
            `  ${b.padEnd(36)} js ${row.jsMs.toFixed(1).padStart(6)}  first ${row.firstFrameMs.toFixed(1).padStart(6)}${gpuSync ? `  gpu ${row.gpuDoneMs.toFixed(1).padStart(6)}` : ''}  pan ${row.panFps.toFixed(1).padStart(5)} fps (js ${row.panJsMs.toFixed(1)})  n=${row.runs}`
        );
    }
}
if (out) {
    fs.writeFileSync(
        out,
        JSON.stringify({ date: new Date().toString(), gpu, userAgent: ua, renderer, runs, rounds, gpuSync, rows, raw }, null, 1)
    );
    console.log('\nresults:', path.resolve(out));
}
await chrome.close();
process.exit(0);
