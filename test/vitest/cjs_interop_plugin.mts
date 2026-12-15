import type { Plugin } from 'vite';

const REQUIRE_RE = /\brequire\(\s*(['"])([^'"]+)\1\s*\)/g;
// The semicolon is necessary. Without it, the last item of a multiline array also matches.
// The match must start at column 0. An indented `require()` is inside a block, and hoisting it would make it unconditional.
const SIDE_EFFECT_REQUIRE_RE = /^require\(\s*(['"])([^'"]+)\1\s*\);[ \t]*$/gm;
const NAMED_IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2;?/gm;
const ESM_FILE_RE = /\.(?:ts|mts|mjs)$/;

interface Replacement {
    start: number;
    end: number;
    text: string;
}

function applyReplacements(code: string, replacements: Replacement[]): string {
    let result = '';
    let last = 0;
    for (const { start, end, text } of replacements) {
        result += code.slice(last, start) + text;
        last = end;
    }
    return result + code.slice(last);
}

/**
 * Give CommonJS and ES modules in the repository the same interop that Node.js and esbuild give.
 *
 * `vite-plugin-commonjs` differs from Node.js in three cases, and this plugin rewrites each before it runs:
 * - In a CommonJS file, `require()` of an ES module returns the default export, not the namespace.
 *   The plugin replaces the call with a namespace import, so `require('./x').default` works.
 * - In a CommonJS file, a `require()` statement without a result reads a default export that a prebundled package can lack.
 *   The plugin replaces the statement with a side-effect import.
 * - In an ES module, a named import from a CommonJS file fails if the file assigns an object literal to `module.exports`.
 *   The plugin replaces the named import with a default import and a destructuring assignment.
 *
 * The plugin skips files inside `node_modules`, because Vite prebundles those.
 */
export default function cjsInterop(): Plugin {
    return {
        name: 'plotly:cjs-interop',
        enforce: 'pre',
        async transform(code, id) {
            const path = id.split('?')[0];
            if (path.includes('/node_modules/')) return;

            const isCommonjs = path.endsWith('.js');
            const isEsm = ESM_FILE_RE.test(path);
            if (!isCommonjs && !isEsm) return;

            // Only files in the repository need the rewrite. Vite prebundles packages.
            const resolvesTo = async (spec: string, pattern: RegExp) => {
                const resolved = await this.resolve(spec, id);
                if (!resolved) return false;
                const resolvedPath = resolved.id.split('?')[0];
                return !resolvedPath.includes('/node_modules/') && pattern.test(resolvedPath);
            };

            const hoisted: string[] = [];
            const replacements: Replacement[] = [];

            if (isCommonjs) {
                // A `require()` that stands alone runs the module only for its side effects.
                // The `vite-plugin-commonjs` output reads a default export there, which a prebundled package can lack.
                const sideEffectStarts = new Set<number>();
                for (const match of code.matchAll(SIDE_EFFECT_REQUIRE_RE)) {
                    sideEffectStarts.add(match.index);
                    hoisted.push(`import ${JSON.stringify(match[2])};`);
                    replacements.push({ start: match.index, end: match.index + match[0].length, text: '' });
                }

                for (const match of code.matchAll(REQUIRE_RE)) {
                    if (sideEffectStarts.has(match.index)) continue;
                    if (!(await resolvesTo(match[2], ESM_FILE_RE))) continue;

                    const name = `__esm_require_${hoisted.length}__`;
                    hoisted.push(`import * as ${name} from ${JSON.stringify(match[2])};`);
                    replacements.push({ start: match.index, end: match.index + match[0].length, text: name });
                }
            } else {
                for (const match of code.matchAll(NAMED_IMPORT_RE)) {
                    if (!(await resolvesTo(match[3], /\.js$/))) continue;

                    const name = `__cjs_import_${replacements.length}__`;
                    const bindings = match[1]
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .map((s) => s.replace(/\s+as\s+/, ': '))
                        .join(', ');
                    // Keep the line breaks of a multiline import, so that the lines after it keep their numbers
                    const lineBreaks = '\n'.repeat(match[0].split('\n').length - 1);
                    replacements.push({
                        start: match.index,
                        end: match.index + match[0].length,
                        text: `import ${name} from ${JSON.stringify(match[3])}; const { ${bindings} } = ${name};${lineBreaks}`
                    });
                }
            }

            if (!replacements.length) return;
            replacements.sort((a, b) => a.start - b.start);
            const body = applyReplacements(code, replacements);
            // Put the hoisted imports on the first line. `map: null` tells Vite that no line moved.
            return { code: hoisted.length ? `${hoisted.join(' ')} ${body}` : body, map: null };
        }
    };
}
