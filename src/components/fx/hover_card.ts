import d3 from '@plotly/d3';
import Lib from '../../lib';
import svgTextUtils from '../../lib/svg_text_utils';
import Registry from '../../registry';
import Color from '../color';
import Drawing from '../drawing';

const { select } = d3 as any;

// Prototype of an opt-in card for the unified hover modes.
// The card element survives from one point to the next, so CSS transitions can move it.

const MOVE_MS = 160;
const FADE_MS = 140;
const EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

const PAD_X = 12;
const PAD_Y = 10;
const ROW_GAP = 6;
const COLUMN_GAP = 20;
const KEY_WIDTH = 10;
const KEY_GAP = 8;
const ANCHOR_GAP = 16;
const EDGE_GAP = 4;
const RADIUS = 8;
const SHADOW = '0 1px 2px rgba(0, 0, 0, 0.10), 0 6px 20px rgba(0, 0, 0, 0.14)';
const SVG_SHADOW = 'drop-shadow(0 1px 1px rgba(0, 0, 0, 0.10)) drop-shadow(0 4px 9px rgba(0, 0, 0, 0.14))';

export interface CardRow {
    name: string;
    text: string;
    pt: any;
}

export interface CardOptions {
    /** 'x' or 'y', the axis that the points share */
    axLetter: 'x' | 'y';
    /** Pixel range of the crosshair along the other axis */
    crosshairSpan?: [number, number];
    pointerX?: number;
    pointerY?: number;
    rows: CardRow[];
    title: string;
}

interface Size {
    height: number;
    width: number;
}

interface CardState {
    card: any;
    content: string;
    hiddenAt: number;
    layer: any;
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
    // A card that is still fading out glides to the next point. A hidden card must appear in place.
    const snap = !state.visible && Date.now() - state.hiddenAt > FADE_MS;

    drawEmphasis(gd, state, opts, snap);

    state.card.style('display', null);

    const content = JSON.stringify([
        opts.title,
        opts.rows.map((row) => [row.name, row.text, getColor(row.pt), hasLineKey(row.pt)]),
        hoverlabel
    ]);
    if (content !== state.content) {
        state.content = content;
        state.size =
            state.renderer === 'html' ? fillHtml(state, opts, hoverlabel) : fillSvg(gd, state, opts, hoverlabel);
    }

    const { x, y } = getPosition(gd, state, opts);
    moveTo(state.card, x, y, snap);

    state.visible = true;
    state.layer.style('opacity', 1);
    if (state.renderer === 'html') state.card.style('opacity', 1);
}

/**
 * Fade out the card. A pinned card stays.
 *
 * @param gd - the graph div
 */
export function hide(gd: any): void {
    const state: CardState | undefined = gd._hoverCard;
    if (!state) return;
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
    state.card.classed('hovercard-pinned', true).style({
        'pointer-events': 'all',
        'user-select': 'text',
        outline: `2px solid ${Color.addOpacity(gd._fullLayout.hoverlabel.font.color, 0.35)}`
    });
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('pointerdown', onPointerdown);

    state.unpin = () => {
        document.removeEventListener('keydown', onKeydown);
        document.removeEventListener('pointerdown', onPointerdown);
        state.pinned = false;
        state.unpin = undefined;
        state.card.classed('hovercard-pinned', false).style({
            'pointer-events': 'none',
            'user-select': 'none',
            outline: 'none'
        });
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
            ? fullLayout._paperdiv
                  .append('div')
                  .classed('hovercard', true)
                  .style({
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      'z-index': 1002,
                      'box-sizing': 'border-box',
                      width: 'max-content',
                      padding: `${PAD_Y}px ${PAD_X}px`,
                      'border-radius': `${RADIUS}px`,
                      'box-shadow': SHADOW,
                      'line-height': 1.3,
                      'pointer-events': 'none',
                      'user-select': 'none',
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
    return gd._hoverCard;
}

function transition(property: string, ms: number): string {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : `${property} ${ms}ms ${EASING}`;
}

function moveTo(selection: any, x: number, y: number, snap: boolean): void {
    const node = selection.node();
    if (snap) {
        selection.style({ transition: 'none', transform: `translate(${x}px, ${y}px)` });
        // Flush the styles, or the browser merges both changes and the element still glides
        node.getBoundingClientRect();
    }
    selection.style({
        transition: `${transition('transform', MOVE_MS)}, ${transition('opacity', FADE_MS)}`.replace(
            /^none, none$/,
            'none'
        ),
        transform: `translate(${x}px, ${y}px)`
    });
}

function isBarLike(pt: any): boolean {
    return Registry.traceIs(pt.trace, 'bar-like');
}

function isScatter(pt: any): boolean {
    return ['scatter', 'scattergl'].includes(pt.trace.type);
}

function getColor(pt: any): string {
    const color = pt.mc || pt.color;
    return Array.isArray(color) ? color[0] : color;
}

function getColors(hoverlabel: any) {
    const text = hoverlabel.font.color;
    return {
        background: hoverlabel.bgcolor,
        // The legend's default border is too heavy for a card with a shadow
        border:
            hoverlabel.bordercolor && hoverlabel.bordercolor !== Color.defaultLine
                ? hoverlabel.bordercolor
                : Color.addOpacity(text, 0.12),
        muted: Color.addOpacity(text, 0.72),
        text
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
    const { pt } = rows[0];
    const ax = pt[`${axLetter}a`];
    const counterAx = pt[isX ? 'ya' : 'xa'];
    const barExtent = getBarExtent(rows, axLetter);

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
        const center = getCenter(pt, axLetter);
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

    const dots = state.layer.selectAll('g.hovercard-dot').data(
        rows.filter((row) => isScatter(row.pt)),
        (row: CardRow) => row.pt.trace.uid
    );
    const surface = Color.combine(plotColor, paperColor);
    const enter = dots.enter().insert('g', 'g.hovercard').classed('hovercard-dot', true);
    enter.append('circle').attr('r', 10).style('opacity', 0.2);
    enter.append('circle').attr('r', 5).style('stroke-width', '2px');
    dots.exit().remove();
    dots.each(function (this: Element, row: CardRow) {
        const dot = select(this);
        const isNew = !dot.style('transform') || dot.style('transform') === 'none';
        dot.selectAll('circle').call(Color.fill, getColor(row.pt)).call(Color.stroke, surface);
        dot.select('circle').style('stroke', 'none');
        moveTo(dot, getCenter(row.pt, 'x'), getCenter(row.pt, 'y'), snap || isNew);
    });
}

function fillSvg(gd: any, state: CardState, opts: CardOptions, hoverlabel: any): Size {
    const { card } = state;
    const { font } = hoverlabel;
    const colors = getColors(hoverlabel);
    const lineHeight = font.size * 1.3;

    card.selectAll('*').remove();
    const box = card.append('rect').attr({ rx: RADIUS, 'stroke-width': 1 }).style('filter', SVG_SHADOW);
    box.call(Color.fill, colors.background).call(Color.stroke, colors.border);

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

    const title = opts.title ? addText(opts.title, colors.muted, font.weight) : null;
    const cells = opts.rows.map((row) => ({
        pt: row.pt,
        name: addText(row.name, colors.muted, font.weight),
        value: addText(row.text, colors.text, 600)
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
    for (const { name, pt, value } of cells) {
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
            .call(Color.fill, getColor(pt));
        name.selection.call(svgTextUtils.positionText, nameX, top + font.size);
        value.selection.attr('text-anchor', 'end').call(svgTextUtils.positionText, width - PAD_X, top + font.size);
        top += Math.max(name.lines, value.lines) * lineHeight + ROW_GAP;
    }
    const height = top - ROW_GAP + PAD_Y;
    box.attr({ width, height });

    return { width, height };
}

function fillHtml(state: CardState, opts: CardOptions, hoverlabel: any): Size {
    const { card } = state;
    const { font } = hoverlabel;
    const colors = getColors(hoverlabel);

    card.selectAll('*').remove();
    card.style({
        background: colors.background,
        border: `1px solid ${colors.border}`,
        color: colors.text,
        'font-family': font.family,
        'font-size': `${font.size}px`,
        'font-style': font.style,
        'font-weight': font.weight,
        'font-variant-numeric': 'tabular-nums'
    });
    if (opts.title) {
        card.append('div')
            .classed('hovercard-title', true)
            .style({ color: colors.muted, 'font-family': 'inherit', 'margin-bottom': `${ROW_GAP}px` })
            .html(toHtml(opts.title));
    }
    const grid = card.append('div').style({
        display: 'grid',
        'font-family': 'inherit',
        'grid-template-columns': `${KEY_WIDTH}px auto auto`,
        'row-gap': `${ROW_GAP}px`
    });
    for (const { name, pt, text } of opts.rows) {
        const isLine = hasLineKey(pt);
        grid.append('span').style({
            'align-self': 'center',
            'justify-self': 'center',
            width: `${isLine ? KEY_WIDTH : KEY_WIDTH - 2}px`,
            height: `${isLine ? 3 : KEY_WIDTH - 2}px`,
            'border-radius': '1.5px',
            background: getColor(pt)
        });
        grid.append('span')
            .classed('hovercard-name', true)
            .style({ color: colors.muted, padding: `0 ${COLUMN_GAP}px 0 ${KEY_GAP}px` })
            .html(toHtml(name));
        grid.append('span')
            .classed('hovercard-value', true)
            .style({ 'font-weight': 600, 'text-align': 'right' })
            .html(toHtml(text));
    }

    card.selectAll('a').style({ color: 'inherit', 'text-decoration': 'underline' });

    const node = card.node();
    return { width: node.offsetWidth, height: node.offsetHeight };
}

// `sanitizeHTML` escapes line breaks, so clean each line on its own
function toHtml(text: string): string {
    return String(text)
        .split(/<br\s*\/?>/i)
        .map((line) => svgTextUtils.sanitizeHTML(line))
        .join('<br>');
}

function hasLineKey(pt: any): boolean {
    return isScatter(pt) && (pt.trace.mode || '').includes('lines');
}

function getPosition(gd: any, state: CardState, opts: CardOptions): { x: number; y: number } {
    const fullLayout = gd._fullLayout;
    const { axLetter, rows } = opts;
    const isX = axLetter === 'x';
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

    const center = getCenter(rows[0].pt, axLetter);
    const [start, end] = getBarExtent(rows, axLetter) || [center, center];
    const across = isX ? width : height;
    const [min, max] = isX ? [bounds.left, bounds.right] : [bounds.top, bounds.bottom];
    let main = end + ANCHOR_GAP;
    if (main + across > max - EDGE_GAP && start - ANCHOR_GAP - across >= min + EDGE_GAP) {
        main = start - ANCHOR_GAP - across;
    }

    const pointer = isX ? opts.pointerY : opts.pointerX;
    const counterLetter = isX ? 'y' : 'x';
    const counter = pointer ?? Lib.mean(rows.map((row) => getCenter(row.pt, counterLetter)));

    const x = isX ? main : counter - width / 2;
    const y = isX ? counter - height / 2 : main;
    return {
        x: Math.round(Math.max(bounds.left + EDGE_GAP, Math.min(x, bounds.right - EDGE_GAP - width))),
        y: Math.round(Math.max(bounds.top + EDGE_GAP, Math.min(y, bounds.bottom - EDGE_GAP - height)))
    };
}
