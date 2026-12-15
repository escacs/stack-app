---
name: web-effects-craft
description: Passover skill for adding signature effects to a website without breaking it. Use when asked to add or review shaders, WebGL/WebGPU surfaces, Paper Shaders, shaders.com, OGL, Three.js/R3F, WebGPU TSL or postprocessing, GPGPU particles, troika text, Unicorn Studio, GSAP, Motion, Lenis, React Bits, Cobe globes, Rive or Spline, physics toys (matter-js, planck, Rapier, Verlet, springs), fluid or ripples, liquid metal, liquid glass refraction, or opt-in micro-audio (Web Audio, zzfx), or when a page needs "a wow moment", "more motion", "an animated hero background" or "a signature interaction". Runs as Pass 2 on top of saas-landing-taste, brand or design-system skills, or standalone. Enforces hard GPU/JS budgets, a lowest-tier-first library decision tree, theme-token reading, reduced-motion and low-power degradation, and an anti-slop gate. Never overwrites layout, copy, palette/tokens, or orchestration loops owned by other skills.
---

# web-effects-craft

This skill adds one or two effects that earn their bytes, then proves they cost nothing in LCP, CLS, INP, legibility or accessibility. It is a passover: it decorates a page that already works. Every effect must be tied to a real product noun, read its colors from the page's tokens, pause when nobody can see it, and freeze to a good static frame when the user asks for less motion.

## 1. When to run

| Situation | Mode |
|---|---|
| A page built by `saas-landing-taste`, a brand skill, or a stylized/design-system skill has locked layout, copy and tokens (including when the user opts in to the optional effects pass offered at the end of `saas-landing-taste` Step 5) | **Optional in-session pass / Pass 2.** Read what exists, add effects inside the slots it leaves |
| The user asks to "add a shader / globe / scroll story / text reveal" to an existing site | **Standalone pass.** Same rules; you still own nothing but the effect layer |
| The user asks to audit or tone down existing effects | **Review pass.** Run §7 and `references/guardrails.md`, report, then fix only what fails |
| Docs, dashboards, forms, checkout, settings, logged-in app surfaces | **Do not run** beyond T0 micro-interactions (§4). Effects there cost task speed |

If no upstream skill has run and the page has no layout yet, build the page first (or hand to `saas-landing-taste`), then come back. Effects never stand in for a missing product shot.

## 2. Co-active non-overwrite rules

Other skills may be active in the same session. This skill owns only the effect layer.

| Owned by others: read, never rewrite | Owned by this skill |
|---|---|
| Layout, grid, section order, DOM structure of content | A canvas or effect wrapper inserted into an existing slot (`position:absolute; inset:0` inside a sized parent, `aria-hidden="true"`) |
| Copy, headings, button labels, alt text | Split/reveal wrappers around existing text that keep the original text node readable to screen readers |
| Palette, design tokens, type scale, radii, `tokens.css`, `DESIGN.md` | Shader uniforms and effect parameters derived from those tokens at runtime |
| Theme toggle, `[data-theme]`, `[data-reduce-motion]` handling | Listeners that react to them |
| Model-management or orchestration loops: `hillclimb`, swarms, model routers, critique gates, `A1/A2` iteration notes | Nothing. Never edit, restart, reroute or "improve" these. Report your ledger (§8) so the loop can score it |

Rules that follow from the table:

1. Never hardcode a hex in an effect. Read colors with `getComputedStyle(document.documentElement).getPropertyValue('--token')` and resolve them to sRGB (helper in `references/gpu-surfaces.md` §2).
2. Re-read tokens when `<html data-theme>` changes (a `MutationObserver` on `attributeFilter:['data-theme','class']`) and when `matchMedia('(prefers-color-scheme: dark)')` fires `change`.
3. If a token you need does not exist, derive it with `color-mix()` from existing tokens in your own scoped CSS. Do not add it to the shared token file.
4. If an effect would require moving content, changing copy or adding a section, stop and propose it in the report instead of doing it.
5. If an upstream skill already placed an atmospheric effect (grid, glow, spotlight), it counts against your budget. Replace it only with the owner's or user's consent.

### 2.1 Handshake with upstream skills

Read these before proposing anything. They bind the effect.

| Upstream signal | Where | What it means for the effect |
|---|---|---|
| `saas-landing-taste` "one bold move" | brief, critique notes, hero | The signature effect **is** that move or quietly supports it. Never a second bold move |
| `saas-landing-taste` atmospheric pick (grid, glow, spotlight: "pick at most one") | `visual-assets-and-media.md` §1 choice in the build | Already spends the atmosphere slot. A shader replaces it or is skipped |
| `unslop` Direction contract (Product, Character, World, Moments, Signature) | chat, `DIRECTION.md` | Use its Signature and Moments lines as the §5 sentence. Do not invent a new one |
| Tokens, `DESIGN.md`, Tailwind theme | `tokens.css`, `.taste/DESIGN.md`, `tailwind.config.*` | The only palette source. Motion tokens (durations, easings) override this skill's defaults |
| Reduced-motion convention | `[data-reduce-motion]`, media query, a `MotionConfig` | Hook into it; do not add a parallel switch |
| Hillclimb or critique loop running | `A1/A2` notes, scored rubric | Deliver the ledger (§8) as your output; let the loop decide |

## 3. Hard budgets (per page)

| Budget | Limit | Notes |
|---|---|---|
| GPU surfaces above the fold | **≤ 1** | One WebGL/WebGPU context per surface, never one per card |
| GPU surfaces per page | **≤ 2** | Browsers cap live contexts (often 8-16); stay far below |
| Effects JS above the fold | **≤ 60 KB gz** | Count GSAP core + plugins, Motion, Lenis, shader code. Anything bigger (three, Spline, Rive WASM, Unicorn scenes) loads after first paint or on visibility |
| Hero text effect | **≤ 1** | One reveal on the h1 or one rotating noun, not both |
| Scroll-scrubbed section | **≤ 1** | Pinned length ≤ 1.5 viewports; no horizontal hijack on mobile |
| Signature moment | **exactly 1** | Tied to a real product noun (§5) |
| Decorative frame rate | **≤ 30 fps** | 60 fps only for interaction-driven surfaces while interacting |
| Canvas DPR | **`min(devicePixelRatio, 1.5)`** | Use 1 for full-bleed soft gradients |
| Lenis | **default off** | On only for narrative marketing pages (`references/motion-libs.md` §3) |

Exceeding any line needs a written reason in the ledger and the user's agreement.

## 4. Decision tree: need → lowest tier that meets it

Start at T0. Climb a tier only when the tier below cannot do the job, and write why.

| Tier | Product need | Pick | Typical cost |
|---|---|---|---|
| **T0 Platform** | Hover, press, focus, fades, staggered reveals, view-linked progress, page/route transitions | CSS transitions, WAAPI (`el.animate`), `@starting-style`, View Transitions API, scroll-driven animations (`animation-timeline: view()` under `@supports`) | 0 KB |
| **T1 One GPU surface** | One ambient gradient, noise field, dither, halftone, grain, caustic behind a hero or CTA band | Raw WebGL2 fragment shader (~3 KB, `references/gpu-surfaces.md` §2) | 1-3 KB |
| | Same, from a designer preset | Paper Shaders `@paper-design/shaders-react` (import single components; pin exact 0.0.x version) | per-component; full barrel ~85 KB |
| | Same, designed in an editor or by agent, WebGPU-first | `shaders` from shaders.com (TypeGPU) with a WebGL2 or CSS poster fallback | measure; client-only |
| | Liquid metal on a logomark, merging metaballs (noun must be metal, hardware or merge) | Paper `LiquidMetal` / `Metaballs`, or a custom `smin` SDF shader (`references/physics-and-fluid.md` §5.1) | per-component |
| | Glass or refraction panel | Frosted `backdrop-filter` base (≤ 3 per viewport) + Chromium-only `url(#svg)` enhancement, or cross-browser Paper `FlutedGlass` / `LensDistortion` inside the canvas (`physics-and-fluid.md` §5.2) | 0 KB CSS; per-component |
| | Interactive fluid or ripple driven by real events | Vendored Dobryakov ping-pong FBO sim (token-tinted, never rainbow) or height-field ripple / Paper `Water` (`physics-and-fluid.md` §4) | ~20 KB; ripple 1-3 KB |
| **T2 Light 3D** | A few meshes, instanced particles, post pass, no React tree | `ogl` (tree-shaken) | core well under 34 KB |
| | "Global network / edge / regions" | `cobe` v2 (arcs, markers) | 7.2 KB |
| **T3 Choreography** | Scroll storytelling, pinned sequence, line/word text reveal, SVG draw/morph, precise timelines, FLIP outside React state | `gsap` 3.15+ with ScrollTrigger, SplitText, DrawSVG, MorphSVG, Flip; `useGSAP` in React | 27.4 KB core + plugins |
| | React UI state: tabs, layout reflow, shared element, exits, springs | `motion` (`motion/react`, `LazyMotion` + `m`) | ~5-6 KB start; 70 KB full |
| | Narrative page that must feel weighted on wheel | `lenis` 1.3+ synced to ScrollTrigger | 6.3 KB |
| | Float-and-nudge, magnetic hover, inertia drag, hanging rope/cable/lanyard | Zero-dep damped spring + Verlet (`physics-and-fluid.md` §3) | 0-2 KB |
| | Tossable pills of real product nouns (integrations, languages) | `matter-js` 0.20 DOM-sync, lazy on visibility; `planck` 1.5 if stacks must settle cleanly (`physics-and-fluid.md` §1-2) | 25.8 KB / 55 KB, lazy |
| | Tactile click on discrete events, muted by default | Raw Web Audio (~15 lines) or `zzfx` 1.4 behind an opt-in toggle (`physics-and-fluid.md` §6) | 0 KB / 3.6 KB |
| **T4 Components & scenes** | A ready text/background/interactive primitive in React | React Bits, Keep list only (`references/component-libs.md` §1) | varies; check `ogl`/`three` imports |
| | Interactive illustration or icon with real state logic | Rive `@rive-app/canvas-lite` state machines | 62 KB + WASM, lazy |
| | Real 3D, GLTF product model, environment lighting | Three.js + `@react-three/fiber` 9 + `@react-three/drei` 10 | 186 KB+ gz, lazy |
| | 3D post FX or compute. Pick one fork: `WebGLRenderer` + `postprocessing` (default, WebGL-only) or `WebGPURenderer` + TSL (`three/tsl`, needed for compute). Never mix | `references/gpu-surfaces.md` §9 | `postprocessing` tree-shakes; WebGPU build ~1.5× a WebGL page, lazy |
| | Deforming WebGL type; product-silhouette particles | `troika-three-text` 0.54 (keep a DOM `<h1>`); GPGPU FBO particles (desktop 65k-262k, mobile ≤ 16k) or WebGPU `instancedArray` compute (`gpu-surfaces.md` §10) | 59 KB; lazy |
| | 3D bodies that collide with each other | `@react-three/rapier` 2.2, desktop only, behind interaction. Rapier WASM (> 1 MB) is banned above the fold | ~1.65 MB WASM, lazy |
| | Designer-built hero 3D object | Spline, `React.lazy` + static poster | heavy, lazy only |
| | No-code WebGL scene from a designer | Unicorn Studio embed, one hero only | ~57 KB + scene, lazy |

Never pick: Vanta (dated 2022 cliché on three r134), Theatre.js for new work (dormant since 2024), `@studio-freight/lenis` (deprecated name), `gsap-trial` (deprecated), `@react-three/cannon` for new work (maintenance mode), `@dimforge/rapier2d-compat` for a landing toy (~1.29 MB gz). Details in `references/component-libs.md` §3 and `references/physics-and-fluid.md` §1.

Quick routing questions, asked in order:

1. Can CSS or WAAPI do it? Ship T0 and stop.
2. Is it one full-viewport or full-band 2D field? T1 raw WebGL2 unless the user wants a named preset.
3. Is it geography or a network? Cobe.
4. Is it a sequence tied to scroll or text? GSAP. Is it a UI state change in React? Motion.
5. Does it need real geometry or a model? R3F, lazy, with a poster.
6. Did the user name a library? Use it, inside the budgets, and say what it costs.

## 5. The signature moment

Pick one effect that only this product could justify. Write the mapping before coding:

```
Signature: <effect> because <product noun> <verb>.
```

| Product noun | Honest effect |
|---|---|
| Compiler, bundler, build output | Ordered Bayer dither resolving into the product shot |
| Edge network, regions, CDN | Cobe globe with real region markers and arcs |
| Sync, merge, data pipelines | Metaballs or a domain-warped field that joins two shapes |
| Terminal, CLI, agent | One `SplitText` line reveal on real CLI output, or DecryptedText on a hash |
| Print, PDF, documents | Halftone or paper-texture surface at low contrast |
| Audio, streams, realtime | A caustic or wave field driven by a real value, not by the cursor |

If you cannot fill in the sentence with a true noun from the product, ship no signature effect. A quiet page beats a decorated one.

## 6. Workflow

1. **Inventory.** List existing effects, libraries in `package.json`, framework (static HTML, React, Next, Astro, Vue, Svelte), SSR or not, theme mechanism, reduced-motion mechanism, and which skills own what (§2).
2. **Plan the ledger.** For each proposed effect fill a ledger row (§8) and check it against §3. Cut until it fits.
3. **Pick the tier** with §4 and load only the matching reference.
4. **Build behind a poster.** Render a CSS gradient (or `StaticMeshGradient`, or an image) matching the effect's colors first. Mount the effect client-only, then fade it in after its first frame.
5. **Wire the guards.** DPR clamp, `IntersectionObserver` + `visibilitychange` pause, context-loss recovery, reduced-motion/`saveData`/`deviceMemory` tiers, pointer-to-uniform without main-thread work. Use the template in `references/gpu-surfaces.md` §2.
6. **Verify.** Run `references/guardrails.md` §8: throttled CPU trace, Lighthouse CLS/INP, reduced-motion screenshot, both themes, worst-case contrast, context-loss test.
7. **Report** the ledger and anything you proposed but did not do.

### 6.1 Mounting by framework (all effects are client-only)

| Stack | Mount | Load trigger |
|---|---|---|
| Plain HTML | `<script type="module">` that imports the effect | `IntersectionObserver` on the slot |
| Next.js (App Router) | `'use client'` wrapper + `dynamic(() => import('./Fx'), { ssr: false })` | Visible, or `requestIdleCallback` after hydration |
| Astro | Island with `client:visible` (or `client:idle` above the fold) | Built in |
| Vue / Nuxt | `<ClientOnly>` + `defineAsyncComponent` | Visible |
| SvelteKit | `onMount(async () => (await import('./fx')).mount(el))` | Visible |

### 6.2 Theme contract (minimum wiring)

```js
const read = () => ['--bg', '--accent', '--fg'].map(tokenRGB);   // helper: references/gpu-surfaces.md §2
const apply = () => setUniforms(read());
new MutationObserver(apply).observe(document.documentElement,
  { attributes: true, attributeFilter: ['data-theme', 'class'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
```

A paused or reduced-motion surface repaints one frame on theme change. A surface that cannot follow tokens (Unicorn scene, Spline, Rive file) needs both themes checked by eye and noted in the ledger.

## 7. Anti-slop gate (fail any → remove or redo)

- Custom or splash cursors, click sparks, cursor trails.
- Rainbow or animated gradient text on headlines.
- Glitch text outside security, hacking or dev-tool contexts.
- Stacked atmospheres: aurora + particles + glow orbs, or two animated backgrounds on one screen.
- An effect on every section, or fade-up on every block.
- An effect unrelated to what the product does (§5 sentence fails).
- Text placed over moving pixels without passing 4.5:1 on the worst-case frame.
- A canvas as the LCP element, or a hero that is blank until JS runs.
- Smooth scroll on docs, pricing, forms or app surfaces.
- Effects that ignore `prefers-reduced-motion` or never pause offscreen.
- Rainbow splat fluid, a cursor-following chrome blob, or a magnetic sphere cluster with no product noun.
- Sound that plays without an opt-in toggle.

Full list with fixes: `references/guardrails.md` §9.

## 8. The effects ledger (always in the report)

| # | Effect | Slot | Tier / library@version | KB gz (above fold?) | Product noun | Poster / fallback | Reduced-motion frame | Pauses offscreen |
|---|---|---|---|---|---|---|---|---|
| 1 | Bayer dither hero field | hero background | T1 raw WebGL2 | 2.1 (yes) | compiler | CSS 2-stop gradient | static frame t=0 | IO + visibility |

Totals line: GPU surfaces above fold / per page, effects KB above fold, hero text effects, scroll-scrubbed sections. A loop like `hillclimb` can score from this table without reading code.

## 9. Reference index

Load only what the current decision needs. Each file stands alone.

| Decision or task | Load |
|---|---|
| Shader or GPU library choice, WebGL2 starter, token-reading helper, FBM/dither/halftone/caustic/grain recipes, Paper Shaders (incl. liquid metal, metaballs, fluted glass, lens distortion, water), shaders.com, OGL, R3F, Unicorn Studio, WebGPU + TSL vs `postprocessing` fork, troika SDF text, GPGPU / WebGPU compute particles | `references/gpu-surfaces.md` |
| Physics engine choice (matter-js, planck, Rapier, cannon), matter-js DOM-sync, springs, inertia drag, Verlet ropes, fluid sim and ripple, liquid metal, cross-browser glass refraction matrix, opt-in micro-audio | `references/physics-and-fluid.md` |
| GSAP + `useGSAP`, SplitText, ScrollTrigger, Flip; Motion with `LazyMotion`/`layoutId`/springs; Lenis setup, ScrollTrigger sync, when not to use it | `references/motion-libs.md` |
| React Bits keep/skip lists and install; Cobe, Rive, Spline usage; dated libraries to replace | `references/component-libs.md` |
| Performance, LCP/CLS/INP, low-power tiers, contrast over shaders, verification steps, anti-slop list | `references/guardrails.md` |

Typical load order: §4 picks a tier → the matching library reference → `guardrails.md` before you report.
