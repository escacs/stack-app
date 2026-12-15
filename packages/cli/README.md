# `@escacs/stack-cli`

Standalone, zero-dependency pure Node.js CLI for managing reusable skills, components, styles, presets, external marketplaces, and T3 Code worktrees.

## Requirements
- Node.js `>=22` (zero runtime dependencies; Node built-ins only)

## Installation

| Channel | Command | Commands installed |
| --- | --- | --- |
| npm | `npm install -g @escacs/stack-cli` | `stack`, `stack-cli` |
| npx (no install) | `npx @escacs/stack-cli@0 list` | none |
| pnpm | `pnpm add -g @escacs/stack-cli` | `stack`, `stack-cli` |
| yarn (v1) | `yarn global add @escacs/stack-cli` | `stack`, `stack-cli` |
| bun | `bun add -g @escacs/stack-cli` | `stack`, `stack-cli` |
| bunx (no install) | `bunx @escacs/stack-cli list` | none |
| curl \| sh (macOS / Linux) | `curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/install.sh \| sh` | `stack-cli`, plus `stack` if free |
| PowerShell (Windows) | `irm https://raw.githubusercontent.com/escacs/stack-app/main/install.ps1 \| iex` | `stack-cli`, plus `stack` if free |
| Homebrew (macOS / Linux) | `brew install --formula ./Formula/stack-cli.rb` (from a stack-app checkout) | `stack-cli` |

All channels need Node.js 22 or newer; `stack` exits with an error on older versions.

`install.sh` (macOS/Linux) and `install.ps1` (Windows) check Node, download the release tarball from GitHub Releases, verify its SHA-256, install into `~/.local/share/stack-cli` (or `%LOCALAPPDATA%\stack-cli` on Windows), and link `stack-cli`. They link `stack` only when no other `stack` (such as Haskell Stack) is already on `PATH`. If the release asset is missing they fall back to `npm install -g`.

If Haskell's `stack` is already on your `PATH`, use `stack-cli`; every command works the same.

### Agent skill (`SKILL.md`)

`npm install -g` runs a `postinstall` hook that copies the bundled `stack` `SKILL.md` into detected agent harnesses (Claude Code, Universal Agents, Codex, Cursor, OpenCode, Antigravity/Gemini, Windsurf). The hook only runs for global installs, and it skips CI (`CI=true` or `CI=1`), root or `sudo` installs, and `STACK_NO_AUTO_SKILL=1`:

```bash
STACK_NO_AUTO_SKILL=1 npm install -g @escacs/stack-cli
```

pnpm, bun, yarn, and `--ignore-scripts` installs skip `postinstall`, so run this once yourself (the CLI also prints a one-time hint):

```bash
stack skill install
```

The installer never overwrites a `SKILL.md` you edited. It records the hash it wrote in `.stack-skill-hash` next to the file and only upgrades untouched copies. `stack skill install --force` replaces edited copies.

## Quick Start

### Create or Connect a Stack Repository
```bash
# Scaffold a brand-new standalone stack repository
stack repo init ~/my-stack

# Or connect an existing local or GitHub stack repo
stack repo connect owner/my-stack --dir ~/my-stack
stack repo info
```

### Browse & Import into a Project
```bash
stack list
stack search testing
stack show skill/starter

cd /path/to/your-project
stack init
stack import skill/starter
stack status
stack update
stack sync
```

### Presets
```bash
stack preset list
stack preset show starter
stack preset apply starter --dry-run
stack preset apply starter
```

### External Marketplaces (Claude Skills & shadcn/ui)
```bash
# Add a Claude Skills marketplace (GitHub repo with .claude-plugin/marketplace.json or skills/*/SKILL.md)
stack marketplace add anthropic anthropics/skills --type claude-skills

# Add a shadcn/ui component registry
stack marketplace add shadcn https://ui.shadcn.com/r --type shadcn

stack marketplace search button
stack marketplace install shadcn:button
stack marketplace install anthropic:pdf
```

### T3 Code Integration
```bash
stack t3 status
stack t3 register --title "My Project"
stack t3 inject skill/starter --new --prompt "Follow this workflow" --inline
stack t3 sync-worktrees
```

### Agent Skill Auto-Discovery
```bash
stack skill status
stack skill install          # Installs into all detected harnesses (keeps edited copies)
stack skill install --force  # Also overwrites edited SKILL.md files
stack skill install --all    # Also ensures ~/.agents and ~/.claude
stack skill uninstall
```

## Network & Terminal Safety

- Marketplace fetches use `https://` only (plain `http://` is allowed for `localhost` / `127.0.0.1`), time out after 15 s, and stop at 10 MB.
- `GITHUB_TOKEN` (or `GH_TOKEN`) is sent as a bearer token to `api.github.com` and `raw.githubusercontent.com` only, which raises GitHub rate limits and allows private repos.
- Human output strips terminal escape sequences and control characters from catalog, marketplace, and git data. `--json` output is unchanged.

## Machine-Readable Output

Every command supports `--json`:
```bash
stack list --json
stack status --json
stack repo info --json
```

## Configuration Resolution

Stack repository path resolution priority:
1. `--stack <path>`
2. `STACK_DIR`
3. `ESCACS_STACK`
4. `stackPath` in `~/.config/stack/config.json`
5. `~/stack`
6. `~/escacs/stack`

If `<stack>/tools/stack/cli.mjs` is present, catalog and project commands delegate to it automatically; otherwise the CLI runs natively on any standard stack repository.
