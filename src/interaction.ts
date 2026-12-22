/**
 * Hover, drag and the mode bar: the code that a plot needs after its first draw.
 *
 * src/core.js has this code from the start. lib/index-lazy.js draws the first plot without it, and
 * then loads it. The promise of that plot waits for it, so code that awaits a plot does not see
 * a difference.
 */
interface Parts {
    hover: (...args: unknown[]) => void;
    loneHover: (...args: unknown[]) => unknown;
    initInteractions: (gd: unknown) => void;
    updateFx: (gd: unknown) => void;
    updateCursor: (gd: unknown) => void;
    manageModeBar: (gd: unknown) => void;
}
type Loader = () => Promise<{ default: Parts }>;

let parts: Parts | null = null;
let loader: Loader;
let loading: Promise<void> | null = null;

export function setParts(newParts: Parts): void {
    parts = newParts;
}

export function setLoader(newLoader: Loader): void {
    parts = null;
    loading = null;
    loader = newLoader;
}

/** Load the code. This gives nothing when it is there, so that a plot can go on at once. */
export function load(): Promise<void> | undefined {
    if (parts) return undefined;
    loading ||= loader().then((module) => setParts(module.default));
    return loading;
}

/** Run now, or after the load: a page can call this as soon as it called `newPlot`. */
export const hover: Parts['hover'] = (...args) => (parts ? parts.hover(...args) : load()!.then(() => hover(...args)));
export const loneHover: Parts['loneHover'] = (...args) =>
    parts ? parts.loneHover(...args) : load()!.then(() => loneHover(...args));

/** Before the load these do nothing: the first plot calls them all after it. */
export const initInteractions: Parts['initInteractions'] = (gd) => parts?.initInteractions(gd);
export const updateFx: Parts['updateFx'] = (gd) => parts?.updateFx(gd);
export const updateCursor: Parts['updateCursor'] = (gd) => parts?.updateCursor(gd);
export const manageModeBar: Parts['manageModeBar'] = (gd) => parts?.manageModeBar(gd);
