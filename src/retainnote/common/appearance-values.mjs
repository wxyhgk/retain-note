export const THEMES = /** @type {const} */ (['system', 'light', 'dark']);
export const TEXT_SIZES = /** @type {const} */ ([14, 15, 16, 17, 18, 20]);
export const DEFAULT_TEXT_SIZE = 16;

/** @param {unknown} value */
export const isTheme = (value) => /** @type {readonly unknown[]} */ (THEMES).includes(value);
/** @param {unknown} value */
export const isTextSize = (value) => /** @type {readonly unknown[]} */ (TEXT_SIZES).includes(value);
/** The AI input's seasonal touches (snow/frost), on unless turned off. @param {unknown} value */
export const isSeasonalTouch = (value) => typeof value === 'boolean';
/** Which seasonal costume the AI input wears: by the date, or one chosen to stay. */
export const SEASONAL_THEME_CHOICES = /** @type {const} */ (['auto', 'snow', 'winter', 'christmas']);
/** @param {unknown} value */
export const isSeasonalThemeChoice = (value) => /** @type {readonly unknown[]} */ (SEASONAL_THEME_CHOICES).includes(value);
