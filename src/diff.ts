// Line diff for the review-changes panel (no DOM): a Myers shortest-edit
// script over lines, the unified view with long unchanged runs collapsed, and
// the labels the panel prints. Tested in diff.test.ts.
export type DiffOp = { kind: 'eq' | 'add' | 'del'; text: string; oldNo: number | null; newNo: number | null };

/** Past this many changed lines the exact script is skipped: the whole file reads as replaced. */
const MAX_EDITS = 4000;

/** Split text into lines the way an editor counts them: a trailing newline adds no empty line. */
export function splitLines(text: string): string[] {
  if (!text) return [];
  const lines = text.includes('\r') ? text.replace(/\r\n/g, '\n').split('\n') : text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Myers O(ND): ops turning `a` into `b`, with line numbers on both sides. */
export function diffLines(oldText: string, newText: string): DiffOp[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const n = a.length;
  const m = b.length;
  // Trim the shared head and tail first: most edited files differ in the middle.
  let head = 0;
  while (head < n && head < m && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < n - head && tail < m - head && a[n - 1 - tail] === b[m - 1 - tail]) tail++;
  const mn = n - head - tail;
  const mm = m - head - tail;

  const ops: DiffOp[] = [];
  let o = 1;
  let w = 1;
  for (let i = 0; i < head; i++) {
    ops.push({ kind: 'eq', text: a[i], oldNo: o++, newNo: w++ });
  }
  if (mn > 0 || mm > 0) {
    myersInto(a, head, mn, b, head, mm, ops, o, w);
    o += mn;
    w += mm;
  }
  for (let i = n - tail; i < n; i++) {
    ops.push({ kind: 'eq', text: a[i], oldNo: o++, newNo: w++ });
  }
  return ops;
}

/**
 * Compact-frontier Myers O(ND): each trace snapshot saves only the `d` active
 * diagonals (`-(d-1) .. (d-1)` step 2) instead of cloning the full `2*max+3`
 * array, cutting trace memory by 10x–40x on large files.
 */
function myersInto(
  a: string[],
  aOff: number,
  n: number,
  b: string[],
  bOff: number,
  m: number,
  ops: DiffOp[],
  oStart: number,
  wStart: number,
): void {
  if (!n) {
    for (let j = 0; j < m; j++) ops.push({ kind: 'add', text: b[bOff + j], oldNo: null, newNo: wStart + j });
    return;
  }
  if (!m) {
    for (let i = 0; i < n; i++) ops.push({ kind: 'del', text: a[aOff + i], oldNo: oStart + i, newNo: null });
    return;
  }

  // Intern strings to 32-bit integers on non-trivial diffs for fast inner snake comparisons.
  let ai: Int32Array | null = null;
  let bi: Int32Array | null = null;
  if (n + m > 64) {
    const ids = new Map<string, number>();
    let nextId = 1;
    ai = new Int32Array(n);
    bi = new Int32Array(m);
    for (let i = 0; i < n; i++) {
      const s = a[aOff + i];
      let id = ids.get(s);
      if (id === undefined) { id = nextId++; ids.set(s, id); }
      ai[i] = id;
    }
    for (let j = 0; j < m; j++) {
      const s = b[bOff + j];
      let id = ids.get(s);
      if (id === undefined) { id = nextId++; ids.set(s, id); }
      bi[j] = id;
    }
  }

  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  // trace[d] stores the frontier BEFORE step d: diagonals k = -(d-1), -(d-3), ..., (d-1) (length d).
  const trace: Int32Array[] = [];
  let found = -1;

  for (let d = 0; d <= max && found < 0; d++) {
    if (d === 0) {
      trace.push(new Int32Array(0));
    } else {
      const snap = new Int32Array(d);
      for (let idx = 0, k = -(d - 1); idx < d; idx++, k += 2) {
        snap[idx] = v[offset + k];
      }
      trace.push(snap);
    }
    if (ai && bi) {
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && ai[x] === bi[y]) { x++; y++; }
        v[offset + k] = x;
        if (x >= n && y >= m) { found = d; break; }
      }
    } else {
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && a[aOff + x] === b[bOff + y]) { x++; y++; }
        v[offset + k] = x;
        if (x >= n && y >= m) { found = d; break; }
      }
    }
  }

  if (found < 0) {
    // Too different to script cheaply: show it as one replacement.
    for (let i = 0; i < n; i++) ops.push({ kind: 'del', text: a[aOff + i], oldNo: oStart + i, newNo: null });
    for (let j = 0; j < m; j++) ops.push({ kind: 'add', text: b[bOff + j], oldNo: null, newNo: wStart + j });
    return;
  }

  // Walk back through the compact frontiers and emit directly in reverse, then reverse slice in-place.
  const startLen = ops.length;
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const snap = trace[d]; // holds k = -(d-1) + 2*idx
    const k = x - y;
    const base = -(d - 1);
    const down = k === -d || (k !== d && snap[(k - 1 - base) >> 1] < snap[(k + 1 - base) >> 1]);
    const pk = down ? k + 1 : k - 1;
    const px = snap[(pk - base) >> 1];
    const py = px - pk;
    while (x > px && y > py) {
      x--;
      y--;
      ops.push({ kind: 'eq', text: a[aOff + x], oldNo: oStart + x, newNo: wStart + y });
    }
    if (down) {
      y--;
      ops.push({ kind: 'add', text: b[bOff + y], oldNo: null, newNo: wStart + y });
    } else {
      x--;
      ops.push({ kind: 'del', text: a[aOff + x], oldNo: oStart + x, newNo: null });
    }
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    ops.push({ kind: 'eq', text: a[aOff + x], oldNo: oStart + x, newNo: wStart + y });
  }
  // Reverse the newly appended segment in-place.
  for (let lo = startLen, hi = ops.length - 1; lo < hi; lo++, hi--) {
    const tmp = ops[lo];
    ops[lo] = ops[hi];
    ops[hi] = tmp;
  }
}

export type DiffStats = { added: number; removed: number };

export function diffStats(ops: readonly DiffOp[]): DiffStats {
  let added = 0;
  let removed = 0;
  for (const o of ops) {
    if (o.kind === 'add') added++;
    else if (o.kind === 'del') removed++;
  }
  return { added, removed };
}

export type DiffBlock =
  | { type: 'lines'; lines: DiffOp[] }
  /** A run of unchanged lines folded away; `lines` are what opening it reveals. */
  | { type: 'fold'; lines: DiffOp[] };

/**
 * Group ops into shown blocks and folds: an unchanged run longer than
 * `2 * context + minFold` keeps `context` lines beside each change and folds
 * the rest. Runs at the file's ends keep context on their change side only.
 */
export function collapseDiff(ops: readonly DiffOp[], context = 3, minFold = 4): DiffBlock[] {
  const blocks: DiffBlock[] = [];
  const len = ops.length;
  let i = 0;
  const pushRange = (start: number, end: number) => {
    if (start >= end) return;
    const last = blocks[blocks.length - 1];
    if (last?.type === 'lines') {
      const target = last.lines;
      for (let k = start; k < end; k++) target.push(ops[k]);
    } else {
      blocks.push({ type: 'lines', lines: ops.slice(start, end) as DiffOp[] });
    }
  };
  while (i < len) {
    if (ops[i].kind !== 'eq') {
      let j = i + 1;
      while (j < len && ops[j].kind !== 'eq') j++;
      pushRange(i, j);
      i = j;
      continue;
    }
    let j = i + 1;
    while (j < len && ops[j].kind === 'eq') j++;
    const runLen = j - i;
    const keepHead = i === 0 ? 0 : context;
    const keepTail = j === len ? 0 : context;
    if (runLen > keepHead + keepTail + minFold) {
      pushRange(i, i + keepHead);
      blocks.push({ type: 'fold', lines: ops.slice(i + keepHead, j - keepTail) as DiffOp[] });
      pushRange(j - keepTail, j);
    } else {
      pushRange(i, j);
    }
    i = j;
  }
  return blocks;
}

// ------------------------------------------------------------------ review labels

export type ReviewMode = 'upstream' | 'local' | 'both' | 'missing';

/**
 * Which side(s) changed a file. A file deleted from the project (`missing`)
 * is its own case: it is neither your edit nor a conflict. Null when
 * nothing changed it (nothing to review).
 */
export function reviewMode(file: string, upstream: readonly string[], local: readonly string[], missing: readonly string[] = []): ReviewMode | null {
  if (missing.includes(file)) return 'missing';
  const u = upstream.includes(file);
  const l = local.includes(file);
  return u && l ? 'both' : u ? 'upstream' : l ? 'local' : null;
}

/** Files worth reviewing: upstream changes first, then the rest of the local edits, each once. */
export function reviewFiles(upstream: readonly string[], local: readonly string[]): string[] {
  return [...new Set([...upstream, ...local])];
}

const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

// ------------------------------------------------------------- two-column model

/**
 * A row of the two-column view used when both sides changed a file: `yours`
 * is the installed file's line, `upstream` the stack copy's, as two labelled
 * versions side by side. No line is framed as removed: each line simply
 * belongs to the side it came from, and the differing rows are the ones
 * that carry only one side.
 */
export type SideRow = {
  kind: 'same' | 'yours' | 'upstream';
  yours: string;
  upstream: string;
  yoursNo: number | null;
  upstreamNo: number | null;
};

/**
 * Ops as two-column rows: `eq` fills both cells, a `del` (a line of the
 * installed file) goes to the Yours column only, an `add` (a line of the
 * stack copy) to Upstream only. Collapsed unchanged runs stay: any subset
 * of ops maps 1:1 onto rows, so `collapseDiff` keeps working unchanged.
 */
export function sideRows(ops: readonly DiffOp[]): SideRow[] {
  return ops.map((op) => ({
    kind: op.kind === 'eq' ? 'same' : op.kind === 'del' ? 'yours' : 'upstream',
    yours: op.kind === 'add' ? '' : op.text,
    upstream: op.kind === 'del' ? '' : op.text,
    yoursNo: op.kind === 'add' ? null : op.oldNo,
    upstreamNo: op.kind === 'del' ? null : op.newNo,
  }));
}

export type SideStats = { yours: number; upstream: number };

/** How many lines only one side has: the two-column view's quiet counts. */
export function sideStats(rows: readonly SideRow[]): SideStats {
  let yours = 0;
  let upstream = 0;
  for (const r of rows) {
    if (r.kind === 'yours') yours++;
    else if (r.kind === 'upstream') upstream++;
  }
  return { yours, upstream };
}

/** `Upstream changed 2 files` / `You edited SKILL.md` / both, as one line each. */
export function reviewHeadline(
  upstream: readonly string[],
  local: readonly string[],
  missing: readonly string[] = [],
): { upstream: string | null; local: string | null; missing: string | null } {
  const edited = local.filter((f) => !missing.includes(f));
  local = edited;
  return {
    missing: missing.length ? `Deleted here: ${missing.length === 1 ? missing[0] : plural(missing.length, 'file')}` : null,
    upstream: upstream.length ? `Upstream changed ${upstream.length === 1 ? upstream[0] : plural(upstream.length, 'file')}` : null,
    local: local.length ? `You edited ${local.length === 1 ? local[0] : plural(local.length, 'file')}` : null,
  };
}

/** True when both sides changed something: updating needs a review first. */
export const bothSides = (upstream: readonly string[], local: readonly string[]): boolean => upstream.length > 0 && local.length > 0;

/** One short line on what a file's diff shows (the mode badge's tooltip). */
export function modeCaption(mode: ReviewMode): string {
  if (mode === 'missing') return 'Deleted here: the stack copy is shown as a restore would put it back.';
  if (mode === 'upstream') return 'Changed upstream: + lines arrive with the update.';
  if (mode === 'local') return 'Edited here: + lines are your edits to the stack copy.';
  return 'Changed on both sides: − lines are only in yours, + lines only upstream.';
}

/** What a − line and a + line are in one file's unified diff (null: that side has no lines). */
export function diffLegend(mode: ReviewMode): { minus: string | null; plus: string } {
  if (mode === 'both') return { minus: 'Yours', plus: 'Upstream' };
  if (mode === 'local') return { minus: 'Stack', plus: 'Yours' };
  if (mode === 'missing') return { minus: null, plus: 'Stack copy' };
  return { minus: 'Current', plus: 'Upstream' };
}

/**
 * A file's change counts as short parts, a zero side left out (`+3 −1`, `+2`).
 * Empty when no line differs, which happens when both sides made the same
 * change or only line endings differ: the panel says "Same lines" instead of
 * printing zeros.
 */
export function statParts(ops: readonly DiffOp[]): string[] {
  const { added, removed } = diffStats(ops);
  const out: string[] = [];
  if (added) out.push(`+${added}`);
  if (removed) out.push(`−${removed}`);
  return out;
}

/** Map an installed file (relative to the import folder) to the entry's own file path. */
export function upstreamPathOf(file: string, payload?: string | null): string {
  return payload ? `${payload.replace(/\/+$/, '')}/${file}` : file;
}

/** The project-relative path of an installed file: an import at `.` sits at the root. */
export function installedPathOf(importPath: string, file: string): string {
  const base = importPath.trim().replace(/\/+$/, '');
  return !base || base === '.' ? file : `${base}/${file}`;
}
