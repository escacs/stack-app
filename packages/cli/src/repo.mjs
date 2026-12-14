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
import { loadCatalog, loadPresets } from './catalog.mjs';

function hasBinary(bin) {
  try {
    execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 3000 });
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
  res = spawnSync('npx', ['--yes', '@escacs/stack-cli', ...args], { stdio: 'inherit', env });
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
tags: [starter, example]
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
              tags: ['starter', 'example'],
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
    // Ensure git author exists for initial commit (especially in clean CI / temp HOME)
    const userRes = runGit(['config', 'user.name'], absDir);
    if (!userRes.ok || !userRes.stdout) {
      runGit(['config', 'user.name', 'stack-cli'], absDir);
    }
    const emailRes = runGit(['config', 'user.email'], absDir);
    if (!emailRes.ok || !emailRes.stdout) {
      runGit(['config', 'user.email', 'stack-cli@local'], absDir);
    }
    const commitRes = runGit(['commit', '-m', 'chore: initialize stack repository'], absDir);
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
  const isOwnerRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(target);
  const cloneUrl = isOwnerRepo ? `https://github.com/${target}.git` : target;
  const repoSlug = isOwnerRepo
    ? target.split('/')[1]
    : path.basename(target.replace(/\.git$/, '').replace(/\/+$/, '')) || 'stack';

  const destDir = opts.dir
    ? path.resolve(expandHome(opts.dir, env))
    : path.join(getHomeDir(env), repoSlug === 'stack' ? 'stack' : path.join('stacks', repoSlug));

  let cloned = false;
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(path.dirname(destDir), { recursive: true });
    if (isOwnerRepo && hasBinary('gh')) {
      execFileSync('gh', ['repo', 'clone', target, destDir], {
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
    } else {
      execFileSync('git', ['clone', cloneUrl, destDir], {
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 60000,
      });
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
