# Visual assets and media

Read when: deciding what fills the hero, stage, sections and OG card; before calling an image model; before briefing an SVG/canvas subagent.
Summary: a capability check, four asset tiers (T1 real product, T2 image generation, T3 vector/canvas subagent, T4 typographic artifacts), a decision matrix, prompt craft with hard bans, a verbatim subagent contract, and delivery budgets.

## 0. Capability check (do this first, write the result in `.taste/plan.md`)

| Question | If yes | If no |
|---|---|---|
| Does the product have UI or CLI output you can capture now (running app, existing screenshots, CLI installed)? | T1 is available and leads | T1 only via DOM rebuild from docs, or skip |
| Is there an image generation tool in this session (`image-generator`, Imagen, GPT-Image or similar)? | T2 available for world, material, object, OG art | Do not imitate T2 with CSS blobs or stock; use T4 |
| Can you spawn a subagent? | Delegate T3 with the contract in §5 | Do T3 yourself under the same contract |
| Is there a headless browser (Playwright, Chromium)? | Render OG cards and screenshots from HTML | Write OG HTML and hand the render step to the user |

## 1. Tier rules

- **T1 leads whenever it exists.** A page for software with no visible product fails the critique gate.
- **T2 supports, never substitutes.** It sets atmosphere behind quiet chrome or makes the OG art layer. It never depicts UI, text, logos, real people, real places or a real physical product the client sells.
- **T3 explains or marks.** Diagrams of real architecture, brand marks, icons, product-native glyph canvases.
- **T4 is always available** and often the best choice for developer products: terminals, diffs, specimens, dotted-leader specs, type-led statements.
- Max one atmospheric effect per page (glyph canvas, dither, grid glow). Zero over body text or photography.
- **Companion effects passover (`web-effects-craft`):** when a product warrants WebGL/WebGPU shaders (`shaders.com`, `@paper-design/shaders-react`, `ogl`, `three`), GSAP/Motion/Lenis choreography, or React Bits, run `web-effects-craft` as a second pass after locking layout and the craft floor. Keep motion budget on **state-driven micro-choreography** (interactive tab/filter/drawer transitions) rather than repetitive scroll fade-ins.

## 2. Decision matrix

| Need | First choice | When | Avoid |
|---|---|---|---|
| Software / dev-tool hero | T1 live DOM replica, or T1 screenshot | Core workflow is visible in UI; text stays sharp at any DPR | Scaled screenshots with unreadable 7px text; fake analytics dashboards |
| Complex native/desktop views | T1 real @2x screenshots in a 1px ring | Re-coding would drift from the real app | Skewed 3D mockups, coloured drop shadows, lorem ipsum |
| How systems connect | T3 precision SVG diagram | Topology, routing, sync, parallel lanes | A screenshot redrawn as SVG; > 12 nodes when a table is clearer |
| Brand atmosphere, world | T2 editorial visual behind quiet chrome | No real photography exists; brief has a physical World | Glowing orbs, nebulas, "AI brain" |
| CLI / API proof | T4 terminal, `--json`, diff | Proof is textual | Images of code (not selectable, not indexable) |
| Social card | T4/T1 composited in HTML, optional T2 backdrop | Always | Model-rendered headline text |
| Integrations | Real third-party marks (simple-icons, vendor press kits), local SVG | Always | Letters in circles, drawn look-alikes |

## 3. T1: Real product

**Screenshots.** Capture at 2x device pixel ratio from the current release, with realistic seeded data (named projects, dated items, plausible numbers). Crop to the region that proves the claim. Remove personal data. Export AVIF/WebP + PNG fallback via `<picture>`; `srcset` 864 → 2360w; hero ≤ 400 KB, others ≤ 250 KB.

**DOM rebuilds.** Build from real component markup or the product's own tokens when available. Keep text ≥ 11px at rendered scale. Animate one row only. Label decorative copies `aria-hidden` and give the region one `aria-label` describing what it shows.

**Video.** Record at 60fps, 2x, cursor visible but smoothed, 8-20 s loop, no title cards. `<video autoplay muted loop playsinline preload="metadata" poster>`, H.264 + AV1/WebM, ≤ 4 MB hero. Pause control; poster under reduced motion.

## 4. T2: Image generation (art direction, not prompting for "nice")

**Rule 0, the grounding sentence.** Before calling the tool, write the subject as one concrete physical sentence from the brief's World list. If it leans on abstractions ("AI brain", "data stream", "futuristic"), rewrite it.

**Seven-part prompt formula, in this order.**
```
[1 Concrete subject] + [2 Physical setting / surface] + [3 Lighting + exact page palette hex]
+ [4 Medium / lens / render style] + [5 Composition + reserved negative space]
+ [6 Exclusions as positive framing] + [7 Native aspect ratio]
```

Request the model's native aspect ratio (`16:9`, `4:3`, `1:1`) and its largest native size, then resize and crop in post-processing to the ship size. Do not ask for raw pixel sizes in the prompt. State exclusions as positive surface framing ("clean, unlabelled matte surface devoid of markings"); put the banned items (text, letters, logos, UI, watermark, grain) in the tool's negative-prompt parameter when it has one, never as a bare "No text, no logos" list in the positive prompt.

| Asset | Native ratio → ship size | Template |
|---|---|---|
| Editorial world scene | 16:9; crop to 16:9 or 21:9, ship ≤ 2880w WebP ≤ 400 KB | "[subject from World] on the right third, [simple environment], [directional natural or studio light] matching canvas [#hex], [35mm architectural photograph / matte studio still / painted background art], calm empty negative space across the upper-left 60% and lower 20% for type and UI, every surface clean, unlabelled and free of signage or printed marks." |
| Material backdrop | 16:9 or 4:3; ship ≤ 2400w WebP ≤ 250 KB | Brushed aluminium: "Macro overhead studio photograph of bead-blasted anodized grey aluminium, subtle linear grain, soft raking light from top-left fading into [#111113] at the edges, calm low-contrast centre, a clean unlabelled surface devoid of markings." Warm paper: "Overhead diffused daylight macro of heavy archival off-white cotton paper [#f5f0e8], subtle weave, shadowless light, a uniform calm blank sheet edge to edge." Obsidian glass: "Dark studio study of smoked obsidian glass edge catching one restrained hairline rim light on matte [#0a0a0a], deep neutral negative space, pure monochrome." |
| Single-object moment | 1:1 or 4:3; ship 1600w WebP ≤ 200 KB | "Single [physical object from World], studio-lit from upper-left with soft contact shadow, on a flat solid [#hex] matching the page surface, tilted 18° seen slightly from above, nothing else in frame, its surfaces plain and unlabelled." The tilt is for non-hero accent objects only; never tilt the primary product stage (S8). Device trick (accent objects only): generate the device straight-on with a flat contrasting screen colour, then overlay real HTML UI and transform both together. |
| OG art layer | 16:9; crop to 1.91:1, ship 1200×630 (2400×1260 source) | Backdrop with the subject in the right 40% and a calm solid-tone left 60%, every surface blank and unlabelled. Typography, mark and hairlines are composited in HTML (see §7). |

**Never generate.**
- Any UI, screenshot, dashboard, code, terminal text, letters, numbers, URLs or logos (models produce fake glyphs; it reads as fraud).
- Real people, staff, customers, or real places presented as the company's.
- A physical product the client actually sells (that needs real photography).
- Glowing orbs, purple/cyan nebulas, liquid chrome blobs, floating 3D cubes, neon circuit boards, holographic brains, robots, isometric SaaS scenes.
- "Film grain", "noise", "paper grain" in the prompt (baked artifacts). Add a static CSS grain tile at 4-10% instead, if at all.

**Integration.** Match the prompt's background hex to `--bg`/`--surface`; dissolve edges with `mask-image: radial-gradient(...)` or a linear fade into `var(--bg)`. A hard-edged rectangle on a mismatched ground is a slop tell. Generate, inspect against the grounding sentence and palette, then rewrite the prompt instead of blind rerolls. Save locally (never hotlink temporary URLs), convert to WebP/AVIF, set `width`/`height`. Provide a light and a dark variant when the image sits on the canvas. `<picture><source media="(prefers-color-scheme: dark)">` follows only the OS setting and ignores a manual `[data-theme]` toggle; when the page ships a theme switcher, swap the variants via CSS (`[data-theme="dark"] .art-light { display: none }`) or JS on `[data-theme]`.

## 5. T3: Vector / canvas subagent contract (pass verbatim)

```md
### Vector / Canvas Subagent Contract
Goal: <one sentence: what the graphic must explain or mark>
Placement: <section, container width at 1440 and 390, light+dark>
Tokens available: --bg --surface --ink --muted --border --accent (no other colours)
Token values (light / dark): --bg <#hex / #hex>, --surface <…>, --ink <…>, --muted <…>, --border <…>, --accent <…>

1. Geometry
   - Integer viewBox: 0 0 24 24 (icons), 0 0 32 32 (marks), 0 0 640 360 (card diagrams), 0 0 1200 520 (section diagrams).
   - 1px structural lines on .5 offsets or shape-rendering="crispEdges"; icons 1.5px stroke; round caps and joins.
   - No path with more than 3 decimal places. No embedded raster. No filters except one blur for a single pulse.
2. Theming
   - Fill/stroke only via var(--token) or currentColor. Zero hardcoded hex.
   - Canvas/WebGL reads tokens with getComputedStyle on mount and re-reads on theme change: a MutationObserver on <html data-theme> plus matchMedia('(prefers-color-scheme: dark)').addEventListener('change', …).
   - specimen.html declares the token values above for both themes so it renders standalone.
3. Accessibility
   - Informative: role="img", <title>, aria-labelledby; labels as real <text> or HTML, 1-3 concrete words ("GitHub PR", "14 ms").
   - Decorative: aria-hidden="true", pointer-events: none.
   - prefers-reduced-motion freezes on the most informative frame. Loops > 5 s ship a pause button.
4. Budget
   - Diagrams ≤ 12 nodes, hub ≤ 8 spokes. Layouts: hub, lanes, fan-in, sync, timeline, tree.
   - One motion: a 2.5-4 s ripple, 0.24-0.5 s stagger per branch, hairline stroke + one accent pulse via stroke-dashoffset; restarts on hover/focus; static under 640px.
   - Canvas DPR ≤ min(devicePixelRatio, 2); pause rAF offscreen (IntersectionObserver) and on visibilitychange.
   - Glyph/dither loops 8-12 fps, mutate a subset of cells per tick, never getImageData inside the loop.
   - ≤ 1 live WebGL context per page, with a static poster fallback.
   - Inline SVG ≤ 8 KB per diagram, ≤ 300 DOM nodes.
5. Deliverables
   - The SVG/JS file, a specimen.html showing it at 1440 and 390 in light and dark, and a 2x PNG of each.
   - Brand marks: a sheet at 16, 20, 32, 64px on light and dark, one colour, no gradient.
6. Bans
   - No blobs, gradient meshes, sparkles, isometric scenes, or decoration that explains nothing.
```

**Product-native glyph canvas (unslop pattern).** Sample a clean hero image into a 6-10px mono grid using characters from the domain: dev tools `. : / { } < > = #`; finance `. : 1 7 4 0 8 $ %`; telemetry `. · : | + ▪`. Pre-bake an offscreen glyph atlas. Dither or halftone variants compute once on load into 2-3 token colours. Software pages only, one per page.

**Review the subagent's output yourself** at 2x in both themes before placing it. Reject anything that fails the contract; do not patch it inline.

## 6. T4: Zero-asset excellence

- **Terminal tile.** Real session, prompt in accent, dim output, ✓ lines, one blinking cursor. Light variant on paper surfaces.
- **Diff.** Unified, `+`/`−` gutters, per-file stats, semantic tints at 12%.
- **Specimen.** A type-led sheet of real items with meaningful indices.
- **Dotted-leader spec.** `<dl>` pairs with ghost-ink leaders, hidden under 640px.
- **Type-led statement.** One large line in the display face with nothing else. The one bold move, at zero bytes.
- **Text marks instead of chrome.** `~ ` section heads, `> ` gutter carets, `#tag`, box-drawing trees.

## 7. OG card composition pipeline

1. Write `og.html` at exactly 1200×630 using the page's tokens and fonts.
2. Layout: safe zone inside 1080×540 (60px horizontal, 45px vertical padding). Top row: mark + wordmark (24-28px) left, quiet metadata right (version or platform). Middle: either a 2-line headline (56-64px, tight tracking) + 1-line subhead (22-24px), or a split: left 52% headline + install command, right 48% a sharp crop of real UI or terminal. Bottom: 1px hairline, plain facts left, domain right.
3. Optional T2 backdrop layer under the type (text-free, subject right 40%).
4. Render with headless Chromium or Satori to PNG, ≤ 300 KB. Version the filename (`og-v2.png`) on every change.
5. Look at it at 100% and at 400px wide (X timeline size). The headline must read at 400px.

## 8. Delivery budgets

| Asset | Budget |
|---|---|
| Hero image | ≤ 400 KB, `fetchpriority="high"`, eager |
| Other images | ≤ 250 KB each, `loading="lazy"` below the fold |
| Total page media | ≤ 2.4 MB excluding video |
| Hero video loop | ≤ 4 MB, poster ≤ 150 KB |
| OG PNG | ≤ 300 KB, 1200×630 |
| Inline SVG diagram | ≤ 8 KB |

Every asset ships with explicit `width`/`height` or `aspect-ratio`, alt text that states what it proves (or empty `alt=""` when decorative), and a local path in the repo.
