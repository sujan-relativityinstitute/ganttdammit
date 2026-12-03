# GanttDammit

Gantt chart app in the browser: **React/TypeScript**, with **no Gantt library**. The tasklist, timeline, scheduling rules and interactions are all our own code. Projects are saved in the browser.

> **Browser-first (since 2026-11-27).** Development and testing happen in the browser. The Tauri desktop shell (`src-tauri/`, SQLite storage) is kept in the repo but is dormant: it isn't developed or tested.

**Goal: a first-draft Gantt in the fewest clicks and keystrokes possible**, fine-tuned afterwards. v1 is single-user and local-first. The schema and data layer are built so multi-user can be added later without a rewrite (see [Roadmap](#roadmap)).

## Vocabulary

- **Tasklist**: the left-hand grid of task names.
- **Timeline**: the right-hand area with the task bars.

## Quick entry

- **Draw a task on the timeline:** in the empty space below the last task, drag from a start day to an end day (either way). A dashed bar previews it with its dates; on release the task is added at the bottom with exactly that span (in working days), unlinked, and its name field is open to type; Enter just saves it.
- **Drag the view:** grab any empty spot among the task rows on the timeline (not a bar, link or group bracket) and drag to move the view in any direction; the tasklist scrolls with it.
- **Typing a new task:** Enter saves it and keeps it selected; Enter again (or I) adds the next one below it, chained after it. Enter on a task you selected yourself edits its name.
- **Preferences:** General (date format, 11/29/2026 by default, and undo levels, 30 by default), Schedule (working days, holidays and regions; saved with the project, so they travel in its exported file), Editing (new task length, 5 working days by default; progress steps; the insert key) and View. In a day-first date format, typed dates like 3/12 are read day-first too.
- **I** (or **Insert**): a new task after the selected one, chained in like the ⋮ menu's +; with nothing selected, at the end. The letter can be changed (or turned off) under Preferences → Editing → Insert task hotkey; Insert always works.
- **+** in the tasklist header adds a top-level task at the end. In an empty project it starts today; otherwise it's tacked onto the end, starting where the last task finishes and gated by it (unless you type a start date). A just-added task shows no name on the timeline until you've typed one. So does hovering the empty space below the last task and clicking **+ Add task**, or pressing **Enter** with nothing selected. Hovering just left of the last task's dot shows a **+** that adds a task right below it, at the same level. No dialog: a blank field opens with the cursor ready.
- The **+** in a row's ⋮ menu inserts a task **chained in**: it starts where that task ends, is gated by it, and gates the next task in the nest (A → B becomes A → new → B). Enter keeps inserting; Escape on the blank row puts the chain back as it was. Deleting a task from a chain bridges the gap (A → N → B, delete N: A → B).
- Each row ends in **⋮**. Hovering it shows a small toolbar, left to right: **×** (delete), **owner** (person icon), **outdent**, **indent**, and **+** (a new task chained in: below a plain task, gated by it and gating what it gated; on a group, it goes in as the group's last task, chained after the one that was last, which hands its dependency on to it). × deletes a plain task immediately. A task with subtasks asks first, because it removes everything under it. Owner opens the same inline field with an "Owner..." placeholder. Enter saves it, an empty value clears it, and the owner's name appears in a small rounded tag after the task name (Preferences → View → Owner's name in tasklist turns these off).
- Type a name. Optionally put `[start, end]` or `[start, days]` anywhere in it:
  - `Design review [11/20, 11/24]` covers Nov 20 to 24, inclusive (its working days are the duration)
  - `Build [20 Nov; 7]` starts Nov 20 and runs 7 working days
  - `QA [12/1 - 2w]` starts Dec 1 and runs two calendar weeks (10 working days)
  - `Pilot [1/25, 4m]` starts Jan 25 and runs 4 calendar months (the working days up to May 24)
  - The length can be working days (`4`, `4d`, `4 days`), calendar weeks (`4w`, `4 weeks`) or calendar months (`4m`, `4mo`, `4 months`)
  - `Ship [, 3]` keeps the start date and makes it 3 days
- Separators: `,` `;` or `-` (also `–` `—`). Dates: `11/20/26`, `11/20`, `2026-11-20`, `20 Nov`, `Nov 20, 2026`, `today`, `tomorrow`… Numeric dates are month/day. With no year, a new task's date is the next time that date comes round (typed in December, `[9/12, 10]` means next September); an end date goes with its start (`[12/28, 1/5]` ends in January). Editing an existing task's dates, a yearless date takes the year nearest the date it replaces.
- **Enter** saves. Enter on an empty field keeps the defaults: "Task name", starting today, 5 days.
- Enter on a **newly added** task also opens the next blank row right below it, in the same parent, so you can type a whole list without the mouse. **Escape** on the blank row removes it and ends the list. Editing an existing task never opens a new row.
- A chained row with **no start date typed** (just a name, an empty Enter, `[; 3]`, or `[, 12/31]`) follows the previous task: it starts the day after that task ends and gets a finish-to-start dependency. Typing a start date (`[12/24, 1]`) places it yourself, with no link.
- An unreadable bracket turns the field red, and Enter is blocked until it's fixed. Hover over the field to see why.
- **Escape** on a just-added task removes it. On an existing task, Escape cancels the edit.
- **Double-click** a task (row or bar) to edit it the same way. Unnamed tasks open blank.
- **Super-tasks and subtasks.** **Tab** makes the selected task a subtask of the task above it, and **Shift+Tab** moves it out one level. Both also work while you're typing a name, so you can build an outline from the keyboard. The row ⋮ menu and dragging rows in the tasklist do the same.
- **Colour by group:** every group, nested ones included, gets its own colour (never the same as the group it sits in), and the tasks and milestones directly in it follow it. Colours follow position, so moved or pasted tasks recolour to fit where they land; pasted copies go back to Auto. The dot before a task's name is also its progress ring: the task's pale bar tint, with its outer half filling clockwise in full colour as work gets done (a group shows its rollup), and solid at 100%. Hover the dot and the colours slide out over the name (or click the dot to open them at once); one click picks a colour, or Auto (the slashed circle) to follow the group again. Colouring a group recolours its whole nest; tasks you coloured by hand keep their colour. Tasks outside any group are blue, and milestones slate.
- **Progress:** a bar shows the done part in full colour and the rest as a soft tint. Hover a bar and drag the small outlined triangle under it (it fills while you hold it) to set progress in steps (10% by default; 5, 10, 20 or 25% under Preferences → Editing), or type a percentage in the **Progress** column. A group's progress is its subtasks' progress, weighted by their working days, and shows along its bracket.
- **Done checkbox:** hovering a task's name on the timeline shows a checkbox to its left. Ticking it sets the task to 100% and remembers its progress; unticking restores it. Ticking a group sets every task inside it to 100% and takes a snapshot of how each one was, including whether it was already ticked; unticking the group puts each one back exactly as it was. Nested groups keep their own snapshots, and a task changed by hand after a group tick keeps its new value. Ticked boxes stay visible.
- Hover notes on buttons and controls appear after 0.4s.
- **Header:** Day view shows the month, day numbers and weekday initials. Week view adds the initials when you zoom in far enough. Days off are drawn narrower (45% width) to save space and show no date, just their weekday letter and shading (with two or more regions, no column narrows: each row shades its own region's days off instead); a day you make a working day in Preferences gets full width and its date. Today has a highlighted chip in the header and a shaded column down the chart.
- **Regions:** for teams with different days off, e.g. a US office and a factory in China. Preferences → Schedule → **+ Add region**: each region has a name and its own working days, and each holiday applies to all regions or to the ones you tick (Golden Week for China only; Chinese New Year for China and Taiwan). Once there are two regions, every group shows a small region tag after its name: pick a region there and the group's tasks count their working days in it (a 5-day task in China steps over Golden Week while US work runs straight through). Groups inside follow it unless set themselves; the dashed tag shows a region that's just followed. Links between regions land on the next working day of the task they lead to. On the timeline, each row is shaded on its own region's days off, at every zoom (Month shows holidays only), and no day column narrows; the header note names the holiday and its region. Holiday names show on the timeline too: in a group row, over each holiday of its region that falls in the group's dates, the name in light grey between round-cornered brackets at its first and last day (on the innermost such group, so it isn't repeated); group brackets sit a little lower to make room. A name cut short (…) flashes its full name in a bubble when you point at it, fading out after a moment; the group's bracket underneath still grabs, and pressing clears the bubble at once. Preferences → View → "Holiday names on the timeline" turns them off (on by default), and exports follow it. Once any group is set to a region other than the default, group names on the timeline carry their region, "Assembly (TW)", and PNG / PDF exports show it too, after each group name in the names column and as a group name on the timeline; a plan that never uses another region shows none of this. Removing a region removes its holidays, and its groups go back to the default region (the first one).
- **Milestones** are tasks with zero duration, drawn as a ◆ at the end of their day (its right corner just inside the line that ends the day): an open, thick-outlined ◆ until it's ticked done, then filled in, here and at the row's dot. Type `Launch [0]` (in a typed list it lands on the previous task's last day, linked), `[12/15, 0]` to pin a date, or `[, 0]` to turn a task into one. The ◆ button in the row ⋮ menu, or `0` in the Duration column, does the same, and any other length turns it back into a task. Drag a diamond to move it; tasks after a milestone start the next working day. A bare length in brackets (`[3]`, `[2w]`) keeps the start.
- A task with subtasks becomes a summary. On the timeline it's drawn as a grey downward bracket with tapered legs, not a bar, spanning its subtasks automatically. It can still be dragged (moving all its subtasks) and linked. When its last subtask leaves, it goes back to a normal task with its own dates. No dependency link is kept between a task and its own parent.
- **Groups take no dependencies.** A group's bracket is a visual grouping only: it has no link circles, and links can't start or end on it; link the tasks inside instead. When indenting a task makes the task above it a group, that task's links move to the indented one (a gate A → Build becomes A → the new subtask). Old projects with links on groups have them removed when they load.
- **Dependencies are enforced.** A dependent task can never start before its gating task ends (or the equivalent for start-to-start, finish-to-finish and start-to-finish links, including lag). Linking, moving, resizing or re-dating a task pushes everything downstream later, cascading through the chain. Each task remembers where you last put it. When a constraint loosens (you move a gating task earlier, shorten it, remove a link, or delete the task holding it back), the tasks it had pushed follow it back, cascading downstream, as far as their other gating tasks allow and never earlier than where you put them. Dragging a dependent task too early snaps it back. Links that would form a loop, or connect a task to its own parent or subtask, are refused.
- Finish-to-start dependencies are drawn as a ┐: out of the end of a bar, then down onto the next bar, just inside its left edge, with an open arrowhead. When several land on the same bar, each gets its own lane, 10px apart and ordered so no lines cross: the nearest source lands furthest left.
- **On the timeline:** drag a bar to move it (an open hand on hover, closing while you hold it), across time and, by dragging most of a row up or down, to another place in its own group (never out of it: that's a deliberate tasklist move); its tasklist row follows live, the view scrolls when you drag near an edge, and one ⌘Z undoes both. A group's bracket moves the same way among its sibling groups. Drag a bar's left or right edge to change its dates. While you hold or drag a bar's edge, the link circles and progress triangle are switched off. If the edge butts up against a holiday, a dotted box over the holiday's days (and any weekend right after it) shows its name; dragging the left edge into one, the task's name, which otherwise moves with the edge, steps aside until you're past it. Pressing a bar's edge flashes the date it stands for straight away, and the ↔ cursor fades to 30% while you hold it so the date shows through. Dragging moves in whole days at every zoom level. When the bar rests on a new date for a quarter second, that date flashes once in the bar for 1.5s (mm/dd; dark over the pale unfinished part, white over the done part): the start date when moving or dragging the left edge, the end date when dragging the right edge. Hover a bar to show a small circle at each end, and drag from a circle onto another bar to link them. End → start is finish-to-start, and the other combinations give the other three link types. While you drag a new link, a dashed ⌐ line follows the cursor, the bar it would land on gets the selected outline, and the bars' hand cursor, progress triangle and checkbox stay out of the way; on release it becomes a solid arrow. Links are routed to read clearly, and an arrow always lands at or near the start of the task it gates: a link drops onto its task when the way down is clear, otherwise comes in from the side, down a column in the gap before it (kept a little back from the task's start, so it doesn't crowd the arrows dropping there); when neither is clear, it drops near the start anyway, sliding under the bars in its way (shown dashed where it passes behind one) and missing task names where it can. Two links never share a column, and arrows landing on one bar sit side by side, almost touching, from above or from the side. Where a line has to pass behind a task's name, it breaks cleanly around the letters. Hover a bar or its name, or select a task, and its links light up over everything in the full colour of the gating task's bar (hovering also fades the other links). Hover a link's arrowhead (from above or from the side) and it turns into a red ✕: click it to remove the dependency (⌘Z brings it back). The task it gated snaps back to its latest remaining gate; with none left, it stays where it is (as when its gating task is deleted). The red line marks today, and weekends are shaded in the Day scale.
- **Selecting several:** Shift-click a row to select the range from the last one you clicked, ⌘-click (Ctrl on PC) to add or remove one, or Shift+↑/↓. **Tab / Shift+Tab** then move them all a level together. **Delete** or **Backspace** removes them (with everything inside any selected group, and their links) in one step, and ⌘Z brings it all back exactly. **⌘C** copies them (a super-task brings everything inside it); **⌘V** pastes right after the selected task, at its level, or at the end if nothing is selected. Links between copied tasks come along; links to anything outside are dropped. The copy can be pasted into another project too.
- **In the tasklist:** **↑ / ↓** move the selection from row to row, **Enter** edits the selected task's name, and **Escape** clears the selection. **⌘↓ / ⌘↑** (Ctrl on PC) jump to the end / start of the current nest (at the top level, the very bottom / top); pressed again, to the end / start of the next nest. **⌘⇧↓ / ⌘⇧↑** do the same while selecting, growing nest by nest. Drag a row to reorder it, or press **⌥⌘↑ / ⌥⌘↓** to move it one place among its siblings (a super-task takes its subtasks along; it stops at the top or bottom of its group). ▸/▾ collapses or expands a summary.
- **Undo / Redo:** ⌘Z and ⇧⌘Z (Ctrl+Z and Ctrl+Y elsewhere), or the ↶ ↷ toolbar buttons. History holds the last **30** changes for the open project, and it starts fresh when you switch projects or reload. Adding a task and typing its name count as one step, so a typed list undoes one row at a time. Expanding or collapsing a summary isn't an undo step. While you're typing in a field, ⌘Z undoes your typing as usual.
- **Columns:** the ▥ button in the tasklist header adds **Start**, **Duration**, **End** and **Owner** columns (none by default; your choice is remembered in this browser). Double-click a cell to edit it: Start moves the task, Duration takes `5`, `2w` or `3m`, End takes a date. A super-task's Duration and End follow its subtasks, so they're shown in grey and can't be edited. Date cells also have a **calendar** button (on hover, and while editing): it opens a month view; click its title to jump to a month, then a year. Drag the right edge of any column heading, including Tasks, to resize it. Widths are remembered in this browser.
- By default the tasklist shows task names only. Dates and durations are on the timeline, where each bar's name sits just to its left in small grey type.
- The Day/Week/Month buttons pick the timeline scale. The slider under them sets the zoom within that scale. The zoom is remembered in this browser, so a refresh comes back to the same view. On a trackpad, **pinch** on the timeline to zoom smoothly around the pointer. Pinching past the end of a scale carries on into the next one (Day ↔ Week ↔ Month). Ctrl+scroll wheel does the same with a mouse.

Parser rules and examples are in `src/entry/parseEntry.ts`, with tests in `parseEntry.test.ts` (`npm test`).

## Working days

Durations and dependency lags count **working days**, Monday to Friday by default. A task of 5 days starting on a Tuesday ends the next Monday, and its bar runs straight across the weekend. Tasks start on working days: a start typed, picked or dragged onto a day off moves to the next working day. A task that follows one ending on Friday starts on Monday. Weeks (`2w`) and months (`3m`) are calendar spans, counted in the working days they contain.

**⚙ Preferences**, in the toolbar's right corner (Day / Week / Month sit just left of it), has categories down the left (they switch on hover). **Schedule** sets which days are working days; **Holidays** holds any number of named date ranges (e.g. "Chinese NY", first day – last day) that are days off too; **View** has switches for the timeline's gridlines and for drawing bars lighter over days off. All remembered in this browser. Where a bar crosses a day off, that stretch is drawn slightly faded. Changing them re-checks every dependency. Days off are shaded on the timeline. Rules live in `src/model/calendar.ts`.

## Light and dark

Preferences → View → **Appearance**: System (the default, which follows your computer, live), Light or Dark. Your choice is remembered in this browser. Both palettes are the colour tokens at the top of `src/App.css`.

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

**Export… → PNG image / PDF** draws the chart for a slide or a page: the project's name and today's date at the top, task names (with their progress rings) in a column on the left, and the whole project span fitted across about 1600px (the PNG is drawn at 2×, 3200px wide; the PDF is one page sized to the chart). Headings switch between days, weeks and months to fit. It shows the rows as they are (collapsed groups stay collapsed), with the same bars, brackets, diamonds, link routing and day-off shading as the timeline, in the current theme (light or dark), and follows your view: the tasklist columns you have on (Start, Duration, End, Progress, Owner) come along, each as wide as its widest value; owners' names sit beside task names when "Owner's name in tasklist" is on; and with gridlines off there are no day or row lines or day-off shading on the timeline. Every bar, bracket and diamond carries its name on the timeline too, left of it as on screen, or just after it when the chart's left edge leaves no room (starting clear of any link turning down from that bar). The GanttDammit logo and wordmark sit in the top right corner. Files are named after the project.

Projects are stored in the browser's local storage for `localhost:1420`. Clearing site data for it deletes them, so use **Export… → Project file** to keep a `.gantt.json` backup. **Import…** loads one back as a new project.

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
    calendar.ts              working days: durations/lags count them; Mon–Fri by default (Preferences)
    schedule.ts              dependency enforcement (FS/SS/FF/SF + lag), loop detection
    persist.ts               model <-> storage rows; writes a Draft's diff to the store
    history.ts               undo/redo (30 steps): each step remembers the rows one action touched
  chart/                     our own Gantt UI (React)
    Chart.tsx                tasklist + timeline: rows, bars, ┐ links, ⋮ menu, inline entry, drags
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
