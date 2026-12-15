// Stack repository workspace (`#/repo/…`), laid out like a native desktop git client:
// - Catalog (`#/repo/catalog`): full-width entry list; a row opens the entry
//   (`#/repo/catalog/<id>`) as a full-canvas view with its files and a docked
//   properties column that auto-saves to the working tree. Git is the undo
//   history, so the detail has no save or publish buttons.
// - Changes (`#/repo/changes`): changed files + PR composer on the left, the
//   selected file's unified diff on the right.
// - Marketplaces / Permissions: curate external items; GitHub-native access.
// Branch, Pull and the open PR live in the window toolbar (TopBar + ../repoSync).
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, onMount } from 'solid-js';
import {
  errText,
  repoCurateEntry,
  repoDiff,
  repoPublish,
  repoRemoveEntry,
  repoUpdateEntry,
  stackRun,
  type AuthReport,
  type RepoPublishResult,
} from '../bridge';
import { fromStackOut, showFileArgs, toShowDoc, toShowFile, type JsonEntry, type ShowFileJson, type ShowJson } from '../json';
import { authInfo, authLoading, config, refreshAuth, stack } from '../store';
import { catalogEntries, catalogLoaded, ensureCatalog, reloadCatalog } from '../catalog';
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
import { Alert, Button, CliErr, Empty, LinkButton } from '../ui';
import { Icon } from '../icons';
import { toastFailure } from '../mutations';
import { confirmDialog } from '../dialog';
import { Markdown, mimeFor } from '../site';
import { fmtBytes } from '../parse';
import {
  changedEntryIds,
  entryDirOf,
  isValidBranch,
  parseUnifiedDiff,
  suggestBranch,
  suggestPrTitle,
} from '../repoChanges';
import {
  composerDraft,
  currentPr,
  noteRepoAction,
  patchComposer,
  prStatusText,
  refreshRepoSync,
  repoActions,
  repoStackDir,
  repoSync,
  repoSyncRev,
  resetComposer,
} from '../repoSync';
import { OverflowMenu } from './Sidebar';
import { canManageRepo, resolveWorkflow, roleLabel, workflowLabel, type RepoWorkflow } from './Home';

export type RepoTab = 'catalog' | 'changes' | 'marketplaces' | 'access';

export function resolveRepoTab(segs: string[]): RepoTab {
  const sub = segs[1] ?? '';
  if (sub === 'changes') return 'changes';
  if (sub === 'marketplaces') return 'marketplaces';
  if (sub === 'access') return 'access';
  return 'catalog';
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

  return (
    <div class="repo-manage" data-tab={tab()} data-canvas={openId() || tab() === 'changes' ? '' : undefined}>
      <Show when={auth() && !canContribute() && !openId() && tab() !== 'access'}>
        <Alert tone="info" icon="shield" role="status">
          <span class="sa-alert__title">Read-only access</span>
          <span class="sa-alert__description">
            You have {roleLabel(auth()?.role).toLowerCase()} access on this repository. Editing or curating needs push or pull-request access on GitHub.
          </span>
        </Alert>
      </Show>

      <Switch>
        {/* Keyed: each entry mounts its own detail, so leaving one flushes its pending save. */}
        <Match when={tab() === 'catalog' && openId()} keyed>
          {(id) => <RepoEntryDetail scenario={props.scenario} id={id} canContribute={canContribute()} />}
        </Match>
        <Match when={tab() === 'catalog'}>
          <RepoCatalogList scenario={props.scenario} />
        </Match>
        <Match when={tab() === 'changes'}>
          <RepoChanges scenario={props.scenario} canContribute={canContribute()} workflow={workflow()} />
        </Match>
        <Match when={tab() === 'marketplaces'}>
          <RepoMarketplacesTab scenario={props.scenario} canContribute={canContribute()} />
        </Match>
        <Match when={tab() === 'access'}>
          <RepoAccessTab />
        </Match>
      </Switch>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Catalog list                                                               */
/* -------------------------------------------------------------------------- */

function RepoCatalogList(props: { scenario: string }) {
  const [query, setQuery] = createSignal('');
  const modified = createMemo(() => changedEntryIds(catalogEntries(), repoSync()?.changedFiles ?? []));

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

  const entryHref = (id: string) => href(props.scenario, 'repo', 'catalog', id);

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
      </div>

      <div class="repo-catalog__list" role="list" aria-label="Stack catalog entries">
        <Show
          when={filtered().length > 0}
          fallback={
            <p class="dimtxt repo-catalog__empty">
              {!catalogLoaded() ? 'Loading catalog…' : 'No catalog entries match.'}
            </p>
          }
        >
          <For each={filtered()}>
            {(e) => {
              const tags = () => visibleTags(e.tags, e);
              const status = () => normalizeEntryStatus(e.status);
              return (
                <a class="repo-entry-row" role="listitem" href={entryHref(e.id)} data-modified={modified().has(e.id) ? '' : undefined}>
                  <div class="repo-entry-row__top">
                    <span class="repo-entry-row__name">{e.name ?? e.id}</span>
                    <Show when={modified().has(e.id)}>
                      <span class="repo-entry-row__dot" title="Changed in the working tree" aria-label="modified" />
                    </Show>
                    <span class="repo-entry-row__meta">{e.kind}</span>
                    <Show when={status() !== 'active'}>
                      <span class="repo-entry-row__status" data-status={status()}>
                        · {status()}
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
                </a>
              );
            }}
          </For>
        </Show>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Tag token input                                                            */
/* -------------------------------------------------------------------------- */

/** Chips + a bare input: Enter or comma adds, Backspace on an empty input or × removes. */
function TagInput(props: { tags: string[]; disabled?: boolean; onChange: (tags: string[]) => void; label: string; placeholder?: string }) {
  const [text, setText] = createSignal('');
  let input: HTMLInputElement | undefined;
  const add = (raw: string): void => {
    const next = [...props.tags];
    for (const piece of raw.split(',')) {
      const t = piece.trim().replace(/\s+/g, '-');
      if (t && !next.includes(t)) next.push(t);
    }
    setText('');
    if (next.length !== props.tags.length) props.onChange(next);
  };
  const remove = (t: string): void => props.onChange(props.tags.filter((x) => x !== t));
  return (
    <div class="repo-tags" data-disabled={props.disabled ? '' : undefined} onClick={() => input?.focus()}>
      <For each={props.tags}>
        {(t) => (
          <span class="repo-tags__chip">
            <span>{t}</span>
            <Show when={!props.disabled}>
              <button
                type="button"
                class="repo-tags__x"
                aria-label={`Remove tag ${t}`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  remove(t);
                }}
              >
                <Icon name="x" size={11} />
              </button>
            </Show>
          </span>
        )}
      </For>
      <input
        ref={input}
        type="text"
        class="repo-tags__input"
        value={text()}
        disabled={props.disabled}
        aria-label={props.label}
        placeholder={props.tags.length ? '' : props.placeholder ?? 'Add tag'}
        onInput={(ev) => {
          const v = ev.currentTarget.value;
          if (v.includes(',')) add(v);
          else setText(v);
        }}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            add(text());
          } else if (ev.key === 'Backspace' && !text() && props.tags.length) {
            ev.preventDefault();
            remove(props.tags[props.tags.length - 1]);
          }
        }}
        onBlur={() => text().trim() && add(text())}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Entry detail: files + docked, auto-saving properties                       */
/* -------------------------------------------------------------------------- */

type Doc = ReturnType<typeof toShowDoc>;
type FileBody = ReturnType<typeof toShowFile>;
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const SAVE_DEBOUNCE_MS = 400;

function RepoEntryDetail(props: { scenario: string; id: string; canContribute: boolean }) {
  const entry = createMemo<JsonEntry | null>(() => catalogEntries().find((e) => e.id === props.id) ?? null);
  const listHref = () => href(props.scenario, 'repo', 'catalog');
  const back = () => {
    location.hash = listHref();
  };
  const entryHref = (id: string) => href(props.scenario, 'repo', 'catalog', id);

  // ---- properties (drafts seeded once per entry, never clobbered by catalog reloads) ----
  const [summary, setSummary] = createSignal('');
  const [tags, setTags] = createSignal<string[]>([]);
  const [status, setStatus] = createSignal('active');
  const [saveState, setSaveState] = createSignal<SaveState>('idle');
  const [saveErr, setSaveErr] = createSignal<string | null>(null);
  const [removing, setRemoving] = createSignal(false);
  let saved = { summary: '', tags: '', status: 'active' };
  let seededFor = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> | null = null;

  createEffect(() => {
    const e = entry();
    if (!e || seededFor === e.id) return;
    seededFor = e.id;
    clearTimeout(timer);
    setSummary(e.summary ?? '');
    setTags(visibleTags(e.tags, e));
    setStatus(normalizeEntryStatus(e.status));
    saved = { summary: (e.summary ?? '').trim(), tags: visibleTags(e.tags, e).join(','), status: normalizeEntryStatus(e.status) };
    setSaveState('idle');
    setSaveErr(null);
  });

  const dirty = () =>
    summary().trim() !== saved.summary || tags().join(',') !== saved.tags || status() !== saved.status;

  async function save(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    const e = entry();
    if (!e || !props.canContribute) return;
    if (saving) await saving;
    if (!dirty()) return;
    const next = { summary: summary().trim(), tags: tags().join(','), status: status() };
    setSaveState('saving');
    setSaveErr(null);
    saving = (async () => {
      try {
        const out = await repoUpdateEntry({
          stackDir: repoStackDir(),
          id: e.id,
          summary: next.summary !== saved.summary ? next.summary : null,
          tags: next.tags !== saved.tags ? tags() : null,
          // Only send a status the user changed: a legacy `stable` entry keeps its value on a summary/tag edit.
          status: next.status !== saved.status ? next.status : null,
        });
        okOrThrow(out, 'Update');
        saved = next;
        noteRepoAction(entryDirOf(e), 'update');
        setSaveState('saved');
        await Promise.all([reloadCatalog(config()), refreshRepoSync()]);
      } catch (err) {
        setSaveState('error');
        setSaveErr(errText(err));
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

  // Esc returns to the list, unless a field, menu or dialog has it.
  onMount(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || ev.defaultPrevented) return;
      const t = ev.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [role="menu"], [role="dialog"], [role="alertdialog"]')) {
        (t as HTMLElement).blur?.();
        return;
      }
      ev.preventDefault();
      back();
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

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
        return '';
    }
  };

  return (
    <div class="repo-detail">
      <header class="repo-detail__bar">
        <a class="repo-back" href={listHref()} title="Back to catalog (Esc)">
          <span aria-hidden="true">‹</span> Catalog
        </a>
        <div class="repo-detail__heading">
          <h1 class="repo-detail__title">{entry()?.name ?? props.id}</h1>
          <span class="repo-detail__id mono">{props.id}</span>
        </div>
        <Show when={props.canContribute && entry()}>
          <OverflowMenu
            label="Entry actions"
            disabled={removing()}
            items={() => [{ key: 'remove', label: 'Remove from catalog…', danger: true, onPick: () => void removeEntry() }]}
          />
        </Show>
      </header>

      <Show
        when={entry() || !catalogLoaded()}
        fallback={
          <div class="repo-detail__missing">
            <Empty>No entry {props.id} in this catalog.</Empty>
            <LinkButton href={listHref()}>Back to catalog</LinkButton>
          </div>
        }
      >
        <div class="repo-detail__body">
          <section class="repo-detail__main" aria-label="Entry files">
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
            <div class="repo-detail__doc">
              <Show when={docErr()}>{(m) => <CliErr text={m()} />}</Show>
              <Show when={!doc() && !docErr()}>
                <div class="epv__loading" role="status" aria-label="Loading files">
                  <span class="skel skel--title" />
                  <span class="skel skel--line" />
                  <span class="skel skel--line skel--short" />
                </div>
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
          </section>

          <aside class="repo-props" aria-label="Entry properties">
            <label class="repo-prop">
              <span class="repo-prop__label">Summary</span>
              <textarea
                class="repo-prop__summary"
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

            <div class="repo-prop">
              <span class="repo-prop__label" id="repo-prop-tags">Tags</span>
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

            <label class="repo-prop">
              <span class="repo-prop__label">Status</span>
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

            <dl class="repo-prop__facts">
              <dt>Kind</dt>
              <dd class="mono">{entry()?.kind ?? '…'}</dd>
              <dt>Path</dt>
              <dd class="mono">{entry() ? entryDirOf(entry() as JsonEntry) : '…'}</dd>
            </dl>

            <Show when={props.canContribute}>
              <p class="repo-props__save" data-state={saveState()} role="status" aria-live="polite">
                <span>{saveLine()}</span>
                <Show when={(repoSync()?.dirtyCount ?? 0) > 0}>
                  <a href={href(props.scenario, 'repo', 'changes')}>Review changes</a>
                </Show>
              </p>
              <Show when={saveErr()}>{(m) => <CliErr text={m()} />}</Show>
            </Show>
          </aside>
        </div>
      </Show>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Changes: file list + PR composer | unified diff                            */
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
      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && !ev.defaultPrevented) {
        ev.preventDefault();
        void publish();
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  const fileName = (f: string) => f.split('/').pop() ?? f;
  const fileDir = (f: string) => f.split('/').slice(0, -1).join('/');

  return (
    <div class="repo-changes" data-clean={files().length === 0 ? '' : undefined}>
      <Show when={files().length > 0}>
        <div class="repo-changes__left">
          <div class="repo-changes__head">
            <span class="repo-changes__count">
              {`${files().length} changed ${files().length === 1 ? 'file' : 'files'}`}
            </span>
          </div>
          <div class="repo-changes__files" role="listbox" aria-label="Changed files">
            <For each={files()}>
              {(f) => (
                <button
                  type="button"
                  role="option"
                  class="repo-file"
                  aria-selected={selected() === f}
                  data-selected={selected() === f ? '' : undefined}
                  title={f}
                  onClick={() => setSelected(f)}
                >
                  <span class="repo-file__name">{fileName(f)}</span>
                  <Show when={fileDir(f)}>
                    <span class="repo-file__dir mono"><bdi>{fileDir(f)}</bdi></span>
                  </Show>
                </button>
              )}
            </For>
          </div>

        <Show when={props.canContribute && files().length > 0}>
          <form
            class="repo-composer"
            onSubmit={(ev) => {
              ev.preventDefault();
              void publish();
            }}
          >
            <input
              type="text"
              class="repo-composer__title"
              value={title()}
              disabled={publishing()}
              placeholder={pr() ? 'Commit message' : usesPr() ? 'Pull request title' : 'Commit message'}
              aria-label={pr() || !usesPr() ? 'Commit message' : 'Pull request title'}
              onInput={(ev) => patchComposer({ title: ev.currentTarget.value, titleTouched: true })}
            />
            <textarea
              class="repo-composer__body"
              rows={4}
              value={composerDraft().body}
              disabled={publishing()}
              placeholder="Description"
              aria-label="Description"
              onInput={(ev) => patchComposer({ body: ev.currentTarget.value })}
            />
            <Show when={usesPr()}>
              <div class="repo-composer__branch">
                <Icon name="branch" size={13} />
                <Show
                  when={onDefault() && !pr()}
                  fallback={<span class="mono repo-composer__branch-name" title={branch()}>{branch()}</span>}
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
                <span class="repo-composer__into">
                  into <span class="mono">{defaultBranch()}</span>
                </span>
              </div>
            </Show>
            <Show when={publishErr()}>{(m) => <CliErr text={m()} />}</Show>
            <div class="repo-composer__actions">
              <Show when={usesPr() && !pr()}>
                <label class="repo-composer__draft">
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
                class="repo-composer__submit"
                disabled={!canSubmit()}
                title={`${primaryLabel()} (${isMac ? '⌘↩' : 'Ctrl+Enter'})`}
              >
                {primaryLabel()}
                <kbd class="repo-composer__kbd" aria-hidden="true">{isMac ? '⌘↩' : 'Ctrl ↩'}</kbd>
              </Button>
            </div>
            <Show when={pr()}>{(p) => <PrStatusLine pr={p()} />}</Show>
          </form>
        </Show>
        </div>
      </Show>

      <section class="repo-changes__right" aria-label="Diff">
        <Show
          when={selected()}
          fallback={<CleanState scenario={props.scenario} lastPush={lastPush()} />}
        >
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
                  Edits you make in <a href={href(props.scenario, 'repo', 'catalog')}>Catalog</a> or{' '}
                  <a href={href(props.scenario, 'repo', 'marketplaces')}>Marketplaces</a> show up here.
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

/* -------------------------------------------------------------------------- */
/* Marketplaces                                                               */
/* -------------------------------------------------------------------------- */

function RepoMarketplacesTab(props: { scenario: string; canContribute: boolean }) {
  const [items, setItems] = createSignal<MarketplaceItem[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [errors, setErrors] = createSignal<{ name: string; error: string }[]>([]);
  const [query, setQuery] = createSignal('');
  const [kindFilter, setKindFilter] = createSignal<'all' | MarketplaceItemKind>('all');

  const [curatingItem, setCuratingItem] = createSignal<MarketplaceItem | null>(null);
  const [curateKind, setCurateKind] = createSignal<string>('skill');
  const [curateName, setCurateName] = createSignal('');
  const [curateSummary, setCurateSummary] = createSignal('');
  const [curateTags, setCurateTags] = createSignal<string[]>([]);
  const [curatingBusy, setCuratingBusy] = createSignal(false);
  const [curateErr, setCurateErr] = createSignal<string | null>(null);

  const sources = createMemo(() => effectiveMarketplaces(config()?.marketplaces).filter((m) => m.enabled !== false));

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
    setCurateTags([...(item.tags ?? [])]);
    setCurateErr(null);
  }

  async function submitCurate(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    const item = curatingItem();
    if (!item || !props.canContribute || curatingBusy()) return;
    setCuratingBusy(true);
    setCurateErr(null);
    try {
      const out = await repoCurateEntry({
        stackDir: repoStackDir(),
        source: marketplaceInstallSource(item),
        kind: curateKind(),
        name: curateName().trim() || undefined,
        summary: curateSummary().trim() || undefined,
        tags: curateTags().length ? curateTags() : undefined,
      });
      okOrThrow(out, 'Curate');
      // The CLI writes curated entries to `<kind>s/<name>`.
      noteRepoAction(`${curateKind()}s/${curateName().trim()}`, 'add');
      setCuratingItem(null);
      await Promise.all([reloadCatalog(config()), refreshRepoSync()]);
      location.hash = href(props.scenario, 'repo', 'changes');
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
          <For each={[['all', 'All'], ['skill', 'Skills'], ['component', 'Components']] as const}>
            {([k, label]) => (
              <button
                type="button"
                class="sa-segmented-control__item"
                aria-pressed={kindFilter() === k}
                data-checked={kindFilter() === k ? '' : undefined}
                onClick={() => setKindFilter(k)}
              >
                {label} ({k === 'all' ? items().length : items().filter((i) => i.kind === k).length})
              </button>
            )}
          </For>
        </div>
        <Button size="sm" variant="ghost" disabled={loading()} onClick={() => void loadAll(true)}>
          <Icon name="refresh" size={13} /> {loading() ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      <Show when={errors().length}>
        <Alert tone="warning" icon="alert" role="status">
          <span class="sa-alert__title">Some marketplaces could not be reached</span>
          <span class="sa-alert__description">{errors().map((e) => `${e.name}: ${e.error}`).join(' · ')}</span>
        </Alert>
      </Show>

      <Show when={curatingItem()}>
        {(item) => (
          <form class="repo-curate-sheet" onSubmit={(ev) => void submitCurate(ev)}>
            <div class="repo-curate-sheet__head">
              <div>
                <h2 class="repo-curate-sheet__title">Add “{item().title}” to the catalog</h2>
                <span class="mono dimtxt">{marketplaceInstallSource(item())}</span>
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={() => setCuratingItem(null)}>
                Cancel
              </Button>
            </div>
            <Show when={curateErr()}>{(m) => <CliErr text={m()} />}</Show>
            <div class="repo-curate-sheet__grid">
              <label class="repo-prop">
                <span class="repo-prop__label">Kind</span>
                <span class="repo-select">
                  <select value={curateKind()} onChange={(ev) => setCurateKind(ev.currentTarget.value)}>
                    <For each={['skill', 'component', 'style', 'template']}>
                      {(k) => (
                        <option value={k} selected={k === curateKind()}>
                          {titleCase(k)}
                        </option>
                      )}
                    </For>
                  </select>
                  <Icon name="chevronDown" size={14} />
                </span>
              </label>
              <label class="repo-prop">
                <span class="repo-prop__label">Name</span>
                <input
                  type="text"
                  class="mono"
                  value={curateName()}
                  onInput={(ev) => setCurateName(ev.currentTarget.value)}
                  placeholder="my-entry"
                  required
                />
              </label>
            </div>
            <label class="repo-prop">
              <span class="repo-prop__label">Summary</span>
              <input
                type="text"
                value={curateSummary()}
                onInput={(ev) => setCurateSummary(ev.currentTarget.value)}
                placeholder="One line on what this entry is for"
              />
            </label>
            <div class="repo-prop">
              <span class="repo-prop__label">Tags</span>
              <TagInput label="Tags" tags={curateTags()} onChange={setCurateTags} />
            </div>
            <div class="repo-curate-sheet__actions">
              <Button type="submit" variant="obsidian" size="sm" disabled={curatingBusy() || !curateName().trim()}>
                {curatingBusy() ? 'Adding…' : 'Add to catalog'}
              </Button>
              <span class="dimtxt">Lands in Changes, ready for a pull request.</span>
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
                    <span class="dimtxt">
                      {item.kind} · {item.sourceName}
                    </span>
                  </div>
                  <Show when={item.description}>
                    <p class="mktrow__desc">{item.description}</p>
                  </Show>
                </div>
                <div class="mktrow__actions">
                  <Show when={props.canContribute}>
                    <Button size="sm" variant="ghost" disabled={curatingBusy()} onClick={() => openCurateForm(item)}>
                      <Icon name="plus" size={13} /> Add to catalog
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
/* Permissions (GitHub-native permissions & merge policy)                     */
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
