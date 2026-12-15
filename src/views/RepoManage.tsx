// Stack Repository Management (`#/repo`, `#/repo/catalog`, `#/repo/marketplaces`, `#/repo/access`):
// Workspace for curating catalog entries, pulling external marketplace items into the
// stack repo, and inspecting GitHub-native repository permissions & merge policy.
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import {
  errText,
  pullStack,
  repoCurateEntry,
  repoPublish,
  repoRemoveEntry,
  repoSyncStatus,
  repoUpdateEntry,
  type AuthReport,
  type RepoPrInfo,
  type RepoPublishResult,
  type RepoSyncStatus,
} from '../bridge';
import type { JsonEntry } from '../json';
import { authInfo, authLoading, config, refreshAuth, revalidateStack, stack } from '../store';
import { catalogEntries, ensureCatalog } from '../catalog';
import { clearCatalogs } from '../browseData';
import {
  clearMarketplaceCache,
  effectiveMarketplaces,
  fetchMarketplaceSource,
  filterMarketplaceItems,
  marketplaceInstallSource,
  type MarketplaceItem,
  type MarketplaceItemKind,
} from '../marketplace';
import { visibleTags } from '../tags';
import { ENTRY_STATUSES, normalizeEntryStatus } from '../entryStatus';
import { href } from '../router';
import { Alert, Button, CliErr, LinkButton } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { confirmDialog } from '../dialog';
import {
  canManageRepo,
  resolveWorkflow,
  roleLabel,
  workflowLabel,
  type RepoWorkflow,
} from './Home';

export type RepoTab = 'catalog' | 'marketplaces' | 'access';

export function resolveRepoTab(segs: string[]): RepoTab {
  const sub = segs[1] ?? '';
  if (sub === 'marketplaces') return 'marketplaces';
  if (sub === 'access') return 'access';
  return 'catalog';
}

function prStatusText(pr: RepoPrInfo): string {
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

function parsePublishResult(stdout: string): RepoPublishResult | null {
  try {
    const parsed = JSON.parse(stdout);
    return parsed && typeof parsed === 'object' ? (parsed as RepoPublishResult) : null;
  } catch {
    return null;
  }
}

export default function RepoManage(props: { scenario: string; segs: string[] }) {
  const tab = () => resolveRepoTab(props.segs);
  const auth = () => authInfo();
  const canContribute = () => canManageRepo(auth());
  const workflow = () => resolveWorkflow(auth());
  const usesPr = () => workflow() === 'pull-request' || workflow() === 'fork-pr';

  const [sync, setSync] = createSignal<RepoSyncStatus | null>(null);
  const [syncing, setSyncing] = createSignal(false);
  const [publishing, setPublishing] = createSignal(false);
  const [publishErr, setPublishErr] = createSignal<string | null>(null);
  const [publishTitle, setPublishTitle] = createSignal('');
  const [pulling, setPulling] = createSignal(false);
  const [pullErr, setPullErr] = createSignal<string | null>(null);

  async function refreshSync(): Promise<void> {
    if (!stack()?.valid) return;
    setSyncing(true);
    try {
      const st = await repoSyncStatus(stack()?.path ?? config()?.stackPath ?? undefined);
      if (st) setSync(st);
    } catch {
      // Quietly ignore if git/gh probe fails
    } finally {
      setSyncing(false);
    }
  }

  createEffect(() => {
    if (stack()?.valid) {
      void ensureCatalog(config());
      void refreshSync();
    }
  });

  onMount(() => {
    const onFocus = () => {
      if (document.visibilityState !== 'hidden') void refreshSync();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    onCleanup(() => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    });
  });

  async function runPull(): Promise<void> {
    if (pulling() || !stack()?.valid) return;
    setPulling(true);
    setPullErr(null);
    try {
      const msg = await pullStack(config()?.stackPath ?? undefined);
      clearCatalogs();
      await revalidateStack();
      await Promise.all([ensureCatalog(config()), refreshSync()]);
      pushToast({ tone: 'success', title: 'Pulled latest stack', description: msg || 'Catalog refreshed.' });
    } catch (err) {
      setPullErr(errText(err));
      toastFailure('Could not pull stack repository', err);
    } finally {
      setPulling(false);
    }
  }

  async function publishChanges(message?: string): Promise<RepoPublishResult | null> {
    if (!canContribute() || publishing()) return null;
    setPublishing(true);
    setPublishErr(null);
    const title = (message ?? publishTitle()).trim() || 'chore(stack): publish curated updates';
    try {
      const out = await repoPublish({
        stackDir: stack()?.path ?? config()?.stackPath ?? undefined,
        message: title,
        pr: usesPr(),
      });
      if (out.code !== 0) {
        throw new Error(out.stderr.trim() || out.stdout.trim() || `Publish failed (exit ${out.code})`);
      }
      const res = parsePublishResult(out.stdout);
      setPublishTitle('');
      clearCatalogs();
      await Promise.all([ensureCatalog(config()), refreshSync()]);
      if (res?.nothingToPublish) {
        pushToast({ tone: 'info', title: 'Already in sync', description: 'No local changes to publish.' });
      } else if (res?.mode === 'pr') {
        const label = res.updatedExistingPr && res.prNumber
          ? `Pushed to PR #${res.prNumber}`
          : res.prNumber
            ? `Opened PR #${res.prNumber}`
            : `Committed on ${res.branch}`;
        pushToast({
          tone: 'success',
          title: label,
          description: res.prUrl?.replace(/^https?:\/\//, '') || res.prCommand || res.branch,
        });
      } else {
        pushToast({
          tone: 'success',
          title: res?.pushed ? `Pushed to ${res.branch}` : `Committed on ${res?.branch ?? 'main'}`,
        });
      }
      return res;
    } catch (err) {
      setPublishErr(errText(err));
      toastFailure('Could not publish changes', err);
      return null;
    } finally {
      setPublishing(false);
    }
  }

  const primaryPublishLabel = () => {
    const curPr = sync()?.currentPr;
    if (curPr) return `Push to PR #${curPr.number}`;
    if (usesPr()) return 'Open PR';
    return `Push to ${sync()?.defaultBranch ?? 'main'}`;
  };

  return (
    <div class="repo-manage">
      <header class="repo-manage__header">
        <div class="repo-manage__head-main">
          <h1 class="repo-manage__title">Stack repository</h1>
          <div class="repo-manage__sub">
            <Show when={auth()?.repoSlug || config()?.stackRepo}>
              <span>{auth()?.repoSlug || config()?.stackRepo}</span>
              <span>·</span>
            </Show>
            <Show when={stack()?.path}>
              <span class="mono">{stack()?.path}</span>
            </Show>
          </div>
        </div>
      </header>

      <Show when={sync()}>
        {(st) => (
          <div class="repo-sync">
            <div class="repo-sync__bar">
              <div class="repo-sync__branch" title={st().branch}>
                <Icon name="branch" size={13} />
                <span class="mono repo-sync__branch-name">{st().branch}</span>
                <span class="repo-sync__state" data-state={st().dirtyCount > 0 ? 'dirty' : st().behind > 0 ? 'behind' : st().ahead > 0 ? 'ahead' : 'clean'}>
                  {st().dirtyCount > 0
                    ? `${st().dirtyCount} uncommitted ${st().dirtyCount === 1 ? 'change' : 'changes'}`
                    : st().behind > 0
                      ? `${st().behind} behind origin`
                      : st().ahead > 0
                        ? `${st().ahead} ahead of origin`
                        : 'In sync'}
                </span>
              </div>

              <div class="repo-sync__right">
                <Show when={st().currentPr}>
                  {(pr) => (
                    <a
                      class="repo-sync__pr-link"
                      href={pr().url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={[`PR #${pr().number}: ${pr().title}`, prStatusText(pr())].filter(Boolean).join('\n')}
                    >
                      <span class="repo-sync__pr-num">PR #{pr().number}</span>
                      <Show when={prStatusText(pr())}>
                        <span class="repo-sync__pr-status">{prStatusText(pr())}</span>
                      </Show>
                      <Icon name="arrowUpRight" size={12} />
                    </a>
                  )}
                </Show>
                <Show when={!st().currentPr && st().openPrs.length > 0}>
                  <a
                    class="repo-sync__pr-link"
                    href={st().openPrs[0].url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={st().openPrs[0].title}
                  >
                    <span class="repo-sync__pr-num">
                      {st().openPrs.length === 1
                        ? `PR #${st().openPrs[0].number}`
                        : `${st().openPrs.length} open PRs`}
                    </span>
                    <Icon name="arrowUpRight" size={12} />
                  </a>
                </Show>
                <Show when={st().currentPr || st().openPrs.length > 0}>
                  <span class="repo-sync__divider" aria-hidden="true" />
                </Show>
                <Button
                  size="sm"
                  variant="ghost"
                  class="repo-sync__pull"
                  disabled={pulling()}
                  title="Pull the latest catalog from origin"
                  onClick={() => void runPull()}
                >
                  <Icon name="download" size={13} /> {pulling() ? 'Pulling…' : st().behind > 0 ? `Pull ${st().behind}` : 'Pull'}
                </Button>
                <button
                  type="button"
                  class="repo-quiet-icon"
                  data-busy={syncing() ? '' : undefined}
                  title="Refresh branch and PR status"
                  aria-label="Refresh branch and PR status"
                  disabled={syncing()}
                  onClick={() => void refreshSync()}
                >
                  <Icon name="refresh" size={13} />
                </button>
              </div>
            </div>

            <Show when={st().dirtyCount > 0 && canContribute()}>
              <form
                class="repo-sync__publish"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  void publishChanges();
                }}
              >
                <input
                  type="text"
                  value={publishTitle()}
                  disabled={publishing()}
                  onInput={(ev) => setPublishTitle(ev.currentTarget.value)}
                  placeholder={st().currentPr ? `Commit message for PR #${st().currentPr?.number}…` : 'PR title or commit message…'}
                  aria-label="Pull request title or commit message"
                />
                <Button type="submit" variant="obsidian" size="sm" disabled={publishing()}>
                  {publishing() ? 'Publishing…' : primaryPublishLabel()}
                </Button>
              </form>
            </Show>
            <Show when={pullErr()}>{(m) => <CliErr text={m()} />}</Show>
            <Show when={publishErr()}>{(m) => <CliErr text={m()} />}</Show>
          </div>
        )}
      </Show>

      <Show when={auth() && (workflow() === 'read-only' || !canContribute())}>
        <Alert tone="info" icon="shield" role="status">
          <span class="sa-alert__title">Read-only access</span>
          <span class="sa-alert__description">
            You have {roleLabel(auth()?.role).toLowerCase()} access on this repository. You can inspect entries and permissions here, while editing or curating requires push or pull-request access on GitHub.
          </span>
        </Alert>
      </Show>

      <Switch>
        <Match when={tab() === 'catalog'}>
          <RepoCatalogTab
            canContribute={canContribute()}
            workflow={workflow()}
            sync={sync()}
            publishing={publishing()}
            pulling={pulling()}
            onPull={runPull}
            onSyncRefresh={refreshSync}
            onPublish={publishChanges}
            onSuggestTitle={(t) => {
              if (!publishTitle().trim()) setPublishTitle(t);
            }}
          />
        </Match>
        <Match when={tab() === 'marketplaces'}>
          <RepoMarketplacesTab
            scenario={props.scenario}
            canContribute={canContribute()}
            workflow={workflow()}
            sync={sync()}
            publishing={publishing()}
            onSyncRefresh={refreshSync}
            onPublish={publishChanges}
            onSuggestTitle={(t) => {
              if (!publishTitle().trim()) setPublishTitle(t);
            }}
          />
        </Match>
        <Match when={tab() === 'access'}>
          <RepoAccessTab />
        </Match>
      </Switch>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Catalog tab                                                             */
/* -------------------------------------------------------------------------- */

function RepoCatalogTab(props: {
  canContribute: boolean;
  workflow: RepoWorkflow;
  sync: RepoSyncStatus | null;
  publishing: boolean;
  pulling: boolean;
  onPull: () => Promise<void>;
  onSyncRefresh: () => Promise<void>;
  onPublish: (message?: string) => Promise<RepoPublishResult | null>;
  onSuggestTitle: (title: string) => void;
}) {
  const [query, setQuery] = createSignal('');
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [summaryDraft, setSummaryDraft] = createSignal('');
  const [tagsDraft, setTagsDraft] = createSignal('');
  const [statusDraft, setStatusDraft] = createSignal<string>('active');
  const [saving, setSaving] = createSignal(false);
  const [removing, setRemoving] = createSignal(false);
  const [opErr, setOpErr] = createSignal<string | null>(null);

  const usesPr = () => props.workflow === 'pull-request' || props.workflow === 'fork-pr';

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    const list = catalogEntries();
    if (!q) return list;
    return list.filter(
      (e) =>
        e.id.toLowerCase().includes(q) ||
        (e.name ?? '').toLowerCase().includes(q) ||
        (e.summary ?? '').toLowerCase().includes(q) ||
        (e.tags ?? []).some((t) => t.toLowerCase().includes(q)),
    );
  });

  const selectedEntry = createMemo<JsonEntry | null>(() => {
    const id = selectedId();
    if (!id) return null;
    return catalogEntries().find((e) => e.id === id) ?? null;
  });

  const isDirty = createMemo(() => {
    const e = selectedEntry();
    if (!e || !props.canContribute) return false;
    return (
      summaryDraft().trim() !== (e.summary ?? '').trim() ||
      tagsDraft().trim() !== visibleTags(e.tags, e).join(', ').trim() ||
      statusDraft() !== normalizeEntryStatus(e.status)
    );
  });

  async function confirmDiscardIfDirty(): Promise<boolean> {
    if (!isDirty()) return true;
    return confirmDialog({
      title: 'Discard unsaved changes?',
      description: 'Your edits to this catalog entry have not been saved yet.',
      confirmLabel: 'Discard',
      tone: 'destructive',
    });
  }

  async function selectEntry(e: JsonEntry): Promise<void> {
    if (selectedId() === e.id) return;
    if (!(await confirmDiscardIfDirty())) return;
    setSelectedId(e.id);
    setSummaryDraft(e.summary ?? '');
    setTagsDraft(visibleTags(e.tags, e).join(', '));
    setStatusDraft(normalizeEntryStatus(e.status));
    setOpErr(null);
  }

  async function closeDrawer(): Promise<void> {
    if (!selectedId() || saving() || removing()) return;
    if (!(await confirmDiscardIfDirty())) return;
    setSelectedId(null);
    setOpErr(null);
  }

  onMount(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && selectedId() && !saving() && !removing()) {
        ev.preventDefault();
        void closeDrawer();
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  async function saveEntry(publishNow: boolean): Promise<void> {
    const e = selectedEntry();
    if (!e || !props.canContribute || saving() || props.publishing) return;
    setSaving(true);
    setOpErr(null);
    const parsedTags = tagsDraft()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const commitMsg = `chore(stack): update ${e.name ?? e.id}`;
    try {
      const out = await repoUpdateEntry({
        stackDir: stack()?.path ?? config()?.stackPath ?? undefined,
        id: e.id,
        summary: summaryDraft().trim(),
        tags: parsedTags,
        // Only send a status the user changed: a legacy `stable` entry keeps its value on a summary/tag edit.
        status: statusDraft() !== normalizeEntryStatus(e.status) ? statusDraft() : null,
      });
      if (out.code !== 0) {
        throw new Error(out.stderr.trim() || out.stdout.trim() || `Update failed (exit ${out.code})`);
      }
      clearCatalogs();
      await Promise.all([ensureCatalog(config()), props.onSyncRefresh()]);
      if (publishNow) {
        const res = await props.onPublish(commitMsg);
        if (res) setSelectedId(null);
      } else {
        props.onSuggestTitle(commitMsg);
        pushToast({ tone: 'success', title: `Saved ${e.name ?? e.id} locally`, description: 'Ready to publish from the sync bar.', ttl: 2500 });
      }
    } catch (err) {
      setOpErr(errText(err));
      toastFailure(`Could not update ${e.name ?? e.id}`, err);
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(e: JsonEntry): Promise<void> {
    if (!props.canContribute || removing()) return;
    const ok = await confirmDialog({
      title: `Remove ${e.name ?? e.id}?`,
      description: `This removes ${e.id} from your stack repository.`,
      confirmLabel: 'Remove entry',
      tone: 'destructive',
    });
    if (!ok) return;
    setRemoving(true);
    setOpErr(null);
    try {
      const out = await repoRemoveEntry({
        stackDir: stack()?.path ?? config()?.stackPath ?? undefined,
        id: e.id,
      });
      if (out.code !== 0) {
        throw new Error(out.stderr.trim() || out.stdout.trim() || `Remove failed (exit ${out.code})`);
      }
      setSelectedId(null);
      clearCatalogs();
      props.onSuggestTitle(`chore(stack): remove ${e.name ?? e.id}`);
      await Promise.all([ensureCatalog(config()), props.onSyncRefresh()]);
      pushToast({ tone: 'info', title: `Removed ${e.name ?? e.id}`, description: 'Publish from the sync bar to push or open a PR.' });
    } catch (err) {
      setOpErr(errText(err));
      toastFailure(`Could not remove ${e.name ?? e.id}`, err);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div class="repo-catalog">
      <div class="repo-catalog__toolbar">
        <div class="repo-search">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={query()}
            onInput={(ev) => setQuery(ev.currentTarget.value)}
            placeholder="Filter catalog entries…"
            aria-label="Filter catalog entries"
          />
        </div>
        <span class="repo-catalog__count">{filtered().length} entries</span>
        {/* With a sync strip above, Pull lives there; this is the fallback when git status is unavailable. */}
        <Show when={!props.sync}>
          <Button size="sm" variant="ghost" disabled={props.pulling || !stack()?.valid} onClick={() => void props.onPull()}>
            <Icon name="refresh" size={13} /> {props.pulling ? 'Pulling…' : 'Pull latest'}
          </Button>
        </Show>
      </div>

      <Show when={opErr()}>{(m) => <CliErr text={m()} />}</Show>

      <div class="repo-catalog__list" role="listbox" aria-label="Stack catalog entries">
        <Show
          when={filtered().length > 0}
          fallback={<p class="dimtxt repo-catalog__empty">No catalog entries match.</p>}
        >
          <For each={filtered()}>
            {(e) => {
              const active = () => selectedId() === e.id;
              const tags = () => visibleTags(e.tags, e);
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={active()}
                  class="repo-entry-row"
                  data-selected={active() ? '' : undefined}
                  onClick={() => void selectEntry(e)}
                >
                  <div class="repo-entry-row__top">
                    <span class="repo-entry-row__name">{e.name ?? e.id}</span>
                    <span class="repo-entry-row__meta">{e.kind}</span>
                    <Show when={e.status && e.status !== 'active' && e.status !== 'stable'}>
                      <span class="repo-entry-row__status" data-status={e.status}>
                        · {e.status}
                      </span>
                    </Show>
                  </div>
                  <Show when={e.summary}>
                    <span class="repo-entry-row__summary">{e.summary}</span>
                  </Show>
                  <Show when={tags().length > 0}>
                    <div class="repo-entry-row__tags">
                      <For each={tags().slice(0, 4)}>{(t) => <span class="repo-tag-chip">{t}</span>}</For>
                    </div>
                  </Show>
                </button>
              );
            }}
          </For>
        </Show>
      </div>

      <Show when={selectedEntry()}>
        {(entry) => (
          <div class="repo-drawer-backdrop" onClick={() => void closeDrawer()}>
            <aside
              class="repo-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={`Edit ${entry().name ?? entry().id}`}
              onClick={(ev) => ev.stopPropagation()}
            >
              <form
                class="repo-editor-form"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  void saveEntry(true);
                }}
              >
                <div class="repo-editor-form__head">
                  <div class="repo-editor-form__heading">
                    <h2 class="repo-editor-form__title">{entry().name ?? entry().id}</h2>
                    <span class="repo-editor-form__sub mono">{entry().id} · {entry().kind}</span>
                  </div>
                  <button
                    type="button"
                    class="repo-drawer__close"
                    title="Close editor (Esc)"
                    aria-label="Close editor"
                    disabled={saving() || removing()}
                    ref={(el) => queueMicrotask(() => el.focus())}
                    onClick={() => void closeDrawer()}
                  >
                    <Icon name="x" size={15} />
                  </button>
                </div>

                <label class="repo-field">
                  <span class="repo-field__label">Summary</span>
                  <textarea
                    rows={3}
                    value={summaryDraft()}
                    disabled={!props.canContribute || saving()}
                    onInput={(ev) => setSummaryDraft(ev.currentTarget.value)}
                    placeholder="Concise one-line description"
                  />
                </label>

                <label class="repo-field">
                  <span class="repo-field__label">Tags (comma-separated)</span>
                  <input
                    type="text"
                    value={tagsDraft()}
                    disabled={!props.canContribute || saving()}
                    onInput={(ev) => setTagsDraft(ev.currentTarget.value)}
                    placeholder="e.g. git, review, react"
                  />
                </label>

                <label class="repo-field">
                  <span class="repo-field__label">Status</span>
                  <span class="repo-select">
                    <select
                      value={statusDraft()}
                      disabled={!props.canContribute || saving()}
                      onChange={(ev) => setStatusDraft(ev.currentTarget.value)}
                    >
                      <For each={ENTRY_STATUSES}>
                        {(st) => (
                          <option value={st} selected={st === statusDraft()}>
                            {st[0].toUpperCase() + st.slice(1)}
                          </option>
                        )}
                      </For>
                    </select>
                    <Icon name="chevronDown" size={14} />
                  </span>
                </label>

                <Show when={props.canContribute}>
                  <div class="repo-editor-form__actions">
                    <Button type="submit" variant="obsidian" size="sm" disabled={saving() || props.publishing}>
                      {saving() || props.publishing
                        ? 'Publishing…'
                        : props.sync?.currentPr
                          ? `Save & Push to PR #${props.sync.currentPr.number}`
                          : usesPr()
                            ? 'Save & Open PR'
                            : 'Save & Push'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={saving() || props.publishing}
                      onClick={() => void saveEntry(false)}
                    >
                      Save locally
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      class="repo-editor-form__remove"
                      disabled={removing() || saving() || props.publishing}
                      onClick={() => void handleRemove(entry())}
                    >
                      <Icon name="trash" size={13} /> {removing() ? 'Removing…' : 'Remove'}
                    </Button>
                  </div>
                </Show>
              </form>
            </aside>
          </div>
        )}
      </Show>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Add from Marketplaces tab                                               */
/* -------------------------------------------------------------------------- */

function RepoMarketplacesTab(props: {
  scenario: string;
  canContribute: boolean;
  workflow: RepoWorkflow;
  sync: RepoSyncStatus | null;
  publishing: boolean;
  onSyncRefresh: () => Promise<void>;
  onPublish: (message?: string) => Promise<RepoPublishResult | null>;
  onSuggestTitle: (title: string) => void;
}) {
  const usesPr = () => props.workflow === 'pull-request' || props.workflow === 'fork-pr';
  const [items, setItems] = createSignal<MarketplaceItem[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [errors, setErrors] = createSignal<{ name: string; error: string }[]>([]);
  const [query, setQuery] = createSignal('');
  const [kindFilter, setKindFilter] = createSignal<'all' | MarketplaceItemKind>('all');

  const [curatingItem, setCuratingItem] = createSignal<MarketplaceItem | null>(null);
  const [curateKind, setCurateKind] = createSignal<string>('skill');
  const [curateName, setCurateName] = createSignal('');
  const [curateSummary, setCurateSummary] = createSignal('');
  const [curateTags, setCurateTags] = createSignal('');
  const [curatingBusy, setCuratingBusy] = createSignal(false);
  const [curateErr, setCurateErr] = createSignal<string | null>(null);

  const sources = createMemo(() =>
    effectiveMarketplaces(config()?.marketplaces).filter((m) => m.enabled !== false),
  );

  let gen = 0;
  async function loadAll(force = false): Promise<void> {
    const list = sources();
    const curGen = ++gen;
    if (force) clearMarketplaceCache();
    setLoading(true);
    setErrors([]);
    const collected: MarketplaceItem[] = [];
    const failed: { name: string; error: string }[] = [];
    await Promise.all(
      list.map(async (src) => {
        try {
          const got = await fetchMarketplaceSource(src, { force });
          collected.push(...got);
        } catch (err) {
          failed.push({ name: src.name, error: errText(err) });
        }
      }),
    );
    if (curGen !== gen) return;
    setItems(collected);
    setErrors(failed);
    setLoading(false);
  }

  createEffect(() => {
    sources();
    void loadAll(false);
  });

  const visible = createMemo(() => filterMarketplaceItems(items(), query(), kindFilter()));

  function openCurateForm(item: MarketplaceItem): void {
    setCuratingItem(item);
    setCurateKind(item.kind === 'component' ? 'component' : 'skill');
    const slug = item.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    setCurateName(slug);
    setCurateSummary(item.description ?? '');
    setCurateTags((item.tags ?? []).join(', '));
    setCurateErr(null);
  }

  async function submitCurate(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    const item = curatingItem();
    if (!item || !props.canContribute || curatingBusy()) return;
    setCuratingBusy(true);
    setCurateErr(null);
    const parsedTags = curateTags()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      const out = await repoCurateEntry({
        stackDir: stack()?.path ?? config()?.stackPath ?? undefined,
        source: marketplaceInstallSource(item),
        kind: curateKind(),
        name: curateName().trim() || undefined,
        summary: curateSummary().trim() || undefined,
        tags: parsedTags.length ? parsedTags : undefined,
      });
      if (out.code !== 0) {
        throw new Error(out.stderr.trim() || out.stdout.trim() || `Curate exited with code ${out.code}`);
      }
      clearCatalogs();
      const label = curateName() || item.title;
      const commitMsg = `feat(stack): add ${label}`;
      await Promise.all([ensureCatalog(config()), props.onSyncRefresh()]);
      setCuratingItem(null);
      props.onSuggestTitle(commitMsg);
      await props.onPublish(commitMsg);
    } catch (err) {
      setCurateErr(errText(err));
      toastFailure(`Could not add ${item.title} to stack`, err);
    } finally {
      setCuratingBusy(false);
    }
  }

  return (
    <div class="repo-marketplaces">
      <div class="repo-catalog__toolbar">
        <div class="repo-search">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={query()}
            onInput={(ev) => setQuery(ev.currentTarget.value)}
            placeholder="Search marketplaces…"
            aria-label="Search marketplaces"
          />
        </div>
        <div class="sa-segmented-control sa-segmented-control--sub" role="group" aria-label="Filter by kind">
          <button
            type="button"
            class="sa-segmented-control__item"
            aria-pressed={kindFilter() === 'all'}
            data-checked={kindFilter() === 'all' ? '' : undefined}
            onClick={() => setKindFilter('all')}
          >
            All ({items().length})
          </button>
          <button
            type="button"
            class="sa-segmented-control__item"
            aria-pressed={kindFilter() === 'skill'}
            data-checked={kindFilter() === 'skill' ? '' : undefined}
            onClick={() => setKindFilter('skill')}
          >
            Skills ({items().filter((i) => i.kind === 'skill').length})
          </button>
          <button
            type="button"
            class="sa-segmented-control__item"
            aria-pressed={kindFilter() === 'component'}
            data-checked={kindFilter() === 'component' ? '' : undefined}
            onClick={() => setKindFilter('component')}
          >
            Components ({items().filter((i) => i.kind === 'component').length})
          </button>
        </div>
        <Button size="sm" variant="ghost" disabled={loading()} onClick={() => void loadAll(true)}>
          <Icon name="refresh" size={13} /> {loading() ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      <Show when={errors().length}>
        <Alert tone="warning" icon="alert" role="status">
          <span class="sa-alert__title">Some marketplaces could not be reached</span>
          <span class="sa-alert__description">
            {errors().map((e) => `${e.name}: ${e.error}`).join(' · ')}
          </span>
        </Alert>
      </Show>

      <Show when={curatingItem()}>
        {(item) => (
          <form class="repo-curate-sheet" onSubmit={(ev) => void submitCurate(ev)}>
            <div class="repo-curate-sheet__head">
              <div>
                <h2 class="repo-editor-form__title">Add “{item().title}” to stack</h2>
                <span class="mono dimtxt">{marketplaceInstallSource(item())}</span>
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={() => setCuratingItem(null)}>
                Cancel
              </Button>
            </div>
            <Show when={curateErr()}>{(m) => <CliErr text={m()} />}</Show>
            <div class="repo-curate-sheet__grid">
              <label class="repo-field">
                <span class="repo-field__label">Kind</span>
                <span class="repo-select">
                  <select value={curateKind()} onChange={(ev) => setCurateKind(ev.currentTarget.value)}>
                    <For each={['skill', 'component', 'style', 'template']}>
                      {(k) => (
                        <option value={k} selected={k === curateKind()}>
                          {k}
                        </option>
                      )}
                    </For>
                  </select>
                  <Icon name="chevronDown" size={14} />
                </span>
              </label>
              <label class="repo-field">
                <span class="repo-field__label">Slug name</span>
                <input
                  type="text"
                  value={curateName()}
                  onInput={(ev) => setCurateName(ev.currentTarget.value)}
                  placeholder="my-entry-slug"
                  required
                />
              </label>
            </div>
            <label class="repo-field">
              <span class="repo-field__label">Summary</span>
              <input
                type="text"
                value={curateSummary()}
                onInput={(ev) => setCurateSummary(ev.currentTarget.value)}
                placeholder="Short summary for the catalog"
              />
            </label>
            <label class="repo-field">
              <span class="repo-field__label">Tags (comma-separated)</span>
              <input
                type="text"
                value={curateTags()}
                onInput={(ev) => setCurateTags(ev.currentTarget.value)}
                placeholder="e.g. ui, tailwind, forms"
              />
            </label>
            <div class="repo-editor-form__actions">
              <Button type="submit" variant="obsidian" size="sm" disabled={curatingBusy() || !curateName().trim()}>
                {curatingBusy() ? 'Adding…' : usesPr() ? 'Open PR' : 'Push to stack'}
              </Button>
            </div>
          </form>
        )}
      </Show>

      <Show when={!sources().length}>
        <div class="home__empty">
          <p class="home__empty-title">No marketplaces enabled</p>
          <p class="dimtxt">Configure Claude Skills or shadcn/ui registries in Settings.</p>
          <LinkButton href={href(props.scenario, 'settings')}>Open Settings</LinkButton>
        </div>
      </Show>

      <Show when={sources().length && loading() && !items().length}>
        <div class="browse__skeleton" role="status" aria-label="Loading marketplaces">
          <For each={[0, 1, 2, 3]}>{() => <span class="skel skel--row" />}</For>
        </div>
      </Show>

      <Show when={visible().length > 0}>
        <div class="marketplace__list" role="list">
          <For each={visible()}>
            {(item) => (
              <div class="mktrow" role="listitem">
                <div class="mktrow__main">
                  <div class="mktrow__head">
                    <Icon name={item.kind === 'skill' ? 'terminal' : 'layers'} size={14} />
                    <span class="mktrow__title">{item.title}</span>
                    <span class="dimtxt">{item.kind} · {item.sourceName}</span>
                  </div>
                  <Show when={item.description}>
                    <p class="mktrow__desc">{item.description}</p>
                  </Show>
                </div>
                <div class="mktrow__actions">
                  <Show when={props.canContribute}>
                    <Button
                      size="sm"
                      variant="obsidian"
                      disabled={curatingBusy()}
                      onClick={() => openCurateForm(item)}
                    >
                      <Icon name="plus" size={13} /> {usesPr() ? 'Add via PR' : 'Add to stack'}
                    </Button>
                  </Show>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Access & Permissions tab (GitHub-native permissions & merge policy)     */
/* -------------------------------------------------------------------------- */

function branchProtectionSummary(auth: AuthReport | null): string {
  const branch = auth?.defaultBranch || 'main';
  if (auth?.defaultBranchProtected) {
    if (auth.requiresPullRequest) {
      const n = auth.requiredApprovals ?? 0;
      const approvalText = n > 0 ? `, ${n} ${n === 1 ? 'approval' : 'approvals'}` : '';
      return `${branch} · Protected (PR required${approvalText})`;
    }
    return `${branch} · Protected`;
  }
  return `${branch} · Direct push allowed`;
}

function resolveCapabilities(auth: AuthReport | null) {
  const isOwnerOrAdmin = auth?.role === 'admin' || auth?.role === 'local-owner';
  const isMaintainer = auth?.role === 'maintainer';
  const isContributor = auth?.role === 'contributor';
  const canPushDirect =
    auth?.canPushDirect ?? (isOwnerOrAdmin && !auth?.defaultBranchProtected && auth?.publishMode !== 'pr');
  const canOpenPr = auth?.canOpenPr ?? (isOwnerOrAdmin || isMaintainer || isContributor);
  const canMerge = auth?.canMerge ?? (isOwnerOrAdmin || isMaintainer);
  const canManageSettings = auth?.canManageSettings ?? isOwnerOrAdmin;
  return [
    { key: 'push', label: 'Push directly', allowed: Boolean(canPushDirect) },
    { key: 'pr', label: 'Open pull requests', allowed: Boolean(canOpenPr) },
    { key: 'merge', label: 'Merge pull requests', allowed: Boolean(canMerge) },
    { key: 'settings', label: 'Manage settings', allowed: Boolean(canManageSettings) },
  ] as const;
}

function RepoAccessTab() {
  const auth = () => authInfo();
  const workflow = () => resolveWorkflow(auth());
  const capabilities = createMemo(() => resolveCapabilities(auth()));

  return (
    <div class="repo-access">
      <section class="perm-panel">
        <div class="perm-panel__head">
          <h2
            class="perm-panel__title"
            title="Resolved directly from your GitHub repository role and branch protection rules."
          >
            GitHub permissions
          </h2>
          <Button size="sm" variant="ghost" disabled={authLoading()} onClick={() => void refreshAuth()}>
            <Icon name="refresh" size={13} /> {authLoading() ? 'Checking…' : 'Refresh'}
          </Button>
        </div>

        <div class="perm-rows">
          <div class="perm-row">
            <span class="perm-row__label">Account</span>
            <span class="perm-row__value">
              <Show when={auth()?.signedIn && auth()?.login} fallback={<span class="dimtxt">Not signed in</span>}>
                <span class="perm-row__strong" title={auth()?.name || undefined}>@{auth()?.login}</span>
              </Show>
            </span>
          </div>

          <div class="perm-row">
            <span class="perm-row__label">Role</span>
            <span class="perm-row__value">
              <span>{roleLabel(auth()?.role)}</span>
            </span>
          </div>

          <div class="perm-row">
            <span class="perm-row__label">Default branch</span>
            <span class="perm-row__value">
              <Icon name="branch" size={13} />
              <span class="mono">{branchProtectionSummary(auth())}</span>
            </span>
          </div>

          <div class="perm-row">
            <span class="perm-row__label">Workflow</span>
            <span class="perm-row__value">
              <span>{workflowLabel(workflow())}</span>
            </span>
          </div>
        </div>
      </section>

      <section class="perm-panel">
        <div class="perm-panel__head">
          <h2
            class="perm-panel__title"
            title={`Actions available to your account on ${auth()?.repoSlug || config()?.stackRepo || 'this repository'}.`}
          >
            Capabilities
          </h2>
        </div>

        <div class="perm-rows" role="list">
          <For each={capabilities()}>
            {(cap) => (
              <div class="perm-row" role="listitem">
                <span class="perm-row__label">{cap.label}</span>
                <span
                  class="perm-row__value perm-cap-state"
                  data-allowed={cap.allowed ? '' : undefined}
                  title={cap.allowed ? 'Allowed by GitHub repository permissions' : 'Restricted by GitHub repository permissions or branch protection'}
                >
                  <Icon name={cap.allowed ? 'check' : 'x'} size={13} />
                  <span>{cap.allowed ? 'Allowed' : 'Restricted'}</span>
                </span>
              </div>
            )}
          </For>
        </div>
      </section>
    </div>
  );
}
