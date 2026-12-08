'use strict';

const d3 = require('@plotly/d3');
const Lib = require('../../lib');
const Drawing = require('../../components/drawing');
const Axes = require('../../plots/cartesian/axes');
const subTypes = require('./subtypes');
const isNumeric = require('fast-isnumeric');
const { textrank, textleader } = require('./attributes');

// an *auto* label that fits nowhere at its font size may get this many px smaller,
// unless `textminsize` sets another floor
const DEFAULT_SHRINK = 2;

// above this many *auto* labels on a plot area, smaller sizes are not tried,
// because trying them for every hidden label costs more than the few labels they show
const MAX_SHRINK_LABELS = 2000;

// above this many labels on traces without lines, the labels keep their data order
const MAX_HULL_POINTS = 2000;

/**
 * Resolve the *auto* text positions of all scatter traces on one subplot.
 *
 * Every drawn marker, every data line, every zero line, and every label with a fixed position blocks the *auto*
 * labels, which `Lib.placeLabels` then places by `textrank`, trace order,
 * and data order. The text in `plotinfo.axisLayers` blocks them too.
 * Labels are placed at their `textminsize` first, so that the most fit, and then each
 * grows back toward its font size where it still fits.
 * Among labels of equal `textrank`, the ends, peaks, and troughs of lines and the outer points
 * of point clouds go first.
 *
 * A cartesian `plot` call draws one zorder group, one carpet, or one overlaid subplot.
 * So the pass covers every scatter trace in the plot area of `plotinfo`,
 * with the axes of its own subplot. The pass of the last group sees all traces,
 * and `_tpAuto` keeps the labels of the earlier passes in place where it can.
 *
 * Sets `_tpAuto`, `_tpAutoGap`, `_tpAutoLeader`, `_tpAutoRadius`, and `_tpAutoSize` on every calcdata point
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
    const hasAuto = area.traces.some(({ cd }) => cd[0].trace.visible === true && hasAutoTextPosition(cd[0].trace));
    if (!hasAuto) return;

    const xa = plotinfo.xaxis;
    const ya = plotinfo.yaxis;
    const markers = [];
    const lines = [];
    const textTraces = [];
    // Read the axis text before the label measurements, which write to the tester and force a layout each
    const fixed = axisTextBoxes(area.axisLayers, traceGroups.node());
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

        if (subTypes.hasLines(trace)) lineSegments(cd, trace, xaxis, yaxis, lines);

        if (!subTypes.hasText(trace)) return;
        textTraces.push({ trace, cd, xaxis, yaxis, hasLines: subTypes.hasLines(trace) });

        // a label without a marker or a line can also sit on its point
        const onPoint = !hasMarkers && !subTypes.hasLines(trace);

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
            const fontSize = Drawing.textPointFontSize(d, trace);
            const isMath = !!g.select('g.text-math-group').size();
            // An earlier pass can have drawn the label smaller, so scale its box back to the full font size
            const drawnSize = parseFloat(tx.node().style.fontSize) || fontSize;
            const bb = scaleBox(Drawing.textPointBBox(tx), isMath ? 1 : fontSize / drawnSize);
            const leader = trace.textleader || {};
            const label = {
                tx,
                trace,
                x,
                y,
                bb,
                owner: d,
                radius: d.mrc || 0,
                fontSize,
                // a MathJax render keeps the size it was rendered at
                minSize: isMath ? fontSize : minFontSize(trace, fontSize),
                maxLeader: isNumeric(leader.maxlength) ? leader.maxlength : textleader.maxlength.dflt,
                // `Lib.placeLabels` places the largest priority first and `textrank` puts the smallest rank first,
                // so the priority is the rank with its sign reversed.
                // A value that is not a number, or a point past the end of a short array, gets the default rank.
                priority: -(isNumeric(rank) ? +rank : textrank.dflt),
                onPoint,
                // `_tpAuto` survives a relayout, so a pan or zoom keeps the labels in place where it can
                prefer: d._tpAuto || undefined,
                preferGap: d._tpAutoGap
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

    assignImportance(labels, textTraces);

    const canShrink = labels.length <= MAX_SHRINK_LABELS;
    for (const label of labels) {
        label.sizes = canShrink ? fontSizes(label.fontSize, label.minSize) : [label.fontSize];
        label.rect = labelRect(label.owner, label.trace, label.x, label.y, label.bb, label.fontSize);
    }
    const axisLines = area.cartesian ? zeroLines(gd, xa, ya) : [];
    const results = Lib.placeLabels({
        width: xa._length,
        height: ya._length,
        markers,
        fixed,
        lines,
        axisLines,
        labels
    });

    for (let i = 0; i < labels.length; i++) {
        const label = labels[i];
        const d = label.owner;
        const out = results[i];
        d._tpAuto = out ? out.position : null;
        d._tpAutoGap = out ? out.gap : 0;
        // in the plot frame, so the leader does not depend on the `<text>` node in mid-transition
        d._tpAutoLeader = out ? out.leader : null;
        // The marker radius of the leader, which a later draw can change with another marker size
        d._tpAutoRadius = label.radius;
        d._tpAutoSize = out && out.size < label.fontSize ? out.size : undefined;
        const size = (d._tpAutoSize || label.fontSize) + 'px';
        if (label.tx.node().style.fontSize !== size) label.tx.style('font-size', size);
    }
    // Measure every shown label after all the size writes and before the position writes,
    // so the browser lays out the page once rather than once per label
    for (const label of labels) {
        if (label.owner._tpAuto) Drawing.textPointBBox(label.tx);
    }
    for (const label of labels) {
        Drawing.textPointPosition(label.tx, label.owner, label.trace, label.owner.mrc);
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
 *   and `axisLayers`, the d3 selections of the axis text inside the plot area
 */
function plotArea(gd, plotinfo, traceGroups) {
    const isFigureAxis = (ax) => ax && ax._id && Axes.getFromId(gd, ax._id) === ax;

    // The axes of polar, ternary, and smith subplots are not axes of the figure
    if (!isFigureAxis(plotinfo.xaxis) || !isFigureAxis(plotinfo.yaxis)) {
        const traces = [];
        traceGroups.each(function (cd) {
            traces.push({ cd, node: this, xaxis: plotinfo.xaxis, yaxis: plotinfo.yaxis });
        });
        return { traces, axisLayers: plotinfo.axisLayers, cartesian: false };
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
    return { traces, axisLayers: [...layers], cartesian: true };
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

/**
 * Set `importance` on the labels, which orders the labels of equal `textrank`, so the
 * labels a reader looks for first are placed first and are hidden last.
 *
 * On a trace with lines, a point ranks by its Visvalingam-Whyatt effective area, which
 * is high for the ends of the line and for the peaks and troughs that shape it.
 * On the traces without lines, a point ranks by its convex hull layer, outermost first,
 * so the edges of a point cloud go first. Inside a layer, a point farther from the center goes first.
 * Each group gets ranks from 0 to 1, so the groups mix evenly.
 */
function assignImportance(labels, textTraces) {
    const byOwner = new Map(labels.map((l) => [l.owner, l]));
    const cloud = [];

    for (const { cd, xaxis, yaxis, hasLines } of textTraces) {
        if (!hasLines) {
            for (const d of cd) {
                const label = byOwner.get(d);
                if (label) cloud.push(label);
            }
            continue;
        }
        const pts = [];
        for (const d of cd) {
            if (isNumeric(d.x) && isNumeric(d.y)) pts.push([xaxis.c2p(d.x), yaxis.c2p(d.y), d]);
        }
        const area = visvalingam(pts);
        const scored = [];
        pts.forEach((p, k) => {
            const label = byOwner.get(p[2]);
            if (label) scored.push([label, area[k]]);
        });
        rankImportance(scored);
    }

    // peeling hulls costs about one sort per layer, so a huge cloud keeps its data order
    if (!cloud.length || cloud.length > MAX_HULL_POINTS) return;
    const depth = hullDepth(cloud.map((l) => [l.x, l.y]));
    let cx = 0;
    let cy = 0;
    for (const l of cloud) {
        cx += l.x / cloud.length;
        cy += l.y / cloud.length;
    }
    const far = Math.max(1, ...cloud.map((l) => Math.hypot(l.x - cx, l.y - cy)));
    rankImportance(cloud.map((l, k) => [l, -depth[k] + Math.hypot(l.x - cx, l.y - cy) / far / 2]));
}

// set `importance` from 0 to 1 by score, highest score 1
function rankImportance(scored) {
    scored.sort((a, b) => a[1] - b[1]);
    const n = scored.length;
    scored.forEach(([label], k) => {
        label.importance = n > 1 ? k / (n - 1) : 1;
    });
}

/**
 * The Visvalingam-Whyatt effective area of each vertex of a polyline: the area of the
 * triangle it makes with its neighbors when it is removed, after the vertices of smaller
 * area are removed first. The two ends get Infinity.
 */
function visvalingam(pts) {
    const n = pts.length;
    const area = new Float64Array(n).fill(Infinity);
    if (n < 3) return area;

    const prev = new Int32Array(n);
    const next = new Int32Array(n);
    const version = new Int32Array(n);
    for (let i = 0; i < n; i++) {
        prev[i] = i - 1;
        next[i] = i + 1;
    }
    const triangle = (i) => {
        const a = pts[prev[i]];
        const b = pts[i];
        const c = pts[next[i]];
        return Math.abs((a[0] - b[0]) * (c[1] - b[1]) - (c[0] - b[0]) * (a[1] - b[1])) / 2;
    };

    // a binary min-heap of [area, vertex, version]; an entry with an old version is stale
    const heap = [];
    const push = (entry) => {
        heap.push(entry);
        let i = heap.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (heap[parent][0] <= heap[i][0]) break;
            [heap[parent], heap[i]] = [heap[i], heap[parent]];
            i = parent;
        }
    };
    const pop = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length) {
            heap[0] = last;
            let i = 0;
            for (;;) {
                const l = 2 * i + 1;
                const r = l + 1;
                let min = i;
                if (l < heap.length && heap[l][0] < heap[min][0]) min = l;
                if (r < heap.length && heap[r][0] < heap[min][0]) min = r;
                if (min === i) break;
                [heap[min], heap[i]] = [heap[i], heap[min]];
                i = min;
            }
        }
        return top;
    };

    for (let i = 1; i < n - 1; i++) push([triangle(i), i, 0]);
    // the effective area never drops below the area of a vertex removed earlier
    let floor = 0;
    while (heap.length) {
        const [a, i, v] = pop();
        if (v !== version[i]) continue;
        floor = Math.max(floor, a);
        area[i] = floor;
        const p = prev[i];
        const q = next[i];
        next[p] = q;
        prev[q] = p;
        if (p > 0) push([triangle(p), p, ++version[p]]);
        if (q < n - 1) push([triangle(q), q, ++version[q]]);
    }
    return area;
}

// The convex hull layer of each point, 0 for the outer hull, from repeated hull peeling
function hullDepth(pts) {
    const depth = new Int32Array(pts.length);
    const cross = (o, a, b) =>
        (pts[a][0] - pts[o][0]) * (pts[b][1] - pts[o][1]) - (pts[a][1] - pts[o][1]) * (pts[b][0] - pts[o][0]);
    let left = pts.map((p, i) => i);

    for (let level = 0; left.length; level++) {
        if (left.length < 3) {
            for (const i of left) depth[i] = level;
            break;
        }
        // Andrew's monotone chain
        const sorted = left.slice().sort((a, b) => pts[a][0] - pts[b][0] || pts[a][1] - pts[b][1]);
        const lower = [];
        const upper = [];
        for (const i of sorted) {
            while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
            lower.push(i);
        }
        for (let k = sorted.length - 1; k >= 0; k--) {
            const i = sorted[k];
            while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
            upper.push(i);
        }
        const hull = new Set(lower.concat(upper));
        for (const i of hull) depth[i] = level;
        left = left.filter((i) => !hull.has(i));
    }
    return depth;
}

// the zero lines that the axes draw across the plot area, in px
function zeroLines(gd, xa, ya) {
    const out = [];
    if (Axes.shouldShowZeroLine(gd, xa, ya)) {
        const x = xa.c2p(0);
        out.push({ x0: x, y0: 0, x1: x, y1: ya._length });
    }
    if (Axes.shouldShowZeroLine(gd, ya, xa)) {
        const y = ya.c2p(0);
        out.push({ x0: 0, y0: y, x1: xa._length, y1: y });
    }
    return out;
}

// the floor of the font size of an *auto* label, from `textminsize`, never above the font size
function minFontSize(trace, fontSize) {
    const min = isNumeric(trace.textminsize) ? +trace.textminsize : fontSize - DEFAULT_SHRINK;
    return Math.max(1, Math.min(fontSize, min));
}

// the font sizes to try, from the font size down to the floor, 1 px at a time
function fontSizes(fontSize, minSize) {
    const out = [fontSize];
    for (let size = fontSize - 1; size > minSize; size--) out.push(size);
    if (minSize < fontSize) out.push(minSize);
    return out;
}

// a text box from `Drawing.textPointBBox`, at `k` times its size
function scaleBox(bb, k) {
    if (k === 1) return bb;
    return { width: bb.width * k, height: bb.height * k, top: bb.top * k, bottom: bb.bottom * k };
}

/**
 * Add the segments of the line of a trace to `out`, in px, following `line.shape`.
 * A spline is approximated by its chords. A gap breaks the line unless `connectgaps` is set.
 */
function lineSegments(cd, trace, xaxis, yaxis, out) {
    const shape = (trace.line || {}).shape;
    const add = (x0, y0, x1, y1) => out.push({ x0, y0, x1, y1 });
    let px, py;
    let hasPrev = false;

    for (let i = 0; i < cd.length; i++) {
        const d = cd[i];
        if (!isNumeric(d.x) || !isNumeric(d.y)) {
            if (!trace.connectgaps) hasPrev = false;
            continue;
        }
        const x = xaxis.c2p(d.x);
        const y = yaxis.c2p(d.y);
        if (hasPrev) {
            if (shape === 'hv') {
                add(px, py, x, py);
                add(x, py, x, y);
            } else if (shape === 'vh') {
                add(px, py, px, y);
                add(px, y, x, y);
            } else if (shape === 'hvh') {
                const mx = (px + x) / 2;
                add(px, py, mx, py);
                add(mx, py, mx, y);
                add(mx, y, x, y);
            } else if (shape === 'vhv') {
                const my = (py + y) / 2;
                add(px, py, px, my);
                add(px, my, x, my);
                add(x, my, x, y);
            } else {
                add(px, py, x, y);
            }
        }
        px = x;
        py = y;
        hasPrev = true;
    }
}

function hasAutoTextPosition(trace) {
    const tp = trace.textposition;
    return tp === 'auto' || (Lib.isArrayOrTypedArray(tp) && tp.includes('auto'));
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

// The box of an *auto* label at a given position, gap, and font size. `bb` is the box at `fontSize`.
function labelRect(d, trace, x, y, bb, fontSize) {
    // a symbol name is looked up once here, not once per candidate
    const symbol = d.mrc ? Drawing.symbolNumber(d.mx || (trace.marker || {}).symbol) : 0;
    const boxes = new Map([[fontSize, bb]]);
    return (pos, gap, size = fontSize) => {
        let b = boxes.get(size);
        if (!b) boxes.set(size, (b = scaleBox(bb, size / fontSize)));
        return boxAt(x, y, b, Drawing.textPointBoxOffset(pos, d.mrc, symbol, b, gap));
    };
}
