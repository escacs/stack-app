# Motion libraries: GSAP, Motion, Lenis

Read when: SKILL.md §4 routes you to tier T3 (choreography), or you are reviewing existing GSAP, Motion or Lenis code.

| Package | Version | License | Gzip | Role |
|---|---|---|---|---|
| `gsap` | 3.15.1 | GSAP Standard "no charge" | 27.4 KB core; each plugin adds more, measure | Timelines, scroll storytelling, text splitting, SVG draw/morph, FLIP |
| `@gsap/react` | 2.1.2 | GSAP Standard | tiny | `useGSAP()` hook with automatic cleanup |
| `motion` (mirror: `framer-motion`) | 15.0.2 | MIT | ~5-6 KB with `m` + `LazyMotion`; 70 KB full | React UI state, layout, shared elements, springs |
| `lenis` | 1.3.30 | MIT | 6.3 KB | Smooth wheel scroll for narrative pages |

Pick by job, not by habit. GSAP owns sequences and scroll. Motion owns React state transitions. Do not run both on the same element. Before either, check whether CSS can do it (`@starting-style`, View Transitions, `animation-timeline: view()`).

Durations follow the page's motion floor (owned by the layout skill): press 100-160 ms, UI 150-300 ms, one hero rise 600-700 ms. Exits about 20% faster than entrances. Animate only `transform`, `opacity`, `filter`, `clip-path`; never `top`, `left`, `width`, `height`.

## 0. Zero-dependency T0 SaaS interactions (0 KB library cost)

Before installing GSAP or Motion, check whether these four high-leverage SaaS interactions cover the brief with pure CSS + WAAPI:

1. **Product stage zoom & click-to-zoom lightbox:**
   - Hovering the product frame applies a restrained clipped zoom (`transform: scale(1.015)` inside `overflow: hidden`, `cubic-bezier(0.23, 1, 0.32, 1)`, 240 ms) on fine pointers only.
   - Clicking the screenshot (or a quiet top-right expand icon) opens a native `<dialog>` lightbox that FLIP-zooms out from the stage's bounding rect to center, loads the `@2x` asset, supports Left/Right arrows across screens, locks scroll without layout shift, and shrinks back into the frame on Escape or backdrop click (syncing the stage tab to the last screen viewed).
2. **Sliding active-tab pill:**
   - One shared indicator element inside a `role="tablist"` glides via `transform: translate3d(x, 0, 0)` + `scaleX` (or measured width) over `220ms cubic-bezier(0.23, 1, 0.32, 1)` on click/keyboard nav, and snaps without transition on `ResizeObserver` / `document.fonts.ready`. Keep a CSS fallback background on `[aria-selected="true"]` for no-JS.
3. **Scale-in panel crossfade:**
   - Switching stage tabs or Human/`--json` terminal panels fades in over `180ms` from `opacity: 0; transform: translateY(4px) scale(0.988)` to rest (instant swap under `prefers-reduced-motion`).
4. **Pointer-tracked hairline specular highlight & masked footer wordmark:**
   - On bento/harness grids and code cards, update `--mx` / `--my` inside one `requestAnimationFrame` per mousemove (fine pointers only, reduced-motion off) to reveal a subtle monochrome surface sheen + 1px border highlight while keeping worst-case text contrast ≥ 4.5:1.
   - On an outlined footer wordmark (`FOOT-5`), drive a CSS `mask-image: radial-gradient(...)` on a `var(--fg)`-stroked overlay SVG so the outline illuminates under the cursor in both light and dark modes.

## 1. GSAP 3.15+

Since 3.13 (April 2025) every plugin ships free in the plain `gsap` package, commercial use included: ScrollTrigger, SplitText (rewritten in 3.13), Flip, MorphSVG, DrawSVG, ScrollSmoother, Inertia, and the rest. `gsap-trial` and the private Club registry are obsolete; remove them from `package.json` and `.npmrc`.

License caveat: the Standard License is not OSI open source and has historically excluded use inside no-code animation-builder products that compete with Webflow. If the product being built is such a tool, read `gsap.com/standard-license` before shipping.

### 1.1 React pattern

```tsx
'use client';
import { useRef } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText);   // once, at module scope

export function Story() {
  const scope = useRef<HTMLDivElement>(null);

  const { contextSafe } = useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add({ motion: '(prefers-reduced-motion: no-preference)', wide: '(min-width: 768px)' }, (ctx) => {
      const { motion, wide } = ctx.conditions!;
      if (!motion) return;                                 // reduced motion: content is already in its final state
      gsap.from('.step', {
        y: 24, opacity: 0, stagger: 0.08, duration: 0.5, ease: 'power2.out',
        scrollTrigger: { trigger: '.steps', start: 'top 75%', once: true },
      });
      if (wide) { /* the one pinned / scrubbed section lives here, desktop only */ }
    });
  }, { scope });                                           // selectors resolve inside scope only

  const onEnter = contextSafe(() => gsap.to('.cta', { y: -2, duration: 0.15 }));
  return <div ref={scope}>…<button className="cta" onPointerEnter={onEnter}>Install</button></div>;
}
```

Gotchas:

- `useGSAP` reverts every tween, timeline, ScrollTrigger, SplitText and `matchMedia` created during its callback on unmount. Anything created later (event handlers, timeouts, observers) escapes that context unless wrapped in `contextSafe`.
- Listeners you add inside the callback must be removed in a returned cleanup function: `return () => el.removeEventListener('pointerenter', onEnter)`.
- `dependencies: [x]` re-runs the callback when `x` changes. Add `revertOnUpdate: true` if the previous animations must be reverted first, or you will stack them.
- In React 18/19 Strict Mode effects run twice in development. `useGSAP` handles it; a raw `useEffect` with `gsap.to` does not.
- Never call `gsap.registerPlugin` inside a component body that re-renders; module scope only. In SSR frameworks keep the import in a client component.
- Always `scope` selectors. A bare `'.step'` without scope matches the whole document.

### 1.2 ScrollTrigger

- `once: true` for reveals; `scrub: 0.5` (a number, smoothed) for the single scrubbed section; `pin: true` only there.
- Pins insert spacers. Reserve the pinned section's height in CSS (`min-height: 250vh` on the wrapper) so the spacer does not shift content after hydration.
- Call `ScrollTrigger.refresh()` after `document.fonts.ready` and after hero images decode, or start/end positions drift.
- `markers: true` during development only. Remove before shipping.
- Mobile: disable pinning under 768 px with `matchMedia`; long pins on touch feel broken and fight the address bar resize. Use `ScrollTrigger.config({ ignoreMobileResize: true })`.
- Pinned length ≤ 1.5 viewports. No horizontal scroll hijack on mobile.

### 1.3 SplitText (one hero text effect, max)

```js
SplitText.create('.hero h1', {
  type: 'lines,words', mask: 'lines', autoSplit: true,   // re-splits on font load and resize
  onSplit(self) {                                        // return the tween so autoSplit can revert and redo it
    return gsap.from(self.lines, { yPercent: 100, duration: 0.65, stagger: 0.06, ease: 'power3.out' });
  },
});
```

- SplitText 3.13+ sets `aria-label` on the parent and `aria-hidden` on the pieces by default (`aria: 'auto'`). Keep it.
- Split lines, not characters, for headlines. Character splits are for one short word at most.
- Hide the h1 with `visibility: hidden` only until the split runs, and remove that class in the same frame (`gsap.set(el, { autoAlpha: 1 })`), or LCP waits on JS. Better: animate from `opacity: 1` with only `yPercent` masked, so the text is visible without JS.
- Under reduced motion, skip the split entirely.

### 1.4 Flip, DrawSVG, MorphSVG

```js
const state = Flip.getState('.card');            // record
grid.classList.toggle('is-list');                // change layout (DOM owned by the page)
Flip.from(state, { duration: 0.35, ease: 'power2.inOut', absolute: true, nested: true });

gsap.from('#logo path', { drawSVG: 0, duration: 1.2, stagger: 0.1, ease: 'power1.inOut' });
gsap.to('#icon-idle', { morphSVG: '#icon-done', duration: 0.4 });
```

Flip is for layout changes outside React state (static sites, filters). Inside React, prefer Motion `layout`. DrawSVG and MorphSVG belong on a logo or a diagram that explains the product, once.

### 1.5 ScrollSmoother

ScrollSmoother needs `#smooth-wrapper > #smooth-content` markup, which changes DOM structure owned by the layout skill. Prefer Lenis (§3), which needs no wrapper. Never run both.

## 2. Motion 15+ (`motion/react`)

### 2.1 Bundle: `LazyMotion` + `m`

```tsx
import { LazyMotion, MotionConfig, AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';

const loadFeatures = () => import('./motion-features').then((mod) => mod.default);
// motion-features.ts:  import { domAnimation } from 'motion/react'; export default domAnimation;
// use domMax instead only when you need layout, layoutId or drag

export function Providers({ children }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadFeatures} strict>{children}</LazyMotion>
    </MotionConfig>
  );
}
```

- `strict` throws if anyone imports the full `motion.div` inside the tree, which would pull the 70 KB bundle back in.
- `reducedMotion="user"` disables transform and layout animations for users who ask, while keeping opacity and color fades. Check the page still reads correctly with it on.
- For non-React or tiny needs, the vanilla `animate`, `scroll` and `inView` from `motion` work without React. Measure before choosing over WAAPI.

### 2.2 Primitives worth using

```tsx
// Shared element: tab underline that slides between tabs (needs domMax)
{tabs.map((t) => (
  <button key={t.id} onClick={() => setActive(t.id)}>
    {t.label}
    {active === t.id && <m.span layoutId="tab-underline" className="underline"
      transition={{ type: 'spring', visualDuration: 0.3, bounce: 0.15 }} />}
  </button>
))}

// Exit animation
<AnimatePresence mode="popLayout" initial={false}>
  {open && <m.div key="panel" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4, transition: { duration: 0.15 } }} />}
</AnimatePresence>

// Scroll-linked progress or gentle parallax
const ref = useRef(null);
const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
const y = useSpring(useTransform(scrollYProgress, [0, 1], [24, -24]), { stiffness: 120, damping: 30 });
<m.figure ref={ref} style={{ y }} />
```

- Springs: `visualDuration` 0.25-0.4 s and `bounce` 0-0.2. Higher bounce reads as toy UI.
- `layout` on a list reflow; `layoutId` for card-to-modal and tab indicators; `<LayoutGroup>` when siblings share ids.
- Parallax range ≤ 24-48 px. Larger ranges cause nausea and reveal edges.
- Motion is not a timeline tool. Sequences longer than three steps or tied to scroll position belong in GSAP.

## 3. Lenis 1.3+

Smooth scroll is a narrative tool for marketing pages. Default off.

### 3.1 Vanilla with GSAP ScrollTrigger

```js
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!reduce) {
  const lenis = new Lenis({ lerp: 0.1, autoRaf: false, anchors: true });
  lenis.on('scroll', ScrollTrigger.update);              // keep ScrollTrigger in sync
  gsap.ticker.add((time) => lenis.raf(time * 1000));     // one clock: GSAP's ticker drives Lenis
  gsap.ticker.lagSmoothing(0);                           // no catch-up jumps after tab switches
}
```

### 3.2 React

```tsx
import { ReactLenis, useLenis } from 'lenis/react';

export function SmoothScroll({ children }) {
  const lenisRef = useRef(null);
  useLenis(ScrollTrigger.update);
  useEffect(() => {
    const update = (t: number) => lenisRef.current?.lenis?.raf(t * 1000);
    gsap.ticker.add(update); gsap.ticker.lagSmoothing(0);
    return () => gsap.ticker.remove(update);
  }, []);
  return <ReactLenis root ref={lenisRef} options={{ lerp: 0.1, autoRaf: false, anchors: true }}>{children}</ReactLenis>;
}
```

Render `SmoothScroll` only when reduced motion is off and the route is a marketing page.

### 3.3 Nested scrollers and overlays

- Put `data-lenis-prevent` on every element that scrolls on its own: code blocks, modals, drawers, dropdown lists, chat panes, tables with overflow. Use `data-lenis-prevent-wheel` or `data-lenis-prevent-touch` to block only one input.
- Call `lenis.stop()` when a modal opens and `lenis.start()` when it closes.
- Keep `scroll-margin-top` on anchor targets and `anchors: true` (or an offset) so in-page links land under a sticky header.
- Call `lenis.destroy()` on route change in SPAs that mount it per page.

### 3.4 When NOT to use Lenis

- Docs, guides, changelogs, blog posts, legal pages, and any long text people search with Ctrl-F.
- Pricing tables, comparison tables, forms, checkout, sign-up flows.
- Dashboards, settings, and every logged-in app surface.
- Pages whose anchor links, `scroll-snap`, or native `position: sticky` behavior must stay exact.
- `prefers-reduced-motion: reduce`, `saveData`, or a low-power tier (see `guardrails.md` §5).
- Pages that combine Lenis with an R3F scene on mobile: known jank (Lenis discussion #431). Pick one, or disable Lenis under 768 px.
- When nothing on the page is scroll-linked. Without a ScrollTrigger story, smooth scroll is only latency.
