// One catalog row in the Browse list: fixed, crisp single-line slots with no
// cluttering Open button (click, Enter, or `o` opens the right inspector).
// It speaks the calm list language every screen shares: kind icon in the
// lead, the name in ink (never clipped before its pills), a status pill, the
// library in quiet meta, and one StateWord or Import in the right column. The
// summary lives in the tooltip and the details pane, not on the row.
// `Marked` short-circuits when the search query is empty so scrolling creates
// zero extra reactive scopes or `<For>` loops per row.
import { Show, createMemo } from 'solid-js';
import { highlightRanges, markSegments, rowBaseText, rowStatus, rowStatusPill } from '../browseList';
import type { JsonEntry } from '../json';
import { fmtBytes } from '../parse';
import { fileCountLabel } from '../plan';
import { Sprite } from '../site';
import { GithubAvatar, StateWord } from '../layout';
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
  onContextMenu?: (ev: MouseEvent) => void;
}) {
  const status = createMemo(() => rowStatus(props.e));
  const pill = () => rowStatusPill(props.e);
  const base = () => rowBaseText(props.e, props.showId, props.inLibrary);
  const tip = () => {
    const s = status();
    const sum = props.e.summary ? `\n${props.e.summary}` : '';
    return `${props.e.name ?? props.e.id} · ${fileCountLabel(props.e.files)} · ${fmtBytes(props.e.bytes)}${s ? ` · ${s.text}` : ''}${sum}`;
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
      onContextMenu={(ev) => props.onContextMenu?.(ev)}
    >
      <span class="erow__lead">
        <Show when={props.e.github?.[0]} fallback={<Sprite kind={props.e.kind} origin={props.e.origin} />}>
          {(gh) => <GithubAvatar login={gh()} size={18} />}
        </Show>
      </span>
      <span class="erow__main">
        <span class="erow__name">
          <span class="erow__nm"><Marked text={props.e.name ?? props.e.id} query={props.query} /></span>
        </span>
        <Show when={pill()}>
          {(p) => <span class="pill" data-status={p()}>{p()}</span>}
        </Show>
        <Show when={props.e.github?.[0]}>
          {(gh) => <span class="erow__gh">@{gh()}</span>}
        </Show>
        <Show when={base()}>
          <span class="erow__lib">{base()}</span>
        </Show>
      </span>
      <span class="erow__acts" onClick={(ev) => ev.stopPropagation()} onDblClick={(ev) => ev.stopPropagation()}>
        <Show
          when={!props.imported}
          fallback={
            <StateWord tone={props.hasUpdate ? 'warning' : 'success'} title={props.hasUpdate ? 'Imported · update available in Project' : 'Already in this project'}>
              {props.hasUpdate ? 'Update' : 'Imported'}
            </StateWord>
          }
        >
          <Show
            when={props.e.committed}
            fallback={
              <Show when={status()}>
                {(s) => (
                  <StateWord tone="warning" title={s().title}>
                    {s().text}
                  </StateWord>
                )}
              </Show>
            }
          >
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
