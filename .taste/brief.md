# Brief
Product:        Stack (stack-app desktop + @escacs/stack-cli), a shared catalog for agent skills, UI components, styles and templates
Buyer:          Developers and team leads who run coding agents (Claude Code, Codex, Cursor, T3 Code) and want one source of truth
One action:     Install the CLI (curl/npm/npx/brew) or download the Linux desktop app v0.3.0
One memory:     "One Git repo feeds every agent harness; people get a desktop app, agents get --json"
Platforms:      Desktop: Linux (AppImage, deb, rpm). CLI: any OS with Node.js 22+
Pricing/license:Free, MIT
Competitors:    shadcn registry sites, Claude skill marketplaces, dotfile repos
Constraints:    Static deploy, dark default + light toggle, no invented proof
## Proof inventory
- Real UI screenshots @2x: have (home, browse, detail, changes; 2560x1600)
- UI dense enough to rebuild in DOM: partial (diff + PR composer from changes.png)
- CLI output / install command: have (captured `stack list` / `--json` from v0.1.0 against a seeded demo repo; `stack skill status`)
- Diffs, PRs: have (catalog.json diff in changes.png)
- Real numbers: versions only (v0.3.0, cli 0.1.0, 7 harnesses)
- Quotes / logos: none
- Tryable in under 5 s: copy-paste install command
## World
catalog, entry, SKILL.md, stack.toml, harness, worktree, diff, branch, pull request, ruleset, marketplace, registry
