import { describe, expect, it } from 'vitest';
import { visibleTags } from './tags';

describe('visibleTags', () => {
  it('hides entry name, id slug, kind, kind plural, and reserved noise tags', () => {
    const entry = { id: 'skills/file-pr', name: 'file-pr', kind: 'skill' };
    expect(
      visibleTags(
        ['skill', 'skills', 'file-pr', 'skills/file-pr', 'fixture', 'test', 'wip', 'internal', 'git', 'review'],
        entry,
      ),
    ).toEqual(['git', 'review']);
  });

  it('deduplicates case-insensitively and preserves display casing', () => {
    const entry = { id: 'components/ui/button', name: 'Button', kind: 'component' };
    expect(visibleTags(['Button', 'Component', 'Components', 'UI', 'ui', 'Forms', ' '], entry)).toEqual([
      'UI',
      'Forms',
    ]);
  });

  it('handles empty or missing tag arrays', () => {
    expect(visibleTags(undefined, null)).toEqual([]);
    expect(visibleTags([], { id: 'skills/a', kind: 'skill' })).toEqual([]);
  });
});
