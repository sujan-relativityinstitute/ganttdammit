import { useEffect, useRef, useState } from "react";
import type { Project } from "./data";

/**
 * One control for the current project: the field shows its name (type to
 * rename; Enter or leaving the field saves), and the ▾ opens the project list
 * with "New project…", "Open a project file…", "Delete …" and "Recently deleted" at the
 * bottom (the project actions live here, not on the toolbar). New project empties the field for the
 * new name: Enter creates it, Escape cancels; leaving the field creates it if a name was
 * typed, else cancels. While naming, App fades the chart (onCreatingChange).
 */
export function ProjectPicker(props: {
  projects: Project[];
  current: Project | null;
  onSelect: (id: string) => void;
  onRename: (name: string) => void;
  onCreate: (name: string) => void;
  onCreatingChange?: (creating: boolean) => void;
  /** Deleted projects kept in the archive, newest first: listed at the bottom to restore. */
  deleted?: { key: string; name: string; deletedAt: string }[];
  onRestore?: (key: string) => void;
  /** Open a project file (.gantt.json) as a new project. */
  onImport?: () => void;
  /** Delete the current project (undefined while a deletion is counting down). */
  onDelete?: () => void;
  /** The current project's baseline: whether it has one; save today's plan as it again; forget it. */
  hasBaseline?: boolean;
  onSetBaseline?: () => void;
  onClearBaseline?: () => void;
}) {
  const { projects, current, onSelect, onRename, onCreate, onCreatingChange, deleted = [], onRestore, onImport, onDelete, hasBaseline, onSetBaseline, onClearBaseline } = props;
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [value, setValue] = useState(current?.name ?? "");
  const [hi, setHi] = useState(0); // highlighted menu item; projects.length = "New project…"
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const skipBlur = useRef(false);

  useEffect(() => onCreatingChange?.(creating), [creating]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show the current name whenever the project (or its name) changes.
  useEffect(() => {
    if (!creating) setValue(current?.name ?? "");
  }, [current?.id, current?.name, creating]);

  // Close the list on a click anywhere else.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const openList = () => {
    setHi(Math.max(0, projects.findIndex((p) => p.id === current?.id)));
    setOpen(true);
  };

  const choose = (i: number) => {
    setOpen(false);
    if (i === projects.length) {
      setCreating(true);
      setValue("");
      requestAnimationFrame(() => input.current?.focus());
    } else {
      setCreating(false);
      onSelect(projects[i].id);
    }
  };

  const finish = () => {
    if (creating) {
      setCreating(false);
      onCreate(value.trim() || "Untitled project");
    } else if (current) {
      const name = value.trim();
      if (name && name !== current.name) onRename(name);
      else setValue(current.name);
    }
  };

  const cancel = () => {
    setCreating(false);
    setValue(current?.name ?? "");
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (open) {
      if (e.key === "ArrowDown") setHi((h) => Math.min(projects.length, h + 1));
      else if (e.key === "ArrowUp") setHi((h) => Math.max(0, h - 1));
      else if (e.key === "Enter") choose(hi);
      else if (e.key === "Escape") setOpen(false);
      else return;
      e.preventDefault();
      return;
    }
    if (e.key === "ArrowDown" && !creating) {
      e.preventDefault();
      openList();
    } else if (e.key === "Enter") {
      e.preventDefault();
      finish();
      skipBlur.current = true;
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
      skipBlur.current = true;
      e.currentTarget.blur();
    }
  };

  return (
    <div className={`project-picker${open ? " open" : ""}`} ref={root}>
      <input
        ref={input}
        aria-label={creating ? "New project name" : "Project name"}
        placeholder={creating ? "New project name…" : "Project name"}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (skipBlur.current) skipBlur.current = false;
          else if (creating && !value.trim()) cancel(); // clicked away without naming it: no project
          else finish();
        }}
      />
      <button
        type="button"
        className="caret"
        aria-label="Choose project"
        aria-haspopup="listbox"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? setOpen(false) : openList())}
      >
        <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul className="project-menu" role="listbox" aria-label="Projects">
          {projects.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={p.id === current?.id}
              className={`${i === hi ? "hi" : ""}${p.id === current?.id ? " current" : ""}`}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span className="check">{p.id === current?.id ? "✓" : ""}</span>
              {p.name}
            </li>
          ))}
          <li className="divider" role="separator" />
          <li
            role="option"
            aria-selected={false}
            className={`new${hi === projects.length ? " hi" : ""}`}
            onMouseEnter={() => setHi(projects.length)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(projects.length)}
          >
            <span className="check">+</span>
            New project…
          </li>
          {onImport && (
            <li
              role="option"
              aria-selected={false}
              className="action"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                onImport();
              }}
            >
              <span className="check" />
              Open a project file…<span className="menu-note">GanttDammit or MS Project</span>
            </li>
          )}
          {current && hasBaseline && onSetBaseline && onClearBaseline && (
            <>
              <li className="divider" role="separator" />
              <li role="option" aria-selected={false} className="action" title="Replace the baseline with the plan as it is now" onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); onSetBaseline(); }}>
                <span className="check" />
                Set baseline again
              </li>
              <li role="option" aria-selected={false} className="action" title="Forget the baseline (⌘Z brings it back)" onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); onClearBaseline(); }}>
                <span className="check" />
                Clear baseline
              </li>
            </>
          )}
          {current && (
            <>
              <li className="divider" role="separator" />
              <li
                role="option"
                aria-selected={false}
                aria-disabled={!onDelete}
                className={`danger${onDelete ? "" : " disabled"}`}
                title="Deleted at once, with 10 seconds to undo; kept in Recently deleted"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (!onDelete) return;
                  setOpen(false);
                  onDelete();
                }}
              >
                <span className="check" />
                Delete “{current.name}”…
              </li>
            </>
          )}
          {deleted.length > 0 && onRestore && (
            <>
              <li className="divider" role="separator" />
              <li className="deleted-head" role="presentation">Recently deleted</li>
              {deleted.slice(0, 10).map((d) => (
                <li
                  key={d.key}
                  role="option"
                  aria-selected={false}
                  className="deleted"
                  title={`Deleted ${new Date(d.deletedAt).toLocaleString()} · click to restore`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setOpen(false);
                    onRestore(d.key);
                  }}
                >
                  <span className="check">↺</span>
                  {d.name}
                  <span className="deleted-when">{new Date(d.deletedAt).toLocaleDateString()}</span>
                </li>
              ))}
            </>
          )}
        </ul>
      )}
    </div>
  );
}
