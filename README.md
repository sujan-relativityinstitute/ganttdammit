# GanttDammit

Gantt chart app in the browser: **React/TypeScript**, with **no Gantt library**. The tasklist, timeline, scheduling rules and interactions are all our own code. Projects are saved in the browser.

> **Browser-first (since 2026-11-27).** Development and testing happen in the browser. The Tauri desktop shell (`src-tauri/`, SQLite storage) is kept in the repo but is dormant: it isn't developed or tested.

**Goal: a first-draft Gantt in the fewest clicks and keystrokes possible**, fine-tuned afterwards. v1 is single-user and local-first. The schema and data layer are built so multi-user can be added later without a rewrite (see [Roadmap](#roadmap)).

## Vocabulary

- **Tasklist**: the left-hand grid of task names.
- **Timeline**: the right-hand area with the task bars.

## Quick entry

- **+** in the tasklist header adds a top-level task at the end. No dialog: a blank field opens with the cursor ready.
- Each row ends in **⋯**. Hovering it shows a small toolbar, left to right: **×** (delete), **owner** (person icon), **outdent**, **indent**, and **+** (new task directly below, same level). × deletes a plain task immediately. A task with subtasks asks first, because it removes everything under it. Owner opens the same inline field with an "Owner..." placeholder. Enter saves it, an empty value clears it, and the owner appears as a small tag after the task name.
- Type a name. Optionally put `[start, end]` or `[start, days]` anywhere in it:
  - `Design review [11/20, 11/24]` covers Nov 20 to 24, inclusive (5 days)
  - `Build [20 Nov; 7]` starts Nov 20 and runs 7 days
  - `QA [12/1 - 2w]` starts Dec 1 and runs 14 days
  - `Pilot [1/25, 4m]` starts Jan 25 and runs 4 calendar months, through May 24
  - The length can be plain days (`4`, `4d`, `4 days`), weeks (`4w`, `4 weeks`) or months (`4m`, `4mo`, `4 months`)
  - `Ship [, 3]` keeps the start date and makes it 3 days
- Separators: `,` `;` or `-` (also `–` `—`). Dates: `11/20/26`, `11/20`, `2026-11-20`, `20 Nov`, `Nov 20, 2026`, `today`, `tomorrow`… Numeric dates are month/day. With no year, the current year is used, unless that date is more than 90 days ago, in which case it's next year.
- **Enter** saves. Enter on an empty field keeps the defaults: "Task name", starting today, 5 days.
- Enter on a **newly added** task also opens the next blank row right below it, in the same parent, so you can type a whole list without the mouse. **Escape** on the blank row removes it and ends the list. Editing an existing task never opens a new row.
- A chained row with **no start date typed** (just a name, an empty Enter, `[; 3]`, or `[, 12/31]`) follows the previous task: it starts the day after that task ends and gets a finish-to-start dependency. Typing a start date (`[12/24, 1]`) places it yourself, with no link.
- An unreadable bracket turns the field red, and Enter is blocked until it's fixed. Hover over the field to see why.
- **Escape** on a just-added task removes it. On an existing task, Escape cancels the edit.
- **Double-click** a task (row or bar) to edit it the same way. Unnamed tasks open blank.
- **Super-tasks and subtasks.** **Tab** makes the selected task a subtask of the task above it, and **Shift+Tab** moves it out one level. Both also work while you're typing a name, so you can build an outline from the keyboard. The row ⋯ menu and dragging rows in the tasklist do the same.
- A task with subtasks becomes a summary. On the timeline it's drawn as a grey downward bracket with tapered legs, not a bar, spanning its subtasks automatically. It can still be dragged (moving all its subtasks) and linked. When its last subtask leaves, it goes back to a normal task with its own dates. No dependency link is kept between a task and its own parent.
- **Dependencies are enforced.** A dependent task can never start before its gating task ends (or the equivalent for start-to-start, finish-to-finish and start-to-finish links, including lag). Linking, moving, resizing or re-dating a task pushes everything downstream later, cascading through the chain. Each task remembers where you last put it. When a constraint loosens (you move a gating task earlier, shorten it, remove a link, or delete the task holding it back), the tasks it had pushed follow it back, cascading downstream, as far as their other gating tasks allow and never earlier than where you put them. Dragging a dependent task too early snaps it back. Links that would form a loop, or connect a task to its own parent or subtask, are refused.
- Finish-to-start dependencies are drawn as a ┐: out of the end of a bar, then down onto the next bar, just inside its left edge.
- **On the timeline:** drag a bar to move it, or drag its left or right edge to change its dates. Hover a bar to show a small circle at each end, and drag from a circle onto another bar to link them. End → start is finish-to-start, and the other combinations give the other three link types. Double-click a link to delete it. The red line marks today, and weekends are shaded in the Day scale.
- **In the tasklist:** **↑ / ↓** move the selection from row to row, **Enter** edits the selected task's name, and **Escape** clears the selection. Drag a row to reorder it, or select it and press **⌘↑ / ⌘↓** (Ctrl+↑ / Ctrl+↓ on PC) to move it one place among its siblings (a super-task takes its subtasks along; it stops at the top or bottom of its group). ▸/▾ collapses or expands a summary.
- **Undo / Redo:** ⌘Z and ⇧⌘Z (Ctrl+Z and Ctrl+Y elsewhere), or the ↶ ↷ toolbar buttons. History holds the last **30** changes for the open project, and it starts fresh when you switch projects or reload. Adding a task and typing its name count as one step, so a typed list undoes one row at a time. Expanding or collapsing a summary isn't an undo step. While you're typing in a field, ⌘Z undoes your typing as usual.
- **Columns:** the ▥ button in the tasklist header adds **Start**, **Duration**, **End** and **Owner** columns (none by default; your choice is remembered in this browser). Double-click a cell to edit it: Start moves the task, Duration takes `5`, `2w` or `3m`, End takes a date. A super-task's Duration and End follow its subtasks, so they're shown in grey and can't be edited. Date cells also have a **calendar** button (on hover, and while editing): it opens a month view; click its title to jump to a month, then a year. Drag the right edge of any column heading, including Tasks, to resize it. Widths are remembered in this browser.
- By default the tasklist shows task names only. Dates and durations are on the timeline, where each bar's name sits just to its left in small grey type.
- The Day/Week/Month buttons pick the timeline scale. The slider under them sets the zoom within that scale. The zoom is remembered in this browser, so a refresh comes back to the same view. On a trackpad, **pinch** on the timeline to zoom smoothly around the pointer. Pinching past the end of a scale carries on into the next one (Day ↔ Week ↔ Month). Ctrl+scroll wheel does the same with a mouse.

Parser rules and examples are in `src/entry/parseEntry.ts`, with tests in `parseEntry.test.ts` (`npm test`).

## Light and dark

The round ☾/☀ button in the toolbar switches between light and dark. Until you click it, the app follows your system setting. After that, your choice is remembered in this browser. Both palettes are the colour tokens at the top of `src/App.css`.

## Projects

The project control at the top left is one field. It shows the current project's name, and you type in it to rename. **▾** (or ↓ in the field) lists your projects, most recently changed first, with **New project…** at the bottom. That empties the field for the new name: Enter creates it, and Escape cancels.

## Run it

Prerequisite: Node.js LTS.

```sh
npm install
npm run dev     # then open http://localhost:1420. It reloads by itself as code changes.
npm test        # unit tests: date parser + project model (tree ops, dependency rules)
```

The UI font is **Roboto**, bundled with the app (`@fontsource-variable/roboto`, imported in `src/main.tsx`), so it looks the same on every platform and works offline.

Projects are stored in the browser's local storage for `localhost:1420`. Clearing site data for it deletes them, so use **Export…** to keep a `.gantt.json` backup. **Import…** loads one back as a new project.

<details><summary>Dormant desktop build (Tauri)</summary>

Needs Rust via rustup, plus `npm run tauri dev` / `npm run tauri build`. It stores data in SQLite under the OS app-config dir, separately from the browser. It isn't kept up to date.
</details>

## Layout

```
logo.svg                     the logo (toolbar, browser tab); the wordmark under it is Roboto Mono
src/
  App.tsx                    toolbar: project picker, delete, undo/redo, import/export, zoom
  ProjectPicker.tsx          one field to rename the project, ▾ to switch or start a new one
  model/                     pure TypeScript, no UI: the rules live here and are unit-tested
    project.ts               Task/Link types, tree queries, summary spans, copy-on-write Draft + diff
    ops.ts                   every edit: create/delete/indent/outdent/move, quick entry, links, drag/resize
    schedule.ts              dependency enforcement (FS/SS/FF/SF + lag), loop detection
    persist.ts               model <-> storage rows; writes a Draft's diff to the store
    history.ts               undo/redo (30 steps): each step remembers the rows one action touched
  chart/                     our own Gantt UI (React)
    Chart.tsx                tasklist + timeline: rows, bars, ┐ links, ⋯ menu, inline entry, drags
    useProject.ts            project state; act(fn) applies an edit and saves the diff in order
    scale.ts                 Day/Week/Month scales, zoom slider maths, date range
    icons.tsx, chart.css
  entry/parseEntry.ts        the [start, end|days] parser
  data/ProjectStore.ts       the persistence interface
  data/localStorageStore.ts  browser storage (what's used now)
  data/sqliteStore.ts        desktop storage (dormant Tauri build)
  data/bundle.ts, files.ts   .gantt.json export/import (re-keys ids on import)
src-tauri/                   dormant desktop shell; migrations/ hold the SQL schema
```

Every change goes through `act(fn)` in `useProject`. The function edits a `Draft`, the resulting diff is saved, and the change is recorded as an undo step. `merge` folds it into the previous step; `history: false` keeps it out.

## Data model

- `projects`, `tasks`, `task_links` (dependencies: FS/SS/FF/SF + lag).
- Every id is a client-generated **UUID**, and every row has `created_at`/`updated_at` (ISO-8601 UTC).
- Migrations are append-only. Never edit a shipped one; add `0002_*.sql` and register it in `lib.rs`.

## Roadmap

Multi-user, when the time comes: add a `SupabaseStore` implementing `ProjectStore`, port `0001_init.sql` to Postgres (`TEXT` ids → `uuid`), and add `project_members` + RLS policies. Use `updated_at` for last-write-wins, and apply remote changes directly to the project state (not through `act`), so they aren't saved straight back.
