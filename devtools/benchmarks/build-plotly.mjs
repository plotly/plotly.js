// Build a minified plotly.js bundle from the current source tree, exactly as
// `npm run bundle` builds dist/plotly.min.js, but into an arbitrary path.
// Usage: node build-plotly.mjs <outfile> [entry] [--no-minify]
import path from 'path';
import { fileURLToPath } from 'url';
import _bundle from '../../tasks/util/bundle_wrapper.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const out = path.resolve(args[0] || 'libs/plotly-current.min.js');
const entry = path.join(root, args[1] || 'lib/index.js');

await _bundle(entry, out, { minify: !process.argv.includes('--no-minify') });
console.log('built', out);
