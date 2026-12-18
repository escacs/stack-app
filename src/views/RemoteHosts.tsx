// Settings → Remote hosts: linked T3 Connect environments, hosts detected on
// this machine (~/.ssh/config aliases, Tailscale peers) with a one-click Add,
// saved remote projects (test / remove) and the inline add form. Remotes live in the app
// config (hosts and paths only); auth stays with the user's ssh agent.
import '../styles/lazy/remotes.css';
import { For, Show, Suspense, createMemo, createSignal, lazy, onMount } from 'solid-js';
import {
  errText,
  remoteListSshHosts,
  remoteListT3Environments,
  remoteTest,
  type RemoteTarget,
  type T3EnvironmentsReport,
} from '../bridge';
import { chooseProject, config, saveAppConfig } from '../store';
import { t3Detected } from '../t3';
import {
  draftError,
  discoveredMeta,
  draftForDiscovered,
  draftForEnv,
  draftToRemote,
  emptyDraft,
  hostSuggestions,
  newRemoteId,
  remoteMeta,
  remoteModeOf,
  remoteProjectKey,
  remotesOf,
  testOk,
  testSummary,
  type RemoteDraft,
  type RemoteMode,
} from '../remotes';
import { Button, Segmented } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';

const RemoteScanDialog = lazy(() => import('./RemoteScanDialog').then((m) => ({ default: m.RemoteScanDialog })));

type TestState = { busy: boolean; ok?: boolean; text?: string };

export function RemoteHosts() {
  const [envs, setEnvs] = createSignal<T3EnvironmentsReport | null>(null);
  const [envBusy, setEnvBusy] = createSignal(false);
  const [sshHosts, setSshHosts] = createSignal<string[]>([]);
  const [tests, setTests] = createSignal<Record<string, TestState>>({});
  const [adding, setAdding] = createSignal(false);
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal<RemoteDraft>(emptyDraft());
  const [formErr, setFormErr] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);
  const [scanHost, setScanHost] = createSignal<{ host: string; port?: number; label?: string } | null>(null);

  const remotes = createMemo(() => remotesOf(config()));
  const mode = createMemo<RemoteMode>(() => remoteModeOf(config()));
  const showT3 = createMemo(() => t3Detected() || remotes().some((r) => r.kind === 't3-connect'));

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
      description: next === 'shadow' ? 'Remote projects sync via SSH + tar without needing stack-cli installed there.' : 'Remote projects run stack-cli directly over SSH.',
      ttl: 3000,
    });
  }
  // Detected hosts that no saved remote already points at.
  const detected = createMemo(() => {
    const saved = new Set(remotes().map((r) => r.host.replace(/^[^@]*@/, '')));
    return (envs()?.discoveredHosts ?? []).filter((h) => !saved.has(h.host));
  });
  const suggestions = createMemo(() => hostSuggestions(sshHosts(), envs()?.environments ?? []));
  const patch = (p: Partial<RemoteDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setFormErr(null);
  };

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

  onMount(() => {
    void refreshEnvs();
    remoteListSshHosts()
      .then(setSshHosts)
      .catch(() => setSshHosts([]));
  });

  function openForm(d: RemoteDraft = emptyDraft(), editId: string | null = null): void {
    setEditingId(editId);
    setDraft(d);
    setFormErr(null);
    setAdding(true);
    // A prefilled host leaves only the project path: start there.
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

      {/* T3 Connect linked environments — only shown when T3 Code is detected or a T3 Connect remote is saved. */}
      <Show when={showT3()}>
        <div class="settings__subgroup">
          <div class="remote-head">
            <h3 class="settings__subhead">T3 Connect</h3>
            <div class="settings__row-actions">
              <Button size="sm" variant="ghost" disabled={envBusy()} onClick={() => void refreshEnvs()}>
                <Icon name="refresh" size={13} /> {envBusy() ? 'Checking…' : 'Refresh'}
              </Button>
            </div>
          </div>
          <Show when={envs()} fallback={<p class="dimtxt">Looking for linked environments…</p>}>
            {(r) => (
              <Show
                when={r().environments.length > 0}
                fallback={
                  <p class="dimtxt">
                    {r().t3Available
                      ? 'No linked environments. Link one with t3 environment link.'
                      : r().error
                        ? `T3 Connect unavailable · ${r().error}`
                        : 'T3 Connect unavailable.'}
                  </p>
                }
              >
                <ul class="settings__list remote-list">
                  <For each={r().environments}>
                    {(env) => (
                      <li class="remote-item">
                        <span class="remote-dot" data-on={env.reachable ? '' : undefined} title={env.reachable ? 'Reachable' : 'Not answering'} />
                        <span class="remote-item__main">
                          <span class="remote-item__name">{env.name}</span>
                          <span class="remote-item__meta">
                            {env.reachable ? 'Reachable' : 'Not answering'}
                            <Show when={env.access}> · {env.access}</Show>
                            <Show when={env.url}> · <span class="mono">{env.url}</span></Show>
                          </span>
                        </span>
                        <Button size="sm" variant="ghost" onClick={() => openForm(draftForEnv(env, sshHosts()))}>
                          Attach project…
                        </Button>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            )}
          </Show>
        </div>
      </Show>

      {/* Hosts detected on this machine */}
      <Show when={detected().length > 0}>
        <div class="settings__subgroup">
          <div class="remote-head">
            <h3 class="settings__subhead">Detected on this machine</h3>
          </div>
          <ul class="settings__list remote-list">
            <For each={detected()}>
              {(h) => (
                <li class="remote-item">
                  <span class="remote-dot" data-on={h.online ? '' : undefined} title={h.source === 'tailscale' ? 'Online on your tailnet' : 'From ~/.ssh/config (not probed)'} />
                  <span class="remote-item__main">
                    <span class="remote-item__name">
                      {h.name}
                      <span class="pill remote-item__src">{h.source === 'tailscale' ? 'Tailscale' : 'SSH config'}</span>
                    </span>
                    <span class="remote-item__meta mono" title={discoveredMeta(h)}>{discoveredMeta(h)}</span>
                  </span>
                  <span class="settings__row-actions">
                    <Button size="sm" variant="ghost" title={`Scan ${h.name} for projects over SSH`} onClick={() => setScanHost({ host: h.host, port: h.port, label: h.name })}>
                      Scan…
                    </Button>
                    <Button size="sm" variant="ghost" title={`Add ${h.name} as a remote project: only the project path is left to fill in`} onClick={() => openForm(draftForDiscovered(h))}>
                      <Icon name="plus" size={13} /> Add
                    </Button>
                  </span>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>

      {/* Saved remote projects */}
      <div class="settings__subgroup">
        <div class="remote-head">
          <h3 class="settings__subhead">Remote projects</h3>
          <div class="settings__row-actions">
            <Show when={!adding()}>
              <Button size="sm" variant="ghost" onClick={() => openForm()}>
                <Icon name="plus" size={13} /> Add remote project
              </Button>
            </Show>
          </div>
        </div>
        <Show
          when={remotes().length > 0}
          fallback={
            <Show when={!adding()}>
              <p class="dimtxt">Push skills, styles and components to a project on another machine over SSH.</p>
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
