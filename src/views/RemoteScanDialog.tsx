// Open remote project dialog: pick a discovered SSH/Tailscale host (or enter
// one), scan project folders on that machine over SSH, and open one straight
// into the Project workspace (saving it to config.remotes automatically).
import '../styles/lazy/remotes.css';
import { For, Show, createMemo, createSignal, onMount } from 'solid-js';
import {
  errText,
  remoteListT3Environments,
  remoteScanProjects,
  type DiscoveredHost,
  type RemoteDiscoveredProject,
  type RemoteTarget,
} from '../bridge';
import { chooseProject, config, saveAppConfig } from '../store';
import {
  discoveredMeta,
  hostError,
  newRemoteId,
  pathError,
  remoteProjectKey,
  remotesOf,
} from '../remotes';
import { Button, CliErr } from '../ui';
import { ListRow, Skeleton } from '../layout';
import { Sheet } from './Sheet';

export function RemoteScanDialog(props: { onClose: () => void; initialHost?: { host: string; port?: number | null; label?: string } }) {
  const [hosts, setHosts] = createSignal<DiscoveredHost[]>([]);
  const [hostInput, setHostInput] = createSignal(props.initialHost?.host ?? '');
  const [portInput, setPortInput] = createSignal(props.initialHost?.port ? String(props.initialHost.port) : '');
  const [manualPath, setManualPath] = createSignal('');
  const [scanning, setScanning] = createSignal(false);
  const [scannedHost, setScannedHost] = createSignal<string | null>(null);
  const [found, setFound] = createSignal<RemoteDiscoveredProject[]>([]);
  const [opening, setOpening] = createSignal<string | null>(null);
  const [err, setErr] = createSignal<string | null>(null);
  let hostRef: HTMLInputElement | undefined;

  const savedRemotes = createMemo(() => remotesOf(config()));

  onMount(() => {
    void remoteListT3Environments()
      .then((r) => setHosts(r.discoveredHosts ?? []))
      .catch(() => setHosts([]));
    if (props.initialHost?.host) {
      void scanHost(props.initialHost.host, props.initialHost.port ?? undefined);
    }
  });

  async function scanHost(host: string, port?: number): Promise<void> {
    const clean = host.trim();
    const hErr = hostError(clean);
    if (hErr) {
      setErr(hErr);
      return;
    }
    setHostInput(clean);
    setPortInput(port && port !== 22 ? String(port) : '');
    setScanning(true);
    setErr(null);
    setFound([]);
    setScannedHost(clean);
    try {
      const list = await remoteScanProjects({ host: clean, port: port ?? null });
      setFound(list);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setScanning(false);
    }
  }

  async function openRemoteProject(name: string, projectPath: string): Promise<void> {
    const host = (scannedHost() || hostInput()).trim();
    const hErr = hostError(host);
    const pErr = pathError(projectPath);
    if (hErr || pErr) {
      setErr(hErr ?? pErr);
      return;
    }
    const portNum = portInput().trim() ? Number(portInput().trim()) : undefined;
    const cleanPath = projectPath.trim().replace(/(.)\/+$/, '$1');
    setOpening(cleanPath);
    setErr(null);
    try {
      const existing = savedRemotes().find((r) => r.host === host && r.projectPath === cleanPath);
      let target: RemoteTarget;
      if (existing) {
        target = existing;
      } else {
        target = {
          id: newRemoteId(),
          label: name.trim() || cleanPath.split('/').filter(Boolean).pop() || host,
          kind: 'ssh',
          host,
          ...(portNum && portNum !== 22 ? { port: portNum } : {}),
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

  return (
    <Sheet
      title="Open remote project"
      description="Scan a remote machine over SSH for projects, or enter a project folder directly."
      onClose={props.onClose}
      wide
      initialFocus={() => hostRef}
      footer={
        <>
          <span class="sheet__spacer" />
          <Button onClick={props.onClose}>Close</Button>
        </>
      }
    >
      <Show when={hosts().length > 0}>
        <div class="fields">
          <p class="fields__head">Detected machines</p>
          <div class="list sheet__list" role="list" aria-label="Detected machines">
            <For each={hosts()}>
              {(h) => (
                <ListRow
                  icon="server"
                  name={h.name}
                  meta={<span class="mono">{discoveredMeta(h)}</span>}
                  state={<span class="pill">{h.source === 'tailscale' ? 'Tailscale' : 'SSH'}</span>}
                  action={
                    <Button
                      size="sm"
                      disabled={scanning()}
                      onClick={() => void scanHost(h.host, h.port)}
                    >
                      {scanning() && scannedHost() === h.host ? 'Scanning…' : 'Scan'}
                    </Button>
                  }
                />
              )}
            </For>
          </div>
        </div>
      </Show>

      <form
        class="fields"
        onSubmit={(ev) => {
          ev.preventDefault();
          const p = portInput().trim() ? Number(portInput().trim()) : undefined;
          void scanHost(hostInput(), p);
        }}
      >
        <p class="fields__head">Host</p>
        <div class="fields__inline">
          <input
            ref={hostRef}
            type="text"
            value={hostInput()}
            onInput={(ev) => setHostInput(ev.currentTarget.value)}
            placeholder="devbox or user@host"
            aria-label="SSH host"
            autocomplete="off"
            spellcheck={false}
          />
          <input
            type="text"
            inputmode="numeric"
            value={portInput()}
            onInput={(ev) => setPortInput(ev.currentTarget.value)}
            placeholder="22"
            aria-label="SSH port"
            style={{ width: '72px', flex: 'none' }}
          />
          <Button type="submit" size="sm" variant="obsidian" disabled={scanning() || !hostInput().trim()}>
            {scanning() ? 'Scanning…' : 'Scan'}
          </Button>
        </div>
      </form>

      <Show when={err()}>{(m) => <CliErr text={m()} />}</Show>

      <Show when={scanning()}>
        <Skeleton rows={3} label="Scanning remote projects" />
      </Show>

      <Show when={!scanning() && scannedHost()}>
        <div class="fields sheet__add">
          <p class="fields__head">Projects on {scannedHost()}</p>
          <Show
            when={found().length > 0}
            fallback={<p class="dimtxt">No git or stack projects found in ~/Projects, ~/dev, ~/code or ~. Enter a folder below.</p>}
          >
            <div class="list sheet__list" role="list" aria-label="Discovered remote projects">
              <For each={found()}>
                {(p) => (
                  <ListRow
                    icon="folder"
                    name={p.name}
                    meta={<span class="mono">{p.path}</span>}
                    state={p.hasLock ? <span class="pill">stack.toml</span> : undefined}
                    onOpen={() => void openRemoteProject(p.name, p.path)}
                    action={
                      <Button
                        size="sm"
                        variant={p.hasLock ? 'obsidian' : 'secondary'}
                        disabled={opening() !== null}
                        onClick={() => void openRemoteProject(p.name, p.path)}
                      >
                        {opening() === p.path ? 'Opening…' : 'Open'}
                      </Button>
                    }
                  />
                )}
              </For>
            </div>
          </Show>
          <form
            class="fields__inline"
            onSubmit={(ev) => {
              ev.preventDefault();
              void openRemoteProject('', manualPath());
            }}
          >
            <input
              type="text"
              class="mono"
              value={manualPath()}
              onInput={(ev) => setManualPath(ev.currentTarget.value)}
              placeholder="Or open another path, e.g. /srv/app"
              aria-label="Remote project path"
              spellcheck={false}
            />
            <Button type="submit" size="sm" disabled={!manualPath().trim() || opening() !== null}>
              Open path
            </Button>
          </form>
        </div>
      </Show>
    </Sheet>
  );
}
