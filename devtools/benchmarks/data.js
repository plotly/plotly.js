// Deterministic data generators shared by every library adapter.
// Data is generated before the timer starts, so generation cost is not measured.
(function () {
    function rng(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function walk(n, seed) {
        const r = rng(seed);
        const x = new Array(n);
        const y = new Array(n);
        let v = 0;
        for (let i = 0; i < n; i++) {
            v += r() - 0.5;
            x[i] = i;
            y[i] = v;
        }
        return { x, y };
    }

    function cloud(n, seed) {
        const r = rng(seed);
        const x = new Array(n);
        const y = new Array(n);
        for (let i = 0; i < n; i++) {
            // sum of uniforms ~ roughly normal
            x[i] = r() + r() + r() - 1.5;
            y[i] = r() + r() + r() - 1.5;
        }
        return { x, y };
    }

    function series(count, n, seed, gen) {
        const out = [];
        for (let i = 0; i < count; i++) out.push((gen || walk)(n, seed + i));
        return out;
    }

    function bars(count, n, seed) {
        const r = rng(seed);
        const categories = [];
        for (let i = 0; i < n; i++) categories.push('C' + i);
        const s = [];
        for (let k = 0; k < count; k++) {
            const v = new Array(n);
            for (let i = 0; i < n; i++) v[i] = Math.round(r() * 100);
            s.push(v);
        }
        return { categories, series: s };
    }

    function grid(nx, ny, seed) {
        const r = rng(seed);
        const z = new Array(ny);
        for (let j = 0; j < ny; j++) {
            const row = new Array(nx);
            for (let i = 0; i < nx; i++) {
                row[i] = Math.sin(i / 17) * Math.cos(j / 23) + r() * 0.2;
            }
            z[j] = row;
        }
        return { nx, ny, z };
    }

    window.BenchData = { rng, walk, cloud, series, bars, grid };
})();
