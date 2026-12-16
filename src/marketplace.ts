// Client-side Marketplace parser & fetcher for external Claude Skills
// Marketplaces (.claude-plugin/marketplace.json & GitHub skills/*/SKILL.md
// repos), Vercel skills.sh directories, and shadcn/ui component registries
// (registry.json).
// Pure parsers live here so vitest can cover them without network access.
import { marketplaceFetch, type MarketplaceSource } from './bridge';

export type { MarketplaceSource };

export type MarketplaceItemKind = 'skill' | 'component';

export type MarketplaceItem = {
  /** Stable unique key across sources. */
  id: string;
  name: string;
  title: string;
  kind: MarketplaceItemKind;
  description: string;
  sourceName: string;
  sourceUrl: string;
  sourceKind: MarketplaceSource['kind'];
  /** Plugin/entry path or registry item name used for installing. */
  installRef: string;
  tags: string[];
  version?: string;
  homepage?: string;
  /** Upstream owner/repo or host for multi-publisher directories like skills.sh. */
  publisher?: string;
  /** Aggregate install count when reported by a directory like skills.sh. */
  installs?: number;
};

export const DEFAULT_MARKETPLACES: readonly MarketplaceSource[] = [
  {
    name: 'Anthropic Skills',
    url: 'https://github.com/anthropics/skills',
    kind: 'claude-skills',
    enabled: true,
  },
  {
    name: 'skills.sh',
    url: 'https://skills.sh',
    kind: 'skills.sh',
    enabled: true,
  },
  {
    name: 'shadcn/ui',
    url: 'https://ui.shadcn.com/r/registry.json',
    kind: 'shadcn',
    enabled: true,
  },
];

/**
 * Return configured marketplaces when explicitly saved (including an explicit
 * empty array `[]` when the user removed all sources), or curated defaults when
 * `configured` is `undefined` / `null`.
 */
export function effectiveMarketplaces(configured?: readonly MarketplaceSource[] | null): MarketplaceSource[] {
  if (configured !== undefined && configured !== null) {
    return configured.map((m) => ({ ...m, enabled: m.enabled !== false }));
  }
  return DEFAULT_MARKETPLACES.map((m) => ({ ...m }));
}

/** Extract `{ owner, repo }` from a GitHub URL or `owner/repo` shorthand. */
export function parseGitHubRepo(url: string): { owner: string; repo: string } | null {
  const trimmed = url.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const short = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (short) return { owner: short[1], repo: short[2] };
  const gh = trimmed.match(/^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/.*)?$/i);
  if (gh) return { owner: gh[1], repo: gh[2] };
  return null;
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map(asString).filter(Boolean);
}

/**
 * Parse a Claude Code `.claude-plugin/marketplace.json` document.
 * Supports both `{ plugins: [...] }` (standard Claude marketplace format)
 * and `{ skills: [...] }` (flat skill list).
 */
export function parseClaudeMarketplaceJson(raw: unknown, source: MarketplaceSource): MarketplaceItem[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const out: MarketplaceItem[] = [];

  const plugins = Array.isArray(obj.plugins) ? obj.plugins : [];
  for (const p of plugins) {
    if (!p || typeof p !== 'object') continue;
    const rec = p as Record<string, unknown>;
    const name = asString(rec.name);
    if (!name) continue;
    const description = asString(rec.description);
    const version = asString(rec.version) || undefined;
    const homepage = asString(rec.homepage) || asString(rec.repository) || undefined;
    const tags = [...new Set([...asStringArray(rec.tags), ...(asString(rec.category) ? [asString(rec.category)] : [])])];
    const nestedSkills = Array.isArray(rec.skills) ? rec.skills : [];
    const srcPath = typeof rec.source === 'string' ? rec.source.replace(/^\.\//, '') : '';

    if (nestedSkills.length > 0 && nestedSkills.every((s) => typeof s === 'string')) {
      for (const sPath of nestedSkills as string[]) {
        const clean = sPath.replace(/^\.\//, '').replace(/\/+$/, '');
        const skillName = clean.split('/').filter(Boolean).pop() ?? name;
        out.push({
          id: `${source.name}::skill::${skillName}`,
          name: skillName,
          title: skillName,
          kind: 'skill',
          description: description || `Skill from ${name}`,
          sourceName: source.name,
          sourceUrl: source.url,
          sourceKind: source.kind,
          installRef: clean || name,
          tags: tags.length ? tags : [name],
          version,
          homepage,
        });
      }
    } else {
      out.push({
        id: `${source.name}::skill::${name}`,
        name,
        title: asString(rec.title) || name,
        kind: 'skill',
        description,
        sourceName: source.name,
        sourceUrl: source.url,
        sourceKind: source.kind,
        installRef: srcPath || name,
        tags,
        version,
        homepage,
      });
    }
  }

  const skills = Array.isArray(obj.skills) ? obj.skills : [];
  for (const s of skills) {
    if (!s || typeof s !== 'object') continue;
    const rec = s as Record<string, unknown>;
    const name = asString(rec.name);
    if (!name) continue;
    out.push({
      id: `${source.name}::skill::${name}`,
      name,
      title: asString(rec.title) || name,
      kind: 'skill',
      description: asString(rec.description),
      sourceName: source.name,
      sourceUrl: source.url,
      sourceKind: source.kind,
      installRef: asString(rec.path) || name,
      tags: asStringArray(rec.tags),
      version: asString(rec.version) || undefined,
      homepage: asString(rec.homepage) || undefined,
    });
  }

  return out;
}

/**
 * Parse a GitHub `/repos/{owner}/{repo}/contents/skills` directory listing
 * into skill entries (each subdirectory corresponds to `skills/<name>/SKILL.md`).
 */
export function parseGitHubSkillsList(raw: unknown, source: MarketplaceSource): MarketplaceItem[] {
  if (!Array.isArray(raw)) return [];
  const out: MarketplaceItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (rec.type !== 'dir') continue;
    const name = asString(rec.name);
    if (!name || name.startsWith('.')) continue;
    const path = asString(rec.path) || `skills/${name}`;
    out.push({
      id: `${source.name}::skill::${name}`,
      name,
      title: name,
      kind: 'skill',
      description: `Skill from ${source.name} (${path}/SKILL.md)`,
      sourceName: source.name,
      sourceUrl: source.url,
      sourceKind: source.kind,
      installRef: path,
      tags: ['github'],
      homepage: asString(rec.html_url) || undefined,
    });
  }
  return out;
}

/**
 * Parse a shadcn/ui `registry.json` document (either `{ items: [...] }` or a
 * top-level array of registry items).
 */
export function parseShadcnRegistryJson(raw: unknown, source: MarketplaceSource): MarketplaceItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).items)
      ? ((raw as Record<string, unknown>).items as unknown[])
      : [];

  const homepageBase =
    raw && typeof raw === 'object' ? asString((raw as Record<string, unknown>).homepage) || undefined : undefined;

  const out: MarketplaceItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const name = asString(rec.name);
    if (!name) continue;
    const type = asString(rec.type).replace(/^registry:/, '');
    const categories = asStringArray(rec.categories);
    const tags = [...new Set([...(type ? [type] : []), ...categories])];
    out.push({
      id: `${source.name}::component::${name}`,
      name,
      title: asString(rec.title) || name,
      kind: 'component',
      description: asString(rec.description) || (type ? `${type} component from ${source.name}` : `Component from ${source.name}`),
      sourceName: source.name,
      sourceUrl: source.url,
      sourceKind: source.kind,
      installRef: name,
      tags,
      homepage: asString(rec.docs) || homepageBase,
    });
  }
  return out;
}

const WELL_KNOWN_HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const SAFE_SKILL_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const GITHUB_OWNER_RE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/i;
const SKILLS_SH_RESERVED_PATHS = new Set(['all-time', 'trending', 'hot', 'api', 'docs', 'site', 'p', 'audits']);

export type SkillsShView = 'all-time' | 'trending' | 'hot';

export type ParsedSkillsShSourceUrl = {
  baseUrl: string;
  view: SkillsShView;
  owner?: string;
  explicitApiUrl?: string;
};

/** Return true when `url` points at Vercel's skills.sh directory. */
export function isSkillsShUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^(?:www\.)?skills\.sh(?:\/|$)/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === 'skills.sh' || host === 'www.skills.sh';
  } catch {
    return false;
  }
}

/**
 * Parse a `skills.sh` source URL (e.g. `https://skills.sh`, `/trending`,
 * `/hot`, `/<owner>`, or an explicit `/api/...` endpoint) into its normalized
 * base origin and view/owner scope.
 */
export function parseSkillsShSourceUrl(url: string): ParsedSkillsShSourceUrl {
  const trimmed = url.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed || 'skills.sh'}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { baseUrl: 'https://skills.sh', view: 'all-time' };
  }
  const host = parsed.hostname.toLowerCase();
  const baseUrl = host === 'www.skills.sh' ? 'https://skills.sh' : parsed.origin;
  const pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname.startsWith('/api/')) {
    return { baseUrl, view: 'all-time', explicitApiUrl: `${baseUrl}${pathname}${parsed.search}` };
  }
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 1) {
    const seg = segments[0].toLowerCase();
    if (seg === 'trending' || seg === 'hot' || seg === 'all-time') {
      return { baseUrl, view: seg };
    }
    if (!SKILLS_SH_RESERVED_PATHS.has(seg) && GITHUB_OWNER_RE.test(segments[0])) {
      return { baseUrl, view: 'all-time', owner: segments[0] };
    }
  }
  return { baseUrl, view: 'all-time' };
}

export type MarketplacePage = {
  items: MarketplaceItem[];
  /** Zero-based page index. */
  page: number;
  /** Number of items per page (200 for skills.sh leaderboards). */
  pageSize: number;
  /** Total items reported by the directory, when known. */
  total?: number;
  hasMore: boolean;
};

export type MarketplacePageMeta = {
  /** One-based current page number for display. */
  pageNumber: number;
  totalPages: number | null;
  hasPrev: boolean;
  hasNext: boolean;
};

export function marketplacePageMeta(info: Pick<MarketplacePage, 'page' | 'pageSize' | 'total' | 'hasMore'>): MarketplacePageMeta {
  const page = Math.max(0, Math.floor(info.page));
  const totalPages =
    typeof info.total === 'number' && Number.isFinite(info.total) && info.total > 0 && info.pageSize > 0
      ? Math.max(page + 1, Math.ceil(info.total / info.pageSize))
      : null;
  return {
    pageNumber: page + 1,
    totalPages,
    hasPrev: page > 0,
    hasNext: info.hasMore || (totalPages !== null && page + 1 < totalPages),
  };
}

/** Resolve the JSON catalog endpoint for a `skills.sh` source URL and page (0-based). */
export function skillsShCatalogUrl(url: string, page = 0): string {
  const info = parseSkillsShSourceUrl(url);
  if (info.explicitApiUrl) return info.explicitApiUrl;
  if (info.owner) {
    const enc = encodeURIComponent(info.owner);
    return `${info.baseUrl}/api/search?q=${enc}&owner=${enc}&limit=50`;
  }
  const safePage = Math.max(0, Math.floor(Number.isFinite(page) ? page : 0));
  return `${info.baseUrl}/api/skills/${info.view}/${safePage}`;
}

/**
 * Build the live search endpoint for a `skills.sh` source.
 * Returns `null` for queries shorter than 2 characters (the API requires >= 2).
 */
export function skillsShSearchUrl(url: string, query: string, limit = 50): string | null {
  const q = query.trim();
  if (q.length < 2) return null;
  const info = parseSkillsShSourceUrl(url);
  const ownerParam = info.owner ? `&owner=${encodeURIComponent(info.owner)}` : '';
  return `${info.baseUrl}/api/search?q=${encodeURIComponent(q)}${ownerParam}&limit=${limit}`;
}

/** Format an install count compactly for row metadata (e.g. `4.8M`, `252k`, `940`). */
export function formatInstallCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return String(Math.floor(n));
}

/**
 * Parse a Vercel `skills.sh` leaderboard (`/api/skills/<view>/<page>`) or
 * search (`/api/search?q=...`) JSON response into normalized skill items.
 */
export function parseSkillsShJson(raw: unknown, source: MarketplaceSource): MarketplaceItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Array.isArray((raw as Record<string, unknown>).skills)
        ? ((raw as Record<string, unknown>).skills as unknown[])
        : Array.isArray((raw as Record<string, unknown>).data)
          ? ((raw as Record<string, unknown>).data as unknown[])
          : []
      : [];

  const { baseUrl } = parseSkillsShSourceUrl(source.url);
  const seen = new Set<string>();
  const out: MarketplaceItem[] = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    let upstream = asString(rec.source);
    let skillId = asString(rec.skillId) || asString(rec.slug) || asString(rec.name);
    const rawId = asString(rec.id);

    if ((!upstream || !skillId) && rawId) {
      const parts = rawId.split('/').filter(Boolean);
      if (parts.length >= 3) {
        upstream = upstream || `${parts[0]}/${parts[1]}`;
        skillId = skillId || parts.slice(2).join('/');
      } else if (parts.length === 2) {
        upstream = upstream || parts[0];
        skillId = skillId || parts[1];
      }
    }

    if (!upstream || !skillId || !SAFE_SKILL_SLUG_RE.test(skillId) || skillId === '.' || skillId === '..') {
      continue;
    }

    const gh = parseGitHubRepo(upstream);
    const isWellKnown = !gh && WELL_KNOWN_HOST_RE.test(upstream);
    if (!gh && !isWellKnown) continue;

    const cleanUpstream = gh ? `${gh.owner}/${gh.repo}` : upstream.toLowerCase();
    const installRef = `${cleanUpstream}/${skillId}`;
    const id = `${source.name}::skill::${installRef}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const name = asString(rec.name) || skillId;
    const installs =
      typeof rec.installs === 'number' && Number.isFinite(rec.installs) && rec.installs > 0
        ? Math.floor(rec.installs)
        : undefined;
    const tags = [
      ...new Set([
        ...(rec.isOfficial === true ? ['official'] : []),
        ...asStringArray(rec.tags),
      ]),
    ];
    const homepage = gh
      ? `${baseUrl}/${cleanUpstream}/${skillId}`
      : `${baseUrl}/site/${cleanUpstream}/${skillId}`;

    out.push({
      id,
      name: skillId,
      title: name,
      kind: 'skill',
      description: asString(rec.description),
      sourceName: source.name,
      sourceUrl: source.url,
      sourceKind: source.kind,
      installRef,
      tags,
      homepage,
      publisher: cleanUpstream,
      installs,
    });
  }

  return out;
}

/** Dispatch parser by marketplace source kind. */
export function parseMarketplacePayload(raw: unknown, source: MarketplaceSource): MarketplaceItem[] {
  if (source.kind === 'shadcn') return parseShadcnRegistryJson(raw, source);
  if (source.kind === 'skills.sh') return parseSkillsShJson(raw, source);
  const fromPlugin = parseClaudeMarketplaceJson(raw, source);
  if (fromPlugin.length > 0) return fromPlugin;
  return parseGitHubSkillsList(raw, source);
}

/** Build the CLI command to install a marketplace item into the current project. */
export function marketplaceInstallCommand(item: MarketplaceItem): string {
  if (item.sourceKind === 'skills.sh' || isSkillsShUrl(item.sourceUrl)) {
    return `stack marketplace install ${marketplaceInstallSource(item)}`;
  }
  const gh = parseGitHubRepo(item.sourceUrl);
  const src = gh ? `${gh.owner}/${gh.repo}` : item.sourceUrl;
  return `stack marketplace install ${src} ${item.installRef}`;
}

/** Build the single `<source>` argument expected by `stack marketplace install <source>`. */
export function marketplaceInstallSource(item: MarketplaceItem): string {
  if (item.sourceKind === 'shadcn') {
    const base = item.sourceUrl.replace(/\/+$/, '').replace(/\/registry\.json$/, '');
    return `${base}/${item.installRef.replace(/\.json$/, '')}.json`;
  }
  if (item.sourceKind === 'skills.sh' || isSkillsShUrl(item.sourceUrl)) {
    const parts = item.installRef.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    const publisher = item.publisher || (parts.length >= 3 ? `${parts[0]}/${parts[1]}` : parts[0] || '');
    const skillId = parts.length >= 2 ? parts[parts.length - 1] : item.name;
    const gh = parseGitHubRepo(publisher);
    if (gh) return `${gh.owner}/${gh.repo}/${skillId}`;
    if (WELL_KNOWN_HOST_RE.test(publisher)) {
      return `https://${publisher}/.well-known/skills/${skillId}/SKILL.md`;
    }
    return item.homepage || item.sourceUrl;
  }
  const gh = parseGitHubRepo(item.sourceUrl);
  if (gh) {
    const cleanRef = item.installRef.replace(/^\/+|\/+$/g, '').replace(/^skills\//, '');
    return `${gh.owner}/${gh.repo}/${cleanRef || item.name}`;
  }
  return item.sourceUrl;
}

/** Filter marketplace items by search query and optional kind filter. */
export function filterMarketplaceItems(
  items: readonly MarketplaceItem[],
  query: string,
  kindFilter: 'all' | MarketplaceItemKind = 'all',
): MarketplaceItem[] {
  const q = query.trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  return items.filter((it) => {
    if (kindFilter !== 'all' && it.kind !== kindFilter) return false;
    if (!terms.length) return true;
    const hay = `${it.name} ${it.title} ${it.description} ${it.publisher ?? ''} ${it.installRef} ${it.sourceName} ${it.tags.join(' ')}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

// In-memory cache per source URL (and page) so switching views or pages is instant.
const marketplacePageCache = new Map<string, MarketplacePage>();
const skillsShSearchCache = new Map<string, MarketplaceItem[]>();
const MAX_SEARCH_CACHE_ENTRIES = 64;

export function clearMarketplaceCache(url?: string): void {
  if (url) {
    const prefix = `${url}::`;
    for (const k of marketplacePageCache.keys()) {
      if (k.startsWith(prefix)) marketplacePageCache.delete(k);
    }
    for (const k of skillsShSearchCache.keys()) {
      if (k.startsWith(prefix)) skillsShSearchCache.delete(k);
    }
  } else {
    marketplacePageCache.clear();
    skillsShSearchCache.clear();
  }
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function fetchJson(url: string, fetchImpl?: typeof fetch): Promise<unknown | null> {
  if (!fetchImpl && isTauriRuntime()) {
    try {
      const text = await marketplaceFetch(url);
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  const impl = fetchImpl ?? globalThis.fetch;
  const res = await impl(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  return res.json();
}

/**
 * Fetch and parse one page of items from a single marketplace source.
 * Paginated directories (`skills.sh` leaderboards) return `page`, `total`,
 * `pageSize`, and `hasMore`; single-page sources return `hasMore: false`.
 * Uses an in-memory per-page cache unless `force` is true.
 */
export async function fetchMarketplaceSourcePage(
  source: MarketplaceSource,
  opts: { page?: number; force?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<MarketplacePage> {
  const fetchImpl = opts.fetchImpl;
  const isSkillsSh = source.kind === 'skills.sh' || isSkillsShUrl(source.url);
  const parsedSkillsSh = isSkillsSh ? parseSkillsShSourceUrl(source.url) : null;
  const paginated = Boolean(parsedSkillsSh && !parsedSkillsSh.owner && !parsedSkillsSh.explicitApiUrl);
  const page = paginated ? Math.max(0, Math.floor(Number.isFinite(opts.page ?? 0) ? (opts.page ?? 0) : 0)) : 0;
  const cacheKey = `${source.url}::page::${page}`;

  if (!opts.force && marketplacePageCache.has(cacheKey)) {
    return marketplacePageCache.get(cacheKey) as MarketplacePage;
  }

  let result: MarketplacePage;
  if (isSkillsSh) {
    const apiUrl = skillsShCatalogUrl(source.url, page);
    const raw = await fetchJson(apiUrl, fetchImpl);
    if (!raw) throw new Error(`Could not load skills.sh directory from ${apiUrl}`);
    const items = parseSkillsShJson(raw, source);
    const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const total =
      typeof rec.total === 'number' && Number.isFinite(rec.total) && rec.total >= 0
        ? Math.floor(rec.total)
        : undefined;
    const hasMore = paginated && rec.hasMore === true;
    const cachedPage0Size = marketplacePageCache.get(`${source.url}::page::0`)?.pageSize;
    const pageSize = paginated
      ? (page === 0 && items.length > 0 ? items.length : (cachedPage0Size && cachedPage0Size > 0 ? cachedPage0Size : 200))
      : items.length;
    result = { items, page, pageSize, total: total ?? (paginated ? undefined : items.length), hasMore };
  } else {
    let items: MarketplaceItem[] = [];
    if (source.kind === 'shadcn' || source.url.endsWith('.json')) {
      const raw = await fetchJson(source.url, fetchImpl);
      if (!raw) throw new Error(`Could not load marketplace from ${source.url}`);
      items = parseMarketplacePayload(raw, source);
    } else {
      const gh = parseGitHubRepo(source.url);
      if (!gh) {
        const raw = await fetchJson(source.url, fetchImpl);
        if (!raw) throw new Error(`Could not load marketplace from ${source.url}`);
        items = parseMarketplacePayload(raw, source);
      } else {
        // 1. Try .claude-plugin/marketplace.json on main, then master.
        for (const branch of ['main', 'master']) {
          const raw = await fetchJson(
            `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${branch}/.claude-plugin/marketplace.json`,
            fetchImpl,
          ).catch(() => null);
          if (raw) {
            items = parseClaudeMarketplaceJson(raw, source);
            if (items.length > 0) break;
          }
        }
        // 2. Fallback to GitHub API skills/ directory listing.
        if (items.length === 0) {
          const raw = await fetchJson(
            `https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/skills`,
            fetchImpl,
          );
          if (raw) items = parseGitHubSkillsList(raw, source);
        }
      }
    }
    result = { items, page: 0, pageSize: items.length, total: items.length, hasMore: false };
  }

  marketplacePageCache.set(cacheKey, result);
  return result;
}

/**
 * Fetch and parse items from a single marketplace source (page 0).
 * Uses in-memory cache unless `force` is true.
 */
export async function fetchMarketplaceSource(
  source: MarketplaceSource,
  opts: { force?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<MarketplaceItem[]> {
  const res = await fetchMarketplaceSourcePage(source, { ...opts, page: 0 });
  return res.items;
}

/**
 * Query the live `skills.sh` search API for a single `skills.sh` source.
 * Returns `[]` when the query is shorter than 2 characters or the endpoint
 * cannot be reached.
 */
export async function searchSkillsShSource(
  source: MarketplaceSource,
  query: string,
  opts: { force?: boolean; fetchImpl?: typeof fetch; limit?: number } = {},
): Promise<MarketplaceItem[]> {
  const searchUrl = skillsShSearchUrl(source.url, query, opts.limit);
  if (!searchUrl) return [];
  const cacheKey = `${source.url}::${searchUrl}`;
  if (!opts.force && skillsShSearchCache.has(cacheKey)) {
    return skillsShSearchCache.get(cacheKey) as MarketplaceItem[];
  }
  const raw = await fetchJson(searchUrl, opts.fetchImpl);
  if (!raw) return [];
  const items = parseSkillsShJson(raw, source);
  if (skillsShSearchCache.size >= MAX_SEARCH_CACHE_ENTRIES) {
    const oldest = skillsShSearchCache.keys().next().value;
    if (oldest !== undefined) skillsShSearchCache.delete(oldest);
  }
  skillsShSearchCache.set(cacheKey, items);
  return items;
}

/** Group items by source name, keeping the configured source order. */
export function groupBySource(items: readonly MarketplaceItem[], order: readonly string[]): { name: string; items: MarketplaceItem[] }[] {
  const by = new Map<string, MarketplaceItem[]>();
  for (const it of items) {
    const list = by.get(it.sourceName);
    if (list) list.push(it);
    else by.set(it.sourceName, [it]);
  }
  const names = [...order.filter((n) => by.has(n)), ...[...by.keys()].filter((n) => !order.includes(n))];
  return names.map((name) => ({ name, items: by.get(name) ?? [] }));
}
