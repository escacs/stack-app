# Sections and proof

Read when: building anything between the hero and the closing CTA: features, integrations, workflow, CLI/diff proof, testimonials, launch momentum, pricing, FAQ, comparison tables, security and compliance.
Summary: page rhythm rules, twelve section archetypes (SEC-1 to SEC-12) with measured specs, and the proof honesty rules. `[M]` = measured on the live site.

## Rhythm and composition

| Source | Section padding (desktop) | Feel |
|---|---|---|
| T3 Code [M] | 80px (96px closer) | Compact, app-led |
| Linear [M] | 128px; 48-96px at tablet | Calm, premium |
| escacs landing [M] | 96-160px, sections split only by a 1px top border | Editorial |
| Vercel [M] | 160-208px between rows, 212-276px before the closer | Architectural, monumental |

- Pick one band from the table and stick to it. Mobile padding ≈ 60% of desktop.
- No archetype twice. At most one contrasting ground band per page: one section that inverts the theme (a slate or dark band on a light page, or a light band on a dark page). Tonal surface steps within one theme (Anthropic ivory 100/150/200, Zed cream to sand) do not count.
- Separate sections by space, or by a 1px top hairline, or by a theme change. Never all three.
- No fade-up on scroll for every section. If a section animates, it animates its proof object once on first view, then stays still.
- Every section answers one question: what is it, how does it work, does it work, what does it connect to, what does it cost, what now.

## Section heading patterns

- **Two-tone h2** (Linear): claim in primary ink, elaboration in tertiary ink, one element. Size 32px/1.25, `max-width` 1250px for the container, text itself ≤ 28ch.
- **Short declarative** (Raycast): 3-6 words, one idea. "Don't repeat yourself." "There's an extension for that."
- **Eyebrow** (escacs): 12px/600 uppercase, 0.1em tracking, faint ink, prefixed by a 32×1px hairline. At most twice per page. Otherwise no eyebrow.

---

## SEC-1. 1px Architectural Bento / Hairline Strip (T3 Code) [M]

**Strip (integrations, platforms, supported targets).**
```css
.strip { display: grid; grid-template-columns: repeat(6, 1fr); gap: 1px;
  background: var(--border);                     /* the 1px gaps draw every row and column divider */
  border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
.strip > * { padding: 22px 20px; background: var(--bg); }
@media (max-width: 1180px) { .strip { grid-template-columns: repeat(3, 1fr); } }
@media (max-width: 640px)  { .strip { grid-template-columns: repeat(2, 1fr); } }
```
Dividers stay correct at every breakpoint with no per-breakpoint border math. Use a cell count that fills every row at each column count (6 or 12 cells for 6/3/2 columns); an empty track would show the border colour as a filled block.
Cell: 28px mark (22px image inside), name 14px/500, then a **mono 11px tag with the real command or fact** (`claude auth login`, `codex login`, `brew install x`). Row below the strip: 2-4 plain facts with check glyphs ("No keys resold").

**Bento (features).** Only when cells genuinely differ in importance. 12-col grid, 1px gaps drawn by the container background showing through (`gap: 1px; background: var(--border)`; cells get `background: var(--bg)`). One 8-col hero cell + one 4-col + three 4-col, or 7/5 + 4/4/4. Every cell holds one real artifact (UI crop, command output, diff, number). Cell padding 24-32px; inner radius = outer radius − padding when cells are inset.

**Never.** Equal cards with an icon tile + 3-line filler each. A bento of six equal cells is a card grid in disguise.

---

## SEC-2. Two-Tone Lifecycle Rows (Linear) [M]

- Section `padding: 128px 0`. Title container `max-width: 1250px`, title 32px/1.25 two-tone.
- A process strip of 3-5 h3 steps that are a real sequence (Intake → Plan → Build → Review). Numbering only because it is a sequence.
- Each step row: left text column (h3 + 1 sentence), right a DOM fragment of the product at that stage.
- Capability items written inline: "**Signals.** Understand what your customers actually want." A small "Beta" or "Soon" tag before the name when true.
- **Testimonials between rows**, not in a carousel: quote (18-20px), name, title, company, linked. No card, no stars, no avatar ring.

**Pick when.** The product spans stages of a lifecycle and each stage deserves a row.

---

## SEC-3. Zigzag 12-Col Rows + Bottom-Left Bento (Vercel) [M]

- Row h2 spans `col-span-8`, alternating `col-start-1` / `col-start-5` (zigzag). `max-width: 18ch`, sizes 32 → 48 → 56px, tracking per the SURF-3 tracking ladder, `line-height: 1`.
- Each row: h2, one visual, one real customer metric line ("X serves over 100 million monthly visits on Y.").
- Vertical gaps 160-208px between rows.
- **"Recently shipped" bento coda.** `grid-template-columns: repeat(12, 1fr); gap: 20px`. Each card is a full-bleed visual with its header **absolutely positioned at `bottom: 20px; left: 20px`**: a 1-2 word title + one sentence ("Sandbox: The safest way to run code you didn't write."). Add a bottom gradient scrim only as strong as needed for 4.5:1.

**Pick when.** Platform with several pillars; you want the page to feel architectural.

---

## SEC-4. Editorial Essays & Specimen / Dotted-Leader Specs (Anthropic, escacs) [M]

**Editorial cards (Anthropic).** `article` with a header line (category + date, e.g. "Announcements, Nov 9"), a title (24-28px), 1-2 sentence description, a metadata row of real links (Model card, Docs), a text CTA. Carousels use a counter ("01 / 04"), never dots. Reading column `720px`. Rhythm comes from section themes (`white`, `ivory-medium #f0eee6`, `ivory-dark #e8e6dc`, `slate #141413`, `black`), not borders. Small radii 2/4/8px.

**Dotted-leader spec sheet (escacs catalog).** For specs, pricing rows, limits, keyboard shortcuts.
```css
.spec { display: flex; align-items: baseline; gap: 1ch; font-variant-numeric: tabular-nums; }
.spec .lead { flex: 1 1 2ch; overflow: hidden; color: var(--ghost); }
.spec .lead::before { content: "......................................................................"; white-space: nowrap; }
.spec .num { width: 9ch; text-align: right; }
@media (max-width: 640px) { .spec .lead { display: none; } .spec { justify-content: space-between; } }
```
Use `<dl>` markup (`<dt>` label, `<dd>` value) so AI engines and screen readers read pairs. Leaders at the ghost ink level (≈ 35% or `#2c2c2c` on black).

**Specimen sheet.** A grid of real items (components, templates, skills, fonts) each with its index, name and a real preview. Index numbers must mean something (catalog id, version), never decoration.

**Pick when.** Research, changelog, docs-as-marketing, registries and catalogs, or trust-building for senior buyers.

---

## SEC-5. Live Terminal / CLI + `--json` & Unified Diff Proof

**Human vs agent split.** Two STAGE-4 terminals side by side (stack under 900px): left the human output (aligned table, status glyphs), right the same command with `--json` (pretty-printed, keys dimmed, values in ink). A shared caption-free title row: `$ tool list` / `$ tool list --json`. Both outputs must be real captures from the current release.

**Unified diff block.**
```html
<figure class="diff" aria-label="Diff of config.ts">
  <figcaption class="sr-only">config.ts, 1 addition, 1 deletion</figcaption>
  <div class="dh">config.ts <span class="stat">+1 −1</span></div>
  <pre><code><span class="dl">  export const config = {</span>
<span class="dl dl--del">-   retries: 3,</span>
<span class="dl dl--add">+   retries: 5,</span>
<span class="dl">  }</span></code></pre>
</figure>
```
```css
.dl--add { background: color-mix(in oklab, var(--ok) 12%, transparent); }
.dl--del { background: color-mix(in oklab, var(--err) 12%, transparent); }
.stat { font-variant-numeric: tabular-nums; }
```
Green/red appear only here and in status. Do not rely on color alone: keep the `+`/`−` gutter glyphs.

**Session replay.** A 6-12 line terminal session that types the command once (40ms/char) and prints output in whole lines. Runs once when 50% visible. Reduced motion shows the final state.

**Pick when.** CLI, git, agent, infra or API products. This is usually the strongest proof section a dev tool has.

---

## SEC-6. Authentic Social Proof & Real-Hype Momentum

**Marquee of real posts (T3 Code) [M].**
- Heading in the product's own voice, self-aware beats "Trusted by": "Tolerated by over **500,000** devs. Some of them even tweeted about it."
- Card: `width: clamp(264px, 22vw, 308px); height: 132px; border-radius: 10px; padding: 14px 16px;` quote 13.5px/1.4 with a 3-line clamp, 28px avatar, handle. Each card is an `<a>` to the real post.
- Loop: the duplicate track is `aria-hidden="true"` with `tabindex="-1"` on its links. Pause on hover and on focus-within; static grid under reduced motion. Duration ≈ 40-60 s for a full loop.
- Controls (rule M7): a visible Pause/Play toggle button next to the heading, and an `IntersectionObserver` that pauses the loop while it is offscreen.
```html
<button class="marquee-toggle" type="button" aria-pressed="false" aria-label="Pause scrolling posts">Pause</button>
```
```js
const track = document.querySelector('.marquee'), btn = document.querySelector('.marquee-toggle');
let userPaused = false, onScreen = true;
const sync = () => track.style.animationPlayState = (userPaused || !onScreen) ? 'paused' : 'running';
btn.addEventListener('click', () => {
  userPaused = !userPaused; btn.setAttribute('aria-pressed', userPaused);
  btn.textContent = userPaused ? 'Play' : 'Pause';
  btn.setAttribute('aria-label', userPaused ? 'Play scrolling posts' : 'Pause scrolling posts'); sync();
});
new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }).observe(track);
```

**Momentum signals (real only).**
- Version pill linking to a changelog with dated entries.
- A changelog strip: last 3-5 releases, date + one line each, `tabular-nums` dates.
- Benchmarks (Zed, Warp, Ghostty style): startup ms, frame time, memory, with method and a link to the repo or post that reproduces them.
- Live repo data (stars, contributors, releases) fetched at build time.
- Logos: monochrome at ink 40-60%, real customers with permission, ≤ 8, one row.

**Never.** Five-star carousels, "Jane D., CEO at TechCorp", stock avatars, countdown timers, "Join 50,000 on the waitlist" without a product.

---

## SEC-7. Short Declarative Sections (Raycast, Resend) [M]

One idea, one visual per section. Two type levels only: major h2 at 3-3.5rem, sub-features at `text-xl` (20px)/1.3. No middle level. Use when features are many and small; it keeps a long page scannable.

## SEC-8. Install / Get-Started Block

Three numbered steps only if they are sequential (install, authenticate, run). Each step = one mono command with copy + one line of what happens. Platforms row underneath (macOS / Linux / Windows as text or real marks). Link to full docs. Time-to-first-command must be ≤ 3 clicks from landing.

## SEC-9. Honest Pricing

- Real numbers on every tier that has a price. No "Contact sales" on starter tiers.
- 2-3 tiers; the recommended tier marked with a hairline ring + a text label, not a glow or a scale-up.
- Feature rows as `<dl>` or a real `<table>` (citable by AI engines), `tabular-nums` prices, monthly/annual toggle that never shifts layout.
- Open-source license and self-host option stated plainly when true.

```css
.tiers { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; max-width: 1080px; margin-inline: auto; }
.tier { padding: 28px; border-radius: 12px; background: var(--surface);
  box-shadow: 0 0 0 1px var(--border); display: flex; flex-direction: column; gap: 20px; }
.tier[data-recommended] { box-shadow: 0 0 0 1px var(--ink); }      /* ring only: no glow, no scale, no fill change */
.tier .label { font-size: 12px; font-weight: 500; color: var(--muted); } /* "Recommended", plain text */
.tier .price { font-size: 40px; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.tier .price span { display: inline-block; min-width: 4ch; }        /* monthly and annual figures share one width */
.tier .cta { margin-top: auto; }                                     /* CTAs align on one baseline across tiers */
.billing { display: inline-grid; grid-auto-flow: column; gap: 2px; padding: 2px; border-radius: 8px;
  background: color-mix(in oklab, var(--ink) 4%, transparent); }
.billing button { min-height: 32px; padding: 0 12px; border-radius: 6px; font-size: 13px; color: var(--muted);
  transition: background-color 150ms ease, color 150ms ease; }
.billing button[aria-pressed="true"] { background: var(--surface); color: var(--ink); box-shadow: 0 0 0 1px var(--border); }
@media (pointer: coarse) { .billing button { min-height: 44px; } }
```
The toggle is two `<button aria-pressed>` elements inside `role="group" aria-label="Billing period"`. Annual savings appear as plain text in the button label ("Annual, 2 months free") only when true. The recommended tier sits in reading order like the others; do not move it to the centre on mobile.

## SEC-10. Visible FAQ

5-8 real questions from issues, Discord or sales calls. Use `<details>`/`<summary>` (no JS), answers in plain HTML that are present in the DOM so they are indexable. Mirror exactly these Q&As in `FAQPage` JSON-LD. No marketing questions ("Why is X the best?").

## SEC-11. Comparison / "vs" Table

For buyers choosing between this product and named alternatives. A real semantic `<table>`, not a grid of divs, so screen readers and AI engines read it as data.
```html
<table class="compare">
  <caption>How Product compares with Alt A and Alt B (checked 2026-12-01)</caption>
  <thead><tr><th scope="col">Capability</th><th scope="col">Product</th><th scope="col">Alt A</th><th scope="col">Alt B</th></tr></thead>
  <tbody>
    <tr><th scope="row">Self-hosting</th><td>Yes, MIT</td><td>No</td><td>Enterprise plan</td></tr>
    <tr><th scope="row">Cold start</th><td>38 ms</td><td>120 ms</td><td>Not published</td></tr>
  </tbody>
</table>
```
```css
.compare { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.compare th, .compare td { padding: 12px 16px; text-align: left; border-bottom: 1px solid var(--border); }
.compare thead th { font-size: 13px; font-weight: 500; color: var(--muted); }
.compare td:nth-child(2) { color: var(--ink); font-weight: 500; }   /* the product column, no accent fill */
@media (max-width: 640px) { .compare-wrap { overflow-x: auto; } .compare th[scope=row] { position: sticky; left: 0; background: var(--bg); } }
```
- Every cell is a verifiable fact with a date in the caption; link each competitor value to its public source. Write "Not published" rather than guessing.
- Text values, not just ✓/✗; when glyphs are used, pair each with visually hidden text ("Yes", "No").
- Include rows where the product loses. A table the product wins on every row reads as fake.
- Name competitors plainly; no logos without permission, no mocking copy.

**Pick when.** The brief lists competitors and buyers actively compare. Never when the facts cannot be sourced.

## SEC-12. Security & Compliance Facts

A quiet fact block for buyers who need sign-off. Each line is a fact with a link to the document that proves it.
```html
<section aria-labelledby="sec-h">
  <h2 id="sec-h">Security</h2>
  <dl class="facts">
    <div><dt>SOC 2 Type II</dt><dd>Report available on request, <a href="/trust">trust center</a></dd></div>
    <div><dt>GDPR</dt><dd>EU data residency, <a href="/dpa">signed DPA</a></dd></div>
    <div><dt>Encryption</dt><dd>TLS 1.3 in transit, AES-256 at rest</dd></div>
    <div><dt>Architecture</dt><dd>Code never leaves your machine; <a href="/docs/architecture">how it works</a></dd></div>
  </dl>
</section>
```
```css
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1px; background: var(--border);
  border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
.facts > div { padding: 20px; background: var(--bg); }
.facts dt { font-size: 14px; font-weight: 500; } .facts dd { margin: 4px 0 0; font-size: 14px; color: var(--muted); }
```
- Only certifications the company holds today, with the audit period or date. "In progress" is stated as such.
- Link to the trust center, DPA, subprocessor list, pentest summary, `security.txt` and the architecture doc that explains data flow.
- Compliance badges only as the issuer permits, monochrome, linked to the report or registry.
- No padlock illustrations, shields or "bank-grade security" copy.

**Pick when.** B2B or enterprise buyers, products that touch source code, credentials or personal data. Pairs with SEC-9 pricing for the enterprise tier.

## Proof honesty rules (apply to every section)

- Every claim pairs with a real command, number, named integration, link or capture.
- Numbers carry their source and date when they can go stale.
- Screenshots and outputs match the current release.
- When a proof type is "none" in the brief, the section that needs it does not exist.
