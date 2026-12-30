/**
 * Internal GraphDiv types (not in public API)
 *
 * The `gd` parameter appears throughout the codebase and represents
 * the graph div element with plotly-specific properties attached.
 * Commonly referred to as `gd` in the codebase.
 */

import type { Data, Layout } from '../generated/schema';
import type { KeyboardModifierKeys } from '../lib/common';
import type { Config } from './config';
import type { CalcData, FullData } from './data.internal';
import type { FullLayout } from './layout.internal';

/**
 * Graph context containing environment info (mirrors Config for internal storage).
 *
 * Stored on `gd._context`. Mostly the resolved `Config`, but the index
 * signature allows trace modules and components to stash module-specific
 * runtime state alongside the user-visible config.
 */
export interface GraphContext extends Partial<Config> {
    /** Module-specific runtime state attached to the context. */
    [key: string]: any;
}

/**
 * The main graph div element that Plotly operates on.
 * This is an HTMLDivElement with additional Plotly-specific properties.
 */
export interface GraphDiv extends HTMLDivElement {
    /** Removes the listener that resizes the plot when `config.responsive` is on */
    _clearResponsive?: () => void;
    /** Resolved configuration plus internal context. */
    _context?: GraphContext;
    /** True while an inline edit is in progress (e.g. axis title rename). */
    _editing?: boolean;
    /** Identifies the pending redraw for web fonts. A later draw or a purge replaces or deletes the token. */
    _fontLoadToken?: object;
    /** Trace data after defaults are applied. */
    _fullData?: FullData[];
    /** Layout after defaults are applied. */
    _fullLayout?: FullLayout;
    /** Most recent hover payloads (used to deduplicate hover events). */
    _hoverdata?: any[];
    /** Image nodes with blob URLs to release after removal or on purge. */
    _imageBlobNodes?: SVGImageElement[];
    /** True once `Plotly.plot`/`newPlot` has run at least once. */
    _initialized?: boolean;
    /** Special keyboard modifiers that the user is currently pressing */
    _modifierKeys?: KeyboardModifierKeys;
    /** Outstanding async operations the next call must await. */
    _promises?: Promise<any>[];
    /** Transient state used during transitions and animations. */
    _transitionData?: any;
    /** True while a transition/animation is running. */
    _transitioning?: boolean;
    /** Removes the window listeners added by `modifier_keys.track`. */
    _untrackModifierKeys?: () => void;
    /** Per-subplot, per-trace `calcdata` arrays produced by the calc step. */
    calcdata?: CalcData[][];
    /** User-supplied config object. */
    config?: Partial<Config>;
    /** User-supplied data array. */
    data?: Data[];
    /** Plotly event emitter; bound to `EventEmitter` once initialized. */
    emit?: (event: string, ...args: any[]) => void;
    /** User-supplied layout object. */
    layout?: Partial<Layout>;
    /** Misc plotly-internal properties (module bookkeeping, caches, etc.). */
    [key: string]: any;
}
