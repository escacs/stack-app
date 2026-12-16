// Stack repository (`#/repo/…`): "Curate the stack and ship it".
// One pane whose header carries the repo's git state (the branch switcher, Pull N, the
// branch's open PR), the Catalog · Changes tabs and the role chip (its
// popover holds the permissions that used to be a tab).
// - Catalog (`#/repo/catalog`): entries in clearly divided, counted,
//   collapsible kind sections (Skills, Components, Styles, Templates,
//   Workers, Libraries, Other) with fixed one-line rows. A row opens the
//   entry in the details pane beside the list (`#/repo/catalog/<id>`): the
//   Details tab edits summary / tags / status and autosaves to the working
//   tree; the footer says where the edit went and links to Changes. Git is
//   the undo history, so there is no save or publish button.
// - Changes (`#/repo/changes`): changed files grouped by entry + the PR
//   composer on the left, the selected file's diff on the right.
// Marketplaces are their own destination (`#/marketplaces`).
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack } from 'solid-js';
import {
  errText,
  repoBranches,
  repoSwitchBranch,
  repoDiff,
  repoPublish,
  repoRemoveEntry,
  repoUpdateEntry,
  stackRun,
  type RepoBranchesReport,
  type RepoPublishResult,
} from '../bridge';
import { fromStackOut, showFileArgs, toShowDoc, toShowFile, type JsonEntry, type ShowFileJson, type ShowJson } from '../json';
import { authInfo, authLoading, config, refreshAuth, stack } from '../store';
import { catalogEntries, catalogLoaded, ensureCatalog, reloadCatalog } from '../catalog';
import { visibleTags } from '../tags';
import { ENTRY_STATUSES, normalizeEntryStatus } from '../entryStatus';
import { href } from '../router';
import { Button, CliErr, Empty, OverflowMenu, Picker } from '../ui';
import { CardGrid, Crumbs, DetailsPane, EmptyState, FolderGrid, GithubAvatar, GithubHandle, KeyValue, ListRow, MetaStrip, Pane, PaneHeader, Popover, Presence, SearchField, SectionHeader, Skeleton, StateWord, Tabs, ViewToggle, copyText, openContextMenu, type CardItem, type Crumb, type MenuItem } from '../layout';
import { pushToast } from '../toast';
import { Icon, kindIcon } from '../icons';
import { REFRESH_VIEW, useAction } from '../actions';
import { modalOpen } from '../modal';
import { toastFailure } from '../mutations';
import { confirmDialog } from '../dialog';
import { Markdown, mimeFor } from '../site';
import { fmtBytes, kindOf, pluralOf } from '../parse';
import {
  changedEntryIds,
  entryDirOf,
  isValidBranch,
  parseUnifiedDiff,
  suggestBranch,
  suggestPrTitle,
} from '../repoChanges';
import {
  changeCount,
  composerDraft,
  currentPr,
  noteRepoAction,
  patchComposer,
  prStatusText,
  pullRepo,
  refreshRepoSync,
  repoActions,
  repoPulling,
  repoStackDir,
  repoSync,
  repoSyncRev,
  resetComposer,
} from '../repoSync';
import {
  branchProtectionSummary,
  canManageRepo,
  resolveCapabilities,
  resolveWorkflow,
  roleLabel,
  workflowLabel,
  type RepoWorkflow,
} from '../repoAccess';
import { REPO_SECTIONS, filterRepoEntries, groupChangedFiles, repoSections } from '../repoGroups';
import { readCollapsed, readViewMode, toggleKey, writeCollapsed, writeViewMode, type ViewMode } from '../remember';
import { TagInput } from './TagInput';

export type RepoTab = 'catalog' | 'changes';

export function resolveRepoTab(segs: string[]): RepoTab {
  return segs[1] === 'changes' ? 'changes' : 'catalog';
}

/** The catalog entry the route opens (`#/repo/catalog/<id…>`), or '' for the list. */
export function repoEntryId(segs: string[]): string {
  return segs[0] === 'repo' && (segs[1] ?? 'catalog') === 'catalog' ? segs.slice(2).join('/') : '';
}

function parsePublishResult(stdout: string): RepoPublishResult | null {
  try {
    const parsed = JSON.parse(stdout);
    return parsed && typeof parsed === 'object' ? (parsed as RepoPublishResult) : null;
  } catch {
    return null;
  }
}

/** Throw the CLI's own words when a stack command exits non-zero. */
function okOrThrow(out: { code: number; stdout: string; stderr: string }, what: string): void {
  if (out.code !== 0) throw new Error(out.stderr.trim() || out.stdout.trim() || `${what} failed (exit ${out.code})`);
}

const titleCase = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** `stack/vikas/add-pdf-tags` → `…/add-pdf-tags` once it would crowd the header. */
function shortBranch(b: string): string {
  if (b.length <= 24) return b;
  const leaf = b.split('/').pop() ?? b;
  return leaf.length <= 22 ? `…/${leaf}` : `${leaf.slice(0, 21)}…`;
}

export default function RepoManage(props: { scenario: string; segs: string[] }) {
  const tab = () => resolveRepoTab(props.segs);
  const openId = () => repoEntryId(props.segs);
  const auth = () => authInfo();
  const canContribute = () => canManageRepo(auth());
  const workflow = () => resolveWorkflow(auth());

  createEffect(() => {
    if (stack()?.valid) {
      void ensureCatalog(config());
      void refreshRepoSync();
    }
  });

  // Branch, Pull and PR status follow the window: re-probe whenever it comes back to the front.
  onMount(() => {
    const onFocus = () => {
      if (document.visibilityState !== 'hidden') void refreshRepoSync();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    onCleanup(() => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    });
  });

  // The shell's Refresh shortcut: re-list the catalog and re-probe branch, Pull and PR state.
  useAction(REFRESH_VIEW, { run: () => Promise.all([reloadCatalog(config()), refreshRepoSync()]) });

  const repoName = () => auth()?.repoSlug || config()?.stackRepo || (stack()?.path ?? '').split(/[\\/]+/).filter(Boolean).pop() || 'Stack repo';

  return (
    <div class="workspace" data-detail={tab() === 'catalog' && openId() ? '' : undefined}>
      <Pane
        class="pane--list"
        label="Stack repository"
        flush={tab() === 'changes'}
        header={
          <PaneHeader
            title={repoName()}
            meta={<RepoGitState />}
            tabs={
              <Tabs
                label="Stack repository"
                value={tab()}
                items={[
                  { key: 'catalog', label: 'Entries', count: catalogEntries().length || null, href: href(props.scenario, 'repo', 'catalog') },
                  { key: 'changes', label: 'Changes', count: changeCount() || null, href: href(props.scenario, 'repo', 'changes') },
                ]}
              />
            }
            controls={<RoleChip />}
          />
        }
      >
        <Switch>
          <Match when={tab() === 'catalog'}>
            <RepoCatalogList scenario={props.scenario} openId={openId()} />
          </Match>
          <Match when={tab() === 'changes'}>
            <RepoChanges scenario={props.scenario} canContribute={canContribute()} workflow={workflow()} />
          </Match>
        </Switch>
      </Pane>
      {/* Keyed: each entry mounts its own details pane, so leaving one flushes its pending save. */}
      <Presence when={tab() === 'catalog' && openId()}>
        {(id, leaving) => <RepoEntryDetails scenario={props.scenario} id={id} canContribute={canContribute()} leaving={leaving()} />}
      </Presence>
    </div>
  );
}

/** Branch, `Pull N` when origin is ahead, and the branch's open PR, in the Repo pane header. */
function RepoGitState() {
  return (
    <Show when={repoSync()}>
      {(st) => (
        <span class="gitstate">
          <BranchSwitcher branch={st().branch} />
          <Show when={st().behind > 0}>
            <button
              type="button"
              class="gitstate__pull"
              disabled={repoPulling()}
              title={`Pull ${st().behind} new ${st().behind === 1 ? 'commit' : 'commits'} from origin`}
              onClick={() => void pullRepo()}
            >
              <Icon name="download" size={12} />
              {repoPulling() ? 'Pulling…' : `Pull ${st().behind}`}
            </button>
          </Show>
          <Show when={st().currentPr}>
            {(pr) => (
              <a
                class="gitstate__pr"
                href={pr().url}
                target="_blank"
                rel="noopener noreferrer"
                data-checks={pr().checksState}
                title={[`#${pr().number} ${pr().title}`, prStatusText(pr()), 'Open on GitHub'].filter(Boolean).join('\n')}
              >
                <span class="gitstate__dot" aria-hidden="true" />
                PR #{pr().number}
                <Show when={prStatusText(pr())}>
                  <span class="gitstate__checks">{prStatusText(pr())}</span>
                </Show>
              </a>
            )}
          </Show>
        </span>
      )}
    </Show>
  );
}

/**
 * The branch in the Repo header, as a switcher: local branches (the current
 * one checked), remote-only branches (switching tracks them), and an inline
 * "New branch…" that creates one from HEAD and switches to it. Never forces:
 * the CLI refuses when local changes would be overwritten, and the toast says so.
 */
function BranchSwitcher(props: { branch: string }) {
  const [report, setReport] = createSignal<RepoBranchesReport | null>(null);
  const [err, setErr] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [creating, setCreating] = createSignal(false);
  const [name, setName] = createSignal('');
  let seq = 0;
  async function load(): Promise<void> {
    const mine = ++seq;
    setErr(null);
    setCreating(false);
    setName('');
    try {
      const r = await repoBranches(repoStackDir());
      if (mine === seq) setReport(r);
    } catch (e) {
      if (mine === seq) setErr(errText(e));
    }
  }
  const local = () => (report()?.branches ?? []).filter((b) => !b.isRemote);
  const remote = () => (report()?.branches ?? []).filter((b) => b.isRemote);
  const nameOk = () => isValidBranch(name().trim());
  async function switchTo(branch: string, create: boolean, close: () => void): Promise<void> {
    if (busy()) return;
    setBusy(branch);
    try {
      const r = await repoSwitchBranch({ stackDir: repoStackDir(), branch, create });
      close();
      pushToast({ tone: 'success', title: r.message || `Switched to ${r.branch}`, ttl: 3000 });
      await Promise.all([refreshRepoSync(), reloadCatalog(config())]);
    } catch (e) {
      setErr(errText(e));
      toastFailure(`Could not switch to ${branch}`, e);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Popover
      label="Switch branch"
      title={`On branch ${props.branch}. Switch branch`}
      triggerClass="gitstate__branch"
      class="branchpop"
      align="start"
      onOpen={() => void load()}
      trigger={
        <>
          <Icon name="branch" size={12} />
          <span class="mono">{shortBranch(props.branch)}</span>
          <Icon name="chevronDown" size={10} class="gitstate__caret" />
        </>
      }
    >
      {(close) => (
        <div class="branchpop__body">
          <Show when={report()} fallback={<Show when={err()} fallback={<p class="branchpop__note">Reading branches…</p>}>{(m) => <p class="branchpop__err">{m()}</p>}</Show>}>
            <Show when={report()?.dirty}>
              <p class="branchpop__note">Uncommitted changes: a switch that would overwrite them is refused.</p>
            </Show>
            <p class="pillmenu__group">Branches</p>
            <div class="branchpop__list" role="menu" aria-label="Local branches">
              <For each={local()}>
                {(b) => (
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={b.isCurrent}
                    class="pillmenu__item"
                    disabled={!!busy()}
                    title={[b.name, b.upstream && `tracks ${b.upstream}`, b.worktreePath && `checked out in ${b.worktreePath}`].filter(Boolean).join(' · ')}
                    onClick={() => (b.isCurrent ? close() : void switchTo(b.name, false, close))}
                  >
                    <span class="branchpop__check" aria-hidden="true">
                      <Show when={b.isCurrent}>
                        <Icon name="check" size={13} />
                      </Show>
                    </span>
                    <span class="pillmenu__label mono">{busy() === b.name ? 'Switching…' : b.name}</span>
                    <Show when={b.upstream}>
                      <span class="pillmenu__meta">{b.upstream}</span>
                    </Show>
                  </button>
                )}
              </For>
            </div>
            <Show when={remote().length}>
              <p class="pillmenu__group">Remote only</p>
              <div class="branchpop__list" role="menu" aria-label="Remote branches">
                <For each={remote()}>
                  {(b) => (
                    <button
                      type="button"
                      role="menuitem"
                      class="pillmenu__item"
                      disabled={!!busy()}
                      title={`Create a local ${b.name} that tracks ${b.upstream ?? `origin/${b.name}`}, and switch to it`}
                      onClick={() => void switchTo(b.name, false, close)}
                    >
                      <span class="branchpop__check" aria-hidden="true" />
                      <span class="pillmenu__label mono">{busy() === b.name ? 'Switching…' : b.upstream ?? `origin/${b.name}`}</span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <div class="pillmenu__sep" role="separator" />
            <Show
              when={creating()}
              fallback={
                <button type="button" class="pillmenu__item" disabled={!!busy()} onClick={() => setCreating(true)}>
                  <span class="branchpop__check" aria-hidden="true">
                    <Icon name="plus" size={13} />
                  </span>
                  <span class="pillmenu__label">New branch…</span>
                </button>
              }
            >
              <form
                class="branchpop__new"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  if (nameOk()) void switchTo(name().trim(), true, close);
                }}
              >
                <input
                  type="text"
                  class="mono"
                  value={name()}
                  placeholder="feature/my-change"
                  aria-label="New branch name"
                  aria-invalid={!!name().trim() && !nameOk()}
                  spellcheck={false}
                  autocomplete="off"
                  ref={(el) => queueMicrotask(() => el.focus())}
                  onInput={(ev) => setName(ev.currentTarget.value)}
                />
                <Button type="submit" size="sm" variant="obsidian" disabled={!nameOk() || !!busy()}>
                  {busy() ? 'Creating…' : 'Create'}
                </Button>
              </form>
            </Show>
            <Show when={err()}>{(m) => <p class="branchpop__err">{m()}</p>}</Show>
          </Show>
        </div>
      )}
    </Popover>
  );
}

/** The role chip; its popover holds account, role, default branch, workflow and capabilities. */
export function RoleChip() {
  const auth = () => authInfo();
  return (
    <Popover
      label="Repository access"
      title="Your access on this repository"
      triggerClass="rolechip"
      class="rolepop"
      trigger={
        <>
          <Icon name="shield" size={12} />
          <span>{auth() ? roleLabel(auth()?.role) : 'Access'}</span>
        </>
      }
    >
      <RoleDetails />
    </Popover>
  );
}

/** Account, role, default branch, workflow and the capability list (also used by Settings › Stack). */
export function RoleDetails() {
  const auth = () => authInfo();
  const caps = createMemo(() => resolveCapabilities(auth()));
  return (
    <div class="roledetails">
      <KeyValue
        rows={[
          { label: 'Account', value: auth()?.signedIn && auth()?.login ? <strong>@{auth()?.login}</strong> : <span class="dimtxt">Not signed in</span> },
          { label: 'Role', value: roleLabel(auth()?.role) },
          { label: 'Default branch', value: <span class="mono">{branchProtectionSummary(auth())}</span> },
          { label: 'Workflow', value: workflowLabel(resolveWorkflow(auth())) },
        ]}
      />
      <p class="roledetails__head">Capabilities</p>
      <ul class="caplist">
        <For each={caps()}>
          {(c) => (
            <li class="caplist__row" data-allowed={c.allowed ? '' : undefined}>
              <Icon name={c.allowed ? 'check' : 'x'} size={13} />
              <span>{c.label}</span>
            </li>
          )}
        </For>
      </ul>
      <div class="roledetails__foot">
        <Button size="sm" variant="ghost" disabled={authLoading()} onClick={() => void refreshAuth()}>
          <Icon name="refresh" size={13} /> {authLoading() ? 'Checking…' : 'Recheck'}
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Catalog: kind sections                                                     */
/* -------------------------------------------------------------------------- */

function RepoCatalogList(props: { scenario: string; openId: string }) {
  const [query, setQuery] = createSignal('');
  // The kind folder drilled into ('all' at the root); the Kind picker in list view sets the same thing.
  const [section, setSectionSignal] = createSignal('all');
  const [status, setStatus] = createSignal('any');
  const [collapsed, setCollapsed] = createSignal(readCollapsed('repo-catalog'));
  const [view, setViewSignal] = createSignal<ViewMode>(readViewMode('repo'));
  const [drill, setDrill] = createSignal<'in' | 'out' | 'none'>('none');
  const setSection = (k: string) => {
    setDrill(k === section() ? 'none' : k === 'all' ? 'out' : 'in');
    setSectionSignal(k);
  };
  const setView = (v: ViewMode) => {
    setDrill('none');
    setViewSignal(v);
    writeViewMode('repo', v);
  };
  const modified = createMemo(() => changedEntryIds(catalogEntries(), repoSync()?.changedFiles ?? []));
  const filtered = createMemo(() => filterRepoEntries(catalogEntries(), query(), section(), status(), (e) => normalizeEntryStatus(e.status)));
  const sections = createMemo(() => repoSections(filtered()));
  const allSections = createMemo(() => repoSections(catalogEntries()));
  const entryHref = (id: string) => href(props.scenario, 'repo', 'catalog', ...id.split('/'));
  const searching = () => query().trim().length > 0 || status() !== 'any';
  /** The root as folder cards: no kind chosen, no filter. */
  const gridMode = () => view() === 'folders' && section() === 'all' && !searching();
  /** Inside a kind the toggle stays put: Folders shows its entries as cards, List as rows. */
  const cardMode = () => view() === 'folders' && section() !== 'all';
  const copyId = async (id: string) => {
    const ok = await copyText(id);
    pushToast({ tone: ok ? 'success' : 'info', title: ok ? 'Copied entry ID' : 'Entry ID', description: id, ttl: 2500 });
  };
  const entryMenu = (id: string): MenuItem[] => [
    { key: 'open', label: canManageRepo(authInfo()) ? 'Open and edit' : 'Open', icon: 'chevronRight', onPick: () => (location.hash = entryHref(id)) },
    { key: 'browse', label: 'View in Browse', icon: 'search', onPick: () => (location.hash = href(props.scenario, 'browse', ...id.split('/'))) },
    { key: 'sep', separator: true },
    { key: 'copy', label: 'Copy ID', icon: 'copy', onPick: () => void copyId(id) },
  ];
  const entryLead = (e: JsonEntry, size: number) => (
    <Show when={e.github?.[0]} fallback={<Icon name={kindIcon(e.kind)} size={size > 18 ? 16 : 15} />}>
      {(gh) => <GithubAvatar login={gh()} size={size} />}
    </Show>
  );
  const cardItems = (): CardItem[] =>
    sections().flatMap((sec) =>
      sec.entries.map((e): CardItem => {
        const st = normalizeEntryStatus(e.status);
        return {
          key: e.id,
          lead: entryLead(e, 32),
          name: e.name ?? e.id,
          sub: e.github?.[0] ? `@${e.github[0]}` : st !== 'active' ? st : undefined,
          desc: e.summary,
          state: modified().has(e.id) ? <StateWord tone="warning">Modified</StateWord> : undefined,
          href: entryHref(e.id),
          selected: props.openId === e.id,
          title: [e.id, e.summary].filter(Boolean).join(' · '),
          onContextMenu: (ev) => openContextMenu(ev, entryMenu(e.id), `Entry ${e.id}`),
        };
      }),
    );
  const sectionLabel = (k: string) => REPO_SECTIONS.find((x) => x.key === k)?.label ?? k;

  const toggle = (key: string) => {
    const next = toggleKey(collapsed(), key);
    setCollapsed(next);
    writeCollapsed('repo-catalog', next);
  };

  const crumbs = (): Crumb[] => {
    const k = section();
    const root: Crumb = { label: 'Entries', count: k === 'all' ? catalogEntries().length : null, onClick: k === 'all' ? undefined : () => setSection('all') };
    return k === 'all' ? [root] : [root, { label: sectionLabel(k), count: allSections().find((x) => x.key === k)?.entries.length ?? 0 }];
  };

  const folderMeta = (entries: { id: string }[]) => {
    const n = entries.length;
    const changed = entries.filter((e) => modified().has(e.id)).length;
    return `${n} ${n === 1 ? 'entry' : 'entries'}${changed ? ` · ${changed} modified` : ''}`;
  };

  return (
    <>
      <div class="pane__toolbar pane__toolbar--sticky">
        {/* The Entries tab already names the root: the crumbs show once drilled into a kind. */}
        <Show when={section() !== 'all'} fallback={<span class="toolbar__spacer" />}>
          <Crumbs label="Entries path" items={crumbs()} back={{ label: 'Back to all entries', onClick: () => setSection('all') }} />
        </Show>
        <SearchField value={query()} onInput={setQuery} placeholder={section() === 'all' ? 'Filter entries' : `Filter ${sectionLabel(section()).toLowerCase()}`} />
        <Show when={view() === 'list'}>
          <Picker
            label="Kind"
            variant="ghost"
            placement="down"
            value={section()}
            onChange={setSection}
            options={[
              { value: 'all', label: 'All kinds', hint: String(catalogEntries().length) },
              ...REPO_SECTIONS.filter((s) => allSections().some((x) => x.key === s.key)).map((s) => ({
                value: s.key,
                label: s.label,
                hint: String(allSections().find((x) => x.key === s.key)?.entries.length ?? 0),
              })),
            ]}
          />
        </Show>
        <Picker
          label="Status"
          variant="ghost"
          placement="down"
          value={status()}
          onChange={setStatus}
          options={[{ value: 'any', label: 'Any status' }, ...ENTRY_STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))]}
        />
        <Show when={changeCount() > 0}>
          <a class="textlink" href={href(props.scenario, 'repo', 'changes')} title="Changed in the working tree">
            {changeCount()} changed ›
          </a>
        </Show>
        <ViewToggle
          label="Show entries as"
          value={view()}
          onChange={setView}
          options={[
            { value: 'folders', label: 'Folders', icon: 'grid' },
            { value: 'list', label: 'List', icon: 'list' },
          ]}
        />
      </div>
      <Show when={catalogLoaded() || catalogEntries().length} fallback={<Skeleton rows={8} label="Loading catalog" />}>
        <Show when={`${section()}|${gridMode() ? 'grid' : cardMode() ? 'cards' : 'list'}`} keyed>
          {(_key) => (
            <div class="morph" data-dir={untrack(drill)}>
              <Show
                when={!gridMode()}
                fallback={
                  <section class="fsection" aria-label="Entry folders">
                    <div class="fsection__head">
                      <span class="fsection__label">Folders</span>
                      <span class="section__count">{allSections().length}</span>
                    </div>
                    <FolderGrid
                      label="Entry folders"
                      items={allSections().map((sec) => ({
                        key: sec.key,
                        label: sec.label,
                        icon: sec.key === 'other' ? 'folder' : kindIcon(sec.key),
                        meta: folderMeta(sec.entries),
                        onOpen: () => setSection(sec.key),
                      }))}
                    />
                  </section>
                }
              >
                <Show
                  when={sections().length}
                  fallback={<EmptyState title="No entries match" body="Clear the filter, or pick another kind or status." />}
                >
                  <Show when={cardMode()}>
                    <CardGrid label={`${sectionLabel(section())} entries`} items={cardItems()} />
                  </Show>
                  <For each={cardMode() ? [] : sections()}>
                    {(sec) => {
                      const isCollapsed = () => !searching() && section() === 'all' && collapsed().has(sec.key);
                      return (
                        <div class="group">
                          <Show when={section() === 'all'}>
                            <SectionHeader label={sec.label} count={sec.entries.length} collapsed={isCollapsed()} onToggle={() => toggle(sec.key)} />
                          </Show>
                          <Show when={!isCollapsed()}>
                            <div class="list" classList={{ 'list--flat': section() !== 'all' }} role="list" aria-label={sec.label}>
                              <For each={sec.entries}>
                                {(e) => {
                                  const st = () => normalizeEntryStatus(e.status);
                                  return (
                                    <ListRow
                                      lead={entryLead(e, 18)}
                                      name={e.name ?? e.id}
                                      meta={e.github?.[0] ? `@${e.github[0]}` : undefined}
                                      onContextMenu={(ev) => openContextMenu(ev, entryMenu(e.id), `Entry ${e.id}`)}
                                      title={[e.id, e.summary].filter(Boolean).join(' · ')}
                                      href={entryHref(e.id)}
                                      selected={props.openId === e.id}
                                      aside={
                                        <Show when={st() !== 'active'}>
                                          <span class="pill" data-status={st()}>{st()}</span>
                                        </Show>
                                      }
                                      state={
                                        <Show when={modified().has(e.id)}>
                                          <StateWord tone="warning" title="Changed in the working tree">
                                            Modified
                                          </StateWord>
                                        </Show>
                                      }
                                    />
                                  );
                                }}
                              </For>
                            </div>
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                </Show>
              </Show>
            </div>
          )}
        </Show>
      </Show>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Entry details: properties (autosave) | files                               */
/* -------------------------------------------------------------------------- */

type Doc = ReturnType<typeof toShowDoc>;
type FileBody = ReturnType<typeof toShowFile>;
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const SAVE_DEBOUNCE_MS = 400;

function RepoEntryDetails(props: { scenario: string; id: string; canContribute: boolean; leaving?: boolean }) {
  const entry = createMemo<JsonEntry | null>(() => catalogEntries().find((e) => e.id === props.id) ?? null);
  const back = () => {
    location.hash = href(props.scenario, 'repo', 'catalog');
  };
  const entryHref = (id: string) => href(props.scenario, 'repo', 'catalog', ...id.split('/'));
  const [pane, setPane] = createSignal<'details' | 'files'>('details');

  // ---- properties (drafts seeded once per entry, never clobbered by catalog reloads) ----
  const [summary, setSummary] = createSignal('');
  const [tags, setTags] = createSignal<string[]>([]);
  const [status, setStatus] = createSignal('active');
  const [saveState, setSaveState] = createSignal<SaveState>('idle');
  const [saveErr, setSaveErr] = createSignal<string | null>(null);
  const [removing, setRemoving] = createSignal(false);
  let saved = { summary: '', tags: '', status: 'active' };
  let seededFor = '';
  /** The entry whose drafts the fields hold: a save always targets it, even after the route moved on. */
  let draftFor: JsonEntry | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> | null = null;

  createEffect(() => {
    const e = entry();
    if (!e || seededFor === e.id) return;
    // Switching entries flushes the previous entry's pending edit before its drafts are replaced
    // (save() snapshots the fields synchronously, so the reset below cannot leak into it).
    if (timer && draftFor && draftFor.id !== e.id) void save();
    seededFor = e.id;
    draftFor = e;
    clearTimeout(timer);
    timer = undefined;
    setSummary(e.summary ?? '');
    setTags(visibleTags(e.tags, e));
    setStatus(normalizeEntryStatus(e.status));
    saved = { summary: (e.summary ?? '').trim(), tags: visibleTags(e.tags, e).join(','), status: normalizeEntryStatus(e.status) };
    setSaveState('idle');
    setSaveErr(null);
  });

  async function save(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    const e = draftFor ?? entry();
    if (!e || !props.canContribute) return;
    // Snapshot before any await: the fields may be reseeded for another entry meanwhile.
    const next = { summary: summary().trim(), tags: tags().join(','), status: status() };
    const tagList = tags();
    const base = saved;
    if (saving) await saving;
    const prev = seededFor === e.id ? saved : base;
    if (next.summary === prev.summary && next.tags === prev.tags && next.status === prev.status) return;
    const current = () => seededFor === e.id;
    if (current()) {
      setSaveState('saving');
      setSaveErr(null);
    }
    saving = (async () => {
      try {
        const out = await repoUpdateEntry({
          stackDir: repoStackDir(),
          id: e.id,
          summary: next.summary !== prev.summary ? next.summary : null,
          tags: next.tags !== prev.tags ? tagList : null,
          // Only send a status the user changed: a legacy `stable` entry keeps its value on a summary/tag edit.
          status: next.status !== prev.status ? next.status : null,
        });
        okOrThrow(out, 'Update');
        if (current()) saved = next;
        noteRepoAction(entryDirOf(e), 'update');
        if (current()) setSaveState('saved');
        await Promise.all([reloadCatalog(config()), refreshRepoSync()]);
      } catch (err) {
        if (current()) {
          setSaveState('error');
          setSaveErr(errText(err));
        } else {
          toastFailure(`Could not save ${e.name ?? e.id}`, err);
        }
      } finally {
        saving = null;
      }
    })();
    await saving;
  }

  const schedule = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => void save(), SAVE_DEBOUNCE_MS);
  };
  // Leaving the entry flushes a pending edit instead of dropping it.
  onCleanup(() => {
    if (timer) {
      clearTimeout(timer);
      void save();
    }
  });

  async function removeEntry(): Promise<void> {
    const e = entry();
    if (!e || !props.canContribute || removing()) return;
    const ok = await confirmDialog({
      title: `Remove ${e.name ?? e.id} from the catalog?`,
      description: `This deletes ${entryDirOf(e)} from your working tree. Review it in Changes before you publish.`,
      confirmLabel: 'Remove',
      tone: 'destructive',
    });
    if (!ok) return;
    setRemoving(true);
    try {
      const out = await repoRemoveEntry({ stackDir: repoStackDir(), id: e.id });
      okOrThrow(out, 'Remove');
      noteRepoAction(entryDirOf(e), 'remove');
      clearTimeout(timer);
      timer = undefined;
      back();
      await Promise.all([reloadCatalog(config()), refreshRepoSync()]);
    } catch (err) {
      toastFailure(`Could not remove ${e.name ?? e.id}`, err);
    } finally {
      setRemoving(false);
    }
  }

  // ---- files ----
  const [doc, setDoc] = createSignal<Doc | null>(null);
  const [docErr, setDocErr] = createSignal<string | null>(null);
  const [file, setFile] = createSignal<string | null>(null);
  const [body, setBody] = createSignal<FileBody | null>(null);
  const [bodyErr, setBodyErr] = createSignal<string | null>(null);
  const docFile = (): string | null => {
    const e = entry();
    if (!e?.doc) return null;
    const dir = entryDirOf(e);
    return e.doc.startsWith(`${dir}/`) ? e.doc.slice(dir.length + 1) : e.doc;
  };
  const files = createMemo(() => {
    const list = doc()?.files.map((f) => f.path) ?? [];
    const d = docFile();
    return d && list.includes(d) ? [d, ...list.filter((x) => x !== d)] : list;
  });
  const shown = () => file() ?? docFile() ?? files()[0] ?? null;

  let docGen = 0;
  createEffect(
    on(
      () => props.id,
      (id) => {
        const gen = ++docGen;
        setDoc(null);
        setDocErr(null);
        setFile(null);
        const c = config();
        stackRun('show', [id, '--json'], c?.project ?? '.', c?.stackPath)
          .then((out) => toShowDoc(fromStackOut<ShowJson>(out)))
          .then(
            (d) => gen === docGen && setDoc(d),
            (err) => gen === docGen && setDocErr(errText(err)),
          );
      },
    ),
  );

  let bodyGen = 0;
  createEffect(
    on([shown, () => props.id, repoSyncRev], ([f, id]) => {
      const gen = ++bodyGen;
      setBodyErr(null);
      if (!f || (f === docFile() && doc()?.docBody)) return setBody(null);
      const c = config();
      stackRun('show', showFileArgs(id, f), c?.project ?? '.', c?.stackPath)
        .then((out) => toShowFile(fromStackOut<ShowFileJson>(out)))
        .then(
          (b) => gen === bodyGen && setBody(b),
          (err) => gen === bodyGen && setBodyErr(errText(err)),
        );
    }),
  );

  const md = (text: string, f: string) => (
    <Markdown
      text={text}
      entryId={props.id}
      file={f}
      entries={catalogEntries() as JsonEntry[]}
      entryHref={entryHref}
      fileHref={(id) => entryHref(id)}
    />
  );

  const saveLine = () => {
    switch (saveState()) {
      case 'saving':
        return 'Saving…';
      case 'saved':
        return 'Saved to working tree';
      case 'error':
        return 'Not saved';
      default:
        return (repoSync()?.dirtyCount ?? 0) > 0 ? 'Edits save to the working tree' : 'Edits save to the working tree as you type';
    }
  };
  const readOnlyReason = 'Editing needs push or pull-request access';
  const kindLabel = () => {
    const k = entry()?.kind ?? kindOf(props.id);
    const p = pluralOf(k);
    return p[0]?.toUpperCase() + p.slice(1);
  };

  return (
    <DetailsPane
      label={`Entry ${props.id}`}
      crumb={kindLabel()}
      title={entry()?.name ?? props.id.split('/').pop()}
      leaving={props.leaving}
      onClose={back}
      actions={
        <Show when={props.canContribute && entry()}>
          <OverflowMenu
            label="Entry actions"
            disabled={removing()}
            items={() => [{ key: 'remove', label: 'Remove from catalog…', danger: true, onPick: () => void removeEntry() }]}
          />
        </Show>
      }
      tabs={
        <Tabs
          label="Entry"
          value={pane()}
          onChange={setPane}
          items={[
            { key: 'details', label: 'Details' },
            { key: 'files', label: 'Files', count: doc()?.files.length ?? null },
          ]}
        />
      }
      footer={
        <Show when={props.canContribute} fallback={<span class="dimtxt">{readOnlyReason}.</span>}>
          <p class="savestate" data-state={saveState()} role="status" aria-live="polite">
            <Show when={saveState() === 'saved'}>
              <Icon name="check" size={13} />
            </Show>
            <span>{saveLine()}</span>
            <Show when={changeCount() > 0}>
              <span class="dimtxt">· {changeCount()} {changeCount() === 1 ? 'file' : 'files'} changed</span>
              <a class="textlink" href={href(props.scenario, 'repo', 'changes')}>
                Review in Changes ›
              </a>
            </Show>
          </p>
        </Show>
      }
    >
      <Show
        when={entry() || !catalogLoaded()}
        fallback={<EmptyState title="Entry not found" body={`No entry ${props.id} in this catalog.`} />}
      >
        <Switch>
          <Match when={pane() === 'details'}>
            <div class="propform" title={props.canContribute ? undefined : readOnlyReason}>
              <MetaStrip
                items={[
                  { label: 'Kind', value: entry()?.kind ?? '…' },
                  { label: 'Folder', value: entry() ? entryDirOf(entry() as JsonEntry) : '…', mono: true, copy: entry() ? entryDirOf(entry() as JsonEntry) : undefined },
                  ...(entry()?.github ?? []).map((gh) => ({
                    label: 'GitHub',
                    value: <GithubHandle login={gh} you={!!authInfo()?.login && authInfo()?.login?.toLowerCase() === gh.toLowerCase()} />,
                  })),
                ]}
              />
              <Show when={saveErr()}>{(m) => <CliErr text={m()} />}</Show>
              <label class="propform__row">
                <span class="propform__label">Summary</span>
                <textarea
                  class="propform__summary"
                  rows={3}
                  value={summary()}
                  disabled={!props.canContribute}
                  placeholder="One line on what this entry is for"
                  onInput={(ev) => {
                    setSummary(ev.currentTarget.value);
                    schedule();
                  }}
                  onBlur={() => void save()}
                />
              </label>
              <div class="propform__row">
                <span class="propform__label">Tags</span>
                <TagInput
                  label="Tags"
                  tags={tags()}
                  disabled={!props.canContribute}
                  onChange={(t) => {
                    setTags(t);
                    schedule();
                  }}
                />
              </div>
              <label class="propform__row">
                <span class="propform__label">Status</span>
                <span class="repo-select">
                  <select
                    value={status()}
                    disabled={!props.canContribute}
                    onChange={(ev) => {
                      setStatus(ev.currentTarget.value);
                      void save();
                    }}
                  >
                    <For each={ENTRY_STATUSES}>
                      {(st) => (
                        <option value={st} selected={st === status()}>
                          {titleCase(st)}
                        </option>
                      )}
                    </For>
                  </select>
                  <Icon name="chevronDown" size={14} />
                </span>
              </label>
            </div>
          </Match>
          <Match when={pane() === 'files'}>
            <div class="entryfiles">
              <Show when={files().length > 1}>
                <div class="repo-filetabs" role="tablist" aria-label="Files">
                  <For each={files()}>
                    {(f) => (
                      <button
                        type="button"
                        role="tab"
                        class="repo-filetabs__tab"
                        aria-selected={shown() === f}
                        data-selected={shown() === f ? '' : undefined}
                        onClick={() => setFile(f)}
                      >
                        {f}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <div class="entryfiles__doc">
                <Show when={docErr()}>{(m) => <CliErr text={m()} />}</Show>
                <Show when={!doc() && !docErr()}>
                  <Skeleton rows={3} label="Loading files" />
                </Show>
                <Show when={doc()}>
                  <Switch>
                    <Match when={shown() === docFile() && doc()?.docBody}>{md(doc()?.docBody ?? '', docFile() ?? '')}</Match>
                    <Match when={bodyErr()}>{(m) => <CliErr text={m()} />}</Match>
                    <Match when={body()}>
                      {(b) => (
                        <Show
                          when={!b().base64}
                          fallback={
                            <div class="preview">
                              <img src={`data:${mimeFor(b().file)};base64,${b().base64}`} alt={b().file} />
                            </div>
                          }
                        >
                          <Show when={!b().binary} fallback={<Empty>binary {fmtBytes(b().size)}; open it from the checkout.</Empty>}>
                            <Show when={b().markdown} fallback={<pre class="raw">{b().text}</pre>}>
                              {md(b().text, b().file)}
                            </Show>
                          </Show>
                        </Show>
                      )}
                    </Match>
                    <Match when={!files().length}>
                      <Empty>This entry has no files yet.</Empty>
                    </Match>
                  </Switch>
                </Show>
              </div>
            </div>
          </Match>
        </Switch>
      </Show>
    </DetailsPane>
  );
}

/* -------------------------------------------------------------------------- */
/* Changes: files grouped by entry + PR composer | unified diff               */
/* -------------------------------------------------------------------------- */

function RepoChanges(props: { scenario: string; canContribute: boolean; workflow: RepoWorkflow }) {
  const files = () => repoSync()?.changedFiles ?? [];
  const usesPr = () => props.workflow === 'pull-request' || props.workflow === 'fork-pr';
  const defaultBranch = () => repoSync()?.defaultBranch ?? authInfo()?.defaultBranch ?? 'main';
  const onDefault = () => !repoSync() || repoSync()?.branch === defaultBranch() || repoSync()?.branch === 'HEAD';
  const pr = () => currentPr();

  const [selected, setSelected] = createSignal<string | null>(null);
  const [publishing, setPublishing] = createSignal(false);
  const [publishErr, setPublishErr] = createSignal<string | null>(null);
  const [lastPush, setLastPush] = createSignal<RepoPublishResult | null>(null);

  // Keep a valid selection: the first file when none (or a vanished one) is selected.
  createEffect(() => {
    const list = files();
    const cur = selected();
    if (!cur || !list.includes(cur)) setSelected(list[0] ?? null);
  });

  // Title and branch follow the changes until the user types their own.
  const suggestedTitle = createMemo(() => suggestPrTitle(files(), catalogEntries(), repoActions()));
  const title = () => (composerDraft().titleTouched ? composerDraft().title : suggestedTitle());
  const branch = () =>
    !onDefault()
      ? repoSync()?.branch ?? ''
      : composerDraft().branchTouched
        ? composerDraft().branch
        : suggestBranch(authInfo()?.login, title() || 'update');
  const branchOk = () => !usesPr() || !onDefault() || isValidBranch(branch());
  const canSubmit = () =>
    props.canContribute && files().length > 0 && !publishing() && title().trim().length > 0 && branchOk();

  const primaryLabel = () => {
    if (publishing()) return pr() ? 'Pushing…' : usesPr() ? 'Creating…' : 'Pushing…';
    if (pr()) return `Push to PR #${pr()?.number}`;
    if (usesPr()) return 'Create Pull Request';
    return `Commit & Push to ${repoSync()?.branch ?? defaultBranch()}`;
  };

  async function publish(): Promise<void> {
    if (!canSubmit()) return;
    setPublishing(true);
    setPublishErr(null);
    try {
      const d = composerDraft();
      const out = await repoPublish({
        stackDir: repoStackDir(),
        message: title().trim(),
        body: d.body.trim() || null,
        branch: usesPr() && onDefault() && !pr() ? branch() : null,
        pr: usesPr(),
        draft: usesPr() && !pr() ? d.draft : false,
      });
      okOrThrow(out, 'Publish');
      const res = parsePublishResult(out.stdout);
      resetComposer();
      setLastPush(res && (res.mode === 'push' || (res.mode === 'pr' && !res.prUrl && res.prCommand)) ? res : null);
      await Promise.all([reloadCatalog(config()), refreshRepoSync()]);
    } catch (err) {
      setPublishErr(errText(err));
    } finally {
      setPublishing(false);
    }
  }

  // ⌘↩ / Ctrl+Enter submits from anywhere in the Changes view.
  onMount(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Enter' || !(ev.metaKey || ev.ctrlKey) || ev.shiftKey || ev.altKey) return;
      if (!ev.defaultPrevented && !modalOpen()) {
        ev.preventDefault();
        void publish();
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  const fileName = (f: string) => f.split('/').pop() ?? f;
  const groups = createMemo(() => groupChangedFiles(files(), catalogEntries()));
  const relName = (f: string, dir: string) => (dir && f.startsWith(`${dir}/`) ? f.slice(dir.length + 1) : fileName(f));

  return (
    <div class="changes" data-clean={files().length === 0 ? '' : undefined}>
      <Show when={files().length > 0}>
        <div class="changes__files">
          <div class="changes__list" role="listbox" aria-label="Changed files">
            <For each={groups()}>
              {(g) => (
                <div class="group">
                  <SectionHeader label={g.label} count={g.files.length} />
                  <For each={g.files}>
                    {(f) => (
                      <button
                        type="button"
                        role="option"
                        class="filerow"
                        aria-selected={selected() === f}
                        data-selected={selected() === f ? '' : undefined}
                        title={f}
                        onClick={() => setSelected(f)}
                      >
                        <span class="filerow__name">{relName(f, g.key)}</span>
                      </button>
                    )}
                  </For>
                </div>
              )}
            </For>
          </div>

          <Show when={props.canContribute}>
            <form
              class="composer"
              onSubmit={(ev) => {
                ev.preventDefault();
                void publish();
              }}
            >
              <input
                type="text"
                class="composer__title"
                value={title()}
                disabled={publishing()}
                placeholder={pr() ? 'Commit message' : usesPr() ? 'Pull request title' : 'Commit message'}
                aria-label={pr() || !usesPr() ? 'Commit message' : 'Pull request title'}
                onInput={(ev) => patchComposer({ title: ev.currentTarget.value, titleTouched: true })}
              />
              <textarea
                class="composer__body"
                rows={3}
                value={composerDraft().body}
                disabled={publishing()}
                placeholder="Description"
                aria-label="Description"
                onInput={(ev) => patchComposer({ body: ev.currentTarget.value })}
              />
              <Show when={usesPr()}>
                <div class="composer__branch">
                  <Icon name="branch" size={13} />
                  <Show
                    when={onDefault() && !pr()}
                    fallback={<span class="mono composer__branch-name" title={branch()}>{branch()}</span>}
                  >
                    <input
                      type="text"
                      class="mono"
                      value={branch()}
                      disabled={publishing()}
                      aria-label="Branch name"
                      aria-invalid={!branchOk()}
                      spellcheck={false}
                      onInput={(ev) => patchComposer({ branch: ev.currentTarget.value, branchTouched: true })}
                    />
                  </Show>
                  <span class="dimtxt">
                    → <span class="mono">{defaultBranch()}</span>
                  </span>
                </div>
              </Show>
              <Show when={publishErr()}>{(m) => <CliErr text={m()} />}</Show>
              <div class="composer__actions">
                <Show when={usesPr() && !pr()}>
                  <label class="composer__draft">
                    <input
                      type="checkbox"
                      checked={composerDraft().draft}
                      disabled={publishing()}
                      onChange={(ev) => patchComposer({ draft: ev.currentTarget.checked })}
                    />
                    Draft
                  </label>
                </Show>
                <Button
                  type="submit"
                  variant="obsidian"
                  size="sm"
                  disabled={!canSubmit()}
                  title={`${primaryLabel()} (${isMac ? '⌘↩' : 'Ctrl+Enter'})`}
                >
                  {primaryLabel()}
                  <kbd class="composer__kbd" aria-hidden="true">{isMac ? '⌘↩' : 'Ctrl ↩'}</kbd>
                </Button>
              </div>
              <Show when={pr()}>{(p) => <PrStatusLine pr={p()} />}</Show>
            </form>
          </Show>
        </div>
      </Show>

      <section class="changes__diff" aria-label="Diff">
        <Show when={selected()} fallback={<CleanState scenario={props.scenario} lastPush={lastPush()} />}>
          {(f) => <DiffPane path={f()} />}
        </Show>
      </section>
    </div>
  );
}

function PrStatusLine(props: { pr: NonNullable<ReturnType<typeof currentPr>> }) {
  return (
    <p class="repo-prline" data-checks={props.pr.checksState}>
      <span class="repo-prline__dot" aria-hidden="true" />
      <span>{prStatusText(props.pr) || 'Open'}</span>
      <span aria-hidden="true">·</span>
      <a href={props.pr.url} target="_blank" rel="noopener noreferrer">
        Open on GitHub <span aria-hidden="true">↗</span>
      </a>
    </p>
  );
}

function CleanState(props: { scenario: string; lastPush: RepoPublishResult | null }) {
  return (
    <div class="repo-clean">
      <Show
        when={currentPr()}
        fallback={
          <>
            <p class="repo-clean__title">Working tree clean</p>
            <Show
              when={props.lastPush}
              fallback={
                <p class="dimtxt">
                  Edits you make in <a href={href(props.scenario, 'repo', 'catalog')}>Catalog</a>, or items you add from{' '}
                  <a href={href(props.scenario, 'marketplaces')}>Marketplaces</a>, show up here.
                </p>
              }
            >
              {(p) => (
                <>
                  <p class="dimtxt">
                    {p().pushed ? 'Pushed' : 'Committed'} <span class="mono">{p().commit.slice(0, 7)}</span> to{' '}
                    <span class="mono">{p().branch}</span>.
                  </p>
                  <Show when={p().prCommand}>
                    <p class="dimtxt">Run this command in your stack repo to open the pull request:</p>
                    <pre class="raw repo-clean__cmd">{p().prCommand}</pre>
                  </Show>
                </>
              )}
            </Show>
          </>
        }
      >
        {(pr) => (
          <div class="repo-clean__pr">
            <p class="repo-clean__eyebrow">
              Pull request #{pr().number} · <span class="mono">{pr().branch}</span>
            </p>
            <p class="repo-clean__title">{pr().title}</p>
            <PrStatusLine pr={pr()} />
            <p class="dimtxt">New edits on this branch push to the same pull request.</p>
          </div>
        )}
      </Show>
    </div>
  );
}

function DiffPane(props: { path: string }) {
  const [text, setText] = createSignal<string | null>(null);
  const [err, setErr] = createSignal<string | null>(null);
  let gen = 0;
  createEffect(
    on([() => props.path, repoSyncRev], ([p]) => {
      const g = ++gen;
      setErr(null);
      repoDiff(repoStackDir(), p).then(
        (t) => g === gen && setText(t ?? ''),
        (e) => g === gen && setErr(errText(e)),
      );
    }),
  );
  // A new file clears the old diff at once; a refresh of the same file keeps it until the new one lands.
  createEffect(on(() => props.path, () => setText(null), { defer: true }));
  const parsed = createMemo(() => parseUnifiedDiff(text() ?? ''));

  return (
    <div class="repo-diff">
      <div class="repo-diff__head">
        <span class="mono repo-diff__path" title={props.path}>{props.path}</span>
        <Show when={parsed().status}>
          <span class="repo-diff__status">{parsed().status === 'new' ? 'New file' : 'Deleted'}</span>
        </Show>
        <Show when={parsed().added || parsed().removed}>
          <span class="repo-diff__stats">
            <span class="repo-diff__add">+{parsed().added}</span> <span class="repo-diff__del">−{parsed().removed}</span>
          </span>
        </Show>
      </div>
      <Show when={err()}>{(m) => <CliErr text={m()} />}</Show>
      <Show
        when={text() !== null}
        fallback={
          <Show when={!err()}>
            <div class="repo-diff__loading" role="status" aria-label="Loading diff">
              <span class="skel skel--line" />
              <span class="skel skel--line" />
              <span class="skel skel--line skel--short" />
            </div>
          </Show>
        }
      >
        <Show when={parsed().rows.length} fallback={<p class="dimtxt repo-diff__none">No textual changes to show.</p>}>
          <div class="repo-diff__scroll" tabindex="0" aria-label={`Diff of ${props.path}`}>
            <table class="repo-diff__table">
              <tbody>
                <For each={parsed().rows}>
                  {(r) => (
                    <tr class="repo-diff__row" data-kind={r.kind}>
                      <td class="repo-diff__no" aria-hidden="true">{r.oldNo ?? ''}</td>
                      <td class="repo-diff__no" aria-hidden="true">{r.newNo ?? ''}</td>
                      <td class="repo-diff__sign" aria-hidden="true">
                        {r.kind === 'add' ? '+' : r.kind === 'del' ? '−' : ''}
                      </td>
                      <td class="repo-diff__code">
                        <Show when={r.kind === 'add' || r.kind === 'del'}>
                          <span class="visually-hidden">{r.kind === 'add' ? 'added: ' : 'removed: '}</span>
                        </Show>
                        <code>{r.text || ' '}</code>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Show>
    </div>
  );
}

