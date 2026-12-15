// One catalog row in the Browse list: fixed, crisp single-line slots with no
// cluttering Open button (click, Enter, or `o` opens the right inspector).
// `Marked` short-circuits when the search query is empty so scrolling creates
// zero extra reactive scopes or `<For>` loops per row.
import { Show, createMemo } from 'solid-js';
import { highlightRanges, markSegments, rowKindText, rowStatus } from '../browseList';
import type { JsonEntry } from '../json';
import { fmtBytes } from '../parse';
import { fileCountLabel } from '../plan';
import { Icon } from '../icons';
import { Sprite } from '../site';
import { Button } from '../ui';

function Marked(props: { text: string; query: string }) {
  return (
    <Show when={props.query.trim()} fallback={props.text}>
      {(q) => {
        const segs = createMemo(() => markSegments(props.text, highlightRanges(q(), props.text)));
        return <>{segs().map((s) => (s.mark ? <mark>{s.text}</mark> : s.text))}</>;
      }}
    </Show>
  );
}

export function EntryRow(props: {
  e: JsonEntry;
  id: string;
  index: number;
  total: number;
  cursor: boolean;
  /** Currently open in the right-hand inspector. */
  active?: boolean;
  /** In the selection: a tinted row, `aria-selected`. */
  selected: boolean;
  query: string;
  /** Rows show the full id (search, mixed kinds) or just the name. */
  showId: boolean;
  /** The list is scoped to one component library, so rows skip its name. */
  inLibrary?: boolean;
  /** Already imported into the current target. */
  imported: boolean;
  /** Imported and has upstream changes waiting. */
  hasUpdate?: boolean;
  /** Another operation is running: Import waits. */
  busy: boolean;
  onPick: (ev: MouseEvent) => void;
  onOpen: () => void;
  onImport: () => void;
}) {
  const status = createMemo(() => rowStatus(props.e));
  const kindParts = createMemo(() => {
    const text = rowKindText(props.e, props.showId, props.inLibrary);
    if (!text) return null;
    const sep = text.indexOf(' · ');
    return sep < 0 ? { primary: text, rest: '' } : { primary: text.slice(0, sep), rest: text.slice(sep) };
  });
  const tip = () => {
    const s = status();
    return `${props.e.name ?? props.e.id} · ${fileCountLabel(props.e.files)} · ${fmtBytes(props.e.bytes)}${s ? ` · ${s.text}` : ''}`;
  };
  return (
    <div
      id={props.id}
      class="erow"
      role="option"
      aria-selected={props.selected}
      aria-posinset={props.index + 1}
      aria-setsize={props.total}
      data-row={props.index}
      data-cursor={props.cursor ? '' : undefined}
      data-active={props.active ? '' : undefined}
      data-selected={props.selected ? '' : undefined}
      title={tip()}
      onClick={(ev) => props.onPick(ev)}
      onDblClick={() => props.onOpen()}
    >
      <span class="erow__lead">
        <Sprite kind={props.e.kind} origin={props.e.origin} />
      </span>
      <span class="erow__main">
        <span class="erow__name">
          <span class="erow__nm"><Marked text={props.e.name ?? props.e.id} query={props.query} /></span>
        </span>
        <Show when={kindParts() || status()}>
          <span class="erow__lib">
            <Show when={kindParts()}>
              {(kp) => (
                <>
                  {kp().primary}
                  <Show when={kp().rest}>
                    <span class="erow__lib-x">{kp().rest}</span>
                  </Show>
                </>
              )}
            </Show>
            <Show when={status()}>
              {(s) => (
                <span class="erow__status" data-tone={s().tone} title={s().title}>
                  {kindParts() ? ' · ' : ''}{s().text}
                </span>
              )}
            </Show>
          </span>
        </Show>
      </span>
      <span class="erow__sum"><Marked text={props.e.summary} query={props.query} /></span>
      <span class="erow__acts" onClick={(ev) => ev.stopPropagation()} onDblClick={(ev) => ev.stopPropagation()}>
        <Show
          when={!props.imported}
          fallback={
            <span
              class="erow__imported"
              data-update={props.hasUpdate ? '' : undefined}
              role="img"
              aria-label={props.hasUpdate ? 'Update available' : 'Imported'}
              title={props.hasUpdate ? 'Imported · update available in Project' : 'Already in this project'}
            >
              <Icon name="check" size={14} />
              <span class="erow__imported-label">{props.hasUpdate ? 'update' : 'imported'}</span>
            </span>
          }
        >
          <Show when={props.e.committed}>
            <Button
              size="sm"
              variant="ghost"
              class="erow__import"
              tabindex={props.cursor ? 0 : -1}
              disabled={props.busy}
              aria-label={`Import ${props.e.name ?? props.e.id}`}
              title={props.busy ? 'Another operation is running' : 'Import into the project (i)'}
              onClick={() => props.onImport()}
            >
              Import
            </Button>
          </Show>
        </Show>
      </span>
    </div>
  );
}
