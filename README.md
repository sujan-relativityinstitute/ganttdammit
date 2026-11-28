# GanttDammit

Cross-platform Gantt chart app: **Tauri 2** (desktop shell) + **React/TypeScript** + **dhtmlx-gantt** (MIT Community Edition) + local **SQLite**.

**Goal: a first-draft Gantt in the fewest clicks and keystrokes possible**, fine-tuned afterwards. v1 is single-user and local-first. The schema and data layer are built so multi-user can be added later without a rewrite (see [Roadmap](#roadmap)).

## Vocabulary

- **Tasklist**: the left-hand grid of task names.
- **Timeline**: the right-hand area with the task bars.

## Quick entry

- **+** in the tasklist header adds a task, and **+** on a row adds a subtask. No dialog: a blank field opens with the cursor ready.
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
- The Day/Week/Month buttons pick the timeline scale. The slider under them sets the zoom within that scale.

Parser rules and examples are in `src/entry/parseEntry.ts`, with tests in `parseEntry.test.ts` (`npm test`).

## Prerequisites

- Node.js LTS
- Rust (stable) via [rustup](https://rustup.rs)
- macOS: Xcode Command Line Tools · Windows: WebView2 + MSVC build tools · Linux: `libwebkit2gtk-4.1-dev` and friends. Details: <https://tauri.app/start/prerequisites/>

## Develop

```sh
npm install
npm run tauri dev   # desktop app, data in SQLite
npm run dev         # UI only in a browser at http://localhost:1420, data in localStorage
```

The SQLite file lives in the OS app-config dir, e.g. `~/Library/Application Support/com.ganttdammit.app/ganttdammit.db` on macOS.

## Build installers

```sh
npm run tauri build
```

Or push a tag (`git tag v0.1.0 && git push --tags`), and `.github/workflows/release.yml` builds macOS (arm64 + x64), Windows, and Linux installers into a draft GitHub Release.

## Layout

```
src/
  App.tsx                 toolbar: project picker, rename, new/delete, import/export, zoom
  gantt/GanttChart.tsx    owns the dhtmlx instance; DataProcessor → ProjectStore
  gantt/quickEntry.ts     "+" without a dialog, inline name/date field, double-click to edit
  gantt/timelineZoom.ts   Day/Week/Month scales + slider column width
  entry/parseEntry.ts     the [start, end|days] parser
  gantt/mapping.ts        gantt objects <-> DB rows
  data/ProjectStore.ts    the persistence interface the UI talks to
  data/sqliteStore.ts     desktop implementation (tauri-plugin-sql)
  data/localStorageStore.ts  browser fallback, same semantics
  data/bundle.ts, files.ts   .gantt.json export/import (re-keys ids on import)
src-tauri/
  migrations/0001_init.sql   schema: projects, tasks, task_links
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
