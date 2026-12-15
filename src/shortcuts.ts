// Keyboard combos (no DOM beyond the event shape): matching a keydown against
// a combo and rendering it as keycaps. `mod` is Cmd on macOS and Ctrl
// elsewhere. Configurable user shortcuts are persisted under `stack.shortcuts.v1`.
// Tested in shortcuts.test.ts.
import { createSignal } from 'solid-js';

export type Combo = {
  mod?: boolean;
  shift?: boolean;
  /** Option/Alt; matched on the physical key (`code`), since Option+letter types another character on a Mac. */
  alt?: boolean;
  key: string;
};

export type KeyLike = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'> & { code?: string };

/**
 * Combos that are no longer bound to anything: Alt+T (it used to focus the
 * notifications stack) and Cmd/Ctrl+Shift+L (it used to toggle the theme).
 * Both actions stay in the palette, without a key. Retiring a combo here is
 * the whole change: `matchCombo` never matches a retired combo and
 * `formatCombo` prints no keycaps for it, so no view can keep advertising a
 * key that does nothing.
 */
export const RETIRED_SHORTCUTS: readonly Combo[] = [
  { alt: true, key: 't' },
  { mod: true, shift: true, key: 'l' },
];

/** True when the combo has been retired (same flags and key). */
export function isRetiredShortcut(combo: Combo): boolean {
  return RETIRED_SHORTCUTS.some(
    (r) =>
      r.key.toLowerCase() === combo.key.toLowerCase() &&
      !!r.mod === !!combo.mod &&
      !!r.alt === !!combo.alt &&
      !!r.shift === !!combo.shift,
  );
}

/** Platform guess for keycap labels and which modifier `mod` means. */
export function detectMac(platform: string | undefined = typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent): boolean {
  return /mac|iphone|ipad/i.test(platform ?? '');
}

export function matchCombo(ev: KeyLike, combo: Combo, mac: boolean): boolean {
  if (isRetiredShortcut(combo)) return false;
  if (!!combo.alt !== ev.altKey) return false;
  if (combo.alt) {
    if (ev.metaKey || ev.ctrlKey || !!combo.shift !== ev.shiftKey || combo.mod) return false;
    const k = combo.key.toLowerCase();
    return ev.code ? ev.code.toLowerCase() === `key${k}` || ev.code.toLowerCase() === `digit${k}` : ev.key.toLowerCase() === k;
  }
  const mod = mac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
  if (!!combo.mod !== mod) return false;
  // A plain combo must not fire under the other platform's modifier either.
  if (!combo.mod && (ev.metaKey || ev.ctrlKey)) return false;
  // Shift is part of the key for symbols like `?`, so only letters/Enter compare it.
  const symbol = combo.key.length === 1 && !/[a-z0-9]/i.test(combo.key);
  if (!symbol && !!combo.shift !== ev.shiftKey) return false;
  return ev.key.toLowerCase() === combo.key.toLowerCase();
}

const GLYPH: Record<string, string> = { Enter: '↵', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓' };

/** Keycap labels for a combo: ['⌘', '⇧', 'K'] on macOS, ['Ctrl', 'Shift', 'K'] elsewhere. A retired combo has no keycaps. */
export function formatCombo(combo: Combo, mac: boolean): string[] {
  if (isRetiredShortcut(combo)) return [];
  const out: string[] = [];
  if (combo.mod) out.push(mac ? '⌘' : 'Ctrl');
  if (combo.alt) out.push(mac ? '⌥' : 'Alt');
  if (combo.shift) out.push(mac ? '⇧' : 'Shift');
  out.push(GLYPH[combo.key] ?? (combo.key.length === 1 ? combo.key.toUpperCase() : combo.key));
  return out;
}

/**
 * The combo's shortcut if it is still bound, else undefined: a command built
 * with `shortcut: boundShortcut({ alt: true, key: 't' })` ends up with no
 * `shortcut` at all, so a shortcut sheet lists the action without a key
 * instead of with an empty keycap.
 */
export function boundShortcut(combo: Combo | undefined | null): Combo | undefined {
  return combo && !isRetiredShortcut(combo) ? combo : undefined;
}

/** True when a key event comes from somewhere text is typed. */
export function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/** Primary (⌘\ / Ctrl+\) and Search-style (⌘S / Ctrl+S outside inputs) sidebar toggle combos. */
export const SIDEBAR_TOGGLE_COMBO: Combo = { mod: true, key: '\\' };
export const SIDEBAR_TOGGLE_ALT_COMBO: Combo = { mod: true, key: 's' };

/**
 * Matches the collapsible sidebar shortcuts:
 * - Cmd/Ctrl+\ works anywhere (outside modals).
 * - Cmd/Ctrl+S works when focus is not in a text input (just like Search).
 */
export function matchSidebarToggle(ev: KeyLike & { target?: EventTarget | null }, mac: boolean): boolean {
  if (matchCombo(ev, SIDEBAR_TOGGLE_COMBO, mac)) return true;
  if (matchCombo(ev, SIDEBAR_TOGGLE_ALT_COMBO, mac) && !isTyping(ev.target ?? null)) return true;
  return false;
}

/* -------------------------------------------------------------------------- */
/* Configurable user shortcuts (persisted in localStorage)                    */
/* -------------------------------------------------------------------------- */

export const SHORTCUTS_STORAGE_KEY = 'stack.shortcuts.v1';

export type ShortcutId = 'palette' | 'sidebar' | 'search' | 'refresh';

export type ShortcutMap = Record<ShortcutId, string>;

export const DEFAULT_SHORTCUTS: Readonly<ShortcutMap> = {
  palette: 'mod+k',
  sidebar: 'mod+\\',
  search: '/',
  refresh: 'r',
};

export const SHORTCUT_META: readonly { id: ShortcutId; label: string; description: string }[] = [
  { id: 'palette', label: 'Command palette', description: 'Open or close the command palette' },
  { id: 'sidebar', label: 'Toggle details pane', description: 'Close the open details pane, or reopen the last one' },
  { id: 'search', label: 'Focus catalog search', description: 'Jump straight to the catalog search field' },
  { id: 'refresh', label: 'Refresh view', description: 'Re-read the active view’s status and catalog' },
];

const SPECIAL_KEY_CANON: Record<string, string> = {
  enter: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  space: 'Space',
  ' ': 'Space',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  backspace: 'Backspace',
  delete: 'Delete',
};

const IGNORED_KEYS = new Set([
  'Control',
  'Meta',
  'Shift',
  'Alt',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Dead',
  'Unidentified',
  'Process',
  'Escape',
  'Tab',
]);

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function sanitizeShortcuts(raw: unknown): ShortcutMap {
  const out: ShortcutMap = { ...DEFAULT_SHORTCUTS };
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as Record<string, unknown>;
  for (const id of Object.keys(DEFAULT_SHORTCUTS) as ShortcutId[]) {
    const val = rec[id];
    if (typeof val === 'string' && val.trim() && parseBinding(val.trim())) {
      out[id] = val.trim();
    }
  }
  return out;
}

/** Parse a canonical binding string like `"mod+k"`, `"mod+shift+p"`, `"/"`, or `"r"` into a Combo. */
export function parseBinding(binding: string): Combo | null {
  const trimmed = binding.trim();
  if (!trimmed) return null;

  let parts: string[];
  if (trimmed === '+') {
    parts = ['+'];
  } else if (trimmed.endsWith('++')) {
    parts = [...trimmed.slice(0, -2).split('+').filter(Boolean), '+'];
  } else {
    parts = trimmed.split('+').filter((p, i, arr) => p.length > 0 || i === arr.length - 1);
  }
  if (!parts.length) return null;

  const rawKey = parts[parts.length - 1];
  if (!rawKey) return null;

  const combo: Combo = {
    key: SPECIAL_KEY_CANON[rawKey.toLowerCase()] ?? (rawKey.length === 1 ? rawKey.toLowerCase() : rawKey),
  };

  for (let i = 0; i < parts.length - 1; i++) {
    const m = parts[i].toLowerCase();
    if (m === 'mod' || m === 'ctrl' || m === 'cmd' || m === 'meta') combo.mod = true;
    else if (m === 'shift') combo.shift = true;
    else if (m === 'alt' || m === 'opt' || m === 'option') combo.alt = true;
    else return null;
  }
  return combo;
}

/** Format a binding string for display on the current platform (e.g. `"⌘K"` on macOS, `"Ctrl+K"` elsewhere). */
export function formatShortcut(binding: string, mac: boolean): string {
  const combo = parseBinding(binding);
  if (!combo) return binding;
  const parts = formatCombo(combo, mac);
  if (!parts.length) return binding;
  return mac ? parts.join('') : parts.join('+');
}

/** Convert a keydown event into a canonical binding string, or null if it is a modifier-only / cancel key. */
export function eventToBinding(e: KeyLike): string | null {
  if (!e.key || IGNORED_KEYS.has(e.key)) return null;

  let key = e.key;
  if (e.altKey && e.code) {
    const letter = /^Key([A-Z])$/.exec(e.code);
    const digit = /^Digit([0-9])$/.exec(e.code);
    if (letter) key = letter[1].toLowerCase();
    else if (digit) key = digit[1];
  }

  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toLowerCase();
  else key = SPECIAL_KEY_CANON[key.toLowerCase()] ?? key;

  const mods: string[] = [];
  const hasMod = Boolean(e.metaKey || e.ctrlKey);
  const hasAlt = Boolean(e.altKey);
  const isSymbol = key.length === 1 && !/[a-z0-9]/i.test(key);
  const hasShift = Boolean(e.shiftKey) && (!isSymbol || hasMod || hasAlt);

  if (hasMod) mods.push('mod');
  if (hasAlt) mods.push('alt');
  if (hasShift) mods.push('shift');

  return [...mods, key].join('+');
}

/** Match a keydown event against a canonical binding string. */
export function matchesBinding(e: KeyLike, binding: string, mac: boolean = detectMac()): boolean {
  const combo = parseBinding(binding);
  if (!combo) return false;
  const normalized: KeyLike = e.key === ' ' ? { ...e, key: 'Space' } : e;
  return matchCombo(normalized, combo, mac);
}

/** Load shortcuts from localStorage, falling back to DEFAULT_SHORTCUTS. */
export function loadShortcuts(): ShortcutMap {
  const storage = getStorage();
  if (!storage) return { ...DEFAULT_SHORTCUTS };
  try {
    const raw = storage.getItem(SHORTCUTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHORTCUTS };
    return sanitizeShortcuts(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

const [shortcutsSignal, setShortcutsSignal] = createSignal<ShortcutMap>(loadShortcuts());
const [recordingShortcut, setRecordingShortcut] = createSignal<ShortcutId | null>(null);

/** Live reactive shortcuts signal used by App.tsx, Palette.tsx, Sidebar.tsx, and Settings.tsx. */
export const shortcuts = shortcutsSignal;
export { recordingShortcut, setRecordingShortcut };

/** Persist updated shortcuts to localStorage and update the live signal. */
export function saveShortcuts(next: Partial<ShortcutMap>): ShortcutMap {
  const merged = sanitizeShortcuts({ ...shortcutsSignal(), ...next });
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore quota / sandbox errors
    }
  }
  setShortcutsSignal(merged);
  return merged;
}

/** Restore all shortcuts to their defaults and clear saved overrides. */
export function resetShortcuts(): ShortcutMap {
  const defaults: ShortcutMap = { ...DEFAULT_SHORTCUTS };
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(SHORTCUTS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  setShortcutsSignal(defaults);
  return defaults;
}
