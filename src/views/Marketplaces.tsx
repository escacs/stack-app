// Marketplaces (`#/marketplaces`): external Claude Skills marketplaces,
// Vercel skills.sh directories, and shadcn/ui registries, as one calm list
// grouped by source. One toolbar row (search, source, kind, refresh, Manage
// sources → Settings › Integrations). Row actions appear on hover or focus:
// Add to project (when a project is open) beside the row's ⋯, which holds Add
// to stack repo (when you can push to or open pull requests on the stack
// repo), Copy command and Docs.
import { For, Show, Suspense, createEffect, createMemo, createSignal, lazy, onCleanup, untrack } from 'solid-js';
import { errText, marketplaceInstall, type MarketplaceSource } from '../bridge';
import { activeRemote, authInfo, config, refreshLock, refreshReport } from '../store';
import { remoteProjectName } from '../remotes';
import {
  clearMarketplaceCache,
  effectiveMarketplaces,
  fetchMarketplaceSourcePage,
  filterMarketplaceItems,
  formatInstallCount,
  groupBySource,
  isSkillsShUrl,
  marketplaceInstallCommand,
  marketplaceInstallSource,
  marketplacePageMeta,
  searchSkillsShSource,
  type MarketplaceItem,
  type MarketplaceItemKind,
  type MarketplacePage,
} from '../marketplace';
import { canManageRepo } from '../repoAccess';
import { Button, OverflowMenu, Picker, type OverflowItem } from '../ui';
import { EmptyState, ListRow, NoticeStrip, Pane, PaneHeader, SearchField, SectionHeader, Skeleton, StateWord } from '../layout';
import { Icon, kindIcon } from '../icons';
import { href } from '../router';
import { REFRESH_VIEW, useAction } from '../actions';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { readCollapsed, toggleKey, writeCollapsed } from '../remember';

const CurateDialog = lazy(() => import('./CurateDialog').then((m) => ({ default: m.CurateDialog })));

const isSkillsShSource = (s: MarketplaceSource): boolean => s.kind === 'skills.sh' || isSkillsShUrl(s.url);

export default function Marketplaces(props: { scenario: string }) {
  const [items, setItems] = createSignal<MarketplaceItem[]>([]);
  const [pagesBySource, setPagesBySource] = createSignal<Record<string, MarketplacePage>>({});
  const [pagingSource, setPagingSource] = createSignal<string | null>(null);
  const [remoteItems, setRemoteItems] = createSignal<MarketplaceItem[]>([]);
  const [searchingRemote, setSearchingRemote] = createSignal(false);
  const [refreshTick, setRefreshTick] = createSignal(0);
  const [loading, setLoading] = createSignal(false);
  const [errors, setErrors] = createSignal<{ name: string; error: string }[]>([]);
  const [query, setQuery] = createSignal('');
  const [kind, setKind] = createSignal<'all' | MarketplaceItemKind>('all');
  const [source, setSource] = createSignal('all');
  const [installingId, setInstallingId] = createSignal<string | null>(null);
  const [curating, setCurating] = createSignal<MarketplaceItem | null>(null);
  const [collapsed, setCollapsed] = createSignal(readCollapsed('marketplaces'));

  const configured = createMemo(() => effectiveMarketplaces(config()?.marketplaces));
  const sources = createMemo(() => configured().filter((m) => m.enabled !== false));
  const hasProject = () => !!config()?.project;
  const canCurate = () => canManageRepo(authInfo());

  let gen = 0;
  async function loadAll(force = false): Promise<void> {
    const list = sources();
    const g = ++gen;
    if (force) {
      clearMarketplaceCache();
      setRefreshTick((t) => t + 1);
    }
    setLoading(true);
    setErrors([]);
    const collected: MarketplaceItem[] = [];
    const nextPages: Record<string, MarketplacePage> = {};
    const failed: { name: string; error: string }[] = [];
    const prevPages = untrack(pagesBySource);
    await Promise.all(
      list.map(async (src) => {
        try {
          const page = force ? 0 : (prevPages[src.name]?.page ?? 0);
          const res = await fetchMarketplaceSourcePage(src, { page, force });
          nextPages[src.name] = res;
          collected.push(...res.items);
        } catch (err) {
          failed.push({ name: src.name, error: errText(err) });
        }
      }),
    );
    if (g !== gen) return;
    setItems(collected);
    setPagesBySource(nextPages);
    setErrors(failed);
    setLoading(false);
  }

  async function goToSourcePage(src: MarketplaceSource, nextPage: number): Promise<void> {
    if (nextPage < 0 || pagingSource() === src.name) return;
    const g = gen;
    setPagingSource(src.name);
    try {
      const res = await fetchMarketplaceSourcePage(src, { page: nextPage });
      if (g !== gen) return;
      setPagesBySource((prev) => ({ ...prev, [src.name]: res }));
      setItems((prev) => [...prev.filter((it) => it.sourceName !== src.name), ...res.items]);
    } catch (err) {
      toastFailure(`Could not load page ${nextPage + 1} of ${src.name}`, err);
    } finally {
      if (pagingSource() === src.name) setPagingSource(null);
    }
  }

  createEffect(() => {
    sources();
    void untrack(() => loadAll(false));
  });

  // A source filter naming a source that was removed or turned off would hide everything.
  createEffect(() => {
    const cur = source();
    if (cur !== 'all' && !sources().some((s) => s.name === cur)) setSource('all');
  });

  // Live search against skills.sh when the user types >= 2 characters, so the
  // full directory (not just the top-200 leaderboard) is searchable in place.
  let searchGen = 0;
  createEffect(() => {
    refreshTick();
    const q = query().trim();
    const curSource = source();
    const curKind = kind();
    const targets = sources().filter((s) => isSkillsShSource(s) && (curSource === 'all' || curSource === s.name));
    if (q.length < 2 || curKind === 'component' || targets.length === 0) {
      ++searchGen;
      setRemoteItems([]);
      setSearchingRemote(false);
      return;
    }
    const g = ++searchGen;
    setSearchingRemote(true);
    const timer = setTimeout(() => {
      void Promise.all(targets.map((s) => searchSkillsShSource(s, q).catch(() => []))).then((lists) => {
        if (g !== searchGen) return;
        setRemoteItems(lists.flat());
        setSearchingRemote(false);
      });
    }, 250);
    onCleanup(() => clearTimeout(timer));
  });

  // The shell's Refresh shortcut reloads every source, like the toolbar button.
  useAction(REFRESH_VIEW, { run: () => loadAll(true) });

  const visible = createMemo(() => {
    const q = query().trim();
    const curSource = source();
    const curKind = kind();
    const local = filterMarketplaceItems(items(), q, curKind);
    const localScoped = curSource === 'all' ? local : local.filter((i) => i.sourceName === curSource);
    const remote = q.length >= 2 && curKind !== 'component'
      ? (curSource === 'all' ? remoteItems() : remoteItems().filter((i) => i.sourceName === curSource))
      : [];
    if (!remote.length) return localScoped;

    // Keep remote skills.sh results (which use server-side fuzzy ranking) ahead
    // of any local leaderboard fallback for the same source, deduplicated by id.
    const seen = new Set<string>();
    const merged: MarketplaceItem[] = [];
    for (const item of remote) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    for (const item of localScoped) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  });
  const groups = createMemo(() => groupBySource(visible(), sources().map((s) => s.name)));
  const count = (k: MarketplaceItemKind) => items().filter((i) => i.kind === k).length;

  const toggle = (name: string) => {
    const next = toggleKey(collapsed(), name);
    setCollapsed(next);
    writeCollapsed('marketplaces', next);
  };

  async function copyCommand(item: MarketplaceItem): Promise<void> {
    const cmd = marketplaceInstallCommand(item);
    try {
      await navigator.clipboard.writeText(cmd);
      pushToast({ tone: 'success', title: 'Copied install command', description: cmd, ttl: 3000 });
    } catch {
      pushToast({ tone: 'info', title: 'Install command', description: cmd, ttl: 5000 });
    }
  }

  async function addToProject(item: MarketplaceItem): Promise<void> {
    const c = config();
    if (!c?.project || installingId()) return;
    setInstallingId(item.id);
    try {
      const out = await marketplaceInstall({ source: marketplaceInstallSource(item), projectDir: c.project });
      if (out.code !== 0) throw new Error(out.stderr.trim() || out.stdout.trim() || `marketplace install exited with code ${out.code}`);
      pushToast({ tone: 'success', title: `Added ${item.title} to the project`, description: `From ${item.sourceName}` });
      await refreshLock();
      await refreshReport();
    } catch (err) {
      toastFailure(`Could not add ${item.title} to the project`, err);
    } finally {
      setInstallingId(null);
    }
  }

  const rowMenu = (item: MarketplaceItem) => (): OverflowItem[] => {
    const out: OverflowItem[] = [];
    if (canCurate()) {
      out.push({ key: 'curate', label: 'Add to stack repo…', title: 'Curate this item into the stack repo as a new catalog entry', onPick: () => setCurating(item) });
    }
    out.push({ key: 'copy', label: 'Copy install command', title: marketplaceInstallCommand(item), onPick: () => void copyCommand(item) });
    // Only open web links: a registry could hand us any scheme.
    const home = item.homepage;
    if (home && /^https?:\/\//i.test(home)) out.push({ key: 'docs', label: 'Open docs', title: home, onPick: () => window.open(home, '_blank', 'noopener,noreferrer') });
    return out;
  };

  const meta = () => {
    if (!sources().length) return 'No sources';
    const n = items().length;
    return `${n} ${n === 1 ? 'item' : 'items'} · ${sources().length} ${sources().length === 1 ? 'source' : 'sources'}`;
  };

  return (
    <div class="workspace">
      <Pane
        class="pane--list"
        label="Marketplaces"
        header={
          <PaneHeader
            title="Marketplaces"
            meta={meta()}
            controls={
              <>
                <SearchField value={query()} onInput={setQuery} placeholder="Search marketplaces" />
                <Picker
                  label="Source"
                  variant="ghost"
                  placement="down"
                  value={source()}
                  onChange={setSource}
                  options={[{ value: 'all', label: 'All sources' }, ...sources().map((s) => ({ value: s.name, label: s.name, hint: String(items().filter((i) => i.sourceName === s.name).length) }))]}
                />
                <Picker
                  label="Kind"
                  variant="ghost"
                  placement="down"
                  value={kind()}
                  onChange={(v) => setKind(v as 'all' | MarketplaceItemKind)}
                  options={[
                    { value: 'all', label: 'All kinds', hint: String(items().length) },
                    { value: 'skill', label: 'Skills', hint: String(count('skill')) },
                    { value: 'component', label: 'Components', hint: String(count('component')) },
                  ]}
                />
                <Button size="sm" variant="ghost" disabled={loading()} title="Reload every source" onClick={() => void loadAll(true)}>
                  <Icon name="refresh" size={13} />
                  <span class="visually-hidden">Refresh</span>
                </Button>
                <a class="sa-button sa-button--ghost sa-button--sm" href={href(props.scenario, 'settings', 'integrations')} title="Manage marketplace sources in Settings">
                  Sources
                </a>
              </>
            }
          />
        }
        notice={
          <Show when={errors().length}>
            <NoticeStrip tone="warning" actions={<Button size="sm" variant="ghost" onClick={() => void loadAll(true)}>Retry</Button>}>
              {errors().length === 1 ? `${errors()[0].name} could not be reached` : `${errors().length} sources could not be reached`}
              <span class="dimtxt" title={errors().map((e) => `${e.name}: ${e.error}`).join('\n')}> · {errors().map((e) => e.name).join(', ')}</span>
            </NoticeStrip>
          </Show>
        }
      >
        <Show when={sources().length} fallback={
          <EmptyState
            icon="globe"
            title="No marketplaces enabled"
            body="Add skills.sh, a Claude Skills marketplace, or a shadcn/ui registry to browse its items here."
            actions={
              <a class="sa-button sa-button--obsidian sa-button--md" href={href(props.scenario, 'settings', 'integrations')}>
                Manage sources in Settings
              </a>
            }
          />
        }>
          <Show when={!(loading() && !items().length)} fallback={<Skeleton rows={6} label="Loading marketplaces" />}>
            <Show
              when={visible().length}
              fallback={
                <Show
                  when={!searchingRemote()}
                  fallback={<Skeleton rows={4} label="Searching marketplaces" />}
                >
                  <EmptyState
                    title={query().trim() ? `Nothing matches “${query().trim()}”` : 'No items found'}
                    body={query().trim() ? 'Try another word, or clear the source and kind filters.' : 'The enabled sources returned no skills or components.'}
                  />
                </Show>
              }
            >
              <For each={groups()}>
                {(g) => {
                  const srcObj = () => sources().find((s) => s.name === g.name);
                  const pageInfo = () => pagesBySource()[g.name];
                  const showPager = () => {
                    const p = pageInfo();
                    return !query().trim() && Boolean(p && (p.hasMore || p.page > 0));
                  };
                  const pMeta = () => {
                    const p = pageInfo();
                    return p ? marketplacePageMeta(p) : null;
                  };
                  const headerCount = () => {
                    const p = pageInfo();
                    if (showPager() && p?.total) return p.total.toLocaleString();
                    return g.items.length;
                  };
                  const headerNote = () => {
                    if (!showPager()) return undefined;
                    if (pagingSource() === g.name) return 'Loading page…';
                    const m = pMeta();
                    if (!m) return undefined;
                    return m.totalPages ? `Page ${m.pageNumber} of ${m.totalPages}` : `Page ${m.pageNumber}`;
                  };
                  const headerAction = () => {
                    const s = srcObj();
                    const p = pageInfo();
                    const m = pMeta();
                    if (!showPager() || !s || !p || !m) return undefined;
                    const busy = pagingSource() === g.name;
                    return (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy || !m.hasPrev}
                          title={`Previous page of ${g.name}`}
                          onClick={() => void goToSourcePage(s, p.page - 1)}
                        >
                          Prev
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy || !m.hasNext}
                          title={`Next page of ${g.name}`}
                          onClick={() => void goToSourcePage(s, p.page + 1)}
                        >
                          Next
                        </Button>
                      </>
                    );
                  };
                  return (
                    <div class="group">
                      <SectionHeader
                        label={g.name}
                        count={headerCount()}
                        note={headerNote()}
                        action={headerAction()}
                        collapsed={collapsed().has(g.name)}
                        onToggle={() => toggle(g.name)}
                      />
                      <Show when={!collapsed().has(g.name)}>
                        <div class="list" role="list" aria-label={g.name}>
                          <For each={g.items}>
                            {(item) => (
                              <ListRow
                                icon={kindIcon(item.kind)}
                                name={item.title}
                                meta={item.description || item.publisher || undefined}
                                title={item.description || item.publisher || item.title}
                                state={
                                  item.version
                                    ? <span class="dimtxt">v{item.version}</span>
                                    : item.installs
                                      ? <span class="dimtxt">{formatInstallCount(item.installs)} installs</span>
                                      : undefined
                                }
                                action={installingId() === item.id ? <StateWord tone="info">Adding…</StateWord> : undefined}
                                menu={
                                  <span class="lrow__btns">
                                    <Show when={hasProject()}>
                                      <Button
                                        size="sm"
                                        disabled={installingId() !== null}
                                        title={`Import ${item.title} into ${activeRemote() ? remoteProjectName(activeRemote()!) : (config()?.project ?? 'the open project')}`}
                                        onClick={() => void addToProject(item)}
                                      >
                                        Add to project
                                      </Button>
                                    </Show>
                                    <OverflowMenu label={`More for ${item.title}`} items={rowMenu(item)} />
                                  </span>
                                }
                              />
                            )}
                          </For>
                        </div>
                      </Show>
                    </div>
                  );
                }}
              </For>
              <Show when={!hasProject() && !canCurate()}>
                <p class="pane__foot dimtxt">Open a project to add items to it. Adding to the stack repo needs push or pull-request access.</p>
              </Show>
            </Show>
          </Show>
        </Show>
      </Pane>
      <Show when={curating()}>{(item) => <Suspense><CurateDialog scenario={props.scenario} item={item()} onClose={() => setCurating(null)} /></Suspense>}</Show>
    </div>
  );
}
