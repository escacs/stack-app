// Standard native scrolling helpers: no JS wheel interception and no idle RAF
// loop. Targets the active pane scroller (or `main#app` on Home/onboarding).

const activeScroller = (target?: HTMLElement | null): HTMLElement | null => {
  if (target) return target;
  const app = document.getElementById('app');
  if (!app) return null;
  if (app.scrollHeight > app.clientHeight + 1) return app;
  return app.querySelector<HTMLElement>('.browse__scroll, .pane__body:not([data-flush])') ?? app;
};

const reduceMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Route changes and narrow-screen jumps go to the top at once, without gliding. */
export function scrollToTop(target?: HTMLElement | null): void {
  activeScroller(target)?.scrollTo({ top: 0, behavior: 'instant' });
}

/** Page-by keys (Space) move one page, with the platform's short smooth scroll unless motion is reduced. */
export function scrollByPage(dy: number, target?: HTMLElement | null): void {
  activeScroller(target)?.scrollBy({ top: dy, behavior: reduceMotion() ? 'instant' : 'smooth' });
}
