import type { LayoutSize } from '../../types/core/layout.internal';
import type { Shape } from '../../types/generated/schema';

/** Pixel position and size of a full axis */
interface AxisSpan {
    _offset: number;
    _length: number;
}

/** Pixel edges of an area */
interface AreaBox {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

type LinePoints = [x0: number, y0: number, x1: number, y1: number];

type PixelPoint = [x: number, y: number];

/** Placement of a label at an extended line end */
interface LabelFit {
    /** Whether the label moves below the line */
    flip: boolean;
    /** X offset in pixels to add to the label position */
    dx: number;
    /** Y offset in pixels to add to the label position */
    dy: number;
}

/** Axes and plot area size that set the area a shape spans */
interface ShapeArea {
    /** Full x axis of the shape, or undefined when `xref` is *paper* */
    xa: AxisSpan | undefined;
    /** Full y axis of the shape, or undefined when `yref` is *paper* */
    ya: AxisSpan | undefined;
    /** Plot area size, `fullLayout._size` */
    gs: LayoutSize;
}

interface ExtendLineOptions extends ShapeArea {
    /** Line points [x0, y0, x1, y1] in pixels */
    points: LinePoints;
    /** Value of the shape `extension.ends` attribute */
    ends: NonNullable<Shape['extension']>['ends'];
    /** Whether an end without a flag also stops at the edge. The default is false. */
    clip?: boolean;
}

interface FitEndLabelOptions extends ShapeArea {
    /** Position of the labeled line end in pixels */
    end: PixelPoint;
    /** Position of the other line end in pixels */
    other: PixelPoint;
    /** Angle of the label text in degrees */
    textAngle: number;
    /** Distance in pixels from the line to the far edge of the label */
    reach: number;
}

function getAreaBox({ xa, ya, gs }: ShapeArea): AreaBox {
    const left = xa ? xa._offset : gs.l;
    const top = ya ? ya._offset : gs.t;
    return {
        left,
        right: left + (xa ? xa._length : gs.w),
        top,
        bottom: top + (ya ? ya._length : gs.h)
    };
}

/**
 * Extend a line shape to the edges of the area that its `xref` and `yref` span.
 *
 * The line keeps the direction from (`x0`,`y0`) to (`x1`,`y1`). An end moves only when
 * its flag is in `ends` and the line crosses the area. A flagged end moves to the edge,
 * also when its point lies past that edge. With `clip`, an end without a flag that lies
 * past the edge also moves to the edge, so the result is the part of the line inside the area.
 *
 * @param options - Line points, `ends` value, `clip` setting, and the area of the shape
 * @returns The new [x0, y0, x1, y1], or the input points when no end moves
 */
export function extendLine(options: ExtendLineOptions): LinePoints {
    const { points, ends, clip = false } = options;
    if (!ends || ends === 'none') return points;

    const [x0, y0, x1, y1] = points;

    const dx = x1 - x0;
    const dy = y1 - y0;
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return points;

    const box = getAreaBox(options);

    // Each span is [point, direction, area start, area end] in pixels
    const spans = [
        [x0, dx, box.left, box.right],
        [y0, dy, box.top, box.bottom]
    ];

    // The line is (x0 + t * dx, y0 + t * dy). Find the t range inside the area.
    let tMin = -Infinity;
    let tMax = Infinity;
    for (const [p, d, lo, hi] of spans) {
        if (d === 0) {
            if (p < lo || p > hi) return points;
            continue;
        }
        const tLo = (lo - p) / d;
        const tHi = (hi - p) / d;
        tMin = Math.max(tMin, Math.min(tLo, tHi));
        tMax = Math.min(tMax, Math.max(tLo, tHi));
    }
    if (tMin > tMax) return points;

    let tStart = clip ? Math.max(0, tMin) : 0;
    let tEnd = clip ? Math.min(1, tMax) : 1;
    if (ends.includes('start')) tStart = tMin;
    if (ends.includes('end')) tEnd = tMax;

    // The area lies past the unflagged end, so the flagged end cannot reach it
    if (tStart > tEnd) return points;

    return [x0 + tStart * dx, y0 + tStart * dy, x0 + tEnd * dx, y0 + tEnd * dy];
}

/**
 * Fit a line label at an extended end inside the area that the shape `xref` and `yref` span.
 *
 * The label keeps the angle of the line and ends at the line end, on one side of the line.
 * The function picks the side that needs the shorter slide back along the line, and
 * prefers the side above the text on a tie.
 *
 * @param options - Line ends, label angle and reach, and the area of the shape
 * @returns The side of the line for the label and the pixel offset to add to the label position
 */
export function fitEndLabel(options: FitEndLabelOptions): LabelFit {
    const {
        end: [endX, endY],
        other: [otherX, otherY],
        textAngle,
        reach
    } = options;
    const noChange: LabelFit = { flip: false, dx: 0, dy: 0 };
    const length = Math.hypot(otherX - endX, otherY - endY);
    if (!length) return noChange;

    // Unit vector from the labeled end back along the line
    const alongX = (otherX - endX) / length;
    const alongY = (otherY - endY) / length;

    // Unit vector from the line to the side above the text
    const angleRad = (Math.PI / 180) * textAngle;
    const sideX = Math.sin(angleRad);
    const sideY = -Math.cos(angleRad);

    const box = getAreaBox(options);

    // Distance along the line that moves the far corner of the label inside the area
    const getSlide = (cornerX: number, cornerY: number) => {
        let slide = 0;
        for (const [p, d, lo, hi] of [
            [cornerX, alongX, box.left, box.right],
            [cornerY, alongY, box.top, box.bottom]
        ]) {
            if (p < lo) slide = Math.max(slide, d > 0 ? (lo - p) / d : Infinity);
            else if (p > hi) slide = Math.max(slide, d < 0 ? (hi - p) / d : Infinity);
        }
        return slide;
    };

    const slideAbove = getSlide(endX + reach * sideX, endY + reach * sideY);
    const slideBelow = getSlide(endX - reach * sideX, endY - reach * sideY);
    const flip = slideBelow < slideAbove;
    const slide = flip ? slideBelow : slideAbove;
    if (!Number.isFinite(slide)) return noChange;

    return { flip, dx: slide * alongX, dy: slide * alongY };
}
