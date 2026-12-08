// Build a minified plotly.js bundle from the current source tree, exactly as
// `npm run bundle` builds dist/plotly.min.js, but into an arbitrary path.
// Usage: node build-plotly.mjs <outfile> [entry] [--no-minify] [--alias pkg=path ...]
// --alias swaps a package for a patched copy, for spikes: --alias @plotly/regl=libs/patched/regl.js
import path from 'path';
import { fileURLToPath } from 'url';
import _bundle from '../../tasks/util/bundle_wrapper.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const alias = {};
argv.forEach((a, i) => {
    if (a !== '--alias') return;
    const [pkg, file] = argv[i + 1].split('=');
    alias[pkg] = path.resolve(file);
});
const args = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--alias');
const out = path.resolve(args[0] || 'libs/plotly-current.min.js');
const entry = path.join(root, args[1] || 'lib/index.js');

await _bundle(entry, out, { minify: !argv.includes('--no-minify'), esbuild: { alias } });
console.log('built', out);
