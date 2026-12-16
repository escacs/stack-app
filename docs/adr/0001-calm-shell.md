# ADR 0001: Calm shell, one header, list + details pane

Status: accepted, shipped in v0.4.0. Covers the shell, Home, Project, Repo, Settings and the
Marketplaces destination. Browse uses the same panes and tokens.

## Decision

- Navigation has one home: the 48px header. Brand mark (Home), the project / worktree
  scope switcher, `Project | Browse | Marketplaces | Repo`, a status slot, the Settings
  gear and the account menu. The header has the same slots on every screen.
- No context sidebar. Each screen is one list pane and, on demand, a details pane beside
  it (`src/layout.tsx`: `Pane`, `PaneHeader`, `Tabs`, `SectionHeader`, `ListRow`,
  `DetailsPane`, `KeyValue`, `EmptyState`, `Skeleton`, `NoticeStrip`).
- Surfaces: `--ground` behind everything, `--panel` panes one tone step up, `--raised`
  only for menus, popovers and dialogs. Three text sizes, three radii. Colour only on
  state words and dots.
- One boundary is a tone step or a hairline, never both. Panes and cards have no outer
  border in either theme (`--panel-edge-line: none`); the step from `--ground` to
  `--panel` is the edge. Hairlines (`--line`) only divide rows and headers inside a pane.
  Focus rings and form fields keep their boundaries. Raised surfaces keep their shadow.
- Tokens live in `src/styles/stack-alabaster/tokens.css` (light) and `tokens-dark.css`;
  the shell and screens are styled in `src/styles/calm.css`, loaded after `app.css`.
- Every action has one home: group actions on their group header (Update all N,
  Restore N files), object actions in the details pane header, project actions in the
  Imports pane ⋯, Branch / Pull / PR in the Repo pane header, permissions in the role
  chip's popover, theme in Settings › General.
- At most one filled button per screen. Buttons default to the flat `secondary` look.

## What was removed, and must not come back

- `views/Sidebar.tsx`: the per-view context lists, the collapsed rail, the footer
  updater card. The old sidebar shortcut now toggles the details pane.
- Home's greeting, `@login · role` line, Refresh auth and Pull latest.
- The Project summary page, stat chips, the "Everything is up to date" banner, the
  boxed facts grid, the bottom adopt block (adopt is a dialog now), the duplicate
  Refresh buttons.
- The Repo Permissions tab (`#/repo/access` redirects), the Repo Marketplaces tab
  (`#/marketplaces` is its own destination), `RepoChrome` in the titlebar, the
  full-canvas entry detail, the 3-line catalog rows and tag chips, the per-tab
  read-only banner, the inline curate sheet (now the Add to stack repo dialog).
- Settings' scroll-spy, page h1, Pull latest and "Manage access".
- Home, Manage stack repo, Settings and the theme toggle in the account menu.

Do not reintroduce a context sidebar or a second home for an action listed above.

## Amendment: folder overview and motion (after v0.4.0)

- Project › Imports, Browse and Repo › Entries open on folder cards, one per kind
  (`layout.tsx` `FolderGrid`), with a Folders / List toggle (`ViewToggle`, remembered per
  machine) and a crumb trail when drilled in (`Crumbs`: `Imports / Workers`,
  `Catalog / Skills`, `Entries / Skills`). At the root the tab names the list, so no root
  crumb repeats it. Inside a folder the toggle stays in that folder: Folders shows its
  entries as cards (`CardGrid`), List as rows. A search always lists matches across every kind.
- Project's overview leads with "Needs you" cards, one per attention group. Each card is
  that group's header in the overview, so Update all N and Restore N files sit on it; the
  list view keeps them on the group header. These are not stat chips: every card opens
  its rows.
- Rows carry an icon, the name, at most one short state word and one action. Paths,
  commit SHAs and summaries live in the details pane (`MetaStrip`), not on the row.
- Pane headers keep title and tabs on the left and the quiet meta beside the controls on
  the right, so tabs never move when the meta changes.
- Motion is transform and opacity only, with the tokens `--ease-morph`, `--ease-panel`
  and `--ease-exit`: a sliding indicator on the header destinations, pane tabs and
  segmented controls (`slideIndicator`), a drill morph between folder levels, and a
  details pane that slides in and out (`Presence`). At 960px and below the details pane
  fills the workspace with Back in its header; the list stays mounted under it. An
  entrance plays once per element (`installEnterOnce` marks it `data-entered`), so no click
  or state change replays it. Menus and popovers render in a `<Portal>` and fade out.
  Reduced motion turns all of it off.
- Right-click opens one context menu (`openContextMenu`) on project, import, catalog and
  repo rows and cards; it only repeats actions that already have a home.
- Settings is an app-level page: the header shows Back and "Settings" in place of the
  project scope and destinations.
- Project's second tab is Branches (git branches and worktrees, no T3 Code needed);
  Threads shows only when T3 Code has threads for the project.

## Transitional

Dead CSS from the removed views still sits in `app.css` and can be deleted
in small, reviewed slices.
