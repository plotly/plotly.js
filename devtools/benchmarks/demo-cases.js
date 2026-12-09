// The cases of demo.html, with the numbers measured for the speed work doc. demo.html reads the
// titles and the measured numbers. demo-frame.html runs one case against one plotly.js build.
// Each case times the same steps as the script that gave its measured number. Times include the
// wait for the GPU: a one pixel read of each WebGL canvas, which returns when the GPU is done.
(function () {
    // The data of the measuring scripts: a fixed seed, so every run and build gets the same points
    function random(seed = 5) {
        let s = seed;
        return () => (s = (s * 16807) % 2147483647) / 2147483647;
    }

    function uniform(n, A = Float64Array) {
        const r = random();
        const x = new A(n);
        const y = new A(n);
        for (let i = 0; i < n; i++) {
            x[i] = r();
            y[i] = r();
        }
        return { x, y };
    }

    function gaussian(n) {
        const r = random();
        const x = new Float64Array(n);
        const y = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            const a = r() * 6.283;
            const d = Math.sqrt(-2 * Math.log(r() || 1e-9));
            x[i] = d * Math.cos(a);
            y[i] = d * Math.sin(a);
        }
        return { x, y };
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

    const SIZE = { width: 900, height: 520 };
    const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];

    // newPlot until the picture is on screen. With the preview spike, the promise resolves at the
    // preview, and a second plotly_afterplot fires when every point is drawn. Without it, both are one.
    async function firstPlot(ctx, data, layout = {}, config = {}) {
        const { Plotly, gd, sync } = ctx;
        const t0 = performance.now();
        await Plotly.newPlot(gd, data, { ...SIZE, ...layout }, config);
        sync();
        const picture = performance.now() - t0;
        const scene = gd._fullLayout._plots && gd._fullLayout._plots.xy && gd._fullLayout._plots.xy._scene;
        const groups = (scene && scene.scatter2d && scene.scatter2d.groups) || [];
        const preview = groups.some((g) => g && g.preview);
        let full = picture;
        if (preview) {
            const done = await Promise.race([
                new Promise((q) => gd.once('plotly_afterplot', () => q(true))),
                new Promise((q) => setTimeout(() => q(false), 120000))
            ]);
            sync();
            full = done ? performance.now() - t0 : null;
        }
        return { picture, full, preview };
    }

    const pictureAndFull = (r) =>
        r.preview ? `picture ${ms(r.picture)} · every point ${ms(r.full)}` : `${ms(r.picture)} (no preview)`;
    const ms = (v) => (v == null ? 'none' : v.toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' ms');

    // Mouse events as the measuring scripts sent them: synchronous, so the time of a dispatch is the
    // handler time, and a GPU read after it adds the draw.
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
    const sleep = (t) => new Promise((q) => setTimeout(q, t));
    const frame = () => new Promise((q) => requestAnimationFrame(q));

    function center(gd) {
        const el = gd.querySelector('.nsewdrag');
        const b = el.getBoundingClientRect();
        return { el, b, x0: b.left + b.width / 2, y0: b.top + b.height / 2 };
    }

    // Big first plots: a scattergl trace of size 3 markers, as prog.mjs and progc.mjs.
    function bigMarkers(n, A, color) {
        return {
            data: () => {
                const d = uniform(n, A);
                if (color) d.color = Float32Array.from(d.y);
                return d;
            },
            run: (ctx, d) =>
                firstPlot(ctx, [
                    {
                        type: 'scattergl',
                        mode: 'markers',
                        x: d.x,
                        y: d.y,
                        marker: color ? { size: 3, color: d.color, colorscale: 'Viridis' } : { size: 3 }
                    }
                ]),
            format: pictureAndFull,
            primary: (r) => r.full
        };
    }

    const cases = [
        {
            id: 'm10f64',
            title: '10M markers, float64',
            what: 'newPlot of 10M size 3 markers from a Float64Array. The branch shows a sampled picture first, then every point.',
            before: '3,396.7 ms',
            after: 'picture 99 to 118 ms · every point about 222 ms',
            ...bigMarkers(1e7, Float64Array)
        },
        {
            id: 'm10f32',
            title: '10M markers, float32',
            what: 'The same with a Float32Array, as plotly.py sends float32 numpy arrays.',
            before: 'not measured',
            after: 'picture 95 to 103 ms · every point 203 to 210 ms',
            ...bigMarkers(1e7, Float32Array)
        },
        {
            id: 'm100f32',
            title: '100M markers, float32',
            what: 'newPlot of 100M size 3 markers. About 1 GB of data.',
            before: 'not measured',
            after: 'picture 170 to 194 ms · every point 968 ms',
            heavy: true,
            ...bigMarkers(1e8, Float32Array)
        },
        {
            id: 'm100cs',
            title: '100M markers on a colorscale',
            what: 'newPlot of 100M float64 markers, colored by a Float32Array on Viridis. About 2 GB of data.',
            before: '3,704 and 5,060.5 ms (2 runs)',
            after: 'picture 438.9 ms · every point 2,194.2 ms',
            heavy: true,
            ...bigMarkers(1e8, Float64Array, true)
        },
        {
            id: 'm300f32',
            title: '300M markers, float32',
            what: 'One trace of 300M points. Past the 2 GB WebGL buffer limit without GPU segments. About 2.4 GB of data.',
            before: 'not measured',
            after: 'picture 341 ms · every point 2,446 ms',
            heavy: true,
            ...bigMarkers(3e8, Float32Array)
        },
        {
            id: 'first1m',
            title: '1M markers, first frame',
            what: 'newPlot of 1M default markers until the GPU is done.',
            before: '432 ms',
            after: '65 ms',
            data: () => gaussian(1e6),
            run: async (ctx, d) => firstPlot(ctx, [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y }]),
            format: (r) => ms(r.picture),
            primary: (r) => r.picture
        },
        {
            id: 'cs1m',
            title: '1M markers on a colorscale',
            what: 'newPlot of 1M size 3 markers, marker.color a Float64Array on Viridis, until the GPU is done.',
            before: '2,077.9 ms',
            after: '100.8 ms',
            data: () => {
                const d = uniform(1e6);
                d.v = d.x.map((x, i) => x + d.y[i]);
                return d;
            },
            run: (ctx, d) =>
                firstPlot(ctx, [
                    {
                        type: 'scattergl',
                        mode: 'markers',
                        x: d.x,
                        y: d.y,
                        marker: { size: 3, color: d.v, colorscale: 'Viridis' }
                    }
                ]),
            format: (r) => ms(r.picture),
            primary: (r) => r.picture
        },
        {
            id: 'line10m',
            title: '10M point line',
            what: 'newPlot of a 10M point random walk line until the GPU is done.',
            before: '2,476.8 ms',
            after: '128.8 ms',
            data: () => walk(1e7),
            run: (ctx, d) => firstPlot(ctx, [{ type: 'scattergl', mode: 'lines', x: d.x, y: d.y }]),
            format: (r) => ms(r.picture),
            primary: (r) => r.picture
        },
        {
            id: 'pan1m',
            title: 'Pan 1M markers',
            what: 'Drag pan: median of 30 mouse moves, each the drag handler plus the GPU wait. Then mouse up until the redraw is done.',
            before: '54.9 ms a move',
            after: '1.8 ms a move',
            data: () => gaussian(1e6),
            run: async (ctx, d) => {
                const { Plotly, gd, sync } = ctx;
                await Plotly.newPlot(gd, [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y }], {
                    ...SIZE,
                    dragmode: 'pan'
                });
                sync();
                await sleep(100);
                const { el, x0, y0 } = center(gd);
                mouse('mousedown', x0, y0, el);
                const moves = [];
                for (let k = 1; k <= 30; k++) {
                    const t0 = performance.now();
                    mouse('mousemove', x0 + 4 * k, y0 + 2 * k);
                    sync();
                    moves.push(performance.now() - t0);
                }
                const done = new Promise((q) => gd.once('plotly_relayout', q));
                const u0 = performance.now();
                mouse('mouseup', x0 + 120, y0 + 60);
                await done;
                sync();
                return { move: median(moves), up: performance.now() - u0 };
            },
            format: (r) => `${ms(r.move)} a move · mouse up ${ms(r.up)}`,
            primary: (r) => r.move
        },
        {
            id: 'zoom10m',
            title: 'Wheel zoom, then box zoom, on 10M markers',
            what: '2.5 s after the plot: median of 20 wheel steps, each with the GPU wait, and the last step until the redraw is done. 1 s later, a box zoom from mouse up until the redraw is done.',
            before: '53.5 ms a step · box zoom 222.6 ms',
            after: '2.3 ms a step · box zoom 21.8 to 133.6 ms (9 runs: it varies)',
            data: () => uniform(1e7),
            run: async (ctx, d) => {
                const { gd, sync } = ctx;
                await firstPlot(
                    ctx,
                    [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y, marker: { size: 3 } }],
                    { dragmode: 'zoom' },
                    { scrollZoom: true }
                );
                await sleep(2500);
                const { el, x0, y0 } = center(gd);
                const steps = [];
                let done = new Promise((q) => gd.once('plotly_relayout', q));
                let last = 0;
                for (let k = 0; k < 20; k++) {
                    const t0 = performance.now();
                    el.dispatchEvent(
                        new WheelEvent('wheel', {
                            bubbles: true,
                            cancelable: true,
                            clientX: x0,
                            clientY: y0,
                            deltaY: -40,
                            deltaMode: 0,
                            view: window
                        })
                    );
                    sync();
                    last = performance.now();
                    steps.push(last - t0);
                    await frame();
                }
                await done;
                sync();
                const settle = performance.now() - last;
                await sleep(1000);
                mouse('mousedown', x0 - 100, y0 - 60, el);
                for (let k = 1; k <= 20; k++) {
                    mouse('mousemove', x0 - 100 + 10 * k, y0 - 60 + 6 * k);
                    sync();
                }
                done = new Promise((q) => gd.once('plotly_relayout', q));
                const u0 = performance.now();
                mouse('mouseup', x0 + 100, y0 + 60);
                await done;
                sync();
                return { step: median(steps), settle, box: performance.now() - u0 };
            },
            format: (r) =>
                `${ms(r.step)} a step · box zoom ${ms(r.box)}<small>last wheel step to redraw ${ms(r.settle)}</small>`,
            primary: (r) => r.step
        },
        {
            id: 'sel1m',
            title: 'Box select on 1M markers',
            what: 'Box select drag: median handler time of 10 mouse moves, 30 ms apart. Then mouse up until plotly_selected.',
            before: '71.6 ms a move',
            after: '16.2 ms a move',
            data: () => uniform(1e6),
            run: async (ctx, d) => {
                const { Plotly, gd, sync } = ctx;
                await Plotly.newPlot(gd, [{ type: 'scattergl', mode: 'markers', x: d.x, y: d.y }], {
                    ...SIZE,
                    dragmode: 'select'
                });
                sync();
                await sleep(500);
                const { el, b } = center(gd);
                const at = (f) => [b.left + b.width * f, b.top + b.height * f];
                mouse('mousedown', ...at(0.2), el);
                const moves = [];
                for (let i = 1; i <= 10; i++) {
                    const t0 = performance.now();
                    mouse('mousemove', ...at(0.2 + 0.05 * i));
                    moves.push(performance.now() - t0);
                    await sleep(30);
                }
                let count = 0;
                const done = new Promise((q) =>
                    gd.once('plotly_selected', (e) => {
                        count = e && e.points ? e.points.length : 0;
                        q();
                    })
                );
                const u0 = performance.now();
                mouse('mouseup', ...at(0.7));
                await done;
                sync();
                return { move: median(moves.slice(1)), up: performance.now() - u0, count };
            },
            format: (r) => `${ms(r.move)} a move · mouse up ${ms(r.up)} · ${r.count.toLocaleString('en-US')} points`,
            primary: (r) => r.move
        },
        {
            id: 'pc100k',
            title: 'Parcoords, 8 dimensions, 100k lines',
            what: 'newPlot until the last progressive block is drawn, then the GPU wait.',
            before: '735 ms',
            after: '250 ms',
            data: () => {
                const r = random();
                return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({
                    label: 'd' + k,
                    values: Array.from({ length: 1e5 }, () => r() * (k + 1))
                }));
            },
            run: async (ctx, dims) => {
                const { Plotly, gd, sync } = ctx;
                let last = 0;
                let frames = 0;
                const raf = window.requestAnimationFrame.bind(window);
                window.requestAnimationFrame = (cb) =>
                    raf((t) => {
                        cb(t);
                        last = performance.now();
                        frames++;
                    });
                const t0 = performance.now();
                await Plotly.newPlot(
                    gd,
                    [{ type: 'parcoords', dimensions: dims, line: { color: dims[0].values, colorscale: 'Viridis' } }],
                    {
                        width: 900,
                        height: 500
                    }
                );
                let seen = -1;
                while (frames !== seen) {
                    seen = frames;
                    await sleep(200);
                }
                window.requestAnimationFrame = raf;
                const drawn = last - t0;
                const s0 = performance.now();
                sync();
                return { done: drawn + (performance.now() - s0) };
            },
            format: (r) => ms(r.done),
            primary: (r) => r.done
        }
    ];

    window.DemoCases = { cases, byId: Object.fromEntries(cases.map((c) => [c.id, c])), ms, median };
})();
