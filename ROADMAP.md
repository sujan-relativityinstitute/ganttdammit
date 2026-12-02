# GanttDammit roadmap

A running list of planned features, checked off as they ship. The guiding goal: **a first-draft Gantt at the speed of thought**, with minimal clicks, no popups, and presentation-ready output, for one person building the plan. No collaboration features. Sold as a $5 one-time app (Mac App Store, Microsoft Store, Play Store).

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
- [x] Owner pills setting (Preferences → View, on by default)
- [x] Milestones are open ◆ outlines until done, then filled
- [x] Drag empty timeline space to pan in any direction (tasklist follows)
- [x] Drag a bar up/down to reorder it within its own group, together with moving it in time
- [x] Gated tasks: dragging the start edge left does nothing

## Now
- (next batch to pick from below)

## Next: UI and UX polish
- [ ] Summary rows as shaded bands across tasklist and timeline, with spacing between top-level groups
- [x] "Add a task…" row below the last task (on hover), a + left of the last task's dot, Enter adds when nothing is selected
- [ ] Hover tooltip on bars: dates and length
- [ ] Planned Start / Planned End columns (spot drift; we already store planned dates)
- [ ] Pin a milestone's date so dependencies can't push it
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
- [ ] Export PNG / SVG / PDF, presentation-proportioned, light and dark
- [ ] Print / fit to pages
- [ ] Self-contained interactive HTML export
- [ ] Calendar (.ics) export of milestones

## Interchange
- [ ] Paste-to-timeline: indented bullet lists and spreadsheet rows become tasks
- [ ] MS Project XML (MSPDI) export, then import
- [ ] CSV / Excel export

## Planning depth
- [ ] Critical path highlight
- [ ] Baselines: planned vs. actual ghost bars
- [ ] Slipping-task highlight (past end and not done)
- [ ] Task notes

## The app (before launch)
- [ ] Revive the Tauri desktop app (Mac, Windows; Android / iOS later)
- [ ] Real `.gantt` files: open and save anywhere, safe (atomic) saving, autosave and backups
- [ ] Shared-drive use, one person at a time: lock file ("opened by …"), conflict check before saving
- [ ] Store builds and purchase (Mac App Store, Microsoft Store, Play Store)

## Not doing
- Real-time collaboration, accounts, comments, client portals, notifications
- Board / calendar / RACI views, cost tracking, procurement
- Built-in AI generator (maybe later, never required)
