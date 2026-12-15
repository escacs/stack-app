// Website browse units, ported from stack/web/app.js for the desktop
// Browse view. Names, weights and structure stay recognizable so the two
// can be diffed by eye. Deviations forced by Solid are marked PORT:
// JSX replaces h(), text is auto-escaped, entry links point at app hash
// routes, and file bodies/images arrive via show --file instead of URLs.
import { createMemo, untrack, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { KINDS } from './parse';
import { Icon, type IconName } from './icons';
import type { EntryLibrary, JsonEntry } from './json';

// ------------------------------------------------------------------ glyphs

/** Per-kind sprite, filled = custom, hollow = imported. */
export const SPRITE: Record<string, [string, string]> = {
  skill: ['★', '☆'], /* taste-skill-ignore: ascii sprite, font-variant-emoji text */
  style: ['●', '○'],
  system: ['■', '□'],
  component: ['◆', '◇'],
  library: ['▶', '▷'],
  asset: ['♥', '♡'], /* taste-skill-ignore: ascii sprite, font-variant-emoji text */
  template: ['▲', '△'],
  worker: ['☻', '☺'], /* taste-skill-ignore: ascii sprite, font-variant-emoji text */
};

/** Outline icon per catalog kind (the alabaster look; SPRITE keeps the web's glyph table). */
const KIND_ICON: Record<string, IconName> = {
  skill: 'terminal',
  style: 'palette',
  system: 'box',
  component: 'layers',
  library: 'folder',
  asset: 'box',
  template: 'list',
  worker: 'user',
};

/** Kind icon; imported (hollow in the web's glyph table) entries render quieter. */
export function Sprite(props: { kind: string; origin?: string }) {
  return (
    <span class={`sp${props.origin === 'imported' ? ' imported' : ''}`} aria-hidden="true">
      <Icon name={KIND_ICON[props.kind] ?? 'list'} size={15} />
    </span>
  );
}

/** Status as a quiet pill (stable stays unmarked in rows; the legend shows it). */
export function Face(props: { status: string }) {
  return (
    <span class={`face ${props.status ?? ''}`} title={props.status}>
      {props.status || 'unknown'}
    </span>
  );
}

const STATUSES = ['stable', 'experimental', 'deprecated'];
const ORIGINS = ['custom', 'imported'];

/** Home legend: status and origin counts, one labelled count per line. */
export function Legend(props: { entries: JsonEntry[] }) {
  const status: Record<string, number> = {};
  const origin: Record<string, number> = {};
  for (const e of props.entries) {
    status[e.status] = (status[e.status] ?? 0) + 1;
    origin[e.origin] = (origin[e.origin] ?? 0) + 1;
  }
  const group = (title: string, keys: string[], counts: Record<string, number>, tone: boolean) => (
    <div class="legend__group" role="group" aria-label={title}>
      <span class="legend__title">{title}</span>
      {keys.map((k) => (
        <span class="legend__item">
          <span class={tone ? `legend__key face ${k}` : 'legend__key'}>{k}</span>
          <span class="legend__n">{counts[k] ?? 0}</span>
        </span>
      ))}
    </div>
  );
  return (
    <div class="legend">
      {group('Status', STATUSES, status, true)}
      {group('Origin', ORIGINS, origin, false)}
    </div>
  );
}

/** Ascii bar cells: filled in ink, the rest dim (min 1 when n > 0). */
export function barCells(n: number, max: number, cells = 20): { on: number; off: number } {
  const on = n ? Math.max(1, Math.round((n / Math.max(max, 1)) * cells)) : 0;
  return { on, off: cells - on };
}

export const IMG_RE = /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i;

/** data: URL mime for a preview/image filename. */
export function mimeFor(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png' || ext === 'gif' || ext === 'webp' || ext === 'avif' || ext === 'ico') {
    return `image/${ext}`;
  }
  return 'application/octet-stream';
}

// ------------------------------------------------------------------ search

/** Each entry's searchable fields, lowercased once per entry object (a catalog reload brings new objects). */
const haystacks = new WeakMap<JsonEntry, [string, number][]>();
function haystackOf(e: JsonEntry): [string, number][] {
  let h = haystacks.get(e);
  if (!h) {
    const f: [string | undefined, number][] = [
      [e.name, 5],
      [e.tags.join(' '), 3],
      [e.id, 2],
      [e.summary, 2],
      [e.targets.join(' '), 1],
    ];
    h = f.flatMap(([text, w]): [string, number][] => (text ? [[text.toLowerCase(), w]] : []));
    haystacks.set(e, h);
  }
  return h;
}

// The last answer: Browse and the sidebar's per-kind counts ask the same
// question of the same catalog on every keystroke; the second ask is free.
let lastScore: { entries: readonly JsonEntry[]; key: string; out: JsonEntry[] } | null = null;

/**
 * Ranked client-side search, same weights as the website: name 5, tags 3,
 * id 2, summary 2, targets 1, id tiebreak. Zero-score rows drop out. The
 * result is shared between callers asking the same question: do not mutate it.
 */
export function scoreEntries(entries: readonly JsonEntry[], query: string): JsonEntry[] {
  const toks = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!toks.length) return entries as JsonEntry[];
  const key = toks.join(' ');
  if (lastScore && lastScore.entries === entries && lastScore.key === key) return lastScore.out;
  const scored: [number, JsonEntry][] = [];
  for (const e of entries) {
    const hay = haystackOf(e);
    let n = 0;
    for (const t of toks) for (const [text, w] of hay) if (text.includes(t)) n += w;
    if (n > 0) scored.push([n, e]);
  }
  const out = scored.sort((a, b) => b[0] - a[0] || a[1].id.localeCompare(b[1].id)).map(([, e]) => e);
  lastScore = { entries, key, out };
  return out;
}

// ------------------------------------------------------------------ kind rollup

export type KindStat = { kind: string; n: number; files: number; bytes: number };

/** Per-kind counts/sizes in KINDS order (zero kinds kept), plus totals. */
export function kindAgg(entries: JsonEntry[]): {
  stats: KindStat[];
  total: number;
  files: number;
  bytes: number;
} {
  const stats = KINDS.map((kind) => {
    const rows = entries.filter((e) => e.kind === kind);
    return {
      kind,
      n: rows.length,
      files: rows.reduce((a, e) => a + e.files, 0),
      bytes: rows.reduce((a, e) => a + e.bytes, 0),
    };
  });
  return {
    stats,
    total: entries.length,
    files: stats.reduce((a, s) => a + s.files, 0),
    bytes: stats.reduce((a, s) => a + s.bytes, 0),
  };
}

// ------------------------------------------------------------------ library groups

export type LibraryGroup = { lib: EntryLibrary; members: JsonEntry[] };

/**
 * Group components by their `library` block for the components kind view:
 * one group per library, the default library first, the rest by name;
 * members keep catalog order. Components outside a known library (no block)
 * come back in `ungrouped`, rendered as plain rows after the groups.
 */
export function groupComponents(entries: JsonEntry[]): {
  groups: LibraryGroup[];
  ungrouped: JsonEntry[];
} {
  const byName = new Map<string, LibraryGroup>();
  const ungrouped: JsonEntry[] = [];
  for (const e of entries) {
    if (!e.library) {
      ungrouped.push(e);
      continue;
    }
    const g = byName.get(e.library.name);
    if (g) g.members.push(e);
    else byName.set(e.library.name, { lib: e.library, members: [e] });
  }
  const groups = [...byName.values()].sort(
    (a, b) => Number(b.lib.default) - Number(a.lib.default) || a.lib.name.localeCompare(b.lib.name),
  );
  return { groups, ungrouped };
}

/** Header meta line for one library group: count plus extends/default markers. */
export function libraryMeta(lib: EntryLibrary, count: number): string {
  const bits = [`${count} member${count === 1 ? '' : 's'}`];
  if (lib.default) bits.push('default');
  if (lib.extends) bits.push(`extends ${lib.extends}`);
  return bits.join(' · ');
}

// ------------------------------------------------------------------ file tree

export type TreeFile = { path: string; size: number };

interface TreeNode {
  __file?: TreeFile;
  [k: string]: TreeNode | TreeFile | undefined;
}

/** File paths in tree-walk order (files before dirs, locale names). */
export function fileRowOrder(files: TreeFile[]): string[] {
  const root: TreeNode = {};
  for (const f of files) {
    let n = root;
    for (const part of f.path.split('/')) n = (n[part] ??= {}) as TreeNode;
    n.__file = f;
  }
  const out: string[] = [];
  const walk = (n: TreeNode): void => {
    const names = Object.keys(n)
      .filter((k) => k !== '__file')
      .sort(
        (a, b) =>
          ((n[b] as TreeNode | undefined)?.__file ? 0 : 1) -
            ((n[a] as TreeNode | undefined)?.__file ? 0 : 1) || a.localeCompare(b),
      );
    for (const name of names) {
      const c = n[name] as TreeNode;
      if (c.__file) out.push(c.__file.path);
      else walk(c);
    }
  };
  walk(root);
  return out;
}

/**
 * Nested file tree, like the website's tree(): header line, files before
 * dirs, ascii branches with │ continuation, sizes right-aligned.
 * PORT: keyboard selection covers tree files only (meta/preview links are
 * click-only); the web walks every data-nav link.
 */
export function FileTree(props: {
  files: TreeFile[];
  name: string;
  cur: string | null;
  sel: number;
  selBase: number;
  fileHref: (path: string) => string;
  fmtSize: (n: number) => string;
}) {
  const root: TreeNode = {};
  for (const f of props.files) {
    let n = root;
    for (const part of f.path.split('/')) n = (n[part] ??= {}) as TreeNode;
    n.__file = f;
  }
  let nextRow = props.selBase;
  const render = (n: TreeNode, prefix: string): JSX.Element[] => {
    const out: JSX.Element[] = [];
    const names = Object.keys(n)
      .filter((k) => k !== '__file')
      .sort(
        (a, b) =>
          ((n[b] as TreeNode | undefined)?.__file ? 0 : 1) -
            ((n[a] as TreeNode | undefined)?.__file ? 0 : 1) || a.localeCompare(b),
      );
    names.forEach((name) => {
      const c = n[name] as TreeNode;
      const last = name === names[names.length - 1];
      const branch = `${prefix}${last ? '└─ ' : '├─ '}`;
      if (c.__file) {
        const f = c.__file;
        const i = nextRow++;
        out.push(
          <a
            class={`tl${f.path === props.cur ? ' cur' : ''}`}
            href={props.fileHref(f.path)}
            data-row={i}
            data-nav=""
            data-sel={props.sel === i ? '' : undefined}
          >
            <span class="br">{branch}</span>
            <span class="tn">{name}</span>
            <span class="sz">{props.fmtSize(f.size)}</span>
          </a>,
        );
      } else {
        out.push(
          <div class="tl dimtxt">
            <span class="br">{branch}</span>
            <span class="tn">{`${name}/`}</span>
          </div>,
        );
        out.push(...render(c, prefix + (last ? '   ' : '│  ')));
      }
    });
    return out;
  };
  return (
    <div class="tree">
      <div class="tl dimtxt">{`${props.name}/`}</div>
      {render(root, '')}
    </div>
  );
}

// ------------------------------------------------------------------ markdown

type MdLink =
  | { kind: 'entry'; id: string; file: string | null }
  | { kind: 'external'; url: string }
  | { kind: 'none' };

const SAFE_URL = /^(https?:|mailto:|#)/i;

// Entry id Set cached per catalog array for O(path-depth) longest-prefix matching in mdLink.
const idSets = new WeakMap<JsonEntry[], Set<string>>();
function idSetOf(entries: JsonEntry[]): Set<string> {
  let set = idSets.get(entries);
  if (!set) {
    set = new Set(entries.map((e) => e.id));
    idSets.set(entries, set);
  }
  return set;
}

/**
 * Resolve a markdown link target, like the website's linkFor(): relative
 * paths resolve against the doc dir and route in-app when they land inside
 * a known entry; safe URLs pass through. PORT improvements: bare entry ids
 * (even ../-prefixed, with a file tail) match before relative resolution,
 * where the web would link a missing file under the current entry; and
 * blocked schemes render as plain text instead of a live href.
 */
export function mdLink(entries: JsonEntry[], entryId: string, file: string, u: string): MdLink {
  if (SAFE_URL.test(u)) return { kind: 'external', url: u };
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return { kind: 'none' };
  const target = u.split('#')[0] ?? '';
  const ids = idSetOf(entries);
  const matchEntry = (path: string): MdLink | null => {
    if (!path) return null;
    if (ids.has(path)) return { kind: 'entry', id: path, file: null };
    // Walk slash prefixes right-to-left so the longest matching entry id wins in O(depth).
    for (let idx = path.lastIndexOf('/'); idx > 0; idx = path.lastIndexOf('/', idx - 1)) {
      const prefix = path.slice(0, idx);
      if (ids.has(prefix)) return { kind: 'entry', id: prefix, file: path.slice(idx + 1) || null };
    }
    return null;
  };
  return (
    matchEntry(target) ??
    matchEntry(target.replace(/^(?:\.\.\/)+/, '').replace(/^\.\//, '')) ??
    (() => {
      const baseDir = `${entryId}/${file}`.split('/').slice(0, -1).join('/');
      const out: string[] = [];
      for (const seg of `${baseDir}/${target}`.split('/')) {
        if (seg === '..') out.pop();
        else if (seg && seg !== '.') out.push(seg);
      }
      return matchEntry(out.join('/')) ?? { kind: 'none' };
    })()
  );
}

const INLINE =
  /(`+)([^`]+?)\1|\*\*([^*]+?)\*\*|__([^_]+?)__|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])/g;

/**
 * Small markdown renderer, ported block for block from the website's
 * markdown(). PORT: JSX output; `![alt](src)` renders as a link exactly
 * like the web (its inline grammar has no image rule).
 */
export function Markdown(props: {
  text: string;
  entryId: string;
  file: string;
  entries: JsonEntry[];
  entryHref: (id: string) => string;
  fileHref: (id: string, file: string) => string;
}) {
  const blocks = createMemo((): JSX.Element[] => {
    const text = props.text;
    const entryId = props.entryId;
    const file = props.file;
    // Track only whether entries have loaded; ignore catalog array reference churn on background refreshes.
    const hasEntries = props.entries.length > 0;
    void hasEntries;
    const entries = untrack(() => props.entries);
    const entryHref = untrack(() => props.entryHref);
    const fileHref = untrack(() => props.fileHref);

    const inline = (s: string): JSX.Element => {
      const out: JSX.Element[] = [];
      let last = 0;
      // PORT: fresh regex per call (the shared global one keeps lastIndex).
      const re = new RegExp(INLINE.source, INLINE.flags);
      for (const m of s.matchAll(re)) {
        const idx = m.index ?? 0;
        if (idx > last) out.push(s.slice(last, idx));
        if (m[2] != null) out.push(<code>{m[2]}</code>);
        else if (m[3] != null || m[4] != null) out.push(<strong>{inline(m[3] ?? m[4] ?? '')}</strong>);
        else if (m[5] != null) {
          const l = mdLink(entries, entryId, file, m[6] ?? '');
          if (l.kind === 'external') {
            out.push(
              <a href={l.url} target={l.url.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">
                {inline(m[5])}
              </a>,
            );
          } else if (l.kind === 'entry') {
            out.push(
              <a href={l.file ? fileHref(l.id, l.file) : entryHref(l.id)}>{inline(m[5])}</a>,
            );
          } else {
            out.push(m[5]);
          }
        } else out.push(<em>{inline(m[7] ?? m[8] ?? '')}</em>);
        last = idx + m[0].length;
      }
      if (last === 0) return s;
      if (last < s.length) out.push(s.slice(last));
      return <>{out}</>;
    };

    const src = text.replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n?/, '');
    const lines = src.split('\n');
    const out: JSX.Element[] = [];
    const isBlank = (l: string) => !l.trim();
    const listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
    const special = (l: string) =>
      /^(#{1,6})\s/.test(l) ||
      /^```|^~~~/.test(l) ||
      /^>/.test(l) ||
      /^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l) ||
      listRe.test(l) ||
      /^\|/.test(l);

    const list = (start: number): [JSX.Element, number] => {
      let i = start;
      const head = lines[i]?.match(listRe);
      const base = head?.[1].length ?? 0;
      const ordered = /\d/.test(head?.[2] ?? '');
      const items: JSX.Element[] = [];
      while (i < lines.length) {
        const m = lines[i]?.match(listRe);
        if (!m || (m[1] ?? '').length < base) break;
        if ((m[1] ?? '').length > base) {
          const [sub, next] = list(i);
          const lastItem = items[items.length - 1];
          // PORT: nested lists attach under the previous item via a sub-list
          // element rather than DOM appends.
          items[items.length - 1] = (
            <li>
              {lastItem} {sub}
            </li>
          );
          i = next;
          continue;
        }
        const chunks: JSX.Element[] = [inline(m[3] ?? '')];
        i++;
        while (
          i < lines.length &&
          !isBlank(lines[i] ?? '') &&
          !listRe.test(lines[i] ?? '') &&
          /^\s{2,}\S/.test(lines[i] ?? '')
        ) {
          chunks.push(' ', inline((lines[i] ?? '').trim()));
          i++;
        }
        items.push(<li>{chunks}</li>);
        if (
          i < lines.length &&
          isBlank(lines[i] ?? '') &&
          listRe.test(lines[i + 1] ?? '') &&
          ((lines[i + 1] ?? '').match(listRe)?.[1].length ?? 0) >= base
        ) {
          i++;
        }
      }
      return [ordered ? <ol>{items}</ol> : <ul>{items}</ul>, i];
    };

    let i = 0;
    while (i < lines.length) {
      const l = lines[i] ?? '';
      if (isBlank(l)) {
        i++;
        continue;
      }
      let m: RegExpMatchArray | null;
      if ((m = l.match(/^(```|~~~)/))) {
        const buf: string[] = [];
        i++;
        while (i < lines.length && !(lines[i] ?? '').startsWith(m[1] ?? '')) buf.push(lines[i++] ?? '');
        i++;
        out.push(
          <pre>
            <code>{buf.join('\n')}</code>
          </pre>,
        );
      } else if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*$/))) {
        const level = Math.min(m[1]?.length ?? 1, 4);
        const kids = inline(m[2] ?? '');
        // The page owns h1 (the entry title) and h2 (its sections), so doc headings sit two levels
        // down; data-lv keeps the look of the heading the author wrote.
        const H = (['h3', 'h4', 'h5', 'h6'] as const)[level - 1] ?? 'h6';
        out.push(<Dynamic component={H} data-lv={level}>{kids}</Dynamic>);
        i++;
      } else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) {
        out.push(<hr />);
        i++;
      } else if (l.startsWith('>')) {
        const buf: string[] = [];
        while (i < lines.length && (lines[i] ?? '').startsWith('>')) buf.push((lines[i++] ?? '').replace(/^>\s?/, ''));
        out.push(<blockquote>{inline(buf.join(' '))}</blockquote>);
      } else if (/^\|/.test(l) && /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
        const cells = (r: string) =>
          r
            .trim()
            .replace(/^\||\|$/g, '')
            .split(/(?<!\\)\|/)
            .map((c) => c.trim().replace(/\\\|/g, '|'));
        const headCells = cells(l);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && /^\|/.test(lines[i] ?? '')) rows.push(cells(lines[i++] ?? ''));
        out.push(
          <table>
            <thead>
              <tr>
                {headCells.map((c) => (
                  <th>{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr>
                  {r.map((c) => (
                    <td>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>,
        );
      } else if (listRe.test(l)) {
        const [el, next] = list(i);
        out.push(el);
        i = next;
      } else {
        const buf: string[] = [];
        while (i < lines.length && !isBlank(lines[i] ?? '') && (buf.length === 0 || !special(lines[i] ?? ''))) {
          buf.push((lines[i++] ?? '').trim());
        }
        out.push(<p>{inline(buf.join(' '))}</p>);
      }
    }
    return out;
  });

  return <div class="doc">{blocks()}</div>;
}
