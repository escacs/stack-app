// Project (`#/project`): "What's imported here, and what needs me?"
// The Imports tab opens on folder cards: what needs you (Updates waiting,
// Missing files, Edited here, No longer in the stack) with each group's bulk
// action on its card (Update all N, Restore N files), then one folder per
// kind. A card drills in (`Imports / Workers`); the Folders / List toggle and
// the search switch to the flat list grouped by what each import needs. A row opens
// the import in the details pane beside the list (`#/project/<kind>/<name>`),
// whose header holds that import's one primary action; the list keeps its
// place. Inside a folder the toggle switches its imports between cards and
// rows. Branches (git branches and worktrees, any git project) and, when T3
// Code has threads here, Threads are tabs of the same pane. Adopt runs in a
// dialog. Every op reports its outcome as a toast (with Undo where a real
// inverse exists, see undo.ts); the output stays on screen only when it needs
// a look (conflicts, kept files, failures). One op runs at a time; the lock
// is re-read after every op, failed or not. Update merges or leaves <<<<<<<
// markers, remove keeps edited files, restore only puts back missing files,
// adopt never overwrites.
import { For, Match, Show, Suspense, Switch, createEffect, createMemo, createSignal, lazy, on, onMount, untrack } from 'solid-js';
import { errText, pickAdoptFolder, projectFolders, stackRun, t3OpenApp, t3RegisterProject, type StackOut } from '../bridge';
import {
  adoptArgs,
  adoptCountText,
  adoptDryRunArgs,
  conflictsFor,
  inferAdoptCandidates,
  mapPooled,
  matchAdoptCandidates,
  type AdoptCandidate,
} from '../adopt';
import { CATALOG_FRESH_MS, catalogs, loadCatalog, sourceKey } from '../browseData';
import {
  describeImport,
  describeInit,
  describeRemove,
  describeSync,
  describeUpdate,
  fromStackOut,
  importArgs,
  refusalFiles,
  restoreArgs,
  updateArgs,
  type FileChoice,
  type ImportDryRunJson,
  type ImportJson,
  type InitJson,
  type JsonEntry,
  type OpSection,
  type RemoveJson,
  type SyncJson,
  type UpdateJson,
} from '../json';
import { countUpdates, editedOf, hasMissing, kindOf, missingOf, pluralOf, type StatusRow } from '../parse';
import { href } from '../router';
import { authInfo, config, lock, lockError, refreshLock, refreshReport, report, switchProject } from '../store';
import { isRemoteProject } from '../remotes';
import { Alert, Button, CliErr, OpResult, OverflowMenu, type OverflowItem } from '../ui';
import { CardGrid, Crumbs, DetailsPane, EmptyState, FolderGrid, GithubAvatar, GithubHandle, ListRow, MetaStrip, NoticeStrip, Pane, PaneHeader, Presence, SearchField, SectionHeader, Skeleton, StateWord, Tabs, ViewToggle, copyText, openContextMenu, type CardItem, type Crumb, type FolderItem, type MenuItem } from '../layout';
import { nameIds, nameOf } from '../humanize';
import { LABEL } from '../vocab';
import { Icon, kindIcon } from '../icons';
import { refreshT3Workspace, t3Detected, t3Info, t3Loading } from '../t3';
import { lockedWorktrees, runSyncAllWorktrees, syncRes, syncing } from '../worktreeSync';
import { REFRESH_VIEW, runGuarded, useAction } from '../actions';
import { reloadCatalog } from '../catalog';
import { confirmDialog } from '../dialog';
import { bothSides } from '../diff';
import { bothFiles, choicesFor, clearChoices, liveChoices, mergeFiles } from '../choices';
import { pushToast } from '../toast';
import { opCtx, toastFailure, toastOutcome } from '../mutations';
import {
  adoptOutcome,
  initOutcome,
  removeOutcome,
  syncOutcome,
  updateOutcome,
  type Outcome,
} from '../undo';
import { IMPORT_GROUPS, folderLine, groupImports, importFolders, importGroupOf, importStateText, importTag, kindTitle, missingFileCount, type ImportGroupKey } from '../projectGroups';
import { readCollapsed, readProjectTab, readViewMode, toggleKey, writeCollapsed, writeProjectTab, writeViewMode, type ProjectTab, type ViewMode } from '../remember';
import { BranchesTab, ThreadsTab, branchInfo, refreshProjectBranches } from './project/WorkspaceTabs';

const ReviewChanges = lazy(() => import('./ReviewChanges').then((m) => ({ default: m.ReviewChanges })));
const UpdatePreview = lazy(() => import('./UpdatePreview').then((m) => ({ default: m.UpdatePreview })));
const AdoptDialog = lazy(() => import('./project/AdoptDialog').then((m) => ({ default: m.AdoptDialog })));


/** Up to date opens collapsed once it holds more rows than this. */
const FILTER_AT = 12;

// One stack command. `key` names the control that shows `working` while it
// runs (every other control is disabled); `label` heads its output.
type Op = {
  key: string;
  label: string;
  sub: string;
  args: string[];
  describe: (out: StackOut) => OpSection[];
  /** What the toast says (and whether it can offer Undo). */
  outcome: (out: StackOut) => Outcome;
};

function decode<T>(describe: (j: T) => OpSection[]): (out: StackOut) => OpSection[] {
  return (out) => describe(fromStackOut<T>(out));
}

/**
 * Adopt dry-run hints outlive the page (one cold CLI call per candidate is too
 * much to repeat on every visit): keyed by project + stack checkout + the
 * candidate list, kept two minutes, dropped after any op on the project.
 */
const HINT_TTL_MS = 120_000;
const hintCache = new Map<string, { at: number; found: Record<string, 'identical' | 'differs'> }>();

export default function Project(props: { scenario: string; segs?: string[] }) {
  const [sections, setSections] = createSignal<OpSection[] | null>(null);
  const [failed, setFailed] = createSignal<string | null>(null);
  const [logLabel, setLogLabel] = createSignal('');
  const [pending, setPending] = createSignal<string | null>(null);
  const [t3Busy, setT3Busy] = createSignal(false);
  const [lookalikes, setLookalikes] = createSignal<string[]>([]);
  // Adopt picker: a folder chosen in the native dialog, confined to the
  // project by the shell. The entry is inferred from the folder name; when
  // nothing matches, a catalog-autocomplete id field is the last resort.
  const [pickOpen, setPickOpen] = createSignal(false);
  const [picking, setPicking] = createSignal(false);
  const [picked, setPicked] = createSignal<string | null>(null);
  const [pickError, setPickError] = createSignal<string | null>(null);
  const [manualId, setManualId] = createSignal('');
  // Adopt suggestions: the catalog plus the project's folders, matched by
  // name (see adopt.ts). Hints arrive later, one dry run per candidate.
  const [entries, setEntries] = createSignal<JsonEntry[]>([]);
  const [folders, setFolders] = createSignal<string[]>([]);
  const [hints, setHints] = createSignal<Record<string, 'identical' | 'differs'>>({});
  // Dry-run hints for the picked folder, keyed per candidate: the same id
  // at another destination can differ, so the auto-list hints don't apply.
  const [pickedHints, setPickedHints] = createSignal<Record<string, 'identical' | 'differs'>>({});
  // Review changes: which row states were read in full — a key names the
  // row's commit and changed files, so an update or a new edit makes it stale
  // and the review is asked for again. The review itself lives on the detail
  // page; reading it there marks the row.
  const [reviewed, setReviewed] = createSignal<ReadonlySet<string>>(new Set<string>());
  const rowKey = (r: StatusRow): string => `${r.id}|${r.commit}|${(r.upstream ?? []).join(',')}|${r.local.join(',')}`;
  const isReviewed = (r: StatusRow): boolean => reviewed().has(rowKey(r));
  const hasChanges = (r: StatusRow): boolean => !r.gone && ((r.upstream?.length ?? 0) > 0 || r.local.length > 0);
  const entryById = createMemo(() => {
    const m = new Map<string, JsonEntry>();
    for (const e of entries()) m.set(e.id, e);
    return m;
  });
  const importedIds = createMemo(() => new Set(lock().rows.map((r) => r.id)));
  const payloadOf = (id: string): string | null => entryById().get(id)?.payload ?? null;
  // `/project/<kind>/<name>` opens one tracked import (header, source, changes, actions).
  const detailId = (): string => (props.segs ?? []).slice(1).join('/');
  const detailHref = (id: string): string => href(props.scenario, 'project', ...id.split('/'));
  // Restoring does something only when at least one imported file is missing.
  const syncable = (): boolean => hasMissing(lock().rows);
  const NOTHING_TO_SYNC = 'Nothing to restore: every imported file is present';
  const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
  let adoptGen = 0;
  let hintGen = 0;
  let hintedKey = '';
  let pickedHintGen = 0;
  let pickedHintedKey = '';

  // True once the first lock read has settled: a deep link to an import must
  // not flash "not tracked" while the rows are still loading. A lock read in
  // the last few seconds (boot, an import, the previous visit) is used as is;
  // a re-read behind rows already showing stays quiet (no busy text).
  const [lockSettled, setLockSettled] = createSignal(lock().rows.length > 0);
  onMount(() => void refreshLock({ maxAge: 10_000, silent: lock().rows.length > 0 }).finally(() => setLockSettled(true)));

  async function registerInT3(): Promise<void> {
    const proj = config()?.project;
    if (!proj || t3Busy()) return;
    setT3Busy(true);
    try {
      await t3RegisterProject(proj);
      pushToast({ tone: 'success', title: 'Registered in T3 Code', description: proj });
      await refreshT3Workspace(proj);
    } catch (err) {
      toastFailure('Could not register project in T3 Code', err);
    } finally {
      setT3Busy(false);
    }
  }

  async function openInT3(): Promise<void> {
    const proj = config()?.project;
    if (!proj || t3Busy()) return;
    setT3Busy(true);
    try {
      await t3OpenApp(proj);
    } catch (err) {
      toastFailure('Could not open T3 Code', err);
    } finally {
      setT3Busy(false);
    }
  }

  // Output and adopt fields belong to the project they ran against.
  createEffect(
    on(
      () => config()?.project ?? null,
      () => {
        clearOutput();
        setPickOpen(false);
        setPicked(null);
        setPickError(null);
        setManualId('');
        setEntries([]);
        setFolders([]);
        setHints({});
        setPickedHints({});
        setReviewed(new Set<string>());
        hintedKey = '';
        pickedHintedKey = '';
        // In-flight dry-run hints belong to the old project: bump both
        // generations so they resolve stale and can't stick.
        hintGen++;
        pickedHintGen++;
      },
      { defer: true },
    ),
  );

  const candidates = createMemo((): AdoptCandidate[] =>
    matchAdoptCandidates(folders(), entries(), importedIds()),
  );
  const candidatesKey = createMemo(() =>
    candidates()
      .map((c) => `${c.folder}|${c.id}|${c.to ?? ''}`)
      .join('\n'),
  );
  // Manual-form autocomplete: committed entries this project never imported.
  const suggestIds = createMemo(() => {
    const ids = importedIds();
    return entries()
      .filter((e) => e.committed && !ids.has(e.id))
      .map((e) => e.id);
  });
  // What the picked folder could be: re-inferred when the catalog or the
  // lock lands, so a pick before the list loads still resolves.
  const pickedCands = createMemo((): AdoptCandidate[] => {
    const folder = picked();
    if (!folder) return [];
    return inferAdoptCandidates(folder, entries(), importedIds());
  });
  const pickedKey = createMemo(() =>
    pickedCands()
      .map((c) => `${c.folder}|${c.id}|${c.to ?? ''}`)
      .join('\n'),
  );
  const pickedHintKey = (c: AdoptCandidate): string => `${c.folder}|${c.id}|${c.to ?? ''}`;

  // Stale-while-revalidate catalog (shared with Browse through `catalogs`)
  // plus a fresh folder listing; a failure just means no suggestions.
  async function loadAdopt(): Promise<void> {
    const c = config();
    const proj = c?.project ?? null;
    if (!proj) return;
    const key = sourceKey(c);
    const gen = ++adoptGen;
    const cached = catalogs.get(key);
    setEntries(cached?.entries ?? []);
    setFolders([]);
    setHints({});
    hintedKey = '';
    const foldersP = projectFolders(proj).then(
      (r) => r.folders,
      () => [] as string[],
    );
    // The shared catalog read (Browse and the sidebar use it too): a recent one is reused as is.
    const listP = loadCatalog(key, () => stackRun('list', ['--json'], proj, c?.stackPath), { maxAge: CATALOG_FRESH_MS }).then(
      (data) => data,
      () => null,
    );
    const [found, data] = await Promise.all([foldersP, listP]);
    if (gen !== adoptGen) return;
    setFolders(found);
    // Keep the cached (or empty) catalog on a failed read: the page works without hints.
    if (data && data !== cached) setEntries(data.entries);
  }

  // One dry run per candidate: collisions under its destination mean its
  // files differ, none mean they match the stack entry. Pooled four at a
  // time, so a long candidate list never spawns a hundred node processes at
  // once. Skipped while an op runs; the lock refresh after it re-triggers
  // this through candidatesKey. Answers are kept across visits (hintCache),
  // so coming back to the page does not run every dry run again.
  async function loadHints(key: string, busy: string | null): Promise<void> {
    if (busy || !key || key === hintedKey) return;
    const gen = ++hintGen;
    const c = config();
    if (!c?.project) return;
    const cacheKey = `${sourceKey(c)}\n${key}`;
    const hit = hintCache.get(cacheKey);
    if (hit && Date.now() - hit.at < HINT_TTL_MS) {
      hintedKey = key;
      setHints(hit.found);
      return;
    }
    const proj = c.project;
    const stackPath = c.stackPath;
    const found: Record<string, 'identical' | 'differs'> = {};
    await mapPooled(candidates(), 4, async (cand) => {
      try {
        const out = await stackRun('import', adoptDryRunArgs(cand), proj, stackPath);
        const data = fromStackOut<ImportDryRunJson>(out);
        const mine = conflictsFor(data.conflicts ?? [], cand.to ?? cand.folder);
        found[cand.id] = mine.length ? 'differs' : 'identical';
      } catch {
        // No hint for this one; the adopt button still works.
      }
    });
    if (gen !== hintGen) return;
    hintCache.set(cacheKey, { at: Date.now(), found });
    hintedKey = key;
    setHints(found);
  }

  // Same dry-run probe for the picked folder, keyed per candidate.
  async function loadPickedHints(key: string, busy: string | null): Promise<void> {
    if (busy || !key || key === pickedHintedKey) return;
    const gen = ++pickedHintGen;
    const c = config();
    if (!c?.project) return;
    const proj = c.project;
    const stackPath = c.stackPath;
    const found: Record<string, 'identical' | 'differs'> = {};
    await mapPooled(pickedCands(), 4, async (cand) => {
      try {
        const out = await stackRun('import', adoptDryRunArgs(cand), proj, stackPath);
        const data = fromStackOut<ImportDryRunJson>(out);
        const mine = conflictsFor(data.conflicts ?? [], cand.to ?? cand.folder);
        found[pickedHintKey(cand)] = mine.length ? 'differs' : 'identical';
      } catch {
        // No hint for this one; the adopt button still works.
      }
    });
    if (gen !== pickedHintGen) return;
    pickedHintedKey = key;
    setPickedHints(found);
  }

  // Suggestions load for this source; a project or stack switch reloads.
  createEffect(() => {
    sourceKey(config());
    untrack(() => void loadAdopt());
  });

  createEffect(() => {
    const key = candidatesKey();
    const busy = pending();
    untrack(() => void loadHints(key, busy));
  });

  createEffect(() => {
    const key = pickedKey();
    const busy = pending();
    untrack(() => void loadPickedHints(key, busy));
  });

  function clearOutput() {
    setSections(null);
    setFailed(null);
    setLookalikes([]);
    setLogLabel('');
  }

  async function run(op: Op): Promise<boolean> {
    const c = config();
    if (!c?.project || pending()) return false;
    setPending(op.key);
    clearOutput();
    const ctx = opCtx();
    try {
      const out = await stackRun(op.sub, op.args, c.project, c.stackPath);
      setLogLabel(op.label);
      // A non-zero exit is a failure whatever the op's parser would make of its output.
      if (out.code !== 0) fromStackOut(out);
      let o: Outcome;
      try {
        o = op.outcome(out);
      } catch {
        o = { tone: 'success', title: `Done: ${op.label}`, undo: null };
      }
      toastOutcome(o, ctx);
      // The toast carries the result; the panel stays only when something needs a look.
      if (o.tone === 'warning') setSections(op.describe(out));
      return true;
    } catch (err) {
      const text = errText(err);
      setLogLabel(op.label);
      setFailed(text);
      toastFailure(`Could not ${op.label}`, err);
      // Preset apply runs through the same import plan as import, so its
      // collisions print the same "already exist with other content" text.
      if (op.sub === 'import' || op.sub === 'preset') setLookalikes(refusalFiles(text));
      return false;
    } finally {
      // The op may have changed the project's files: earlier dry-run answers no longer hold.
      hintCache.clear();
      await refreshLock();
      // Import, adopt (an import) and preset apply create stack.toml
      // implicitly, so the set-up slot must re-check after them, not just
      // after init.
      if (op.sub === 'init' || op.sub === 'import' || op.sub === 'preset') await refreshReport();
      setPending(null);
    }
  }

  const busyText = (key: string, text: string) => (pending() === key ? 'Working…' : text);

  // The op label heads the output unless the first section already names
  // the op (`remove x`, `update x → …`), which would print it twice.
  const sectionsHeading = () => {
    const first = sections()?.[0]?.title ?? '';
    return first.startsWith(logLabel()) ? '' : logLabel();
  };

  const needsInit = () => {
    const markers = report()?.markers ?? [];
    return (
      lock().rows.length === 0 &&
      !markers.includes('stack.toml') &&
      !markers.includes('stack.lock.json')
    );
  };

  // The per-file choices (keep mine / take upstream) become the CLI's flags; files left on Merge get none.
  const updateRow = (id: string, choices: Readonly<Record<string, FileChoice>> = {}): Op => ({
    key: `update ${id}`,
    label: `merge ${id}`,
    sub: 'update',
    args: updateArgs(id, choices),
    describe: decode<UpdateJson>(describeUpdate),
    outcome: (out) => updateOutcome(fromStackOut<UpdateJson>(out), id, { backup: true }),
  });
  /** `restore <id>`: only this import's missing files. */
  const restoreRow = (id: string): Op => ({
    key: `restore ${id}`,
    label: `restore ${id}`,
    sub: 'restore',
    args: restoreArgs([id]),
    describe: decode<SyncJson>(describeSync),
    outcome: (out) => syncOutcome(fromStackOut<SyncJson>(out)),
  });
  // The row is captured now: after the remove it is gone from the lock, and
  // an Undo needs its destination and state.
  const removeRow = (id: string): Op => {
    const row = lock().rows.find((x) => x.id === id) ?? null;
    return {
      key: `remove ${id}`,
      label: `remove ${id}`,
      sub: 'remove',
      args: [id, '--json'],
      describe: decode<RemoveJson>(describeRemove),
      outcome: (out) => removeOutcome(fromStackOut<RemoveJson>(out), row),
    };
  };
  const updateAll: Op = {
    key: 'update all',
    label: 'merge all upstream',
    sub: 'update',
    args: ['--json'],
    describe: decode<UpdateJson>(describeUpdate),
    outcome: (out) => updateOutcome(fromStackOut<UpdateJson>(out)),
  };
  // The project-wide button: `restore` with no ids puts back every import's missing files.
  const sync: Op = {
    key: 'sync',
    label: 'restore files',
    sub: 'restore',
    args: restoreArgs(),
    describe: decode<SyncJson>(describeSync),
    outcome: (out) => syncOutcome(fromStackOut<SyncJson>(out)),
  };
  const init: Op = {
    key: 'init',
    label: 'init',
    sub: 'init',
    args: ['--json'],
    describe: decode<InitJson>(describeInit),
    outcome: () => initOutcome(),
  };
  // Adopt records files already in the project; there is no undo for it on purpose.
  const adoptOp = (id: string, args: string[], key = `adopt ${id}`): Op => ({
    key,
    label: `adopt ${id}`,
    sub: 'import',
    args,
    describe: decode<ImportJson>(describeImport),
    outcome: (out) => adoptOutcome(id, fromStackOut<ImportJson>(out).imported.length > 0),
  });

  // Anything that rewrites files the user edited asks first.
  async function confirmEdited(rows: StatusRow[], title: string, description: string, confirmLabel: string): Promise<boolean> {
    const edited = rows.filter((r) => editedOf(r).length);
    if (!edited.length) return true;
    return confirmDialog({
      title,
      description,
      details: edited.flatMap((r) => editedOf(r).map((f) => `${r.path}/${f}`)),
      confirmLabel,
      tone: 'destructive',
    });
  }
  async function requestRemove(r: StatusRow): Promise<void> {
    if (pending()) return;
    const ok = await confirmEdited(
      [r],
      `Remove ${r.id}?`,
      'The entry stops being tracked. Your edited files stay on disk, so this one cannot be undone from here:',
      'Remove',
    );
    if (ok) {
      const inDetail = detailId() === r.id;
      void run(removeRow(r.id)).then(() => {
        if (inDetail && !lock().rows.some((x) => x.id === r.id)) location.hash = href(props.scenario, 'project');
      });
    }
  }
  /** Open the diff for a row and bring it into view. */
  /** The review lives on the import's detail page: open (or stay on) it. */
  function openReview(id: string): void {
    location.hash = detailHref(id);
  }
  async function requestUpdate(r: StatusRow): Promise<void> {
    if (pending()) return;
    // Rows both sides changed are never updated blind: the diff comes first.
    if (bothSides(r.upstream ?? [], editedOf(r)) && !isReviewed(r)) {
      openReview(r.id);
      pushToast({ tone: 'warning', title: `Review ${r.id} first`, description: `You edited files that upstream also changed. Read the changes, then ${LABEL.update.toLowerCase()}.` });
      return;
    }
    const both = bothFiles(r.upstream ?? [], editedOf(r));
    const choices = liveChoices(choicesFor(r.id), both);
    // Conflict markers are only mentioned while some both-changed file is still on Merge.
    const markers = mergeFiles(both, choicesFor(r.id)).length > 0;
    const ok = await confirmEdited(
      [r],
      `Update ${r.id}?`,
      markers
        ? 'Updating brings upstream changes into the files you edited; where you both changed the same lines the file gets conflict markers to resolve. Edited files:'
        : 'Updating brings upstream changes in; for the files you both changed it does what you chose. Edited files:',
      LABEL.update,
    );
    if (ok) await doUpdate(r.id, choices);
  }
  async function doUpdate(id: string, choices: Readonly<Record<string, FileChoice>>): Promise<void> {
    const done = await run(updateRow(id, choices));
    if (done) clearChoices(id);
  }
  // Preview: the same update as a dry run with the current choices; Update now runs it for real.
  const [preview, setPreview] = createSignal<{ id: string; choices: Readonly<Record<string, FileChoice>> } | null>(null);
  function openPreview(r: StatusRow): void {
    if (pending()) return;
    setPreview({ id: r.id, choices: liveChoices(choicesFor(r.id), bothFiles(r.upstream ?? [], editedOf(r))) });
  }
  async function requestUpdateAll(): Promise<void> {
    if (pending()) return;
    const rows = lock().rows.filter((r) => !r.gone && (r.upstreamCount ?? 0) > 0);
    const unseen = rows.filter((r) => bothSides(r.upstream ?? [], editedOf(r)) && !isReviewed(r));
    if (unseen.length) {
      // The first unseen review opens in the details pane; the toast says how many remain.
      openReview(unseen[0].id);
      pushToast({
        tone: 'warning',
        title: `Review ${unseen.length} ${unseen.length === 1 ? 'import' : 'imports'} first`,
        description: `Both you and upstream changed files in them. Read the changes, then ${LABEL.updateAll.toLowerCase()}.`,
      });
      return;
    }
    const ok = await confirmEdited(
      rows,
      'Update every import that has changes waiting?',
      'Files that both you and the stack changed get conflict markers to fix by hand, unless you resolved them per import first (Keep mine / Take upstream on each import\u2019s page). Edited files:',
      LABEL.updateAll,
    );
    if (ok) void run(updateAll);
  }

  // The palette and shortcuts call these same functions.
  useAction('update-all', {
    run: requestUpdateAll,
    guard: true,
    reason: () => (pending() ? 'Another operation is running' : countUpdates(lock().rows) > 0 ? null : 'No imports have upstream changes'),
  });
  useAction('review-changes', {
    run: () => {
      const r = lock().rows.find(hasChanges);
      if (r) openReview(r.id);
    },
    reason: () => (lock().rows.some(hasChanges) ? null : 'No imports have changes to review'),
  });
  useAction('sync-missing', {
    run: async () => void (await run(sync)),
    guard: true,
    reason: () => (pending() ? 'Another operation is running' : lock().rows.length ? (syncable() ? null : NOTHING_TO_SYNC) : 'Nothing is imported yet'),
  });
  // The shell's Refresh shortcut: re-read stack.toml status, the report and the catalog.
  useAction(REFRESH_VIEW, { run: () => Promise.all([refreshLock(), refreshReport(), reloadCatalog(config())]) });
  // The Imports pane "⋯" and the palette dispatch these same actions.
  useAction('adopt-folder', {
    run: () => void pickFlow(),
    guard: true,
    reason: () => (pending() ? 'Another operation is running' : null),
  });

  function closePick() {
    setPickOpen(false);
    setPicked(null);
    setPickError(null);
    setManualId('');
    setPickedHints({});
    pickedHintedKey = '';
  }

  async function pickFlow(): Promise<void> {
    const c = config();
    if (!c?.project || pending() || picking()) return;
    setPicking(true);
    setPickError(null);
    try {
      const rel = await pickAdoptFolder(c.project);
      // The dialog outlives a project switch; a pick for the old project
      // must not open a panel on the new one.
      if (config()?.project !== c.project) return;
      // Cancel stays quiet: no panel, nothing cleared.
      if (rel == null) return;
      setPicked(rel);
      setManualId('');
      setPickedHints({});
      pickedHintedKey = '';
      setPickOpen(true);
    } catch (err) {
      setPicked(null);
      setPickError(errText(err));
      setPickOpen(true);
    } finally {
      setPicking(false);
    }
  }

  function submitManual() {
    const id = manualId().trim();
    const folder = picked();
    if (!id || !folder || pending()) return;
    // On success the panel closes cleared, leaving the shared output above;
    // on failure it stays open so the id can be fixed and retried.
    void run(adoptOp(id, importArgs(id, folder), 'adopt')).then((ok) => {
      if (ok) closePick();
    });
  }

  function adoptPicked(c: AdoptCandidate) {
    if (pending()) return;
    // Same one-op runner as the auto list; a differing pick refuses with the
    // look-alike list and the panel stays open for another try.
    void run(adoptOp(c.id, adoptArgs(c))).then((ok) => {
      if (ok) closePick();
    });
  }

  function adoptCandidate(c: AdoptCandidate) {
    if (pending()) return;
    // The destination is implied by the folder; a differing candidate shows
    // the same look-alike refusal as a manual adopt.
    void run(adoptOp(c.id, adoptArgs(c)));
  }

  // ---- workspace tabs, filter, collapsed groups -------------------------------------
  const [tab, setTabSignal] = createSignal<ProjectTab>(readProjectTab(config()?.project ?? null));
  createEffect(on(() => config()?.project ?? null, (p) => setTabSignal(readProjectTab(p)), { defer: true }));
  // Branches is there for any git project; Threads only once T3 Code is detected and has threads here.
  const showBranches = () => branchInfo()?.isGit !== false;
  const showThreads = () => !!t3Info()?.t3Available && (t3Info()?.threads.length ?? 0) > 0;
  const activeTab = (): ProjectTab => {
    const t = tab();
    if (t === 'branches' && !showBranches()) return 'imports';
    if (t === 'threads' && !showThreads()) return 'imports';
    return t;
  };
  createEffect(() => void refreshProjectBranches(config()?.project ?? null));
  const setTab = (t: ProjectTab) => {
    setTabSignal(t);
    writeProjectTab(config()?.project ?? null, t);
  };
  const [filter, setFilter] = createSignal('');
  // Folders (cards) or the flat list; a folder is `kind:<kind>`, `state:<group>` or `found`.
  const [view, setViewSignal] = createSignal<ViewMode>(readViewMode('project'));
  const [folder, setFolderSignal] = createSignal<string | null>(null);
  const [drill, setDrill] = createSignal<'in' | 'out' | 'none'>('none');
  const openFolder = (f: string | null) => {
    setDrill(f ? 'in' : 'out');
    setFolderSignal(f);
  };
  // The toggle never leaves the folder: inside one it switches its imports between cards and rows.
  const setView = (v: ViewMode) => {
    setDrill('none');
    setViewSignal(v);
    writeViewMode('project', v);
  };
  createEffect(on(() => config()?.project ?? null, () => setFolderSignal(null), { defer: true }));
  const searchingImports = () => filter().trim().length > 0;
  /** The folder overview: cards instead of rows. */
  const overview = () => view() === 'folders' && !folder() && !searchingImports();
  const folderKind = () => (folder()?.startsWith('kind:') ? (folder() as string).slice(5) : null);
  const folderState = () => (folder()?.startsWith('state:') ? ((folder() as string).slice(6) as ImportGroupKey) : null);
  const scopedRows = createMemo((): StatusRow[] => {
    const rows = lock().rows;
    const k = folderKind();
    const g = folderState();
    if (k) return rows.filter((r) => kindOf(r.id) === k);
    if (g) return rows.filter((r) => importGroupOf(r) === g);
    if (folder() === 'found') return [];
    return rows;
  });
  const folderLabel = (f: string): string => {
    if (f === 'found') return 'Found in this project';
    if (f.startsWith('kind:')) return kindTitle(f.slice(5));
    return IMPORT_GROUPS.find((g) => g.key === f.slice(6))?.label ?? f;
  };
  // A drilled-in folder that empties (its last import updated or removed) goes back to the overview.
  createEffect(() => {
    const f = folder();
    if (f && f !== 'found' && !scopedRows().length && !searchingImports()) untrack(() => openFolder(null));
    if (f === 'found' && !candidates().length) untrack(() => openFolder(null));
  });
  const groups = createMemo(() => groupImports(scopedRows(), filter()));
  const shownCandidates = createMemo(() => {
    const f = folder();
    if (f && f !== 'found') return [];
    const q = filter().trim().toLowerCase();
    return q ? candidates().filter((c) => c.id.toLowerCase().includes(q) || c.folder.toLowerCase().includes(q)) : candidates();
  });
  const [collapsed, setCollapsed] = createSignal(readCollapsed('project'));
  const upToDateCount = () => groups().find((g) => g.key === 'uptodate')?.rows.length ?? 0;
  // Up to date is open by default while short; an explicit choice sticks.
  const isCollapsed = (k: ImportGroupKey | 'found'): boolean => {
    if (filter().trim()) return false;
    if (collapsed().has(k)) return true;
    return k === 'uptodate' && !collapsed().has(`${k}:open`) && upToDateCount() > FILTER_AT;
  };
  const toggleGroup = (k: ImportGroupKey | 'found') => {
    let next = new Set(collapsed());
    if (isCollapsed(k)) {
      next.delete(k);
      next.add(`${k}:open`);
    } else {
      next = toggleKey(next, k);
      next.delete(`${k}:open`);
      next.add(k);
    }
    setCollapsed(next);
    writeCollapsed('project', next);
  };

  const restoreRowLabel = (r: StatusRow) => `Restore ${missingOf(r).length === 1 ? '1 file' : `${missingOf(r).length} files`}`;
  const needsReview = (r: StatusRow) => !r.gone && (r.upstreamCount ?? 0) > 0 && bothSides(r.upstream ?? [], editedOf(r)) && !isReviewed(r);
  const rowAction = (r: StatusRow, group: ImportGroupKey) => {
    if (group === 'updates')
      return (
        <Button size="sm" disabled={!!pending()} onClick={() => void requestUpdate(r)}>
          {busyText(`update ${r.id}`, needsReview(r) ? 'Review' : LABEL.update)}
        </Button>
      );
    if (group === 'missing')
      return (
        <Button size="sm" disabled={!!pending()} onClick={() => void runGuarded('restore-entry', async () => void (await run(restoreRow(r.id))))}>
          {busyText(`restore ${r.id}`, 'Restore')}
        </Button>
      );
    return undefined;
  };
  const rowMenu = (r: StatusRow) => (): OverflowItem[] => [
    {
      key: `catalog ${r.id}`,
      label: 'View in catalog',
      title: 'Open this entry in Browse',
      onPick: () => {
        location.hash = href(props.scenario, 'browse', ...r.id.split('/'));
      },
    },
    {
      key: `remove ${r.id}`,
      label: 'Remove import',
      title: 'Unimports this entry; files edited here are kept on disk',
      danger: true,
      onPick: () => void requestRemove(r),
    },
  ];

  const groupAction = (k: ImportGroupKey) => {
    if (k === 'updates')
      return (
        <Button
          size="sm"
          variant={detailId() ? 'secondary' : 'obsidian'}
          disabled={!!pending()}
          title="Brings the stack’s changes into every import that has an update waiting"
          onClick={() => void runGuarded('update-all', requestUpdateAll)}
        >
          {busyText('update all', `Update all ${countUpdates(lock().rows)}`)}
        </Button>
      );
    if (k === 'missing')
      return (
        <Button
          size="sm"
          disabled={!!pending()}
          title="Restores imported files that are missing, from the stack; edits are never touched"
          onClick={() => void runGuarded('sync-missing', async () => void (await run(sync)))}
        >
          {busyText('sync', `Restore ${missingFileCount(lock().rows)} ${missingFileCount(lock().rows) === 1 ? 'file' : 'files'}`)}
        </Button>
      );
    return undefined;
  };

  const paneMenu = (): OverflowItem[] => {
    const items: OverflowItem[] = [];
    if (!isRemoteProject(config()?.project)) {
      items.push({ key: 'adopt', label: 'Adopt a folder…', title: 'Pick a folder in this project to adopt: the entry is inferred from the folder name', onPick: () => void pickFlow() });
    }
    if (needsInit())
      items.push({
        key: 'init',
        label: 'Create stack.toml',
        title: 'No stack.toml here yet: init creates it so imports have somewhere to live',
        onPick: () => void run(init),
      });
    items.push({
      key: 'refresh',
      label: 'Refresh',
      title: t3Detected() && !isRemoteProject(config()?.project) ? 'Re-read imports, branches and T3 threads' : 'Re-read imports and branches',
      onPick: () => {
        void refreshLock();
        void refreshProjectBranches(config()?.project ?? null);
        if (t3Detected() && !isRemoteProject(config()?.project)) void refreshT3Workspace(config()?.project ?? null);
      },
    });
    return items;
  };

  const headerAction = () => {
    if (activeTab() === 'branches')
      return (
        <>
          <Show when={syncRes()}>
            {(r) => (
              <span class="dimtxt" role="status">
                Synced {r().synced}
                {r().skipped ? ` · ${r().skipped} not set up` : ''}
                {r().failed ? ` · ${r().failed} failed` : ''}
              </span>
            )}
          </Show>
          <Show when={lockedWorktrees() > 0 && (branchInfo()?.worktrees.length ?? 0) > 1}>
            <Button size="sm" disabled={syncing()} title="Sync missing imports across every worktree that holds a lock entry" onClick={() => void runSyncAllWorktrees()}>
              {syncing() ? 'Syncing…' : 'Sync all worktrees'}
            </Button>
          </Show>
        </>
      );
    if (activeTab() === 'threads')
      return (
        <Show when={t3Info()?.t3Available}>
          <Show
            when={t3Info()?.registered}
            fallback={
              <Button size="sm" variant="obsidian" disabled={t3Busy()} onClick={() => void registerInT3()}>
                {t3Busy() ? 'Registering…' : 'Register in T3 Code'}
              </Button>
            }
          >
            <Button size="sm" disabled={t3Busy()} onClick={() => void openInT3()}>
              Open in T3 Code <Icon name="arrowUpRight" size={13} />
            </Button>
          </Show>
        </Show>
      );
    return undefined;
  };

  // The op output that needs a look: in the details pane when one is open, else above the list.
  const opOutput = () => (
    <Show when={failed() || sections()}>
      <div class="opout">
        <div class="opout__head">
          <span class="opout__title">{nameIds(logLabel()) || 'Result'}</span>
          <Button size="sm" variant="ghost" onClick={clearOutput}>
            Dismiss
          </Button>
        </div>
        <Show when={failed()}>
          <Show when={lookalikes().length} fallback={<CliErr text={failed() as string} />}>
            <Alert tone="warning" icon="alert" role="alert">
              <span class="sa-alert__title">Files already exist with different content</span>
              <span class="sa-alert__description">Move or reconcile these files before importing or adopting: {lookalikes().join(', ')}</span>
            </Alert>
            <CliErr text={failed() as string} />
          </Show>
        </Show>
        <Show when={sections()}>
          <OpResult sections={sections() as OpSection[]} label={sectionsHeading()} />
        </Show>
      </div>
    </Show>
  );

  // Right-click on an import row or card: open, its update, copy the path, remove.
  const importMenu = (r: StatusRow): MenuItem[] => {
    const canUpdate = !r.gone && (r.upstreamCount ?? 0) > 0;
    return [
      { key: 'open', label: 'Open details', icon: 'chevronRight', onPick: () => (location.hash = detailHref(r.id)) },
      ...(canUpdate ? [{ key: 'update', label: needsReview(r) ? LABEL.reviewChanges : LABEL.update, icon: 'download' as const, disabled: !!pending(), onPick: () => void requestUpdate(r) }] : []),
      { key: 'copy', label: 'Copy path', icon: 'copy', onPick: () => void copyPath(r.path) },
      { key: 'catalog', label: 'View in catalog', icon: 'search', onPick: () => (location.hash = href(props.scenario, 'browse', ...r.id.split('/'))) },
      { key: 'sep', separator: true },
      { key: 'remove', label: 'Remove import', icon: 'x', danger: true, disabled: !!pending(), onPick: () => void requestRemove(r) },
    ];
  };
  const copyPath = async (path: string) => {
    const ok = await copyText(path);
    pushToast({ tone: ok ? 'success' : 'info', title: ok ? 'Copied path' : 'Path', description: path, ttl: 2500 });
  };
  // Workers linked to GitHub show that login's avatar in place of the kind icon.
  const githubOf = (id: string): string | null => entries().find((e) => e.id === id)?.github?.[0] ?? null;
  const importLead = (id: string, size = 18) => (
    <Show when={githubOf(id)} fallback={<Icon name={kindIcon(kindOf(id))} size={size === 18 ? 15 : 16} />}>
      {(gh) => <GithubAvatar login={gh()} size={size} />}
    </Show>
  );

  // One import row: icon, name, (in a kind folder) one short state tag, and its one action.
  const importRow = (r: StatusRow, group: ImportGroupKey, tagged: boolean) => {
    const tag = () => (tagged ? importTag(r) : null);
    return (
      <ListRow
        lead={importLead(r.id)}
        name={nameOf(r.id)}
        meta={<Show when={githubOf(r.id)}>{(gh) => <span>@{gh()}</span>}</Show>}
        title={`${r.id} · ${importStateText(r)}`}
        href={detailHref(r.id)}
        selected={detailId() === r.id}
        state={<Show when={tag()}>{(t) => <StateWord tone={t().tone}>{t().text}</StateWord>}</Show>}
        action={rowAction(r, group)}
        menu={<OverflowMenu label={`More for ${r.id}`} disabled={!!pending()} items={rowMenu(r)} />}
        onContextMenu={(ev) => openContextMenu(ev, importMenu(r), `Import ${r.id}`)}
      />
    );
  };

  // A drilled-in folder in the grid view: one card per import, the ones that need you first.
  const importCards = () => {
    const order = IMPORT_GROUPS.map((g) => g.key);
    const items = (): CardItem[] =>
      groups()
        .flatMap((g) => g.rows.map((r) => ({ r, g: g.key })))
        .sort((a, b) => order.indexOf(a.g) - order.indexOf(b.g))
        .map(({ r, g }) => {
          const tag = importTag(r);
          const gh = githubOf(r.id);
          return {
            key: r.id,
            lead: importLead(r.id, 32),
            name: nameOf(r.id),
            sub: gh ? `@${gh}` : undefined,
            desc: entries().find((e) => e.id === r.id)?.summary ?? <span class="mono">{r.path}</span>,
            state: tag ? <StateWord tone={tag.tone}>{tag.text}</StateWord> : <StateWord tone="success">Up to date</StateWord>,
            action: rowAction(r, g),
            href: detailHref(r.id),
            selected: detailId() === r.id,
            title: `${r.id} · ${importStateText(r)}`,
            onContextMenu: (ev: MouseEvent) => openContextMenu(ev, importMenu(r), `Import ${r.id}`),
          };
        });
    return <CardGrid label={folderLabel(folder() as string)} items={items()} />;
  };

  // A kind folder lists its imports flat, the ones that need you first, each with its state tag.
  const kindList = () => {
    const order = IMPORT_GROUPS.map((g) => g.key);
    const rows = () => groups().flatMap((g) => g.rows.map((r) => ({ r, g: g.key }))).sort((a, b) => order.indexOf(a.g) - order.indexOf(b.g));
    return (
      <div class="list list--flat" role="list" aria-label={folderLabel(folder() as string)}>
        <For each={rows()}>{(x) => importRow(x.r, x.g, true)}</For>
      </div>
    );
  };

  const groupedList = () => (
    <For each={groups()}>
      {(g) => (
        <div class="group">
          <SectionHeader
            label={g.label}
            count={g.rows.length}
            tone={g.tone}
            action={groupAction(g.key)}
            collapsed={isCollapsed(g.key)}
            onToggle={g.key === 'uptodate' ? () => toggleGroup(g.key) : undefined}
          />
          <Show when={!isCollapsed(g.key)}>
            <div class="list" role="list" aria-label={g.label}>
              <For each={g.rows}>{(r) => importRow(r, g.key, false)}</For>
            </div>
          </Show>
        </div>
      )}
    </For>
  );

  const candidatesList = () => (
    <Show when={shownCandidates().length}>
      <div class="group">
        <SectionHeader
          label="Found in this project"
          count={shownCandidates().length}
          note={<span title={`${adoptCountText(candidates().length)}: adopting records identical files in stack.toml, and lists differing files without writing anything`}>adopting never changes files</span>}
        />
        <div class="list" role="list" aria-label="Found in this project">
          <For each={shownCandidates()}>
            {(c) => (
              <ListRow
                icon="folder"
                name={c.id}
                title={`${c.folder}${c.to ? ` · adopts into ${c.to}` : ''}`}
                state={
                  <Show when={hints()[c.id]}>
                    {(h) => <StateWord tone={h() === 'identical' ? 'success' : 'warning'}>{h() === 'identical' ? 'Identical' : 'Differs'}</StateWord>}
                  </Show>
                }
                action={
                  <Button
                    size="sm"
                    title={hints()[c.id] === 'differs' ? 'The files differ, so this lists them and writes nothing' : 'Records these files in stack.toml without changing them'}
                    disabled={!!pending()}
                    onClick={() => adoptCandidate(c)}
                  >
                    {busyText(`adopt ${c.id}`, 'Adopt')}
                  </Button>
                }
              />
            )}
          </For>
        </div>
      </div>
    </Show>
  );

  // The folder overview: what needs you as cards with their group action, then one card per kind.
  const overviewCards = () => {
    const attention = () => groupImports(lock().rows).filter((g) => g.key !== 'uptodate');
    const needCount = () => attention().reduce((n, g) => n + g.rows.length, 0);
    const kindCards = (): FolderItem[] => [
      ...importFolders(lock().rows).map((f) => ({
        key: f.kind,
        label: f.label,
        icon: kindIcon(f.kind),
        meta: folderLine(f.rows.length, f.attention),
        onOpen: () => openFolder(`kind:${f.kind}`),
      })),
      ...(candidates().length
        ? [
            {
              key: 'found',
              label: 'Found in this project',
              icon: 'search' as const,
              meta: `${candidates().length} ${candidates().length === 1 ? 'folder' : 'folders'} to adopt`,
              title: 'Folders here that match stack entries: adopting records them without changing files',
              onOpen: () => openFolder('found'),
            },
          ]
        : []),
    ];
    return (
      <>
        {opOutput()}
        <Show when={attention().length}>
          <section class="fsection" aria-label="Needs you">
            <div class="fsection__head">
              <span class="fsection__label">Needs you</span>
              <span class="section__count">{needCount()}</span>
            </div>
            <FolderGrid
              variant="attention"
              label="Imports that need you"
              items={attention().map((g) => ({
                key: g.key,
                label: g.label,
                tone: g.tone === 'muted' ? undefined : g.tone,
                meta: folderLine(g.rows.length, 0),
                title: `Show the ${g.rows.length === 1 ? 'import' : 'imports'} in ${g.label}`,
                onOpen: () => openFolder(`state:${g.key}`),
                action: groupAction(g.key),
              }))}
            />
          </section>
        </Show>
        <section class="fsection" aria-label="Folders">
          <div class="fsection__head">
            <span class="fsection__label">Folders</span>
            <span class="section__count">{importFolders(lock().rows).length}</span>
          </div>
          <FolderGrid label="Imports by kind" items={kindCards()} />
        </section>
      </>
    );
  };

  // Folder cards, a folder's cards, or rows. Keyed on folder and view, so each level mounts (and enters) once.
  const cardsInFolder = () => view() === 'folders' && !!folder() && folder() !== 'found';
  const levelKey = () => `${folder() ?? ''}|${view()}`;
  const importsList = () => (
    <>
      <Show when={!detailId() && !overview()}>{opOutput()}</Show>
      <Show when={levelKey()} keyed>
      {(_k) => (
      <div class="morph" data-dir={untrack(drill)}>
        <Switch>
          <Match when={overview()}>{overviewCards()}</Match>
          <Match when={cardsInFolder() && groups().length}>{importCards()}</Match>
          <Match when={folderKind() && !searchingImports()}>{kindList()}</Match>
          <Match when={true}>
            {groupedList()}
            {candidatesList()}
          </Match>
        </Switch>
        <Show when={searchingImports() && !groups().length && !shownCandidates().length}>
          <EmptyState title={`Nothing matches “${filter().trim()}”`} body={folder() ? 'The filter matches import ids and paths in this folder.' : 'The filter matches import ids and paths.'} />
        </Show>
      </div>
      )}
      </Show>
    </>
  );

  // Where you are in the imports (`Imports / Workers`), the search and the Folders / List toggle.
  const importsCrumbs = (): Crumb[] => {
    const f = folder();
    const root: Crumb = { label: 'Imports', count: f ? null : lock().rows.length, onClick: f ? () => openFolder(null) : undefined };
    return f ? [root, { label: folderLabel(f), count: f === 'found' ? candidates().length : scopedRows().length }] : [root];
  };
  // The Imports tab already names the list: the crumbs row shows only once drilled in; search and the toggle sit in the header.
  const importsToolbar = () => <Crumbs label="Imports path" items={importsCrumbs()} back={{ label: 'Back to all imports', onClick: () => openFolder(null) }} />;
  const importsControls = () => (
    <>
      <SearchField value={filter()} onInput={setFilter} placeholder={folder() ? `Filter ${folderLabel(folder() as string).toLowerCase()}` : 'Filter imports'} />
      <ViewToggle
        label="Show imports as"
        value={view()}
        onChange={setView}
        options={[
          { value: 'folders', label: 'Folders', icon: 'grid' },
          { value: 'list', label: 'List', icon: 'list' },
        ]}
      />
    </>
  );

  const emptyProject = () => (
    <>
      <EmptyState
        icon="box"
        title="Nothing imported yet"
        body="Import skills, styles and components from Browse, or adopt folders that are already here."
        actions={
          <>
            <Button
              variant="obsidian"
              onClick={() => {
                location.hash = href(props.scenario, 'browse');
              }}
            >
              <Icon name="compass" size={14} /> Browse catalog
            </Button>
            <Button disabled={!!pending() || picking()} onClick={() => void pickFlow()}>
              {picking() ? 'Picking…' : 'Adopt a folder…'}
            </Button>
            <Show when={needsInit()}>
              <button
                type="button"
                class="textlink"
                title="No stack.toml here yet: init creates it so imports have somewhere to live. Also adds the managed .gitignore block and migrates a legacy stack.lock.json"
                disabled={!!pending()}
                onClick={() => void run(init)}
              >
                {busyText('init', 'Create stack.toml')}
              </button>
            </Show>
          </>
        }
      />
      {opOutput()}
      {candidatesList()}
    </>
  );

  // The import's details: one compact header (kind, name, its one action, ⋯), a strip of facts and the review.
  const details = (row: () => StatusRow, leaving: () => boolean) => {
    const r = row;
    const upstream = () => r().upstreamCount ?? 0;
    const canUpdate = () => !r().gone && upstream() > 0;
    const miss = () => missingOf(r());
    const edited = () => editedOf(r());
    const entry = () => entries().find((e) => e.id === r().id);
    const restore = () => void runGuarded('restore-entry', async () => void (await run(restoreRow(r().id))));
    const tone = () => (r().gone ? 'error' : miss().length || canUpdate() || edited().length ? 'warning' : 'success');
    const menu = (): OverflowItem[] => {
      const items: OverflowItem[] = [];
      // The second applicable action goes in ⋯, never a second filled button.
      if (miss().length && canUpdate())
        items.push({ key: `update ${r().id}`, label: needsReview(r()) ? LABEL.reviewChanges : LABEL.update, onPick: () => void requestUpdate(r()) });
      return [...items, ...rowMenu(r())()];
    };
    return (
      <DetailsPane
        label={`Import ${r().id}`}
        crumb={cap(pluralOf(kindOf(r().id)))}
        title={nameOf(r().id)}
        summary={entry()?.summary}
        leaving={leaving()}
        onClose={() => {
          location.hash = href(props.scenario, 'project');
        }}
        notice={opOutput()}
        actions={
          <>
            <Switch>
              <Match when={miss().length}>
                <Button variant="obsidian" size="sm" title="Puts back this import’s missing files from the stack; your edits are never touched" disabled={!!pending()} onClick={restore}>
                  {busyText(`restore ${r().id}`, restoreRowLabel(r()))}
                </Button>
              </Match>
              <Match when={canUpdate()}>
                <Button
                  variant="obsidian"
                  size="sm"
                  title={needsReview(r()) ? 'You and upstream both changed files: read the changes below first' : 'Brings the stack’s changes in; conflicts get <<<<<<< markers'}
                  disabled={!!pending()}
                  onClick={() => void requestUpdate(r())}
                >
                  {busyText(`update ${r().id}`, needsReview(r()) ? LABEL.reviewChanges : LABEL.update)}
                </Button>
              </Match>
            </Switch>
            <OverflowMenu label="Import actions" disabled={!!pending() || picking()} items={menu} />
          </>
        }
      >
        <MetaStrip
          items={[
            { label: 'State', value: <StateWord tone={tone()}>{importStateText(r())}</StateWord> },
            { label: 'Path', value: r().path, mono: true, copy: r().path, title: r().path },
            { label: 'Source', value: `@${r().commit.slice(0, 7)}`, mono: true, copy: r().commit, title: `Imported from stack commit ${r().commit}` },
            ...(githubOf(r().id)
              ? [{ label: 'GitHub', value: <GithubHandle login={githubOf(r().id) as string} you={!!authInfo()?.login && authInfo()?.login?.toLowerCase() === githubOf(r().id)?.toLowerCase()} /> }]
              : []),
          ]}
        />
        <Show when={hasChanges(r())} fallback={<p class="details__note dimtxt">Files match the lock: nothing changed upstream or here.</p>}>
          <Suspense>
            <ReviewChanges
              embedded
              row={r()}
              payload={payloadOf(r().id)}
              busy={!!pending()}
              updateLabel={bothSides(r().upstream ?? [], editedOf(r())) ? LABEL.reviewChanges : LABEL.update}
              onLoaded={(k) => setReviewed((s) => new Set<string>(s).add(k))}
              onUpdate={() => void requestUpdate(r())}
              onPreview={() => openPreview(r())}
              onClose={() => undefined}
            />
          </Suspense>
        </Show>
      </DetailsPane>
    );
  };

  const pickedHintOf = (c: AdoptCandidate) => pickedHints()[pickedHintKey(c)];

  return (
    <Show
      when={config()?.project}
      fallback={
        <div class="workspace">
          <Pane class="pane--list" label="Project">
            <EmptyState
              icon="folder"
              title="No project open"
              body="Open a project folder to see what it imports from the stack."
              actions={
                <Button variant="obsidian" onClick={switchProject}>
                  Open project…
                </Button>
              }
            />
          </Pane>
        </div>
      }
    >
      <div class="workspace" data-detail={detailId() ? '' : undefined}>
        <Pane
          class="pane--list"
          label="Project"
          header={
            <PaneHeader
              tabs={
                <Tabs
                  label="Project"
                  value={activeTab()}
                  onChange={setTab}
                  items={[
                    { key: 'imports' as ProjectTab, label: 'Imports', count: lock().rows.length || null },
                    ...(showBranches() ? [{ key: 'branches' as ProjectTab, label: 'Branches', count: branchInfo()?.branches.filter((b) => !b.isRemote).length || null }] : []),
                    ...(showThreads() ? [{ key: 'threads' as ProjectTab, label: 'Threads', count: t3Info()?.threads.length || null }] : []),
                  ]}
                />
              }
              controls={
                <>
                  <Show when={activeTab() === 'imports' && lock().rows.length}>{importsControls()}</Show>
                  {headerAction()}
                  <OverflowMenu label="Project actions" disabled={!!pending() || picking() || t3Loading()} items={paneMenu} />
                </>
              }
            />
          }
          toolbar={activeTab() === 'imports' && lock().rows.length && folder() ? importsToolbar() : undefined}
          notice={
            <Show when={report()?.errors?.[0] ?? lockError()}>
              {(e) => <NoticeStrip tone="error" role="alert">{e()}</NoticeStrip>}
            </Show>
          }
        >
          <Switch>
            <Match when={activeTab() === 'branches'}>
              <BranchesTab />
            </Match>
            <Match when={activeTab() === 'threads'}>
              <ThreadsTab />
            </Match>
            <Match when={!lockSettled() && !lock().rows.length}>
              <Skeleton rows={6} label="Reading the lock" />
            </Match>
            <Match when={!lock().rows.length}>{emptyProject()}</Match>
            <Match when={true}>{importsList()}</Match>
          </Switch>
        </Pane>
        {/* Keyed by id: switching imports morphs a fresh pane in; closing slides it out. */}
        <Presence when={detailId()}>
          {(id, leaving) => (
            <Show
              when={lock().rows.find((r) => r.id === id)}
              fallback={
                <Show when={lockSettled()}>
                  <DetailsPane
                    title="Not tracked"
                    leaving={leaving()}
                    onClose={() => {
                      location.hash = href(props.scenario, 'project');
                    }}
                  >
                    <EmptyState title="That import is not tracked here" body={`${id} is not in this project's stack.toml.`} />
                  </DetailsPane>
                </Show>
              }
            >
              {(r) => details(r, leaving)}
            </Show>
          )}
        </Presence>
      </div>
      <Show when={pickOpen()}>
        <Suspense>
          <AdoptDialog
            folder={picked()}
            error={pickError()}
            candidates={pickedCands()}
            hint={pickedHintOf}
            manualId={manualId()}
            suggestIds={suggestIds()}
            busyKey={pending()}
            picking={picking()}
            onManualId={setManualId}
            onAdopt={adoptPicked}
            onAdoptManual={submitManual}
            onPickAgain={() => void pickFlow()}
            onClose={closePick}
          />
        </Suspense>
      </Show>
      <Show when={preview()}>
        {(p) => (
          <Suspense>
            <UpdatePreview
              id={p().id}
              choices={p().choices}
              onClose={() => setPreview(null)}
              onConfirm={() => {
                const { id, choices } = p();
                setPreview(null);
                void runGuarded('update-entry', () => doUpdate(id, choices));
              }}
            />
          </Suspense>
        )}
      </Show>
    </Show>
  );
}
