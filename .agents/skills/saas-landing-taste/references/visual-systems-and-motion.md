# Visual systems and motion

Read when: picking the surface palette and type pairing (Step 2), writing tokens, tuning radii, shadows, light/dark, or motion.
Summary: seven measured surface archetypes (SURF-1 to SURF-7), verified type pairings with free substitutes, type and token rules, optical craft from design engineers (Kowalski, Freiberg, Krehel, Coursey, Ding, Saarinen). `[M]` = measured from live CSS.

## Pick a surface

| Audience / World | Shortlist |
|---|---|
| Hardcore developers, terminal, OSS | SURF-1, SURF-2, SURF-7 |
| Platform or infra buyers | SURF-3, SURF-2 |
| AI or agent tools wanting warmth; research, writing | SURF-4, SURF-5 |
| Studio, editorial, mission-led | SURF-5, SURF-4 |
| Native desktop utilities, productivity apps | SURF-6, SURF-2 |
| Registries, catalogs, CLI-first indexes | SURF-7, SURF-6 |

Score the shortlist 1-5 for fit (Buyer, World, One memory). Log the pick to `.taste/history.json`.

---

## SURF-1. Obsidian True Black (T3 Code) [M]
```css
--bg: #000; --bg-elev: #0a0a0a; --bg-card: #0d0d0d;
--fg: #f5f5f5; --fg-muted: #a3a3a3; --fg-dim: #737373; --fg-faint: #525252;
--border: #ffffff14;  /* 8% */  --border-strong: #ffffff24; /* 14% */
--hover: #ffffff05;  /* to #ffffff08 */
--accent: oklch(.68 .17 264); --cta: oklch(57.1% .21 264); --cta-hover: oklch(62% .2 264);
--ok: oklch(72% .16 150); --warn: oklch(76% .15 75);
--radius: 12px; --radius-sm: 8px; --radius-lg: 16px;
```
Character: OLED black, screenshots glow against it. Risk: the most common AI default; justify with the product's medium (terminal, OLED, dark-only app). Light theme: invert to `#fff` / `#fafafa`, ink `#0a0a0a`, borders `#00000014`.

## SURF-2. Layered Graphite (Linear) [M]
```css
/* levels */ --l0: #08090a; --l1: #0f1011; --l2: #141516; --l3: #191a1b; --marketing: #010102; --panel: #161718;
--bg-2: #1c1c1f; --bg-3: #232326; --bg-4: #28282c;
--border-1: #23252a; --border-2: #34343a; --border-3: #3e3e44; --border-a: #ffffff0d; --border-b: #ffffff14;
--fg-1: #f7f8f8; --fg-2: #d0d6e0; --fg-3: #8a8f98; --fg-4: #62666d; --brand: #5e6ad2;
--btn-bevel: inset 0 0 0 1px #ffffff08, inset 0 1px #ffffff0a, 0 0 0 1px #0009, 0 4px 4px #0000001a;
--ease-out-quint: cubic-bezier(.23,1,.32,1); --ease-out-expo: cubic-bezier(.19,1,.22,1);
/* light */ --l-bg: #fff; --l-bg-2: #f9f8f9; --l-border: #00000014;
```
Character: depth from four close grays, not shadows. Four text levels make two-tone headings native.

## SURF-3. High-Contrast Monochrome (Vercel Geist) [M]
```css
/* light */ --bg-100: #fff; --bg-200: #fafafa; --gray-100: #f2f2f2; --gray-200: #ebebeb; --gray-600: #a8a8a8;
            --gray-700: #8f8f8f; --gray-900: #4d4d4d; --gray-1000: #171717; --alpha-400: #00000014;
/* dark */  --bg-100: #0a0a0a; --bg-200: #000; --gray-100: #1a1a1a; --gray-200: #1f1f1f; --gray-400: #2e2e2e;
            --gray-600: #878787; --gray-900: #a1a1a1; --gray-1000: #ededed; --alpha-400: #ffffff24;
--blue-700: oklch(57.61% .2508 258.23); /* ≈ #0070f3, links and focus only */
```
Type scale [M]: 72/72 −4.32px · 64/64 −3.84 · 56/56 −3.36 · 48/56 −2.88 · 32/40 −1.28 · 24/32 −0.96 · copy 18/28, 16/24 · label 14/20. Variable weights 450/550. Character: blueprint precision, regular-weight display.

## SURF-4. Warm Paper & Cream (Cursor, Anthropic) [M]
**Cursor (alpha ladder).** Light `--bg: #f7f7f4; --card: #f2f1ed / #f0efeb; --fg: #26251e`. Every border, fill and secondary text is an alpha of `#26251e`: 3% (fill-1), 6% (fill-2), 8% (border), 10%, 15%, 20%; text-secondary 60%, mid 50%, tertiary 40%. Accent `#f54e00`. Dark `--bg: #14120b; --card: #1b1913; --fg: #edecec`. Headings all weight 400.

**Anthropic (ivory + slate).**
```
ivory  #faf9f5 050 · #f5f4ed 100 · #f0eee6 150 · #e8e6dc 200 · #dedcd1 250 · #d1cfc5 300
mid    #b0aea5 · #9c9a92 · #87867f · #73726c · #5e5d59 · #4d4c48 · #3d3d3a
slate  #30302e · #262624 · #1f1e1d · #1a1918 · #141413 950
accent clay #d97757 (interactive #c6613f); secondary olive #788c5d, sky #6a9bcc, oat #e3dacc
themes white | ivory-medium (150) | ivory-dark (200) | slate (950) | black
grid   32px margin, 16px gutter, max 1920px, reading column 720px, radii 2/4/8px
```
Character: paper, ink, warmth. Build tints as ink alphas so they stay warm. One slate band = the page's contrast moment.

## SURF-5. Charcoal Editorial (escacs landing) [M]
| | Dark (default) | Light (vintage beige) |
|---|---|---|
| bg / deep | `#2b2b2b` / `#222222` | `#f5f0e8` / `#ece7de` |
| text | `#f0ece4` warm off-white | `#2b2b2b` |
| muted / faint | text at 55% / 35% | text at 55% / 30% |
| border | `rgba(255,255,255,.10)` | `rgba(43,43,43,.12)` |
| surface / hover | white 3% / 6% | ink 3% / 6% |
| grid line | white 4% | ink 5% |
| button | fill = text, label = bg (inverted pill) | same |
| only hue | success `#16a34a` | same |

Playfair Display (one 900 hero word, sections 400-500) over Inter 300 body. Atmosphere: a 60px grid of 4% lines under `mask-image: radial-gradient(circle, black, transparent 80%)` at 30% opacity; an 800px cursor glow at white 6%; a card spotlight that follows the cursor at white 12%. Easing expo-out `cubic-bezier(.16,1,.3,1)`, durations 150/300/500/700ms, CTA hover `scale(1.05)`. Hierarchy from ink opacity, never new colours.

Use in a build: the grid, the cursor glow and the card spotlight are three atmospheric effects; pick at most one (see `visual-assets-and-media.md` §1). The 500/700ms durations and `scale(1.05)` hover are the measured originals; cap them at the SKILL.md §5 motion floor (100-300ms UI, a subtle hover such as `translateY(-1px)` or `scale(1.02)`). Light muted ink at 55% measures about 3.2:1 on `#f5f0e8`; raise it to ≥ 68% for readable text (see Token rules).

## SURF-6. Cool Alabaster Light/Dark [M]
| Role | Light | Dark |
|---|---|---|
| canvas | `#fafafa` | `#0d0d0f` |
| sheet | `#ffffff` | `#141417` |
| tray / hover | `#f5f5f7` | `#18181c` |
| input / track | `#f2f2f4` | `#101013` |
| pressed / footer | `#ececef` | `#222228` |
| ink | `#111113` | `#f4f4f6` |
| secondary ink | `#5c5c66` | `#9a9aa6` |
| hairline | `rgba(0,0,0,.08)` | `rgba(255,255,255,.09)` |
| accent (target only) | `#1e62e0` | `#6ea0ff` |

Primary CTA is obsidian ink, not a hue (shadow `0 1px 2px rgb(0 0 0 / .10)`). Blue marks only focus/target: ring `2px solid #1e62e0`, offset 1px; target well `rgb(30 98 224 / .08)` fill + `inset 0 0 0 1px rgb(30 98 224 / .18)`. Elevation is hairline-first (`0 0 0 1px var(--hairline)`); real shadows only on overlays (`0 4px 16px / .08`, `0 12px 32px / .12`). Press `scale(.985)`; ease `cubic-bezier(.2,0,0,1)`; durations 50/110/160/240ms. Note: these hexes are cool (blue ≥ red); for warm paper use SURF-4 or SURF-5.

## SURF-7. Terminal Mono Catalog [M]
`--bg: #000; --fg: #e6e6e6; --dim: #6b6b6b; --ghost: #2c2c2c; --accent: #9be3b4` (mint). One mono face (`ui-monospace, "SF Mono", Menlo`), two sizes (14px/1.75 and 18px). "No boxes, no lines: text marks and dotted leaders." Section heads `~ `, carets `>` in the gutter for hover, `#tag`, box-drawing file trees, widths in `ch` (`width: min(100%, 96ch)`). Selection mint on black; focus `1px solid` mint, offset 3px. Pick for catalogs, registries, CLI-first indexes. `--dim` `#6b6b6b` measures about 3.9:1 on black: keep it for leaders and ghost marks, and use `#767676` (4.6:1) or lighter for readable text. This is the one surface where mono may set all copy (SKILL.md §5 Type).

### Other measured references for accents and remixes [M]
Raycast `#101111 / #18191a / #313133`, text `#f4f4f6 / #c2c7ca / #78787c`, accent `#ff6363`, translucent white button. Zed cream `#f7f7f2`, sections `#f0ece6` / `#091012`, accent `#1348dc`. Ghostty grays `#0f0f11 … #f0f0f4`, brand `#3551f3`. Apple ink `#1d1d1f`, alt surface `#f5f5f7`, hairline `#d2d2d7`, CTA `#0071e3`. Framer black, cards `rgb(30,30,30)`, accent `#0099ff`. Stripe ink `#061b31`, blurple `#533afd`. escacscode graphite `#08090a → #121316 → #202226`, one gold `#ffd900` per view. Folio white panels on `#f3f4f6`, purple `#7d2ae8` for primary only.

---

## Type pairings [M]

| Site | Display | Body | Mono | Accent face | Notable spec |
|---|---|---|---|---|---|
| T3 Code | system / Inter Variable 600 | same | ui-monospace, SF Mono | none | system font first, native feel |
| Linear | Inter Variable | same | Berkeley Mono | none | weights 510/590/680; −0.022em display, −0.012em small |
| Vercel | Geist 450/550 | Geist | Geist Mono | Geist Pixel | hero h1 at regular weight |
| Anthropic | Anthropic Serif | Anthropic Sans | Anthropic/JetBrains Mono | none | ~40% of type uses are serif |
| Cursor | CursorGothic 400 | same, `ss08` | Berkeley Mono | EB Garamond | weight 400 throughout, `"case"` feature |
| Raycast | Inter | Inter | Geist / JetBrains Mono | Instrument Serif, VT323 | serif or pixel for single-word moments |
| Zed | IBM Plex Serif 340 | IBM Plex Sans | Zed Mono | none | light serif display |
| Ghostty | Pretendard | Pretendard | JetBrains Mono | none | mono is also the art medium |
| Resend | Domaine (h1), ABC Favorit (h2) | Inter | Commit Mono | none | serif h1, grotesk h2 |
| Framer | GT Walsheim 500 | Inter / Inter Display | JetBrains Mono | none | −0.04em, line-height 1 |
| escacs landing | Playfair Display 400-900 | Inter 300 | ui-monospace | none | one heavy serif word |
| Apple | SF Pro Display 600 | SF Pro Text 400 | none | none | tracking by size: −0.022 / −0.016 / −0.01em |

**Free substitutes.** Berkeley Mono → Geist Mono, Commit Mono, JetBrains Mono. Söhne / Styrene / CursorGothic → Geist, Inter Display, Switzer. Tiempos / Anthropic Serif → Newsreader, Source Serif 4, IBM Plex Serif. Domaine → Instrument Serif, Fraunces (opsz 144). GT Walsheim → Satoshi, General Sans.

**Type rules.**
- Light display weights (340-450) are a distinct high-end option; heavy (800-900) only for one serif word once.
- Ratio 1.2-1.333 between steps. Display tracking ≈ −0.02em at 32px → −0.04em at 72px; Vercel's regular-weight Geist goes to −0.06em.
- Body 15-18px, line-height 1.5-1.6, measure 56-72ch. Lead 18-24px.
- OpenType: `font-feature-settings: "cv11", "ss01"` (Inter), `"ss08"` (Cursor), `"case"` for caps punctuation.
- Numbers: `tabular-nums` everywhere they align. Not mono.
- `font-variant-emoji: text` where emoji could leak in from content.

---

## Token rules (every surface)

- Neutrals: pure gray or tinted toward the accent hue with OKLCH chroma 0.005-0.02. Surfaces never carry visible chroma.
- Accent: one specific, non-SaaS hue with one meaning (selection, the hero action, or focus), taken from a World artifact, or none.
- Hierarchy from ink opacity and size, not boxes: fills 3-6%, borders 8-12%, elevation a 1px ring.
- Ink ladder, three to four levels: 100 / 55-60 / 35-40%. Ghost level (≈ 35%) for leaders, separators, placeholders. **Contrast check:** any measured secondary or muted ink below 4.5:1 must be raised before it carries readable text. Examples: 55-60% ink on warm paper lands near 3.2-4.0:1, so use ≥ 68%; `#6b6b6b` on `#000` is 3.9:1, so use `#767676` (4.6:1). Levels below 4.5:1 are for leaders, separators, placeholders and disabled states only.
- Hairlines: ink at 6-14%. Fills: ink at 3-6%. Hover state layer 4-6%, press 8%.
- Light and dark as two token sets on `:root[data-theme]` + `prefers-color-scheme`, with `color-scheme` set.
- 4px spacing base. Section padding from a 3-step scale.
- Radius tiers: control, card, panel (e.g. 7/9/10, 8/12/16). Never one radius on everything; never capsules on everything.
- One physical reference per look: a Mac window (traffic lights `#ff5f57 #febc2e #28c840`, 11px dots, 7px gap; keycap `kbd`; recessed wells), a terminal (prompt, caret, box-drawing, `~ `), a dictionary page (phonetics, italic part of speech), a game board (grid, glyph). Real artifacts (transcripts, unified diffs, permission matrices, list tables) replace illustration.
- Craft defaults: `tabular-nums`, widths in `ch` (56/64/76ch), `text-wrap: balance`, `forced-colors` fallbacks, and both reduced-motion paths (a `[data-reduce-motion]` override and the media query).

## Optical craft (design engineers)

**Concentric radii (Krehel, Freiberg).** `R_outer = R_inner + padding`. 8px inner + 8px padding = 16px outer. Past ~24px padding, surfaces decouple and can use independent radii.

**Multi-layer alpha shadow instead of solid borders (Krehel).**
```css
.card        { box-shadow: 0 0 0 1px rgb(0 0 0 / .06), 0 1px 2px -1px rgb(0 0 0 / .06), 0 2px 4px rgb(0 0 0 / .04); }
[data-theme="dark"] .card { box-shadow: 0 0 0 1px rgb(255 255 255 / .08), inset 0 1px 0 rgb(255 255 255 / .06); }
```
Sub-pixel option: 0.5px rings on overlays (measured on SURF-6) for retina crispness.

**Optical alignment.** Icon + text buttons: icon-side padding 2-4px smaller. Play triangles and arrows shift 1-2px toward the point inside circles. Icon stroke 1.5-1.75px to match adjacent text weight. Optical h1 inset `margin-left: -2px` at large sizes (Linear).

**Instant theme swap (Freiberg).** Disable transitions for one frame on toggle, sync `color-scheme` and `theme-color`. See the header reference for the snippet.

**Native hygiene (Freiberg).**
```css
html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; }
@media (pointer: fine) { html { overscroll-behavior: none; } }
.modal-body, .drawer { overscroll-behavior: contain; }
section[id], h2[id] { scroll-margin-top: calc(var(--header-height) + 16px); }
.ambient, .glow { pointer-events: none; }
.draggable { touch-action: none; }
```

**Keyboard-first marketing (Coursey, cmdk).** A working ⌘K palette on a marketing site is a proof of craft when the site has real destinations. Stable highlight, filter as you type, no entrance animation on a high-frequency surface.

**Diagrams that explain (Shu Ding).** Micro-interactive SVG/canvas only when it explains architecture; never as ambient decoration.

**Product craft as brand (Saarinen).** Zero salesy copy; treat each changelog entry like a small launch; OpenType stylistic sets on the UI face.

## Motion physics (Kowalski + measured production values)

**Curves.**
```css
:root {
  --ease-out: cubic-bezier(.23, 1, .32, 1);          /* quint: enter/exit, press release */
  --ease-in-out: cubic-bezier(.645, .045, .355, 1);  /* moving something already on screen */
  --ease-rise: cubic-bezier(.2, .7, .2, 1);          /* T3 hero rise */
  --ease-expo: cubic-bezier(.16, 1, .3, 1);          /* editorial, no bounce */
}
```
Decision: entering or exiting → ease-out; moving on screen → ease-in-out; hover color → `ease`; constant loops → linear. Never ease-in for UI.

**Durations.** Press 100-160ms. Hover color 150-180ms. Tooltip/popover/dropdown 150-220ms. Modal/drawer/sheet 200-300ms. Exits ~20% faster than entrances. Hero rise 600-700ms is the one allowed long motion.

**Recipes.**
```css
.btn { transition: transform 160ms var(--ease-out), background-color 160ms ease; }
.btn:active { transform: scale(.97); }              /* alabaster uses .985; graphite .96 */
.btn-primary:hover { transform: translateY(-1px); } /* T3, 180ms */
.pop { transform-origin: var(--radix-popover-content-transform-origin, top left); /* anchored to trigger */
        transition: opacity 140ms var(--ease-out), transform 140ms var(--ease-out); }  /* exit: ~20% faster */
.pop[data-state=closed] { opacity: 0; transform: scale(.95); }
.pop[data-state=open]   { opacity: 1; transform: scale(1); transition-duration: 180ms; } /* enter */
```
- Never from `scale(0)`; start at 0.93-0.97 with opacity.
- Tooltips: first one waits 400-500ms; siblings open instantly with no animation.
- Crossfading icons or labels (Copy → Copied): add `filter: blur(2px)` at the midpoint.
- `clip-path: inset()` for wipes and tab indicators without layout.
- Springs (stiffness/damping) for drag, drawers and stacked toasts so velocity carries and reversals never snap.
- High-frequency surfaces (⌘K, context menus) skip entrance animation or keep it under 100ms.
- Rise distances: 16px hero, 8px small elements; line stagger 90ms.
- **State-Driven Micro-Choreography.** Spend the motion budget on interactive state transitions (tab switches, drawer reveals, filter reflows, spring toggles at `150–300ms` ease-out) rather than repetitive scroll-triggered fade-ins.

**Reduced motion.** Freeze on the most informative frame, never blank. Keep opacity transitions under 150ms if any.

**Companion effects passover (`web-effects-craft`).** When a product warrants WebGL/WebGPU shaders (`shaders.com`, `@paper-design/shaders-react`, `ogl`, `three`), GSAP/Motion/Lenis choreography, or React Bits, hand off to `web-effects-craft` as a second pass after locking layout and the craft floor here.
