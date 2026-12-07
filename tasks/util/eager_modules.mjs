import { createRequire } from 'module';

// acorn comes with falafel, a dev dependency. The `overrides` in package.json pin its version.
const requireFromFalafel = createRequire(createRequire(import.meta.url).resolve('falafel'));
const acorn = requireFromFalafel('acorn');

const isFunction = (node) =>
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionDeclaration';

// Visit every node below `root`. Return false from `visit` to skip the children of a node.
function walk(root, visit) {
    const stack = [root];
    while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node.type !== 'string') continue;
        if (visit(node) === false) continue;
        for (const key in node) {
            const value = node[key];
            if (Array.isArray(value)) stack.push(...value);
            else if (value && typeof value.type === 'string') stack.push(value);
        }
    }
}

/**
 * Make V8 compile the modules that run at load eagerly.
 *
 * esbuild wraps each module in a function and passes it to its `__commonJS` or
 * `__esm` helper. V8 compiles such a function lazily: it only pre-parses the
 * body at load, and parses it a second time on the main thread when the module
 * runs. V8 compiles a function in parentheses eagerly instead, on the script
 * streaming thread while the file downloads.
 *
 * Only the modules that run while the bundle loads get parentheses. A module
 * that is only required inside a function, such as maplibre-gl, stays lazy.
 * The parentheses do not change what the code does.
 *
 * @param {string} code: esbuild output, minified or not
 * @returns {object}: { code, eager, lazy } with the number of eager and lazy modules
 */
export default function eagerModules(code) {
    const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script' });

    // The helpers: `(cb, mod) => function __require() { ... { exports: {} } ... }`
    // and `(fn, res) => function __init() { ... (fn = 0) ... }`, with any names.
    const helpers = new Set();
    walk(ast, (node) => {
        if (node.type !== 'VariableDeclarator' || node.init?.type !== 'ArrowFunctionExpression') return;
        if (!isFunction(node.init.body)) return;
        const text = code.slice(node.init.start, node.init.end).replace(/\s/g, '');
        if (text.length > 400) return;
        if (text.includes('exports:{}') || /\(\w+=0\)/.test(text)) helpers.add(node.id.name);
    });

    // The module functions, by the name of the variable that runs them.
    // Minified: `var x = helper((exports, module) => { ... })`.
    // Not minified: `var require_x = helper({ "path"(exports, module) { ... } })`.
    const modules = new Map();
    walk(ast, (node) => {
        if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier') return;
        const call = node.init;
        if (call?.type !== 'CallExpression' || !helpers.has(call.callee.name)) return;
        const arg = call.arguments[0];
        if (arg && isFunction(arg)) {
            modules.set(node.id.name, { fn: arg, property: null });
        } else if (arg?.type === 'ObjectExpression' && arg.properties.length === 1) {
            const property = arg.properties[0];
            if (property.value && isFunction(property.value))
                modules.set(node.id.name, { fn: property.value, property });
        }
    });

    // The modules that a function body runs at once: calls outside any nested
    // function, and calls inside functions that are invoked where they are written.
    const runsNow = (body) => {
        const names = [];
        walk(body, (node) => {
            if (node !== body && isFunction(node)) return false;
            if (node.type === 'CallExpression') {
                if (modules.has(node.callee.name)) names.push(node.callee.name);
                if (isFunction(node.callee)) names.push(...runsNow(node.callee.body));
            }
        });
        return names;
    };

    const atLoad = new Set();
    const queue = runsNow(ast);
    while (queue.length) {
        const name = queue.pop();
        if (atLoad.has(name)) continue;
        atLoad.add(name);
        const { fn } = modules.get(name);
        queue.push(...runsNow(fn.body));
    }

    const inserts = [];
    for (const name of atLoad) {
        const { fn, property } = modules.get(name);
        if (property?.method) {
            // `"path"(exports, module) { ... }` -> `"path": (function(exports, module) { ... })`
            inserts.push([fn.start, ': (function'], [fn.end, ')']);
        } else {
            inserts.push([fn.start, '('], [fn.end, ')']);
        }
    }
    inserts.sort((a, b) => a[0] - b[0]);

    let out = '';
    let last = 0;
    for (const [at, text] of inserts) {
        out += code.slice(last, at) + text;
        last = at;
    }
    out += code.slice(last);

    return { code: out, eager: atLoad.size, lazy: modules.size - atLoad.size };
}
