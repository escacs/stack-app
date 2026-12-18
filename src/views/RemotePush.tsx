// "Push to remote" beside Import in the Browse preview: pick a saved remote
// project and copy the entry's files there over SSH (remote_push_entry).
// Renders nothing until a remote project is saved in Settings.
import '../styles/lazy/rpush.css';
import { For, Show, createEffect, createMemo, createSignal, on } from 'solid-js';
import { errText, remotePushEntry } from '../bridge';
import { config } from '../store';
import { pushLine, remoteMeta, remotesOf } from '../remotes';
import { Button } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';

export function RemotePush(props: { entryId: string; disabled?: boolean }) {
  const remotes = createMemo(() => remotesOf(config()));
  const [picked, setPicked] = createSignal<string>('');
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal<{ ok: boolean; text: string } | null>(null);

  const target = createMemo(() => remotes().find((r) => r.id === picked()) ?? remotes()[0] ?? null);
  // A new entry starts with a clean slate (the picked remote stays).
  createEffect(on(() => props.entryId, () => setNote(null)));

  async function push(): Promise<void> {
    const t = target();
    if (!t || busy()) return;
    const entryId = props.entryId;
    setBusy(true);
    setNote(null);
    try {
      const r = await remotePushEntry({ target: t, entryId, stackPath: config()?.stackPath });
      const text = pushLine(r, t);
      if (props.entryId === entryId) setNote({ ok: r.ok, text });
      if (r.ok) pushToast({ tone: 'success', title: `Pushed to ${t.label}`, description: r.remotePath, ttl: 3000 });
    } catch (err) {
      if (props.entryId === entryId) setNote({ ok: false, text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Show when={remotes().length > 0}>
      <div class="rpush">
        <div class="rpush__row">
          <Show when={remotes().length > 1}>
            <select
              class="rpush__select"
              aria-label="Remote project"
              value={target()?.id ?? ''}
              onChange={(ev) => {
                setPicked(ev.currentTarget.value);
                setNote(null);
              }}
            >
              <For each={remotes()}>{(r) => <option value={r.id} title={remoteMeta(r)}>{r.label}</option>}</For>
            </select>
          </Show>
          <Button
            variant="ghost"
            disabled={busy() || props.disabled || !target()}
            title={target() ? `Copy this entry's files to ${remoteMeta(target()!)}` : undefined}
            onClick={() => void push()}
          >
            <Icon name="send" size={13} />
            {busy() ? 'Pushing…' : remotes().length > 1 ? 'Push' : `Push to ${target()?.label ?? 'remote'}`}
          </Button>
        </div>
        <Show when={note()}>
          {(n) => (
            <p class="rpush__note" data-tone={n().ok ? 'ok' : 'err'} role="status" title={n().text}>
              {n().text}
            </p>
          )}
        </Show>
      </div>
    </Show>
  );
}
