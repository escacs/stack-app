// Browse right-hand inspector: entry header with one consolidated `Import ▾`
// split menu (holding Import, Send to T3 thread, and Push to remote), underline
// Overview / Files tabs, compact two-column KeyValue facts, and the memoized
// entry doc or file viewer. Import plans always open in a dialog; the pinned
// bottom T3 tray is replaced by the `Send to T3 thread…` modal.
import '../styles/lazy/browse.css';
import type { JSX } from 'solid-js';
import { For, Show, Suspense, createEffect, createMemo, createSignal, lazy, on, onCleanup } from 'solid-js';
import { Portal } from 'solid-js/web';
import { errText, stackRun, type AppConfig } from '../bridge';
import { fmtBytes, pluralOf, rowState } from '../parse';
import {
  fromStackOut,
  destLabel,
  resolveDestination,
  showFileArgs,
  toShowDoc,
  toShowFile,
  type JsonEntry,
  type ShowFileJson,
  type ShowJson,
} from '../json';
import { clearEntryCache, entryBodyCache, entryDocCache, previewCache, previewKey, type CatalogIndex } from '../browseData';
import { authInfo, config, lock } from '../store';
import { fileCountLabel } from '../plan';
import { visibleTags } from '../tags';
import { remotesOf } from '../remotes';
import { t3Info } from '../t3';
import { useAction } from '../actions';
import { Modal } from '../dialog';
import { pushToast } from '../toast';
import { Alert, Button, CliErr, Empty, IconButton, LinkButton } from '../ui';
import { LABEL } from '../vocab';
import { Icon } from '../icons';
import { GithubAvatar, GithubHandle, slideIndicator } from '../layout';
import { Face, FileTree, IMG_RE, Markdown, Sprite, mimeFor } from '../site';
import { href } from '../router';

const T3Inject = lazy(() => import('./T3Inject').then((m) => ({ default: m.T3Inject })));
const RemotePush = lazy(() => import('./RemotePush').then((m) => ({ default: m.RemotePush })));

type Doc = ReturnType<typeof toShowDoc>;
type FileBody = ReturnType<typeof toShowFile>;

/** Image bytes as a data URL for a preview; undefined when the fetch failed. */
async function fetchImageUrl(c: AppConfig | null, id: string, file: string): Promise<string | null | undefined> {
  try {
    const out = await stackRun('show', showFileArgs(id, file), c?.project ?? '.', c?.stackPath);
    const b = toShowFile(fromStackOut<ShowFileJson>(out));
    return b.base64 ? `data:${mimeFor(file)};base64,${b.base64}` : null;
  } catch {
    return undefined;
  }
}

async function showFile(c: AppConfig | null, id: string, file: string): Promise<FileBody> {
  const out = await stackRun('show', showFileArgs(id, file), c?.project ?? '.', c?.stackPath);
  return toShowFile(fromStackOut<ShowFileJson>(out));
}

// Entry docs and file bodies already read, per stack checkout + project (both
// read-only stack answers), so going back to an entry is instant. A catalog
// refresh empties them (clearEntryCache).
const docCache = entryDocCache as { peek: (k: string) => Doc | undefined; has: (k: string) => boolean; get: (k: string, run: () => Promise<Doc>) => Promise<Doc>; clear: () => void };
const bodyCache = entryBodyCache as { peek: (k: string) => FileBody | undefined; has: (k: string) => boolean; get: (k: string, run: () => Promise<FileBody>) => Promise<FileBody>; clear: () => void };
export { clearEntryCache };

/** A cursor moving faster than this between entries waits for it to settle before asking the CLI. */
const DETAIL_SETTLE_MS = 120;

export function EntryPreview(props: {
  scenario: string;
  /** The open entry. */
  entry: JsonEntry;
  /** The route's open file, for the entry the route names. */
  file: string | null;
  /** project + stack checkout key: a change here refetches. */
  source: string;
  entries: JsonEntry[];
  index: CatalogIndex;
  entryHref: (id: string) => string;
  fileHref: (id: string, file: string) => string;
  /** Another operation is running. */
  busy: boolean;
  narrow: boolean;
  /** Returns to the list (kept for callers; the close button does the same). */
  onBack: () => void;
  /** Close the inspector pane. */
  onClose: () => void;
  onPlan: (e: JsonEntry) => void;
  onImported: () => void;
  onTagClick?: (tag: string) => void;
  /** Sliding out after it was closed (layout.tsx Presence). */
  leaving?: boolean;
}) {
  const [doc, setDoc] = createSignal<Doc | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [fileBody, setFileBody] = createSignal<FileBody | null>(null);
  const [fileNote, setFileNote] = createSignal<string | null>(null);
  const [previews, setPreviews] = createSignal<{ path: string; url: string }[]>([]);
  const [tab, setTab] = createSignal<'overview' | 'files'>('overview');
  const [menuOpen, setMenuOpen] = createSignal(false);
  const [t3ModalOpen, setT3ModalOpen] = createSignal(false);
  const [remoteModalOpen, setRemoteModalOpen] = createSignal(false);
  let menuWrap: HTMLDivElement | undefined;
  let menuBtn: HTMLButtonElement | undefined;
  let docGen = 0;
  let bodyGen = 0;
  let docTimer: ReturnType<typeof setTimeout> | undefined;
  let bodyTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => {
    clearTimeout(docTimer);
    clearTimeout(bodyTimer);
  });

  // Close the Import ▾ split menu on outside clicks or Escape.
  const closeMenu = (refocus = false): void => {
    setMenuOpen(false);
    if (refocus) menuBtn?.focus();
  };
  createEffect(() => {
    if (!menuOpen()) return;
    const onPointerDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (!menuWrap?.contains(t)) closeMenu(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        closeMenu(true);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey, true);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey, true);
    });
  });

  // When each kind of fetch was last asked for: a second ask this soon means the cursor is moving.
  const lastAsk = { doc: 0, body: 0 };
  const rapid = (k: 'doc' | 'body'): boolean => {
    const now = Date.now();
    const fast = now - lastAsk[k] < DETAIL_SETTLE_MS * 2;
    lastAsk[k] = now;
    return fast;
  };

  const id = () => props.entry?.id ?? '';
  const e = () => props.entry;
  const locked = createMemo(() => lock().rows.find((r) => r.id === id()) ?? null);
  const citedBy = createMemo((): string[] => props.index.citedBy.get(id()) ?? []);
  const requires = createMemo((): string[] => (e()?.requires ?? []).filter((x) => props.index.byId.has(x)));
  const related = createMemo((): string[] => (e()?.related ?? []).filter((x) => props.index.byId.has(x)));
  const totalSize = createMemo(() => doc()?.files.reduce((a, f) => a + f.size, 0) ?? 0);
  const remotes = createMemo(() => remotesOf(config()));
  const bodyPath = createMemo(() => props.file ?? e()?.doc.slice(id().length + 1) ?? null);
  const upstream = createMemo(() => {
    const s = doc()?.manifest['source'];
    return s && typeof s === 'object' ? (s as Record<string, unknown>) : null;
  });
  const upstreamUrl = (): string | null => {
    const u = upstream()?.['url'];
    return typeof u === 'string' ? u : null;
  };
  const tags = createMemo(() => visibleTags(e()?.tags, e()));
  const showFiles = () => tab() === 'files' || props.file !== null;
  /** The link names a file the entry does not have (the doc has loaded and does not list it). */
  const fileMissing = (): string | null => {
    const f = props.file;
    const d = doc();
    return f && d && !d.files.some((x) => x.path === f) ? f : null;
  };

  // Keep the command palette "Send to T3 thread" action live while an entry is open.
  useAction('send-thread', {
    title: () => (e() ? `Send ${e().name ?? e().id} to T3 thread` : null),
    run: () => setT3ModalOpen(true),
    reason: () => {
      if (!doc()?.committed) return 'Entry is not in the stack';
      return t3Info()?.t3Available ? null : 'T3 Code is not available';
    },
  });

  createEffect(
    on([id, () => props.file], ([, f]) => {
      setTab(f ? 'files' : 'overview');
      setMenuOpen(false);
    }),
  );

  // Close entry-scoped dialogs when switching to another entry.
  createEffect(
    on(id, () => {
      setT3ModalOpen(false);
      setRemoteModalOpen(false);
    }, { defer: true }),
  );

  // The doc and its image previews: only for this id and source, never for config edits.
  // A doc already read shows at once; a cursor walking the list with the detail
  // open only asks the CLI once it pauses on an entry.
  createEffect(
    on([id, () => props.source], ([entryId, source]) => {
      const c = config();
      const gen = ++docGen;
      clearTimeout(docTimer);
      setError(null);
      setPreviews([]);
      if (!entryId) return setDoc(null);
      const key = `${source}\n${entryId}`;
      const apply = (d: Doc): void => {
        if (gen !== docGen) return;
        setDoc(d);
        const imgs = d.files.filter((f) => IMG_RE.test(f.path)).slice(0, 4);
        void Promise.all(
          imgs.map((f) =>
            previewCache
              .load(previewKey(source, entryId, f.path), () => fetchImageUrl(c, entryId, f.path), () => gen === docGen)
              .then((url) => (url ? { path: f.path, url } : null)),
          ),
        ).then((got) => {
          if (gen === docGen) setPreviews(got.filter((g): g is { path: string; url: string } => g !== null));
        });
      };
      const known = docCache.peek(key);
      if (known) return apply(known);
      setDoc(null);
      const ask = (): void => {
        if (gen !== docGen) return;
        docCache
          .get(key, () => stackRun('show', [entryId, '--json'], c?.project ?? '.', c?.stackPath).then((out) => toShowDoc(fromStackOut<ShowJson>(out))))
          .then(apply, (err) => {
            if (gen === docGen) setError(errText(err));
          });
      };
      if (rapid('doc')) docTimer = setTimeout(ask, DETAIL_SETTLE_MS);
      else ask();
    }),
  );

  createEffect(
    on([bodyPath, id, () => props.source], ([p, entryId, source]) => {
      const gen = ++bodyGen;
      clearTimeout(bodyTimer);
      setFileNote(null);
      if (!p || !entryId) return setFileBody(null);
      const key = previewKey(source, entryId, p);
      const known = bodyCache.peek(key);
      if (known) return setFileBody(known);
      setFileBody(null);
      const c = config();
      const ask = (): void => {
        if (gen !== bodyGen) return;
        bodyCache.get(key, () => showFile(c, entryId, p)).then(
          (b) => {
            if (gen === bodyGen) setFileBody(b);
          },
          (err) => {
            if (gen === bodyGen) setFileNote(errText(err));
          },
        );
      };
      if (rapid('body')) bodyTimer = setTimeout(ask, DETAIL_SETTLE_MS);
      else ask();
    }),
  );

  const kvRow = (label: string, body: JSX.Element) => (
    <div class="epv__kv-row">
      <dt class="epv__kv-k">{label}</dt>
      <dd class="epv__kv-v">{body}</dd>
    </div>
  );

  const copyId = async (): Promise<void> => {
    const text = id();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ tone: 'success', title: 'Copied entry ID', description: text, ttl: 2500 });
    } catch {
      pushToast({ tone: 'info', title: 'Entry ID', description: text, ttl: 4000 });
    }
  };

  const fileView = (b: FileBody) => (
    <FileView body={b} entries={props.entries} entryId={id()} entryHref={props.entryHref} fileHref={props.fileHref} />
  );

  const available = () => !locked() && (doc()?.committed ?? e()?.committed ?? false);
  const committed = () => doc()?.committed ?? e()?.committed ?? false;
  const projectHref = () => href(props.scenario, 'project', ...id().split('/'));

  return (
    <section id={props.leaving ? undefined : 'entry-preview'} class="epv" tabindex="-1" aria-label="Entry details" data-leaving={props.leaving ? '' : undefined} inert={props.leaving || undefined}>
      <header class="epv__top">
        <div class="epv__top-bar">
          {/* On a compact window the inspector fills the workspace: Back returns to the list. */}
          <Show when={props.narrow}>
            <button type="button" class="details__back epv__backbtn" title="Back to the list (Esc)" aria-label="Back to the list" onClick={() => props.onBack()}>
              <Icon name="chevronLeft" size={16} />
            </button>
          </Show>
          <a class="epv__crumb" href={href(props.scenario, 'browse', pluralOf(e()?.kind ?? ''))}>
            {pluralOf(e()?.kind ?? '').replace(/^./, (c) => c.toUpperCase())}
          </a>
          <div class="epv__top-acts">
            <div class="epv__split" ref={menuWrap}>
              <Show
                when={available()}
                fallback={
                  <Show
                    when={locked()}
                    fallback={
                      <Button size="sm" variant="raised" class="epv__split-main" disabled title="Not committed in the stack checkout">
                        Not in stack
                      </Button>
                    }
                  >
                    {(l) => (
                      <LinkButton
                        size="sm"
                        variant="obsidian"
                        class="epv__split-main"
                        href={projectHref()}
                        title={`Imported at ${destLabel(l().path)}`}
                      >
                        <Icon name="check" size={13} />
                        {rowState(l()) === 'update' ? 'Update in project' : 'Open in project'}
                      </LinkButton>
                    )}
                  </Show>
                }
              >
                <Button
                  size="sm"
                  variant="obsidian"
                  class="epv__split-main"
                  disabled={props.busy}
                  title="Preview the import plan and choose where files land (i)"
                  onClick={() => props.onPlan(e())}
                >
                  {props.busy ? 'Working…' : LABEL.importAction}
                </Button>
              </Show>
              <button
                type="button"
                ref={menuBtn}
                class={`sa-button sa-button--${available() || locked() ? 'obsidian' : 'raised'} sa-button--sm epv__split-caret`}
                data-muted={available() || locked() ? undefined : ''}
                aria-label="More import actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen()}
                disabled={props.busy}
                title="Import, send to T3 thread, or push to remote"
                onClick={() => setMenuOpen((o) => !o)}
              >
                <Icon name="chevronDown" size={12} />
              </button>
              <Show when={menuOpen()}>
                <div class="epv__menu" role="menu" aria-label="Entry actions">
                  <Show
                    when={available()}
                    fallback={
                      <Show when={locked()}>
                        <a
                          class="epv__menuitem"
                          role="menuitem"
                          href={projectHref()}
                          onClick={() => closeMenu(false)}
                        >
                          <Icon name="check" size={13} />
                          <span>{rowState(locked()!) === 'update' ? 'Update in project' : 'Open in project'}</span>
                        </a>
                      </Show>
                    }
                  >
                    <button
                      type="button"
                      class="epv__menuitem"
                      role="menuitem"
                      disabled={props.busy}
                      onClick={() => {
                        closeMenu(false);
                        props.onPlan(e());
                      }}
                    >
                      <Icon name="download" size={13} />
                      <span>Import into project…</span>
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="epv__menuitem"
                    role="menuitem"
                    disabled={!committed() || props.busy}
                    title={!committed() ? 'Commit this entry in the stack first' : 'Inject or import this entry into a T3 Code thread'}
                    onClick={() => {
                      closeMenu(false);
                      setT3ModalOpen(true);
                    }}
                  >
                    <Icon name="arrowUpRight" size={13} />
                    <span>Send to T3 thread…</span>
                  </button>
                  <button
                    type="button"
                    class="epv__menuitem"
                    role="menuitem"
                    disabled={!committed() || props.busy || remotes().length === 0}
                    title={
                      !committed()
                        ? 'Commit this entry in the stack first'
                        : remotes().length === 0
                          ? 'Add a remote project in Settings to push entries'
                          : 'Copy this entry’s files to a saved remote project over SSH'
                    }
                    onClick={() => {
                      closeMenu(false);
                      setRemoteModalOpen(true);
                    }}
                  >
                    <Icon name="send" size={13} />
                    <span>Push to remote…</span>
                  </button>
                  <div class="epv__menusep" role="separator" />
                  <button
                    type="button"
                    class="epv__menuitem"
                    role="menuitem"
                    onClick={() => {
                      closeMenu(false);
                      void copyId();
                    }}
                  >
                    <Icon name="copy" size={13} />
                    <span>Copy entry ID</span>
                  </button>
                </div>
              </Show>
            </div>
            <IconButton label="Close details (Esc)" variant="ghost" class="epv__closebtn" onClick={() => props.onClose()}>
              <Icon name="x" size={14} />
            </IconButton>
          </div>
        </div>
        <div class="epv__titleblock">
          <h1 class="epv__title" id="stack-entry">
            <Show when={e()?.github?.[0]} fallback={<Sprite kind={e()?.kind ?? ''} origin={e()?.origin ?? ''} />}>
              {(gh) => <GithubAvatar login={gh()} size={24} />}
            </Show>
            <span class="epv__title-text">{e()?.name ?? id()}</span>
            <Show when={e()?.status && e().status !== 'stable'}>
              <Face status={e()?.status ?? ''} />
            </Show>
          </h1>
          <Show when={e()?.summary}>
            <p class="epv__summary">{e()?.summary}</p>
          </Show>
          <Show when={e()?.github?.length}>
            <p class="epv__github">
              <For each={e()?.github ?? []}>
                {(gh) => <GithubHandle login={gh} you={!!authInfo()?.login && authInfo()?.login?.toLowerCase() === gh.toLowerCase()} />}
              </For>
            </p>
          </Show>
        </div>
        <div class="epv__tabs" role="tablist" aria-label="Entry sections" ref={(el) => slideIndicator(el, '.epv__tab[data-active]')}>
          <button
            type="button"
            role="tab"
            class="epv__tab"
            aria-selected={!showFiles()}
            data-active={!showFiles() ? '' : undefined}
            onClick={() => {
              setTab('overview');
              // A file link keeps Files on screen; Overview leaves the file route too.
              if (props.file !== null) location.hash = props.entryHref(id());
            }}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            class="epv__tab"
            aria-selected={showFiles()}
            data-active={showFiles() ? '' : undefined}
            onClick={() => setTab('files')}
          >
            Files
            <Show when={doc()}>
              {(d) => <span class="epv__tab-n">{d().files.length}</span>}
            </Show>
          </button>
        </div>
      </header>

      <div class="epv__scroll" tabindex="-1">
        <div class="epv__inner">
          <Show when={error()}>{(msg) => <CliErr text={msg()} />}</Show>
          <Show when={!doc() && !error()}>
            <div class="epv__loading" role="status" aria-label={`Loading ${e()?.name ?? 'entry'}`}>
              <span class="skel skel--title" />
              <span class="skel skel--line" />
              <span class="skel skel--line skel--short" />
            </div>
          </Show>
          <Show when={doc()}>
            {(d) => (
              <>
                <Show when={!d().committed}>
                  <Alert tone="error">Not in the stack, so it can't be imported</Alert>
                </Show>

                <Show when={!showFiles()}>
                  <dl class="epv__kv">
                    <Show
                      when={available()}
                      fallback={
                        <Show when={locked()}>
                          {(l) => kvRow('Destination', <span class="fact__dest" title={l().path}>{destLabel(l().path)}</span>)}
                        </Show>
                      }
                    >
                      {kvRow('Destination', <span class="fact__dest" title="The import plan lets you pick another folder">{resolveDestination(e()).label}</span>)}
                    </Show>
                    <Show when={tags().length}>
                      {kvRow(
                        'Tags',
                        <div class="chips">
                          <For each={tags()}>
                            {(t) => (
                              <button
                                type="button"
                                class="chip-btn"
                                title={`Filter Browse by “${t}”`}
                                onClick={() => props.onTagClick?.(t)}
                              >
                                {t}
                              </button>
                            )}
                          </For>
                        </div>,
                      )}
                    </Show>
                    <Show when={requires().length}>
                      {kvRow(
                        'Requires',
                        <div class="rlinks">
                          <For each={requires()}>{(r) => <a href={props.entryHref(r)}>{props.index.byId.get(r)?.name ?? r}</a>}</For>
                        </div>,
                      )}
                    </Show>
                    <Show when={related().length}>
                      {kvRow(
                        'Related',
                        <div class="rlinks">
                          <For each={related()}>{(r) => <a href={props.entryHref(r)}>{props.index.byId.get(r)?.name ?? r}</a>}</For>
                        </div>,
                      )}
                    </Show>
                    <Show when={citedBy().length}>
                      {kvRow(
                        'Cited by',
                        <div class="rlinks">
                          <For each={citedBy()}>{(r) => <a href={props.entryHref(r)}>{props.index.byId.get(r)?.name ?? r}</a>}</For>
                        </div>,
                      )}
                    </Show>
                    <Show when={upstream()}>
                      {kvRow(
                        'Upstream',
                        <>
                          <Show when={upstreamUrl() && /^https?:/.test(upstreamUrl() as string)} fallback={upstreamUrl() ?? ''}>
                            <a href={upstreamUrl() as string} target="_blank" rel="noopener noreferrer">
                              {(upstreamUrl() as string).replace(/^https?:\/\/(www\.)?/, '')}
                            </a>
                          </Show>
                          <Show when={typeof upstream()?.['ref'] === 'string'}>
                            <span class="dim">{` @ ${String(upstream()?.['ref']).slice(0, 7)}`}</span>
                          </Show>
                          <Show when={typeof upstream()?.['license'] === 'string'}>
                            <span class="dim">{` · ${upstream()?.['license']}`}</span>
                          </Show>
                          <Show when={upstream()?.['modified']}>
                            <span class="dim"> · modified</span>
                          </Show>
                        </>,
                      )}
                    </Show>
                  </dl>
                  <Show when={bodyPath()}>
                    {(p) => (
                      <div class="doc-preview">
                        <p class="doc-preview__file">{p()}</p>
                        <Show when={fileNote()}>{(msg) => <CliErr text={msg()} />}</Show>
                        <Show when={fileBody()}>{(b) => fileView(b())}</Show>
                      </div>
                    )}
                  </Show>
                </Show>

                <Show when={showFiles()}>
                  <Show when={previews().length}>
                    <div class="epv__previews">
                      <div class="previews">
                        <For each={previews()}>
                          {(p) => (
                            <a href={props.fileHref(id(), p.path)}>
                              <img src={p.url} alt={p.path} decoding="async" loading="lazy" />
                            </a>
                          )}
                        </For>
                      </div>
                    </div>
                  </Show>
                  <p class="epv__filemeta">
                    {fileCountLabel(d().files.length)} · {fmtBytes(totalSize())}
                    <Show when={d().usage}> · {d().usage}</Show>
                  </p>
                  <div class="epv__files-split">
                    <aside class="epv__files-tree" aria-label="Entry files">
                      <Show when={d().files.length} fallback={<Empty>No files.</Empty>}>
                        <FileTree
                          files={d().files}
                          name={e()?.name ?? id()}
                          cur={bodyPath()}
                          sel={-1}
                          selBase={0}
                          fileHref={(p) => props.fileHref(id(), p)}
                          fmtSize={fmtBytes}
                        />
                      </Show>
                    </aside>
                    <div class="epv__files-body">
                      <Show
                        when={fileMissing()}
                        fallback={
                          <Show when={bodyPath()}>
                            {(p) => (
                              <>
                                <p class="doc-preview__file">{p()}</p>
                                <Show when={fileNote()}>{(msg) => <CliErr text={msg()} />}</Show>
                                <Show when={fileBody()}>{(b) => fileView(b())}</Show>
                              </>
                            )}
                          </Show>
                        }
                      >
                        {(f) => (
                          <Alert tone="info">
                            <b>{f()}</b> is not a file in {e()?.name ?? id()}. Pick one from the list, or{' '}
                            <a href={props.entryHref(id())}>open the overview</a>.
                          </Alert>
                        )}
                      </Show>
                    </div>
                  </div>
                </Show>
              </>
            )}
          </Show>
        </div>
      </div>

      {/* Send to T3 thread dialog (opened from the Import ▾ menu or command palette) */}
      <Show when={t3ModalOpen() && e() && committed()}>
        <Portal>
          <Modal onClose={() => setT3ModalOpen(false)}>
            <div class="sa-dialog__content epv__actdlg" role="dialog" aria-modal="true" aria-label="Send to T3 thread" tabindex="-1" data-modal-content>
              <div class="epv__actdlg-head">
                <h2 class="sa-dialog__title">Send {e().name ?? id()} to T3 thread</h2>
                <IconButton label="Close" variant="ghost" onClick={() => setT3ModalOpen(false)}>
                  <Icon name="x" size={14} />
                </IconButton>
              </div>
              <div class="epv__actdlg-body">
                <Suspense>
                  <T3Inject
                    entry={e()}
                    id={id()}
                    committed={committed()}
                    docText={doc()?.docBody || null}
                    onImported={() => props.onImported()}
                  />
                </Suspense>
              </div>
            </div>
          </Modal>
        </Portal>
      </Show>

      {/* Push to remote dialog (opened from the Import ▾ menu) */}
      <Show when={remoteModalOpen() && e() && committed()}>
        <Portal>
          <Modal onClose={() => setRemoteModalOpen(false)}>
            <div class="sa-dialog__content epv__actdlg" role="dialog" aria-modal="true" aria-label="Push to remote" tabindex="-1" data-modal-content>
              <div class="epv__actdlg-head">
                <h2 class="sa-dialog__title">Push {e().name ?? id()} to remote</h2>
                <IconButton label="Close" variant="ghost" onClick={() => setRemoteModalOpen(false)}>
                  <Icon name="x" size={14} />
                </IconButton>
              </div>
              <div class="epv__actdlg-body">
                <Suspense>
                  <RemotePush entryId={id()} disabled={props.busy} />
                </Suspense>
              </div>
            </div>
          </Modal>
        </Portal>
      </Show>
    </section>
  );
}

function FileView(props: {
  body: FileBody;
  entries: JsonEntry[];
  entryId: string;
  entryHref: (id: string) => string;
  fileHref: (id: string, file: string) => string;
}) {
  const b = () => props.body;
  return (
    <Show
      when={!b().base64}
      fallback={
        <div class="preview">
          <img src={`data:${mimeFor(b().file)};base64,${b().base64}`} alt={b().file} decoding="async" loading="lazy" />
        </div>
      }
    >
      <Show when={!b().binary} fallback={<Empty>binary {fmtBytes(b().size)} — open it from the checkout.</Empty>}>
        <Show when={b().markdown} fallback={<pre class="raw">{b().text}</pre>}>
          <Markdown
            text={b().text}
            entryId={props.entryId}
            file={b().file}
            entries={props.entries}
            entryHref={props.entryHref}
            fileHref={props.fileHref}
          />
        </Show>
      </Show>
    </Show>
  );
}
