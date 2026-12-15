// Client-side Marketplace parser & fetcher for external Claude Skills
// Marketplaces (.claude-plugin/marketplace.json & GitHub skills/*/SKILL.md
// repos) and shadcn/ui component registries (registry.json).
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
};

export const DEFAULT_MARKETPLACES: readonly MarketplaceSource[] = [
  {
    name: 'Anthropic Skills',
    url: 'https://github.com/anthropics/skills',
    kind: 'claude-skills',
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

/** Dispatch parser by marketplace source kind. */
export function parseMarketplacePayload(raw: unknown, source: MarketplaceSource): MarketplaceItem[] {
  if (source.kind === 'shadcn') return parseShadcnRegistryJson(raw, source);
  const fromPlugin = parseClaudeMarketplaceJson(raw, source);
  if (fromPlugin.length > 0) return fromPlugin;
  return parseGitHubSkillsList(raw, source);
}

/** Build the CLI command to install a marketplace item into the current project. */
export function marketplaceInstallCommand(item: MarketplaceItem): string {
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
    const hay = `${it.name} ${it.title} ${it.description} ${it.sourceName} ${it.tags.join(' ')}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

// In-memory cache per source URL so switching views is instant.
const marketplaceCache = new Map<string, MarketplaceItem[]>();

export function clearMarketplaceCache(url?: string): void {
  if (url) marketplaceCache.delete(url);
  else marketplaceCache.clear();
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
 * Fetch and parse items from a single marketplace source.
 * Uses in-memory cache unless `force` is true.
 */
export async function fetchMarketplaceSource(
  source: MarketplaceSource,
  opts: { force?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<MarketplaceItem[]> {
  const fetchImpl = opts.fetchImpl;
  if (!opts.force && marketplaceCache.has(source.url)) {
    return marketplaceCache.get(source.url) as MarketplaceItem[];
  }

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

  marketplaceCache.set(source.url, items);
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
