// Tests for the Stack repo kind sections and grouped Changes (src/repoGroups.ts).
import { describe, expect, it } from 'vitest';
import { filterRepoEntries, groupChangedFiles, repoSections, sectionOfKind, tagLine } from './repoGroups';

const e = (id: string, kind: string, over: Record<string, unknown> = {}) => ({ id, kind, name: id.split('/')[1], ...over });

describe('repoSections', () => {
  it('splits entries into the fixed section order with Other last, names sorted', () => {
    const list = [
      e('systems/zeta', 'system'),
      e('components/tabs', 'component'),
      e('skills/pony', 'skill'),
      e('skills/alpha', 'skill'),
      e('assets/logo', 'asset'),
      e('workers/mel', 'worker'),
    ];
    const s = repoSections(list);
    expect(s.map((x) => x.label)).toEqual(['Skills', 'Components', 'Workers', 'Other']);
    expect(s[0].entries.map((x) => x.id)).toEqual(['skills/alpha', 'skills/pony']);
    expect(s[3].entries.map((x) => x.id)).toEqual(['assets/logo', 'systems/zeta']);
  });

  it('maps unknown kinds to Other', () => {
    expect(sectionOfKind('library')).toBe('library');
    expect(sectionOfKind('system')).toBe('other');
  });
});

describe('filterRepoEntries', () => {
  const list = [
    e('skills/pdf', 'skill', { summary: 'Tag PDFs', tags: ['docs'], status: 'experimental' }),
    e('components/table', 'component', { summary: 'Virtual rows' }),
  ];
  it('matches id, name, summary and tags, case-insensitively', () => {
    expect(filterRepoEntries(list, 'DOCS').map((x) => x.id)).toEqual(['skills/pdf']);
    expect(filterRepoEntries(list, 'virtual').map((x) => x.id)).toEqual(['components/table']);
  });
  it('narrows by section and status', () => {
    expect(filterRepoEntries(list, '', 'component').map((x) => x.id)).toEqual(['components/table']);
    expect(filterRepoEntries(list, '', 'all', 'experimental').map((x) => x.id)).toEqual(['skills/pdf']);
  });
});

describe('tagLine', () => {
  it('shows at most two tags, then a count', () => {
    expect(tagLine([])).toBe('');
    expect(tagLine(['a', 'b'])).toBe('a · b');
    expect(tagLine(['a', 'b', 'c', 'd'])).toBe('a · b +2');
  });
});

describe('groupChangedFiles', () => {
  it('groups by entry folder and puts loose files under Other', () => {
    const entries = [{ id: 'skills/pdf', doc: 'skills/pdf/SKILL.md' }];
    const g = groupChangedFiles(['skills/pdf/SKILL.md', 'catalog.json', 'components/table/README.md', 'skills/pdf/meta.json'], entries);
    expect(g).toEqual([
      { key: 'components/table', label: 'components/table', files: ['components/table/README.md'] },
      { key: 'skills/pdf', label: 'skills/pdf', files: ['skills/pdf/SKILL.md', 'skills/pdf/meta.json'] },
      { key: '', label: 'Other', files: ['catalog.json'] },
    ]);
  });
});
