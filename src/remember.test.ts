// Tests for the remembered route (src/remember.ts): what is worth saving and
// when a saved route is restored at launch.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCollapsed, readProjectTab, readViewMode, restoreRoute, routeToRemember, toggleKey, writeProjectTab, writeViewMode } from './remember';

describe('routeToRemember', () => {
  it('remembers the real views and their deep paths', () => {
    expect(routeToRemember(['project'])).toBe('project');
    expect(routeToRemember(['browse', 'skills', 'file-pr'])).toBe('browse/skills/file-pr');
    expect(routeToRemember(['presets'])).toBe('presets');
  });

  it('skips the bare home route and unknown routes', () => {
    expect(routeToRemember([])).toBe(null);
    expect(routeToRemember(['nope'])).toBe(null);
  });
});

describe('restoreRoute', () => {
  it('restores the saved route when the URL names none', () => {
    expect(restoreRoute([], 'browse/skills')).toEqual(['browse', 'skills']);
  });

  it('an explicit route in the URL wins', () => {
    expect(restoreRoute(['project'], 'browse')).toBe(null);
  });

  it('ignores nothing saved, and saved routes that no longer resolve', () => {
    expect(restoreRoute([], null)).toBe(null);
    expect(restoreRoute([], 'gone/forever')).toBe(null);
    expect(restoreRoute([], '')).toBe(null);
  });

  it('round-trips encoded segments', () => {
    const saved = routeToRemember(['browse', 'a b'])!;
    expect(restoreRoute([], saved)).toEqual(['browse', 'a b']);
  });
});

import { parseImportedAt } from './remember';

describe('parseImportedAt', () => {
  it('reads a stored map and ignores junk', () => {
    expect(parseImportedAt(null)).toEqual({});
    expect(parseImportedAt('nope')).toEqual({});
    expect(parseImportedAt('[1]')).toEqual({});
    expect(parseImportedAt('{"p\\nskills/a":5,"p\\nb":"x"}')).toEqual({ 'p\nskills/a': 5 });
  });
});

describe('collapsed sections', () => {
  it('parses the stored map defensively', () => {
    expect(parseCollapsed(null)).toEqual({});
    expect(parseCollapsed('not json')).toEqual({});
    expect(parseCollapsed('[1,2]')).toEqual({});
    expect(parseCollapsed('{"repo-catalog":["skill",3,"other"],"x":"y"}')).toEqual({ 'repo-catalog': ['skill', 'other'] });
  });

  it('toggles a key without touching the original set', () => {
    const a = new Set(['skill']);
    const b = toggleKey(a, 'other');
    expect([...b]).toEqual(['skill', 'other']);
    expect([...toggleKey(b, 'skill')]).toEqual(['other']);
    expect([...a]).toEqual(['skill']);
  });

  it('remembers the new marketplaces destination', () => {
    expect(routeToRemember(['marketplaces'])).toBe('marketplaces');
  });
});

describe('view mode', () => {
  it('opens on folders when nothing is stored or storage is unavailable', () => {
    expect(readViewMode('project')).toBe('folders');
    expect(() => writeViewMode('project', 'list')).not.toThrow();
  });
});

describe('project tab', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubStorage = () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    return store;
  };

  it('opens a remembered Worktrees tab as Branches', () => {
    const store = stubStorage();
    store.set('stack-app.project-tab', JSON.stringify({ '/p': ['worktrees'] }));
    expect(readProjectTab('/p')).toBe('branches');
  });

  it('keeps Branches and Threads per project, Imports otherwise', () => {
    stubStorage();
    writeProjectTab('/p', 'threads');
    writeProjectTab('/q', 'branches');
    expect(readProjectTab('/p')).toBe('threads');
    expect(readProjectTab('/q')).toBe('branches');
    expect(readProjectTab('/r')).toBe('imports');
    expect(readProjectTab(null)).toBe('imports');
  });
});
