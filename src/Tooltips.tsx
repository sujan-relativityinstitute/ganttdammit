import { useEffect, useRef, useState } from "react";

/** How long the pointer rests on something before its note appears (ms). */
export const TOOLTIP_DELAY = 400;
/** How long a note stays before fading out (ms), and the fade itself. */
export const TOOLTIP_SHOW = 1500;
const TOOLTIP_FADE = 250;

/**
 * App-wide tooltips. The browser's own `title` tooltips wait over a second and
 * can't be styled, so this takes over every element with a `title`: on hover
 * the title moves to `data-tip` (silencing the native one) and a small note
 * appears after TOOLTIP_DELAY, below the element (above it near the bottom of
 * the window). Any press, scroll or key hides it.
 */
export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; above: boolean; fading?: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const life = useRef<number[]>([]); // show → fade → gone timers
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const clearLife = () => {
      life.current.forEach((t) => window.clearTimeout(t));
      life.current = [];
    };
    const hide = () => {
      window.clearTimeout(timer.current);
      clearLife();
      current.current = null;
      setTip(null);
    };
    const over = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.("[title], [data-tip]") as HTMLElement | null;
      if (el === current.current) return;
      hide();
      if (!el) return;
      const native = el.getAttribute("title");
      if (native) {
        el.setAttribute("data-tip", native);
        el.removeAttribute("title");
      }
      current.current = el;
      // Mid-drag (drawing a link, moving a bar…): no notes.
      if (e.buttons) return;
      timer.current = window.setTimeout(() => {
        const text = el.getAttribute("data-tip");
        if (!text || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const above = r.bottom + 40 > window.innerHeight;
        setTip({ text, x: r.left + r.width / 2, y: above ? r.top - 6 : r.bottom + 6, above });
        // Stay 1.5s, then fade out (it doesn't come back until the pointer moves to something else).
        clearLife();
        life.current.push(
          window.setTimeout(() => setTip((t) => (t ? { ...t, fading: true } : t)), TOOLTIP_SHOW),
          window.setTimeout(() => setTip(null), TOOLTIP_SHOW + TOOLTIP_FADE),
        );
      }, TOOLTIP_DELAY);
    };
    // React re-renders may put a changed `title` back; keep data-tip current.
    const refresh = (muts: MutationRecord[]) => {
      for (const m of muts) {
        const el = m.target as HTMLElement;
        const t = el.getAttribute("title");
        if (t !== null && el === current.current) {
          el.setAttribute("data-tip", t);
          el.removeAttribute("title");
        }
      }
    };
    const mo = new MutationObserver(refresh);
    mo.observe(document.body, { attributes: true, attributeFilter: ["title"], subtree: true });
    document.addEventListener("mouseover", over);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      mo.disconnect();
      document.removeEventListener("mouseover", over);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      window.clearTimeout(timer.current);
      clearLife();
    };
  }, []);

  const ref = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || !tip) return setShift(0);
    const r = el.getBoundingClientRect();
    setShift(r.left < 4 ? 4 - r.left : r.right > window.innerWidth - 4 ? window.innerWidth - 4 - r.right : 0);
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={ref}
      className={`gd-tooltip${tip.above ? " above" : ""}${tip.fading ? " fading" : ""}`}
      role="tooltip"
      style={{ left: tip.x + shift, top: tip.y }}
    >
      {tip.text}
    </div>
  );
}
