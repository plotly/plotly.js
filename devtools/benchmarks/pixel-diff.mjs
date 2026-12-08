// Pixel difference of the WebGL canvas between two builds for a few figures. It writes each canvas as a PNG.
// Run from devtools/benchmarks: node pixel-diff.mjs libs/a.min.js libs/b.min.js <outdir>
import fs from 'fs';
import { launchChrome, serve } from './cdp-chrome.mjs';
const [A, B, outdir] = process.argv.slice(2);
fs.mkdirSync(outdir, { recursive: true });
const base = await serve(8787);
const c = await launchChrome({ port: 9357 });
const figs = {
    markers10k: `(() => { let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; const x = [], y = []; for (let i = 0; i < 10000; i++) { x.push(r() + r() + r()); y.push(r() + r() + r()); } return [[{ type: 'scattergl', mode: 'markers', x, y, marker: { size: 6, opacity: 0.6 } }], {}]; })()`,
    markersBig: `(() => { let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; const x = [], y = [], c = []; for (let i = 0; i < 300; i++) { x.push(r()); y.push(r()); c.push(r()); } return [[{ type: 'scattergl', mode: 'markers', x, y, marker: { size: 18, color: c, line: { width: 2, color: '#333' } } }], {}]; })()`,
    symbols: `(() => { const x = [], y = [], sym = ['circle', 'square', 'diamond', 'cross', 'x', 'triangle-up', 'star', 'hexagon']; const ss = []; for (let i = 0; i < 64; i++) { x.push(i % 8); y.push(i >> 3); ss.push(sym[i % 8]); } return [[{ type: 'scattergl', mode: 'markers', x, y, marker: { size: 22, symbol: ss } }], {}]; })()`,
    lines: `(() => { const x = [], y = []; for (let i = 0; i < 400; i++) { x.push(i); y.push(Math.sin(i / 9) * 10 + Math.cos(i / 3)); } return [[{ type: 'scattergl', mode: 'lines', x, y, line: { width: 2 } }], {}]; })()`
};
const grab = async (build, fig) => {
    await c.navigate(`${base}/gpu-frame.html`);
    await c.evaluate(
        `new Promise((r) => { const s = document.createElement('script'); s.src = '${build}'; s.onload = r; document.head.appendChild(s); })`
    );
    return c.evaluate(`(async () => { document.body.innerHTML = '<div id="g"></div>'; const [data, layout] = ${fig};
    await Plotly.newPlot('g', data, { width: 600, height: 450, margin: { l: 40, r: 10, t: 10, b: 30 }, ...layout });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const cv = document.querySelector('.gl-canvas-context'); const gl = cv.getContext('webgl');
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight; const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let bin = ''; for (let i = 0; i < px.length; i += 8192) bin += String.fromCharCode.apply(null, px.subarray(i, i + 8192));
    return { w, h, b64: btoa(bin), png: cv.toDataURL('image/png') }; })()`);
};
for (const [name, fig] of Object.entries(figs)) {
    const a = await grab(A, fig),
        b = await grab(B, fig);
    const pa = Buffer.from(a.b64, 'base64'),
        pb = Buffer.from(b.b64, 'base64');
    let diff = 0,
        max = 0,
        sum = 0,
        nonzero = 0;
    for (let i = 0; i < pa.length; i += 4) {
        let d = 0;
        for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(pa[i + k] - pb[i + k]));
        if (pa[i + 3] || pb[i + 3]) nonzero++;
        if (d) {
            diff++;
            sum += d;
            if (d > max) max = d;
        }
    }
    console.log(
        `${name}: ${diff} of ${nonzero} drawn pixels differ (${((100 * diff) / nonzero).toFixed(1)}%), max channel difference ${max}, mean ${diff ? (sum / diff).toFixed(1) : 0}`
    );
    for (const [tag, r] of [
        ['a', a],
        ['b', b]
    ])
        fs.writeFileSync(`${outdir}/${name}-${tag}.png`, Buffer.from(r.png.split(',')[1], 'base64'));
}
await c.close();
process.exit(0);
