import { isTauri } from "@tauri-apps/api/core";
import { parseBundle } from "./bundle";
import { fromMspdi, isMspdi } from "../interchange/mspdi";

/** A GanttDammit project file, or a Microsoft Project XML file (MSPDI), told apart by content. */
function readProjectFile(text: string, fileName: string): ProjectBundle {
  return isMspdi(text) ? fromMspdi(text, fileName.replace(/\.[^.]+$/, "")) : parseBundle(text);
}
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
      filters: [{ name: "GanttDammit or Microsoft Project file", extensions: ["json", "xml"] }],
    });
    if (!path) return null;
    return readProjectFile(await readTextFile(path), String(path).split(/[\\/]/).pop() ?? "");
  }

  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement("input"), {
      type: "file",
      accept: ".json,application/json,.xml,text/xml,application/xml", // ours, or Microsoft Project XML
    });
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve(readProjectFile(await file.text(), file.name));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}

/** Save a file the app made (an exported image or PDF). Returns false if the user cancelled. */
export async function saveBlobToFile(blob: Blob, filename: string, kind: { name: string; ext: string }): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({ defaultPath: filename, filters: [{ name: kind.name, extensions: [kind.ext] }] });
    if (!path) return false;
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return true;
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
