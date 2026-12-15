# Headers and navigation

Read when: choosing or building the site header, mobile menu, theme toggle or marketing ⌘K.
Summary: five measured header archetypes (NAV-1 to NAV-5), ruthless minimalism ceiling, shared mechanics every header needs, and remix rules. `[M]` marks values measured from the live site; `[derived]` marks values composed from measured craft rules where no single source exists.

## Header minimalism ceiling (applies to every NAV archetype)

- **Left:** mark + wordmark (or mark alone at `<360px`).
- **Nav links:** **3–4 quiet text links max** (`13–14px`, muted ink). Every link resolves to a real route or section.
- **Right utilities:** **at most 1 action** (1 primary CTA button, OR 1 proof chip, OR 1 quiet icon link). **Never** crowd the right side with a version pill + theme toggle + GitHub icon + CTA button all together — move version badges to `/download/` or the footer, and keep theme toggles in the footer unless live theme switching is a core product showcase.

## Pick in 10 seconds

| If the product… | Pick |
|---|---|
| is open source or dev-first, has 3-5 destinations, proof is a number (stars, version, downloads) | NAV-1 Thin Dev Nav |
| is a multi-product app or suite needing menus, wants polish over weight | NAV-2 Minimal Hairline Sticky |
| is a platform with docs, changelog, dashboard and many entry points, or one product with deep sub-pages | NAV-3 Architectural Nav + Sub-bar |
| is a native utility, launch page or single-page site where the hero must breathe edge to edge | NAV-4 Floating Translucent Pill |
| is mission-led, research-led or editorial; buyer is senior and allergic to hype | NAV-5 Editorial Minimal |

---

## NAV-1. Thin Dev Nav (T3 Code) [M]

**Anatomy.** Left: SVG mark sized `height: 1cap` + wordmark (16px/500, muted, `letter-spacing: -0.025em`, baseline-aligned with the mark). Right: optional language or theme menu, three text links (Docs, Web app, Download), a proof chip ("★ 100k+ GitHub stars", star in muted ink `var(--fg-muted)`; the measured original tints it amber `oklch(76% .15 75)`, which is allowed only as the page's one semantic accent exception, written in the plan).

**Specs.**
```css
.nav-inner { max-width: 1240px; margin: 0 auto; padding: 12px 32px; display: flex; align-items: center; gap: 24px; }
.nav a { font-size: 13px; color: var(--fg-muted); padding: 0 10px; min-height: 36px; display: inline-flex; align-items: center; transition: color .18s ease; }
.nav a:hover { color: var(--fg); }                      /* #a3a3a3 → #f5f5f5 on true black */
.menu { border: 1px solid #ffffff24; border-radius: 8px; background: #0d0d0d;
        box-shadow: 0 12px 32px -16px #000000a6; animation: fade-in .18s ease-out; }
```
Not sticky by default. The header scrolls away with the hero; the product sells itself below.

**Responsive.** `<600px` hide the proof chip. `<420px` padding 12px, links 12px. `<360px` hide the wordmark, keep the mark. On `pointer: coarse`, raise link hit height to 44px.

**Remix.**
- Swap the stars chip for a version chip (`v2.4.0`, mono 12px, links to the changelog).
- Swap the language menu for a theme toggle.
- Make it sticky with NAV-2's gradient fade when the page is longer than 6 screens.

---

## NAV-2. Minimal Hairline Sticky (Linear, Raycast) [M]

**Anatomy.** Optional announcement row above. Logo left, 2-6 menus centre, actions right (Docs, Log in, primary "Sign up").

**Specs (Linear).**
```css
:root { --header-height: 72px; --header-blur: 20px; --header-bg: #0b0b0bcc; --header-border: #ffffff14; }
.header { position: sticky; top: 0; z-index: 50; height: var(--header-height);
  background: linear-gradient(180deg, var(--header-bg) 0%, transparent 100%);   /* fades out, no hard bottom edge */
  backdrop-filter: saturate(1.8) blur(var(--header-blur)); }
/* Alternative edge: a solid tint with a hairline. Pick one edge treatment, never both. */
.header--solid { background: var(--header-bg); border-bottom: 1px solid var(--header-border); }
[data-transparent-header] .header { background: transparent; border-color: transparent; } /* above the hero */
.popover { border-radius: 14px; border: 1px solid #ffffff14; backdrop-filter: blur(8px); }
```
Toggle `data-transparent-header` with an `IntersectionObserver` on the hero sentinel, not a scroll listener.

**Raycast variant.** Dark `#101111` canvas, border `#242728`, primary button is translucent white `#ffffffd0` → `#fff` on hover with dark label. The accent `#ff6363` never appears in the nav.

**Responsive.** `<768px` collapse menus into a sheet (see Shared mechanics). Keep "Log in" visible as text and primary CTA as a button down to 360px; drop "Docs" first.

**Remix.** Drop to 56px with two menus: the polish without the enterprise weight. Add a hairline-only announcement row (32px, 13px text, one link) only for a real launch, removed after 30 days.

---

## NAV-3. Architectural Nav + Sub-bar (Vercel, Stripe, Apple) [M]

**Main bar (Vercel).** `position: sticky; top: 0; height: 64px;` hairline bottom (`alpha-400`: `#00000014` light, `#ffffff24` dark). Layout width `--concept-max-width: 1512px`, gutter `clamp(12px, 2cqw, 32px)`. Mega-menus are grouped by intent (e.g. "Platform", "Tools", "Learn", "Build"), each item = 14px label + 13px one-line description. Right: "Ask AI" or search, Log in, Sign up.

**Craft touch.** Right-click on the logo opens a small menu: Copy logo SVG, Copy wordmark, Download brand assets, Brand guidelines. Cheap to build, signals care.

**Product sub-bar (Apple pattern).** Global bar 44px (48px in some contexts), 12px items. Below it, a second sticky row (48-52px) with product name left (17-21px/600) and 2-3 anchors + a small pill CTA right. The sub-bar becomes the only sticky row after the global bar scrolls away. Max content width 980 or 1068px.

**Stripe-style mega menu.** Full-width panel, multi-column, each column titled by job ("Payments", "Revenue"), with a featured tile on the right. Use when the product catalogue is the navigation problem.

**Responsive.** `<1024px` mega-menus become an accordion sheet; the sub-bar keeps only product name + CTA, anchors go into a `<details>` disclosure.

**Pick when.** Platform buyers expect an operating console; or a single product needs Overview / Specs / Pricing anchors on one long page.

---

## NAV-4. Floating Translucent Pill [derived]

No single measured source; composed from concentric-radius math, multi-layer alpha shadows and the full-pill buttons of the escacs landing look.

```css
.pill-nav { position: fixed; top: 12px; left: 50%; translate: -50% 0; z-index: 50;
  width: min(960px, calc(100% - 24px)); height: 52px; padding: 6px;
  display: flex; align-items: center; gap: 4px;
  border-radius: 999px;
  background: color-mix(in oklab, var(--bg) 72%, transparent);
  backdrop-filter: blur(16px) saturate(1.6);
  box-shadow: 0 0 0 1px var(--hairline), 0 1px 2px rgb(0 0 0 / .06), 0 8px 24px -12px rgb(0 0 0 / .35); }
.pill-nav .btn { height: 40px; border-radius: 999px; padding: 0 16px; }  /* inner radius = (52 − 2×6)/2 = 20px → pill */
.pill-nav a { height: 40px; padding: 0 12px; border-radius: 999px; }
.pill-nav a:hover { background: color-mix(in oklab, var(--fg) 6%, transparent); }
```
If you use a rectangle instead of a pill: outer radius 14px, padding 6px → inner radius 8px (`R_outer = R_inner + padding`).

**Rules.** Only 3-4 links. The pill must never cover the h1 at any width; add `padding-top: 76px` to the hero. Do not combine with a full-width sticky bar. Hide on scroll down, show on scroll up (transform 200ms ease-out), or keep fixed on short pages.

**Responsive.** `<640px` the pill holds mark + primary CTA + a 40px menu button; the sheet opens from the pill (transform-origin top centre, `scale(.96)` → 1, 180ms).

**Pick when.** Native utilities, launch pages, full-bleed heroes (terminal, video, render) that must run edge to edge under the nav.

---

## NAV-5. Editorial Minimal (Anthropic, escacs) [M]

**Anthropic.** `grid-template-areas: "logo end"`. Logo left; five plain links + one CTA ("Try …") right. `position: sticky; top: 0; block-size: var(--header-nav-height)`. Background is **solid** and inherits the current section theme (`var(--theme-background-primary)`), no blur. Slides away on scroll with `transition: transform .3s ease`. Max width 1920px, 32px margin.

**escacs landing.** Lowercase wordmark next to a glyph logo (a chess piece) set in the display serif. Content column 1152px, side padding 24px (48px from `md`). Primary button is inverted ink: fill = text colour, label = background colour, full pill, 40px tall, `padding-inline: 32px`. No accent hue in the header.

**Responsive.** Links collapse to a text button "Menu" (not a hamburger icon) that opens a full-height sheet in the same theme.

**Pick when.** The brand voice is "institution" or "studio", the content is long-form, and the hero is a statement rather than a screenshot.

**Remix.** Pair with a light serif h1 (HERO-4). Swap the CTA for a quiet text link with `→` when the page's job is reading, not converting.

---

## Shared mechanics (every header)

**Structure.**
```html
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <nav aria-label="Primary"> … </nav>
</header>
<main id="main"> … </main>
```
`.skip` is visually hidden until `:focus-visible`, then appears top-left above the header.

**Mobile sheet.** Trigger has `aria-expanded` and `aria-controls`. Sheet traps focus, closes on `Esc` and on link click, restores focus to the trigger, sets `overflow: hidden` on `<html>` while open, and uses `overscroll-behavior: contain`. Enter: opacity + `translateY(-8px)` → 0 over 200ms `cubic-bezier(.23,1,.32,1)`; exit about 20% faster.

**Theme toggle.** Three states (system, light, dark) or two. Inline a <15-line script in `<head>` that sets `data-theme` before paint. On toggle: add a style `* { transition: none !important }`, swap the attribute, force reflow (`getComputedStyle(document.body).opacity`), remove the style next frame. Update `color-scheme` and `<meta name="theme-color">`. If the page ships two `theme-color` tags with `media="(prefers-color-scheme: …)"`, a manual override must update or remove their `media` attributes (or collapse them into one tag set to the picked theme's canvas), because the OS media query would otherwise keep winning.

**Marketing ⌘K (Paco Coursey / cmdk pattern).** Only if the site has 8+ destinations (docs, changelog, pricing, integrations). Show a `<kbd>` hint in the header (`⌘&nbsp;K`, non-breaking space). Palette rules: filter as you type, stable highlighted row, `↑↓` to move, `↵` to open, `Esc` closes, `Backspace` on empty input goes up one level. No entrance animation beyond 100ms; it is a high-frequency surface.

**Kbd chip.** Mono 11px/500, `padding: 2px 5px`, radius 4px, fill = surface-low, ring `0 0 0 1px var(--hairline)`.

**Sticky header + anchors.** Every `section[id]` gets `scroll-margin-top: calc(var(--header-height) + 16px)`.

**Proof chips in the header.** Real numbers only, fetched at build time (not client-side on every load), with `tabular-nums`. Link the chip to the source (GitHub repo, npm page, changelog).

## Header anti-patterns

- Two CTAs of equal weight in the header. One primary; the other is a text link.
- A hamburger icon on desktop.
- Blur over a busy hero without a tint (`backdrop-filter` alone makes text unreadable on screenshots).
- Nav links that scroll-jack or animate underline widths on every hover.
- A sticky header taller than 72px, or a sticky header plus a sticky announcement bar plus a sticky sub-bar.
- Accent colour on nav links. Accent belongs to the primary CTA and focus.
