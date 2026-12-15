// Settings view (`#/settings`): Account, Stack repository, Appearance,
// Shortcuts, Integrations (CLI, T3 Code), Remote hosts (T3 Connect, SSH
// remote projects), and Advanced (scan roots, custom repo URL).
import { For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import {
  errText,
  pickFolder,
  pullStack,
  stackCliStatus,
  t3OpenApp,
  t3RegisterProject,
  type CliStatus,
} from '../bridge';
import {
  addStackCommand,
  authInfo,
  authLoading,
  chooseStackPath,
  clearStackPath,
  config,
  refreshAuth,
  revalidateStack,
  saveAppConfig,
  setShowSetup,
  stack,
} from '../store';
import { refreshT3Workspace, t3Info, t3Loading } from '../t3';
import { clearCatalogs } from '../browseData';
import { mac } from '../commands';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_META,
  eventToBinding,
  formatShortcut,
  recordingShortcut,
  resetShortcuts,
  saveShortcuts,
  setRecordingShortcut,
  shortcuts,
  type ShortcutId,
} from '../shortcuts';
import { setTheme, theme } from '../theme';
import { Alert, Button, CliErr, LinkButton, Rich } from '../ui';
import { Icon } from '../icons';
import { href } from '../router';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { cliStatusText } from '../humanize';
import { canManageRepo, roleLabel } from './Home';
import { RemoteHosts } from './RemoteHosts';

export const SETTINGS_SECTIONS = [
  { id: 'settings-account', label: 'Account', icon: 'user' },
  { id: 'settings-stack', label: 'Stack repository', icon: 'layers' },
  { id: 'settings-appearance', label: 'Appearance', icon: 'sun' },
  { id: 'settings-shortcuts', label: 'Shortcuts', icon: 'keyboard' },
  { id: 'settings-integrations', label: 'Integrations', icon: 'terminal' },
  { id: 'settings-remotes', label: 'Remote hosts', icon: 'server' },
  { id: 'settings-advanced', label: 'Advanced', icon: 'settings' },
] as const;

export default function Settings(props: { scenario: string }) {
  const [repoDraft, setRepoDraft] = createSignal(config()?.stackRepo ?? '');
  const [savingRepo, setSavingRepo] = createSignal(false);
  const [pulling, setPulling] = createSignal(false);
  const [pullNote, setPullNote] = createSignal<string | null>(null);
  const [stackErr, setStackErr] = createSignal<string | null>(null);
  const [changingStack, setChangingStack] = createSignal(false);

  const [newRoot, setNewRoot] = createSignal('');
  const [cliState, setCliState] = createSignal<CliStatus | null>(null);
  const [cliBusy, setCliBusy] = createSignal(false);
  const [t3Busy, setT3Busy] = createSignal(false);

  const auth = () => authInfo();

  const scanRoots = createMemo(() => {
    const c = config();
    if (!c) return [];
    const list: string[] = [];
    if (c.scanRoot?.trim()) list.push(c.scanRoot.trim());
    for (const r of c.scanRoots ?? []) {
      const t = r.trim();
      if (t && !list.includes(t)) list.push(t);
    }
    return list;
  });

  const hasCustomShortcuts = createMemo(() => {
    const sc = shortcuts();
    return (Object.keys(DEFAULT_SHORTCUTS) as ShortcutId[]).some((k) => sc[k] !== DEFAULT_SHORTCUTS[k]);
  });

  function stopRecording(): void {
    setRecordingShortcut(null);
    window.removeEventListener('keydown', onRecordKey, true);
  }

  function onRecordKey(ev: KeyboardEvent): void {
    const id = recordingShortcut();
    if (!id) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === 'Escape') {
      stopRecording();
      return;
    }
    const binding = eventToBinding(ev);
    if (!binding) return;
    saveShortcuts({ [id]: binding });
    stopRecording();
    pushToast({
      tone: 'success',
      title: 'Shortcut updated',
      description: formatShortcut(binding, mac),
      ttl: 2000,
    });
  }

  function startRecording(id: ShortcutId): void {
    if (recordingShortcut() === id) {
      stopRecording();
      return;
    }
    setRecordingShortcut(id);
    window.removeEventListener('keydown', onRecordKey, true);
    window.addEventListener('keydown', onRecordKey, true);
  }

  function handleResetShortcuts(): void {
    stopRecording();
    resetShortcuts();
    pushToast({ tone: 'info', title: 'Restored default shortcuts', ttl: 2000 });
  }

  onCleanup(() => {
    stopRecording();
  });

  async function refreshCli(): Promise<void> {
    try {
      setCliState(await stackCliStatus(config()?.stackPath));
    } catch {
      setCliState(null);
    }
  }

  onMount(() => {
    void refreshCli();
  });

  async function saveRepoUrl(): Promise<void> {
    setSavingRepo(true);
    setStackErr(null);
    const val = repoDraft().trim() || null;
    const err = await saveAppConfig({ stackRepo: val });
    setSavingRepo(false);
    if (err) {
      setStackErr(err);
    } else {
      pushToast({ tone: 'success', title: 'Stack repository URL saved', ttl: 2500 });
    }
  }

  async function runPull(): Promise<void> {
    if (pulling()) return;
    setPulling(true);
    setPullNote(null);
    setStackErr(null);
    try {
      const msg = await pullStack(config()?.stackPath ?? undefined);
      clearCatalogs();
      await revalidateStack();
      setPullNote(msg || 'Up to date.');
      pushToast({ tone: 'success', title: 'Pulled latest stack', description: msg || 'Catalog refreshed.' });
    } catch (err) {
      setStackErr(errText(err));
      toastFailure('Could not pull stack repository', err);
    } finally {
      setPulling(false);
    }
  }

  async function pickStack(): Promise<void> {
    setStackErr(null);
    const err = await chooseStackPath();
    if (err) setStackErr(err);
    else {
      await refreshCli();
      setChangingStack(false);
      pushToast({ tone: 'success', title: 'Stack repository updated' });
    }
  }

  async function addScanRoot(dir: string): Promise<void> {
    const trimmed = dir.trim();
    if (!trimmed) return;
    const current = scanRoots();
    if (current.includes(trimmed)) return;
    const next = [...current, trimmed];
    const err = await saveAppConfig({ scanRoot: next[0] ?? null, scanRoots: next.slice(1) });
    if (!err) {
      setNewRoot('');
      pushToast({ tone: 'success', title: 'Scan root added', description: trimmed, ttl: 2500 });
    }
  }

  async function pickScanRoot(): Promise<void> {
    try {
      const dir = await pickFolder();
      if (dir) await addScanRoot(dir);
    } catch (err) {
      toastFailure('Could not pick folder', err);
    }
  }

  async function removeScanRoot(target: string): Promise<void> {
    const next = scanRoots().filter((r) => r !== target);
    const err = await saveAppConfig({ scanRoot: next[0] ?? null, scanRoots: next.slice(1) });
    if (!err) pushToast({ tone: 'info', title: 'Scan root removed', description: target, ttl: 2500 });
  }

  async function installCli(): Promise<void> {
    setCliBusy(true);
    try {
      await addStackCommand();
      await refreshCli();
    } finally {
      setCliBusy(false);
    }
  }

  async function registerT3(): Promise<void> {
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

  async function openT3(): Promise<void> {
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

  return (
    <div class="settings">
      <header class="settings__header">
        <h1 class="doc-title">Settings</h1>
      </header>

      {/* 1. Account */}
      <section id="settings-account" class="settings__section" aria-labelledby="set-account">
        <h2 id="set-account" class="settings__head">Account</h2>
        <div class="settings__row">
          <div class="settings__row-main">
            <div class="settings__row-title">
              <span>{auth()?.signedIn && auth()?.login ? `@${auth()?.login}` : 'Not signed in'}</span>
              <Show when={auth()}>
                {(a) => <span class="dimtxt">· {roleLabel(a().role)}</span>}
              </Show>
            </div>
            <Show when={auth()?.name}>
              <span class="dimtxt">{auth()?.name}</span>
            </Show>
          </div>
          <div class="settings__row-actions">
            <Show when={canManageRepo(auth())}>
              <LinkButton size="sm" variant="ghost" href={href(props.scenario, 'repo', 'access')}>
                Manage access
              </LinkButton>
            </Show>
            <Button size="sm" variant="ghost" disabled={authLoading()} onClick={() => void refreshAuth()}>
              <Icon name="refresh" size={13} /> {authLoading() ? 'Checking…' : 'Refresh auth'}
            </Button>
          </div>
        </div>
      </section>

      {/* 2. Stack Repository (condensed 1-row summary + Change…) */}
      <section id="settings-stack" class="settings__section" aria-labelledby="set-stack">
        <h2 id="set-stack" class="settings__head">Stack repository</h2>
        <div class="settings__row">
          <div class="settings__row-main">
            <div class="settings__row-title">
              <span class="mono settings__path" title={stack()?.path ?? ''}>
                {stack()?.path ?? 'Not configured'}
              </span>
              <Show when={!stack()?.valid}>
                <span class="settings__status-err">Needs setup</span>
              </Show>
            </div>
          </div>
          <div class="settings__row-actions">
            <Button size="sm" variant="ghost" disabled={pulling() || !stack()?.valid} onClick={() => void runPull()}>
              <Icon name="refresh" size={13} /> {pulling() ? 'Pulling…' : 'Pull latest'}
            </Button>
            <Button size="sm" onClick={() => setChangingStack((v) => !v)}>
              {changingStack() ? 'Done' : 'Change…'}
            </Button>
          </div>
        </div>
        <Show when={stackErr()}>{(m) => <CliErr text={m()} />}</Show>
        <Show when={pullNote()}>
          {(m) => <Alert tone="success" role="status">{m()}</Alert>}
        </Show>
        <Show when={changingStack()}>
          <div class="settings__actions">
            <Button size="sm" onClick={() => void pickStack()}>Pick folder…</Button>
            <Show when={config()?.stackPath}>
              <Button size="sm" variant="ghost" onClick={() => void clearStackPath()}>Use automatic lookup</Button>
            </Show>
            <Button size="sm" variant="ghost" onClick={() => setShowSetup(true)}>Open stack setup</Button>
          </div>
        </Show>
      </section>

      {/* 3. Appearance */}
      <section id="settings-appearance" class="settings__section" aria-labelledby="set-appearance">
        <h2 id="set-appearance" class="settings__head">Appearance</h2>
        <div class="settings__row">
          <div class="settings__row-main">
            <span class="settings__row-title">Theme</span>
            <span class="dimtxt">Choose light or dark surfaces.</span>
          </div>
          <div class="sa-segmented-control sa-segmented-control--sub" role="group" aria-label="Color theme">
            <button
              type="button"
              class="sa-segmented-control__item"
              aria-pressed={theme() === 'light'}
              data-checked={theme() === 'light' ? '' : undefined}
              onClick={() => setTheme('light')}
            >
              <Icon name="sun" size={13} /> Light
            </button>
            <button
              type="button"
              class="sa-segmented-control__item"
              aria-pressed={theme() === 'dark'}
              data-checked={theme() === 'dark' ? '' : undefined}
              onClick={() => setTheme('dark')}
            >
              <Icon name="moon" size={13} /> Dark
            </button>
          </div>
        </div>
      </section>

      {/* 4. Shortcuts */}
      <section id="settings-shortcuts" class="settings__section" aria-labelledby="set-shortcuts">
        <div class="proj-summary__head-row">
          <h2 id="set-shortcuts" class="settings__head">Shortcuts</h2>
          <div class="proj-summary__head-actions">
            <Button size="sm" variant="ghost" disabled={!hasCustomShortcuts()} onClick={handleResetShortcuts}>
              Reset defaults
            </Button>
          </div>
        </div>
        <p class="dimtxt">Click any keycap to record a new shortcut. Press Esc to cancel.</p>
        <div class="shortcuts-list">
          <For each={SHORTCUT_META}>
            {(item) => {
              const isRecording = () => recordingShortcut() === item.id;
              const binding = () => shortcuts()[item.id];
              return (
                <div class="shortcuts-row">
                  <div class="shortcuts-row__main">
                    <span class="shortcuts-row__label">{item.label}</span>
                    <span class="dimtxt shortcuts-row__desc">{item.description}</span>
                  </div>
                  <button
                    type="button"
                    class="shortcut-cap"
                    data-recording={isRecording() ? '' : undefined}
                    aria-label={`${item.label}: ${isRecording() ? 'Press keys' : formatShortcut(binding(), mac)}. Click to rebind.`}
                    onClick={() => startRecording(item.id)}
                  >
                    <Show when={!isRecording()} fallback={<span>Press keys…</span>}>
                      <kbd class="mono">{formatShortcut(binding(), mac)}</kbd>
                    </Show>
                  </button>
                </div>
              );
            }}
          </For>
        </div>
      </section>

      {/* 5. Integrations (CLI, T3 Code) */}
      <section id="settings-integrations" class="settings__section" aria-labelledby="set-integrations">
        <h2 id="set-integrations" class="settings__head">Integrations</h2>

        {/* CLI command */}
        <div class="settings__subgroup">
          <h3 class="settings__subhead">CLI command</h3>
          <Show when={cliState()} fallback={<p class="dimtxt">Checking CLI status…</p>}>
            {(st) => (
              <div class="settings__row">
                <div class="settings__row-main">
                  <div class="settings__row-title">
                    <span class="dimtxt"><Rich text={cliStatusText(st())} /></span>
                  </div>
                </div>
                <div class="settings__row-actions">
                  <Show when={st().status !== 'linked-ok'}>
                    <Button variant="obsidian" size="sm" disabled={cliBusy()} onClick={() => void installCli()}>
                      {cliBusy() ? 'Installing…' : 'Install CLI link'}
                    </Button>
                  </Show>
                  <Button size="sm" variant="ghost" onClick={() => void refreshCli()}>
                    Re-check
                  </Button>
                </div>
              </div>
            )}
          </Show>
        </div>

        {/* T3 Code */}
        <div class="settings__subgroup">
          <h3 class="settings__subhead">T3 Code</h3>
          <div class="settings__row">
            <div class="settings__row-main">
              <div class="settings__row-title">
                <span>
                  {t3Info()?.t3Available ? `Connected${t3Info()?.t3Version ? ` (${t3Info()?.t3Version})` : ''}` : 'Not connected'}
                </span>
                <Show when={t3Info()?.t3Available}>
                  <span class="dimtxt">
                    · {t3Info()?.registered
                      ? `${t3Info()?.threads.length ?? 0} thread(s) · ${t3Info()?.worktrees.length ?? 0} worktree(s)`
                      : 'Current project is not registered in T3 Code yet.'}
                  </span>
                </Show>
                <Show when={!t3Info()?.t3Available && t3Info()?.t3Error}>
                  <span class="dimtxt">· {t3Info()?.t3Error}</span>
                </Show>
              </div>
            </div>
            <div class="settings__row-actions">
              <Button
                size="sm"
                variant="ghost"
                disabled={t3Loading() || !config()?.project}
                onClick={() => void refreshT3Workspace(config()?.project ?? null)}
              >
                <Icon name="refresh" size={13} /> {t3Loading() ? 'Checking…' : 'Check'}
              </Button>
              <Show when={t3Info()?.t3Available && !t3Info()?.registered && config()?.project}>
                <Button size="sm" variant="obsidian" disabled={t3Busy()} onClick={() => void registerT3()}>
                  {t3Busy() ? 'Registering…' : 'Register'}
                </Button>
              </Show>
              <Show when={t3Info()?.t3Available && t3Info()?.registered && config()?.project}>
                <Button size="sm" variant="ghost" disabled={t3Busy()} onClick={() => void openT3()}>
                  Open <Icon name="arrowUpRight" size={13} />
                </Button>
              </Show>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Remote hosts (T3 Connect environments, SSH remote projects) */}
      <section id="settings-remotes" class="settings__section" aria-labelledby="set-remotes">
        <h2 id="set-remotes" class="settings__head">Remote hosts</h2>
        <RemoteHosts />
      </section>

      {/* 7. Advanced (Scan roots & custom repo URL) */}
      <section id="settings-advanced" class="settings__section" aria-labelledby="set-advanced">
        <h2 id="set-advanced" class="settings__head">Advanced</h2>

        <div class="settings__subgroup">
          <h3 class="settings__subhead">Project scan roots</h3>
          <p class="dimtxt">Folders searched when scanning for local projects.</p>
          <Show
            when={scanRoots().length > 0}
            fallback={<p class="dimtxt">Using default scan roots (stack parent, ~/Projects, ~/dev, ~/code).</p>}
          >
            <ul class="settings__list">
              <For each={scanRoots()}>
                {(root) => (
                  <li class="settings__item">
                    <Icon name="folder" size={14} />
                    <span class="settings__item-text mono">{root}</span>
                    <Button size="sm" variant="ghost" onClick={() => void removeScanRoot(root)}>
                      Remove
                    </Button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <form
            class="settings__row-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              void addScanRoot(newRoot());
            }}
          >
            <input
              type="text"
              class="settings__grow"
              value={newRoot()}
              onInput={(ev) => setNewRoot(ev.currentTarget.value)}
              placeholder="/path/to/projects"
              aria-label="Add scan root path"
              spellcheck={false}
            />
            <Button type="submit" size="sm" disabled={!newRoot().trim()}>Add</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => void pickScanRoot()}>Browse…</Button>
          </form>
        </div>

        <div class="settings__subgroup">
          <h3 class="settings__subhead">Custom repository URL</h3>
          <form
            class="settings__row-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              void saveRepoUrl();
            }}
          >
            <input
              type="text"
              class="settings__grow"
              value={repoDraft()}
              onInput={(ev) => setRepoDraft(ev.currentTarget.value)}
              placeholder="org/stack or https://github.com/org/stack.git"
              aria-label="Custom repository URL or owner/repo"
              autocomplete="off"
              spellcheck={false}
            />
            <Button type="submit" size="sm" disabled={savingRepo()}>
              {savingRepo() ? 'Saving…' : 'Save URL'}
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
}
