# Contributing to Stack

Thanks for helping. This guide covers setup, the checks every change must pass and what a good pull request looks like. Agents follow the same rules; [AGENTS.md](AGENTS.md) is the short version they read first.

`main` stays releasable. All work lands through pull requests.

## Before you start

- Look for an open issue first. For anything bigger than a small fix, open or comment on an issue so the approach is agreed before you write code.
- Bugs go in the [bug report form](https://github.com/escacs/stack-app/issues/new?template=bug_report.yml), ideas in the [feature request form](https://github.com/escacs/stack-app/issues/new?template=feature_request.yml).
- Security problems never go in a public issue. See [SECURITY.md](SECURITY.md).

## Set up

You need:

- Node.js 22 or newer (`node --version`). CI uses Node 24.
- Rust stable (`rustup`, then `cargo --version`).
- The Tauri 2 system prerequisites for your platform. On macOS that is the Xcode Command Line Tools; on Windows, the MSVC build tools and WebView2; on Linux, WebKitGTK 4.1 and friends. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). The Debian and Ubuntu line CI uses is:

  ```sh
  sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
  ```

  Fedora and Arch lines are in [docs/INSTALL.md](docs/INSTALL.md#prerequisites).
- An escacs/stack checkout for the full app. The app asks where it is on first run, or reads `ESCACS_STACK`. Without one you can still work on most of the UI against the mock bridge (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#running-the-ui-without-the-native-shell)).

Then:

```sh
git clone https://github.com/escacs/stack-app.git
cd stack-app
npm ci
npm run dev:app      # native window, Vite on :1430
```

`npm run dev` starts Vite alone, which is enough for renderer work with the mock bridge.

## Checks

Run these before you push. CI runs the same set on every pull request.

```sh
npm run check        # TypeScript, tsc --noEmit
npm run test:ui      # vitest: parsers, router, views logic, mock bridge
npm run build        # type check plus production Vite build
```

When you touch Rust or the CLI, also run:

```sh
npm test             # Rust unit tests (cargo test --lib)
npm run test:cli     # @escacs/stack-cli tests
```

The full Rust suite includes an end-to-end test against a real stack checkout. It skips itself unless you set the variable:

```sh
STACK_E2E_REPO=/path/to/stack cargo test --manifest-path src-tauri/Cargo.toml
```

## Architecture in one minute

- The renderer is SolidJS in `src/`. Screens live in `src/views/`, shared layout primitives in `src/layout.tsx`, state in `src/store.ts`.
- The Rust side in `src-tauri/` exposes Tauri commands. `src/bridge.ts` wraps each one with types.
- Stack operations shell out to the stack's own CLI with `--json`. The app holds no import logic. Rust enforces a strict allowlist on every call.
- Every screen follows the calm shell: one header, a list pane and an optional details pane, three text sizes, borderless surfaces. Read [docs/adr/0001-calm-shell.md](docs/adr/0001-calm-shell.md) before changing a screen, and do not bring back anything it lists as removed.
- Styling uses tokens from `src/styles/stack-alabaster/tokens.css` (light) and `tokens-dark.css`. Screen styles go in `src/styles/calm.css`. Use the tokens; do not add raw colours or new radii.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the longer version, including the security contract.

## Branches and commits

Branch from an up-to-date `main`:

```text
feat/browse-kind-menu
fix/updater-404
docs/install-fedora
```

Write short, imperative commit subjects with an optional scope, and use the body to say why:

```text
fix(browse): keep the selection when the catalog refreshes

A refresh rebuilt the list and dropped the cursor back to the top.
```

## Pull requests

- Keep one change per pull request. Do not tidy unrelated files on the way.
- Fill in the template and link the issue.
- Show proof. A screen change needs a screenshot or short clip in light and dark. Backend or CLI work needs the command output or test that shows it working.
- Say which platforms you tested on. If a change touches the window, the titlebar or installers, say what you could not test.
- Keep all checks green. A maintainer reviews and merges; please do not merge your own pull request.
- Update the docs in the same pull request when behaviour changes (`docs/USAGE.md` for screens, `README.md` for install or features).

## What not to commit

Secrets, `.env` files, signing keys, build output (`dist/`, `src-tauri/target/`), scratch folders and local editor settings. `.gitignore` covers the common ones; check `git status` before you commit.

## Releases

Maintainers cut releases by tagging `vX.Y.Z` on `main`. The release workflow builds macOS, Windows and Linux bundles and signed updater files. [docs/UPDATES.md](docs/UPDATES.md) has the details.

## Code of Conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
