import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  expandHome,
  getGitHead,
  getGitRemoteUrl,
  getHomeDir,
  isStackRepo,
  readConfig,
  resolveStackPath,
  runGit,
  updateConfig,
} from './config.mjs';
import { KIND_TO_DIR, cleanTags, findEntry, loadCatalog, loadPresets } from './catalog.mjs';
import { requireCanContribute } from './auth.mjs';
import { fetchMarketplaceItem, validateItemName } from './marketplace.mjs';
import { joinInside } from './project.mjs';

/**
 * Returns `-c user.name=... -c user.email=...` for whichever identity fields
 * git cannot resolve in `cwd`, so a commit succeeds without mutating config.
 */
function gitIdentityArgs(cwd, fallback) {
  const args = [];
  const nameRes = runGit(['config', 'user.name'], cwd);
  if (!nameRes.ok || !nameRes.stdout) args.push('-c', `user.name=${fallback.name}`);
  const emailRes = runGit(['config', 'user.email'], cwd);
  if (!emailRes.ok || !emailRes.stdout) args.push('-c', `user.email=${fallback.email}`);
  return args;
}

function isGitCheckoutRoot(dir) {
  const res = runGit(['rev-parse', '--show-toplevel'], dir);
  if (!res.ok || !res.stdout) return false;
  try {
    return fs.realpathSync(res.stdout) === fs.realpathSync(dir);
  } catch {
    return false;
  }
}

function hasBinary(bin, env = process.env) {
  try {
    execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 3000, env });
    return true;
  } catch {
    return false;
  }
}

function isGhAuthenticated(env = process.env) {
  try {
    execFileSync('gh', ['auth', 'status'], { stdio: 'ignore', timeout: 5000, env });
    return true;
  } catch {
    return false;
  }
}

/**
 * `stack repo init <dir>` — scaffolds a standalone stack repository with git init + initial commit.
 */
export function repoInit(dir, opts = {}) {
  const env = opts.env || process.env;
  if (!dir) {
    throw new Error('Usage: stack repo init <dir>');
  }
  const absDir = path.resolve(expandHome(dir, env));
  fs.mkdirSync(absDir, { recursive: true });

  const dirs = ['skills/starter', 'components', 'styles', 'presets', 'tools/stack'];
  for (const d of dirs) {
    fs.mkdirSync(path.join(absDir, d), { recursive: true });
  }

  const cliShimPath = path.join(absDir, 'tools', 'stack', 'cli.mjs');
  if (!fs.existsSync(cliShimPath)) {
    fs.writeFileSync(
      cliShimPath,
      `#!/usr/bin/env node
// @stack-cli-shim
// Compatibility shim for Stack Desktop App; delegates to @escacs/stack-cli.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const stackRoot = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const env = { ...process.env, STACK_DIR: process.env.STACK_DIR || stackRoot };

let res = spawnSync('stack-cli', args, { stdio: 'inherit', env });
if (res.error && res.error.code === 'ENOENT') {
  res = spawnSync('npx', ['--yes', '@escacs/stack-cli@0', ...args], { stdio: 'inherit', env });
}
if (res.error) {
  console.error(\`Error: failed to invoke @escacs/stack-cli: \${res.error.message}\`);
  process.exit(1);
}
process.exit(res.status ?? 0);
`,
      { encoding: 'utf8', mode: 0o755 },
    );
  }

  const starterSkillPath = path.join(absDir, 'skills', 'starter', 'SKILL.md');
  if (!fs.existsSync(starterSkillPath)) {
    fs.writeFileSync(
      starterSkillPath,
      `---
name: starter
description: Starter skill included in your new stack repository.
tags: [workflow, agents]
---

# Starter Skill

Use this skill as a template for your own reusable agent workflows and instructions.
`,
      'utf8',
    );
  }

  const starterPresetPath = path.join(absDir, 'presets', 'starter.json');
  if (!fs.existsSync(starterPresetPath)) {
    fs.writeFileSync(
      starterPresetPath,
      JSON.stringify(
        {
          name: 'starter',
          description: 'Imports the starter skill into a project.',
          imports: [{ id: 'skill/starter', to: null }],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
  }

  const catalogPath = path.join(absDir, 'catalog.json');
  if (!fs.existsSync(catalogPath)) {
    fs.writeFileSync(
      catalogPath,
      JSON.stringify(
        {
          version: 1,
          entries: [
            {
              id: 'skill/starter',
              kind: 'skill',
              name: 'starter',
              summary: 'Starter skill included in your new stack repository.',
              tags: ['workflow', 'agents'],
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
  }

  const readmePath = path.join(absDir, 'README.md');
  if (!fs.existsSync(readmePath)) {
    fs.writeFileSync(
      readmePath,
      `# ${path.basename(absDir)}

A standalone \`stack\` repository containing reusable skills, components, styles, and presets.

## Structure
- \`skills/\` — Agent skills (\`SKILL.md\`)
- \`components/\` — Reusable UI/code components
- \`styles/\` — Shared CSS/design tokens
- \`presets/\` — Curated bundles of imports

## Quick Start
\`\`\`bash
stack repo connect ${absDir}
stack list
stack import skill/starter
\`\`\`
`,
      'utf8',
    );
  }

  // Initialize git repo and make initial commit if not already a git repo
  let commit = getGitHead(absDir);
  if (!commit) {
    if (!fs.existsSync(path.join(absDir, '.git'))) {
      const initRes = runGit(['init'], absDir);
      if (!initRes.ok) {
        throw new Error(`git init failed: ${initRes.stderr}`);
      }
    }
    runGit(['add', '-A'], absDir);
    // Supply a fallback author for this one commit only (clean CI / temp HOME)
    // instead of writing user.name/user.email into the repo's git config.
    const identity = gitIdentityArgs(absDir, { name: 'stack-cli', email: 'stack-cli@local' });
    const commitRes = runGit([...identity, 'commit', '-m', 'chore: initialize stack repository'], absDir);
    if (!commitRes.ok && !commitRes.stdout.includes('nothing to commit')) {
      throw new Error(`git commit failed: ${commitRes.stderr || commitRes.stdout}`);
    }
    commit = getGitHead(absDir);
  }

  if (opts.connect !== false) {
    const cfg = readConfig(env);
    if (opts.connect === true || !cfg.stackPath) {
      updateConfig((c) => ({ ...c, stackPath: absDir }), env);
    }
  }

  return {
    command: 'repo',
    action: 'init',
    path: absDir,
    commit: commit || '',
    connected: readConfig(env).stackPath === absDir,
  };
}

/**
 * `stack repo connect <url-or-owner/repo-or-path> [--dir <path>]`
 */
export function repoConnect(target, opts = {}) {
  const env = opts.env || process.env;
  if (!target) {
    throw new Error('Usage: stack repo connect <url-or-owner/repo-or-path> [--dir <path>]');
  }

  const expandedTarget = expandHome(target, env);
  const looksLikeLocalPath =
    expandedTarget.startsWith('/') ||
    expandedTarget.startsWith('./') ||
    expandedTarget.startsWith('../') ||
    fs.existsSync(expandedTarget);

  if (looksLikeLocalPath) {
    const absPath = path.resolve(expandedTarget);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Directory does not exist: ${absPath}`);
    }
    if (!isStackRepo(absPath)) {
      throw new Error(`Directory does not look like a stack repository: ${absPath}`);
    }
    const remote = getGitRemoteUrl(absPath);
    updateConfig(
      (c) => ({
        ...c,
        stackPath: absPath,
        stackRepo: remote || c.stackRepo || null,
      }),
      env,
    );
    return {
      command: 'repo',
      action: 'connect',
      path: absPath,
      remote,
      cloned: false,
    };
  }

  // Remote URL or GitHub owner/repo
  if (target.startsWith('-')) {
    const err = new Error(`Invalid repository target: ${JSON.stringify(target)}`);
    err.exitCode = 2;
    throw err;
  }
  const isOwnerRepo = /^[A-Za-z0-9_][A-Za-z0-9_.-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(target)
    && !target.split('/').some((seg) => seg === '.' || seg === '..');
  const cloneUrl = isOwnerRepo ? `https://github.com/${target}.git` : target;
  const rawSlug = isOwnerRepo
    ? target.split('/')[1].replace(/\.git$/, '')
    : path.basename(target.replace(/\/+$/, '').replace(/\.git$/, '').replace(/^.*:/, ''));
  // Never let a crafted URL basename ("..", ".") steer the clone outside ~/stacks.
  const repoSlug = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(rawSlug || '') ? rawSlug : 'stack';

  const destDir = opts.dir
    ? path.resolve(expandHome(opts.dir, env))
    : path.join(getHomeDir(env), repoSlug === 'stack' ? 'stack' : path.join('stacks', repoSlug));

  let cloned = false;
  const destExists = fs.existsSync(destDir);
  const destEmpty = destExists && fs.statSync(destDir).isDirectory() && fs.readdirSync(destDir).length === 0;

  if (destExists && !destEmpty) {
    // Reuse an existing checkout only if it really is a git or stack checkout.
    if (!fs.statSync(destDir).isDirectory()) {
      throw new Error(`Destination exists and is not a directory: ${destDir}`);
    }
    if (!isGitCheckoutRoot(destDir) && !isStackRepo(destDir)) {
      throw new Error(
        `Destination ${destDir} already exists but is not a git or stack checkout. Pass --dir <path> to clone elsewhere.`,
      );
    }
  } else {
    fs.mkdirSync(path.dirname(destDir), { recursive: true });
    const cleanupDest = () => {
      try {
        if (destEmpty) {
          for (const name of fs.readdirSync(destDir)) {
            fs.rmSync(path.join(destDir, name), { recursive: true, force: true });
          }
        } else {
          fs.rmSync(destDir, { recursive: true, force: true });
        }
      } catch {
        // best effort
      }
    };
    let ghDone = false;
    if (isOwnerRepo && hasBinary('gh', env) && isGhAuthenticated(env)) {
      try {
        execFileSync('gh', ['repo', 'clone', target, destDir], {
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 60000,
          env,
        });
        ghDone = true;
      } catch {
        // Clean up any partial checkout and fall back to plain git clone.
        cleanupDest();
      }
    }
    if (!ghDone) {
      try {
        execFileSync('git', ['clone', '--', cloneUrl, destDir], {
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 60000,
          env: { ...env, GIT_TERMINAL_PROMPT: '0' },
        });
      } catch (err) {
        cleanupDest();
        const detail = (err.stderr || err.message || '').toString().trim();
        throw new Error(`Failed to clone ${cloneUrl}: ${detail}`);
      }
    }
    cloned = true;
  }

  updateConfig(
    (c) => ({
      ...c,
      stackPath: destDir,
      stackRepo: target,
    }),
    env,
  );

  return {
    command: 'repo',
    action: 'connect',
    path: destDir,
    remote: getGitRemoteUrl(destDir) || cloneUrl,
    cloned,
  };
}

/**
 * `stack repo pull` — runs `git pull --ff-only` on the configured stack repo.
 */
export function repoPull(opts = {}) {
  const resolved = resolveStackPath(opts);
  if (!resolved) {
    throw new Error('No stack repository configured. Run `stack repo connect <url>` first.');
  }
  const before = getGitHead(resolved.path);
  const res = runGit(['pull', '--ff-only'], resolved.path, { timeout: 60000 });
  if (!res.ok) {
    throw new Error(`git pull --ff-only failed: ${res.stderr || res.stdout}`);
  }
  const after = getGitHead(resolved.path);
  return {
    command: 'repo',
    action: 'pull',
    path: resolved.path,
    before: before || '',
    after: after || '',
    updated: before !== after,
    output: res.stdout,
  };
}

/**
 * `stack repo info` — prints configured repo path, remote, commit, and entry counts.
 */
export function repoInfo(opts = {}) {
  const env = opts.env || process.env;
  const resolved = resolveStackPath(opts);
  const cfg = readConfig(env);

  if (!resolved) {
    return {
      command: 'repo',
      action: 'info',
      configured: false,
      path: null,
      source: null,
      remote: cfg.stackRepo || null,
      commit: null,
      counts: {},
      totalEntries: 0,
      presets: 0,
    };
  }

  const { entries } = loadCatalog(resolved.path);
  const presets = loadPresets(resolved.path);
  const counts = {};
  for (const e of entries) {
    counts[e.kind] = (counts[e.kind] || 0) + 1;
  }

  return {
    command: 'repo',
    action: 'info',
    configured: true,
    path: resolved.path,
    source: resolved.source,
    remote: getGitRemoteUrl(resolved.path) || cfg.stackRepo || null,
    commit: getGitHead(resolved.path) || null,
    counts,
    totalEntries: entries.length,
    presets: presets.length,
  };
}

const VALID_ENTRY_STATUSES = new Set(['active', 'experimental', 'deprecated']);

function parseTagsInput(tags) {
  if (Array.isArray(tags)) {
    return tags.flatMap((t) => String(t).split(',')).map((s) => s.trim()).filter(Boolean);
  }
  if (typeof tags === 'string') {
    return tags.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function readCatalogFile(stackPath) {
  const catalogPath = path.join(stackPath, 'catalog.json');
  if (!fs.existsSync(catalogPath)) {
    return { path: catalogPath, data: { version: 1, entries: [] } };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.entries)) {
      return { path: catalogPath, data: parsed };
    }
  } catch {
    // ignore malformed catalog
  }
  return { path: catalogPath, data: { version: 1, entries: [] } };
}

function writeCatalogFile(stackPath, data) {
  const catalogPath = path.join(stackPath, 'catalog.json');
  const entries = Array.isArray(data.entries) ? [...data.entries] : [];
  entries.sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
  const payload = { ...data, version: data.version || 1, entries };
  fs.writeFileSync(catalogPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
}

function upsertCatalogEntry(stackPath, record) {
  const { data } = readCatalogFile(stackPath);
  const idx = data.entries.findIndex((e) => e && e.id === record.id);
  if (idx !== -1) {
    data.entries[idx] = { ...data.entries[idx], ...record };
  } else {
    data.entries.push(record);
  }
  writeCatalogFile(stackPath, data);
}

function removeCatalogEntry(stackPath, id) {
  const { data } = readCatalogFile(stackPath);
  const next = data.entries.filter((e) => e && e.id !== id);
  if (next.length !== data.entries.length) {
    writeCatalogFile(stackPath, { ...data, entries: next });
  }
}

/**
 * Validate a user-supplied branch name for `repo publish --branch`. Mirrors the
 * safe subset of `git check-ref-format`: no leading `-`, no `..`, no `@{`, no
 * whitespace or control characters, no trailing `.lock` / `/` / `.`.
 */
export function validateBranchName(name) {
  const b = String(name ?? '').trim();
  const bad = () => {
    const err = new Error(`Invalid branch name: ${JSON.stringify(b)}`);
    err.exitCode = 2;
    return err;
  };
  if (!b || b.length > 200) throw bad();
  if (!/^[A-Za-z0-9._/-]+$/.test(b)) throw bad();
  if (b.startsWith('-') || b.startsWith('/') || b.startsWith('.')) throw bad();
  if (b.endsWith('/') || b.endsWith('.') || b.endsWith('.lock')) throw bad();
  if (b.includes('..') || b.includes('//') || b.includes('/.') || b === 'HEAD') throw bad();
  return b;
}

function pushFailedError(pushRes, commit, branch) {
  const detail = (pushRes.stderr || pushRes.stdout || 'unknown error').trim();
  const err = new Error(
    `git push failed: ${detail}\nCommit ${String(commit).slice(0, 7)} is saved locally on ${branch}; fix the remote and run \`git push\` or \`stack repo publish\` again.`,
  );
  err.exitCode = 1;
  return err;
}

function safeSlug(str) {
  const cleaned = String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'update';
}

/**
 * `stack repo curate <marketplace-source> [--kind skill|component|style] [--name <slug>] [--summary <text>] [--tags a,b] [--dry-run]`
 * Contribution-gated: fetches an item from a marketplace and curates it into the org stack repo.
 */
export async function repoCurate(stackPath, source, opts = {}) {
  const env = opts.env || process.env;
  if (!source) {
    const err = new Error(
      'Usage: stack repo curate <marketplace-source> [--kind skill|component|style] [--name <slug>] [--summary <text>] [--tags a,b] [--dry-run]',
    );
    err.exitCode = 2;
    throw err;
  }

  const auth = requireCanContribute(stackPath, { env, runGh: opts.runGh });
  const fetched = await fetchMarketplaceItem(source, { env, fetchImpl: opts.fetchImpl });

  const kind = opts.kind ? String(opts.kind).trim().toLowerCase() : fetched.kind;
  if (!KIND_TO_DIR[kind]) {
    const err = new Error(`Invalid --kind "${kind}". Expected one of: ${Object.keys(KIND_TO_DIR).join(', ')}`);
    err.exitCode = 2;
    throw err;
  }

  const slug = validateItemName(opts.name ? String(opts.name).trim() : fetched.name, 'entry name');
  const id = `${kind}/${slug}`;
  const summary = opts.summary !== undefined ? String(opts.summary).trim() : (fetched.summary || '');
  const rawTags = opts.tags !== undefined ? parseTagsInput(opts.tags) : (fetched.tags || []);
  const tags = cleanTags(rawTags, { name: slug, id, kind });
  const dryRun = Boolean(opts.dryRun);

  const relDir = `${KIND_TO_DIR[kind]}/${slug}`;
  const entryDir = joinInside(stackPath, relDir);

  const validatedFiles = fetched.files.map((f) => {
    if (f.rawTarget !== undefined && f.rawTarget !== null) {
      joinInside(entryDir, f.rawTarget);
    }
    if (f.rawPath !== undefined && f.rawPath !== null) {
      joinInside(entryDir, f.rawPath);
    }
    const targetFull = joinInside(entryDir, f.rel);
    return { ...f, targetFull };
  });

  const upstream = {
    source: fetched.source,
    marketplace: fetched.marketplace || null,
    curatedBy: auth.user.login,
    curatedAt: new Date().toISOString(),
  };

  const stackManifest = {
    id,
    kind,
    name: slug,
    summary,
    status: 'active',
    tags,
    upstream,
  };
  if (fetched.dependencies?.length) stackManifest.dependencies = fetched.dependencies;
  if (fetched.registryDependencies?.length) stackManifest.registryDependencies = fetched.registryDependencies;

  if (!dryRun) {
    fs.mkdirSync(entryDir, { recursive: true });
    for (const f of validatedFiles) {
      fs.mkdirSync(path.dirname(f.targetFull), { recursive: true });
      fs.writeFileSync(f.targetFull, f.content, 'utf8');
    }
    fs.writeFileSync(
      path.join(entryDir, 'stack.json'),
      JSON.stringify(stackManifest, null, 2) + '\n',
      'utf8',
    );
    upsertCatalogEntry(stackPath, {
      id,
      kind,
      name: slug,
      summary,
      status: 'active',
      tags,
    });
  }

  return {
    command: 'repo',
    action: 'curate',
    dryRun,
    id,
    kind,
    name: slug,
    summary,
    tags,
    path: relDir,
    files: [...validatedFiles.map((f) => f.rel), 'stack.json'],
    upstream,
  };
}

/**
 * `stack repo update-entry <id> [--summary <text>] [--tags a,b] [--status active|experimental|deprecated]`
 * Admin-gated: updates metadata in the entry manifest and `catalog.json`.
 */
export function repoUpdateEntry(stackPath, id, opts = {}) {
  const env = opts.env || process.env;
  if (!id) {
    const err = new Error(
      'Usage: stack repo update-entry <id> [--summary <text>] [--tags a,b] [--status active|experimental|deprecated]',
    );
    err.exitCode = 2;
    throw err;
  }

  requireCanContribute(stackPath, { env, runGh: opts.runGh });

  const entry = findEntry(stackPath, id);
  if (!entry) {
    const err = new Error(`Entry not found: ${id}`);
    err.exitCode = 4;
    throw err;
  }

  if (opts.status !== undefined && !VALID_ENTRY_STATUSES.has(String(opts.status))) {
    const err = new Error(
      `Invalid --status "${opts.status}". Expected one of: ${Array.from(VALID_ENTRY_STATUSES).join(', ')}`,
    );
    err.exitCode = 2;
    throw err;
  }

  const nextSummary = opts.summary !== undefined ? String(opts.summary).trim() : entry.summary;
  const nextStatus = opts.status !== undefined ? String(opts.status) : entry.status;
  const nextTags = opts.tags !== undefined
    ? cleanTags(parseTagsInput(opts.tags), { name: entry.name, id: entry.id, kind: entry.kind })
    : entry.tags;

  const entryDir = joinInside(stackPath, entry._relDir);
  const manifestCandidates = ['stack.json', 'manifest.json', 'entry.json'];
  let manifestPath = path.join(entryDir, 'stack.json');
  let existing = {};
  for (const name of manifestCandidates) {
    const p = path.join(entryDir, name);
    if (fs.existsSync(p)) {
      manifestPath = p;
      try {
        existing = JSON.parse(fs.readFileSync(p, 'utf8')) || {};
      } catch {
        existing = {};
      }
      break;
    }
  }

  const updatedManifest = {
    ...existing,
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    summary: nextSummary,
    status: nextStatus,
    tags: nextTags,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(updatedManifest, null, 2) + '\n', 'utf8');

  upsertCatalogEntry(stackPath, {
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    summary: nextSummary,
    status: nextStatus,
    tags: nextTags,
  });

  return {
    command: 'repo',
    action: 'update-entry',
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    summary: nextSummary,
    status: nextStatus,
    tags: nextTags,
    path: entry._relDir,
  };
}

/**
 * `stack repo remove-entry <id>`
 * Admin-gated: removes an entry directory and its `catalog.json` record.
 */
export function repoRemoveEntry(stackPath, id, opts = {}) {
  const env = opts.env || process.env;
  if (!id) {
    const err = new Error('Usage: stack repo remove-entry <id>');
    err.exitCode = 2;
    throw err;
  }

  requireCanContribute(stackPath, { env, runGh: opts.runGh });

  const entry = findEntry(stackPath, id);
  if (!entry) {
    const err = new Error(`Entry not found: ${id}`);
    err.exitCode = 4;
    throw err;
  }

  const entryDir = joinInside(stackPath, entry._relDir);
  fs.rmSync(entryDir, { recursive: true, force: true });
  removeCatalogEntry(stackPath, entry.id);

  return {
    command: 'repo',
    action: 'remove-entry',
    id: entry.id,
    path: entry._relDir,
    removed: true,
  };
}

/**
 * `stack repo publish [--message <msg>] [--body <text>] [--branch <name>] [--pr] [--draft]`
 * Contribution-gated: stages and commits changes in the stack repo (`-c commit.gpgsign=false`);
 * automatically follows GitHub-detected `recommendedWorkflow`:
 * - `pull-request` / `fork-pr` (or `--pr`): creates branch `stack/<login>/<slug>` and runs/prints `gh pr create`
 * - `direct-push`: pushes directly unless `--pr` is passed
 * - `read-only`: exits `77` (Forbidden)
 */
export function repoPublish(stackPath, opts = {}) {
  const env = opts.env || process.env;
  const auth = requireCanContribute(stackPath, { env, runGh: opts.runGh });

  const workflow = auth.recommendedWorkflow === 'fork-pr'
    ? 'fork-pr'
    : (opts.pr || auth.recommendedWorkflow === 'pull-request')
      ? 'pull-request'
      : 'direct-push';
  const usePr = workflow === 'pull-request' || workflow === 'fork-pr';
  const requestedBranch = opts.branch ? validateBranchName(opts.branch) : null;

  const statusRes = runGit(['status', '--porcelain'], stackPath);
  if (!statusRes.ok) {
    throw new Error(`Not a git repository: ${stackPath}`);
  }
  const changedFiles = statusRes.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (!changedFiles.length) {
    return {
      command: 'repo',
      action: 'publish',
      nothingToPublish: true,
      mode: usePr ? 'pr' : 'push',
      workflow,
      path: stackPath,
      commit: getGitHead(stackPath) || '',
      pushed: false,
    };
  }

  const message = (opts.message && String(opts.message).trim()) || 'chore(stack): publish curated updates';
  const defaultBranch = auth.defaultBranch || 'main';
  const currentBranch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], stackPath).stdout || defaultBranch;
  const onDefaultBranch = currentBranch === defaultBranch || currentBranch === 'HEAD';
  let branch = currentBranch;

  if (usePr && onDefaultBranch) {
    if (requestedBranch && requestedBranch !== defaultBranch) {
      branch = requestedBranch;
    } else {
      const loginSlug = safeSlug(auth.user.login);
      const topicSlug = safeSlug(opts.slug || message.replace(/^[^:]+:\s*/, ''));
      branch = `stack/${loginSlug}/${topicSlug}-${Date.now().toString(36).slice(-4)}`;
    }
    const checkoutRes = runGit(['checkout', '-b', branch], stackPath);
    if (!checkoutRes.ok) {
      throw new Error(`git checkout -b ${branch} failed: ${checkoutRes.stderr || checkoutRes.stdout}`);
    }
  }

  const identity = gitIdentityArgs(stackPath, {
    name: auth.user.login || 'stack-cli',
    email: `${auth.user.login || 'stack-cli'}@local`,
  });

  const addRes = runGit(['add', '-A'], stackPath);
  if (!addRes.ok) {
    throw new Error(`git add failed: ${addRes.stderr || addRes.stdout}`);
  }

  const commitRes = runGit([...identity, '-c', 'commit.gpgsign=false', 'commit', '-m', message], stackPath);
  if (!commitRes.ok) {
    throw new Error(`git commit failed: ${commitRes.stderr || commitRes.stdout}`);
  }

  const commit = getGitHead(stackPath) || '';
  let pushed = false;
  let prUrl = null;
  let prNumber = null;
  let updatedExistingPr = false;
  const prBody = opts.body && String(opts.body).trim()
    ? String(opts.body).trim()
    : `Curated stack repository update via Stack.\n\n- **Files changed:** ${changedFiles.length}\n- **Branch:** \`${branch}\``;
  const prArgs = ['pr', 'create', '--base', defaultBranch, '--title', message, '--body', prBody];
  if (opts.draft) prArgs.push('--draft');
  const draftFlag = opts.draft ? ' --draft' : '';
  const prCreateCmd = `gh pr create --base ${defaultBranch} --title ${JSON.stringify(message)} --body ${JSON.stringify(prBody)}${draftFlag}`;
  const prCommand = workflow === 'fork-pr'
    ? `gh repo fork --remote && git push -u origin ${branch} && ${prCreateCmd}`
    : prCreateCmd;

  if (usePr) {
    if (auth.remote && !auth.offline && workflow !== 'fork-pr') {
      const pushRes = runGit(['push', '-u', 'origin', branch], stackPath, { timeout: 60000 });
      if (!pushRes.ok) {
        throw pushFailedError(pushRes, commit, branch);
      }
      pushed = true;
      if (hasBinary('gh') && auth.ghSignedIn) {
        // Check if an open PR already exists for this branch (streamlined update instead of duplicate PR)
        try {
          const existingRaw = execFileSync('gh', ['pr', 'view', branch, '--json', 'url,number,state'], {
            cwd: stackPath,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            timeout: 15000,
            env,
          }).trim();
          const existing = JSON.parse(existingRaw);
          if (existing && existing.state === 'OPEN' && existing.url) {
            prUrl = existing.url;
            prNumber = typeof existing.number === 'number' ? existing.number : null;
            updatedExistingPr = true;
          }
        } catch {
          // No existing PR for this branch; create one below
        }

        if (!prUrl) {
          try {
            prUrl = execFileSync('gh', prArgs, {
              cwd: stackPath,
              encoding: 'utf8',
              stdio: ['ignore', 'pipe', 'pipe'],
              timeout: 30000,
              env,
            }).trim();
            const numMatch = prUrl.match(/\/pull\/(\d+)/);
            if (numMatch) prNumber = Number(numMatch[1]);
          } catch {
            // Fall back to printing prCommand
          }
        }
      }
    }
    return {
      command: 'repo',
      action: 'publish',
      nothingToPublish: false,
      mode: 'pr',
      workflow,
      path: stackPath,
      branch,
      commit,
      message,
      filesChanged: changedFiles.length,
      pushed,
      updatedExistingPr,
      prUrl,
      prNumber,
      prCommand,
    };
  }

  if (auth.remote && !auth.offline) {
    const pushRes = runGit(['push'], stackPath, { timeout: 60000 });
    if (!pushRes.ok) {
      throw pushFailedError(pushRes, commit, branch);
    }
    pushed = true;
  }

  return {
    command: 'repo',
    action: 'publish',
    nothingToPublish: false,
    mode: 'push',
    workflow,
    path: stackPath,
    branch,
    commit,
    message,
    filesChanged: changedFiles.length,
    pushed,
    updatedExistingPr: false,
    prUrl: null,
    prNumber: null,
  };
}
