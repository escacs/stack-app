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

## Transitional

Browse keeps a quiet kind rail (`views/BrowseKinds.tsx`) until its pane header grows
the Kind menu. Dead CSS from the removed views still sits in `app.css` and can be deleted
in small, reviewed slices.
