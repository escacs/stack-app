# Component libraries: React Bits, Cobe, Rive, Spline, and what to retire

Read when: SKILL.md §4 routes you to tier T2 (Cobe) or T4 (React Bits, Rive, Spline), or an existing page uses Vanta, Theatre.js or a gaudy React Bits component.

## 1. React Bits (reactbits.dev)

A large copy-paste library of animated React components (text, backgrounds, interactive, layout), each in four variants: JS or TS, plain CSS or Tailwind.

License: MIT + Commons Clause. Commercial use in your product is fine; reselling the components as a library is not. React Bits Pro is a separate paid, one-time license that needs a key.

### 1.1 Install

```bash
# shadcn CLI, one component, TS + Tailwind variant
npx shadcn@latest add @react-bits/BlurText-TS-TW
# variants: {Name}-JS-CSS | {Name}-JS-TW | {Name}-TS-CSS | {Name}-TS-TW
# jsrepo registry pattern: https://reactbits.dev/r/{Name}-{JS|TS}-{CSS|TW}
```

The component lands as source in your repo. You own it from then on, so edit it.

### 1.2 Keep list (tasteful at low intensity)

| Group | Component | Use it for | Dial it to |
|---|---|---|---|
| Text | `BlurText` | One h1 or subhead reveal | Words, not letters; 0.4-0.6 s; run once |
| Text | `SplitText` | Line reveal when GSAP is already on the page | Lines; same rules as `motion-libs.md` §1.3 |
| Text | `RotatingText` | One rotating product noun in the h1 ("for **CLIs**") | 3-5 real nouns; ≥ 2.5 s per noun; pause on hover; static under reduced motion |
| Text | `CountUp` | A real, verifiable number | Runs once in view; ends on the exact value; `tabular-nums` |
| Text | `ShinyText` | One small badge or "New" label | Once per page, slow, low contrast sheen |
| Text | `DecryptedText` | A hash, key or token in a dev/security product | Short strings only; never body copy |
| Background | Grainient / gradient types, `Silk`, `Iridescence` | Ambient hero band | Speed near minimum; colors from tokens; counts as the page's GPU surface |
| Background | `Dither` | Developer-tool hero | Two token colors; large pixel size |
| Background | `DotGrid` | Quiet texture behind a diagram | Low dot opacity; static under reduced motion |
| Background | `Aurora` | Only when the brand is literally about light or sky | Heavily muted, ≤ 30% opacity, never with particles |
| Interactive | `SpotlightCard` | One feature grid | Subtle radius, token color at ≤ 12% alpha |
| Interactive | `Magnet` | The primary CTA only | Strength ≤ 4 px; off on touch |
| Interactive | `Dock` | A real app or tool launcher metaphor | Only if the product has a dock-like UI |

### 1.3 Skip list (treat as AI-slop flags)

- `SplashCursor`, `TargetCursor`, `ClickSpark`, and any custom cursor replacement or cursor trail.
- `GlitchText`, `LetterGlitch` outside security or hacking contexts.
- `FallingText`, `Ballpit`, `Hyperspeed`, and other toy physics or warp-speed backgrounds.
- Rainbow `GradientText` on headlines.
- Any second animated background on the same screen, or a background on every section.

### 1.4 Taming copied components (required)

1. Check imports. Several backgrounds pull `ogl` or `three`. That makes them a GPU surface and adds to the 60 KB budget.
2. Replace hardcoded hex props with token values (`tokenRGB` in `gpu-surfaces.md` §2) and re-read on theme change.
3. Add an `IntersectionObserver` pause and a `visibilitychange` pause; copied code usually has neither.
4. Add reduced-motion handling: render the final state for text, a static frame for backgrounds.
5. Clamp the canvas DPR to 1.5 and cap decorative loops at 30 fps.
6. Mount client-only, behind a CSS poster that matches its colors.

## 2. Modern picks

### 2.1 Cobe (`cobe` 2.2.0, MIT, 7.2 KB gz)

The lightest honest "global network" visual. v2 added arcs between points, marker elevation, and CSS anchor variables (`--cobe-visible-{id}`) for pinning HTML labels to markers. The often-quoted 5 KB size is from v1.

```js
import createGlobe from 'cobe';
const [bg, accent, fg] = ['--bg', '--accent', '--fg'].map((t) => tokenRGB(t));
let phi = 0;
const globe = createGlobe(canvas, {
  devicePixelRatio: Math.min(devicePixelRatio, 1.5),
  width: size * 2, height: size * 2,
  phi: 0, theta: 0.25, dark: isDark ? 1 : 0, diffuse: 1.2,
  mapSamples: 16000, mapBrightness: 6,
  baseColor: bg, markerColor: accent, glowColor: fg,
  markers: regions.map((r) => ({ location: [r.lat, r.lng], size: 0.04 })),  // real regions only
  onRender: (state) => { if (!reduce) phi += 0.003; state.phi = phi; },
});
// on unmount or route change: globe.destroy()
```

- Markers must be real data (actual regions, PoPs, customers by consent). Invented dots are fabricated proof.
- Before using arcs, elevation or anchor variables, read the v2 README for the exact option names; this snippet uses the core options shared with v1.
- Pause offscreen: destroy on `IntersectionObserver` exit and recreate on enter, unless your version exposes a pause API.
- Reserve a square box (`aspect-ratio: 1`) and fade the canvas in after the first frame.

### 2.2 Rive (`@rive-app/canvas-lite` 2.60.0, MIT, 62 KB + WASM)

Use for interactive illustrations and icons that have real state logic (hover, toggle, progress, success). Designers build the state machine; code only flips inputs.

```js
import { Rive, Layout, Fit, Alignment, RuntimeLoader } from '@rive-app/canvas-lite';
RuntimeLoader.setWasmUrl('/rive/rive.wasm');      // self-host the WASM; avoid a third-party CDN fetch
const r = new Rive({
  src: '/rive/onboarding.riv', canvas, stateMachines: 'Main', autoplay: !reduce,
  layout: new Layout({ fit: Fit.Contain, alignment: Alignment.Center }),
  onLoad: () => {
    r.resizeDrawingSurfaceToCanvas();
    const done = r.stateMachineInputs('Main').find((i) => i.name === 'done');
    form.addEventListener('submit', () => { if (done) done.value = true; });
  },
});
// offscreen: r.pause(); back in view: r.play(); unmount: r.cleanup()
```

- React: `@rive-app/react-canvas-lite` with `useRive({ src, stateMachines, autoplay })`.
- Load it lazily below the fold or after first paint. The WASM fetch is the real cost.
- `canvas-lite` omits some renderer features (rich text, some image features). Use the full `@rive-app/canvas` only if the file needs them.

### 2.3 Spline (`@splinetool/react-spline` 4.2.0, runtime 2.0.249)

One designer-built 3D hero object, no more. The runtime is heavy (several hundred KB, not verified), and npm lists no SPDX license, so check Spline's terms for the project.

```tsx
const Spline = lazy(() => import('@splinetool/react-spline'));

<div className="hero-3d" style={{ aspectRatio: '16 / 10', position: 'relative' }}>
  <img src="/hero-3d-poster.avif" alt="" width={1600} height={1000} fetchPriority="high"
       style={{ position: 'absolute', inset: 0, opacity: ready ? 0 : 1, transition: 'opacity 400ms' }} />
  {inView && !reduce && !lowPower && (
    <Suspense fallback={null}>
      <Spline scene="https://prod.spline.design/SCENE_ID/scene.splinecode" onLoad={() => setReady(true)} />
    </Suspense>
  )}
</div>
```

- The poster is a render of the same scene, and it is the LCP element. The scene never is.
- Enable geometry compression and texture downscaling in Spline's export settings.
- Next.js: `@splinetool/react-spline/next` gives a server-rendered placeholder.
- On mobile and low-power tiers, keep the poster only.

## 3. Modern vs dated

| Library | Status | Verdict | Replace with |
|---|---|---|---|
| Cobe 2.x | Active, 7.2 KB | Modern. Best globe per byte | n/a |
| Rive (`canvas-lite`) | Active | Modern. Best for stateful illustration | n/a |
| Spline | Active, heavy | Use for one lazy hero object with poster | R3F if the team writes 3D code |
| Paper Shaders | Active, 0.0.x | Modern. Pin exact version | n/a |
| `shaders` (shaders.com) | Active, WebGPU | Modern. Needs fallback | n/a |
| React Bits | Active | Keep list only (§1.2) | n/a |
| Theatre.js (`@theatre/core` 0.7.2) | Dormant on npm since May 2024 | Do not start new work on it | GSAP timelines, or Motion for React state |
| Vanta (`vanta` 0.5.24) | Last publish September 2022, ships against three r134 as a global | Dated; its birds, net, fog and waves effects are recognizable clichés | Raw WebGL2 recipe or Paper Shaders (`gpu-surfaces.md` §3-4) |
| `@studio-freight/lenis` | Deprecated name | Migrate | `lenis` |
| `gsap-trial`, GSAP Club registry | Obsolete since 3.13 | Remove | `gsap` (all plugins included) |
| particles.js-style confetti or star fields | n/a | Slop flag on product pages | Nothing, or one honest T1 surface |

When you find a dated library on an existing page, propose the replacement in the ledger. Swap it only if the user or the layout owner agrees, since the replacement may change the hero's look.
