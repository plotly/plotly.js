import d3 from '@plotly/d3';
import Lib from '../../lib';
import svgTextUtils from '../../lib/svg_text_utils';
import Registry from '../../registry';
import Color from '../color';
import { hasColorscale, makeColorScaleFuncFromTrace } from '../colorscale/helpers';
import Drawing from '../drawing';
import { getColors as getTagColors } from './hover_tag';

const { select } = d3 as any;

// Prototype of an opt-in card for the unified hover modes, and for any single point in the *html* renderer.
// `src/css/_hovercard.scss` holds the look of the HTML card. The inline styles here only place it.
// The card element survives from one point to the next, so CSS transitions can move it.

const MOVE_MS = 160;
const FADE_MS = 140;
const EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

const BREAK = /^<br\s*\/?>/i;
const BREAKS = /<br\s*\/?>/i;

const PAD_X = 12;
const PAD_Y = 10;
const ROW_GAP = 6;
const COLUMN_GAP = 20;
const KEY_WIDTH = 10;
const KEY_GAP = 8;
const ANCHOR_GAP = 16;
const POINT_GAP = 10;
const EDGE_GAP = 4;
const RADIUS = 8;
const SVG_SHADOW = 'drop-shadow(0 1px 1px rgba(0, 0, 0, 0.10)) drop-shadow(0 4px 9px rgba(0, 0, 0, 0.14))';

export interface CardRow {
    /** Color of the key. Without a color, the row has no key. */
    color?: string;
    name: string;
    text: string;
    pt: any;
}

export interface CardOptions {
    /** 'x' or 'y', the axis that the points share. Leave it out for a card with one point. */
    axLetter?: 'x' | 'y';
    /** The element that `loneHover` draws in, if the point has pixel positions relative to it */
    container?: Element;
    /** Pixel range of the crosshair along the other axis */
    crosshairSpan?: [number, number];
    pointerX?: number;
    pointerY?: number;
    /** The hovered points in the order of the event data */
    points: any[];
    rows: CardRow[];
    title: string;
    /** Color of the key next to the title */
    titleColor?: string;
}

interface CardStyle {
    background: string;
    border?: string;
    font: any;
    text: string;
}

interface Size {
    height: number;
    width: number;
}

interface CardState {
    calcdata?: any;
    card: any;
    container?: Element;
    content: string;
    hiddenAt: number;
    layer: any;
    opts?: CardOptions;
    pinned: boolean;
    renderer: 'svg' | 'html';
    size: Size;
    unpin?: () => void;
    visible: boolean;
}

/**
 * Draw or move the hover card, the crosshair and the point highlights.
 *
 * @param gd - the graph div
 * @param opts - the rows to show and the position of the pointer
 */
export function draw(gd: any, opts: CardOptions): void {
    const state = getState(gd);
    if (state.pinned) return;

    const { hoverlabel } = gd._fullLayout;
    const isHtml = state.renderer === 'html';
    // A card that is still fading out glides to the next point. A hidden card must appear in place.
    const snap = !state.visible && Date.now() - state.hiddenAt > FADE_MS;

    state.container = opts.container;
    state.opts = opts;
    drawEmphasis(gd, state, opts, snap);

    state.card.style('display', null);

    const content = JSON.stringify([
        opts.title,
        opts.titleColor,
        opts.rows.map((row) => [row.name, row.text, row.color, hasLineKey(row.pt)]),
        opts.points.map((pt) => [pt.trace.uid, pt.index]),
        hoverlabel
    ]);
    // The same point can have new data after an update, and only the custom function knows what it reads
    if (content !== state.content || gd.calcdata !== state.calcdata) {
        state.content = content;
        state.calcdata = gd.calcdata;
        if (isHtml) fillHtml(gd, state, opts);
        else state.size = fillSvg(gd, state, opts, hoverlabel);
    }
    if (isHtml) measureHtml(state);

    place(gd, state, snap);

    state.visible = true;
    state.layer.style('opacity', 1);
    if (isHtml) state.card.style('opacity', 1);
}

/**
 * Draw the card for one hovered point.
 *
 * @param gd - the graph div
 * @param pt - the hovered point
 * @param label - the text and the name that a standard label shows, and the color of the point
 * @param container - the element that `loneHover` draws in, for a point that comes from there
 */
export function drawPoint(
    gd: any,
    pt: any,
    label: { color?: string; name: string; text: string },
    container?: Element
): void {
    const { card } = gd._fullLayout.hoverlabel;
    const hasContent =
        label.text ||
        label.name ||
        card.title.text ||
        card.rows.some((row: any) => row.visible) ||
        gd._context.renderHoverCard;
    if (!hasContent || ['none', 'skip'].includes(pt.hoverinfo || pt.trace.hoverinfo)) {
        hide(gd);
        return;
    }

    const color = getScaleColor(pt) || label.color;
    const { orientation } = pt.trace;
    const [positionLabel, sizeLabel] = orientation === 'h' ? [pt.yLabel, pt.xLabel] : [pt.xLabel, pt.yLabel];
    const isPlainBar =
        isBarLike(pt) &&
        positionLabel !== undefined &&
        label.text === `(${pt.xLabel}, ${pt.yLabel})` &&
        !pt.hovertemplate;
    const rows: CardRow[] = isPlainBar
        ? [{ name: label.name || getAxisName(orientation === 'h' ? pt.xa : pt.ya, ''), text: sizeLabel, pt }]
        : getPointRows(pt, label.text).map(([name, text]) => ({ name, text, pt }));
    // Match the unified card, with the position of the bar as the title
    let title = isPlainBar ? positionLabel : label.name;
    // Without a name, the first line identifies the point, for example a pie slice or a candlestick date
    if (!title && rows.length > 1 && !rows[0].name) title = rows.shift()!.text;
    if (title && rows.length === 1 && rows[0].text === title) rows.pop();
    if (!title && !card.title.text && rows.length) rows[0].color = color;

    draw(gd, { container, points: [pt], rows, title, titleColor: color });
}

/** Split the text of a standard label into rows with a name and a value */
function getPointRows(pt: any, text: string): [string, string][] {
    if (!text) return [];
    // The author of a template chose its layout, so keep each line as it is
    if (pt.hovertemplate) return [['', text]];

    const { xLabel, yLabel } = pt;
    const coordinates = `(${xLabel}, ${yLabel})`;
    const rows: [string, string][] = [];
    if (xLabel !== undefined && yLabel !== undefined && text.startsWith(coordinates)) {
        rows.push([getAxisName(pt.xa, 'x'), xLabel], [getAxisName(pt.ya, 'y'), yLabel]);
        text = text.slice(coordinates.length).replace(BREAK, '');
    }
    for (const line of text.split(BREAKS)) {
        const pair = /^([^:<]+): (.+)$/.exec(line);
        if (pair) rows.push([pair[1], pair[2]]);
        else if (line) rows.push(['', line]);
    }
    return rows;
}

function getAxisName(ax: any, letter: string): string {
    // The full title falls back to a placeholder, so look for the one the user set
    return ax._input?.title?.text ? ax.title.text : letter;
}

/** The color that a color scale gives to the point, for traces that do not pass it on, such as maps */
function getScaleColor(pt: any): string | undefined {
    const z = pt.zLabelVal ?? pt.z;
    if (typeof z !== 'number' || !pt.trace.z || !hasColorscale(pt.trace)) return undefined;
    return makeColorScaleFuncFromTrace(pt.trace)(z) as string;
}

function place(gd: any, state: CardState, snap: boolean): void {
    const { x, y } = getPosition(gd, state, state.opts!);
    moveTo(state.card, x, y, snap);
}

function measureHtml(state: CardState): void {
    const node = state.card.node();
    state.size = { width: node.offsetWidth, height: node.offsetHeight };
}

/**
 * Fade out the card. A pinned card stays.
 *
 * @param gd - the graph div
 * @param container - hide the card only if `loneHover` drew it for this element
 */
export function hide(gd: any, container?: Element): void {
    const state: CardState | undefined = gd._hoverCard;
    if (!state || (container && state.container !== container)) return;
    // The points move under a pinned card when the user pans or zooms
    if (state.pinned && gd._dragging) state.unpin?.();
    if (state.pinned || !state.visible) return;

    state.visible = false;
    state.hiddenAt = Date.now();
    state.layer.style('opacity', 0);
    if (state.renderer === 'html') {
        state.card.style('opacity', 0);
        // A transparent card near the edge of the viewport would still widen the page
        setTimeout(() => {
            if (!state.visible) state.card.style('display', 'none');
        }, FADE_MS);
    }
}

/**
 * Pin the visible HTML card so that the user can select its text and click its links.
 * A second call unpins it, and so do Escape and a press outside the graph.
 *
 * @param gd - the graph div
 */
export function togglePin(gd: any): void {
    const state: CardState | undefined = gd._hoverCard;
    if (!state || state.renderer !== 'html') return;
    if (state.pinned) {
        state.unpin?.();
        return;
    }
    if (!state.visible) return;

    const onKeydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') state.unpin?.();
    };
    const onPointerdown = (event: Event) => {
        if (!event.composedPath().includes(gd)) state.unpin?.();
    };

    state.pinned = true;
    state.card.classed('hovercard-pinned', true).style('pointer-events', 'all');
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('pointerdown', onPointerdown);

    state.unpin = () => {
        document.removeEventListener('keydown', onKeydown);
        document.removeEventListener('pointerdown', onPointerdown);
        state.pinned = false;
        state.unpin = undefined;
        state.card.classed('hovercard-pinned', false).style('pointer-events', 'none');
        hide(gd);
    };
}

function getState(gd: any): CardState {
    const fullLayout = gd._fullLayout;
    const { renderer } = fullLayout.hoverlabel;
    const old: CardState | undefined = gd._hoverCard;
    if (old) {
        if (old.renderer === renderer && fullLayout._hoverpaper.node().contains(old.layer.node())) return old;
        old.unpin?.();
        old.layer.remove();
        old.card.remove();
    }

    const layer = fullLayout._hoverpaper
        .append('g')
        .classed('hovercardlayer', true)
        .style({ opacity: 0, transition: transition('opacity', FADE_MS) });
    const card =
        renderer === 'html'
            ? fullLayout._paperdiv.append('div').classed('hovercard', true).style({
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  'pointer-events': 'none',
                  opacity: 0
              })
            : layer.append('g').classed('hovercard', true);

    gd._hoverCard = {
        card,
        content: '',
        hiddenAt: 0,
        layer,
        pinned: false,
        renderer,
        size: { width: 0, height: 0 },
        visible: false
    };
    if (renderer === 'html') {
        // An image or a web font can change the size after the card is in place
        const state: CardState = gd._hoverCard;
        new ResizeObserver(() => {
            // A purge removes the card
            if (!card.node().isConnected) return;
            const { width, height } = state.size;
            measureHtml(state);
            const changed = width !== state.size.width || height !== state.size.height;
            if (state.visible && changed && gd._hoverCard === state) place(gd, state, false);
        }).observe(card.node());
    }
    return gd._hoverCard;
}

function transition(property: string, ms: number): string {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : `${property} ${ms}ms ${EASING}`;
}

function moveTo(selection: any, x: number, y: number, snap: boolean): void {
    const node: HTMLElement | SVGElement = selection.node();
    const transform = `translate(${x}px, ${y}px)`;
    if (snap) {
        node.style.transition = 'none';
        node.style.transform = transform;
        // Flush the styles, or the browser merges both changes and the element still glides
        node.getBoundingClientRect();
    }
    node.style.transition = `${transition('transform', MOVE_MS)}, ${transition('opacity', FADE_MS)}`.replace(
        /^none, none$/,
        'none'
    );
    node.style.transform = transform;
}

function isBarLike(pt: any): boolean {
    return Registry.traceIs(pt.trace, 'bar-like');
}

function isScatter(pt: any): boolean {
    return ['scatter', 'scattergl'].includes(pt.trace.type);
}

/**
 * Get the color of a point in a unified label.
 *
 * @param pt - the hovered point
 * @returns the color of the marker, or else of the trace
 */
export function getColor(pt: any): string {
    const color = pt.mc || pt.color;
    return Array.isArray(color) ? color[0] : color;
}

function getUnifiedStyle({ bgcolor, bordercolor, font }: any): CardStyle {
    return {
        background: bgcolor,
        // The legend's default border is too heavy for a card with a shadow
        border: bordercolor !== Color.defaultLine ? bordercolor : undefined,
        font,
        text: font.color
    };
}

function getBarExtent(rows: CardRow[], letter: 'x' | 'y'): [number, number] | null {
    let start = Infinity;
    let end = -Infinity;
    for (const { pt } of rows) {
        if (!isBarLike(pt)) continue;
        const offset = pt[`${letter}a`]._offset;
        start = Math.min(start, offset + pt[`${letter}0`], offset + pt[`${letter}1`]);
        end = Math.max(end, offset + pt[`${letter}0`], offset + pt[`${letter}1`]);
    }
    return start < end ? [start, end] : null;
}

function getCenter(pt: any, letter: 'x' | 'y'): number {
    return pt[`${letter}a`]._offset + (pt[`${letter}0`] + pt[`${letter}1`]) / 2;
}

function drawEmphasis(gd: any, state: CardState, opts: CardOptions, snap: boolean): void {
    const { axLetter, crosshairSpan, rows } = opts;
    const { hoverlabel, plot_bgcolor: plotColor, paper_bgcolor: paperColor } = gd._fullLayout;
    const isX = axLetter === 'x';
    const [pt] = opts.points;
    const ax = pt[`${axLetter}a`];
    const counterAx = pt[isX ? 'ya' : 'xa'];
    const barExtent = axLetter ? getBarExtent(rows, axLetter) : null;

    const band = state.layer.selectAll('rect.hovercard-band').data(barExtent ? [barExtent] : []);
    band.enter().insert('rect', ':first-child').classed('hovercard-band', true);
    band.exit().remove();
    band.each(function (this: Element, extent: [number, number]) {
        const length = extent[1] - extent[0];
        select(this)
            .attr({ width: isX ? length : counterAx._length, height: isX ? counterAx._length : length, rx: 2 })
            .call(Color.fill, Color.addOpacity(hoverlabel.font.color, 0.1));
        moveTo(select(this), isX ? extent[0] : counterAx._offset, isX ? counterAx._offset : extent[0], snap);
    });

    const line = state.layer
        .selectAll('line.hovercard-crosshair')
        .data(crosshairSpan && !barExtent ? [crosshairSpan] : []);
    line.enter().insert('line', ':first-child').classed('hovercard-crosshair', true);
    line.exit().remove();
    line.each(function (this: Element, span: [number, number]) {
        const center = getCenter(pt, axLetter!);
        // `spikecolor` always has a value in the unified modes, so look for the one the user set
        const color = ax._input.spikecolor || Color.addOpacity(hoverlabel.font.color, 0.35);
        select(this)
            .attr({
                x1: 0,
                x2: isX ? 0 : span[1] - span[0],
                y1: 0,
                y2: isX ? span[1] - span[0] : 0,
                'stroke-width': ax._input.spikethickness || 1
            })
            .call(Color.stroke, color)
            .call(Drawing.dashLine, ax._input.spikedash || 'solid', ax._input.spikethickness || 1);
        moveTo(select(this), isX ? center : span[0], isX ? span[0] : center, snap);
    });

    const dots = state.layer
        .selectAll('g.hovercard-dot')
        .data(
            axLetter
                ? rows.filter((row) => isScatter(row.pt))
                : isScatter(pt)
                  ? [{ pt, color: opts.titleColor, name: '', text: '' }]
                  : [],
            (row: CardRow) => row.pt.trace.uid
        );
    const surface = Color.combine(plotColor, paperColor);
    const enter = dots.enter().insert('g', 'g.hovercard').classed('hovercard-dot', true);
    enter.append('circle').classed('hovercard-halo', true).style('opacity', 0.2);
    enter.append('circle').classed('hovercard-point', true).style('stroke-width', '2px');
    dots.exit().remove();
    dots.each(function (this: Element, row: CardRow) {
        const dot = select(this);
        const isNew = !dot.style('transform') || dot.style('transform') === 'none';
        // A large marker must not end up with a small dot on top of it
        const radius = axLetter ? 5 : Math.max(5, (row.pt.x1 - row.pt.x0) / 2);
        dot.select('.hovercard-halo').attr('r', radius + 5);
        dot.select('.hovercard-point').attr('r', radius);
        dot.selectAll('circle').call(Color.fill, row.color).call(Color.stroke, surface);
        dot.select('.hovercard-halo').style('stroke', 'none');
        moveTo(dot, getCenter(row.pt, 'x'), getCenter(row.pt, 'y'), snap || isNew);
    });
}

function fillSvg(gd: any, state: CardState, opts: CardOptions, hoverlabel: any): Size {
    const { card } = state;
    const { font } = hoverlabel;
    const { background, border = Color.addOpacity(font.color, 0.12), text: textColor } = getUnifiedStyle(hoverlabel);
    const mutedColor = Color.addOpacity(textColor, 0.72);
    const lineHeight = font.size * 1.3;

    card.selectAll('*').remove();
    const box = card.append('rect').attr({ rx: RADIUS, 'stroke-width': 1 }).style('filter', SVG_SHADOW);
    box.call(Color.fill, background).call(Color.stroke, border);

    const addText = (text: string, color: string, weight: string | number) => {
        const selection = card
            .append('text')
            .attr('data-notex', 1)
            .style({ 'font-variant-numeric': 'tabular-nums', 'white-space': 'pre' })
            .call(Drawing.font, { ...font, color, weight })
            .text(text)
            .call(svgTextUtils.positionText, 0, 0)
            .call(svgTextUtils.convertToTspans, gd);
        return { selection, width: selection.node().getBBox().width, lines: svgTextUtils.lineCount(selection) };
    };

    const title = opts.title ? addText(opts.title, mutedColor, font.weight) : null;
    const cells = opts.rows.map((row) => ({
        color: row.color,
        pt: row.pt,
        name: addText(row.name, mutedColor, font.weight),
        value: addText(row.text, textColor, 600)
    }));

    const nameX = PAD_X + KEY_WIDTH + KEY_GAP;
    const nameWidth = Math.max(...cells.map((cell) => cell.name.width));
    const valueWidth = Math.max(...cells.map((cell) => cell.value.width));
    const valueX = nameX + (nameWidth ? nameWidth + COLUMN_GAP : 0);
    const width = Math.max(valueX + valueWidth, PAD_X + (title ? title.width : 0)) + PAD_X;

    let top = PAD_Y;
    if (title) {
        title.selection.call(svgTextUtils.positionText, PAD_X, top + font.size);
        top += title.lines * lineHeight + ROW_GAP;
    }
    for (const { color, name, pt, value } of cells) {
        const isLine = hasLineKey(pt);
        const keyHeight = isLine ? 3 : KEY_WIDTH - 2;
        const keyWidth = isLine ? KEY_WIDTH : KEY_WIDTH - 2;
        card.append('rect')
            .attr({
                x: PAD_X + (KEY_WIDTH - keyWidth) / 2,
                y: top + (lineHeight - keyHeight) / 2,
                width: keyWidth,
                height: keyHeight,
                rx: 1.5
            })
            .call(Color.fill, color);
        name.selection.call(svgTextUtils.positionText, nameX, top + font.size);
        value.selection.attr('text-anchor', 'end').call(svgTextUtils.positionText, width - PAD_X, top + font.size);
        top += Math.max(name.lines, value.lines) * lineHeight + ROW_GAP;
    }
    const height = top - ROW_GAP + PAD_Y;
    box.attr({ width, height });

    return { width, height };
}

function fillHtml(gd: any, state: CardState, opts: CardOptions): void {
    const { hoverlabel } = gd._fullLayout;
    const { card: templates } = hoverlabel;
    const [pt] = opts.points;
    const isUnified = !!opts.axLetter;
    const node: HTMLElement = state.card.node();
    const style = isUnified ? getUnifiedStyle(hoverlabel) : getPointStyle(pt, gd._fullLayout);

    // Expose the colors and the font as variables, so that a stylesheet can use them or override their effect
    const variables: Record<string, string | undefined> = {
        background: style.background,
        // The stylesheet derives the default border from the text color
        border: style.border,
        color: style.text,
        key: opts.titleColor,
        'font-family': style.font.family,
        'font-size': `${style.font.size}px`,
        'font-style': style.font.style,
        'font-weight': style.font.weight
    };
    for (const [name, value] of Object.entries(variables)) node.style.setProperty(`--hovercard-${name}`, value ?? null);

    const fill = (template: string) =>
        template &&
        Lib.hovertemplateString({
            data: [pt.eventData?.[0] || {}, pt.trace._meta],
            fallback: pt.trace.hovertemplatefallback ?? '-',
            labels: pt.hovertemplateLabels || pt,
            locale: gd._fullLayout._d3locale,
            template
        });
    const title = fill(templates.title.text) || opts.title;
    const subtitle = fill(templates.subtitle.text);
    const footer = fill(templates.footer.text);
    const rowTemplates = isUnified ? [] : templates.rows.filter((row: any) => row.visible);
    const rows: CardRow[] = rowTemplates.length
        ? rowTemplates.map((row: any) => ({ name: fill(row.label), text: fill(row.value), pt }))
        : opts.rows;

    node.replaceChildren();
    if (title) {
        const element = append(node, 'title', title);
        if (opts.titleColor) element.prepend(createKey(opts.titleColor, hasLineKey(pt)));
    }
    if (subtitle) append(node, 'subtitle', subtitle);
    if (rows.length) {
        const list = append(node, 'rows');
        for (const { color, name, pt: rowPoint, text } of rows) {
            const row = append(list, 'row');
            if (color) append(row, 'cell').append(createKey(color, hasLineKey(rowPoint)));
            if (name) append(row, 'name', name);
            // A line without a name is running text, not a value
            append(row, name || isUnified ? 'value' : 'text', text);
        }
    }
    if (footer) append(node, 'footer', footer);

    const { renderHoverCard } = gd._context;
    if (typeof renderHoverCard !== 'function') return;
    try {
        renderHoverCard(node, {
            points: opts.points.map((point) => point.eventData[0]),
            title,
            subtitle,
            rows: rows.map((row) => ({
                name: row.name,
                value: row.text,
                color: row.color,
                point: row.pt.eventData[0]
            })),
            footer
        });
    } catch (error) {
        // The hover events must still fire
        Lib.error('config.renderHoverCard failed.', error);
    }
}

function getPointStyle(pt: any, fullLayout: any): CardStyle {
    const { background, text } = getTagColors(pt, fullLayout);
    const { font } = fullLayout.hoverlabel;
    return {
        background,
        border: pt.borderColor,
        font: {
            family: pt.fontFamily || font.family,
            size: pt.fontSize || font.size,
            style: pt.fontStyle || font.style,
            weight: pt.fontWeight || font.weight
        },
        text
    };
}

function append(parent: Element, name: string, text = ''): HTMLElement {
    const element = document.createElement('div');
    element.className = `hovercard-${name}`;
    element.innerHTML = toHtml(text);
    parent.append(element);
    return element;
}

function createKey(color: string, isLine: boolean): HTMLElement {
    const key = document.createElement('span');
    key.className = `hovercard-key${isLine ? ' hovercard-key-line' : ''}`;
    key.style.setProperty('--hovercard-key', color);
    return key;
}

// `sanitizeHTML` escapes line breaks, so clean each line on its own
function toHtml(text: string): string {
    return String(text)
        .split(BREAKS)
        .map((line) => svgTextUtils.sanitizeHTML(line))
        .join('<br>');
}

function hasLineKey(pt: any): boolean {
    return isScatter(pt) && (pt.trace.mode || '').includes('lines');
}

function getPosition(gd: any, state: CardState, opts: CardOptions): { x: number; y: number } {
    const fullLayout = gd._fullLayout;
    const { axLetter, container, rows } = opts;
    const [pt] = opts.points;
    const isX = axLetter !== 'y';
    const { width, height } = state.size;

    // The SVG layer clips the card at the edge of the graph. The HTML card can use the whole viewport.
    let bounds = { left: 0, top: 0, right: fullLayout.width, bottom: fullLayout.height };
    if (state.renderer === 'html') {
        const rect = fullLayout._paperdiv.node().getBoundingClientRect();
        bounds = {
            left: -rect.left,
            top: -rect.top,
            right: document.documentElement.clientWidth - rect.left,
            bottom: document.documentElement.clientHeight - rect.top
        };
    }

    // `loneHover` positions are relative to the SVG that it draws in, which covers only the scene in 3D
    const shift = { x: 0, y: 0 };
    const svg = container && ((container as SVGElement).ownerSVGElement || container);
    if (svg) {
        const rect = svg.getBoundingClientRect();
        shift.x = rect.left + bounds.left;
        shift.y = rect.top + bounds.top;
    }

    let start: number;
    let end: number;
    if (axLetter) {
        const center = getCenter(pt, axLetter);
        [start, end] = getBarExtent(rows, axLetter) || [center, center];
    } else {
        const offset = pt.xa._offset + shift.x;
        start = offset + Math.min(pt.x0, pt.x1);
        end = offset + Math.max(pt.x0, pt.x1);
    }
    const across = isX ? width : height;
    const [min, max] = isX ? [bounds.left, bounds.right] : [bounds.top, bounds.bottom];
    const gap = axLetter ? ANCHOR_GAP : POINT_GAP;
    const after = end + gap;
    const before = start - gap - across;
    const fitsAfter = after + across <= max - EDGE_GAP;
    const fitsBefore = before >= min + EDGE_GAP;
    const main = fitsBefore && (!fitsAfter || pt.idealAlign === 'left') ? before : after;

    const pointer = axLetter ? (isX ? opts.pointerY : opts.pointerX) : getCenter(pt, 'y') + shift.y;
    const counterLetter = isX ? 'y' : 'x';
    const counter = pointer ?? Lib.mean(rows.map((row) => getCenter(row.pt, counterLetter)));

    const x = isX ? main : counter - width / 2;
    const y = isX ? counter - height / 2 : main;
    return {
        x: Math.round(Math.max(bounds.left + EDGE_GAP, Math.min(x, bounds.right - EDGE_GAP - width))),
        y: Math.round(Math.max(bounds.top + EDGE_GAP, Math.min(y, bounds.bottom - EDGE_GAP - height)))
    };
}
