# Stack

Stack is the desktop app for the [escacs stack](https://escacs.net), a library of agent skills, styles, components and presets. Browse the catalog, import entries into a project with a file-level plan, keep those imports up to date, and send entries to T3 Code threads or to projects on other machines.

The app runs on macOS (Apple Silicon and Intel), Windows and Linux. It is built with Tauri 2, SolidJS and Vite. Current release: **v0.4.0**.

## What it does

- **Home** opens a project from your recent projects and saved remotes.
- **Project** shows what a project imported from the stack, which imports are edited, outdated or missing, and one-click updates with a diff first.
- **Browse** is the stack catalog with search, kinds, a live preview and an import plan before anything is written.
- **Marketplaces** lists external Claude Skills marketplaces and shadcn/ui registries in the same calm list, ready to add to a project or to the stack repo.
- **Repo** lets maintainers curate the stack repo itself: add, edit and remove entries, review changes, and open a pull request.
- **Remote hosts** (Settings) push entries to a project on another machine over SSH, and list linked T3 Connect environments.
- **Command palette** (`Ctrl+K` / `⌘K`) reaches every screen and action from the keyboard.

The interface follows one calm layout everywhere: a single 48px header, a list pane and an optional details pane, borderless surfaces in light and dark. The design rules live in [docs/adr/0001-calm-shell.md](docs/adr/0001-calm-shell.md).

Stack never runs `git commit` or `git push` on your project, never runs project code, and writes project files only through the stack CLI, inside the folder you picked.

## Install

Download the installer for your platform from the [latest release](https://github.com/escacs/stack-app/releases/latest):

| Platform | Asset |
| --- | --- |
| macOS | `.dmg` (Apple Silicon or Intel) |
| Windows | `.exe` installer |
| Linux | AppImage, `.deb` or `.rpm` |

The app updates itself from GitHub Releases. Every install needs Node.js 22 or newer on `PATH`, because stack operations run the stack's own CLI. Linux needs the WebKitGTK 4.1 runtime too. Details, provisioning and uninstalling are in [docs/INSTALL.md](docs/INSTALL.md).

## The `stack` CLI

The same catalog is available from a terminal through [`@escacs/stack-cli`](packages/cli/README.md), a zero-dependency Node.js CLI:

```sh
npm install -g @escacs/stack-cli
# or
curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/install.sh | sh          # macOS, Linux
irm https://raw.githubusercontent.com/escacs/stack-app/main/install.ps1 | iex               # Windows
```

If Haskell's `stack` is already on your `PATH`, use `stack-cli`; every command works the same.

## Documentation

- [docs/USAGE.md](docs/USAGE.md) covers the screens, keys, row states, where settings live and troubleshooting.
- [docs/INSTALL.md](docs/INSTALL.md) covers installing, prerequisites, stack provisioning and uninstalling.
- [docs/UPDATES.md](docs/UPDATES.md) explains self-updates, the nightly channel and how a release is cut.
- [docs/PORTABILITY.md](docs/PORTABILITY.md) lists distro and glibc support for the Linux bundles.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the app talks to the stack, the security contract and the mock bridge.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and pull request expectations. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

Report security problems privately as described in [SECURITY.md](SECURITY.md), never in a public issue.

## License

[MIT](LICENSE)
