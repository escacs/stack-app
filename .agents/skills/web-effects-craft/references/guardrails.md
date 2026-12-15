# Guardrails: engineering and taste checklist for the effects pass

Read when: before you report any effect as done, or when reviewing a page that already has effects. Every line below is a pass/fail check. A failed check means fix or remove, not "note for later".

## 1. Budgets and how to measure them

| Check | Limit | Measure with |
|---|---|---|
| GPU surfaces above the fold / per page | ≤ 1 / ≤ 2 | `document.querySelectorAll('canvas').length` at load and after full scroll; one context per surface |
| Effects JS above the fold | ≤ 60 KB gz | Framework build report (Next/Vite chunk sizes), or `npx esbuild fx-entry.js --bundle --minify \| gzip -c \| wc -c` |
| Heavy runtimes (three, Spline, Rive WASM, Unicorn scenes) | 0 KB in the initial chunk | Network panel, filter JS/WASM, "Disable cache", reload: nothing heavy before first paint |
| Hero text effects | ≤ 1 | Read the hero |
| Scroll-scrubbed sections | ≤ 1, pin ≤ 1.5 viewports | ScrollTrigger `markers: true` in dev |
| Signature moment | exactly 1, with a true product-noun sentence | The ledger (SKILL.md §5, §8) |
| Physics WASM (`@dimforge/rapier2d-compat` ~1.29 MB gz, `@react-three/rapier` ~1.65 MB gz) | **Banned above the fold.** 0 KB in the initial chunk; load only behind interaction or visibility, desktop only. A hero toy uses `matter-js` (25.8 KB) or a 0 KB spring | Network panel, filter WASM, reload |
| `backdrop-filter` layers | ≤ 3 per viewport; none on long scrolling lists on mobile Safari | `[...document.querySelectorAll('*')].filter(e => getComputedStyle(e).backdropFilter !== 'none').length` per screen |
| Audio | Muted by default. `AudioContext` created or resumed only inside an opt-in toggle's user gesture; choice persisted in `localStorage`; discrete events only | Fresh profile load is silent; toggle is a `<button aria-pressed>` |

## 2. Rendering cost

- [ ] Canvas backing store uses `Math.min(devicePixelRatio, 1.5)`; full-bleed soft gradients use 1.
- [ ] Soft fields render at 0.5-0.75 of the CSS size and upscale (`canvas.width = w * dpr * 0.6`), since blur hides the difference.
- [ ] Decorative loops are capped at 30 fps; 60 fps only while the user is interacting with the surface.
- [ ] Fragment shaders: ≤ 5 FBM octaves, no loop above 64 iterations, no texture fetch in a loop, `precision highp` only where needed.
- [ ] `powerPreference: 'low-power'`, `antialias: false` for fullscreen 2D fields.
- [ ] One WebGL context per surface. Never one per card, list item or icon. Use one canvas with scissor rects, or CSS, for many small effects.
- [ ] Decorative loops stop after N seconds of no scroll or pointer input (10-20 s), then resume on input. Optional, but required for always-visible heroes on long-dwell pages.

## 3. Lifecycle

- [ ] `IntersectionObserver` stops the rAF loop when `!isIntersecting` (with a `rootMargin` of about 100 px so it restarts before it scrolls in).
- [ ] `visibilitychange` stops the loop when `document.hidden`.
- [ ] `webglcontextlost` calls `preventDefault()` and stops the loop; `webglcontextrestored` recompiles programs and recreates buffers and textures. If restore fails, the poster stays visible.
- [ ] WebGPU paths feature-detect `navigator.gpu` and `await navigator.gpu.requestAdapter()`, and fall back to WebGL2 or the poster.
- [ ] Unmount and route change call `destroy()`: cancel rAF, disconnect observers, remove listeners, `WEBGL_lose_context.loseContext()`, `globe.destroy()`, `rive.cleanup()`, `lenis.destroy()`, GSAP context revert.
- [ ] Theme changes re-read tokens: `MutationObserver` on `<html>` for `data-theme`/`class`, and the `prefers-color-scheme` media query `change` event. A paused surface repaints one frame in the new theme.

## 4. LCP and CLS

- [ ] Every canvas sits in a box the layout already sized: `position:absolute; inset:0` inside a sized parent, or an explicit `aspect-ratio`. Its appearance shifts nothing.
- [ ] The LCP element is text or a poster image, never a canvas, iframe or Spline scene.
- [ ] A CSS gradient (or `StaticMeshGradient`, or an AVIF render) with the effect's own colors paints before JS. No blank or black flash.
- [ ] The canvas starts at `opacity: 0` and fades in (300-500 ms) only after its first frame has drawn.
- [ ] Text effects never hide text until JS runs. Without JS, the hero reads in its final state.
- [ ] Pinned ScrollTrigger sections reserve their height in CSS; no spacer jump after hydration.
- [ ] Fonts that SplitText splits are loaded (`document.fonts.ready`) before splitting, or `autoSplit: true` handles the re-split.

## 5. Reduced motion, data saver, low power

```js
export function effectsTier() {
  const m = (q) => matchMedia(q).matches;
  if (m('(prefers-reduced-motion: reduce)') || document.documentElement.hasAttribute('data-reduce-motion')) return 'static';
  if (m('(forced-colors: active)')) return 'off';
  const c = navigator.connection;                      // Chromium only; absent means "unknown", not "slow"
  if (c?.saveData || /2g$/.test(c?.effectiveType ?? '')) return 'static';
  if ((navigator.deviceMemory ?? 8) < 4 || (navigator.hardwareConcurrency ?? 8) < 4) return 'lite';
  if (m('(pointer: coarse)') && innerWidth < 768) return 'lite';
  return 'full';
}
```

| Tier | GPU surfaces | Text effects | Scroll | Heavy 3D |
|---|---|---|---|---|
| `off` | Hidden; decorative canvas `display:none` | None | Native | None |
| `static` | Poster or one frozen, most informative frame (`uTime = 0`, `StaticMeshGradient`) | Final state, no split | Native, no Lenis, no scrub (content shown final) | Poster only |
| `lite` | DPR 1, 0.5x render scale, 24-30 fps | One simple fade | Native, reveals with `once: true`, no pins | Poster only |
| `full` | Within SKILL.md §3 budgets | ≤ 1 | Lenis allowed on narrative pages only | Lazy, after first paint |

- [ ] The tier is re-evaluated when the reduced-motion media query fires `change`.
- [ ] Motion apps use `<MotionConfig reducedMotion="user">`; GSAP code runs inside `gsap.matchMedia()` with a `(prefers-reduced-motion: no-preference)` condition.
- [ ] Loops longer than 5 s that stay in view ship a visible pause control (WCAG 2.2.2).
- [ ] Every physics or fluid toy has a settled-frame poster under `static`: physics pre-simulates (about 300 fixed steps) and paints the resting pile once; ropes draw at rest; fluid and ripple show one still frame; springs snap with no oscillation. The engine loop never starts. Recipes in `references/physics-and-fluid.md`.
- [ ] `prefers-reduced-motion` does not mute audio; the opt-in sound toggle is the only audio control and starts off.

## 6. INP

- [ ] `pointermove`, `scroll` and `wheel` handlers only write numbers to a ref or uniform buffer. No layout reads (`getBoundingClientRect`), no React `setState`, no DOM writes. All reading happens once per frame inside rAF.
- [ ] Listeners are `{ passive: true }`.
- [ ] Pointer-driven effects are off on `(pointer: coarse)`.
- [ ] Shader compile and heavy setup run after first paint (`requestIdleCallback` or on visibility), not in the click path.
- [ ] SplitText re-splits are debounced (autoSplit already does this; custom resize handlers must too).
- [ ] Measure: Performance panel with 4x CPU throttle; no long task over 50 ms caused by effect code during interaction.

## 7. Legibility over shaders

Text over moving pixels must pass **4.5:1** (3:1 for text ≥ 24 px, or ≥ 18.66 px bold) against the **worst-case frame**, not the average or the screenshot.

Method 1, by construction (preferred). The shader output is a mix of token colors plus grain. Compute contrast between the text color and every palette stop the shader can reach inside the text box, adding the grain amplitude toward the bad side. All must pass.

```js
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => { const [hi, lo] = [L(a), L(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const worst = Math.min(...stops.map((s) => contrast(tokenRGB('--fg'), s)));   // stops: colors reachable behind text
console.assert(worst >= 4.5, `hero text worst-case contrast ${worst.toFixed(2)}:1`);
```

Method 2, by sampling (development only). Immediately after `gl.drawArrays`, `gl.readPixels` the text's bounding box (CSS px × DPR, with y flipped), for 20+ values of `uTime` spread across the animation's period. Track the lightest pixel for dark text or the darkest for light text. This reads the canvas, not the composite, so it is valid only when the shader writes alpha 1.

Fixes, in order of preference:

- [ ] Narrow the shader's luminance band in the text region (mix toward `--bg` with a mask or vertical bias).
- [ ] Add a scrim: a token-colored gradient at 40-70% behind the text column, not over the whole hero.
- [ ] Move the moving part away from the text (offset the field center, mask the text column).
- [ ] Keep chromatic aberration, grain peaks, caustic highlights and dither noise out of the text box.
- [ ] Check both themes and `prefers-contrast: more` (raise the scrim or go static).

## 8. Verification steps (run all before reporting)

1. Lighthouse mobile run: LCP element is text or poster; CLS ≤ 0.1 with the effect present (target 0.00 from effects); TBT not worse than the page without effects by more than 50 ms.
2. Performance panel, 4x CPU throttle: record 10 s of idle hero, 10 s of scrolling, and 5 s of pointer movement. Effect frames stay under 16 ms with no long tasks from effect code.
3. Scroll the effect offscreen and switch tabs: the GPU process goes quiet (Rendering → Frame Rendering Stats, or Task Manager GPU column).
4. Rendering panel → emulate `prefers-reduced-motion: reduce`: screenshot the hero. It shows a deliberate frame, all text in final position, no Lenis.
5. Toggle `[data-theme]` and emulate `prefers-color-scheme` both ways while the effect is running and while it is paused: colors follow tokens, no stale palette.
6. Force context loss in the console: `canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`, then `.restoreContext()`. The poster covers the gap and rendering resumes.
7. Disable JavaScript: hero reads fully, poster is visible, nothing is hidden.
8. Run the contrast check in §7 for every text block that overlaps an effect.
9. Keyboard pass: effect wrappers are `aria-hidden="true"` and `pointer-events: none`; focus order and focus rings are unchanged.
10. Fill the ledger totals and confirm every SKILL.md §3 line.

## 9. Anti-slop rejection list

| Reject | Why it fails | Do instead |
|---|---|---|
| Custom cursor, splash cursor, cursor trail, click sparks | Hijacks a system affordance; reads as template | Native cursor; spend motion on state changes |
| Rainbow or animated gradient headline text | Hurts legibility, signals AI-made | Solid token color; one weight or serif move from the layout skill |
| Glitch, scramble or decrypt on marketing copy | Unreadable for seconds; only fits security/dev nouns | Static text, or DecryptedText on a real hash only |
| Aurora + particles + glow orbs, or 2+ animated backgrounds on one screen | Stacked atmosphere with no idea behind it | One T1 surface tied to a product noun |
| Fade-up on every section | Motion as filler; delays reading | Reveal only the hero and the signature moment |
| Effect unrelated to the product | Decoration, not communication | Fill the §5 sentence or ship no effect |
| Globe with invented markers or arcs | Fabricated proof | Real regions or no globe |
| Smooth scroll on docs, pricing, forms, apps | Breaks Ctrl-F, anchors, scroll precision | Native scroll |
| Horizontal scroll hijack, pins longer than 1.5 viewports | Users lose position and control | Vertical sections; one short pin on desktop |
| Vanta birds/net/fog/waves | Dated 2022 cliché | Raw WebGL2 recipe or Paper Shaders |
| Neon on black with bloom by default | Generic "AI" aesthetic | Token palette, low contrast field, grain |
| Parallax ranges over 48 px, rotation on scroll | Nausea, vestibular triggers | ≤ 24-48 px translate, or none |
| Effects that never pause offscreen | Battery and fan cost for nothing | IO + visibility pause (§3) |
| Full-viewport rainbow splat fluid with default `SPLAT_RADIUS` and bloom | 2019 CodePen meme; random hues ignore tokens | Monochrome or single-accent token dye, driven by real events, at the tier resolutions in `physics-and-fluid.md` §4 |
| Chrome or liquid-metal blob that follows the cursor | Decoration with no noun; a cursor effect in disguise | Paper `LiquidMetal` on the product's logomark, or no metal unless the noun is metal, hardware or a merge |
| Magnetic sphere cluster around the cursor with no product noun | Codrops/Awwwards cliché, plus 1.6 MB of Rapier | Only when the spheres are the product (hardware nodes, sensor pucks); otherwise a 0 KB spring nudge |
| `@react-three/cannon` (or new `cannon-es`) for new work | Maintenance mode / last publish 2022 | `@react-three/rapier` lazy on desktop, or no engine (spring + impulse) |
| Physics or fluid toy that is blank or frozen mid-fall under reduced motion | Reads as broken | Settled-frame poster (§5) |
| Sound on by default, on hover, or on scroll | Startles users; breaks autoplay policy | Muted-by-default toggle, discrete events only |

## 10. Copyable passover checklist

```
[ ] Ledger filled; totals within SKILL.md §3; one signature sentence with a real product noun
[ ] No layout, copy, token or orchestration-loop files changed by this pass
[ ] Colors read from CSS tokens; theme and color-scheme changes repaint
[ ] Poster paints before JS; canvas fades in after frame 1; LCP is text/poster; CLS from effects = 0
[ ] DPR ≤ 1.5; decorative fps ≤ 30; IO + visibility pause; context loss recovers
[ ] Tiers: off / static / lite / full wired; reduced motion shows a deliberate frame; no Lenis or split under it
[ ] pointermove writes refs only; no long tasks from effects at 4x throttle
[ ] Worst-case contrast ≥ 4.5:1 for every overlapping text block, both themes
[ ] Heavy runtimes lazy; no physics WASM above the fold; nothing from the rejection list (§9)
[ ] ≤ 3 backdrop-filter layers per viewport; physics/fluid toys show a settled frame under reduced motion
[ ] Audio (if any) muted by default, opt-in toggle, discrete events only
```
