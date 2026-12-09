// Launch a headed Google Chrome on this machine's real GPU and talk to it over the DevTools protocol,
// with the WebSocket client built into Node 22 and no npm packages. Used by gpu-drive.mjs and gpu-profile.mjs.
// Chrome runs with a throwaway profile and with background throttling off, so a covered window still paints.
// `caffeinate -d` keeps the display awake while the script works.
// On macOS it starts Chrome hidden with `open -g -j`, so the window does not come to the front and take
// the keyboard. Chrome made itself the active app with `open -g` alone. Hidden, it still draws 60 frames
// a second, and a 10M point newPlot took the same time. Set BENCH_FOREGROUND=1 to start it the old way.
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json'
};

// Serve this folder on localhost, so the GPU page loads the local builds. Returns the base URL.
export async function serve(port = 8765) {
    const server = http.createServer((req, res) => {
        const p = path.join(here, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (!p.startsWith(here) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
            res.writeHead(404);
            return res.end();
        }
        res.writeHead(200, {
            'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream',
            'Cache-Control': 'no-cache'
        });
        fs.createReadStream(p).pipe(res);
    });
    await new Promise((r, j) => server.once('error', j).listen(port, '127.0.0.1', r));
    server.unref();
    return `http://localhost:${port}`;
}

export const TRACE_CATEGORIES = [
    'devtools.timeline',
    'disabled-by-default-devtools.timeline',
    'disabled-by-default-devtools.timeline.frame',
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

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const arg = (name, def) => {
    const i = process.argv.indexOf('--' + name);
    return i > 0 ? process.argv[i + 1] : def;
};

export async function launchChrome({
    chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    port = 9333,
    extraArgs = []
} = {}) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-chrome-'));
    const caffeinate = spawn('caffeinate', ['-d'], { stdio: 'ignore' });
    const args = [
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--window-size=1280,1000',
        ...extraArgs,
        'about:blank'
    ];
    const appPath = chromePath.replace(/\.app\/.*$/, '.app');
    const background = process.platform === 'darwin' && !process.env.BENCH_FOREGROUND && appPath.endsWith('.app');
    // `open -g -j -n` starts a new, hidden Chrome process without making it the active app. It returns at once,
    // so this Chrome is found and stopped by its profile folder, which no other Chrome uses.
    const chrome = background
        ? spawn('open', ['-g', '-j', '-n', '-a', appPath, '--args', ...args], { stdio: 'ignore' })
        : spawn(chromePath, args, { stdio: 'ignore' });
    const stopBackground = () => spawnSync('pkill', ['-f', '--', `--user-data-dir=${profile}`]);
    const kill = () => {
        if (background) stopBackground();
        else chrome.kill();
        caffeinate.kill();
    };
    process.on('exit', kill);
    process.on('SIGINT', () => process.exit(130));

    let version;
    for (let i = 0; i < 100 && !version; i++) {
        try {
            version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
        } catch {
            await sleep(100);
        }
    }
    if (!version) throw new Error('Chrome did not open the DevTools port');

    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
    let nextId = 1;
    const pending = new Map();
    const listeners = new Set();
    ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.id && pending.has(m.id)) {
            const { resolve, reject } = pending.get(m.id);
            pending.delete(m.id);
            m.error ? reject(new Error(m.error.message)) : resolve(m.result);
        } else for (const l of listeners) l(m);
    };
    const rawSend = (method, params = {}, sessionId) =>
        new Promise((resolve, reject) => {
            const id = nextId++;
            pending.set(id, { resolve, reject });
            ws.send(JSON.stringify({ id, method, params, sessionId }));
        });
    const once = (method) =>
        new Promise((r) => {
            const l = (m) => {
                if (m.method !== method) return;
                listeners.delete(l);
                r(m.params);
            };
            listeners.add(l);
        });

    const { targetInfos } = await rawSend('Target.getTargets');
    const page = targetInfos.find((t) => t.type === 'page');
    const { sessionId } = await rawSend('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    const send = (method, params) => rawSend(method, params, sessionId);
    await send('Page.enable');

    const evaluate = async (expression) => {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
    };
    const navigate = async (url) => {
        const loaded = once('Page.loadEventFired');
        await send('Page.navigate', { url });
        await loaded;
    };
    // Calls fn with the params of every event named method, until the returned function is called
    const on = (method, fn) => {
        const l = (m) => {
            if (m.method === method) fn(m.params);
        };
        listeners.add(l);
        return () => listeners.delete(l);
    };
    const startTrace = (categories = TRACE_CATEGORIES) =>
        rawSend('Tracing.start', { transferMode: 'ReturnAsStream', traceConfig: { includedCategories: categories } });
    const endTrace = async (file) => {
        const complete = once('Tracing.tracingComplete');
        await rawSend('Tracing.end');
        const { stream } = await complete;
        const fd = fs.openSync(file, 'w');
        for (;;) {
            const r = await rawSend('IO.read', { handle: stream, size: 1 << 20 });
            fs.writeSync(fd, r.base64Encoded ? Buffer.from(r.data, 'base64') : r.data);
            if (r.eof) break;
        }
        fs.closeSync(fd);
        await rawSend('IO.close', { handle: stream });
    };
    const close = async () => {
        ws.close();
        if (background) {
            kill();
            for (let i = 0; i < 50 && spawnSync('pgrep', ['-f', '--', `--user-data-dir=${profile}`]).status === 0; i++)
                await sleep(100);
        } else {
            const exited = new Promise((r) => chrome.once('exit', r));
            kill();
            await Promise.race([exited, sleep(5000)]);
        }
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    };
    return { send, rawSend, evaluate, navigate, once, on, startTrace, endTrace, close };
}
