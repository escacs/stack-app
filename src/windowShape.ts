// Window corners. Rust decides per platform whether the main window is
// transparent (src-tauri/src/lib.rs, `rounded_window`) and, when it is, sets
// `window.__STACK_ROUNDED__` before this module loads:
//
// - macOS: transparent. The shell clips itself to a rounded rectangle
//   (app.css, #shell) and goes square while maximized or fullscreen, so no
//   transparent corner ever shows against a screen edge.
// - Windows: opaque. Windows 11 rounds the frameless window itself.
// - Linux: opaque by default. A transparent window makes WebKitGTK
//   alpha-composite the whole surface on every frame, a known source of scroll
//   and animation jank (NVIDIA, Wayland, fractional scaling). Launch with
//   STACK_ROUNDED_WINDOW=1 to get rounded corners anyway.
//
// An opaque window keeps `html[data-square]` set for good: the page paints its
// own background and nothing needs to watch the window.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** Current Tauri window label, or null outside Tauri (plain browser / mock). */
export function currentWindowLabel(): string | null {
  return (
    (globalThis as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } })
      .__TAURI_INTERNALS__?.metadata?.currentWindow?.label ?? null
  );
}

/** True when the window is transparent and the page draws rounded corners. */
export const ROUNDED = (globalThis as { __STACK_ROUNDED__?: unknown }).__STACK_ROUNDED__ === true;

/** Keep `html[data-square]` in step with the window state; returns a cleanup. */
export function trackWindowShape(): () => void {
  if (!ROUNDED) {
    document.documentElement.toggleAttribute('data-square', true);
    return () => {};
  }
  const label = currentWindowLabel();
  if (!label) return () => {};
  let off: (() => void) | undefined;
  let gone = false;
  let seq = 0;
  let frame = 0;
  const sync = async () => {
    const mine = ++seq;
    try {
      const square =
        (await invoke<boolean>('plugin:window|is_maximized', { label })) ||
        (await invoke<boolean>('plugin:window|is_fullscreen', { label }));
      // A newer resize overtook this one while its answers were in flight.
      if (mine !== seq) return;
      document.documentElement.toggleAttribute('data-square', square);
    } catch {
      /* not running under Tauri (mock bridge) */
    }
  };
  void sync();
  // A drag-resize fires a stream of events; ask the window once per frame, not once per event.
  void listen(
    'tauri://resize',
    () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        void sync();
      });
    },
    { target: { kind: 'Window', label } },
  )
    .then((un) => (gone ? un() : (off = un)))
    .catch(() => {});
  return () => {
    gone = true;
    cancelAnimationFrame(frame);
    off?.();
  };
}
