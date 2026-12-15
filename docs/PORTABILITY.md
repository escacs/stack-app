# Portability

Stack is designed to stay **local-first, plain-file, and portable** across machines, operating systems, teams, and AI coding agents — with zero vendor lock-in.

---

## Plain Git, no lock-in

Your stack repository is an ordinary Git repository containing standard folders (`skills/`, `components/`, `styles/`, `presets/`, `workers/`, `templates/`, `libraries/`):

- **Host it anywhere** — GitHub (public or private), a self-hosted Git remote, or a local folder with no remote at all.
- **No hosted database or account lock-in** — Stack never stores your catalog in a proprietary cloud service. GitHub sign-in (`gh`) is optional and only used to check repository permissions or open pull requests on GitHub-hosted stacks.
- **Portable project manifest (`stack.toml`)** — Every project records its imports in a human-readable `stack.toml` file (entry ID, project path, source Git commit SHA, and file hashes). Commit `stack.toml` to share consistent skills and components across your team, or manage it locally per workspace. *(Legacy `stack.lock.json` files are migrated automatically on `stack init`.)*
- **Your project files stand alone** — Imported skills, components, and styles are written as ordinary files inside your project. If you ever stop using Stack, your project files continue to work without any runtime dependency on Stack.

---

## Works across AI coding harnesses

Stack installs skills in standard locations so your workflows follow you across editors and agent CLIs:

- **In projects:** Skills import to `.agents/skills/<name>` and automatically link to `.claude/skills/<name>` so both universal-agent tools and Claude Code find them.
- **Globally (`stack skill install`):** `@escacs/stack-cli` detects installed harnesses and installs the Stack `SKILL.md` into each one (while protecting any copy you customized via `.stack-skill-hash` unless `--force` is passed):

| Agent / Harness | Skill path |
| --- | --- |
| **Claude Code** | `~/.claude/skills/stack/SKILL.md` |
| **Universal Agents** | `~/.agents/skills/stack/SKILL.md` |
| **Codex** | `~/.codex/skills/stack/SKILL.md` |
| **Cursor** | `~/.cursor/skills/stack/SKILL.md` |
| **OpenCode** | `~/.config/opencode/skills/stack/SKILL.md` |
| **Antigravity / Gemini** | `~/.gemini/antigravity/skills/stack/SKILL.md` |
| **Windsurf** | `~/.codeium/windsurf/skills/stack/SKILL.md` |

---

## Cross-platform desktop & CLI

### Desktop app

| OS | Architecture / Baseline | Format |
| --- | --- | --- |
| **macOS** | Apple Silicon (`aarch64`) & Intel (`x86_64`) | `.dmg` |
| **Windows** | Windows 10 / 11 (`x86_64`, WebView2) | `.exe` (per-user NSIS) |
| **Linux** | `x86_64`, **glibc 2.35+** & **WebKitGTK 4.1** (Debian 12+, Ubuntu 22.04+, Fedora 36+, Arch) | AppImage, `.deb`, `.rpm` |

Older Linux distributions that only ship `webkit2gtk-4.0` (such as Ubuntu 20.04 or Debian 11) cannot run the desktop app. Use `@escacs/stack-cli` directly on those systems.

### Zero-dependency CLI

`@escacs/stack-cli` uses only built-in Node.js APIs (`>= 22`) with zero third-party npm dependencies. It runs identically on macOS, Windows, Linux, CI runners, containers, and remote SSH devboxes — with `--json` output and deterministic exit codes for automation.

### Remote machines (SSH & T3 Connect)

In **Settings › Integrations › Remote hosts**, you can pair local Stack workflows with remote machines:

- **SSH remote projects** stream entry files over `ssh` in batch mode using your local SSH agent — no credentials are ever stored in Stack's config.
- **T3 Connect** lists linked remote environments from T3 Code so you can attach remote project paths and push entries across machines.
- **No hardcoded machine paths:** Stack resolves the stack directory via `--stack`, `STACK_DIR` / `ESCACS_STACK`, config settings, and `$HOME` / `USERPROFILE` conventions (respecting `$XDG_CONFIG_HOME` on Unix).
