// Shared app state: bridge config, node probe, workers, lock status, stack
// validation. Views keep their own local state (search text, form fields,
// op results).
import { batch, createMemo, createRoot, createSignal } from 'solid-js';
import { getVersion } from '@tauri-apps/api/app';
import { listen } from '@tauri-apps/api/event';
import {
  addRecentProject,
  authStatus,
  errText,
  getConfig,
  initStackRepo,
  linkStackCli,
  nodeStatus,
  pickFolder,
  readProjectFile,
  provisionStack,
  removeRecentProject,
  saveConfig,
  setRemoteProjectResolver,
  stackCliStatus,
  stackRun,
  validateProject,
  validateStack,
  type AppConfig,
  type AuthReport,
  type NodeStatus,
  type ProjectReport,
  type ProvisionReport,
  type StackReport,
} from './bridge';
import {
  fromStackOut,
  type JsonEntry,
  type ListJson,
  type StatusJson,
} from './json';
import { lacksMissing, toStatusRows, withMissing } from './json';
import { href, parseHash } from './router';
import { rowState, type LockStatus } from './parse';
import { clearT3Workspace, probeT3Status, refreshT3Workspace, t3Info } from './t3';
import { findRemoteTarget, isRemoteProject, remoteModeOf, remotesOf } from './remotes';
import { compactPath, reconcileRemembered } from './onboard';
import { pushToast } from './toast';
import { humanizeCliError, oneSentence, cliStatusText, provisionText } from './humanize';
import { retargetToast } from './undo';
import { textFingerprint } from './browseData';

export const [config, setConfig] = createSignal<AppConfig | null>(null);
export const [node, setNode] = createSignal<NodeStatus | null>(null);
export const [bootError, setBootError] = createSignal<string | null>(null);
// One-line notice when get_config recovered from a corrupt config.json
// (renamed aside to config.json.bad). Rendered once by App.
export const [configNotice, setConfigNotice] = createSignal<string | null>(null);
export const [report, setReport] = createSignal<ProjectReport | null>(null);
export const [workers, setWorkers] = createSignal<JsonEntry[]>([]);
// False until the first worker list settles (or fails): the who screen must
// not read "no workers" before the stack has been asked.
export const [workersLoaded, setWorkersLoaded] = createSignal(false);
export const [workersError, setWorkersError] = createSignal<string | null>(null);
export const [lock, setLock] = createSignal<LockStatus>(emptyLock());
// Why the last `status` read failed (null when it worked). The project page
// shows it instead of a misleading "nothing imported".
export const [lockError, setLockError] = createSignal<string | null>(null);
export const [busy, setBusy] = createSignal<string | null>(null);
export const [stack, setStack] = createSignal<StackReport | null>(null);
export const [authInfo, setAuthInfo] = createSignal<AuthReport | null>(null);
export const [authLoading, setAuthLoading] = createSignal(false);

/** Probe GitHub / local auth status and role for the active stack checkout. */
export async function refreshAuth(stackDir?: string | null, opts: { silent?: boolean } = {}): Promise<AuthReport | null> {
  const dir = stackDir !== undefined ? stackDir : (stack()?.path ?? config()?.stackPath ?? null);
  if (!opts.silent) setAuthLoading(true);
  try {
    const info = await authStatus(dir);
    lastAuthAt = Date.now();
    setAuthInfo(info);
    return info;
  } catch {
    return null;
  } finally {
    if (!opts.silent) setAuthLoading(false);
  }
}
// Release version from tauri.conf (matches the GitHub release tag minus
// the `v`). Null until boot resolves it (or when the bridge lacks it).
export const [appVersion, setAppVersion] = createSignal<string | null>(null);
// Newer release found by the startup check (event name must match
// UPDATE_AVAILABLE_EVENT in src-tauri/src/lib.rs). Null when up to date.
export const [appUpdate, setAppUpdate] = createSignal<string | null>(null);
// First-run onboarding: set when the user continues past "who" without a
// worker (empty stack or failed list). Session-only.
export const [workerSkipped, setWorkerSkipped] = createSignal(false);
// The worker and project are remembered across launches (config.json), so
// these start true once boot has reconciled them; they go false only while
// the user switches (the remembered answer stays preselected, and cancel
// just flips them back).
export const [whoDone, setWhoDone] = createSignal(true);
export const [projectDone, setProjectDone] = createSignal(true);
// Last failed user action (a save, a bad project path, a stack re-check).
// Rendered once by App as a conflict line; cleared by the next action.
export const [actionError, setActionError] = createSignal<string | null>(null);
// One quiet dismissible line about the `stack` terminal command: set after
// provisioning/picking (what the auto-link did) and at boot when a valid
// stack's command is not linked. offerLink adds the [add stack command]
// button; conflicts and plain reports dismiss with [x] only.
export type CliNote = { text: string; offerLink: boolean };
export const [cliNote, setCliNote] = createSignal<CliNote | null>(null);

export function dismissCliNote(): void {
  setCliNote(null);
}

let linkingCli = false;

/** Link the stack command from the quiet line's [add stack command] button. */
export async function addStackCommand(): Promise<void> {
  // Double-click guard: the first call owns the link (the shell also maps
  // a lost link race to a fresh status re-read, never a raw error).
  if (linkingCli) return;
  const c = config();
  if (!c) return;
  linkingCli = true;
  try {
    const l = await guard('stack command', () => linkStackCli(c.stackPath));
    setCliNote(l.status === 'linked-ok' ? null : { text: cliStatusText(l), offerLink: false });
  } catch (err) {
    setCliNote({ text: oneSentence(humanizeCliError(errText(err))), offerLink: false });
  } finally {
    linkingCli = false;
  }
}

/** Force the stack setup screen over a working stack (the "Open stack setup" action). */
export const [showSetup, setShowSetup] = createSignal(false);

/** Optional remote host handed off to Settings → Integrations for guided probe/setup. */
export type PendingRemoteSetup = { host: string; port?: number; label?: string };
export const [pendingRemoteSetup, setPendingRemoteSetup] = createSignal<PendingRemoteSetup | null>(null);

/** Imports that need a look: update available, edited or missing files. */
export const attentionCount = createRoot(() =>
  createMemo((): number => lock().rows.filter((r) => rowState(r) !== 'imported').length),
);

let bootedConfig: AppConfig | null = null;
export const project = (): string | null => config()?.project ?? null;
/** Active remote target when the open project is a `remote:<id>`, else null. */
export const activeRemote = () => findRemoteTarget(project(), remotesOf(config()));

setRemoteProjectResolver(() => {
  const c = config() ?? bootedConfig;
  return {
    remotes: remotesOf(c),
    mode: remoteModeOf(c),
    stackPath: stack()?.path ?? c?.stackPath ?? null,
  };
});
export const workerName = (): string | null => config()?.worker ?? null;

function emptyLock(): LockStatus {
  return { commit: null, rows: [] };
}

/** Empty the lock view; the next read lands whatever it says, even a reply equal to the last one. */
function clearLock(): void {
  lastLock = null;
  setLock(emptyLock());
}

// Labels of the operations in flight; the newest one names the busy text.
// A stack, not a single label, so a finishing op never clears another's.
const inflight: string[] = [];

async function guard<T>(label: string, fn: () => Promise<T>): Promise<T> {
  inflight.push(label);
  setBusy(label);
  try {
    return await fn();
  } finally {
    inflight.splice(inflight.lastIndexOf(label), 1);
    setBusy(inflight[inflight.length - 1] ?? null);
  }
}

/**
 * Save the config. Returns the error text on failure (the caller keeps its
 * previous config and decides where the message shows), null on success.
 */
async function persist(label: string, next: AppConfig): Promise<string | null> {
  try {
    // The worker and the project are remembered. A retargeted worktree is a
    // temporary target, so the project saved is the one the user opened.
    await guard(label, () => saveConfig({ ...next, project: homeProject }));
    return null;
  } catch (err) {
    return errText(err);
  }
}

/** Validate a project path; a bridge failure becomes an invalid report. */
async function checkProject(path: string): Promise<ProjectReport> {
  try {
    return await validateProject(path);
  } catch (err) {
    return { path, valid: false, markers: [], errors: [errText(err)] };
  }
}

// The project the user opened (what is remembered); the active target can
// differ while a worktree is retargeted.
let homeProject: string | null = null;

let booted = false;

// Startup: get_config → (validate_stack ‖ validate selected project) →
// workers → shell renders → (cli status ‖ lock ‖ T3). An unusable stack
// blocks the views (see StackSetup): every stack_run would fail without it.
// Runs once per session: the update listener must not be registered twice.
// Independent reads run side by side; validate_stack's report carries the
// node probe, so node is not started a second time just to check it.
export async function boot(): Promise<void> {
  if (booted) return;
  booted = true;
  try {
    const versionP = getVersion().then(
      (v) => v,
      () => null,
    );
    const listenP = listen<{ version: string }>('stack://update-available', (e) => {
      setAppUpdate(e.payload.version);
    }).catch(() => {
      // Plain-browser fixture has no event bridge; the badge just never fires.
    });
    const c = await getConfig();
    bootedConfig = c;
    // Older configs predate scanRoots; normalize so views can rely on it.
    if (!Array.isArray(c.scanRoots)) c.scanRoots = [];
    setConfigNotice(c.notice ?? null);
    // Stack, report and workers land before the config: the shell gates on
    // config, so it must never render against a half-loaded state. The
    // remembered worker and project are checked here, so a stale one shows
    // only its own onboarding step and the rest opens straight in.
    const [s, rep] = await Promise.all([
      validateStack(c.stackPath),
      c.project ? checkProject(c.project) : Promise.resolve(null),
    ]);
    const n = s.node ?? (await nodeStatus());
    const ver = await versionP;
    await listenP;
    batch(() => {
      setNode(n);
      setStack(s);
      setAppVersion(ver);
    });
    const savedWorker = c.worker;
    let workerNames: string[] | null = null;
    // When a worker is already remembered, don't block the initial shell paint on
    // a cold `list worker` CLI call; reconcile it in parallel once the shell shows.
    // On first run (no remembered worker), await workers first so 0-worker stacks
    // still skip the who step without flashing it.
    const deferWorkers = Boolean(s.valid && savedWorker);
    if (s.valid && !deferWorkers) {
      await refreshWorkers(c);
      if (!workersError()) workerNames = workers().map((w) => w.name);
    }
    const kept = reconcileRemembered({
      worker: c.worker,
      project: c.project,
      workerNames,
      projectValid: rep ? rep.valid : null,
    });
    c.worker = kept.worker;
    c.project = kept.project;
    homeProject = c.project;
    if (kept.droppedWorker || kept.droppedProject) {
      void persist('config', c);
      if (kept.droppedProject) {
        pushToast({ tone: 'warning', title: 'Last project is unavailable', description: kept.droppedProject });
      } else if (kept.droppedWorker) {
        pushToast({ tone: 'warning', title: `Worker ${kept.droppedWorker} is no longer in this stack`, description: 'Pick a worker to continue.' });
      }
    }
    batch(() => {
      setReport(c.project && rep?.valid ? rep : null);
      setConfig(c);
    });
    if (!s.valid) return;
    // The slow T3 read starts first; the cli line, auth, lock and deferred worker check run beside it.
    if (c.project && !isRemoteProject(c.project)) void refreshT3Workspace(c.project);
    else void probeT3Status();
    const workersP = deferWorkers
      ? refreshWorkers(c).then(() => {
          if (workersError()) return;
          const cur = config();
          if (!cur || cur.worker !== savedWorker) return;
          const names = workers().map((w) => w.name);
          const check = reconcileRemembered({ worker: cur.worker, project: cur.project, workerNames: names, projectValid: true });
          if (check.droppedWorker) {
            const next = { ...cur, worker: null };
            setConfig(next);
            void persist('config', next);
            pushToast({ tone: 'warning', title: `Worker ${check.droppedWorker} is no longer in this stack`, description: 'Pick a worker to continue.' });
          }
        })
      : null;
    // A valid stack whose `stack` command is not linked gets one quiet line
    // offering to add it. Advisory only: never blocks boot.
    const cliP = stackCliStatus(c.stackPath).then(
      (cli) => {
        if (cli.status !== 'linked-ok') {
          // Only a missing link is fixable in-app; conflicts just explain.
          setCliNote({ text: cliStatusText(cli), offerLink: cli.status === 'missing' });
        }
      },
      () => {
        // No cli state (older shell, odd checkout): stay quiet.
      },
    );
    await Promise.all([workersP, cliP, refreshAuth(s.path), c.project && n.ok ? refreshLock() : null]);
  } catch (err) {
    setBootError(errText(err));
  }
}

export async function refreshWorkers(from?: AppConfig): Promise<void> {
  const c = from ?? config();
  if (!c) return;
  setWorkersError(null);
  setWorkersLoaded(false);
  try {
    const out = await guard('workers', () =>
      stackRun('list', ['worker', '--json'], c.project ?? '.', c.stackPath),
    );
    // Data-driven: worker names come from the stack, never hardcoded here.
    setWorkers(fromStackOut<ListJson>(out).entries);
  } catch (err) {
    setWorkers([]);
    setWorkersError(errText(err));
  } finally {
    setWorkersLoaded(true);
  }
}

/** Re-validate the selected project (markers change after init). */
export async function refreshReport(): Promise<void> {
  const proj = config()?.project ?? null;
  if (!proj) {
    setReport(null);
    return;
  }
  const rep = await checkProject(proj);
  // Ignore the answer if the project changed while validating.
  if (config()?.project === proj) setReport(rep);
}

let lockSeq = 0;
// The last lock read that landed: which project, when, and the raw reply, so
// a repeat with nothing new neither re-renders nor asks the CLI too often.
let lastLock: { proj: string; at: number; raw: string; diskChecked: boolean } | null = null;

/** Background reads (focus, visibility, the timer) wait at least this long after the last read. */
const BACKGROUND_MIN_MS = 30_000;

let lastAuthAt = 0;
let backgroundRunning = false;
/**
 * Quiet refresh for the Project tab badge: on focus / visibility and every few
 * minutes. Skips while any operation runs (a read mid-import would lie), when
 * the lock was read in the last half minute (an alt-tab burst fires focus and
 * visibility together), and never shows the busy text.
 */
export async function backgroundRefresh(): Promise<void> {
  if (backgroundRunning || busy() !== null || inflight.length || stack()?.valid === false) return;
  const proj = config()?.project ?? null;
  const now = Date.now();
  const wantAuth = now - lastAuthAt >= BACKGROUND_MIN_MS;
  const wantProj = Boolean(proj && (!lastLock || lastLock.proj !== proj || now - lastLock.at >= BACKGROUND_MIN_MS));
  if (!wantAuth && !wantProj) return;
  backgroundRunning = true;
  try {
    const tasks: Promise<unknown>[] = [];
    if (wantAuth) tasks.push(refreshAuth(undefined, { silent: true }));
    if (wantProj && proj) tasks.push(refreshLock({ silent: true }), refreshT3Workspace(proj));
    await Promise.all(tasks);
  } finally {
    backgroundRunning = false;
  }
}

/**
 * Read the lock status. `maxAge` skips the read when this project's lock was
 * read that recently (a view opening right after boot or an import).
 */
export async function refreshLock(opts: { silent?: boolean; maxAge?: number } = {}): Promise<void> {
  const c = config();
  const proj = c?.project ?? null;
  if (opts.maxAge !== undefined && proj && lastLock?.proj === proj && Date.now() - lastLock.at < opts.maxAge && !lockError()) return;
  const seq = ++lockSeq;
  if (!c || !proj) {
    clearLock();
    setLockError(null);
    return;
  }
  let rows: LockStatus;
  let err: string | null = null;
  let raw: string | null = null;
  let diskChecked = false;
  try {
    const read = () => stackRun('status', ['--json'], proj, c.stackPath);
    const out = await (opts.silent ? read() : guard('status', read));
    const fp = out.code === 0 && !out.truncated ? textFingerprint(out.stdout) : '';
    // Same reply as the last read of this project, and no file check behind it: nothing changed.
    if (fp && lastLock?.proj === proj && !lastLock.diskChecked && lastLock.raw === fp) {
      if (seq === lockSeq && config()?.project === proj) {
        lastLock = { ...lastLock, at: Date.now() };
        setLockError(null);
      }
      return;
    }
    raw = fp || textFingerprint(out.stdout);
    const parsed = toStatusRows(fromStackOut<StatusJson>(out));
    // An older CLI counts a deleted file as a local change only; those rows are checked on disk.
    // Newer CLIs name each row's missing files; only an older CLI (no `missing` field) needs the file check.
    diskChecked = lacksMissing(parsed.rows);
    rows = diskChecked
      ? { ...parsed, rows: await withMissing(parsed.rows, async (p) => (await readProjectFile(proj, p)).exists) }
      : parsed;
  } catch (e) {
    rows = emptyLock();
    err = errText(e);
  }
  // Drop the answer if a newer refresh started or the project changed.
  if (seq === lockSeq && config()?.project === proj) {
    batch(() => {
      setLock(rows);
      setLockError(err);
    });
    lastLock = raw !== null && !err ? { proj, at: Date.now(), raw, diskChecked } : null;
  }
}

/** Re-run stack validation (after the override changes) and refresh data. */
export async function revalidateStack(prevalidated?: StackReport): Promise<void> {
  const c = config();
  if (!c) return;
  let s: StackReport;
  if (prevalidated) {
    s = prevalidated;
  } else {
    try {
      s = await validateStack(c.stackPath);
    } catch (err) {
      setActionError(errText(err));
      return;
    }
  }
  setStack(s);
  if (s.valid) setShowSetup(false);
  if (!s.valid) {
    // Nothing can be asked of an unusable stack: drop what the old one said.
    setWorkers([]);
    setWorkersError(null);
    setWorkersLoaded(false);
    clearLock();
    return;
  }
  await Promise.all([refreshWorkers(), refreshAuth(s.path)]);
  await refreshLock();
}

/** Save a stack override and revalidate. Returns the error text, or null. */
async function setStackOverride(next: AppConfig): Promise<string | null> {
  // A picked folder is checked before it is remembered: saving a bad one
  // would block the app on every launch until another is picked.
  let prevalidated: StackReport | undefined;
  if (next.stackPath) {
    try {
      const s = await validateStack(next.stackPath);
      if (!s.valid) return s.error ?? `${next.stackPath} is not a usable stack checkout.`;
      prevalidated = s;
    } catch (e) {
      return errText(e);
    }
  }
  const err = await persist('stack', next);
  if (err) return err;
  setConfig(next);
  await revalidateStack(prevalidated);
  return null;
}

/**
 * Folder-pick a stack checkout override, persist it, revalidate. Returns the
 * error text for the caller's notice (StackSetup) instead of the top bar.
 */
export async function chooseStackPath(): Promise<string | null> {
  const c = config();
  if (!c) return null;
  let dir: string | null = null;
  try {
    dir = await pickFolder();
  } catch (err) {
    return errText(err);
  }
  if (!dir) return null;
  const err = await setStackOverride({ ...c, stackPath: dir });
  if (err) return err;
  await autoLinkCli(dir, null);
  return null;
}

/**
 * Link the `stack` command after provisioning or picking a folder. Quiet
 * when already linked; otherwise one dismissible line says what happened
 * (linked, left alone, or off PATH). Never throws.
 */
async function autoLinkCli(stackDir: string | null, prefix: string | null): Promise<void> {
  try {
    const l = await guard('stack command', () => linkStackCli(stackDir));
    if (l.status === 'linked-ok') {
      // A fresh link gets its one quiet line; an already-correct link
      // stays silent (a provision prefix still shows on its own).
      const linked = l.message.startsWith('linked ') ? 'The `stack` command is now set up.' : null;
      const text = prefix && linked ? `${provisionText(prefix)} ${linked}` : (prefix ? provisionText(prefix) : linked);
      if (text) setCliNote({ text, offerLink: false });
      return;
    }
    setCliNote({ text: prefix ? `${provisionText(prefix)} ${cliStatusText(l)}` : cliStatusText(l), offerLink: false });
  } catch (err) {
    const why = oneSentence(humanizeCliError(errText(err)));
    setCliNote({ text: prefix ? `${provisionText(prefix)} ${why}` : why, offerLink: false });
  }
}

/**
 * Fetch the stack checkout from the setup screen (get stack). Returns the
 * error text for the caller's notice on failure, null on success (the
 * provision + link report lands on the quiet cli line instead, since the
 * setup screen unmounts).
 */
export async function provisionCheckout(opts?: { repo?: string; dest?: string }): Promise<string | null> {
  const c = config();
  if (!c) return null;
  let r: ProvisionReport;
  try {
    r = await guard('get stack', () => provisionStack(opts));
  } catch (err) {
    return errText(err);
  }
  if (!r || typeof r.status !== 'string') return errText(r);
  if (r.status === 'manual' || !r.path) return r.message;
  // Rust already pinned the path in the settings; mirror it locally so the
  // revalidation below (and the session) uses this checkout.
  const next: AppConfig = {
    ...c,
    stackPath: r.path,
    ...(opts?.repo ? { stackRepo: opts.repo } : {}),
  };
  setConfig(next);
  await revalidateStack();
  await autoLinkCli(r.path, r.message);
  return null;
}

/** Create and initialize a new local stack repository in a picked folder. */
export async function createLocalStack(destDir: string): Promise<string | null> {
  const c = config();
  if (!c) return null;
  let r: ProvisionReport;
  try {
    r = await guard('init stack', () => initStackRepo(destDir));
  } catch (err) {
    return errText(err);
  }
  if (!r || typeof r.status !== 'string') return errText(r);
  if (r.status === 'manual' || !r.path) return r.message;
  const err = await setStackOverride({ ...c, stackPath: r.path });
  if (err) return err;
  // Locally initialized stack repositories ship `tools/stack/cli.mjs` without
  // a `bin/stack` shell shim, so skip CLI linking to avoid a misleading notice.
  if (r.status === 'initialized') {
    pushToast({ tone: 'success', title: 'Local stack repository created', description: compactPath(r.path) });
  } else {
    await autoLinkCli(r.path, r.message);
  }
  return null;
}

/** Update and persist non-project config fields (e.g. scanRoots, stackRepo, marketplaces). */
export async function saveAppConfig(patch: Partial<AppConfig>): Promise<string | null> {
  const c = config();
  if (!c) return 'No configuration loaded.';
  const next: AppConfig = { ...c, ...patch };
  const err = await persist('settings', next);
  if (err) {
    setActionError(err);
    return err;
  }
  setConfig(next);
  return null;
}

/** Clear the override (back to automatic lookup) and revalidate. */
export async function clearStackPath(): Promise<void> {
  const c = config();
  if (!c) return;
  const err = await setStackOverride({ ...c, stackPath: null });
  if (err) setActionError(err);
}

/**
 * Set (or clear) the worker and remember it. The screen changes first; a
 * failed save surfaces as an error line and the worker still applies for
 * this session.
 */
export async function chooseWorker(name: string | null): Promise<void> {
  const c = config();
  if (!c) return;
  setActionError(null);
  const next = { ...c, worker: name };
  setWhoDone(name !== null);
  setWorkerSkipped(false);
  setConfig(next);
  const err = await persist('config', next);
  if (err) setActionError(err);
}

/** Continue past who without a user (empty stack or failed list). */
export function skipWorker(): void {
  setWorkerSkipped(true);
  setWhoDone(true);
}

/** Open the who step again (the pill, the palette). The current worker stays preselected and remembered until another is picked. */
export function switchWorker(): void {
  setWhoDone(false);
}

/** Leave the who step without changing the worker (Esc). Only when there is one to go back to. */
export function cancelSwitchWorker(): boolean {
  const c = config();
  if (!c?.worker && !workerSkipped()) return false;
  setWhoDone(true);
  return true;
}

/** Open the project step again; the current project stays remembered until another is picked. */
export function switchProject(): void {
  setProjectDone(false);
}

/** Leave the project step without changing the project (Esc). Only when there is one to go back to. */
export function cancelSwitchProject(): boolean {
  if (!config()?.project) return false;
  setProjectDone(true);
  return true;
}

/**
 * Select a project, or clear it with null (back to the project screen). An
 * invalid path is not selected: the validation error becomes actionError and
 * the current screen stays.
 */
export async function chooseProject(path: string | null): Promise<void> {
  const c = config();
  if (!c) return;
  setActionError(null);
  if (!path) {
    homeProject = null;
    const next = { ...c, project: null };
    setReport(null);
    clearLock();
    setProjectDone(false);
    clearT3Workspace();
    setConfig(next);
    return;
  }
  const rep = await checkProject(path);
  if (!rep.valid) {
    setActionError(rep.errors[0] ?? `${path} is not a usable project folder.`);
    return;
  }
  const next = { ...(config() ?? c), project: path };
  // Remote projects live in config.remotes, not recentProjects.
  const remote = isRemoteProject(path);
  const cfg = remote ? next : await addRecentProject(path).catch(() => next);
  homeProject = rep.path;
  void persist('config', { ...cfg, worker: next.worker, project: rep.path });
  batch(() => {
    setConfigNotice(cfg.notice ?? null);
    setReport(rep);
    clearLock();
    setProjectDone(true);
    setConfig({ ...cfg, worker: next.worker, project: rep.path });
  });
  // Opening a project lands on the project page, whatever route was showing.
  location.hash = href(parseHash(location.hash).scenario, 'project');
  if (remote) clearT3Workspace();
  else void refreshT3Workspace(rep.path);
  await refreshLock();
}

/**
 * Unlist a project: drop it from recents without touching any files. When it
 * is the open project (or the repo the open worktree belongs to), the
 * project closes the way chooseProject(null) does, back to the project step.
 * Returns the error text, or null on success.
 */
export async function unlistProject(path: string): Promise<string | null> {
  const c = config();
  if (!c) return 'No configuration loaded.';
  setActionError(null);
  let cfg: AppConfig;
  try {
    cfg = await removeRecentProject(path);
  } catch (e) {
    const msg = errText(e);
    setActionError(msg);
    return msg;
  }
  const cur = config() ?? c;
  const wasActive = cur.project === path || homeProject === path;
  if (wasActive) {
    homeProject = null;
    setReport(null);
    clearLock();
    setProjectDone(false);
    clearT3Workspace();
  }
  // The session's worker stays, as in chooseProject.
  setConfig({ ...cfg, worker: cur.worker, project: wasActive ? null : cur.project });
  return null;
}

/**
 * Switch the active target folder to another worktree/branch of the current
 * repo without adding temporary worktree paths to recent projects or leaving
 * the current view.
 */
export async function switchTargetDir(path: string, opts: { quiet?: boolean } = {}): Promise<void> {
  const c = config();
  if (!c || c.project === path) return;
  const from = c.project;
  setActionError(null);
  const rep = await checkProject(path);
  if (!rep.valid) {
    const msg = rep.errors[0] ?? `${path} is not a usable worktree folder.`;
    setActionError(msg);
    pushToast({ tone: 'error', title: 'Could not switch folders', description: oneSentence(humanizeCliError(msg)) });
    return;
  }
  const branch = t3Info()?.worktrees.find((w) => w.path === path || w.path === rep.path)?.branch ?? null;
  setReport(rep);
  clearLock();
  setConfig({ ...(config() ?? c), project: rep.path });
  void refreshT3Workspace(rep.path);
  await refreshLock();
  if (opts.quiet) return;
  pushToast(retargetToast(branch ?? path, from, (back) => void switchTargetDir(back, { quiet: true })));
}
