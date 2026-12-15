# Stack Desktop App — Scroll & Rendering Performance Audit

**Scope:** `src/` desktop app (SolidJS + Tauri v2, targeting Linux WebKitGTK and macOS WKWebView).  
**Primary symptom:** Laggy / janky scrolling in **Browse**, plus secondary UI/paint bottlenecks across **EntryPreview**, **Project**, **RepoManage**, **Sidebar**, and **TopBar**.

---

## Executive Summary

Scrolling lag in Browse is **not** caused by a single bug — it is a compounding chain of four WebKitGTK/WKWebView compositing and main-thread hazards stacked on the exact same scroll container (`.browse__list`):

1. **`mask-image` on the scroll container itself (`src/app.css:917`)** breaks WebKit's accelerated scroll tile caching and forces full-scrollport offscreen alpha-mask compositing on every wheel/trackpad frame.
2. **`content-visibility: auto` with inexact `contain-intrinsic-size: auto 56px` inside a `@container` query (`src/app.css:890, 933-936`)** triggers mid-scroll batch un-skipping, height recalculation, and scrollbar/scroll-offset jitter in WebKitGTK 2.46+ / WKWebView, while older WebKitGTK gets zero `contain` isolation.
3. **Per-row hover/pointer churn during scroll (`src/app.css:919, 926-928, 965-966` + `src/tooltip.ts:45, 57, 151-180`)** tears down and recreates `::before` render objects (`display: none` on `.erow:hover::before` and `+ .erow::before`), animates `background` shorthand + button `opacity` across every row passing under the cursor, runs a non-passive capture-phase `window` scroll listener, and mutates `aria-describedby` + timers via capture-phase `pointerover`/`pointerout` on every row.
4. **Sticky header with translucent fade gradient inside the scroll container (`src/app.css:891-893`)** forces sticky constraint calculation and alpha compositing over scrolling rows instead of using a sibling flex layout.

Fixing **P0.1–P0.4** alone eliminates the root compositing and main-thread scroll bottlenecks. Applying **P1** fixes eliminates typing/search lag, sidebar collapse jank, background-refresh list re-sorts, and diff/markdown stalls.

---

## P0 — Critical Scroll & Paint Bottlenecks (Fix First)

### P0.1 — `mask-image` / `-webkit-mask-image` directly on scroll containers
- **Where:**
  - `src/app.css:917` (`.browse__list`)
  - `src/app.css:589-590` (`.navgroup__list` at `<=720px`)
- **Current code:**
  ```css
  /* src/app.css:917 */
  .browse__list {
    -webkit-mask-image: linear-gradient(to bottom, var(--on-surface) calc(100% - 28px), transparent);
    mask-image: linear-gradient(to bottom, var(--on-surface) calc(100% - 28px), transparent);
  }
  ```
- **Why it drops frames in WebKitGTK / WKWebView:**
  - A CSS mask on an `overflow-y: auto` element stays pinned to the scrollport while the layer's contents translate underneath. In WebKit (and especially WebKitGTK's Cairo/Skia compositor on Linux), this **disables tiled backing-store fast-path scrolling**: the engine cannot simply translate pre-rasterized scroll tiles and must allocate/re-composite an offscreen masked surface covering the entire scrollport on every scroll tick.
  - Because `.browse__list` also sets `container: blist / inline-size` (`src/app.css:890`) and hosts a `position: sticky` header (`src/app.css:891`), each scroll frame forces expensive layer re-compositing across the full viewport height.
- **Exact fix:**
  1. Delete `src/app.css:917` (and `src/app.css:589-590`, or replace with a non-scrolling sibling fade overlay).
  2. If a bottom edge fade is still wanted in Browse, place it as a `pointer-events: none` sibling overlay on a non-scrolling parent (`.browse` or a `position: relative` wrapper around the scroller) using `background: linear-gradient(to bottom, transparent, var(--surface))` rather than `mask-image`.

---

### P0.2 — `content-visibility: auto` mid-scroll height thrash & missing row `contain` fallback
- **Where:** `src/app.css:933-936`, interacting with `src/app.css:890` (`container: blist / inline-size`) and `src/app.css:919, 969` (variable row height via `-webkit-line-clamp: 2`).
- **Current code:**
  ```css
  /* src/app.css:933-936 */
  @supports (content-visibility: auto) {
    .browse__rows > .erow { content-visibility: auto; contain-intrinsic-size: auto 56px; }
    .browse__rows > .erow + .erow::before { top: 0; }
  }
  ```
- **Why it drops frames in WebKitGTK / WKWebView:**
  - In WebKitGTK 2.46+ / Safari 18, `@supports (content-visibility: auto)` matches. As the user scrolls quickly, WebKit un-skips batches of off-screen `.erow` nodes on the main thread, evaluates `@container blist` rules, lays out `-webkit-line-clamp: 2` summaries, and discovers their real height differs from `56px` (rows range from ~48px to ~68px depending on summary wrap and container width). Every height discrepancy mutates total scroll height mid-scroll, triggering layout invalidation and thumb/frame jitter.
  - On older WebKitGTK (2.40–2.44) where `@supports (content-visibility: auto)` is false, `.erow` receives **no `contain` property at all**, so style/paint changes on one row are not isolated from sibling rows or the container.
- **Exact fix:**
  - Replace `content-visibility: auto` with unconditional `contain: layout style paint` on `.browse__rows > .erow` (and `.repo-entry-row`, `.mktrow`):
    ```css
    /* src/app.css — replace lines 933-936 */
    .browse__rows > .erow {
      contain: layout style paint;
    }
    ```
  - **If catalogs grow past ~250–300 rows:** keep `contain: layout style paint` and either (a) lock `.erow` to a fixed `height: 58px` (single-line or clipped 2-line box) so `content-visibility: auto; contain-intrinsic-block-size: 58px;` has zero height delta, or (b) add a simple fixed-height window virtualizer (~40 lines in `Browse.tsx`) that renders only `[startIdx - overscan, endIdx + overscan]`.

---

### P0.3 — Hover `display: none` renderer teardown + transition storms + tooltip scroll/pointer thrashing
- **Where:**
  - `src/app.css:919` (`transition: background 90ms ease` on `.erow`)
  - `src/app.css:926-928` (`display: none` toggling on `.erow:hover::before, .erow:hover + .erow::before`)
  - `src/app.css:965-966` (`opacity` transition on `.erow__import` per row)
  - `src/tooltip.ts:45, 57, 101-117, 140-147, 151-180`
- **Why it drops frames in WebKitGTK / WKWebView:**
  1. **Render-tree churn on hover (`app.css:926-928`):** While scrolling with a stationary pointer, WebKit updates `:hover` on every row crossing under the cursor. Toggling `display: none` on `::before` destroys and recreates renderers for **two rows** (the hovered row AND its next sibling `+ .erow::before`) on every boundary, causing style recalc + layout + paint invalidation.
  2. **Overlapping paint animations (`app.css:919, 965`):** `transition: background 90ms ease` animates all 8 `background-*` longhands on the CPU/paint thread for every row swept during a flick scroll, and `.erow__import` spawns an `opacity` transition (forcing layer promotion/demotion or repaints) on every row passing under the mouse.
  3. **Non-passive `window` scroll listener (`tooltip.ts:179`):** `window.addEventListener('scroll', hide, true)` omits `{ passive: true }`, and runs `hideTip()` on **every single scroll event** from every scroll container.
  4. **Capture-phase `pointerover`/`pointerout` DOM mutations (`tooltip.ts:45, 151-174`):** Because every `EntryRow` has `title={tip()}` (`EntryRow.tsx:61`), scrolling rows under the pointer fires `pointerover` → runs `el.closest('[data-tip]:not([data-tip=""]), [title]:not([title=""])')` → calls `arm(el)` → calls `hideTip()` → calls `describe(target, false)` which unconditionally calls `removeAttribute('aria-describedby')` even when the tooltip was never visible!
  5. **Monkey-patched `setAttribute` reads `el.textContent` (`tooltip.ts:57, 140-143`):** Every `title={tip()}` write during list mount/update intercepts `Element.prototype.setAttribute`, strips `title`, sets `data-tip`, and evaluates `(el.textContent ?? '').trim()` across the entire row subtree to decide whether to backfill `aria-label`.
- **Exact fixes:**
  1. **`src/app.css:919, 926-928, 965`:**
     ```css
     /* Remove background transition from .erow (instant hover is crisper and zero-cost during scroll) */
     .erow { /* remove: transition: background 90ms ease; */ }

     /* Use opacity instead of display: none so pseudo-element renderers are never torn down/recreated */
     .erow:hover::before, .erow:hover + .erow::before,
     .erow[data-cursor]::before, .erow[data-cursor] + .erow::before,
     .erow[data-selected]::before, .erow[data-selected] + .erow::before {
       opacity: 0;
     }

     /* Drop opacity transition on per-row hover button (instant reveal) */
     .erow__import { opacity: 0; }
     ```
  2. **`src/tooltip.ts:57, 109-117, 151-180`:**
     - Add `{ capture: true, passive: true }` to `window.addEventListener('scroll', onScroll, { capture: true, passive: true })`.
     - Track a short scroll cooldown (`let scrollingUntil = 0;`) inside `onScroll`: bail out of `over()` while `performance.now() < scrollingUntil`, and fast-path `hideTip()` when `!target && !timer` so idle scroll events do zero DOM work.
     - Track `let shown = false;` so `describe(target, false)` only touches `aria-describedby` if the tooltip was actually shown.
     - In `setTip()` (`tooltip.ts:57`), avoid `el.textContent` traversal on container elements that already have text/children (e.g., check `el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') || el.childElementCount > 0` before reading `textContent`, or only backfill `aria-label` on `BUTTON`/`A` icon controls).

---

### P0.4 — Sticky `.browse__head` (with gradient `::after`) inside the `.browse__list` scroller
- **Where:** `src/views/Browse.tsx:1371-1489` and `src/app.css:890-893, 916`.
- **Current structure:**
  - `.browse__list` is `overflow-y: auto` AND contains `.browse__head` (`position: sticky; top: 0; z-index: 6`) with `.browse__head::after` (`linear-gradient(to bottom, var(--surface), transparent)`).
- **Why it drops frames in WebKitGTK / WKWebView:**
  - Sticky elements with alpha-gradient overlays inside a `container-type: inline-size` scroller must have their sticky offset recalculated and alpha-blended against scrolling rows on every scroll tick, often causing the toolbar to visibly lag 1–2 frames behind scroll or forcing main-thread scroll sync in WebKitGTK.
  - Because `.browse__list` is already a flex column filling the viewport height (`flex: 1 1 auto; min-height: 0`), there is **no reason** for `.browse__head` to live inside the scrolling container at all.
- **Exact fix:**
  - Make `.browse__list` `overflow: hidden` (non-scrolling flex column with `container: blist / inline-size`), keep `.browse__head` as `flex: none; position: relative;` (no `position: sticky`), and wrap the `<Switch>` / `#entry-list` in a dedicated sibling `<div class="browse__scroll">` (`flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;`).
  - Also remove the `.browse__head::after` gradient overlay or replace it with a crisp `1px solid var(--hairline)` bottom border (matching the rest of the alabaster flat hairline aesthetic).

---

## P1 — High-Impact Reactivity, Layout & Sub-View Jank

### P1.1 — `Browse.tsx` re-sorts the entire catalog on every `lock()` refresh even when `sort() === 'name'`
- **Where:** `src/views/Browse.tsx:278-284`
- **Current code:**
  ```ts
  const base = createMemo(() =>
    searching()
      ? specialMode()
        ? []
        : inLibrary(inKind(allMatches(), kind()), library())
      : sortEntries(scoped(), sort(), importedAt(), importedIds()),
  );
  ```
- **Why it janks:**
  - `importedIds()` (derived from `lock()`) and `importedAt()` are unconditionally evaluated and tracked by `base`, even when `sort()` is `'name'` (default) or `'kind'`.
  - Every `backgroundRefresh()` (window focus, visibility change, 5-min timer) or import updates `lock()`, which re-runs `sortEntries()` with `localeCompare` over the full catalog, then cascades through `visible`, `counts`, `rows` (`stableRows`), and `pruneSelection`.
- **Exact fix:**
  Only read `importedIds()` / `importedAt()` when the active sort actually uses them:
  ```ts
  const base = createMemo(() => {
    if (searching()) return specialMode() ? [] : inLibrary(inKind(allMatches(), kind()), library());
    const s = sort();
    return sortEntries(
      scoped(),
      s,
      s === 'recent' ? importedAt() : undefined,
      s === 'installed' ? importedIds() : undefined,
    );
  });
  ```

---

### P1.2 — `EntryRow` + `Marked` + `Icon` create excessive reactive scopes and rebuild DOM nodes on every search keystroke
- **Where:**
  - `src/views/EntryRow.tsx:18-21, 44-49, 72-88`
  - `src/views/Browse.tsx:269-270, 925-927, 1553-1588`
  - `src/icons.tsx:57-74`
- **Root causes:**
  1. **`Marked` (`EntryRow.tsx:18-21`):** Runs 2 `createMemo` + 2 `<For>` scopes per row even when `query === ''`. While typing, `markSegments()` returns fresh `{ text, mark }` objects on every keystroke, so `<For>` (keyed by object identity) **destroys and recreates every text and `<mark>` DOM node** in both name and summary for every surviving row on every keystroke.
  2. **`Icon` (`icons.tsx:71`):** Uses `<For each={PATHS[props.name]}>{(d) => <path d={d} />}</For>` inside every SVG icon. Each `EntryRow` spawns 1–2 reactive `<For>` computations and 2–5 SVG `<path>` nodes solely to render static icon geometry.
  3. **`isImported` lacks `createSelector` (`Browse.tsx:269-270, 1580`):** Unlike `isCursor`/`isSelected`, `imported={isImported(r.entry.id)}` wakes **all N rows** whenever `lock()` or `landed()` changes (including once per entry during batch imports).
  4. **Un-memoized `kindText()` called up to 5 times per row (`EntryRow.tsx:45, 72-84`)**, splitting `' · '` twice on every call.
  5. **Synchronous search filtering on every keystroke (`Browse.tsx:925-927`):** `onQueryInput` immediately runs `scoreEntries`, `filterEntries`, `stableRows`, `Sidebar` counts, and row DOM updates synchronously on the input event, blocking the next keystroke on larger catalogs.
  6. **`display: none` on `.browse__list` when opening detail (`src/app.css:1542`):** Clicking "Back to list" flips `display: none` → `display: flex`, forcing WebKit to rebuild the render tree for all N rows in one blocking frame.
- **Exact fixes:**
  1. **Combine icon paths into a single string (`src/icons.tsx`):**
     Precompute `const COMBINED: Record<IconName, string> = ...` (joining `PATHS[k].join(' ')`) at module init and render a single `<path d={COMBINED[props.name]} />` with **zero `<For>`**.
  2. **Fast-path `Marked` (`src/views/EntryRow.tsx:18-21`):**
     ```tsx
     function Marked(props: { text: string; query: string }) {
       return (
         <Show when={props.query.trim()} fallback={props.text}>
           {(q) => {
             const segs = createMemo(() => markSegments(props.text, highlightRanges(q(), props.text)));
             return <>{segs().map((s) => (s.mark ? <mark>{s.text}</mark> : s.text))}</>;
           }}
         </Show>
       );
     }
     ```
     (Zero `createMemo` and zero `<For>` when not searching — the 95% scroll case.)
  3. **Use `createSelector` for `isImported` (`src/views/Browse.tsx:269-270`):**
     ```ts
     const importedSet = createMemo(() => {
       const base = lock().rows;
       const extra = landed();
       const s = new Set<string>(extra);
       for (const r of base) s.add(r.id);
       return s;
     });
     const isImported = createSelector<Set<string>, string>(importedSet, (id, s) => s.has(id));
     ```
  4. **Memoize `kindParts` once in `EntryRow.tsx`** (or compute `[primary, rest]` once via `createMemo` when `showId`/`inLibrary` changes) instead of calling `kindText()` 5 times.
  5. **Debounce or `startTransition` search query updates** (`Browse.tsx:925-927`): keep the input uncontrolled (it already is!) and debounce `setQ` by ~60–80ms (instant on empty string) or wrap in Solid's `startTransition`.

---

### P1.3 — Animating `grid-template-columns` on sidebar collapse/expand (`src/styles/stack-alabaster/shell.css:156`)
- **Where:** `src/styles/stack-alabaster/shell.css:150-161`
- **Current code:**
  ```css
  .sa-shell__workspace {
    --sidebar-w: 220px;
    display: grid;
    grid-template-columns: var(--sidebar-w) minmax(0, 1fr);
    transition: grid-template-columns var(--duration-base) var(--ease-standard);
  }
  ```
- **Why it drops frames in WebKitGTK / WKWebView:**
  - Transitioning `grid-template-columns` over 160ms changes the width of `.sa-shell__sheet` and `.browse__list` (`container: blist / inline-size`) on **every animation frame**, forcing full layout, text re-wrapping (`-webkit-line-clamp: 2`), and container-query re-evaluation across every row in Browse (or every markdown/diff table in EntryPreview/RepoManage) 10+ times in 160ms.
- **Exact fix:**
  - Remove `transition: grid-template-columns var(--duration-base) var(--ease-standard);` from `.sa-shell__workspace` (`shell.css:156`). An instant snap performs a single layout pass instead of 10 consecutive full-page reflows.

---

### P1.4 — Synchronous `scrollIntoView` on every `selIdx` change (`src/views/Browse.tsx:368-373`)
- **Where:** `src/views/Browse.tsx:368-373`
- **Current code:**
  ```ts
  createEffect(
    on(selIdx, (i) => {
      if (i < 0) return;
      document.getElementById(`opt-${i}`)?.scrollIntoView({ block: 'nearest' });
    }, { defer: true }),
  );
  ```
- **Why it janks:**
  - Fires synchronously during Solid's reactive flush on every `j`/`k`/Arrow repeat, search keystroke, and pointer row click (`pickRow` → `setCurId` → `selIdx`), forcing synchronous layout measurement on every repeat tick.
- **Exact fix:**
  - Coalesce via `requestAnimationFrame` (canceling any pending rAF on cleanup/re-run), skip when `openEntry()` is open, and skip when cursor was moved by a mouse click.

---

### P1.5 — Un-memoized `Markdown` parser & O(N) `mdLink` scans in `EntryPreview` (`src/site.tsx:354-378, 388-568`, `src/views/EntryPreview.tsx:238, 386, 465`)
- **Where:**
  - `src/site.tsx:388-568` (`Markdown`), `src/site.tsx:354-378` (`mdLink`), `src/site.tsx:269-275` (`FileTree`)
  - `src/views/EntryPreview.tsx:238, 336-343, 386, 465`
- **Root causes:**
  1. `Markdown` calls `blocks()` directly in JSX (`site.tsx:567`), so any parent prop churn (e.g. background catalog refresh changing `props.entries`) re-parses the entire markdown text and tears down/rebuilds all DOM nodes.
  2. `inline()` wraps every plain text run in an extra `<span>` (`site.tsx:403, 424`), roughly doubling DOM nodes inside long docs.
  3. `mdLink()` scans `idsLongestFirst(entries)` linearly up to 3 times per relative link (`site.tsx:359-375`) instead of using a `Set`/prefix check.
  4. Base64 preview images (`EntryPreview.tsx:386, 465`, `RepoManage.tsx:592`) omit `decoding="async"`, stalling the main thread during image decode.
  5. `FileTree` (`site.tsx:269-275`) builds and sorts the entire directory tree **twice** on mount (once for `root`, once inside `fileRowOrder(props.files)`).
  6. Also note a reactivity bug at `EntryPreview.tsx:238`: `const size = d().files.reduce(...)` is captured non-reactively inside `<Show when={doc()}>{(d) => ...}</Show>`, so cached entry switches (`EntryPreview.tsx:166`) show the previous entry's total byte size.
- **Exact fixes:**
  1. Memoize `blocks` in `Markdown` via `createMemo` keyed only on `[props.text, props.entryId, props.file]` (read `props.entries` via `untrack` or a `Set` of ids), and push raw strings instead of `<span>{s.slice(...)}</span>`.
  2. Add `decoding="async"` to all `<img>` tags in `EntryPreview.tsx` and `RepoManage.tsx`.
  3. Make `size` reactive (`const size = createMemo(() => d().files.reduce((a, f) => a + f.size, 0))`) and memoize `linked(...)` in `EntryPreview.tsx`.
  4. Derive `order` directly during the single tree walk in `FileTree`.

---

### P1.6 — `RepoManage.tsx`: duplicate focus/visibility probes + un-contained catalog list + heavy diff tables
- **Where:**
  - `src/views/RepoManage.tsx:114-124` + `src/repoSync.ts:33-56`
  - `src/views/RepoManage.tsx:167-178, 207-236`
  - `src/views/RepoManage.tsx:1001-1021` + `src/app.css:2080-2095, 2751-2787`
- **Root causes:**
  1. **Double `git`/`gh` probe on every alt-tab (`RepoManage.tsx:118-119`, `repoSync.ts:35-41`):** Both `window` `focus` and `document` `visibilitychange` fire within 1ms when switching back to the window. Because `refreshRepoSync()` has no cooldown/debounce and queues a follow-up probe whenever `inflight` is non-null, every alt-tab runs **two back-to-back `repo_sync_status` subprocesses**, bumps `repoSyncRev` twice, and forces `DiffPane` (`RepoManage.tsx:960`) and `RepoEntryDetail` (`RepoManage.tsx:487`) to re-fetch and re-render diffs/files twice!
  2. **`RepoCatalogList` (`RepoManage.tsx:167-236`):**
     - Search filter lowercases every entry's `id`, `name`, `summary`, and `tags` on every keystroke (no pre-lowercased haystack, no debounce).
     - Per row: `modified().has(e.id)` is called twice without `createSelector`, `visibleTags(e.tags, e)` twice, `normalizeEntryStatus(e.status)` three times.
     - `.repo-entry-row` (`app.css:2080-2088`) has `transition: background-color` and no `contain: layout style paint`.
  3. **Diff tables (`RepoManage.tsx:1001-1021`, `DiffView.tsx:90-133`):**
     - `border-collapse: collapse` tables with hundreds/thousands of rows and `overflow-wrap: anywhere` force full table layout/paint checks on scroll in WebKitGTK.
     - In `ReviewChanges.tsx:157-161, 205-209`, collapsed `<details class="review__file">` eagerly mount full `<DiffView>` DOM trees for every changed file upfront, and recompute `diffStats`/`sideRows`/`sideStats` twice (once in `ReviewChanges`, again inside `DiffView`).
- **Exact fixes:**
  1. Add a minimum interval (e.g., `const MIN_FOCUS_REFRESH_MS = 5_000` or `opts?: { maxAge?: number }`) to `refreshRepoSync()` for focus/visibility triggers so simultaneous `focus` + `visibilitychange` events coalesce into one probe, and only bump `repoSyncRev` when the payload actually changed.
  2. In `RepoCatalogList`: add `contain: layout style paint` (and drop `transition: background-color`) on `.repo-entry-row`, use `createSelector` for `modified`, compute `tags` and `status` once per row, and reuse `haystackOf` / `scoreEntries` or pre-lowercased strings.
  3. In `ReviewChanges.tsx`: track `<details>` `onToggle` state and only mount `<DiffView>` when a file section is open; pass precomputed `stats`/`rows` or avoid computing `sideRows` twice.
  4. In `app.css:1189-1190, 1221-1222`: replace per-cell `box-shadow: inset 3px 0 0 ...` on diff `<td>` cells with `border-left: 3px solid ...` (and switch `.diff__table` / `.repo-diff__table` to `border-collapse: separate; border-spacing: 0` so WebKitGTK can paint rows independently).

---

### P1.7 — `TopBar.tsx`, `Sidebar.tsx`, `Project.tsx`, and `store.ts`: un-memoized derivations & tab DOM churn
- **Where:**
  - `src/store.ts:134` (`attentionCount`)
  - `src/views/TopBar.tsx:98-109` (`ViewSwitch` → `SegmentedNav`)
  - `src/views/Sidebar.tsx:168-178, 275-280` + `src/catalog.ts:38` (`kindCount`)
  - `src/views/Project.tsx:178, 201, 204-207, 247, 249, 277-300, 752, 913, 925-935, 971`
- **Root causes:**
  1. `attentionCount` (`store.ts:134`) is a plain function running `lock().rows.filter(...)` on every call — called 3× in `TopBar.tsx:105-106` and 3× in `Sidebar.tsx:275-279`.
  2. `TopBar.tsx:101-108` passes `PROJECT_VIEWS.map(...)` inline to `SegmentedNav`, creating new item objects whenever `attentionCount()` changes; `<For each={props.items}>` (`ui.tsx:320`) then tears down and recreates both titlebar navigation `<a>` elements and triggers `rovingGroup`'s `MutationObserver`.
  3. `Sidebar.tsx:168-172` (`kinds`) allocates a new Set and array on every read, and `catalog.ts:38` (`kindCount`) scans the full `entries()` array once per kind (8 scans instead of 1 memoized Map).
  4. `Project.tsx` runs `attentionRows()` (`L201`, un-memoized), `stateCount()` (`L249`, 10 full scans across 5 `SUMMARY_STATES`), `allMissing()` (`L247`, called twice), and linear `entries().find(...)` (`L178, L752`).
- **Exact fixes:**
  1. Convert `attentionCount` in `src/store.ts:134` into `export const attentionCount = createMemo(...)`.
  2. In `TopBar.tsx`, avoid recreating `SegmentedNav` item objects on badge change (pass a reactive `badge` accessor or key by `v.key` / render stable items).
  3. In `src/catalog.ts`, replace `kindCount` with a single `createMemo<Map<string, number>>` counting all kinds in one pass; memoize `kinds` in `Sidebar.tsx`.
  4. In `Project.tsx`, convert `attentionRows`, `shownRows`, `stateCounts` (single pass `Map<RowState, number>`), `allMissing`, and `entryById` (`Map`) into `createMemo`s.

---

## P2 — Secondary Polish & Micro-Optimizations

1. **Universal `:where(*)` scrollbar rule (`src/app.css:47`):**
   - `:where(*) { scrollbar-width: thin; scrollbar-color: var(--outline-variant) transparent; }` forces WebKitGTK to resolve scrollbar properties on every DOM element in the document (thousands of `<span>`, `<path>`, `<td>` nodes).
   - **Fix:** Apply `scrollbar-width: thin; scrollbar-color: var(--outline-variant) transparent;` only to the explicit scroll containers (`.sa-shell__sheet, .sa-shell__sidebar-body, .browse__scroll, .epv__scroll, .repo-detail__doc, .repo-props, .repo-changes__left, .repo-changes__files, .repo-diff__scroll, .diff, .doc-preview, .sa-command__list, .sa-picker__list, .sa-dialog__content`).
2. **Full-window `box-shadow: inset` on `#shell` (`src/app.css:1550`):**
   - `#shell` paints `box-shadow: inset 0 0 0 1px rgb(var(--shadow-rgb) / 0.14)` over the entire window perimeter even when `html[data-square]` is active (`ROUNDED = false`).
   - **Fix:** Set `html[data-square] #shell { box-shadow: none; }` (or use a simple `border` if an edge frame is wanted) to remove a full-viewport composited overlay pass.
3. **3× forced synchronous reflow in `placePicker()` (`src/menuPlace.ts:30-53`):**
   - Calls `getBoundingClientRect()` three separate times interleaved with `style.top`/`bottom`/`left`/`right` mutations whenever opening Filter, Sort, or T3 Thread pickers.
   - **Fix:** Compute the flipped top/bottom/left/right and `maxHeight` purely from the first `t` and `r` rects, then apply all style writes in one batch.
4. **Undisconnected `MutationObserver` & listeners in `rovingGroup` (`src/roving.ts:8-38`):**
   - `rovingGroup` attaches a `MutationObserver` (`subtree: true`) + `focusin`/`keydown` listeners with no `onCleanup` disconnect.
   - **Fix:** Call `onCleanup(() => { mo.disconnect(); ... })` inside `rovingGroup` (Solid `ref` callbacks run inside the component owner scope, or wire via an effect).
5. **Command palette O(N) `flat().indexOf(r)` per item on cursor move (`src/views/Palette.tsx:125, 132-136`):**
   - Every item calls `flat().indexOf(r)` multiple times per cursor change without `createSelector`.
   - **Fix:** Precompute a `Map<Ranked<Command>, number>` or pass indices from a `createMemo`, and use `createSelector(cursor)`.
6. **Over-broad transitions on `.sa-button` & `.sa-nav-item` (`button.css:22-29`, `nav-item.css:24-29`):**
   - `.sa-button` transitions `background` (shorthand) AND `background-color` simultaneously along with 5 other properties. Narrow to `background-color`, `color`, `opacity`, `transform` (skip `background` shorthand and `box-shadow` unless actually animated).
7. **Un-memoized marketplace kind counts (`src/views/RepoManage.tsx:1144`, `src/views/Marketplace.tsx:128, 137`):**
   - Compute `skillCount` / `componentCount` in a `createMemo` instead of filtering `items()` inline in JSX, and add `contain: layout style paint` to `.mktrow` (`src/app.css:1587`).

---

## Recommended Implementation Order (for the UX Rework)

1. **CSS fast-win pass (`src/app.css`, `src/styles/stack-alabaster/shell.css`, `button.css`):**
   - Remove `mask-image` on `.browse__list` (`app.css:917`) and `.navgroup__list` (`app.css:589-590`).
   - Replace `content-visibility: auto` (`app.css:933-936`) with `contain: layout style paint` on `.browse__rows > .erow`, `.repo-entry-row`, `.mktrow`.
   - Remove `.erow` `transition: background` (`app.css:919`), replace `display: none` on `.erow:hover::before` with `opacity: 0` (`app.css:926-928`), drop `.erow__import` opacity transition (`app.css:965`).
   - Split `.browse__head` out of the scroll container into a `flex: none` sibling above `.browse__scroll` (removing `position: sticky` and `.browse__head::after` fade).
   - Remove `transition: grid-template-columns` on `.sa-shell__workspace` (`shell.css:156`).
   - Scope `scrollbar-width: thin` to real scroll containers (`app.css:47`) and drop `#shell` inset `box-shadow` under `html[data-square]` (`app.css:1550`).
2. **Tooltip & Icon pass (`src/tooltip.ts`, `src/icons.tsx`):**
   - Make `window` `scroll` listener `{ capture: true, passive: true }`, add scroll cooldown to skip `pointerover` during scrolling, gate `describe()` on visible state, and skip `textContent` scan on non-empty elements.
   - Collapse `PATHS[name]` into a single `<path d={...} />` per `<Icon>` (removing `<For>`).
3. **Browse reactivity pass (`src/views/Browse.tsx`, `src/views/EntryRow.tsx`):**
   - Fix `base` memo to only track `importedIds()`/`importedAt()` when `sort()` requires them.
   - Use `createSelector` for `isImported`, fast-path `Marked` when `query` is empty, memoize `kindText`, coalesce `scrollIntoView` in `rAF`, and debounce/transition search input.
   - Add fixed-height row windowing if catalog sizes regularly exceed ~250 entries.
4. **Secondary views pass (`EntryPreview.tsx`, `site.tsx`, `Project.tsx`, `ReviewChanges.tsx`, `DiffView.tsx`, `RepoManage.tsx`, `repoSync.ts`, `TopBar.tsx`, `Sidebar.tsx`, `store.ts`, `catalog.ts`, `menuPlace.ts`):**
   - Memoize `Markdown` blocks + drop plain-text `<span>` wrappers + add `decoding="async"` on preview `<img>`s.
   - Coalesce `focus` + `visibilitychange` in `repoSync.ts` with a short `maxAge` guard.
   - Lazy-mount `<DiffView>` inside closed `<details>` in `ReviewChanges.tsx` and switch diff tables to `border-collapse: separate` + `border-left`.
   - Memoize `attentionCount` (`store.ts`), `kindCount` (`catalog.ts`), and `Project.tsx` summary stats; avoid recreating `SegmentedNav` item objects in `TopBar.tsx`.
