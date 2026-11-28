import { isTauri } from "@tauri-apps/api/core";
import type { ProjectStore } from "./ProjectStore";

export type { ProjectStore } from "./ProjectStore";
export * from "./types";

/** SQLite inside the desktop app; localStorage when running in a plain browser. */
export async function openStore(): Promise<ProjectStore> {
  if (isTauri()) {
    const { SqliteStore } = await import("./sqliteStore");
    return SqliteStore.open();
  }
  const { LocalStorageStore } = await import("./localStorageStore");
  return new LocalStorageStore();
}
