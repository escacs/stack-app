// Open remote project dialog: calm two-step picker that scales cleanly to many
// machines and projects.
//   Step 1: Search/filter detected SSH, Tailscale, and (when T3 Code is active)
//           T3 Connect machines, or type any user@host[:port] inline.
//   Step 2: Filter scanned projects on the chosen machine, or type a folder
//           path inline to open it straight into the Project workspace.
import '../styles/lazy/remotes.css';
import { For, Show, createMemo, createSignal, onMount } from 'solid-js';
import {
  errText,
  remoteListT3Environments,
  remoteScanProjects,
  type RemoteDiscoveredProject,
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
  remoteProjectKey,
  remotesOf,
  type ScanMachine,
} from '../remotes';
import { Button, CliErr } from '../ui';
import { Icon } from '../icons';
import { Skeleton } from '../layout';
import { Sheet } from './Sheet';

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
  const [scanning, setScanning] = createSignal(false);
  const [found, setFound] = createSignal<RemoteDiscoveredProject[]>([]);
  const [opening, setOpening] = createSignal<string | null>(null);
  const [err, setErr] = createSignal<string | null>(null);

  let machineInputRef: HTMLInputElement | undefined;
  let projectInputRef: HTMLInputElement | undefined;

  const savedRemotes = createMemo(() => remotesOf(config()));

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
    setSelected(m);
    setProjectQuery('');
    setFound([]);
    setErr(null);
    setScanning(true);
    queueMicrotask(() => projectInputRef?.focus());
    try {
      const list = await remoteScanProjects({ host: m.host, port: m.port ?? null });
      // Ignore stale results if user already stepped back or picked another host.
      if (selected()?.id !== m.id) return;
      setFound(list);
    } catch (e) {
      if (selected()?.id !== m.id) return;
      setErr(errText(e));
    } finally {
      if (selected()?.id === m.id) setScanning(false);
    }
  }

  function backToMachines(): void {
    setSelected(null);
    setProjectQuery('');
    setFound([]);
    setErr(null);
    setScanning(false);
    queueMicrotask(() => machineInputRef?.focus());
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
    if (total === 0) return 'Enter any SSH host to scan';
    if (machineQuery().trim() && shown !== total) return `${shown} of ${total} machines`;
    return `${total} ${total === 1 ? 'machine' : 'machines'}`;
  });

  const step2Count = createMemo(() => {
    if (scanning()) return 'Scanning…';
    const total = found().length;
    const shown = filteredProjects().length;
    if (total === 0) return 'Type a path to open directly';
    if (projectQuery().trim() && shown !== total) return `${shown} of ${total} projects`;
    return `${total} ${total === 1 ? 'project' : 'projects'}`;
  });

  return (
    <Sheet
      title={selected() ? selected()!.name : 'Open remote project'}
      description={
        selected() ? (
          <span class="mono">{selected()!.meta}</span>
        ) : (
          'Choose a machine or enter user@host[:port] to scan over SSH.'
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

        <Show when={loadingMachines()} fallback={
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
                    <span class="rscan__meta">Scan over SSH</span>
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
        }>
          <Skeleton rows={4} label="Detecting machines" />
        </Show>
      </Show>

      {/* Step 2: Choose a project on the selected machine */}
      <Show when={selected()}>
        {(m) => (
          <>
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
                disabled={scanning()}
                title="Rescan machine"
                aria-label="Rescan machine"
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
          </>
        )}
      </Show>
    </Sheet>
  );
}
