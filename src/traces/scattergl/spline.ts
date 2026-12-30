import Drawing from '../../components/drawing';

/** Sample the same quadratic ends and cubic interior segments as SVG, in axis-linear coordinates. */
export default function splinePositions(
    points: number[],
    smoothing: number,
    connectGaps: boolean,
    xScale: number,
    yScale: number
): number[] {
    if (!smoothing) return points.slice();

    const result: number[] = [];
    const valid = (i: number) => Number.isFinite(points[i]) && Number.isFinite(points[i + 1]);
    const getTangent = (prev: number, at: number, next: number) =>
        Drawing.splineTangent(
            (points[prev] - points[at]) * xScale,
            (points[prev + 1] - points[at + 1]) * yScale,
            (points[next] - points[at]) * xScale,
            (points[next + 1] - points[at + 1]) * yScale,
            smoothing
        );

    for (let start = 0; start < points.length; ) {
        if (!valid(start)) {
            start += 2;
            continue;
        }
        let end = start;
        if (connectGaps) {
            end = points.length - 2;
            while (!valid(end)) end -= 2;
        } else {
            while (end + 2 < points.length && valid(end + 2)) end += 2;
        }

        if (result.length) result.push(NaN, NaN);
        result.push(points[start], points[start + 1]);
        const closed = points[start] === points[end] && points[start + 1] === points[end + 1];
        let first = start + 2;
        while (first < end && !valid(first)) first += 2;
        if (first === end) {
            result.push(points[end], points[end + 1]);
            if (connectGaps) break;
            start = end + 2;
            continue;
        }
        let tangent: [number, number][] = [
            [0, 0],
            [0, 0]
        ];
        if (closed && first < end) {
            let last = end - 2;
            while (!valid(last)) last -= 2;
            tangent = getTangent(last, start, first);
        }

        let from = start;
        let to = first;
        while (to <= end) {
            let next = to + 2;
            while (next < end && !valid(next)) next += 2;
            const x = points[from];
            const y = points[from + 1];
            // Work in local pixel offsets to retain precision on dates and large coordinates.
            const dx = (points[to] - x) * xScale;
            const dy = (points[to + 1] - y) * yScale;
            let ax = tangent[1][0];
            let ay = tangent[1][1];
            if (to < end || closed) tangent = getTangent(from, to, to === end ? first : next);
            let bx = dx + tangent[0][0];
            let by = dy + tangent[0][1];

            // Elevate the quadratic at either open end to a cubic.
            if (!closed && (from === start || to === end)) {
                ax = (2 * (from === start ? bx : ax)) / 3;
                ay = (2 * (from === start ? by : ay)) / 3;
                bx = ax + dx / 3;
                by = ay + dy / 3;
            }

            // Linear interpolation error is at most max|B''| / (8 * steps²).
            // Target a quarter pixel and bound the work for segments far outside the viewport.
            const curvature = Math.max(
                Math.abs(bx - 2 * ax) + Math.abs(by - 2 * ay),
                Math.abs(dx - 2 * bx + ax) + Math.abs(dy - 2 * by + ay)
            );
            const steps = Math.min(64, Math.ceil(Math.sqrt(3 * curvature)));
            for (let i = 1; i < steps; i++) {
                const t = i / steps;
                const u = 1 - t;
                const a = 3 * t * u * u;
                const b = 3 * t * t * u;
                const c = t * t * t;
                result.push(x + (a * ax + b * bx + c * dx) / xScale, y + (a * ay + b * by + c * dy) / yScale);
            }
            result.push(points[to], points[to + 1]);
            from = to;
            to = next;
        }
        if (connectGaps) break;
        start = end + 2;
    }
    return result;
}
