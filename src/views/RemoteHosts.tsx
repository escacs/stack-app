// Settings → Integrations → Remote hosts:
//   1. Remote execution mode (Option A: Remote CLI default, Option B: Experimental Shadow sync)
//   2. Machines (unified SSH config, Tailscale, and when T3 Code is active, T3 Connect)
//      with inline live readiness checks, one-click stack-cli installation, and SSH
//      troubleshooting — plus a direct `user@host[:port]` connect bar.
//   3. Saved remote projects (Open / Test / Edit / Remove) with an optional manual form.
import '../styles/lazy/remotes.css';
import { For, Show, Suspense, createEffect, createMemo, createSignal, lazy, onMount } from 'solid-js';
import {
  errText,
  remoteListSshHosts,
  remoteLinkT3Environment,
  remoteListT3Environments,
  remoteProbeHost,
  remoteSetupCli,
  remoteTest,
  T3_ACCESS_MODES,
  type RemoteHostProbe,
  type RemoteTarget,
  type T3AccessMode,
  type T3EnvironmentsReport,
} from '../bridge';
import {
  chooseProject,
  config,
  pendingRemoteSetup,
  saveAppConfig,
  setPendingRemoteSetup,
} from '../store';
import { t3Detected } from '../t3';
import {
  draftError,
  draftToRemote,
  emptyDraft,
  hostSuggestions,
  mergeScanMachines,
  newRemoteId,
  parseHostSpec,
  remoteMeta,
  remoteModeOf,
  remoteProjectKey,
  remotesOf,
  sshFixHint,
  t3ConnectNote,
  t3ConnectStateLine,
  t3LinkDraftError,
  testOk,
  testSummary,
  type RemoteDraft,
  type RemoteMode,
  type ScanMachine,
} from '../remotes';
import { Button, CliErr, Segmented } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';

const RemoteScanDialog = lazy(() => import('./RemoteScanDialog').then((m) => ({ default: m.RemoteScanDialog })));

const CLI_INSTALL_CMD = 'npm i -g @escacs/stack-cli';
// T3's own sign-in. It needs a terminal to show its code (without one it
// switches to --headless and prints a URL and code), so Stack shows it to copy.
const T3_LOGIN_CMD = 't3 connect login';
const T3_ACCESS_LABELS: Record<T3AccessMode, string> = {
  'read-only': 'Read only',
  'approval-required': 'Approval required',
  'auto-accept-edits': 'Auto-accept edits',
  auto: 'Auto',
  'full-access': 'Full access',
};

type TestState = { busy: boolean; ok?: boolean; text?: string };
type ProbeState = {
  busy: boolean;
  probe: RemoteHostProbe | null;
  installing?: boolean;
  setupErr?: string | null;
};

const sourceLabel = (m: ScanMachine): string =>
  m.source === 't3-connect' || m.environmentId
    ? 'T3 Connect'
    : m.source === 'tailscale'
      ? 'Tailscale'
      : 'SSH';

export function RemoteHosts() {
  const [envs, setEnvs] = createSignal<T3EnvironmentsReport | null>(null);
  const [envBusy, setEnvBusy] = createSignal(false);
  const [sshHosts, setSshHosts] = createSignal<string[]>([]);
  const [tests, setTests] = createSignal<Record<string, TestState>>({});
  const [probes, setProbes] = createSignal<Record<string, ProbeState>>({});
  const [expandedKey, setExpandedKey] = createSignal<string | null>(null);
  const [customMachines, setCustomMachines] = createSignal<ScanMachine[]>([]);
  const [connectInput, setConnectInput] = createSignal('');
  const [connectErr, setConnectErr] = createSignal<string | null>(null);
  const [copiedCmd, setCopiedCmd] = createSignal<string | null>(null);
  const [adding, setAdding] = createSignal(false);
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal<RemoteDraft>(emptyDraft());
  const [formErr, setFormErr] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);
  const [scanHost, setScanHost] = createSignal<{ host: string; port?: number; label?: string } | null>(null);

  const remotes = createMemo(() => remotesOf(config()));
  const mode = createMemo<RemoteMode>(() => remoteModeOf(config()));
  const showT3 = createMemo(
    () =>
      t3Detected() ||
      Boolean(envs()?.t3Available) ||
      Boolean(envs()?.desktopCatalogDetected) ||
      remotes().some((r) => r.kind === 't3-connect'),
  );
  const t3Note = createMemo(() => t3ConnectNote(envs(), showT3()));
  const t3StateLine = createMemo(() => (showT3() ? t3ConnectStateLine(envs()?.connect) : null));
  const [linkOpen, setLinkOpen] = createSignal(false);
  const [linkUrl, setLinkUrl] = createSignal('');
  const [linkCode, setLinkCode] = createSignal('');
  const [linkAccess, setLinkAccess] = createSignal<T3AccessMode>('approval-required');
  const [linkErr, setLinkErr] = createSignal<string | null>(null);
  const [linkBusy, setLinkBusy] = createSignal(false);

  const machineKey = (host: string, port?: number): string =>
    `${host.trim().toLowerCase()}:${port && port !== 22 ? port : 22}`;

  const machines = createMemo<ScanMachine[]>(() => {
    const base = mergeScanMachines(
      envs()?.discoveredHosts ?? [],
      envs()?.environments ?? [],
      showT3(),
    );
    const seen = new Set(base.map((m) => machineKey(m.host, m.port)));
    const extra = customMachines().filter((m) => !seen.has(machineKey(m.host, m.port)));
    return [...extra, ...base];
  });

  const suggestions = createMemo(() => hostSuggestions(sshHosts(), envs()?.environments ?? []));
  const patch = (p: Partial<RemoteDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setFormErr(null);
  };

  async function setMode(next: RemoteMode): Promise<void> {
    if (next === mode()) return;
    const err = await saveAppConfig({ remoteMode: next });
    if (err) {
      pushToast({ tone: 'error', title: 'Could not save remote mode', description: err });
      return;
    }
    pushToast({
      tone: 'success',
      title: next === 'shadow' ? 'Enabled experimental shadow sync' : 'Using remote CLI',
      description: next === 'shadow'
        ? 'Remote projects sync via SSH + tar without needing stack-cli installed there.'
        : 'Remote projects run stack-cli directly over SSH.',
      ttl: 3000,
    });
  }

  async function refreshEnvs(): Promise<void> {
    setEnvBusy(true);
    try {
      setEnvs(await remoteListT3Environments());
    } catch (err) {
      setEnvs({ t3Available: false, environments: [], error: errText(err), discoveredHosts: [] });
    } finally {
      setEnvBusy(false);
    }
  }

  async function linkMachine(): Promise<void> {
    const problem = t3LinkDraftError(linkUrl(), linkCode());
    if (problem) {
      setLinkErr(problem);
      return;
    }
    setLinkBusy(true);
    setLinkErr(null);
    try {
      const before = new Set((envs()?.environments ?? []).map((e) => e.environmentId));
      const next = await remoteLinkT3Environment({
        url: linkUrl().trim(),
        pairingCode: linkCode().trim() || null,
        access: linkAccess(),
      });
      setEnvs(next);
      const added = next.environments.find((e) => !before.has(e.environmentId));
      setLinkOpen(false);
      setLinkUrl('');
      setLinkCode('');
      pushToast({ tone: 'success', title: 'Machine linked', description: added?.name ?? linkUrl().trim(), ttl: 3000 });
    } catch (err) {
      setLinkErr(errText(err));
    } finally {
      setLinkBusy(false);
    }
  }

  async function probeMachine(m: ScanMachine): Promise<void> {
    const key = machineKey(m.host, m.port);
    setExpandedKey(key);
    setProbes((s) => ({ ...s, [key]: { busy: true, probe: s[key]?.probe ?? null, setupErr: null } }));
    try {
      const res = await remoteProbeHost({ host: m.host, port: m.port ?? null });
      setProbes((s) => ({ ...s, [key]: { busy: false, probe: res, setupErr: null } }));
    } catch (e) {
      setProbes((s) => ({
        ...s,
        [key]: {
          busy: false,
          probe: {
            reachable: false,
            latencyMs: 0,
            remoteOs: null,
            gitAvailable: false,
            tarAvailable: false,
            nodeAvailable: false,
            nodeVersion: null,
            npmAvailable: false,
            cliAvailable: false,
            cliVersion: null,
            errorKind: 'other',
            error: errText(e),
          },
          setupErr: null,
        },
      }));
    }
  }

  function connectTypedHost(raw: string): void {
    const parsed = parseHostSpec(raw);
    if (!parsed) {
      setConnectErr('Enter a host alias or user@host[:port], like devbox or deploy@10.0.0.5:2222.');
      return;
    }
    setConnectErr(null);
    const key = machineKey(parsed.host, parsed.port);
    const existing = machines().find((m) => machineKey(m.host, m.port) === key);
    const target: ScanMachine = existing ?? {
      id: `custom:${key}`,
      name: parsed.host,
      host: parsed.host,
      ...(parsed.port ? { port: parsed.port } : {}),
      meta: parsed.port ? `${parsed.host}:${parsed.port}` : parsed.host,
      source: 'ssh-config',
    };
    if (!existing) {
      setCustomMachines((list) => [target, ...list.filter((x) => machineKey(x.host, x.port) !== key)]);
    }
    setConnectInput('');
    void probeMachine(target);
  }

  async function installCli(m: ScanMachine): Promise<void> {
    const key = machineKey(m.host, m.port);
    setProbes((s) => ({
      ...s,
      [key]: { ...(s[key] ?? { busy: false, probe: null }), installing: true, setupErr: null },
    }));
    try {
      const res = await remoteSetupCli({ host: m.host, port: m.port ?? null });
      if (!res.ok) {
        setProbes((s) => ({
          ...s,
          [key]: { ...(s[key] ?? { busy: false, probe: null }), installing: false, setupErr: res.message },
        }));
        return;
      }
      setProbes((s) => {
        const cur = s[key];
        const prevProbe = cur?.probe ?? null;
        return {
          ...s,
          [key]: {
            busy: false,
            installing: false,
            setupErr: null,
            probe: prevProbe ? { ...prevProbe, cliAvailable: true, cliVersion: res.cliVersion } : prevProbe,
          },
        };
      });
      pushToast({ tone: 'success', title: 'stack-cli installed', description: res.message, ttl: 3000 });
    } catch (e) {
      setProbes((s) => ({
        ...s,
        [key]: { ...(s[key] ?? { busy: false, probe: null }), installing: false, setupErr: errText(e) },
      }));
    }
  }

  async function copyCommand(cmd: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => {
        if (copiedCmd() === cmd) setCopiedCmd(null);
      }, 1800);
    } catch {
      pushToast({ tone: 'info', title: 'Run in terminal', description: cmd, ttl: 4000 });
    }
  }

  onMount(() => {
    void refreshEnvs();
    remoteListSshHosts()
      .then(setSshHosts)
      .catch(() => setSshHosts([]));
  });

  // Handoff from Open remote… ("Set up in Settings" / "Fix in Settings"):
  // ensure the requested machine is listed and immediately probe it here.
  createEffect(() => {
    const req = pendingRemoteSetup();
    if (!req) return;
    setPendingRemoteSetup(null);
    const key = machineKey(req.host, req.port);
    const existing = machines().find((m) => machineKey(m.host, m.port) === key);
    const target: ScanMachine = existing ?? {
      id: `handoff:${key}`,
      name: req.label?.trim() || req.host,
      host: req.host,
      ...(req.port && req.port !== 22 ? { port: req.port } : {}),
      meta: req.port && req.port !== 22 ? `${req.host}:${req.port}` : req.host,
      source: 'ssh-config',
    };
    if (!existing) {
      setCustomMachines((list) => [target, ...list.filter((x) => machineKey(x.host, x.port) !== key)]);
    }
    void probeMachine(target);
    queueMicrotask(() => {
      document.querySelector(`[data-machine-key="${CSS.escape(key)}"]`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  });

  function openForm(d: RemoteDraft = emptyDraft(), editId: string | null = null): void {
    setEditingId(editId);
    setDraft(d);
    setFormErr(null);
    setAdding(true);
    if (d.host) queueMicrotask(() => document.querySelector<HTMLInputElement>('.remote-form input.mono')?.focus());
  }

  function editRemote(t: RemoteTarget): void {
    openForm(
      {
        label: t.label,
        kind: t.kind === 't3-connect' ? 't3-connect' : 'ssh',
        host: t.host,
        port: t.port ? String(t.port) : '',
        projectPath: t.projectPath,
        environmentId: t.environmentId ?? '',
      },
      t.id,
    );
  }

  async function saveDraft(): Promise<void> {
    const d = draft();
    const problem = draftError(d);
    if (problem) {
      setFormErr(problem);
      return;
    }
    setSaving(true);
    const editId = editingId();
    const target = draftToRemote(d, editId ?? newRemoteId());
    const next = editId ? remotes().map((r) => (r.id === editId ? target : r)) : [...remotes(), target];
    const err = await saveAppConfig({ remotes: next });
    setSaving(false);
    if (err) {
      setFormErr(err);
      return;
    }
    setAdding(false);
    setEditingId(null);
    setDraft(emptyDraft());
    pushToast({
      tone: 'success',
      title: editId ? 'Remote project updated' : 'Remote project saved',
      description: remoteMeta(target),
      ttl: 2500,
    });
  }

  async function remove(t: RemoteTarget): Promise<void> {
    const err = await saveAppConfig({ remotes: remotes().filter((r) => r.id !== t.id) });
    if (!err) pushToast({ tone: 'info', title: 'Remote project removed', description: t.label, ttl: 2500 });
  }

  async function test(t: RemoteTarget): Promise<void> {
    setTests((s) => ({ ...s, [t.id]: { busy: true } }));
    try {
      const r = await remoteTest(t);
      setTests((s) => ({ ...s, [t.id]: { busy: false, ok: testOk(r), text: testSummary(r) } }));
    } catch (err) {
      setTests((s) => ({ ...s, [t.id]: { busy: false, ok: false, text: errText(err) } }));
    }
  }

  const probeReady = (p: RemoteHostProbe): boolean =>
    p.reachable && (mode() === 'shadow' ? p.tarAvailable : p.cliAvailable);

  return (
    <>
      {/* Remote execution mode: Option A (Remote CLI default) vs Option B (Experimental agentless shadow sync) */}
      <div class="settings__subgroup">
        <div class="remote-head">
          <div class="setrow__text">
            <span class="setrow__title">
              Remote execution
              <Show when={mode() === 'shadow'}>
                {' '}
                <span class="pill" data-tone="warning">Experimental</span>
              </Show>
            </span>
            <span class="setrow__desc">
              {mode() === 'shadow'
                ? 'Agentless shadow sync over SSH + tar. Works with no stack CLI on the remote machine.'
                : 'Runs stack-cli on the remote host over SSH (recommended).'}
            </span>
          </div>
          <Segmented
            label="Remote execution mode"
            value={mode()}
            onChange={(v) => void setMode(v)}
            options={[
              { value: 'cli', label: 'Remote CLI' },
              { value: 'shadow', label: 'Shadow sync' },
            ]}
          />
        </div>
      </div>

      {/* Unified Machines: SSH config, Tailscale, and (when T3 Code is active) T3 Connect */}
      <div class="settings__subgroup">
        <div class="remote-head">
          <h3 class="settings__subhead">Machines</h3>
          <div class="settings__row-actions">
            <Show when={showT3() && envs()?.t3Available && !linkOpen()}>
              <Button size="sm" variant="ghost" onClick={() => setLinkOpen(true)}>
                <Icon name="plus" size={13} /> Link a machine
              </Button>
            </Show>
            <Button size="sm" variant="ghost" disabled={envBusy()} onClick={() => void refreshEnvs()}>
              <Icon name="refresh" size={13} /> {envBusy() ? 'Refreshing…' : 'Refresh'}
            </Button>
          </div>
        </div>

        <form
          class="remote-connect"
          onSubmit={(ev) => {
            ev.preventDefault();
            connectTypedHost(connectInput());
          }}
        >
          <div class="rscan__input">
            <Icon name="server" size={14} class="rscan__input-ico" />
            <input
              type="text"
              value={connectInput()}
              onInput={(ev) => {
                setConnectInput(ev.currentTarget.value);
                setConnectErr(null);
              }}
              placeholder="Connect a machine: devbox or user@host[:port]"
              aria-label="Connect a machine over SSH"
              autocomplete="off"
              spellcheck={false}
            />
          </div>
          <Button type="submit" size="sm" variant="obsidian" disabled={!connectInput().trim()}>
            Check
          </Button>
        </form>
        <Show when={connectErr()}>{(msg) => <p class="settings__status-err" role="alert">{msg()}</p>}</Show>

        <Show
          when={machines().length > 0}
          fallback={
            <p class="dimtxt">
              No SSH or Tailscale hosts detected yet. Enter a host above to check its connection and set up stack-cli.
            </p>
          }
        >
          <ul class="settings__list remote-list">
            <For each={machines()}>
              {(m) => {
                const key = () => machineKey(m.host, m.port);
                const state = () => probes()[key()];
                const isOpen = () => expandedKey() === key();
                const dotOn = () => {
                  const p = state()?.probe;
                  if (p) return p.reachable;
                  return Boolean(m.online);
                };
                const dotErr = () => {
                  const p = state()?.probe;
                  return !!p && !p.reachable;
                };
                return (
                  <li class="remote-item remote-item--stack" data-machine-key={key()}>
                    <div class="remote-item__row">
                      <span
                        class="remote-dot"
                        data-on={dotOn() ? '' : undefined}
                        data-err={dotErr() ? '' : undefined}
                        title={dotErr() ? 'Connection failed' : dotOn() ? 'Reachable' : 'Not checked yet'}
                      />
                      <span class="remote-item__main">
                        <span class="remote-item__name">
                          {m.name}
                          <span class="pill remote-item__src">{sourceLabel(m)}</span>
                        </span>
                        <span class="remote-item__meta mono" title={m.meta}>{m.meta}</span>
                      </span>
                      <span class="settings__row-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={state()?.busy}
                          onClick={() => {
                            if (isOpen() && !state()?.busy) setExpandedKey(null);
                            else void probeMachine(m);
                          }}
                        >
                          {state()?.busy ? 'Checking…' : isOpen() ? 'Hide' : state()?.probe ? (probeReady(state()!.probe!) ? 'Status' : 'Set up') : 'Check'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title={`Browse projects on ${m.name}`}
                          onClick={() => setScanHost({ host: m.host, port: m.port, label: m.name })}
                        >
                          Browse…
                        </Button>
                      </span>
                    </div>

                    {/* Inline live readiness / guided setup / SSH troubleshooting card */}
                    <Show when={isOpen() && state() && !state()!.busy && state()!.probe}>
                      {(() => {
                        const st = state()!;
                        const p = st.probe!;
                        if (!p.reachable) {
                          const hint = sshFixHint(m.host, m.port, p.errorKind);
                          return (
                            <div class="rscan__card remote-setup" data-tone="error" role="region" aria-label={`Connection check for ${m.name}`}>
                              <div class="rscan__card-head">
                                <span class="rscan__dot" data-err="" aria-hidden="true" />
                                <span class="rscan__card-title">Could not connect over SSH</span>
                              </div>
                              <p class="rscan__card-desc">{p.error ?? hint.summary}</p>
                              <div class="rscan__cmd">
                                <code class="mono">{hint.command}</code>
                                <Button type="button" size="sm" variant="ghost" onClick={() => void copyCommand(hint.command)}>
                                  <Icon name={copiedCmd() === hint.command ? 'tick' : 'copy'} size={13} />
                                  {copiedCmd() === hint.command ? 'Copied' : 'Copy'}
                                </Button>
                              </div>
                              <div class="rscan__card-actions">
                                <Button type="button" size="sm" variant="obsidian" onClick={() => void probeMachine(m)}>
                                  <Icon name="refresh" size={13} /> Retry
                                </Button>
                              </div>
                            </div>
                          );
                        }

                        const ready = probeReady(p);
                        return (
                          <div class="rscan__card remote-setup" role="region" aria-label={`Setup for ${m.name}`}>
                            <div class="rscan__card-head">
                              <span class="rscan__dot" data-on={ready ? '' : undefined} aria-hidden="true" />
                              <span class="rscan__card-title">
                                {ready ? `${m.name} is ready` : `Finish setup on ${m.name}`}
                              </span>
                              <Show when={p.remoteOs || p.latencyMs > 0}>
                                <span class="rscan__status-meta">
                                  {[p.remoteOs, p.latencyMs > 0 ? `${p.latencyMs} ms` : ''].filter(Boolean).join(' · ')}
                                </span>
                              </Show>
                            </div>
                            <ul class="rscan__checks" aria-label="Machine checks">
                              <li class="rscan__check" data-ok="">
                                <Icon name="tick" size={13} /> SSH connected
                              </li>
                              <li class="rscan__check" data-ok={p.gitAvailable ? '' : undefined}>
                                <Icon name={p.gitAvailable ? 'tick' : 'x'} size={13} />
                                {p.gitAvailable ? 'Git ready' : 'Git not found'}
                              </li>
                              <li class="rscan__check" data-ok={p.nodeAvailable ? '' : undefined}>
                                <Icon name={p.nodeAvailable ? 'tick' : 'x'} size={13} />
                                {p.nodeAvailable ? `Node ${p.nodeVersion}` : 'Node 22+ not found'}
                              </li>
                              <li
                                class="rscan__check"
                                data-ok={p.cliAvailable || mode() === 'shadow' ? '' : undefined}
                                data-missing={!p.cliAvailable && mode() !== 'shadow' ? '' : undefined}
                              >
                                <Icon name={p.cliAvailable || mode() === 'shadow' ? 'tick' : 'x'} size={13} />
                                {p.cliAvailable
                                  ? (p.cliVersion ? `stack-cli ${p.cliVersion}` : 'stack-cli ready')
                                  : mode() === 'shadow'
                                    ? 'Shadow sync enabled'
                                    : 'stack-cli not installed'}
                              </li>
                            </ul>
                            <Show when={st.setupErr}>{(msg) => <CliErr text={msg()} />}</Show>
                            <div class="rscan__card-actions">
                              <Show
                                when={!ready}
                                fallback={
                                  <>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="obsidian"
                                      onClick={() => setScanHost({ host: m.host, port: m.port, label: m.name })}
                                    >
                                      Browse projects…
                                    </Button>
                                    <Button type="button" size="sm" variant="ghost" onClick={() => void probeMachine(m)}>
                                      <Icon name="refresh" size={13} /> Recheck
                                    </Button>
                                  </>
                                }
                              >
                                <Show when={p.npmAvailable}>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="obsidian"
                                    disabled={st.installing}
                                    onClick={() => void installCli(m)}
                                  >
                                    {st.installing ? 'Installing stack-cli…' : 'Install stack-cli'}
                                  </Button>
                                </Show>
                                <Show when={p.tarAvailable && mode() !== 'shadow'}>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={p.npmAvailable ? 'ghost' : 'obsidian'}
                                    disabled={st.installing}
                                    onClick={() => void setMode('shadow')}
                                  >
                                    Use Shadow sync
                                  </Button>
                                </Show>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={st.installing}
                                  onClick={() => void copyCommand(CLI_INSTALL_CMD)}
                                >
                                  <Icon name={copiedCmd() === CLI_INSTALL_CMD ? 'tick' : 'copy'} size={13} />
                                  {copiedCmd() === CLI_INSTALL_CMD ? 'Copied' : 'Copy command'}
                                </Button>
                              </Show>
                            </div>
                          </div>
                        );
                      })()}
                    </Show>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
        <Show when={t3Note()}>
          {(note) => <p class="dimtxt" role="status">{note()}</p>}
        </Show>
        <Show when={t3StateLine()}>
          {(line) => <p class="dimtxt" role="status">{line()}</p>}
        </Show>
        <Show when={showT3() && envs()?.connect && !envs()!.connect!.authenticated}>
          <div class="rscan__cmd">
            <code class="mono">{T3_LOGIN_CMD}</code>
            <Button type="button" size="sm" variant="ghost" onClick={() => void copyCommand(T3_LOGIN_CMD)}>
              <Icon name={copiedCmd() === T3_LOGIN_CMD ? 'tick' : 'copy'} size={13} />
              {copiedCmd() === T3_LOGIN_CMD ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Show>
        <Show when={linkOpen()}>
          <form
            class="remote-form"
            aria-label="Link a T3 machine"
            onSubmit={(ev) => {
              ev.preventDefault();
              void linkMachine();
            }}
          >
            <label class="remote-form__field remote-form__field--wide">
              <span>Address</span>
              <input
                type="text"
                class="mono"
                value={linkUrl()}
                onInput={(ev) => {
                  setLinkUrl(ev.currentTarget.value);
                  setLinkErr(null);
                }}
                placeholder="https://mac-studio.tail0.ts.net:3773"
                autocomplete="off"
                spellcheck={false}
              />
            </label>
            <label class="remote-form__field">
              <span>Pairing code (t3 pair there)</span>
              <input
                type="text"
                class="mono"
                value={linkCode()}
                onInput={(ev) => {
                  setLinkCode(ev.currentTarget.value);
                  setLinkErr(null);
                }}
                autocomplete="off"
                spellcheck={false}
              />
            </label>
            <label class="remote-form__field remote-form__field--narrow">
              <span>Access</span>
              <select value={linkAccess()} onChange={(ev) => setLinkAccess(ev.currentTarget.value as T3AccessMode)}>
                <For each={T3_ACCESS_MODES}>{(m) => <option value={m}>{T3_ACCESS_LABELS[m]}</option>}</For>
              </select>
            </label>
            <div class="remote-form__actions">
              <Show when={linkErr()}>{(m) => <span class="settings__status-err" role="alert">{m()}</span>}</Show>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setLinkOpen(false);
                  setLinkErr(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="obsidian" disabled={linkBusy() || !linkUrl().trim()}>
                {linkBusy() ? 'Linking…' : 'Link'}
              </Button>
            </div>
          </form>
        </Show>
      </div>

      {/* Saved remote projects */}
      <div class="settings__subgroup">
        <div class="remote-head">
          <h3 class="settings__subhead">Saved remote projects</h3>
          <div class="settings__row-actions">
            <Show when={!adding()}>
              <Button size="sm" variant="ghost" onClick={() => openForm()}>
                <Icon name="plus" size={13} /> Add manually
              </Button>
            </Show>
          </div>
        </div>
        <Show
          when={remotes().length > 0}
          fallback={
            <Show when={!adding()}>
              <p class="dimtxt">Open any remote project from Home or browse a machine above to save it here.</p>
            </Show>
          }
        >
          <ul class="settings__list remote-list">
            <For each={remotes()}>
              {(t) => {
                const st = () => tests()[t.id];
                return (
                  <li class="remote-item">
                    <Icon name="server" size={14} class="remote-item__icon" />
                    <span class="remote-item__main">
                      <span class="remote-item__name">{t.label}</span>
                      <span class="remote-item__meta mono" title={remoteMeta(t)}>{remoteMeta(t)}</span>
                      <Show when={st()?.text}>
                        {(text) => (
                          <span class="remote-item__status" data-tone={st()?.ok ? 'ok' : 'err'} role="status">
                            {text()}
                          </span>
                        )}
                      </Show>
                    </span>
                    <span class="settings__row-actions">
                      <Button size="sm" variant="ghost" onClick={() => void chooseProject(remoteProjectKey(t.id))}>
                        Open
                      </Button>
                      <Button size="sm" variant="ghost" disabled={st()?.busy} onClick={() => void test(t)}>
                        {st()?.busy ? 'Testing…' : 'Test'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => editRemote(t)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void remove(t)}>
                        Remove
                      </Button>
                    </span>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>

        <Show when={adding()}>
          <form
            class="remote-form"
            aria-label="Add remote project"
            onSubmit={(ev) => {
              ev.preventDefault();
              void saveDraft();
            }}
          >
            <label class="remote-form__field">
              <span>Label</span>
              <input
                type="text"
                value={draft().label}
                onInput={(ev) => patch({ label: ev.currentTarget.value })}
                placeholder="devbox"
                autocomplete="off"
                spellcheck={false}
              />
            </label>
            <Show when={showT3() || draft().kind === 't3-connect'}>
              <label class="remote-form__field remote-form__field--narrow">
                <span>Kind</span>
                <select
                  value={draft().kind}
                  onChange={(ev) => patch({ kind: ev.currentTarget.value === 't3-connect' ? 't3-connect' : 'ssh' })}
                >
                  <option value="ssh">SSH</option>
                  <option value="t3-connect">T3 Connect</option>
                </select>
              </label>
            </Show>
            <Show when={draft().kind === 't3-connect'}>
              <label class="remote-form__field">
                <span>Environment</span>
                <select value={draft().environmentId} onChange={(ev) => patch({ environmentId: ev.currentTarget.value })}>
                  <option value="">None</option>
                  <For each={envs()?.environments ?? []}>
                    {(env) => <option value={env.environmentId}>{env.name}</option>}
                  </For>
                </select>
              </label>
            </Show>
            <label class="remote-form__field">
              <span>{draft().kind === 't3-connect' ? 'SSH host (for file pushes)' : 'Host'}</span>
              <input
                type="text"
                list="remote-host-suggestions"
                value={draft().host}
                onInput={(ev) => patch({ host: ev.currentTarget.value })}
                placeholder="devbox or me@host"
                autocomplete="off"
                spellcheck={false}
              />
              <datalist id="remote-host-suggestions">
                <For each={suggestions()}>{(h) => <option value={h} />}</For>
              </datalist>
            </label>
            <label class="remote-form__field remote-form__field--wide">
              <span>Remote project path</span>
              <input
                type="text"
                class="mono"
                value={draft().projectPath}
                onInput={(ev) => patch({ projectPath: ev.currentTarget.value })}
                placeholder="~/code/app"
                autocomplete="off"
                spellcheck={false}
              />
            </label>
            <label class="remote-form__field remote-form__field--port">
              <span>Port</span>
              <input
                type="text"
                inputmode="numeric"
                value={draft().port}
                onInput={(ev) => patch({ port: ev.currentTarget.value })}
                placeholder="22"
                autocomplete="off"
              />
            </label>
            <div class="remote-form__actions">
              <Show when={formErr()}>{(m) => <span class="settings__status-err" role="alert">{m()}</span>}</Show>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setAdding(false);
                  setEditingId(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="obsidian" disabled={saving()}>
                {saving() ? 'Saving…' : editingId() ? 'Save changes' : 'Save'}
              </Button>
            </div>
          </form>
        </Show>
      </div>

      <Show when={scanHost()}>
        {(h) => (
          <Suspense>
            <RemoteScanDialog initialHost={h()} onClose={() => setScanHost(null)} />
          </Suspense>
        )}
      </Show>
    </>
  );
}
