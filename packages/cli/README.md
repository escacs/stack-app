# `@escacs/stack-cli`

Standalone, zero-dependency pure Node.js CLI for managing reusable skills, components, styles, presets, external marketplaces, and T3 Code worktrees.

## Requirements
- Node.js `>=22` (zero runtime dependencies; Node built-ins only)

## Installation

```bash
npm install -g @escacs/stack-cli
```

On install, `postinstall` automatically installs the bundled `stack` `SKILL.md` into detected agent harnesses (Claude Code, Universal Agents, Codex, Cursor, OpenCode, Antigravity/Gemini, Windsurf).

To opt out of automatic `postinstall` skill installation, set `STACK_NO_AUTO_SKILL=1`:
```bash
STACK_NO_AUTO_SKILL=1 npm install -g @escacs/stack-cli
```

If Haskell's `stack` binary is already on your `PATH`, use the `stack-cli` alias or `npx @escacs/stack-cli`.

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
stack skill install          # Installs into all detected harnesses
stack skill install --all    # Also ensures ~/.agents and ~/.claude
stack skill uninstall
```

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
