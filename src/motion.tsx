// Motion & overlay primitives used by the shell chrome (separated from layout.tsx
// so the entry bundle doesn't pull in full-screen list/grid/details primitives).
import { For, Show, createEffect, createSignal, on, onCleanup, untrack } from 'solid-js';
import { Portal } from 'solid-js/web';
import { placeAt } from './menuPlace';
import { Icon, type IconName } from './icons';

const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = (): boolean =>
  document.documentElement.dataset.reduceMotion === 'true' || Boolean(motionQuery?.matches);

/** Entrance keyframes (calm.css) that must play once per element, never again. */
const ENTRANCES = new Set([
  'calm-view-in',
  'calm-pane-in',
  'calm-sheet-in',
  'calm-drill-in',
  'calm-drill-out',
  'calm-card-in',
  'calm-pop-in',
  'calm-section-in',
]);

/**
 * Entrances play exactly once per mounted element. When one ends, the element
 * gets `data-entered` and calm.css drops its animation for good.
 */
export function installEnterOnce(root: Document = document): () => void {
  const done = (ev: AnimationEvent) => {
    const el = ev.target as HTMLElement | null;
    if (el && ENTRANCES.has(ev.animationName) && !el.hasAttribute('data-leaving')) el.setAttribute('data-entered', '');
  };
  root.addEventListener('animationend', done, true);
  return () => root.removeEventListener('animationend', done, true);
}

/** How long the sliding indicator glides (matches `--dur-morph` in calm.css). */
const SLIDE_MS = 420;

/**
 * A sliding active indicator drawn by the container's `::after` (`[data-slider]` in calm.css).
 */
export function slideIndicator(el: HTMLElement, activeSel: string): void {
  let base = 0;
  let lastW = -1;
  let lastX = -1;
  let ready = false;
  let shown = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let raf = 0;
  el.dataset.slider = '';
  const set = (k: string, v: string) => el.style.setProperty(k, v);
  const snap = (w: number, x: number, flush: boolean) => {
    if (flush) el.setAttribute('data-slider-snap', '');
    base = w;
    set('--ind-w', `${w}px`);
    set('--ind-x', `${x}px`);
    set('--ind-s', '1');
    if (flush) {
      void el.offsetWidth;
      el.removeAttribute('data-slider-snap');
    }
  };
  const place = () => {
    raf = 0;
    const a = el.querySelector<HTMLElement>(activeSel);
    if (!a || !a.offsetWidth) {
      if (shown) {
        set('--ind-o', '0');
        shown = false;
      }
      lastW = lastX = -1;
      return;
    }
    const w = a.offsetWidth;
    const x = a.offsetLeft;
    if (w === lastW && x === lastX) return;
    lastW = w;
    lastX = x;
    const wasShown = shown;
    if (!shown) {
      set('--ind-o', '1');
      shown = true;
    }
    if (timer) clearTimeout(timer);
    if (!base || !wasShown || reducedMotion() || !ready) {
      snap(w, x, ready);
      if (!ready) {
        ready = true;
        requestAnimationFrame(() => el.setAttribute('data-slider-ready', ''));
      }
      return;
    }
    set('--ind-x', `${x}px`);
    set('--ind-s', String(w / base));
    timer = setTimeout(() => snap(w, x, true), SLIDE_MS + 40);
  };
  const queue = () => {
    if (!raf) raf = requestAnimationFrame(place);
  };
  const mo = new MutationObserver(queue);
  mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-active', 'aria-current', 'aria-checked', 'data-checked'] });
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

/**
 * Keeps a popup mounted for `ms` after it closes, with `leaving()` true, so it
 * fades out instead of vanishing. Reopening while it fades reuses the element.
 */
export function usePresence(open: () => boolean, ms = 120): { mounted: () => boolean; leaving: () => boolean } {
  const [mounted, setMounted] = createSignal(untrack(open));
  const [leaving, setLeaving] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  createEffect(
    on(
      open,
      (o) => {
        if (timer) clearTimeout(timer);
        timer = undefined;
        if (o) {
          setLeaving(false);
          setMounted(true);
          return;
        }
        if (!untrack(mounted)) return;
        if (reducedMotion()) {
          setMounted(false);
          return;
        }
        setLeaving(true);
        timer = setTimeout(() => {
          timer = undefined;
          setLeaving(false);
          setMounted(false);
        }, ms);
      },
      { defer: true },
    ),
  );
  onCleanup(() => timer && clearTimeout(timer));
  return { mounted, leaving };
}

export type MenuItem =
  | { key: string; label: string; icon?: IconName; danger?: boolean; disabled?: boolean; title?: string; onPick: () => void; separator?: undefined }
  | { key: string; separator: true };

type ContextState = { x: number; y: number; items: MenuItem[]; label: string };
const [ctxMenu, setCtxMenu] = createSignal<ContextState | null>(null);

/**
 * Open the app's right-click menu at the pointer (or under the focused element
 * when the keyboard's menu key fired it).
 */
export function openContextMenu(ev: MouseEvent, items: MenuItem[], label = 'Actions'): void {
  const list = items.filter((it, i, all) => {
    if (!it.separator) return true;
    return i > 0 && i < all.length - 1 && !all[i - 1].separator;
  });
  if (!list.some((it) => !it.separator)) return;
  ev.preventDefault();
  ev.stopPropagation();
  let { clientX: x, clientY: y } = ev;
  if (!x && !y) {
    const r = (ev.currentTarget as HTMLElement | null)?.getBoundingClientRect?.();
    if (r) {
      x = r.left + 16;
      y = r.bottom;
    }
  }
  setCtxMenu({ x, y, items: list, label });
}

/** Mounted once by the shell: the menu `openContextMenu` shows, dismissed by Esc, outside click, scroll or resize. */
export function ContextMenuHost() {
  const pres = usePresence(() => ctxMenu() != null);
  const [shown, setShown] = createSignal<ContextState | null>(null);
  let menu: HTMLDivElement | undefined;
  let back: HTMLElement | null = null;
  const items = (): HTMLElement[] => [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
  const close = (refocus = false) => {
    setCtxMenu(null);
    if (refocus) back?.focus?.();
  };
  const onDoc = (ev: PointerEvent) => {
    if (!menu?.contains(ev.target as Node)) close();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' || ev.key === 'Tab') {
      ev.preventDefault();
      ev.stopPropagation();
      close(true);
    }
  };
  const onAway = () => close();
  createEffect(
    on(ctxMenu, (c) => {
      if (!c) return;
      setShown(c);
      back = document.activeElement as HTMLElement | null;
      queueMicrotask(() => {
        if (!menu) return;
        placeAt(menu, c.x, c.y);
        items()[0]?.focus({ preventScroll: true });
      });
      document.addEventListener('pointerdown', onDoc, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', onAway);
      window.addEventListener('blur', onAway);
      document.addEventListener('wheel', onAway, { capture: true, passive: true });
      onCleanup(() => {
        document.removeEventListener('pointerdown', onDoc, true);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onAway);
        window.removeEventListener('blur', onAway);
        document.removeEventListener('wheel', onAway, { capture: true });
      });
    }),
  );
  const onMenuKey = (ev: KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (ev.key === 'ArrowDown') list[(i + 1) % list.length]?.focus();
    else if (ev.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus();
    else if (ev.key === 'Home') list[0]?.focus();
    else if (ev.key === 'End') list[list.length - 1]?.focus();
    else return;
    ev.preventDefault();
  };
  return (
    <Show when={pres.mounted() && shown()}>
      {(c) => (
        <Portal>
          <div
            ref={menu}
            class="pillmenu ctxmenu"
            role="menu"
            aria-label={c().label}
            data-leaving={pres.leaving() ? '' : undefined}
            style={{ left: `${c().x}px`, top: `${c().y}px` }}
            onKeyDown={onMenuKey}
            onContextMenu={(ev) => ev.preventDefault()}
          >
            <For each={c().items}>
              {(it) =>
                it.separator ? (
                  <div class="pillmenu__sep" role="separator" />
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    class="pillmenu__item"
                    data-danger={it.danger ? '' : undefined}
                    disabled={it.disabled}
                    title={it.title}
                    onClick={() => {
                      close(true);
                      it.onPick();
                    }}
                  >
                    <Show when={it.icon}>{(n) => <Icon name={n()} size={14} />}</Show>
                    <span class="pillmenu__label">{it.label}</span>
                  </button>
                )
              }
            </For>
          </div>
        </Portal>
      )}
    </Show>
  );
}
