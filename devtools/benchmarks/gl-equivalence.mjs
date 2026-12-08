// Check that two plotly.js builds draw the WebGL image mocks identically on this machine's real GPU,
// also after interactions. For each mock, both builds run the same steps: draw, pan, switch to select
// mode, a box selection with the mouse, a pan during the selection, a double click to clear it, back to
// zoom mode, a pan, then `selectedpoints` set and cleared. After each step the script reads the pixels
// of every WebGL canvas and compares a hash of them.
//
// Usage: node gl-equivalence.mjs <buildA> <buildB> [--filter regex] [--print]
// --print lists the hash of every step, to check that the steps change the picture.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { arg, serve, launchChrome } from './cdp-chrome.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const mocksDir = path.resolve(here, '../../test/image/mocks');
const [buildA, buildB] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--filter');
const filter = new RegExp(arg('filter', '^gl2d_'));
const BASE = arg('base') || (await serve(+arg('serve-port', 8768)));

const mocks = fs
    .readdirSync(mocksDir)
    .filter((f) => f.endsWith('.json') && filter.test(f))
    .sort();

const chrome = await launchChrome({ port: +arg('port', 9338) });
const { evaluate, send } = chrome;

const hashCanvases = `(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out = [];
    for (const c of document.querySelectorAll('#root canvas')) {
        if (!c.width || !c.height) { out.push('empty'); continue; }
        const t = document.createElement('canvas');
        t.width = c.width; t.height = c.height;
        const ctx = t.getContext('2d');
        ctx.drawImage(c, 0, 0);
        const d = ctx.getImageData(0, 0, t.width, t.height).data;
        let h = 2166136261, lit = 0;
        for (let i = 0; i < d.length; i++) { h = Math.imul(h ^ d[i], 16777619); }
        for (let i = 3; i < d.length; i += 4) if (d[i]) lit++;
        out.push((h >>> 0).toString(16) + ':' + lit);
    }
    return out.join(',');
})()`;

async function steps(build, mock) {
    await chrome.navigate(`${BASE}/gpu-frame.html?plotly=${encodeURIComponent(build)}`);
    await evaluate(
        `new Promise((r, j) => { const s = document.createElement('script'); s.src = ${JSON.stringify(build)}; s.onload = r; s.onerror = j; document.head.appendChild(s); })`
    );
    const fig = JSON.parse(fs.readFileSync(path.join(mocksDir, mock), 'utf8'));
    const out = {};
    const snap = async (name) => (out[name] = await evaluate(hashCanvases));
    const run = (js) => evaluate(`(async () => { const gd = document.getElementById('root'); ${js} })()`);
    await run(`document.getElementById('root').style.cssText = 'width:700px;height:450px';
        const fig = ${JSON.stringify(fig)};
        fig.layout = Object.assign({}, fig.layout, { width: 700, height: 450 });
        await Plotly.newPlot(gd, fig.data, fig.layout, { plotGlPixelRatio: 1 });`);
    await snap('draw');
    const panBy = (f) =>
        run(`const xa = gd._fullLayout.xaxis; if (!xa || xa.type === 'category' || xa.type === 'multicategory') return;
            const r = xa.range.map(Number); if (r.some(isNaN)) return; const w = r[1] - r[0];
            await Plotly.relayout(gd, { 'xaxis.range': [r[0] + ${f} * w, r[1] + ${f} * w] });`);
    await panBy(0.1);
    await snap('pan');
    await run(`await Plotly.relayout(gd, { dragmode: 'select' });`);
    await snap('select mode');
    const box = await run(
        `const d = gd.querySelector('.nsewdrag'); if (!d) return null; const b = d.getBoundingClientRect(); return [b.left, b.top, b.width, b.height];`
    );
    if (box) {
        const [l, t, w, h] = box;
        const mouse = async (type, x, y, extra = {}) =>
            send('Input.dispatchMouseEvent', {
                type,
                x,
                y,
                button: 'left',
                buttons: type === 'mouseReleased' ? 0 : 1,
                clickCount: 1,
                ...extra
            });
        await mouse('mouseMoved', l + w * 0.3, t + h * 0.3, { buttons: 0 });
        await mouse('mousePressed', l + w * 0.3, t + h * 0.3);
        for (let i = 1; i <= 5; i++) await mouse('mouseMoved', l + w * (0.3 + 0.08 * i), t + h * (0.3 + 0.08 * i));
        await mouse('mouseReleased', l + w * 0.7, t + h * 0.7);
        await snap('box select');
        await panBy(-0.05);
        await snap('pan while selected');
        for (const clickCount of [1, 2]) {
            await mouse('mousePressed', l + w * 0.5, t + h * 0.5, { clickCount });
            await mouse('mouseReleased', l + w * 0.5, t + h * 0.5, { clickCount });
        }
        await new Promise((r) => setTimeout(r, 400));
        await snap('double click');
    }
    await run(`await Plotly.relayout(gd, { dragmode: 'zoom' });`);
    await snap('zoom mode');
    await panBy(0.05);
    await snap('pan again');
    await run(`await Plotly.restyle(gd, { selectedpoints: [[0, 1, 2, 3, 4]] });`);
    await snap('selectedpoints');
    await run(`await Plotly.restyle(gd, { selectedpoints: [null] });`);
    await snap('selectedpoints cleared');
    await panBy(0.05);
    await snap('pan after clear');
    return out;
}

let same = 0;
let diff = 0;
let errors = 0;
for (const mock of mocks) {
    try {
        const a = await steps(buildA, mock);
        const b = await steps(buildB, mock);
        if (process.argv.includes('--print')) {
            // How many distinct pictures the steps made, to show that the steps change the plot.
            console.log(`${mock}: ${new Set(Object.values(a)).size} distinct of ${Object.keys(a).length} steps`);
            for (const k in a) console.log(`    ${k.padEnd(24)} ${a[k]}`);
        }
        const bad = Object.keys(a).filter((k) => a[k] !== b[k]);
        if (bad.length) {
            diff++;
            console.log(`DIFF  ${mock}: ${bad.map((k) => `${k} [${a[k]}] vs [${b[k]}]`).join('; ')}`);
        } else same++;
    } catch (e) {
        errors++;
        console.log(`ERROR ${mock}: ${String(e.message).split('\n')[0]}`);
    }
}
console.log(`\n${same} identical, ${diff} different, ${errors} errors, out of ${mocks.length} mocks`);
await chrome.close();
process.exit(diff ? 1 : 0);
