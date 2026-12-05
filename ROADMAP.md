# GanttDammit roadmap

A running list of planned features, checked off as they ship. The guiding goal: **a first-draft Gantt at the speed of thought**, with minimal clicks, no popups, and presentation-ready output, for one person building the plan. Release 1 has no collaboration, cost, resource-planning or enterprise features (those are v2 candidates, below). Sold as a one-time desktop app (Tauri) at **$19.99** per user (50% off, $9.99, for the first 500 buyers), mainly from our own website, with the Microsoft Store and maybe the Mac App Store as extra channels (see Pricing and sales below).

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
- [x] Link routing rules, top first (stable across zoom): up to three FS arrivals on a bar's top, more from the side (nearest rows, with room for the bend); on a bar too short for them, the top spots go to the furthest rows; lines pass behind bars (dashed) and break around names; a lane over rather than share a column (only links into the same task ever join); evenly spaced lanes, 8px / 7px compact (arrowheads side by side almost touch); 1.5px lines in compact rows. Checked against 136 date variants of the user's plan at four zooms, both densities
- [x] Start-to-start / finish-to-finish / start-to-finish links on the same position-only rules: a column just past both ends (before both starts, after both ends, or between the target's end and the source's start), into the right end; arrows into one end fan and nest; start-to-finish into an overlapping target goes along the row line
- [x] Red ✕ on every arrowhead, including side entries (remove targets above the bars)
- [x] Hover a bar or its name (or select a task): its links light up over the bars in the gating bar's full colour, others fade
- [x] Day-off shading per row in its region's calendar at every zoom (Month: holidays only); with several regions no day column narrows
- [x] Each group shows its region once the plan uses regions: "Assembly (TW)" on the timeline, and in the names column and timeline of PNG / PDF exports
- [x] Holiday names in group rows, over the holiday between round-cornered brackets; a View setting (on by default); in exports too
- [x] Deleting a project: archives its project file first, fades it with a 10-second countdown under the Delete button (Undo / ⌘Z keeps it, Esc deletes now); Recently deleted in the project list restores any of the last 30
- [ ] Regions: owner → region, built-in country holiday lists
- [x] Gated tasks: dragging the start edge left does nothing

## Now
- (next batch to pick from below)

## Next: UI and UX polish
- [x] "Add a task…" row below the last task (on hover), a + left of the last task's dot, Enter adds when nothing is selected
- [x] Dates on hover (Preferences → View, off by default): a bar's dates and length, a milestone's date, a group bracket's total; otherwise only the critical-path and pin notes
- [x] Pin a milestone's date so dependencies can't push it: ⋮ Pin; open circle with a thumbtack pin; red with the overrun on hover when the work runs past it; in exports
- [x] Target Start / Target End columns (named so "planned" doesn't clash with the baseline): the dates set for each task, before its links pushed it (a group: its tasks'); amber, with a note saying how far, where the links moved it; read-only; in exports
- [x] Drag column headings to reorder them (Tasks stays first; order remembered, hidden columns keep their places; exports follow)
- [x] Search (⌘F, or the magnifying glass left of Fit): find tasks by name or owner (ignoring case and accents); matches tinted, "3 of 12", Enter / Shift+Enter to step (opening collapsed groups), Only matches (with their groups; exports follow), Escape leaves the match selected
- [x] Edit a dependency: click its line for a popover with its kind (Finish → Start, Start → Start, Finish → Finish, Start → Finish), lag in working days (+ waits, − overlaps) and Remove, with the link said in plain words; a lag shows as "+2d" beside the line, in exports too
- [x] Edit several tasks at once: with several selected, the done box, colour, owner or % done on one does all of them, in one step, with a note
- [x] Copy as spreadsheet rows: ⌘C also puts an Outline level / Name / your tasklist columns table on the clipboard (text for spreadsheets, HTML for email and documents); pasted back in here it's the tasks themselves, links and all; into another project the table keeps nesting, dates, lengths and owners
- [x] Fit project to screen (the toolbar button left of Day / Week / Month): the whole span across the timeline
- [x] Row height: Comfortable / Compact (Preferences → View); compact fits about 25% more rows; exports follow it
- [x] Bulk shift a multi-selection: drag any selected bar to move them all, or Alt+←/→ (a working day) and Alt+Shift+←/→ (a week); in working days, links respected, one undo step

## Output (the presentation half)
- [x] **Overview** (Timeline | Overview in the toolbar; the executive roadmap-style view, named Overview so "Roadmap" stays free for a v2 several-projects view): the plan summarised for presenting, built automatically, always live
  - Rows from the plan's own structure: each top-level group is a row, its inner groups and tasks are the bars (anything deeper rolls up); loose top-level tasks share a row named after the project; a plan with no groups is one row, packed into as few lines as fit
  - Key-dates strip with every milestone (pinned ones marked "deadline"); milestones also in their rows; quarters and months; today line
  - Facts only: dates, the filled part for % done, ✓ at 100%, % where it fits; names only where they fit (hover shows them). No judgement of delays or slips: that's the PM's call
  - Export: Copy image / PNG / PDF as a 16:9 slide with title, "As of" date, legend and logo; follows light or dark
- [ ] v2: **Interactive Overview**, curated with ⭐
  - Step 1 (about 2–3 days): the Overview as a band across the top, with the tasklist and timeline live underneath (band height draggable; Overview-only stays for presenting). A ⭐ column in the tasklist puts items on it, shown straight away. With nothing starred it's the automatic v1 Overview; the first star makes it curated (only starred items, in their groups' rows), with one click back to automatic. Clicking a bar in the Overview selects its task below. Export uses what's shown
  - Step 2 (about 1–2 days more): several saved Overviews per project ("Exec", "Customer", "Factory"), picked in the band; ⭐ then means "in this view", so the column follows the selected view; the slide carries the view's name ("Exec · Overview"); baseline and notes (below) become per-view settings
- [ ] v2: baseline in the Overview, at the PM's choice (off by default, so it never judges on its own): e.g. each bar's baseline dates as a faint shadow, or key dates showing their original date; release 1 hides Baseline there
- [ ] v2: a short note the PM writes on an Overview item ("Supplier delay, recovering in April")
- [ ] v2: rows by region or by owner; several projects on one view (a portfolio "Roadmap"); Now / Next / Later layout
- [x] Copy image (Export menu): the PNG on the clipboard, to paste into slides, email or chat
- [x] Export PNG / PDF, presentation-proportioned, in the current theme (light or dark); follows the tasklist columns, owner names and gridlines settings; logo and wordmark top right
- [x] Vector PDF with selectable text (timeline and Overview slide): shapes stay sharp at any size; Roboto embedded, text searchable and copyable (Latin, Greek, Cyrillic, Vietnamese; other scripts and the logo as sharp pictures); same drawing code as the PNG, no library

## Interchange
- [x] Paste-to-timeline: indented / bulleted / numbered lists and Markdown headings, and spreadsheet rows (by header or guessed, MS Project formats), become nested tasks; undated ones chain; one undo step
- [x] MS Project XML (MSPDI) export and import: tasks, nesting, dates, lengths, % done, milestones, all link kinds and lags, owners, pins, placed dates, baseline, calendars as regions (not tested in Microsoft Project itself yet)
- [x] CSV / Excel export: every task as a table with your tasklist columns; the .xlsx has real dates, percentages, indented names, bold groups, Excel row grouping by level and a frozen header (no library)

## Planning depth
- [x] Critical path highlight: toolbar toggle; red outline on critical bars and diamonds, red links; slack on hover; in exports
- [x] Baselines: toolbar toggle (first click saves today's plan), shows the day it was set, ↺ reset beside it; Set again / Clear in the project menu, baseline shown as soft shadows of the bars (lit from the top right), variance in a Variance column; saved with the project; in exports

## The app (before launch)
- [ ] Revive the Tauri desktop app (Mac, Windows; Android / iOS later)
- [ ] Real `.gantt` files: open and save anywhere, safe (atomic) saving, autosave and backups
- [ ] Deleted-project archive as real files: each deletion writes a `.gantt.json` to an Archive folder in the app's data folder (the browser version keeps them in its own storage, lost if site data is cleared)
- [ ] Shared-drive use, one person at a time (Dropbox / OneDrive / Google Drive / network shares). Synced drives have no real file locking, so GanttDammit **detects** conflicts rather than assuming it can prevent them:
  - **Lock file** next to the project (`Plan.gantt.lock`: who, which computer, since when, last heartbeat). Whoever opens it first edits; everyone else opens it **read-only**, with a bar saying "Being edited by Sam since 9:40". The editor's app refreshes the heartbeat every minute or so and removes the lock on close.
  - **Stale lock** (heartbeat older than about 10 minutes, e.g. after a crash or a laptop closed mid-edit): offer **Take over editing**, with a confirmation that names who had it and when they were last active.
  - **Conflict check before every save:** remember the file's fingerprint (hash and modified time) when it's opened or last saved. If the file on disk has changed since, don't overwrite it: save ours alongside as `Plan (Sujan's copy, 2026-12-02).gantt` and say so.
  - **Sync services' "conflicted copy" files** (Dropbox's `Plan (Sam's conflicted copy …).gantt`, OneDrive's `Plan-LAPTOP.gantt`, etc.): spot them next to the project on open and offer to open either version side by side and keep one. They are never deleted silently.
  - **If we sell on the Mac App Store**, all of this has to work inside Apple's sandbox, which restricts writing files next to one the user opened (lock files, conflict copies, `.bak`): plan for security-scoped bookmarks or a single-package project format from the start.
  - **Atomic saves:** write to a temporary file in the same folder, flush it to disk, then rename it over the original, so a sync that catches a save partway through can't corrupt the project. Keep the previous version as a `.bak` (plus the autosave/backups item above).
- [ ] Store builds and purchase (Mac App Store, Microsoft Store, Play Store)
- [ ] **Licensing that works offline** (decided 2026-12-03; build with the desktop app). Direct sales get a **signed license key** (or a `.license` file): who bought it, purchase ID, date, and the major version it covers, signed with our private key. The app carries the public key and checks it locally: **no server contact on activation or at startup**, so locked-down factory and enterprise machines work (paste the key, or bring the file over on a USB stick). Not tied to a machine: one person, all their devices. Major-version upgrades are new keys, checked the same way. Trade-off accepted: a leaked key can't be revoked offline (at $19.99, a support-free app that always starts matters more); a later version could add an optional, never-blocking check when online. Store copies (Mac App Store, Microsoft Store) use the stores' own licensing, which also works offline.

### Pricing and sales (decided 2026-12-02, price updated 2026-12-03; details in PRODUCT/Pricing.md and PRODUCT/Market Research.md §6c; re-check fees before launch)
**Price: US $19.99** per user, one-time (working price set 2026-12-03; earlier $10.99, before that $5.99). No subscription, ever: a one-time price that clearly undercuts the market. **Introductory offer: 50% off ($9.99) for the first 500 buyers**, on our own website. EU/UK not set yet; suggested **€19.99 / £17.99** (VAT-inclusive). One edition at launch; paid upgrades for major versions about every 2 years.

- **Our own website is the main channel**, selling through a merchant of record such as Paddle (5% + 50¢; it handles sales tax and VAT worldwide): about **$18.49** net per sale (about $8.99 at the $9.99 intro price, where Paddle takes 10%). That's where the cross-platform license key (Mac, Windows, Chromebook), paid upgrades and the customer relationship live. Evidence from other Mac developers (Rogue Amoeba, Kapeli, a Setapp survey; dated) is that most store buyers follow you to direct sales, and the margin is better.
- **Microsoft Store: add early.** Cheap to be in, adds trust on Windows; non-game apps can keep 100% using their own payment system (confirm current terms). Tauri supports it.
- **Mac App Store: optional, for discovery only.** About **$16.99** net (15% with the Small Business Program). Drawbacks for us: no paid upgrades (v2 has to be a new listing), a store purchase can't unlock Windows or Chromebook, and the mandatory sandbox restricts creating the lock file next to a project on a shared drive (see the shared-drive item: if we want this channel, the file/lock design must work inside the sandbox from day one).
- **Chromebook:** Google Play (Android/PWA) or the web; to decide.
- **Most discovery will happen outside the stores:** search ("Gantt chart maker", "MS Project alternative", "Gantt with regional holidays"), comparison pages, Product Hunt, Reddit (project-management and hardware/manufacturing communities), short "fewest clicks" demo videos.
- **Tax:** US prices exclude sales tax; EU/UK prices include ~20% VAT, which comes off before any fee.

## Competitive notes: regions and calendars (researched Dec 2026)
Why regions work the way they do, and what to say about them. Pricing changes often: re-check before quoting it.

- **Others tie calendars to people.** Wrike (task schedules follow the assignee), GanttPRO and OmniPlan (personal resource calendars), Primavera P6 (resource calendars), and MS Project (project → task → resource calendars, layered). To make a factory's festival count, you first model the people, or invent placeholder "users". That's slow and roundabout, the opposite of a quick first draft. **GanttDammit ties a calendar to a place:** set a region on a phase, done.
- **Higher tiers and seats are expensive for the feature.** Wrike's task-level schedules are Pinnacle/Apex only (not Free, Team or Business). MS Project is $10 / $30 / $55 per user per month (desktop app from Plan 3; Plan 5 off sale from May 2026). P6 is about £244 per user per month with a 25-user minimum (Oracle UK list). **GanttDammit: $19.99 once.**
- **The simple tools don't do it at all.** Smartsheet: one calendar per sheet (its own community suggests splitting the project into sheets). monday.com: working days for the whole account, and holidays reportedly don't affect Gantt durations. Asana: holidays aren't excluded from working days (open request since 2018). TeamGantt: company holidays only.
- **Seeing it.** No tool we found shades each region's own days off in just its rows. "Not found" isn't proof: check a couple hands-on before claiming it in marketing.
- **Dates move only when you act.** Wrike users complain that schedule changes push their timelines with no way to lock them.
- **Hourly calendars: not doing.** A niche (MS Project and OmniPlan schedule in hours); day granularity is right for a first-draft planning tool.
- **Where we're behind (be ready for it):** regions only on groups for now; no people or workload views (by design); no time zones; no built-in country holiday lists yet.

## Later: v2 candidates (~2028, if v1 sells and customers ask)
Not in release 1. Revisit about two years after launch, if v1 takes off and there's demand. Release 1 avoids choices that would block these (tasks keep stable ids; edits are saved as small change sets, a good base for syncing).
- [ ] Cost tracking and budgets (per-task cost, rate, totals per group; budget vs. actual)
- [ ] Resource planning and workload: owner workload heatmap (one row per owner, one cell per day, coloured by load, to spot overbooking), and similar views
- [ ] Enterprise edition: volume / site licenses, invoices and purchase orders, silent MSI install for IT departments, perhaps sign-in through the company's identity system (SSO), a no-telemetry / no-cloud privacy statement
- [ ] Export SVG (the vector PDF's drawing, for editing in design tools)
- [ ] Regions set on individual tasks (release 1 sets them on groups)
- [ ] Print / fit to pages
- [ ] Self-contained interactive HTML export
- [ ] Groups as shaded bands across tasklist and timeline, with spacing between top-level groups
- [ ] Calendar (.ics) export of milestones
- [ ] Task notes (a note per task, shown on its row; carried in MS Project files)
- [ ] Command palette (⌘K): every action by name, and jump to a task
- [ ] Sort a group by start date
- [ ] Multiple named baselines (e.g. "Approved plan", "After the March change"), and re-baselining only selected tasks, as Microsoft Project does
- [ ] Live multi-user editing: needs a server, so ongoing costs a one-time price can't fund; likely a paid add-on, or local-network sync without our servers. Decide when v2 is real.

## Not doing
- Accounts, comments, client portals, notifications
- Board / calendar / RACI views, procurement
- Built-in AI generator that's required to use the app (an optional one maybe later)
- Calendars tied to people (resource calendars) and hour-level scheduling: slow to set up and niche; regions cover the real need
