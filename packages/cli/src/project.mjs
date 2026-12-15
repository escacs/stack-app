import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getGitHead, runGit } from './config.mjs';
import { findEntry, loadCatalog, normalizeEntryId, showPreset, walkFiles } from './catalog.mjs';
import { parseStackToml, serializeToml } from './toml.mjs';

const GITIGNORE_START = '# >>> stack managed >>>';
const GITIGNORE_END = '# <<< stack managed <<<';

const DOC_SNIPPET_START = '<!-- stack:managed:start -->';
const DOC_SNIPPET_END = '<!-- stack:managed:end -->';

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

/**
 * Strict path join that ensures `rel` stays strictly inside `root`.
 * Rejects empty strings, NUL bytes, absolute paths, backslashes, `.` / `..` segments,
 * prefix escapes against `realpathSync(root)`, and any existing symlink component
 * under `root` whose target escapes `root`.
 */
export function joinInside(root, rel) {
  if (typeof rel !== 'string' || rel.length === 0) {
    throw new Error('Unsafe path: path must be a non-empty string');
  }
  if (rel.includes('\0')) {
    throw new Error('Unsafe path: NUL byte is not allowed');
  }
  if (rel.includes('\\')) {
    throw new Error(`Unsafe path "${rel}": backslashes are not allowed`);
  }
  if (path.isAbsolute(rel) || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
    throw new Error(`Unsafe path "${rel}": absolute paths are not allowed`);
  }

  const trimmed = rel.replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error(`Unsafe path "${rel}": path must not be empty`);
  }
  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Unsafe path "${rel}": path traversal or empty segments are not allowed`);
    }
  }

  const absRoot = path.resolve(root);
  const realRoot = fs.existsSync(absRoot) ? fs.realpathSync(absRoot) : absRoot;
  const resolved = path.resolve(realRoot, ...segments);
  if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) {
    throw new Error(`Unsafe path "${rel}": escapes root directory`);
  }

  let current = realRoot;
  for (const seg of segments) {
    current = path.join(current, seg);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch (err) {
      if (err && err.code === 'ENOENT') break;
      throw err;
    }
    if (stat.isSymbolicLink()) {
      let targetReal;
      try {
        targetReal = fs.realpathSync(current);
      } catch (err) {
        if (err && err.code === 'ENOENT') {
          const linkTarget = fs.readlinkSync(current);
          targetReal = path.resolve(path.dirname(current), linkTarget);
        } else {
          throw err;
        }
      }
      if (targetReal !== realRoot && !targetReal.startsWith(realRoot + path.sep)) {
        throw new Error(`Unsafe path "${rel}": symlink at "${seg}" escapes root directory`);
      }
      current = targetReal;
    }
  }

  return resolved;
}

export function validateGitRef(ref) {
  if (
    typeof ref !== 'string' ||
    ref.length === 0 ||
    ref.length > 200 ||
    ref.startsWith('-') ||
    ref.includes('\0') ||
    /\s/.test(ref) ||
    ref.includes('..') ||
    ref.includes('@{')
  ) {
    throw new Error(`Invalid git ref: ${ref}`);
  }
  return ref;
}

export function getManifestPath(projectDir) {
  return path.join(projectDir, 'stack.toml');
}

export function readProjectManifest(projectDir) {
  const tomlPath = getManifestPath(projectDir);
  if (fs.existsSync(tomlPath)) {
    return parseStackToml(fs.readFileSync(tomlPath, 'utf8'));
  }
  const legacyPath = path.join(projectDir, 'stack.lock.json');
  if (fs.existsSync(legacyPath)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
      const imports = Array.isArray(legacy.imports)
        ? legacy.imports
        : Object.entries(legacy.imports || {}).map(([id, v]) => ({ id, ...v }));
      return {
        stack: legacy.stack || {},
        imports: imports.map((imp) => ({
          id: String(imp.id || ''),
          path: String(imp.path || ''),
          commit: String(imp.commit || ''),
          source: String(imp.source || 'stack'),
          files: Array.isArray(imp.files) ? imp.files.map(String) : [],
        })),
        _migratedFromLegacy: true,
      };
    } catch {
      // fall through
    }
  }
  return { stack: {}, imports: [] };
}

export function writeProjectManifest(projectDir, manifest) {
  const tomlPath = getManifestPath(projectDir);
  const clean = {
    stack: manifest.stack || {},
    imports: Array.isArray(manifest.imports) ? manifest.imports : [],
  };
  fs.writeFileSync(tomlPath, serializeToml(clean), 'utf8');
}

export function defaultDestForEntry(entry) {
  const safeName = entry.name.replace(/^\/+|\/+$/g, '');
  switch (entry.kind) {
    case 'skill':
      return `.agents/skills/${safeName}`;
    case 'component':
      return `src/components/${safeName}`;
    case 'style':
      return `src/styles/${safeName}`;
    case 'worker':
      return `.agents/workers/${safeName}`;
    case 'template':
      return safeName;
    case 'library':
      return `src/lib/${safeName}`;
    default:
      return `.stack/${entry.kind}/${safeName}`;
  }
}

export function updateGitignoreManagedBlock(projectDir, managedPaths = []) {
  const gitignorePath = path.join(projectDir, '.gitignore');
  const existing = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';

  const uniquePaths = Array.from(new Set(managedPaths.filter(Boolean))).sort();
  const block = uniquePaths.length
    ? [GITIGNORE_START, ...uniquePaths, GITIGNORE_END].join('\n')
    : '';

  let next = existing;
  const startIdx = existing.indexOf(GITIGNORE_START);
  const endIdx = existing.indexOf(GITIGNORE_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx >= startIdx) {
    const before = existing.slice(0, startIdx).replace(/\n+$/, '');
    const after = existing.slice(endIdx + GITIGNORE_END.length).replace(/^\n+/, '');
    const parts = [before, block, after].filter(Boolean);
    next = parts.length ? parts.join('\n\n') + '\n' : '';
  } else if (block) {
    const trimmed = existing.replace(/\n+$/, '');
    next = trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
  } else {
    return 'unchanged';
  }

  if (next === existing) return 'unchanged';
  fs.writeFileSync(gitignorePath, next, 'utf8');
  return 'updated';
}

export function updateAgentDocsSnippet(projectDir, imports) {
  const skillImports = (imports || []).filter((i) => i.id.startsWith('skill/') || i.path.includes('/skills/'));
  const snippetLines = [
    DOC_SNIPPET_START,
    '## Stack Managed Imports',
    '',
    'This project uses `stack` (`stack.toml`) for reusable skills, components, styles, and presets.',
    '- Run `stack status --json` to inspect imported entries.',
    '- Run `stack sync` after switching git branches or worktrees.',
  ];
  if (skillImports.length > 0) {
    snippetLines.push('- Imported skills:');
    for (const imp of skillImports) {
      snippetLines.push(`  - \`${imp.id}\` (\`${imp.path}\`)`);
    }
  }
  snippetLines.push(DOC_SNIPPET_END);
  const block = snippetLines.join('\n');

  const updatedFiles = [];
  for (const filename of ['AGENTS.md', 'CLAUDE.md']) {
    const full = path.join(projectDir, filename);
    if (!fs.existsSync(full)) continue;
    const existing = fs.readFileSync(full, 'utf8');
    let next;
    const startIdx = existing.indexOf(DOC_SNIPPET_START);
    const endIdx = existing.indexOf(DOC_SNIPPET_END);
    if (startIdx !== -1 && endIdx !== -1 && endIdx >= startIdx) {
      const before = existing.slice(0, startIdx).replace(/\n+$/, '');
      const after = existing.slice(endIdx + DOC_SNIPPET_END.length).replace(/^\n+/, '');
      next = [before, block, after].filter(Boolean).join('\n\n') + '\n';
    } else {
      const trimmed = existing.replace(/\n+$/, '');
      next = trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
    }
    if (next !== existing) {
      fs.writeFileSync(full, next, 'utf8');
      updatedFiles.push(filename);
    }
  }
  return updatedFiles;
}

export function ensureSkillSymlink(projectDir, skillName, destRel) {
  if (!destRel.startsWith('.agents/skills/')) return;
  const claudeSkillsDir = joinInside(projectDir, '.claude/skills');
  const linkPath = joinInside(projectDir, `.claude/skills/${skillName}`);
  const targetAbs = joinInside(projectDir, destRel);
  const relTarget = path.relative(claudeSkillsDir, targetAbs);

  try {
    fs.mkdirSync(claudeSkillsDir, { recursive: true });
    if (fs.existsSync(linkPath) || fs.lstatSync(linkPath)) {
      const stat = fs.lstatSync(linkPath);
      if (stat.isSymbolicLink()) {
        fs.unlinkSync(linkPath);
      } else {
        return; // Don't clobber a real directory
      }
    }
  } catch {
    // linkPath does not exist yet
  }

  try {
    fs.symlinkSync(relTarget, linkPath, 'dir');
  } catch {
    // Non-fatal on platforms without symlink permissions
  }
}

function readGitFileAtCommit(stackPath, commit, relPath) {
  if (!commit) return null;
  try {
    validateGitRef(commit);
    return execFileSync('git', ['show', '--end-of-options', `${commit}:${relPath}`], {
      cwd: stackPath,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000,
    });
  } catch {
    return null;
  }
}

function listEntryFilesAtRef(stackPath, ref, relDir) {
  validateGitRef(ref);
  const res = runGit(['ls-tree', '-r', '--name-only', '--end-of-options', ref, '--', relDir], stackPath);
  if (!res.ok || !res.stdout) return null;
  const prefix = relDir.endsWith('/') ? relDir : relDir + '/';
  return res.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((fullRel) => ({
      stackRel: fullRel,
      rel: fullRel.startsWith(prefix) ? fullRel.slice(prefix.length) : path.basename(fullRel),
    }));
}

function getEntryFilesContent(stackPath, entry, ref = null) {
  if (ref) {
    const listed = listEntryFilesAtRef(stackPath, ref, entry._relDir);
    if (!listed || listed.length === 0) {
      throw new Error(`Entry ${entry.id} not found at ref ${ref}`);
    }
    return listed.map((item) => {
      const content = readGitFileAtCommit(stackPath, ref, item.stackRel);
      if (content === null) {
        throw new Error(`Failed to read ${item.stackRel} at ref ${ref}`);
      }
      return { rel: item.rel, content };
    });
  }

  const files = walkFiles(entry._dir);
  return files.map((f) => ({
    rel: f.path,
    content: fs.readFileSync(f.fullPath),
  }));
}

function resolveRefCommit(stackPath, ref) {
  if (ref) {
    validateGitRef(ref);
    const res = runGit(['rev-parse', '--verify', '--end-of-options', ref], stackPath);
    if (!res.ok || !res.stdout) {
      throw new Error(`Invalid git ref: ${ref}`);
    }
    return res.stdout;
  }
  return getGitHead(stackPath) || '';
}

export function initProject(projectDir, opts = {}) {
  const absProject = path.resolve(projectDir || process.cwd());
  fs.mkdirSync(absProject, { recursive: true });

  const tomlPath = getManifestPath(absProject);
  const existed = fs.existsSync(tomlPath);
  const manifest = readProjectManifest(absProject);
  const migrated = Boolean(manifest._migratedFromLegacy && !existed);

  if (!manifest.stack || typeof manifest.stack !== 'object') {
    manifest.stack = {};
  }
  if (opts.stackRepo && !manifest.stack.repo) {
    manifest.stack.repo = opts.stackRepo;
  }

  writeProjectManifest(absProject, manifest);
  const gitignore = updateGitignoreManagedBlock(absProject, []);

  return {
    command: 'init',
    migrated,
    entries: manifest.imports.length,
    gitignore,
    path: tomlPath,
  };
}

export function importEntry(stackPath, projectDir, id, opts = {}) {
  const absProject = path.resolve(projectDir || process.cwd());
  const dryRun = Boolean(opts.dryRun);
  const force = Boolean(opts.force);
  const ref = opts.ref || null;

  const entry = findEntry(stackPath, id);
  if (!entry) {
    throw new Error(`Entry not found in stack: ${id}`);
  }

  const commit = resolveRefCommit(stackPath, ref);
  const manifest = readProjectManifest(absProject);
  const imported = [];
  const already = [];
  const conflicts = [];

  // Build ordered import queue (dependencies first, then target)
  const queue = [];
  const visited = new Set();
  function enqueue(ent, customTo, requiredBy) {
    if (visited.has(ent.id)) return;
    visited.add(ent.id);
    if (Array.isArray(ent.requires)) {
      for (const reqId of ent.requires) {
        const dep = findEntry(stackPath, reqId);
        if (dep) enqueue(dep, null, ent.id);
      }
    }
    queue.push({ entry: ent, to: customTo, requiredBy });
  }
  enqueue(entry, opts.to || null, null);

  for (const item of queue) {
    const existing = manifest.imports.find((i) => i.id === item.entry.id);
    if (existing && !force) {
      already.push(item.entry.id);
      continue;
    }

    const rawDestRel = item.to !== null && item.to !== undefined ? item.to : defaultDestForEntry(item.entry);
    const destBase = joinInside(absProject, rawDestRel);
    const destRel = rawDestRel.replace(/\/+$/, '');
    const files = getEntryFilesContent(stackPath, item.entry, ref);

    // Conflict check
    const entryConflicts = [];
    for (const f of files) {
      joinInside(destBase, f.rel);
      const targetFull = joinInside(absProject, `${destRel}/${f.rel}`);
      if (fs.existsSync(targetFull)) {
        const diskHash = sha256File(targetFull);
        const srcHash = sha256Buffer(f.content);
        if (diskHash !== srcHash) {
          entryConflicts.push(`${destRel}/${f.rel}`);
        }
      }
    }

    if (entryConflicts.length > 0 && !force) {
      conflicts.push(...entryConflicts);
      if (!dryRun) {
        throw new Error(
          `Import conflict for ${item.entry.id}: existing modified files would be overwritten (${entryConflicts.join(', ')}). Re-run with --force to overwrite.`,
        );
      }
      continue;
    }

    const rec = { id: item.entry.id, path: destRel };
    if (item.requiredBy) rec.requiredBy = item.requiredBy;
    imported.push(rec);

    if (!dryRun) {
      const hashes = {};
      const fileList = [];
      for (const f of files) {
        joinInside(destBase, f.rel);
        const targetFull = joinInside(absProject, `${destRel}/${f.rel}`);
        fs.mkdirSync(path.dirname(targetFull), { recursive: true });
        fs.writeFileSync(targetFull, f.content);
        fileList.push(f.rel);
        hashes[f.rel] = sha256Buffer(f.content);
      }

      if (item.entry.kind === 'skill') {
        ensureSkillSymlink(absProject, item.entry.name, destRel);
      }

      const importRecord = {
        id: item.entry.id,
        path: destRel,
        commit,
        source: 'stack',
        files: fileList,
        hashes,
      };
      if (item.requiredBy) importRecord.required_by = item.requiredBy;

      const idx = manifest.imports.findIndex((i) => i.id === item.entry.id);
      if (idx !== -1) manifest.imports[idx] = importRecord;
      else manifest.imports.push(importRecord);
    }
  }

  let gitignore = 'unchanged';
  if (!dryRun && imported.length > 0) {
    writeProjectManifest(absProject, manifest);
    const managedIgnorePaths = manifest.imports
      .filter((i) => i.id.startsWith('skill/'))
      .map((i) => `.claude/skills/${i.id.split('/').slice(1).join('/')}`);
    gitignore = updateGitignoreManagedBlock(absProject, managedIgnorePaths);
    updateAgentDocsSnippet(absProject, manifest.imports);
  }

  if (dryRun) {
    return {
      command: 'import',
      dryRun: true,
      commit,
      imported,
      already,
      conflicts,
      gitignore,
    };
  }

  return {
    command: 'import',
    commit,
    imported,
    already,
    gitignore,
  };
}

function lookupCatalogEntry(catalogById, id) {
  if (!id) return undefined;
  return catalogById.get(id) || catalogById.get(normalizeEntryId(id));
}

function checkImportRow(stackPath, projectDir, imp, catalogById) {
  const entry = lookupCatalogEntry(catalogById, imp.id);
  const isExternal = imp.source && imp.source !== 'stack';
  const gone = !isExternal && !entry;

  const missing = [];
  const local = [];
  const noBaseline = [];
  const upstream = [];

  const destBase = joinInside(projectDir, imp.path);
  const cleanImpPath = imp.path.replace(/\/+$/, '');
  const trackedFiles = Array.isArray(imp.files) ? imp.files : [];
  const storedHashes = imp.hashes && typeof imp.hashes === 'object' ? imp.hashes : {};

  for (const rel of trackedFiles) {
    joinInside(destBase, rel);
    const full = joinInside(projectDir, `${cleanImpPath}/${rel}`);
    if (!fs.existsSync(full)) {
      missing.push(rel);
      continue;
    }

    const diskHash = sha256File(full);
    let baselineHash = storedHashes[rel] || null;
    if (!baselineHash && entry && imp.commit) {
      const origBuf = readGitFileAtCommit(stackPath, imp.commit, `${entry._relDir}/${rel}`);
      if (origBuf) baselineHash = sha256Buffer(origBuf);
    }
    if (!baselineHash && entry) {
      const curSrc = path.join(entry._dir, rel);
      if (fs.existsSync(curSrc)) baselineHash = sha256File(curSrc);
    }

    if (!baselineHash) {
      noBaseline.push(rel);
    } else if (diskHash !== baselineHash) {
      local.push(rel);
    }

    if (entry) {
      const curSrc = path.join(entry._dir, rel);
      if (!fs.existsSync(curSrc)) {
        upstream.push(rel);
      } else {
        const upHash = sha256File(curSrc);
        if (baselineHash && upHash !== baselineHash) {
          upstream.push(rel);
        }
      }
    }
  }

  // Also check if upstream added new files
  if (entry) {
    const upFiles = walkFiles(entry._dir);
    for (const uf of upFiles) {
      if (!trackedFiles.includes(uf.path)) {
        upstream.push(uf.path);
      }
    }
  }

  let state = 'up-to-date';
  if (gone) state = 'gone';
  else if (missing.length > 0) state = 'missing';
  else if (upstream.length > 0) state = 'update-available';
  else if (local.length > 0) state = 'edited';

  return {
    id: imp.id,
    path: imp.path,
    commit: imp.commit || '',
    local,
    noBaseline,
    upstream,
    missing,
    state,
    gone,
  };
}

export function statusProject(stackPath, projectDir) {
  const absProject = path.resolve(projectDir || process.cwd());
  const manifest = readProjectManifest(absProject);
  const { entries } = stackPath ? loadCatalog(stackPath) : { entries: [] };
  const catalogById = new Map(entries.map((e) => [e.id, e]));
  const headCommit = stackPath ? getGitHead(stackPath) || '' : '';

  const rows = manifest.imports.map((imp) => checkImportRow(stackPath, absProject, imp, catalogById));

  return {
    command: 'status',
    commit: headCommit,
    rows,
  };
}

export function updateProject(stackPath, projectDir, targetId = null, opts = {}) {
  const absProject = path.resolve(projectDir || process.cwd());
  const dryRun = Boolean(opts.dryRun);
  const force = Boolean(opts.force || opts.takeUpstream);
  const keepMine = Boolean(opts.keepMine);

  const manifest = readProjectManifest(absProject);
  const { entries } = loadCatalog(stackPath);
  const catalogById = new Map(entries.map((e) => [e.id, e]));
  const headCommit = getGitHead(stackPath) || '';

  const targets = targetId
    ? manifest.imports.filter((i) => i.id === targetId)
    : manifest.imports.filter((i) => !i.source || i.source === 'stack');

  if (targetId && targets.length === 0) {
    throw new Error(`Entry is not imported in this project: ${targetId}`);
  }

  const updated = [];
  const conflicts = [];
  const merged = [];
  const kept = [];
  const skipped = [];
  const gone = [];
  const imported = [];

  for (const imp of targets) {
    const row = checkImportRow(stackPath, absProject, imp, catalogById);
    if (row.gone) {
      gone.push(imp.id);
      continue;
    }

    const entry = lookupCatalogEntry(catalogById, imp.id);
    if (!entry) {
      skipped.push(imp.id);
      continue;
    }

    if (row.upstream.length === 0 && row.missing.length === 0) {
      continue;
    }

    const upFiles = walkFiles(entry._dir);
    const fileOutcomes = [];
    let changedCount = 0;
    const newHashes = { ...(imp.hashes || {}) };
    const newFiles = [];

    const destBase = joinInside(absProject, imp.path);
    const cleanImpPath = imp.path.replace(/\/+$/, '');
    for (const uf of upFiles) {
      newFiles.push(uf.path);
      joinInside(destBase, uf.path);
      const targetFull = joinInside(absProject, `${cleanImpPath}/${uf.path}`);
      const upBuf = fs.readFileSync(uf.fullPath);
      const upHash = sha256Buffer(upBuf);
      const isLocallyEdited = row.local.includes(uf.path);
      const isUpstreamChanged = row.upstream.includes(uf.path) || row.missing.includes(uf.path);

      if (!isUpstreamChanged) {
        fileOutcomes.push({ path: uf.path, outcome: 'unchanged' });
        continue;
      }

      if (isLocallyEdited && !force) {
        if (keepMine) {
          fileOutcomes.push({ path: uf.path, outcome: 'kept-mine' });
          kept.push(`${imp.path}/${uf.path}`);
          continue;
        }
        conflicts.push(`${imp.path}/${uf.path}`);
        fileOutcomes.push({ path: uf.path, outcome: 'conflict-markers' });
        continue;
      }

      changedCount++;
      const outcome = isLocallyEdited ? 'took-upstream' : 'updated';
      fileOutcomes.push({ path: uf.path, outcome });
      if (!dryRun) {
        fs.mkdirSync(path.dirname(targetFull), { recursive: true });
        fs.writeFileSync(targetFull, upBuf);
      }
      newHashes[uf.path] = upHash;
    }

    if (changedCount > 0) {
      updated.push({ id: imp.id, changed: changedCount, files: fileOutcomes });
      if (!dryRun) {
        imp.commit = headCommit;
        imp.files = newFiles;
        imp.hashes = newHashes;
      }
    }
  }

  if (!dryRun && updated.length > 0) {
    writeProjectManifest(absProject, manifest);
  }

  const upToDate = updated.length === 0 && conflicts.length === 0 && gone.length === 0;
  const result = {
    command: 'update',
    commit: headCommit,
    updated,
    conflicts,
    merged,
    kept,
    skipped,
    gone,
    imported,
    upToDate,
  };
  if (dryRun) result.dryRun = true;
  return result;
}

export function removeEntry(stackPath, projectDir, id, opts = {}) {
  const absProject = path.resolve(projectDir || process.cwd());
  const force = Boolean(opts.force);

  const manifest = readProjectManifest(absProject);
  const normId = normalizeEntryId(id);
  const idx = manifest.imports.findIndex((i) => i.id === id || normalizeEntryId(i.id) === normId);
  if (idx === -1) {
    throw new Error(`Entry is not imported in this project: ${id}`);
  }

  const imp = manifest.imports[idx];
  const requiredBy = manifest.imports
    .filter((other) => other.id !== imp.id && other.required_by === imp.id)
    .map((other) => other.id);

  const { entries } = stackPath ? loadCatalog(stackPath) : { entries: [] };
  const catalogById = new Map(entries.map((e) => [e.id, e]));
  const row = checkImportRow(stackPath, absProject, imp, catalogById);

  const kept = [];
  const destBase = joinInside(absProject, imp.path);
  const cleanImpPath = imp.path.replace(/\/+$/, '');
  const trackedFiles = Array.isArray(imp.files) ? imp.files : [];

  for (const rel of trackedFiles) {
    joinInside(destBase, rel);
    const full = joinInside(absProject, `${cleanImpPath}/${rel}`);
    if (!fs.existsSync(full)) continue;
    const isEdited = row.local.includes(rel) || (row.noBaseline && row.noBaseline.includes(rel));
    if (isEdited && !force) {
      kept.push(`${imp.path}/${rel}`);
      continue;
    }
    fs.unlinkSync(full);
  }

  // Clean up empty directories under destBase
  pruneEmptyDirs(destBase, absProject);

  // Remove skill symlink if present
  if (imp.id.startsWith('skill/') || imp.id.startsWith('skills/')) {
    const skillName = imp.id.split('/').slice(1).join('/');
    const linkPath = joinInside(absProject, `.claude/skills/${skillName}`);
    try {
      if (fs.lstatSync(linkPath).isSymbolicLink()) {
        fs.unlinkSync(linkPath);
      }
    } catch {
      // ignore
    }
  }

  manifest.imports.splice(idx, 1);
  writeProjectManifest(absProject, manifest);

  const managedIgnorePaths = manifest.imports
    .filter((i) => i.id.startsWith('skill/') || i.id.startsWith('skills/'))
    .map((i) => `.claude/skills/${i.id.split('/').slice(1).join('/')}`);
  const gitignore = updateGitignoreManagedBlock(absProject, managedIgnorePaths);
  updateAgentDocsSnippet(absProject, manifest.imports);

  return {
    command: 'remove',
    removed: id,
    kept,
    requiredBy,
    gitignore,
  };
}

function pruneEmptyDirs(dir, stopAt) {
  let current = path.resolve(dir);
  const boundary = fs.existsSync(stopAt) ? fs.realpathSync(path.resolve(stopAt)) : path.resolve(stopAt);
  while (current !== boundary && current.startsWith(boundary + path.sep)) {
    if (!fs.existsSync(current)) {
      current = path.dirname(current);
      continue;
    }
    try {
      const contents = fs.readdirSync(current);
      if (contents.length === 0) {
        fs.rmdirSync(current);
        current = path.dirname(current);
      } else {
        break;
      }
    } catch {
      break;
    }
  }
}

export function syncProject(stackPath, projectDir, opts = {}) {
  const absProject = path.resolve(projectDir || process.cwd());
  const dryRun = Boolean(opts.dryRun);
  const restore = Boolean(opts.restore || opts.force);

  const manifest = readProjectManifest(absProject);
  const { entries } = stackPath ? loadCatalog(stackPath) : { entries: [] };
  const catalogById = new Map(entries.map((e) => [e.id, e]));

  const restored = [];
  const kept = [];
  const skipped = [];

  for (const imp of manifest.imports) {
    if (imp.source && imp.source !== 'stack') {
      skipped.push(imp.id);
      continue;
    }
    const entry = lookupCatalogEntry(catalogById, imp.id);
    if (!entry) {
      skipped.push(imp.id);
      continue;
    }

    const destBase = joinInside(absProject, imp.path);
    const cleanImpPath = imp.path.replace(/\/+$/, '');
    const trackedFiles = Array.isArray(imp.files) && imp.files.length > 0
      ? imp.files
      : walkFiles(entry._dir).map((f) => f.path);

    let entryRestored = false;
    let entryKept = false;

    for (const rel of trackedFiles) {
      joinInside(destBase, rel);
      const targetFull = joinInside(absProject, `${cleanImpPath}/${rel}`);
      const exists = fs.existsSync(targetFull);

      if (exists && !restore) {
        entryKept = true;
        continue;
      }

      let content = null;
      if (imp.commit) {
        content = readGitFileAtCommit(stackPath, imp.commit, `${entry._relDir}/${rel}`);
      }
      if (content === null) {
        const srcFull = path.join(entry._dir, rel);
        if (fs.existsSync(srcFull)) {
          content = fs.readFileSync(srcFull);
        }
      }

      if (content !== null) {
        if (!dryRun) {
          fs.mkdirSync(path.dirname(targetFull), { recursive: true });
          fs.writeFileSync(targetFull, content);
        }
        entryRestored = true;
      }
    }

    if (entry.kind === 'skill' && !dryRun) {
      ensureSkillSymlink(absProject, entry.name, imp.path);
    }

    if (entryRestored) restored.push(imp.id);
    else if (entryKept) kept.push(imp.id);
    else skipped.push(imp.id);
  }

  const result = {
    command: restore ? 'restore' : 'sync',
    restored,
    kept,
    skipped,
  };
  if (dryRun) result.dryRun = true;
  return result;
}

export function restoreProject(stackPath, projectDir, id, opts = {}) {
  const absProject = path.resolve(projectDir || process.cwd());
  if (!id) {
    return syncProject(stackPath, absProject, { ...opts, restore: true });
  }
  const normId = normalizeEntryId(id);
  const manifest = readProjectManifest(absProject);
  const imp = manifest.imports.find((i) => i.id === id || normalizeEntryId(i.id) === normId);
  if (!imp) {
    throw new Error(`Entry is not imported in this project: ${id}`);
  }
  const { entries } = stackPath ? loadCatalog(stackPath) : { entries: [] };
  const catalogById = new Map(entries.map((e) => [e.id, e]));
  const entry = lookupCatalogEntry(catalogById, imp.id);
  if (!entry) {
    throw new Error(`Entry not found in stack catalog: ${id}`);
  }
  const dryRun = Boolean(opts.dryRun);
  const destBase = joinInside(absProject, imp.path);
  const cleanImpPath = imp.path.replace(/\/+$/, '');
  const restored = [];
  for (const f of entry._fileList) {
    const rel = typeof f === 'string' ? f : f.path;
    joinInside(destBase, rel);
    const dst = joinInside(absProject, `${cleanImpPath}/${rel}`);
    const src = path.join(entry._dir, rel);
    if (!fs.existsSync(src)) continue;
    if (!dryRun) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    restored.push(`${cleanImpPath}/${rel}`);
  }
  const out = { command: 'restore', id: imp.id, restored, kept: [], skipped: [] };
  if (dryRun) out.dryRun = true;
  return out;
}

export function refreshGitignore(projectDir) {
  const absProject = path.resolve(projectDir || process.cwd());
  const manifest = readProjectManifest(absProject);
  const managedIgnorePaths = manifest.imports
    .filter((i) => i.id.startsWith('skill/') || i.id.startsWith('skills/'))
    .map((i) => `.claude/skills/${i.id.split('/').slice(1).join('/')}`);
  const gitignore = updateGitignoreManagedBlock(absProject, managedIgnorePaths);
  return { command: 'gitignore', gitignore };
}

export function applyPreset(stackPath, projectDir, presetName, opts = {}) {
  const { preset } = showPreset(stackPath, presetName);
  const dryRun = Boolean(opts.dryRun);
  const imported = [];
  const already = [];
  const conflicts = [];
  let commit = getGitHead(stackPath) || '';
  let gitignore = 'unchanged';

  for (const item of preset.imports) {
    const res = importEntry(stackPath, projectDir, item.id, {
      to: item.to || undefined,
      dryRun,
      force: opts.force,
      ref: opts.ref,
    });
    if (res.commit) commit = res.commit;
    imported.push(...res.imported);
    already.push(...res.already);
    if (res.conflicts) conflicts.push(...res.conflicts);
    if (res.gitignore === 'updated') gitignore = 'updated';
  }

  const out = {
    command: 'preset',
    action: 'apply',
    preset: preset.name,
    commit,
    imported,
    already,
    gitignore,
  };
  if (dryRun) {
    out.dryRun = true;
    out.conflicts = conflicts;
  }
  return out;
}
