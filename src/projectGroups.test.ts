// Tests for the Project imports grouping (src/projectGroups.ts).
import { describe, expect, it } from 'vitest';
import { groupImports, importGroupOf, importStateText, missingFileCount } from './projectGroups';
import type { StatusRow } from './parse';

const row = (id: string, over: Partial<StatusRow> = {}): StatusRow => ({
  id,
  commit: 'abc1234def',
  path: `.claude/${id}`,
  local: [],
  upstreamCount: 0,
  gone: false,
  ...over,
});

describe('importGroupOf', () => {
  it('puts each row in its most urgent group', () => {
    expect(importGroupOf(row('skills/a'))).toBe('uptodate');
    expect(importGroupOf(row('skills/a', { upstreamCount: 2, upstream: ['a', 'b'] }))).toBe('updates');
    expect(importGroupOf(row('skills/a', { local: ['x'], missing: ['x'] }))).toBe('missing');
    expect(importGroupOf(row('skills/a', { local: ['x'] }))).toBe('edited');
    expect(importGroupOf(row('skills/a', { gone: true, local: ['x'] }))).toBe('gone');
    // Missing + upstream lands once, under Updates waiting.
    expect(importGroupOf(row('skills/a', { upstreamCount: 1, local: ['x'], missing: ['x'] }))).toBe('updates');
  });
});

describe('importStateText', () => {
  it('names every fact, most urgent first', () => {
    expect(importStateText(row('skills/a'))).toBe('Up to date');
    expect(importStateText(row('skills/a', { upstreamCount: 1, local: ['x', 'y'], missing: ['x'] }))).toBe('1 missing · 1 file upstream · edited here');
    expect(importStateText(row('skills/a', { upstreamCount: 2 }))).toBe('2 files upstream');
    expect(importStateText(row('skills/a', { local: ['x', 'y'] }))).toBe('2 files edited');
    expect(importStateText(row('skills/a', { gone: true }))).toBe('Removed from the stack');
  });
});

describe('groupImports', () => {
  const rows = [
    row('skills/ok'),
    row('skills/up', { upstreamCount: 1 }),
    row('styles/miss', { local: ['a', 'b'], missing: ['a', 'b'] }),
    row('skills/old', { gone: true }),
    row('components/edit', { local: ['x'] }),
  ];

  it('keeps reading order and drops empty groups', () => {
    expect(groupImports(rows).map((g) => g.key)).toEqual(['updates', 'missing', 'edited', 'gone', 'uptodate']);
    expect(groupImports([row('skills/ok')]).map((g) => g.key)).toEqual(['uptodate']);
  });

  it('filters by id or path substring across groups', () => {
    const g = groupImports(rows, 'SKILLS/');
    expect(g.flatMap((x) => x.rows.map((r) => r.id))).toEqual(['skills/up', 'skills/old', 'skills/ok']);
    expect(groupImports(rows, 'nothing-like-this')).toEqual([]);
  });

  it('counts missing files for the Restore N files action', () => {
    expect(missingFileCount(rows)).toBe(2);
  });
});
