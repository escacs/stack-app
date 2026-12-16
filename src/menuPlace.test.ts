// Popup placement (src/menuPlace.ts): menus land 4px under their trigger and
// never leave the window, whichever edge they align to.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { placeAt, placeFixed } from './menuPlace';

const menu = (w: number, h: number) => ({ offsetWidth: w, offsetHeight: h, style: {} as Record<string, string> }) as unknown as HTMLElement;
const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h }) as DOMRect;

describe('menu placement', () => {
  beforeEach(() => vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 700 }));
  afterEach(() => vi.unstubAllGlobals());

  it('drops a menu 4px under its trigger, right-aligned by default', () => {
    const m = menu(200, 120);
    placeFixed(m, rect(900, 40, 28, 28), 4);
    expect(m.style.top).toBe('72px');
    expect(m.style.left).toBe('728px');
  });

  it('aligns to the left edge with start and clamps inside the window', () => {
    const m = menu(300, 120);
    placeFixed(m, rect(850, 40, 60, 24), 4, 'start');
    expect(m.style.left).toBe(`${1000 - 300 - 8}px`);
  });

  it('opens a context menu at the pointer and flips it back inside near the edges', () => {
    const m = menu(200, 150);
    placeAt(m, 100, 100);
    expect([m.style.left, m.style.top]).toEqual(['100px', '100px']);
    placeAt(m, 950, 650);
    expect([m.style.left, m.style.top]).toEqual(['750px', '500px']);
  });
});
