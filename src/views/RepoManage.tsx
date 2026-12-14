// Stack Repository Management (`#/repo`, `#/repo/catalog`, `#/repo/marketplaces`, `#/repo/access`):
// Admin workspace for curating catalog entries, pulling external marketplace items into the
// stack repo, and managing `stack-admins.json` access & publish mode.
import { For, Match, Show, Switch, createEffect, createMemo, createSignal } from 'solid-js';
import {
  errText,
  pullStack,
  repoCurateEntry,
  repoManageAdmins,
  repoRemoveEntry,
  repoUpdateEntry,
  type AuthReport,
} from '../bridge';
import type { JsonEntry } from '../json';
import { authInfo, authLoading, config, refreshAuth, revalidateStack, setAuthInfo, stack } from '../store';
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
import { href } from '../router';
import { Alert, Badge, Button, CliErr, LinkButton } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { confirmDialog } from '../dialog';
import { canManageRepo, roleLabel, roleTone } from './Home';

export type RepoTab = 'catalog' | 'marketplaces' | 'access';

export function resolveRepoTab(segs: string[]): RepoTab {
  const sub = segs[1] ?? '';
  if (sub === 'marketplaces') return 'marketplaces';
  if (sub === 'access') return 'access';
  return 'catalog';
}

const ENTRY_STATUSES = ['active', 'experimental', 'deprecated'] as const;

export default function RepoManage(props: { scenario: string; segs: string[] }) {
  const tab = () => resolveRepoTab(props.segs);
  const auth = () => authInfo();
  const isAdmin = () => canManageRepo(auth());

  createEffect(() => {
    if (stack()?.valid) void ensureCatalog(config());
  });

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
        <Show when={auth()}>
          {(a) => <Badge tone={roleTone(a().role)}>{roleLabel(a().role)}</Badge>}
        </Show>
      </header>

      <Show when={auth() && !isAdmin()}>
        <Alert tone="info" icon="shield" role="status">
          <span class="sa-alert__title">Read-only access</span>
          <span class="sa-alert__description">
            You are signed in as a {roleLabel(auth()?.role)}. Only repository admins or local owners can edit catalog entries, curate from marketplaces, or change access settings.
          </span>
        </Alert>
      </Show>

      <Switch>
        <Match when={tab() === 'catalog'}>
          <RepoCatalogTab isAdmin={isAdmin()} />
        </Match>
        <Match when={tab() === 'marketplaces'}>
          <RepoMarketplacesTab scenario={props.scenario} isAdmin={isAdmin()} />
        </Match>
        <Match when={tab() === 'access'}>
          <RepoAccessTab isAdmin={isAdmin()} />
        </Match>
      </Switch>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Catalog tab                                                             */
/* -------------------------------------------------------------------------- */

function RepoCatalogTab(props: { isAdmin: boolean }) {
  const [query, setQuery] = createSignal('');
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [summaryDraft, setSummaryDraft] = createSignal('');
  const [tagsDraft, setTagsDraft] = createSignal('');
  const [statusDraft, setStatusDraft] = createSignal<string>('active');
  const [saving, setSaving] = createSignal(false);
  const [removing, setRemoving] = createSignal(false);
  const [pulling, setPulling] = createSignal(false);
  const [opErr, setOpErr] = createSignal<string | null>(null);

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

  function selectEntry(e: JsonEntry): void {
    setSelectedId(e.id);
    setSummaryDraft(e.summary ?? '');
    setTagsDraft(visibleTags(e.tags, e).join(', '));
    setStatusDraft(e.status || 'active');
    setOpErr(null);
  }

  async function runPull(): Promise<void> {
    if (pulling()) return;
    setPulling(true);
    setOpErr(null);
    try {
      const msg = await pullStack(config()?.stackPath ?? undefined);
      clearCatalogs();
      await revalidateStack();
      await ensureCatalog(config());
      pushToast({ tone: 'success', title: 'Pulled latest stack', description: msg || 'Catalog refreshed.' });
    } catch (err) {
      setOpErr(errText(err));
      toastFailure('Could not pull stack repository', err);
    } finally {
      setPulling(false);
    }
  }

  async function saveEntry(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    const e = selectedEntry();
    if (!e || !props.isAdmin || saving()) return;
    setSaving(true);
    setOpErr(null);
    const parsedTags = tagsDraft()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      const out = await repoUpdateEntry({
        stackDir: stack()?.path ?? config()?.stackPath ?? undefined,
        id: e.id,
        summary: summaryDraft().trim(),
        tags: parsedTags,
        status: statusDraft(),
      });
      if (out.code !== 0) {
        throw new Error(out.stderr.trim() || out.stdout.trim() || `Update failed (exit ${out.code})`);
      }
      clearCatalogs();
      await ensureCatalog(config());
      pushToast({ tone: 'success', title: `Updated ${e.name ?? e.id}`, ttl: 2500 });
    } catch (err) {
      setOpErr(errText(err));
      toastFailure(`Could not update ${e.name ?? e.id}`, err);
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(e: JsonEntry): Promise<void> {
    if (!props.isAdmin || removing()) return;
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
      await ensureCatalog(config());
      pushToast({ tone: 'info', title: `Removed ${e.name ?? e.id}` });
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
        <Button size="sm" variant="ghost" disabled={pulling() || !stack()?.valid} onClick={() => void runPull()}>
          <Icon name="refresh" size={13} /> {pulling() ? 'Pulling…' : 'Pull latest'}
        </Button>
      </div>

      <Show when={opErr()}>{(m) => <CliErr text={m()} />}</Show>

      <div class="repo-catalog__split">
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
                    onClick={() => selectEntry(e)}
                  >
                    <div class="repo-entry-row__top">
                      <span class="repo-entry-row__name">{e.name ?? e.id}</span>
                      <Badge tone="neutral" size="xs">{e.kind}</Badge>
                      <Show when={e.status && e.status !== 'active' && e.status !== 'stable'}>
                        <Badge tone={e.status === 'deprecated' ? 'error' : 'warning'} size="xs">
                          {e.status}
                        </Badge>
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

        <div class="repo-catalog__editor">
          <Show
            when={selectedEntry()}
            fallback={
              <div class="repo-catalog__placeholder">
                <p class="dimtxt">Select a catalog entry to inspect or edit its metadata.</p>
              </div>
            }
          >
            {(entry) => (
              <form class="repo-editor-form" onSubmit={(ev) => void saveEntry(ev)}>
                <div class="repo-editor-form__head">
                  <div>
                    <h2 class="repo-editor-form__title">{entry().name ?? entry().id}</h2>
                    <span class="mono dimtxt">{entry().id}</span>
                  </div>
                  <Badge tone="neutral">{entry().kind}</Badge>
                </div>

                <label class="repo-field">
                  <span class="repo-field__label">Summary</span>
                  <textarea
                    rows={3}
                    value={summaryDraft()}
                    disabled={!props.isAdmin || saving()}
                    onInput={(ev) => setSummaryDraft(ev.currentTarget.value)}
                    placeholder="Concise one-line description"
                  />
                </label>

                <label class="repo-field">
                  <span class="repo-field__label">Tags (comma-separated)</span>
                  <input
                    type="text"
                    value={tagsDraft()}
                    disabled={!props.isAdmin || saving()}
                    onInput={(ev) => setTagsDraft(ev.currentTarget.value)}
                    placeholder="e.g. git, review, react"
                  />
                </label>

                <label class="repo-field">
                  <span class="repo-field__label">Status</span>
                  <select
                    value={statusDraft()}
                    disabled={!props.isAdmin || saving()}
                    onChange={(ev) => setStatusDraft(ev.currentTarget.value)}
                  >
                    <For each={ENTRY_STATUSES}>
                      {(st) => <option value={st}>{st}</option>}
                    </For>
                  </select>
                </label>

                <Show when={props.isAdmin}>
                  <div class="repo-editor-form__actions">
                    <Button type="submit" variant="obsidian" size="sm" disabled={saving()}>
                      {saving() ? 'Saving…' : 'Save changes'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={removing()}
                      onClick={() => void handleRemove(entry())}
                    >
                      <Icon name="trash" size={13} /> {removing() ? 'Removing…' : 'Remove entry'}
                    </Button>
                  </div>
                </Show>
              </form>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Add from Marketplaces tab                                               */
/* -------------------------------------------------------------------------- */

function RepoMarketplacesTab(props: { scenario: string; isAdmin: boolean }) {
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
    if (!item || !props.isAdmin || curatingBusy()) return;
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
      await ensureCatalog(config());
      setCuratingItem(null);
      pushToast({ tone: 'success', title: `Added ${curateName() || item.title} to stack` });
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
                <select value={curateKind()} onChange={(ev) => setCurateKind(ev.currentTarget.value)}>
                  <option value="skill">skill</option>
                  <option value="component">component</option>
                  <option value="style">style</option>
                  <option value="template">template</option>
                </select>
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
                {curatingBusy() ? 'Adding…' : 'Add to stack'}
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
                    <Badge tone={item.kind === 'skill' ? 'info' : 'neutral'} size="xs">{item.kind}</Badge>
                    <Badge tone="neutral" size="xs">{item.sourceName}</Badge>
                  </div>
                  <Show when={item.description}>
                    <p class="mktrow__desc">{item.description}</p>
                  </Show>
                </div>
                <div class="mktrow__actions">
                  <Show when={props.isAdmin}>
                    <Button
                      size="sm"
                      variant="obsidian"
                      disabled={curatingBusy()}
                      onClick={() => openCurateForm(item)}
                    >
                      <Icon name="plus" size={13} /> Add to stack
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
/* 3. Access & Admins tab                                                     */
/* -------------------------------------------------------------------------- */

function RepoAccessTab(props: { isAdmin: boolean }) {
  const [newAdmin, setNewAdmin] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [err, setErr] = createSignal<string | null>(null);

  const auth = () => authInfo();

  async function mutateAccess(opts: {
    action: 'add' | 'remove' | 'set-publish';
    target?: string;
    publishMode?: AuthReport['publishMode'];
  }): Promise<void> {
    if (!props.isAdmin || busy()) return;
    setBusy(true);
    setErr(null);
    try {
      const updated = await repoManageAdmins({
        stackDir: stack()?.path ?? config()?.stackPath ?? undefined,
        action: opts.action,
        target: opts.target,
        publishMode: opts.publishMode,
      });
      setAuthInfo(updated);
      if (opts.action === 'add') {
        setNewAdmin('');
        pushToast({ tone: 'success', title: `Added @${opts.target} as admin`, ttl: 2500 });
      } else if (opts.action === 'remove') {
        pushToast({ tone: 'info', title: `Removed @${opts.target} from admins`, ttl: 2500 });
      } else if (opts.action === 'set-publish') {
        pushToast({ tone: 'success', title: `Publish mode set to ${opts.publishMode}`, ttl: 2500 });
      }
    } catch (e) {
      setErr(errText(e));
      toastFailure('Could not update repository access', e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="repo-access">
      <section class="settings__section">
        <h2 class="settings__head">Your identity</h2>
        <div class="facts">
          <div class="fact">
            <div class="fact__label">Signed-in user</div>
            <div class="fact__value">
              {auth()?.signedIn && auth()?.login ? `@${auth()?.login}` : 'Not signed in'}
            </div>
          </div>
          <div class="fact">
            <div class="fact__label">Resolved role</div>
            <div class="fact__value">
              <Badge tone={roleTone(auth()?.role)}>{roleLabel(auth()?.role)}</Badge>
            </div>
          </div>
          <div class="fact">
            <div class="fact__label">Publish mode</div>
            <div class="fact__value">
              <Show
                when={props.isAdmin}
                fallback={<span>{auth()?.publishMode === 'push' ? 'Direct push' : 'Pull request (PR)'}</span>}
              >
                <div class="sa-segmented-control sa-segmented-control--sub" role="group" aria-label="Publish mode">
                  <button
                    type="button"
                    class="sa-segmented-control__item"
                    disabled={busy()}
                    aria-pressed={auth()?.publishMode === 'pr'}
                    data-checked={auth()?.publishMode === 'pr' ? '' : undefined}
                    onClick={() => void mutateAccess({ action: 'set-publish', publishMode: 'pr' })}
                  >
                    Pull request
                  </button>
                  <button
                    type="button"
                    class="sa-segmented-control__item"
                    disabled={busy()}
                    aria-pressed={auth()?.publishMode === 'push'}
                    data-checked={auth()?.publishMode === 'push' ? '' : undefined}
                    onClick={() => void mutateAccess({ action: 'set-publish', publishMode: 'push' })}
                  >
                    Direct push
                  </button>
                </div>
              </Show>
            </div>
          </div>
        </div>
        <div class="settings__actions">
          <Button size="sm" variant="ghost" disabled={authLoading()} onClick={() => void refreshAuth()}>
            <Icon name="refresh" size={13} /> {authLoading() ? 'Checking…' : 'Refresh auth'}
          </Button>
        </div>
      </section>

      <Show when={err()}>{(m) => <CliErr text={m()} />}</Show>

      <section class="settings__section">
        <h2 class="settings__head">Repository admins</h2>
        <p class="dimtxt">
          Stored in <code class="mono">stack-admins.json</code> in the stack repository.
        </p>

        <Show
          when={(auth()?.admins ?? []).length > 0}
          fallback={<p class="dimtxt">No admins listed yet. The local repository owner has admin access by default.</p>}
        >
          <ul class="settings__list">
            <For each={auth()?.admins ?? []}>
              {(handle) => (
                <li class="settings__item">
                  <Icon name="user" size={14} />
                  <span class="settings__item-name">{handle.startsWith('@') ? handle : `@${handle}`}</span>
                  <span class="settings__item-text" />
                  <Show when={props.isAdmin}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy()}
                      onClick={() => void mutateAccess({ action: 'remove', target: handle })}
                    >
                      Remove
                    </Button>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>

        <Show when={props.isAdmin}>
          <form
            class="settings__row-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              const handle = newAdmin().trim().replace(/^@/, '');
              if (handle) void mutateAccess({ action: 'add', target: handle });
            }}
          >
            <input
              type="text"
              class="settings__grow"
              value={newAdmin()}
              onInput={(ev) => setNewAdmin(ev.currentTarget.value)}
              placeholder="GitHub username (e.g. octocat)"
              aria-label="Add admin GitHub username"
              spellcheck={false}
            />
            <Button type="submit" size="sm" variant="obsidian" disabled={busy() || !newAdmin().trim()}>
              Add admin
            </Button>
          </form>
        </Show>
      </section>

      <Alert tone="info" icon="shield">
        <span class="sa-alert__title">Server-side enforcement</span>
        <span class="sa-alert__description">
          <code class="mono">stack-admins.json</code> controls in-app admin tools and workflow defaults. For hard server-side enforcement, enable GitHub branch protection and add a <code class="mono">CODEOWNERS</code> file to your stack repository.
        </span>
      </Alert>
    </div>
  );
}
