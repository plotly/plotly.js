import svgTextUtils from '../../lib/svg_text_utils';
import Color from '../color';
import { HOVERARROWSIZE } from './constants';

// Prototype of an opt-in style for the hover labels that sit at their data point:
// one rounded neutral box that holds a color key, the name, and the value.

const PAD_X = 8;
const PAD_Y = 5;
const KEY_SIZE = 8;
const KEY_GAP = 6;
const NAME_GAP = 8;
const LINE_GAP = 2;
const TAG_GAP = 2;
const RADIUS = 6;
const ARROW_HALF_WIDTH = 5;
const SHADOW = 'drop-shadow(0 1px 1px rgba(0, 0, 0, 0.10)) drop-shadow(0 2px 5px rgba(0, 0, 0, 0.12))';

interface TagColors {
    background: string;
    border: string;
    key?: string;
    name: string;
    text: string;
}

export function isEnabled(fullLayout: any): boolean {
    return ['svg', 'html'].includes(fullLayout.hoverlabel?.renderer);
}

/**
 * A fence at the same value as the minimum or the maximum marks the same spot.
 * Two labels there push each other away from it, so keep one.
 *
 * @param hoverData - the points to label
 * @returns the points without the repeated fences
 */
export function dropRepeatedFences(hoverData: any[]): any[] {
    const extremes: Record<string, string> = { uf: 'max', lf: 'min' };
    return hoverData.filter((d) => {
        const extreme = extremes[d.attr];
        if (!extreme) return true;
        const letter = getValueLetter(d);
        return !hoverData.some(
            (other) =>
                other.attr === extreme &&
                other.trace === d.trace &&
                other.index === d.index &&
                other[`${letter}LabelVal`] === d[`${letter}LabelVal`]
        );
    });
}

/**
 * Split the label of a box, violin or candlestick value, for example 'median: 5'.
 *
 * @param d - the hovered point
 * @returns the value and the name of the statistic, or null for any other point
 */
export function splitStatistic(d: any): [string, string] | null {
    const label = d.attr && d.cd?.[0]?.t?.labels?.[d.attr];
    const full = d[`${getValueLetter(d)}Label`];
    if (!label || typeof full !== 'string' || !full.startsWith(`${label} `)) return null;
    return [full.slice(label.length + 1), label.replace(/:$/, '')];
}

function getValueLetter(d: any): 'x' | 'y' {
    return d.trace.orientation === 'h' ? 'x' : 'y';
}

export function getValueWeight(d: any, text: string): string | number {
    // Bold sets a single value apart from its name, but makes a block of lines hard to read
    if (/<br\s*\/?>/i.test(text)) return d.fontWeight || 'normal';
    return d.fontWeight && d.fontWeight !== 'normal' ? d.fontWeight : 600;
}

export function getColors(d: any, fullLayout: any, traceColor?: string): TagColors {
    // Traces outside cartesian subplots put `hoverlabel.bgcolor` in `d.color`
    const traceBackground = d.trace.hoverlabel?.bgcolor;
    const userBackground = d.bgcolor || (typeof traceBackground === 'string' ? traceBackground : undefined);
    const surface = Color.combine(fullLayout.paper_bgcolor, Color.background);
    const background = userBackground ? Color.combine(userBackground, surface) : surface;
    const text = d.fontColor || Color.contrast(background);
    return {
        background,
        border: d.borderColor || Color.addOpacity(text, 0.18),
        // `defaultLine` is the fallback for a trace without one color, such as a heatmap
        key:
            traceColor && ![background, Color.combine(Color.defaultLine, surface)].includes(traceColor)
                ? traceColor
                : undefined,
        name: Color.addOpacity(text, 0.8),
        text
    };
}

export function create(g: any): void {
    g.append('path').style({ 'stroke-width': '1px', filter: SHADOW });
    g.append('rect');
    g.append('text').classed('name', true);
    g.append('text').classed('nums', true).style('font-variant-numeric', 'tabular-nums');
}

export function style(g: any, colors: TagColors): void {
    g.select('path').style('fill', colors.background).call(Color.stroke, colors.border);
    if (colors.key) g.select('rect').call(Color.fill, colors.key);
    else g.select('rect').remove();
}

interface TagBoxes {
    hasKey: boolean;
    name: DOMRect | null;
    outerTop: number;
    scaleX: number;
    scaleY: number;
    value: DOMRect;
    valueLines: number;
}

/**
 * Set the size of the tag on the hovered point, in the form the overlap code expects,
 * and store where each part goes.
 */
export function measure(d: any, boxes: TagBoxes): void {
    const { hasKey, name, outerTop, scaleX, scaleY, value } = boxes;
    const keyWidth = hasKey ? KEY_SIZE + KEY_GAP : 0;
    const valueWidth = value.width / scaleX;
    const valueHeight = value.height / scaleY;
    const nameWidth = name ? name.width / scaleX : 0;
    const nameHeight = name ? name.height / scaleY : 0;
    // A value with more than one line reads better below the name than beside it
    const stacked = !!name && boxes.valueLines > 1;

    const firstLine = keyWidth + nameWidth;
    const valueX = stacked || !name ? (stacked ? 0 : keyWidth) : firstLine + NAME_GAP;
    const valueY = stacked ? nameHeight + LINE_GAP : 0;

    d.bx = Math.max(firstLine, valueX + valueWidth) + 2 * PAD_X;
    d.by = valueY + Math.max(valueHeight, stacked ? 0 : nameHeight) + 2 * PAD_Y + TAG_GAP;
    d.tx2width = 0;
    d.tag = {
        firstLineHeight: name ? nameHeight : valueHeight / boxes.valueLines,
        nameTextY: name ? (outerTop - name.top) / scaleY : 0,
        nameX: keyWidth,
        valueTextY: (outerTop - value.top) / scaleY,
        valueX,
        valueY
    };
}

/**
 * Draw the box and put its parts in place.
 *
 * @param g - the d3 selection of the label
 * @param d - the hovered point, after `measure`
 * @param offsets - the shift that the overlap code gave to the label
 * @param pX - scales a horizontal length
 * @param pY - scales a vertical length
 */
export function position(
    g: any,
    d: any,
    offsets: { x: number; y: number },
    pX: (x: number) => number,
    pY: (y: number) => number
): void {
    const { anchor, bx: width, tag } = d;
    const height = d.by - TAG_GAP;
    const side = anchor === 'end' ? -1 : 1;
    const isMiddle = anchor === 'middle';
    const near = isMiddle ? -width / 2 : side * HOVERARROWSIZE + offsets.x;
    const left = side === -1 ? near - width : near;
    const top = offsets.y - height / 2;
    const showArrow = !isMiddle && ('hoverlabel' in d.trace ? d.trace.hoverlabel.showarrow !== false : true);

    const radius = Math.max(0, Math.min(RADIUS, height / 2 - ARROW_HALF_WIDTH));
    const rx = pX(side * radius);
    const ry = pY(radius);
    const x0 = pX(near);
    const x1 = pX(near + side * width);
    const y0 = pY(top);
    const y1 = pY(top + height);
    const start = showArrow ? `M0,0L${x0},${pY(offsets.y + ARROW_HALF_WIDTH)}` : `M${x0},${pY(offsets.y)}`;
    const end = showArrow ? `V${pY(offsets.y - ARROW_HALF_WIDTH)}Z` : 'Z';
    g.select('path').attr(
        'd',
        `${start}V${y1 - ry}Q${x0},${y1} ${x0 + rx},${y1}H${x1 - rx}Q${x1},${y1} ${x1},${y1 - ry}` +
            `V${y0 + ry}Q${x1},${y0} ${x1 - rx},${y0}H${x0 + rx}Q${x0},${y0} ${x0},${y0 + ry}${end}`
    );

    const x = left + PAD_X;
    const y = top + PAD_Y;
    g.select('rect').attr({
        x: pX(x),
        y: pY(y + (tag.firstLineHeight - KEY_SIZE) / 2),
        width: pX(KEY_SIZE),
        height: pY(KEY_SIZE),
        rx: 2
    });
    g.select('text.name')
        .attr('text-anchor', 'start')
        .call(svgTextUtils.positionText, pX(x + tag.nameX), pY(y + tag.nameTextY));
    g.select('text.nums')
        .attr('text-anchor', 'start')
        .call(svgTextUtils.positionText, pX(x + tag.valueX), pY(y + tag.valueY + tag.valueTextY));
}
