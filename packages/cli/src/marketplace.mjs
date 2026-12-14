import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readConfig, updateConfig } from './config.mjs';
import { parseFrontmatter } from './catalog.mjs';
import {
  ensureSkillSymlink,
  readProjectManifest,
  updateAgentDocsSnippet,
  updateGitignoreManagedBlock,
  writeProjectManifest,
} from './project.mjs';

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
    const pluginSource = typeof plugin.source === 'string' ? plugin.source.replace(/^\.\//, '').replace(/\/+$/, '') : '';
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
          source: repoOrBase,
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
        repoPath: pluginSource || `skills/${plugin.name}`,
        source: repoOrBase,
        format: 'claude-marketplace',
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
  const files = Array.isArray(json.files)
    ? json.files
        .filter((f) => f && typeof f === 'object' && (f.path || f.target))
        .map((f) => ({
          path: String(f.target || path.posix.basename(String(f.path))),
          originalPath: String(f.path || f.target),
          content: typeof f.content === 'string' ? f.content : '',
          type: String(f.type || json.type || 'registry:ui'),
        }))
    : [];

  return {
    name: String(json.name),
    kind: 'component',
    type: String(json.type || 'registry:ui'),
    title: String(json.title || json.name),
    summary: String(json.description || ''),
    dependencies: Array.isArray(json.dependencies) ? json.dependencies.map(String) : [],
    registryDependencies: Array.isArray(json.registryDependencies)
      ? json.registryDependencies.map(String)
      : [],
    files,
  };
}

async function defaultFetchText(url, fetchImpl) {
  const fn = fetchImpl || globalThis.fetch;
  if (typeof fn !== 'function') {
    throw new Error('Global fetch is not available in this Node runtime.');
  }
  const res = await fn(url, {
    headers: {
      'User-Agent': 'escacs-stack-cli',
      Accept: 'application/json, text/plain, */*',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return await res.text();
}

async function fetchJsonSafe(url, fetchImpl) {
  try {
    const text = await defaultFetchText(url, fetchImpl);
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function fetchMarketplaceCatalog(marketplace, opts = {}) {
  const fetchImpl = opts.fetchImpl;
  const source = String(marketplace.source || '').trim();
  const type = marketplace.type || inferMarketplaceType(source);

  if (type === 'shadcn') {
    const cleanBase = source.replace(/\/+$/, '');
    const registryUrl = cleanBase.endsWith('.json') ? cleanBase : `${cleanBase}/registry.json`;
    const json = await fetchJsonSafe(registryUrl, fetchImpl);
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
      const mJson = await fetchJsonSafe(mUrl, fetchImpl);
      if (mJson) {
        return parseClaudeMarketplaceJson(mJson, repo);
      }
    }
    // 2. Fallback to GitHub tree API for skills/*/SKILL.md
    for (const branch of ['main', 'master']) {
      const treeUrl = `https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`;
      const treeJson = await fetchJsonSafe(treeUrl, fetchImpl);
      if (treeJson && Array.isArray(treeJson.tree)) {
        return parseGitHubSkillsTree(treeJson.tree, repo);
      }
    }
    throw new Error(`Could not discover skills in GitHub repository ${repo}`);
  }

  // Direct JSON URL
  const direct = await fetchJsonSafe(source, fetchImpl);
  if (direct) {
    if (Array.isArray(direct.plugins)) return parseClaudeMarketplaceJson(direct, source);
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
  const fetchImpl = opts.fetchImpl;
  const cfg = readConfig(opts.env || process.env);

  let resolvedKind = 'skill';
  let entryName = '';
  let entryId = '';
  let provenanceSource = source;
  let filesToWrite = []; // [{ rel, content }]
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
    if (market.type === 'shadcn') {
      const base = market.source.replace(/\/+$/, '').replace(/\/registry\.json$/, '');
      const itemUrl = `${base}/${itemName.replace(/\.json$/, '')}.json`;
      const raw = JSON.parse(await defaultFetchText(itemUrl, fetchImpl));
      const parsed = parseShadcnItemJson(raw);
      resolvedKind = 'component';
      entryName = parsed.name;
      entryId = `component/${parsed.name}`;
      provenanceSource = `marketplace:${mName}:${parsed.name}`;
      filesToWrite = parsed.files.map((f) => ({ rel: f.path.replace(/^\/+/, ''), content: f.content }));
      dependencies = parsed.dependencies;
      registryDependencies = parsed.registryDependencies;
    } else {
      const catalog = await fetchMarketplaceCatalog(market, opts);
      const found = catalog.find((i) => i.name === itemName || i.id === itemName);
      if (!found) {
        throw new Error(`Item "${itemName}" not found in marketplace "${mName}"`);
      }
      const repo = found.source;
      const skillText = await fetchGitHubSkillMd(repo, found.repoPath, fetchImpl);
      resolvedKind = 'skill';
      entryName = found.name;
      entryId = `skill/${found.name}`;
      provenanceSource = `marketplace:${mName}:${found.name}`;
      filesToWrite = [{ rel: 'SKILL.md', content: skillText }];
    }
  } else if (source.startsWith('http://') || source.startsWith('https://')) {
    // Case 2: Direct URL (either shadcn JSON or raw SKILL.md)
    const text = await defaultFetchText(source, fetchImpl);
    if (source.endsWith('.json')) {
      const parsed = parseShadcnItemJson(JSON.parse(text));
      resolvedKind = 'component';
      entryName = parsed.name;
      entryId = `component/${parsed.name}`;
      provenanceSource = source;
      filesToWrite = parsed.files.map((f) => ({ rel: f.path.replace(/^\/+/, ''), content: f.content }));
      dependencies = parsed.dependencies;
      registryDependencies = parsed.registryDependencies;
    } else {
      const fm = parseFrontmatter(text).data;
      const urlPath = new URL(source).pathname;
      const parentName = path.posix.basename(path.posix.dirname(urlPath));
      entryName = String(fm.name || (parentName && parentName !== '/' ? parentName : 'imported-skill'));
      resolvedKind = 'skill';
      entryId = `skill/${entryName}`;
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
    const skillText = await fetchGitHubSkillMd(repo, `skills/${skillName}`, fetchImpl);
    resolvedKind = 'skill';
    entryName = path.posix.basename(skillName);
    entryId = `skill/${entryName}`;
    provenanceSource = `github:${repo}/${skillName}`;
    filesToWrite = [{ rel: 'SKILL.md', content: skillText }];
  }

  const destRel = (
    opts.to ||
    (resolvedKind === 'skill' ? `.agents/skills/${entryName}` : `src/components/${entryName}`)
  )
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');

  const writtenFiles = filesToWrite.map((f) => f.rel);
  let gitignore = 'unchanged';

  if (!dryRun) {
    fs.mkdirSync(absProject, { recursive: true });
    const hashes = {};
    for (const f of filesToWrite) {
      const targetFull = path.join(absProject, destRel, f.rel);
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

async function fetchGitHubSkillMd(repo, repoPath, fetchImpl) {
  const cleanRel = String(repoPath || '').replace(/^\/+|\/+$/g, '');
  const candidates = cleanRel.endsWith('SKILL.md')
    ? [cleanRel]
    : [`${cleanRel}/SKILL.md`, `skills/${path.posix.basename(cleanRel)}/SKILL.md`];

  for (const branch of ['main', 'master']) {
    for (const rel of candidates) {
      const url = `https://raw.githubusercontent.com/${repo}/${branch}/${rel}`;
      try {
        return await defaultFetchText(url, fetchImpl);
      } catch {
        // try next
      }
    }
  }
  throw new Error(`Could not fetch SKILL.md from ${repo} (${cleanRel})`);
}
