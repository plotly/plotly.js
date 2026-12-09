// Renders the video: compose.html draws each frame from the takes of record.mjs and curves.json, a
// Chrome screenshot catches it, and ffmpeg encodes the frames to video/out/plotly-before-after.mp4.
// node video/render.mjs [--from seconds] [--to seconds] [--fps 30]
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { launchChrome, serve, arg } from '../cdp-chrome.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fps = +arg('fps', 30);
const out = path.join(here, 'out');
const framesDir = path.join(out, 'frames');

// The takes of record.mjs
const takes = {};
const recDir = path.join(out, 'rec');
for (const scene of fs.existsSync(recDir) ? fs.readdirSync(recDir) : []) {
    for (const side of ['before', 'after']) {
        const meta = path.join(recDir, scene, side, 'meta.json');
        if (fs.existsSync(meta)) (takes[scene] ||= {})[side] = JSON.parse(fs.readFileSync(meta, 'utf8'));
    }
}
const { curves } = JSON.parse(fs.readFileSync(path.join(here, 'curves.json'), 'utf8'));

// The end card: numbers from the takes in this video
const fmt = (ms) =>
    ms < 10 ? ms.toFixed(1) + ' ms' : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s';
const mark = (take, key) => take.marks[key] - take.marks.t0;
const frames = (take, a, b) => take.frames.filter((f) => f.ts > take.marks.t0 + a && f.ts <= take.marks.t0 + b).length;
const summary = [];
const row = (id, k, f) => {
    const t = takes[id];
    if (t && t.after) summary.push({ k, before: t.before ? f(t.before) : 'not tried', after: f(t.after) });
};
const avgFps = (t) => {
    const v = frames(t, 0, mark(t, 'active')) / (mark(t, 'active') / 1000);
    return (v > 0 && v < 9.95 ? v.toFixed(1) : Math.round(v)) + ' fps';
};
row('cs1m', '1M points on a colorscale', (t) => fmt(mark(t, 'full')));
row('m10', '10M points, first picture', (t) => fmt(mark(t, 'picture')));
row('line10', '10M point line', (t) => fmt(mark(t, 'full')));
row('pc100k', 'Parcoords, 100k lines', (t) => fmt(mark(t, 'full')));
row('svg10k', 'SVG: 10k markers', (t) => fmt(mark(t, 'full')));
row('svgColors', 'SVG: 10k markers, own colors', (t) => fmt(mark(t, 'full')));
row('svgLines', 'SVG: 200 lines of 2k points', (t) => fmt(mark(t, 'full')));
row('svgLegend', 'SVG: 300-trace legend', (t) => fmt(mark(t, 'full')));
row('pan1m', 'Panning 1M points', avgFps);
row('panLine10', 'Panning a 10M point line', avgFps);
row('sel1m', 'Box select on 1M points', avgFps);
row('wheel10', 'Wheel zoom on 10M points', avgFps);
// From the 100 to 100M scene: the release was run up to 25M
const step = (t, n, key) => {
    const st = t.marks.steps.find((x) => x.n === n);
    return st ? fmt(st[key] - st.t0) : 'not run';
};
row('ramp', '25M points, every point', (t) => step(t, 2.5e7, 'full'));
row('ramp', '100M points, first picture', (t) => step(t, 1e8, 'picture'));

const base = await serve(8842);
const c = await launchChrome({ port: 9412 });
await c.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await c.navigate(`${base}/video/compose.html`);
const total = await c.evaluate(`init(${JSON.stringify({ takes, curves, summary })})`);
const from = +arg('from', 0);
const to = Math.min(+arg('to', total), total);
console.log(`video ${total.toFixed(1)} s, rendering ${from} to ${to.toFixed(1)} s at ${fps} fps`);

fs.rmSync(framesDir, { recursive: true, force: true });
fs.mkdirSync(framesDir, { recursive: true });
const n = Math.round((to - from) * fps);
for (let i = 0; i < n; i++) {
    await c.evaluate(`render(${from + i / fps})`);
    const { data } = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 94 });
    fs.writeFileSync(path.join(framesDir, String(i).padStart(5, '0') + '.jpg'), Buffer.from(data, 'base64'));
    if (i % (fps * 5) === 0) console.log(`${(from + i / fps).toFixed(1)} s`);
}
await c.close();

const mp4 = path.join(out, 'plotly-before-after.mp4');
const r = spawnSync(
    'ffmpeg',
    [
        '-y',
        '-loglevel',
        'error',
        '-framerate',
        String(fps),
        '-i',
        path.join(framesDir, '%05d.jpg'),
        '-c:v',
        'libx264',
        '-preset',
        'slow',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        mp4
    ],
    { stdio: 'inherit' }
);
console.log(r.status === 0 ? `wrote ${mp4}` : 'ffmpeg failed');
process.exit(r.status || 0);
