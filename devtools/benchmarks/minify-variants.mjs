// Build plotly.min.js with different minifier settings, to compare size and
// load time. Usage: node minify-variants.mjs <outdir>
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';
import { minify } from 'terser';
import { esbuildConfig } from '../../esbuild-config.js';
import esbuildPluginStripMeta from '../../tasks/compress_attributes.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outdir = path.resolve(process.argv[2] || 'libs/minify');
fs.mkdirSync(outdir, { recursive: true });

// The same UMD wrapper as tasks/util/bundle_wrapper.mjs.
const wrap = (code) =>
    [
        '(',
        ' function(root, factory) {',
        '  if (typeof module === "object" && module.exports) {',
        '   module.exports = factory();',
        '  } else {',
        '   root.moduleName = factory();',
        '  }',
        '} (typeof self !== "undefined" ? self : this, (() => {',
        code,
        'window.Plotly = Plotly;',
        'return Plotly;',
        '})));'
    ].join('\n');

async function esb(target, extra = {}) {
    const r = await build({
        ...esbuildConfig,
        entryPoints: [path.join(root, 'lib/index.js')],
        plugins: esbuildConfig.plugins.concat([esbuildPluginStripMeta]),
        write: false,
        outfile: 'x.js',
        minify: true,
        target,
        logLevel: 'error',
        ...extra
    });
    return r.outputFiles[0].text;
}

const variants = {
    // what the build does today
    'esbuild-es2016': () => esb('es2016'),
    'esbuild-es2018': () => esb('es2018'),
    'esbuild-es2020': () => esb('es2020'),
    'esbuild-es2022': () => esb('es2022'),
    // terser on top of the esbuild output, two compress passes
    'terser-es2016': async () =>
        (await minify(await esb('es2016'), { ecma: 2016, compress: { passes: 2 }, mangle: true, module: false })).code,
    'terser-es2020': async () =>
        (await minify(await esb('es2020'), { ecma: 2020, compress: { passes: 2 }, mangle: true, module: false })).code
};

const only = process.argv[3] ? process.argv[3].split(',') : Object.keys(variants);
for (const name of only) {
    const t = Date.now();
    const code = wrap(await variants[name]());
    const file = path.join(outdir, `plotly-${name}.min.js`);
    fs.writeFileSync(file, code);
    const gz = zlib.gzipSync(code, { level: 9 }).length;
    const br = zlib.brotliCompressSync(code).length;
    console.log(
        name.padEnd(16),
        (code.length / 1e6).toFixed(3) + ' MB',
        'gzip',
        (gz / 1e6).toFixed(3) + ' MB',
        'brotli',
        (br / 1e6).toFixed(3) + ' MB',
        `(${((Date.now() - t) / 1000).toFixed(0)} s)`
    );
}
