import {
  newId,
  nowIso,
  type LinkRow,
  type Project,
  type ProjectBundle,
  type TaskRow,
} from "./types";

export function makeBundle(
  project: Project,
  tasks: TaskRow[],
  links: LinkRow[],
): ProjectBundle {
  return {
    format: "ganttdammit",
    version: 1,
    exported_at: nowIso(),
    project,
    tasks,
    links,
  };
}

export function parseBundle(json: string): ProjectBundle {
  const b = JSON.parse(json) as Partial<ProjectBundle>;
  if (b.format !== "ganttdammit" || b.version !== 1 || !b.project) {
    throw new Error("Not a GanttDammit v1 project file.");
  }
  return {
    ...(b as ProjectBundle),
    tasks: b.tasks ?? [],
    links: b.links ?? [],
  };
}

/**
 * Re-key every row with fresh UUIDs (keeping parent/link references intact)
 * so an imported project never collides with one already in the store.
 */
export function rekeyBundle(bundle: ProjectBundle): {
  project: Project;
  tasks: TaskRow[];
  links: LinkRow[];
} {
  const now = nowIso();
  const projectId = newId();
  const taskIds = new Map<string, string>();
  for (const t of bundle.tasks) taskIds.set(t.id, newId());

  const tasks = bundle.tasks.map((t) => ({
    ...t,
    id: taskIds.get(t.id)!,
    project_id: projectId,
    parent_id: t.parent_id ? (taskIds.get(t.parent_id) ?? null) : null,
    created_at: now,
    updated_at: now,
  }));

  const links = bundle.links
    .filter((l) => taskIds.has(l.source_task_id) && taskIds.has(l.target_task_id))
    .map((l) => ({
      ...l,
      id: newId(),
      project_id: projectId,
      source_task_id: taskIds.get(l.source_task_id)!,
      target_task_id: taskIds.get(l.target_task_id)!,
      created_at: now,
      updated_at: now,
    }));

  return {
    project: { id: projectId, name: bundle.project.name, calendar: bundle.project.calendar ?? null, created_at: now, updated_at: now },
    tasks,
    links,
  };
}
