/**
 * The culori functions that plotly.js uses, with the rgb, hsl and linear-rgb color spaces only.
 * Hex, rgb(), hsl() and named colors parse. lab(), lch(), oklab(), oklch(), hwb() and color() do not.
 */
import {
    converter,
    formatHex,
    formatRgb,
    modeHsl,
    modeLrgb,
    modeRgb,
    useMode,
    wcagContrast,
    wcagLuminance
} from 'culori/fn';

[modeHsl, modeLrgb, modeRgb].forEach(useMode);

export { converter, formatHex, formatRgb, wcagContrast, wcagLuminance };
