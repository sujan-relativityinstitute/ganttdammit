# GanttDammit roadmap

A running list of planned features, checked off as they ship. The guiding goal: **a first-draft Gantt at the speed of thought**, with minimal clicks, no popups, and presentation-ready output, for one person building the plan. No collaboration features. Sold as a one-time app at $5.99, about $5 net per install after store fees (Mac App Store, Microsoft Store, Play Store; see Pricing below).

`[x]` done · `[~]` in progress · `[ ]` planned

## Done
- [x] Quick entry: type a name, `[start, end|length]` anywhere in it; Enter saves and keeps it selected, Enter again (or I / Insert) adds the next row, Escape ends the list
- [x] Typed lists chain: each row follows the previous one with a dependency
- [x] Super-tasks and subtasks: Tab / Shift+Tab, drag to reorder, collapse
- [x] Dependencies (FS/SS/FF/SF + lag), enforced: dependents are pushed later; severing a link snaps a task back to its latest remaining gate, or leaves it in place with none
- [x] Drag bars to move, edges to resize, end strips to link; the date flashes as it settles
- [x] Undo / redo, 30 steps by default (settable)
- [x] Row ⋮ menu: delete, owner, outdent, indent, milestone, add below
- [x] Optional columns (Start, Duration, End, Owner): resizable, editable in place, calendar picker for dates
- [x] Day / Week / Month scales, zoom slider, trackpad pinch, remembered zoom
- [x] Light and dark themes; bundled Roboto font; logo (Sunset rounded square) and wordmark
- [x] Keyboard: ↑/↓ select, ⌘↑/⌘↓ move, Enter edit, Escape clear, Tab indent
- [x] Working-day calendar (Mon–Fri default, set in Preferences): durations and lags count working days
- [x] Milestones: zero-duration ◆, `[0]` in quick entry, row-menu toggle, links drop onto the point
- [x] Colour by phase: each top-level group gets a hue, tasks and milestones inherit it, per-task override from the dot in the tasklist
- [x] Progress: soft tint for the remaining work and full colour for the done part, drag handle, Progress column, groups roll up from their subtasks
- [x] Header: weekday initials, days off narrower (45%), today chip and today column; Week view shows initials when zoomed in
- [x] Done checkbox beside each name on the timeline: tick = 100%, untick restores; groups tick every task inside and restore each
- [x] Quicker, on-theme hover notes (0.4s)
- [x] Preferences with categories (Schedule, Holidays, View); named holiday ranges count as days off; gridlines on/off; bars fade slightly over days off
- [x] Several arrows into one bar get separate lanes, never crossing; open (line) arrowheads
- [x] Multi-select (Shift-click, ⌘-click, Shift+↑/↓); Tab / Shift+Tab on all of them; ⌘C / ⌘V copy and paste with internal links kept; Delete / Backspace removes them (one undo step)
- [x] Draw a task on the timeline: drag below the last task; exact dates, unlinked, name field ready
- [x] New tasks at the end: today in an empty project, otherwise tacked on after the last task and gated by it
- [x] I / Insert hotkey: insert a chained task after the selection (letter settable)
- [x] Remove a dependency by clicking its arrowhead (red ✕ on hover)
- [x] Link drawing: dashed ⌐ preview, target bar outlined, bar hover controls hidden
- [x] Preferences: General (date format, undo levels), Schedule (working days, holidays), Editing (new task length, progress steps, insert hotkey), View
- [x] Date format setting (11/29/2026 by default; day-first and month-name options); typed dates follow its order
- [x] Hover colour swatches slide out of a row's dot (no popup)
- [x] Row dot doubles as a progress ring (outer half fills clockwise; solid when done)
- [x] "Owner's name in tasklist" setting (Preferences → View, on by default)
- [x] Milestones are open ◆ outlines until done, then filled
- [x] Drag empty timeline space to pan in any direction (tasklist follows)
- [x] Drag a bar up/down to reorder it within its own group, together with moving it in time
- [x] Appearance (System / Light / Dark) moved into Preferences → View
- [x] Regions: per-region working days and holidays, set on groups; calendar saved with the project
- [x] A holiday can belong to several regions (Chinese New Year: China and Taiwan)
- [x] ⋮ + on a group adds its last task, chained after the old last one and taking over its dependency
- [x] Link routing rules: arrows land at or near the gated task's start (drop, side entry kept back from the start, else under other bars, dashed there); names avoided, and a line behind a name breaks around its letters; no shared columns; fanned arrows almost touching, side entries too
- [x] Red ✕ on every arrowhead, including side entries (remove targets above the bars)
- [x] Hover a bar or its name (or select a task): its links light up over the bars in the gating bar's full colour, others fade
- [x] Day-off shading per row in its region's calendar at every zoom (Month: holidays only); with several regions no day column narrows
- [x] Each group shows its region once the plan uses regions: "Assembly (TW)" on the timeline, and in the names column and timeline of PNG / PDF exports
- [x] Holiday names in group rows, over the holiday between round-cornered brackets; a View setting (on by default); in exports too
- [x] Deleting a project: archives its project file first, fades it with a 10-second countdown under the Delete button (Undo / ⌘Z keeps it, Esc deletes now); Recently deleted in the project list restores any of the last 30
- [ ] Regions: set on individual tasks, owner → region, built-in country holiday lists
- [x] Gated tasks: dragging the start edge left does nothing

## Now
- (next batch to pick from below)

## Next: UI and UX polish
- [ ] Summary rows as shaded bands across tasklist and timeline, with spacing between top-level groups
- [x] "Add a task…" row below the last task (on hover), a + left of the last task's dot, Enter adds when nothing is selected
- [ ] Hover tooltip on bars: dates and length
- [ ] Planned Start / Planned End columns (spot drift; we already store planned dates)
- [x] Pin a milestone's date so dependencies can't push it: ⋮ Pin; open circle with a thumbtack pin; red with the overrun on hover when the work runs past it; in exports
- [ ] Sort a group by start date
- [ ] Drag column headings to reorder them
- [ ] Search (⌘F): highlight or filter matching tasks
- [ ] Command palette (⌘K)
- [ ] Fit project to screen
- [ ] Group rows show total duration
- [ ] Bulk shift a multi-selection (e.g. slide a phase two weeks)
- [ ] Owner initials chip after each bar
- [ ] Owner workload heatmap: one row per owner and one cell per day, coloured by load, to spot overbooking

## Output (the presentation half)
- [ ] **Executive roadmap view** (like Microsoft Project's Roadmap): a one-click, presentation-ready summary of the current project for upper management
  - Pick what goes on it: flag tasks, groups and milestones as "on roadmap" (e.g. a ⭐ toggle in the row menu, or a column); everything else stays hidden
  - Rows = the chosen groups (phases / workstreams), with owner; bars = flagged items, labelled inside the bar, colour = status or phase
  - **Key dates** strip across the top for flagged milestones (pins with labels), plus per-row milestone pins
  - Status markers on items (done ✓, at risk !, in progress –), derived from progress and dates
  - Stays linked to the plan: dates and progress update live; no separate copy to maintain
  - Clean timeline (weeks / months), today line, zoom; exports with the other outputs (PNG / PDF / slide)
- [x] Export PNG / PDF, presentation-proportioned, in the current theme (light or dark); follows the tasklist columns, owner names and gridlines settings; logo and wordmark top right
- [ ] Export SVG (vector); a vector PDF with selectable text
- [ ] Print / fit to pages
- [ ] Self-contained interactive HTML export
- [ ] Calendar (.ics) export of milestones

## Interchange
- [x] Paste-to-timeline: indented / bulleted / numbered lists and Markdown headings, and spreadsheet rows (by header or guessed, MS Project formats), become nested tasks; undated ones chain; one undo step
- [ ] MS Project XML (MSPDI) export, then import
- [ ] CSV / Excel export

## Planning depth
- [x] Critical path highlight: toolbar toggle; red outline on critical bars and diamonds, red links; slack on hover; in exports
- [x] Baselines: Set / Set again / Clear (Baseline ▾), grey ghost bars, variance on hover and in a Variance column; saved with the project; in exports
- [ ] Slipping-task highlight (past end and not done)
- [ ] Task notes

## The app (before launch)
- [ ] Revive the Tauri desktop app (Mac, Windows; Android / iOS later)
- [ ] Real `.gantt` files: open and save anywhere, safe (atomic) saving, autosave and backups
- [ ] Deleted-project archive as real files: each deletion writes a `.gantt.json` to an Archive folder in the app's data folder (the browser version keeps them in its own storage, lost if site data is cleared)
- [ ] Shared-drive use, one person at a time (Dropbox / OneDrive / Google Drive / network shares). Synced drives have no real file locking, so GanttDammit **detects** conflicts rather than assuming it can prevent them:
  - **Lock file** next to the project (`Plan.gantt.lock`: who, which computer, since when, last heartbeat). Whoever opens it first edits; everyone else opens it **read-only**, with a bar saying "Being edited by Sam since 9:40". The editor's app refreshes the heartbeat every minute or so and removes the lock on close.
  - **Stale lock** (heartbeat older than about 10 minutes, e.g. after a crash or a laptop closed mid-edit): offer **Take over editing**, with a confirmation that names who had it and when they were last active.
  - **Conflict check before every save:** remember the file's fingerprint (hash and modified time) when it's opened or last saved. If the file on disk has changed since, don't overwrite it: save ours alongside as `Plan (Sujan's copy, 2026-12-02).gantt` and say so.
  - **Sync services' "conflicted copy" files** (Dropbox's `Plan (Sam's conflicted copy …).gantt`, OneDrive's `Plan-LAPTOP.gantt`, etc.): spot them next to the project on open and offer to open either version side by side and keep one. They are never deleted silently.
  - **Atomic saves:** write to a temporary file in the same folder, flush it to disk, then rename it over the original, so a sync that catches a save partway through can't corrupt the project. Keep the previous version as a `.bak` (plus the autosave/backups item above).
- [ ] Store builds and purchase (Mac App Store, Microsoft Store, Play Store)

### Pricing (researched Dec 2026; re-check each store's console before setting prices)
Goal: at least $5 net per install. Plan: **$5.99** in the US; set **€6.99 / £6.99** (or €7.99) by hand rather than taking the stores' converted prices.

- **Store fees, small developer (under $1M a year):** Apple 15% (Small Business Program: enrol before launch, or it's 30%); Google Play 10% on the first $1M in the US, EEA and UK from June 30, 2026 (15% in markets not yet switched); Microsoft Store 15% with its checkout, 0% with our own (a payment provider then takes about 3–5%).
- **Tax:** US prices exclude sales tax; EU / UK prices include VAT (~20%), removed before the store's fee, so the same sticker pays less there.
- **Net per sale:** $5.99 → $5.09 (Apple / Microsoft), $5.39 (Google). €6.99 → about €4.95 (Apple / Microsoft), €5.24 (Google). €7.99 → about €5.66 / €5.99. ($4.99 would net only $4.24–4.49.)
- **Windows:** own checkout nets about $5.70 instead of $5.09, at the cost of setting up a payment provider.

## Competitive notes: regions and calendars (researched Dec 2026)
Why regions work the way they do, and what to say about them. Pricing changes often: re-check before quoting it.

- **Others tie calendars to people.** Wrike (task schedules follow the assignee), GanttPRO and OmniPlan (personal resource calendars), Primavera P6 (resource calendars), and MS Project (project → task → resource calendars, layered). To make a factory's festival count, you first model the people, or invent placeholder "users". That's slow and roundabout, the opposite of a quick first draft. **GanttDammit ties a calendar to a place:** set a region on a phase, done.
- **Higher tiers and seats are expensive for the feature.** Wrike's task-level schedules are Pinnacle/Apex only (not Free, Team or Business). MS Project is $10 / $30 / $55 per user per month (desktop app from Plan 3; Plan 5 off sale from May 2026). P6 is about £244 per user per month with a 25-user minimum (Oracle UK list). **GanttDammit: $5 once.**
- **The simple tools don't do it at all.** Smartsheet: one calendar per sheet (its own community suggests splitting the project into sheets). monday.com: working days for the whole account, and holidays reportedly don't affect Gantt durations. Asana: holidays aren't excluded from working days (open request since 2018). TeamGantt: company holidays only.
- **Seeing it.** No tool we found shades each region's own days off in just its rows. "Not found" isn't proof: check a couple hands-on before claiming it in marketing.
- **Dates move only when you act.** Wrike users complain that schedule changes push their timelines with no way to lock them.
- **Hourly calendars: not doing.** A niche (MS Project and OmniPlan schedule in hours); day granularity is right for a first-draft planning tool.
- **Where we're behind (be ready for it):** regions only on groups for now; no people or workload views (by design); no time zones; no built-in country holiday lists yet; no MS Project import or export.

## Not doing
- Real-time collaboration, accounts, comments, client portals, notifications
- Board / calendar / RACI views, cost tracking, procurement
- Built-in AI generator (maybe later, never required)
- Calendars tied to people (resource calendars) and hour-level scheduling: slow to set up and niche; regions cover the real need
