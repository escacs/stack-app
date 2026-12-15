// One reactive source for the stack checkout's git + PR state, shared by the
// window toolbar (branch, Pull N, PR link), the sidebar (`Changes  N`) and the
// Stack repo views, so they never disagree. Also holds the PR composer draft
// and what the user did to which entry this session (for the suggested title).
import { createSignal } from 'solid-js';
import { pullStack, repoSyncStatus, type RepoPrInfo, type RepoSyncStatus } from './bridge';
import { reloadCatalog } from './catalog';
import { toastFailure } from './mutations';
import type { RepoAction } from './repoChanges';
import { config, revalidateStack, stack } from './store';
import { pushToast } from './toast';

const [sync, setSync] = createSignal<RepoSyncStatus | null>(null);
const [rev, setRev] = createSignal(0);
const [pulling, setPulling] = createSignal(false);

/** Latest git + PR status of the stack checkout, or null before the first probe. */
export const repoSync = sync;
/** Bumps after every refresh: views that read the working tree (diffs, files) refetch on it. */
export const repoSyncRev = rev;
export const repoPulling = pulling;

export const repoStackDir = (): string | undefined => stack()?.path ?? config()?.stackPath ?? undefined;

let inflight: Promise<RepoSyncStatus | null> | null = null;
let queued: Promise<RepoSyncStatus | null> | null = null;
let inflightStartedAt = 0;
let lastFinishedAt = 0;
let lastRaw: string | null = null;
let localEditPending = false;

/** Simultaneous focus + visibilitychange events arrive within a few ms; coalesce them into one probe. */
const COALESCE_MS = 500;

/**
 * Re-probe git + GitHub. Simultaneous calls within COALESCE_MS (e.g. window
 * focus + document visibilitychange on alt-tab) share the single in-flight
 * probe instead of running back-to-back subprocesses. A later call while an
 * older probe is still running queues one follow-up probe, and `repoSyncRev`
 * only bumps when the status payload changed or a local edit/force requested it.
 */
export function refreshRepoSync(opts?: { maxAge?: number; force?: boolean }): Promise<RepoSyncStatus | null> {
  if (!stack()?.valid) return Promise.resolve(null);
  const now = Date.now();
  const force = Boolean(opts?.force) || localEditPending;
  if (inflight) {
    if (!force && now - inflightStartedAt < COALESCE_MS) return inflight;
    queued ??= inflight.then(() => {
      queued = null;
      return refreshRepoSync({ force });
    });
    return queued;
  }
  if (!force && lastFinishedAt > 0) {
    const age = now - lastFinishedAt;
    if (age < COALESCE_MS) return Promise.resolve(sync());
    if (opts?.maxAge !== undefined && age < opts.maxAge) return Promise.resolve(sync());
  }
  const hadEdit = localEditPending;
  localEditPending = false;
  inflightStartedAt = now;
  inflight = repoSyncStatus(repoStackDir())
    .then(
      (st) => {
        lastFinishedAt = Date.now();
        if (st) {
          const raw = JSON.stringify(st);
          const changed = raw !== lastRaw;
          lastRaw = raw;
          if (changed) setSync(st);
          if (changed || force || hadEdit) setRev((n) => n + 1);
        } else if (force || hadEdit) {
          setRev((n) => n + 1);
        }
        return st ?? null;
      },
      // git/gh probe failures stay quiet: the chrome just keeps its last state.
      () => null,
    )
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Fast-forward the stack checkout, then reload the catalog and status. */
export async function pullRepo(): Promise<boolean> {
  if (pulling() || !stack()?.valid) return false;
  setPulling(true);
  try {
    const msg = await pullStack(config()?.stackPath ?? undefined);
    await revalidateStack();
    await Promise.all([reloadCatalog(config()), refreshRepoSync({ force: true })]);
    pushToast({ tone: 'success', title: 'Pulled latest stack', description: msg || 'Catalog refreshed.', ttl: 2500 });
    return true;
  } catch (err) {
    toastFailure('Could not pull stack repository', err);
    return false;
  } finally {
    setPulling(false);
  }
}

/** The open PR for the checked-out branch, if any. */
export const currentPr = (): RepoPrInfo | null => sync()?.currentPr ?? null;
export const changeCount = (): number => sync()?.dirtyCount ?? 0;

/** `Checks passing · Review required`: the PR's live state in words. */
export function prStatusText(pr: RepoPrInfo): string {
  const parts: string[] = [];
  if (pr.isDraft) parts.push('Draft');
  if (pr.checksState === 'passing') parts.push('Checks passing');
  else if (pr.checksState === 'failing') parts.push('Checks failing');
  else if (pr.checksState === 'pending') parts.push('Checks running');
  if (pr.reviewDecision === 'APPROVED') parts.push('Approved');
  else if (pr.reviewDecision === 'CHANGES_REQUESTED') parts.push('Changes requested');
  else if (pr.reviewDecision === 'REVIEW_REQUIRED') parts.push('Review required');
  return parts.join(' · ');
}

// ---- Session edits and the PR composer draft ---------------------------------

const [actions, setActions] = createSignal<Record<string, RepoAction>>({});
/** Entry folder → what the user did to it since the last publish. */
export const repoActions = actions;
/** Record an edit; an add stays an add when the new entry is edited again. */
export function noteRepoAction(dir: string, action: RepoAction): void {
  localEditPending = true;
  setActions((cur) => {
    const prev = cur[dir];
    const next: RepoAction = prev === 'add' && action === 'update' ? 'add' : prev === 'add' && action === 'remove' ? 'update' : action;
    return { ...cur, [dir]: next };
  });
}

export type ComposerDraft = { title: string; body: string; branch: string; draft: boolean; titleTouched: boolean; branchTouched: boolean };
const EMPTY_DRAFT: ComposerDraft = { title: '', body: '', branch: '', draft: false, titleTouched: false, branchTouched: false };
const [draft, setDraft] = createSignal<ComposerDraft>({ ...EMPTY_DRAFT });
/** The PR composer's fields; kept across navigation until a publish succeeds. */
export const composerDraft = draft;
export const patchComposer = (patch: Partial<ComposerDraft>): void => {
  setDraft((d) => ({ ...d, ...patch }));
};
/** After a publish: forget the draft and the session's edits. */
export function resetComposer(): void {
  localEditPending = true;
  setDraft({ ...EMPTY_DRAFT });
  setActions({});
}
