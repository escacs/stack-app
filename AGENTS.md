# Stack desktop app

You are working on `escacs/stack-app`: the Stack desktop app (Tauri 2, SolidJS, Vite) and the `@escacs/stack-cli` package. Human contributors follow [CONTRIBUTING.md](CONTRIBUTING.md); this is the short version.

## Commands

```sh
npm ci
npm run dev:app      # native window (Vite on :1430)
npm run dev          # renderer only, use with the mock bridge
npm run check        # tsc --noEmit
npm run test:ui      # vitest
npm run build        # tsc + vite build
npm test             # Rust unit tests
npm run test:cli     # CLI tests
```

`check`, `test:ui` and `build` must pass before you open a pull request. Run `npm test` when you touch `src-tauri/`, and `npm run test:cli` when you touch `packages/cli/`. Node 22 or newer.

## Rules

- Read [docs/adr/0001-calm-shell.md](docs/adr/0001-calm-shell.md) before changing a screen. One header, list pane plus optional details pane, three text sizes, no context sidebar, borderless surfaces. Do not bring back anything it lists as removed.
- Style with the tokens in `src/styles/stack-alabaster/tokens.css` and `tokens-dark.css`; screen CSS goes in `src/styles/calm.css`. No raw colours, no new radii, no outer borders on panes or cards.
- The app holds no import logic. Stack operations go through `stack_run`, which shells out to the stack CLI under a strict allowlist (`src-tauri/src/stack.rs`). Keep the security contract in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security-contract).
- When a bridge type changes, update `src/bridge.ts`, both mocks in `dev/`, and the tests in the same change.
- Do the smallest change that does the job. Do not tidy unrelated files.
- Show proof in the pull request: a screenshot in light and dark for a screen, test or command output for everything else.
- Never commit secrets, signing keys, build output or scratch folders.

## Repo boundaries

- This repo holds the desktop app, the CLI package, installers and their docs.
- The stack library is `escacs/stack` (private). The app reads it through its CLI and never vendors it.
- The website (escacs.net) lives in `escacs/stack-site`. Do not add website files here.
- `web-vendor/style.css` is a snapshot of `escacs/stack`'s `web/style.css`, imported first by `src/index.tsx`. Re-copy it to sync; never edit it in place.

## Where things live

| Path | What it is |
| --- | --- |
| `src/views/` | Screens and dialogs |
| `src/layout.tsx` | Calm layout primitives (Pane, DetailsPane, ListRow, ...) |
| `src/store.ts`, `src/bridge.ts` | App state and typed Tauri command wrappers |
| `src/styles/` | Tokens, components, `calm.css` |
| `src-tauri/src/` | Rust commands: config, stack shell-out, remotes, T3, marketplaces |
| `packages/cli/` | `@escacs/stack-cli` |
| `dev/` | Mock bridges for browser checks |
| `docs/` | Usage, install, updates, portability, architecture, ADRs |
