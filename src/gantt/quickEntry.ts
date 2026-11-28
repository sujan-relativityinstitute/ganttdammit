import type { GanttStatic } from "dhtmlx-gantt";
import { newId } from "../data";
import { daysBetween, parseEntry, startOfDay, type ParsedEntry } from "../entry/parseEntry";
import { isAncestor, type HierarchyApi } from "./hierarchy";

/** Name given to tasks the user hasn't named yet. Double-click re-opens them blank. */
export const DEFAULT_TASK_NAME = "Task name";
export const DEFAULT_DURATION = 5;
const EDITOR = "quickEntry";
const COLUMN = "text";

/**
 * Click-light task entry for the tasklist:
 *
 * - "+" (tasklist header: at the end; a row's menu: right below that row, same
 *   level) adds a task immediately (no lightbox) named "Task name", starting today,
 *   5 days long, and opens a blank inline field with a "Task name..." placeholder.
 * - Type a name, optionally with [start, end|days] anywhere in it (see parseEntry).
 *   Enter saves; Enter on an empty field keeps the defaults.
 * - Enter on a newly added task also opens the next new row right below it
 *   (same parent), so a list can be typed in one go. A chained row with no
 *   start date typed follows the previous task: it starts when that one ends
 *   and gets a finish-to-start dependency. Typing a start date opts out.
 * - Escape on a just-created, still-untouched task removes it (this is how the
 *   chain ends); otherwise it cancels.
 * - Double-click a task (tasklist row or timeline bar) to re-open the field.
 * - Tab / Shift+Tab while typing makes the row a subtask of the row above / moves
 *   it out a level, keeping the field open.
 * - Clicking elsewhere saves whatever was typed.
 * - The same field doubles as the owner field (editOwner): placeholder
 *   "Owner...", Enter saves, an empty value clears the owner.
 */
export interface QuickEntryApi {
  /** New task right below `id`, same level, field open. */
  addBelow(id: string | number): void;
  /** New top-level task at the end, field open. */
  addAtEnd(): void;
  /** Open the inline field on `id` to set its owner. */
  editOwner(id: string | number): void;
  /** Close the field without saving if it's open on `id` (e.g. before deleting it). */
  closeField(id: string | number): void;
}

export function installQuickEntry(gantt: GanttStatic, hierarchy: HierarchyApi): QuickEntryApi {
  // gantt.ext.inlineEditors is replaced by a per-grid object during gantt.init(),
  // so always look it up at call time. (setMapping before init is fine: the
  // mapping holder is shared with the per-grid object.)
  const editors = () => gantt.ext.inlineEditors;

  // Tasks created by "+" that the user hasn't committed a value for yet.
  const fresh = new Set<string | number>();
  let editAfterAdd: string | number | null = null;
  // Chained row -> the task it follows. Set when Enter opens the next row.
  const chainPrev = new Map<string | number, string | number>();
  let movingRow = false; // true while Tab/Shift+Tab is moving the edited row
  let nextChainFrom: string | number | null = null;
  // What the open field edits. Reset to "name" whenever the field closes.
  let mode: "name" | "owner" = "name";

  // ---- creation: skip the lightbox, apply our defaults, then open the field --
  gantt.config.details_on_create = false;

  gantt.attachEvent("onTaskCreated", (task: any) => {
    task.id = newId(); // real id up front, so nothing has to be re-keyed later
    task.text = DEFAULT_TASK_NAME;
    const prev = nextChainFrom !== null && gantt.isTaskExists(nextChainFrom) ? gantt.getTask(nextChainFrom) : null;
    // Chained rows start where the previous task ends (end_date is exclusive,
    // so that's the day after its last day); everything else starts today.
    task.start_date = prev ? new Date(prev.end_date as Date) : startOfDay(new Date());
    if (prev) chainPrev.set(task.id, prev.id);
    nextChainFrom = null;
    task.duration = DEFAULT_DURATION;
    task.end_date = gantt.calculateEndDate({ start_date: task.start_date, duration: DEFAULT_DURATION });
    fresh.add(task.id);
    editAfterAdd = task.id;
    return true;
  });

  gantt.attachEvent("onAfterTaskAdd", (id: string | number) => {
    if (id !== editAfterAdd) return;
    editAfterAdd = null;
    // Inserted mid-branch? Re-save the siblings below so sort_order stays right.
    const siblings = gantt.getChildren(gantt.getParent(id));
    for (const sib of siblings.slice(siblings.indexOf(id) + 1)) gantt.updateTask(sib);
    // let the new row render before positioning the editor over it
    setTimeout(() => gantt.isTaskExists(id) && editors().startEdit(id, COLUMN));
  });

  // Every path that would open the lightbox (double-click on a row or bar,
  // Enter via keyboard navigation) opens the inline field instead.
  gantt.attachEvent("onBeforeLightbox", (id: string | number) => {
    mode = "name";
    editors().startEdit(id, COLUMN);
    return false;
  });

  /**
   * Called once a chained row is committed (Enter or click-away). No start
   * date typed = it follows the previous task: link previous -> this (FS).
   * The start was already set to the previous task's end when the row opened.
   */
  const finishChained = (id: string | number, typedStart: boolean) => {
    const prevId = chainPrev.get(id);
    chainPrev.delete(id);
    if (typedStart || prevId === undefined) return;
    if (!gantt.isTaskExists(id) || !gantt.isTaskExists(prevId)) return;
    if (isAncestor(gantt, prevId, id)) return; // Tab made the previous task this row's parent
    const exists = gantt.getTask(id).$target?.some((l: any) => gantt.getLink(l).source == prevId);
    if (!exists)
      gantt.addLink({ id: newId(), source: prevId, target: id, type: gantt.config.links.finish_to_start });
  };

  // ---- the editor type -------------------------------------------------------
  const inputOf = (node: HTMLElement) => node.querySelector("input") as HTMLInputElement;

  /** Line the field up with the row's tree indentation instead of covering it. */
  const alignToTree = (node: HTMLElement, id: string | number) => {
    const wrap = node.querySelector(".quick-entry") as HTMLElement | null;
    const content = gantt.getTaskRowNode(id)?.querySelector(".gantt_tree_content") as HTMLElement | null;
    if (!wrap || !content) return;
    const offset = content.getBoundingClientRect().left - node.getBoundingClientRect().left;
    wrap.style.paddingLeft = `${Math.max(4, offset - 7)}px`;
  };

  const validate = (p: ParsedEntry, id: string | number): string | null => {
    if (p.error) return p.error;
    if (p.end && !p.start) {
      const start = gantt.getTask(id).start_date as Date;
      if (p.end < startOfDay(start)) return "End date is before the task's start date";
    }
    return null;
  };

  const apply = (id: string | number, p: ParsedEntry) => {
    const task = gantt.getTask(id);
    if (p.name) task.text = p.name;
    if (!validate(p, id)) {
      if (p.start) task.start_date = p.start;
      if (p.duration) task.duration = p.duration;
      else if (p.end) task.duration = daysBetween(task.start_date as Date, p.end) + 1;
      task.end_date = gantt.calculateEndDate({ start_date: task.start_date as Date, duration: task.duration as number });
    }
    gantt.updateTask(id);
  };

  (gantt.config.editor_types as any)[EDITOR] = {
    show(_id: any, _column: any, _config: any, placeholder: HTMLElement) {
      placeholder.innerHTML =
        mode === "owner"
          ? "<div role='cell' class='quick-entry owner'>" +
            "<input type='text' placeholder='Owner...' autocomplete='off' spellcheck='false' " +
            "title='Who owns this task? Enter saves; leave empty to clear.'>" +
            "</div>"
          : "<div role='cell' class='quick-entry'>" +
            "<input type='text' placeholder='Task name...' autocomplete='off' spellcheck='false' " +
            "title='Add dates with [start, end] or [start, days], e.g. [11/20, 5]'>" +
            "</div>";
      const input = inputOf(placeholder);
      input.addEventListener("input", () => input.classList.remove("invalid"));
      alignToTree(placeholder, _id);
    },
    hide() {},
    set_value(task: any, _id: any, _column: any, node: HTMLElement) {
      inputOf(node).value =
        mode === "owner" ? (task.owner ?? "") : task.text === DEFAULT_TASK_NAME ? "" : (task.text ?? "");
    },
    get_value(_id: any, _column: any, node: HTMLElement) {
      return inputOf(node).value;
    },
    is_changed(task: any, _id: any, _column: any, node: HTMLElement) {
      const v = inputOf(node).value.trim();
      if (mode === "owner") return v !== (task.owner ?? "");
      return v !== "" && v !== task.text;
    },
    is_valid() {
      return true; // partial input is still applied on blur; Enter is gated in the keymap
    },
    save(id: string | number, _column: any, node: HTMLElement) {
      if (mode === "owner") {
        const task = gantt.getTask(id);
        task.owner = inputOf(node).value.trim() || null;
        gantt.updateTask(id);
        return;
      }
      fresh.delete(id);
      apply(id, parseEntry(inputOf(node).value));
    },
    focus(node: HTMLElement) {
      const input = inputOf(node);
      input.focus();
      if (input.value) input.select();
      else input.setSelectionRange(0, 0);
    },
  };

  const textColumn = gantt.config.columns.find((c: any) => c.name === COLUMN) as any;
  textColumn.editor = { type: EDITOR, map_to: "auto" };

  /**
   * The single way an open field gets committed (Enter, clicking empty space,
   * clicking another task, focus leaving). Returns the committed task id.
   */
  const commit = (ed: any): string | number | null => {
    if (!ed.isVisible()) return null;
    const { id, placeholder } = ed.getState();
    if (mode === "owner") {
      ed.save();
      return id;
    }
    const typedStart = !!parseEntry(inputOf(placeholder).value).start;
    fresh.delete(id); // committed (an empty field keeps the defaults)
    ed.save();
    finishChained(id, typedStart);
    return id;
  };

  // ---- mouse/keyboard mapping (replaces the default open-on-single-click) ----
  editors().setMapping({
    init(ed: any) {
      gantt.attachEvent("onEmptyClick", () => {
        commit(ed);
        return true;
      });
      gantt.attachEvent("onTaskClick", (id: string | number) => {
        if (ed.isVisible() && ed.getState().id != id) commit(ed);
        return true;
      });
    },
    onShow(ed: any, node: HTMLElement) {
      const input = inputOf(node);
      node.onkeydown = (e: KeyboardEvent) => {
        if (mode === "owner") {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(ed);
          } else if (e.key === "Escape") {
            e.preventDefault();
            ed.hide();
          } else if (e.key === "Tab") {
            e.preventDefault(); // indenting from the owner field would be surprising
          }
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          const id = ed.getState().id;
          const err = validate(parseEntry(input.value), id);
          if (err) {
            input.classList.add("invalid");
            input.title = err;
            return;
          }
          const chain = fresh.has(id); // only new tasks chain; editing an existing one doesn't
          commit(ed);
          if (chain && gantt.isTaskExists(id)) {
            // Next row right below, same parent, field open: type a whole list
            // without the mouse. Escape on it removes it (it's fresh).
            nextChainFrom = id;
            gantt.createTask({}, gantt.getParent(id) as any, gantt.getTaskIndex(id) + 1);
          }
        } else if (e.key === "Tab") {
          e.preventDefault();
          const id = ed.getState().id;
          const typed = input.value;
          const caret = input.selectionStart ?? typed.length;
          // The move re-renders the tasklist, which briefly takes focus from the
          // field; don't treat that as "clicked away".
          movingRow = true;
          const moved = e.shiftKey ? hierarchy.outdent(id) : hierarchy.indent(id);
          if (!moved) movingRow = false;
          if (!moved) return;
          requestAnimationFrame(() => {
            movingRow = false;
            if (ed.isVisible() && ed.getState().placeholder === node) {
              ed.updatePosition?.();
              alignToTree(node, id);
              input.focus();
              return;
            }
            // The move re-rendered the tasklist (e.g. the parent became a summary
            // with new dates) and dropped the field: reopen it with the typed text.
            editors().startEdit(id, COLUMN);
            setTimeout(() => {
              const st = editors().getState() as any;
              if (st.id != id || !st.placeholder) return;
              const again = inputOf(st.placeholder);
              again.value = typed;
              again.focus();
              again.setSelectionRange(caret, caret);
            });
          });
        } else if (e.key === "Escape") {
          e.preventDefault();
          const id = ed.getState().id;
          ed.hide();
          if (fresh.has(id)) {
            fresh.delete(id);
            chainPrev.delete(id);
            gantt.deleteTask(id);
          }
        }
      };
      // focus leaving for anywhere else (toolbar, another app) commits too
      input.addEventListener("blur", () => {
        if (movingRow) return; // focus lost to a Tab re-render, not to a click elsewhere
        setTimeout(() => {
          if (document.activeElement === input) return; // focus came back
          if (ed.isVisible() && ed.getState().placeholder === node) commit(ed);
        });
      });
    },
    onHide() {
      mode = "name";
    },
    destroy() {},
  } as any);

  const openFresh = (parent: string | number, index?: number) => {
    const ed = editors();
    if (ed.isVisible()) commit(ed);
    mode = "name";
    gantt.createTask({}, parent as any, index);
  };

  return {
    addBelow(id) {
      if (!gantt.isTaskExists(id)) return;
      openFresh(gantt.getParent(id), gantt.getTaskIndex(id) + 1);
    },
    addAtEnd() {
      openFresh(gantt.config.root_id as string | number);
    },
    closeField(id) {
      const ed = editors();
      if (ed.isVisible() && (ed.getState() as any).id == id) {
        fresh.delete(id);
        chainPrev.delete(id);
        ed.hide();
      }
    },
    editOwner(id) {
      if (!gantt.isTaskExists(id)) return;
      const ed = editors();
      if (ed.isVisible()) commit(ed);
      mode = "owner";
      ed.startEdit(id, COLUMN);
    },
  };
}
