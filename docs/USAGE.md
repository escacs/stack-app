# Using Stack

Stack is a calm, local-first desktop app and CLI for managing reusable agent skills, UI components, styles, templates, worker profiles, and presets across your projects.

- **Install:** [docs/INSTALL.md](INSTALL.md)
- **Updates:** [docs/UPDATES.md](UPDATES.md)
- **Portability:** [docs/PORTABILITY.md](PORTABILITY.md)
- **CLI reference:** [packages/cli/README.md](../packages/cli/README.md)

---

## Quickstart

### 1. First-run setup

When Stack opens for the first time:

1. **Connect a stack repository** — If no repository is found automatically (via settings, `STACK_DIR` / `ESCACS_STACK`, or an upward search), Stack offers three options:
   - **Create new local stack repository…** — scaffolds a ready-to-use Git stack repository in any folder you pick.
   - **Clone repository** — enter an `owner/repo` slug or Git URL (`https://…`, `ssh://…`, `git@…`). Uses your existing `gh` login or SSH agent.
   - **Pick existing folder…** — select a stack repository you already have on disk.
2. **Choose a worker profile** *(if your stack defines workers)* — Select a worker label (`↑`/`↓`, `j`/`k`, `1`–`9`, or `Enter`), or choose **Continue without a worker**.
3. **Choose a project** — Pick a folder with **Browse folder**, open one from **Recent**, or click **Scan for projects** to discover repositories in your workspace roots.

Stack remembers your choices and opens straight into the app on future launches.

### 2. The calm header & layout

Every screen shares one **48px header** and a clean **list + details pane** layout:

- **Brand mark (`stack`)** *(left)* — returns to **Home**.
- **Scope switcher (`my-app · main ▾`)** — shows your active project and Git/T3 worktree; click to switch worktrees, jump to recent projects, or open another folder (`⌘O` / `Ctrl+O`).
- **Destinations** *(center)* — **Project** | **Browse** | **Marketplaces** | **Repo**. **Project** displays a count badge when imports have updates waiting, local edits, or missing files.
- **Status, Settings, Account** *(right)* — shows active operations or a `node missing` warning, opens **Settings** (`⌘,` / `Ctrl+,`), and opens the **Account menu** (GitHub login & role, Command palette, `Install update…` when available, and Worker switcher).

At narrower widths (`≤ 960px`), the details pane opens as a slide-over sheet over the list.

### 3. Home

Click the `stack` brand mark anytime to visit **Home**:

- **Projects** — click **Open project…** or select a recent project (showing import and attention counts for the active project).
- **Remote** — lists your saved SSH and T3 Connect remote projects with a shortcut to **Settings › Integrations**.
- **Stack** — shows your connected stack repository and entry count, opening **Repo** (if you can contribute) or **Browse** (if read-only).

---

## Daily workflows

### Managing imports in Project

Open **Project** (`⌘1` / `Ctrl+1`) to inspect and maintain everything imported into the current project.

#### Imports tab

By default, **Imports** opens in **Folders** view (switchable between **Folders** and **List** at the top right; your preference is remembered):

- **Needs you** — attention cards grouped by state, each with its bulk action right on the card (**Update all**, **Restore files**).
- **Folders** — one card per kind (`Skills`, `Components`, `Styles`, `Templates`, `Workers`, `Libraries`) showing entry count and attention count, plus **Found in this project** if untracked folders look like stack entries.

Click any folder card (or switch to **List**, or type in **Filter imports**) to view rows. Clicking an import row opens its **Details pane** on the right with:

- **Meta strip** — current state, copyable project path, and source commit (`@sha`).
- **Review changes** — an inline unified diff with line numbers on both sides, `+` / `−` gutters, folded unchanged runs (**Show N unchanged lines**), and an **Expand** button on each file for a wide side-by-side view.
- **Per-file conflict resolution** — when both you and the stack edited the same file, choose **Keep mine**, **Take upstream** (saves your copy as `<file>.mine`), or **Merge** (uses three-way merge with `<<<<<<<` markers on overlapping lines), and click **Preview** to dry-run before applying.
- **Actions** — the primary action button sits in the details header (**Update**, **Review changes**, or **Restore files**), with **Remove** and secondary actions in `⋯`.

#### Import states

| State | Meaning |
| --- | --- |
| **Up to date** | Project files match the stack version recorded in `stack.toml`. |
| **Update available** | The stack repository has newer content for this entry. |
| **Edited** | One or more imported files were modified locally. |
| **Missing files** | One or more tracked files are missing on disk (**Restore files** puts them back without overwriting edits). |
| **Gone** | The entry was removed from the stack repository, though local files remain. |

#### Adopting existing folders

If your project already contains skills or components that were added manually:

- Click **Found in this project** to see auto-matched folders with **Identical** or **Differs** hints, then click **Adopt** to record them in `stack.toml` without modifying files.
- Or open `⋯` in the Project header and pick **Adopt a folder…** to select any folder inside the project and match (or type) its entry ID.

#### Worktrees & Threads tabs

- **Worktrees** — appears when the project has Git or T3 Code worktrees. Shows each worktree's branch, path, whether it is the active import target (**Importing here**), and its lock status (**Up to date** / **Not set up**). Click **Update all worktrees** in the header to run `stack sync` across every worktree holding a `stack.toml`.
- **Threads** — appears when T3 Code is connected. Shows active threads for the project, their branch/model/provider, pending request badges, and links to open them directly in T3 Code.

---

### Browsing & importing from the catalog

Open **Browse** (`⌘2` / `Ctrl+2`) to explore the stack repository.

#### Folders, search, filters & presets

- **Folders view** *(default)* opens on one card per kind (**Skills**, **Components**, **Styles**, **Templates**, **Workers**, **Libraries**, plus **Presets**). Click a card to drill in (`Catalog / Skills`), or toggle **List** for a flat, collapsible-section view.
- **Search** (`/` from anywhere) matches across entry names, summaries, tags, IDs, and targets across the entire catalog.
- **Kind** & **Filter / Sort** menus let you narrow by status/origin (**Stable**, **Experimental**, **Custom**) or project state (**Imported**, **Not imported**), and sort by **Name**, **Size**, **Status**, or **Recently imported**.
- **Presets** (click the **Presets** folder card) are curated bundles of entries defined in the stack's `presets/` folder. Expand a preset to inspect its members, or click **Import** to review all files in one **Import plan**.
- **Refresh** (`r`) reloads the catalog after pulling or editing the stack repository; the `⋯` menu offers **Pull latest from origin** and **Copy catalog path**.

#### Entry inspector & Import plan

Selecting an entry opens the **Details pane** with **Overview** and **Files** tabs:

- **Overview** shows the default destination, clickable tags, dependencies (`Requires`), `Related`, `Cited by`, `Upstream` source metadata, and rendered documentation.
- **Files** shows inline image previews, total file count/size, a clickable file tree, and file contents.
- **Import ▾** split button opens the **Import plan** dialog (primary action) or a menu with **Send to T3 thread…**, **Push to remote…**, and **Copy entry ID**.

Nothing is written to your project until you confirm the **Import plan** dialog (`i` or `⌘Enter` / `Ctrl+Enter`):

- Displays every file grouped by folder with clear markers: **`+`** (new file), **`!`** (existing file with different content — collision), and **`~`** (overwrite).
- Shows any dependencies pulled in automatically (`needed by …`) and whether `.gitignore` will update.
- Lets you customize **Destination folder** (skills default to `.agents/skills/<name>` with a `.claude/skills/<name>` link; components prompt for a target like `src/components/<name>`). Paths outside the project are always rejected.
- Completed imports show a toast with **Undo**.

#### Batch importing

To import multiple entries at once:

- Select rows like a file manager: `Ctrl/Cmd+Click` toggles rows, `Shift+Click` selects a range, `Space` toggles the highlighted row, or press `a` / `Ctrl+A` to select every not-imported row in view.
- Inside a component library folder, click **Import all N** in the toolbar to import the entire library in one combined plan.

---

## Marketplaces

Open **Marketplaces** (`⌘3` / `Ctrl+3`) to browse external ecosystems alongside your private stack:

- **Built-in defaults:** **Anthropic Skills** (`anthropics/skills`, Claude Skills format), **skills.sh** (`https://skills.sh`, Vercel's open agent skills directory), and **shadcn/ui** (`https://ui.shadcn.com/r/registry.json`).
- **Search, paginate & filter:** filter by text (queries of 2+ characters also run live search against enabled `skills.sh` sources), **Source**, or **Kind** (`Skills`, `Components`). Paginated directories like `skills.sh` show `Page N of M` with **Prev** / **Next** controls right on their sticky section header.
- **Row actions:**
  - **Add to project** — imports the skill or component directly into your open project.
  - **`⋯` → Add to stack repo…** *(when you have contributor/maintainer access)* — opens the curate dialog to choose kind, slug, summary, and tags, writing the entry into your stack repository's working tree and jumping to **Repo › Changes** ready for review or a pull request.
  - **`⋯` → Copy install command / Open docs** — copies the equivalent `stack marketplace install …` command or opens the item's homepage.
- **Manage sources:** click **Sources…** to add `skills.sh` views (`https://skills.sh`, `/trending`, `/hot`, or `/<owner>`), custom Claude Skills marketplaces, GitHub `skills/*/SKILL.md` repos, or shadcn/ui `registry.json` URLs, toggle sources on/off, remove sources, or reset to defaults.

---

## Team publishing & GitHub permissions

Open **Repo** (`⌘4` / `Ctrl+4`) to curate, edit, and ship changes to the stack repository itself.

### Access & role chip

The header displays your current branch, **Pull N** when `origin` is ahead, any open **PR #N** with check status, and a **Role chip** (`Admin`, `Maintainer`, `Contributor`, `Reader`, or `Local owner` for local-only repos). Click the role chip to see:

- Signed-in GitHub account (`@login`)
- Default branch protection rules (e.g., whether pull requests and approvals are required)
- Recommended workflow (**Direct push**, **Pull request**, **Fork & PR**, or **Read-only**)
- Allowed capabilities (**Push directly**, **Open pull requests**, **Merge pull requests**, **Manage settings**)

Read-only users can browse entries and inspect diffs, while editing and publishing stay disabled.

### Entries tab

- Opens on folder cards by kind (or **List** view), with search, **Kind**, and **Status** (`Active`, `Experimental`, `Deprecated`) filters.
- Clicking an entry opens its **Details pane**, where contributors can edit **Summary**, **Tags**, and **Status** (changes autosave directly to the stack working tree) or remove the entry.

### Changes tab

- Lists all modified, added, and deleted files grouped by entry on the left, with a unified diff viewer on the right.
- Includes the **Commit / PR composer**:
  - Automatically suggests a PR title and branch name (`stack/<user>/<slug>`) when you are on the default branch.
  - Offers a **Draft** toggle for pull requests.
  - Click **Create Pull Request**, **Push to PR #N**, or **Commit & Push to \<branch\>** (or press `⌘Enter` / `Ctrl+Enter`).
  - Once a PR is open, its status and GitHub link stay visible in the **Repo** header and **Changes** view.

---

## Remote hosts & T3 Code

### Remote hosts (SSH & T3 Connect)

Configure remote targets in **Settings › Integrations › Remote hosts**:

- **T3 Connect** — lists linked remote environments discovered via T3 Code (`Reachable` / `Not answering`). Click **Attach project…** next to an environment to prefill a remote project entry.
  - A quiet line shows this machine's T3 Connect sign-in state from `t3 connect status --json`: signed in or not, linked or not, and reachability. Stack never reads the account id or any token. When you are signed out, copy `t3 connect login` and run it in a terminal; t3 handles the browser sign-in itself.
  - Machines you connected to your T3 account in the browser do not show up here on their own, because t3 has no command that lists an account's machines. Link each one once: run `t3 pair` on that machine, then click **Link a machine**, enter its address (`https://…`, or `http://` on this machine or your LAN), the pairing code and an access level (default **Approval required**). Stack runs `t3 environment link` and refreshes the list.
- **Remote projects** — click **Add remote project** to save a label, kind (`SSH` or `T3 Connect`), SSH host (autocompleted from `~/.ssh/config` and T3 environments), remote project path, and optional port.
  - Click **Test** to verify SSH reachability, Node.js, `stack.toml`, and remote OS without storing passwords (uses your local SSH agent/keys in batch mode).
  - Once saved, open any committed entry in **Browse** and pick **`Import ▾` → `Push to remote…`** to stream the entry's files cleanly over SSH into the remote project.

### T3 Code integration

When **T3 Code** is installed (`t3` CLI available):

- Register the open project or launch T3 Code from **Settings › Integrations** or **Project › Threads**.
- In **Browse**, open any entry and choose **`Import ▾` → `Send to T3 thread…`** (`⌘⇧Enter` / `Ctrl+Shift+Enter`):
  - Send to an existing thread or choose **+ New thread** (with optional title, provider, model, base branch, and branch name).
  - Under **Options**, toggle **Import first** to import the entry into that thread's workspace/worktree before sending the prompt, or add a custom **Task note**.

---

## Settings & storage

Open **Settings** (`⌘,` / `Ctrl+,`) via the header gear icon:

| Tab | What lives there |
| --- | --- |
| **General** | Light / Dark theme toggle; app version and **Check for app updates**. |
| **Stack** | GitHub access & role details; Stack checkout path (`Change…`, automatic lookup, or re-open setup); Custom repository URL; Project scan roots. |
| **Integrations** | Global `stack` CLI link status (**Install CLI link**); T3 Code connection (**Check**, **Register**, **Open**); **Remote hosts** (T3 Connect & SSH remote projects). |
| **Shortcuts** | Click any shortcut pill and press a new key combo to rebind **Command palette**, **Toggle details pane**, **Focus catalog search**, or **Refresh view**; click **Reset defaults** to restore. |

### Where files are stored

- **App settings (`config.json`):** stored in your OS config directory (`~/Library/Application Support/codes.escacs.stack/config.json` on macOS, `%APPDATA%\codes.escacs.stack\config.json` on Windows, `~/.config/codes.escacs.stack/config.json` on Linux). Stores recent projects, stack path, custom repo URL, scan roots, marketplace sources, and remote host definitions — **never** credentials or passwords.
- **Project files:** `stack.toml` (import lock manifest), the managed `# >>> stack managed >>>` block in `.gitignore`, imported files, and `.claude/skills/<name>` links for `.agents/skills/<name>` skills. Stack never runs `git commit` or `git push` inside your project.
- **CLI config:** `~/.config/stack/config.json` (used by `@escacs/stack-cli` for standalone repo connections and marketplaces).

---

## Keyboard shortcuts

Press **`?`** anywhere (outside text fields) to open the **Keyboard shortcuts** sheet, or **`⌘K` / `Ctrl+K`** to open the **Command palette**.

### Global

| Shortcut | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Open or close Command palette *(customizable)* |
| `⌘\` / `Ctrl+\` | Toggle details pane *(customizable; `⌘S` / `Ctrl+S` outside inputs also works by default)* |
| `/` | Focus catalog search *(customizable)* |
| `r` | Refresh active view *(customizable)* |
| `⌘1`–`⌘4` / `Ctrl+1`–`4` | Switch between **Project**, **Browse**, **Marketplaces**, and **Repo** |
| `⌘,` / `Ctrl+,` | Open **Settings** |
| `⌘O` / `Ctrl+O` | Switch project… |
| `⌘⇧O` / `Ctrl+Shift+O` | Switch worker… |
| `⌘Enter` / `Ctrl+Enter` | Import selected entry (Browse) or Publish/Create PR (Repo › Changes) |
| `⌘D` / `Ctrl+D` | Preview import plan (Browse) |
| `⌘⇧Enter` / `Ctrl+Shift+Enter` | Send entry to T3 thread (Browse) |
| `⌘⇧U` / `Ctrl+Shift+U` | Update all imports (Project) |
| `⌘⇧S` / `Ctrl+Shift+S` | Restore missing files (Project) |
| `?` | Show Keyboard shortcuts sheet |

### In Browse

| Key | Action |
| --- | --- |
| `↑` `↓` or `j` `k` | Move cursor and follow in details pane |
| `Shift+↑/↓` | Extend multi-selection |
| `Ctrl+↑/↓` | Move cursor without changing selection |
| `Space` | Toggle cursor row in selection |
| `a` or `Ctrl+A` / `⌘A` | Select all not-imported rows in view |
| `Enter` or `o` | Open highlighted entry or drill into folder |
| `i` | Open Import plan for highlighted entry or selection |
| `Backspace` or `Alt+←` | Go up one folder level |
| `Escape` | Close plan / details pane, clear selection, clear search, or go up a level |

---

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| **`node missing` / Node 22+ error** | Install Node.js 22 or newer from [nodejs.org](https://nodejs.org) and relaunch Stack. |
| **Stack repository not found** | Use the setup screen to create a local repo, clone `owner/repo`, or pick an existing folder. Check **Settings › Stack** to inspect or reset `stackPath`. |
| **Repo editing is disabled ("Read-only")** | Sign in with `gh auth login`, then click **Recheck** in **Settings › Stack** (or in the **Repo** role popover). Confirm you have write or fork-PR access to the repository. |
| **Entry says "Not in stack"** | The entry exists in the stack repository's working tree but is not committed to `HEAD`. Commit it in the stack repo and press `r` to refresh. |
| **Collision (`!`) in Import plan** | A file already exists at the destination with different content. Choose a different **Destination folder** or move/remove the conflicting file. |
| **Remote SSH test fails** | Ensure the host works non-interactively with `ssh -o BatchMode=yes <host> true` using your SSH agent/keys, and verify the remote project path exists. |
| **Update check fails** | Verify internet access to GitHub Releases. Note that `.deb` and `.rpm` Linux installs update via your package manager or manual download rather than in-app self-update. |
