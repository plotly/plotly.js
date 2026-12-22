import { LINE_SPACING, MID_SHIFT } from '../constants/alignment';
import Lib from '../lib';
import svgTextUtils from '../lib/svg_text_utils';

/**
 * Text flow (`layout.textmode: 'flow'`).
 *
 * Title, subtitle, caption, legends, and text annotations outside the plot stack from the top and
 * bottom edges of the figure. Their total size goes into `_reservedMargin`, which `doAutoMargin`
 * adds outside the axis automargins, so nothing in a stack can reach the plot or the axis labels.
 */

/** Space in px between the figure edge and the first text block. Also the default margin in flow mode. */
export const EDGE_PAD = 14;
/** Default of `minreducedheight` in flow mode, in px. */
export const MIN_PLOT_HEIGHT = 120;
/** Smallest plot height in px if nothing sets the height of the figure. */
const COMFORTABLE_PLOT_HEIGHT = 240;
const MAX_HEIGHT_GROWTH = 3;
const MAX_HEIGHT_UPDATES = 5;
const GAP = 6;
const SUB_SUP_SCALE = 0.7;
const MAX_SIDE_LEGEND_FRACTION = 0.34;
const MAX_GUTTER_UPDATES = 4;
const MAX_STACK_FRACTION = 0.75;
const SAME_ROW_TOLERANCE = 0.015;
const MAX_ROW_ITEMS = 10;
const MAX_TICK_LABEL_LINES = 4;

const TAG = /(<[^>]+>)/;
const isTex = (text: string) => typeof (window as any).MathJax !== 'undefined' && svgTextUtils.matchTex(text);

type Font = {
    family: string;
    size: number;
    weight?: string | number;
    style?: string;
    textcase?: string;
    lineheight?: number;
};
type Anchor = 'left' | 'center' | 'right';
type TextBlock = { y: number; anchor: Anchor; width: number };
type LegendBlock = { side: string; width: number; height: number };
type FlowState = {
    title?: TextBlock;
    caption?: TextBlock & { baseline: number };
    subtitleY?: number;
    topText: number;
    topRows: number;
    bottomText: number;
    /** Height in px that both stacks need, before `reserve` fits them in the figure. */
    demand?: number;
    legends: Record<string, LegendBlock>;
    /** Legends that became a row since the last settled draw. */
    rowLegends?: Set<string>;
};

let context: CanvasRenderingContext2D | null = null;

export const isFlow = (fullLayout: any): boolean => fullLayout.textmode === 'flow';

/** Distance in px between the baselines of two lines of text in this font. */
export const lineHeight = (font: Font): number => font.size * (font.lineheight || LINE_SPACING);

function applyTextcase(text: string, textcase?: string): string {
    if (textcase === 'upper') return text.toUpperCase();
    if (textcase === 'lower') return text.toLowerCase();
    if (textcase === 'word caps') return text.replace(/(^|\s)\S/g, (s) => s.toUpperCase());
    return text;
}

/**
 * Break pseudo-HTML text into lines that fit a width.
 *
 * @param text - text that can hold the tags of `convertToTspans`. Existing `<br>` tags stay.
 * @param font - full font container
 * @param width - available width in px
 * @returns the text with `<br>` between lines. A single word wider than `width` stays whole.
 */
export function wrapText(text: string, font: Font, width: number): string {
    if (!text || isTex(text)) return text;
    const breaks = /<br\s*[^>]*>/i;
    context ||= document.createElement('canvas').getContext('2d');
    if (!context) return text;

    // convertToTspans carries open tags over a <br>, so a break can go inside a tag
    const open: { bold: boolean; size: number }[] = [];
    const measure = (word: string) => {
        const top = open[open.length - 1];
        const weight = top?.bold ? 'bold' : font.weight || 'normal';
        context!.font = `${font.style || 'normal'} ${weight} ${top?.size || font.size}px ${font.family}`;
        return context!.measureText(applyTextcase(svgTextUtils.convertEntities(word), font.textcase)).width;
    };

    return text
        .split(breaks)
        .map((line) => {
            let out = '';
            let x = 0;
            let space = '';
            for (const part of line.split(TAG)) {
                if (TAG.test(part)) {
                    const name = /^<\/?\s*([a-z]*)/i.exec(part)![1].toLowerCase();
                    if (part[1] === '/') {
                        open.pop();
                    } else {
                        const parent = open[open.length - 1] || { bold: false, size: font.size };
                        const size = /font-size:\s*([\d.]+)px/.exec(part);
                        open.push({
                            bold: parent.bold || name === 'b' || /font-weight:\s*(bold|[6-9]00)/.test(part),
                            size: size ? +size[1] : parent.size * (/^su[bp]$/.test(name) ? SUB_SUP_SCALE : 1)
                        });
                    }
                    // a space before a tag goes out with the tag, so that it is not lost
                    out += space + part;
                    x += space ? measure(space) : 0;
                    space = '';
                    continue;
                }
                for (const word of part.split(/(\s+)/)) {
                    if (!word) continue;
                    if (/^\s+$/.test(word)) {
                        space = ' ';
                        continue;
                    }
                    const wordWidth = measure(word);
                    const spaceWidth = space ? measure(space) : 0;
                    const canBreak = space || /\s(<[^>]+>)*$/.test(out);
                    if (x && canBreak && x + spaceWidth + wordWidth > width) {
                        out += '<br>' + word;
                        x = wordWidth;
                    } else {
                        out += space + word;
                        x += spaceWidth + wordWidth;
                    }
                    space = '';
                }
            }
            return out;
        })
        .join('<br>');
}

function textWidth(text: string, font: Font): number {
    if (!context) return 0;
    context.font = `${font.style || 'normal'} ${font.weight || 'normal'} ${font.size}px ${font.family}`;
    return context.measureText(applyTextcase(svgTextUtils.convertEntities(text.replace(/<[^>]+>/g, '')), font.textcase))
        .width;
}

/** Replace the meta references in the text, then wrap it. */
export function flowText(fullLayout: any, text: string, font: Font, width: number): string {
    return wrapText(fullLayout._meta ? Lib.templateString(text, fullLayout._meta) : text, font, width);
}

/** Axis title as drawn: wrapped to the axis length in flow mode, else as given. */
export function axisTitleText(fullLayout: any, ax: any): string {
    if (!isFlow(fullLayout) || !(ax._length > 0)) return ax.title.text;
    return flowText(fullLayout, ax.title.text, ax.title.font, ax._length);
}

/**
 * Wrap category tick labels to the space between ticks, if that avoids a rotation.
 *
 * @param vals - ticks from `calcTicks`. Their `text` changes in place.
 */
export function wrapTickLabels(ax: any, vals: any[]): void {
    if (vals.length < 2 || !(ax._length > 0)) return;
    const slot = Math.abs(ax.l2p(vals[1].x) - ax.l2p(vals[0].x)) - GAP;
    const wrapped = vals.map((d) => {
        const font = {
            family: d.font,
            size: d.fontSize,
            weight: d.fontWeight,
            style: d.fontStyle,
            textcase: d.fontTextcase
        };
        return wrapText(String(d.text).replace(/<br\s*[^>]*>/gi, ' '), font, slot);
    });
    const fits = vals.every((d, i) => {
        const lines = wrapped[i].split('<br>');
        const font = {
            family: d.font,
            size: d.fontSize,
            weight: d.fontWeight,
            style: d.fontStyle,
            textcase: d.fontTextcase
        };
        return lines.length <= MAX_TICK_LABEL_LINES && lines.every((line) => textWidth(line, font) <= slot);
    });
    if (fits) {
        for (let i = 0; i < vals.length; i++) vals[i].text = wrapped[i];
    }
}

function blockHeight(text: string, font: Font): number {
    const lines = text.split(/<br\s*[^>]*>/i);
    let height = 0;
    for (const line of lines) {
        // a <span> can make a line taller than the font of its container
        const sizes = (line.match(/font-size:\s*[\d.]+px/g) || []).map((s) => parseFloat(s.split(':')[1]));
        height += Math.max(font.size, ...sizes) * (font.lineheight || LINE_SPACING);
    }
    return height;
}

const firstBaseline = (font: Font): number => lineHeight(font) / 2 + font.size * MID_SHIFT;

function anchorFor(x: number, xanchor: string): Anchor {
    if (xanchor === 'left' || xanchor === 'center' || xanchor === 'right') return xanchor;
    return x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : 'center';
}

const isAbove = (ann: any) => ann.y > 1 || (ann.y === 1 && (ann.yanchor === 'bottom' || ann.yshift > 0));
const isBelow = (ann: any) => ann.y < 0 || (ann.y === 0 && (ann.yanchor === 'top' || ann.yshift < 0));

/** Group the text annotations above or below the plot into rows, from top to bottom. */
function getAnnotationRows(fullLayout: any, isOutside: (ann: any) => boolean): any[][] {
    const outside = (fullLayout.annotations || []).filter(
        (ann: any) =>
            ann.visible &&
            ann.text &&
            !ann.showarrow &&
            !ann.width &&
            !ann.height &&
            !+ann.textangle &&
            ann.xref === 'paper' &&
            ann.yref === 'paper' &&
            isOutside(ann)
    );
    outside.sort((a: any, b: any) => b.y - a.y);

    const rows: any[][] = [];
    for (const ann of outside) {
        const row = rows[rows.length - 1];
        if (row && row[0].y - ann.y < SAME_ROW_TOLERANCE) row.push(ann);
        else rows.push([ann]);
    }
    return rows;
}

/** Wrap the annotations of a row, store where to draw them, and return the row height. */
function layoutRow(
    fullLayout: any,
    row: any[],
    width: number,
    y: { from: 'top' | 'bottom' | 'plot'; offset: number }
): number {
    let height = 0;
    for (const ann of row) {
        const border = 2 * (ann.borderwidth + ann.borderpad);
        const text = flowText(fullLayout, ann.text, ann.font, width / row.length - border);
        const anchor = anchorFor(ann.x, ann.xanchor);
        ann._flow = { text, anchor, y, ownX: row.length > 1 || y.from === 'plot' };
        height = Math.max(height, blockHeight(text, ann.font) + border);
    }
    return height;
}

/** Wrap text annotations on the plot, so that they end inside the figure. */
function wrapInnerAnnotations(fullLayout: any): void {
    const gs = fullLayout._size;
    const reserved = fullLayout._reservedMargin.flow;
    for (const ann of fullLayout.annotations || []) {
        if (ann._flow || !ann.visible || ann.showarrow || ann.width || +ann.textangle || ann.xref !== 'paper') continue;
        const anchor = anchorFor(ann.x, ann.xanchor);
        const left = gs.l + gs.w * ann.x - Math.max(EDGE_PAD, reserved.l);
        const right = fullLayout.width - gs.l - gs.w * ann.x - Math.max(EDGE_PAD, reserved.r);
        let room = anchor === 'left' ? right : anchor === 'right' ? left : 2 * Math.min(left, right);
        // texts in one row share the width, for example the titles of a row of subplots
        for (const other of fullLayout.annotations) {
            if (other === ann || !other.visible || other.showarrow || other.xref !== 'paper' || other.yref !== ann.yref)
                continue;
            const distance = (other.x - ann.x) * gs.w;
            const isInTheWay = anchor === 'center' || (anchor === 'left' ? distance > 0 : distance < 0);
            if (
                distance &&
                isInTheWay &&
                Math.abs(other.y - ann.y) < SAME_ROW_TOLERANCE &&
                anchorFor(other.x, other.xanchor) === anchor
            ) {
                room = Math.min(room, Math.abs(distance) - GAP);
            }
        }
        ann._flow = { text: flowText(fullLayout, ann.text, ann.font, Math.max(room, 40)) };
    }
}

/** Id of the margin push of an annotation. */
export const marginId = (ann: any): string => `annotation${ann._index}.flow`;

/** Id of the margin push of the angular tick labels of a polar or smith subplot. */
export const polarMarginId = (id: string): string => `${id}.flow`;

/**
 * Compute the margins that an annotation needs past the edges of the plot.
 *
 * @param center - px position of the center of the text box
 * @param size - width and height of the text box in px
 * @returns options for `Plots.autoMargin`
 */
export function getAnnotationPush(gs: any, center: { x: number; y: number }, size: { x: number; y: number }) {
    const x = Lib.constrain((center.x - gs.l) / gs.w, 0, 1);
    const y = Lib.constrain(1 - (center.y - gs.t) / gs.h, 0, 1);
    const dx = center.x - (gs.l + gs.w * x);
    const dy = center.y - (gs.t + gs.h * (1 - y));
    return {
        x,
        y,
        l: Math.max(0, size.x / 2 - dx),
        r: Math.max(0, size.x / 2 + dx),
        t: Math.max(0, size.y / 2 - dy),
        b: Math.max(0, size.y / 2 + dy),
        pad: 2
    };
}

/** Recompute the text blocks of the stacks. Legends report their own size in `placeLegend`. */
export function update(gd: any): void {
    const fullLayout = gd._fullLayout;
    if (!isFlow(fullLayout)) {
        delete fullLayout._flow;
        delete fullLayout._flowGutters;
        delete fullLayout._reservedMargin.flow;
        return;
    }

    const width = fullLayout.width - 2 * EDGE_PAD;
    const { title, caption } = fullLayout;
    const legends = fullLayout._flow?.legends || {};
    const flow: FlowState = { topText: 0, topRows: 0, bottomText: 0, legends: {} };
    for (const id of fullLayout._legends || []) {
        if (legends[id]) flow.legends[id] = legends[id];
    }

    if (fullLayout._redrawFromAutoMarginCount) flow.rowLegends = fullLayout._flow?.rowLegends;

    let y = EDGE_PAD;
    const hasTitle = title.text && title.text !== fullLayout._dfltTitle.plot;
    const hasSubtitle = title.subtitle.text && title.subtitle.text !== fullLayout._dfltTitle.subtitle;
    if (hasTitle || hasSubtitle) {
        flow.title = { y: y + firstBaseline(title.font), anchor: anchorFor(title.x, title.xanchor), width };
        if (hasTitle) y += blockHeight(flowText(fullLayout, title.text, title.font, width), title.font);
        if (hasSubtitle) {
            const { font, text } = title.subtitle;
            flow.subtitleY = y + firstBaseline(font);
            y += blockHeight(flowText(fullLayout, text, font, width), font);
        }
    }

    for (const ann of fullLayout.annotations || []) {
        delete ann._flow;
        // keep the margin push of the last draw until the annotation draws again
        if (ann.visible) fullLayout._pushmarginIds[marginId(ann)] = 1;
    }
    for (const id of [...(fullLayout._subplots.polar || []), ...(fullLayout._subplots.smith || [])]) {
        fullLayout._pushmarginIds[polarMarginId(id)] = 1;
    }
    const nSubplots = fullLayout._subplots.cartesian.length;
    for (const row of getAnnotationRows(fullLayout, isAbove)) {
        // titles of the top row of subplots belong right above the plot, below any legend
        const isSubplotTitle = nSubplots > 1 && (row.length > 1 || (row[0].x !== 0.5 && row[0].xanchor === 'center'));
        if (isSubplotTitle) flow.topRows += layoutRow(fullLayout, row, width, { from: 'plot', offset: flow.topRows });
        else y += layoutRow(fullLayout, row, width, { from: 'top', offset: y });
    }
    flow.topText = y > EDGE_PAD ? y + GAP : 0;

    let bottom = EDGE_PAD;
    if (caption?.text) {
        const height = blockHeight(flowText(fullLayout, caption.text, caption.font, width), caption.font);
        bottom += height;
        flow.caption = {
            y: bottom,
            baseline: firstBaseline(caption.font),
            anchor: anchorFor(title.x, title.xanchor),
            width
        };
    }
    for (const row of getAnnotationRows(fullLayout, isBelow).reverse()) {
        const position = { from: 'bottom' as const, offset: 0 };
        bottom += layoutRow(fullLayout, row, width, position);
        position.offset = bottom;
    }
    flow.bottomText = bottom > EDGE_PAD ? bottom + GAP : 0;

    fullLayout._flow = flow;
    reserve(fullLayout);
    wrapInnerAnnotations(fullLayout);
}

function legendSpan(flow: FlowState, side: string, dim: 'width' | 'height', beforeId?: string): number {
    let total = 0;
    for (const id in flow.legends) {
        if (id === beforeId) break;
        if (flow.legends[id].side === side) total += flow.legends[id][dim] + GAP;
    }
    return total;
}

function reserve(fullLayout: any): void {
    const flow: FlowState = fullLayout._flow;
    // the first block on a side also needs the space between itself and the edge
    const stack = (text: number, legends: number, rows = 0) =>
        Math.ceil((text || (legends || rows ? EDGE_PAD : 0)) + legends + rows);
    const size = {
        t: stack(flow.topText, legendSpan(flow, 'top', 'height'), flow.topRows),
        b: stack(flow.bottomText, legendSpan(flow, 'bottom', 'height')),
        l: stack(0, legendSpan(flow, 'left', 'width')),
        r: stack(0, legendSpan(flow, 'right', 'width'))
    };
    // until `updateHeight` makes room, keep some plot in a figure that is too small for its text
    const fitX = Math.min(1, (fullLayout.width * MAX_STACK_FRACTION) / (size.l + size.r || 1));
    flow.demand = size.t + size.b;
    const hasRoom = flow.demand + fullLayout.minreducedheight <= fullLayout.height;
    const fitY = hasRoom ? 1 : Math.min(1, (fullLayout.height * MAX_STACK_FRACTION) / (flow.demand || 1));
    fullLayout._reservedMargin.flow = {
        t: Math.floor(size.t * fitY),
        b: Math.floor(size.b * fitY),
        l: Math.floor(size.l * fitX),
        r: Math.floor(size.r * fitX)
    };
}

/** Side of the figure that a legend's position puts it on, or undefined for a legend on the plot. */
export function getLegendSide(legendObj: any): string | undefined {
    const { x, y, xref, yref } = legendObj;
    const isHorizontal = legendObj.orientation === 'h' || legendObj._flowHorizontal;
    if (xref === 'container' || yref === 'container') {
        if (isHorizontal) return y >= 0.5 ? 'top' : 'bottom';
        return x >= 0.5 ? 'right' : 'left';
    }
    if (y > 1 || (y === 1 && isHorizontal)) return 'top';
    if (y < 0 || (y === 0 && isHorizontal)) return 'bottom';
    if (x > 1 || (x === 1 && legendObj.xanchor === 'left')) return isHorizontal ? 'top' : 'right';
    if (x < 0) return isHorizontal ? 'top' : 'left';
}

/** Whether a side legend has to become a row: too wide for its side, or too tall for the plot. */
export function needsRow(fullLayout: any, legendObj: any, nItems: number): boolean {
    const legendId = legendObj._id || 'legend';
    const flow: FlowState = fullLayout._flow;
    // a row makes the plot wider, so the column can fit again. Keep the row, or the layout never settles.
    if (flow?.rowLegends?.has(legendId)) return true;

    const isTooWide = legendObj._width > maxLegendWidth(fullLayout, legendObj);
    const isTooTall = nItems <= MAX_ROW_ITEMS && legendObj._height > legendObj._maxHeight;
    if (flow && (isTooWide || isTooTall)) (flow.rowLegends ||= new Set()).add(legendId);
    return isTooWide || isTooTall;
}

/** Widest legend that fits the side: a full row above or below the plot, a column beside it. */
export function maxLegendWidth(fullLayout: any, legendObj: any): number {
    const side = getLegendSide(legendObj);
    if (side === 'left' || side === 'right') return fullLayout.width * MAX_SIDE_LEGEND_FRACTION;
    return fullLayout.width - 2 * EDGE_PAD;
}

/** Remove a legend that no longer shows from its stack. */
export function removeLegend(gd: any, id: string): void {
    const flow = gd._fullLayout._flow;
    if (!flow?.legends[id]) return;
    delete flow.legends[id];
    reserve(gd._fullLayout);
}

/**
 * Put a measured legend in the stack on its side.
 *
 * @returns the px position of its top left corner, or undefined for a legend on the plot
 */
export function placeLegend(gd: any, id: string, legendObj: any): { x: number; y: number } | undefined {
    const fullLayout = gd._fullLayout;
    const flow: FlowState = fullLayout._flow;
    const side = getLegendSide(legendObj);
    if (!side) return removeLegend(gd, id) as undefined;

    const width = legendObj._width;
    const height = legendObj._effHeight;
    flow.legends[id] = { side, width, height };
    reserve(fullLayout);

    const gs = fullLayout._size;
    if (side === 'left' || side === 'right') {
        const offset = EDGE_PAD + legendSpan(flow, side, 'width', id);
        const fromTop =
            legendObj.yref === 'paper' ? gs.t + gs.h * (1 - legendObj.y) : fullLayout.height * (1 - legendObj.y);
        const anchorShift = Lib.isBottomAnchor(legendObj) ? height : Lib.isMiddleAnchor(legendObj) ? height / 2 : 0;
        const { t, b } = fullLayout._reservedMargin.flow;
        return {
            x: side === 'left' ? offset : fullLayout.width - offset - width,
            y: Lib.constrain(fromTop - anchorShift, t, Math.max(t, fullLayout.height - b - height))
        };
    }

    const { width: figureWidth, height: figureHeight } = fullLayout;
    const anchor = anchorFor(legendObj.x, legendObj.xanchor === 'auto' ? '' : legendObj.xanchor);
    const x =
        anchor === 'left' ? EDGE_PAD : anchor === 'right' ? figureWidth - EDGE_PAD - width : (figureWidth - width) / 2;
    const offset = legendSpan(flow, side, 'height', id);
    return {
        x: Math.max(0, x),
        y:
            side === 'top'
                ? (flow.topText || EDGE_PAD) + offset
                : figureHeight - (flow.bottomText || EDGE_PAD) - offset - height
    };
}

/** Px position of the top of an annotation that `update` put in a stack. */
export function annotationTop(fullLayout: any, ann: any): number {
    const { from, offset } = ann._flow.y;
    if (from === 'top') return offset;
    if (from === 'bottom') return fullLayout.height - offset;
    const flow: FlowState = fullLayout._flow;
    return fullLayout._size.t - flow.topRows + offset - 2;
}

/** Px position of the anchor of a text block in a stack. */
export function anchorX(fullLayout: any, anchor: Anchor): number {
    if (anchor === 'left') return EDGE_PAD;
    return anchor === 'right' ? fullLayout.width - EDGE_PAD : fullLayout.width / 2;
}

type Side = 'l' | 'r' | 't' | 'b';

/** Largest space that the axes of the subplots on one domain edge take past that edge. */
function edgeDepth(axes: any[], edge: number, domainIndex: 0 | 1, side: Side): number {
    let depth = 0;
    for (const ax of axes) {
        if (ax.domain[domainIndex] !== edge) continue;
        for (const other of [ax, ...ax._flowCounterAxes]) depth = Math.max(depth, other._outerDepth?.[side] || 0);
    }
    return depth;
}

/** Highest point, in px above the lower edge of a gap between subplots, that text in the gap reaches. */
function textInGap(fullLayout: any, from: number, to: number): number {
    const gs = fullLayout._size;
    let top = 0;
    for (const ann of fullLayout.annotations || []) {
        if (!ann.visible || ann.showarrow || ann.xref !== 'paper' || ann.yref !== 'paper' || !ann._ysize) continue;
        if (ann.y < from - SAME_ROW_TOLERANCE || ann.y > to) continue;
        const anchorShift = Lib.isTopAnchor(ann) ? 1 : Lib.isMiddleAnchor(ann) ? 0.5 : 0;
        top = Math.max(top, (ann.y - from) * gs.h + (ann.yshift || 0) + ann._ysize * (1 - anchorShift));
    }
    return top;
}

/**
 * Compute the padding that keeps the axis labels of each subplot out of the subplots next to it.
 * The padding goes in `_flowGutters`, as [start, end] in px for each axis, and `setScale` applies it.
 *
 * @returns whether the padding changed, so that the plot has to draw again
 */
export function updateGutters(gd: any): boolean {
    const fullLayout = gd._fullLayout;
    if (!isFlow(fullLayout) || fullLayout._subplots.cartesian.length < 2) {
        delete fullLayout._flowGutters;
        return false;
    }

    const nRedraws = fullLayout._redrawFromAutoMarginCount || 0;
    if (nRedraws >= MAX_GUTTER_UPDATES) return false;

    const gs = fullLayout._size;
    const old = fullLayout._flowGutters || {};
    const gutters: Record<string, [number, number]> = {};

    const axes: Record<string, any> = {};
    for (const id in fullLayout._plots) {
        const { xaxis, yaxis } = fullLayout._plots[id];
        for (const ax of [xaxis, yaxis]) {
            const main = ax._mainAxis || ax;
            axes[main._id] ||= main;
            main._flowCounterAxes = [];
        }
    }
    // an axis takes space beside the axis that it is anchored to
    for (const id in fullLayout._plots) {
        const { xaxis, yaxis } = fullLayout._plots[id];
        for (const ax of [xaxis, yaxis]) {
            if (ax._anchorAxis) (ax._anchorAxis._mainAxis || ax._anchorAxis)._flowCounterAxes?.push(ax);
        }
    }

    for (const letter of ['x', 'y']) {
        const group = Object.values(axes).filter((ax) => ax._id.charAt(0) === letter);
        const [startSide, endSide]: Side[] = letter === 'x' ? ['l', 'r'] : ['b', 't'];
        const length = letter === 'x' ? gs.w : gs.h;
        const edges = (i: number) => [...new Set(group.map((ax) => ax.domain[i]))] as number[];

        // the padding that each edge needs, from the gaps between the domains next to each other
        const pads = { 0: {} as Record<number, number>, 1: {} as Record<number, number> };
        for (const start of edges(0)) {
            const before = edges(1).filter((end) => end <= start + 1e-6);
            if (!before.length) continue;
            const end = Math.max(...before);
            const gap = (start - end) * length;
            const text = letter === 'y' ? textInGap(fullLayout, end, start) : 0;
            const depth = edgeDepth(group, start, 0, startSide);
            const facing = edgeDepth(group, end, 1, endSide);
            // text sits next to the lower subplot, so the labels of the upper one get what is left
            const facingTotal = Math.max(facing, text);
            pads[0][start] = Math.max(0, depth && depth + facingTotal + GAP - gap);
            pads[1][end] = Math.max(pads[1][end] || 0, facing && !depth ? facing + GAP - gap : 0);
        }

        for (const ax of group) {
            const start = pads[0][ax.domain[0]] || 0;
            const end = pads[1][ax.domain[1]] || 0;
            const next = letter === 'x' ? [start, end] : [end, start];
            const limit = ((ax.domain[1] - ax.domain[0]) * length) / 2;
            const scale = Math.min(1, limit / (start + end || 1));
            const previous = old[ax._id] || [0, 0];
            // after the first redraws the padding only grows, so that the layout settles
            gutters[ax._id] = next.map((v, i) =>
                Math.round(nRedraws > 1 ? Math.max(v * scale, previous[i]) : v * scale)
            ) as [number, number];
        }
    }

    fullLayout._flowGutters = gutters;
    return Object.keys(gutters).some((id) => gutters[id].some((v, i) => Math.abs(v - (old[id]?.[i] || 0)) > 1));
}

/** Height of the figure before `updateHeight` made it taller. */
export function getBaseHeight(fullLayout: any): number {
    const { height, _flowHeight: flowHeight } = fullLayout;
    // other code can replace the height, for example to set it back to the autosize height
    return flowHeight && height === flowHeight.base + flowHeight.extra ? flowHeight.base : height;
}

/** Whether neither the layout nor the container sets the height of the figure. */
export function isHeightFree(gd: any): boolean {
    const { _flowHeight: flowHeight, _hasContainerHeight: hasContainerHeight } = gd._fullLayout;
    return isFlow(gd._fullLayout) && !flowHeight?.isSet && !hasContainerHeight;
}

/** Apply the extra height of the last draw to a new full layout. */
export function supplyHeight(layout: any, fullLayout: any, oldFullLayout: any): void {
    // set the key in both modes, so that the value of the old layout does not come back
    fullLayout._flowHeight = undefined;
    if (!isFlow(fullLayout)) return;
    const old = oldFullLayout._flowHeight;
    const extra = old?.extra || 0;
    // `Plots.resize` deletes `layout.height` but keeps the height, so the height still counts as set
    const isSet = !!layout.height || !!(old?.isSet && oldFullLayout.height === old.base + extra);
    fullLayout._flowHeight = { base: fullLayout.height, extra, isSet };
    fullLayout.height += extra;
}

/**
 * Compute the figure height that fits the text and a plot of the minimum height.
 *
 * @param marginHeight - top and bottom margins in px, before they shrink to fit the figure
 */
export function getNeededHeight(gd: any, marginHeight: number): number {
    const fullLayout = gd._fullLayout;
    const { minreducedheight, _flow: flow, _flowGutters: gutters, _reservedMargin } = fullLayout;
    const minHeight = isHeightFree(gd) ? Math.max(minreducedheight, COMFORTABLE_PLOT_HEIGHT) : minreducedheight;

    // merge the y domains into rows of subplots, from bottom to top
    const rows: { start: number; end: number; gutter: number }[] = [];
    const axes = (fullLayout._subplots?.yaxis || [])
        .map((id: string) => fullLayout[id.replace('y', 'yaxis')])
        .filter((ax: any) => ax && !ax.overlaying)
        .sort((a: any, b: any) => a.domain[0] - b.domain[0]);
    for (const { _id, domain } of axes) {
        const [top, bottom] = gutters?.[_id] || [0, 0];
        const row = rows[rows.length - 1];
        if (row && domain[0] < row.end) {
            row.end = Math.max(row.end, domain[1]);
            row.gutter = Math.max(row.gutter, top + bottom);
        } else {
            rows.push({ start: domain[0], end: domain[1], gutter: top + bottom });
        }
    }
    const domainShare = rows.reduce((sum, { start, end }) => sum + end - start, 0) || 1;
    const gutterHeight = rows.reduce((sum, { gutter }) => sum + gutter, 0);
    const plotHeight = (minHeight * Math.max(1, rows.length / 2) + gutterHeight) / domainShare;

    const stacks = _reservedMargin.flow || { t: 0, b: 0 };
    return marginHeight + (flow?.demand || 0) - stacks.t - stacks.b + plotHeight;
}

/**
 * Make the figure taller than its base height if the text needs it.
 *
 * @returns whether the height changed, so that the plot has to draw again
 */
export function updateHeight(gd: any, neededHeight: number): boolean {
    const fullLayout = gd._fullLayout;
    const flowHeight = fullLayout._flowHeight;
    if (!isFlow(fullLayout) || !flowHeight) return false;

    const nRedraws = fullLayout._redrawFromAutoMarginCount || 0;
    if (nRedraws >= MAX_HEIGHT_UPDATES) return false;

    const base = getBaseHeight(fullLayout);
    const limited = Math.min(neededHeight, base * MAX_HEIGHT_GROWTH);
    let extra = Math.max(0, Math.ceil(limited - base));
    // after the first redraws the figure only grows, so that the layout settles
    if (nRedraws > 1) extra = Math.max(extra, flowHeight.extra);
    if (Math.abs(base + extra - fullLayout.height) <= 1) return false;

    // the next `supplyDefaults` applies it
    flowHeight.extra = extra;
    fullLayout.height = base + extra;
    flowHeight.base = base;
    return true;
}
