import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runGit } from './config.mjs';
import { parseToml } from './toml.mjs';

export const KIND_TO_DIR = {
  skill: 'skills',
  component: 'components',
  style: 'styles',
  worker: 'workers',
  template: 'templates',
  library: 'libraries',
};

export const DIR_TO_KIND = Object.fromEntries(
  Object.entries(KIND_TO_DIR).map(([k, v]) => [v, k]),
);

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const NOISE_TAGS = new Set(['fixture', 'test', 'wip', 'internal']);

/**
 * Filters out redundant tags (matching entry name, slug, kind, kind-plural)
 * and reserved noise tags (`fixture`, `test`, `wip`, `internal`).
 */
export function cleanTags(tags, { name, id, kind } = {}) {
  if (!Array.isArray(tags)) return [];
  const excluded = new Set(NOISE_TAGS);
  const addExcluded = (val) => {
    if (!val) return;
    const s = String(val).trim().toLowerCase();
    if (s) excluded.add(s);
  };

  addExcluded(name);
  addExcluded(id);
  if (id && String(id).includes('/')) {
    const parts = String(id).split('/');
    addExcluded(parts[0]);
    addExcluded(parts.slice(1).join('/'));
  }
  if (kind) {
    const k = String(kind).trim().toLowerCase();
    addExcluded(k);
    if (KIND_TO_DIR[k]) addExcluded(KIND_TO_DIR[k]);
    addExcluded(`${k}s`);
  }

  const seen = new Set();
  const out = [];
  for (const raw of tags) {
    const t = String(raw ?? '').trim();
    if (!t) continue;
    const lower = t.toLowerCase();
    if (excluded.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    out.push(t);
  }
  return out;
}

/**
 * Returns the path to `<stack>/tools/stack/cli.mjs` if it exists.
 */
export function getDelegatedCliPath(stackPath) {
  if (!stackPath) return null;
  const candidate = path.join(stackPath, 'tools', 'stack', 'cli.mjs');
  return fs.existsSync(candidate) ? candidate : null;
}

/**
 * Checks whether `<stack>/tools/stack/cli.mjs` is a generated `@stack-cli-shim`
 * by reading its first 512 bytes.
 */
export function isStackCliShim(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(512);
      const bytesRead = fs.readSync(fd, buf, 0, 512, 0);
      return buf.subarray(0, bytesRead).toString('utf8').includes('@stack-cli-shim');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/**
 * Delegates a CLI invocation to `<stack>/tools/stack/cli.mjs` if present and not a shim.
 * Returns `{ delegated: false }` when no delegated CLI exists or when it is a `@stack-cli-shim`.
 */
export function tryDelegateToStackCli(stackPath, argv, opts = {}) {
  if (opts.noDelegate) return { delegated: false };
  const cliPath = getDelegatedCliPath(stackPath);
  if (!cliPath || isStackCliShim(cliPath)) return { delegated: false };

  try {
    const stdout = execFileSync(process.execPath, [cliPath, ...argv], {
      cwd: opts.cwd || process.cwd(),
      env: { ...process.env, STACK_DIR: stackPath, ...(opts.env || {}) },
      encoding: 'utf8',
      stdio: ['inherit', 'pipe', 'pipe'],
      timeout: opts.timeout || 30000,
    });
    return { delegated: true, code: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      delegated: true,
      code: typeof err.status === 'number' ? err.status : 1,
      stdout: (err.stdout || '').toString(),
      stderr: (err.stderr || err.message || '').toString(),
    };
  }
}

/**
 * Minimal YAML frontmatter parser for SKILL.md / README.md files.
 */
export function parseFrontmatter(text) {
  const str = String(text || '');
  const match = str.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { data: {}, body: str };

  const yamlText = match[1];
  const body = match[2];
  const data = {};
  const lines = yamlText.split(/\r?\n/);

  let currentArrayKey = null;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (currentArrayKey && /^\s*-\s+/.test(rawLine)) {
      const val = rawLine.replace(/^\s*-\s+/, '').trim().replace(/^["']|["']$/g, '');
      data[currentArrayKey].push(val);
      continue;
    }

    const kv = rawLine.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) {
      currentArrayKey = null;
      continue;
    }
    const key = kv[1];
    let val = kv[2].trim();
    if (!val) {
      data[key] = [];
      currentArrayKey = key;
      continue;
    }
    currentArrayKey = null;

    if (val.startsWith('[') && val.endsWith(']')) {
      data[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else if (val === 'true') {
      data[key] = true;
    } else if (val === 'false') {
      data[key] = false;
    } else {
      data[key] = val.replace(/^["']|["']$/g, '');
    }
  }

  return { data, body };
}

export function walkFiles(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.DS_Store') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      const stat = fs.statSync(full);
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      results.push({ path: rel, fullPath: full, size: stat.size });
    }
  }
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}

function getUncommittedPaths(stackPath) {
  const res = runGit(['status', '--porcelain'], stackPath);
  if (!res.ok) return { isGit: false, dirty: new Set(), untracked: new Set() };
  const dirty = new Set();
  const untracked = new Set();
  for (const line of res.stdout.split('\n')) {
    if (!line.trim()) continue;
    const status = line.slice(0, 2);
    const file = line.slice(3).trim().replace(/^"|"$/g, '');
    dirty.add(file);
    if (status === '??') untracked.add(file);
  }
  return { isGit: true, dirty, untracked };
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function findEntryDoc(entryDir, preferredDoc) {
  const candidates = [
    preferredDoc,
    'SKILL.md',
    'README.md',
    'DOCS.md',
    'index.md',
  ].filter(Boolean);
  for (const c of candidates) {
    const full = path.join(entryDir, c);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return { rel: c, full };
    }
  }
  return null;
}

function defaultUsageForKind(kind) {
  switch (kind) {
    case 'skill': return 'agent-skill';
    case 'component': return 'copy-component';
    case 'style': return 'stylesheet';
    case 'worker': return 'agent-worker';
    case 'template': return 'project-template';
    case 'library': return 'library';
    default: return 'copy';
  }
}

function normalizeEntryFromDir(stackPath, kind, name, entryDir, catalogMeta, gitState) {
  const id = `${kind}/${name}`;
  const manifestJson =
    readJsonSafe(path.join(entryDir, 'manifest.json')) ||
    readJsonSafe(path.join(entryDir, 'entry.json')) ||
    readJsonSafe(path.join(entryDir, 'stack.json')) ||
    {};

  const docInfo = findEntryDoc(entryDir, catalogMeta?.doc || manifestJson.doc);
  let fm = {};
  let docText = null;
  if (docInfo) {
    docText = fs.readFileSync(docInfo.full, 'utf8');
    fm = parseFrontmatter(docText).data;
  }

  const files = walkFiles(entryDir);
  const bytes = files.reduce((sum, f) => sum + f.size, 0);
  const previewFile = files.find((f) => IMAGE_EXTS.has(path.extname(f.path).toLowerCase()));

  const relDir = path.relative(stackPath, entryDir).split(path.sep).join('/');
  let committed = true;
  let hasUncommittedChanges = false;
  if (gitState.isGit) {
    const prefix = relDir + '/';
    for (const d of gitState.dirty) {
      if (d === relDir || d.startsWith(prefix)) {
        hasUncommittedChanges = true;
      }
    }
    // Check if the entire entry is untracked
    const trackedRes = runGit(['ls-files', '--', relDir], stackPath);
    if (trackedRes.ok && !trackedRes.stdout.trim()) {
      committed = false;
    }
  }

  const meta = { ...fm, ...manifestJson, ...(catalogMeta || {}) };
  const summary =
    meta.summary ||
    meta.description ||
    (docText ? extractFirstParagraph(parseFrontmatter(docText).body) : '') ||
    '';

  const entry = {
    id,
    kind,
    name: meta.name || name,
    summary: String(summary).trim(),
    status: meta.status || 'active',
    origin: meta.origin || 'local',
    usage: meta.usage || defaultUsageForKind(kind),
    doc: docInfo ? docInfo.rel : (meta.doc || ''),
    tags: cleanTags(Array.isArray(meta.tags) ? meta.tags.map(String) : [], {
      name: meta.name || name,
      id,
      kind,
    }),
    targets: Array.isArray(meta.targets) ? meta.targets.map(String) : [],
    committed,
    files: files.length,
    bytes,
    preview: previewFile ? `${relDir}/${previewFile.path}` : null,
    _dir: entryDir,
    _relDir: relDir,
    _dirty: hasUncommittedChanges,
    _manifest: meta,
    _fileList: files.map((f) => ({ path: f.path, size: f.size })),
    _docText: docText,
  };

  if (Array.isArray(meta.related) && meta.related.length) entry.related = meta.related.map(String);
  if (Array.isArray(meta.requires) && meta.requires.length) entry.requires = meta.requires.map(String);
  if (meta.payload) entry.payload = String(meta.payload);
  if (meta.source && typeof meta.source === 'object') entry.source = meta.source;
  if (meta.library && typeof meta.library === 'object') entry.library = meta.library;

  return entry;
}

function extractFirstParagraph(md) {
  const lines = String(md || '').split(/\r?\n/);
  const buf = [];
  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      if (buf.length) break;
      continue;
    }
    if (t.startsWith('#')) continue;
    buf.push(t);
  }
  return buf.join(' ').slice(0, 200);
}

function stripInternal(entry) {
  const out = {};
  for (const [k, v] of Object.entries(entry)) {
    if (!k.startsWith('_')) out[k] = v;
  }
  return out;
}

/**
 * Loads all entries from a stack repository (combining `catalog.json` and directory scan).
 */
export function loadCatalog(stackPath) {
  const gitState = getUncommittedPaths(stackPath);
  const catalogJson = readJsonSafe(path.join(stackPath, 'catalog.json'));
  const catalogById = new Map();

  if (catalogJson && Array.isArray(catalogJson.entries)) {
    for (const item of catalogJson.entries) {
      if (item && item.id) {
        catalogById.set(item.id, item);
      }
    }
  }

  const found = new Map();

  // Scan standard kind directories
  for (const [kind, dirName] of Object.entries(KIND_TO_DIR)) {
    const kindDir = path.join(stackPath, dirName);
    if (!fs.existsSync(kindDir) || !fs.statSync(kindDir).isDirectory()) continue;

    const children = fs.readdirSync(kindDir, { withFileTypes: true });
    for (const child of children) {
      if (child.name.startsWith('.')) continue;
      const childPath = path.join(kindDir, child.name);
      if (child.isDirectory()) {
        const id = `${kind}/${child.name}`;
        const entry = normalizeEntryFromDir(
          stackPath,
          kind,
          child.name,
          childPath,
          catalogById.get(id),
          gitState,
        );
        found.set(id, entry);
      }
    }
  }

  // Also include any catalog.json entries whose path exists on disk (e.g., nested components)
  for (const [id, item] of catalogById.entries()) {
    if (found.has(id)) continue;
    const [kind, ...rest] = id.split('/');
    const name = rest.join('/');
    const relDir = item.path || (KIND_TO_DIR[kind] ? `${KIND_TO_DIR[kind]}/${name}` : id);
    const fullDir = path.join(stackPath, relDir);
    if (fs.existsSync(fullDir) && fs.statSync(fullDir).isDirectory()) {
      found.set(id, normalizeEntryFromDir(stackPath, kind, name, fullDir, item, gitState));
    }
  }

  const entries = Array.from(found.values()).sort((a, b) => a.id.localeCompare(b.id));
  const uncommitted = entries.filter((e) => e._dirty || !e.committed).map((e) => e.id);

  return { entries, uncommitted };
}

export function listEntries(stackPath, opts = {}) {
  const { entries, uncommitted } = loadCatalog(stackPath);
  const kind = opts.kind || null;
  const filtered = kind ? entries.filter((e) => e.kind === kind) : entries;
  return {
    command: 'list',
    kind,
    count: filtered.length,
    entries: filtered.map(stripInternal),
    uncommitted: kind ? uncommitted.filter((id) => id.startsWith(`${kind}/`)) : uncommitted,
  };
}

export function searchEntries(stackPath, query, opts = {}) {
  const q = String(query || '').trim().toLowerCase();
  const { entries, uncommitted } = loadCatalog(stackPath);
  const kind = opts.kind || null;
  const filtered = entries.filter((e) => {
    if (kind && e.kind !== kind) return false;
    if (!q) return true;
    const haystack = [
      e.id,
      e.kind,
      e.name,
      e.summary,
      ...(e.tags || []),
      ...(e.targets || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  return {
    command: 'search',
    query: String(query || ''),
    kind,
    count: filtered.length,
    entries: filtered.map(stripInternal),
    uncommitted: filtered.filter((e) => uncommitted.includes(e.id)).map((e) => e.id),
  };
}

export function normalizeEntryId(id) {
  const s = String(id || '').trim();
  const slash = s.indexOf('/');
  if (slash === -1) return s;
  const prefix = s.slice(0, slash);
  const rest = s.slice(slash + 1);
  for (const [singular, plural] of Object.entries(KIND_TO_DIR)) {
    if (prefix === plural) return `${singular}/${rest}`;
  }
  return s;
}

export function findEntry(stackPath, idOrName) {
  const { entries } = loadCatalog(stackPath);
  const norm = normalizeEntryId(idOrName);
  let match = entries.find((e) => e.id === idOrName || e.id === norm);
  if (!match && !idOrName.includes('/')) {
    const byName = entries.filter((e) => e.name === idOrName);
    if (byName.length === 1) match = byName[0];
  }
  return match || null;
}

export function showEntry(stackPath, id) {
  const entry = findEntry(stackPath, id);
  if (!entry) {
    throw new Error(`Entry not found: ${id}`);
  }
  const out = {
    command: 'show',
    id: entry.id,
    committed: entry.committed,
    usage: entry.usage,
    manifest: stripInternal(entry),
    files: entry._fileList,
    doc: entry._docText,
  };
  if (entry.library) out.library = entry.library;
  return out;
}

export function getEntryPath(stackPath, id) {
  const entry = findEntry(stackPath, id);
  if (!entry) {
    throw new Error(`Entry not found: ${id}`);
  }
  return {
    command: 'path',
    id: entry.id,
    path: entry._dir,
    relativePath: entry._relDir,
  };
}

/**
 * Loads all presets from `<stack>/presets/`.
 */
export function loadPresets(stackPath) {
  const presetsDir = path.join(stackPath, 'presets');
  const presets = [];
  if (!fs.existsSync(presetsDir) || !fs.statSync(presetsDir).isDirectory()) {
    return presets;
  }

  for (const item of fs.readdirSync(presetsDir, { withFileTypes: true })) {
    if (item.name.startsWith('.')) continue;
    const full = path.join(presetsDir, item.name);
    let raw = null;
    let name = null;
    let source = null;

    if (item.isFile() && item.name.endsWith('.json')) {
      raw = readJsonSafe(full);
      name = item.name.slice(0, -5);
      source = `presets/${item.name}`;
    } else if (item.isFile() && item.name.endsWith('.toml')) {
      try {
        raw = parseToml(fs.readFileSync(full, 'utf8'));
        name = item.name.slice(0, -5);
        source = `presets/${item.name}`;
      } catch {
        raw = null;
      }
    } else if (item.isDirectory()) {
      const pJson = path.join(full, 'preset.json');
      const pToml = path.join(full, 'preset.toml');
      if (fs.existsSync(pJson)) {
        raw = readJsonSafe(pJson);
        name = item.name;
        source = `presets/${item.name}/preset.json`;
      } else if (fs.existsSync(pToml)) {
        try {
          raw = parseToml(fs.readFileSync(pToml, 'utf8'));
          name = item.name;
          source = `presets/${item.name}/preset.toml`;
        } catch {
          raw = null;
        }
      }
    }

    if (!raw || typeof raw !== 'object') continue;
    const imports = Array.isArray(raw.imports)
      ? raw.imports.map((imp) => {
          if (typeof imp === 'string') return { id: imp, to: null };
          return { id: String(imp.id || ''), to: imp.to ? String(imp.to) : null };
        }).filter((imp) => imp.id)
      : [];

    presets.push({
      name: String(raw.name || name),
      description: String(raw.description || ''),
      source,
      imports,
    });
  }

  presets.sort((a, b) => a.name.localeCompare(b.name));
  return presets;
}

export function listPresets(stackPath) {
  const presets = loadPresets(stackPath);
  return {
    command: 'preset',
    action: 'list',
    count: presets.length,
    presets: presets.map(({ name, description, imports }) => ({ name, description, imports })),
  };
}

export function showPreset(stackPath, name) {
  const presets = loadPresets(stackPath);
  const preset = presets.find((p) => p.name === name);
  if (!preset) {
    throw new Error(`Preset not found: ${name}`);
  }
  return {
    command: 'preset',
    action: 'show',
    preset,
  };
}
