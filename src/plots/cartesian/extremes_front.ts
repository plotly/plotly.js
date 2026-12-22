/** One candidate for the edge of an autorange: a value and the pixels it needs beyond it. */
export interface Extreme {
    extrapad: boolean;
    pad: number;
    val: number;
}

interface Item extends Extreme {
    /** position in the order that the items came in */
    seq: number;
}

const MIN_BATCH = 64;

/**
 * The extremes that can still set one end of an autorange.
 *
 * We don't know the pixels per value yet, and we don't know how many pixels `extrapad` is.
 * So one item supersedes another only if all three are true:
 *  - its `val` is at least as extreme
 *  - its `pad` is at least as big
 *  - it has `extrapad`, or the other one does not
 *
 * When marker sizes grow with the data, most points stay, and a scan of them for each new point
 * is quadratic. So new items wait in a batch, and one sorted pass merges the batch.
 */
export class ExtremesFront {
    /** 1 for the low end of the range, -1 for the high end */
    private readonly sign: 1 | -1;
    private readonly tozero: boolean;
    /** the items that stay, sorted from the most extreme `val` to the least */
    private kept: Item[] = [];
    /** for each item in `kept`, the biggest pad up to there: of all items, and of those with `extrapad` */
    private maxPad: number[] = [];
    private maxPadExtra: number[] = [];
    private batch: Item[] = [];
    /** A `tozero` item at 0. It loses its padding after the comparison, so it is not in `kept`. */
    private zero: Item | null = null;
    private seq = 0;

    constructor(end: 'min' | 'max', tozero = false) {
        this.sign = end === 'min' ? 1 : -1;
        this.tozero = tozero;
    }

    add(val: number, pad: number, extrapad: boolean): void {
        const isZero = this.tozero && val === 0;
        // the state of a zero item depends on the items before it, so these must be merged
        if (isZero || this.zero) this.merge();
        if (this.isSuperseded(val, pad, extrapad)) return;

        if (isZero) {
            if (this.zero && !extrapad && pad <= 0) return;
            this.zero = { val, pad: 0, extrapad: false, seq: this.seq++ };
            return;
        }
        this.zero = null;
        this.batch.push({ val, pad, extrapad, seq: this.seq++ });
        if (this.batch.length >= Math.max(MIN_BATCH, this.kept.length)) this.merge();
    }

    /** The extremes in the order that they came in. */
    toArray(): Extreme[] {
        this.merge();
        const items = this.zero ? [...this.kept, this.zero] : this.kept.slice();
        return items.sort((a, b) => a.seq - b.seq).map(({ val, pad, extrapad }) => ({ val, pad, extrapad }));
    }

    private isSuperseded(val: number, pad: number, extrapad: boolean): boolean {
        // find the last kept item that is at least as extreme as val
        let lo = 0;
        let hi = this.kept.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (this.sign * this.kept[mid].val <= this.sign * val) lo = mid + 1;
            else hi = mid;
        }
        return lo > 0 && (extrapad ? this.maxPadExtra : this.maxPad)[lo - 1] >= pad;
    }

    private merge(): void {
        if (!this.batch.length) return;
        // an item can only be superseded by one that is before it in this order
        const items = this.kept
            .concat(this.batch)
            .sort(
                (a, b) =>
                    this.sign * (a.val - b.val) ||
                    b.pad - a.pad ||
                    Number(b.extrapad) - Number(a.extrapad) ||
                    a.seq - b.seq
            );
        this.kept = [];
        this.maxPad = [];
        this.maxPadExtra = [];
        this.batch = [];

        let maxPad = -Infinity;
        let maxPadExtra = -Infinity;
        for (const item of items) {
            if ((item.extrapad ? maxPadExtra : maxPad) >= item.pad) continue;
            maxPad = Math.max(maxPad, item.pad);
            if (item.extrapad) maxPadExtra = item.pad;
            this.kept.push(item);
            this.maxPad.push(maxPad);
            this.maxPadExtra.push(maxPadExtra);
        }
    }
}
