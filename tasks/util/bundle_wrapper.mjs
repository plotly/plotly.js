import fs from 'fs';
import fsExtra from 'fs-extra';

import { build } from 'esbuild';

import { esbuildConfig } from '../../esbuild-config.js';
import esbuildPluginStripMeta from '../../tasks/compress_attributes.js';

import common from './common.js';
import eagerModules from './eager_modules.mjs';

var basePlugins = esbuildConfig.plugins;

/** Convenience bundle wrapper
 *
 * @param {string} pathToIndex path to index file to bundle
 * @param {string} pathToBunlde path to destination bundle
 * @param {object} opts
 *  Bundle options:
 *  - standalone {string}
 *  Additional option:
 *  - noCompressAttributes {boolean} skip attribute meta compression?
 * @param {function} cb callback
 *
 * Otherwise outputs two file: one un-minified bundle and one minified bundle.
 *
 * Logs basename of bundle when completed.
 */
export default async function _bundle(pathToIndex, pathToBundle, opts, cb) {
    opts = opts || {};

    var config = { ...esbuildConfig };

    config.entryPoints = [pathToIndex];
    config.outfile = pathToBundle;
    config.minify = !!opts.minify;

    if (!opts.noCompressAttributes) {
        config.plugins = basePlugins.concat([esbuildPluginStripMeta]);
    }

    if (opts.noPlugins) config.plugins = [];

    // Extra esbuild options, such as `alias`, for benchmark builds. Extra aliases are
    // added to the ones in esbuild-config.js, and a base alias that points at a
    // swapped package (regl -> @plotly/regl) follows the swap.
    if (opts.esbuild) {
        const { alias, ...rest } = opts.esbuild;
        Object.assign(config, rest);
        if (alias) {
            const merged = { ...config.alias, ...alias };
            for (const [name, target] of Object.entries(merged)) {
                if (alias[target]) merged[name] = alias[target];
            }
            config.alias = merged;
        }
    }

    await build(config);

    // Compile the modules that run at load eagerly, on the script streaming thread.
    fs.writeFileSync(pathToBundle, eagerModules(fs.readFileSync(pathToBundle, 'utf8')).code);

    addWrapper(pathToBundle);

    if (cb) cb();
}

// Until https://github.com/evanw/esbuild/pull/513 is merged
// Thanks to https://github.com/prantlf and https://github.com/birkskyum
function addWrapper(path) {
    common.prependFile(
        path,
        [
            '(',
            ' function(root, Plotly) {',
            '  if (typeof module === "object" && module.exports) {',
            '   module.exports = Plotly;',
            '  } else {',
            '   root.moduleName = Plotly;',
            '  }',
            // The factory is called where it is passed, inside parentheses. V8 then
            // compiles it eagerly on the script streaming thread, so the main thread
            // does not parse the whole bundle a second time. Minifiers such as terser
            // cannot move a call out of an argument list, so the bundles that apps
            // build from the npm dist packages keep this benefit too.
            '} (typeof self !== "undefined" ? self : this, (() => {',
            ''
        ].join('\n')
    );

    fsExtra.appendFile(path, ['', 'window.Plotly = Plotly;', 'return Plotly;', '})()));'].join('\n'), common.throwOnError);
}
