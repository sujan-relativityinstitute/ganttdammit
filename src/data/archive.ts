/**
 * Deleted projects, archived: deleting a project first keeps its whole project file (the same
 * JSON as Export → Project file) here, so it can be restored later from the project list
 * ("Recently deleted"), not just in the few seconds the Undo note shows. A project file is
 * small (tens of KB), so the newest MAX are kept.
 *
 * Kept in this browser's storage, next to the projects. (The desktop app will keep these as
 * .gantt.json files in its data folder.)
 */
import type { ProjectBundle } from "./types";

const KEY = "gd.deleted";
const MAX = 30;

export interface Archived {
  key: string;
  name: string;
  deletedAt: string; // ISO
  bundle: ProjectBundle;
}

function read(): Archived[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((a) => a && a.key && a.bundle) : [];
  } catch {
    return [];
  }
}

function write(list: Archived[]): boolean {
  // If storage is full, let the oldest go until it fits (never the newest).
  for (let keep = list.length; keep >= 0; keep--) {
    if (keep === 0 && list.length) break; // never drop them all to make room
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, keep)));
      return true;
    } catch {
      /* too big: try with fewer */
    }
  }
  return false; // nothing changed: the archive is as it was
}

/** Archive a project about to be deleted; returns its archive key, or null if it couldn't be kept (don't delete then). */
export function archiveProject(bundle: ProjectBundle): string | null {
  const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const ok = write([{ key, name: bundle.project.name, deletedAt: new Date().toISOString(), bundle }, ...read()].slice(0, MAX));
  return ok && read().some((a) => a.key === key) ? key : null;
}

/** Archived projects, newest first (without their contents). */
export function listArchived(): Omit<Archived, "bundle">[] {
  return read().map(({ key, name, deletedAt }) => ({ key, name, deletedAt }));
}

/** Take a project back out of the archive (to restore it); null if it's gone. */
export function takeArchived(key: string): ProjectBundle | null {
  const list = read();
  const hit = list.find((a) => a.key === key);
  if (!hit) return null;
  write(list.filter((a) => a.key !== key));
  return hit.bundle;
}

/** Drop archived copies of projects that still exist (a deletion that was never finished). */
export function pruneArchived(liveIds: Set<string>) {
  const list = read();
  const keep = list.filter((a) => !liveIds.has(a.bundle.project.id));
  if (keep.length !== list.length) write(keep);
}
