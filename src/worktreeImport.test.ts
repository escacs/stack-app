// Unit tests for importing across every worktree (src/worktreeImport.ts).
import { describe, expect, it } from 'vitest';
import type { StackOut, WorktreeInfo } from './bridge';
import { allWorktreesLabel, importAcrossWorktrees, otherWorktrees, worktreeImportToast } from './worktreeImport';

const wt = (o: Partial<WorktreeInfo>): WorktreeInfo => ({
  path: '/repo',
  branch: null,
  detached: false,
  isMain: false,
  isT3: false,
  hasLock: false,
  isCurrent: false,
  ...o,
});

const ok = (imported: string[], already: string[] = []): StackOut => ({
  stdout: JSON.stringify({ command: 'import', commit: 'abc', imported: imported.map((id) => ({ id, path: id })), already, gitignore: 'unchanged' }),
  stderr: '',
  code: 0,
  truncated: false,
});
const fail = (msg: string): StackOut => ({ stdout: '', stderr: msg, code: 1, truncated: false });

describe('otherWorktrees', () => {
  it('drops the open worktree by flag and by path', () => {
    const list = [
      wt({ path: '/repo', branch: 'main', isMain: true, isCurrent: true }),
      wt({ path: '/repo-feat/', branch: 'feat' }),
      wt({ path: '/home/me/.t3/worktrees/repo/spike', branch: 't3/spike', isT3: true }),
    ];
    expect(otherWorktrees(list, '/repo').map((w) => w.branch)).toEqual(['feat', 't3/spike']);
    expect(otherWorktrees(list.map((w) => ({ ...w, isCurrent: false })), '/repo-feat').map((w) => w.branch)).toEqual(['main', 't3/spike']);
  });

  it('is empty for a single worktree', () => {
    expect(otherWorktrees([wt({ path: '/repo', isCurrent: true })], '/repo')).toEqual([]);
  });
});

describe('importAcrossWorktrees', () => {
  it('imports every target into each worktree, in order, with the same destination', async () => {
    const calls: [string, string[]][] = [];
    const s = await importAcrossWorktrees(
      [wt({ path: '/a', branch: 'a' }), wt({ path: '/b', branch: 'b' })],
      [{ id: 'skills/x', dest: '' }, { id: 'components/card', dest: 'src/ui/card' }],
      async (dir, args) => {
        calls.push([dir, args]);
        return ok([args[0]]);
      },
    );
    expect(calls).toEqual([
      ['/a', ['skills/x', '--json']],
      ['/a', ['components/card', '--to', 'src/ui/card', '--json']],
      ['/b', ['skills/x', '--json']],
      ['/b', ['components/card', '--to', 'src/ui/card', '--json']],
    ]);
    expect(s).toMatchObject({ imported: 2, already: 0, failed: 0 });
    expect(s.rows[0]).toMatchObject({ label: 'a', status: 'imported', detail: '2 entries' });
  });

  it('reports already-imported and failed worktrees and keeps going', async () => {
    const s = await importAcrossWorktrees(
      [wt({ path: '/a', branch: 'a' }), wt({ path: '/b', branch: 'b' }), wt({ path: '/c', branch: 'c' })],
      [{ id: 'skills/x', dest: '' }],
      async (dir) => (dir === '/a' ? ok([], ['skills/x']) : dir === '/b' ? fail('collision at .agents/skills/x') : ok(['skills/x'])),
    );
    expect(s).toMatchObject({ imported: 1, already: 1, failed: 1 });
    expect(s.rows.map((r) => r.status)).toEqual(['already', 'failed', 'imported']);
    expect(s.rows[1].detail).toContain('skills/x: ');
    expect(s.rows[1].detail).toContain('collision');
  });
});

describe('worktreeImportToast', () => {
  it('gives one clause per worktree', () => {
    expect(worktreeImportToast({ imported: 2, already: 0, failed: 0, rows: [
      { path: '/a', label: 'a', status: 'imported', detail: '1 entry' },
      { path: '/b', label: 'b', status: 'imported', detail: '1 entry' },
    ] })).toEqual({ tone: 'success', title: 'Imported into 2 of 2 other worktrees', description: 'a: 1 entry · b: 1 entry' });
    const t = worktreeImportToast({ imported: 0, already: 1, failed: 1, rows: [
      { path: '/a', label: 'a', status: 'already', detail: 'already imported' },
      { path: '/b', label: 'b', status: 'failed', detail: 'skills/x: boom' },
    ] });
    expect(t.tone).toBe('warning');
    expect(t.title).toBe('Imported into 0 of 2 other worktrees');
    expect(t.description).toBe('a: already imported · b: failed, skills/x: boom');
  });

  it('labels the all-worktrees choice with the full count', () => {
    expect(allWorktreesLabel(2)).toBe('All 3 worktrees');
  });
});
