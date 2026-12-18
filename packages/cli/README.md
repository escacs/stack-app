# `@escacs/stack-cli`

Standalone, zero-dependency Node.js CLI for managing reusable skills, components, styles, templates, presets, external marketplaces, and T3 Code worktrees.

Built by [escacs](https://escacs.net).

## Requirements

- **Node.js `>=22`** (pure Node built-ins only; zero runtime dependencies)

## Installation

| Channel | Command | Installed binaries |
| --- | --- | --- |
| **curl \| sh** *(macOS / Linux)* | `curl -fsSL https://raw.githubusercontent.com/escacs/stack-app/main/install.sh \| sh` | `stack-cli`, plus `stack` if free |
| **PowerShell** *(Windows)* | `irm https://raw.githubusercontent.com/escacs/stack-app/main/install.ps1 \| iex` | `stack-cli`, plus `stack` if free |
| **npm** | `npm install -g @escacs/stack-cli` | `stack`, `stack-cli` |
| **pnpm** | `pnpm add -g @escacs/stack-cli` | `stack`, `stack-cli` |
| **bun** | `bun add -g @escacs/stack-cli` | `stack`, `stack-cli` |
| **yarn (v1)** | `yarn global add @escacs/stack-cli` | `stack`, `stack-cli` |
| **npx** *(no install)* | `npx @escacs/stack-cli@0 list` | — |
| **bunx** *(no install)* | `bunx @escacs/stack-cli list` | — |
| **Homebrew** *(from repo checkout)* | `brew install --formula ./Formula/stack-cli.rb` | `stack-cli` |

`install.sh` and `install.ps1` verify the release tarball's SHA-256 checksum, install into `~/.local/share/stack-cli` (or `%LOCALAPPDATA%\stack-cli` on Windows), link `stack-cli` (and `stack` only when it won't shadow another tool like Haskell Stack), and install the bundled `SKILL.md`. If a release asset is unavailable, they fall back to `npm install -g`.

If another `stack` binary is already on your `PATH`, use `stack-cli` — every command is identical.

## Quick start

```bash
# Guided first-time setup (stack repo, starter marketplaces, agent skills)
stack setup

# Or check your environment anytime
stack doctor

# Or run each step manually:
# 1. Create a new stack repository or connect an existing one
stack repo init ~/my-stack
# or
stack repo connect owner/my-stack --dir ~/my-stack

# 2. Browse the catalog
stack list
stack search testing
stack show skill/starter

# 3. Import into a project and keep it up to date
cd /path/to/your-project
stack init
stack import skill/starter
stack status
stack update
stack sync
```

## Core commands

### Catalog & project

| Command | Description |
| --- | --- |
| `stack list [--kind <kind>]` | List entries (`skill`, `component`, `style`, `worker`, `template`, `library`) |
| `stack search <query> [--kind <kind>]` | Search entries by name, summary, or tags |
| `stack show <id>` | Show manifest metadata, files, and docs for an entry |
| `stack path <id>` | Print the filesystem path of an entry |
| `stack preset <list \| show <name> \| apply <name>>` | List, inspect, or apply curated presets (`--dry-run`, `--force`) |
| `stack init` | Initialize `stack.toml` and managed `.gitignore` block (migrates `stack.lock.json`) |
| `stack import <id> [--to <dir>] [--ref <ref>]` | Import an entry (`--dry-run`, `--force`) |
| `stack status` | Check imported entries against the stack repository |
| `stack update [id]` | Three-way merge upstream changes (`--dry-run`, `--keep-mine`, `--take-upstream`, `--force`) |
| `stack remove <id> [--force]` | Untrack and remove unedited files (preserves local edits unless `--force`) |
| `stack sync [--restore] [--dry-run]` | Sync and restore missing imported files from `stack.toml` |
| `stack restore [id] [--dry-run]` | Restore missing imported files without overwriting edits |
| `stack gitignore` | Refresh the managed `# >>> stack managed >>>` block in `.gitignore` |

### Repository, curation & GitHub auth

| Command | Description |
| --- | --- |
| `stack repo init <dir>` | Scaffold a standalone stack repository with starter skill, preset, and commit |
| `stack repo connect <target> [--dir <path>]` | Clone or link an existing local or GitHub stack repository |
| `stack repo pull` | Fast-forward pull (`git pull --ff-only`) |
| `stack repo info` | Show configured stack path, remote, and entry counts |
| `stack repo curate <source> [--kind] [--name] [--summary] [--tags]` | Curate a marketplace item into the stack repo (`--dry-run`) |
| `stack repo update-entry <id> [--summary] [--tags] [--status]` | Update an entry's metadata (`active`, `experimental`, `deprecated`) |
| `stack repo remove-entry <id>` | Remove an entry from the stack repo |
| `stack repo publish [--message] [--body] [--branch] [--pr] [--draft]` | Commit and push or open a pull request for stack edits |
| `stack auth status` | Show GitHub identity, role, branch protection rules, and recommended workflow |

### External marketplaces

```bash
# Add Vercel's skills.sh directory (all-time, /trending, /hot, or /<owner>)
stack marketplace add skillssh https://skills.sh

# Add a Claude Skills marketplace or GitHub skills repo
stack marketplace add anthropic anthropics/skills --type claude-skills

# Add a shadcn/ui registry
stack marketplace add shadcn https://ui.shadcn.com/r --type shadcn

stack marketplace list
stack marketplace search react
stack marketplace install skillssh:find-skills
stack marketplace install https://skills.sh/vercel-labs/skills/find-skills
stack marketplace install vercel-labs/agent-skills@vercel-react-best-practices
stack marketplace install shadcn:button
stack marketplace install anthropic:pdf
stack marketplace remove anthropic
```

### T3 Code integration

```bash
stack t3 status
stack t3 register --title "My Project"
stack t3 inject skill/starter --new --prompt "Follow this workflow" --inline
stack t3 sync-worktrees
```

### Global options

- `--stack <path>` — override the stack repository path for this command
- `--project <dir>` — target project directory (default: current working directory)
- `--color=auto|always|never` — control ANSI color output
- `--json` — emit machine-readable JSON on `stdout`
- `--help`, `-h` — show root or command help
- `--version`, `-v` — print CLI version

## Agent harnesses (`SKILL.md`)

`npm install -g @escacs/stack-cli`, `install.sh`, and `install.ps1` automatically install the bundled Stack `SKILL.md` into detected agent harnesses (skipping CI, root/`sudo`, or when `STACK_NO_AUTO_SKILL=1`). Package managers that skip `postinstall` (`pnpm`, `bun`, `yarn`) can run `stack skill install` once.

| Harness ID | Name | Skill path |
| --- | --- | --- |
| `claude` | Claude Code | `~/.claude/skills/stack/SKILL.md` |
| `agents` | Universal Agents | `~/.agents/skills/stack/SKILL.md` |
| `codex` | Codex | `~/.codex/skills/stack/SKILL.md` |
| `cursor` | Cursor | `~/.cursor/skills/stack/SKILL.md` |
| `opencode` | OpenCode | `~/.config/opencode/skills/stack/SKILL.md` |
| `gemini` | Antigravity / Gemini | `~/.gemini/antigravity/skills/stack/SKILL.md` |
| `windsurf` | Windsurf | `~/.codeium/windsurf/skills/stack/SKILL.md` |

Commands:

```bash
stack skill status
stack skill install          # Install into detected harnesses (never overwrites edited copies)
stack skill install --all    # Also ensure ~/.claude and ~/.agents
stack skill install --harness codex
stack skill install --force  # Overwrite user-modified SKILL.md files
stack skill uninstall
```

Stack records a `.stack-skill-hash` sidecar next to each installed `SKILL.md` and preserves any file you customized locally unless `--force` is passed.

## `--json` contract & exit codes

Every command accepts `--json` and writes a single JSON object to `stdout`. On failure with `--json`, `stdout` receives:

```json
{
  "ok": false,
  "error": "Human-readable error message",
  "code": 1
}
```

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success |
| `1` | General runtime or command error |
| `2` | Invalid arguments or usage error |
| `3` | File collision or merge conflict |
| `4` | Entry, preset, marketplace, or target not found |
| `77` | Insufficient repository permissions (`Forbidden`) |

## Network & terminal safety

- Marketplace fetches require `https://` (`http://` is permitted only for `localhost` / `127.0.0.1`), time out after 15 s, and enforce a 10 MB response cap.
- `GITHUB_TOKEN` (or `GH_TOKEN`) is sent as a bearer token only to `api.github.com` and `raw.githubusercontent.com`.
- Human-readable output strips ANSI escape and control characters from external catalog, marketplace, and git strings; `--json` emits raw structured data.

## Stack path resolution

Stack resolves the repository path in this order:

1. `--stack <path>`
2. `STACK_DIR`
3. `ESCACS_STACK`
4. `stackPath` in `~/.config/stack/config.json` (or `$XDG_CONFIG_HOME/stack/config.json`)
5. `~/stack`
6. `~/escacs/stack`

If `<stack>/tools/stack/cli.mjs` is present, catalog and project commands automatically delegate to it; otherwise `@escacs/stack-cli` runs natively on any standard stack repository.
