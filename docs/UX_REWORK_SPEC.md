# Stack desktop: UX, UI and IA rework spec

Status: proposal, not started. Scope: `src/` (SolidJS renderer). `website/` is out of scope.
Reference studied: `9kdr/DosChairs` @ `890061b` (`apps/desktop`, `docs/adr/0002`, `docs/adr/0003`,
`.agents/skills/taste/vendor/references/app-screens.md`).

---

## 0. Verdict in one paragraph

Stack feels overwhelming because **its navigation has no fixed home**. The left sidebar changes
meaning on every screen (catalog kinds in Browse, tracked imports in Project, repo tabs in Repo, a
scroll-spy in Settings). Global navigation is split across five places (brand link, the
Project | Browse switch, the gear, the avatar menu, the collapsed rail). Inside each screen, actions
show up two or three times (project ops in the sidebar ⋯ *and* the summary *and* the detail;
Pull latest on Home *and* Settings *and* the titlebar). Each screen also stacks four or five
unrelated jobs on one scroll. DosChairs feels calm because of the opposite decisions. It has one
fixed header, one ground, surfaces that differ by one tone step, one card per job, one primary
action, and rarely used things moved to their own page behind a Back button. The fix below is
structural, not cosmetic. It removes the context sidebar, gives each screen one job laid out as
**list + on-demand inspector**, and gives each action exactly one home.

---

## 1. What DosChairs gets right (with the files that show it)

| # | Pattern | Where it lives in `/tmp/doschairs-ref` | Take for Stack |
|---|---|---|---|
| 1 | **Stepped neutrals, not lines.** Dark: `--background #0A0A0A`, `--sidebar #0F0F0F`, `--card #1B1B1B`, `--surface-raised #242424`, and `--border: transparent`. A pane boundary is one tone step. Hairlines (`--line` 7%) appear only *inside* a card between rows. | `apps/desktop/src/styles/app.css` (`.dark` block), ADR `docs/adr/0003-decoration-and-motion.md` §Palette | One boundary = tone step **or** hairline, never both. |
| 2 | **Three type sizes, three radii.** `--text-body 15`, `--text-meta 13`, `--text-title 15`; `--radius-card 24`, `--radius-control 16`, `--radius-pill`. Nothing else. | `app.css` `@theme` block | Collapse Stack's 6 text sizes and 6 radii to 3 + 3. |
| 3 | **Colour on data, not chrome.** Primary is neutral (near-white on dark). Hues only on success/warning/info states. | `app.css` `:root` / `.dark`; ADR 0003 | Kill the blue worktree pill and tinted chrome. |
| 4 | **The header says where you are and nothing else.** Home button, editor logo, project name, one tabular meta line (`cutSummary`: "1 track · 3 clips · 0:42"), then History + service status. | `apps/desktop/src/ProjectShell.tsx` (header `h-12`, ~l.350) | One 48px header, same content model on every screen. |
| 5 | **App routing is tiny.** Two screens (`home`, `project`) in a 52-line `App.tsx`. Rare pages (Effect Maker, Settings, History) are lazy full pages with one Back button. | `apps/desktop/src/App.tsx`, `ProjectShell.tsx` (`type Page = "board" \| "maker" \| "history"`, `lazy()`) | Rare flows (adopt, permissions, remote hosts) leave the main canvas. |
| 6 | **Navigation lives in one place.** A floating dock: Projects, Pieces, a divider, Settings. A comment says outright that Settings has no title because "the dock names the destination". | `apps/desktop/src/home/HomeDock.tsx`, `settings/SettingsScreen.tsx` header comment | No duplicate page titles, no duplicate nav. |
| 7 | **One card per job.** The project bento is 12 columns: Plan (7) and Tasks/Shelf (5). Each card has `rounded-card bg-card p-4`, its own `text-title` heading, and its own scroll. | `ProjectShell.tsx` grid `@min-[1000px]:grid-cols-12`, `orchestrator/Shelf.tsx` l.240-260 | Each pane owns a title, one toolbar row, one scroll. |
| 8 | **List rows have fixed slots.** A 32px media slot, the name in body ink with truncation, and a right tag in a fixed `w-16 text-right text-meta` column. Hover is a neutral fill (`hover:bg-white/[0.05] rounded-xl`). Row actions appear on hover/focus only (`opacity-0 group-hover:opacity-100`). | `orchestrator/Shelf.tsx` l.343-430, l.540-550 | One `ListRow` primitive for every list. |
| 9 | **Detail on demand, in place.** Provider rows expand inline into their form. The list never disappears. A card header strip (`border-b px-5 py-3`) holds one meta line and one action; rows follow with `divide-y`. | `settings/sections/KeysSection.tsx` l.86-130 | Inspector opens beside the list; the list keeps its place. |
| 10 | **Settings = underline tabs on one rule + Recheck at right.** Three sections, defined as pure data. No page title. | `settings/SettingsScreen.tsx`, `settings/sections.ts` | Settings becomes 4 tabs, not a 7-section scroll-spy. |
| 11 | **Honest loading and empty states.** "Flat bars at the real size while the store loads. No shimmer." Empty = dashed frame, one title, one sentence, one action. | `SettingsScreen.tsx` `LoadingBlocks`, `home/HomeScreen.tsx` l.468 | One `EmptyState`, one skeleton style. |
| 12 | **Decisions are written down, including what was removed.** "The stand-in chat is gone … Do not put that scaffolding back." | `docs/adr/0003-decoration-and-motion.md` | Land this rework with an ADR that names what was cut. |
| 13 | **Measured rules for app screens.** Nav items are other screens, never anchors (scroll-spy marked down). One left edge. One gutter value. No zebra rows. Settings rows are label + control, split by one rule. A row action sits in a fixed trailing column or appears on hover. | `.agents/skills/taste/vendor/references/app-screens.md` §3.2, §4.2, §7.3, §7.8, §8.2 | Used as acceptance criteria in §9. |

What **not** to copy. DosChairs is dark-first with 24px card radii and 15px body text, tuned for a
media tool with few objects. Stack is a dev tool with dense lists (100+ catalog entries, 30+ imports).
Keep the *system* (tone steps, 3 sizes, one card per job). Scale the numbers down: 12px panel radius,
13px body text.

---

## 2. Harsh diagnosis of the current app

### 2.1 Shell (`App.tsx`, `TitleBar.tsx`, `TopBar.tsx`, `Sidebar.tsx`, `styles/stack-alabaster/shell.css`)

- **Navigation has no fixed home.** Expanded, the sidebar holds *no* route navigation. It is a
  per-view secondary list (`Sidebar.tsx` `<Switch>`: kinds / tracked imports / repo tabs / settings
  anchors). Collapsed, it turns into the *global* rail (Home, Project, Browse, Repo, Settings).
  Collapsing the sidebar changes what it is. People cannot build a mental model of a control that
  changes job with its width.
- **Global nav is split across five places.** The brand link goes Home. The
  `ViewSwitch` shows Project | Browse only inside a project. The gear goes to Settings. The avatar menu
  holds Home, Manage stack repo, Settings, Command palette and Theme, and the collapsed rail holds Home through Settings.
  Repo is reachable only from the avatar menu or the rail.
- **The titlebar right cluster is a junk drawer, and it changes per view.** It can hold busy text,
  "node missing", the worktree pill (tinted blue, the only coloured chrome), the project pill,
  `RepoChrome` (branch, Pull N, PR), the gear and the avatar. That is up to eight controls. The repo's
  git state sits in the window toolbar, far from the Changes tab it belongs to.
- **The project name is printed four times on Project.** It appears as the titlebar breadcrumb, the
  project pill, the h1 and the `doc-lead` full path.
- **The sidebar footer** (`Updates` in a `Well variant="footer"`) puts the app updater on every
  screen. It is app-level noise in the busiest column.
- **Global alerts stack** at the top of `<main>` (`bootError`, `actionError`, `configNotice`,
  `cliNote`). They push the page down and use four different visual weights.
- **Surfaces double up.** The titlebar has a hairline bottom on `--surface-lowest`, the sidebar a
  hairline right on `--background`, and the sheet is `--surface`. Every boundary is a tone change *and*
  a line. Inside the sheet, Stack then nests a dozen container types: `Well` (well/tray/footer),
  `sunken`, `sa-alert`, `facts`/`fact`, `chip`, `stat`, `proj-summary`, `firstrun`,
  `home__repo-card`, `perm-panel`, `repo-curate-sheet`, `t3tray`, `doc-preview`.
- **The CSS has accreted.** `app.css` is 3,217 lines on top of 3,167 lines of kit CSS, with about 70
  component prefixes. Override layers were appended over time ("v3: calm preview", "Settings polish",
  "TopBar additions", "Home: long names…"). Some comments contradict the code: `Browse.tsx`'s header
  says "list + detail", while `app.css` l.1540 says "there is no side-by-side detail at any width".
  Cross-screen class leaks exist too: `RepoManage` uses `home__empty`, `Settings` uses
  `proj-summary__head-row`.
- **The identity is undecided.** `README.md` calls it "warm-neutral … alabaster". `tokens.css` calls
  it "Search Minimalism … cool-paper". There are three token vocabularies at once: Material
  `--on-*`, `--stack-alabaster-*`, and radius tiers.
- **The default button is `raised`** (`ui.tsx` l.152). Every button without a variant is a framed
  box. `obsidian` is used for 2-3 "primary" buttons per screen (Home shows up to three).

### 2.2 Home (`views/Home.tsx`)

- The h1 is a greeting: "Welcome back, {name}". That is a template tell; the page name should be a
  noun (taste §4.3). The `@login · Role` line repeats the avatar menu and Settings › Account.
- "Refresh auth" floats in the header. That is a maintenance action on a landing page, and it also
  exists in Settings.
- **Remote rows are dead clicks.** They look like project rows but link to Settings.
- The Stack repository card repeats Pull latest (also in Settings and `RepoChrome`) and offers
  "Manage stack repo" or "Browse catalog" as a second obsidian button.
- Home is full-bleed with no sidebar. Opening a project makes the sidebar appear, so the chrome jumps
  between screens.
- **The screen's one job (open a project) competes with four others.**

### 2.3 Project (`views/Project.tsx`, 1,373 lines). The worst screen.

- **The imports list is the sidebar.** Every tracked import is a `NavItem` route in a 220px column,
  with a kind icon, the full id and a state word as `meta`. With 30 imports you get a tall column of
  truncated ids where state words compete with names. Nothing is grouped. "Summary" is just one more
  nav item at the top. This is the "tracked imports on the side is a hassle" complaint.
- **The healthy state hides the list.** When nothing needs attention, the main area says
  "Everything is up to date" and shows *no imports at all*. You must scan the sidebar.
- **Project-wide actions live in three places.** The sidebar header ⋯ (`projectOverflow`: Update
  all, Restore files, Sync all worktrees, Adopt), the summary buttons (Update all, Restore N missing),
  and the empty state (Adopt, Browse, Create stack.toml).
- **Six unrelated jobs share one scroll:** summary stats, the attention list, worktrees, T3 threads,
  adopt candidates ("found in project: …" as grey text) and the adopt picker panel and op log at the
  bottom. The `proj-summary` class is reused as the frame for the workspace section, so sections look
  identical while meaning different things.
- **Two Refresh buttons call the same function** (`refreshT3Workspace`), one in the Worktrees head and
  one in the T3 head.
- **The detail page says the state three times.** It shows a header chip, a crumb ("N files changed
  upstream") and a missing-files alert. The alert repeats the Restore button's label. The facts grid
  repeats "View in catalog", which is also in the ⋯ menu. Restore and Update can both be obsidian at
  the same time.
- The stat chips become filters only while something needs attention. The same control changes
  behaviour with the data.

### 2.4 Browse (`views/Browse.tsx` 1,755 lines, `EntryRow.tsx`, `EntryPreview.tsx`)

- **Up to five rows stack above the first entry:** search + refresh, the refresh error row, the
  filter row (Filter menu + Sort), the batch slot, the folder breadcrumb row with "Import all", and a
  "Showing saved catalog" alert.
- **Every row carries buttons** (Import, plus an Open button the row click already does). That makes
  a column of repeated controls (taste §7.8: a trailing action column only when most rows need it).
- **Opening an entry hides the list** (`.browse[data-open] .browse__list { display: none }`). You
  lose your place and scroll position on every inspect.
- **The preview pane has three separate action areas.** The header cluster holds Import / Open in
  project / Push to remote, the import plan replaces the facts, and a T3 tray (picker, Options
  disclosure, fields) is pinned to the footer. The facts are a grid of boxed cells.
- **The import plan has two homes.** It sits inside the detail when that entry is open and in a
  dialog otherwise. The same action looks different depending on where you started.
- **Marketplaces and Presets are fake "kinds"** in the sidebar. Marketplaces also exist in Repo with
  a different row and different actions. It is the same data shown twice.

### 2.5 Stack repo (`views/RepoManage.tsx`, 1,390 lines)

- **The catalog is one flat, ungrouped list.** It has no kind sections, no per-kind counts and no
  kind filter, while Browse has all three. Rows are 1-3 lines tall (name/dot/kind/status, summary, up
  to 4 tag chips), so the list's rhythm breaks on every row. This is the "can't see divisions"
  complaint.
- **The entry detail replaces the list** (`data-canvas`). Every edit means "‹ Catalog" and then
  re-finding your place.
- **Autosave says nothing about where the edit went.** The properties column saves to the working
  tree, but nothing in the detail links to Changes. The only clue is a count in the sidebar.
- **Git state is split.** Branch, Pull and PR live in the titlebar (`RepoChrome`); files, composer and
  diff live in the Changes tab.
- Permissions is a full tab for four read-only facts you check once.
- A "Read-only access" banner repeats on every tab.
- The Marketplaces tab is a separate implementation of the Browse marketplace view, with its own
  toolbar, its own segmented filter, and an inline curate form pushed in at the top of the list.

### 2.6 Settings (`views/Settings.tsx`)

- **One long page with 7 sections and a scroll-spy sidebar.** Nav items act as anchors, which taste
  §3.2 marks down. An h1 "Settings" repeats the titlebar crumb "Settings".
- **Four row patterns:** `settings__row`, `shortcuts-row`, `settings__subgroup`/`subhead`, and
  `RemoteHosts`' own inline forms.
- **Duplicate actions:** Refresh auth (also on Home), Pull latest (also on Home and in the titlebar),
  Theme (also in the avatar menu), and "Manage access", which deep-links into Repo.

---

## 3. The new system

### 3.1 Principles (each one is a check in review)

1. **Navigation has one home and never changes meaning.** The header holds the destinations. No
   context sidebar.
2. **One screen, one job.** If a screen needs a second job, it gets a tab inside the screen's pane,
   not another section further down the scroll.
3. **List + inspector.** Every object list (imports, catalog entries, repo entries, changed files)
   opens its object in a right-hand inspector. The list keeps its place, scroll and selection.
4. **Every action has exactly one home.** Group-wide actions live on the group header they affect.
   Object actions live in the inspector header. Everything is also in the command palette.
5. **At most one primary (filled) button visible per screen.** Everything else is secondary or ghost.
6. **One boundary, one treatment:** a tone step *or* a hairline, never both. No framed container
   inside a framed container.
7. **One toolbar row per pane.** A selection, a breadcrumb or a refresh error replaces content in that
   row; it never adds a row.
8. **Colour only on state:** status dots/words, diffs, the focus ring. Chrome stays neutral.

### 3.2 Surface and division tokens

Add a semantic layer on top of the existing tokens (in `tokens.css` / `tokens-dark.css`), then move
every view to it. Old names alias the new ones until the purge slice (§8, PR 9).

| Token | Light | Dark | Use |
|---|---|---|---|
| `--ground` | `#f6f6f7` | `#0b0b0c` | Window ground: header and the page behind panes. One colour, no line between header and page. |
| `--panel` | `#ffffff` | `#151517` | A pane (list, inspector, settings card). Radius `--radius-panel`. Light: plus `0 0 0 1px --line` because white-on-near-white needs an edge. Dark: no edge, the tone step is the edge. |
| `--raised` | `#ffffff` + `--elevation-3` | `#1d1d20` + `--elevation-3` | Menus, popovers, dialogs, toasts. The only surfaces with shadow. |
| `--line` | `rgb(0 0 0 / 7%)` | `rgb(255 255 255 / 7%)` | Hairline *inside* a panel: between rows, under a pane header, above a section. |
| `--active` | `rgb(0 0 0 / 5%)` | `rgb(255 255 255 / 6%)` | Selected row, active tab pill, hover (hover uses ~60% of it). Neutral, never tinted. |
| `--ink` / `--ink-2` / `--ink-3` | `#111113` / `#5c5c66` / `#8e8e98` | `#f4f4f6` / `#a1a1aa` / `#6b6b73` | Primary text, secondary text, tertiary (meta, counts, placeholders). |

Shape and type, three each:

| Token | Value | Use |
|---|---|---|
| `--radius-control` | 8px | Buttons, inputs, row hover/selected fill, tabs |
| `--radius-panel` | 12px | Panes, dialogs |
| `--radius-pill` | 9999px | Status pill, count badge |
| `--text-meta` | 12px / 16px | Counts, kind, path, section headers (sentence case, `--ink-3`, weight 500) |
| `--text-body` | 13px / 20px | Everything else |
| `--text-title` | 15px / 22px, 600 | Pane title, inspector title. Nothing on a working screen is bigger. Onboarding and empty-state headings may use 20px. |

Spacing: a 4px base with **one gutter, 12px**. It applies between panes, between the header and
panes, and from panes to the window edge. Pane padding is 16px. Row height is 40px for one line and
56px for two lines. Section headers sit 24px below the previous section.

### 3.3 Window frame

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●   ◆  my-app · main ▾      Project   Browse   Repo          ◌ Importing…  ⚙  ◉  │ 48px  --ground
│                                                                                      │ 12px gutter (no rule)
│  ┌────────────────────────────────────────────────┐  ┌─────────────────────────────┐ │
│  │ PANE HEADER  title · meta          [⌕] [▾] [⋯] │  │ INSPECTOR HEADER     [Act]⋯ │ │ --panel
│  │────────────────────────────────────────────────│  │─────────────────────────────│ │ --line
│  │ Section label  12                    [Action]  │  │ key        value            │ │
│  │  ▫ row                                  state  │  │ key        value            │ │
│  │  ▫ row                                  state  │  │                             │ │
│  │                                                │  │ Tabs  Overview · Files      │ │
│  │ Section label  30                              │  │─────────────────────────────│ │
│  │  ▫ row                                         │  │ …                           │ │
│  └────────────────────────────────────────────────┘  └─────────────────────────────┘ │
│                                                                                      │ 12px
└──────────────────────────────────────────────────────────────────────────────────────┘
```

Layout rules:

- **Panes per screen:** one (list) or two (list + inspector). The inspector is `clamp(380px, 38%, 520px)`.
  Below 1000px window width, the inspector becomes a full-width pane with a "‹ Back" in its header.
  The list stays mounted underneath, so its scroll and selection survive.
- **Pane header:** 48px. Title (`--text-title`), then one meta string in `--ink-3`, then right-aligned
  controls. These include the search field (240px, `/` focuses it), at most two filter menus, and a ⋯.
  A `--line` sits under it. Panes with sub-tabs put underline tabs *in* the header row, left of the
  controls, on the same `--line`.
- **Scrolling:** each pane scrolls on its own. The header and the pane headers never scroll. Section
  headers are `position: sticky` inside the list.
- **Notices:** at most one at a time, shown as a 36px strip at the top of the affected pane (never
  above the panes). Blocking failures (`bootError`, stack invalid) use the full-pane error state.
  Everything else goes to a toast with "Details".

### 3.4 The header (replaces `TitleBar` center/right, `TopBar`, the whole `Sidebar`)

```
● ● ●  ◆  my-app · main ▾      Project 3   Browse   Repo           ◌ Importing pdf-tags…   ⚙   ◉•
       │  └ scope switcher       └ destinations (text tabs)          └ status slot (only when busy/broken)
       └ brand → Home                                                       gear → Settings  avatar menu
```

| Slot | Content | Rules |
|---|---|---|
| Brand | Mark only (wordmark at ≥1200px). Click goes Home. `nightly` tag stays. | No breadcrumb after it. The scope switcher *is* the location. |
| Scope switcher | `project-leaf · worktree-branch ▾`. The menu lists the current path, recent projects, worktrees (radio, merged from the old `wtpill`), and "Switch project… ⌘O". With no project open it reads "Open project…". | Neutral; the blue tint goes. One control replaces `wtpill` and `projpill`. |
| Destinations | `Project` `Browse` `Repo`. Text tabs; the active one gets an `--active` pill. A count badge appears only on Project when imports need attention. `Repo` is hidden for readers (`canManageRepo`). | Visible on every screen except onboarding, so the header never reshapes. On Home and Settings no tab is active. |
| Status slot | One line, `--ink-2`: the running op ("Importing pdf-tags…"), or "node missing" in the warning tone. Empty otherwise. | Replaces `busytxt` + `topbar-warn`. |
| Gear | Settings. | The only route to Settings besides ⌘, and the palette. |
| Avatar | Identity line (`@login · Maintainer`), the workers radio list + "Switch worker… ⌘⇧O", and "Command palette ⌘K". A dot on the avatar means an app update is ready. Its menu adds "Install update…". | **Removed from the avatar menu:** Home, Manage stack repo, Settings and theme toggle. Each already has one home. |

**Cut:** `Sidebar.tsx` entirely (context lists, collapsed rail, `OverflowMenu` lives on but moves to
`ui.tsx`), the sidebar footer `Updates` card, `ViewSwitch`, `RepoChrome` (moves into Repo, §4.5), the
titlebar breadcrumb, and the `toggleSidebar` shortcut. Re-bind its default key to "toggle inspector"
so existing muscle memory still does something sensible.

### 3.5 Shared primitives (new, in `ui.tsx` or `src/ui/*`)

| Primitive | Contract |
|---|---|
| `Pane` | `--panel` surface with a `header` slot (`PaneHeader`), an optional `notice` slot (one strip) and a scrolling body. |
| `PaneHeader` | `title`, `meta`, `tabs?`, `controls`. 48px. Owns the one toolbar row. A `replace` slot swaps the controls for a selection bar or breadcrumb at the same height. |
| `Section` | Sticky group header: label (12px/500, `--ink-3`, sentence case), count, and an optional trailing action (ghost button). Has 24px top air and a `--line` above it except on the first section. Collapsible when the `collapsible` prop is set. |
| `ListRow` | Slots: `lead` (16px icon, fixed 24px slot), `name` (ink, truncates), `meta` (ink-3, truncates, flexes), `state` (dot + word, fixed 112px, right-aligned), `action` (fixed 96px trailing column: visible when the row *needs* action, otherwise shown on hover/focus as ⋯). Height 40 or 56. Selected = `--active` fill. Hover = 60% of `--active`. No borders between rows inside a section. |
| `Inspector` | Right pane. `header` (kind crumb in meta, title, one primary button, ⋯), `KeyValue` block, then optional `Tabs`. Route-driven: the open id comes from the hash, and Esc closes it. |
| `KeyValue` | Two columns: label in `--ink-3`, 120px; value in ink, wraps. 28px rows. Replaces the boxed `facts`/`fact` grid. |
| `Tabs` | Underline tabs on the pane header's `--line`, with a 2px ink indicator. Not a segmented control. |
| `EmptyState` | Dashed `--line` frame, a 15px title, one sentence, one primary and at most one secondary. |
| `Skeleton` | Flat `--active` bars at the real row height. No shimmer. |
| `Button` | Variants `primary` (obsidian), `secondary` (the default; flat `--active` fill, no frame), `ghost`, `danger` (menus and confirm dialogs only). **The default changes from `raised` to `secondary`.** |

---

## 4. Screen-by-screen redesign

### 4.1 Home: "Open a project"

One centred column, 720px, on `--ground`. No pane chrome. Home is the only screen without a
panel because it holds a single list.

```
                       Projects                                     [ Open folder… ]   ← the one primary
                       ───────────────────────────────────────────────────────────
                       ▣  my-app        ~/code/my-app            24 imports · 3 need you   ●
                       ▣  stack-site    ~/code/stack-site        8 imports
                       ▣  sandbox       ~/tmp/sandbox            no stack.toml

                       Remote                                            Manage in Settings
                       ───────────────────────────────────────────────────────────
                       ▤  build-box     vikas@10.0.0.4:~/app                          Open ›

                       Stack   escacs/stack · 142 entries · main @3f2a1c9      Browse catalog ›
                       ───────────────────────────────────────────────────────────
                       ⚠ Not signed in to GitHub. Repo editing is off.               Sign in
```

- **Title "Projects"** (16px/600, the only heading). No greeting, no identity line.
- **Project rows** use `ListRow` at 56px with the path as meta. The state column shows the import
  count, and adds "N need you" when the current project's `attentionCount() > 0`. Only the current
  project carries stats, because other projects' locks are not loaded. A current-project dot sits at
  the far right. Clicking the row opens the project.
- **Remote rows open the remote** if the bridge supports it. Otherwise the row has no click and shows
  a "Manage in Settings" link in the section header. No more dead row clicks.
- **The Stack line** is one row: slug, entry count, branch @ short commit, and "Browse catalog ›".
  Pull latest is **gone** from Home (its one home is Browse ⋯ / the Repo header, §4.3, §4.5).
- **The auth notice** appears only when signed out or offline. It becomes the Sign in action, which
  calls `refreshAuth`. When signed in, Home says nothing about auth.
- **Cut:** the greeting, `@login · role`, the "Refresh auth" header link, the repo card's second
  obsidian button, Pull latest, the `home__repo-card` stat block.

### 4.2 Project: "What's imported here, and what needs me?"

The context sidebar is gone. The imports list is the **primary, full-width pane**, grouped by
status. Each row opens the inspector at right. Worktrees and T3 threads move to tabs of the same pane.

```
 ┌ Imports  24 · stack @3f2a1c9 · checked 2m ago ─────── Imports·Worktrees 3·Threads 5 ─ [⌕ Filter] [⋯] ┐
 │──────────────────────────────────────────────────────────────────────────────────────────────────── │
 │ Updates waiting  3                                                               [ Update all 3 ]   │ ← group action (the one primary)
 │   ⌘  pdf-tags          skills · .claude/skills/pdf-tags           ● 2 files upstream   [ Update ]   │
 │   ◧  data-table        components · src/ui/data-table             ● edited + upstream  [ Review ]   │
 │   ◐  brand-tokens      styles · src/styles/brand                  ● 1 file upstream    [ Update ]   │
 │                                                                                                     │
 │ Missing files  1                                                                 [ Restore 2 files ]│
 │   ⌘  commit-msg        skills · .claude/skills/commit-msg         ● 2 missing          [ Restore ]  │
 │                                                                                                     │
 │ Found in this project  2                                             adopting never changes files   │
 │   ▢  .claude/skills/lint  →  skills/lint                            identical            [ Adopt ]  │
 │   ▢  src/ui/modal         →  components/modal                       differs              [ Adopt ]  │
 │                                                                                                     │
 │ Up to date  18                                                                             ▾        │ ← collapsible, open by default ≤ 12 rows
 │   ⌘  changelog         skills · .claude/skills/changelog          ○ up to date                      │
 │   …                                                                                                 │
 └─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

With a row selected (`#/project/skills/pdf-tags`):

```
 ┌ Imports … (list narrows; groups and scroll kept) ──────┐ ┌ skills ──────────────────────────────────┐
 │ Updates waiting  3                     [Update all 3]  │ │ pdf-tags                     [Update] ⋯  │
 │ ▌ ⌘ pdf-tags            ● 2 upstream                   │ │ Tag PDFs by content type.                │
 │   ◧ data-table          ● edited + upstream            │ │──────────────────────────────────────────│
 │ …                                                      │ │ Path       .claude/skills/pdf-tags       │
 │                                                        │ │ Source     stack @3f2a1c9                │
 │                                                        │ │ Edited     SKILL.md                      │
 │                                                        │ │ Upstream   2 files changed               │
 │                                                        │ │──────────────────────────────────────────│
 │                                                        │ │ Changes                                  │
 │                                                        │ │ ReviewChanges (embedded, unchanged)      │
 └────────────────────────────────────────────────────────┘ └──────────────────────────────────────────┘
```

Rules:

- **Groups, in order.** Updates waiting (`upstreamCount > 0`, not gone), Missing files, Edited here
  (edited, no upstream), No longer in the stack (`gone`), Found in this project (adopt
  `candidates()`), Up to date. Empty groups are not rendered. A row whose states overlap (missing +
  upstream) appears once, in its most urgent group, and its state column names both
  ("2 missing · 1 upstream").
- **Each group action lives on its group header and nowhere else.** Updates waiting gets
  "Update all N" (the screen's one `primary`). Missing files gets "Restore N files". Found in this
  project gets a note instead of a button ("adopting never changes files"). The sidebar ⋯
  (`projectOverflow`) and the summary buttons are deleted.
- **Row action column.** Update / Review (when `bothSides`, unreviewed) / Restore / Adopt, as
  `secondary` size `sm`. Up-to-date rows have no button. Hover shows ⋯ (View in catalog, Remove
  import).
- **Pane header meta:** `24 · stack @3f2a1c9 · checked 2m ago`. The project name and path are *not*
  repeated; the scope switcher already shows them, with the full path in its tooltip.
- **Pane ⋯:** Adopt a folder…, Create stack.toml (only when `needsInit()`), Refresh. Nothing else.
- **Filter field** appears only when there are more than 12 rows. It filters across groups by id
  substring. The stat chips (`StatChip`) are deleted; the groups *are* the stats.
- **Inspector header:** kind (meta), name (title), summary. The **one** primary is Restore when
  files are missing, otherwise Update / Review changes. A second applicable action goes in ⋯, never a
  second filled button. The `CONFLICT_NOTE` becomes the `KeyValue` "Upstream" value's second line, not
  a note under a button.
- **Inspector body:** `KeyValue` (Path, Source, Edited, Upstream), then "Changes" with the embedded
  `ReviewChanges`. "View in catalog" lives in ⋯ only. The missing-files `Alert` is deleted; the
  primary button and the KeyValue row already say it.
- **Op results** (conflicts, kept files, failures, the `OpResult` log at page bottom) render as the
  inspector's notice strip for the affected entry. A multi-entry op opens a results dialog.
  Successful ops toast with Undo (unchanged).
- **Adopt picker** (`pickOpen` panel at page bottom) becomes a dialog: pick folder → candidates →
  Adopt. The manual id field stays as the dialog's last step.
- **Worktrees tab** (shown when `worktrees().length > 1`): `ListRow` per worktree with the branch as
  name, "Importing here" as meta on the current one, and Tracked / No lock in the state column. The
  header action "Sync all worktrees" appears when `lockedWorktrees() > 0`. One Refresh, in the
  pane ⋯.
- **Threads tab** (shown when T3 is available, or as an error EmptyState with Retry): thread rows with
  a status word and a pending count in the state column; the name links into T3. The header action is
  Register in T3 Code (primary) or Open in T3 Code (secondary).
- **Empty project** (no rows):
  `EmptyState` titled "Nothing imported yet", with the body "Import from the catalog, or adopt folders
  that are already here." The primary is Browse the catalog, the secondary Adopt a folder…, plus a text
  link "Create stack.toml" when `needsInit()`. The "Found in this project" group renders under it when
  candidates exist.
- **Routes:** keep `#/project` and `#/project/<kind>/<name>`. The latter now means "list +
  inspector open on that row". The tab is `?tab=` free; it lives in `remember.ts` per project.
- **Cut:** the Tracked imports sidebar, Summary nav item, `StatChip`s, the "Everything is up to date"
  banner (the Up to date group replaces it), `doc-head` h1 + path lead, the facts grid, the
  missing-files alert, the bottom adopt block and panel, the duplicate Refresh, and `proj-summary` /
  `proj-workspace` / `firstrun` / `adopt-*` CSS.

### 4.3 Browse: "Find an entry and bring it in"

```
 ┌ Catalog  142 ────────── Stack · Marketplaces ─── [⌕ Search skills   /] [All kinds ▾] [Filter ▾] [⟳] [⋯] ┐
 │──────────────────────────────────────────────────────────────────────────────────────────────────────── │
 │ Skills  38                                                                                              │
 │   ⌘  pdf-tags         Tag PDFs by content type                                  ✓ imported              │
 │   ⌘  commit-msg       Write conventional commit messages                                                │ ← Import appears on hover/cursor
 │ Components  41                                                                                          │
 │   ▸  ui-kit           library · 23 components                                   [ Import all 23 ]       │
 │   ◧  data-table       Sortable table with virtual rows                          ✓ update available      │
 │ Styles  12  …                                                                                           │
 └─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Pane header** (the one toolbar row): title + total, a source switch `Stack · Marketplaces`
  (underline tabs), search (placeholder follows the kind filter), a **Kind** menu (All kinds, Skills
  38, Styles 12, … , Presets 6; it replaces the sidebar kind list and keeps the counts), a **Filter**
  menu (the existing `CHIPS`, with Sort folded in as its last group), ⟳ Refresh, and ⋯ (Pull latest
  from origin, which runs `pullStack`; Copy catalog path). This is the only Pull latest outside Repo.
- **Grouped by kind** with sticky `Section` headers and counts when the Kind filter is "All".
  The section order is the existing `LEAD` order (skills, styles, components) then the rest. With one
  kind chosen there is one section. During a search, results stay grouped by kind, and an empty kind
  shows "0" and stays collapsed (the old `data-empty` dimming).
- **Rows:** `ListRow` 40px: sprite, name, summary as meta, then the state column (✓ imported /
  update available / not committed). The **Open button goes**: click, Enter or `o` opens the
  inspector. The Import button shows only on the cursor/hover row, plus the action column on
  library rows ("Import all N").
- **Selection:** unchanged model (click, Ctrl/Shift). With 2+ selected, the pane header's controls are
  *replaced in place* by `3 selected · [Import 3] · Clear`, at the same 48px height. `BatchBar`
  progress renders in that same row.
- **Library drill-in:** the header's title becomes a breadcrumb `Catalog › Components › ui-kit` with
  ‹ back. "Import all N" moves to the header's action slot. The separate `browse__path` row is deleted.
- **Stale catalog / refresh error:** the pane's single notice strip, with Retry.
- **Inspector** (replaces `EntryPreview` full-page takeover):

```
 ┌ skills ─────────────────────────────────────────────────┐
 │ ⌘ pdf-tags  ◡                         [ Import ▾ ]  ⋯   │  ← split: Import · Send to T3 thread… · Push to remote…
 │ Tag PDFs by content type.                               │
 │────────────────────────────────────────────────────────│
 │ Overview   Files 4                                      │  underline tabs
 │────────────────────────────────────────────────────────│
 │ Destination  .claude/skills/pdf-tags                    │
 │ Tags         pdf · docs                                 │  tag click = search for tag
 │ Requires     commit-msg                                 │
 │ Upstream     anthropics/skills @9c1e0d2 · MIT           │
 │                                                         │
 │ SKILL.md                                                │
 │ (doc excerpt, Markdown)                                 │
 └─────────────────────────────────────────────────────────┘
```

  - **One action area:** the header split button. "Import" opens the import plan. When the entry is
    already imported, the button reads "Open in project", or "Update in project" when an update
    waits. The menu holds **Send to T3 thread…** (the old `T3Inject` tray, now a dialog with the thread
    picker and Options) and **Push to remote…** (old `RemotePush`). The pinned `epv__foot` tray is
    deleted.
  - **The import plan always opens in a dialog** (`ImportPlan` in `Modal`), single or batch. One
    look, one place. The in-inspector plan variant (`entryPlan` prop) is deleted.
  - Facts become `KeyValue`. Overview | Files becomes `Tabs`. The Files tab keeps the tree + viewer
    split inside the inspector body.
- **Marketplaces source:** the shared `MarketplaceList` (§4.5) with action "Import into project".
  **Presets** stay as a kind in the Kind menu and render `PresetList` with the same rows.
- **Keys:** unchanged (`/ j k o i a r space Esc Ctrl+A`). Esc closes the inspector first, then clears
  the selection.
- **Cut:** the sidebar kinds list, the Open button column, `browse__path` row, `browse__filters`
  as a separate row, the full-page takeover (`.browse[data-open] .browse__list {display:none}`), the
  in-detail plan, the T3 footer tray, `Back to list` button (Esc and the narrow-width ‹ Back stay),
  and the "Marketplaces"/"Presets" pseudo-kinds in navigation.

### 4.4 EntryPreview → `Inspector` (shared by Browse and Repo)

Split `EntryPreview.tsx` (483 lines) into:

- `EntryInspectorHeader`: crumb, title, status face, summary, action slot (passed in by the host).
- `EntryOverview`: the `KeyValue` facts + doc excerpt + previews.
- `EntryFiles`: tree + `FileView`.

Browse passes the Import split button. Repo passes the editor fields (§4.5). Both get identical
reading surfaces, so an entry looks the same everywhere.

### 4.5 Repo: "Curate the stack and ship it"

Repo gets its own pane header carrying git state (from the titlebar). It has three tabs, and the
catalog is **grouped into clearly divided kind sections**.

```
 ┌ escacs/stack ─ main ▾ · ↓ Pull 3 · PR #41 ● checks passing ── Catalog 142 · Changes 3 · Marketplaces ─ Maintainer ⓘ ┐
 │─────────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
 │ [⌕ Filter entries]   [All kinds ▾]   [Any status ▾]                                     2 changed in working tree   │ ← one toolbar row
 │─────────────────────────────────────────────────────────────────────────────────────────────────────────────────── │
 │ Skills  38                                                                                                         │
 │   pdf-tags          Tag PDFs by content type                          pdf · docs                    ●              │ ← ● = modified
 │   commit-msg        Write conventional commit messages                git                                          │
 │   old-linter        Lint markdown                                     lint              deprecated                 │
 │                                                                                                                    │
 │ Components  41                                                                                                     │
 │   data-table        Sortable table with virtual rows                  table · ui                                   │
 │ Styles  12   ·   Templates  6   ·   Workers  4   ·   Libraries  3   ·   Systems  2   ·   Assets  9  (each a Section)│
 └────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**(a) Catalog, grouped**

- **Section order:** Skills, Components, Styles, Templates, Workers, Libraries, then any remaining
  kind (Systems, Assets) in `KINDS` order. Each is a sticky `Section` with its count, 24px air
  and a `--line` above it. Sections are collapsible. The collapse state persists per kind in
  `remember.ts`.
- **Row:** `ListRow` 40px, *one line, always the same height*. Name in ink, summary as meta, tags as
  plain `--ink-3` text (max 2, "+3" after), a status pill only when not `active` (taste §7.6: one
  status mark per row), and a modified dot in the state column. The 4-tag chip row and the 3-line
  layout are deleted.
- **Toolbar:** filter (id, name, summary, tags, the existing logic), Kind menu (same component as
  Browse), Status menu (`ENTRY_STATUSES`). On the right, a link-style "N changed in working tree ›"
  jumps to Changes. It replaces the hidden sidebar count.

**(b) Inspect and edit, in the inspector, not a takeover**

```
 ┌ skills ──────────────────────────────────────────────────┐
 │ pdf-tags                                     ⋯ (Remove…) │
 │ skills/pdf-tags                                          │
 │──────────────────────────────────────────────────────────│
 │ Details   Files 4                                        │
 │──────────────────────────────────────────────────────────│
 │ Summary   [ Tag PDFs by content type.              ]     │
 │ Tags      [ pdf × ][ docs × ][ +           ]             │
 │ Status    [ active ▾ ]                                   │
 │ Kind      skill                                          │
 │ Folder    skills/pdf-tags                                │
 │──────────────────────────────────────────────────────────│
 │ ✓ Saved to working tree · 2 files changed   Review in Changes › │ ← autosave line links to (d)
 └──────────────────────────────────────────────────────────┘
```

- **The Details tab** holds the properties form (the existing `repo-props` fields, laid out as
  label-left `KeyValue` rows with inputs). **The Files tab** uses the shared `EntryFiles`.
- **The autosave status line is the inspector footer.** It always says where the edit went and links
  to Changes. Debounce (`SAVE_DEBOUNCE_MS`) and flush-on-leave stay. The keyed `<Match>` still
  remounts per entry.
- Read-only users get the same inspector with fields disabled. The hover reason reads "Editing needs
  push or pull-request access". The per-tab "Read-only access" banner is deleted.

**(c) Marketplaces, the shared list**

- Extract one `MarketplaceList` from `views/Marketplace.tsx` and `RepoMarketplacesTab`. It has one
  row, one toolbar (search + Kind menu `All · Skills · Components` + ⟳) and one cache
  (`marketplace.ts`).
- In Repo the row action is **"Add to catalog…"**, which opens the curate form as a **dialog**
  (today's inline `repo-curate-sheet`, moved). The secondary action is "Import into project" in ⋯.
  In Browse › Marketplaces the action is "Import into project". Same component, role-decided primary
  action.
- Unreachable marketplaces show as the pane's single notice strip. "No marketplaces enabled" is an
  `EmptyState` whose action is "Set up in Settings".

**(d) Changes and PRs**

```
 ┌ … Changes 3 ──────────────────────────────────────────────────────────────────────────────────────┐
 │ ┌ Files ────────────────────────┐ ┌ skills/pdf-tags/SKILL.md ─────────────────── +12 −3 ────────┐ │
 │ │ skills/pdf-tags          2    │ │  diff (unchanged DiffPane)                                  │ │
 │ │  ▌ SKILL.md         +12 −3    │ │                                                             │ │
 │ │    meta.json         +1 −1    │ │                                                             │ │
 │ │ components/data-table    1    │ │                                                             │ │
 │ │    README.md         +4 −0    │ │                                                             │ │
 │ │───────────────────────────────│ │                                                             │ │
 │ │ Title  [                    ] │ │                                                             │ │
 │ │ Body   [                    ] │ │                                                             │ │
 │ │ stack/vikas/pdf-tags → main   │ │                                                             │ │
 │ │ ☐ Draft      [ Open PR ⌘↩ ]   │ │                                                             │ │
 │ └───────────────────────────────┘ └─────────────────────────────────────────────────────────────┘ │
 └───────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Files are grouped by entry** (`changedEntryIds` already maps them) under `Section` headers.
  Files outside any entry go under "Other".
- The composer stays docked under the file list. The **one primary** on this tab is Open PR / Push,
  per `workflow`.
- **Branch, Pull N and the PR status line move from the titlebar into the Repo pane header**, so
  they show on every Repo tab and sit next to the work they describe. `repoSync.ts` is unchanged.
- **The clean state** is an `EmptyState` ("Working tree clean") with the last push / open PR
  (`CleanState` content). It fills the diff pane, and the files pane collapses.

**Permissions**: the tab is deleted. The role chip in the Repo header (`Maintainer ⓘ`) opens a
popover with the four `perm-row`s (Account, Role, Default branch, Workflow) and the capability list.
`#/repo/access` gets a `legacyRedirect` to `#/repo/catalog`.

**Cut:** the repo sidebar group, the flat catalog list, the 3-line rows + tag chips, the full-canvas
detail (`data-canvas`), the `‹ Catalog` back link (Esc / narrow ‹ Back stay), the per-tab read-only
banner, the Permissions tab, `RepoChrome` in the titlebar, the inline curate sheet, and the duplicate
marketplace toolbar/rows.

### 4.6 Settings: four tabs, one row pattern

```
 ┌ General · Stack · Integrations · Shortcuts ──────────────────────────────────────────── [ Recheck ] ┐
 │──────────────────────────────────────────────────────────────────────────────────────────────────── │
 │ Appearance                                                                                          │
 │ ┌───────────────────────────────────────────────────────────────────────────────────────────────┐  │
 │ │ Theme                                   Light and dark surfaces          [ Light | Dark ]     │  │
 │ │───────────────────────────────────────────────────────────────────────────────────────────────│  │
 │ │ Reduce motion                           Follow the system                [  ○ ]               │  │
 │ └───────────────────────────────────────────────────────────────────────────────────────────────┘  │
 │ App                                                                                                 │
 │ ┌───────────────────────────────────────────────────────────────────────────────────────────────┐  │
 │ │ Version                                 0.14.2 · nightly                 [ Check for updates ] │  │
 │ └───────────────────────────────────────────────────────────────────────────────────────────────┘  │
 └─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Tabs** (pure data, like DosChairs `sections.ts`):
  - **General:** Appearance (theme, reduce motion if present). App (version, nightly note, the
    `Updates` component moved from the sidebar footer).
  - **Stack:** GitHub access (`@login · Role`, Recheck = `refreshAuth`, "Role details", which opens
    the same popover as Repo). Stack checkout (path, Change… → Pick folder / Use automatic lookup /
    Open stack setup). Custom repository URL. Project scan roots.
  - **Integrations:** CLI command, T3 Code, Remote hosts (a list of `ListRow`s; "Add host" opens a
    dialog instead of the inline `remote-form`).
  - **Shortcuts:** the existing recorder list with "Reset defaults" in the section header.
- **One row pattern:** title (13/500) + one-line description (`--ink-3`) on the left, the control on
  the right. Rows sit inside one `--panel` card per group, separated by `--line`. Group labels sit
  above the cards (12px/500 `--ink-3`). Column max width is 880px, centred in the pane.
- **No page h1**, because the tab row names the page. "Recheck" at the right of the tab row re-runs
  `refreshAuth`, `revalidateStack` and `stackCliStatus` (the DosChairs pattern).
- The tab persists in the route (`#/settings/stack`). Old anchors (`#settings-remotes`, …) map to
  their tab.
- **Cut:** the scroll-spy sidebar, the h1, Pull latest, "Manage access" (now Role details),
  the `settings__subgroup`/`subhead` pattern, and the reuse of `proj-summary__head-row`.

### 4.7 Onboarding, StackSetup, NotFound

These stay as they are structurally: one centred card, no header destinations. They pick up the new
tokens only, so the header shows brand + traffic lights and nothing else, as today.

---

## 5. Navigation flow

```
                ┌──────────── header (always) ────────────┐
                │ brand → Home   scope ▾   Project Browse Repo   ⚙ → Settings   ◉ menu │
                └──────────────────────────────────────────┘
 Home ──open project──▶ Project ──row──▶ inspector (#/project/<id>)
   │                      │  tabs: Imports · Worktrees · Threads
   │                      └─"View in catalog" (⋯)──▶ Browse inspector (#/browse/<kind>/<id>)
   └─Browse catalog ›───▶ Browse ──row──▶ inspector ──Import──▶ plan dialog ──▶ toast(Undo)
                             │                └─"Open in project"──▶ Project inspector
                             └─source: Marketplaces
 Repo ─ tabs: Catalog ──row──▶ editor inspector ──"Review in Changes ›"──▶ Changes ──▶ PR
            · Changes · Marketplaces ──"Add to catalog…"──▶ curate dialog ──▶ Changes
 ⌘K palette: every action above, plus Pull latest, Adopt, Sync worktrees, Switch project/worker, Theme
```

Every cross-link lands on the *inspector* of the target object, with its list behind it. No link
leads to a page that has lost its list.

---

## 6. Action inventory: one home each

| Action | Today (all homes) | New home (+ palette) |
|---|---|---|
| Go Home | brand, avatar menu, rail | brand |
| Settings | gear, avatar menu, rail, ⌘, | gear, ⌘, |
| Stack repo | avatar menu, rail, Home card, Settings "Manage access" | header `Repo` tab |
| Theme | avatar menu, Settings | Settings › General |
| Refresh auth | Home header, Settings | Settings › Stack "Recheck" (+ Home sign-in notice only when signed out) |
| Pull latest | Home, Settings, titlebar `RepoChrome` | Browse ⋯ ; Repo header "Pull N" when behind |
| Update all | sidebar ⋯, summary button | "Updates waiting" group header |
| Restore missing | sidebar ⋯, summary button, detail primary | "Missing files" group header; inspector primary for one entry |
| Adopt a folder | sidebar ⋯, empty state, detail ⋯ comment | Project pane ⋯ (+ empty state secondary) |
| Sync all worktrees | sidebar ⋯, Worktrees section | Worktrees tab header |
| Refresh T3/worktrees | two buttons | Project pane ⋯ "Refresh" |
| View in catalog | detail ⋯, facts grid link | inspector ⋯ |
| Import plan | inline in detail, dialog | dialog |
| Send to T3 | pinned footer tray | Import ▾ menu → dialog |
| App update | sidebar footer | Settings › General; avatar dot + menu item when one is ready |
| Branch / PR status | titlebar | Repo pane header |

---

## 7. What stays (do not regress)

- Hash routes and deep links (`#/project/<id>`, `#/browse/<kind>/<id>[/file]`, `#/repo/catalog/<id>`,
  `#/repo/changes`), `remember.ts` restore, and the scenario prefix used by the mock bridge.
- Browse keyboard model and the listbox/roving a11y (`aria-activedescendant`, `aria-multiselectable`).
- Toasts with Undo, `humanize` error text, `TechDetails`, the command palette and help sheet.
- `ReviewChanges` / `DiffView` / `DiffPane` internals, `ImportPlan` internals, autosave semantics.
- One op at a time (`pending`, `runGuarded`), the lock re-read after every op.
- Reduced-motion and forced-colours handling (`tokens.css`, `app.css` l.633+).

---

## 8. Implementation plan: ordered PR slices

Each slice ships on its own and keeps the app usable. The context sidebar stays until PR 8, so no
slice removes navigation before its replacement exists. (During PRs 3-7 the sidebar is redundant on
screens already moved; that is acceptable for a few days.)

| PR | Branch | Scope | Done when |
|---|---|---|---|
| 1 | `ux/tokens` | Add `--ground --panel --raised --line --active --ink*`, `--text-meta/body/title`, `--radius-control/panel/pill` to `tokens.css` / `tokens-dark.css`. Alias old tokens. Change the `Button` default variant to `secondary` (flat `--active`, no frame). Neutralise `wtpill`. Header height 40→48, no bottom rule. Sheet → `--ground`. | Visual-only diff. Light and dark screenshots of all 5 views. `npm run check` and tests pass. |
| 2 | `ux/primitives` | `Pane`, `PaneHeader` (with `replace` slot), `Section` (sticky, collapsible, count, action), `ListRow`, `Inspector` (+ narrow full-pane fallback), `KeyValue`, `Tabs`, `EmptyState`, `Skeleton`. Move `OverflowMenu` from `Sidebar.tsx` to `ui.tsx`. | Primitives exist with unit tests for `Section` collapse persistence and `Inspector` Esc/route behaviour. No view uses them yet. |
| 3 | `ux/project` | Rebuild `Project.tsx` on the primitives: grouped imports list, group actions, inspector detail, Imports/Worktrees/Threads tabs, adopt dialog, op results in the inspector strip. Delete `StatChip`, summary, facts grid, bottom adopt block. Split into `views/project/{ImportsList,ImportInspector,WorktreesTab,ThreadsTab,AdoptDialog}.tsx`. | No project action is reachable in more than one place on the screen (sidebar ⋯ excepted until PR 8). `Project.tsx` < 400 lines. |
| 4 | `ux/browse` | Browse: one-row `PaneHeader` (Kind + Filter menus, selection replace, library breadcrumb), kind-grouped `Section`s, Open column removed, inspector instead of takeover, plan always in a dialog, T3/RemotePush into the Import ▾ menu + dialogs. Split `EntryPreview` into `EntryInspectorHeader / EntryOverview / EntryFiles`. | ≤ 1 toolbar row above the first entry in every state (search, selection, library, stale). The list scroll position survives opening and closing the inspector. Keys unchanged (existing tests + a new one for Esc order). |
| 5 | `ux/repo` | Repo pane header with git state (`RepoChrome` moved out of `TopBar`) and role popover. Tabs Catalog/Changes/Marketplaces. Kind-grouped catalog with 40px rows. Editor inspector with autosave footer linking to Changes. Changes grouped by entry. Shared `MarketplaceList` (also mounted in Browse) + curate dialog. Delete the Permissions tab (`legacyRedirect` `repo/access`). | Each catalog kind is its own titled, counted section. An edit shows "Saved to working tree · Review in Changes ›". One marketplace component in the tree. |
| 6 | `ux/settings` | Four tabs from a `SETTINGS_TABS` data module, one row pattern, `Updates` moved into General, Remote hosts "Add host" dialog, `#/settings/<tab>` routes with an anchor → tab map. | No scroll-spy. No h1. Each setting appears once. |
| 7 | `ux/home` | Projects column, remote rows that open (or don't pretend to), the one Stack row, the sign-in notice. Remove greeting, Refresh auth, Pull latest, second primary. | One primary button on Home. No dead row clicks. |
| 8 | `ux/shell` | New header: scope switcher (projects + worktrees), destination tabs with the attention badge, status slot, gear, trimmed avatar menu with the update dot. Delete `Sidebar.tsx`, the rail, the sidebar footer, `ViewSwitch`, the titlebar breadcrumb. Re-bind the sidebar shortcut to toggle inspector (migrate saved `shortcuts.sidebar`). Single notice strip / toast policy for the global alerts in `App.tsx`. | The header is identical on Home, Project, Browse, Repo and Settings, apart from the active tab and status text. |
| 9 | `ux/purge` | Delete dead CSS (`proj-summary*`, `firstrun*`, `facts/fact`, `stat*`, `navgroup*`, `sidebar-rail*`, `footcard`, `repochrome*`, `home__*` leftovers, `repo-entry-row__tags`, `t3tray` footer rules, `perm-*`, the appended "v3"/"polish"/"additions" layers). Remove token aliases. Unify the kit under the new token names. Update `README.md` (identity line), `docs/USAGE.md` §3-5, and add `docs/adr/0001-calm-shell.md` listing what was removed and why ("do not reintroduce a context sidebar"). | `app.css` under ~1,600 lines. No class used by two unrelated views. The ADR is merged. |

Sequencing notes:

- PRs 3, 4, 5 and 6 touch disjoint view files after PR 2 lands, so they can run in parallel worktrees.
  PR 4 and PR 5 both touch `Marketplace.tsx`. Land PR 5's `MarketplaceList` extraction first, or
  fold it into PR 4.
- PR 8 depends on 3-7, because it removes the sidebar those screens no longer need.
- Each PR includes light and dark screenshots at 1440×900 and 1000×700, before and after.

---

## 9. Acceptance checklist (run on every PR's screenshots)

1. The header has the same slots on every screen. No view adds or removes header controls.
2. At most **one** filled (`primary`) button is visible per screen.
3. At most **one** toolbar row sits between a pane header and its first list row.
4. At most **two** panes side by side. No framed container inside a framed container.
5. Every list's rows share one height (40 or 56). No zebra striping, no row borders inside a section.
6. Every pane boundary is a tone step *or* a hairline, never both. No tinted chrome.
7. Every action in §6 is reachable from exactly the home listed there (plus the palette).
8. Opening and closing an inspector keeps the list's scroll, cursor and selection.
9. Text uses only `--text-meta`, `--text-body` and `--text-title` (20px allowed in onboarding and
   empty-state headings).
10. Empty, loading and error states use `EmptyState` / `Skeleton` / the pane notice strip, and
    nothing else.
11. Narrow windows (1000×700) keep every job reachable, with the inspector as a full pane and a
    ‹ Back.
