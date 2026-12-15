// Calm layout primitives shared by every working screen (see
// docs/adr/0001-calm-shell.md). A screen is one or two panes on the window
// ground: a list `Pane` and, on demand, a `DetailsPane` beside it. A pane owns
// one 48px header row, an optional single notice strip, and its own scroll.
// Lists are `SectionHeader` groups of fixed-slot `ListRow`s. Nothing here
// knows about stack data.
import { For, Show, createEffect, createSignal, on, onCleanup, onMount, untrack, type JSX } from 'solid-js';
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
 * The one toolbar row of a pane: title and tabs anchored on the left, then a
 * quiet right-aligned status (`meta`) beside the controls. Tabs never move
 * when the meta text changes or disappears. `replace` swaps the controls for
 * a selection bar at the same height.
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
      <Show when={props.tabs}>
        <div class="pane-head__tabs">{props.tabs}</div>
      </Show>
      <div class="pane-head__end">
        <Show when={props.meta}>
          <span class="pane-head__meta">{props.meta}</span>
        </Show>
        <div class="pane-head__controls">
          <Show when={props.replace} fallback={props.controls}>
            {props.replace}
          </Show>
        </div>
      </div>
    </header>
  );
}

const reducedMotion = (): boolean =>
  document.documentElement.dataset.reduceMotion === 'true' ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** How long the sliding indicator glides (matches `--dur-morph` in calm.css). */
const SLIDE_MS = 420;

/**
 * A sliding active indicator drawn by the container's `::after` (see
 * `[data-slider]` in calm.css). The pseudo element keeps the width it had at
 * rest and glides with `translateX` + `scaleX` only (compositor work, no
 * layout); once it lands, it swaps to its real width at scale 1 in one frame,
 * so a pill's corners are never left stretched. Positions follow the active
 * child (`activeSel`) through tab switches, count changes and resizes.
 */
export function slideIndicator(el: HTMLElement, activeSel: string): void {
  let base = 0;
  let lastW = -1;
  let lastX = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let raf = 0;
  el.dataset.slider = '';
  const set = (k: string, v: string) => el.style.setProperty(k, v);
  const snap = (w: number, x: number) => {
    el.setAttribute('data-slider-snap', '');
    base = w;
    set('--ind-w', `${w}px`);
    set('--ind-x', `${x}px`);
    set('--ind-s', '1');
    void el.offsetWidth;
    el.removeAttribute('data-slider-snap');
  };
  const place = () => {
    raf = 0;
    const a = el.querySelector<HTMLElement>(activeSel);
    if (!a || !a.offsetWidth) {
      set('--ind-o', '0');
      lastW = lastX = -1;
      return;
    }
    const w = a.offsetWidth;
    const x = a.offsetLeft;
    // Unrelated mutations (a count, a badge) re-run this: a target that has not moved keeps its glide.
    if (w === lastW && x === lastX) return;
    lastW = w;
    lastX = x;
    const shown = el.style.getPropertyValue('--ind-o') === '1';
    set('--ind-o', '1');
    if (timer) clearTimeout(timer);
    // First paint, a hidden indicator or reduced motion: land without gliding.
    if (!base || !shown || reducedMotion() || !el.hasAttribute('data-slider-ready')) {
      snap(w, x);
      if (!el.hasAttribute('data-slider-ready')) requestAnimationFrame(() => el.setAttribute('data-slider-ready', ''));
      return;
    }
    set('--ind-x', `${x}px`);
    set('--ind-s', String(w / base));
    timer = setTimeout(() => snap(w, x), SLIDE_MS + 40);
  };
  const queue = () => {
    if (!raf) raf = requestAnimationFrame(place);
  };
  const mo = new MutationObserver(queue);
  mo.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-active', 'aria-current', 'aria-checked', 'data-checked'] });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(queue) : null;
  ro?.observe(el);
  queue();
  onCleanup(() => {
    mo.disconnect();
    ro?.disconnect();
    if (timer) clearTimeout(timer);
    if (raf) cancelAnimationFrame(raf);
  });
}

export type TabItem<T extends string> = { key: T; label: string; count?: number | string | null; href?: string; title?: string };

/** Underline tabs on the pane header's line: one 2px ink indicator glides to the active tab. Links when `href` is set. */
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
    <nav class="tabs" aria-label={props.label} onKeyDown={move} ref={(el) => slideIndicator(el, '.tabs__tab[data-active]')}>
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
 * The right-hand details pane: one compact header (kind eyebrow over the
 * title, the one primary action, a ⋯ and close), a summary line, optional
 * tabs, then the body, an optional notice strip and a footer line. Esc closes
 * it (route-driven: the host clears the id from the hash). `leaving` is set
 * by `Presence` while the pane slides out after it was closed.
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
  leaving?: boolean;
  children: JSX.Element;
}) {
  onMount(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || ev.defaultPrevented || props.leaving) return;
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
    <section class="pane details" aria-label={props.label ?? 'Details'} data-leaving={props.leaving ? '' : undefined} inert={props.leaving || undefined}>
      <header class="details__head">
        <div class="details__titlerow">
          <button type="button" class="details__back" title="Back to the list (Esc)" aria-label="Back to the list" onClick={() => props.onClose()}>
            <Icon name="chevronLeft" size={16} />
          </button>
          <div class="details__heading">
            <Show when={props.crumb}>
              <span class="details__crumb">{props.crumb}</span>
            </Show>
            <h2 class="details__title">{props.title}</h2>
          </div>
          <Show when={props.actions}>
            <div class="details__actions">{props.actions}</div>
          </Show>
          <button type="button" class="details__close" title="Close (Esc)" aria-label="Close details" onClick={() => props.onClose()}>
            <Icon name="x" size={14} />
          </button>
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

/**
 * Renders `children` for the last truthy `when`, keyed (a new value mounts
 * fresh, so a details pane morphs in when it switches entries), and keeps it
 * mounted for `ms` after `when` turns falsy with `leaving()` true, so the
 * pane can slide out instead of vanishing. Reduced motion unmounts at once.
 */
export function Presence<T>(props: { when: T | null | undefined | false | ''; ms?: number; children: (v: T, leaving: () => boolean) => JSX.Element }) {
  const [shown, setShown] = createSignal<T | null>((untrack(() => props.when) || null) as T | null);
  const [leaving, setLeaving] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  createEffect(
    on(
      () => props.when,
      (v) => {
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
        if (v) {
          setLeaving(false);
          setShown(() => v as T);
          return;
        }
        if (untrack(shown) == null) return;
        if (reducedMotion()) {
          setShown(null);
          return;
        }
        setLeaving(true);
        timer = setTimeout(() => {
          timer = undefined;
          setLeaving(false);
          setShown(null);
        }, props.ms ?? 200);
      },
      { defer: true },
    ),
  );
  onCleanup(() => timer && clearTimeout(timer));
  return (
    <Show when={shown()} keyed>
      {(v) => props.children(v as T, leaving)}
    </Show>
  );
}

export type MetaItem = { label: string; value: JSX.Element; copy?: string; mono?: boolean; title?: string; when?: boolean };

/** One wrapping row of quiet facts (Path, Source, State …) for a details pane, in place of a tall key/value table. */
export function MetaStrip(props: { items: MetaItem[] }) {
  return (
    <dl class="metastrip">
      <For each={props.items.filter((it) => it.when !== false)}>
        {(it) => {
          const [copied, setCopied] = createSignal(false);
          let t: ReturnType<typeof setTimeout> | undefined;
          onCleanup(() => t && clearTimeout(t));
          const copy = () => {
            const text = it.copy;
            if (!text) return;
            void navigator.clipboard?.writeText(text).then(
              () => {
                setCopied(true);
                if (t) clearTimeout(t);
                t = setTimeout(() => setCopied(false), 1400);
              },
              () => undefined,
            );
          };
          return (
            <div class="metastrip__item" title={it.title}>
              <dt class="metastrip__k">{it.label}</dt>
              <dd class="metastrip__v" classList={{ mono: !!it.mono }}>
                {it.value}
              </dd>
              <Show when={it.copy}>
                <button type="button" class="metastrip__copy" aria-label={`Copy ${it.label.toLowerCase()}`} title={copied() ? 'Copied' : `Copy ${it.label.toLowerCase()}`} onClick={copy}>
                  <Icon name={copied() ? 'tick' : 'copy'} size={12} />
                </button>
              </Show>
            </div>
          );
        }}
      </For>
    </dl>
  );
}

export type FolderItem = {
  key: string;
  label: string;
  /** The quiet line under the label ("12 entries · 3 imported"). */
  meta?: JSX.Element;
  icon?: IconName;
  /** Attention cards lead with a state dot in this tone instead of an icon. */
  tone?: Tone;
  href?: string;
  onOpen?: () => void;
  /** One group action, outside the card's hit area (Update all N, Restore N). */
  action?: JSX.Element;
  title?: string;
  dim?: boolean;
};

/** A calm grid of folder cards: borderless panel fills, one icon tile, a label and one quiet line. */
export function FolderGrid(props: { label: string; items: FolderItem[]; variant?: 'attention' }) {
  return (
    <div class="fgrid" role="list" aria-label={props.label} data-variant={props.variant}>
      <For each={props.items}>
        {(it) => {
          const body = (
            <>
              <span class="fcard__icon" aria-hidden="true">
                <Show when={it.tone} fallback={<Icon name={it.icon ?? 'folder'} size={16} />}>
                  <span class="statedot" data-tone={it.tone} />
                </Show>
              </span>
              <span class="fcard__text">
                <span class="fcard__label">{it.label}</span>
                <Show when={it.meta}>
                  <span class="fcard__meta">{it.meta}</span>
                </Show>
              </span>
              <span class="fcard__chev" aria-hidden="true">
                <Icon name="chevronRight" size={14} />
              </span>
            </>
          );
          return (
            <div class="fcard" role="listitem" data-tone={it.tone} data-dim={it.dim ? '' : undefined} data-has-action={it.action ? '' : undefined}>
              <Show
                when={it.href}
                fallback={
                  <button type="button" class="fcard__hit" title={it.title} onClick={() => it.onOpen?.()}>
                    {body}
                  </button>
                }
              >
                <a class="fcard__hit" href={it.href} title={it.title} onClick={() => it.onOpen?.()}>
                  {body}
                </a>
              </Show>
              <Show when={it.action}>
                <span class="fcard__action">{it.action}</span>
              </Show>
            </div>
          );
        }}
      </For>
    </div>
  );
}

export type Crumb = { label: string; href?: string; onClick?: () => void; count?: number | null };

/** A folder path (`Imports / Workers`) with a back button once it is deeper than the root. */
export function Crumbs(props: { label: string; items: Crumb[]; back?: Crumb }) {
  return (
    <nav class="crumbs" aria-label={props.label}>
      <Show when={props.back}>
        {(b) => (
          <Show
            when={b().href}
            fallback={
              <button type="button" class="crumbs__back" aria-label={b().label} title={b().label} onClick={() => b().onClick?.()}>
                <Icon name="chevronLeft" size={16} />
              </button>
            }
          >
            <a class="crumbs__back" href={b().href} aria-label={b().label} title={b().label} onClick={() => b().onClick?.()}>
              <Icon name="chevronLeft" size={16} />
            </a>
          </Show>
        )}
      </Show>
      <ol class="crumbs__list">
        <For each={props.items}>
          {(c, i) => {
            const last = () => i() === props.items.length - 1;
            return (
              <>
                <Show when={i() > 0}>
                  <li class="crumbs__sep" aria-hidden="true">/</li>
                </Show>
                <li class="crumbs__item">
                  <Show
                    when={!last() && (c.href || c.onClick)}
                    fallback={
                      <span class="crumbs__here" aria-current={last() ? 'page' : undefined}>
                        {c.label}
                      </span>
                    }
                  >
                    <Show
                      when={c.href}
                      fallback={
                        <button type="button" class="crumbs__link" onClick={() => c.onClick?.()}>
                          {c.label}
                        </button>
                      }
                    >
                      <a class="crumbs__link" href={c.href} onClick={() => c.onClick?.()}>
                        {c.label}
                      </a>
                    </Show>
                  </Show>
                  <Show when={last() && c.count != null}>
                    <span class="crumbs__count">{c.count}</span>
                  </Show>
                </li>
              </>
            );
          }}
        </For>
      </ol>
    </nav>
  );
}

/** A quiet icon toggle between two or three views (Folders / List); one pill glides to the chosen one. */
export function ViewToggle<T extends string>(props: { label: string; value: T; options: { value: T; label: string; icon: IconName }[]; onChange: (v: T) => void }) {
  const move = (ev: KeyboardEvent, i: number) => {
    const n = props.options.length;
    const step = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    ev.preventDefault();
    const next = (i + step + n) % n;
    props.onChange(props.options[next].value);
    queueMicrotask(() => ((ev.currentTarget as HTMLElement).parentElement?.children[next] as HTMLElement | undefined)?.focus());
  };
  return (
    <div class="vtoggle" role="radiogroup" aria-label={props.label} ref={(el) => slideIndicator(el, '[aria-checked="true"]')}>
      <For each={props.options}>
        {(o, i) => (
          <button
            type="button"
            role="radio"
            class="vtoggle__opt"
            aria-checked={props.value === o.value}
            aria-label={o.label}
            title={o.label}
            tabindex={props.value === o.value ? 0 : -1}
            onClick={() => props.onChange(o.value)}
            onKeyDown={(ev) => move(ev, i())}
          >
            <Icon name={o.icon} size={14} />
          </button>
        )}
      </For>
    </div>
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
