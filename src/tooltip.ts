// One custom tooltip for the whole app, in place of the webview's native `title` bubble (slow, unstyled, never
// themed, and absent for keyboard focus). A `title` set at runtime (Solid calling setAttribute/removeAttribute) is
// moved to `data-tip` the moment it is set, so the native bubble can never appear for it (not even while the
// pointer rests on an element after a click) and a cleared title clears its tip. A `title` written in markup
// (templates, innerHTML) is moved the moment the pointer or focus reaches its element, which is before the
// native bubble's hover delay can run out; until then the plain attribute keeps naming the element for assistive
// tech. Nothing watches the DOM. An icon-only control keeps its accessible name through aria-label. The bubble
// shows after a short delay on hover and on keyboard focus; a click, scrolling and a key press hide it (Esc is
// never swallowed).
const SHOW_MS = 800;
const WARM_MS = 300;
const GAP = 8;
const EDGE = 8;
/** Targets bigger than this (a whole row, a wide bar) get the bubble beside the pointer, not centred on them. */
const BIG_W = 220;
const BIG_H = 44;
const SCROLL_COOLDOWN_MS = 120;

let tip: HTMLDivElement | null = null;
let target: HTMLElement | null = null;
let timer = 0;
let shown = false;
let lastHidden = 0;
let scrollingUntil = 0;
let pointer = { x: 0, y: 0 };

const proto = Element.prototype;
const nativeSet = proto.setAttribute;
const nativeRemove = proto.removeAttribute;

const ensure = (): HTMLDivElement => {
  if (tip) return tip;
  tip = document.createElement('div');
  tip.className = 'tip';
  tip.id = 'app-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);
  return tip;
};

/**
 * The element whose tip `el` should show: the nearest one with a tip or a markup title. A markup title found here
 * is adopted on the spot (moved to data-tip), so its native bubble never gets the chance to appear.
 */
const titled = (el: EventTarget | null): HTMLElement | null => {
  if (!(el instanceof Element)) return null;
  const hit = el.closest<HTMLElement>('[data-tip]:not([data-tip=""]), [title]:not([title=""])');
  if (!hit) return null;
  if (hit.hasAttribute('title')) setTip(hit, hit.getAttribute('title') ?? '');
  return hit.dataset.tip ? hit : null;
};

/** Give `el` a tip (replacing any title). aria-label is filled in only for controls with no other name, and kept in step. */
function setTip(el: Element, text: string) {
  const h = el as HTMLElement;
  nativeRemove.call(el, 'title');
  if (!text.trim()) return clearTip(el);
  h.dataset.tip = text;
  if (
    h.dataset.tipAria === '1' ||
    (!el.hasAttribute('aria-label') &&
      !el.hasAttribute('aria-labelledby') &&
      (el.tagName === 'BUTTON' || el.tagName === 'A') &&
      el.childElementCount <= 1 &&
      !(el.textContent ?? '').trim())
  ) {
    nativeSet.call(el, 'aria-label', text);
    h.dataset.tipAria = '1';
  }
}

function clearTip(el: Element) {
  const h = el as HTMLElement;
  if (!h.dataset) return;
  delete h.dataset.tip;
  if (h.dataset.tipAria === '1') {
    nativeRemove.call(el, 'aria-label');
    delete h.dataset.tipAria;
  }
  if (el === target) hideTip();
}

function place(el: HTMLElement, box: HTMLElement) {
  const r = el.getBoundingClientRect();
  const w = box.offsetWidth;
  const h = box.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const big = r.width > BIG_W || r.height > BIG_H;
  let left: number;
  let top: number;
  if (big) {
    // Beside the pointer, below-right, so it neither covers the neighbours nor floats far away.
    left = pointer.x + 12;
    top = pointer.y + 18;
    if (left + w > vw - EDGE) left = pointer.x - w - 12;
    if (top + h > vh - EDGE) top = pointer.y - h - 12;
    box.dataset.side = 'pointer';
  } else {
    left = r.left + r.width / 2 - w / 2;
    const above = r.top - h - GAP >= EDGE;
    top = above ? r.top - h - GAP : r.bottom + GAP;
    box.dataset.side = above ? 'top' : 'bottom';
  }
  box.style.left = `${Math.round(Math.min(Math.max(EDGE, left), vw - w - EDGE))}px`;
  box.style.top = `${Math.round(Math.min(Math.max(EDGE, top), vh - h - EDGE))}px`;
}

/** Point the target's aria-describedby at the bubble, keeping whatever ids it already had. */
function describe(el: HTMLElement, on: boolean) {
  const id = 'app-tooltip';
  const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((x) => x && x !== id);
  if (on) ids.push(id);
  if (ids.length) nativeSet.call(el, 'aria-describedby', ids.join(' '));
  else nativeRemove.call(el, 'aria-describedby');
}

export function hideTip() {
  if (!target && !timer && !shown && (!tip || tip.hidden)) return;
  if (timer) {
    clearTimeout(timer);
    timer = 0;
  }
  if (tip && !tip.hidden) {
    tip.hidden = true;
    lastHidden = Date.now();
  }
  if (target && shown) describe(target, false);
  shown = false;
  target = null;
}

function show(el: HTMLElement) {
  timer = 0;
  const text = el.dataset.tip;
  if (!text || target !== el || !el.isConnected) return;
  const box = ensure();
  describe(el, true);
  shown = true;
  box.textContent = text;
  box.hidden = false;
  place(el, box);
}

function arm(el: HTMLElement, instant = false) {
  if (el === target) return;
  hideTip();
  target = el;
  const warm = Date.now() - lastHidden < WARM_MS;
  timer = window.setTimeout(() => show(el), instant ? 0 : warm ? 150 : SHOW_MS);
}

/** Install the delegated listeners once; returns a cleanup. */
export function initTooltips(): () => void {
  // Titles are redirected at the source: Solid's setAttribute('title', …) / removeAttribute('title') never reach the DOM.
  proto.setAttribute = function (this: Element, name: string, value: string) {
    if (name === 'title' || (name.length === 5 && name.toLowerCase() === 'title')) return setTip(this, String(value));
    return nativeSet.call(this, name, value);
  };
  proto.removeAttribute = function (this: Element, name: string) {
    if (name === 'title' || (name.length === 5 && name.toLowerCase() === 'title')) clearTip(this);
    return nativeRemove.call(this, name);
  };
  // Markup titles are adopted lazily by `titled`, when the pointer or focus reaches them: no document-wide
  // MutationObserver re-scanning every inserted subtree.

  const over = (ev: PointerEvent) => {
    if (performance.now() < scrollingUntil) return;
    pointer = { x: ev.clientX, y: ev.clientY };
    if (target && !target.isConnected) hideTip();
    if (ev.pointerType === 'touch') return;
    const el = titled(ev.target);
    if (!el) {
      if (target) hideTip();
      return;
    }
    arm(el);
  };
  const out = (ev: PointerEvent) => {
    const to = ev.relatedTarget;
    if (target && to instanceof Node && target.contains(to)) return;
    if (target) hideTip();
  };
  const focus = (ev: FocusEvent) => {
    // Only keyboard focus: a mouse click already shows the pointer's bubble.
    const el = titled(ev.target);
    if (el && (ev.target as HTMLElement).matches?.(':focus-visible')) arm(el);
  };
  const hide = () => hideTip();
  const onScroll = () => {
    scrollingUntil = performance.now() + SCROLL_COOLDOWN_MS;
    if (target || timer || shown) hideTip();
  };
  document.addEventListener('pointerover', over, true);
  document.addEventListener('pointerout', out, true);
  document.addEventListener('focusin', focus, true);
  document.addEventListener('focusout', hide, true);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('blur', hide);
  return () => {
    proto.setAttribute = nativeSet;
    proto.removeAttribute = nativeRemove;
    document.removeEventListener('pointerover', over, true);
    document.removeEventListener('pointerout', out, true);
    document.removeEventListener('focusin', focus, true);
    document.removeEventListener('focusout', hide, true);
    document.removeEventListener('pointerdown', hide, true);
    document.removeEventListener('keydown', hide, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('blur', hide);
    scrollingUntil = 0;
    hideTip();
    tip?.remove();
    tip = null;
  };
}
