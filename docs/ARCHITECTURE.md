# Architecture

How the Stack desktop app is put together, for contributors. The user-facing guide is [USAGE.md](USAGE.md); the design rules for screens are in [adr/0001-calm-shell.md](adr/0001-calm-shell.md).

## Layout

```text
src/                 SolidJS renderer (views, store, router, bridge wrappers)
  views/             one file per screen or dialog
  styles/            stack-alabaster tokens and components, calm.css (shell and screens)
  *.test.ts          vitest, node environment
src-tauri/           Rust side: Tauri commands, config, stack shell-out, remotes, T3
  src/               lib.rs wires the commands; one module per concern
  capabilities/      Tauri permissions for the main window
  tests/stack_e2e.rs end-to-end shell-out test (needs STACK_E2E_REPO)
packages/cli/        @escacs/stack-cli, the standalone zero-dependency CLI
dev/                 mock bridges for running the UI in a plain browser
docs/                user and contributor docs, ADRs
scripts/             AppImage install, stack provisioning, uninstall
flatpak/             draft Flatpak manifest (not validated)
Formula/             Homebrew formula for the CLI
web-vendor/          snapshot of escacs/stack web/style.css (re-copy, never edit)
```

## Shell out to the stack CLI, not a sidecar

Stack operations (`list`, `show`, `import`, `status`, `update` and so on) run as `node <stack>/tools/stack/cli.mjs … --project <dir>` from Rust. The alternatives were a bundled sidecar binary or a Rust port of the import logic. Shell-out wins for three reasons.

1. One source of truth. Import, status, update, remove and the three-way merge live in the stack checkout's `tools/stack/*.mjs`. A port would drift, and every CLI fix would need an app release.
2. The stack keeps its tooling dependency-free. Release installers bundle a private Node.js 22 LTS runtime in the app's resource directory (`src-tauri/runtime/`, fetched by `scripts/fetch-node-runtime.mjs`), with automatic fallback to the user's `node` on `PATH` (and standard OS bin locations) for local development or non-standard systems (such as NixOS).
3. The CLI already owns git and the import record (`stack.toml`). The app runs git only for first-run provisioning with fixed commands, and never commits or pushes in a project.

The `node_status` probe runs at startup (checking the bundled runtime first, then `PATH` and fallback dirs) and caches the verified executable path for `stack_run`, `marketplace_fetch`, and dev CLI calls.

## The bridge

The renderer calls Rust through `invoke` from `@tauri-apps/api/core`. Typed wrappers for every command live in `src/bridge.ts`; the command list is the `generate_handler!` call in `src-tauri/src/lib.rs`. Errors arrive as rejected strings written for users, so views show them verbatim.

`stack_run` enforces a strict subcommand and flag allowlist before any subprocess starts. The list and its rules are documented at the top of `src-tauri/src/stack.rs`. `--project` is always set by Rust and cannot be overridden.

Startup (`boot()` in `src/store.ts`) probes Node, loads the config, validates the stack checkout and the project, checks the `stack` command link, then lists the catalog and the project's status. An unusable stack blocks the views until it is fixed.

## Security contract

Enforced in `src-tauri/src/`:

- Operate only inside the selected project folder and the stack folder. Paths are canonicalized; traversal and symlink escapes are rejected.
- Never run project code. Never `git commit` or `git push` in a project.
- Never store or log credentials. GitHub auth stays with `gh`; SSH auth stays with the user's agent.
- Remote pushes (`src-tauri/src/remote.rs`) never build a local shell string, validate hosts and paths, and quote every value that reaches the remote shell.
- Branch commands (`src-tauri/src/branches.rs`) run `git` with an explicit argv and with hooks and fsmonitor disabled. `repo_switch_branch` switches only the stack checkout, validates the name with `git check-ref-format --branch` and never forces. `project_branches` only reads.
- T3 Connect stays with `t3`. Stack reads only the booleans and `reachability.status` from `t3 connect status --json`, never calls T3's relay API and never signs in itself. `remote_link_t3_environment` runs `t3 environment link [--pairing-code c] [--access a] <url>` with an explicit argv after validating the URL (https, or http for loopback and private hosts, no user info), the pairing code (`[A-Za-z0-9_-]`, at most 64) and the access mode (fixed allowlist). The one-time pairing code goes on argv because t3 takes it no other way; it is never logged and is scrubbed from error text.
- `ssh`, `t3`, `git` and `tailscale` resolve from absolute `PATH` entries, then from fixed bin folders a GUI launch misses (`~/.local/bin`, `~/.bun/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`, `/bin`).

Capabilities (`src-tauri/capabilities/default.json`) grant `core:default`, window drag, minimize, toggle-maximize and close, `dialog:allow-open`, `updater:default` and `process:allow-restart`. App commands need no capability entry; each plugin call needs its permission.

## Window

The window is frameless and draws its own titlebar (`src/views/TitleBar.tsx`). `build_main_window` in `src-tauri/src/lib.rs` creates it from `tauri.conf.json` and picks transparency per platform:

- macOS uses a transparent window. The shell clips itself to a rounded rectangle and goes square when maximized or fullscreen (`src/windowShape.ts`).
- Windows stays opaque. Windows 11 rounds the frameless window itself.
- Linux stays opaque by default, because a transparent window makes WebKitGTK composite the whole surface every frame and scrolling stutters. Launch with `STACK_ROUNDED_WINDOW=1` to opt in.

## Running the UI without the native shell

The mock bridge runs the renderer in a plain browser with invented fixture data. A pass proves UI logic, not the native runtime, so label results "fixture check".

```sh
npm run build
out=$(mktemp -d)
cp -r dist/. "$out/"
cp dev/mock-app-bridge.js "$out/mock-bridge.js"
python3 -c 'import sys; p=sys.argv[1]; s=open(p,encoding="utf-8").read(); open(p,"w",encoding="utf-8").write(s.replace("<head>","<head><script src=\"/mock-bridge.js\"></script>",1))' "$out/index.html"
python3 -I -m http.server 8137 --bind 127.0.0.1 --directory "$out"
```

Open `http://127.0.0.1:8137/#<scenario>,/<route>`, for example `#conflicts,/project`. Scenarios include `populated` (default), `empty`, `noworker`, `noproject`, `scan`, `conflicts`, `missing`, `lookalike`, `fresh`, `bad-stack`, `no-node`, `no-auth`, `no-cli`, `cli-foreign` and `no-path`; a `+update-available` or `+update-error` suffix drives the updater. Reload the page to switch scenario. See the header comment in [dev/mock-app-bridge.js](../dev/mock-app-bridge.js) for the full list of scenarios and flags.

`dev/mock-bridge.js` is an older, minimal mock. When a wire type changes, update both mocks in the same change.

## App icons

The icons in `src-tauri/icons/` come from the stack checkout's `assets/escacs-mark/escacs-app-icon.svg`. Rasterize it to a transparent 1024×1024 PNG (headless Chrome needs `--default-background-color=00000000`, or the corners flatten to white), then run:

```sh
./node_modules/.bin/tauri icon /path/to/icon-1024.png
```

Keep scratch files outside the repo.

## Pinned versions

Tauri and SolidJS versions follow the stack's `libraries/tauri` and `libraries/solid-js` entries. `Cargo.lock` and `package-lock.json` are committed; they pin the dependency tree.
