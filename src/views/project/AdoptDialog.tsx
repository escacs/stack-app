// Adopt a folder, as a dialog: the folder picked in the native dialog, what
// it could be (inferred from its name, each with a dry-run hint), and the
// manual entry id field as the last step when nothing matches. Adopting
// records files already in the project; it never changes them.
import { For, Show, onMount } from 'solid-js';
import type { AdoptCandidate } from '../../adopt';
import { Button } from '../../ui';
import { ListRow, StateWord } from '../../layout';
import { Sheet } from '../Sheet';

export function AdoptDialog(props: {
  folder: string | null;
  error: string | null;
  candidates: AdoptCandidate[];
  hint: (c: AdoptCandidate) => 'identical' | 'differs' | undefined;
  manualId: string;
  suggestIds: string[];
  busyKey: string | null;
  picking: boolean;
  onManualId: (v: string) => void;
  onAdopt: (c: AdoptCandidate) => void;
  onAdoptManual: () => void;
  onPickAgain: () => void;
  onClose: () => void;
}) {
  let manualRef: HTMLInputElement | undefined;
  onMount(() => {
    if (props.folder && !props.candidates.length) queueMicrotask(() => manualRef?.focus());
  });
  const hintTitle = (h: string | undefined) =>
    h === 'differs' ? 'The files differ: adopting lists them and writes nothing' : 'Records these files in stack.toml without changing them';
  return (
    <Sheet
      title={props.folder ? `Adopt ${props.folder}` : 'Adopt a folder'}
      description="Adopting records files that are already in this project. It never changes them."
      onClose={props.onClose}
      footer={
        <>
          <Button variant="ghost" disabled={props.picking} onClick={props.onPickAgain}>
            {props.picking ? 'Picking…' : 'Pick another folder…'}
          </Button>
          <span class="sheet__spacer" />
          <Button onClick={props.onClose}>Close</Button>
        </>
      }
    >
      <Show when={props.error}>
        <p class="sheet__err" role="alert">{props.error}</p>
      </Show>
      <Show when={props.folder && !props.error}>
        <Show
          when={props.candidates.length}
          fallback={
            <form
              class="fields"
              onSubmit={(e) => {
                e.preventDefault();
                props.onAdoptManual();
              }}
            >
              <p class="dimtxt">No stack entry matches this folder. Type the entry it holds.</p>
              <div class="fields__inline">
                <input
                  type="text"
                  ref={manualRef}
                  value={props.manualId}
                  onInput={(e) => props.onManualId(e.currentTarget.value)}
                  placeholder="entry id, e.g. skills/file-pr"
                  aria-label="Entry id to adopt"
                  list="adopt-id-list"
                  class="mono"
                />
                <datalist id="adopt-id-list">
                  <For each={props.suggestIds}>{(id) => <option value={id} />}</For>
                </datalist>
                <Button type="submit" variant="obsidian" disabled={!!props.busyKey || !props.manualId.trim()}>
                  {props.busyKey === 'adopt' ? 'Adopting…' : 'Adopt'}
                </Button>
              </div>
            </form>
          }
        >
          <div class="list" role="list" aria-label="Matching entries">
            <For each={props.candidates}>
              {(c) => (
                <ListRow
                  icon="folder"
                  name={c.id}
                  meta={<span class="mono">{c.folder}</span>}
                  title={c.to ? `Adopts into ${c.to}` : 'Adopts into its default place'}
                  state={
                    <Show when={props.hint(c)}>
                      {(h) => <StateWord tone={h() === 'identical' ? 'success' : 'warning'}>{h()}</StateWord>}
                    </Show>
                  }
                  action={
                    <Button size="sm" title={hintTitle(props.hint(c))} disabled={!!props.busyKey} onClick={() => props.onAdopt(c)}>
                      {props.busyKey === `adopt ${c.id}` ? 'Adopting…' : 'Adopt'}
                    </Button>
                  }
                />
              )}
            </For>
          </div>
        </Show>
      </Show>
    </Sheet>
  );
}
