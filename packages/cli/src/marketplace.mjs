import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readConfig, updateConfig } from './config.mjs';
import { parseFrontmatter } from './catalog.mjs';
import {
  ensureSkillSymlink,
  joinInside,
  readProjectManifest,
  updateAgentDocsSnippet,
  updateGitignoreManagedBlock,
  writeProjectManifest,
} from './project.mjs';

export const SAFE_ITEM_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_OWNER_RE = /^[a-z0-9](?:[a-z0-9-]{0,38})$/i;
const WELL_KNOWN_HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const SKILLS_SH_RESERVED_PATHS = new Set(['all-time', 'trending', 'hot', 'api', 'docs', 'site', 'p', 'audits']);

export function validateItemName(name, label = 'item name') {
  if (typeof name !== 'string' || !SAFE_ITEM_NAME_RE.test(name) || name === '.' || name === '..') {
    throw new Error(`Invalid ${label} "${name}": must match ${SAFE_ITEM_NAME_RE}`);
  }
  return name;
}

export function isSkillsShUrl(urlOrRepo) {
  const s = String(urlOrRepo || '').trim();
  if (!s) return false;
  if (/^(?:www\.)?skills\.sh(?:\/|$)/i.test(s)) return true;
  try {
    const parsed = new URL(s);
    const host = parsed.hostname.toLowerCase();
    return host === 'skills.sh' || host === 'www.skills.sh';
  } catch {
    return false;
  }
}

export function parseSkillsShSourceUrl(urlOrRepo) {
  const trimmed = String(urlOrRepo || '').trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed || 'skills.sh'}`;
  let parsed;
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

export function skillsShCatalogUrl(urlOrRepo, page = 0) {
  const info = parseSkillsShSourceUrl(urlOrRepo);
  if (info.explicitApiUrl) return info.explicitApiUrl;
  if (info.owner) {
    const enc = encodeURIComponent(info.owner);
    return `${info.baseUrl}/api/search?q=${enc}&owner=${enc}&limit=50`;
  }
  const safePage = Math.max(0, Math.floor(Number.isFinite(page) ? page : 0));
  return `${info.baseUrl}/api/skills/${info.view}/${safePage}`;
}

export function skillsShSearchUrl(urlOrRepo, query, limit = 50) {
  const q = String(query || '').trim();
  if (q.length < 2) return null;
  const info = parseSkillsShSourceUrl(urlOrRepo);
  const ownerParam = info.owner ? `&owner=${encodeURIComponent(info.owner)}` : '';
  return `${info.baseUrl}/api/search?q=${encodeURIComponent(q)}${ownerParam}&limit=${limit}`;
}

/**
 * Parse a direct skills.sh web URL into its upstream target:
 * - `https://skills.sh/<owner>/<repo>/<skill>` -> GitHub repo + skill
 * - `https://skills.sh/site/<domain>/<skill>`  -> well-known HTTPS domain + skill
 */
export function parseSkillsShSkillUrl(rawUrl) {
  const input = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'skills.sh' && host !== 'www.skills.sh') return null;
  const rawPathMatch = input.match(/^https?:\/\/[^/?#]+([^?#]*)/i);
  const rawPath = rawPathMatch ? rawPathMatch[1] : parsed.pathname;
  const segments = rawPath.split('/').filter(Boolean).map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  });
  if (segments.some((s) => s === '.' || s === '..')) {
    throw new Error(`Invalid skill name in skills.sh URL "${input}"`);
  }
  if (segments.length === 3 && segments[0].toLowerCase() === 'site') {
    const domain = segments[1].toLowerCase();
    const skillName = segments[2];
    if (!WELL_KNOWN_HOST_RE.test(domain)) {
      throw new Error(`Invalid skills.sh site host "${segments[1]}"`);
    }
    return {
      kind: 'well-known',
      host: domain,
      skillName: validateItemName(skillName, 'skill name'),
      canonicalUrl: `https://skills.sh/site/${domain}/${skillName}`,
    };
  }
  if (segments.length >= 3 && !SKILLS_SH_RESERVED_PATHS.has(segments[0].toLowerCase())) {
    const [owner, repo] = segments;
    const skillName = segments.slice(2).join('/');
    if (!GITHUB_REPO_RE.test(`${owner}/${repo}`) || owner === '.' || owner === '..' || repo === '.' || repo === '..') {
      throw new Error(`Invalid skills.sh repository "${owner}/${repo}"`);
    }
    return {
      kind: 'github',
      repo: `${owner}/${repo}`,
      skillName: validateItemName(path.posix.basename(skillName), 'skill name'),
      subpath: skillName,
      canonicalUrl: `https://skills.sh/${owner}/${repo}/${skillName}`,
    };
  }
  return null;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function inferMarketplaceType(urlOrRepo, explicitType) {
  if (explicitType) {
    const normalized = explicitType === 'skills-sh' ? 'skills.sh' : explicitType;
    const valid = ['claude-skills', 'shadcn', 'github', 'skills.sh'];
    if (!valid.includes(normalized)) {
      throw new Error(`Invalid marketplace type "${explicitType}". Expected one of: ${valid.join(', ')}`);
    }
    return normalized;
  }
  const s = String(urlOrRepo || '').trim();
  if (isSkillsShUrl(s)) {
    return 'skills.sh';
  }
  if (s.includes('registry.json') || s.includes('/r/') || s.endsWith('/r') || s.includes('shadcn')) {
    return 'shadcn';
  }
  if (GITHUB_REPO_RE.test(s)) {
    return 'claude-skills';
  }
  if (s.startsWith('http://') || s.startsWith('https://')) {
    if (s.includes('github.com')) return 'github';
    return 'shadcn';
  }
  return 'claude-skills';
}

export function marketplaceList(opts = {}) {
  const cfg = readConfig(opts.env || process.env);
  return {
    command: 'marketplace',
    action: 'list',
    count: cfg.marketplaces.length,
    marketplaces: cfg.marketplaces,
  };
}

export function marketplaceAdd(name, urlOrRepo, opts = {}) {
  if (!name || !urlOrRepo) {
    throw new Error('Usage: stack marketplace add <name> <url-or-repo> [--type claude-skills|shadcn|github|skills.sh]');
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(String(urlOrRepo)) && !/^https?:\/\/github\.com\//i.test(String(urlOrRepo))) {
    assertSecureUrl(urlOrRepo);
  }
  const type = inferMarketplaceType(urlOrRepo, opts.type);
  const normalizedSource =
    type === 'skills.sh' && !/^https?:\/\//i.test(String(urlOrRepo).trim())
      ? `https://${String(urlOrRepo).trim()}`
      : urlOrRepo;
  const entry = { name, source: normalizedSource, type };
  const next = updateConfig((cfg) => {
    const list = (cfg.marketplaces || []).filter((m) => m.name !== name);
    list.push(entry);
    list.sort((a, b) => a.name.localeCompare(b.name));
    return { ...cfg, marketplaces: list };
  }, opts.env || process.env);

  return {
    command: 'marketplace',
    action: 'add',
    marketplace: entry,
    count: next.marketplaces.length,
  };
}

export function marketplaceRemove(name, opts = {}) {
  if (!name) {
    throw new Error('Usage: stack marketplace remove <name>');
  }
  let removed = false;
  const next = updateConfig((cfg) => {
    const before = cfg.marketplaces || [];
    const filtered = before.filter((m) => m.name !== name);
    removed = filtered.length !== before.length;
    return { ...cfg, marketplaces: filtered };
  }, opts.env || process.env);

  if (!removed) {
    throw new Error(`Marketplace not found: ${name}`);
  }
  return {
    command: 'marketplace',
    action: 'remove',
    removed: name,
    count: next.marketplaces.length,
  };
}

/**
 * Parse Anthropic `.claude-plugin/marketplace.json` format into normalized skill entries.
 */
export function parseClaudeMarketplaceJson(json, repoOrBase = '') {
  if (!json || typeof json !== 'object') return [];
  const items = [];
  const plugins = Array.isArray(json.plugins) ? json.plugins : [];

  for (const plugin of plugins) {
    if (!plugin || typeof plugin !== 'object') continue;
    let pluginRepo = repoOrBase;
    let pluginSource = '';
    let isExternalObjectSource = false;

    if (typeof plugin.source === 'string') {
      pluginSource = plugin.source.replace(/^\.\//, '').replace(/\/+$/, '');
      if (pluginSource === '.') pluginSource = '';
    } else if (plugin.source && typeof plugin.source === 'object') {
      isExternalObjectSource = true;
      if (typeof plugin.source.repo === 'string' && plugin.source.repo.trim()) {
        pluginRepo = plugin.source.repo.trim();
      }
      if (typeof plugin.source.path === 'string') {
        pluginSource = plugin.source.path.replace(/^\.\//, '').replace(/\/+$/, '');
        if (pluginSource === '.') pluginSource = '';
      }
    }

    const skills = Array.isArray(plugin.skills) ? plugin.skills : [];

    if (skills.length > 0) {
      for (const skillPath of skills) {
        const cleanSkill = String(skillPath).replace(/^\.\//, '').replace(/\/+$/, '');
        const fullRel = pluginSource && !cleanSkill.startsWith(pluginSource)
          ? `${pluginSource}/${cleanSkill}`
          : cleanSkill;
        const skillName = path.posix.basename(fullRel);
        items.push({
          id: `skill/${skillName}`,
          kind: 'skill',
          name: skillName,
          plugin: plugin.name || null,
          summary: String(plugin.description || ''),
          repoPath: fullRel,
          source: pluginRepo,
          format: 'claude-marketplace',
        });
      }
    } else if (plugin.name) {
      items.push({
        id: `skill/${plugin.name}`,
        kind: 'skill',
        name: String(plugin.name),
        plugin: String(plugin.name),
        summary: String(plugin.description || ''),
        repoPath: pluginSource || (isExternalObjectSource ? '' : `skills/${plugin.name}`),
        source: pluginRepo,
        format: 'claude-marketplace',
        _needsDiscovery: true,
        _pluginSource: pluginSource,
      });
    }
  }
  return items;
}

/**
 * Parse GitHub git tree / directory listing for `skills/<name>/SKILL.md` entries.
 */
export function parseGitHubSkillsTree(treeItems, repo = '') {
  const list = Array.isArray(treeItems) ? treeItems : [];
  const seen = new Set();
  const out = [];

  for (const item of list) {
    const p = typeof item === 'string' ? item : item?.path;
    if (!p || typeof p !== 'string') continue;
    const match = p.match(/^skills\/([^/]+)\/SKILL\.md$/i);
    if (!match) continue;
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({
      id: `skill/${name}`,
      kind: 'skill',
      name,
      summary: '',
      repoPath: `skills/${name}`,
      source: repo,
      format: 'github-skills',
    });
  }

  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/**
 * Parse Vercel `skills.sh` leaderboard or search JSON into normalized skill entries.
 */
export function parseSkillsShJson(json, baseUrl = 'https://skills.sh') {
  const rawList = Array.isArray(json)
    ? json
    : json && typeof json === 'object'
      ? (Array.isArray(json.skills) ? json.skills : (Array.isArray(json.data) ? json.data : []))
      : [];
  const origin = parseSkillsShSourceUrl(baseUrl).baseUrl;
  const seen = new Set();
  const out = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    let upstream = typeof entry.source === 'string' ? entry.source.trim() : '';
    let skillId = typeof entry.skillId === 'string'
      ? entry.skillId.trim()
      : (typeof entry.slug === 'string' ? entry.slug.trim() : (typeof entry.name === 'string' ? entry.name.trim() : ''));
    const rawId = typeof entry.id === 'string' ? entry.id.trim() : '';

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

    if (!upstream || !skillId || !SAFE_ITEM_NAME_RE.test(skillId) || skillId === '.' || skillId === '..') {
      continue;
    }

    const isGh = GITHUB_REPO_RE.test(upstream);
    const isWellKnown = !isGh && WELL_KNOWN_HOST_RE.test(upstream);
    if (!isGh && !isWellKnown) continue;

    const cleanUpstream = isGh ? upstream : upstream.toLowerCase();
    const installRef = `${cleanUpstream}/${skillId}`;
    if (seen.has(installRef)) continue;
    seen.add(installRef);

    const installs = typeof entry.installs === 'number' && Number.isFinite(entry.installs) && entry.installs > 0
      ? Math.floor(entry.installs)
      : undefined;

    out.push({
      id: `skill/${skillId}`,
      kind: 'skill',
      name: skillId,
      title: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : skillId,
      summary: typeof entry.description === 'string' ? entry.description.trim() : '',
      source: cleanUpstream,
      installRef,
      installs,
      isOfficial: entry.isOfficial === true,
      homepage: isGh ? `${origin}/${cleanUpstream}/${skillId}` : `${origin}/site/${cleanUpstream}/${skillId}`,
      format: 'skills.sh',
    });
  }

  return out;
}

/**
 * Parse shadcn/ui `registry.json` format into normalized component entries.
 */
export function parseShadcnRegistryJson(json, baseUrl = '') {
  if (!json || typeof json !== 'object') return [];
  const rawItems = Array.isArray(json.items)
    ? json.items
    : Array.isArray(json)
      ? json
      : [];

  return rawItems
    .filter((item) => item && typeof item === 'object' && item.name)
    .map((item) => ({
      id: `component/${item.name}`,
      kind: 'component',
      name: String(item.name),
      title: String(item.title || item.name),
      summary: String(item.description || ''),
      type: String(item.type || 'registry:ui'),
      dependencies: Array.isArray(item.dependencies) ? item.dependencies.map(String) : [],
      registryDependencies: Array.isArray(item.registryDependencies)
        ? item.registryDependencies.map(String)
        : [],
      files: Array.isArray(item.files) ? item.files : [],
      source: baseUrl,
      format: 'shadcn',
    }));
}

/**
 * Parse a single shadcn/ui item JSON (`<base>/r/<name>.json`).
 */
export function parseShadcnItemJson(json) {
  if (!json || typeof json !== 'object' || !json.name) {
    throw new Error('Invalid shadcn registry item JSON: missing "name"');
  }
  const safeName = validateItemName(String(json.name), 'shadcn item name');
  const files = Array.isArray(json.files)
    ? json.files
        .filter((f) => f && typeof f === 'object' && (f.path || f.target))
        .map((f) => ({
          path: String(f.target || path.posix.basename(String(f.path))),
          rawPath: f.path !== undefined ? String(f.path) : null,
          rawTarget: f.target !== undefined ? String(f.target) : null,
          originalPath: String(f.path || f.target),
          content: typeof f.content === 'string' ? f.content : '',
          type: String(f.type || json.type || 'registry:ui'),
        }))
    : [];

  return {
    name: safeName,
    kind: 'component',
    type: String(json.type || 'registry:ui'),
    title: String(json.title || safeName),
    summary: String(json.description || ''),
    dependencies: Array.isArray(json.dependencies) ? json.dependencies.map(String) : [],
    registryDependencies: Array.isArray(json.registryDependencies)
      ? json.registryDependencies.map(String)
      : [],
    files,
  };
}

export const FETCH_TIMEOUT_MS = 15000;
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const GITHUB_TOKEN_HOSTS = new Set(['api.github.com', 'raw.githubusercontent.com']);

/**
 * Only `https://` URLs may be fetched. Plain `http://` is allowed solely for
 * loopback hosts (local registries and tests).
 */
export function assertSecureUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
  if (parsed.protocol === 'https:') return parsed;
  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname)) return parsed;
  const err = new Error(`Refusing insecure URL ${parsed.origin}: only https:// is allowed (http:// only for localhost).`);
  err.insecureUrl = true;
  err.exitCode = 2;
  throw err;
}

function githubToken(env) {
  const t = (env && (env.GITHUB_TOKEN || env.GH_TOKEN)) || '';
  return String(t).trim() || null;
}

async function readBodyCapped(res, url, maxBytes) {
  const lenHeader = typeof res.headers?.get === 'function' ? res.headers.get('content-length') : null;
  if (lenHeader && Number(lenHeader) > maxBytes) {
    throw new Error(`Response from ${url} exceeds ${maxBytes} bytes`);
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        throw new Error(`Response from ${url} exceeds ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  }
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`Response from ${url} exceeds ${maxBytes} bytes`);
  }
  return text;
}

/**
 * `net` is `{ fetchImpl?, env? }`. Enforces https, a 15 s timeout, a 10 MB
 * body cap, and sends `GITHUB_TOKEN` (or `GH_TOKEN`) only to GitHub hosts.
 */
async function defaultFetchText(url, net = {}) {
  const fn = net.fetchImpl || globalThis.fetch;
  if (typeof fn !== 'function') {
    throw new Error('Global fetch is not available in this Node runtime.');
  }
  const parsed = assertSecureUrl(url);
  const headers = {
    'User-Agent': 'escacs-stack-cli',
    Accept: 'application/json, text/plain, */*',
  };
  const token = githubToken(net.env || process.env);
  if (token && parsed.protocol === 'https:' && GITHUB_TOKEN_HOSTS.has(parsed.hostname)) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fn(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(net.timeoutMs || FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  if (res.url && res.url !== url) {
    // A redirect must not downgrade to plain http.
    assertSecureUrl(res.url);
  }
  return await readBodyCapped(res, url, net.maxBytes || MAX_RESPONSE_BYTES);
}

async function fetchJsonSafe(url, net) {
  try {
    const text = await defaultFetchText(url, net);
    return JSON.parse(text);
  } catch (err) {
    if (err && err.insecureUrl) throw err;
    return null;
  }
}

async function fetchGitHubTreeCached(repo, net, cache) {
  if (cache.has(repo)) return cache.get(repo);
  for (const branch of ['main', 'master']) {
    const treeUrl = `https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`;
    const treeJson = await fetchJsonSafe(treeUrl, net);
    if (treeJson && Array.isArray(treeJson.tree)) {
      cache.set(repo, treeJson.tree);
      return treeJson.tree;
    }
  }
  cache.set(repo, null);
  return null;
}

async function expandClaudeMarketplaceItems(rawItems, net) {
  const treeCache = new Map();
  const expanded = [];

  for (const item of rawItems) {
    if (!item._needsDiscovery) {
      expanded.push(item);
      continue;
    }

    const { _needsDiscovery, _pluginSource, ...cleanItem } = item;
    const isGitHubRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(cleanItem.source || ''));
    if (!isGitHubRepo) {
      expanded.push(cleanItem);
      continue;
    }

    const tree = await fetchGitHubTreeCached(cleanItem.source, net, treeCache);
    if (!tree) {
      expanded.push(cleanItem);
      continue;
    }

    const prefix = _pluginSource ? `${_pluginSource}/` : '';
    const discovered = [];
    const seen = new Set();

    for (const node of tree) {
      const p = typeof node === 'string' ? node : node?.path;
      if (!p || typeof p !== 'string') continue;

      if (prefix && !p.startsWith(prefix)) continue;
      const rel = prefix ? p.slice(prefix.length) : p;

      const nestedMatch = rel.match(/^skills\/([^/]+)\/SKILL\.md$/i);
      if (nestedMatch) {
        const sName = nestedMatch[1];
        if (!seen.has(sName)) {
          seen.add(sName);
          discovered.push({
            id: `skill/${sName}`,
            kind: 'skill',
            name: sName,
            plugin: cleanItem.plugin,
            summary: cleanItem.summary,
            repoPath: `${prefix}skills/${sName}`,
            source: cleanItem.source,
            format: 'claude-marketplace',
          });
        }
        continue;
      }

      if (/^SKILL\.md$/i.test(rel)) {
        if (!seen.has(cleanItem.name)) {
          seen.add(cleanItem.name);
          discovered.push({
            ...cleanItem,
            repoPath: _pluginSource,
          });
        }
      }
    }

    if (discovered.length > 0) {
      expanded.push(...discovered);
    } else {
      expanded.push(cleanItem);
    }
  }

  return expanded;
}

export async function fetchMarketplaceCatalog(marketplace, opts = {}) {
  const net = { fetchImpl: opts.fetchImpl, env: opts.env || process.env };
  const source = String(marketplace.source || '').trim();
  const type = marketplace.type || inferMarketplaceType(source);

  if (type === 'skills.sh') {
    const query = String(opts.query || '').trim();
    if (query.length >= 2) {
      const searchUrl = skillsShSearchUrl(source, query, opts.limit || 50);
      if (searchUrl) {
        const searchJson = await fetchJsonSafe(searchUrl, net);
        if (searchJson) {
          return parseSkillsShJson(searchJson, source);
        }
      }
    }
    const catalogUrl = skillsShCatalogUrl(source, opts.page ?? 0);
    const json = await fetchJsonSafe(catalogUrl, net);
    if (!json) {
      throw new Error(`Could not fetch skills.sh directory from ${catalogUrl}`);
    }
    return parseSkillsShJson(json, source);
  }

  if (type === 'shadcn') {
    const cleanBase = source.replace(/\/+$/, '');
    const registryUrl = cleanBase.endsWith('.json') ? cleanBase : `${cleanBase}/registry.json`;
    const json = await fetchJsonSafe(registryUrl, net);
    if (!json) {
      throw new Error(`Could not fetch shadcn registry from ${registryUrl}`);
    }
    return parseShadcnRegistryJson(json, cleanBase.replace(/\/registry\.json$/, ''));
  }

  // GitHub / Claude Skills marketplace
  const repoMatch = source.match(/^(?:https?:\/\/github\.com\/)?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git|\/)?$/);
  if (repoMatch) {
    const repo = repoMatch[1];
    // 1. Try .claude-plugin/marketplace.json on main / master
    for (const branch of ['main', 'master']) {
      const mUrl = `https://raw.githubusercontent.com/${repo}/${branch}/.claude-plugin/marketplace.json`;
      const mJson = await fetchJsonSafe(mUrl, net);
      if (mJson) {
        return await expandClaudeMarketplaceItems(parseClaudeMarketplaceJson(mJson, repo), net);
      }
    }
    // 2. Fallback to GitHub tree API for skills/*/SKILL.md
    for (const branch of ['main', 'master']) {
      const treeUrl = `https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`;
      const treeJson = await fetchJsonSafe(treeUrl, net);
      if (treeJson && Array.isArray(treeJson.tree)) {
        return parseGitHubSkillsTree(treeJson.tree, repo);
      }
    }
    throw new Error(`Could not discover skills in GitHub repository ${repo}`);
  }

  // Direct JSON URL
  const direct = await fetchJsonSafe(source, net);
  if (direct) {
    if (Array.isArray(direct.plugins)) {
      return await expandClaudeMarketplaceItems(parseClaudeMarketplaceJson(direct, source), net);
    }
    if (Array.isArray(direct.skills)) return parseSkillsShJson(direct, source);
    if (Array.isArray(direct.items)) return parseShadcnRegistryJson(direct, source);
  }
  throw new Error(`Unsupported marketplace source: ${source}`);
}

export async function marketplaceSearch(query, opts = {}) {
  const cfg = readConfig(opts.env || process.env);
  const q = String(query || '').trim().toLowerCase();
  const targets = opts.marketplace
    ? cfg.marketplaces.filter((m) => m.name === opts.marketplace)
    : cfg.marketplaces;

  const results = [];
  const errors = [];

  for (const m of targets) {
    try {
      const mType = m.type || inferMarketplaceType(m.source);
      const isRemoteSkillsShSearch = mType === 'skills.sh' && q.length >= 2;
      const items = await fetchMarketplaceCatalog(m, { ...opts, query: isRemoteSkillsShSearch ? query : undefined });
      for (const item of items) {
        if (isRemoteSkillsShSearch) {
          results.push({ ...item, marketplace: m.name });
          continue;
        }
        const hay = [item.id, item.name, item.summary, item.title || '', item.source || '', item.installRef || '', m.name]
          .join(' ')
          .toLowerCase();
        if (!q || hay.includes(q)) {
          results.push({ ...item, marketplace: m.name });
        }
      }
    } catch (err) {
      errors.push({ marketplace: m.name, error: err.message });
    }
  }

  return {
    command: 'marketplace',
    action: 'search',
    query: String(query || ''),
    count: results.length,
    results,
    errors,
  };
}

/**
 * Fetch and parse a skill or component from a marketplace source without writing files.
 * Reused by `marketplaceInstall` and `repoCurate`.
 */
export async function fetchMarketplaceItem(source, opts = {}) {
  if (!source) {
    throw new Error('Marketplace source is required.');
  }
  const net = { fetchImpl: opts.fetchImpl, env: opts.env || process.env };
  const cfg = readConfig(opts.env || process.env);

  let resolvedKind = 'skill';
  let entryName = '';
  let entryId = '';
  let entrySummary = '';
  let entryTags = [];
  let marketplaceName = null;
  let provenanceSource = source;
  let filesToWrite = []; // [{ rel, rawPath, rawTarget, content }]
  let dependencies = [];
  let registryDependencies = [];

  // Case 1: Named marketplace ref `<marketplace>:<item>`
  const colonMatch = source.match(/^([A-Za-z0-9_.-]+):(.+)$/);
  if (colonMatch && !source.startsWith('http://') && !source.startsWith('https://')) {
    const [, mName, itemName] = colonMatch;
    const market = cfg.marketplaces.find((m) => m.name === mName);
    if (!market) {
      throw new Error(`Unknown marketplace "${mName}". Run \`stack marketplace list\` to see configured marketplaces.`);
    }
    marketplaceName = mName;
    if (market.type === 'skills.sh') {
      const ref = itemName.trim();
      let upstream = '';
      let skillName = '';

      const atMatch = ref.match(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([^/\s]+)$/);
      if (atMatch) {
        upstream = atMatch[1];
        skillName = validateItemName(atMatch[2], 'skill name');
      } else {
        const parts = ref.split('/').filter(Boolean);
        if (parts.length >= 3 && GITHUB_REPO_RE.test(`${parts[0]}/${parts[1]}`)) {
          upstream = `${parts[0]}/${parts[1]}`;
          skillName = validateItemName(parts[parts.length - 1], 'skill name');
        } else if (parts.length === 2 && WELL_KNOWN_HOST_RE.test(parts[0])) {
          upstream = parts[0].toLowerCase();
          skillName = validateItemName(parts[1], 'skill name');
        } else {
          // Bare skill name: search skills.sh (or fall back to leaderboard) to locate the skill.
          const candidates = ref.length >= 2
            ? await fetchMarketplaceCatalog(market, { ...opts, query: ref, limit: 20 })
            : await fetchMarketplaceCatalog(market, opts);
          let found = candidates.find(
            (i) => i.name === ref || i.id === ref || i.installRef === ref,
          );
          if (!found && ref.length >= 2) {
            const leaderboard = await fetchMarketplaceCatalog(market, { ...opts, query: undefined });
            found = leaderboard.find(
              (i) => i.name === ref || i.id === ref || i.installRef === ref,
            );
          }
          if (!found) {
            throw new Error(`Item "${itemName}" not found in marketplace "${mName}"`);
          }
          upstream = found.source;
          skillName = validateItemName(found.name, 'skill name');
        }
      }

      const skillText = GITHUB_REPO_RE.test(upstream)
        ? await fetchGitHubSkillMd(upstream, `skills/${skillName}`, net, { skillName })
        : await fetchWellKnownSkillMd(upstream, skillName, net);
      const fm = parseFrontmatter(skillText).data;
      if (fm.name !== undefined && fm.name !== '') {
        validateItemName(String(fm.name), 'SKILL.md frontmatter name');
      }
      resolvedKind = 'skill';
      entryName = skillName;
      entryId = `skill/${skillName}`;
      entrySummary = String(fm.description || fm.summary || '').trim();
      entryTags = Array.isArray(fm.tags) ? fm.tags.map(String) : [];
      provenanceSource = `marketplace:${mName}:${upstream}/${skillName}`;
      filesToWrite = [{ rel: 'SKILL.md', content: skillText }];
    } else if (market.type === 'shadcn') {
      const base = market.source.replace(/\/+$/, '').replace(/\/registry\.json$/, '');
      const cleanItemName = validateItemName(itemName.replace(/\.json$/, ''), 'shadcn item name');
      const itemUrl = `${base}/${cleanItemName}.json`;
      const raw = JSON.parse(await defaultFetchText(itemUrl, net));
      const parsed = parseShadcnItemJson(raw);
      resolvedKind = 'component';
      entryName = parsed.name;
      entryId = `component/${parsed.name}`;
      entrySummary = parsed.summary || '';
      provenanceSource = `marketplace:${mName}:${parsed.name}`;
      filesToWrite = parsed.files.map((f) => ({
        rel: f.path,
        rawPath: f.rawPath,
        rawTarget: f.rawTarget,
        content: f.content,
      }));
      dependencies = parsed.dependencies;
      registryDependencies = parsed.registryDependencies;
    } else {
      const catalog = await fetchMarketplaceCatalog(market, opts);
      const found = catalog.find((i) => i.name === itemName || i.id === itemName);
      if (!found) {
        throw new Error(`Item "${itemName}" not found in marketplace "${mName}"`);
      }
      validateItemName(found.name, 'skill name');
      const repo = found.source;
      const skillText = await fetchGitHubSkillMd(repo, found.repoPath, net, { skillName: found.name });
      const fm = parseFrontmatter(skillText).data;
      if (fm.name !== undefined && fm.name !== '') {
        validateItemName(String(fm.name), 'SKILL.md frontmatter name');
      }
      resolvedKind = 'skill';
      entryName = found.name;
      entryId = `skill/${found.name}`;
      entrySummary = String(fm.description || fm.summary || found.summary || '').trim();
      entryTags = Array.isArray(fm.tags) ? fm.tags.map(String) : [];
      provenanceSource = `marketplace:${mName}:${found.name}`;
      filesToWrite = [{ rel: 'SKILL.md', content: skillText }];
    }
  } else if (source.startsWith('http://') || source.startsWith('https://')) {
    assertSecureUrl(source);
    const skillsShRef = parseSkillsShSkillUrl(source);
    if (skillsShRef) {
      entryName = skillsShRef.skillName;
      const skillText = skillsShRef.kind === 'github'
        ? await fetchGitHubSkillMd(skillsShRef.repo, `skills/${skillsShRef.subpath || entryName}`, net, { skillName: entryName })
        : await fetchWellKnownSkillMd(skillsShRef.host, entryName, net);
      const fm = parseFrontmatter(skillText).data;
      if (fm.name !== undefined && fm.name !== '') {
        validateItemName(String(fm.name), 'SKILL.md frontmatter name');
      }
      resolvedKind = 'skill';
      entryId = `skill/${entryName}`;
      entrySummary = String(fm.description || fm.summary || '').trim();
      entryTags = Array.isArray(fm.tags) ? fm.tags.map(String) : [];
      marketplaceName = 'skills.sh';
      provenanceSource = skillsShRef.kind === 'github'
        ? `skills.sh:${skillsShRef.repo}/${entryName}`
        : `skills.sh:site/${skillsShRef.host}/${entryName}`;
      filesToWrite = [{ rel: 'SKILL.md', content: skillText }];
    } else {
      // Case 2: Direct URL (either shadcn JSON or raw SKILL.md)
      let text;
      try {
        text = await defaultFetchText(source, net);
      } catch (err) {
        const wkMatch = source.match(/^(https:\/\/[^/]+)\/\.well-known\/skills\/([^/]+)\/SKILL\.md$/i);
        if (wkMatch) {
          text = await defaultFetchText(`${wkMatch[1]}/.well-known/agent-skills/${wkMatch[2]}/SKILL.md`, net);
        } else {
          throw err;
        }
      }
      if (source.endsWith('.json')) {
        const parsed = parseShadcnItemJson(JSON.parse(text));
        resolvedKind = 'component';
        entryName = parsed.name;
        entryId = `component/${parsed.name}`;
        entrySummary = parsed.summary || '';
        marketplaceName = 'shadcn';
        provenanceSource = source;
        filesToWrite = parsed.files.map((f) => ({
          rel: f.path,
          rawPath: f.rawPath,
          rawTarget: f.rawTarget,
          content: f.content,
        }));
        dependencies = parsed.dependencies;
        registryDependencies = parsed.registryDependencies;
      } else {
        const fm = parseFrontmatter(text).data;
        const urlPath = new URL(source).pathname;
        const parentName = path.posix.basename(path.posix.dirname(urlPath));
        const rawName = fm.name !== undefined && fm.name !== ''
          ? String(fm.name)
          : (parentName && parentName !== '/' ? parentName : 'imported-skill');
        entryName = validateItemName(rawName, 'skill name');
        resolvedKind = 'skill';
        entryId = `skill/${entryName}`;
        entrySummary = String(fm.description || fm.summary || '').trim();
        entryTags = Array.isArray(fm.tags) ? fm.tags.map(String) : [];
        marketplaceName = 'url';
        provenanceSource = source;
        filesToWrite = [{ rel: 'SKILL.md', content: text }];
      }
    }
  } else {
    // Case 3: GitHub `owner/repo@skill` (skills.sh CLI syntax) or `owner/repo/skill`
    const atSkillMatch = source.match(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([^/\s]+)$/);
    let repo;
    let skillName;
    if (atSkillMatch) {
      repo = atSkillMatch[1];
      skillName = atSkillMatch[2];
    } else {
      const parts = source.split('/').filter(Boolean);
      if (parts.length < 2) {
        throw new Error(`Unsupported marketplace install source: ${source}`);
      }
      repo = `${parts[0]}/${parts[1]}`;
      skillName = parts.length >= 3 ? parts.slice(2).join('/') : null;
    }
    if (!skillName) {
      throw new Error(`Specify a skill name, e.g. \`${repo}/<skill-name>\` or add it via \`stack marketplace add\`.`);
    }
    entryName = validateItemName(path.posix.basename(skillName), 'skill name');
    const skillText = await fetchGitHubSkillMd(repo, `skills/${skillName}`, net, { skillName: entryName });
    const fm = parseFrontmatter(skillText).data;
    if (fm.name !== undefined && fm.name !== '') {
      validateItemName(String(fm.name), 'SKILL.md frontmatter name');
    }
    resolvedKind = 'skill';
    entryId = `skill/${entryName}`;
    entrySummary = String(fm.description || fm.summary || '').trim();
    entryTags = Array.isArray(fm.tags) ? fm.tags.map(String) : [];
    marketplaceName = atSkillMatch ? 'skills.sh' : 'github';
    provenanceSource = `github:${repo}/${skillName}`;
    filesToWrite = [{ rel: 'SKILL.md', content: skillText }];
  }

  validateItemName(entryName, resolvedKind === 'skill' ? 'skill name' : 'item name');

  return {
    kind: resolvedKind,
    name: entryName,
    id: entryId,
    summary: entrySummary,
    tags: entryTags,
    marketplace: marketplaceName,
    source: provenanceSource,
    files: filesToWrite,
    dependencies,
    registryDependencies,
  };
}

/**
 * Install a skill or component from a marketplace source:
 * - Raw SKILL.md URL (`https://.../SKILL.md`)
 * - Raw shadcn item JSON URL (`https://.../r/button.json`)
 * - Named marketplace reference (`<marketplace>:<item>`)
 * - GitHub `owner/repo` or `owner/repo/skill-name`
 */
export async function marketplaceInstall(source, opts = {}) {
  if (!source) {
    throw new Error('Usage: stack marketplace install <source> [--to <dir>] [--dry-run] [--project <dir>]');
  }
  const absProject = path.resolve(opts.projectDir || process.cwd());
  const dryRun = Boolean(opts.dryRun);

  const fetched = await fetchMarketplaceItem(source, opts);
  const {
    kind: resolvedKind,
    name: entryName,
    id: entryId,
    source: provenanceSource,
    files: filesToWrite,
    dependencies,
    registryDependencies,
  } = fetched;

  const rawDestRel = opts.to !== undefined && opts.to !== null
    ? opts.to
    : (resolvedKind === 'skill' ? `.agents/skills/${entryName}` : `src/components/${entryName}`);
  const destBase = joinInside(absProject, rawDestRel);
  const destRel = rawDestRel.replace(/\/+$/, '');

  // Validate every remote file path / target strictly inside absProject before writing (even on dry-run)
  const validatedFiles = filesToWrite.map((f) => {
    if (f.rawTarget !== undefined && f.rawTarget !== null) {
      joinInside(absProject, f.rawTarget);
    }
    if (f.rawPath !== undefined && f.rawPath !== null) {
      joinInside(absProject, f.rawPath);
    }
    joinInside(destBase, f.rel);
    const targetFull = joinInside(absProject, `${destRel}/${f.rel}`);
    return { ...f, targetFull };
  });

  const writtenFiles = validatedFiles.map((f) => f.rel);
  let gitignore = 'unchanged';

  if (!dryRun) {
    fs.mkdirSync(absProject, { recursive: true });
    const hashes = {};
    for (const f of validatedFiles) {
      const targetFull = joinInside(absProject, `${destRel}/${f.rel}`);
      fs.mkdirSync(path.dirname(targetFull), { recursive: true });
      fs.writeFileSync(targetFull, f.content, 'utf8');
      hashes[f.rel] = sha256(Buffer.from(f.content, 'utf8'));
    }

    if (resolvedKind === 'skill') {
      ensureSkillSymlink(absProject, entryName, destRel);
    }

    const manifest = readProjectManifest(absProject);
    const record = {
      id: entryId,
      path: destRel,
      commit: '',
      source: provenanceSource,
      files: writtenFiles,
      hashes,
    };
    const idx = manifest.imports.findIndex((i) => i.id === entryId);
    if (idx !== -1) manifest.imports[idx] = record;
    else manifest.imports.push(record);

    writeProjectManifest(absProject, manifest);

    const managedIgnorePaths = manifest.imports
      .filter((i) => i.id.startsWith('skill/'))
      .map((i) => `.claude/skills/${i.id.split('/').slice(1).join('/')}`);
    gitignore = updateGitignoreManagedBlock(absProject, managedIgnorePaths);
    updateAgentDocsSnippet(absProject, manifest.imports);
  }

  return {
    command: 'marketplace',
    action: 'install',
    dryRun,
    id: entryId,
    kind: resolvedKind,
    name: entryName,
    path: destRel,
    source: provenanceSource,
    files: writtenFiles,
    dependencies,
    registryDependencies,
    gitignore,
  };
}

async function fetchWellKnownSkillMd(host, skillName, net) {
  const cleanHost = String(host || '').trim().toLowerCase();
  if (!WELL_KNOWN_HOST_RE.test(cleanHost)) {
    throw new Error(`Invalid well-known skill host "${host}"`);
  }
  const cleanSkill = validateItemName(skillName, 'skill name');
  for (const prefix of ['.well-known/skills', '.well-known/agent-skills']) {
    const url = `https://${cleanHost}/${prefix}/${cleanSkill}/SKILL.md`;
    try {
      return await defaultFetchText(url, net);
    } catch (err) {
      if (err && err.insecureUrl) throw err;
    }
  }
  throw new Error(`Could not fetch well-known SKILL.md for "${cleanSkill}" from ${cleanHost}`);
}

const MAX_FRONTMATTER_PROBES = 25;

async function fetchGitHubSkillMd(repo, repoPath, net, opts = {}) {
  const cleanRel = String(repoPath || '').replace(/^\/+|\/+$/g, '');
  const skillName = opts.skillName || '';
  const targetName = skillName || (cleanRel && !cleanRel.endsWith('SKILL.md') ? path.posix.basename(cleanRel) : '');
  const candidates = [];
  if (!cleanRel) {
    candidates.push('SKILL.md');
    if (skillName) {
      candidates.push(`skills/${skillName}/SKILL.md`);
      candidates.push(`${skillName}/SKILL.md`);
      candidates.push(`.agents/skills/${skillName}/SKILL.md`);
      candidates.push(`.claude/skills/${skillName}/SKILL.md`);
    }
  } else if (cleanRel.endsWith('SKILL.md')) {
    candidates.push(cleanRel);
  } else {
    candidates.push(`${cleanRel}/SKILL.md`);
    if (skillName) {
      candidates.push(`${cleanRel}/skills/${skillName}/SKILL.md`);
      candidates.push(`skills/${skillName}/SKILL.md`);
      candidates.push(`${skillName}/SKILL.md`);
      candidates.push(`.agents/skills/${skillName}/SKILL.md`);
      candidates.push(`.claude/skills/${skillName}/SKILL.md`);
    }
    const base = path.posix.basename(cleanRel);
    candidates.push(`skills/${base}/SKILL.md`);
    candidates.push(`${base}/SKILL.md`);
  }
  const uniqueCandidates = Array.from(new Set(candidates));

  for (const branch of ['main', 'master']) {
    for (const rel of uniqueCandidates) {
      const url = `https://raw.githubusercontent.com/${repo}/${branch}/${rel}`;
      try {
        return await defaultFetchText(url, net);
      } catch (err) {
        if (err && err.insecureUrl) throw err;
        // try next
      }
    }
  }

  // Fallback for nested skill directories (e.g. skills/<category>/<name>/SKILL.md)
  // or frontmatter-aliased folders (e.g. skills/react-best-practices/SKILL.md with
  // frontmatter `name: vercel-react-best-practices`): inspect the repo tree.
  if (targetName) {
    const targetLower = targetName.toLowerCase();
    for (const branch of ['main', 'master']) {
      const treeUrl = `https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`;
      const treeJson = await fetchJsonSafe(treeUrl, net);
      if (!treeJson || !Array.isArray(treeJson.tree)) continue;

      const skillPaths = treeJson.tree
        .filter((node) => node && typeof node.path === 'string' && /(?:^|\/)SKILL\.md$/i.test(node.path))
        .map((node) => node.path);

      // 1. Exact directory match (e.g. skills/productivity/grill-me/SKILL.md).
      const dirMatches = skillPaths
        .filter((p) => path.posix.basename(path.posix.dirname(p)).toLowerCase() === targetLower)
        .sort((a, b) => {
          const aSkills = a.startsWith('skills/') ? 0 : 1;
          const bSkills = b.startsWith('skills/') ? 0 : 1;
          return aSkills - bSkills || a.split('/').length - b.split('/').length || a.localeCompare(b);
        });
      for (const p of dirMatches) {
        try {
          return await defaultFetchText(`https://raw.githubusercontent.com/${repo}/${branch}/${p}`, net);
        } catch (err) {
          if (err && err.insecureUrl) throw err;
        }
      }

      // 2. Frontmatter `name` match, prioritizing folders whose name overlaps targetName.
      const remaining = skillPaths
        .filter((p) => !dirMatches.includes(p))
        .sort((a, b) => {
          const score = (p) => {
            const dir = path.posix.basename(path.posix.dirname(p)).toLowerCase();
            if (dir && dir !== '.' && (targetLower.includes(dir) || dir.includes(targetLower))) return 0;
            if (p.startsWith('skills/')) return 1;
            return 2;
          };
          return score(a) - score(b) || a.split('/').length - b.split('/').length || a.localeCompare(b);
        })
        .slice(0, MAX_FRONTMATTER_PROBES);

      for (const p of remaining) {
        try {
          const text = await defaultFetchText(`https://raw.githubusercontent.com/${repo}/${branch}/${p}`, net);
          const fm = parseFrontmatter(text).data;
          if (typeof fm.name === 'string' && fm.name.trim().toLowerCase() === targetLower) {
            return text;
          }
        } catch (err) {
          if (err && err.insecureUrl) throw err;
        }
      }
    }
  }

  throw new Error(`Could not fetch SKILL.md from ${repo} (${cleanRel || 'root'})`);
}
