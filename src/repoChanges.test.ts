import { describe, expect, it } from 'vitest';
import {
  changedEntryIds,
  entryDirForFile,
  entryDirOf,
  isValidBranch,
  parseUnifiedDiff,
  suggestBranch,
  suggestPrTitle,
} from './repoChanges';

const entries = [
  { id: 'skills/file-pr', name: 'file-pr', doc: 'skills/file-pr/SKILL.md' },
  { id: 'skills/ponytail', name: 'ponytail', doc: 'skills/ponytail/SKILL.md' },
  { id: 'components/react/button', name: 'button', doc: 'components/react/button/README.md' },
];

describe('entry folders', () => {
  it('uses the id when the doc lives under it, else the doc folder', () => {
    expect(entryDirOf(entries[0])).toBe('skills/file-pr');
    expect(entryDirOf({ id: 'skill/starter', doc: 'skills/starter/SKILL.md' })).toBe('skills/starter');
    expect(entryDirOf({ id: 'x' })).toBe('x');
  });

  it('marks entries whose folder holds a changed file', () => {
    const ids = changedEntryIds(entries, ['catalog.json', 'components/react/button/stack.json']);
    expect([...ids]).toEqual(['components/react/button']);
    expect(changedEntryIds(entries, []).size).toBe(0);
  });

  it('maps files to the longest known folder, else kind/name', () => {
    expect(entryDirForFile('components/react/button/src/x.tsx', ['components/react/button'])).toBe('components/react/button');
    expect(entryDirForFile('skills/pdf/SKILL.md', [])).toBe('skills/pdf');
    expect(entryDirForFile('catalog.json', [])).toBeNull();
  });
});

describe('suggestPrTitle', () => {
  it('names one entry with its verb', () => {
    expect(suggestPrTitle(['catalog.json', 'skills/file-pr/stack.json'], entries)).toBe('chore(stack): update file-pr');
    expect(suggestPrTitle(['skills/pdf/SKILL.md', 'skills/pdf/stack.json'], entries, { 'skills/pdf': 'add' })).toBe('feat(stack): add pdf');
  });

  it('lists up to three entries that share a verb, else counts', () => {
    expect(suggestPrTitle(['skills/file-pr/stack.json', 'skills/ponytail/stack.json'], entries)).toBe(
      'chore(stack): update file-pr and ponytail',
    );
    expect(
      suggestPrTitle(['skills/file-pr/stack.json', 'skills/ponytail/stack.json'], entries, { 'skills/ponytail': 'remove' }),
    ).toBe('chore(stack): update 2 entries');
  });

  it('falls back to the catalog, and is empty with no changes', () => {
    expect(suggestPrTitle(['catalog.json'], entries)).toBe('chore(stack): update catalog');
    expect(suggestPrTitle([], entries)).toBe('');
  });
});

describe('branches', () => {
  it('suggests stack/<login>/<topic> from the title', () => {
    expect(suggestBranch('Vikas', 'feat(stack): add pdf')).toBe('stack/vikas/add-pdf');
    expect(suggestBranch(null, '')).toBe('stack/me/update');
  });

  it('validates like git check-ref-format (safe subset)', () => {
    expect(isValidBranch('stack/vikas/add-pdf')).toBe(true);
    for (const bad of ['', '-x', 'a..b', 'a b', 'a/', 'x.lock', '/a', 'a//b', 'HEAD', 'a~1']) expect(isValidBranch(bad)).toBe(false);
  });
});

describe('parseUnifiedDiff', () => {
  it('numbers lines on both sides and counts changes', () => {
    const d = parseUnifiedDiff(
      [
        'diff --git a/x b/x',
        'index 1..2 100644',
        '--- a/x',
        '+++ b/x',
        '@@ -2,3 +2,3 @@ ctx',
        ' keep',
        '-old',
        '+new',
        ' tail',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
    expect(d.added).toBe(1);
    expect(d.removed).toBe(1);
    expect(d.status).toBeNull();
    expect(d.rows.map((r) => [r.kind, r.oldNo, r.newNo])).toEqual([
      ['hunk', null, null],
      ['ctx', 2, 2],
      ['del', 3, null],
      ['add', null, 3],
      ['ctx', 4, 4],
      ['note', null, null],
    ]);
  });

  it('reads new, deleted and binary headers', () => {
    expect(parseUnifiedDiff('diff --git a/n b/n\nnew file mode 100644\n--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+hi\n').status).toBe('new');
    expect(parseUnifiedDiff('diff --git a/n b/n\ndeleted file mode 100644\n').status).toBe('deleted');
    expect(parseUnifiedDiff('diff --git a/i b/i\nBinary files a/i and b/i differ\n').binary).toBe(true);
  });
});
