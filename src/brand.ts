/**
 * The logo and its wordmark ("GanttDammit" in tiny mono type, stretched to 52px), shared by the toolbar (App's Brand) and the PNG / PDF export.
 */
import logoUrl from "../logo.svg";

export { logoUrl };
export const LOGO = 34; // the toolbar logo, px
/** The wordmark's size is set from this (the logo's original size), so it stays put when the logo changes. */
const WORDMARK_BASE = 40;
export const WORDMARK_FONT = '"Roboto Mono Variable", ui-monospace, Menlo, Consolas, monospace';
export const WORDMARK_WEIGHT = 500;
/** The wordmark's box: width, font size, height. */
export function wordmark(logo = WORDMARK_BASE) {
  const w = Math.round(logo * 1.3); // 130% of the logo
  const size = (logo * 6.5) / 28; // the font grows with the width, so the letters keep their shape
  return { w, size, h: Math.ceil(size * 1.2) };
}
/** Gap between the logo and the wordmark (.brand's gap). */
export const BRAND_GAP = 2;
