---
name: stack
description: Use the `stack` CLI (`@escacs/stack-cli`) whenever the user mentions "stack", `stack.toml`, reusable skills, components, styles, presets, external marketplaces (skills.sh by Vercel, Claude Skills, shadcn/ui registries, GitHub skill repos), or T3 Code worktree syncing and thread injection. Always prefer `--json` for structured machine-readable output.
---

# `stack` CLI Reference

`stack` manages reusable skills, components, styles, presets, external marketplaces, and T3 Code worktrees via `stack.toml`.

## Core Principles for Agents
1. **Always pass `--json`** when inspecting state or parsing results; on errors, `--json` emits `{"ok":false,"error":"...","code":1}` on stdout with a non-zero exit code (without `--json`, plain-text errors go to stderr).
2. **Binary fallbacks**: if Haskell `stack` is installed on `PATH` and shadows this CLI, invoke `stack-cli` or `npx @escacs/stack-cli` instead.
3. **Dry-run before mutating** when unsure about file collisions (`stack import <id> --dry-run --json`, `stack update --dry-run --json`).
4. **Never delete locally edited files** without explicit user confirmation (`stack remove <id>` protects edited files by default; `--force` overrides).
5. **Sync after switching worktrees**: run `stack sync --json` or `stack t3 sync-worktrees --json`.

## Command Cheatsheet

### Catalog Discovery
```bash
stack list [--kind skill|component|style|worker|template|library] --json
stack search "<query>" [--kind <kind>] --json
stack show <id> --json
stack path <id> --json
```

### Project Lifecycle (`stack.toml`)
```bash
stack init --json
stack import <id> [--to <dir>] [--ref <git-ref>] [--dry-run] [--force] --json
stack status --json
stack update [id] [--dry-run] [--keep-mine | --take-upstream] --json
stack remove <id> [--force] --json
stack sync [--restore] [--dry-run] --json
```

### Presets
```bash
stack preset list --json
stack preset show <name> --json
stack preset apply <name> [--dry-run] [--force] --json
```

### Stack Repository Management & Curation
```bash
stack repo init <dir> --json
stack repo connect <url-or-owner/repo-or-path> [--dir <path>] --json
stack repo pull --json
stack repo info --json
stack repo curate <marketplace-source> [--kind skill|component|style] [--name <slug>] [--summary "<text>"] [--tags a,b] [--dry-run] --json
stack repo update-entry <id> [--summary "<text>"] [--tags a,b] [--status active|experimental|deprecated] --json
stack repo remove-entry <id> --json
stack repo publish [--message "<msg>"] [--pr] --json
```
- Mutating curation commands (`curate`, `update-entry`, `remove-entry`, `publish`) follow GitHub's native repository permissions and branch protection / rulesets (`direct-push`, `pull-request`, `fork-pr`, or exit code `77` if `read-only`).

### GitHub Auth & Permissions
```bash
stack auth status [--stack <dir>] --json
```
- 100% driven by GitHub repository permissions (`admin`, `maintainer`, `contributor`, `reader`, or `local-owner` offline) and default branch protection / repository rulesets.
- Reports `defaultBranch`, `defaultBranchProtected`, `requiresPullRequest`, `requiredApprovals`, `canPushDirect`, `canOpenPr`, `canMerge`, `canManageSettings`, and `recommendedWorkflow` (`direct-push` | `pull-request` | `fork-pr` | `read-only`).
- Pass `--stack <dir>` on any command to target a specific stack checkout without changing global config, or run `stack repo connect <dir>` after `stack repo init <dir>` to make it active.

### External Marketplaces (skills.sh, Claude Skills, shadcn/ui, GitHub)
```bash
stack marketplace list --json
stack marketplace add <name> <url-or-repo> [--type skills.sh|claude-skills|shadcn|github] --json
stack marketplace remove <name> --json
stack marketplace search "<query>" --json
stack marketplace install <source> [--to <dir>] [--dry-run] [--project <dir>] --json
```
- `skills.sh` sources (`https://skills.sh`, `/trending`, `/hot`, `/<owner>`) search the live `skills.sh` directory and install GitHub (`https://skills.sh/<owner>/<repo>/<skill>`, `<owner>/<repo>@<skill>`, `<owner>/<repo>/<skill>`) or well-known (`https://skills.sh/site/<domain>/<skill>`) skills.
- Skills install to `.agents/skills/<name>` (with `.claude/skills/<name>` symlink).
- Components install to `src/components/<name>` (or `--to <dir>`).
- Provenance is recorded in `stack.toml`.

### T3 Code Integration
```bash
stack t3 status [--project <dir>] --json
stack t3 register [--project <dir>] [--title "<title>"] --json
stack t3 inject <id> [--thread <id> | --new] [--prompt "<text>"] [--inline | --workspace] [--worktree <ref>] [--branch <name>] [--provider <p>] [--model <m>] --json
stack t3 sync-worktrees [--project <dir>] --json
```

### Agent Harness Skill Installer
```bash
stack skill status --json
stack skill install [--all] [--harness claude|agents|codex|cursor|opencode|gemini|windsurf] [--force] --json
stack skill uninstall [--harness <name>] --json
```
