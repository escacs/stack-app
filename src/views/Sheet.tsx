// A form dialog in the shared modal shell: title, optional description, a
// body and a footer row (secondary actions left of the one primary). Used by
// the adopt flow, Add to stack repo and the marketplace sources editor.
import { Show, createSignal, onMount, type JSX } from 'solid-js';
import { Modal } from '../dialog';

let seq = 0;

export function Sheet(props: {
  title: string;
  description?: JSX.Element;
  onClose: () => void;
  children: JSX.Element;
  footer?: JSX.Element;
  wide?: boolean;
  initialFocus?: () => HTMLElement | null | undefined;
}) {
  const id = `sheet-${++seq}`;
  const [entered, setEntered] = createSignal(false);
  onMount(() => requestAnimationFrame(() => requestAnimationFrame(() => setEntered(true))));
  return (
    <Modal onClose={props.onClose} initialFocus={props.initialFocus}>
      <div
        class="sa-dialog__content sheet"
        data-wide={props.wide ? '' : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        tabindex="-1"
        data-modal-content
        data-starting-style={entered() ? undefined : ''}
      >
        <div class="sa-dialog__header">
          <h2 class="sa-dialog__title" id={`${id}-t`}>{props.title}</h2>
          <Show when={props.description}>
            <p class="sa-dialog__description">{props.description}</p>
          </Show>
        </div>
        <div class="sheet__body">{props.children}</div>
        <Show when={props.footer}>
          <div class="sa-dialog__footer">{props.footer}</div>
        </Show>
      </div>
    </Modal>
  );
}

/** One labelled form row inside a sheet: label left, control right. */
export function Field(props: { label: string; hint?: string; children: JSX.Element; for?: string }) {
  return (
    <div class="field">
      <label class="field__label" for={props.for}>
        {props.label}
        <Show when={props.hint}>
          <span class="field__hint">{props.hint}</span>
        </Show>
      </label>
      <div class="field__control">{props.children}</div>
    </div>
  );
}
