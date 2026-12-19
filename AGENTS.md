# Stack desktop app

You are working on `escacs/stack-app`: the Stack desktop app (Tauri 2, SolidJS, Vite) and `@escacs/stack-cli`. Human contributors follow [CONTRIBUTING.md](CONTRIBUTING.md); this is the short version.

Talk in plain language. Lead with what changed, what checks ran, and what you need from the user.

## Workflow

- **Check first.** Look at `git status`, open issues, and open PRs before editing. If an issue is already claimed or has an open PR, stop and tell the user.
- **One issue, one branch, one PR.** Work in a dedicated git worktree and branch from `origin/main` (`feat/<slug>`, `fix/<slug>`, `docs/<slug>`). Never push feature work directly to `main`.
- **Keep PRs small.** Aim for one area per PR (UI, Rust, CLI, or docs). Do the smallest change that does the job; never tidy unrelated files.
- **Commit early on the branch.** Checkpoint commits need no review.
- **Proof is required.** Every PR carries proof: light and dark screenshots for any screen change, or pasted test/command output for Rust, CLI, or script changes.
- **Never merge unasked.** Never merge or turn on auto-merge until the user answers a direct merge question (*"PR #<n> is ready (<url>). Checks are <green/failing>. Should I merge it into main?"*).

## Agents and review

- **Small single-area fix:** do it directly in one thread, no subagents.
- **Moderate change** (new behavior, new file, Rust/IPC change, or screen edit): before opening the PR, delegate one read-only **reviewer** (`role: "review"`, ideally a different model family than the builder) to run checks and review with `harsh-review` + `ponytail` (no edits). Fix findings before opening the PR.
- **Multi-area work:** split into parallel subagents with `isolation: "worktree"`, each owning disjoint paths (`src/`, `src-tauri/`, `packages/cli/`, `docs/`). Never run two editing agents in the same checkout.
- Pass a child only its issue, owned paths, and done criteria — never the whole parent chat.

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

`check`, `test:ui`, and `build` must pass before opening a PR. Run `npm test` when touching `src-tauri/` (or standalone unit tests if the host lacks WebKitGTK headers — CI runs the full crate), and `npm run test:cli` when touching `packages/cli/`. Node 22+.

## Rules

- Read [docs/adr/0001-calm-shell.md](docs/adr/0001-calm-shell.md) before changing a screen. One header, list pane plus optional details pane, three text sizes, no context sidebar, borderless surfaces. Do not bring back anything it lists as removed.
- Style with the tokens in `src/styles/stack-alabaster/tokens.css` and `tokens-dark.css`; screen CSS goes in `src/styles/calm.css`. No raw colours, no new radii, no outer borders on panes or cards.
- The app holds no import logic. Stack operations go through `stack_run`, which shells out to the stack CLI under a strict allowlist (`src-tauri/src/stack.rs`). Keep the security contract in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security-contract).
- When a bridge type changes, update `src/bridge.ts`, both mocks in `dev/`, and the tests in the same change.
- Never add Rust crate references that are not in `src-tauri/Cargo.toml`.
- Never commit secrets, signing keys, build output, or scratch folders.

## Skills

If `escacs/stack` is available locally, run `stack sync` to restore imported skills (`.agents/skills/`):

| When | Skill |
| --- | --- |
| Multi-file feature or long debug | `plan-file` |
| Claiming issues / handing off | `issue-claims` |
| Parallel multi-area work | `agent-lanes` or `agent-chain` |
| Pre-PR review and bloat check | `harsh-review` + `ponytail` |
| Verifying UI changes in browser | `mock-bridge-ui-verification` |
| Cleaning stale branches, worktrees, PRs | `housekeeping` |

## Repo boundaries

- This repo holds the desktop app, `@escacs/stack-cli`, installers, and their docs.
- The stack library is `escacs/stack` (private). The app reads it through its CLI and never vendors it.
- The website (`escacs.net`) lives in `escacs/stack-site`. Do not add website files here.
- `web-vendor/style.css` is a snapshot of `escacs/stack`'s `web/style.css`, imported first by `src/index.tsx`. Re-copy it to sync; never edit it in place.

## Where things live

| Path | What it is |
| --- | --- |
| `src/views/` | Screens and dialogs |
| `src/layout.tsx` | Calm layout primitives (`Pane`, `DetailsPane`, `ListRow`, ...) |
| `src/store.ts`, `src/bridge.ts` | App state and typed Tauri command wrappers |
| `src/styles/` | Tokens, components, `calm.css` |
| `src-tauri/src/` | Rust commands: config, stack shell-out, remotes, T3, marketplaces |
| `packages/cli/` | `@escacs/stack-cli` |
| `dev/` | Mock bridges for browser checks |
| `docs/` | Usage, install, updates, portability, architecture, ADRs |

<!-- >>> escacs stack -->
## Escacs stack

This project uses the escacs stack (github.com/escacs/stack): parts are imported when needed, nothing is active until imported.

Imports (tracked in `stack.toml`):
- skills/agent-chain -> .agents/skills/agent-chain
- skills/agent-lanes -> .agents/skills/agent-lanes
- skills/harsh-review -> .agents/skills/harsh-review
- skills/housekeeping -> .agents/skills/housekeeping
- skills/issue-claims -> .agents/skills/issue-claims
- skills/mock-bridge-ui-verification -> .agents/skills/mock-bridge-ui-verification
- skills/plan-file -> .agents/skills/plan-file
- skills/ponytail -> .agents/skills/ponytail

People: read .stack/workers/*/README.md (your worker profile; this AGENTS.md wins on details) before starting work.

Stack: run `stack --help` for commands; ignored imports are restored on checkout by the post-checkout hook, or with `stack sync`.
<!-- <<< escacs stack -->
