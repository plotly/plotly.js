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

// px between the end of a line and its stacked end label
const END_GAP = 4;

// a line end this many font sizes short of the farthest line end still joins the stack of end labels
const END_REACH = 2;

// px of space between two stacked end labels
const END_SPACING = 1;

/**
 * Resolve the *auto* text positions of all scatter traces on one subplot.
 *
 * Every drawn marker, every data line, every zero line, and every label with a fixed position blocks the *auto*
 * labels, which `Lib.placeLabels` then places by `textrank`, trace order,
 * and data order. The text in `plotinfo.axisLayers` blocks them too.
 * When a label does not fit, every *auto* label of the plot area gets 1 px smaller at a time,
 * down to its `textminsize`, and the largest size that shows the most labels wins.
 * Among labels of equal `textrank`, the ends, peaks, and troughs of lines and the outer points
 * of point clouds go first.
 *
 * On a trace with lines and `cliponaxis: false`, the labels of the first and last points of the line
 * are end labels: they stack in a column beside the line ends, in the order of the lines,
 * with a leader line when a label moves off its line end. They can extend into the margin.
 *
 * A cartesian `plot` call draws one zorder group, one carpet, or one overlaid subplot.
 * So the pass covers every scatter trace in the plot area of `plotinfo`,
 * with the axes of its own subplot. The pass of the last group sees all traces,
 * and `_tpAuto` keeps the labels of the earlier passes in place where it can.
 *
 * Sets `_tpAuto`, `_tpAutoGap`, `_tpAutoLeader`, `_tpAutoRadius`, `_tpAutoSize`, and `_tpAutoDy` on every calcdata point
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
    // End labels can leave the plot area, so they also stay clear of the tick labels outside it
    const hasEnds = area.traces.some(({ cd }) => subTypes.hasLines(cd[0].trace) && cd[0].trace.cliponaxis === false);
    const tickBoxes = hasEnds && area.cartesian ? axisTextBoxes(outsideAxisLayers(gd, xa, ya), traceGroups.node()) : [];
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
        const ends = lineEnds(cd, trace, xaxis);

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
                preferGap: d._tpAutoGap,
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

    assignImportance(labels, textTraces);

    const axisLines = area.cartesian ? zeroLines(gd, xa, ya) : [];

    // All labels keep their font size unless some label does not fit. Then all labels get
    // 1 px smaller at a time, down to their `textminsize`, and the largest size that shows
    // the most labels wins, so every label of the plot area shrinks by the same amount.
    const maxShrink = labels.length > MAX_SHRINK_LABELS ? 0 : Math.max(0, ...labels.map((l) => l.fontSize - l.minSize));
    let best;
    for (let shrink = 0; shrink <= maxShrink; shrink++) {
        const sizeOf = (l) => Math.max(l.minSize, l.fontSize - shrink);
        for (const label of labels) {
            const bb = scaleBox(label.bb, sizeOf(label) / label.fontSize);
            label.rect = labelRect(label.owner, label.trace, label.x, label.y, bb);
        }

        // The end labels stack first, and block the other labels with their boxes and leader lines
        const { placements: stacked, misfit } = stackEndLabels(labels, xa._length, ya._length, tickBoxes, sizeOf);
        const passFixed = fixed.slice();
        const passLines = lines.slice();
        for (const out of stacked.values()) {
            passFixed.push(out.box);
            if (out.leader) {
                passLines.push({ x0: out.leader[0], y0: out.leader[1], x1: out.leader[2], y1: out.leader[3] });
            }
        }
        const free = labels.filter((label) => !stacked.has(label));
        const placed = Lib.placeLabels({
            width: xa._length,
            height: ya._length,
            markers,
            fixed: passFixed,
            lines: passLines,
            axisLines,
            labels: free
        });

        const hidden = placed.filter((out) => !out).length + misfit;
        if (!best || hidden < best.hidden) {
            const results = new Map(free.map((label, i) => [label, placed[i]]));
            for (const [label, out] of stacked) results.set(label, out);
            best = { hidden, results, sizeOf };
        }
        if (!hidden) break;
    }
    const results = best.results;

    for (let i = 0; i < labels.length; i++) {
        const label = labels[i];
        const d = label.owner;
        const out = results.get(label);
        d._tpAutoDy = out ? out.dy : undefined;
        d._tpAuto = out ? out.position : null;
        d._tpAutoGap = out ? out.gap : 0;
        // in the plot frame, so the leader does not depend on the `<text>` node in mid-transition
        d._tpAutoLeader = out ? out.leader : null;
        // The marker radius of the leader, which a later draw can change with another marker size
        d._tpAutoRadius = label.radius;
        const size = best.sizeOf(label);
        d._tpAutoSize = size < label.fontSize ? size : undefined;
        const css = (d._tpAutoSize || label.fontSize) + 'px';
        if (label.tx.node().style.fontSize !== css) label.tx.style('font-size', css);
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

/**
 * The first and last points of the line of a trace whose labels may leave the plot area,
 * as `left` and `right` by their position on the x axis, or null for any other trace.
 */
function lineEnds(cd, trace, xaxis) {
    if (!subTypes.hasLines(trace) || trace.cliponaxis !== false) return null;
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
 * Each label moves up or down as little as it can, the labels keep the order of their line ends,
 * and the column stays inside the area height when it fits there.
 * Tick labels in the path of the column block their spans of it, so the labels pack into the gaps.
 * When the column does not fit between the tick labels, it ignores them, and when it does not fit
 * the height, it runs past it; either way its labels count as `misfit`, so a smaller size is tried.
 *
 * @param tickBoxes - the boxes of the tick labels outside the area, in the plot frame
 * @param sizeOf - the font size of a label in this pass
 * @returns `placements`, a Map from label to `{position, gap, dy, leader, box}`, and `misfit`
 */
function stackEndLabels(labels, width, height, tickBoxes, sizeOf) {
    const out = new Map();
    let misfit = 0;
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
        const spans = freeSpans(blocked, height);

        const items = column.map((l) => {
            const k = sizeOf(l) / l.fontSize;
            return { label: l, k, target: l.y, h: l.bb.height * k + END_SPACING };
        });

        // count whole labels per gap between the tick labels, and per plot height
        const row = Math.max(...items.map((it) => it.h));
        const around = spans.reduce((n, [a, b]) => n + Math.floor((b - a) / row), 0);
        if (blocked.length && around < column.length) {
            blocked = [];
            misfit += column.length;
        } else if (!blocked.length && Math.floor(height / row) < column.length) {
            misfit += column.length;
        }
        stackAround(items, blocked, height);

        for (const it of items) {
            const l = it.label;
            const dy = it.center - l.y;
            const gap = sign * (start - l.x) - reach(l);
            const w = l.bb.width * it.k;
            const x0 = side === 'right' ? start : start - w;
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
                box: { x0, x1: x0 + w, y0: it.center - it.h / 2, y1: it.center + it.h / 2, owner: l.owner }
            });
        }
    }
    return { placements: out, misfit };
}

/**
 * Stack items as `stackColumn` does, then slide them off the `blocked` spans:
 * a sweep down pushes each item below the spans and items it would overlap, a sweep up pulls
 * each item back toward its target and inside `height` where there is room, and a last sweep
 * down settles any overlap that the sweep up left. The items keep the order of their targets.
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
function labelRect(d, trace, x, y, bb) {
    // a symbol name is looked up once here, not once per candidate
    const symbol = d.mrc ? Drawing.symbolNumber(d.mx || (trace.marker || {}).symbol) : 0;
    return (pos, gap) => boxAt(x, y, bb, Drawing.textPointBoxOffset(pos, d.mrc, symbol, bb, gap));
}
