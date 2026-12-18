// Settings (`#/settings/<tab>`): four tabs, one row pattern, no page title
// (the tab row names the page). Each setting appears once.
// - General: appearance (theme) and the app itself (version, updates).
// - Stack: GitHub access (Recheck, role details), the stack checkout, the
//   custom repository URL, project scan roots.
// - Integrations: the `stack` CLI command, T3 Code, remote hosts.
// - Shortcuts: the rebindable keys, Reset defaults in the group header.
// "Recheck" at the right of the tab row (Stack and Integrations only) re-runs auth, the stack check and
// the CLI status.
import '../styles/lazy/settings.css';
import '../styles/lazy/shortcuts.css';
import { For, Match, Show, Suspense, Switch, createMemo, createSignal, lazy, onCleanup, onMount, type JSX } from 'solid-js';
import { pickFolder, stackCliStatus, t3OpenApp, t3RegisterProject, type CliStatus } from '../bridge';
import {
  addStackCommand,
  appVersion,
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
import { probeT3Status, refreshT3Workspace, t3Detected, t3Info, t3Loading } from '../t3';
import { detectMac, DEFAULT_SHORTCUTS, SHORTCUT_META, eventToBinding, formatShortcut, recordingShortcut, resetShortcuts, saveShortcuts, setRecordingShortcut, shortcuts, type ShortcutId } from '../shortcuts';
const mac = detectMac();
import { setTheme, theme } from '../theme';
import { Button, CliErr, Rich, Segmented } from '../ui';
import { Popover, SectionHeader, Tabs } from '../layout';
import { Icon } from '../icons';
import { href, resolveSettingsTab, SETTINGS_TABS, type SettingsTab } from '../router';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { cliStatusText } from '../humanize';
import { isNightly } from '../version';
import { roleLabel } from '../repoAccess';
import { RoleDetails } from './RoleDetails';

const RemoteHosts = lazy(() => import('./RemoteHosts').then((m) => ({ default: m.RemoteHosts })));
const MarketplaceSources = lazy(() => import('./MarketplaceSources').then((m) => ({ default: m.MarketplaceSources })));
const Updates = lazy(() => import('./Updates').then((m) => ({ default: m.Updates })));

/** One setting: title and a one-line description on the left, the control on the right. */
function Row(props: { title: JSX.Element; desc?: JSX.Element; children?: JSX.Element }) {
  return (
    <div class="setrow">
      <div class="setrow__text">
        <span class="setrow__title">{props.title}</span>
        <Show when={props.desc}>
          <span class="setrow__desc">{props.desc}</span>
        </Show>
      </div>
      <Show when={props.children}>
        <div class="setrow__control">{props.children}</div>
      </Show>
    </div>
  );
}

/** A labelled group of rows in one card. */
function Group(props: { label: string; action?: JSX.Element; children: JSX.Element }) {
  return (
    <section class="setgroup" aria-label={props.label}>
      <SectionHeader label={props.label} action={props.action} />
      <div class="setcard">{props.children}</div>
    </section>
  );
}

export default function Settings(props: { scenario: string; segs?: string[] }) {
  const tab = (): SettingsTab => resolveSettingsTab(props.segs ?? ['settings']);
  const [rechecking, setRechecking] = createSignal(false);
  const [cliState, setCliState] = createSignal<CliStatus | null>(null);

  async function refreshCli(): Promise<void> {
    try {
      setCliState(await stackCliStatus(config()?.stackPath));
    } catch {
      setCliState(null);
    }
  }
  onMount(() => void refreshCli());

  async function recheck(): Promise<void> {
    setRechecking(true);
    try {
      const proj = config()?.project ?? null;
      await Promise.all([
        refreshAuth(),
        revalidateStack(),
        refreshCli(),
        proj ? refreshT3Workspace(proj) : probeT3Status(),
      ]);
      pushToast({ tone: 'success', title: 'Rechecked', description: 'GitHub access, the stack checkout and the CLI command.', ttl: 2500 });
    } finally {
      setRechecking(false);
    }
  }

  return (
    <div class="workspace">
      <section class="pane pane--list settings" aria-label="Settings">
        <header class="pane-head settings__tabs">
          <div class="pane-head__tabs">
            <Tabs
              label="Settings"
              value={tab()}
              items={SETTINGS_TABS.map((t) => ({ key: t.key, label: t.label, href: href(props.scenario, 'settings', t.key) }))}
            />
          </div>
          <div class="pane-head__end">
            <div class="pane-head__controls">
              {/* Recheck re-reads what the Stack and Integrations tabs show; elsewhere it has nothing to update. */}
              <Show when={tab() === 'stack' || tab() === 'integrations'}>
                <Button size="sm" disabled={rechecking() || authLoading()} title="Re-check GitHub access, the stack checkout and the CLI command" onClick={() => void recheck()}>
                  <Icon name="refresh" size={13} /> {rechecking() ? 'Checking…' : 'Recheck'}
                </Button>
              </Show>
            </div>
          </div>
        </header>
        <div class="pane__body">
          <div class="settings__col">
            <Switch>
              <Match when={tab() === 'general'}>
                <GeneralTab />
              </Match>
              <Match when={tab() === 'stack'}>
                <StackTab />
              </Match>
              <Match when={tab() === 'integrations'}>
                <IntegrationsTab cliState={cliState()} refreshCli={refreshCli} />
              </Match>
              <Match when={tab() === 'shortcuts'}>
                <ShortcutsTab />
              </Match>
            </Switch>
          </div>
        </div>
      </section>
    </div>
  );
}

function GeneralTab() {
  return (
    <>
      <Group label="Appearance">
        <Row title="Theme" desc="Light or dark surfaces.">
          <Segmented
            label="Color theme"
            value={theme()}
            onChange={setTheme}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </Row>
      </Group>
      <Group label="App">
        <Row
          title="Version"
          desc={isNightly(appVersion()) ? 'Nightly build: it updates itself to the next stable release.' : 'Checks GitHub releases for a newer build.'}
        >
          <span class="setrow__updates">
            <Suspense><Updates version={appVersion()} /></Suspense>
          </span>
        </Row>
      </Group>
    </>
  );
}

function StackTab() {
  const auth = () => authInfo();
  const [repoDraft, setRepoDraft] = createSignal(config()?.stackRepo ?? '');
  const [savingRepo, setSavingRepo] = createSignal(false);
  const [stackErr, setStackErr] = createSignal<string | null>(null);
  const [changingStack, setChangingStack] = createSignal(false);
  const [newRoot, setNewRoot] = createSignal('');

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

  async function saveRepoUrl(): Promise<void> {
    setSavingRepo(true);
    setStackErr(null);
    const err = await saveAppConfig({ stackRepo: repoDraft().trim() || null });
    setSavingRepo(false);
    if (err) setStackErr(err);
    else pushToast({ tone: 'success', title: 'Stack repository URL saved', ttl: 2500 });
  }

  async function pickStack(): Promise<void> {
    setStackErr(null);
    const err = await chooseStackPath();
    if (err) setStackErr(err);
    else {
      setChangingStack(false);
      pushToast({ tone: 'success', title: 'Stack repository updated' });
    }
  }

  async function saveRoots(next: string[]): Promise<string | null> {
    return saveAppConfig({ scanRoot: next[0] ?? null, scanRoots: next.slice(1) });
  }

  async function addScanRoot(dir: string): Promise<void> {
    const trimmed = dir.trim();
    if (!trimmed || scanRoots().includes(trimmed)) return;
    if (!(await saveRoots([...scanRoots(), trimmed]))) {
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
    if (!(await saveRoots(scanRoots().filter((r) => r !== target)))) pushToast({ tone: 'info', title: 'Scan root removed', description: target, ttl: 2500 });
  }

  return (
    <>
      <Group label="GitHub access">
        <Row
          title={auth()?.signedIn && auth()?.login ? `@${auth()?.login}` : 'Not signed in'}
          desc={
            auth()
              ? `${roleLabel(auth()?.role)}${auth()?.repoSlug ? ` on ${auth()?.repoSlug}` : ''}${auth()?.source === 'offline' ? ' · offline' : ''}`
              : 'Checking…'
          }
        >
          <Popover label="Repository access" title="What your role allows" triggerClass="sa-button sa-button--ghost sa-button--sm" class="rolepop" trigger={<>Role details</>}>
            <RoleDetails />
          </Popover>
        </Row>
      </Group>

      <Group label="Stack checkout">
        <Row
          title={<span class="mono settings__path" title={stack()?.path ?? ''}>{stack()?.path ?? 'Not configured'}</span>}
          desc={stack()?.valid ? (config()?.stackPath ? 'Picked by hand' : 'Found automatically') : 'Needs setup'}
        >
          <Button size="sm" onClick={() => setChangingStack((v) => !v)}>
            {changingStack() ? 'Done' : 'Change…'}
          </Button>
        </Row>
        <Show when={changingStack()}>
          <Row title="Change the checkout" desc="Pick a folder, go back to automatic lookup, or run the setup again.">
            <Button size="sm" onClick={() => void pickStack()}>
              Pick folder…
            </Button>
            <Show when={config()?.stackPath}>
              <Button size="sm" variant="ghost" onClick={() => void clearStackPath()}>
                Use automatic lookup
              </Button>
            </Show>
            <Button size="sm" variant="ghost" onClick={() => setShowSetup(true)}>
              Open stack setup
            </Button>
          </Row>
        </Show>
        <Show when={stackErr()}>{(m) => <div class="setrow setrow--full"><CliErr text={m()} /></div>}</Show>
        <Row title="Custom repository URL" desc="Clone a stack other than the default one.">
          <form
            class="setrow__form"
            onSubmit={(ev) => {
              ev.preventDefault();
              void saveRepoUrl();
            }}
          >
            <input
              type="text"
              value={repoDraft()}
              onInput={(ev) => setRepoDraft(ev.currentTarget.value)}
              placeholder="org/stack or https://github.com/org/stack.git"
              aria-label="Custom repository URL or owner/repo"
              autocomplete="off"
              spellcheck={false}
            />
            <Button type="submit" size="sm" disabled={savingRepo()}>
              {savingRepo() ? 'Saving…' : 'Save'}
            </Button>
          </form>
        </Row>
      </Group>

      <Group label="Project scan roots">
        <Show when={scanRoots().length} fallback={<Row title="Default roots" desc="The stack's parent folder, ~/Projects, ~/dev and ~/code." />}>
          <For each={scanRoots()}>
            {(root) => (
              <Row title={<span class="mono">{root}</span>}>
                <Button size="sm" variant="ghost" onClick={() => void removeScanRoot(root)}>
                  Remove
                </Button>
              </Row>
            )}
          </For>
        </Show>
        <Row title="Add a folder" desc="Folders searched when looking for local projects.">
          <form
            class="setrow__form"
            onSubmit={(ev) => {
              ev.preventDefault();
              void addScanRoot(newRoot());
            }}
          >
            <input type="text" value={newRoot()} onInput={(ev) => setNewRoot(ev.currentTarget.value)} placeholder="/path/to/projects" aria-label="Add scan root path" spellcheck={false} />
            <Button type="submit" size="sm" disabled={!newRoot().trim()}>
              Add
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => void pickScanRoot()}>
              Browse…
            </Button>
          </form>
        </Row>
      </Group>
    </>
  );
}

function IntegrationsTab(props: { cliState: CliStatus | null; refreshCli: () => Promise<void> }) {
  const [cliBusy, setCliBusy] = createSignal(false);
  const [t3Busy, setT3Busy] = createSignal(false);

  async function installCli(): Promise<void> {
    setCliBusy(true);
    try {
      await addStackCommand();
      await props.refreshCli();
    } finally {
      setCliBusy(false);
    }
  }

  async function t3Op(fn: (proj: string) => Promise<unknown>, fail: string, ok?: string): Promise<void> {
    const proj = config()?.project;
    if (!proj || t3Busy()) return;
    setT3Busy(true);
    try {
      await fn(proj);
      if (ok) pushToast({ tone: 'success', title: ok, description: proj });
      await refreshT3Workspace(proj);
    } catch (err) {
      toastFailure(fail, err);
    } finally {
      setT3Busy(false);
    }
  }

  const t3Desc = () => {
    const i = t3Info();
    if (!i) return 'Not checked yet';
    if (!i.t3Available) return i.t3Error ? `Not connected · ${i.t3Error}` : 'Not connected';
    const v = i.t3Version ? ` (${i.t3Version})` : '';
    return i.registered
      ? `Connected${v} · ${i.threads.length} ${i.threads.length === 1 ? 'thread' : 'threads'} · ${i.worktrees.length} ${i.worktrees.length === 1 ? 'worktree' : 'worktrees'}`
      : `Connected${v} · this project is not registered yet`;
  };

  return (
    <>
      <Group label="Command line">
        <Row title="stack command" desc={<Show when={props.cliState} fallback="Checking…">{(st) => <Rich text={cliStatusText(st())} />}</Show>}>
          <Show when={props.cliState && props.cliState.status !== 'linked-ok'}>
            <Button size="sm" variant="obsidian" disabled={cliBusy()} onClick={() => void installCli()}>
              {cliBusy() ? 'Installing…' : 'Install CLI link'}
            </Button>
          </Show>
        </Row>
      </Group>
      <Show when={t3Detected()}>
        <Group label="T3 Code">
          <Row title="T3 Code" desc={t3Desc()}>
            <Button size="sm" variant="ghost" disabled={t3Loading() || !config()?.project} onClick={() => void refreshT3Workspace(config()?.project ?? null)}>
              {t3Loading() ? 'Checking…' : 'Check'}
            </Button>
            <Show when={t3Info()?.t3Available && !t3Info()?.registered && config()?.project}>
              <Button size="sm" disabled={t3Busy()} onClick={() => void t3Op(t3RegisterProject, 'Could not register project in T3 Code', 'Registered in T3 Code')}>
                {t3Busy() ? 'Registering…' : 'Register'}
              </Button>
            </Show>
            <Show when={t3Info()?.t3Available && t3Info()?.registered && config()?.project}>
              <Button size="sm" disabled={t3Busy()} onClick={() => void t3Op(t3OpenApp, 'Could not open T3 Code')}>
                Open <Icon name="arrowUpRight" size={13} />
              </Button>
            </Show>
          </Row>
        </Group>
      </Show>
      <Suspense><MarketplaceSources /></Suspense>
      <section class="setgroup" aria-label="Remote hosts">
        <SectionHeader label="Remote hosts" />
        <div class="setcard setcard--pad">
          <Suspense><RemoteHosts /></Suspense>
        </div>
      </section>
    </>
  );
}

function ShortcutsTab() {
  const hasCustom = createMemo(() => {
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
    pushToast({ tone: 'success', title: 'Shortcut updated', description: formatShortcut(binding, mac), ttl: 2000 });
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

  onCleanup(stopRecording);

  return (
    <Group
      label="Keyboard shortcuts"
      action={
        <Button
          size="sm"
          variant="ghost"
          disabled={!hasCustom()}
          onClick={() => {
            stopRecording();
            resetShortcuts();
            pushToast({ tone: 'info', title: 'Restored default shortcuts', ttl: 2000 });
          }}
        >
          Reset defaults
        </Button>
      }
    >
      <For each={SHORTCUT_META}>
        {(item) => {
          const isRecording = () => recordingShortcut() === item.id;
          const binding = () => shortcuts()[item.id];
          return (
            <Row title={item.label} desc={item.description}>
              <button
                type="button"
                class="shortcut-cap"
                data-recording={isRecording() ? '' : undefined}
                aria-label={`${item.label}: ${isRecording() ? 'Press keys' : formatShortcut(binding(), mac)}. Click to rebind.`}
                title="Click, then press the new keys (Esc cancels)"
                onClick={() => startRecording(item.id)}
              >
                <Show when={!isRecording()} fallback={<span>Press keys…</span>}>
                  <kbd class="mono">{formatShortcut(binding(), mac)}</kbd>
                </Show>
              </button>
            </Row>
          );
        }}
      </For>
    </Group>
  );
}
