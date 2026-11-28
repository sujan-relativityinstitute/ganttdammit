import type { GanttStatic } from "dhtmlx-gantt";
import type { HierarchyApi } from "./hierarchy";
import type { QuickEntryApi } from "./quickEntry";
import { confirmDialog } from "../confirm";

export const ACTIONS_COLUMN = "actions";

const svg = (body: string) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" ` +
  `stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICONS = {
  dots: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">` +
    `<circle cx="3" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="13" cy="8" r="1.5"/></svg>`,
  add: svg(`<path d="M8 3v10M3 8h10"/>`),
  delete: svg(`<path d="M4 4l8 8M12 4l-8 8"/>`),
  outdent: svg(`<path d="M3 3v10M13 8H6M9 5 6 8l3 3"/>`),
  indent: svg(`<path d="M13 3v10M3 8h7M7 5l3 3-3 3"/>`),
  owner: svg(`<circle cx="8" cy="5.5" r="2.5"/><path d="M3 14c0-3 2.2-4.6 5-4.6s5 1.6 5 4.6"/>`),
};

// Left to right as shown in the menu; "+" sits on the far right, next to the ⋯ it replaces.
const BUTTONS: [action: keyof typeof ICONS, title: string][] = [
  ["delete", "Delete task"],
  ["owner", "Set owner"],
  ["outdent", "Outdent (Shift+Tab)"],
  ["indent", "Indent (Tab)"],
  ["add", "New task below"],
];

const ROW_HTML =
  `<div class="gd-actions">` +
  `<span class="gd-dots" title="Task actions">${ICONS.dots}</span>` +
  `<div class="gd-menu" role="toolbar" aria-label="Task actions">` +
  BUTTONS.map(([a, t]) => `<button type="button" data-action="${a}" title="${t}" aria-label="${t}">${ICONS[a]}</button>`).join("") +
  `</div></div>`;

const HEADER_HTML = `<button type="button" class="gd-head-add" data-action="add-root" title="New task" aria-label="New task">${ICONS.add}</button>`;

/**
 * The tasklist's last column: "⋯" on each row; hovering it slides out a
 * small toolbar (delete, owner, outdent, indent, new task below). The column header
 * keeps a "+" for a new top-level task at the end.
 *
 * Returns the column config; call before gantt.init().
 */
export function rowActionsColumn(gantt: GanttStatic, hierarchy: HierarchyApi, entry: QuickEntryApi) {
  /** Plain tasks go immediately; a task with subtasks asks first (no undo in the MIT edition). */
  const deleteTask = async (id: string | number) => {
    if (!gantt.isTaskExists(id)) return;
    const kids = countDescendants(gantt, id);
    if (kids > 0) {
      const name = String(gantt.getTask(id).text ?? "this task");
      const ok = await confirmDialog(`Delete "${name}" and its ${kids} subtask${kids === 1 ? "" : "s"}?`);
      if (!ok || !gantt.isTaskExists(id)) return;
    }
    entry.closeField(id);
    gantt.deleteTask(id);
  };

  gantt.attachEvent("onTaskClick", (id: string | number, e: MouseEvent) => {
    const btn = (e.target as HTMLElement | null)?.closest?.("[data-action]") as HTMLElement | null;
    if (!btn) return true;
    switch (btn.dataset.action) {
      case "add": entry.addBelow(id); break;
      case "outdent": hierarchy.outdent(id); break;
      case "indent": hierarchy.indent(id); break;
      case "owner": entry.editOwner(id); break;
      case "delete": void deleteTask(id); break;
    }
    return false; // don't also select / start a drag on the row
  });
  // Double-clicking a menu button shouldn't open the name field.
  gantt.attachEvent("onTaskDblClick", (_id: string | number, e: MouseEvent) =>
    !(e.target as HTMLElement | null)?.closest?.(".gd-actions"),
  );

  // (The column name dhtmlx passes is empty when the click lands on the icon,
  // so identify the button itself.)
  gantt.attachEvent("onGridHeaderClick", (_name: string, e: MouseEvent) => {
    if ((e.target as Element | null)?.closest?.("[data-action='add-root']")) {
      entry.addAtEnd();
      return false;
    }
    return true;
  });

  return {
    name: ACTIONS_COLUMN,
    label: HEADER_HTML,
    width: 36,
    align: "center",
    template: () => ROW_HTML,
  };
}

function countDescendants(gantt: GanttStatic, id: string | number): number {
  let n = 0;
  gantt.eachTask(() => n++, id);
  return n;
}
