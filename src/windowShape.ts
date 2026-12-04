// Window corners. The window is opaque: on Linux a transparent window makes
// WebKitGTK alpha-composite the whole surface on every frame, a known source
// of scroll and animation jank (NVIDIA, Wayland, fractional scaling). An opaque
// window has square corners, so the shell does not clip itself and nothing
// needs to watch the window.
//
// To bring the rounded corners back, set `"transparent": true` on the window in
// src-tauri/tauri.conf.json and ROUNDED below to true: the shell then clips
// itself to a rounded rectangle (app.css, #shell) and goes square while the
// window is maximized or fullscreen.
import { getCurrentWindow } from '@tauri-apps/api/window';

/** Must match `"transparent"` on the window in src-tauri/tauri.conf.json. */
export const ROUNDED = false;

/** Keep `html[data-square]` in step with the window state; returns a cleanup. */
export function trackWindowShape(): () => void {
  if (!ROUNDED) {
    document.documentElement.toggleAttribute('data-square', true);
    return () => {};
  }
  let w: ReturnType<typeof getCurrentWindow>;
  try {
    w = getCurrentWindow();
  } catch {
    return () => {};
  }
  let off: (() => void) | undefined;
  let gone = false;
  let seq = 0;
  let frame = 0;
  const sync = async () => {
    const mine = ++seq;
    try {
      const square = (await w.isMaximized()) || (await w.isFullscreen());
      // A newer resize overtook this one while its answers were in flight.
      if (mine !== seq) return;
      document.documentElement.toggleAttribute('data-square', square);
    } catch {
      /* not running under Tauri (mock bridge) */
    }
  };
  void sync();
  // A drag-resize fires a stream of events; ask the window once per frame, not once per event.
  void w
    .onResized(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        void sync();
      });
    })
    .then((un) => (gone ? un() : (off = un)))
    .catch(() => {});
  return () => {
    gone = true;
    cancelAnimationFrame(frame);
    off?.();
  };
}
