// The Project imports list, grouped by what each row needs from you (see
// docs/adr/0001-calm-shell.md). Pure: no DOM, no bridge. A row whose facts
// overlap lands once, in its most urgent group, and its state text names
// every fact ("2 missing · 1 upstream").
import { editedOf, kindOf, missingOf, pluralOf, type StatusRow } from './parse';

export type ImportGroupKey = 'updates' | 'missing' | 'edited' | 'gone' | 'uptodate';

export const IMPORT_GROUPS: readonly { key: ImportGroupKey; label: string; tone: 'warning' | 'error' | 'success' | 'muted' }[] = [
  { key: 'updates', label: 'Updates waiting', tone: 'warning' },
  { key: 'missing', label: 'Missing files', tone: 'error' },
  { key: 'edited', label: 'Edited here', tone: 'warning' },
  { key: 'gone', label: 'No longer in the stack', tone: 'error' },
  { key: 'uptodate', label: 'Up to date', tone: 'muted' },
];

/** The one group a row belongs to: updates > missing > edited > gone > up to date. */
export function importGroupOf(r: StatusRow): ImportGroupKey {
  if (r.gone) return 'gone';
  if ((r.upstreamCount ?? 0) > 0) return 'updates';
  if (missingOf(r).length) return 'missing';
  if (editedOf(r).length) return 'edited';
  return 'uptodate';
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Every fact about a row, short, most urgent first ("2 missing · 1 upstream · edited"). */
export function importStateText(r: StatusRow): string {
  if (r.gone) return 'Removed from the stack';
  const bits: string[] = [];
  const miss = missingOf(r).length;
  const up = r.upstreamCount ?? 0;
  const ed = editedOf(r).length;
  if (miss) bits.push(`${miss} missing`);
  if (up) bits.push(`${plural(up, 'file')} upstream`);
  if (ed) bits.push(up ? 'edited here' : `${plural(ed, 'file')} edited`);
  return bits.length ? bits.join(' · ') : 'Up to date';
}

export type ImportGroup = { key: ImportGroupKey; label: string; tone: 'warning' | 'error' | 'success' | 'muted'; rows: StatusRow[] };

/** Rows filtered by an id substring, then grouped in reading order; empty groups are dropped. */
export function groupImports(rows: readonly StatusRow[], filter = ''): ImportGroup[] {
  const q = filter.trim().toLowerCase();
  const shown = q ? rows.filter((r) => r.id.toLowerCase().includes(q) || r.path.toLowerCase().includes(q)) : rows;
  const by = new Map<ImportGroupKey, StatusRow[]>();
  for (const r of shown) {
    const k = importGroupOf(r);
    const list = by.get(k);
    if (list) list.push(r);
    else by.set(k, [r]);
  }
  return IMPORT_GROUPS.filter((g) => by.has(g.key)).map((g) => ({ ...g, rows: by.get(g.key) ?? [] }));
}

/** Total missing files across rows (the Restore N files group action). */
export const missingFileCount = (rows: readonly StatusRow[]): number => rows.reduce((n, r) => n + missingOf(r).length, 0);

/** The kind folders' reading order (matches Browse); unknown kinds follow, alphabetically. */
export const KIND_ORDER: readonly string[] = ['skill', 'component', 'style', 'template', 'worker', 'library', 'system', 'asset'];

/** `skill` → `Skills`. */
export const kindTitle = (kind: string): string => {
  const p = pluralOf(kind);
  return p.charAt(0).toUpperCase() + p.slice(1);
};

/** Kinds in folder order: the known ones first, then the rest alphabetically. */
export function orderKinds(kinds: Iterable<string>): string[] {
  const all = [...new Set(kinds)];
  const known = KIND_ORDER.filter((k) => all.includes(k));
  return [...known, ...all.filter((k) => !KIND_ORDER.includes(k)).sort()];
}

export type ImportFolder = { kind: string; label: string; rows: StatusRow[]; attention: number };

/** Imports as one folder per kind, in folder order; `attention` counts rows that are not up to date. */
export function importFolders(rows: readonly StatusRow[]): ImportFolder[] {
  const by = new Map<string, StatusRow[]>();
  for (const r of rows) {
    const k = kindOf(r.id);
    const list = by.get(k);
    if (list) list.push(r);
    else by.set(k, [r]);
  }
  return orderKinds(by.keys()).map((kind) => {
    const list = by.get(kind) ?? [];
    return { kind, label: kindTitle(kind), rows: list, attention: list.filter((r) => importGroupOf(r) !== 'uptodate').length };
  });
}

/** The one short tag a row shows (Update, Missing, Edited, Removed); null when it is up to date. */
export function importTag(r: StatusRow): { text: string; tone: 'warning' | 'error' } | null {
  const g = importGroupOf(r);
  if (g === 'updates') return { text: 'Update', tone: 'warning' };
  if (g === 'missing') return { text: 'Missing', tone: 'error' };
  if (g === 'edited') return { text: 'Edited', tone: 'warning' };
  if (g === 'gone') return { text: 'Removed', tone: 'error' };
  return null;
}

/** "12 imports · 3 need you", the quiet line of a kind folder card. */
export function folderLine(n: number, attention: number, one = 'import', many = `${one}s`): string {
  const head = `${n} ${n === 1 ? one : many}`;
  return attention ? `${head} · ${attention} ${attention === 1 ? 'needs' : 'need'} you` : head;
}
