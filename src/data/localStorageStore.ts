import type { ProjectStore } from "./ProjectStore";
import { makeBundle, rekeyBundle } from "./bundle";
import {
  newId,
  nowIso,
  type LinkInput,
  type LinkRow,
  type Project,
  type ProjectBundle,
  type ProjectData,
  type TaskInput,
  type TaskRow,
} from "./types";

const KEY = "ganttdammit:v1";

interface Db {
  projects: Project[];
  tasks: TaskRow[];
  links: LinkRow[];
}

/**
 * Browser-only fallback used when the UI runs outside Tauri (`npm run dev`
 * in a normal browser). Same semantics as SqliteStore, including cascades.
 */
export class LocalStorageStore implements ProjectStore {
  private db: Db;

  constructor() {
    try {
      this.db = JSON.parse(localStorage.getItem(KEY) ?? "") as Db;
    } catch {
      this.db = { projects: [], tasks: [], links: [] };
    }
  }

  private persist() {
    localStorage.setItem(KEY, JSON.stringify(this.db));
  }

  private touch(projectId: string, now: string) {
    const p = this.db.projects.find((x) => x.id === projectId);
    if (p) p.updated_at = now;
  }

  async listProjects(): Promise<Project[]> {
    return [...this.db.projects].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async createProject(name: string): Promise<Project> {
    const now = nowIso();
    const p: Project = { id: newId(), name, created_at: now, updated_at: now };
    this.db.projects.push(p);
    this.persist();
    return p;
  }

  async renameProject(id: string, name: string): Promise<void> {
    const p = this.db.projects.find((x) => x.id === id);
    if (p) {
      p.name = name;
      p.updated_at = nowIso();
      this.persist();
    }
  }

  async deleteProject(id: string): Promise<void> {
    this.db.projects = this.db.projects.filter((p) => p.id !== id);
    this.db.tasks = this.db.tasks.filter((t) => t.project_id !== id);
    this.db.links = this.db.links.filter((l) => l.project_id !== id);
    this.persist();
  }

  async loadProject(id: string): Promise<ProjectData> {
    return {
      tasks: this.db.tasks
        .filter((t) => t.project_id === id)
        .map((t) => ({ ...t, owner: t.owner ?? null })) // rows saved before owners existed
        .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)),
      links: this.db.links.filter((l) => l.project_id === id),
    };
  }

  async loadCalendar(id: string): Promise<string | null> {
    return this.db.projects.find((p) => p.id === id)?.calendar ?? null;
  }

  async saveCalendar(id: string, calendar: string): Promise<void> {
    const p = this.db.projects.find((x) => x.id === id);
    if (!p) return;
    p.calendar = calendar;
    p.updated_at = nowIso();
    this.persist();
  }

  async saveTask(t: TaskInput): Promise<void> {
    const now = nowIso();
    const i = this.db.tasks.findIndex((x) => x.id === t.id);
    if (i >= 0) this.db.tasks[i] = { ...t, created_at: this.db.tasks[i].created_at, updated_at: now };
    else this.db.tasks.push({ ...t, created_at: now, updated_at: now });
    this.touch(t.project_id, now);
    this.persist();
  }

  async deleteTask(id: string): Promise<void> {
    this.db.tasks = this.db.tasks.filter((t) => t.id !== id);
    this.db.links = this.db.links.filter(
      (l) => l.source_task_id !== id && l.target_task_id !== id,
    );
    this.persist();
  }

  async saveLink(l: LinkInput): Promise<void> {
    const now = nowIso();
    const i = this.db.links.findIndex((x) => x.id === l.id);
    if (i >= 0) this.db.links[i] = { ...l, created_at: this.db.links[i].created_at, updated_at: now };
    else this.db.links.push({ ...l, created_at: now, updated_at: now });
    this.touch(l.project_id, now);
    this.persist();
  }

  async deleteLink(id: string): Promise<void> {
    this.db.links = this.db.links.filter((l) => l.id !== id);
    this.persist();
  }

  async exportProject(id: string): Promise<ProjectBundle> {
    const project = this.db.projects.find((p) => p.id === id);
    if (!project) throw new Error(`No project ${id}`);
    const { tasks, links } = await this.loadProject(id);
    return makeBundle(project, tasks, links);
  }

  async importProject(bundle: ProjectBundle): Promise<Project> {
    const { project, tasks, links } = rekeyBundle(bundle);
    this.db.projects.push(project);
    this.db.tasks.push(...tasks);
    this.db.links.push(...links);
    this.persist();
    return project;
  }
}
