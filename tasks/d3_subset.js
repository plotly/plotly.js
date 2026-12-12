const fs = require('fs');
const path = require('path');

// The d3 v3 modules that plotly.js calls. Every `d3.<name>` in src/ resolves to one of these.
const LIBRARY_MODULES = [
    'selection/',
    'transition/',
    'event/event',
    'event/dispatch',
    'event/mouse',
    'core/rebind',
    'behavior/drag',
    'behavior/zoom',
    'scale/linear',
    'scale/ordinal',
    'arrays/min',
    'arrays/max',
    'arrays/extent',
    'format/round',
    'interpolate/ease',
    'color/rgb',
    'svg/axis',
    'svg/arc',
    'xhr/json'
];

const d3Src = path.join(path.dirname(require.resolve('@plotly/d3/package.json')), 'src');

/**
 * Concatenate d3 v3 source modules and their imports, the way the d3 v3 `smash` build does.
 *
 * @param modules - module paths relative to `@plotly/d3/src`, for example `selection/`
 * @returns the source of a d3 object that holds only those modules
 */
function buildD3Subset(modules) {
    const seen = new Set();
    const lines = [];
    const resolve = (spec, dir) => {
        const p = path.resolve(dir, spec);
        if (spec.endsWith('/')) return path.join(p, 'index.js');
        return p.endsWith('.js') ? p : `${p}.js`;
    };
    const include = (file) => {
        if (seen.has(file)) return;
        seen.add(file);
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
            const match = line.match(/^import\s+"([^"]+)";/);
            if (match) include(resolve(match[1], path.dirname(file)));
            else lines.push(line);
        }
    };
    include(path.join(d3Src, 'start.js'));
    for (const m of modules) include(resolve(m, d3Src));
    include(path.join(d3Src, 'end.js'));
    return lines.join('\n');
}

/**
 * esbuild plugin that resolves `@plotly/d3` to a subset of d3 v3.
 *
 * @param modules - module paths relative to `@plotly/d3/src`
 */
const esbuildPluginD3Subset = (modules = LIBRARY_MODULES) => ({
    name: 'd3-subset',
    setup(build) {
        build.onResolve({ filter: /^@plotly\/d3$/ }, () => ({ path: 'd3-subset', namespace: 'd3-subset' }));
        build.onLoad({ filter: /.*/, namespace: 'd3-subset' }, () => ({
            contents: buildD3Subset(modules),
            loader: 'js',
            resolveDir: d3Src
        }));
    }
});

module.exports = { LIBRARY_MODULES, buildD3Subset, esbuildPluginD3Subset };
