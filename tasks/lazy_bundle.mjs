/**
 * Bundle lib/index-lazy.js as ES modules: one file with the core, and files with the traces that
 * the core loads when a figure first uses them.
 *
 * esbuild splits the code by the set of traces that use it, which puts the core in about 40 files.
 * So a second pass joins the files that every page needs.
 *
 * The file of a trace or a component has its plain name, such as bar.js. So a page that knows its
 * chart types can load them together with the core: <script type="module" src="bar.js"></script>.
 */
import path from 'path';

import { build } from 'esbuild';
import fsExtra from 'fs-extra';

import { esbuildConfig } from '../esbuild-config.js';
import esbuildPluginStripMeta from './compress_attributes.js';
import constants from './util/constants.js';

const CORE = 'plotly-lazy.min.js';
const outdir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(constants.pathToDist, 'lazy');

// these lists are written by hand, so fail when a trace or a component is in one of them only
const modulesOf = (pattern, ...files) =>
    files
        .flatMap((file) => [...fsExtra.readFileSync(path.join(constants.pathToRoot, file), 'utf8').matchAll(pattern)])
        .map((match) => match[1])
        .filter((name) => name !== './core')
        .sort()
        .join(' ');
const TRACE = /(?:require|import)\('(\.\/\w+)'\)/g;
const COMPONENT = /\/components\/(\w+)'\)/g;
if (
    modulesOf(TRACE, 'lib/index.js') !== modulesOf(TRACE, 'lib/index-lazy.js') ||
    modulesOf(COMPONENT, 'src/core.js') !== modulesOf(COMPONENT, 'src/core_lazy.js', 'lib/index-lazy.js')
) {
    throw new Error('lib/index.js and lib/index-lazy.js do not have the same traces and components.');
}

const { outputFiles, metafile } = await build({
    ...esbuildConfig,
    entryPoints: [path.join(constants.pathToLib, 'index-lazy.js')],
    format: 'esm',
    globalName: undefined,
    splitting: true,
    chunkNames: '[name]-[hash]',
    minify: true,
    metafile: true,
    write: false,
    outdir,
    plugins: esbuildConfig.plugins.concat([esbuildPluginStripMeta]),
    logLevel: 'warning'
});

const files = new Map(outputFiles.map((file) => [path.basename(file.path), file.text]));
const outputs = new Map(Object.entries(metafile.outputs).map(([file, output]) => [path.basename(file), output]));
const entry = 'index-lazy.js';

/** The file and all files that it imports, and that those import, without the dynamic imports. */
function staticImports(file, found = new Set()) {
    if (found.has(file)) return found;
    found.add(file);
    for (const { path: imported, kind } of outputs.get(file).imports) {
        if (kind === 'import-statement') staticImports(path.basename(imported), found);
    }
    return found;
}

const coreFiles = staticImports(entry);
const coreIds = new Map([...coreFiles].map((file, i) => [file, `_${i.toString(36)}`]));
const id = (file) => coreIds.get(file);

/** The core has all files that every page needs, and exports what the trace files import from those. */
const coreSource = [
    `export { default } from './${entry}';`,
    ...[...coreFiles]
        .filter((file) => file !== entry)
        .map((file) => {
            const names = outputs.get(file).exports.map((name) => `${name} as ${id(file)}_${name}`);
            return `export { ${names.join(', ')} } from './${file}';`;
        })
].join('\n');

/** Import from the core what is now in the core: `import{a as b}from"./chunk-X.js"`. */
const importFromCore = (text) =>
    text.replace(/import\s*(?:\{([^}]*)\}\s*from\s*)?"\.\/([\w.-]+)"/g, (statement, names, file) => {
        if (!coreFiles.has(file)) return statement;
        if (!names) return `import"./${CORE}"`;
        const renamed = names.split(',').map((name) => {
            const [from, to] = name.trim().split(' as ');
            return `${id(file)}_${from} as ${to || from}`;
        });
        return `import{${renamed.join(',')}}from"./${CORE}"`;
    });

/** Start to load all files of a trace at once, not when the browser finds the import in the file before. */
const importTogether = (text) =>
    text.replace(/import\("\.\/([\w.-]+)"\)/g, (statement, file) => {
        const others = [...staticImports(file)].filter((other) => other !== file && !coreFiles.has(other));
        if (!others.length) return statement;
        return `Promise.all([${[file, ...others].map((other) => `import("./${other}")`).join(',')}]).then(m=>m[0])`;
    });

const virtualFiles = {
    name: 'virtual-files',
    setup({ onResolve, onLoad }) {
        onResolve({ filter: /.*/ }, ({ path: file, kind }) =>
            kind === 'dynamic-import' ? { path: file, external: true } : { path: path.basename(file), namespace: 'v' }
        );
        onLoad({ filter: /.*/, namespace: 'v' }, ({ path: file }) => ({
            contents: file === CORE ? coreSource : importTogether(files.get(file))
        }));
    }
};

fsExtra.emptyDirSync(outdir);
await build({
    entryPoints: [CORE],
    bundle: true,
    format: 'esm',
    minify: true,
    target: esbuildConfig.target,
    outfile: path.join(outdir, CORE),
    banner: { js: constants.licenseDist },
    plugins: [virtualFiles],
    logLevel: 'warning'
});

const plainNames = new Map(
    [...outputs]
        .filter(([file, { entryPoint }]) => entryPoint && file !== entry)
        .map(([file]) => [file, file.replace(/-\w+\.js$/, '.js')])
);
const usePlainNames = (text) =>
    text.replace(/"\.\/([\w-]+\.js)"/g, (match, file) =>
        plainNames.has(file) ? `"./${plainNames.get(file)}"` : match
    );

const coreFile = path.join(outdir, CORE);
fsExtra.writeFileSync(coreFile, usePlainNames(fsExtra.readFileSync(coreFile, 'utf8')));
for (const [file, text] of files) {
    if (coreFiles.has(file)) continue;
    fsExtra.writeFileSync(path.join(outdir, plainNames.get(file) || file), usePlainNames(importFromCore(text)));
}
