// Browse: minimalist catalog list + right-hand inspector.
// One decoupled toolbar row sits above a dedicated `.browse__scroll` container
// (zero sticky compositing or mask-image inside the scroller). The catalog
// opens on folder cards, one per kind (Skills, Components, Styles, Templates,
// Workers, Libraries, Presets, ...); a card drills into its kind with a
// `Catalog / Skills` crumb. The Grid / List toggle switches to the flat list
// grouped under collapsible, counted kind headers, and a search always lists
// matches across every kind. Clicking a row opens the right details
// pane without hiding the list on wide viewports; Esc closes it. Import plans
// (single or batch) always open in a Modal dialog.
// Pure logic: ../browseData (routes, cache), ../browseList (filter, sort,
// match marks), ../plan (the plan tree).
import '../styles/lazy/browse.css';
import {
  For,
  Match,
  Show,
  Suspense,
  Switch,
  createEffect,
  createMemo,
  createSelector,
  createSignal,
  createUniqueId,
  lazy,
  on,
  onCleanup,
  onMount,
  untrack,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { errText, stackRun } from '../bridge';
import { href } from '../router';
import { Modal } from '../dialog';
import { KINDS, pluralOf, rowState } from '../parse';
import { moveSel } from '../onboard';
import { scrollByPage, scrollToTop } from '../smooth';
import {
  batchDest,
  batchSummary,
  defaultImportDest,
  fromStackOut,
  importArgs,
  importDestHint,
  needsImportDest,
  planBatch,
  previewFresh,
  type BatchCounts,
  type BatchPlan,
  type ImportJson,
  type JsonEntry,
} from '../json';
import { config, lock, refreshLock, refreshReport, stack } from '../store';
import { pullRepo, repoPulling } from '../repoSync';
import { t3Info } from '../t3';
import { isRemoteProject } from '../remotes';
import { allWorktreesLabel, importAcrossWorktrees, otherWorktrees, worktreeImportToast, type ImportScope, type ImportTarget } from '../worktreeImport';
import { branchInfo, refreshProjectBranches } from './project/WorkspaceTabs';
import { LABEL } from '../vocab';
import { Alert, Button, CliErr, IconButton, LinkButton, OverflowMenu, Picker, Segmented, TechDetails, type OverflowItem } from '../ui';
import { Icon, kindIcon } from '../icons';
import { CardGrid, Crumbs, FolderGrid, GithubAvatar, Presence, StateWord, ViewToggle, copyText, openContextMenu, type CardItem, type Crumb, type MenuItem } from '../layout';
import { Sprite } from '../site';
import { rovingBar } from '../roving';
import { REFRESH_VIEW, useAction } from '../actions';
import { BROWSE_TOGGLE_DETAILS } from '../nav';
import { modalOpen } from '../modal';
import { recordingShortcut } from '../shortcuts';
import { toastFailure, toastOutcome } from '../mutations';
import { pushToast } from '../toast';
import { batchOutcome, importOutcome } from '../undo';
import { mapPooled } from '../adopt';
import {
  buildIndex,
  CATALOG_FRESH_MS,
  catalogs,
  clearCatalogs,
  clearEntryCache,
  clearPreviews,
  loadCatalog,
  notImportedIds,
  pruneSelection,
  selectClick,
  refreshLine,
  resolveRoute,
  sameRoute,
  sourceKey,
  type CatalogIndex,
  type Route,
  librarySeg,
  upRoute,
} from '../browseData';
import {
  BROWSE_SORTS,
  CHIPS,
  chipCounts,
  filterEntries,
  indexOfEntry,
  inKind,
  inLibrary,
  matchesOutsideScope,
  searchEscape,
  searchPlaceholder,
  routeSelection,
  sortEntries,
  toggleChip,
  type ChipKey,
  type SortKey,
} from '../browseList';
import { collidingTargets, mergePlans, runnable, type Plan } from '../plan';
import { humanizeCliError, nameOf, oneSentence } from '../humanize';
import { clearListings, planImport } from '../planLoad';
import { readImportedAt, readViewMode, recordImported, writeViewMode, type ViewMode } from '../remember';
import { publishCatalog, publishQuery, publishScope } from '../catalog';
import { scoreEntries } from '../site';
import { placePicker } from '../menuPlace';
import { refreshErrorText, RefreshButton, type RefreshState } from './BrowseRefresh';
import { EntryRow } from './EntryRow';
import { FolderRow } from './FolderRow';
import {
  expandFolder,
  folderChecked,
  folderImport,
  folderKey,
  foldersTouched,
  folderSummary,
  listRows,
  memberCountLabel,
  rowIds,
  selectionLabel,
  stableRows,
  type Folder,
  type ListRow,
} from '../folders';
import type { PlanView } from './ImportPlan';
import { ensurePresets, presetCount } from '../presets';

const EntryPreview = lazy(() => import('./EntryPreview').then((m) => ({ default: m.EntryPreview })));
const ImportPlan = lazy(() => import('./ImportPlan').then((m) => ({ default: m.ImportPlan })));
const PresetList = lazy(() => import('./PresetList').then((m) => ({ default: m.PresetList })));

/** One planned batch import: '' dest means the CLI default. */
type BatchTarget = { id: string; dest: string };

/** A refused batch entry, with the same details as a failed single import. */
type BatchRefusal = { id: string; line: string; err: string };

type BatchState =
  | {
      phase: 'confirm';
      label: string;
      plan: BatchPlan;
      base: string;
      targets: BatchTarget[];
      per: Map<string, Plan>;
      errs: Map<string, string>;
      dests: Map<string, string>;
      skip: Set<string>;
      view: PlanView;
    }
  | { phase: 'running'; label: string; targets: BatchTarget[]; at: number; counts: BatchCounts; cancel: boolean }
  | { phase: 'done'; label: string; counts: BatchCounts; refusals: BatchRefusal[]; expanded: boolean };

type Single = { id: string; dest: string; view: PlanView; failure: string | null; running: boolean };

type KindSection = {
  kind: string;
  title: string;
  rows: ListRow[];
  /** Count of entries represented by this section (folders expand to their members). */
  count: number;
  collapsed: boolean;
  empty: boolean;
};

const batchConfirm = (b: BatchState | null) => (b?.phase === 'confirm' ? b : null);
const batchRunning = (b: BatchState | null) => (b?.phase === 'running' ? b : null);
const batchDone = (b: BatchState | null) => (b?.phase === 'done' ? b : null);
const batchBusyState = (b: BatchState | null): boolean => b?.phase === 'confirm' || b?.phase === 'running';

const runnableTargets = (b: Pick<Extract<BatchState, { phase: 'confirm' }>, 'targets' | 'per' | 'errs' | 'skip'>): BatchTarget[] =>
  runnable(b.targets, b.per, b.errs).filter((t) => !b.skip.has(t.id));

/** Display order for catalog kind sections (matches Browse minimalism spec). */
const KIND_ORDER: readonly string[] = ['skill', 'component', 'style', 'template', 'worker', 'library', 'system', 'asset'];

const kindTitle = (k: string): string => {
  const p = pluralOf(k);
  return p.charAt(0).toUpperCase() + p.slice(1);
};

let opsInFlight = 0;
const [opsBusy, setOpsBusy] = createSignal(false);
const beginOp = (): void => {
  opsInFlight += 1;
  setOpsBusy(true);
};
const endOp = (): void => {
  opsInFlight = Math.max(0, opsInFlight - 1);
  if (!opsInFlight) setOpsBusy(false);
};

const NARROW = '(max-width: 960.98px)';
const SINGLE_DEBOUNCE_MS = 350;
const SEARCH_DEBOUNCE_MS = 60;

export default function Browse(props: { scenario: string; segs: string[] }) {
  const [entries, setEntries] = createSignal<JsonEntry[]>([]);
  const [note, setNote] = createSignal<string | null>(null);
  const [loaded, setLoaded] = createSignal(false);
  const [q, setQ] = createSignal('');
  const [sort, setSort] = createSignal<SortKey>('name');
  const [chips, setChips] = createSignal<ReadonlySet<ChipKey>>(new Set<ChipKey>());
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set<string>());
  // The cursor is an entry id (or folder key), so filters and sorts keep it on the same row.
  const [curId, setCurId] = createSignal<string | null>(null);
  const [selected, setSelected] = createSignal<Set<string>>(new Set());
  const [batch, setBatch] = createSignal<BatchState | null>(null);
  const [single, setSingle] = createSignal<Single | null>(null);
  const [landed, setLanded] = createSignal<Set<string>>(new Set());
  const [rs, setRs] = createSignal<RefreshState | null>(null);
  const [narrow, setNarrow] = createSignal(typeof matchMedia === 'function' && matchMedia(NARROW).matches);
  const [announce, setAnnounce] = createSignal('');
  const [importedAt, setImportedAt] = createSignal<Map<string, number>>(new Map());
  // The cursor row is painted only once the keyboard moves it (not on first load, not after a click).
  const [kbdCursor, setKbdCursor] = createSignal(false);
  // Folder cards (one per kind) or the flat list, remembered per machine.
  const [view, setViewSignal] = createSignal<ViewMode>(readViewMode('browse'));
  const setView = (v: ViewMode): void => {
    setViewSignal(v);
    writeViewMode('browse', v);
  };
  let inputEl: HTMLInputElement | undefined;
  let listEl: HTMLDivElement | undefined;
  let listGen = 0;
  let qiGen = 0;
  let planGen = 0;
  let anchor: string | null = null;
  let keyboardNav = false;
  let scrollRaf = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let planTimer: ReturnType<typeof setTimeout> | undefined;
  let rsTimer: ReturnType<typeof setTimeout> | undefined;

  const clearSearchTimer = (): void => {
    if (searchTimer !== undefined) {
      clearTimeout(searchTimer);
      searchTimer = undefined;
    }
  };
  const clearPlanTimer = (): void => {
    if (planTimer !== undefined) {
      clearTimeout(planTimer);
      planTimer = undefined;
    }
  };
  const clearRsTimer = (): void => {
    if (rsTimer !== undefined) {
      clearTimeout(rsTimer);
      rsTimer = undefined;
    }
  };
  onCleanup(() => {
    clearSearchTimer();
    clearPlanTimer();
    clearRsTimer();
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    qiGen++;
    planGen++;
  });

  onMount(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(NARROW);
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    onCleanup(() => mq.removeEventListener('change', onChange));
  });

  const source = createMemo(() => sourceKey(config()));
  const project = (): string | null => config()?.project ?? null;
  createEffect(() => setImportedAt(readImportedAt(project())));
  const route = createMemo<Route>(() => resolveRoute(props.segs, entries()), { kind: 'home' }, { equals: sameRoute });
  const presetsMode = createMemo(() => route().kind === 'presets');
  const specialMode = presetsMode;
  const routeSel = createMemo(() => routeSelection(route(), entries()));
  const routeKey = createMemo(() => `${routeSel().kind ?? ''}|${routeSel().library ?? ''}|${routeSel().entryId ?? ''}`);
  const index = createMemo<CatalogIndex>(() => buildIndex(entries()));
  const openEntry = createMemo((): JsonEntry | null =>
    routeSel().entryId && !routeSel().missing ? (index().byId.get(routeSel().entryId as string) ?? null) : null,
  );
  const listKind = createMemo<string | null | undefined>(
    (prev) => (routeSel().entryId ? (prev === undefined ? (routeSel().kind ?? undefined) : prev) : routeSel().kind),
    undefined,
  );
  const listLibrary = createMemo<string | null>(
    (prev) => (routeSel().entryId ? (listKind() === 'component' ? prev : null) : routeSel().library),
    null,
  );
  const kind = (): string | null => listKind() ?? null;
  const library = (): string | null => (kind() === 'component' ? listLibrary() : null);

  createEffect(() => publishCatalog(entries()));
  createEffect(() => publishQuery(q()));
  onCleanup(() => publishQuery(''));
  createEffect(() =>
    publishScope(
      presetsMode()
        ? 'presets'
        : listKind() === undefined
          ? undefined
          : listKind()
            ? pluralOf(listKind() as string)
            : '',
    ),
  );
  createEffect(() => void ensurePresets(config()));
  onCleanup(() => publishScope(undefined));

  const searching = createMemo(() => q().trim().length > 0);

  // P1: Single memoized Set for imported ids + O(1) createSelector so lock/landed updates wake only flipped rows.
  const importedSet = createMemo(() => {
    const base = lock().rows;
    const extra = landed();
    const s = new Set<string>(extra);
    for (const r of base) s.add(r.id);
    return s;
  });
  const isImported = createSelector<Set<string>, string>(importedSet, (id, s) => s.has(id));
  const hasImported = (id: string): boolean => importedSet().has(id);

  const updatedSet = createMemo(() => {
    const s = new Set<string>();
    for (const r of lock().rows) {
      if (rowState(r) === 'update') s.add(r.id);
    }
    return s;
  });
  const hasUpdate = createSelector<Set<string>, string>(updatedSet, (id, s) => s.has(id));

  // Single-pass per-kind counts for the Kind filter menu & section headers.
  const allMatches = createMemo(() => (searching() ? scoreEntries(entries(), q()) : []));
  const catalogKindCounts = createMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries()) map.set(e.kind, (map.get(e.kind) ?? 0) + 1);
    return map;
  });
  const matchKindCounts = createMemo(() => {
    const map = new Map<string, number>();
    for (const e of allMatches()) map.set(e.kind, (map.get(e.kind) ?? 0) + 1);
    return map;
  });
  const presentKinds = createMemo(() => {
    const counts = catalogKindCounts();
    const ordered: string[] = [];
    for (const k of KIND_ORDER) if ((counts.get(k) ?? 0) > 0) ordered.push(k);
    for (const k of KINDS) if (!ordered.includes(k) && (counts.get(k) ?? 0) > 0) ordered.push(k);
    for (const k of counts.keys()) if (!ordered.includes(k)) ordered.push(k);
    return ordered;
  });

  const scoped = createMemo(() => (specialMode() ? [] : inLibrary(inKind(entries(), kind()), library())));
  const elsewhere = createMemo(() => matchesOutsideScope(allMatches(), kind(), library()));

  // P1.1: Never track importedSet() or importedAt() unless the active sort actually uses them.
  const base = createMemo(() => {
    if (searching()) return specialMode() ? [] : inLibrary(inKind(allMatches(), kind()), library());
    const s = sort();
    return sortEntries(
      scoped(),
      s,
      s === 'recent' ? importedAt() : undefined,
      s === 'installed' ? importedSet() : undefined,
    );
  });
  const visible = createMemo(() => filterEntries(base(), chips()));
  const counts = createMemo(() => chipCounts(base()));

  /**
   * When browsing All kinds or Components (not drilled into a library, not
   * searching), component libraries render as collapsible folder rows.
   */
  const useComponentFolders = createMemo(() => !specialMode() && !library() && !searching());

  /** The catalog root as folder cards: no kind, no search, no filter chips. */
  const gridMode = createMemo(() => view() === 'folders' && !specialMode() && !kind() && !library() && !searching() && chips().size === 0 && !routeSel().missing);
  /** Inside a kind or library the toggle stays put: Folders shows its entries as cards, List as rows. */
  const cardMode = createMemo(() => view() === 'folders' && !specialMode() && !!(kind() || library()) && !routeSel().missing);
  // Which way the list morphs: deeper (a folder opened) or back up.
  const depth = (): number => (library() ? 2 : kind() || presetsMode() ? 1 : 0);
  const drillKey = createMemo(() => `${presetsMode() ? 'presets' : (kind() ?? '')}|${library() ?? ''}|${gridMode() ? 'grid' : cardMode() ? 'cards' : 'list'}`);
  let lastDepth: number | null = null;
  const drill = createMemo<'in' | 'out' | 'none'>(() => {
    drillKey();
    const d = untrack(depth);
    const p = lastDepth;
    lastDepth = d;
    return p === null || p === d ? 'none' : d > p ? 'in' : 'out';
  });

  // Group visible entries under collapsible, counted kind headers (when not drilled into a single library).
  const sections = createMemo<KindSection[]>(() => {
    if (specialMode() || library() || gridMode()) return [];
    const vis = visible();
    const activeKind = kind();
    const byKind = new Map<string, JsonEntry[]>();
    for (const e of vis) {
      let bucket = byKind.get(e.kind);
      if (!bucket) {
        bucket = [];
        byKind.set(e.kind, bucket);
      }
      bucket.push(e);
    }
    const kindsToShow = activeKind ? [activeKind] : presentKinds();
    const col = collapsed();
    const isSearching = searching();
    const foldersOn = useComponentFolders();
    const out: KindSection[] = [];
    for (const k of kindsToShow) {
      const list = byKind.get(k) ?? [];
      if (!list.length && !isSearching && !activeKind) continue;
      const sectionRows = listRows(list, foldersOn && k === 'component');
      const isEmpty = list.length === 0;
      out.push({
        kind: k,
        title: kindTitle(k),
        rows: sectionRows,
        count: list.length,
        collapsed: isEmpty || (!activeKind && col.has(k)),
        empty: isEmpty,
      });
    }
    return out;
  });

  // Flat list of currently expanded rows (for keyboard nav, selection ranges, and stable row reuse).
  const rows = createMemo<ListRow[]>((prev) => {
    const next: ListRow[] = library()
      ? listRows(visible(), false)
      : sections().flatMap((sec) => (sec.collapsed ? [] : sec.rows));
    return stableRows(prev, next);
  }, []);

  const rowIndexByKey = createMemo(() => {
    const m = new Map<string, number>();
    const list = rows();
    for (let i = 0; i < list.length; i++) m.set(list[i].key, i);
    return m;
  });
  const folderRows = createMemo<Folder[]>(() => rows().flatMap((r) => (r.kind === 'folder' ? [r.folder] : [])));
  const selIdx = createMemo(() => {
    const key = curId();
    const i = key ? (rowIndexByKey().get(key) ?? -1) : -1;
    return i >= 0 ? i : rows().length ? 0 : -1;
  });

  // P1: O(1) selectors for cursor, selection, and open inspector entry.
  const isCursor = createSelector(selIdx);
  const isSelected = createSelector<Set<string>, string>(selected, (id, s) => s.has(id));
  const isOpenEntry = createSelector(() => openEntry()?.id ?? null);

  const cursorRow = (): ListRow | null => rows()[selIdx()] ?? null;
  const cursorEntry = (): JsonEntry | null => {
    const r = cursorRow();
    return r?.kind === 'entry' ? r.entry : null;
  };
  const cursorFolder = (): Folder | null => {
    const r = cursorRow();
    return r?.kind === 'folder' ? r.folder : null;
  };
  const openImport = createMemo(() => folderImport(visible(), hasImported));
  const targetEntry = (): JsonEntry | null => openEntry() ?? cursorEntry();
  const inspectedEntry = openEntry;
  const routeFile = (): string | null => {
    const r = route();
    return r.kind === 'entry' && r.id === openEntry()?.id ? r.file : null;
  };
  const filtering = () => chips().size > 0 || searching();

  const entryHref = (id: string): string => href(props.scenario, 'browse', ...id.split('/'));
  const kindHref = (k: string, lib: string | null = null): string =>
    k ? href(props.scenario, 'browse', pluralOf(k), ...(lib ? [librarySeg(lib)] : [])) : href(props.scenario, 'browse');
  const fileHref = (id: string, file: string): string =>
    href(props.scenario, 'browse', ...id.split('/'), ...file.split('/'));

  const importBusy = (): boolean => opsBusy() || batchBusyState(batch()) || !!single()?.running;

  const focusList = (): void => listEl?.focus({ preventScroll: true });
  const openDetail = (e: JsonEntry): void => {
    keyboardNav = false;
    setCurId(e.id);
    if (openEntry()?.id === e.id) return;
    location.hash = entryHref(e.id);
  };
  const closeDetail = (): void => {
    location.hash = kindHref(kind() ? (kind() as string) : '', library());
    focusList();
  };

  const toggleSection = (k: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  // ------------------------------------------------------------------ cursor

  const setCursor = (i: number): void => {
    const r = rows()[i];
    if (r) setCurId(r.key);
  };
  const moveTo = (i: number, how: 'follow' | 'extend' | 'add' | 'keep'): void => {
    const before = curKey();
    keyboardNav = true;
    setKbdCursor(true);
    setCursor(i);
    const to = rows()[i]?.key;
    if (to && how !== 'keep') {
      selectRow(to, how === 'follow' ? { shift: false, ctrl: false } : { shift: true, ctrl: how === 'add' }, before);
    }
    const e = cursorEntry();
    if (openEntry() && e && e.id !== openEntry()?.id) location.replace(entryHref(e.id));
  };
  const move = (delta: number, how: 'follow' | 'extend' | 'add' | 'keep' = 'follow'): void =>
    moveTo(moveSel(selIdx(), delta, rows().length), how);

  // P1.4: Only scrollIntoView on keyboard navigation, coalesced via requestAnimationFrame.
  createEffect(
    on(
      selIdx,
      (i) => {
        if (!keyboardNav || i < 0 || (narrow() && untrack(openEntry))) {
          keyboardNav = false;
          return;
        }
        keyboardNav = false;
        if (scrollRaf) cancelAnimationFrame(scrollRaf);
        scrollRaf = requestAnimationFrame(() => {
          scrollRaf = 0;
          document.getElementById(`opt-${i}`)?.scrollIntoView({ block: 'nearest' });
        });
      },
      { defer: true },
    ),
  );

  // One calm announcement per pause of the cursor, not one per keypress.
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => announceTimer && clearTimeout(announceTimer));
  createEffect(
    on(
      () => cursorRow()?.key ?? null,
      (id) => {
        if (announceTimer) clearTimeout(announceTimer);
        announceTimer = setTimeout(() => {
          const e = untrack(cursorEntry);
          const f = untrack(cursorFolder);
          const n = untrack(rows).length;
          if (id && f) return setAnnounce(`${f.name}, folder, ${f.members.length} components. ${untrack(selIdx) + 1} of ${n}.`);
          if (!id || !e) return setAnnounce('');
          setAnnounce(`${e.name}, ${e.kind}${hasImported(e.id) ? ', imported' : ''}. ${untrack(selIdx) + 1} of ${n}.`);
        }, 400);
      },
    ),
  );

  // ------------------------------------------------------------------ single import plan

  const entryOf = (id: string): JsonEntry | undefined => index().byId.get(id);

  async function loadSinglePlan(): Promise<void> {
    const s = single();
    const c = config();
    if (!s || !c?.project) return;
    const e = entryOf(s.id);
    const dest = s.dest.trim();
    if (e && needsImportDest(e) && !dest) {
      setSingle({ ...s, view: { phase: 'idle', text: 'Choose a folder inside the project to import into.' } });
      return;
    }
    const gen = ++planGen;
    const qgen = qiGen;
    setSingle({ ...s, view: { phase: 'loading' } });
    try {
      const plan = await planImport({ project: c.project, stackPath: c.stackPath }, s.id, dest);
      if (gen !== planGen || !previewFresh(qgen, qiGen)) return;
      setSingle((cur) => (cur && cur.id === s.id ? { ...cur, view: { phase: 'ready', plan } } : cur));
    } catch (err) {
      if (gen !== planGen || !previewFresh(qgen, qiGen)) return;
      setSingle((cur) => (cur && cur.id === s.id ? { ...cur, view: { phase: 'error', text: errText(err) } } : cur));
    }
  }

  function openPlan(e: JsonEntry, dest?: string): void {
    if (importBusy() || !config()?.project) return;
    if (hasImported(e.id) || !e.committed) return;
    if (batchDone(batch())) setBatch(null);
    clearPlanTimer();
    keyboardNav = false;
    setCurId(e.id);
    readyScope();
    setSingle({
      id: e.id,
      dest: dest ?? (needsImportDest(e) ? (importDestHint(e) ?? '') : ''),
      view: { phase: 'loading' },
      failure: null,
      running: false,
    });
    void loadSinglePlan();
  }

  const onSingleDest = (value: string): void => {
    const s = single();
    if (!s || s.running) return;
    setSingle({ ...s, dest: value, failure: null });
    clearPlanTimer();
    planTimer = setTimeout(() => void loadSinglePlan(), SINGLE_DEBOUNCE_MS);
  };

  function cancelSingle(refocus = true): void {
    clearPlanTimer();
    planGen++;
    setSingle(null);
    if (refocus) focusList();
  }

  async function confirmSingle(): Promise<void> {
    const s = single();
    const c = config();
    if (!s || !c?.project || s.running || opsBusy()) return;
    const e = entryOf(s.id);
    clearPlanTimer();
    planGen++;
    const gen = qiGen;
    setSingle({ ...s, running: true, failure: null });
    beginOp();
    try {
      const out = await stackRun('import', importArgs(s.id, s.dest), c.project, c.stackPath);
      if (!previewFresh(gen, qiGen)) return;
      const r = fromStackOut<ImportJson>(out);
      toastOutcome(importOutcome(r, s.id), { project: c.project, stackPath: c.stackPath });
      recordImported(c.project, r.imported.map((p) => p.id));
      setImportedAt(readImportedAt(c.project));
      await importIntoOtherWorktrees(c.stackPath, [{ id: s.id, dest: s.dest }]);
      setSingle(null);
      setSelected(new Set<string>());
      anchor = null;
      if (e) setLanded((prev) => new Set<string>(prev).add(s.id));
      await refreshLock();
      await refreshReport();
      setLanded(new Set<string>());
      if (!previewFresh(gen, qiGen)) return;
      void load();
      focusList();
    } catch (err) {
      toastFailure(`Could not import ${s.id}`, err);
      if (!previewFresh(gen, qiGen)) return;
      setSingle((cur) => (cur && cur.id === s.id ? { ...cur, running: false, failure: errText(err) } : cur));
      void loadSinglePlan();
    } finally {
      endOp();
    }
  }

  // Palette / shortcuts
  const importReason = (): string | null => {
    const e = targetEntry();
    if (!e) return 'Select an entry first (j / k)';
    if (hasImported(e.id)) return `${e.name} is already imported`;
    if (!e.committed) return `${e.name} is not in the stack`;
    return importBusy() ? 'Another operation is running' : null;
  };
  const planOpenFor = (id: string): boolean => single()?.id === id && single()?.view.phase !== 'error';
  const selectionReason = (): string | null => {
    if (importBusy()) return 'Another operation is running';
    if (batchConfirm(batch())) return 'The import plan is already open';
    const p = planBatch(selectionCandidates(), importedSet());
    return p.ready.length + p.needDest.length ? null : 'Nothing selected can be imported';
  };
  const actionName = (): string | null => {
    const e = targetEntry();
    return e ? e.name ?? e.id : null;
  };
  const folderTarget = (): Folder | null => (openEntry() ? null : cursorFolder());
  const folderReason = (f: Folder): string | null => {
    if (importBusy()) return 'Another operation is running';
    if (batchConfirm(batch())) return 'The import plan is already open';
    return folderImport(f.members, hasImported).reason;
  };
  useAction('import-selected', {
    guard: true,
    title: () =>
      batchSelected()
        ? `Import ${selected().size} selected`
        : folderTarget()
          ? `Import all ${folderTarget()?.name}`
          : actionName()
            ? `Import ${actionName()}`
            : null,
    run: () => {
      if (batchSelected()) return importSelection();
      const f = folderTarget();
      if (f) return importFolder(f);
      const e = targetEntry();
      if (e) openPlan(e);
    },
    reason: () => {
      if (batchSelected()) return selectionReason();
      const f = folderTarget();
      if (f) return folderReason(f);
      const e = targetEntry();
      return importReason() ?? (e && planOpenFor(e.id) ? 'The import plan is already open' : null);
    },
  });
  useAction('dry-run', {
    guard: true,
    title: () =>
      batchSelected()
        ? `Preview plan for ${selected().size} selected`
        : folderTarget()
          ? `Preview plan for all ${folderTarget()?.name}`
          : actionName()
            ? `Preview plan for ${actionName()}`
            : null,
    run: () => {
      if (batchSelected()) return importSelection();
      const f = folderTarget();
      if (f) return importFolder(f);
      const e = targetEntry();
      if (e) openPlan(e);
    },
    reason: () => {
      if (batchSelected()) return selectionReason();
      const f = folderTarget();
      if (f) return folderReason(f);
      const e = targetEntry();
      return importReason() ?? (e && planOpenFor(e.id) ? 'The import plan is already open' : null);
    },
  });
  useAction('browse-clear-filters', {
    run: () => clearFilters(),
    reason: () => (filtering() ? null : 'No filters are on'),
  });
  useAction('browse-cycle-sort', {
    run: () => {
      const idx = BROWSE_SORTS.findIndex((s) => s.key === sort());
      setSort(BROWSE_SORTS[(idx + 1) % BROWSE_SORTS.length].key);
    },
    reason: () => (searching() || specialMode() ? 'Sort is unavailable while searching' : null),
  });

  // ------------------------------------------------------------------ selection

  const canSelect = (): boolean => !batchBusyState(batch());

  const editSelection = (next: Set<string>): void => {
    if (!canSelect()) return;
    if (batchDone(batch())) setBatch(null);
    setSelected(next);
  };
  const rowMap = createMemo(() => new Map(rows().map((r) => [r.key, r])));
  const idsOfKey = (key: string): string[] => {
    const r = rowMap().get(key);
    return r ? rowIds(r) : [];
  };
  const curKey = (): string | null => cursorRow()?.key ?? null;
  const selectRow = (key: string, mods: { shift: boolean; ctrl: boolean }, cursor: string | null = curKey()): void => {
    if (!canSelect()) return;
    const next = selectClick(
      { selected: selected(), anchor },
      rows().map((r) => r.key),
      cursor,
      key,
      mods,
      idsOfKey,
    );
    anchor = next.anchor;
    editSelection(next.selected);
  };
  const selectAllNotImported = (): void => {
    if (!canSelect()) return;
    anchor = null;
    editSelection(new Set<string>(notImportedIds(visible(), importedSet())));
  };
  const clearSelection = (): void => {
    if (!canSelect()) return;
    anchor = null;
    editSelection(new Set<string>());
  };
  const batchSelected = (): boolean => selected().size > 1;

  const pickRow = (key: string, ev: MouseEvent): void => {
    if (ev.shiftKey) ev.preventDefault();
    keyboardNav = false;
    selectRow(key, { shift: ev.shiftKey, ctrl: ev.ctrlKey || ev.metaKey });
    setCurId(key);
    focusList();
  };
  const onRowPick = (e: JsonEntry, ev: MouseEvent): void => {
    if (!ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !batchSelected()) {
      openDetail(e);
      return;
    }
    pickRow(e.id, ev);
  };
  const onFolderPick = (f: Folder, ev: MouseEvent): void => {
    if (!ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !batchSelected()) {
      openFolder(f);
      return;
    }
    pickRow(folderKey(f.name), ev);
  };
  const selectionText = (): string =>
    selectionLabel(selected().size, useComponentFolders() ? foldersTouched(folderRows(), selected()) : 0);

  // ------------------------------------------------------------------ folders

  const openFolder = (f: Folder): void => {
    keyboardNav = false;
    setCurId(folderKey(f.name));
    location.hash = kindHref('component', f.name);
  };
  /** One level up: a library to its kind, a kind (or Presets) to the catalog's folders. */
  const upHref = (): string | null => {
    const up = upRoute(route());
    if (up?.kind === 'kind') return kindHref(up.kindSingular);
    if ((kind() || presetsMode()) && !routeSel().entryId) return kindHref('');
    return null;
  };
  const upOne = (): void => {
    const to = upHref();
    if (!to) return;
    location.hash = to;
    focusList();
  };
  const importFolder = (f: Folder): void => startBatch(`${f.name} library`, expandFolder(f));
  const importOpenFolder = (): void => {
    const lib = library();
    if (lib) importFolder({ name: lib, members: visible(), extends: null, isDefault: false });
  };

  // ------------------------------------------------------------------ batch import

  const confirmTargets = (plan: BatchPlan, base: string, dests: ReadonlyMap<string, string> = new Map()): BatchTarget[] =>
    [
      ...plan.ready.map((e) => ({ id: e.id, dest: '' })),
      ...(base.trim() ? plan.needDest.map((e) => ({ id: e.id, dest: batchDest(base, e.name) })) : []),
    ].map((t) => ({ id: t.id, dest: dests.get(t.id)?.trim() || t.dest }));
  const confirmSkipped = (plan: BatchPlan, base: string): number =>
    plan.already.length + plan.unimportable.length + (base.trim() ? 0 : plan.needDest.length);

  function startBatch(label: string, candidates: JsonEntry[]): void {
    if (importBusy()) return;
    const c = config();
    if (!c?.project || !candidates.length) return;
    clearPlanTimer();
    setSingle(null);
    const plan = planBatch(candidates, importedSet());
    if (candidates.length === 1) {
      const only = candidates[0];
      if (plan.ready.length === 1 || plan.needDest.length === 1) {
        openPlan(only);
        return;
      }
      setBatch({
        phase: 'done',
        label,
        counts: { imported: 0, already: plan.already.length, refused: 0, skipped: plan.unimportable.length, stopped: false },
        refusals: [],
        expanded: false,
      });
      return;
    }
    const base = batchBase(plan);
    const targets = confirmTargets(plan, base);
    readyScope();
    if (!targets.length) {
      setBatch({
        phase: 'done',
        label,
        counts: { imported: 0, already: plan.already.length, refused: 0, skipped: confirmSkipped(plan, base), stopped: false },
        refusals: [],
        expanded: false,
      });
      return;
    }
    const dests = new Map<string, string>();
    setBatch({
      phase: 'confirm',
      label,
      plan,
      base,
      targets,
      per: new Map(),
      errs: new Map(),
      dests,
      skip: new Set<string>(),
      view: { phase: 'loading' },
    });
    void loadBatchPlan(plan, base, ++planGen, qiGen, dests);
  }

  async function loadBatchPlan(
    plan: BatchPlan,
    base: string,
    gen: number,
    qgen: number,
    dests: Map<string, string>,
  ): Promise<void> {
    const c = config();
    if (!c?.project) return;
    const ctx = { project: c.project, stackPath: c.stackPath };
    const targets = confirmTargets(plan, base, dests);
    const per = new Map<string, Plan>();
    const errs = new Map<string, string>();
    await mapPooled(targets, 4, async (t) => {
      try {
        per.set(t.id, await planImport(ctx, t.id, t.dest));
      } catch (err) {
        errs.set(t.id, oneSentence(humanizeCliError(errText(err), { subject: t.id })));
      }
    });
    if (gen !== planGen || !previewFresh(qgen, qiGen)) return;
    const b = batchConfirm(batch());
    if (!b || b.plan !== plan || b.base !== base || b.dests !== dests) return;
    const merged = mergePlans(targets.map((t) => per.get(t.id)).filter((p): p is Plan => !!p));
    const skip = new Set(b.skip);
    for (const t of targets) {
      const p = per.get(t.id);
      if (p && collidingTargets(p).length) skip.add(t.id);
      else if (dests.has(t.id)) skip.delete(t.id);
    }
    setBatch({ ...b, targets, per, errs, skip, view: { phase: 'ready', plan: merged } });
  }

  const onBatchBase = (value: string): void => {
    const b = batchConfirm(batch());
    if (!b) return;
    const targets = confirmTargets(b.plan, value, b.dests);
    setBatch({ ...b, base: value, targets, per: new Map(), errs: new Map(), view: { phase: 'loading' } });
    clearPlanTimer();
    const gen = ++planGen;
    const qgen = qiGen;
    const plan = b.plan;
    const dests = b.dests;
    planTimer = setTimeout(() => void loadBatchPlan(plan, value, gen, qgen, dests), 400);
  };

  const onBatchEntryDest = (id: string, value: string): void => {
    const b = batchConfirm(batch());
    if (!b) return;
    const dests = new Map(b.dests).set(id, value);
    setBatch({ ...b, dests, targets: confirmTargets(b.plan, b.base, dests) });
    clearPlanTimer();
    const gen = ++planGen;
    const qgen = qiGen;
    const plan = b.plan;
    const base = b.base;
    planTimer = setTimeout(() => void loadBatchPlan(plan, base, gen, qgen, dests), 400);
  };
  const onBatchSkip = (id: string, skip: boolean): void => {
    const b = batchConfirm(batch());
    if (!b) return;
    const next = new Set(b.skip);
    if (skip) next.add(id);
    else next.delete(id);
    setBatch({ ...b, skip: next });
  };

  const cancelBatch = (): void => {
    const b = batch();
    if (b?.phase === 'confirm') {
      clearPlanTimer();
      planGen++;
      setBatch(null);
      focusList();
    } else if (b?.phase === 'running') {
      setBatch({ ...b, cancel: true });
    }
  };

  async function runBatch(): Promise<void> {
    const b = batchConfirm(batch());
    const c = config();
    if (!b || b.view.phase !== 'ready' || !c?.project || single()?.running || opsBusy()) return;
    const targets = runnableTargets(b);
    if (!targets.length) return;
    clearPlanTimer();
    planGen++;
    const gen = qiGen;
    beginOp();
    try {
      const counts: BatchCounts = {
        imported: 0,
        already: b.plan.already.length,
        refused: 0,
        skipped: confirmSkipped(b.plan, b.base) - b.plan.already.length + (b.targets.length - targets.length),
        stopped: false,
      };
      const refusals: BatchRefusal[] = [];
      const landedIds: string[] = [];
      const batchCtx = { project: c.project, stackPath: c.stackPath };
      const toastBatch = (): void => {
        if (landedIds.length || counts.refused || counts.stopped) {
          toastOutcome(
            batchOutcome({ imported: landedIds, already: counts.already, refused: counts.refused, stopped: counts.stopped }),
            batchCtx,
          );
        }
        if (landedIds.length) {
          recordImported(c.project, landedIds);
          setImportedAt(readImportedAt(c.project));
        }
      };
      let attempted = 0;
      const refreshAfterStale = async (): Promise<void> => {
        if (!attempted) return;
        toastBatch();
        await refreshLock();
        await refreshReport();
      };
      setBatch({ phase: 'running', label: b.label, targets, at: 0, counts, cancel: false });
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const cur = batchRunning(batch());
        if (!cur) {
          await refreshAfterStale();
          return;
        }
        if (cur.cancel) {
          counts.stopped = true;
          break;
        }
        setBatch({ ...cur, at: i });
        attempted++;
        try {
          const out = await stackRun('import', importArgs(t.id, t.dest), c.project, c.stackPath);
          if (!previewFresh(gen, qiGen)) {
            await refreshAfterStale();
            return;
          }
          const r = fromStackOut<ImportJson>(out);
          for (const p of r.imported) if (!landedIds.includes(p.id)) landedIds.push(p.id);
          if (r.imported.some((p) => p.id === t.id)) {
            counts.imported++;
            setLanded((prev) => new Set<string>(prev).add(t.id));
          } else if (r.already.includes(t.id)) {
            counts.already++;
          } else {
            counts.imported++;
            if (entryOf(t.id)) setLanded((prev) => new Set<string>(prev).add(t.id));
          }
        } catch (err) {
          if (!previewFresh(gen, qiGen)) {
            await refreshAfterStale();
            return;
          }
          counts.refused++;
          refusals.push({ id: t.id, line: oneSentence(humanizeCliError(errText(err), { subject: t.id })), err: errText(err) });
        }
      }
      if (!previewFresh(gen, qiGen)) {
        await refreshAfterStale();
        return;
      }
      await refreshLock();
      if (!previewFresh(gen, qiGen)) {
        await refreshReport();
        return;
      }
      setLanded(new Set<string>());
      await refreshReport();
      if (!previewFresh(gen, qiGen)) return;
      void load();
      setSelected(new Set<string>());
      anchor = null;
      toastBatch();
      const refused = new Set(refusals.map((x) => x.id));
      await importIntoOtherWorktrees(
        c.stackPath,
        targets.slice(0, attempted).filter((t) => !refused.has(t.id)).map((t) => ({ id: t.id, dest: t.dest })),
      );
      setBatch({ phase: 'done', label: b.label, counts, refusals, expanded: false });
      focusList();
    } finally {
      endOp();
    }
  }

  const selectionCandidates = (): JsonEntry[] => {
    const ids = selected();
    if (!ids.size) return [];
    const pos = new Map(visible().map((e, i) => [e.id, i]));
    return [...ids]
      .map((id) => index().byId.get(id))
      .filter((e): e is JsonEntry => !!e)
      .sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9) || a.id.localeCompare(b.id));
  };
  const importSelection = (): void => {
    const cands = selectionCandidates();
    if (!cands.length) {
      setSelected(new Set<string>());
      return;
    }
    startBatch(`${cands.length} selected`, cands);
  };

  const batchBase = (plan: BatchPlan): string =>
    plan.needDest.length && plan.needDest.every((e) => e.kind === 'component') ? 'src/components' : '';
  const scopeWord = (): string | null => (presetsMode() ? 'presets' : kind() ? pluralOf(kind() as string) : null);

  // ------------------------------------------------------------------ search, filters

  // Debounce non-empty typing slightly so rapid keystrokes never block the main thread; clear is instant.
  const onQueryInput = (value: string): void => {
    clearSearchTimer();
    if (!value) {
      setQ('');
      return;
    }
    searchTimer = setTimeout(() => {
      searchTimer = undefined;
      setQ(value);
    }, SEARCH_DEBOUNCE_MS);
  };
  const clearQuery = (): void => {
    clearSearchTimer();
    setQ('');
    if (inputEl) inputEl.value = '';
  };
  const clearFilters = (): void => {
    clearQuery();
    setChips(new Set<ChipKey>());
  };

  // Kind dropdown options & navigation.
  const kindValue = (): string => (presetsMode() ? 'presets' : kind() ?? '');
  const kindOptions = createMemo(() => {
    const isSearch = searching();
    const map = isSearch ? matchKindCounts() : catalogKindCounts();
    const total = isSearch ? allMatches().length : entries().length;
    const opts: { value: string; label: string; hint?: string }[] = [
      { value: '', label: 'All kinds', hint: loaded() ? String(total) : undefined },
    ];
    for (const k of presentKinds()) {
      opts.push({ value: k, label: kindTitle(k), hint: String(map.get(k) ?? 0) });
    }
    if (presetCount() > 0 || presetsMode()) {
      opts.push({ value: 'presets', label: 'Presets', hint: String(presetCount()) });
    }
    return opts;
  });
  const onKindChange = (value: string): void => {
    if (value === 'presets') {
      location.hash = href(props.scenario, 'browse', 'presets');
      return;
    }
    location.hash = kindHref(value);
  };

  // ------------------------------------------------------------------ catalog load / refresh

  async function load(
    opts?: { silent?: boolean; keepStale?: boolean; maxAge?: number },
  ): Promise<{ ok: true; count: number } | { ok: false; err: string } | null> {
    const c = config();
    const key = sourceKey(c);
    const gen = ++listGen;
    const cached = catalogs.get(key);
    if (cached) {
      setEntries(cached.entries);
      setLoaded(true);
    } else if (!opts?.keepStale) {
      setEntries([]);
      setLoaded(false);
      setNote(null);
    }
    try {
      const data = await loadCatalog(key, () => stackRun('list', ['--json'], c?.project ?? '.', c?.stackPath), { maxAge: opts?.maxAge });
      if (gen !== listGen) return null;
      setEntries(data.entries);
      setNote(null);
      return { ok: true, count: data.entries.length };
    } catch (err) {
      if (gen !== listGen) return null;
      const text = errText(err);
      if (!opts?.silent) setNote(text);
      return { ok: false, err: text };
    } finally {
      if (gen === listGen) setLoaded(true);
    }
  }

  async function refresh(): Promise<void> {
    if (rs()?.phase === 'working' || importBusy()) return;
    clearRsTimer();
    setRs({ phase: 'working' });
    clearCatalogs(sourceKey(config()));
    clearPreviews();
    clearEntryCache();
    clearListings();
    const r = await load({ silent: true, keepStale: true });
    if (!r) {
      setRs(null);
      return;
    }
    if (r.ok) {
      await refreshLock();
      const line = refreshLine(r.count);
      setRs({ phase: 'done', line });
      pushToast({ tone: 'success', title: 'Catalog refreshed', description: `${r.count} ${r.count === 1 ? 'entry' : 'entries'}`, ttl: 3000 });
      rsTimer = setTimeout(() => setRs(null), 8000);
    } else {
      setRs({ phase: 'error', err: r.err });
    }
  }

  async function copyCatalogPath(): Promise<void> {
    const p = stack()?.path ?? config()?.stackPath ?? '';
    if (!p) return;
    try {
      await navigator.clipboard.writeText(p);
      pushToast({ tone: 'success', title: 'Copied catalog path', description: p, ttl: 2500 });
    } catch {
      pushToast({ tone: 'info', title: 'Catalog path', description: p, ttl: 4000 });
    }
  }

  /** The toolbar ⋯: only what can run right now (OverflowMenu never lists a disabled row). */
  const catalogMenu = (): OverflowItem[] => {
    const out: OverflowItem[] = [];
    if (stack()?.valid && !importBusy() && !repoPulling()) {
      out.push({ key: 'pull', label: 'Pull latest from origin', onPick: () => void pullRepo() });
    }
    if (stack()?.path ?? config()?.stackPath) {
      out.push({ key: 'copy', label: 'Copy catalog path', onPick: () => void copyCatalogPath() });
    }
    return out;
  };

  // The shell's Refresh shortcut (App.tsx) reloads the catalog through the toolbar's own button logic.
  useAction(REFRESH_VIEW, { run: () => refresh() });

  // ⌘\ closes the open entry, or reopens the last one closed this way.
  let lastDetail: string | null = null;
  useAction(BROWSE_TOGGLE_DETAILS, {
    run: () => {
      if (openEntry()) {
        lastDetail = location.hash;
        closeDetail();
      } else if (lastDetail) {
        location.hash = lastDetail;
      }
    },
  });

  // ------------------------------------------------------------------ keys

  const canGoUp = (): boolean => !!upHref() && !single() && !batchBusyState(batch());
  const escape = (inPreview: boolean): void => {
    const b = batch();
    if (single() && !single()!.running) return cancelSingle();
    if (b?.phase === 'confirm' || b?.phase === 'running') return cancelBatch();
    if (b?.phase === 'done') {
      setBatch(null);
      return focusList();
    }
    if (openEntry()) return closeDetail();
    if (selected().size) return clearSelection();
    if (q()) return clearQuery();
    if (canGoUp()) return upOne();
    if (inPreview) return focusList();
  };

  onMount(() => {
    const onKey = (ev: KeyboardEvent) => {
      // The shell (App.tsx) or an open menu already took this key, a dialog
      // owns the keyboard, or Settings is recording a shortcut.
      if (ev.defaultPrevented || modalOpen() || recordingShortcut()) return;
      const t = ev.target as HTMLElement | null;
      if (t?.closest('[role="menu"], [role="listbox"]:not(#entry-list), .popover')) return;
      if (t && t !== inputEl && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (t === inputEl && !['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(ev.key)) return;
      if (t && ['BUTTON', 'A', 'SUMMARY'].includes(t.tagName) && (ev.key === 'Enter' || ev.key === ' ')) return;
      if (t?.closest('.plan, .review')) return;
      if (ev.shiftKey && !ev.altKey && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key) && t !== inputEl) {
        ev.preventDefault();
        const how = ev.ctrlKey || ev.metaKey ? 'add' : 'extend';
        if (ev.key === 'Home') moveTo(rows().length ? 0 : -1, how);
        else if (ev.key === 'End') moveTo(rows().length - 1, how);
        else move(ev.key === 'ArrowDown' ? 1 : -1, how);
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && t !== inputEl) {
        ev.preventDefault();
        move(ev.key === 'ArrowDown' ? 1 : -1, 'keep');
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'a' && t !== inputEl && visible().length) {
        ev.preventDefault();
        selectAllNotImported();
        return;
      }
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key === 'ArrowLeft' && t !== inputEl) {
        if (openEntry()) {
          ev.preventDefault();
          closeDetail();
          return;
        }
        if (canGoUp()) {
          ev.preventDefault();
          upOne();
          return;
        }
      }
      if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.isComposing) return;
      switch (ev.key) {
        case 'Backspace':
          if (t !== inputEl && canGoUp()) {
            ev.preventDefault();
            upOne();
          }
          return;
        case 'ArrowDown':
          ev.preventDefault();
          move(1);
          return;
        case 'ArrowUp':
          ev.preventDefault();
          move(-1);
          return;
        case 'Home':
        case 'End':
          if (t === inputEl) return;
          ev.preventDefault();
          moveTo(ev.key === 'Home' ? (rows().length ? 0 : -1) : rows().length - 1, 'follow');
          return;
        case 'Enter': {
          const e = cursorEntry();
          const f = cursorFolder();
          if (e || f) {
            ev.preventDefault();
            if (t === inputEl) inputEl?.blur();
            if (f) openFolder(f);
            else if (e) openDetail(e);
          }
          return;
        }
        case 'Escape':
          ev.preventDefault();
          if (t === inputEl) {
            if (searchEscape(inputEl?.value ?? '') === 'clear') clearQuery();
            else {
              inputEl?.blur();
              focusList();
            }
            return;
          }
          escape(!!t?.closest('#entry-preview'));
          return;
      }
      if (ev.key === 'j' || ev.key === 'k') {
        ev.preventDefault();
        move(ev.key === 'j' ? 1 : -1);
        return;
      }
      if (ev.key === 'o') {
        const e = cursorEntry();
        const f = cursorFolder();
        if (f) {
          ev.preventDefault();
          openFolder(f);
          return;
        }
        if (e) {
          ev.preventDefault();
          openDetail(e);
          return;
        }
      }
      if (ev.key === 'i') {
        if (batchSelected()) {
          ev.preventDefault();
          if (!selectionReason()) importSelection();
          return;
        }
        const f = folderTarget();
        if (f) {
          ev.preventDefault();
          if (!folderReason(f)) importFolder(f);
          return;
        }
        const e = targetEntry();
        if (e) {
          ev.preventDefault();
          openPlan(e);
          return;
        }
      }
      if (ev.key === 'a') {
        if (visible().length) {
          ev.preventDefault();
          selectAllNotImported();
          return;
        }
      }
      if (ev.key === ' ') {
        ev.preventDefault();
        const key = curKey();
        if (key) selectRow(key, { shift: false, ctrl: true });
        else {
          const scroller = document.querySelector<HTMLElement>('.browse__scroll');
          scrollByPage((scroller?.clientHeight ?? window.innerHeight) * 0.8, scroller);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  // ------------------------------------------------------------------ effects

  createEffect(() => {
    source();
    untrack(() => void load({ maxAge: CATALOG_FRESH_MS }));
  });

  let leftFolder: string | null = null;
  const clearOpState = (keepSelection = false): void => {
    qiGen++;
    planGen++;
    clearPlanTimer();
    setSingle(null);
    if (!keepSelection) {
      anchor = null;
      setSelected(new Set<string>());
    }
    setBatch(null);
    setLanded(new Set<string>());
  };

  createEffect(
    on([routeKey, loaded], ([, isLoaded], prev) => {
      if (!isLoaded) return;
      untrack(() => {
        const rsel = routeSel();
        if (prev && prev[0] !== routeKey()) {
          clearOpState(true);
          if (narrow()) scrollToTop();
        }
        if (rsel.entryId) {
          if (indexOfEntry(visible(), rsel.entryId) < 0) clearFilters();
          keyboardNav = false;
          setCurId(rsel.entryId);
        }
        if (leftFolder && !rsel.library && !rsel.entryId && rsel.kind === 'component') {
          keyboardNav = false;
          setCurId(folderKey(leftFolder));
        }
        leftFolder = rsel.library ?? (rsel.entryId ? leftFolder : null);
        if (!prev || prev[0] !== routeKey()) queueMicrotask(() => listEl?.focus({ preventScroll: true }));
      });
    }),
  );

  createEffect(
    on(
      () => config()?.project ?? null,
      () => {
        untrack(() => clearOpState());
        clearRsTimer();
        setRs(null);
      },
      { defer: true },
    ),
  );

  createEffect(
    on(
      q,
      () => {
        keyboardNav = false;
        setCurId(null);
        anchor = null;
        if (untrack(selected).size) setSelected(new Set<string>());
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      () => `${kind() ?? ''}|${library() ?? ''}`,
      () => {
        anchor = null;
        setSelected(new Set<string>());
      },
      { defer: true },
    ),
  );
  createEffect(on(visible, (v) => setSelected((prev) => pruneSelection(prev, v.map((e) => e.id))), { defer: true }));
  onCleanup(() => {
    anchor = null;
    setSelected(new Set<string>());
  });

  // ------------------------------------------------------------------ plan dialogs

  const targetBranch = (): string =>
    t3Info()?.worktrees.find((w) => w.isCurrent)?.branch ?? branchInfo()?.worktrees.find((w) => w.isCurrent)?.branch ?? 'project';

  // Import into every checked-out worktree (issue #36): plain git and T3 Code
  // worktrees alike. The plan asks once; the open worktree imports first.
  const [scope, setScope] = createSignal<ImportScope>('current');
  const others = createMemo(() => {
    const p = config()?.project;
    if (!p || isRemoteProject(p)) return [];
    return otherWorktrees(branchInfo()?.worktrees ?? t3Info()?.worktrees ?? [], p);
  });
  /** A new plan starts on this worktree only and re-reads the worktree list. */
  function readyScope(): void {
    setScope('current');
    const p = config()?.project;
    if (p && !isRemoteProject(p)) void refreshProjectBranches(p);
  }
  async function importIntoOtherWorktrees(stackPath: string | null, list: ImportTarget[]): Promise<void> {
    const wts = others();
    if (scope() !== 'all' || !wts.length || !list.length) return;
    const summary = await importAcrossWorktrees(wts, list, (dir, args) => stackRun('import', args, dir, stackPath));
    pushToast(worktreeImportToast(summary));
  }
  const scopeNode = () => (
    <Show when={others().length}>
      <div class="plan__dest">
        <span class="plan__dest-label">Import into</span>
        <Segmented
          label="Import into"
          value={scope()}
          options={[
            { value: 'current', label: `This worktree (${targetBranch()})` },
            { value: 'all', label: allWorktreesLabel(others().length), title: 'Every checked-out worktree of this repository, T3 Code ones included' },
          ]}
          onChange={setScope}
        />
      </div>
    </Show>
  );

  const entryPlanNode = () => {
    const s = single();
    const e = s ? entryOf(s.id) : undefined;
    if (!s || !e) return null;
    const ent = e;
    return (
      <Suspense>
        <ImportPlan
          title={LABEL.importPlan}
          subject={`${e.name} · ${LABEL.importInto(targetBranch())}`}
          view={s.view}
          dest={{ value: s.dest, placeholder: ent ? defaultImportDest(ent) : '', required: !!ent && needsImportDest(ent), onInput: onSingleDest }}
          confirmLabel="Import"
          busy={s.running}
          failure={s.failure}
          onConfirm={() => void confirmSingle()}
          onCancel={() => cancelSingle()}
        >
          {scopeNode()}
        </ImportPlan>
      </Suspense>
    );
  };

  const batchPlanNode = () => {
    const b = batchConfirm(batch());
    if (!b) return null;
    const uncovered = b.base.trim() ? 0 : b.plan.needDest.length;
    return (
      <Suspense>
      <ImportPlan
        title={LABEL.importPlan}
        subject={LABEL.importInto(targetBranch())}
        view={b.view}
        confirmLabel="Import"
        counted
        already={b.plan.already}
        resolve={{ dests: b.dests, skipped: b.skip, editable: (id) => b.targets.some((t) => t.id === id), onDest: onBatchEntryDest, onSkip: onBatchSkip }}
        busy={false}
        skipColliding
        blocked={null}
        onConfirm={() => void runBatch()}
        onCancel={cancelBatch}
      >
        <Show when={b.plan.needDest.length > 0}>
          <label class="plan__dest">
            <span class="plan__dest-label">Folder for entries that need one</span>
            <input
              type="text"
              value={b.base}
              placeholder="src/components"
              spellcheck={false}
              autocomplete="off"
              aria-label="Shared destination folder for entries that need one; each lands in its own folder inside it"
              onInput={(ev) => onBatchBase(ev.currentTarget.value)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter') {
                  ev.preventDefault();
                  void runBatch();
                }
              }}
            />
          </label>
          <Show when={uncovered}>
            <Alert tone="warning" class="plan__note">
              {uncovered} {uncovered === 1 ? 'entry needs' : 'entries need'} a folder and will be skipped without one.
            </Alert>
          </Show>
        </Show>
        <Show when={b.errs.size}>
          <ul class="plan__skips">
            <For each={[...b.errs]}>{([id, why]) => <li><b>{nameOf(id)}</b> will be skipped: {why}</li>}</For>
          </ul>
        </Show>
        <Show when={b.plan.unimportable.length}>
          <Alert tone="warning" class="plan__note">Not in the stack, skipped: {b.plan.unimportable.join(', ')}.</Alert>
        </Show>
        {scopeNode()}
      </ImportPlan>
      </Suspense>
    );
  };

  const copyLabelled = async (title: string, text: string): Promise<void> => {
    const ok = await copyText(text);
    pushToast({ tone: ok ? 'success' : 'info', title: ok ? `Copied ${title.toLowerCase()}` : title, description: text, ttl: 2500 });
  };
  // Right-click on a catalog entry: open it, import it (when it can be), copy its id.
  const entryMenu = (e: JsonEntry): MenuItem[] => [
    { key: 'open', label: 'Open details', icon: 'chevronRight', onPick: () => openDetail(e) },
    ...(!hasImported(e.id) && e.committed ? [{ key: 'import', label: 'Import…', icon: 'download' as const, disabled: importBusy(), onPick: () => openPlan(e) }] : []),
    ...(hasImported(e.id) ? [{ key: 'project', label: 'Open in project', icon: 'folder' as const, onPick: () => (location.hash = href(props.scenario, 'project', ...e.id.split('/'))) }] : []),
    { key: 'sep', separator: true },
    { key: 'copy', label: 'Copy ID', icon: 'copy', onPick: () => void copyLabelled('Entry ID', e.id) },
  ];
  const folderMenu = (f: Folder): MenuItem[] => {
    const imp = folderImport(f.members, hasImported);
    return [
      { key: 'open', label: 'Open folder', icon: 'folder', onPick: () => openFolder(f) },
      ...(imp.state !== 'imported' && imp.state !== 'none' ? [{ key: 'import', label: 'Import all…', icon: 'download' as const, disabled: importBusy(), onPick: () => importFolder(f) }] : []),
      { key: 'sep', separator: true },
      { key: 'copy', label: 'Copy ID', icon: 'copy', onPick: () => void copyLabelled('Library ID', f.name) },
    ];
  };
  const entryLead = (e: JsonEntry, size: number) => (
    <Show when={e.github?.[0]} fallback={<Sprite kind={e.kind} origin={e.origin} />}>
      {(gh) => <GithubAvatar login={gh()} size={size} />}
    </Show>
  );
  // A kind or library in the Folders view: the same rows as cards.
  const entryCards = (): CardItem[] =>
    rows().map((r): CardItem => {
      if (r.kind === 'folder') {
        const f = r.folder;
        const imp = folderImport(f.members, hasImported);
        return {
          key: r.key,
          icon: 'folder',
          name: f.name,
          sub: memberCountLabel(f.members.length),
          desc: folderSummary(f) || undefined,
          state: imp.state === 'imported' ? <StateWord tone="success">Imported</StateWord> : undefined,
          action:
            imp.state !== 'imported' && imp.state !== 'none' ? (
              <Button size="sm" variant="ghost" disabled={importBusy()} title={imp.reason ?? `Import its ${imp.ready.length} components`} onClick={() => importFolder(f)}>
                Import all
              </Button>
            ) : undefined,
          onOpen: () => openFolder(f),
          title: `${f.name} library · ${memberCountLabel(f.members.length)}`,
          onContextMenu: (ev) => openContextMenu(ev, folderMenu(f), `Library ${f.name}`),
        };
      }
      const e = r.entry;
      const imported = hasImported(e.id);
      const upd = hasUpdate(e.id);
      return {
        key: r.key,
        lead: entryLead(e, 32),
        name: e.name ?? e.id,
        sub: e.github?.[0] ? `@${e.github[0]}` : e.status && e.status !== 'stable' ? e.status : undefined,
        desc: e.summary,
        state: imported ? <StateWord tone={upd ? 'warning' : 'success'}>{upd ? 'Update' : 'Imported'}</StateWord> : !e.committed ? <StateWord tone="warning">Not committed</StateWord> : undefined,
        action:
          !imported && e.committed ? (
            <Button size="sm" variant="ghost" disabled={importBusy()} aria-label={`Import ${e.name ?? e.id}`} onClick={() => openPlan(e)}>
              Import
            </Button>
          ) : undefined,
        selected: isOpenEntry(e.id),
        href: entryHref(e.id),
        title: [e.id, e.summary].filter(Boolean).join(' · '),
        onContextMenu: (ev) => openContextMenu(ev, entryMenu(e), `Entry ${e.id}`),
      };
    });

  // Render one row (EntryRow or FolderRow) with its flat listbox index.
  const renderRow = (r: ListRow) => {
    const idx = () => rowIndexByKey().get(r.key) ?? 0;
    return r.kind === 'folder' ? (
      <FolderRow
        folder={r.folder}
        id={`opt-${idx()}`}
        index={idx()}
        total={rows().length}
        cursor={isCursor(idx())}
        selected={folderChecked(r.folder, selected())}
        imp={folderImport(r.folder.members, hasImported)}
        busy={importBusy()}
        onPick={(ev) => onFolderPick(r.folder, ev)}
        onOpen={() => openFolder(r.folder)}
        onImport={() => importFolder(r.folder)}
        onContextMenu={(ev) => openContextMenu(ev, folderMenu(r.folder), `Library ${r.folder.name}`)}
      />
    ) : (
      <EntryRow
        e={r.entry}
        id={`opt-${idx()}`}
        index={idx()}
        total={rows().length}
        cursor={isCursor(idx())}
        active={isOpenEntry(r.entry.id)}
        selected={isSelected(r.entry.id)}
        query={q()}
        showId={false}
        inLibrary={!!library()}
        imported={isImported(r.entry.id)}
        hasUpdate={hasUpdate(r.entry.id)}
        busy={importBusy()}
        onPick={(ev) => onRowPick(r.entry, ev)}
        onOpen={() => openDetail(r.entry)}
        onImport={() => openPlan(r.entry)}
        onContextMenu={(ev) => openContextMenu(ev, entryMenu(r.entry), `Entry ${r.entry.id}`)}
      />
    );
  };

  // Where the list is (`Catalog / Skills`); the back arrow stays while an entry is open, so the crumbs never shift.
  const backHref = (): string | null => (library() ? kindHref('component') : kind() || presetsMode() ? kindHref('') : null);
  const browseCrumbs = (): Crumb[] => {
    const root: Crumb = { label: 'Catalog', href: kindHref('') };
    if (presetsMode()) return [root, { label: 'Presets', count: loaded() ? presetCount() : null }];
    if (library()) return [root, { label: 'Components', href: kindHref('component') }, { label: library() as string, count: visible().length }];
    if (kind()) return [root, { label: kindTitle(kind() as string), count: loaded() ? (catalogKindCounts().get(kind() as string) ?? 0) : null }];
    return [{ label: 'Catalog', count: loaded() ? entries().length : null }];
  };
  const crumbsNode = () => (
    <Crumbs
      label="Catalog path"
      items={browseCrumbs()}
      back={backHref() ? { label: library() ? 'Back to Components' : 'Back to all kinds', href: backHref() as string, onClick: () => focusList() } : undefined}
    />
  );
  const viewToggle = () => (
    <ViewToggle
      label="Show the catalog as"
      value={view()}
      onChange={setView}
      options={[
        { value: 'folders', label: 'Folders', icon: 'grid' },
        { value: 'list', label: 'List', icon: 'list' },
      ]}
    />
  );
  // Imported entries per kind, for the folder cards' quiet line.
  const importedByKind = createMemo(() => {
    const m = new Map<string, number>();
    const imp = importedSet();
    for (const e of entries()) if (imp.has(e.id)) m.set(e.kind, (m.get(e.kind) ?? 0) + 1);
    return m;
  });
  const kindCardMeta = (k: string): string => {
    const n = catalogKindCounts().get(k) ?? 0;
    const imp = importedByKind().get(k) ?? 0;
    return `${n} ${n === 1 ? 'entry' : 'entries'}${imp ? ` · ${imp} imported` : ''}`;
  };
  const folderCards = () => (
    <section class="fsection" aria-label="Catalog folders">
      <div class="fsection__head">
        <span class="fsection__label">Folders</span>
        <span class="section__count">{presentKinds().length + (presetCount() > 0 ? 1 : 0)}</span>
      </div>
      <FolderGrid
        label="Catalog folders"
        items={[
          ...presentKinds().map((k) => ({
            key: k,
            label: kindTitle(k),
            icon: kindIcon(k),
            href: kindHref(k),
            meta: kindCardMeta(k),
            onContextMenu: (ev: MouseEvent) =>
              openContextMenu(ev, [
                { key: 'open', label: 'Open folder', icon: 'folder', onPick: () => (location.hash = kindHref(k)) },
                { key: 'copy', label: 'Copy ID', icon: 'copy', onPick: () => void copyLabelled('Kind', pluralOf(k)) },
              ]),
          })),
          ...(presetCount() > 0
            ? [{ key: 'presets', label: 'Presets', icon: 'box' as const, href: href(props.scenario, 'browse', 'presets'), meta: `${presetCount()} ${presetCount() === 1 ? 'preset' : 'presets'}` }]
            : []),
        ]}
      />
    </section>
  );

  // ------------------------------------------------------------------ view

  return (
    <div
      class="browse"
      data-narrow={narrow() ? '' : undefined}
      data-open={openEntry() ? '' : undefined}
    >
      <p class="visually-hidden" role="status" aria-live="polite">{announce()}</p>
      <p class="visually-hidden" role="status" aria-live="polite">{rs()?.phase === 'done' ? (rs() as { line: string }).line : ''}</p>

      <div class="browse__list">
        {/* P0.4: Decoupled flex:none single toolbar row above `.browse__scroll` */}
        <header class="browse__head" role="toolbar" aria-label="Catalog toolbar" ref={rovingBar}>
          <Switch>
            {/* Running batch replaces toolbar controls in place (same single-row height) */}
            <Match when={batchRunning(batch())}>
              {(b) => (
                <div class="browse__bar browse__bar--replace">
                  <span class="browse__selcount" role="status">
                    {`${b().label}: importing ${b().targets[b().at]?.id ?? ''} (${b().at + 1} of ${b().targets.length})`}
                  </span>
                  <Button size="sm" title="Stop after the current entry" onClick={cancelBatch}>
                    Cancel
                  </Button>
                </div>
              )}
            </Match>

            {/* 2+ selected rows replace toolbar controls in place */}
            <Match when={batchSelected() && !specialMode()}>
              <div class="browse__bar browse__bar--replace" role="group" aria-label="Selection actions">
                <span class="browse__selcount" role="status">{selectionText()}</span>
                <Button
                  size="sm"
                  variant="obsidian"
                  disabled={!!selectionReason()}
                  title={selectionReason() ?? `Review the Import plan for the ${selected().size} selected entries, then import them (i)`}
                  onClick={importSelection}
                >
                  {`Import ${selected().size}`}
                </Button>
                <Button size="sm" variant="ghost" title="Clear the selection (Esc)" onClick={clearSelection}>
                  Clear
                </Button>
              </div>
            </Match>

            {/* Component library drill-in breadcrumb replaces the title/tabs in the same single row */}
            <Match when={library() && !specialMode() && !routeSel().missing}>
              <div class="browse__bar">
                {crumbsNode()}
                <div class="browse__controls">
                  <div class="browse__search">
                    <Icon name="search" size={14} />
                    <input
                      id="q"
                      ref={inputEl}
                      type="text"
                      role="searchbox"
                      aria-label={`Search ${library()} components`}
                      aria-controls="entry-list"
                      placeholder={searchPlaceholder(scopeWord(), library())}
                      autocomplete="off"
                      autocapitalize="off"
                      spellcheck={false}
                      onInput={(e) => onQueryInput(e.currentTarget.value)}
                    />
                    <Show when={q()}>
                      <button type="button" class="browse__search-clear" aria-label="Clear search" onClick={clearQuery}>
                        <Icon name="x" size={12} />
                      </button>
                    </Show>
                  </div>
                  <Show
                    when={openImport().state !== 'imported'}
                    fallback={<StateWord tone="success" title={openImport().reason ?? undefined}>Imported</StateWord>}
                  >
                    <Button
                      size="sm"
                      variant="obsidian"
                      disabled={openImport().state === 'none' || importBusy()}
                      title={openImport().reason ?? (importBusy() ? 'Another operation is running' : `Review the files ${openImport().ready.length} components would write, then import them`)}
                      onClick={importOpenFolder}
                    >
                      {openImport().state === 'none' ? 'Import all' : `Import all ${openImport().ready.length}`}
                    </Button>
                  </Show>
                  <RefreshButton state={rs()} disabled={importBusy()} onRefresh={() => void refresh()} />
                </div>
              </div>
            </Match>

            {/* Default single clean toolbar row */}
            <Match when={true}>
              <div class="browse__bar">
                {crumbsNode()}

                <div class="browse__controls">
                  <div class="browse__search">
                    <Icon name="search" size={14} />
                    <input
                      id="q"
                      ref={inputEl}
                      type="text"
                      role="searchbox"
                      aria-label={scopeWord() ? `Search ${scopeWord()}` : 'Search the catalog'}
                      aria-controls="entry-list"
                      placeholder={searchPlaceholder(scopeWord(), library())}
                      autocomplete="off"
                      autocapitalize="off"
                      spellcheck={false}
                      onInput={(e) => onQueryInput(e.currentTarget.value)}
                    />
                    <Show when={q()}>
                      <button type="button" class="browse__search-clear" aria-label="Clear search" onClick={clearQuery}>
                        <Icon name="x" size={12} />
                      </button>
                    </Show>
                  </div>

                  <Picker
                    variant="ghost"
                    placement="down"
                    label="Kind"
                    value={kindValue()}
                    options={kindOptions()}
                    onChange={onKindChange}
                  />

                  <Show when={!specialMode()}>
                    <BrowseFilterMenu
                      chips={chips()}
                      counts={counts()}
                      sort={sort()}
                      searching={searching()}
                      onToggleChip={(k) => setChips((cur) => toggleChip(cur, k))}
                      onClearChips={() => setChips(new Set<ChipKey>())}
                      onSort={(s) => setSort(s)}
                    />
                  </Show>

                  {viewToggle()}

                  <RefreshButton state={rs()} disabled={importBusy()} onRefresh={() => void refresh()} />

                  <OverflowMenu label="Catalog actions" items={catalogMenu} />
                </div>
              </div>
            </Match>
          </Switch>
        </header>

        {/* At most one compact notice strip (never stacked) */}
        <Switch>
          <Match when={rs()?.phase === 'error'}>
            <RefreshError
              state={rs()}
              disabled={importBusy() || rs()?.phase === 'working'}
              onRefresh={() => void refresh()}
              onDismiss={() => setRs(null)}
            />
          </Match>
          <Match when={note() && entries().length}>
            <Alert
              tone="warning"
              icon="alert"
              role="alert"
              class="browse__stale"
              actions={<Button size="sm" onClick={() => void load()}>Retry</Button>}
            >
              <span class="sa-alert__title">Showing saved catalog</span>
              <span class="humanerr__next">{oneSentence(humanizeCliError(note() ?? ''))}</span>
              <TechDetails raw={note() ?? ''} />
            </Alert>
          </Match>
          <Match when={batchDone(batch())}>
            {(b) => (
              <Alert
                class="browse__stale batchdone"
                tone={b().counts.refused > 0 ? 'warning' : 'success'}
                icon={b().counts.refused > 0 ? 'alert' : 'check'}
                role="status"
                actions={
                  <>
                    <Show when={b().counts.refused > 0}>
                      <Button
                        size="sm"
                        title="Show what was refused and why"
                        aria-expanded={b().expanded}
                        onClick={() => setBatch((cur) => (cur?.phase === 'done' ? { ...cur, expanded: !cur.expanded } : cur))}
                      >
                        Details
                      </Button>
                    </Show>
                    <IconButton
                      label="Dismiss"
                      variant="ghost"
                      onClick={() => {
                        setBatch(null);
                        focusList();
                      }}
                    >
                      <Icon name="x" size={14} />
                    </IconButton>
                  </>
                }
              >
                <span>{`${b().label}: ${batchSummary(b().counts)}`}</span>
                <Show when={b().expanded}>
                  <For each={b().refusals}>
                    {(r) => (
                      <div class="batchref">
                        <span class="batchref__line">{`${nameOf(r.id)}: ${r.line}`}</span>
                        <TechDetails raw={r.err} />
                      </div>
                    )}
                  </For>
                </Show>
              </Alert>
            )}
          </Match>
        </Switch>

        {/* P0.4: Dedicated scroll container (no sticky head, no mask-image) */}
        <div class="browse__scroll" tabindex="-1">
          <Show when={!(note() && !entries().length)} fallback={<ListError text={note() as string} onRetry={() => void load()} />}>
            <Show when={drillKey()} keyed>
              {(_key) => (
                <div class="morph" data-dir={untrack(drill)}>
                  <Switch>
                    <Match when={!loaded()}>
                      <div class="browse__skeleton" role="status" aria-label="Loading the catalog">
                        <For each={[0, 1, 2, 3, 4, 5, 6, 7]}>{() => <span class="skel skel--row" />}</For>
                      </div>
                    </Match>
                    <Match when={!entries().length}>
                      <div class="browse__empty">
                        <p class="browse__empty-title">The stack has no entries yet</p>
                        <p class="dimtxt">Add entries to the stack checkout, then refresh.</p>
                      </div>
                    </Match>
                    <Match when={routeSel().missing}>
                      <div class="browse__empty">
                        <p class="browse__empty-title">That link does not match an entry</p>
                        <LinkButton href={kindHref('')}>Show the whole catalog</LinkButton>
                      </div>
                    </Match>
                    <Match when={presetsMode()}>
                      <Suspense><PresetList query={q()} busy={importBusy()} onBegin={beginOp} onEnd={endOp} /></Suspense>
                    </Match>
                    <Match when={gridMode()}>{folderCards()}</Match>
                    <Match when={cardMode() && visible().length}>
                      <CardGrid label={`${library() ?? kindTitle(kind() ?? '')}, ${visible().length}`} items={entryCards()} />
                    </Match>
                    <Match when={!visible().length}>
                      <div class="browse__empty">
                        <p class="browse__empty-title">{searching() ? `No entries match “${q().trim()}”` : 'No entries match these filters'}</p>
                        <Show when={searching() && kind() && elsewhere() > 0}>
                          <p class="dimtxt">
                            {elsewhere()} {elsewhere() === 1 ? 'match' : 'matches'} in {library() ? 'other libraries and kinds' : 'other kinds'}
                          </p>
                        </Show>
                        <div class="browse__empty-actions">
                          <Show when={searching() && kind()}>
                            <LinkButton href={library() ? kindHref('component') : kindHref('')}>
                              {library() ? 'Search all components' : 'Search all kinds'}
                            </LinkButton>
                          </Show>
                          <Button onClick={clearFilters}>{searching() && !chips().size ? 'Clear search' : 'Clear filters'}</Button>
                        </div>
                      </div>
                    </Match>
                    <Match when={true}>
                      <div
                        id="entry-list"
                        ref={listEl}
                        class="browse__rows"
                        role="listbox"
                        tabindex="0"
                        aria-label={`Catalog entries, ${visible().length}`}
                        aria-multiselectable="true"
                        aria-activedescendant={selIdx() >= 0 ? `opt-${selIdx()}` : undefined}
                        data-kbd={kbdCursor() ? '' : undefined}
                        onPointerDown={() => setKbdCursor(false)}
                      >
                        <Show
                          when={!library()}
                          fallback={<For each={rows()}>{(r) => renderRow(r)}</For>}
                        >
                          <For each={sections()}>
                            {(sec) => (
                              <section
                                class="browse__sec"
                                data-empty={sec.empty ? '' : undefined}
                                data-collapsed={sec.collapsed ? '' : undefined}
                                data-single={kind() ? '' : undefined}
                                aria-label={`${sec.title}, ${sec.count}`}
                              >
                                {/* Inside one kind the crumbs already name it: no group header. */}
                                <Show when={!kind()}>
                                  <button
                                    type="button"
                                    class="browse__sec-head"
                                    disabled={sec.empty}
                                    aria-expanded={!sec.collapsed}
                                    onClick={() => toggleSection(sec.kind)}
                                  >
                                    <Icon name={sec.collapsed ? 'chevronRight' : 'chevronDown'} size={12} class="browse__sec-chev" />
                                    <span class="browse__sec-title">{sec.title}</span>
                                    <span class="browse__sec-count">{sec.count}</span>
                                  </button>
                                </Show>
                                <Show when={!sec.collapsed && sec.rows.length > 0}>
                                  <div class="browse__sec-rows">
                                    <For each={sec.rows}>{(r) => renderRow(r)}</For>
                                  </div>
                                </Show>
                              </section>
                            )}
                          </For>
                        </Show>
                      </div>
                    </Match>
                  </Switch>
                </div>
              )}
            </Show>
          </Show>
        </div>
      </div>

      {/* Right-hand details inspector (side-by-side on wide screens; full-width with Back on narrow) */}
      <Presence when={inspectedEntry()?.id}>
        {(openId, leaving) => (
          <Show when={index().byId.get(openId)}>
            {(ie) => (
              <Suspense>
                <EntryPreview
                  leaving={leaving()}
                  scenario={props.scenario}
                  entry={ie()}
                  file={openEntry()?.id === ie().id ? routeFile() : null}
                  source={source()}
                  entries={entries()}
                  index={index()}
                  entryHref={entryHref}
                  fileHref={fileHref}
                  busy={importBusy()}
                  narrow={narrow()}
                  onBack={closeDetail}
                  onClose={closeDetail}
                  onPlan={(e) => openPlan(e)}
                  onImported={() => void load()}
                  onTagClick={(tag) => {
                    clearSearchTimer();
                    setQ(tag);
                    if (inputEl) inputEl.value = tag;
                    if (narrow()) closeDetail();
                  }}
                />
              </Suspense>
            )}
          </Show>
        )}
      </Presence>

      {/* Import plans (both single and batch) always open in a Modal dialog */}
      <Show when={!!single()}>
        <Portal>
          <Modal onClose={() => !single()?.running && cancelSingle()}>
            <div class="sa-dialog__content browse__plandlg" role="dialog" aria-modal="true" aria-label="Import plan" tabindex="-1" data-modal-content>
              {entryPlanNode()}
            </div>
          </Modal>
        </Portal>
      </Show>
      <Show when={!!batchConfirm(batch())}>
        <Portal>
          <Modal onClose={cancelBatch}>
            <div class="sa-dialog__content browse__plandlg" role="dialog" aria-modal="true" aria-label="Import plan" tabindex="-1" data-modal-content>
              {batchPlanNode()}
            </div>
          </Modal>
        </Portal>
      </Show>
    </div>
  );
}

/**
 * Combined Filter + Sort dropdown for the Browse toolbar. Every option is a
 * real button: Tab-free roving focus with ArrowUp/ArrowDown/Home/End, and
 * Enter or Space toggles a filter (the menu stays open) or picks a sort (the
 * menu closes). Handled keys stop here, so the list hotkeys never see them.
 */
function BrowseFilterMenu(props: {
  chips: ReadonlySet<ChipKey>;
  counts: Record<ChipKey, number>;
  sort: SortKey;
  searching: boolean;
  onToggleChip: (key: ChipKey) => void;
  onClearChips: () => void;
  onSort: (key: SortKey) => void;
}) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let btn: HTMLButtonElement | undefined;
  let list: HTMLDivElement | undefined;
  const onDoc = (ev: PointerEvent) => {
    const t = ev.target as Node;
    if (!list?.contains(t) && !btn?.contains(t)) close(false);
  };
  const items = (): HTMLElement[] => [...(list?.querySelectorAll<HTMLElement>('.browse__fmenu-item') ?? [])];
  function show(focusLast = false) {
    setOpen(true);
    document.addEventListener('pointerdown', onDoc, true);
    queueMicrotask(() => {
      if (list && btn) placePicker(list, btn);
      const all = items();
      (focusLast ? all[all.length - 1] : all[0])?.focus();
    });
  }
  function close(refocus: boolean) {
    setOpen(false);
    document.removeEventListener('pointerdown', onDoc, true);
    if (refocus) btn?.focus();
  }
  onCleanup(() => document.removeEventListener('pointerdown', onDoc, true));

  const onMenuKey = (ev: KeyboardEvent) => {
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLElement);
    switch (ev.key) {
      case 'ArrowDown':
        all[(i + 1) % all.length]?.focus();
        break;
      case 'ArrowUp':
        all[(i - 1 + all.length) % all.length]?.focus();
        break;
      case 'Home':
        all[0]?.focus();
        break;
      case 'End':
        all[all.length - 1]?.focus();
        break;
      case 'Escape':
        close(true);
        break;
      case 'Tab':
        close(false);
        return;
      case 'Enter':
      case ' ':
        // The focused button's own click runs; stop the list hotkeys from seeing the key too.
        ev.stopPropagation();
        return;
      default:
        return;
    }
    ev.preventDefault();
    ev.stopPropagation();
  };

  const activeCount = () => props.chips.size;
  const sortLabel = () => BROWSE_SORTS.find((s) => s.key === props.sort)?.label ?? 'Name';
  const summary = () => {
    const bits: string[] = [];
    if (activeCount() === 1) {
      const only = CHIPS.find((c) => props.chips.has(c.key));
      if (only) bits.push(only.label);
    } else if (activeCount() > 1) {
      bits.push(`${activeCount()} on`);
    }
    if (!props.searching && props.sort !== 'name') bits.push(sortLabel());
    return bits.join(' · ');
  };

  return (
    <span class="sa-picker" data-variant="ghost" data-placement="down">
      <button
        type="button"
        ref={btn}
        class="sa-picker__btn"
        data-active={activeCount() > 0 || (!props.searching && props.sort !== 'name') ? '' : undefined}
        aria-haspopup="menu"
        aria-expanded={open()}
        aria-controls={`${id}-menu`}
        aria-label={`Filter and sort${summary() ? `: ${summary()}` : ''}`}
        onClick={() => (open() ? close(false) : show())}
        onKeyDown={(ev) => {
          if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
            ev.preventDefault();
            ev.stopPropagation();
            show(ev.key === 'ArrowUp');
          }
        }}
      >
        <Icon name="filter" size={13} />
        <span class="sa-picker__label">Filter</span>
        <Show when={summary()}>
          <span class="sa-picker__count">{summary()}</span>
        </Show>
        <Icon name="chevronDown" size={12} />
      </button>
      <Show when={open()}>
        <div
          ref={list}
          id={`${id}-menu`}
          class="sa-picker__list browse__fmenu"
          role="menu"
          aria-label="Filter and sort entries"
          onKeyDown={onMenuKey}
        >
          <For each={CHIPS}>
            {(c) => (
              <button
                type="button"
                role="menuitemcheckbox"
                tabindex="-1"
                class="sa-picker__opt sa-picker__opt--check browse__fmenu-item"
                aria-checked={props.chips.has(c.key)}
                onClick={() => props.onToggleChip(c.key)}
              >
                <span class="sa-picker__box" aria-hidden="true">
                  <Show when={props.chips.has(c.key)}>
                    <Icon name="tick" size={11} />
                  </Show>
                </span>
                <span class="sa-picker__opt-label">{c.label}</span>
                <span class="sa-picker__opt-n">{props.counts[c.key]}</span>
              </button>
            )}
          </For>
          <Show when={!props.searching}>
            <div class="browse__fmenu-sep" role="separator" />
            <div class="browse__fmenu-head" role="presentation">Sort</div>
            <For each={BROWSE_SORTS}>
              {(s) => (
                <button
                  type="button"
                  role="menuitemradio"
                  tabindex="-1"
                  class="sa-picker__opt sa-picker__opt--check browse__fmenu-item"
                  aria-checked={props.sort === s.key}
                  onClick={() => {
                    props.onSort(s.key);
                    close(true);
                  }}
                >
                  <span class="sa-picker__box" aria-hidden="true">
                    <Show when={props.sort === s.key}>
                      <Icon name="tick" size={11} />
                    </Show>
                  </span>
                  <span class="sa-picker__opt-label">{s.label}</span>
                </button>
              )}
            </For>
          </Show>
          <Show when={activeCount() > 0}>
            <button
              type="button"
              role="menuitem"
              tabindex="-1"
              class="sa-picker__clear browse__fmenu-item"
              onClick={() => {
                props.onClearChips();
                close(true);
              }}
            >
              Clear filters
            </button>
          </Show>
        </div>
      </Show>
    </span>
  );
}

function RefreshError(props: {
  state: RefreshState | null;
  disabled: boolean;
  onRefresh: () => void;
  onDismiss: () => void;
}) {
  const text = (): string | null => {
    const s = props.state;
    return s?.phase === 'error' ? s.err : null;
  };
  return (
    <Show when={text()}>
      {(raw) => (
        <Alert
          tone="error"
          icon="alert"
          role="alert"
          class="refresherr-inline browse__stale"
          actions={
            <>
              <Button size="sm" variant="ghost" disabled={props.disabled} onClick={() => props.onRefresh()}>
                Retry
              </Button>
              <IconButton label="Dismiss the refresh error" variant="ghost" disabled={props.disabled} onClick={() => props.onDismiss()}>
                <Icon name="x" size={14} />
              </IconButton>
            </>
          }
        >
          <span class="refresherr-inline__text">
            <span class="sa-alert__title">Showing saved catalog</span>
            <span class="humanerr__next">{refreshErrorText(raw())}</span>
            <TechDetails raw={raw()} />
          </span>
        </Alert>
      )}
    </Show>
  );
}

function ListError(props: { text: string; onRetry: () => void }) {
  return (
    <div class="browse__empty">
      <p class="browse__empty-title">The catalog did not load</p>
      <CliErr text={props.text} />
      <Button onClick={() => props.onRetry()}>Try again</Button>
    </div>
  );
}
