# GanttDammit

Gantt chart app in the browser: **React/TypeScript** + **dhtmlx-gantt** (MIT Community Edition). Projects are saved in the browser.

> **Browser-first (since 2026-11-27).** Development and testing happen in the browser. The Tauri desktop shell (`src-tauri/`, SQLite storage) is kept in the repo but is dormant: it isn't developed or tested.

**Goal: a first-draft Gantt in the fewest clicks and keystrokes possible**, fine-tuned afterwards. v1 is single-user and local-first. The schema and data layer are built so multi-user can be added later without a rewrite (see [Roadmap](#roadmap)).

## Vocabulary

- **Tasklist**: the left-hand grid of task names.
- **Timeline**: the right-hand area with the task bars.

## Quick entry

- **+** in the tasklist header adds a top-level task at the end. No dialog: a blank field opens with the cursor ready.
- Each row ends in **⋯**. Hovering it shows a small toolbar, left to right: **×** (delete), **owner** (person icon), **outdent**, **indent**, and **+** (new task directly below, same level). × deletes a plain task immediately. A task with subtasks asks first, since there's no undo. Owner opens the same inline field with an "Owner..." placeholder. Enter saves it, an empty value clears it, and the owner appears as a small tag after the task name.
- Type a name. Optionally put `[start, end]` or `[start, days]` anywhere in it:
  - `Design review [11/20, 11/24]` covers Nov 20 to 24, inclusive (5 days)
  - `Build [20 Nov; 7]` starts Nov 20 and runs 7 days
  - `QA [12/1 - 2w]` starts Dec 1 and runs 14 days
  - `Ship [, 3]` keeps the start date and makes it 3 days
- Separators: `,` `;` or `-` (also `–` `—`). Dates: `11/20/26`, `11/20`, `2026-11-20`, `20 Nov`, `Nov 20, 2026`, `today`, `tomorrow`… Numeric dates are month/day. With no year, the current year is used, unless that date is more than 90 days ago, in which case it's next year.
- **Enter** saves. Enter on an empty field keeps the defaults: "Task name", starting today, 5 days.
- Enter on a **newly added** task also opens the next blank row right below it, in the same parent, so you can type a whole list without the mouse. **Escape** on the blank row removes it and ends the list. Editing an existing task never opens a new row.
- A chained row with **no start date typed** (just a name, an empty Enter, `[; 3]`, or `[, 12/31]`) follows the previous task: it starts the day after that task ends and gets a finish-to-start dependency. Typing a start date (`[12/24, 1]`) places it yourself, with no link.
- An unreadable bracket turns the field red, and Enter is blocked until it's fixed. Hover over the field to see why.
- **Escape** on a just-added task removes it. On an existing task, Escape cancels the edit.
- **Double-click** a task (row or bar) to edit it the same way. Unnamed tasks open blank.
- **Super-tasks and subtasks.** **Tab** makes the selected task a subtask of the task above it, and **Shift+Tab** moves it out one level. Both also work while you're typing a name, so you can build an outline from the keyboard. The row menu, the **⇤ Outdent / Indent ⇥** toolbar buttons, and dragging rows in the tasklist do the same.
- A task with subtasks becomes a summary: its bar (green) spans its subtasks automatically. When its last subtask leaves, it goes back to a normal task with its own dates. No dependency link is kept between a task and its own parent.
- Finish-to-start dependencies are drawn as a ┐: out of the end of a bar, then down onto the next bar, just inside its left edge.
- The tasklist shows task names only. Dates and durations are on the timeline.
- The Day/Week/Month buttons pick the timeline scale. The slider under them sets the zoom within that scale.

Parser rules and examples are in `src/entry/parseEntry.ts`, with tests in `parseEntry.test.ts` (`npm test`).

## Run it

Prerequisite: Node.js LTS.

```sh
npm install
npm run dev     # then open http://localhost:1420. It reloads by itself as code changes.
npm test        # parser unit tests
```

Projects are stored in the browser's local storage for `localhost:1420`. Clearing site data for it deletes them, so use **Export…** to keep a `.gantt.json` backup. **Import…** loads one back as a new project.

<details><summary>Dormant desktop build (Tauri)</summary>

Needs Rust via rustup, plus `npm run tauri dev` / `npm run tauri build`. It stores data in SQLite under the OS app-config dir, separately from the browser. It isn't kept up to date.
</details>

## Layout

```
src/
  App.tsx                 toolbar: project picker, rename, new/delete, import/export, zoom
  gantt/GanttChart.tsx    owns the dhtmlx instance; DataProcessor → ProjectStore
  gantt/quickEntry.ts     "+" without a dialog, inline name/date field, double-click to edit
  gantt/hierarchy.ts      indent/outdent (Tab/Shift+Tab), summary tasks
  gantt/rowActions.ts     the ⋯ row menu (add below, outdent, indent, owner)
  gantt/elbowLinks.ts     ┐-shaped finish-to-start links (SVG overlay)
  gantt/timelineZoom.ts   Day/Week/Month scales + slider column width
  entry/parseEntry.ts     the [start, end|days] parser
  gantt/mapping.ts        gantt objects <-> DB rows
  data/ProjectStore.ts    the persistence interface the UI talks to
  data/sqliteStore.ts     desktop implementation (tauri-plugin-sql)
  data/localStorageStore.ts  browser fallback, same semantics
  data/bundle.ts, files.ts   .gantt.json export/import (re-keys ids on import)
src-tauri/
  migrations/0001_init.sql   schema: projects, tasks, task_links
  migrations/0002_task_owner.sql  tasks.owner
  src/lib.rs                 plugin + migration registration
  capabilities/default.json  what the webview may call (sql, dialog, fs read/write)
```

## Data model

- `projects`, `tasks`, `task_links` (dependencies: FS/SS/FF/SF + lag).
- Every id is a client-generated **UUID**, and every row has `created_at`/`updated_at` (ISO-8601 UTC).
- Migrations are append-only. Never edit a shipped one; add `0002_*.sql` and register it in `lib.rs`.

## Edition limits (dhtmlx-gantt Community/MIT)

Included: dependencies (all 4 types + lag), drag/resize, tree/summary tasks, milestones, zoom, PDF/PNG export.
**Not included (PRO only):** auto-scheduling, critical path, undo/redo, today marker, working-time calendars, resources, baselines. These APIs are silent no-ops in this build. To get them, either buy PRO or implement them yourself (critical path over `task_links` is a reasonable DIY project).

## Roadmap

Multi-user, when the time comes: add a `SupabaseStore` implementing `ProjectStore`, port `0001_init.sql` to Postgres (`TEXT` ids → `uuid`), and add `project_members` + RLS policies. Use `updated_at` for last-write-wins, and wrap remote changes in `gantt.silent(...)` so they aren't echoed back.
