// Open remote project dialog: calm two-step guided SSH connection & project picker.
//   Step 1: Search/filter detected SSH, Tailscale, and (when T3 Code is active)
//           T3 Connect machines, or type any user@host[:port] inline.
//   Step 2: Live SSH readiness probe + guided one-click setup when stack-cli is
//           missing (or troubleshooting when SSH fails) + searchable project picker.
import '../styles/lazy/remotes.css';
import { For, Show, createMemo, createSignal, onMount } from 'solid-js';
import {
  errText,
  remoteListT3Environments,
  remoteProbeHost,
  remoteScanProjects,
  remoteSetupCli,
  type RemoteDiscoveredProject,
  type RemoteHostProbe,
  type RemoteTarget,
} from '../bridge';
import { chooseProject, config, saveAppConfig } from '../store';
import { t3Detected } from '../t3';
import {
  hostError,
  mergeScanMachines,
  newRemoteId,
  parseHostSpec,
  pathError,
  remoteModeOf,
  remoteProjectKey,
  remotesOf,
  sshFixHint,
  type ScanMachine,
} from '../remotes';
import { Button, CliErr } from '../ui';
import { Icon } from '../icons';
import { Skeleton } from '../layout';
import { pushToast } from '../toast';
import { Sheet } from './Sheet';

const CLI_INSTALL_CMD = 'npm i -g @escacs/stack-cli';

const sourceLabel = (m: ScanMachine): string =>
  m.source === 't3-connect' || m.environmentId
    ? 'T3 Connect'
    : m.source === 'tailscale'
      ? 'Tailscale'
      : 'SSH';

function looksLikePath(raw: string): boolean {
  const s = raw.trim();
  return s === '~' || s.startsWith('~/') || s.startsWith('/') || s.includes('/');
}

export function RemoteScanDialog(props: {
  onClose: () => void;
  initialHost?: { host: string; port?: number | null; label?: string };
}) {
  const [machines, setMachines] = createSignal<ScanMachine[]>([]);
  const [loadingMachines, setLoadingMachines] = createSignal(true);
  const [machineQuery, setMachineQuery] = createSignal('');

  const [selected, setSelected] = createSignal<ScanMachine | null>(null);
  const [projectQuery, setProjectQuery] = createSignal('');
  const [probing, setProbing] = createSignal(false);
  const [probe, setProbe] = createSignal<RemoteHostProbe | null>(null);
  const [scanning, setScanning] = createSignal(false);
  const [found, setFound] = createSignal<RemoteDiscoveredProject[]>([]);
  const [installing, setInstalling] = createSignal(false);
  const [setupErr, setSetupErr] = createSignal<string | null>(null);
  const [copiedCmd, setCopiedCmd] = createSignal<string | null>(null);
  const [opening, setOpening] = createSignal<string | null>(null);
  const [err, setErr] = createSignal<string | null>(null);

  let machineInputRef: HTMLInputElement | undefined;
  let projectInputRef: HTMLInputElement | undefined;
  let connectSeq = 0;

  const savedRemotes = createMemo(() => remotesOf(config()));
  const mode = createMemo(() => remoteModeOf(config()));

  const filteredMachines = createMemo(() => {
    const q = machineQuery().trim().toLowerCase();
    const list = machines();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.host.toLowerCase().includes(q) ||
        m.meta.toLowerCase().includes(q) ||
        sourceLabel(m).toLowerCase().includes(q),
    );
  });

  const customMachine = createMemo<ScanMachine | null>(() => {
    const raw = machineQuery().trim();
    const parsed = parseHostSpec(raw);
    if (!parsed) return null;
    const exact = machines().some(
      (m) =>
        (m.host.toLowerCase() === parsed.host.toLowerCase() || m.name.toLowerCase() === parsed.host.toLowerCase()) &&
        (m.port ?? 22) === (parsed.port ?? 22),
    );
    if (exact) return null;
    const addr = parsed.port ? `${parsed.host}:${parsed.port}` : parsed.host;
    return {
      id: `custom:${addr}`,
      name: parsed.host,
      host: parsed.host,
      ...(parsed.port ? { port: parsed.port } : {}),
      meta: addr,
      source: 'ssh-config',
    };
  });

  const filteredProjects = createMemo(() => {
    const q = projectQuery().trim().toLowerCase();
    const list = found();
    if (!q) return list;
    return list.filter((p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q));
  });

  const customPath = createMemo<string | null>(() => {
    const raw = projectQuery().trim();
    if (!raw || !looksLikePath(raw)) return null;
    if (pathError(raw) !== null) return null;
    const clean = raw.replace(/(.)\/+$/, '$1');
    if (found().some((p) => p.path === clean)) return null;
    return clean;
  });

  const isSaved = (host: string, projectPath: string): boolean =>
    savedRemotes().some((r) => r.host === host && r.projectPath === projectPath);

  /** Ready to open projects directly without extra setup steps. */
  const hostReady = createMemo(() => {
    const p = probe();
    if (!p || !p.reachable) return false;
    return mode() === 'shadow' ? p.tarAvailable : p.cliAvailable;
  });

  /** Reachable over SSH, but missing stack-cli in default CLI mode (or tar in shadow mode). */
  const needsSetup = createMemo(() => {
    const p = probe();
    return !!p && p.reachable && !hostReady();
  });

  /** SSH connection itself failed. */
  const connFailed = createMemo(() => {
    const p = probe();
    return !!p && !p.reachable;
  });

  onMount(() => {
    void remoteListT3Environments()
      .then((r) => setMachines(mergeScanMachines(r.discoveredHosts ?? [], r.environments ?? [], t3Detected() || r.t3Available)))
      .catch(() => setMachines([]))
      .finally(() => setLoadingMachines(false));

    if (props.initialHost?.host) {
      const h = props.initialHost.host.trim();
      const port = props.initialHost.port && props.initialHost.port !== 22 ? props.initialHost.port : undefined;
      const m: ScanMachine = {
        id: `init:${h}:${port ?? 22}`,
        name: props.initialHost.label?.trim() || h,
        host: h,
        ...(port ? { port } : {}),
        meta: port ? `${h}:${port}` : h,
        source: 'ssh-config',
      };
      void selectMachine(m);
    }
  });

  async function selectMachine(m: ScanMachine): Promise<void> {
    const hErr = hostError(m.host);
    if (hErr) {
      setErr(hErr);
      return;
    }
    const seq = ++connectSeq;
    setSelected(m);
    setProjectQuery('');
    setFound([]);
    setProbe(null);
    setErr(null);
    setSetupErr(null);
    setProbing(true);
    setScanning(true);
    queueMicrotask(() => projectInputRef?.focus());

    const probePromise = remoteProbeHost({ host: m.host, port: m.port ?? null })
      .then((res) => {
        if (seq !== connectSeq) return null;
        setProbe(res);
        setProbing(false);
        return res;
      })
      .catch((e) => {
        if (seq !== connectSeq) return null;
        setProbe({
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
        });
        setProbing(false);
        return null;
      });

    const scanPromise = remoteScanProjects({ host: m.host, port: m.port ?? null })
      .then((list) => {
        if (seq !== connectSeq) return;
        setFound(list);
      })
      .catch((e) => {
        if (seq !== connectSeq) return;
        // Only surface scan error if the host itself was reachable (otherwise the connection card explains it).
        void probePromise.then((p) => {
          if (seq === connectSeq && p?.reachable) setErr(errText(e));
        });
      })
      .finally(() => {
        if (seq === connectSeq) setScanning(false);
      });

    await Promise.all([probePromise, scanPromise]);
  }

  function backToMachines(): void {
    connectSeq++;
    setSelected(null);
    setProjectQuery('');
    setFound([]);
    setProbe(null);
    setErr(null);
    setSetupErr(null);
    setProbing(false);
    setScanning(false);
    queueMicrotask(() => machineInputRef?.focus());
  }

  async function copyCommand(cmd: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => {
        if (copiedCmd() === cmd) setCopiedCmd(null);
      }, 1800);
    } catch {
      pushToast({ tone: 'info', title: 'Run on remote', description: cmd, ttl: 4000 });
    }
  }

  async function installCliOnRemote(): Promise<void> {
    const m = selected();
    if (!m || installing()) return;
    setInstalling(true);
    setSetupErr(null);
    try {
      const res = await remoteSetupCli({ host: m.host, port: m.port ?? null });
      if (!res.ok) {
        setSetupErr(res.message);
        return;
      }
      setProbe((prev) =>
        prev
          ? { ...prev, cliAvailable: true, cliVersion: res.cliVersion }
          : prev,
      );
      pushToast({ tone: 'success', title: 'stack-cli installed', description: res.message, ttl: 3000 });
    } catch (e) {
      setSetupErr(errText(e));
    } finally {
      setInstalling(false);
    }
  }

  async function enableShadowMode(): Promise<void> {
    const saveErr = await saveAppConfig({ remoteMode: 'shadow' });
    if (saveErr) {
      setSetupErr(saveErr);
      return;
    }
    setSetupErr(null);
    pushToast({
      tone: 'success',
      title: 'Enabled experimental shadow sync',
      description: 'Remote projects now sync over SSH + tar without stack-cli.',
      ttl: 3000,
    });
  }

  async function openRemoteProject(name: string, projectPath: string): Promise<void> {
    const m = selected();
    if (!m) return;
    const hErr = hostError(m.host);
    const pErr = pathError(projectPath);
    if (hErr || pErr) {
      setErr(hErr ?? pErr);
      return;
    }
    const cleanPath = projectPath.trim().replace(/(.)\/+$/, '$1');
    setOpening(cleanPath);
    setErr(null);
    try {
      const existing = savedRemotes().find((r) => r.host === m.host && r.projectPath === cleanPath);
      let target: RemoteTarget;
      if (existing) {
        target = existing;
      } else {
        target = {
          id: newRemoteId(),
          label: name.trim() || cleanPath.split('/').filter(Boolean).pop() || m.name,
          kind: m.environmentId ? 't3-connect' : 'ssh',
          host: m.host,
          ...(m.port && m.port !== 22 ? { port: m.port } : {}),
          ...(m.environmentId ? { environmentId: m.environmentId } : {}),
          projectPath: cleanPath,
        };
        const saveErr = await saveAppConfig({ remotes: [...savedRemotes(), target] });
        if (saveErr) {
          setErr(saveErr);
          return;
        }
      }
      props.onClose();
      await chooseProject(remoteProjectKey(target.id));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setOpening(null);
    }
  }

  const step1Count = createMemo(() => {
    const total = machines().length;
    const shown = filteredMachines().length;
    if (loadingMachines()) return 'Detecting machines…';
    if (total === 0) return 'Enter any SSH host to connect';
    if (machineQuery().trim() && shown !== total) return `${shown} of ${total} machines`;
    return `${total} ${total === 1 ? 'machine' : 'machines'}`;
  });

  const step2Count = createMemo(() => {
    if (probing() || scanning()) return 'Checking machine…';
    if (connFailed()) return 'Not connected';
    const total = found().length;
    const shown = filteredProjects().length;
    if (total === 0) return 'Type a path to open directly';
    if (projectQuery().trim() && shown !== total) return `${shown} of ${total} projects`;
    return `${total} ${total === 1 ? 'project' : 'projects'}`;
  });

  const readySummary = createMemo(() => {
    const p = probe();
    if (!p) return '';
    const parts: string[] = [];
    if (p.remoteOs) parts.push(p.remoteOs);
    if (mode() === 'shadow') {
      parts.push('Shadow sync');
    } else if (p.cliVersion) {
      parts.push(`stack-cli ${p.cliVersion}`);
    } else if (p.cliAvailable) {
      parts.push('stack-cli');
    }
    if (p.latencyMs > 0) parts.push(`${p.latencyMs} ms`);
    return parts.join(' · ');
  });

  return (
    <Sheet
      title={selected() ? selected()!.name : 'Open remote project'}
      description={
        selected() ? (
          <span class="mono">{selected()!.meta}</span>
        ) : (
          'Choose a machine or enter user@host[:port] to connect over SSH.'
        )
      }
      onClose={props.onClose}
      initialFocus={() => (selected() ? projectInputRef : machineInputRef)}
      footer={
        <>
          <Show
            when={selected()}
            fallback={<span class="sheet__note">{step1Count()}</span>}
          >
            <Button variant="ghost" onClick={backToMachines}>
              <Icon name="chevronLeft" size={14} /> Machines
            </Button>
            <span class="sheet__note">{step2Count()}</span>
          </Show>
          <Button onClick={props.onClose}>Close</Button>
        </>
      }
    >
      {/* Step 1: Choose a machine */}
      <Show when={!selected()}>
        <form
          class="rscan__bar"
          onSubmit={(ev) => {
            ev.preventDefault();
            const custom = customMachine();
            const matches = filteredMachines();
            if (matches.length > 0 && !custom) {
              void selectMachine(matches[0]);
            } else if (custom && matches.length === 0) {
              void selectMachine(custom);
            } else if (matches.length > 0) {
              void selectMachine(matches[0]);
            } else if (custom) {
              void selectMachine(custom);
            }
          }}
        >
          <div class="rscan__input">
            <Icon name="search" size={14} class="rscan__input-ico" />
            <input
              ref={machineInputRef}
              type="text"
              value={machineQuery()}
              onInput={(ev) => {
                setMachineQuery(ev.currentTarget.value);
                setErr(null);
              }}
              placeholder="Filter machines or enter user@host[:port]"
              aria-label="Filter machines or enter SSH host"
              autocomplete="off"
              spellcheck={false}
            />
            <Show when={machineQuery()}>
              <button
                type="button"
                class="rscan__clear"
                aria-label="Clear search"
                onClick={() => {
                  setMachineQuery('');
                  machineInputRef?.focus();
                }}
              >
                <Icon name="x" size={12} />
              </button>
            </Show>
          </div>
        </form>

        <Show when={err()}>{(m) => <CliErr text={m()} />}</Show>

        <Show
          when={loadingMachines()}
          fallback={
            <div class="rscan__scroll" role="list" aria-label="Machines">
              <Show when={customMachine()}>
                {(m) => (
                  <button
                    type="button"
                    role="listitem"
                    class="rscan__row rscan__row--action"
                    onClick={() => void selectMachine(m())}
                  >
                    <Icon name="arrowRight" size={14} class="rscan__ico" />
                    <span class="rscan__main">
                      <span class="rscan__name">Connect to <span class="mono">{m().meta}</span></span>
                      <span class="rscan__meta">Check SSH connection and scan projects</span>
                    </span>
                    <Icon name="chevronRight" size={14} class="rscan__chev" />
                  </button>
                )}
              </Show>

              <For each={filteredMachines()}>
                {(m) => (
                  <button
                    type="button"
                    role="listitem"
                    class="rscan__row"
                    onClick={() => void selectMachine(m)}
                  >
                    <span
                      class="rscan__dot"
                      data-on={m.online ? '' : undefined}
                      title={m.online ? 'Reachable' : 'From ~/.ssh/config'}
                    />
                    <span class="rscan__main">
                      <span class="rscan__name">{m.name}</span>
                      <span class="rscan__meta mono">{m.meta}</span>
                    </span>
                    <span class="pill rscan__pill">{sourceLabel(m)}</span>
                    <Icon name="chevronRight" size={14} class="rscan__chev" />
                  </button>
                )}
              </For>

              <Show when={filteredMachines().length === 0 && !customMachine()}>
                <p class="rscan__empty">
                  {machines().length === 0
                    ? 'No SSH or Tailscale hosts detected. Type user@host above and press Enter.'
                    : 'No matching machines. Type a valid host like devbox or user@host:2222.'}
                </p>
              </Show>
            </div>
          }
        >
          <Skeleton rows={4} label="Detecting machines" />
        </Show>
      </Show>

      {/* Step 2: Live readiness check + guided setup + project picker */}
      <Show when={selected()}>
        {(m) => (
          <>
            {/* Quiet one-line status strip when the machine is connected & ready */}
            <Show when={!probing() && hostReady()}>
              <div class="rscan__status" role="status">
                <span class="rscan__dot" data-on="" aria-hidden="true" />
                <span class="rscan__status-text">Connected</span>
                <Show when={readySummary()}>
                  <span class="rscan__status-meta">{readySummary()}</span>
                </Show>
              </div>
            </Show>

            {/* Guided troubleshooting card when SSH connection failed */}
            <Show when={!probing() && connFailed()}>
              {(() => {
                const p = probe()!;
                const hint = sshFixHint(m().host, m().port, p.errorKind);
                return (
                  <div class="rscan__card" data-tone="error" role="region" aria-label="Connection check">
                    <div class="rscan__card-head">
                      <span class="rscan__dot" data-err="" aria-hidden="true" />
                      <span class="rscan__card-title">Could not connect over SSH</span>
                    </div>
                    <p class="rscan__card-desc">{p.error ?? hint.summary}</p>
                    <div class="rscan__cmd">
                      <code class="mono">{hint.command}</code>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void copyCommand(hint.command)}
                      >
                        <Icon name={copiedCmd() === hint.command ? 'tick' : 'copy'} size={13} />
                        {copiedCmd() === hint.command ? 'Copied' : 'Copy'}
                      </Button>
                    </div>
                    <div class="rscan__card-actions">
                      <Button type="button" size="sm" variant="obsidian" onClick={() => void selectMachine(m())}>
                        <Icon name="refresh" size={13} /> Retry connection
                      </Button>
                    </div>
                  </div>
                );
              })()}
            </Show>

            {/* Guided setup card when SSH is connected, but stack-cli (or tar) is missing */}
            <Show when={!probing() && needsSetup()}>
              {(() => {
                const p = probe()!;
                return (
                  <div class="rscan__card" role="region" aria-label="Machine setup">
                    <div class="rscan__card-head">
                      <span class="rscan__card-title">Finish setup on {m().name}</span>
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
                      <li class="rscan__check" data-ok={p.cliAvailable ? '' : undefined} data-missing={!p.cliAvailable ? '' : undefined}>
                        <Icon name={p.cliAvailable ? 'tick' : 'x'} size={13} />
                        {p.cliAvailable ? 'stack-cli ready' : 'stack-cli not installed'}
                      </li>
                    </ul>
                    <Show when={setupErr()}>{(msg) => <CliErr text={msg()} />}</Show>
                    <div class="rscan__card-actions">
                      <Show when={p.npmAvailable}>
                        <Button
                          type="button"
                          size="sm"
                          variant="obsidian"
                          disabled={installing()}
                          onClick={() => void installCliOnRemote()}
                        >
                          {installing() ? 'Installing stack-cli…' : 'Install stack-cli'}
                        </Button>
                      </Show>
                      <Show when={p.tarAvailable && mode() !== 'shadow'}>
                        <Button
                          type="button"
                          size="sm"
                          variant={p.npmAvailable ? 'ghost' : 'obsidian'}
                          disabled={installing()}
                          onClick={() => void enableShadowMode()}
                        >
                          Use Shadow sync
                        </Button>
                      </Show>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={installing()}
                        onClick={() => void copyCommand(CLI_INSTALL_CMD)}
                      >
                        <Icon name={copiedCmd() === CLI_INSTALL_CMD ? 'tick' : 'copy'} size={13} />
                        {copiedCmd() === CLI_INSTALL_CMD ? 'Copied' : 'Copy command'}
                      </Button>
                    </div>
                  </div>
                );
              })()}
            </Show>

            {/* Search/path bar + scanned projects (hidden only when SSH itself failed) */}
            <Show when={!connFailed()}>
              <form
                class="rscan__bar"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  const cp = customPath();
                  const matches = filteredProjects();
                  if (cp && matches.length === 0) {
                    void openRemoteProject('', cp);
                  } else if (matches.length > 0) {
                    void openRemoteProject(matches[0].name, matches[0].path);
                  } else if (cp) {
                    void openRemoteProject('', cp);
                  }
                }}
              >
                <div class="rscan__input">
                  <Icon name="search" size={14} class="rscan__input-ico" />
                  <input
                    ref={projectInputRef}
                    type="text"
                    value={projectQuery()}
                    onInput={(ev) => {
                      setProjectQuery(ev.currentTarget.value);
                      setErr(null);
                    }}
                    placeholder="Filter projects or enter a path like /srv/app"
                    aria-label="Filter remote projects or enter folder path"
                    autocomplete="off"
                    spellcheck={false}
                  />
                  <Show when={projectQuery()}>
                    <button
                      type="button"
                      class="rscan__clear"
                      aria-label="Clear filter"
                      onClick={() => {
                        setProjectQuery('');
                        projectInputRef?.focus();
                      }}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </Show>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={scanning() || probing()}
                  title="Recheck and rescan machine"
                  aria-label="Recheck and rescan machine"
                  onClick={() => void selectMachine(m())}
                >
                  <Icon name="refresh" size={14} />
                </Button>
              </form>

              <Show when={err()}>{(msg) => <CliErr text={msg()} />}</Show>

              <Show
                when={!scanning()}
                fallback={<Skeleton rows={4} label={`Scanning projects on ${m().name}`} />}
              >
                <div class="rscan__scroll" role="list" aria-label={`Projects on ${m().name}`}>
                  <Show when={customPath()}>
                    {(path) => (
                      <button
                        type="button"
                        role="listitem"
                        class="rscan__row rscan__row--action"
                        disabled={opening() !== null}
                        onClick={() => void openRemoteProject('', path())}
                      >
                        <Icon name="folder" size={15} class="rscan__ico" />
                        <span class="rscan__main">
                          <span class="rscan__name">Open <span class="mono">{path()}</span></span>
                          <span class="rscan__meta">Custom path on {m().name}</span>
                        </span>
                        <Show
                          when={opening() === path()}
                          fallback={<Icon name="chevronRight" size={14} class="rscan__chev" />}
                        >
                          <span class="rscan__busy">Opening…</span>
                        </Show>
                      </button>
                    )}
                  </Show>

                  <For each={filteredProjects()}>
                    {(p) => (
                      <button
                        type="button"
                        role="listitem"
                        class="rscan__row"
                        disabled={opening() !== null}
                        onClick={() => void openRemoteProject(p.name, p.path)}
                      >
                        <Icon name="folder" size={15} class="rscan__ico" />
                        <span class="rscan__main">
                          <span class="rscan__name">{p.name}</span>
                          <span class="rscan__meta mono">{p.path}</span>
                        </span>
                        <Show when={p.hasLock}>
                          <span class="pill rscan__pill">stack.toml</span>
                        </Show>
                        <Show when={isSaved(m().host, p.path)}>
                          <span class="pill rscan__pill">Saved</span>
                        </Show>
                        <Show
                          when={opening() === p.path}
                          fallback={<Icon name="chevronRight" size={14} class="rscan__chev" />}
                        >
                          <span class="rscan__busy">Opening…</span>
                        </Show>
                      </button>
                    )}
                  </For>

                  <Show when={filteredProjects().length === 0 && !customPath()}>
                    <p class="rscan__empty">
                      {found().length === 0
                        ? 'No git or stack projects found in ~/Projects, ~/dev, ~/code or ~. Type a path like /srv/app above.'
                        : 'No matching projects. Enter a full path like /srv/app to open it directly.'}
                    </p>
                  </Show>
                </div>
              </Show>
            </Show>
          </>
        )}
      </Show>
    </Sheet>
  );
}
