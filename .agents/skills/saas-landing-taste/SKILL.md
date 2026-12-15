---
name: saas-landing-taste
description: Method for designing and building high-craft landing pages for SaaS products, developer tools, CLIs, desktop apps, APIs and AI/agent products. Use when asked to build, redesign, restyle, critique or polish a product landing page, launch page, homepage, marketing site, pricing or closing section, OG/social card, or AI search / llms.txt optimization, or when a page "looks generic", "looks templated" or "looks AI-made". Runs a creative brief and direction picker over measured real-world archetypes (T3 Code, Linear, Vercel, Anthropic, Cursor, Raycast, Ghostty, Resend, Zed), holds a fixed craft floor, optimizes for SEO and AI Search (AEO/GEO), and ends with a scored self-critique gate. Composes cleanly without overwriting upstream brand exploration, stylized/design-system skills, mockups, unslop, or model-management/orchestration skills (such as hillclimb).
---

# saas-landing-taste

This skill is a method, not a look. It turns a product's real proof into a page through a written brief, a picked direction, named archetypes, a build and a scored critique. The archetypes in `references/` are measured from live sites so you can pick and remix them with numbers instead of adjectives. None of them is a house style.

## 1. House rules (these win over everything below)

1. **The real product is the hero object.** Show its real UI, CLI output, diff, API response or artifact. Never a generic dashboard, never an abstract illustration standing in for the product.
2. **Nothing invented.** No logos, quotes, star counts, user counts, ratings or benchmarks that are not real and verifiable. With no proof, show a strip of plain facts from the brief (license, platforms, version) or show nothing.
3. **One bold move per page.** One dramatic element (a huge serif word, a live sandbox, an ASCII animation, a full-bleed stage). Everything else stays quiet.
4. **The craft floor (§5) is not negotiable.** Creative freedom (§6) never buys an exception.
5. **Every default from the calibration list (§7) is justified in writing or replaced.**
6. **The user's explicit words and named references beat this skill.** Then upstream artifacts, in the precedence order of §2.
7. **Copy is plain.** The h1 names the category or the job. Buttons are verb + object. No exclamation marks, no buzzwords.
8. **Brand names are a quality bar, not a costume.** Copy how a reference is built (structure, ratios, restraint). Never copy its words, assets, logo, or signature effect verbatim.
9. **Zero redundant narration.** Every fact appears once. Never write a caption above or below a screenshot, tab bar, or live UI that narrates what the artifact already shows. Cap non-artifact marketing copy to ≤ 350 words on a launch page (≤ 500 for editorial).

## 2. Pick the mode: interoperable or standalone

Before designing anything, look for upstream design work in the session and workspace.

| Look for | Typical location | What it gives you |
|---|---|---|
| Brand exploration output (direction board, chosen concept, mark sheet) | scratch/artifact folders, `brand/`, `.taste/`, chat history | Character, world, palette, type, logo |
| Mockup maker output (HTML/PNG mockups, frozen winner, `A1/A2` hillclimb notes) | scratch folders, `mockups/`, artifacts | Layout, section order, component shapes |
| Design tokens or a style entry | `tokens.css`, `styles/*/tokens.css`, root `DESIGN.md` or `.taste/DESIGN.md`, Tailwind config, `theme.ts` | Exact color, type, radius, motion values |
| `unslop` 5-line Direction contract or audit | chat, `DIRECTION.md`, PR notes | Product, Character, World, Moments, Signature |
| A per-project brief from an earlier run | `.taste/brief.md`, `.taste/plan.md`, `.taste/history.json`, `.taste/DESIGN.md` | Product facts, past directions to avoid, user corrections recorded as rules |

**Precedence when sources disagree:** user's explicit words > **Brand Exploration** > **Mockup Maker** > **saas-landing-taste** > **`unslop` audit**.

- **Interoperable mode** (any upstream artifact or co-active skill found): lock every value the upstream work decided. Map its layout onto archetype IDs from `references/` so you inherit their measured specs for the parts it left open. Run only the steps the upstream work skipped. Never re-pick a palette or typeface that brand exploration or a stylized design-system skill already chose. Use `unslop` as a final audit pass, not as a direction source, unless nothing else exists.
- **Co-active skill boundaries (never overwrite what another skill owns):**
  - *Stylized / visual-system skills* (brand systems, custom theme skills, `unslop`): honor their palette, type, surface and visual voice verbatim; contribute landing-page architecture, proof rhythm, SEO/AEO and the craft floor.
  - *Model-management & orchestration skills* (e.g. `hillclimb`, swarm/worker routers, multi-agent organizers): **never** override which model, provider, subagent topology or optimization loop to run. Defer all model selection, delegation routing and iteration cadence to that skill; supply only the landing-page brief, archetype picks, asset contracts and critique rubric as its build/scoring specification.
  - *Effects & motion passover (`web-effects-craft`):* companion second-pass skill for WebGL/WebGPU shaders, Paper Shaders, GSAP/Motion/Lenis choreography, React Bits, or bespoke motion polish. Lock layout, copy, proof and the craft floor here first, then hand off to `web-effects-craft`.
- **Standalone mode** (nothing found): run the full 5-step picker in §3.

Either way, write decisions to `.taste/plan.md` in the project (create `.taste/` if missing) so later runs and other skills can read them. Keep `.taste/` at the project root, outside `public/`, `dist/` and any other deployed output.

## 3. Standalone: the Creative Brief & Direction Picker

### Step 1. Product & Proof Inventory

Read the README, `package.json`/`Cargo.toml`/`pyproject.toml`, CLI `--help`, docs, existing screenshots, release notes and the repo's license. Infer first. Ask the user only for gaps that change the design.

Write `.taste/brief.md`:

```md
# Brief
Product:        <name>, <category noun in plain words>
Buyer:          <who installs or pays; their seniority>
One action:     <the single thing a visitor should do: download, install, sign up, try>
One memory:     <the one thing a visitor should remember tomorrow>
Platforms:      <macOS / Linux / Windows / web / CLI / API>
Pricing/license:<MIT / free / paid tiers with real numbers>
Competitors:    <2-3 names to look different from>
Constraints:    <framework, existing brand, deadline, light/dark requirement>
## Proof inventory (mark each: have / can make / none)
- Real UI screenshots @2x:          
- UI dense enough to rebuild in DOM: 
- CLI output / install command:      
- Diffs, PRs, payloads, API responses:
- Real numbers (stars, downloads, ms, MB):
- Real public quotes with links:     
- Real customer logos with permission:
- Something tryable in under 5 s:    
## World (12 nouns, materials, artifacts, vernacular from the product's domain)
```

The proof inventory decides the hero. The world list decides the metaphor and the signature move.

### Step 2. Pick surface + type pairing

1. Shortlist **3** surface archetypes from `references/visual-systems-and-motion.md` (SURF-1 to SURF-7). When starting a new direction, skip any surface already listed in `.taste/history.json`. A polish pass on the current direction keeps its surface. The file is one JSON array on one line: `[{"date":"YYYY-MM-DD","surface":"SURF-x","hero":"HERO-x","direction":"..."}]`.
2. Score each 1-5 for fit against Buyer, World and One memory. Pick the winner and write one sentence on why it beats the other two.
3. Pick a type pairing from the verified pairings table in the same file. Use a free substitute when the original is licensed. **Category rule for one-shots:** modern SaaS apps, dev tools, CLIs, and AI products default to crisp geometric/neo-grotesque sans-serif display (Inter, Geist, Switzer, Satoshi, system) at tight 1–2 line hero framing. Reserve serif display (Newsreader, IBM Plex Serif, Instrument Serif) strictly for editorial, research, publishing, or explicitly requested warm-editorial brands — never auto-deal a serif onto a CLI or SaaS app just to feel "different".
4. Derive the accent (if any) from a World artifact, not from "brand blue". Write 4-6 hex/oklch values: canvas, sheet, ink, muted ink, hairline, accent.
5. Name **one concrete domain-native material cue** from the World list (e.g. archival paper & ruled hairlines, matte chassis & micro LED slit, atmospheric horizon plate behind crisp chrome) and apply it to at least one interactive surface without adding canvas chroma > 0.02.
6. **Upfront effects decision (design around it, don't bolt it on):** if the user hasn't already stated whether they want shaders, physics, liquid/glass surfaces, or bespoke motion, ask once before locking Step 3 (*"Include a `web-effects-craft` signature effects layer?"*). When **yes**, load `web-effects-craft` *now* so the hero framing, surface contrast, and interactive slots are architected around the signature effect from the start.

### Step 3. Pick section archetypes & site routes

A real product website is more than one landing page. Before wireframing, list the **essential site routes** in `.taste/plan.md` so every primary nav and footer destination resolves to a real, matching page (shared header, footer, CSS tokens, theme toggle, and `sitemap.xml` entries):
- `/` — Main landing page
- `/download/` (or `/downloads/`) — Dedicated installers page whenever the product ships desktop/mobile binaries or multiple CLI channels (OS matrix, direct links, verification/requirements, package managers)
- `/docs/` or `/cli/` — Quickstart, core commands/API, or integration guide when no external docs site exists
- `/pricing/` — Dedicated pricing & FAQ page when the product has paid tiers
- `/changelog/` — Release notes when version history is part of the proof

For the main landing page (`/`), pick exactly one archetype ID per slot (the Stage slot may be `none` or a pair) and sketch the page as an ASCII wireframe in `.taste/plan.md`.

| Slot | Pick from | File |
|---|---|---|
| Header | NAV-1 to NAV-5 | `headers-and-navigation.md` |
| Hero | HERO-1 to HERO-6 | `heroes-and-stages.md` |
| Stage | STAGE-1 to STAGE-6, `none`, or a pair (e.g. STAGE-6 + STAGE-5) | `heroes-and-stages.md` |
| Proof / Features (2-4 sections) | SEC-1 to SEC-12 | `sections-and-proof.md` |
| Closing CTA | CTA-1 to CTA-5 | `footers-and-ctas.md` |
| Footer | FOOT-1 to FOOT-5 | `footers-and-ctas.md` |

Composition rules:
- No section archetype twice on one page. At most one contrasting ground band, meaning one section that inverts the theme (a dark band on a light page or a light band on a dark page). Tonal surface steps within one theme, such as Anthropic's ivory 100/150/200 or Zed's cream to sand, do not count.
- **Minimalist SaaS hero (3-beat ceiling):** keep the hero radically clean — (1) tight 1–2 line H1 (4–8 words, never wrapping to 4 lines in a cramped split column), (2) one plain sentence (≤ 18 words, no inline code pills), and (3) **one** action row (either 1 primary button + 1 quiet link, or 1 single-line install command). Never stack a button row *and* a boxed multi-tab CLI widget *and* a multi-line disclaimer paragraph all above the product stage; put full OS/CLI channel matrices on `/download/`.
- **Ruthless header minimalism:** mark/wordmark on the left, **3–4 quiet links max**, and **at most 1 right-side action** (1 CTA button or 1 icon). Never crowd the header with a version pill + theme toggle + GitHub icon + button all at once; move version chips and secondary theme toggles to the footer or `/download/`.
- **Full-page coherence (no "One Gorgeous Screen" trap):** carry the hero's material and spatial language through sections 2–4 rather than dropping into generic symmetric cards; use at least two distinct spatial silhouettes below the hero with zero consecutive identical grid shapes.
- Choose the hero by the proof you have: a great screenshot → HERO-1; dense UI rebuildable in DOM → HERO-2; a tryable action → HERO-3 or HERO-6; mission or brand as product → HERO-4; terminal or native medium → HERO-5.
- Name the one bold move and which section owns it.

**Distinctness review (mandatory before building).** Answer both in the plan, then revise anything that fails:
- *Swap test:* would this plan still work for a competitor if you changed the logo?
- *Generic-prompt test:* what would you produce for "a landing page for a dev tool"? Any part of your plan that matches that answer must be justified by the brief or changed.

### Step 4. Pick the visual asset strategy

Check what you can actually produce in this session, then pick tiers from `references/visual-assets-and-media.md`:

| Tier | Use when | Capability needed |
|---|---|---|
| T1 Real product (screenshots, video, live DOM UI) | Product UI or CLI exists | Screenshot tool or the running app; HTML for DOM rebuilds |
| T2 Image generation | You need an editorial world, material backdrop, single object, or OG art layer | An image model tool (e.g. `image-generator`, Imagen, GPT-Image) |
| T3 Vector/Canvas subagent | Diagrams, brand marks, icons, glyph/dither canvas | Ability to spawn a subagent, or do it yourself under the same contract |
| T4 Typographic artifacts (terminal, diff, specimen, dotted-leader spec) | Always available; best when proof is textual | None |

T1 leads whenever it exists. T2 never renders UI, text, logos or real people. If no image tool is present, do not fake T2 with CSS blobs; fall back to T4.

### Step 5. Build, then pass the self-critique gate

1. Write tokens first (CSS custom properties for each shipped theme, both when shipping both themes), then layout, then content, then motion.
2. Apply the craft floor (§5) as you go, not at the end.
3. Add `<head>`, JSON-LD (with `sameAs` entity links), OG card, AI Search (AEO/GEO) extractability and `/llms.txt` from `references/seo-geo-and-performance.md`.
4. Screenshot at **1440, 1024, 768 and 390** wide, in each shipped theme (light and dark when shipping both themes). Look at every screenshot yourself.
5. Score with the 8-dimension rubric in `references/anti-slop-and-critique.md`. **Ship gate: total ≥ 26/32, no dimension ≤ 1, zero P0 findings.**
6. Fix P0 and P1 findings, do one "remove one accessory" pass, re-shoot, re-score.
7. Append the direction, hero and surface IDs to `.taste/history.json` in the shape from Step 2. Record user corrections as rules with reasons in `.taste/DESIGN.md`, which §2 reads on the next run.
8. **Fallback effects offer:** if effects were not decided up front in Step 2 (and the user didn't ask for zero effects), offer one concise follow-up question once the base site passes the ship gate (*"Would you like to add a `web-effects-craft` pass?"*).

## 4. What every site ships

- All essential routes from Step 3 (e.g. `/`, `/download/`, `/cli/` or `/docs/`, `/pricing/` when paid) sharing one token sheet, header, footer, and theme toggle — zero dead internal links.
- One `<h1>` per page, landmarks, skip link, a working theme (light, dark, or both with instant swap).
- Primary CTA reachable in the first viewport at 390 px. Secondary path (docs, GitHub, install command) next to it.
- The real product visible in the first or second viewport.
- `<head>` complete on every route, JSON-LD `@graph`, a 1200×630 OG image, `/robots.txt`, `/sitemap.xml` (listing every canonical HTML route), `/llms.txt`.
- `.taste/plan.md` with brief summary, site map, picked IDs, distinctness answers and the final rubric score.

## 5. Fixed craft floor (non-negotiable)

**Layout**
- No horizontal scroll at 390 px. Equal left/right container edges. Content column has one max width per page (pick 1120-1240 px for app-led pages, up to 1512 px for architectural grids).
- Section padding comes from one scale (e.g. 80 / 96 / 128 px desktop, about 60% of that on mobile). No ad-hoc gaps.
- 4 px base for layout; component padding may step by 2 px.
- `scroll-margin-top` on every anchored section equals header height + 16 px.

**Type**
- Max two families plus one mono. Mono only for commands, paths, code, keys, diffs and versions, except when SURF-7 (Terminal Mono Catalog) is the chosen surface.
- Display line-height 1.0-1.1, body 1.5-1.6, measure 56-72ch. `text-wrap: balance` on headings, `pretty` on paragraphs.
- Display tracking tightens with size: about −0.02em at 32 px to −0.04em at 72 px+ (light serifs need less).
- `font-variant-numeric: tabular-nums` on every number that sits in a row, counter, price or benchmark.
- Body text 15-18 px on desktop (14 px floor only for dense UI replicas); nothing readable below 11 px.

**Color**
- Body text contrast ≥ 4.5:1, large text and UI glyphs ≥ 3:1, in each shipped theme (both, when shipping both themes).
- At most one chromatic accent, used for the primary CTA, focus and active states. Semantic green/red only for real diffs and status.
- Hairlines and fills are alphas of the ink (6-14%), so they stay coherent on every ground.
- `color-scheme` and `<meta name="theme-color">` match the active canvas.

**Interaction**
- Visible `:focus-visible` on every interactive element. Never `outline: none` without a replacement.
- Hit targets ≥ 44 px on touch (`@media (pointer: coarse)`). Icon-only buttons carry `aria-label`.
- Copy buttons show a confirmed state ("Copied") for about 1.5 s and announce it via `aria-live="polite"`.
- Theme switch is instant: suppress transitions for one frame.
- Decorative layers get `pointer-events: none` and `aria-hidden="true"`.

**Motion**
- Animate `transform`, `opacity`, `filter` and `clip-path`. Hover and state changes may also transition `color`, `background-color` and `border-color` at ≤ 200 ms. Never animate layout properties (`width`, `height`, `top`, `left`, `margin`, `padding`). Never `transition: all`.
- UI transitions 100-300 ms with ease-out (`cubic-bezier(.23,1,.32,1)` or similar). Never `ease-in` for entrances. Never start from `scale(0)`.
- One orchestrated load moment (the hero stagger). No fade-up on every section. No scroll-jacking.
- Everything honors `prefers-reduced-motion: reduce` by freezing on the most informative frame. Loops over 5 s get a pause control.

**Performance**
- LCP < 1.2 s target (≤ 2.5 s hard limit), CLS = 0.00, INP < 50 ms target.
- Critical path (HTML + critical CSS + JS) < 100 KB gzipped. JS `defer` or `type="module"`.
- Every image, video and frame has `width`/`height` or `aspect-ratio`. Hero image `fetchpriority="high"`, never `loading="lazy"`.
- Self-hosted WOFF2, preload at most 2 files, `font-display: swap` with metric-override fallbacks.

**Copy**
- Zero redundant narration: every fact appears once. Never write a caption above or below a screenshot, tab bar, or live UI that narrates what the artifact already shows, and never repeat the same claim across eyebrow, h1, and subhead.
- Non-artifact marketing copy ≤ 350 words on a launch page (≤ 500 for editorial); section subheads ≤ 1 sentence (≤ 20 words); feature blurbs ≤ 1 clause (≤ 14 words).

**Honesty**
- No fake proof, fake urgency, email gates on docs/pricing/binaries, pre-checked boxes, exit-intent popups or chat widgets covering content.
- JSON-LD only describes what is visible on the page.

## 6. Creative freedom zones (invent for this product)

| Zone | You decide | Write down | Guardrail |
|---|---|---|---|
| World and metaphor | One physical reference (terminal, specimen sheet, dictionary page, blueprint, ledger, workbench) | The 12-noun world list and the pick | Comes from the product's domain, not from "modern SaaS" |
| Signature move | The one bold element and its section | Why it fits One memory | Exactly one per page |
| Surface | Canvas ramp, light/dark default, contrast band | Fit scores of the 3-way shortlist | Neutral or ink-tinted surfaces; no chroma above 0.02 on canvas |
| Accent | Hue, or none | The World artifact it comes from | One meaning only |
| Type | Families, display weight (340 to 600), serif or sans display | Pairing and why | Verified pairing or a justified substitute |
| Archetypes | One per slot, and remixes across archetypes | IDs + remix notes | Composition rules in §3 Step 3 |
| Copy voice | Dry, warm, self-aware, institutional | Two sample lines | Plain words; humor once at most |
| Motion moment | What the hero stagger reveals; one micro-demo | Timings | §5 motion floor |
| Assets | Tier mix | Tier per slot | Tier rules in visual-assets file |

## 7. Calibration: defaults to check (not ban)

Clean sans-serif display and calm dark/light surfaces are *good* defaults for SaaS — never flee into awkward serifs or cramped split layouts just to avoid them. Check these only when they turn into generic template habits, and justify or replace them in `.taste/plan.md`:

- Unjustified purple/indigo glow accents on `#09090b` when the product has its own domain color or belongs on light paper/alabaster.
- Hairline bento grid of 3 equal icon-top cards.
- Monospace for non-code labels; middle-dot meta strings (`v1.0 · Open Source · MIT`) above the h1.
- Uppercase, widely tracked eyebrow above every h2.
- Pseudo-SaaS hero clutter (stacking CTA buttons + multi-tab install box + disclaimer microcopy above the product stage) or widget-crowded headers (version pill + theme icon + social icon + CTA).
- Purple-to-blue gradients, glow orbs, gradient text.
- Three equal feature cards with icon tiles.
- Parallel-couplet headlines ("Fast for people. Built for agents.").
- Fade-up on scroll for every section.
- A macOS window frame around something that is not a macOS app.

Allowed exceptions from real systems: a heavy weight (800-900) only for one serif display word used once; an uppercase eyebrow only with a hairline-dash prefix (32 × 1 px) and at most twice per page.

## 8. Progressive-disclosure reference index

Load only what the current decision needs. Each reference stands alone.

| Decision or task | Load |
|---|---|
| Choosing or building the header, mobile menu, theme toggle, ⌘K hint | `references/headers-and-navigation.md` |
| Choosing the hero, h1 anatomy, product stage, screenshot/video framing | `references/heroes-and-stages.md` |
| Feature, proof, integration, CLI/diff, testimonial, pricing, FAQ, comparison, security sections | `references/sections-and-proof.md` |
| Closing CTA and footer | `references/footers-and-ctas.md` |
| Surface palette, type pairing, scale, radii, shadows, motion physics, light/dark | `references/visual-systems-and-motion.md` |
| Screenshots, image generation prompts, SVG/canvas subagent briefs, OG art | `references/visual-assets-and-media.md` |
| `<head>`, JSON-LD, OG/X card, `llms.txt`, robots, sitemap, Core Web Vitals, conversion ethics | `references/seo-geo-and-performance.md` |
| Slop blacklist, scoring rubric, ship gate, pairing with other design skills | `references/anti-slop-and-critique.md` |
| WebGL/WebGPU shaders, Paper Shaders, GSAP/Motion/Lenis choreography, React Bits, bespoke motion polish | Companion skill: `web-effects-craft` (second pass after locking layout & craft floor) |

Typical load order for a standalone run: Step 2 → visual-systems; Step 3 → headers, heroes, sections, footers; Step 4 → visual-assets; Step 5 → seo-geo, then anti-slop.

## 9. Quick recipes (starting points, remix before use)

- **OSS CLI + desktop app:** NAV-1 (version chip) · SURF-1 or SURF-7 · HERO-1 with install bar · STAGE-1 · SEC-1 integration strip with real login commands · SEC-5 human vs `--json` + diff · CTA-5 · FOOT-1.
- **Warm agent or AI writing tool:** NAV-5 · SURF-4 · HERO-4 light serif at 340-400 · STAGE-4 light terminal · SEC-4 essays with one slate band · CTA-4 at weight 400 · FOOT-4.
- **Infra platform:** NAV-3 · SURF-3 · HERO-3 regular-weight h1 with try-it object · STAGE-6 · SEC-3 zigzag + bottom-left bento · CTA-3 · FOOT-3.
- **Dense team app:** NAV-2 · SURF-2 · HERO-2 two-tone + DOM rebuild · STAGE-2 · SEC-2 lifecycle rows with inline quotes · CTA-2 · FOOT-2.
- **Native utility or terminal:** NAV-4 or NAV-1 · SURF-1 · HERO-5 artifact-first · STAGE-4 dark · SEC-7 short declaratives · SEC-6 benchmarks · CTA-1 · FOOT-5.
- **API or email/infra SDK:** NAV-2 · SURF-1 · HERO-6 sandbox with pre-filled payload · STAGE-6 + STAGE-5 · SEC-5 · SEC-9 pricing · CTA-3 · FOOT-3.

These recipes use the middle-dot as list notation inside this skill only. Do not ship it as a decorative eyebrow or meta string above the h1 (rule C6). Legal footer separators and compact PR metadata may use it.
