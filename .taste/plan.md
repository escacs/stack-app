# Plan (standalone mode; user named the direction explicitly)

Surface: SURF-1 obsidian (dark default) + SURF-6 alabaster light. Chosen because the user named it and the
screenshots (light alabaster app UI) glow on true black. Shortlist scores: SURF-1 5, SURF-6 4, SURF-7 3.
Type: Inter Variable 600 + JetBrains Mono, chosen because the desktop app itself ships these two
(@fontsource-variable/inter, jetbrains-mono), so the page speaks the product's own type.
Accent: none as a hue for CTA. Primary button is inverted ink, the app's own "obsidian primary button".
Blue (#6ea0ff dark / #1e62e0 light) only for focus and the active tab indicator. Green/red only in the diff.

Slots: NAV-1 (version chip v0.3.0 + theme toggle + GitHub) · HERO-1 + HERO-5 install bar · STAGE-1 with
STAGE-5 tablist (4 real screenshots) · SEC-1 harness strip (8 cells: 7 harnesses + install command) ·
SEC-2 two-tone rows (CLI human/--json, diff + PR + publish workflow table, open org + marketplaces, T3 Code) ·
CTA-1 · FOOT-1.
Bold move: the full-width screenshot stage (STAGE-1). Everything else quiet.

Wireframe
[mark stack ........ Features CLI Docs  v0.3.0  ◐  GitHub]
            A shared catalog for agent
            skills and UI components
        sub: one repo, desktop app, --json CLI
        [Download for Linux]  Read the CLI docs ↗
        [curl|npm|npx|brew  $ command        Copy]
 [Home | Catalog | Entry detail | Changes & PRs]
 [=============== 1180px screenshot ===============]
 two-tone h2 + 4x2 hairline strip of harnesses
 row: text | terminal (Human / --json)
 row: diff + PR card | text + workflow table
 row: text | marketplace commands
 row: T3 Code commands
            closer h2 + two buttons
 [mark © escacs · MIT ............ links]

Calibration defaults used, with reasons
- Near-black canvas: chosen because the user asked for SURF-1 obsidian.
- Mono labels: only for commands, paths, versions.
- No eyebrows, no gradients, no icon cards, no section fade-ups.
- Hero grid background: T3-measured, 3% ink, masked. Kept as the one atmospheric effect.

Distinctness
- Swap test: fails for competitors because every section shows Stack's own commands, harness paths,
  screenshots and the GitHub-role publish table.
- Generic-prompt test: generic answer = gradient hero + 3 icon cards + testimonials. None present.

Canonical URL: https://escacs.github.io/stack-app/ is a placeholder; replace when the domain is decided.
