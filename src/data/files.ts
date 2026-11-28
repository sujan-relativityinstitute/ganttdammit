import { isTauri } from "@tauri-apps/api/core";
import { parseBundle } from "./bundle";
import type { ProjectBundle } from "./types";

const EXT = "gantt.json";

/** Save a bundle to disk. Returns false if the user cancelled. */
export async function saveBundleToFile(bundle: ProjectBundle): Promise<boolean> {
  const json = JSON.stringify(bundle, null, 2);
  const suggested = `${bundle.project.name.replace(/[^\w\- ]+/g, "_") || "project"}.${EXT}`;

  if (isTauri()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({
      defaultPath: suggested,
      filters: [{ name: "GanttDammit project", extensions: ["json"] }],
    });
    if (!path) return false;
    await writeTextFile(path, json);
    return true;
  }

  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: suggested });
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

/** Ask the user for a project file. Returns null if they cancelled. */
export async function openBundleFromFile(): Promise<ProjectBundle | null> {
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "GanttDammit project", extensions: ["json"] }],
    });
    if (!path) return null;
    return parseBundle(await readTextFile(path));
  }

  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement("input"), {
      type: "file",
      accept: ".json,application/json",
    });
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve(parseBundle(await file.text()));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}
