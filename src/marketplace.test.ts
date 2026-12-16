// Unit tests for external Marketplace parsers, filters, commands, and fetching (src/marketplace.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketplaceSource } from './bridge';
import {
  clearMarketplaceCache,
  DEFAULT_MARKETPLACES,
  effectiveMarketplaces,
  fetchMarketplaceSource,
  fetchMarketplaceSourcePage,
  filterMarketplaceItems,
  formatInstallCount,
  groupBySource,
  isSkillsShUrl,
  marketplaceInstallCommand,
  marketplaceInstallSource,
  marketplacePageMeta,
  parseClaudeMarketplaceJson,
  parseGitHubRepo,
  parseGitHubSkillsList,
  parseShadcnRegistryJson,
  parseSkillsShJson,
  parseSkillsShSourceUrl,
  searchSkillsShSource,
  skillsShCatalogUrl,
  skillsShSearchUrl,
} from './marketplace';

const claudeSrc: MarketplaceSource = {
  name: 'Anthropic Skills',
  url: 'https://github.com/anthropics/skills',
  kind: 'claude-skills',
  enabled: true,
};

const shadcnSrc: MarketplaceSource = {
  name: 'shadcn/ui',
  url: 'https://ui.shadcn.com/r/registry.json',
  kind: 'shadcn',
  enabled: true,
};

const skillsShSrc: MarketplaceSource = {
  name: 'skills.sh',
  url: 'https://skills.sh',
  kind: 'skills.sh',
  enabled: true,
};

describe('effectiveMarketplaces and parseGitHubRepo', () => {
  it('returns curated defaults when none are configured', () => {
    const list = effectiveMarketplaces(undefined);
    expect(list.length).toBe(DEFAULT_MARKETPLACES.length);
    expect(list.some((m) => m.url.includes('anthropics/skills'))).toBe(true);
    expect(list.some((m) => m.kind === 'skills.sh' && m.url === 'https://skills.sh')).toBe(true);
    expect(list.some((m) => m.kind === 'shadcn')).toBe(true);
  });

  it('preserves configured marketplaces and defaults enabled to true', () => {
    const list = effectiveMarketplaces([{ name: 'Custom', url: 'org/repo', kind: 'github' }]);
    expect(list).toEqual([{ name: 'Custom', url: 'org/repo', kind: 'github', enabled: true }]);
  });

  it('respects an explicit empty array when the user removes all marketplaces', () => {
    expect(effectiveMarketplaces([])).toEqual([]);
  });

  it('parses GitHub URLs and owner/repo shorthands', () => {
    expect(parseGitHubRepo('anthropics/skills')).toEqual({ owner: 'anthropics', repo: 'skills' });
    expect(parseGitHubRepo('https://github.com/anthropics/skills.git')).toEqual({ owner: 'anthropics', repo: 'skills' });
    expect(parseGitHubRepo('https://github.com/anthropics/skills/tree/main')).toEqual({ owner: 'anthropics', repo: 'skills' });
    expect(parseGitHubRepo('https://ui.shadcn.com/r/registry.json')).toBeNull();
  });
});

describe('parseClaudeMarketplaceJson', () => {
  it('parses plugins with nested skills paths and flat plugins', () => {
    const raw = {
      plugins: [
        {
          name: 'document-skills',
          description: 'Document authoring tools',
          skills: ['./skills/pdf', './skills/docx'],
          version: '1.2.0',
          category: 'docs',
        },
        {
          name: 'commit-helper',
          description: 'Write clean commits',
          source: './plugins/commit-helper',
          tags: ['git'],
        },
      ],
    };
    const items = parseClaudeMarketplaceJson(raw, claudeSrc);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      name: 'pdf',
      kind: 'skill',
      installRef: 'skills/pdf',
      sourceName: 'Anthropic Skills',
      version: '1.2.0',
      tags: ['docs'],
    });
    expect(items[1]).toMatchObject({
      name: 'docx',
      kind: 'skill',
      installRef: 'skills/docx',
    });
    expect(items[2]).toMatchObject({
      name: 'commit-helper',
      kind: 'skill',
      installRef: 'plugins/commit-helper',
      tags: ['git'],
    });
  });

  it('parses flat skills array format', () => {
    const items = parseClaudeMarketplaceJson(
      { skills: [{ name: 'triage', description: 'Triage issues', path: 'skills/triage', tags: ['ops'] }] },
      claudeSrc,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: 'triage', kind: 'skill', installRef: 'skills/triage', tags: ['ops'] });
  });
});

describe('parseGitHubSkillsList', () => {
  it('extracts non-hidden directories as skills', () => {
    const raw = [
      { name: 'frontend-design', type: 'dir', path: 'skills/frontend-design', html_url: 'https://github.com/anthropics/skills/tree/main/skills/frontend-design' },
      { name: '.internal', type: 'dir', path: 'skills/.internal' },
      { name: 'README.md', type: 'file', path: 'skills/README.md' },
    ];
    const items = parseGitHubSkillsList(raw, claudeSrc);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'frontend-design',
      kind: 'skill',
      installRef: 'skills/frontend-design',
      homepage: 'https://github.com/anthropics/skills/tree/main/skills/frontend-design',
    });
  });
});

describe('parseShadcnRegistryJson', () => {
  it('parses registry.json items into component entries', () => {
    const raw = {
      name: 'shadcn/ui',
      homepage: 'https://ui.shadcn.com',
      items: [
        { name: 'button', type: 'registry:ui', title: 'Button', description: 'Displays a button.', categories: ['inputs'] },
        { name: 'dialog', type: 'registry:ui', description: 'Modal dialog.' },
      ],
    };
    const items = parseShadcnRegistryJson(raw, shadcnSrc);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      name: 'button',
      title: 'Button',
      kind: 'component',
      installRef: 'button',
      tags: ['ui', 'inputs'],
      homepage: 'https://ui.shadcn.com',
    });
    expect(items[1]).toMatchObject({ name: 'dialog', title: 'dialog', kind: 'component' });
  });
});

describe('marketplaceInstallCommand and filterMarketplaceItems', () => {
  const items = [
    ...parseClaudeMarketplaceJson({ skills: [{ name: 'pdf', description: 'Edit PDFs', path: 'skills/pdf', tags: ['docs'] }] }, claudeSrc),
    ...parseShadcnRegistryJson({ items: [{ name: 'button', type: 'registry:ui', description: 'Clickable button' }] }, shadcnSrc),
  ];

  it('builds stack marketplace install commands and install sources', () => {
    expect(marketplaceInstallCommand(items[0])).toBe('stack marketplace install anthropics/skills skills/pdf');
    expect(marketplaceInstallCommand(items[1])).toBe('stack marketplace install https://ui.shadcn.com/r/registry.json button');
    expect(marketplaceInstallSource(items[0])).toBe('anthropics/skills/pdf');
    expect(marketplaceInstallSource(items[1])).toBe('https://ui.shadcn.com/r/button.json');
  });

  it('filters by kind and search query', () => {
    expect(filterMarketplaceItems(items, '', 'skill')).toHaveLength(1);
    expect(filterMarketplaceItems(items, '', 'component')).toHaveLength(1);
    expect(filterMarketplaceItems(items, 'pdf', 'all')).toHaveLength(1);
    expect(filterMarketplaceItems(items, 'shadcn button', 'all')).toHaveLength(1);
    expect(filterMarketplaceItems(items, 'nonexistent', 'all')).toHaveLength(0);
  });
});

describe('fetchMarketplaceSource', () => {
  beforeEach(() => clearMarketplaceCache());

  it('fetches shadcn registry.json and caches the result', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ items: [{ name: 'card', type: 'registry:ui', description: 'Card' }] }), { status: 200 }),
    );
    const first = await fetchMarketplaceSource(shadcnSrc, { fetchImpl: fetchMock as unknown as typeof fetch });
    const second = await fetchMarketplaceSource(shadcnSrc, { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to GitHub contents/skills when .claude-plugin/marketplace.json is missing', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('.claude-plugin/marketplace.json')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('api.github.com/repos/anthropics/skills/contents/skills')) {
        return new Response(JSON.stringify([{ name: 'webapp-testing', type: 'dir', path: 'skills/webapp-testing' }]), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });
    const items = await fetchMarketplaceSource(claudeSrc, { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('webapp-testing');
  });
});

describe('groupBySource', () => {
  const it2 = (name: string, sourceName: string) => ({ id: `${sourceName}::${name}`, name, title: name, kind: 'skill' as const, description: '', sourceName, sourceUrl: '', sourceKind: 'claude-skills' as const, installRef: name, tags: [] });
  it('keeps the configured source order, unknown sources last', () => {
    const g = groupBySource([it2('a', 'B'), it2('b', 'Z'), it2('c', 'A'), it2('d', 'B')], ['A', 'B']);
    expect(g.map((x) => [x.name, x.items.map((i) => i.name)])).toEqual([
      ['A', ['c']],
      ['B', ['a', 'd']],
      ['Z', ['b']],
    ]);
  });
});

describe('skills.sh compatibility', () => {
  beforeEach(() => clearMarketplaceCache());

  it('detects and resolves skills.sh URLs for views, owners, and search', () => {
    expect(isSkillsShUrl('https://skills.sh')).toBe(true);
    expect(isSkillsShUrl('https://www.skills.sh/trending')).toBe(true);
    expect(isSkillsShUrl('skills.sh/hot')).toBe(true);
    expect(isSkillsShUrl('https://github.com/vercel-labs/skills')).toBe(false);

    expect(parseSkillsShSourceUrl('https://skills.sh')).toEqual({ baseUrl: 'https://skills.sh', view: 'all-time' });
    expect(parseSkillsShSourceUrl('https://www.skills.sh/trending')).toEqual({ baseUrl: 'https://skills.sh', view: 'trending' });
    expect(parseSkillsShSourceUrl('https://skills.sh/hot')).toEqual({ baseUrl: 'https://skills.sh', view: 'hot' });
    expect(parseSkillsShSourceUrl('https://skills.sh/vercel-labs')).toEqual({
      baseUrl: 'https://skills.sh',
      view: 'all-time',
      owner: 'vercel-labs',
    });

    expect(skillsShCatalogUrl('https://skills.sh')).toBe('https://skills.sh/api/skills/all-time/0');
    expect(skillsShCatalogUrl('https://skills.sh', 2)).toBe('https://skills.sh/api/skills/all-time/2');
    expect(skillsShCatalogUrl('https://skills.sh/trending')).toBe('https://skills.sh/api/skills/trending/0');
    expect(skillsShCatalogUrl('https://skills.sh/trending', 1)).toBe('https://skills.sh/api/skills/trending/1');
    expect(skillsShCatalogUrl('https://skills.sh/vercel-labs')).toBe(
      'https://skills.sh/api/search?q=vercel-labs&owner=vercel-labs&limit=50',
    );
    expect(skillsShCatalogUrl('https://skills.sh/api/skills/all-time/1')).toBe(
      'https://skills.sh/api/skills/all-time/1',
    );

    expect(skillsShSearchUrl('https://skills.sh', 'a')).toBeNull();
    expect(skillsShSearchUrl('https://skills.sh', 'react native', 25)).toBe(
      'https://skills.sh/api/search?q=react%20native&limit=25',
    );
    expect(skillsShSearchUrl('https://skills.sh/vercel-labs', 'react')).toBe(
      'https://skills.sh/api/search?q=react&owner=vercel-labs&limit=50',
    );
  });

  it('formats install counts compactly', () => {
    expect(formatInstallCount(4_832_737)).toBe('4.8M');
    expect(formatInstallCount(1_000_000)).toBe('1M');
    expect(formatInstallCount(252_389)).toBe('252k');
    expect(formatInstallCount(12_400)).toBe('12.4k');
    expect(formatInstallCount(940)).toBe('940');
  });

  it('parses GitHub and well-known skills.sh payloads without ID collisions', () => {
    const raw = {
      skills: [
        { source: 'vercel-labs/skills', skillId: 'find-skills', name: 'find-skills', installs: 4_832_737, isOfficial: true },
        { source: 'anthropics/skills', skillId: 'pdf', name: 'pdf', installs: 252_389 },
        { source: 'openai/skills', skillId: 'pdf', name: 'pdf', installs: 14_459 },
        { source: 'uizze.sh', skillId: 'ui-taste', name: 'ui-taste', installs: 1_171_003 },
        { source: 'bad/repo', skillId: '../escape', name: 'escape' },
        { source: 'not a host', skillId: 'bad', name: 'bad' },
      ],
    };
    const items = parseSkillsShJson(raw, skillsShSrc);
    expect(items).toHaveLength(4);
    expect(items[0]).toMatchObject({
      id: 'skills.sh::skill::vercel-labs/skills/find-skills',
      name: 'find-skills',
      title: 'find-skills',
      kind: 'skill',
      description: '',
      publisher: 'vercel-labs/skills',
      installRef: 'vercel-labs/skills/find-skills',
      installs: 4_832_737,
      tags: ['official'],
      homepage: 'https://skills.sh/vercel-labs/skills/find-skills',
    });
    expect(items[1].id).not.toBe(items[2].id);
    expect(items[3]).toMatchObject({
      id: 'skills.sh::skill::uizze.sh/ui-taste',
      publisher: 'uizze.sh',
      installRef: 'uizze.sh/ui-taste',
      homepage: 'https://skills.sh/site/uizze.sh/ui-taste',
    });

    expect(marketplaceInstallSource(items[0])).toBe('vercel-labs/skills/find-skills');
    expect(marketplaceInstallCommand(items[0])).toBe('stack marketplace install vercel-labs/skills/find-skills');
    expect(marketplaceInstallSource(items[3])).toBe('https://uizze.sh/.well-known/skills/ui-taste/SKILL.md');
    expect(marketplaceInstallCommand(items[3])).toBe(
      'stack marketplace install https://uizze.sh/.well-known/skills/ui-taste/SKILL.md',
    );
    expect(filterMarketplaceItems(items, 'uizze.sh')).toHaveLength(1);
    expect(filterMarketplaceItems(items, 'vercel-labs')).toHaveLength(1);
  });

  it('fetches skills.sh leaderboard and live search results with caching', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://skills.sh/api/skills/all-time/0') {
        return new Response(
          JSON.stringify({
            skills: [{ source: 'vercel-labs/skills', skillId: 'find-skills', name: 'find-skills', installs: 5000 }],
          }),
          { status: 200 },
        );
      }
      if (url === 'https://skills.sh/api/search?q=react&limit=50') {
        return new Response(
          JSON.stringify({
            skills: [
              {
                id: 'vercel-labs/agent-skills/vercel-react-best-practices',
                source: 'vercel-labs/agent-skills',
                skillId: 'vercel-react-best-practices',
                name: 'vercel-react-best-practices',
                installs: 992_610,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const listed = await fetchMarketplaceSource(skillsShSrc, { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe('find-skills');

    const hits1 = await searchSkillsShSource(skillsShSrc, 'react', { fetchImpl: fetchMock as unknown as typeof fetch });
    const hits2 = await searchSkillsShSource(skillsShSrc, 'react', { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(hits1).toHaveLength(1);
    expect(hits2).toHaveLength(1);
    expect(hits1[0].name).toBe('vercel-react-best-practices');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(await searchSkillsShSource(skillsShSrc, 'r', { fetchImpl: fetchMock as unknown as typeof fetch })).toEqual([]);
  });

  it('paginates skills.sh leaderboards across multiple pages with per-page caching', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://skills.sh/api/skills/all-time/0') {
        return new Response(
          JSON.stringify({
            skills: [
              { source: 'vercel-labs/skills', skillId: 'find-skills', name: 'find-skills', installs: 4_800_000 },
              { source: 'vercel-labs/agent-browser', skillId: 'agent-browser', name: 'agent-browser', installs: 2_000_000 },
            ],
            total: 5,
            hasMore: true,
            page: 0,
          }),
          { status: 200 },
        );
      }
      if (url === 'https://skills.sh/api/skills/all-time/1') {
        return new Response(
          JSON.stringify({
            skills: [
              { source: 'mattpocock/skills', skillId: 'grill-me', name: 'grill-me', installs: 420_000 },
              { source: 'flowkit-labs/skills', skillId: 'reddit-automation', name: 'reddit-automation', installs: 310_000 },
            ],
            total: 5,
            hasMore: true,
            page: 1,
          }),
          { status: 200 },
        );
      }
      if (url === 'https://skills.sh/api/skills/all-time/2') {
        return new Response(
          JSON.stringify({
            skills: [{ source: 'uizze.sh', skillId: 'ui-taste', name: 'ui-taste', installs: 120_000 }],
            total: 5,
            hasMore: false,
            page: 2,
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const p0 = await fetchMarketplaceSourcePage(skillsShSrc, { page: 0, fetchImpl: fetchMock as unknown as typeof fetch });
    expect(p0.items.map((i) => i.name)).toEqual(['find-skills', 'agent-browser']);
    expect(marketplacePageMeta(p0)).toEqual({ pageNumber: 1, totalPages: 3, hasPrev: false, hasNext: true });

    const p1 = await fetchMarketplaceSourcePage(skillsShSrc, { page: 1, fetchImpl: fetchMock as unknown as typeof fetch });
    expect(p1.items.map((i) => i.name)).toEqual(['grill-me', 'reddit-automation']);
    expect(marketplacePageMeta(p1)).toEqual({ pageNumber: 2, totalPages: 3, hasPrev: true, hasNext: true });

    const p2 = await fetchMarketplaceSourcePage(skillsShSrc, { page: 2, fetchImpl: fetchMock as unknown as typeof fetch });
    expect(p2.items.map((i) => i.name)).toEqual(['ui-taste']);
    expect(marketplacePageMeta(p2)).toEqual({ pageNumber: 3, totalPages: 3, hasPrev: true, hasNext: false });

    // Navigating back to page 0 hits the in-memory page cache
    await fetchMarketplaceSourcePage(skillsShSrc, { page: 0, fetchImpl: fetchMock as unknown as typeof fetch });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
