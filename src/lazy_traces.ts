/** Loads one trace module or component, for `Plotly.register`. */
type Loader = () => Promise<{ default: unknown }>;
type ApiMethod = (...args: unknown[]) => unknown;
type Plotly = Record<string, unknown> & { register: (module: unknown) => void };

export interface Loaders {
    calendars: Loader;
    traces: Record<string, Loader>;
}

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
 * Add the trace types in `v` to `types`, and 'calendars' if it sets a calendar.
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
            if (typeof t === 'string') types.add(t);
        }
        const isGraphDiv = 'nodeType' in v;
        if (!isGraphDiv && hasCalendar(v)) types.add('calendars');
        for (const key of ['data', 'layout', 'frames']) collect(v[key], types);
    }
}

/**
 * The same API, with traces that load when a figure first uses them.
 *
 * A method that needs a new trace type waits for it. Calls in the meantime wait too, so that all
 * calls run in the order that they came in. When nothing is missing, a call runs at once.
 *
 * @param apiMethods the methods of the registry. A button or a slider calls these, so this wraps them in place.
 */
export function withLazyTraces(plotly: Plotly, loaders: Loaders, apiMethods: Record<string, ApiMethod>): Plotly {
    const all: Record<string, Loader> = Object.assign(Object.create(null), loaders.traces, {
        calendars: loaders.calendars
    });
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
    }

    function wrap(name: string): ApiMethod {
        const method = apiMethods[name];

        return (...args) => {
            const types = new Set<string>();
            for (const arg of args) collect(arg, types);
            // Plotly.restyle(gd, 'type', 'bar')
            if (/restyle$/i.test(name) && args[1] === 'type') collect({ type: args[2] }, types);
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
