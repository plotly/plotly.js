const { environmentPlugin } = require('esbuild-plugin-environment');
const { glsl } = require('esbuild-plugin-glsl');
const fs = require('fs');
const path = require('path');
const constants = require('./tasks/util/constants.js');

// Load a CSS file as a module that adds the stylesheet to the page.
// The module calls `addStyleSheet`, so that the `<style>` element carries the CSP nonce of the page.
const inlineCSSPlugin = {
    name: 'inline-css',
    setup(build) {
        const pathToDom = JSON.stringify(path.join(constants.pathToSrc, 'lib', 'dom.js'));

        build.onLoad({ filter: /\.css$/ }, async (args) => {
            const uid = JSON.stringify(path.basename(args.path, '.css'));
            const css = JSON.stringify(await fs.promises.readFile(args.path, 'utf8'));

            return { contents: `require(${pathToDom}).addStyleSheet(${uid}, ${css});`, loader: 'js' };
        });
    }
};

// Default config used when building library
const esbuildConfig = {
    entryPoints: ['./lib/index.js'],
    format: 'iife',
    globalName: 'Plotly',
    bundle: true,
    minify: false,
    sourcemap: false,
    plugins: [inlineCSSPlugin, glsl({ minify: true }), environmentPlugin({ NODE_DEBUG: false })],
    alias: {
        // Force users of regl (gl-text) to use the plotly flavor to deduplicate code
        regl: '@plotly/regl',
        stream: 'stream-browserify'
    },
    define: {
        global: 'window',
        'define.amd': 'false'
    },
    target: 'es2016',
    logLevel: 'info'
};

// Config used when building bundle to serve test dashboard
const devtoolsConfig = {
    entryPoints: [path.join(constants.pathToRoot, 'devtools', 'test_dashboard', 'devtools.js')],
    outfile: path.join(constants.pathToRoot, 'build', 'test_dashboard-bundle.js'),
    format: 'cjs',
    globalName: 'Tabs',
    bundle: true,
    minify: false,
    sourcemap: false,
    plugins: [glsl({ minify: true })],
    define: { global: 'window' },
    target: 'es2016',
    logLevel: 'info'
};

// Config used when building plotly.js for local development
const localDevConfig = {
    ...esbuildConfig,
    outfile: './build/plotly.js'
};

// Config used when building bundle to serve regl
const localDevReglCodegenConfig = {
    ...devtoolsConfig,
    entryPoints: [path.join(constants.pathToRoot, 'devtools/regl_codegen', 'devtools.js')],
    outfile: './build/regl_codegen-bundle.js'
};

module.exports = {
    devtoolsConfig,
    esbuildConfig,
    localDevConfig,
    localDevReglCodegenConfig
};
