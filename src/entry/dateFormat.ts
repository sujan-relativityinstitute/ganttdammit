/**
 * How dates are shown (Preferences → Editing → Date format), and whether typed
 * numeric dates are read day-first (29/11) or month-first (11/29, the default).
 */
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n: number) => String(n).padStart(2, "0");

export type DateFormatId = "mdy" | "dmy" | "ymd" | "mdy2" | "dmy2" | "Mdy" | "dMy" | "Md" | "dM";
type Fmt = { full: (d: Date) => string; short: (d: Date) => string; dayFirst: boolean };
export const DATE_FORMATS: Record<DateFormatId, Fmt> = {
  mdy: { full: (d) => `${p2(d.getMonth() + 1)}/${p2(d.getDate())}/${d.getFullYear()}`, short: (d) => `${p2(d.getMonth() + 1)}/${p2(d.getDate())}`, dayFirst: false },
  dmy: { full: (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`, short: (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`, dayFirst: true },
  ymd: { full: (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, short: (d) => `${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, dayFirst: false },
  mdy2: { full: (d) => `${p2(d.getMonth() + 1)}/${p2(d.getDate())}/${p2(d.getFullYear() % 100)}`, short: (d) => `${p2(d.getMonth() + 1)}/${p2(d.getDate())}`, dayFirst: false },
  dmy2: { full: (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${p2(d.getFullYear() % 100)}`, short: (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`, dayFirst: true },
  Mdy: { full: (d) => `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`, short: (d) => `${MON[d.getMonth()]} ${d.getDate()}`, dayFirst: false },
  dMy: { full: (d) => `${d.getDate()} ${MON[d.getMonth()]}, ${d.getFullYear()}`, short: (d) => `${d.getDate()} ${MON[d.getMonth()]}`, dayFirst: true },
  Md: { full: (d) => `${MON[d.getMonth()]} ${d.getDate()}`, short: (d) => `${MON[d.getMonth()]} ${d.getDate()}`, dayFirst: false },
  dM: { full: (d) => `${d.getDate()} ${MON[d.getMonth()]}`, short: (d) => `${d.getDate()} ${MON[d.getMonth()]}`, dayFirst: true },
};
/** In the order the Preferences menu lists them. */
export const DATE_FORMAT_IDS: DateFormatId[] = ["mdy", "dmy", "ymd", "mdy2", "dmy2", "Mdy", "dMy", "Md", "dM"];

let current: DateFormatId = "mdy";
export function setDateFormat(id: DateFormatId) {
  current = DATE_FORMATS[id] ? id : "mdy";
}
export const dateFormat = () => current;
/** A date in the chosen format, e.g. 11/29/2026. */
export const formatDate = (d: Date) => DATE_FORMATS[current].full(d);
/** Day and month only, for flashes and previews, e.g. 11/29. */
export const formatShort = (d: Date) => DATE_FORMATS[current].short(d);
/** Typed numeric dates like 3/12 are read day-first (3 Dec) in day-first formats. */
export const dayFirst = () => DATE_FORMATS[current].dayFirst;
