# Stack

Stack is the desktop app and CLI for the [escacs stack](https://escacs.net) — a local-first library of reusable agent skills, UI components, styles, templates, worker profiles, and presets.

Browse your catalog, preview every file in an import plan before writing, review upstream diffs and resolve conflicts line by line, curate items from external marketplaces, and send entries directly to T3 Code threads or remote machines over SSH.

Built with **Tauri 2**, **SolidJS**, and **Vite** for macOS (Apple Silicon & Intel), Windows, and Linux. Current release: **v0.4.1**.

## Highlights (v0.4.1)

- **Calm shell:** One 48px header with a project/worktree scope switcher, `Project | Browse | Marketplaces | Repo`, borderless light & dark surfaces, and a command palette (`⌘K` / `Ctrl+K`).
- **Home:** Quick access to recent projects (with import & attention counts), saved remote targets, and your connected stack repository.
- **Project:** Folder overviews grouped by *Needs you* (`Update all`, `Restore files`) and kind, plus a unified-diff details pane (with side-by-side expand and per-file `Keep mine` / `Take upstream` / `Merge` choices), folder adoption, **Worktrees**, and **Threads**.
- **Browse:** Folder cards by kind and **Presets**, fast search (`/`), multi-select batch imports, live doc/file previews, and a file-level **Import plan** modal before anything touches disk.
- **Marketplaces:** Built-in support for **Claude Skills** marketplaces and **shadcn/ui** registries — add items directly to a project or curate them into your stack repo.
- **Repo:** Curate and edit entries with live autosave, inspect working-tree diffs, see your GitHub role & branch-protection workflow, and commit/push or open PRs right from **Changes**.
- **Remote hosts & T3 Code:** Configure **T3 Connect** linked environments and **SSH** remote projects in **Settings › Integrations**, push entries over SSH, and inject entries into T3 Code threads.

Stack never runs `git commit` or `git push` on your project, never executes project code, and writes project files only inside the folder you select.

## Install

Download the latest desktop installer from [GitHub Releases](https://github.com/escacs/stack-app/releases/latest):

| Platform | Asset |
| --- | --- |
| **macOS** | `.dmg` (`aarch64` Apple Silicon or `x64` Intel) |
| **Windows** | `.exe` one-click installer (per-user) |
| **Linux** | AppImage, `.deb`, or `.rpm` |

Every install requires **Node.js 22 or newer** on `PATH`. Linux also requires the WebKitGTK 4.1 runtime (and FUSE 2 for AppImage). See [docs/INSTALL.md](docs/INSTALL.md) for full setup, first-run repository provisioning, and uninstall steps.

## The `stack` CLI

Use the same catalog, marketplaces, and T3 Code workflows from your terminal with [`@escacs/stack-cli`](packages/cli/README.md) — a standalone, zero-dependency Node.js CLI:

```sh
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/install.sh | sh

# Windows (PowerShell)
irm https://raw.githubusercontent.com/escacs/stack-app/main/install.ps1 | iex

# Or via npm / npx
npm install -g @escacs/stack-cli
```

If Haskell's `stack` is already on your `PATH`, use `stack-cli` — every command is identical.

## Documentation

| Guide | What it covers |
| --- | --- |
| [docs/INSTALL.md](docs/INSTALL.md) | Desktop installers (macOS, Windows, Linux), CLI setup, prerequisites, and uninstalling |
| [docs/USAGE.md](docs/USAGE.md) | Screens, daily workflows, Marketplaces, Repo publishing, Remote hosts, T3 Code, and shortcuts |
| [docs/UPDATES.md](docs/UPDATES.md) | Signed in-app updates, stable vs. nightly builds, and updating the CLI |
| [docs/PORTABILITY.md](docs/PORTABILITY.md) | Local-first Git model, `stack.toml`, AI harness compatibility, and cross-OS support |
| [packages/cli/README.md](packages/cli/README.md) | `@escacs/stack-cli` commands, `--json` contract, exit codes, and harness discovery |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Contributor architecture, strict CLI allowlist, security contract, and mock bridge |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Local development setup, required checks, and pull request guidelines |

Design rules for the interface live in [docs/adr/0001-calm-shell.md](docs/adr/0001-calm-shell.md).

## Contributing & Security

- Contributions are welcome — start with [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Credits & License

Built by [escacs](https://escacs.net). Licensed under the [MIT License](LICENSE).
