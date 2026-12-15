# Anti-slop and critique

Read when: reviewing a plan before building, scoring a built page (Step 5), or pairing this skill with brand exploration, mockup makers, `unslop` or `taste-skill`.
Summary: a hard slop blacklist with IDs and severities, five fast tests, the 8-dimension rubric with the ship gate, the findings format, and the interop guide.

## 1. Severity

| Level | Meaning | Ship? |
|---|---|---|
| P0 | Dishonest, broken or inaccessible: fake proof, unreadable text, horizontal scroll, missing focus, CLS from the hero, product not shown | Never |
| P1 | Reads as generated or generic; breaks the craft floor | Fix before ship |
| P2 | Weakens hierarchy or polish | Fix if time |
| P3 | Taste nit | Optional |

A calibration default (SKILL.md §7) without a written "chosen because" is a P1.

## 2. Slop blacklist

### Visual
| ID | Pattern | Sev | Replace with |
|---|---|---|---|
| V1 | Purple/violet/cyan gradients, glow orbs, nebula backgrounds | P1 | Neutral surface; one accent from the World |
| V2 | Gradient-filled headline text | P1 | Solid ink. Exception: one serif display h1 where the gradient is a brand asset (Resend), justified in the plan |
| V3 | Glassmorphism on cards; blur without tint | P1 | Solid fills at 3-6% ink; blur only on sticky headers with a tint |
| V4 | One radius on everything, or capsules on everything | P2 | Control/card/panel radius tiers; concentric math |
| V5 | Heavy coloured drop shadows | P1 | 1px ring + low-alpha layered shadow |
| V6 | Nested cards (card inside card inside card) | P2 | Flatten; use hairline dividers |
| V7 | Accent colour spread over icons, borders, links and headings | P1 | Accent for primary CTA, focus, active only |
| V8 | Surface with visible chroma (blue-gray, purple-black) | P2 | Neutral or ≤ 0.02 chroma tint |
| V9 | Low-contrast gray text (< 4.5:1 body) | P0 | Raise ink level |

### Structural
| ID | Pattern | Sev | Replace with |
|---|---|---|---|
| S1 | No real product visible in the first two viewports | P0 | T1 stage or T4 artifact |
| S2 | Three equal feature cards with icon tiles | P1 | SEC-1 bento with real artifacts, SEC-2 rows, SEC-7 declaratives |
| S3 | Same archetype twice; every section the same shape | P2 | Composition rules in SKILL.md §3 |
| S4 | Uppercase tracked eyebrow above every h2 | P1 | None, or the hairline-dash eyebrow at most twice |
| S5 | 01/02/03 numbering on things that are not a sequence | P2 | No numbers, or real indices |
| S6 | Logo wall of invented or unpermitted logos | P0 | Real logos only, or a fact strip, or nothing |
| S7 | macOS window chrome around a non-Mac product or a screenshot that already has chrome | P2 | 1px ring, no fake chrome |
| S8 | Skewed or 3D-tilted product stage | P1 | True-scale STAGE-1/2 |
| S9 | Two bold moves competing | P1 | Keep one, quiet the other |
| S10 | Caption text under/above an image or stage | P3 (P1 if it duplicates visible UI or section copy; see C-Dedupe) | Let visible UI and tab labels carry the meaning; keep captions only for non-obvious facts |
| S11 | Pseudo-SaaS hero clutter (stacking CTA buttons + boxed multi-tab install widget + disclaimer microcopy above the product stage) or widget-crowded header (>1 right utility: version pill + theme toggle + social icon + CTA) | P1 | Strip hero to 3 beats (H1, 1 sentence, 1 action row); move install tables/version pills to `/download/` or footer |
| S12 | Mismatched editorial serif or cramped 4-line split hero on a dev tool / SaaS app (unless editorial/research brand explicitly requested) | P1 | Use crisp sans-serif display + balanced 1–2 line hero framing |
| L-Coherence | "One Gorgeous Screen" drop: bespoke hero followed by generic symmetric cards in sections 2–4 | P1 | Carry the hero's material/spatial language down the page with ≥ 2 distinct spatial silhouettes below the hero |

### Copy
| ID | Pattern | Sev | Replace with |
|---|---|---|---|
| C1 | Buzzwords: seamless, supercharge, unlock, effortless, blazing, next-gen, revolutionize, empower, elevate | P1 | The concrete verb and object |
| C2 | Exclamation marks; emoji in headings | P1 | Periods |
| C3 | Parallel-couplet headlines ("Fast for X. Built for Y.") | P2 | One plain claim, or a two-tone claim + elaboration |
| C4 | h1 that does not name the category or the job | P1 | "Email for developers"-grade plainness |
| C5 | "Learn more" / "Get started" on every button | P2 | Verb + object ("Read the CLI docs", "Download for macOS") |
| C6 | Middle-dot meta strings as decoration above the h1 | P2 | A real version pill or nothing |
| C7 | "Trusted by 10,000+ teams" without a source | P0 | A real number with source, or nothing |
| C8 | Title Case Everywhere | P3 | Sentence case |
| C9 | One accented word in the h1 (coloured or italic for no reason) | P2 | Uniform h1; contrast via two-tone sentence if needed |
| C-Budget | Marketing copy bloat: non-artifact copy > 350 words (> 500 editorial) or multi-paragraph filler outside SEC-4 | P1 | Trim to budget: 1-sentence subheads (≤ 20 words), 1-clause feature blurbs (≤ 14 words) |
| C-Dedupe | Triple-echo (eyebrow + h1 + subhead + caption restating the same claim) or caption narrating visible UI | P1 | State each fact once; delete any subhead that paraphrases its h1 or caption describing legible UI |

### Motion
| ID | Pattern | Sev | Replace with |
|---|---|---|---|
| M1 | Fade-up on every section on scroll | P1 | One hero stagger; proof objects animate once |
| M2 | Scroll-jacking, parallax on text, pinned scroll stories without purpose | P1 | Native scroll |
| M3 | `transition: all`; animating layout properties (width, height, top, left, margin, padding) | P1 | `transform`/`opacity`/`filter`/`clip-path`; `color`/`background-color`/`border-color` for hover and state at ≤ 200ms |
| M4 | Entrances from `scale(0)`, bounces on text, durations > 300ms on UI | P2 | 0.95 + opacity, ease-out, ≤ 300ms |
| M5 | Theme toggle crossfades every element | P2 | Instant swap |
| M6 | Motion ignores `prefers-reduced-motion` | P0 | Freeze on informative frame |
| M7 | Infinite loops without a pause control (> 5 s) | P1 | Pause button; stop offscreen |

### Media
| ID | Pattern | Sev | Replace with |
|---|---|---|---|
| A1 | Generated image containing UI, text, code or logos | P0 | T1 real UI or T4 artifact |
| A2 | Abstract 3D blobs, isometric SaaS scenes, stock robots, "AI brain" | P1 | Grounded World image (T2) or nothing |
| A3 | Hard-edged generated rectangle on a mismatched ground | P2 | Hex-matched prompt + edge mask |
| A4 | Letters-in-circles or drawn look-alike integration marks | P1 | Real vendor marks |
| A5 | Stale screenshots, lorem ipsum, empty states as hero | P0 | Current release, seeded realistic data |
| A6 | Images without dimensions; lazy-loaded hero | P1 | width/height, eager + fetchpriority |
| A7 | Image of code or terminal output | P2 | Real `<pre><code>` |
| A-Realism | Placeholder data inside UI replicas, canvases, or demos ("Item 1/2/3", fake round numbers, lorem, abstract bars) | P1 | Seed domain-authentic data: real timestamps, believable names/queries/diffs, realistic numbers |

## 3. Five fast tests

1. **Swap test.** Replace the product name with a competitor's. If the page still fits, Specificity ≤ 1.
2. **Squint test.** Blur the screenshot. Each screen should have one dominant element.
3. **Five-second test.** From the first viewport alone: what is it, who is it for, what do I do next?
4. **Generic-prompt test.** Compare against what you would produce for "a SaaS landing page". Every match needs a reason.
5. **Remove one accessory.** Delete the least necessary decorative element. If nothing is lost, keep it deleted.

## 4. Rubric (0-4 per dimension, 32 total)

Score from screenshots at 1440, 1024, 768 and 390 in each shipped theme (both, when shipping both themes), plus the code.

| Dimension | 0 | 2 | 4 |
|---|---|---|---|
| 1. Specificity | Fits any product (fails swap test) | Some product-specific moments | Every section could only belong to this product; World and signature visible |
| 2. Product visibility | No product shown | Product appears below the fold or as a weak crop | Real product (UI/CLI/artifact) dominates the first or second viewport, readable |
| 3. Hierarchy | Everything shouts; no focal point | Clear hero, flat sections after | One dominant element per screen; rhythm from one padding scale |
| 4. Typography | Default stack, no scale, bad measure | Decent pairing, a few slips | Verified pairing, tracking by size, measure 56-72ch, tabular nums, balanced wraps |
| 5. Color discipline | Accent everywhere, chroma on surfaces, contrast fails | Mostly disciplined | Neutral surfaces, ink-alpha hairlines, one accent with one meaning, ≥ 4.5:1 in each shipped theme (both, when shipping both themes) |
| 6. Copy clarity | Buzzwords, vague h1 | Plain but generic | Category in h1, mechanism in subhead, verb + object buttons, passes 5-second test |
| 7. Craft floor | Multiple floor violations | 1-3 violations | Zero violations (focus, hit targets, no h-scroll, CLS 0, reduced motion, perf budget) |
| 8. Motion restraint | Scroll effects everywhere | Some gratuitous motion | One orchestrated moment, ≤ 300ms UI, compositor-only motion (color/background/border hover ≤ 200ms allowed), reduced motion honored |

Scores 1 and 3 sit between the anchors.

**Ship gate: total ≥ 26/32, no dimension ≤ 1, zero P0 findings.** If the gate fails, fix the lowest dimension first, re-shoot, re-score. Stop and ask the user after three rounds that do not converge.

## 5. Findings format

```
P1 S2  index.html:212  Three equal icon cards in "Features". Replace with SEC-1 bento using the diff and CLI captures.
P0 C7  index.html:88   "Trusted by 10,000 teams" has no source. Remove or cite.
P2 M1  styles.css:410  .reveal fades every section. Keep only the hero stagger.
```
Then the score table, the total, and the gate result. Record in `.taste/plan.md`.

## 6. Interop guide

**Precedence:** user's explicit words > Brand Exploration > Mockup Maker > saas-landing-taste > `unslop` audit.

**Brand exploration (e.g. `ui-explore`, brand boards, mark sheets).**
- Consume: chosen concept, palette, type, mark, World/character notes. These are locked.
- Contribute: map the concept onto archetype IDs; fill unspecified sections from the references; apply the craft floor and SEO module.
- Do not re-run Step 2 or propose a new palette. If the brand fails contrast, fix the failing pair minimally and note it.

**Mockup makers (HTML/PNG mockups, frozen winners, hillclimb notes).**
- Consume: layout, section order, component shapes, the `must-survive` list if any.
- Contribute: measured specs for spacing, type, motion and responsive behaviour the mockup did not define; real content in place of placeholders; the critique gate.
- Keep every `must-survive` item; verify after each edit. One change per commit when iterating.

**Stylized / design-system skills** (custom aesthetic or theme skills, org style packages).
- Consume: their exact surface tokens, palette, typography, border/radius language and voice. Never overwrite or "normalize" their look back into a generic SaaS archetype.
- Contribute: landing-page section rhythm, proof selection, responsive craft floor, SEO/AEO and the critique gate.

**Model-management & orchestration skills** (e.g. `hillclimb`, swarm coordinators, multi-model routing or review harnesses).
- Non-overwrite rule: this skill owns *what* makes a landing page great, never *which model*, *which provider*, *how many workers* or *what iteration loop* runs.
- When co-active with `hillclimb` or a model organizer: let that skill control candidate generation, model assignment, branch/worktree strategy and hillclimbing loops; plug this skill in as the brief/archetype selector, asset contract and 32-point scoring rubric.

**`web-effects-craft` (companion effects & motion passover).**
- Second-pass skill for WebGL/WebGPU shaders (`shaders.com`, `@paper-design/shaders-react`, `ogl`, `three`), GSAP/Motion/Lenis choreography, React Bits, or bespoke motion polish.
- Runs *after* `saas-landing-taste` locks layout, copy, proof, and the craft floor. Never let an effects pass break reduced-motion support, offscreen pausing, CLS = 0, or the ≤ 1 live WebGL context budget.

**`unslop`.**
- Before building: if an `unslop` Direction contract exists (Product, Character, World, Moments, Signature), use World as the Step 1 world list and Signature as the bold move.
- After building: run `unslop` as an audit. Its severity mode decides scope: heavy slop → full passes; light slop → polish only; no slop → stop and change nothing. Its findings rank below this skill's archetype choices unless they flag a P0/P1 from this blacklist.
- Known tension: `unslop` bans uppercase tracked labels and 800-900 weights. This skill allows a hairline-dash eyebrow (≤ 2 per page) and one heavy serif display word, both with a written reason.

**`taste-skill` (design-taste-frontend).**
- It is a peer builder with its own verification scripts and house rules (one section per screen, real photos lead, effects only on tech pages). Do not run both as builders on one page.
- If the user invoked `taste-skill`, it leads; use this skill only for SaaS archetype specs and the SEO/GEO module.
- If this skill leads, you may use `taste-skill`'s verification scripts (screenshots, layout and perf checks) when installed. Its rule that third-party integration marks keep their real brand colours applies here too.

**`components-from-site`.** Use it to study a reference site's structure ethically (no verbatim assets, copy, logos or code). Feed what it learns into archetype remixes, never as a clone.

**`ui-iterate` or any post-build polish.** A user-named reference URL or screenshot outranks every installed taste skill, including this one.
