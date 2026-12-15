# Physics, fluid, liquid glass and micro-audio

Read when: a signature moment needs tossable pills, a hanging cable or lanyard, spring or inertia drag, an interactive fluid or ripple field, refraction or "liquid glass", or a tactile click sound (SKILL.md §4 tiers T1, T3, T4).

Versions and gzip sizes were measured on 2026-12-15 (`npm view`, then `gzip -9` of each package's shipped build). Browser-support notes below come from knowledge and were not re-checked against caniuse; confirm them before quoting to a user. Re-check sizes with `npm view <pkg> version` before pinning.

Every toy in this file obeys the same four rules from `guardrails.md`: lazy-load on visibility, pause offscreen and in hidden tabs, show a settled static frame under reduced motion, and use the product's real nouns as the bodies, dye or lens subject.

## 1. Physics engine picker

| Package | Version | Gzip | Init | Use | Verdict |
|---|---|---|---|---|---|
| `matter-js` | 0.20.0 | **25.8 KB** | Sync | 2D pill piles, falling tags, gravity playgrounds. Deep stacks jitter; raise `positionIterations` | **Default 2D toy engine** |
| `planck` (was `planck-js`) | 1.5.1 | 55 KB | Sync | Box2D port. Use when stacks must settle cleanly | 2D when stacking matters |
| `@react-three/rapier` | 2.2.0 | wrapper + rapier3d WASM (~1.65 MB in the compat build) | async WASM | Real 3D bodies that collide with each other | **3D default, lazy, desktop only**, behind interaction or visibility |
| `@dimforge/rapier2d-compat` | 0.21.0 | **~1.29 MB** (WASM inlined as base64; plain `.wasm` ~906 KB) | `await RAPIER.init()` | Deterministic 2D for a real app or game | **Banned above the fold.** Never for a hero toy |
| `cannon-es` | 0.20.0 | 74.5 KB | Sync | Pure JS, under ~20 bodies | Dated (last publish 2022-08). Acceptable only if already in the project |
| `@react-three/cannon` | 6.6.0 | worker-based | | Maintenance mode | **Never for new work.** Use `@react-three/rapier` or no engine |

Rule: a hero object that only needs to "float and get nudged" uses no engine. Use a spring toward the rest pose plus a pointer impulse (§3), which costs 0 KB. Reach for an engine only when bodies collide with each other.

## 2. matter-js DOM-sync recipe

Physics runs headless; each body drives a real DOM `<span>` with `transform`, so text stays crisp, selectable and readable by screen readers. Keep it to ≤ 40 bodies.

```js
// pills.js — lazy-imported when the section enters view
export async function mountPills(box, labels /* real product nouns */) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.hasAttribute('data-reduce-motion');
  const { Engine, Bodies, Body, Composite, Mouse, MouseConstraint, Events } = (await import('matter-js')).default;
  const engine = Engine.create({ enableSleeping: true, positionIterations: 8 });
  const els = [...box.querySelectorAll('[data-pill]')];   // spans already in the DOM, laid out by the layout owner
  let walls = [];
  const buildWalls = () => {
    Composite.remove(engine.world, walls);
    const { width: w, height: h } = box.getBoundingClientRect(), t = 200;
    walls = [Bodies.rectangle(w / 2, h + t / 2, w * 2, t, { isStatic: true }),
             Bodies.rectangle(-t / 2, h / 2, t, h * 3, { isStatic: true }),
             Bodies.rectangle(w + t / 2, h / 2, t, h * 3, { isStatic: true })];
    Composite.add(engine.world, walls);
  };
  buildWalls();
  const bodies = els.map((el, i) => {
    const r = el.getBoundingClientRect();
    return Bodies.rectangle(40 + (i * 53) % (box.clientWidth - 80), -60 - i * 40, r.width, r.height,
      { chamfer: { radius: r.height / 2 }, restitution: 0.2, friction: 0.3 });
  });
  Composite.add(engine.world, bodies);

  const paint = () => bodies.forEach((b, i) => {
    const el = els[i];
    el.style.transform = `translate3d(${b.position.x - el.offsetWidth / 2}px,${b.position.y - el.offsetHeight / 2}px,0) rotate(${b.angle}rad)`;
  });

  if (reduce) {                                // settled static layout: pre-simulate, paint once, stop
    for (let s = 0; s < 300; s++) Engine.update(engine, 1000 / 60);
    paint(); return () => {};
  }

  const mc = MouseConstraint.create(engine, { mouse: Mouse.create(box), constraint: { stiffness: 0.2 } });
  Composite.add(engine.world, mc);
  box.style.touchAction = 'pan-y';             // page still scrolls; drag starts only on direct hits

  const STEP = 1000 / 60; let acc = 0, last = 0, raf = 0, visible = false;
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    acc += Math.min(now - (last || now), 100); last = now;   // clamp after tab switches
    while (acc >= STEP) { Engine.update(engine, STEP); acc -= STEP; }
    paint();
    if (bodies.every((b) => b.isSleeping) && !mc.body) stop();   // everything settled: no rAF
  };
  const start = () => { if (!raf && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(loop); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  Events.on(mc, 'startdrag', start);
  bodies.forEach((b) => Events.on(b, 'sleepEnd', start));
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); });
  const ro = new ResizeObserver(buildWalls);
  const onVis = () => (document.hidden ? stop() : start());
  io.observe(box); ro.observe(box); document.addEventListener('visibilitychange', onVis);
  return () => { stop(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', onVis);
    Engine.clear(engine); };
}
```

- Fixed timestep: `Engine.update(engine, 1000/60)` from an accumulator, never `delta = now - last`. Variable steps explode stacks.
- Sleeping: `enableSleeping: true` and stop rAF when every body sleeps. Wake on drag or `sleepEnd`.
- Pause offscreen with `IntersectionObserver` and `visibilitychange`, as in `gpu-surfaces.md` §2.
- Reduced motion: pre-simulate 300 steps synchronously and paint the settled frame. The same pills sit in a natural pile with no motion. Without JS, the spans render as a normal wrapped row.
- Signature use: the product's real integration names, supported languages or plan features drop in once the section enters view. A pile of generic shapes fails §5.

## 3. Zero-dependency springs, inertia and Verlet

### 3.1 Damped spring (semi-implicit Euler)

```js
// a = (-k(x - target) - c v) / m; v += a dt; x += v dt
function spring(x, v, target, dt, { k = 300, c = 26, m = 1 } = {}) {
  const a = (-k * (x - target) - c * v) / m; v += a * dt; return [x + v * dt, v];
}
```

| Preset | k | c | Feel |
|---|---|---|---|
| Snappy UI | 300 | 26 | ζ ≈ 0.75, one tiny overshoot |
| Soft float | 120 | 14 | Hero object drifting back to rest |
| Wobbly toy | 180 | 8 | Visible bounce; toys only, never UI |

Step with a fixed `dt = 1/120` sub-step if frames are long. For DOM, Motion's `spring` (`motion` is already in the skill) is fine; in R3F use `maath/easing.damp3`.

- Magnetic hover: `offset = clampLen((pointer - center) * s, radius)` with `s = 0.2-0.35`, then spring back to 0 on `pointerleave`. Off on `(pointer: coarse)`.
- Inertia drag: keep the last 3 `pointermove` samples, take velocity from them on release, then integrate `v *= 0.95 ** (dt * 60)` until `|v| < 0.01`.
- Reduced motion: collapse every spring to an instant snap (`x = target; v = 0`). No oscillation.

### 3.2 Verlet rope, cable or lanyard (~2 KB)

```js
// points: [{x, y, px, py, pinned}], segment length L
function verlet(points, L, dt, gravity = 1800, damping = 0.99, iters = 6) {
  for (const p of points) if (!p.pinned) {
    const vx = (p.x - p.px) * damping, vy = (p.y - p.py) * damping;
    p.px = p.x; p.py = p.y; p.x += vx; p.y += vy + gravity * dt * dt;
  }
  for (let k = 0; k < iters; k++) for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1e-6, diff = (d - L) / d / 2;
    if (!a.pinned) { a.x += dx * diff; a.y += dy * diff; }
    if (!b.pinned) { b.x -= dx * diff; b.y -= dy * diff; }
  }
}
```

Draw with Canvas2D `quadraticCurveTo` through midpoints, stroke in a token color. Drag by pinning the grabbed point to the pointer. 3-8 constraint iterations is enough; 20×20 cloth uses the same loop with a grid of constraints.

- Signature use: a badge or lanyard hanging from the top of the viewport carrying the user's own signup ticket, or a cable joining two real integration logos that swings when a node is dragged.
- Reduced motion: draw the rope at rest (a catenary from the pinned points) and do not run the loop.

## 4. Interactive fluid and ripple

### 4.1 2D Navier-Stokes (Dobryakov pattern)

Pavel Dobryakov's MIT `WebGL-Fluid-Simulation` pipeline, all on ping-pong framebuffers: advect velocity → curl/vorticity (optional) → divergence → 20-30 Jacobi pressure iterations → subtract pressure gradient → advect dye. `webgl-fluid-enhanced` 0.8.0 (~20 KB gz) wraps it, but its last publish was 2024-10, so vendor the source (keep the MIT notice) instead of depending on it.

| Tier | Sim res | Dye res | Pressure iters | Notes |
|---|---|---|---|---|
| Desktop `full` | 128-256 | 512-1024 | 20-30 | DPR ≤ 1.5 for the display pass |
| Mobile / `lite` | 64 | 256 | 15-20 | Drop vorticity and bloom |
| `static` / reduced motion | none | none | none | Show a still frame (one pre-run image) |

- Float targets: request `EXT_color_buffer_half_float` (WebGL1) or `EXT_color_buffer_float` (WebGL2), and check `OES_texture_half_float_linear`. Render to `HALF_FLOAT`. Older iOS supported `HALF_FLOAT` without linear filtering: detect it and do manual bilinear sampling in the advect shader, or fall back to the poster.
- Dye color comes from tokens: monochrome or a single accent at low alpha (`tokenRGB('--accent')`), never the default random-hue `SPLAT_COLOR`. No rainbow splats and no default bloom.
- Drive it with real data rather than the cursor where possible: a streaming product's events inject dye at their source position, or a dataset drop zone splats on `dragover`.
- Pause on `visibilitychange` and when offscreen. One canvas, counted as a GPU surface in SKILL.md §3.

### 4.2 Height-field ripple (cheaper, reads as "tactile")

Two R16F/RGBA16F buffers, swapped each step:

```glsl
// sim pass: uPrev = height at t-1, uCurr = height at t
float n = texture(uCurr, uv + vec2(px.x,0)).r + texture(uCurr, uv - vec2(px.x,0)).r
        + texture(uCurr, uv + vec2(0,px.y)).r + texture(uCurr, uv - vec2(0,px.y)).r;
float h = (n * 0.5 - texture(uPrev, uv).r) * 0.985;   // damping
// display pass: offset a texture lookup by the height gradient
vec2 g = vec2(dFdx(h), dFdy(h)); col = texture(uScene, uv + g * 0.02).rgb;
```

Add drops at pointer or event positions. Paper `Water` is the preset alternative when no custom input is needed. Reduced motion: no drops, render the undisturbed surface.

## 5. Liquid metal, metaballs and optical glass

### 5.1 Liquid metal and SDF metaballs

- 2D, no GLSL: Paper `LiquidMetal` with an SVG logo mask (`u_image`: R = edge gradient, G = opacity) or a built-in shape (`u_shape`: 0 none, 1 circle, 2 daisy, 3 diamond, 4 metaballs). Chromatic dispersion via `u_shiftRed` / `u_shiftBlue`.
- Custom 2D: one fragment shader, SDF circles joined with polynomial `smin(a, b, k)`. Fake matcap shading: `normal = normalize(vec3(grad(sdf), 1.))`, then sample a token-tinted studio gradient by `reflect()`.
- 3D: `MeshPhysicalMaterial({ metalness: 1, roughness: 0.05-0.15, clearcoat: 1, iridescence: 0.3-1, iridescenceIOR: 1.3 })` lit by `RoomEnvironment` or a 1k `.hdr`. Add vertex noise with `three-custom-shader-material` 6.4.
- Raymarched 3D SDF metaballs: one fullscreen pass, ≤ 64 steps, rendered at 0.5-0.75× DPR.
- Only when the noun is metal, hardware, or a merge/join concept: the product's logomark polished into chrome, branches merging into main, queues coalescing. A chrome blob that follows the cursor is rejected (`guardrails.md` §9).
- Fallback: mobile swaps 3D HDRI scenes for Paper 2D or a pre-rendered AVIF/WebM; reduced motion freezes one frame (the static logo mask is a strong poster).

### 5.2 Optical "Liquid Glass" refraction matrix

| Technique | Chromium | Safari | Firefox | Verdict |
|---|---|---|---|---|
| `backdrop-filter: blur() saturate()` | Yes | Yes (keep `-webkit-` for older iOS) | Yes | Safe frosted glass. No refraction |
| `backdrop-filter: url(#svgFilter)` with `feDisplacementMap` | Yes | **Ignored** | **Ignored** | **Chromium only.** The trick behind every "Apple Liquid Glass in CSS" demo |
| `filter: url(#displace)` on the element's own content | Yes | Yes (slower, occasional artifacts) | Yes | Cross-browser, but distorts the element itself, not what is behind it |
| Paper `FlutedGlass` / `LensDistortion` over an image or shader | Yes | Yes | Yes | **Cross-browser preset refraction** of what that canvas draws |
| Custom shader lens (SDF rounded rect, `offset = normal.xy * thickness * (1 - 1/ior)`, R/G/B sampled at slightly different offsets) | Yes | Yes | Yes | Cross-browser; refracts only what the GPU drew |
| Three.js `MeshPhysicalMaterial` `transmission` + `thickness` + `ior` (+ `iridescence`), or drei `MeshTransmissionMaterial` | Yes | Yes | Yes | Real 3D glass; one extra scene render, desktop only |

Build order for DOM glass:

1. Base (all browsers): `backdrop-filter: blur(12px) saturate(1.4)` with `-webkit-` prefix, an inset gradient border, a specular hairline, and a ≤ 6% noise PNG. This is the frosted fallback and must look finished on its own.
2. Enhancement (Chromium only): add the `url(#displace)` layer. Gate it with a real engine check, because `@supports (backdrop-filter: url(#x))` returns true in Safari even though Safari ignores the filter.
3. Hero glass over a GPU background: refract inside the same shader that draws the background, or use Paper `FlutedGlass` / `LensDistortion`. Never stack a second canvas for the lens.

- Budget: ≤ 3 `backdrop-filter` layers per viewport; none on long scrolling lists on mobile Safari. `transmission` doubles render cost, so desktop only.
- Legibility: text on glass passes 4.5:1 against the worst frame behind it (`guardrails.md` §7). Raise blur or add a token scrim before lowering text contrast.
- Signature use: a command palette or launcher floating over a live gradient, or a magnifier lens over a rendered dashboard screenshot that enlarges a real metric.

## 6. Opt-in tactile micro-audio

Sound is **off by default**. A visible speaker toggle starts muted; the `AudioContext` is created or resumed only inside that toggle's click handler (autoplay policy blocks it otherwise). `prefers-reduced-motion` does not cover audio, so the toggle is the control.

```js
// tick.js — ~15 lines, 0 KB dependency
let ctx = null, on = (() => { try { return localStorage.getItem('fx-sound') === 'on'; } catch { return false; } })();
export function setSound(next) {                       // call only from the toggle's click handler
  on = next; try { localStorage.setItem('fx-sound', on ? 'on' : 'off'); } catch {}
  if (on) { ctx ??= new AudioContext(); ctx.resume(); }
}
export function tick(gain = 0.12) {                    // ≤ -18 dBFS
  if (!on || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(1800, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.04);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.06);
}
```

A stored `on` from a past visit still needs a gesture to start the context: show the toggle as on, and call `setSound(true)` on the first pointerdown anywhere.

- `zzfx` 1.4.0 (**3.6 KB gz**) when you want a palette of parametric sounds as arrays. `tone` (~80-100 KB gz) is overkill for clicks.
- Discrete events only: a toggle flip, a key on a demo keyboard, a pill landing in the physics pile (scale gain by impact speed, 40 ms cooldown per body). Never on hover over large areas, scroll, or ambient loops.
- Mobile Safari stays silent when the ringer switch is off. That is acceptable.
- Toggle markup: a real `<button aria-pressed="false" aria-label="Sound effects">`, keyboard reachable.
- Signature use: a hardware-style keyboard or knob demo for a shortcuts-first app, or a soft tock when an integration pill lands.
