# Closing CTAs and footers

Read when: building the last screen of the page: the closing call to action and the footer.
Summary: five closing CTA archetypes (CTA-1 to CTA-5), five footer archetypes (FOOT-1 to FOOT-5), pairing guidance and rules. `[M]` = measured on the live site; `[derived]` = composed from measured parts.

## Pairing guide

| Closer | Pairs well with | Avoid with |
|---|---|---|
| CTA-1 Centered Display | FOOT-1, FOOT-5 | FOOT-3 (too much weight after a big closer) |
| CTA-2 Subtle-Glow Prefooter | FOOT-2 | FOOT-5 |
| CTA-3 Agent-Native | FOOT-3, FOOT-1 | FOOT-4 |
| CTA-4 Oversized Brand | FOOT-4, FOOT-1 | FOOT-5 (two giant type moments) |
| CTA-5 Install-Command | FOOT-1, FOOT-2 | none |

The closer restates the hero's one action. It never introduces a new offer.

---

## Closing CTAs

Quoted closer lines below are measured patterns only; never reuse them verbatim.

### CTA-1. Centered Display Closer (T3 Code) [M]
```css
.closer { padding: 96px 0; text-align: center; }                 /* 80px under 960px */
.closer h2 { font-size: clamp(40px, 6vw, 72px); font-weight: 600; line-height: 1.05; letter-spacing: -0.03em; text-wrap: balance; }
.closer p { font-size: 18px; line-height: 1.55; max-width: 560px; margin: 16px auto 32px; color: var(--fg-muted); }
.btn-ghost { border: 1px solid #ffffff14; } .btn-ghost:hover { border-color: #ffffff24; background: #ffffff05; }
```
Copy names the frustration the product removes ("Your agents deserve better than a terminal."). Actions: primary (OS-aware download) + ghost ("Other platforms"). Hide the ghost when it is redundant (e.g. `[data-platform=linux]` and Linux is the only other build).

### CTA-2. Subtle-Glow Prefooter (Linear) [M]
Headline `max-width: 16ch`, with `text-shadow: 0 0 2px #ffffff4d` (a glow you notice only when it is gone). One plain claim, not a couplet (e.g. "Plan your next release in one place."; pattern only, never reuse verbatim). Up to four actions in a row (Get started, Talk to sales, Open app, Download): one primary, the rest text or ghost. Under 640px: centered, 38px headline, actions stack.

### CTA-3. Agent-Native Closer (Vercel) [M]
Heading 32 → 48px: "Built by you, or your agents". Actions: primary ("Deploy now" / "Install") + **"Paste to your agent"**: a button that copies a ready onboarding prompt (what the product is, the install command, the docs URL, the `llms.txt` URL). Show the prompt in a collapsed `<details>` so humans can read what they copy.

### CTA-4. Oversized Brand Closer (Framer, Cursor) [M]
Reuse the h1 preset exactly. Framer: GT Walsheim 500, `-0.04em`, line-height 1em ("Your next idea starts here"). Cursor: 3.25 → 4.5rem at weight 400 ("Try Cursor now."). One primary button, nothing else. Generous space: 160px+ above. Works best on warm paper or editorial surfaces.

### CTA-5. Install-Command Closer [derived]
For CLIs and OSS: a short line ("Start in one command.") then the hero's install bar again, same tabs, same remembered choice, plus a text link to docs and GitHub. 64-96px padding. The quietest closer and often the most effective for developers.

**Atmosphere option for any closer (escacs).** A giant glyph or mark behind the closer, set at `font-size: 20rem` in the `--surface` colour (3-6% ink), `aria-hidden`, `pointer-events: none`, clipped by the section with `overflow: hidden`. Use instead of a gradient glow.

---

## Footers

### FOOT-1. One-Row Dev Footer (T3 Code) [M]
```css
.footer { border-top: 1px solid #ffffff14; padding: 40px 0 calc(32px + env(safe-area-inset-bottom)); }
.footer .row { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 20px; font-size: 13px; color: #737373; }
.footer nav { display: flex; flex-wrap: wrap; gap: 20px; }
@media (max-width: 820px) { .footer nav { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px 20px; } }
```
Left: 20px rounded app icon + "© 2026 Company · MIT licensed". Right: GitHub, Discord, Docs, Download, Terms, Privacy, Security. Pick when the site has under ~12 destinations.

### FOOT-2. Multi-Column Etched-Seam Footer (Linear) [M]
Five or six columns (Product, Features, Company, Resources, Connect). Column titles in primary ink at weight 510, `margin-bottom: 12px`; links muted, line-height 1.69. The top edge is a two-line etched seam on dark:
```css
.footer { border-top: 1px solid #ffffff0d; box-shadow: 0 -1px 0 #000; }
```
Under 768px: two columns; under 480px: one column of `<details>` groups.

### FOOT-3. Dense Directory Footer (Vercel) [M]
About nine columns; headers are real `<h2>` at a 14px medium label style in the strongest gray; "New" tags inline next to links. Theme toggle and a status indicator ("All systems normal", linked to the real status page) at the bottom row. Pick for platforms with docs, templates, guides and many products.

### FOOT-4. Mission / Editorial Footer (Anthropic) [M]
Slate theme (`#141413`), nine link groups, a short "Our mission" paragraph block (≤ 60 words), login links, legal line. `margin-block-start: -1px` so it overlaps the previous section's seam cleanly. Pick when the company's purpose is part of the pitch.

### FOOT-5. Oversized Wordmark Footer [derived]
A compact one- or two-row (or 4-column etched-seam) footer, then the wordmark set edge to edge as the last element:
```css
.wordmark { font-size: clamp(64px, 19vw, 280px); line-height: .8; letter-spacing: -0.05em; font-weight: 600;
  color: color-mix(in oklab, var(--fg) 8%, transparent); margin: 48px 0 -0.12em; user-select: none; }
```
Size it so the wordmark spans the content column exactly (tune `vw` once, then lock). `aria-hidden="true"`; the real name is in the legal line.

**Architectural outlined variant (high-craft default for dev tools):**
- Extract the real display font's vector paths with tight tracking (`-0.05em`), merge overlapping glyph paths so internal strokes never cross, and render a fixed-aspect SVG (`fill: transparent; stroke: var(--border-strong); stroke-width: 1.25`) so there is zero layout shift.
- Optional `web-effects-craft` pass: layer an identical second SVG on top stroked in `var(--fg)` clipped by a pointer-following CSS `mask-image: radial-gradient(...)` (updated via single rAF on fine pointers only). Under `prefers-reduced-motion`, touch (`pointer: coarse`), or `forced-colors`, render only the clean static etched outline.
- Keep the footer on flat `var(--bg)` separated by an etched top seam (`border-top: 1px solid var(--border)` + 1px inset highlight) rather than a subtle bg gradient that bands in light mode. Pick for native utilities and brand-led launches. Do not pair with an oversized closer.

---

## Rules for every footer

- Legal line: ©, company, license when OSS. Year is generated at build.
- Links are real destinations. No dead "Careers" or "Blog" links.
- Social links as text or 16px monochrome marks with `aria-label`.
- Newsletter field only if there is a real newsletter; no pre-checked boxes; one field + one button.
- Footer text ≥ 13px and ≥ 4.5:1.
- No back-to-top button on pages under 6 screens.
