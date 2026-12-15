# GPU surfaces: shaders, WebGL2, WebGPU, 3D

Read when: picking a shader or GPU library (SKILL.md §4, tiers T1, T2, T4), writing a fragment shader, wiring a canvas to theme tokens, choosing between WebGPU + TSL and `postprocessing`, or adding kinetic WebGL type or GPGPU particles. Physics, fluid, glass refraction and audio live in `references/physics-and-fluid.md`.

Versions and licenses were checked with `npm view` in late 2026. Re-check with `npm view <pkg> version license` before pinning.

## 1. Library tiers

| Library | Version | License | Gzip | Runtime | Use for |
|---|---|---|---|---|---|
| Raw WebGL2 (hand-written) | n/a | yours | 1-3 KB | WebGL2 | One fullscreen fragment field. Full control over DPR, pausing, poster |
| `@paper-design/shaders-react` | 0.0.84 (pin exact) | Apache-2.0 | ~85 KB full barrel; tree-shakes per shader | WebGL, zero deps | Designer presets: gradients, dither, halftone, metaballs, god rays, liquid metal |
| `shaders` (shaders.com) | 5.0.2 | MIT engine; Pro shaders under shaders.com license | measure | WebGPU via `typegpu` | Shaders designed in the shaders.com canvas app or by its agent, exported as framework code |
| `ogl` | 1.0.11 | Unlicense | 34 KB full; core much smaller | WebGL1/2 | A few meshes, instancing, a post pass, without three |
| `three` + `@react-three/fiber` + `@react-three/drei` | 0.187 / 9.8 / 10.7 | MIT | 186 KB+ for three | WebGL2, optional `WebGPURenderer` | Real 3D, GLTF, environment light, transmission, post-processing (`postprocessing` 6.39, Zlib) |
| Unicorn Studio | UMD v2.6.2 (CDN) | proprietary SaaS | ~57 KB runtime + scene | WebGL2 | A no-code designer scene for one hero |

Selection rule: raw WebGL2 for a single 2D field; Paper when a preset already matches and the team wants props instead of GLSL; shaders.com when the team designs in that app and accepts WebGPU-first with a fallback; OGL for light geometry; R3F only when there is real geometry; Unicorn only when a designer hands over a scene.

All of them are client-only. In Next.js mount them in a `'use client'` component loaded with `dynamic(() => import('./Surface'), { ssr: false })`. In Astro use `client:visible`. In plain HTML, `type="module"` plus an `IntersectionObserver` trigger.

## 2. Raw WebGL2 starter (copy, then edit the fragment shader)

One fullscreen triangle, no buffers. Theme-aware, DPR-clamped, paused offscreen and in hidden tabs, survives context loss, freezes under reduced motion, writes pointer to a ref only.

```html
<div class="fx-slot" aria-hidden="true">  <!-- parent is sized by the layout owner -->
  <canvas class="fx-canvas"></canvas>
</div>
<style>
  .fx-slot { position:absolute; inset:0; overflow:hidden; pointer-events:none;
    /* poster: same palette as the shader, paints before JS */
    background: radial-gradient(120% 80% at 30% 20%, var(--fx-a, var(--accent)) 0%, transparent 60%), var(--bg); }
  .fx-canvas { width:100%; height:100%; display:block; opacity:0; transition:opacity 400ms ease-out; }
  .fx-canvas.is-live { opacity:1; }
</style>
```

```js
// fx-surface.js  (~3 KB minified with a small shader)
let probe, px;                                        // created lazily: safe to import during SSR

// Resolve any CSS color (hex, rgb, oklch, color-mix, light-dark, var()) to sRGB 0..1
export function tokenRGB(name, el = document.documentElement) {
  probe ??= document.createElement('i');
  px ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  probe.style.color = `var(${name})`;
  el.appendChild(probe);
  const css = getComputedStyle(probe).color;       // browser resolves var/light-dark/color-mix
  probe.remove();
  px.clearRect(0, 0, 1, 1); px.fillStyle = css; px.fillRect(0, 0, 1, 1);
  const [r, g, b] = px.getImageData(0, 0, 1, 1).data; // any color space → sRGB bytes
  return [r / 255, g / 255, b / 255];
}

const VS = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;

export function mountSurface(canvas, FS, { tokens = ['--bg', '--accent', '--fg'], fps = 30 } = {}) {
  const mq = (q) => matchMedia(q);
  const reduce = () => mq('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.hasAttribute('data-reduce-motion');
  const lowPower = (navigator.connection?.saveData) || (navigator.deviceMemory ?? 8) < 4;
  const dprCap = lowPower ? 1 : 1.5;
  let gl, prog, u = {}, raf = 0, visible = false, live = false, t0 = performance.now(), last = 0;
  const pointer = { cx: -1, cy: -1 };                   // raw client coords: events write, rAF reads

  function compile() {
    gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true,
      powerPreference: 'low-power', preserveDrawingBuffer: false });
    if (!gl) return false;                               // poster stays; done
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    for (const n of ['uRes', 'uTime', 'uPointer', 'uDpr', 'uC0', 'uC1', 'uC2']) u[n] = gl.getUniformLocation(prog, n);
    resize(); readTheme(); return true;
  }
  function readTheme() {
    if (!gl) return;
    tokens.forEach((t, i) => gl.uniform3fv(u['uC' + i], tokenRGB(t)));
    if (!raf) draw(performance.now());                   // repaint a frozen frame in the new theme
  }
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, dprCap);
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(width * dpr)); canvas.height = Math.max(1, Math.round(height * dpr));
    if (!gl) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.uRes, canvas.width, canvas.height); gl.uniform1f(u.uDpr, dpr);
  }
  function draw(now) {
    gl.uniform1f(u.uTime, reduce() ? 0 : (now - t0) / 1000);
    const r = canvas.getBoundingClientRect();            // one layout read per frame, inside rAF
    gl.uniform2f(u.uPointer, pointer.cx < 0 ? .5 : (pointer.cx - r.left) / r.width,
                             pointer.cy < 0 ? .5 : 1 - (pointer.cy - r.top) / r.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!live) { live = true; requestAnimationFrame(() => canvas.classList.add('is-live')); }
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / fps) return;
    last = now; draw(now);
  }
  const start = () => { if (!raf && gl && visible && !document.hidden && !reduce()) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); },
    { rootMargin: '100px' });
  const ro = new ResizeObserver(() => { resize(); if (!raf && gl) draw(performance.now()); });
  const mo = new MutationObserver(readTheme);
  const onVis = () => (document.hidden ? stop() : start());
  const onScheme = () => readTheme();
  const onMotion = () => { stop(); reduce() ? gl && draw(performance.now()) : start(); };
  const onMove = (e) => { pointer.cx = e.clientX; pointer.cy = e.clientY; };   // no layout, no work
  const onLost = (e) => { e.preventDefault(); stop(); };
  const onRestored = () => { compile(); start(); };

  if (!compile()) return () => {};
  draw(performance.now());                               // first frame, then fade in
  io.observe(canvas); ro.observe(canvas);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'data-reduce-motion'] });
  document.addEventListener('visibilitychange', onVis);
  mq('(prefers-color-scheme: dark)').addEventListener('change', onScheme);
  mq('(prefers-reduced-motion: reduce)').addEventListener('change', onMotion);
  addEventListener('pointermove', onMove, { passive: true });
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return function destroy() {
    stop(); io.disconnect(); ro.disconnect(); mo.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    mq('(prefers-color-scheme: dark)').removeEventListener('change', onScheme);
    mq('(prefers-reduced-motion: reduce)').removeEventListener('change', onMotion);
    removeEventListener('pointermove', onMove);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
```

In React, call `mountSurface` inside `useEffect` and return `destroy`. Do not keep the GL objects in state.

### Shared fragment preamble

```glsl
#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uPointer; uniform float uDpr;
uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2;   // --bg, --accent, --fg from tokens
out vec4 outColor;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= .5; } return v; }
float luma(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
```

## 3. Recipes (append one `main` to the preamble)

Keep every recipe inside a 2-3 stop palette from tokens, slow time (`uTime * 0.03-0.08`), and low contrast in any region that sits behind text.

### 3.1 Domain-warped FBM (Inigo Quilez warp)

```glsl
void main(){
  vec2 p = gl_FragCoord.xy / uRes.y * 1.6;
  float t = uTime * .05;
  vec2 q = vec2(fbm(p), fbm(p + vec2(5.2, 1.3)));
  vec2 r = vec2(fbm(p + 4. * q + vec2(1.7, 9.2) + t), fbm(p + 4. * q + vec2(8.3, 2.8) - t));
  float f = fbm(p + 4. * r);
  vec3 col = mix(uC0, uC1, smoothstep(.35, .85, f));
  col = mix(col, uC0, .55);                         // pull toward background: ambient, not loud
  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * .04;  // grain kills banding
  outColor = vec4(col, 1.);
}
```

### 3.2 Ordered Bayer dithering (crisp at CSS-pixel scale)

```glsl
float bayer2(vec2 a){ a = floor(a); return fract(dot(a, vec2(.5, a.y * .75))); }
float bayer4(vec2 a){ return bayer2(.5 * a) * .25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(.5 * a) * .25 + bayer2(a); }
void main(){
  float cell = 2.;                                   // dither cell in CSS px
  vec2 css = floor(gl_FragCoord.xy / (uDpr * cell));
  vec2 uv = css * cell * uDpr / uRes;
  float field = fbm(uv * 3. + vec2(uTime * .04, 0.));
  field = mix(field, 1. - uv.y, .5);                 // vertical bias: light falls from top
  float on = step(bayer8(css), field);
  outColor = vec4(mix(uC0, uC1, on * .85), 1.);      // 2 token colors; add uC2 for a 3-level ramp
}
```

### 3.3 Halftone

```glsl
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
void main(){
  float cellPx = 8. * uDpr;
  vec2 p = rot(radians(30.)) * gl_FragCoord.xy / cellPx;
  vec2 g = fract(p) - .5;
  vec2 cellCenter = (rot(radians(-30.)) * (floor(p) + .5)) * cellPx / uRes;
  float l = fbm(cellCenter * 2.5 + uTime * .03);     // or sample an image texture here
  float r = sqrt(1. - l) * .5;                       // darker → larger dot
  float aa = 1.5 / cellPx;
  float dotMask = 1. - smoothstep(r - aa, r + aa, length(g));
  outColor = vec4(mix(uC0, uC2, dotMask * .35), 1.); // low ink: a texture, not a pattern shout
}
```

CMYK variant: four passes at 15°, 75°, 0°, 45°, multiplied. Use it only for print or document products.

### 3.4 Subtle caustic over grain

```glsl
float caustic(vec2 p, float t){
  float c = 0.;
  for (int i = 1; i < 4; i++) { float fi = float(i);
    p += vec2(sin(p.y * fi + t * .3), cos(p.x * fi - t * .2)) * .4 / fi;
    c += abs(sin(p.x + p.y)); }
  return pow(1. - c / 3., 4.);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes.y * 3.;
  vec3 col = mix(uC0, uC1, .12);
  col += uC1 * caustic(uv, uTime) * .08;             // 5-10% light, never a disco floor
  col += (hash(gl_FragCoord.xy + fract(uTime) * 57.) - .5) * .035;
  outColor = vec4(col, 1.);
}
```

### 3.5 Chromatic aberration (edges only)

Sample R, G, B at radial offsets of `0.002-0.006 * distance(uv, center)`. Mask it to the outer 20% of the canvas and keep it out of any text box. Skip it entirely if the canvas sits under body copy.

## 4. Paper Shaders

```tsx
'use client';
import { GrainGradient, StaticMeshGradient, Dithering } from '@paper-design/shaders-react'; // named imports only

<GrainGradient style={{ position: 'absolute', inset: 0 }} colors={palette} speed={0.2} />
```

- Every shader exports presets (`meshGradientPresets`, etc.). Start from `{...meshGradientPresets[0].params}` and override colors with token values from `tokenRGB` converted to hex or CSS strings.
- Tasteful picks: `GrainGradient` or `MeshGradient` at speed 0.1-0.3 behind a hero; `Dithering` or `HalftoneDots` for developer tools; `StaticMeshGradient` as a zero-runtime poster or reduced-motion frame; `PulsingBorder` on one CTA or AI input.
- Avoid as a default: `LiquidMetal`, `GemSmoke`, `SmokeRing` unless the product noun is literally metal, gems or smoke.
- Noun-gated highlights (full recipes and fallbacks in `references/physics-and-fluid.md` §4-5):

| Shader | What it does | Honest use |
|---|---|---|
| `LiquidMetal` | Chrome over an SVG/image mask (`u_image`: R edge gradient, G opacity) or a built-in `u_shape` (0 none, 1 circle, 2 daisy, 3 diamond, 4 metaballs); `u_shiftRed`/`u_shiftBlue` for dispersion | The product's logomark polished into chrome; hardware products |
| `Metaballs` | Merging SDF blobs | Merge, sync, join, queue-coalescing nouns |
| `FlutedGlass` | Ribbed-glass refraction over an image | Cross-browser glass panel over a product shot or field |
| `LensDistortion` | Lens bulge and chromatic split over an image | Magnifier over a real dashboard metric |
| `Water` | Caustic water surface | Preset alternative to the height-field ripple |

Full shader list in 0.0.84: `color-panels dithering dot-grid dot-orbit fluted-glass gem-smoke god-rays grain-gradient halftone-cmyk halftone-dots image-dithering lens-distortion liquid-metal mesh-gradient metaballs neuro-noise paper-texture perlin-noise pulsing-border simplex-noise smoke-ring spiral static-mesh-gradient static-radial-gradient swirl voronoi warp water waves`.
- Pin the exact version (`"@paper-design/shaders-react": "0.0.84"`). 0.0.x ships breaking prop changes.
- Apache-2.0: keep LICENSE and NOTICE if you vendor source.
- Check whether your pinned version pauses offscreen and honors reduced motion. If it does not, wrap the shader in a component that sets `speed={0}` (or swaps to the `Static*` variant) when an `IntersectionObserver` reports hidden and when `prefers-reduced-motion: reduce` matches.

## 5. shaders.com (`shaders`)

- A desktop canvas app (with a coding agent) by Shader Effects Inc. that exports framework code backed by the MIT `shaders` engine, which runs on WebGPU through TypeGPU. Peers: React 18/19, Vue 3.5, Svelte 5, Solid.
- Paste the exported component as generated, then wrap it in the guards from §2: client-only mount, poster underneath, IO pause, reduced-motion freeze.
- Feature-detect before mounting: `if (!('gpu' in navigator) || !(await navigator.gpu.requestAdapter())) keepPoster()`. Ship a CSS or WebGL2 fallback for browsers without WebGPU.
- Pro shaders (paid tier) may be used in your own and client projects but not resold or redistributed as shaders. Exported shaders stay licensed after cancelling. Do not quote component counts; sources disagree.

## 6. OGL

```js
import { Renderer, Program, Mesh, Triangle } from 'ogl';
const renderer = new Renderer({ dpr: Math.min(devicePixelRatio, 1.5), alpha: true, antialias: false });
const gl = renderer.gl; slot.appendChild(gl.canvas);
const mesh = new Mesh(gl, { geometry: new Triangle(gl), program: new Program(gl, { vertex, fragment, uniforms }) });
// loop: renderer.render({ scene: mesh }) under the same IO/visibility/fps guards as §2
```

Import named modules only; the full package is 34 KB gz, the core used above is a fraction. Last publish January 2025, stable API.

## 7. Three.js, R3F, Drei

```tsx
const Scene = dynamic(() => import('./Scene'), { ssr: false });   // never in the first bundle

const [dpr, setDpr] = useState(1.5);
<Canvas dpr={dpr} frameloop={visible && !reduced ? 'always' : 'never'}
        gl={{ powerPreference: 'low-power', antialias: false }}>
  <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.5)} />
  ...
</Canvas>
```

- Use `frameloop="demand"` plus `invalidate()` for scenes that only move on interaction.
- R3F 9 targets React 19; use R3F 8 on React 18.
- Compress GLTF with Draco or Meshopt; cap textures at 2048 px; use `<Environment preset>` only with a low-res HDR.
- `WebGPURenderer` is opt-in; keep the WebGL2 path as default. Choosing it forks your post-processing stack (§9).

## 8. Unicorn Studio

```html
<div data-us-project="PROJECT_ID" style="position:absolute;inset:0"></div>
<script type="module">
  const io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return; io.disconnect();
    const s = document.createElement('script');      // UMD build: load as a classic script, not import()
    s.src = 'https://cdn.jsdelivr.net/gh/hiunicornstudio/unicornstudio.js@v2.6.2/dist/unicornStudio.umd.js';
    s.onload = () => window.UnicornStudio.init();
    document.head.appendChild(s);
  });
  io.observe(document.querySelector('[data-us-project]'));
</script>
```

- Needs WebGL2 and touches `window` at load: client-only. React wrapper: community `unicornstudio-react`.
- The scene is a black box. Its colors do not follow your tokens, so check both themes, and keep it to one hero.
- Call `UnicornStudio.destroy()` on route change in SPAs.

## 9. Three.js WebGPU + TSL vs `pmndrs/postprocessing`: pick one fork

Measured 2026-12-15: `three` 0.187.0, `postprocessing` 6.39.6 (157 KB gz full build, tree-shakes per effect), `@react-three/postprocessing` 3.2.2. Browser-support notes are from knowledge, not re-checked; verify before quoting.

| | Fork A: `WebGLRenderer` + `postprocessing` | Fork B: `WebGPURenderer` + TSL |
|---|---|---|
| Imports | `three`, `postprocessing` / `@react-three/postprocessing` | `three/webgpu`, `three/tsl` |
| Materials | GLSL, `onBeforeCompile`, `three-custom-shader-material` | `MeshStandardNodeMaterial` etc. with `colorNode`, `positionNode`, `normalNode` node graphs |
| Backend | WebGL2 | WGSL on WebGPU; auto-falls back to GLSL on its WebGL2 backend (force with `forceWebGL: true`) |
| Post FX | `EffectComposer` + `EffectPass(camera, ...effects)`: `SelectiveBloomEffect`, `DepthOfFieldEffect`, `TiltShiftEffect`, `LensDistortionEffect`, `ChromaticAberrationEffect`, `NoiseEffect`, `ASCIIEffect`, custom `Effect` | `PostProcessing` + `pass()` + node effects from `three/addons/tsl/display/` (`bloom`, `dof`, `fxaa`, `film`, ...) |
| Compute | None (FBO ping-pong only) | `Fn(() => {...})().compute(count)` + `renderer.computeAsync()`, **WebGPU backend only** |
| Cost | Mature, smaller | `three.webgpu.js` ≈ 265 KB gz and `three.tsl.js` ≈ 211 KB gz before tree-shaking; budget ~1.5× a WebGL three page |

**`postprocessing` and `@react-three/postprocessing` are WebGL-only and do not work with `WebGPURenderer`.** Never mix the forks in one scene.

Rule: stay on Fork A by default. Take Fork B only when you need compute (§10 particles) or would otherwise write the same shader twice for two backends. WebGPU is on in desktop Chrome/Edge 113+, Android Chrome 121+, Safari 26 (macOS and iOS), and Firefox 141+ on Windows; other Firefox platforms lag. Always keep the WebGL2 backend or a poster, and feature-detect per `guardrails.md` §3.

Post-FX discipline for either fork:

- A 2D field with no 3D scene puts grain, dither and halftone inside its own fragment shader (§3). One pass beats any composer.
- Never add a composer only for grain. Use in-shader `hash()` grain animated at 12-24 fps, or a 128 px tiled noise PNG with `mix-blend-mode: overlay` at ≤ 6%.
- Composer passes multiply fill-rate: drop the composer on mobile and when `navigator.hardwareConcurrency <= 4`. Render one frame under reduced motion.
- Signature uses: selective bloom only on a "live" status LED of a rendered device or rack; tilt-shift on an isometric infra diagram; an ASCII pass that uses the product's own monospace font for a CLI hero.

## 10. Kinetic type and GPGPU particles

### 10.1 SDF kinetic typography

| Package | Version | Gzip | Use |
|---|---|---|---|
| `troika-three-text` | 0.54.0 | **59 KB** | Default. Generates SDF glyphs at runtime in a worker from any `.woff`; no build step. drei `<Text>` wraps it |
| `three-msdf-text-utils` | 1.5.0 | small + atlas | Needs a pre-baked MSDF atlas (msdf-bmfont), but exposes per-glyph attributes to the vertex shader: per-letter physics or distortion |

Put type in WebGL only when the letters must deform. Keep a real DOM `<h1>` (visually hidden if needed) for SEO, find-in-page and screen readers; the WebGL text is `aria-hidden`. Lazy-load with the scene, never above-the-fold JS.

### 10.2 Particle tiers

| Tier | Path | Count | Notes |
|---|---|---|---|
| Desktop WebGL2 | `GPUComputationRenderer` addon or own ping-pong: position/velocity in float RGBA textures, `curlNoise(pos * freq + time)` + attraction to a target texture from `MeshSurfaceSampler`; draw `THREE.Points` reading positions in the vertex shader | **65k-262k** (256²-512²) | Morph by lerping between baked target textures (logo → product → scattered). Feature-detect `EXT_color_buffer_float`; on iOS render to `HALF_FLOAT` |
| Mobile / `lite` | Same FBO path, smaller texture | **≤ 16k** (128²), or a poster | Drop curl octaves; DPR 1 |
| Desktop WebGPU (Fork B) | TSL `instancedArray(count, 'vec3')` storage buffers + `Fn(() => {...})().compute(count)` | 500k-1M | Compute runs only on the WebGPU backend, so the fallback must be the FBO path at a reduced count, or a poster |
| `static` / reduced motion | none | 0 | The assembled silhouette as a still frame |

Render with additive blending and `depthWrite: false`. Pause offscreen like every other surface. Signature use: a point cloud of the actual product (a scanner, a GPU, a vector database where the particles are embeddings) that assembles on load and scatters with cursor velocity. A generic particle galaxy fails SKILL.md §5.
