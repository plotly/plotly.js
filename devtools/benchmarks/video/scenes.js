// The scenes of the before and after video. rec.html runs one scene with one plotly.js build, and
// record.mjs films it. Each scene makes its data first, then waits for the recorder, then acts.
// It returns marks in epoch ms (performance.timeOrigin + performance.now()), which the compositor
// lines up with the time stamps of the filmed frames. t0 is the start of the action.
(function () {
    const now = () => performance.timeOrigin + performance.now();
    const sleep = (t) => new Promise((q) => setTimeout(q, t));
    const frame = () => new Promise((q) => requestAnimationFrame(q));

    function random(seed = 5) {
        let s = seed;
        return () => (s = (s * 16807) % 2147483647) / 2147483647;
    }

    // A spiral galaxy: three arms of gaussian blobs and a core. c is the distance from the center.
    function galaxy(n, A = Float64Array) {
        const r = random();
        const x = new A(n);
        const y = new A(n);
        const c = new Float32Array(n);
        const g = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(6.2832 * r());
        for (let i = 0; i < n; i++) {
            const t = Math.pow(r(), 0.7);
            const core = r() < 0.18;
            const rad = core ? Math.abs(g()) * 0.9 : 0.6 + t * 9;
            const ang = ((i % 3) * 2 * Math.PI) / 3 + rad * 0.55 + g() * (core ? 3 : 0.22);
            const spread = core ? 0.25 : 0.18 + 0.08 * rad;
            x[i] = rad * Math.cos(ang) + g() * spread;
            y[i] = rad * Math.sin(ang) * 0.62 + g() * spread * 0.62;
            c[i] = Math.hypot(x[i], y[i] / 0.62);
        }
        return { x, y, c };
    }

    function walk(n) {
        const r = random();
        const x = new Float64Array(n);
        const y = new Float64Array(n);
        let v = 0;
        for (let i = 0; i < n; i++) {
            x[i] = i;
            v += r() - 0.5;
            y[i] = v;
        }
        return { x, y };
    }

    const axis = { gridcolor: '#1d2a35', zeroline: false, linecolor: '#2b3a46', tickfont: { size: 13 } };
    const layout = (w, h, extra = {}) => ({
        width: w,
        height: h,
        paper_bgcolor: '#0b1117',
        plot_bgcolor: '#0b1117',
        font: { color: '#8fa3b3', family: 'Helvetica, Arial, sans-serif' },
        margin: { l: 46, r: 16, t: 14, b: 30 },
        xaxis: { ...axis },
        yaxis: { ...axis },
        showlegend: false,
        ...extra
    });

    // newPlot until the picture shows, and with the preview spike until every point shows
    async function firstPlot(ctx, data, lay, config = {}) {
        const { Plotly, gd, sync, go } = ctx;
        await go();
        const marks = { t0: now() };
        await Plotly.newPlot(gd, data, lay, { displayModeBar: false, ...config });
        sync();
        marks.picture = now();
        const scene = gd._fullLayout._plots.xy && gd._fullLayout._plots.xy._scene;
        const groups = (scene && scene.scatter2d && scene.scatter2d.groups) || [];
        if (groups.some((g) => g && g.preview)) {
            await new Promise((q) => gd.once('plotly_afterplot', q));
            sync();
        }
        marks.full = now();
        await sleep(1500);
        marks.end = now();
        return marks;
    }

    // Counts the animation frames the page gets, as a check on the filmed frames
    function rafCounter() {
        let n = 0;
        let on = true;
        const tick = () => {
            n++;
            if (on) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        return () => {
            on = false;
            return n;
        };
    }

    function mouse(type, x, y, target) {
        (target || document).dispatchEvent(
            new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                clientX: x,
                clientY: y,
                buttons: 1,
                button: 0,
                view: window
            })
        );
    }

    const scenes = {
        cs1m: {
            kind: 'first',
            title: '1 million points on a colorscale',
            sub: 'newPlot, until the GPU has drawn every point',
            w: 900,
            h: 560,
            data: () => galaxy(1e6),
            run: (ctx, d) =>
                firstPlot(
                    ctx,
                    [
                        {
                            type: 'scattergl',
                            mode: 'markers',
                            x: d.x,
                            y: d.y,
                            marker: { size: 2, color: d.c, colorscale: 'Plasma', cmin: 0, cmax: 10 }
                        }
                    ],
                    layout(900, 560)
                )
        },
        m10: {
            kind: 'first',
            title: '10 million points',
            sub: 'newPlot of a Float32Array. The branch shows a sampled picture first, then every point',
            w: 900,
            h: 560,
            data: () => galaxy(1e7, Float32Array),
            run: (ctx, d) =>
                firstPlot(
                    ctx,
                    [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y, marker: { size: 1, color: '#5ab8ff' } }],
                    layout(900, 560)
                )
        },
        line10: {
            kind: 'first',
            title: 'A 10 million point line',
            sub: 'newPlot of a random walk, until the GPU is done',
            w: 900,
            h: 560,
            data: () => walk(1e7),
            run: (ctx, d) =>
                firstPlot(
                    ctx,
                    [{ type: 'scattergl', mode: 'lines', x: d.x, y: d.y, line: { color: '#ffb44c', width: 1 } }],
                    layout(900, 560)
                )
        },
        pan1m: {
            kind: 'pan',
            title: 'Panning 1 million points',
            sub: 'The same 3 second drag on both, mouse moves sent as the hand moves',
            w: 900,
            h: 560,
            data: () => galaxy(1e6),
            run: async (ctx, d) => {
                const { Plotly, gd, sync, go } = ctx;
                await Plotly.newPlot(
                    gd,
                    [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y, marker: { size: 2, color: '#7be08f' } }],
                    layout(900, 560, { dragmode: 'pan' }),
                    { displayModeBar: false }
                );
                sync();
                await sleep(1500);
                await go();
                const el = gd.querySelector('.nsewdrag');
                const b = el.getBoundingClientRect();
                const cx = b.left + b.width / 2;
                const cy = b.top + b.height / 2;
                const marks = { t0: now() };
                const stopRaf = rafCounter();
                mouse('mousedown', cx, cy, el);
                const moves = [];
                const T = 3000;
                for (;;) {
                    const t = now() - marks.t0;
                    if (t > T) break;
                    // a loop: out to the right, round and back
                    const a = (t / T) * 2 * Math.PI;
                    const t1 = now();
                    mouse('mousemove', cx + 220 * Math.sin(a), cy - 120 * Math.sin(a) * Math.cos(a));
                    sync();
                    moves.push(now() - t1);
                    await sleep(8);
                }
                marks.dragEnd = now();
                marks.raf = stopRaf();
                const done = new Promise((q) => gd.once('plotly_relayout', q));
                mouse('mouseup', cx, cy);
                await done;
                sync();
                marks.full = now();
                marks.moves = moves.length;
                marks.moveMs = [...moves].sort((p, q) => p - q)[moves.length >> 1];
                await sleep(1000);
                marks.end = now();
                return marks;
            }
        },
        wheel10: {
            kind: 'wheel',
            title: 'Wheel zoom on 10 million points',
            sub: '30 wheel steps, 50 ms apart, on both',
            w: 900,
            h: 560,
            data: () => galaxy(1e7, Float32Array),
            run: async (ctx, d) => {
                const { Plotly, gd, sync, go } = ctx;
                await Plotly.newPlot(
                    gd,
                    [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y, marker: { size: 2, color: '#5ab8ff' } }],
                    layout(900, 560, { dragmode: 'zoom' }),
                    { displayModeBar: false, scrollZoom: true }
                );
                sync();
                await sleep(3000);
                await go();
                const el = gd.querySelector('.nsewdrag');
                const b = el.getBoundingClientRect();
                const cx = b.left + b.width * 0.8;
                const cy = b.top + b.height * 0.3;
                const marks = { t0: now() };
                const stopRaf = rafCounter();
                const steps = [];
                const done = new Promise((q) => gd.once('plotly_relayout', q));
                for (let k = 0; k < 30; k++) {
                    const due = marks.t0 + 50 * k;
                    if (now() < due) await sleep(due - now());
                    const t1 = now();
                    el.dispatchEvent(
                        new WheelEvent('wheel', {
                            bubbles: true,
                            cancelable: true,
                            clientX: cx,
                            clientY: cy,
                            deltaY: -18,
                            deltaMode: 0,
                            view: window
                        })
                    );
                    sync();
                    steps.push(now() - t1);
                }
                marks.lastStep = now();
                await done;
                sync();
                marks.full = now();
                marks.raf = stopRaf();
                marks.stepMs = [...steps].sort((p, q) => p - q)[steps.length >> 1];
                await sleep(1000);
                marks.end = now();
                return marks;
            }
        },
        m100: {
            kind: 'first',
            title: '100 million points',
            sub: 'One trace, a Float32Array of 100M points. Only the branch: the release was not tried at this size',
            w: 1240,
            h: 600,
            only: 'after',
            data: () => galaxy(1e8, Float32Array),
            run: (ctx, d) =>
                firstPlot(
                    ctx,
                    [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y, marker: { size: 1.5, color: '#c792ff' } }],
                    layout(1240, 600)
                )
        }
    };

    window.VideoScenes = scenes;
})();
