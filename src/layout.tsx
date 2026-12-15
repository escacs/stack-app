// Calm layout primitives shared by every working screen (see
// docs/UX_REWORK_SPEC.md §3.5). A screen is one or two panes on the window
// ground: a list `Pane` and, on demand, a `DetailsPane` beside it. A pane owns
// one 48px header row, an optional single notice strip, and its own scroll.
// Lists are `SectionHeader` groups of fixed-slot `ListRow`s. Nothing here
// knows about stack data.
import { For, Show, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { placeFixed } from './menuPlace';
import { Icon, type IconName } from './icons';

/** A pane surface: header slot, one notice strip, a scrolling body. */
export function Pane(props: {
  class?: string;
  label?: string;
  header?: JSX.Element;
  notice?: JSX.Element;
  toolbar?: JSX.Element;
  children: JSX.Element;
  bodyRef?: (el: HTMLDivElement) => void;
  /** Body without its own scroll (a child splits it further). */
  flush?: boolean;
}) {
  return (
    <section class={`pane${props.class ? ` ${props.class}` : ''}`} aria-label={props.label}>
      {props.header}
      <Show when={props.notice}>
        <div class="pane__notice">{props.notice}</div>
      </Show>
      <Show when={props.toolbar}>
        <div class="pane__toolbar">{props.toolbar}</div>
      </Show>
      <div class="pane__body" data-flush={props.flush ? '' : undefined} ref={props.bodyRef}>
        {props.children}
      </div>
    </section>
  );
}

/**
 * The one toolbar row of a pane: title, one meta string, tabs, controls.
 * `replace` swaps the controls for a selection bar at the same height.
 */
export function PaneHeader(props: {
  title?: JSX.Element;
  meta?: JSX.Element;
  tabs?: JSX.Element;
  controls?: JSX.Element;
  replace?: JSX.Element;
  lead?: JSX.Element;
}) {
  return (
    <header class="pane-head">
      <Show when={props.lead}>{props.lead}</Show>
      <Show when={props.title}>
        <h2 class="pane-head__title">{props.title}</h2>
      </Show>
      <Show when={props.meta}>
        <span class="pane-head__meta">{props.meta}</span>
      </Show>
      <Show when={props.tabs}>
        <div class="pane-head__tabs">{props.tabs}</div>
      </Show>
      <div class="pane-head__controls">
        <Show when={props.replace} fallback={props.controls}>
          {props.replace}
        </Show>
      </div>
    </header>
  );
}

export type TabItem<T extends string> = { key: T; label: string; count?: number | string | null; href?: string; title?: string };

/** Underline tabs on the pane header's line (a 2px ink indicator). Links when `href` is set. */
export function Tabs<T extends string>(props: { label: string; value: T; items: TabItem<T>[]; onChange?: (key: T) => void }) {
  const move = (ev: KeyboardEvent) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const list = [...((ev.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.tabs__tab'))];
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next = list[(i + (ev.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
    next?.focus();
    ev.preventDefault();
  };
  return (
    <nav class="tabs" aria-label={props.label} onKeyDown={move}>
      <For each={props.items}>
        {(it) => {
          const on = () => props.value === it.key;
          const body = (
            <>
              <span>{it.label}</span>
              <Show when={it.count != null && it.count !== '' && it.count !== 0}>
                <span class="tabs__count">{it.count}</span>
              </Show>
            </>
          );
          return (
            <Show
              when={it.href}
              fallback={
                <button
                  type="button"
                  class="tabs__tab"
                  aria-current={on() ? 'page' : undefined}
                  data-active={on() ? '' : undefined}
                  title={it.title}
                  onClick={() => props.onChange?.(it.key)}
                >
                  {body}
                </button>
              }
            >
              <a
                class="tabs__tab"
                href={it.href}
                aria-current={on() ? 'page' : undefined}
                data-active={on() ? '' : undefined}
                title={it.title}
                onClick={() => props.onChange?.(it.key)}
              >
                {body}
              </a>
            </Show>
          );
        }}
      </For>
    </nav>
  );
}

/**
 * Sticky group header: label, count, optional trailing action (or a quiet
 * note). Collapsible when `onToggle` is given.
 */
export function SectionHeader(props: {
  label: string;
  count?: number | string | null;
  action?: JSX.Element;
  note?: JSX.Element;
  collapsed?: boolean;
  onToggle?: () => void;
  tone?: 'warning' | 'error' | 'success' | 'muted';
}) {
  const body = (
    <>
      <Show when={props.onToggle}>
        <span class="section__chev" data-collapsed={props.collapsed ? '' : undefined} aria-hidden="true">
          <Icon name="chevronDown" size={12} />
        </span>
      </Show>
      <Show when={props.tone && props.tone !== 'muted'}>
        <span class="statedot" data-tone={props.tone} aria-hidden="true" />
      </Show>
      <span class="section__label">{props.label}</span>
      <Show when={props.count != null}>
        <span class="section__count">{props.count}</span>
      </Show>
    </>
  );
  return (
    <div class="section" data-collapsed={props.collapsed ? '' : undefined}>
      <Show when={props.onToggle} fallback={<div class="section__lead">{body}</div>}>
        <button type="button" class="section__lead section__lead--btn" aria-expanded={!props.collapsed} onClick={() => props.onToggle?.()}>
          {body}
        </button>
      </Show>
      <Show when={props.note}>
        <span class="section__note">{props.note}</span>
      </Show>
      <Show when={props.action}>
        <span class="section__action">{props.action}</span>
      </Show>
    </div>
  );
}

export type Tone = 'success' | 'warning' | 'error' | 'info' | 'muted';

/** A state: a tone dot and one word (colour only on state). */
export function StateWord(props: { tone?: Tone; children: JSX.Element; title?: string }) {
  return (
    <span class="stateword" data-tone={props.tone ?? 'muted'} title={props.title}>
      <span class="statedot" data-tone={props.tone ?? 'muted'} aria-hidden="true" />
      <span class="stateword__text">{props.children}</span>
    </span>
  );
}

/**
 * One list row with fixed slots: a 24px lead, the name (ink, truncates), meta
 * (ink-3, flexes), a right-aligned state column and a trailing action column.
 * The action column shows its `action` when the row needs it, otherwise the
 * `menu` appears on hover / focus only. Selected = `--active` fill.
 */
export function ListRow(props: {
  lead?: JSX.Element;
  icon?: IconName;
  name: JSX.Element;
  meta?: JSX.Element;
  aside?: JSX.Element;
  state?: JSX.Element;
  action?: JSX.Element;
  menu?: JSX.Element;
  selected?: boolean;
  href?: string;
  onOpen?: () => void;
  title?: string;
  tall?: boolean;
  id?: string;
  dim?: boolean;
}) {
  const lead = () =>
    props.lead ?? (props.icon ? <Icon name={props.icon} size={15} /> : null);
  const inner = (
    <>
      <span class="lrow__lead" aria-hidden="true">{lead()}</span>
      <span class="lrow__text">
        <span class="lrow__name">{props.name}</span>
        <Show when={props.meta}>
          <span class="lrow__meta">{props.meta}</span>
        </Show>
      </span>
      <Show when={props.aside}>
        <span class="lrow__aside">{props.aside}</span>
      </Show>
      <span class="lrow__state">{props.state}</span>
    </>
  );
  return (
    <div
      class="lrow"
      role="listitem"
      id={props.id}
      data-selected={props.selected ? '' : undefined}
      data-tall={props.tall ? '' : undefined}
      data-dim={props.dim ? '' : undefined}
      data-open={props.href || props.onOpen ? '' : undefined}
      title={props.title}
    >
      <Show
        when={props.href}
        fallback={
          <Show when={props.onOpen} fallback={<span class="lrow__hit">{inner}</span>}>
            <button type="button" class="lrow__hit" aria-current={props.selected ? 'true' : undefined} onClick={() => props.onOpen?.()}>
              {inner}
            </button>
          </Show>
        }
      >
        <a class="lrow__hit" href={props.href} aria-current={props.selected ? 'true' : undefined}>
          {inner}
        </a>
      </Show>
      <span class="lrow__action" data-has={props.action ? '' : undefined}>
        {/* Callback children reuse the element `when` built (reading a JSX prop twice would build it twice). */}
        <Show
          when={props.action}
          fallback={<Show when={props.menu}>{(m) => <span class="lrow__menu">{m()}</span>}</Show>}
        >
          {(a) => a()}
        </Show>
      </span>
    </div>
  );
}

/** Two columns: label in ink-3, value in ink (wraps). Replaces the boxed facts grid. */
export function KeyValue(props: { rows: { label: string; value: JSX.Element; when?: boolean }[] }) {
  return (
    <dl class="kv">
      <For each={props.rows.filter((r) => r.when !== false)}>
        {(r) => (
          <>
            <dt class="kv__k">{r.label}</dt>
            <dd class="kv__v">{r.value}</dd>
          </>
        )}
      </For>
    </dl>
  );
}

/** Dashed frame, one title, one sentence, one primary and at most one secondary. */
export function EmptyState(props: { title: string; body?: JSX.Element; actions?: JSX.Element; icon?: IconName; class?: string }) {
  return (
    <div class={`emptystate${props.class ? ` ${props.class}` : ''}`} role="status">
      <Show when={props.icon}>
        {(n) => (
          <span class="emptystate__icon" aria-hidden="true">
            <Icon name={n()} size={18} />
          </span>
        )}
      </Show>
      <p class="emptystate__title">{props.title}</p>
      <Show when={props.body}>
        <p class="emptystate__body">{props.body}</p>
      </Show>
      <Show when={props.actions}>
        <div class="emptystate__actions">{props.actions}</div>
      </Show>
    </div>
  );
}

/** Flat bars at the real row height while something loads. No shimmer. */
export function Skeleton(props: { rows?: number; label?: string }) {
  return (
    <div class="skeleton" role="status" aria-label={props.label ?? 'Loading'}>
      <For each={Array.from({ length: props.rows ?? 5 }, (_, i) => i)}>{() => <span class="skeleton__bar" />}</For>
    </div>
  );
}

/** The single 36px notice strip at the top of a pane. */
export function NoticeStrip(props: { tone?: Tone; children: JSX.Element; actions?: JSX.Element; role?: 'status' | 'alert' }) {
  return (
    <div class="notice" data-tone={props.tone ?? 'info'} role={props.role ?? 'status'}>
      <span class="statedot" data-tone={props.tone ?? 'info'} aria-hidden="true" />
      <span class="notice__text">{props.children}</span>
      <Show when={props.actions}>
        <span class="notice__actions">{props.actions}</span>
      </Show>
    </div>
  );
}

/** True when an Esc in this target belongs to a field, menu or dialog, not the pane. */
function escOwnedElsewhere(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el?.closest?.('input, textarea, select, [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], .popover');
}

/**
 * The right-hand details pane: a kind crumb, the title, a summary line, the
 * one primary action and a ⋯, then the body (key/values, tabs), an optional
 * notice strip and a footer line. Esc closes it (route-driven: the host
 * clears the id from the hash); a "‹ Back" shows at narrow widths.
 */
export function DetailsPane(props: {
  crumb?: JSX.Element;
  title: JSX.Element;
  summary?: JSX.Element;
  actions?: JSX.Element;
  tabs?: JSX.Element;
  notice?: JSX.Element;
  footer?: JSX.Element;
  onClose: () => void;
  label?: string;
  children: JSX.Element;
}) {
  onMount(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || ev.defaultPrevented) return;
      if (document.querySelector('.modal-root')) return;
      if (escOwnedElsewhere(ev.target)) {
        (ev.target as HTMLElement).blur?.();
        return;
      }
      ev.preventDefault();
      props.onClose();
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });
  return (
    <section class="pane details" aria-label={props.label ?? 'Details'}>
      <header class="details__head">
        <div class="details__crumbrow">
          <button type="button" class="details__back" onClick={() => props.onClose()}>
            <span aria-hidden="true">‹</span> Back
          </button>
          <span class="details__crumb">{props.crumb}</span>
          <button type="button" class="details__close" title="Close (Esc)" aria-label="Close details" onClick={() => props.onClose()}>
            <Icon name="x" size={14} />
          </button>
        </div>
        <div class="details__titlerow">
          <h2 class="details__title">{props.title}</h2>
          <Show when={props.actions}>
            <div class="details__actions">{props.actions}</div>
          </Show>
        </div>
        <Show when={props.summary}>
          <p class="details__summary">{props.summary}</p>
        </Show>
        <Show when={props.tabs}>
          <div class="details__tabs">{props.tabs}</div>
        </Show>
      </header>
      <Show when={props.notice}>
        <div class="pane__notice">{props.notice}</div>
      </Show>
      <div class="details__body">{props.children}</div>
      <Show when={props.footer}>
        <footer class="details__foot">{props.footer}</footer>
      </Show>
    </section>
  );
}

/** A click-to-open popover anchored under its trigger (role details, source pickers). */
export function Popover(props: { trigger: JSX.Element; label: string; class?: string; triggerClass?: string; title?: string; children: JSX.Element }) {
  const [open, setOpen] = createSignal(false);
  const [pos, setPos] = createSignal({ top: 0, right: 0 });
  let btn: HTMLButtonElement | undefined;
  let pop: HTMLDivElement | undefined;
  const onDoc = (ev: PointerEvent) => {
    const t = ev.target as Node;
    if (!pop?.contains(t) && !btn?.contains(t)) close(false);
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close(true);
    }
  };
  function close(refocus: boolean) {
    setOpen(false);
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    if (refocus) btn?.focus();
  }
  function show() {
    const r = btn?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    setOpen(true);
    queueMicrotask(() => pop && placeFixed(pop, r));
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
  }
  onCleanup(() => {
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
  });
  return (
    <>
      <button
        type="button"
        ref={btn}
        class={props.triggerClass ?? 'chipbtn'}
        aria-haspopup="dialog"
        aria-expanded={open()}
        title={props.title}
        onClick={() => (open() ? close(false) : show())}
      >
        {props.trigger}
      </button>
      <Show when={open()}>
        <div
          ref={pop}
          class={`popover${props.class ? ` ${props.class}` : ''}`}
          role="dialog"
          aria-label={props.label}
          style={{ top: `${pos().top}px`, right: `${pos().right}px` }}
        >
          {props.children}
        </div>
      </Show>
    </>
  );
}

/** A search field sized for a pane header (`/` focus is wired by the host when it wants it). */
export function SearchField(props: { value: string; onInput: (v: string) => void; placeholder: string; label?: string; id?: string }) {
  return (
    <label class="searchfield">
      <Icon name="search" size={13} />
      <input
        id={props.id}
        type="search"
        value={props.value}
        placeholder={props.placeholder}
        aria-label={props.label ?? props.placeholder}
        spellcheck={false}
        onInput={(ev) => props.onInput(ev.currentTarget.value)}
        onKeyDown={(ev) => {
          if (ev.key === 'Escape' && ev.currentTarget.value) {
            ev.preventDefault();
            ev.stopPropagation();
            props.onInput('');
          }
        }}
      />
    </label>
  );
}
