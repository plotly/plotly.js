import { BY_TRACE_TYPE, findComponents } from './lazy_components';

/** Loads one trace module or component, for `Plotly.register`. */
type Loader = () => Promise<{ default: unknown }>;
type ApiMethod = (...args: unknown[]) => unknown;
type Plotly = Record<string, unknown> & { register: (module: unknown) => void };

export interface Loaders {
    components: Record<string, Loader>;
    traces: Record<string, Loader>;
}

/** The parts of src/registry.js that this changes. */
interface Registry {
    apiMethodRegistry: Record<string, ApiMethod>;
    componentsRegistry: Record<string, unknown>;
}

/** The defaults of these use those of the other components, so they stay last, in this order. */
const LAST_COMPONENTS = ['legend', 'fx', 'modebar'];

/** The API methods that can bring in a trace type, or that draw what the user put in `gd.data`. */
const METHODS = [
    'addFrames',
    'addTraces',
    'animate',
    'downloadImage',
    'newPlot',
    'react',
    'redraw',
    'relayout',
    'restyle',
    'toImage',
    'update'
];

/** The same for buttons, sliders and drags, which call these through the registry. */
const GUI_METHODS = ['_guiRelayout', '_guiRestyle', '_guiUpdate'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Whether a trace or a layout sets a calendar, which needs the calendars component. */
function hasCalendar(container: Record<string, unknown>): boolean {
    return Object.keys(container).some((key) => {
        const v = container[key];
        if (key.endsWith('calendar') || key.endsWith('.calendar')) return true;
        // the axes of a layout, and those of its 3D scenes
        return /^([xyz]axis\d*|scene\d*)$/.test(key) && isObject(v) && hasCalendar(v);
    });
}

/**
 * Add the names of the trace types and the components that `v` needs to `types`.
 *
 * `v` is an argument of an API method: a graph div, a trace, a layout, a figure, a frame, a list of
 * those, or the attributes of a restyle call. It does not look into the data arrays.
 */
function collect(v: unknown, types: Set<string>): void {
    if (Array.isArray(v)) {
        if (isObject(v[0])) for (const item of v) collect(item, types);
    } else if (isObject(v)) {
        const type = v.type;
        for (const t of Array.isArray(type) ? type : [type]) {
            if (typeof t !== 'string') continue;
            types.add(t);
            if (BY_TRACE_TYPE[t]) types.add(BY_TRACE_TYPE[t]);
        }
        for (const key of ['data', 'layout', 'frames']) collect(v[key], types);
        // a graph div
        if ('nodeType' in v) return;
        const { data, layout, frames, ...rest } = v;
        if (hasCalendar(rest)) types.add('calendars');
        findComponents(rest, types);
    }
}

/**
 * The same API, with traces and components that load when a figure first uses them.
 *
 * A method that needs a new one waits for it. Calls in the meantime wait too, so that all
 * calls run in the order that they came in. When nothing is missing, a call runs at once.
 *
 * @param registry a button or a slider calls the methods in the registry, so this wraps them in place
 */
export function withLazyTraces(plotly: Plotly, loaders: Loaders, registry: Registry): Plotly {
    const { apiMethodRegistry: apiMethods, componentsRegistry } = registry;
    const all: Record<string, Loader> = Object.assign(Object.create(null), loaders.traces, loaders.components);
    const loaded = new Set<string>();
    // the calls that wait for a trace, and a promise for the last of them
    let waiting = 0;
    let queue: Promise<unknown> = Promise.resolve();

    async function load(names: string[]): Promise<void> {
        const modules = await Promise.all(names.map((name) => all[name]()));
        modules.forEach((module, i) => {
            plotly.register(module.default);
            loaded.add(names[i]);
        });
        for (const name of LAST_COMPONENTS) {
            const component = componentsRegistry[name];
            delete componentsRegistry[name];
            componentsRegistry[name] = component;
        }
    }

    function wrap(name: string): ApiMethod {
        const method = apiMethods[name];

        return (...args) => {
            const types = new Set<string>();
            for (const arg of args) collect(arg, types);
            // Plotly.restyle(gd, 'type', 'bar') or Plotly.relayout(gd, 'dragmode', 'lasso')
            if (/(restyle|relayout)$/i.test(name) && typeof args[1] === 'string')
                collect({ [args[1]]: args[2] }, types);
            // Plotly.redraw(gd) with an id
            if (typeof args[0] === 'string') collect(document.getElementById(args[0]), types);

            const missing = [...types].filter((type) => type in all && !loaded.has(type));
            if (!missing.length && !waiting) return method(...args);

            waiting++;
            const ready = Promise.all([queue, load(missing)]);
            const next = () => {
                waiting--;
            };
            queue = ready.then(next, next);
            return ready.then(() => method(...args));
        };
    }

    const lazy = { ...plotly };
    for (const name of METHODS) lazy[name] = apiMethods[name] = wrap(name);
    for (const name of GUI_METHODS) apiMethods[name] = wrap(name);
    return lazy;
}
