import { useEffect, useRef } from "react";

/**
 * Search (⌘F): a small bar over the top right of the chart. Enter / ↓ go to the next match,
 * Shift+Enter / ↑ the previous; Escape closes it, leaving the match it was on selected.
 */
export function FindBar(props: {
  query: string;
  count: number;
  at: number; // index of the current match, or -1
  only: boolean;
  focusKey: number; // bumped by ⌘F to refocus (and select) the field
  onQuery: (q: string) => void;
  onStep: (dir: 1 | -1) => void;
  onOnly: (v: boolean) => void;
  onClose: () => void;
}) {
  const { query, count, at, only, focusKey, onQuery, onStep, onOnly, onClose } = props;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusKey]);
  const status = !query.trim() ? "" : count ? `${at + 1} of ${count}` : "No matches";
  return (
    <div
      className="gd-find"
      role="search"
      onKeyDown={(e) => {
        // From anywhere in the bar (the field, a button, the checkbox).
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <svg className="gd-find-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M10.4 10.4 14 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input
        ref={input}
        value={query}
        placeholder="Find a task or owner"
        aria-label="Find a task or owner"
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            onStep(e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey) ? -1 : 1);
          }
        }}
      />
      <span className={`gd-find-count${query.trim() && !count ? " none" : ""}`} aria-live="polite">
        {status}
      </span>
      <button type="button" aria-label="Previous match" title="Previous (Shift+Enter)" disabled={!count} onClick={() => onStep(-1)}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" aria-label="Next match" title="Next (Enter)" disabled={!count} onClick={() => onStep(1)}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <label className="gd-find-only" title="Show only the matching tasks (and their groups)">
        <input type="checkbox" checked={only} onChange={(e) => onOnly(e.target.checked)} />
        Only matches
      </label>
      <button type="button" className="gd-find-close" aria-label="Close search" title="Close (Escape)" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
