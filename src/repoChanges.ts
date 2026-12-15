// Pure helpers for the Stack repo Changes view and catalog detail (no DOM,
// no bridge): which catalog entries a working-tree change touches, a PR
// title and branch suggested from those changes, and a parser that turns
// `git diff` output into rows for the diff viewer. Tested in repoChanges.test.ts.

/** What the user did to an entry this session; drives the suggested PR title. */
export type RepoAction = 'add' | 'update' | 'remove';

type EntryLike = { id: string; name?: string; doc?: string };

/** The entry's folder in the stack checkout (`skills/file-pr`), from its doc path when known. */
export function entryDirOf(e: EntryLike): string {
  const doc = e.doc ?? '';
  if (doc.startsWith(`${e.id}/`)) return e.id;
  const slash = doc.lastIndexOf('/');
  return slash > 0 ? doc.slice(0, slash) : e.id;
}

/** Ids of the entries whose folder holds at least one changed file. */
export function changedEntryIds(entries: readonly EntryLike[], changedFiles: readonly string[]): Set<string> {
  const out = new Set<string>();
  if (!changedFiles.length) return out;
  for (const e of entries) {
    const dir = `${entryDirOf(e)}/`;
    if (changedFiles.some((f) => f.startsWith(dir))) out.add(e.id);
  }
  return out;
}

/**
 * The entry folder a changed file belongs to: the longest known folder that
 * holds it, else `<kind>/<name>` from its first two segments. Top-level files
 * (`catalog.json`) belong to no entry.
 */
export function entryDirForFile(file: string, knownDirs: readonly string[]): string | null {
  let best: string | null = null;
  for (const d of knownDirs) {
    if (file.startsWith(`${d}/`) && (!best || d.length > best.length)) best = d;
  }
  if (best) return best;
  const parts = file.split('/').filter(Boolean);
  return parts.length >= 3 ? parts.slice(0, 2).join('/') : null;
}

const leafOf = (dir: string): string => dir.split('/').filter(Boolean).pop() ?? dir;

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * A conventional-commit PR title for the working tree: one entry names it
 * (`feat(stack): add pdf`), up to three that share a verb are listed, more
 * collapse to a count.
 */
export function suggestPrTitle(
  changedFiles: readonly string[],
  entries: readonly EntryLike[],
  actions: Readonly<Record<string, RepoAction>> = {},
): string {
  if (!changedFiles.length) return '';
  const byDir = new Map(entries.map((e) => [entryDirOf(e), e] as const));
  const known = [...new Set([...byDir.keys(), ...Object.keys(actions)])];
  const dirs: string[] = [];
  for (const f of changedFiles) {
    const d = entryDirForFile(f, known);
    if (d && !dirs.includes(d)) dirs.push(d);
  }
  if (!dirs.length) return 'chore(stack): update catalog';
  const items = dirs.map((d) => ({ name: byDir.get(d)?.name || leafOf(d), verb: actions[d] ?? 'update' }));
  const verbs = new Set(items.map((i) => i.verb));
  const verb: RepoAction = verbs.size === 1 ? items[0].verb : 'update';
  const type = verb === 'add' ? 'feat' : 'chore';
  if (items.length <= 3 && verbs.size === 1) return `${type}(stack): ${verb} ${joinNames(items.map((i) => i.name))}`;
  return `chore(stack): update ${items.length} entries`;
}

/** Lowercase dash slug, at most `max` characters; 'update' when nothing is left. */
export function slugify(text: string, max = 40): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return s || 'update';
}

/** `stack/<login>/<topic>`, the topic taken from the PR title without its `type(scope):` prefix. */
export function suggestBranch(login: string | null | undefined, title: string): string {
  const topic = slugify(title.replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, ''));
  return `stack/${slugify(login || 'me', 32)}/${topic}`;
}

/** Safe subset of `git check-ref-format`; the CLI and the Rust bridge apply the same rule. */
export function isValidBranch(name: string): boolean {
  const b = name.trim();
  return (
    b.length > 0 &&
    b.length <= 200 &&
    /^[A-Za-z0-9._/-]+$/.test(b) &&
    !/^[-/.]/.test(b) &&
    !/[/.]$/.test(b) &&
    !b.endsWith('.lock') &&
    !b.includes('..') &&
    !b.includes('//') &&
    !b.includes('/.') &&
    b !== 'HEAD'
  );
}

export type DiffRow = {
  kind: 'hunk' | 'add' | 'del' | 'ctx' | 'note';
  text: string;
  oldNo: number | null;
  newNo: number | null;
};

export type ParsedDiff = {
  rows: DiffRow[];
  added: number;
  removed: number;
  /** `new` / `deleted` from the file header, else null. */
  status: 'new' | 'deleted' | null;
  binary: boolean;
};

const HUNK_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

/** Parse `git diff` output (one or more files) into display rows with line numbers on both sides. */
export function parseUnifiedDiff(text: string): ParsedDiff {
  const out: ParsedDiff = { rows: [], added: 0, removed: 0, status: null, binary: false };
  let oldNo = 0;
  let newNo = 0;
  let inHunk = false;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('diff --git ')) {
      inHunk = false;
      continue;
    }
    const h = HUNK_RE.exec(line);
    if (h) {
      inHunk = true;
      oldNo = Number(h[1]);
      newNo = Number(h[2]);
      out.rows.push({ kind: 'hunk', text: line, oldNo: null, newNo: null });
      continue;
    }
    if (!inHunk) {
      if (line.startsWith('new file mode')) out.status = 'new';
      else if (line.startsWith('deleted file mode')) out.status = 'deleted';
      else if (line.startsWith('Binary files')) {
        out.binary = true;
        out.rows.push({ kind: 'note', text: 'Binary file changed', oldNo: null, newNo: null });
      }
      continue;
    }
    if (line.startsWith('+')) {
      out.rows.push({ kind: 'add', text: line.slice(1), oldNo: null, newNo: newNo++ });
      out.added++;
    } else if (line.startsWith('-')) {
      out.rows.push({ kind: 'del', text: line.slice(1), oldNo: oldNo++, newNo: null });
      out.removed++;
    } else if (line.startsWith(' ')) {
      out.rows.push({ kind: 'ctx', text: line.slice(1), oldNo: oldNo++, newNo: newNo++ });
    } else if (line.startsWith('\\')) {
      out.rows.push({ kind: 'note', text: line.slice(2), oldNo: null, newNo: null });
    }
  }
  return out;
}
