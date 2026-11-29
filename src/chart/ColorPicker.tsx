import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { COLOR_NAMES, PALETTE, colorVar } from "./colors";

/**
 * Swatch popup for a task's colour: the palette plus "Auto" (follow its
 * phase). One click picks and closes. Positioned (fixed) under `anchor`.
 */
export function ColorPicker(props: {
  own: string | null;
  anchor: DOMRect;
  onPick: (key: string | null) => void;
  onClose: () => void;
}) {
  const { own, anchor, onPick, onClose } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + 4 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight, w = el.offsetWidth;
    setPos({
      left: Math.max(4, Math.min(anchor.left - 6, window.innerWidth - w - 4)),
      top: anchor.bottom + 4 + h > window.innerHeight ? Math.max(4, anchor.top - 4 - h) : anchor.bottom + 4,
    });
  }, [anchor]);

  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [onClose]);

  return (
    <div className="gd-colorpick" ref={ref} style={{ left: pos.left, top: pos.top }} role="dialog" aria-label="Task colour">
      <div className="gd-swatches">
        {PALETTE.map((k) => (
          <button
            key={k}
            type="button"
            className={`gd-swatch${own === k ? " on" : ""}`}
            style={{ background: colorVar(k) }}
            title={COLOR_NAMES[k]}
            aria-label={COLOR_NAMES[k]}
            onClick={() => onPick(k)}
          />
        ))}
      </div>
      <button type="button" className={`gd-swatch-auto${own ? "" : " on"}`} onClick={() => onPick(null)}>
        Auto (follow its phase)
      </button>
    </div>
  );
}
