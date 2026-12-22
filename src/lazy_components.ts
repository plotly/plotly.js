import isPlainObject from './lib/is_plain_object';

/** The components that an attribute needs, by its name in a trace or a layout. */
const BY_ATTRIBUTE: Record<string, string[]> = {
    annotations: ['annotations', 'annotations3d'],
    coloraxis: ['colorbar'],
    colorbar: ['colorbar'],
    error_x: ['errorbars'],
    error_y: ['errorbars'],
    error_z: ['errorbars'],
    images: ['images'],
    rangeselector: ['rangeselector'],
    rangeslider: ['rangeslider'],
    selections: ['selections', 'shapes'],
    shapes: ['shapes'],
    showscale: ['colorbar'],
    sliders: ['sliders'],
    updatemenus: ['updatemenus']
};

/** The components that a trace type shows by default. */
export const BY_TRACE_TYPE: Record<string, string> = {
    candlestick: 'rangeslider',
    choropleth: 'colorbar',
    choroplethmap: 'colorbar',
    cone: 'colorbar',
    contour: 'colorbar',
    contourcarpet: 'colorbar',
    densitymap: 'colorbar',
    heatmap: 'colorbar',
    histogram2d: 'colorbar',
    histogram2dcontour: 'colorbar',
    isosurface: 'colorbar',
    mesh3d: 'colorbar',
    ohlc: 'rangeslider',
    streamtube: 'colorbar',
    surface: 'colorbar',
    volume: 'colorbar'
};

const isOff = (v: unknown): boolean =>
    v === null ||
    v === undefined ||
    v === false ||
    (Array.isArray(v) && !v.length) ||
    (isPlainObject(v) && (v as any).visible === false);

/** Drawing a shape and selecting points use the same code. */
function componentsOfValue(name: string, v: unknown): string[] {
    if (typeof v !== 'string') return [];
    if (name === 'dragmode' && /^(select|lasso|draw)/.test(v)) return ['selections', 'shapes'];
    if (name === 'clickmode' && v.includes('select')) return ['selections', 'shapes'];
    return [];
}

/**
 * Add the components that a trace, a layout or an update of those needs to `found`.
 * The keys can be paths, such as 'xaxis.rangeslider.visible' or 'shapes[0].x0'.
 */
export function findComponents(container: Record<string, unknown>, found: Set<string>): void {
    for (const [path, v] of Object.entries(container)) {
        if (isOff(v)) continue;
        if (path === 'template') {
            findInTemplate(v, found);
            continue;
        }
        const names = path.split(/[.[\]]+/);
        for (const name of names) {
            for (const component of BY_ATTRIBUTE[name] || []) found.add(component);
        }
        for (const component of componentsOfValue(names[names.length - 1], v)) found.add(component);
        if (isPlainObject(v)) findComponents(v as Record<string, unknown>, found);
    }
}

/**
 * Most templates style the color bars and the error bars of all traces, and do not show them.
 * So these count only if the template turns them on.
 */
function findInTemplate(template: unknown, found: Set<string>): void {
    if (!isPlainObject(template)) return;
    const { data, layout } = template as { data?: Record<string, unknown[]>; layout?: Record<string, unknown> };
    if (layout) {
        const { coloraxis, ...rest } = layout;
        findComponents(rest, found);
    }
    for (const traces of Object.values(data || {})) {
        for (const trace of traces) findShownInTrace(trace, found);
    }
}

function findShownInTrace(container: unknown, found: Set<string>): void {
    if (!isPlainObject(container)) return;
    for (const [name, v] of Object.entries(container as Record<string, any>)) {
        if (name === 'showscale' && v) found.add('colorbar');
        if (name.startsWith('error_') && v.visible) found.add('errorbars');
        findShownInTrace(v, found);
    }
}
