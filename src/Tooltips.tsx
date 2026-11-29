import { useEffect, useRef, useState } from "react";

/** How long the pointer rests on something before its note appears (ms). */
export const TOOLTIP_DELAY = 400;

/**
 * App-wide tooltips. The browser's own `title` tooltips wait over a second and
 * can't be styled, so this takes over every element with a `title`: on hover
 * the title moves to `data-tip` (silencing the native one) and a small note
 * appears after TOOLTIP_DELAY, below the element (above it near the bottom of
 * the window). Any press, scroll or key hides it.
 */
export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; above: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const hide = () => {
      window.clearTimeout(timer.current);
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
      timer.current = window.setTimeout(() => {
        const text = el.getAttribute("data-tip");
        if (!text || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const above = r.bottom + 40 > window.innerHeight;
        setTip({ text, x: r.left + r.width / 2, y: above ? r.top - 6 : r.bottom + 6, above });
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
      className={`gd-tooltip${tip.above ? " above" : ""}`}
      role="tooltip"
      style={{ left: tip.x + shift, top: tip.y }}
    >
      {tip.text}
    </div>
  );
}
