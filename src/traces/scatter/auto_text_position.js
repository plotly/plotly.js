'use strict';

const d3 = require('@plotly/d3');
const Lib = require('../../lib');
const Drawing = require('../../components/drawing');
const Axes = require('../../plots/cartesian/axes');
const subTypes = require('./subtypes');
const isNumeric = require('fast-isnumeric');
const { textrank } = require('./attributes');

// px between the end of a line and its stacked end label
const END_GAP = 4;

// a line end this many font sizes short of the farthest line end still joins the stack of end labels
const END_REACH = 2;

// px of space between two stacked end labels
const END_SPACING = 1;

/**
 * Resolve the *auto* text positions of all scatter traces on one subplot.
 *
 * Every drawn marker, data line, and zero line, and every label with a fixed position, blocks the *auto*
 * labels, which `Lib.placeLabels` then places by `textrank`, trace order,
 * and data order. The text in `plotinfo.axisLayers` blocks them too.
 *
 * On a trace with lines and `cliponaxis: false`, the labels of the first and last points of the line
 * are end labels. They stack in a column beside the line ends, in the order of the lines,
 * with a leader line when a label moves off its line end. They can extend into the margin.
 *
 * A cartesian `plot` call draws one zorder group, one carpet, or one overlaid subplot.
 * So the pass covers every scatter trace in the plot area of `plotinfo`,
 * with the axes of its own subplot. The pass of the last group sees all traces,
 * and `_tpAuto` keeps the labels of the earlier passes in place where it can.
 *
 * Sets `_tpAuto`, `_tpAutoGap`, `_tpAutoLeader`, `_tpAutoRadius`, and `_tpAutoDy` on every calcdata point
 * with an *auto* position and repositions its `<text>` node. Does nothing
 * when no trace of the plot area uses *auto*, or in the plot of a range slider,
 * where labels are never placed.
 *
 * A label that MathJax has not rendered yet has no box, so it is skipped,
 * and the whole pass runs again once every pending render is done.
 *
 * @param gd - the graph div
 * @param plotinfo - the subplot, with `xaxis` and `yaxis`, and optional `axisLayers`, the d3 selections
 *   of the layers with text inside the plot area. A cartesian pass adds the tick labels of its axes.
 * @param traceGroups - d3 selection of the `g.trace` groups, bound to calcdata
 */
module.exports = function autoTextPosition(gd, plotinfo, traceGroups) {
    // The slider shares the calcdata with the main plot, so a pass here would replace the main plot's results
    if (plotinfo.isRangePlot) return;

    const area = plotArea(gd, plotinfo, traceGroups);
    const hasAuto = area.traces.some(
        ({ cd }) => cd[0].trace.visible === true && subTypes.hasAutoTextPosition(cd[0].trace)
    );
    if (!hasAuto) return;

    const xa = plotinfo.xaxis;
    const ya = plotinfo.yaxis;
    const markers = [];
    const lines = [];
    // Read the axis text before the label measurements, which write to the tester and force a layout each
    const fixed = axisTextBoxes(area.axisLayers, traceGroups.node());
    // End labels can leave the plot area, so they also stay clear of the tick labels outside it
    const hasEnds = area.traces.some(({ cd }) => lineEnds(cd, cd[0].trace, xa) !== null);
    const tickBoxes =
        hasEnds && area.axes.length ? axisTextBoxes(outsideAxisLayers(gd, xa, ya), traceGroups.node()) : [];
    const labels = [];
    let pending = false;

    area.traces.forEach(({ cd, node, xaxis, yaxis }) => {
        const trace = cd[0].trace;
        if (trace.visible !== true) return;

        const hasMarkers = subTypes.hasMarkers(trace);
        const tr = d3.select(node);

        if (hasMarkers) {
            tr.selectAll('path.point').each((d) => {
                const x = xaxis.c2p(d.x);
                const y = yaxis.c2p(d.y);
                const r = d.mrc || 0;
                markers.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r, owner: d });
            });
        }

        if (trace._lineSegments) addLineSegments(trace._lineSegments, trace.line.shape, lines);

        if (!subTypes.hasText(trace)) return;

        // a label without a marker or a line can also sit on its point
        const onPoint = !hasMarkers && !subTypes.hasLines(trace);
        const ends = lineEnds(cd, trace, xaxis);

        tr.selectAll('g.textpoint').each(function (d) {
            const g = d3.select(this);
            const tx = g.select('text');
            if (!tx.size()) return;

            // `convertToTspans` hides the tex source until MathJax replaces it
            if (tx.node().style.display === 'none' && !g.select('g.text-math-group').size()) {
                pending = true;
                return;
            }

            const pos = d.tp || trace.textposition;
            const rank = Lib.extractOption(d, trace, 'tR', 'textrank');
            const x = xaxis.c2p(d.x);
            const y = yaxis.c2p(d.y);
            const bb = Drawing.textPointBBox(tx);
            const label = {
                tx,
                trace,
                x,
                y,
                owner: d,
                radius: d.mrc || 0,
                fontSize: Drawing.textPointFontSize(d, trace),
                // `Lib.placeLabels` places the largest priority first and `textrank` puts the smallest rank first,
                // so the priority is the rank with its sign reversed.
                // A value that is not a number, or a point past the end of a short array, gets the default rank.
                priority: -(isNumeric(rank) ? +rank : textrank.dflt),
                onPoint,
                // `_tpAuto` survives a relayout, so a pan or zoom keeps the labels in place where it can
                prefer: d._tpAuto || undefined,
                preferGap: d._tpAutoGap,
                rect: labelRect(d, trace, x, y, bb),
                bb,
                end: ends && (d === ends.right ? 'right' : d === ends.left ? 'left' : null)
            };

            if (pos === 'auto') {
                labels.push(label);
            } else {
                // `textPointPosition` stored the geometry that draws the fixed label
                const box = boxAt(x, y, bb, d._tpOffset);
                box.owner = d;
                fixed.push(box);
            }
        });
    });

    // The end labels stack first, and block the other labels with their boxes and leader lines
    const stacked = stackEndLabels(labels, xa._length, ya._length, tickBoxes);
    for (const out of stacked.values()) {
        fixed.push(out.box);
        if (out.leader) lines.push({ x0: out.leader[0], y0: out.leader[1], x1: out.leader[2], y1: out.leader[3] });
    }
    const free = labels.filter((label) => !stacked.has(label));
    const placed = Lib.placeLabels({
        width: xa._length,
        height: ya._length,
        markers,
        fixed,
        lines,
        axisLines: zeroLines(gd, area.axes, xa, ya),
        labels: free
    });
    const results = new Map(stacked);
    free.forEach((label, i) => results.set(label, placed[i]));

    for (const label of labels) {
        const d = label.owner;
        const out = results.get(label);
        d._tpAutoDy = out ? out.dy : undefined;
        d._tpAuto = out ? out.position : null;
        d._tpAutoGap = out ? out.gap : 0;
        // in the plot frame, so the leader does not depend on the `<text>` node in mid-transition
        d._tpAutoLeader = out ? out.leader : null;
        // The marker radius of the leader, which a later draw can change with another marker size
        d._tpAutoRadius = label.radius;
        Drawing.textPointPosition(label.tx, d, label.trace, d.mrc);
    }

    if (pending) {
        gd._promises.push(Promise.all(gd._promises).then(() => autoTextPosition(gd, plotinfo, traceGroups)));
    }
};

/**
 * Collect the scatter traces that share the plot area of a subplot.
 *
 * A cartesian subplot shares its plot area with every trace on the same main axes.
 * These are the traces of the other zorder groups, of the overlaid axes, and of the carpets.
 * Any other subplot, such as polar or ternary, has only its own trace groups.
 *
 * @param gd - the graph div
 * @param plotinfo - the subplot, or the stand-in that a carpet trace passes
 * @param traceGroups - d3 selection of the `g.trace` groups of the calling `plot` call
 * @returns `traces`, the calcdata, `<g>` node, `xaxis` and `yaxis` of each trace,
 *   `axisLayers`, the d3 selections of the axis text inside the plot area,
 *   and `axes`, the cartesian axes of the plot area, which is empty for any other subplot
 */
function plotArea(gd, plotinfo, traceGroups) {
    const isFigureAxis = (ax) => ax && ax._id && Axes.getFromId(gd, ax._id) === ax;

    // The axes of polar, ternary, and smith subplots are not axes of the figure
    if (!isFigureAxis(plotinfo.xaxis) || !isFigureAxis(plotinfo.yaxis)) {
        const traces = [];
        traceGroups.each(function (cd) {
            traces.push({ cd, node: this, xaxis: plotinfo.xaxis, yaxis: plotinfo.yaxis });
        });
        return { traces, axisLayers: plotinfo.axisLayers, axes: [] };
    }

    const fullLayout = gd._fullLayout;
    const mainAxis = (ax) => (ax.overlaying && Axes.getFromId(gd, ax.overlaying)) || ax;
    const mainX = mainAxis(plotinfo.xaxis);
    const mainY = mainAxis(plotinfo.yaxis);
    const traces = [];
    const axes = new Set([plotinfo.xaxis, plotinfo.yaxis]);

    fullLayout._cartesianlayer.selectAll('g.trace.scatter').each(function (cd) {
        // A group that the next draw removes belongs to an older calculation
        const trace = cd?.[0]?.trace;
        if (!trace || !gd._fullData.includes(trace)) return;

        // The axis objects of `trace._xA` and `trace._yA` can be older than the last relayout
        const axisOf = (letter) => {
            const id = cd[0].carpet ? cd[0].carpet[letter + 'axis'] || letter : trace[letter + 'axis'];
            return Axes.getFromId(gd, id);
        };
        const xaxis = axisOf('x');
        const yaxis = axisOf('y');
        if (!xaxis || !yaxis || mainAxis(xaxis) !== mainX || mainAxis(yaxis) !== mainY) return;

        traces.push({ cd, node: this, xaxis, yaxis });
        axes.add(xaxis);
        axes.add(yaxis);
    });

    // The tick labels that sit inside the plot area, and any other text that the caller passes
    const layers = new Set(plotinfo.axisLayers);
    axes.forEach((ax) => {
        if ((ax.ticklabelposition || '').includes('inside')) {
            layers.add(fullLayout._plots[ax._mainSubplot][ax._id.charAt(0) + 'axislayer']);
        }
    });
    return { traces, axisLayers: [...layers], axes: [...axes] };
}

/**
 * Measure the text in some axis layers, in the frame of the trace groups.
 *
 * Reads the rendered boxes, so the call forces a layout when the page has changes to lay out.
 *
 * @param layers - d3 selections of the axis layers, or undefined; an entry can be undefined or empty
 * @param frame - a `g.trace` node, whose user space holds the point positions
 * @returns the boxes as `{x0, y0, x1, y1}`, or none when the frame is not rendered
 */
function axisTextBoxes(layers, frame) {
    const boxes = [];
    // Skip the matrix without layers, because reading it forces a layout
    const ctm = layers?.length && frame?.getScreenCTM();
    if (!ctm || !ctm.a || !ctm.d) return boxes;

    for (const layer of layers) {
        if (!layer || layer.empty()) continue;
        // A MathJax render replaces its hidden `<text>` node
        layer.selectAll('text, g[class*="-math-group"]').each(function () {
            const r = this.getBoundingClientRect();
            if (!r.width || !r.height) return;
            boxes.push({
                x0: (r.left - ctm.e) / ctm.a,
                y0: (r.top - ctm.f) / ctm.d,
                x1: (r.right - ctm.e) / ctm.a,
                y1: (r.bottom - ctm.f) / ctm.d
            });
        });
    }
    return boxes;
}

// The box of a label at a given offset, plus its leader line, in the plot frame
function boxAt(x, y, bb, offset) {
    let x0 = x + offset.dx;
    if (offset.anchor === 'end') x0 -= bb.width;
    else if (offset.anchor === 'middle') x0 -= bb.width / 2;
    const y0 = y + offset.dy + bb.top;

    const seg = offset.leader;
    return {
        x0,
        y0,
        x1: x0 + bb.width,
        y1: y0 + bb.height,
        leader: seg ? [x + seg[0], y + seg[1], x + seg[2], y + seg[3]] : null
    };
}

/**
 * The first and last points of a `scatter` line with `cliponaxis: false`, whose labels stack beside the line ends.
 * Only `scatter` makes room for them in its autorange.
 *
 * @returns `left` and `right`, the end points by their position on the x axis, or null for any other trace
 */
function lineEnds(cd, trace, xaxis) {
    if (trace.type !== 'scatter' || trace.visible !== true || !subTypes.hasLines(trace)) return null;
    if (trace.cliponaxis !== false) return null;
    let first;
    let last;
    for (const d of cd) {
        if (!isNumeric(d.x) || !isNumeric(d.y)) continue;
        if (!first) first = d;
        last = d;
    }
    if (!first || first === last) return null;
    return xaxis.c2p(last.x) >= xaxis.c2p(first.x) ? { left: first, right: last } : { left: last, right: first };
}

/**
 * Stack the end labels of each side in a column beside the line ends.
 * A column takes the line ends within END_REACH font sizes of the farthest one, and only points inside the area.
 * Each label moves up or down as little as it can, and the labels keep the order of their line ends.
 * The column stays inside the area height when it fits there.
 * Tick labels in the path of the column block their spans of it, so the labels pack into the gaps.
 * When the column does not fit between the tick labels, it ignores them.
 *
 * @param tickBoxes - the boxes of the tick labels outside the area, in the plot frame
 * @returns a Map from label to `{position, gap, dy, leader, box}`
 */
function stackEndLabels(labels, width, height, tickBoxes) {
    const out = new Map();
    for (const side of ['left', 'right']) {
        const sign = side === 'right' ? 1 : -1;
        const ends = labels.filter((l) => l.end === side && l.x >= 0 && l.x <= width && l.y >= 0 && l.y <= height);
        if (!ends.length) continue;
        const far = sign * Math.max(...ends.map((l) => sign * l.x));
        const column = ends.filter((l) => sign * (far - l.x) <= END_REACH * l.fontSize);

        // where the column starts: past the widest marker reach, plus a small gap
        const reach = (l) => (l.radius ? l.radius * 1.25 + 1 : 0);
        const start = sign * Math.max(...column.map((l) => sign * l.x + reach(l))) + sign * END_GAP;

        // the tick labels in the path of the column, at its widest
        const wide = Math.max(...column.map((l) => l.bb.width));
        const cx0 = side === 'right' ? start : start - wide;
        let blocked = tickBoxes.filter((b) => b.x1 > cx0 && b.x0 < cx0 + wide).map((b) => [b.y0, b.y1]);

        const items = column.map((l) => ({ label: l, target: l.y, h: l.bb.height + END_SPACING }));

        // count the whole labels that fit in the gaps between the tick labels
        const row = Math.max(...items.map((it) => it.h));
        const fit = freeSpans(blocked, height).reduce((n, [a, b]) => n + Math.floor((b - a) / row), 0);
        if (fit < column.length) blocked = [];
        stackAround(items, blocked, height);

        for (const it of items) {
            const l = it.label;
            const dy = it.center - l.y;
            const gap = sign * (start - l.x) - reach(l);
            const x0 = side === 'right' ? start : start - l.bb.width;
            let leader = null;
            if (Math.abs(dy) > 1.5 || gap > END_GAP * 2) {
                // from the marker edge, or the line end, to the side of the label
                const ax = start - sign * 2;
                const len = Math.hypot(ax - l.x, it.center - l.y) || 1;
                const r0 = (l.radius || 0) + 1;
                leader = [l.x + ((ax - l.x) / len) * r0, l.y + ((it.center - l.y) / len) * r0, ax, it.center];
            }
            out.set(l, {
                position: side === 'right' ? 'middle right' : 'middle left',
                gap: Math.max(0, gap),
                dy,
                leader,
                box: { x0, x1: x0 + l.bb.width, y0: it.center - it.h / 2, y1: it.center + it.h / 2, owner: l.owner }
            });
        }
    }
    return out;
}

/**
 * Stack items as `stackColumn` does, then slide them off the `blocked` spans.
 * A sweep down pushes each item below the spans and items it would overlap.
 * A sweep up pulls each item back toward its target, and inside `height` where there is room.
 * A last sweep down settles any overlap that the sweep up left. The items keep the order of their targets.
 */
function stackAround(items, blocked, height) {
    stackColumn(items, 0, height);
    if (!blocked.length) return;

    const spans = blocked.map(([a, b]) => [a - END_SPACING, b + END_SPACING]).sort((a, b) => a[0] - b[0]);
    const below = (top, h) => {
        for (const [a, b] of spans) if (top + h > a && top < b) top = b;
        return top;
    };
    const above = (top, h) => {
        for (let k = spans.length - 1; k >= 0; k--) {
            const [a, b] = spans[k];
            if (top + h > a && top < b) top = a - h;
        }
        return top;
    };
    const tops = items.map((it) => it.center - it.h / 2);
    const sweepDown = () => {
        let floor = -Infinity;
        items.forEach((it, i) => {
            tops[i] = below(Math.max(tops[i], floor), it.h);
            floor = tops[i] + it.h;
        });
    };
    sweepDown();
    let ceiling = height;
    for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        // up toward the target, but not into the item above, which the sweep down already settled
        const floor = i ? tops[i - 1] + items[i - 1].h : -Infinity;
        const want = Math.min(ceiling - it.h, Math.max(it.target - it.h / 2, floor));
        if (want < tops[i]) tops[i] = above(want, it.h);
        ceiling = tops[i];
    }
    sweepDown();
    items.forEach((it, i) => {
        it.center = tops[i] + it.h / 2;
    });
}

// the spans of 0 to `height` that the blocked spans leave free, top to bottom
function freeSpans(blocked, height) {
    const sorted = blocked
        .map(([a, b]) => [Math.max(0, a - END_SPACING), Math.min(height, b + END_SPACING)])
        .filter(([a, b]) => b > a)
        .sort((a, b) => a[0] - b[0]);
    const out = [];
    let y = 0;
    for (const [a, b] of sorted) {
        if (a > y) out.push([y, a]);
        y = Math.max(y, b);
    }
    if (y < height) out.push([y, height]);
    return out;
}

/**
 * Give each item a `center` near its `target`, with no two items overlapping, in the order of the targets.
 * Overlapping items merge into a block centered on the mean of their targets, which minimizes the squared moves.
 * When all items fit between `lo` and `hi`, the blocks stay inside them.
 */
function stackColumn(items, lo, hi) {
    items.sort((a, b) => a.target - b.target);
    const total = items.reduce((h, it) => h + it.h, 0);
    const fits = total <= hi - lo;
    const clamp = (top, h) => (fits ? Math.max(lo, Math.min(top, hi - h)) : top);
    const blocks = [];
    for (const it of items) {
        const block = { items: [it], h: it.h, sum: it.target - it.h / 2 };
        block.top = clamp(block.sum, block.h);
        blocks.push(block);
        while (blocks.length > 1) {
            const a = blocks[blocks.length - 2];
            const b = blocks[blocks.length - 1];
            if (a.top + a.h <= b.top) break;
            // the top of a merged block is the mean of the tops its items want
            for (const x of b.items) {
                a.sum += x.target - x.h / 2 - a.h;
                a.h += x.h;
                a.items.push(x);
            }
            a.top = clamp(a.sum / a.items.length, a.h);
            blocks.pop();
        }
    }
    for (const block of blocks) {
        let y = block.top;
        for (const it of block.items) {
            it.center = y + it.h / 2;
            y += it.h;
        }
    }
}

// the layers of the tick labels of the axes of a cartesian plot area, outside the area
function outsideAxisLayers(gd, xa, ya) {
    const plots = gd._fullLayout._plots;
    const layers = [];
    const xp = plots[xa._mainSubplot];
    const yp = plots[ya._mainSubplot];
    if (xp && xp.xaxislayer) layers.push(xp.xaxislayer);
    if (yp && yp.yaxislayer) layers.push(yp.yaxislayer);
    return layers;
}

/**
 * Add the segments of the drawn line of a trace to `out`, with the steps of a step shape.
 *
 * @param pointLists - the point lists from `linePoints`, in px
 * @param shape - the `line.shape` of the trace; a spline counts as its chords
 * @param out - the array of segments, as `{x0, y0, x1, y1}`
 */
function addLineSegments(pointLists, shape, out) {
    for (const pts of pointLists) {
        for (let i = 1; i < pts.length; i++) {
            const [px, py] = pts[i - 1];
            const [x, y] = pts[i];
            if (shape === 'hv') {
                out.push({ x0: px, y0: py, x1: x, y1: py }, { x0: x, y0: py, x1: x, y1: y });
            } else if (shape === 'vh') {
                out.push({ x0: px, y0: py, x1: px, y1: y }, { x0: px, y0: y, x1: x, y1: y });
            } else if (shape === 'hvh') {
                const mx = (px + x) / 2;
                out.push(
                    { x0: px, y0: py, x1: mx, y1: py },
                    { x0: mx, y0: py, x1: mx, y1: y },
                    { x0: mx, y0: y, x1: x, y1: y }
                );
            } else if (shape === 'vhv') {
                const my = (py + y) / 2;
                out.push(
                    { x0: px, y0: py, x1: px, y1: my },
                    { x0: px, y0: my, x1: x, y1: my },
                    { x0: x, y0: my, x1: x, y1: y }
                );
            } else {
                out.push({ x0: px, y0: py, x1: x, y1: y });
            }
        }
    }
}

/**
 * The zero lines that the axes of a cartesian plot area draw, in px.
 *
 * @param axes - the axes of the plot area
 * @param xa - the main x axis, the counter axis of every y axis
 * @param ya - the main y axis, the counter axis of every x axis
 */
function zeroLines(gd, axes, xa, ya) {
    const out = [];
    for (const ax of axes) {
        const isX = ax._id.charAt(0) === 'x';
        if (!Axes.shouldShowZeroLine(gd, ax, isX ? ya : xa)) continue;
        const p = ax.c2p(0);
        out.push(isX ? { x0: p, y0: 0, x1: p, y1: ya._length } : { x0: 0, y0: p, x1: xa._length, y1: p });
    }
    return out;
}

// The box of an *auto* label at a given position and gap
function labelRect(d, trace, x, y, bb) {
    // look up the symbol once, not once per candidate
    const symbol = d.mrc ? Drawing.symbolNumber(d.mx || (trace.marker || {}).symbol) : 0;
    return (pos, gap) => boxAt(x, y, bb, Drawing.textPointBoxOffset(pos, d.mrc, symbol, bb, gap));
}
