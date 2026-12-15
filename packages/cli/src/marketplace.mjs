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

export function validateItemName(name, label = 'item name') {
  if (typeof name !== 'string' || !SAFE_ITEM_NAME_RE.test(name)) {
    throw new Error(`Invalid ${label} "${name}": must match ${SAFE_ITEM_NAME_RE}`);
  }
  return name;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function inferMarketplaceType(urlOrRepo, explicitType) {
  if (explicitType) {
    const valid = ['claude-skills', 'shadcn', 'github'];
    if (!valid.includes(explicitType)) {
      throw new Error(`Invalid marketplace type "${explicitType}". Expected one of: ${valid.join(', ')}`);
    }
    return explicitType;
  }
  const s = String(urlOrRepo || '').trim();
  if (s.includes('registry.json') || s.includes('/r/') || s.endsWith('/r') || s.includes('shadcn')) {
    return 'shadcn';
  }
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(s)) {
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
    throw new Error('Usage: stack marketplace add <name> <url-or-repo> [--type claude-skills|shadcn|github]');
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(String(urlOrRepo)) && !/^https?:\/\/github\.com\//i.test(String(urlOrRepo))) {
    assertSecureUrl(urlOrRepo);
  }
  const type = inferMarketplaceType(urlOrRepo, opts.type);
  const entry = { name, source: urlOrRepo, type };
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
      const items = await fetchMarketplaceCatalog(m, opts);
      for (const item of items) {
        const hay = [item.id, item.name, item.summary, item.title || '', m.name].join(' ').toLowerCase();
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
    if (market.type === 'shadcn') {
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
    // Case 2: Direct URL (either shadcn JSON or raw SKILL.md)
    const text = await defaultFetchText(source, net);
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
  } else {
    // Case 3: GitHub `owner/repo/skill` or `owner/repo`
    const parts = source.split('/').filter(Boolean);
    if (parts.length < 2) {
      throw new Error(`Unsupported marketplace install source: ${source}`);
    }
    const repo = `${parts[0]}/${parts[1]}`;
    const skillName = parts.length >= 3 ? parts.slice(2).join('/') : null;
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
    entryName = entryName;
    entryId = `skill/${entryName}`;
    entrySummary = String(fm.description || fm.summary || '').trim();
    entryTags = Array.isArray(fm.tags) ? fm.tags.map(String) : [];
    marketplaceName = 'github';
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

async function fetchGitHubSkillMd(repo, repoPath, net, opts = {}) {
  const cleanRel = String(repoPath || '').replace(/^\/+|\/+$/g, '');
  const skillName = opts.skillName || '';
  const candidates = [];
  if (!cleanRel) {
    candidates.push('SKILL.md');
    if (skillName) candidates.push(`skills/${skillName}/SKILL.md`);
  } else if (cleanRel.endsWith('SKILL.md')) {
    candidates.push(cleanRel);
  } else {
    candidates.push(`${cleanRel}/SKILL.md`);
    if (skillName) candidates.push(`${cleanRel}/skills/${skillName}/SKILL.md`);
    candidates.push(`skills/${path.posix.basename(cleanRel)}/SKILL.md`);
  }
  const uniqueCandidates = Array.from(new Set(candidates));

  for (const branch of ['main', 'master']) {
    for (const rel of uniqueCandidates) {
      const url = `https://raw.githubusercontent.com/${repo}/${branch}/${rel}`;
      try {
        return await defaultFetchText(url, net);
      } catch {
        // try next
      }
    }
  }
  throw new Error(`Could not fetch SKILL.md from ${repo} (${cleanRel || 'root'})`);
}
