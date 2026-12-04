// Scrolling helpers for the shell's sheet (`main#app`), the page scroller here
// rather than the window. Scrolling is native: the webview scrolls on its
// compositor, so a wheel or trackpad moves the page on the next frame and no
// script runs while idle. (Lenis used to glide every wheel over ~0.5 s and ran
// a requestAnimationFrame loop for the whole session.)

const sheet = (): HTMLElement | null => document.getElementById('app');

const reduceMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Route changes and narrow-screen jumps go to the top at once, without gliding. */
export function scrollToTop(): void {
  sheet()?.scrollTo({ top: 0, behavior: 'instant' });
}

/** Page-by keys (Space) move one page, with the platform's short smooth scroll unless motion is reduced. */
export function scrollByPage(dy: number): void {
  sheet()?.scrollBy({ top: dy, behavior: reduceMotion() ? 'instant' : 'smooth' });
}
