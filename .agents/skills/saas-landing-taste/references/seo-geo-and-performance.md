# SEO, GEO and performance

Read when: writing `<head>`, structured data, the OG/X card, `robots.txt`, `sitemap.xml`, `/llms.txt`, or checking Core Web Vitals and conversion ethics.
Summary: copy-paste templates with the rules that make them correct. Verification is pass/fail, never an invented 0-100 score.

## 1. Semantic structure

- One `<header>` with `<nav aria-label="Primary">`, one `<main id="main">`, one `<footer>`. Each major band is `<section aria-labelledby="…">`.
- Exactly one `<h1>` (the hero). No skipped levels. Never pick a heading level for its size.
- Key facts (definition, install command, comparison, pricing, FAQ) live in plain HTML (`<h2>`, `<p>`, `<pre><code>`, `<table>`, `<dl>`), not in images, canvas or JS-only accordions. AI answer engines quote what they can parse.
- `<html lang>` set. Copy in the DOM at first paint; no client-only rendering of the hero.

## 2. `<head>` checklist

```html
<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />   <!-- never maximum-scale=1 -->

  <title>Product: plain category and core job</title>                       <!-- 50-60 chars -->
  <meta name="description" content="What it is, who it is for, the concrete hook (install, platform, license)." />  <!-- 140-155 chars -->
  <link rel="canonical" href="https://example.com/" />                      <!-- absolute, one trailing-slash policy -->
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />

  <meta name="color-scheme" content="dark light" />
  <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />   <!-- = your dark canvas -->
  <meta name="theme-color" content="#fafafa" media="(prefers-color-scheme: light)" />  <!-- = your light canvas -->
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />             <!-- SVG adapts via prefers-color-scheme -->
  <link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />             <!-- 180×180 -->

  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Product" />
  <meta property="og:url" content="https://example.com/" />
  <meta property="og:title" content="Product: plain category and core job" />
  <meta property="og:description" content="One or two plain sentences." />
  <meta property="og:image" content="https://example.com/og-v1.png" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="What the card shows, in words." />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="Product: plain category and core job" />
  <meta name="twitter:description" content="One or two plain sentences." />
  <meta name="twitter:image" content="https://example.com/og-v1.png" />
  <meta name="twitter:image:alt" content="What the card shows, in words." />
  <!-- <meta name="twitter:site" content="@handle" /> only if real -->

  <link rel="preload" href="/fonts/display.woff2" as="font" type="font/woff2" crossorigin />  <!-- max 2 preloads -->
  <link rel="preload" href="/fonts/body.woff2" as="font" type="font/woff2" crossorigin />
  <script>/* ≤ 15 lines: read stored theme, set data-theme before paint, wrap storage in try/catch */</script>
  <link rel="stylesheet" href="/styles.css" />
  <script type="module" src="/main.js"></script>                           <!-- or defer; nothing render-blocking -->
  <script type="application/ld+json">/* §3 */</script>
</head>
```

Title pattern: `{Product}: {plain category} for {who}` or `{Product}: {core job}`. Description states the workflow, platform and license or pricing. The same claim appears in the h1, description, OG and JSON-LD.

## 3. JSON-LD `@graph`

Only describe what is visible on the page. Never add `aggregateRating` without visible, verifiable reviews. Skip retired types (`SearchAction` sitelinks box, `HowTo`). Keep `FAQPage` only when the same Q&As are visible (Google retired most FAQ rich results, but AI retrieval still reads it).

```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://example.com/#organization",
      "name": "Example Inc",
      "url": "https://example.com/",
      "logo": { "@type": "ImageObject", "url": "https://example.com/logo-512.png", "width": 512, "height": 512 },
      "sameAs": ["https://github.com/example", "https://x.com/example"]
    },
    {
      "@type": "WebSite",
      "@id": "https://example.com/#website",
      "url": "https://example.com/",
      "name": "Product",
      "publisher": { "@id": "https://example.com/#organization" }
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://example.com/#software",
      "name": "Product",
      "description": "Same claim as the meta description.",
      "url": "https://example.com/",
      "applicationCategory": "DeveloperApplication",
      "operatingSystem": "macOS, Linux, Windows",
      "softwareVersion": "1.2.0",
      "downloadUrl": "https://example.com/download",
      "screenshot": "https://example.com/screenshot.png",
      "license": "https://opensource.org/licenses/MIT",
      "author": { "@id": "https://example.com/#organization" },
      "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" }
    },
    {
      "@type": "SoftwareSourceCode",
      "@id": "https://example.com/#source",
      "codeRepository": "https://github.com/example/product",
      "programmingLanguage": ["TypeScript"],
      "license": "https://opensource.org/licenses/MIT",
      "targetProduct": { "@id": "https://example.com/#software" }
    },
    {
      "@type": "FAQPage",
      "@id": "https://example.com/#faq",
      "mainEntity": [
        { "@type": "Question", "name": "How do I install Product?",
          "acceptedAnswer": { "@type": "Answer", "text": "Run npm i -g product, or download the app for macOS, Linux or Windows." } }
      ]
    }
  ]
}
```
Adapt: `applicationCategory` is `BusinessApplication`, `DeveloperApplication`, `DesignApplication` etc. For paid SaaS, `offers` lists each real tier (`price`, `priceCurrency`, `name`) or an `AggregateOffer` with `lowPrice`/`highPrice`. Drop `SoftwareSourceCode` for closed source. Validate with Google's Rich Results Test and the Schema Markup Validator.

## 4. OG / X card anatomy (1200×630)

- Canvas 1200×630 (1.91:1); safe zone 1080×540 (60px / 45px padding). Survives X's crop and rounded masks.
- PNG for UI and type (JPEG only if photographic), ≤ 300 KB (some messengers drop heavier images). Avoid WebP for `og:image`.
- Absolute HTTPS URLs; version the filename on change; purge with platform debuggers when needed.
- Use the page's own surface, type and accent. A paper site gets a paper card.
- Top row: mark + wordmark left, quiet metadata right. Middle: 2-line headline (56-64px) + 1-line subhead, or split (left 52% headline + install command, right 48% real UI/terminal crop). Bottom: 1px hairline, plain facts left, domain right.
- Never let an image model render the text. Composite in HTML (see visual-assets reference §7).
- Check legibility at 400px wide.

## 5. AI Search Optimization (AEO / GEO): citability, `/llms.txt`, robots, sitemap

AI search engines (ChatGPT Search, Perplexity, Claude Search, Google AI Overviews) often fetch raw HTML without executing heavy client JavaScript and rank sources by how cleanly they can extract and verify concrete facts. Optimize for **first-result citation** without stuffing keywords:

1. **Static/SSR extractability.** Every core fact (what the product is, who it is for, platforms, license/pricing, install commands, comparison table, FAQ answers) must exist in the initial HTML DOM. Never trap core facts inside `<canvas>`, raster images without text equivalents, or JS-only tabs that omit inactive panels from the DOM.
2. **Canonical definition lead.** Place a plain-English 1–2 sentence definition near the top of the page (and in `<meta name="description">` + `/llms.txt`): `<Product> is a <category> that <concrete action> for <audience>.` Answer engines quote this verbatim.
3. **Fact-dense extractable primitives.** Use semantic `<dl>` for specs (version, license, platforms, runtime), semantic `<table>` for comparisons (SEC-11), real copyable CLI commands, and direct-answer Q&A headings (`<h2>`/`<h3>` or visible `<details>`) that mirror `FAQPage` JSON-LD.
4. **Entity authority (`sameAs`).** In JSON-LD `Organization` and `SoftwareApplication`, populate `sameAs` with real, canonical external URLs (GitHub repo, npm/PyPI/crates package, docs site, X/social profile) so answer engines resolve the exact entity unambiguously.
5. **Dual-tier LLM manifests.**
   - **`/llms.txt`** (llmstxt.org): concise root index served as `text/plain` or `text/markdown; charset=utf-8` (never an HTML fallback). Format: one `# H1`, a `>` canonical summary, concise key facts (platforms, license, install commands), `## H2` sections of `- [Title](absolute URL): one line`, and an optional `## Optional` section.
   - **`/llms-full.txt`** (optional, high-value for dev tools and docs-heavy SaaS): a single plain-Markdown file concatenating the product overview, install/quickstart, CLI/API reference, pricing and FAQ so an AI agent or crawler can ingest the entire product in one request.
   - Optionally advertise it in `<head>`: `<link rel="alternate" type="text/markdown" href="/llms.txt" title="LLM Summary">`.

```md
# Product

> Product is a <plain category> for <who>. It <capability 1>, <capability 2> and <capability 3>.

Product runs on <platforms>. It is <license or pricing>. <One sentence on how agents or APIs use it.>

## Core
- [Overview](https://example.com/): What it is, screenshots, install commands.
- [Quickstart](https://example.com/docs/quickstart): Install and first run.
- [Reference](https://example.com/docs/reference): Commands, flags, API, output schemas.

## Source and distribution
- [Repository](https://github.com/example/product): Source, issues, contributing.
- [Releases](https://github.com/example/product/releases): Binaries and changelog.

## Optional
- [Security](https://example.com/docs/security): Data model and permissions.
- [Changelog](https://example.com/changelog): Version history.
```

**`robots.txt`.** Default for products that want discovery:
```text
User-agent: *
Allow: /
Sitemap: https://example.com/sitemap.xml
```
To allow AI search and live fetch but opt out of training, allow `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`; disallow `GPTBot`, `ClaudeBot`, `Google-Extended`, `CCBot`; keep `User-agent: * Allow: /`. This is the product owner's decision; ask if unclear.

**`sitemap.xml`.** List canonical HTML routes only (`/`, docs roots, pricing) with accurate `<lastmod>` (real content change dates). Omit `<priority>` and `<changefreq>`.

## 6. Core Web Vitals (speed is part of taste)

| Metric | Hard limit (p75) | Target for a static landing page |
|---|---|---|
| LCP | ≤ 2.5 s | < 1.2 s |
| INP | ≤ 200 ms | < 50 ms |
| CLS | ≤ 0.1 | 0.00 |

**Rules.**
- Critical path (HTML + critical CSS + JS) < 100 KB gzipped. Prefer static HTML + CSS + small vanilla JS over a hydrated SPA.
- Hero (LCP) `<img>`: explicit `width`/`height`, `fetchpriority="high"`, no `decoding="async"`, never `loading="lazy"`. `<picture>` with AVIF/WebP + fallback. Preload the hero image only if it is not in the initial HTML.
- Everything else below the fold: `loading="lazy"` and `decoding="async"`.
- Every image, video, terminal, tab panel and embed reserves space (`width`/`height` or `aspect-ratio`). OS-detected labels and rotating text reserve their widest width.
- Fonts: self-hosted WOFF2 subsets, variable where possible, ≤ 2 preloads, `font-display: swap`, plus a metric-matched fallback so the swap does not reflow the h1:
```css
@font-face { font-family: "Display Fallback"; src: local("Arial");
  size-adjust: 107%; ascent-override: 90%; descent-override: 22%; line-gap-override: 0%; }  /* tune per font */
h1 { font-family: "Display", "Display Fallback", system-ui, sans-serif; }
```
- No render-blocking scripts. Inline only the theme script. Split any task > 50 ms. No third-party chat widgets, heatmaps or tag managers on the critical path.
- Animations on compositor properties only; pause offscreen loops.
- Measure with Lighthouse (mobile, throttled) and the browser Performance panel; record LCP element, CLS sources and bundle size in `.taste/plan.md`.

## 7. Conversion without dark patterns

1. **Clarity over cleverness.** The h1 says what it is; the subhead says how and where.
2. **One primary action + one honest escape hatch.** Download/Start + Docs/GitHub/install command. Landing → first command in ≤ 3 clicks.
3. **Real proof only.** Screenshots, outputs, diffs, license, live version, repo link, real quotes with links.
4. **Transparent pricing.** Real numbers; no "Contact sales" on starter tiers; free tier and limits stated.
5. **Bans.** Email gates on docs, pricing or binaries. Fake urgency or countdowns. Exit-intent popups. Chat widgets covering content. Pre-checked consent boxes. Invented logos, testimonials, ratings, counts. Cookie walls that block reading where not legally required.

## 8. Pass/fail launch checks

- [ ] One h1; landmarks; skip link; `lang` set.
- [ ] Title 50-60 chars; description 140-155 chars; canonical absolute.
- [ ] OG + X tags with absolute URLs; image 1200×630, ≤ 300 KB, legible at 400px.
- [ ] JSON-LD validates; every field visible on the page.
- [ ] `/llms.txt`, `/robots.txt`, `/sitemap.xml` return 200 with the right content type (plus `/llms-full.txt` when shipping full docs).
- [ ] AI search extractability: canonical 1–2 sentence definition, install/pricing/spec facts and FAQ answers are present in raw initial HTML (no JS required to read them), and JSON-LD includes real `sameAs` entity links.
- [ ] Lighthouse mobile: LCP < 2.5 s (target 1.2 s), CLS 0.00, TBT < 200 ms.
- [ ] Critical path < 100 KB gzipped; no render-blocking JS.
- [ ] `theme-color` and `color-scheme` match each shipped theme (both, when shipping both themes).
- [ ] No dark patterns from §7.
