// The Stack repo catalog as clearly divided kind sections, and the Changes
// file list grouped by entry (docs/adr/0001-calm-shell.md). Pure.
import { entryDirForFile, entryDirOf } from './repoChanges';

type EntryLike = { id: string; kind: string; name?: string; summary?: string; tags?: string[]; status?: string; doc?: string };

/** Section order: the kinds people curate most, then everything else under Other. */
export const REPO_SECTIONS: readonly { key: string; label: string; kinds: readonly string[] | null }[] = [
  { key: 'skill', label: 'Skills', kinds: ['skill'] },
  { key: 'component', label: 'Components', kinds: ['component'] },
  { key: 'style', label: 'Styles', kinds: ['style'] },
  { key: 'template', label: 'Templates', kinds: ['template'] },
  { key: 'worker', label: 'Workers', kinds: ['worker'] },
  { key: 'library', label: 'Libraries', kinds: ['library'] },
  { key: 'other', label: 'Other', kinds: null },
];

const NAMED = new Set(REPO_SECTIONS.flatMap((s) => s.kinds ?? []));

/** The section key an entry's kind falls under. */
export const sectionOfKind = (kind: string): string => (NAMED.has(kind) ? kind : 'other');

/** Filter by id, name, summary or tag (case-insensitive substring), an optional section and an optional status. */
export function filterRepoEntries<E extends EntryLike>(entries: readonly E[], query: string, section = 'all', status = 'any', statusOf: (e: E) => string = (e) => e.status ?? 'active'): E[] {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => {
    if (section !== 'all' && sectionOfKind(e.kind) !== section) return false;
    if (status !== 'any' && statusOf(e) !== status) return false;
    if (!q) return true;
    return (
      e.id.toLowerCase().includes(q) ||
      (e.name ?? '').toLowerCase().includes(q) ||
      (e.summary ?? '').toLowerCase().includes(q) ||
      (e.tags ?? []).some((t) => t.toLowerCase().includes(q))
    );
  });
}

export type RepoSection<E> = { key: string; label: string; entries: E[] };

/** Entries split into the fixed section order, sorted by name inside each; empty sections dropped. */
export function repoSections<E extends EntryLike>(entries: readonly E[]): RepoSection<E>[] {
  const by = new Map<string, E[]>();
  for (const e of entries) {
    const k = sectionOfKind(e.kind);
    const list = by.get(k);
    if (list) list.push(e);
    else by.set(k, [e]);
  }
  const name = (e: E) => (e.name ?? e.id).toLowerCase();
  return REPO_SECTIONS.filter((s) => by.has(s.key)).map((s) => ({
    key: s.key,
    label: s.label,
    entries: [...(by.get(s.key) ?? [])].sort((a, b) => name(a).localeCompare(name(b))),
  }));
}

/** Tags as quiet text: at most `max`, then "+N". */
export function tagLine(tags: readonly string[], max = 2): string {
  if (!tags.length) return '';
  const head = tags.slice(0, max).join(' · ');
  return tags.length > max ? `${head} +${tags.length - max}` : head;
}

export type FileGroup = { key: string; label: string; files: string[] };

/** Changed files grouped by the entry folder that holds them; files outside any entry go under Other (last). */
export function groupChangedFiles(files: readonly string[], entries: readonly { id: string; doc?: string }[]): FileGroup[] {
  const dirs = entries.map((e) => entryDirOf(e));
  const by = new Map<string, string[]>();
  for (const f of files) {
    const k = entryDirForFile(f, dirs) ?? '';
    const list = by.get(k);
    if (list) list.push(f);
    else by.set(k, [f]);
  }
  const keys = [...by.keys()].filter((k) => k).sort();
  const out: FileGroup[] = keys.map((k) => ({ key: k, label: k, files: by.get(k) ?? [] }));
  if (by.has('')) out.push({ key: '', label: 'Other', files: by.get('') ?? [] });
  return out;
}
