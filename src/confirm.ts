import { isTauri } from "@tauri-apps/api/core";

/** window.confirm isn't reliable inside Tauri's webviews; use the native dialog there. */
export async function confirmDialog(message: string, title = "GanttDammit"): Promise<boolean> {
  if (isTauri()) {
    const { ask } = await import("@tauri-apps/plugin-dialog");
    return ask(message, { title, kind: "warning" });
  }
  return window.confirm(message);
}
