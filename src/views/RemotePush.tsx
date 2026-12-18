// "Push to remote" dialog: pick a saved remote project and copy the entry's
// files there over SSH (remote_push_entry).
import '../styles/lazy/rpush.css';
import { For, Show, createEffect, createMemo, createSignal, on } from 'solid-js';
import { errText, remotePushEntry } from '../bridge';
import { config } from '../store';
import { pushLine, remoteMeta, remotesOf } from '../remotes';
import { Button } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';
import { Sheet } from './Sheet';

export function RemotePush(props: { entryId: string; entryName?: string; disabled?: boolean; onClose: () => void }) {
  const remotes = createMemo(() => remotesOf(config()));
  const [picked, setPicked] = createSignal<string>('');
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal<{ ok: boolean; text: string } | null>(null);

  const target = createMemo(() => remotes().find((r) => r.id === picked()) ?? remotes()[0] ?? null);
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
    <Sheet
      title={`Push ${props.entryName ?? props.entryId}`}
      onClose={props.onClose}
      footer={
        <>
          <span class="sheet__spacer" />
          <Button onClick={props.onClose}>Close</Button>
          <Button
            variant="obsidian"
            disabled={busy() || props.disabled || !target()}
            onClick={() => void push()}
          >
            {busy() ? 'Pushing…' : 'Push'}
          </Button>
        </>
      }
    >
      <div class="rpush__list" role="radiogroup" aria-label="Remote project">
        <For each={remotes()}>
          {(r) => {
            const selected = () => target()?.id === r.id;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={selected()}
                class="rpush__item"
                data-selected={selected() ? '' : undefined}
                disabled={busy()}
                onClick={() => {
                  setPicked(r.id);
                  setNote(null);
                }}
              >
                <Icon name="server" size={14} class="rpush__icon" />
                <span class="rpush__text">
                  <span class="rpush__name">{r.label}</span>
                  <span class="rpush__meta mono">{remoteMeta(r)}</span>
                </span>
                <span class="rpush__check" aria-hidden="true">
                  <Show when={selected()}>
                    <Icon name="check" size={14} />
                  </Show>
                </span>
              </button>
            );
          }}
        </For>
      </div>
      <Show when={note()}>
        {(n) => (
          <p class="rpush__note" data-tone={n().ok ? 'ok' : 'err'} role="status">
            {n().text}
          </p>
        )}
      </Show>
    </Sheet>
  );
}
