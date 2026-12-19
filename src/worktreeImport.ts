// Import into every worktree: after an import lands in the open worktree, the
// same entries go into each other checked-out worktree of the repository
// (plain git worktrees and T3 Code ones alike). Branches with no worktree are
// out of scope: importing there would mean checking them out. Sequential, so
// git and node never thrash across many worktrees. Pure logic; vitest pins it.
import { errText, type StackOut, type WorktreeInfo } from './bridge';
import { fromStackOut, importArgs, type ImportJson } from './json';
import { worktreeLabel } from './t3';

/** Where an import goes: the open worktree only, or every checked-out one. */
export type ImportScope = 'current' | 'all';

export type ImportTarget = { id: string; dest: string };

export type WorktreeImportRow = {
  path: string;
  label: string;
  status: 'imported' | 'already' | 'failed';
  detail: string;
};

export type WorktreeImportSummary = {
  imported: number;
  already: number;
  failed: number;
  rows: WorktreeImportRow[];
};

const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');

/** Worktrees other than the open one (matched by `isCurrent`, then by path). */
export function otherWorktrees(worktrees: readonly WorktreeInfo[], project: string): WorktreeInfo[] {
  const here = norm(project);
  return worktrees.filter((w) => !w.isCurrent && norm(w.path) !== here);
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Label for the "every worktree" choice: `All 3 worktrees`. */
export const allWorktreesLabel = (others: number): string => `All ${others + 1} worktrees`;

/**
 * Run `stack import` for every target in each worktree. One row per
 * worktree: `imported` when at least one entry landed, `already` when every
 * entry was there, `failed` when any import refused (the first reason shown).
 */
export async function importAcrossWorktrees(
  worktrees: readonly WorktreeInfo[],
  targets: readonly ImportTarget[],
  run: (projectDir: string, args: string[]) => Promise<StackOut>,
): Promise<WorktreeImportSummary> {
  const rows: WorktreeImportRow[] = [];
  for (const wt of worktrees) {
    const label = worktreeLabel(wt);
    let landed = 0;
    let had = 0;
    const errors: string[] = [];
    for (const t of targets) {
      try {
        const r = fromStackOut<ImportJson>(await run(wt.path, importArgs(t.id, t.dest)));
        if (r.imported.length) landed += 1;
        else had += 1;
      } catch (err) {
        errors.push(`${t.id}: ${errText(err)}`);
      }
    }
    if (errors.length) {
      const more = errors.length > 1 ? ` (+${errors.length - 1} more)` : '';
      rows.push({ path: wt.path, label, status: 'failed', detail: `${errors[0]}${more}` });
    } else if (landed) {
      rows.push({ path: wt.path, label, status: 'imported', detail: plural(landed, 'entry', 'entries') });
    } else {
      rows.push({ path: wt.path, label, status: 'already', detail: 'already imported' });
    }
  }
  return {
    imported: rows.filter((r) => r.status === 'imported').length,
    already: rows.filter((r) => r.status === 'already').length,
    failed: rows.filter((r) => r.status === 'failed').length,
    rows,
  };
}

/** One toast for the other worktrees: tone, a count, and one clause per worktree. */
export function worktreeImportToast(s: WorktreeImportSummary): {
  tone: 'success' | 'warning';
  title: string;
  description: string;
} {
  const title = `Imported into ${s.imported} of ${plural(s.rows.length, 'other worktree')}`;
  const description = s.rows
    .map((r) => `${r.label}: ${r.status === 'failed' ? `failed, ${r.detail}` : r.detail}`)
    .join(' · ');
  return { tone: s.failed ? 'warning' : 'success', title, description };
}
