# Heroes and product stages

Read when: choosing the hero, writing the h1/subhead/actions, or framing the product (screenshot, DOM rebuild, terminal, video, try-it object).
Summary: hero copy anatomy, six measured hero archetypes (HERO-1 to HERO-6), six stage framing patterns (STAGE-1 to STAGE-6), and remix rules. `[M]` = measured on the live site.

## Choose by proof, not by taste

| Strongest proof in the brief | Hero | Default stage |
|---|---|---|
| A high-quality @2x screenshot that reads at 1180px | HERO-1 | STAGE-1 |
| Dense UI you can rebuild in HTML with realistic data | HERO-2 | STAGE-2 |
| An action a visitor can do in under 5 s (drop, paste, run) | HERO-3 | STAGE-6 |
| The mission or the brand voice is the product | HERO-4 | STAGE-4 (light) or none |
| A terminal, keyboard or native medium | HERO-5 | STAGE-4 (dark) |
| An API, SDK or editor whose output can render live | HERO-6 | STAGE-6 + STAGE-5 |

## Hero copy anatomy (minimalist SaaS 3-beat ceiling)

Real high-craft SaaS heroes (T3 Code, Linear, Vercel, Raycast) are ruthlessly minimal so the product stage commands attention:

1. **h1, 4–8 words, 1–2 lines max.** States the category or the job in plain words: "Email for developers", "Tools for building software together", "Where your teams plan, build, and review software" (pattern only, never reuse verbatim). Never let a cramped split column wrap the h1 onto 4 lines.
2. **Subhead, 1 sentence (≤ 18 words), 16–18px.** Names the mechanism cleanly — no inline `<code>` pills, no two-paragraph pitch.
3. **ONE action row.** Either `1 primary CTA + 1 quiet secondary link` (e.g. `Download` + `CLI & Docs →`), OR `1 compact single-line install command with Copy`. **Never** stack a button row + a boxed multi-tab install widget + a 2-line platform disclaimer paragraph all above the product stage — that creates "pseudo-SaaS" clutter. Move OS matrices, multi-channel CLI tables, and caveats to `/download/`.

*Optional:* a quiet 1-line release link above the h1 only for a major active launch (never "✨ New"), and never combine it with extra microcopy below the actions.

**First-Viewport Framing.** At `1440×900`, the 3-beat hero stack stays compact (~260–340px tall) so the top of the real product stage (`STAGE-1`–`STAGE-6`) is immediately visible above the fold without cramming the headline into a narrow split column.

Load stagger (the page's one orchestrated moment), from T3 Code [M]:
```css
@keyframes rise { from { opacity: 0; transform: translateY(16px); } }
[data-rise] { animation: rise .7s cubic-bezier(.2,.7,.2,1) both; animation-delay: var(--d, 0ms); }
/* h1 lines: --d 0 / 90ms / 180ms · subhead 300ms · actions 400ms · stage 520ms */
@media (prefers-reduced-motion: reduce) { [data-rise] { animation: none; } }
```
Wrap the stage in its own rise wrapper so the entrance transform never clobbers transforms on the stage itself.

---

## HERO-1. Centered Display + Full-Width Stage (T3 Code) [M]

**Order.** Background grid → optional floating integration tiles → h1 (2-3 forced lines) → subhead → centered action column → stage.

```css
.hero-grid { background:
    linear-gradient(90deg, #ffffff05 1px, transparent 1px),
    linear-gradient(#ffffff05 1px, transparent 1px);
  background-size: 48px 48px;
  mask-image: radial-gradient(80% 60% at 50% 40%, #000 40%, transparent 100%); }
h1 { font-size: clamp(38px, 5.6vw, 76px); font-weight: 600; line-height: 1.05; letter-spacing: -0.03em;
     max-width: 20ch; margin: 48px auto 22px; text-wrap: balance; }
.sub { font-size: clamp(16px, 1.4vw, 19px); line-height: 1.55; max-width: 720px; color: var(--fg-muted); letter-spacing: -0.005em; }
.actions { display: flex; flex-direction: column; align-items: center; gap: 16px; }
.btn-lg { padding: 14px 22px; border-radius: 10px; font: 600 15px/1 var(--font-sans); }
.link-arrow:hover .arrow { transform: translate(2px, -2px); }
```
- Primary button detects OS and swaps label via `data-label-mac/win/linux`; render the Mac label server-side, fix up on the client without layout shift (reserve width with `min-width`).
- Floating tiles (optional): `border-radius: 25%`, pointer parallax via `translate: calc(var(--px) * var(--depth))`, enter from `rotate(24deg) scale(.6)` over 1s `cubic-bezier(.2,.7,.2,1)`. Off under reduced motion. Only real integration marks.

**Pick when.** The UI itself is the pitch and reads at 1180px wide.
**Never when.** The screenshot is mostly empty states, or the product has no UI.
**Remix.** Replace the floating tiles with nothing (quieter). If the product is CLI-only with no desktop binary, swap the primary button for a single-line install command — never stack both a button row and a boxed multi-tab install widget above the stage.

---

## HERO-2. Two-Tone Asymmetric + Live UI Rebuild (Linear) [M]

**Order.** Left-aligned h1 on the page column → actions in a row → full-width DOM-built app replica → logo strip (real logos only).

- `--hero-title-size: 44px` (drops to 24px under 640px); the type scale tops out at 72px/1 with `-0.022em`. Inter Variable at weights 510 / 590 (not 500/600).
- Optical inset: h1 `margin-left: -2px` so the cap stem aligns with body text below.
- Per-line entrance with `--delay` steps; `will-change: transform` only during the animation.
- **Two-tone sentence.** One heading, two sentences: the claim in primary ink, the elaboration in tertiary ink (`#8a8f98` on graphite).
```html
<h2 class="two-tone">Build on a shared foundation. <span>Structured context for every team.</span></h2>
<style>.two-tone span { color: var(--fg-tertiary); }</style>
```
- **Replica.** Real HTML sidebar (Inbox, Issues, Projects), a page with statuses, priorities, avatars as `<img>`, dates, plus one agent or activity panel. Data must be plausible and specific (real-looking names, dated items), never lorem ipsum. Animate exactly one thing: a status flip, a streaming line, a cursor moving to a button.

**Pick when.** Dense UI where realistic data sells better than a flat screenshot; you want crisp text at every DPR, i18n and theme parity.
**Never when.** You cannot keep the replica truthful to the shipping product.
**Remix.** Put the two-tone pattern in the h1 itself on a centered layout. Use the replica at 0.8 scale with `transform-origin: top left` inside a clipped frame for a "peek" effect.

---

## HERO-3. Architectural Crosshair Grid + Try-It Object (Vercel) [M + derived grid]

**Order.** Full-height section → centered narrow header → regular-weight h1 → rotating subline → actions → interactive object.

```css
.hero { min-height: min(calc(100svh - var(--header-height)), 1100px); container-type: inline-size; }
.hero header { max-width: 444px; margin-inline: auto; text-align: center; }
h1 { font-weight: 400; font-size: clamp(44px, 5.3cqw, 80px); letter-spacing: -0.06em; line-height: 1; }  /* 64px → −3.84px [M] */
```
- **Rotating subline.** Swap 3 phrases on a 2.5-3 s interval with opacity + `translateY(6px)` and a 2px blur at the midpoint. Reserve the widest phrase's width. Pause under reduced motion and show the first phrase.
- **Crosshair grid [derived].** 1px lines at the alpha-400 ink (`#00000014` / `#ffffff24`) on a 12-col frame; small `+` markers (9×9px, 1px stroke) at outer frame intersections; the content frame has vertical rails at the column edges. Draw with one inline SVG or `background` gradients, `aria-hidden`.
- **Try-it object.** "Drop to deploy" folder zone, or "Paste to your agent" (copies an onboarding prompt). The CTA is the demo. It must complete or respond in under 5 s with a visible result state.

**Pick when.** Infrastructure or platform with no single screenshot; the proof is an action.
**Never when.** The try-it object needs signup first. Then use HERO-1/2 instead.
**Remix.** Replace the drop zone with a one-line command field that returns real output (from a static fixture) when submitted.

---

## HERO-4. Warm Editorial Split / Light Serif (Anthropic, Zed, Cursor, escacs) [M]

**Variants.**
- **Zed:** IBM Plex Serif h0 `clamp(2.6rem, 2rem + 2.5vw, 2.8rem)`, weight **340**, `-0.02em`, line-height 1.2. Deliberately small hero. Cream nav `#f7f7f2`, sections alternate `#f0ece6` and ink `#091012`.
- **Cursor:** every heading weight 400; 4.5rem `-0.03em`, 3.25rem `-0.025em`, 2.25rem `-0.02em`; line-height 1.1-1.25; warm paper `#f7f7f4`, ink `#26251e`.
- **Anthropic:** one long declarative sentence as the h1, then a sans paragraph, no product image; next block is editorial cards.
- **escacs (dictionary entry):** product name huge in a serif (`clamp(4rem, 12vw, 11rem)`, weight 900, leading 1.05), then phonetics `[əs-ˈkaks]` and an italic serif *noun*, then a light lowercase definition (Inter 300, 20-24px, leading 1.625, `max-width: 42rem`).

**Split layout.** 12-col grid; text on columns 1-5, artifact on 7-12 (a 5 + 6 split with one empty gutter column). Artifact = light terminal (STAGE-4 light), a specimen card, or a real document excerpt.

**Pick when.** AI/agent tools that want warmth, research or writing products, senior buyers.
**Never when.** The product's value is visual density; the small hero will undersell it.
**Remix.** Serif h1 at 340-400 + hairline-dash eyebrow (sans, at most 2 per page) + one dark band later on the page as contrast.

---

## HERO-5. Terminal / Artifact-First (Ghostty, Raycast) [M]

- **Ghostty:** the hero is an animated ASCII ghost rendered inside a terminal window. The only text is the logo and one sentence describing what it is. Pretendard + JetBrains Mono; ten grays `#0f0f11 → #f0f0f4`; brand `#3551f3`. The medium is the proof.
- **Raycast:** h1 "Your shortcut to everything." over a keycap/object render (keycap gradient `#121212 → #0d0d0d`), then the launcher window (`--window-background: #111217`).

**Install bar as the hero object.**
```html
<div class="install" role="group" aria-label="Install">
  <div role="tablist"> <button role="tab" aria-selected="true">curl</button> <button role="tab" aria-selected="false" tabindex="-1">npm</button> <button role="tab" aria-selected="false" tabindex="-1">brew</button> </div>
  <pre><code><span class="prompt" aria-hidden="true">$ </span>npm i -g your-cli</code></pre>
  <button class="copy" aria-label="Copy install command">Copy</button>
  <span class="sr-only" aria-live="polite"></span>
</div>
```
Mono 14px, 48px tall, radius 10px, ring `0 0 0 1px var(--hairline)`; the prompt `$` is not copied; the copy button crossfades to "Copied" with a 2px blur midpoint, reverts after 1.5 s. Tabs persist the last choice in `localStorage` (wrapped in try/catch).

**ASCII/glyph animation rules.** Pre-render frames; 8-24 fps; pause offscreen with `IntersectionObserver`; static frame under reduced motion; `aria-hidden` with the one-sentence description as real text. For WebGL/WebGPU shaders, canvas dither pipelines, or bespoke interactive choreography, run the companion `web-effects-craft` skill as a second pass.

**Pick when.** Terminal, launcher, CLI or native utility whose own medium can carry the hero.
**Remix.** Replace the render with a real 6-line terminal session that types itself once (40ms per char, output lines appear whole).

---

## HERO-6. Interactive Sandbox / Split Showcase (Resend, Framer, Dub, Midday) [M]

- **Resend:** h1 in a display serif (Domaine; free: Instrument Serif or Fraunces opsz 144) `4rem → 6rem`, line-height 100%, `-0.01em`; centered on mobile, left at `md`. Canvas `#010101`. Below: editable code on the left, rendered output on the right, no login wall.
- **Framer:** display GT Walsheim 500 (free: Satoshi/General Sans), `-0.04em`, line-height 1em; the closer reuses the h1 preset.
- **Dub / Midday:** sandboxes are pre-populated with realistic data (click streams, ledger rows). Visitors toggle and inspect; they never type dummy data.

**Layout.** Split 6/6 at ≥1024px, stacked below with the output first. Editor pane: mono 13px/1.7, 3-5 editable values highlighted. Output updates within 100ms of input (debounce 80ms), no network.

**Pick when.** API, SDK, email, editor or generator products where input → output is the value.
**Never when.** Output depends on a live backend you cannot stub honestly.
**Remix.** A "before / after" split with a draggable divider (`clip-path: inset(0 0 0 var(--x))`, `touch-action: none` on the handle, keyboard arrows move it 5%).

---

## Stage framing patterns

| ID | Pattern | Specs | Pick when |
|---|---|---|---|
| STAGE-1 | Flush framed screenshot (T3 Code) [M] | Wrapper `max-width: 1180px; aspect-ratio: <source px>; border-radius: 12px; overflow: hidden; box-shadow: 0 0 0 1px #ffffff24;` image `max-width: none; object-position: center top; margin: -2px; width: calc(100% + 4px)` (the wrapper clips the 2px overhang and hides anti-aliased edges). `srcset` 864 → 2360w, `loading="eager"`, `fetchpriority="high"`. `<960px`: `width: min(860px, 100vw - 24px)`. | Real retina captures exist |
| STAGE-2 | DOM app replica (Linear) [M] | Real HTML; app radius 12px; gradient hairline frame `--window-border: linear-gradient(#ffffff1f, transparent)`; text ≥ 11px at rendered scale. | Dense UI, crisp text, one micro-animation |
| STAGE-3 | Honest artifact card (T3 Code) [M] | One object: a PR card "Add marketing hero animation · Ready · `feat/x → main` · **+142 −38** · 3 commits", then file rows with per-file `+14 −2`; a disabled real button (`pointer-events: none`). Section grid `1.1fr 1fr; gap: 64px`. | One workflow (PR, deploy, send) fits one object |
| STAGE-4 | Terminal tile [M] | **Dark:** head with three 10px dots `#262626`, centered mono 11px title; body mono 13px/1.7, prompt in accent, dim output, ✓ lines, blinking cursor `@keyframes blink { 50% { opacity: 0 } }`. **Light (Anthropic):** `--tc-bg #faf9f5; --tc-titlebar-bg #f0eee6; --tc-fg #1a1a18; --tc-muted #73726c; --tc-green #2a7d3f; --tc-orange #c0582e; --tc-accent #6b5ce7; --tc-divider #0000001f`. | CLI products; light variant on warm paper |
| STAGE-5 | Tabbed feature stage (Vercel) [M] | h2 on 8 of 12 cols, one visual, one real customer metric line, a tablist of 4 features that swaps the visual (crossfade 200ms, fixed aspect ratio so nothing shifts). Proper `role="tablist"`, arrow-key navigation. | One stage must carry 4+ capabilities |
| STAGE-6 | Live-try object (Vercel) [M] | Drag-drop zone or "copy prompt to your agent"; idle, hover, active, success states all designed; result appears in place. | First action fits in under 5 s |

**Video and GIF framing.** Prefer `<video autoplay muted loop playsinline preload="metadata" poster="…">` at 2x, H.264 + AV1/WebM, ≤ 4 MB for a hero loop, explicit `width`/`height`. Frame with a 1px hairline ring and concentric outer padding (outer radius = inner radius + padding). Offer chapter tabs instead of a 3-minute embed. Pause button visible; reduced motion shows the poster.

**Stage craft rules.**
- Never skew, tilt or 3D-rotate the stage. Show the product at true scale.
- One radius across stages (12px is the measured norm at T3 and Linear).
- Use the `box-shadow` ring, not `border`, so the image keeps its full box.
- Do not add fake macOS chrome when the screenshot already includes window chrome, or when the product is not a macOS app.
- Screenshots must match the current release. Stale UI is fake proof.
- **Zero Narrating Captions.** Tab labels and visible UI carry the meaning. Never place a caption above or below a screenshot, tab bar, or live UI that narrates what the artifact already shows; delete explanatory sub-captions unless they add a non-obvious fact.

## Remix rules

- Remix across at most two archetypes, one axis each: e.g. HERO-1 layout + HERO-2 two-tone h1; HERO-4 serif + HERO-5 install bar.
- Never stack two bold moves (huge serif word + animated ASCII + floating tiles). Pick one.
- Keep the measured spec for anything you did not deliberately change; write the changed values in `.taste/plan.md`.
- The hero ends where the stage begins; at `1440×900` the h1, primary CTA, and (when present) the interactive product artifact sit together in the first viewport; at `390×844` the h1 and primary CTA sit in the first viewport.
