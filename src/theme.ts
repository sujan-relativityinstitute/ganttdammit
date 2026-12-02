import { useEffect, useState } from "react";

/**
 * Appearance (Preferences → View): follow the system (the default, live), or always
 * light or dark. Remembered in this browser as "gd.theme" = "light" | "dark"; no value means
 * System, so index.html can set the theme before first paint. The theme is the `data-theme`
 * attribute on <html>; App.css has both palettes.
 */
export type ThemePref = "system" | "light" | "dark";
const KEY = "gd.theme";

export function loadThemePref(): ThemePref {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

export function saveThemePref(t: ThemePref) {
  try {
    if (t === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    /* a per-viewer preference */
  }
}

const systemDark = () => matchMedia("(prefers-color-scheme: dark)").matches;

/** Applies the chosen appearance to the page, tracking the system while on System. */
export function useTheme(pref: ThemePref) {
  const [dark, setDark] = useState(systemDark);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setDark(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const theme = pref === "system" ? (dark ? "dark" : "light") : pref;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
}
