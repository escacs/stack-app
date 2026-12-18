// Command palette logic (no DOM): fuzzy match with highlight ranges, ranking,
// grouping. Tested in palette.test.ts.
import { isLive } from './actions';

export type Range = [start: number, end: number];

export type Match = { score: number; ranges: Range[] };

function isBoundaryCode(code: number): boolean {
  // whitespace (<= 32), '/', '-', '_', '.', ':', '·' (183), '→' (8594)
  return (
    code <= 32 ||
    code === 47 ||
    code === 45 ||
    code === 95 ||
    code === 46 ||
    code === 58 ||
    code === 183 ||
    code === 8594 ||
    code === 160
  );
}

const isBoundaryAt = (s: string, i: number): boolean => i < 0 || i >= s.length || isBoundaryCode(s.charCodeAt(i));

/** Merge touching ranges. */
function merge(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of ranges) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

function fuzzyTermLower(t: string, s: string, substringOnly: boolean): Match | null {
  const tLen = t.length;
  if (!tLen) return { score: 0, ranges: [] };
  // Best substring occurrence: prefer a word start, then the earliest.
  let at = -1;
  let atBoundary = false;
  for (let i = s.indexOf(t); i >= 0; i = s.indexOf(t, i + 1)) {
    if (isBoundaryAt(s, i - 1)) {
      at = i;
      atBoundary = true;
      break;
    }
    if (at < 0) at = i;
  }
  if (at >= 0) {
    const score = 20 + tLen * 3 + (at === 0 ? 12 : atBoundary ? 8 : 0) - (at < 10 ? at : 10) * 0.2;
    return { score, ranges: [[at, at + tLen]] };
  }
  if (substringOnly) return null;
  // Subsequence, preferring word starts.
  const sLen = s.length;
  const ranges: Range[] = [];
  let score = 0;
  let from = 0;
  let prev = -2;
  for (let ti = 0; ti < tLen; ti++) {
    const ch = t.charCodeAt(ti);
    let found = -1;
    // First prefer a word-start hit ahead, else the next occurrence.
    for (let i = from; i < sLen; i++) {
      if (s.charCodeAt(i) !== ch) continue;
      if (found < 0) found = i;
      if (i === prev + 1 || isBoundaryAt(s, i - 1)) {
        found = i;
        break;
      }
    }
    if (found < 0) return null;
    const gap = found - from;
    score += 1 + (found === prev + 1 ? 2 : 0) + (isBoundaryAt(s, found - 1) ? 3 : 0) - (gap < 6 ? gap : 6) * 0.1;
    const last = ranges[ranges.length - 1];
    if (last && found <= last[1]) last[1] = found + 1;
    else ranges.push([found, found + 1]);
    prev = found;
    from = found + 1;
  }
  return { score, ranges };
}

/**
 * Match one term against text (case-insensitive). A plain substring beats a
 * scattered subsequence; word starts and a prefix score higher. Null when the
 * term's letters do not appear in order.
 */
export function fuzzyTerm(term: string, text: string, substringOnly = false): Match | null {
  return fuzzyTermLower(term.toLowerCase(), text.toLowerCase(), substringOnly);
}

function fuzzyTermsLower(terms: readonly string[], textLower: string, substringOnly: boolean): Match | null {
  if (terms.length === 1) return fuzzyTermLower(terms[0], textLower, substringOnly);
  let score = 0;
  const ranges: Range[] = [];
  for (let i = 0; i < terms.length; i++) {
    const m = fuzzyTermLower(terms[i], textLower, substringOnly);
    if (!m) return null;
    score += m.score;
    for (let j = 0; j < m.ranges.length; j++) ranges.push(m.ranges[j]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  return { score, ranges: merge(ranges) };
}

/** Whitespace-separated terms must all match; scores add, ranges merge. */
export function fuzzy(query: string, text: string, substringOnly = false): Match | null {
  const trimmed = query.trim();
  if (!trimmed) return { score: 0, ranges: [] };
  const terms = trimmed.toLowerCase().split(/\s+/);
  return fuzzyTermsLower(terms, text.toLowerCase(), substringOnly);
}

export type Rankable = {
  id: string;
  title: string;
  group: string;
  /** Extra words that find the command but are not shown or highlighted. */
  keywords?: string;
  /** Why the command cannot run now; null when it can. */
  disabled?: string | null;
  /**
   * Too numerous to list up front (one per worktree): the command appears only
   * while a query is being typed, and only when that query matches it.
   */
  onlyWhenSearching?: boolean;
  /**
   * A row that is a thing to open rather than a thing to run (a catalog entry,
   * a tracked import). It matches letters scattered through its name, and on an
   * equal match it outranks a command that only matched a hidden keyword.
   */
  result?: boolean;
  /** The kind beside the row (`skill`), for the view to show as a subtitle. */
  hint?: string;
};

export type Ranked<T extends Rankable> = { item: T; score: number; ranges: Range[] };

/** Score drop for a command that cannot run now: it still shows, below equal matches. */
const DISABLED_PENALTY = 6;

/**
 * Score bonus for a result (an entry, an import) that only matched a hidden
 * word: a query that lands on what the row *is* beats one that lands on a
 * command's synonym list.
 */
const RESULT_BONUS = 6;

/**
 * How well a query names a title, used as the first sort key so a real match
 * always beats a lucky one:
 *   3 — the whole title, `pony` for `pony`;
 *   2 — starts a word in it, `brow` for `Go to Browse`;
 *   1 — anywhere else, `ort` for `Import entry`.
 */
function titleQualityLower(qNorm: string, textLower: string): 1 | 2 | 3 {
  if (!qNorm) return 1;
  const s = textLower.includes('  ') || textLower.includes('\t') ? textLower.replace(/\s+/g, ' ') : textLower;
  if (s === qNorm) return 3;
  for (let i = s.indexOf(qNorm); i >= 0; i = s.indexOf(qNorm, i + 1)) {
    if (isBoundaryAt(s, i - 1)) return 2;
  }
  return 1;
}

export function titleQuality(query: string, text: string): 1 | 2 | 3 {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  return titleQualityLower(q, text.toLowerCase());
}

/** How a ranking decides a page action is in scope; defaults to the actions registry. */
export type RankOptions = {
  /** Whether the id can be offered now (a page action: is its page the current route?). */
  live?: (id: string) => boolean;
  /** Rows to keep per group; defaults to `GROUP_CAP` (a group absent from it is uncapped). */
  cap?: Readonly<Record<string, number>>;
};

/** At most this many rows of one result group (see `GROUP_CAP`). */
export const ENTRY_CAP = 8;

/** The catalog-entry group and the tracked-import group. */
export const CATALOG_GROUP = 'Catalog';
export const IMPORTS_GROUP = 'Imports';

/**
 * A result group keeps its best `ENTRY_CAP` rows: past eight, the palette stops
 * being a shortcut and becomes a worse Browse list.
 */
export const GROUP_CAP: Readonly<Record<string, number>> = { [CATALOG_GROUP]: ENTRY_CAP, [IMPORTS_GROUP]: ENTRY_CAP };

/**
 * The only commands the palette lists while they cannot run: the ways to leave
 * a screen with no project open. Their reason ("Open a project first") is the
 * whole point of the row — with nothing to navigate there is nothing to do.
 * Every other command that cannot run now is hidden, not dimmed: a row the
 * user cannot pick, with a line of explanation they did not ask for, is noise.
 */
export const SHOWS_WHEN_DISABLED: ReadonlySet<string> = new Set(['go-project', 'go-browse', 'go-presets']);

/**
 * Superseded by `SHOWS_WHEN_DISABLED` (inverted): no disabled command is ever
 * listed now, so "nothing to act on" needs no list of its own. Kept exported
 * because the palette tests and older callers still name it.
 */
export const EMPTY_ACTIONS: ReadonlySet<string> = new Set(['focus-toasts']);

/**
 * Whether the palette draws this command at all, before any matching: it must
 * be live, it must be able to run (or be one of the few that says why not), and
 * a `onlyWhenSearching` command needs a query to be listed.
 */
export function isListed(item: Rankable, query = ''): boolean {
  if (item.onlyWhenSearching && !query.trim()) return false;
  if (item.disabled) return SHOWS_WHEN_DISABLED.has(item.id);
  return true;
}

/**
 * Filter and order commands for a query. No query keeps the given order.
 * A title match highlights; a hit only in the group name or keywords still
 * lists the command (lower) without highlight. Ties keep the given order.
 *
 * A command matches on a whole word of its title or on a deliberate keyword,
 * never on letters scattered through it: `pony` used to reach `Import entry`
 * through a subsequence match, and Enter then ran the wrong thing. A row marked
 * `result` (a catalog entry, a tracked import) may still match scattered
 * letters, because its name is the thing being searched; on an equal match a
 * result outranks a command that only matched a hidden word.
 *
 * A command that cannot run now is not offered at all, with one exception: the
 * "Go to …" navigation rows stay listed while no project is open, because the
 * reason beside them is the answer to "why can I not go anywhere?". A page
 * command whose route is not current is dropped too, not dimmed: pressing
 * "Clear Browse filters" from the Project page is not a thing the palette
 * should offer at all. A command marked `onlyWhenSearching` (one per worktree,
 * one per catalog entry) appears only while a query is typed and matches it.
 */
export function rankCommands<T extends Rankable>(items: readonly T[], query: string, opts: RankOptions = {}): Ranked<T>[] {
  const live = opts.live ?? isLive;
  const q = query.trim();
  if (!q) {
    const out: Ranked<T>[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.onlyWhenSearching && (!item.disabled || SHOWS_WHEN_DISABLED.has(item.id)) && live(item.id)) {
        out.push({ item, score: 0, ranges: [] });
      }
    }
    return out;
  }
  const qLower = q.toLowerCase();
  const terms = qLower.split(/\s+/);
  const qNorm = terms.length === 1 ? qLower : terms.join(' ');
  const caps = opts.cap ?? GROUP_CAP;
  const out: { item: T; score: number; ranges: Range[]; i: number; tier: number }[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.disabled && !SHOWS_WHEN_DISABLED.has(item.id)) continue;
    if (!live(item.id)) continue;
    const titleLower = item.title.toLowerCase();
    const title = fuzzyTermsLower(terms, titleLower, !item.result);
    let tier: number;
    let score: number;
    let ranges: Range[];
    if (title) {
      tier = titleQualityLower(qNorm, titleLower);
      score = title.score;
      ranges = title.ranges;
    } else {
      // Hidden words must match as whole substrings: a scattered subsequence over that much text matches nearly anything.
      const hay = `${item.group} ${item.title} ${item.keywords ?? ''}`.toLowerCase();
      const m = fuzzyTermsLower(terms, hay, true);
      if (!m) continue;
      score = m.score - 8;
      ranges = [];
      tier = 1;
    }
    const bonus = item.result && tier < 2 ? RESULT_BONUS : 0;
    out.push({ item, score: score - (item.disabled ? DISABLED_PENALTY : 0) + bonus, ranges, i, tier });
  }
  out.sort((a, b) => b.tier - a.tier || b.score - a.score || a.i - b.i);
  // One group keeps at most its cap: a query listing every matching entry is a
  // search, and a search is what Browse is for.
  const result: Ranked<T>[] = [];
  const counts = new Map<string, number>();
  for (let i = 0; i < out.length; i++) {
    const r = out[i];
    const cap = caps[r.item.group];
    if (cap !== undefined) {
      const n = counts.get(r.item.group) ?? 0;
      if (n >= cap) continue;
      counts.set(r.item.group, n + 1);
    }
    result.push({ item: r.item, score: r.score, ranges: r.ranges });
  }
  return result;
}


export type Group<T extends Rankable> = { group: string; entries: Ranked<T>[] };

/**
 * The group slots, in the order they are drawn: what the query found first
 * (a catalog entry, a tracked import), then ways out of the screen, then what
 * the open page offers, then workspace-level switches, then the app's own
 * settings. A fixed order (rather than "whichever group matched best") keeps
 * the list in one recognizable place while typing, so a row is where the eye
 * last saw it and the first ten rows stay stable — and so a query that names an
 * entry puts that entry first, where Enter will land on it.
 */
export const GROUP_ORDER: readonly string[] = [CATALOG_GROUP, IMPORTS_GROUP, 'Navigate', 'Entry', 'Project', 'Workspace', 'App'];

/** A group's slot; an unknown group follows the known ones. */
const slotOf = (group: string): number => {
  const i = GROUP_ORDER.indexOf(group);
  return i < 0 ? GROUP_ORDER.length : i;
};

/** Bucket ranked commands by group; groups are drawn in `GROUP_ORDER`, entries keep their rank. */
export function groupRanked<T extends Rankable>(ranked: readonly Ranked<T>[]): Group<T>[] {
  const groups: Group<T>[] = [];
  for (const r of ranked) {
    let g = groups.find((x) => x.group === r.item.group);
    if (!g) groups.push((g = { group: r.item.group, entries: [] }));
    g.entries.push(r);
  }
  // Stable: same slot keeps first-appearance order (two unknown groups).
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => slotOf(a.g.group) - slotOf(b.g.group) || a.i - b.i)
    .map(({ g }) => g);
}

/** Split text into plain and highlighted runs for rendering `<mark>`. */
export function segments(text: string, ranges: readonly Range[]): { text: string; mark: boolean }[] {
  const out: { text: string; mark: boolean }[] = [];
  let at = 0;
  for (const [a, b] of ranges) {
    if (a > at) out.push({ text: text.slice(at, a), mark: false });
    out.push({ text: text.slice(a, b), mark: true });
    at = b;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: false });
  return out;
}

/** Move the cursor over enabled-or-not rows with wrap; -1 when empty. */
export function step(cur: number, delta: number, len: number): number {
  if (len <= 0) return -1;
  if (cur < 0) return delta > 0 ? 0 : len - 1;
  return (cur + delta + len) % len;
}

// ------------------------------------------------------------------ results

/**
 * What a palette result row needs from a catalog entry or a lock row: the id
 * (`skills/pony`), the name it is listed under, its kind, and the words that
 * should also find it.
 */
export type ResultEntry = {
  id: string;
  name: string;
  kind: string;
  summary?: string | null;
  tags?: readonly string[];
};

/** A row that opens something: `route` is where Enter goes, and it is never an action. */
export type PaletteRow = Rankable & { result: true; route: string };

/** Kind, summary and tags, so `pony` also finds an entry that only mentions ponies. */
export const resultKeywords = (e: ResultEntry): string =>
  [e.kind, e.summary ?? '', ...(e.tags ?? [])].filter(Boolean).join(' ');

/** One palette row per thing, all in one group, each opening `route(id)`. */
export function entryRows(entries: readonly ResultEntry[], group: string, route: (id: string) => string): PaletteRow[] {
  const pre = group === CATALOG_GROUP ? 'entry' : 'import';
  return entries.map((e) => ({
    id: `${pre}:${e.id}`,
    title: e.name || e.id,
    group,
    keywords: resultKeywords(e),
    hint: e.kind,
    onlyWhenSearching: true,
    disabled: null,
    result: true,
    route: route(e.id),
  }));
}

export type ResultSource = {
  /** The catalog Browse publishes (or `ensureCatalog` loads): the `Catalog` group. */
  entries?: readonly ResultEntry[];
  /** The project's tracked imports: the `Imports` group, on the Project route only. */
  imports?: readonly ResultEntry[];
};

/** Where a row's Enter goes: the entry's page in Browse, the import's page in the project. */
export type ResultRoutes = { catalog: (id: string) => string; project: (id: string) => string };

/**
 * The result rows for the palette: catalog entries, plus the project's tracked
 * imports. Both are `onlyWhenSearching` (hundreds of rows are searched, never
 * listed) and both are links, so Enter opens the thing instead of running
 * whatever command happened to be under the cursor.
 */
export function resultRows(src: ResultSource, routes: ResultRoutes): PaletteRow[] {
  return [
    ...entryRows(src.entries ?? [], CATALOG_GROUP, routes.catalog),
    ...entryRows(src.imports ?? [], IMPORTS_GROUP, routes.project),
  ];
}
