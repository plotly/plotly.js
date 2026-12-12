/**
 * The culori functions that plotly.js uses, with the color spaces of CSS Color 4.
 *
 * The `culori` package entry holds every color space and every function, and
 * the bundler cannot drop any of them. `culori/fn` lets the bundler keep only
 * what is imported here. The spaces match the `culori/css` set, so every CSS
 * color string parses as before.
 */
import {
    converter,
    formatHex,
    formatRgb,
    modeA98,
    modeHsl,
    modeHsv,
    modeHwb,
    modeLab,
    modeLab65,
    modeLch,
    modeLch65,
    modeLrgb,
    modeOklab,
    modeOklch,
    modeP3,
    modeProphoto,
    modeRec2020,
    modeRgb,
    modeXyz50,
    modeXyz65,
    useMode,
    wcagContrast,
    wcagLuminance
} from 'culori/fn';

[
    modeA98,
    modeHsl,
    modeHsv,
    modeHwb,
    modeLab,
    modeLab65,
    modeLch,
    modeLch65,
    modeLrgb,
    modeOklab,
    modeOklch,
    modeP3,
    modeProphoto,
    modeRec2020,
    modeRgb,
    modeXyz50,
    modeXyz65
].forEach(useMode);

export { converter, formatHex, formatRgb, wcagContrast, wcagLuminance };
