// Build the smallest bundles for one cartesian chart type and print their sizes.
// Usage: node devtools/lean_bundle/build.mjs [outdir]
import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { esbuildConfig } = require('../../esbuild-config.js');
const esbuildPluginStripMeta = require('../../tasks/compress_attributes.js');
const { esbuildPluginD3Subset } = require('../../tasks/d3_subset.js');
// terser 4 is in node_modules as a transitive dependency; its minify() is synchronous
const { minify } = require('terser');

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(process.argv[2] || path.join(here, '../../build/lean'));

// d3 v3 modules that the cartesian scatter and bar code paths call
const D3_MODULES = [
    'selection/',
    'transition/',
    'event/event',
    'event/dispatch',
    'event/mouse',
    'core/rebind',
    'behavior/drag',
    'scale/linear',
    'arrays/min',
    'arrays/max',
    'arrays/extent',
    'format/round',
    'interpolate/ease'
];

const culoriLite = {
    name: 'culori-lite',
    setup(b) {
        b.onResolve({ filter: /^\.\/culori$/ }, (args) =>
            args.importer.endsWith(path.join('color', 'index.js'))
                ? { path: path.join(here, 'culori_lite.ts') }
                : undefined
        );
    }
};

const sizes = (buf) => ({
    min: buf.length,
    gzip: zlib.gzipSync(buf, { level: 9 }).length,
    brotli: zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }).length
});
const kb = (n) => (n / 1024).toFixed(1);

fs.mkdirSync(outDir, { recursive: true });
for (const name of ['scatter', 'scatter_modebar', 'bar']) {
    const outfile = path.join(outDir, `plotly-lean-${name}.min.js`);
    await build({
        ...esbuildConfig,
        entryPoints: [path.join(here, `${name}.js`)],
        outfile,
        minify: true,
        logLevel: 'error',
        plugins: [esbuildPluginD3Subset(D3_MODULES), culoriLite, ...esbuildConfig.plugins, esbuildPluginStripMeta]
    });
    // a terser pass after esbuild gives about 4% smaller gzip output
    const result = minify(fs.readFileSync(outfile, 'utf8'), { compress: { passes: 2 }, mangle: true });
    if (result.error) throw result.error;
    fs.writeFileSync(outfile, result.code);
    const s = sizes(Buffer.from(result.code));
    console.log(`${name}\t${kb(s.min)} KB min\t${kb(s.gzip)} KB gzip\t${kb(s.brotli)} KB brotli`);
}
