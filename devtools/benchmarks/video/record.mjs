// Films each scene of scenes.js with each build, one fresh Chrome per take, so the two builds never
// share a main thread or a GPU process. Frames come from the DevTools screencast, with their time
// stamps, into video/out/rec/<scene>/<side>/. compose.html puts the two sides together.
// node video/record.mjs [scene ...]   BEFORE=libs/... AFTER=libs/... to film other builds
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launchChrome, serve, sleep } from '../cdp-chrome.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LIBS = {
    before: process.env.BEFORE || 'libs/release-4.3.1.min.js',
    after: process.env.AFTER || 'libs/demo-after.min.js'
};
const ALL = [
    'cs1m',
    'm10',
    'line10',
    'pc100k',
    'pan1m',
    'panLine10',
    'sel1m',
    'wheel10',
    'm100',
    'ramp',
    'svg10k',
    'svgPan10k',
    'svgLegend',
    'svgBars'
];
// The SVG scenes use the branch build with the merged markers spike
const SVG_AFTER = process.env.SVG_AFTER || 'libs/demo-svg.min.js';
const SVG = new Set(['svg10k', 'svgPan10k', 'svgLegend', 'svgBars', 'svgColors', 'svgGrid', 'svgLines']);
const ONLY_AFTER = new Set(['m100']);
const SIZE = { m100: [1240, 600], ramp: [900, 520] };
const scenes = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const base = await serve(8841);

for (const scene of scenes) {
    for (const side of ['before', 'after']) {
        if (side === 'before' && ONLY_AFTER.has(scene)) continue;
        const [w, h] = SIZE[scene] || [900, 560];
        const dir = path.join(here, 'out/rec', scene, side);
        fs.rmSync(dir, { recursive: true, force: true });
        fs.mkdirSync(dir, { recursive: true });
        const c = await launchChrome({ port: 9411 });
        try {
            await c.send('Emulation.setDeviceMetricsOverride', {
                width: w,
                height: h,
                deviceScaleFactor: 2,
                mobile: false
            });
            const lib = side === 'after' && SVG.has(scene) ? SVG_AFTER : LIBS[side];
            await c.navigate(`${base}/video/rec.html?lib=../${lib}&scene=${scene}&side=${side}`);
            let ready;
            for (let i = 0; i < 600 && !(ready = await c.evaluate('window.__ready || ""')); i++) await sleep(100);
            if (!ready || ready.startsWith('error')) throw new Error(ready || 'scene did not load');
            const frames = [];
            const writes = [];
            c.on('Page.screencastFrame', (p) => {
                const file = String(frames.length).padStart(5, '0') + '.jpg';
                frames.push({ file, ts: p.metadata.timestamp * 1000 });
                writes.push(fs.promises.writeFile(path.join(dir, file), Buffer.from(p.data, 'base64')));
                c.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
            });
            await c.send('Page.startScreencast', {
                format: 'jpeg',
                quality: 90,
                maxWidth: w * 2,
                maxHeight: h * 2,
                everyNthFrame: 1
            });
            await sleep(600);
            const marks = await c.evaluate('window.__run()');
            await sleep(200);
            await c.send('Page.stopScreencast');
            await Promise.all(writes);
            fs.writeFileSync(
                path.join(dir, 'meta.json'),
                JSON.stringify({ scene, side, lib, version: ready, w, h, marks, frames })
            );
            console.log(
                scene,
                side,
                ready,
                `${frames.length} frames`,
                JSON.stringify(marks, (k, v) => (typeof v === 'number' && k !== 'moves' ? Math.round(v - marks.t0) : v))
            );
        } catch (e) {
            console.log(scene, side, 'failed:', e.message);
        } finally {
            await c.close();
        }
    }
}
process.exit(0);
