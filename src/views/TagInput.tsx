// Tag tokens: chips plus a bare input inside one field-shaped box. Shared by
// the Repo details pane and the Add to stack repo dialog.
import '../styles/lazy/repo.css';
import { For, Show, createSignal } from 'solid-js';
import { Icon } from '../icons';

/** Chips + a bare input: Enter or comma adds, Backspace on an empty input or × removes. */
export function TagInput(props: { tags: string[]; disabled?: boolean; onChange: (tags: string[]) => void; label: string; placeholder?: string }) {
  const [text, setText] = createSignal('');
  let input: HTMLInputElement | undefined;
  const add = (raw: string): void => {
    const next = [...props.tags];
    for (const piece of raw.split(',')) {
      const t = piece.trim().replace(/\s+/g, '-');
      if (t && !next.includes(t)) next.push(t);
    }
    setText('');
    if (next.length !== props.tags.length) props.onChange(next);
  };
  const remove = (t: string): void => props.onChange(props.tags.filter((x) => x !== t));
  return (
    <div class="repo-tags" data-disabled={props.disabled ? '' : undefined} onClick={() => input?.focus()}>
      <For each={props.tags}>
        {(t) => (
          <span class="repo-tags__chip">
            <span>{t}</span>
            <Show when={!props.disabled}>
              <button
                type="button"
                class="repo-tags__x"
                aria-label={`Remove tag ${t}`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  remove(t);
                }}
              >
                <Icon name="x" size={11} />
              </button>
            </Show>
          </span>
        )}
      </For>
      <input
        ref={input}
        type="text"
        class="repo-tags__input"
        value={text()}
        disabled={props.disabled}
        aria-label={props.label}
        placeholder={props.tags.length ? '' : props.placeholder ?? 'Add tag'}
        onInput={(ev) => {
          const v = ev.currentTarget.value;
          if (v.includes(',')) add(v);
          else setText(v);
        }}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            add(text());
          } else if (ev.key === 'Backspace' && !text() && props.tags.length) {
            ev.preventDefault();
            remove(props.tags[props.tags.length - 1]);
          }
        }}
        onBlur={() => text().trim() && add(text())}
      />
    </div>
  );
}
