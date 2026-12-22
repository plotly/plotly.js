import { ONEDAY, ONEHOUR, ONEMIN, ONESEC } from '../constants/numerical';

/** Two ASCII digits of `s` at `i` as a number, or NaN if either is not a digit. */
function digits2(s: string, i: number): number {
    const a = s.charCodeAt(i) - 48;
    const b = s.charCodeAt(i + 1) - 48;
    return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : NaN;
}

const CUMULATIVE_DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
const EPOCH_DAYS = 719528; // days from 0000-01-01 to 1970-01-01

/**
 * Milliseconds of a gregorian date string in the usual full form:
 *
 *    YYYY-mm-dd, with an optional [ Tt]HH:MM, :SS and .sss, and an optional Z or z after HH:MM
 *
 * For any other string it gives NaN, valid date or not: the caller must then use DATETIME_REGEXP.
 */
export function fullDate2ms(s: string): number {
    let len = s.length;
    if (len < 10 || s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45) return NaN;

    const y = digits2(s, 0) * 100 + digits2(s, 2);
    const m = digits2(s, 5);
    const d = digits2(s, 8);
    if (!(y >= 0 && m >= 1 && m <= 12 && d >= 1)) return NaN;

    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const monthDays = CUMULATIVE_DAYS[m] - CUMULATIVE_DAYS[m - 1] + (leap && m === 2 ? 1 : 0);
    if (d > monthDays) return NaN;

    // leap days in the years before y (year 0 is a leap year)
    const leapDays = y ? Math.floor((y - 1) / 4) - Math.floor((y - 1) / 100) + Math.floor((y - 1) / 400) + 1 : 0;
    const days = y * 365 + leapDays + CUMULATIVE_DAYS[m - 1] + (leap && m > 2 ? 1 : 0) + d - 1 - EPOCH_DAYS;
    if (len === 10) return days * ONEDAY;

    const sep = s.charCodeAt(10);
    if (sep !== 32 && sep !== 84 && sep !== 116) return NaN;

    const last = s.charCodeAt(len - 1);
    if (last === 90 || last === 122) len--;
    if (len < 16 || s.charCodeAt(13) !== 58) return NaN;

    const H = digits2(s, 11);
    const M = digits2(s, 14);
    if (!(H <= 23 && M <= 59)) return NaN;

    const ms = days * ONEDAY + H * ONEHOUR + M * ONEMIN;
    if (len === 16) return ms;

    let S = digits2(s, 17);
    if (len < 19 || s.charCodeAt(16) !== 58 || !(S <= 59)) return NaN;

    if (len > 19) {
        if (len === 20 || s.charCodeAt(19) !== 46) return NaN;
        for (let i = 20; i < len; i++) {
            const c = s.charCodeAt(i);
            if (c < 48 || c > 57) return NaN;
        }
        S = Number(s.slice(17, len));
    }
    return ms + S * ONESEC;
}
