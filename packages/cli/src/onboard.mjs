import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { execFileSync } from 'node:child_process';
import {
  getConfigPath,
  getDesktopAppConfigPath,
  getGitHead,
  getGitRemoteUrl,
  getHomeDir,
  readConfig,
  resolveStackPath,
} from './config.mjs';
import { loadCatalog, loadPresets } from './catalog.mjs';
import { marketplaceAdd } from './marketplace.mjs';
import { repoConnect, repoInit } from './repo.mjs';
import { installSkills, skillStatus } from './skill.mjs';

export const STARTER_MARKETPLACES = [
  { name: 'skillssh', url: 'https://skills.sh', type: 'skills.sh' },
  { name: 'anthropic', url: 'anthropics/skills', type: 'claude-skills' },
  { name: 'shadcn', url: 'https://ui.shadcn.com/r', type: 'shadcn' },
];

function probeBinary(bin, args, env, timeout = 3000) {
  try {
    const out = execFileSync(bin, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      env,
    });
    return { ok: true, stdout: out.trim(), stderr: '' };
  } catch (err) {
    return {
      ok: false,
      stdout: (err.stdout || '').toString().trim(),
      stderr: (err.stderr || err.message || '').toString().trim(),
    };
  }
}

function compactHome(p, env) {
  if (!p) return p;
  const home = getHomeDir(env);
  if (home && (p === home || p.startsWith(home + path.sep))) {
    return '~' + p.slice(home.length);
  }
  return p;
}

/**
 * Add any missing starter marketplaces (skills.sh, Anthropic Skills, shadcn/ui).
 * Never overwrites or duplicates an already-configured marketplace.
 */
export function ensureStarterMarketplaces({ env = process.env } = {}) {
  const existing = readConfig(env).marketplaces || [];
  const names = new Set(existing.map((m) => String(m.name || '').toLowerCase()));
  const urls = new Set(existing.map((m) => String(m.url || '').toLowerCase()));
  const added = [];
  const skipped = [];

  for (const src of STARTER_MARKETPLACES) {
    if (names.has(src.name.toLowerCase()) || urls.has(src.url.toLowerCase())) {
      skipped.push(src.name);
      continue;
    }
    marketplaceAdd(src.name, src.url, { env, type: src.type });
    added.push(src.name);
  }

  return {
    added,
    skipped,
    total: readConfig(env).marketplaces.length,
  };
}

/**
 * `stack doctor` — single-command environment & setup health check.
 */
export function runDoctor(opts = {}) {
  const env = opts.env || process.env;
  const projectDir = opts.projectDir || process.cwd();
  const runProbe = opts.probeBinary || ((bin, args, timeout) => probeBinary(bin, args, env, timeout));
  const nodeVersion = opts.nodeVersion || process.versions.node;
  const nodeMajor = Number(String(nodeVersion).split('.')[0]) || 0;

  const checks = [];
  const nextSteps = [];

  // 1. Node.js
  if (nodeMajor >= 22) {
    checks.push({ id: 'node', label: 'Node.js', status: 'ok', detail: `v${nodeVersion}` });
  } else {
    checks.push({
      id: 'node',
      label: 'Node.js',
      status: 'error',
      detail: `v${nodeVersion} (requires >= 22)`,
      fix: 'Install Node.js 22 or newer from https://nodejs.org',
    });
    nextSteps.push('Install Node.js 22 or newer from https://nodejs.org');
  }

  // 2. Git
  const gitRes = runProbe('git', ['--version'], 3000);
  if (gitRes.ok) {
    checks.push({ id: 'git', label: 'Git', status: 'ok', detail: gitRes.stdout.replace(/^git version\s+/i, '') });
  } else {
    checks.push({
      id: 'git',
      label: 'Git',
      status: 'error',
      detail: 'not found on PATH',
      fix: 'Install Git so Stack can clone, init, and sync stack repositories.',
    });
    nextSteps.push('Install Git and make sure it is on PATH');
  }

  // 3. GitHub CLI (optional)
  const ghVer = runProbe('gh', ['--version'], 3000);
  if (ghVer.ok) {
    const ghAuth = runProbe('gh', ['auth', 'status'], 5000);
    if (ghAuth.ok) {
      const accountMatch = /Logged in to [^\s]+ account ([^\s(]+)/i.exec(ghAuth.stdout + '\n' + ghAuth.stderr);
      const who = accountMatch ? `@${accountMatch[1]}` : 'authenticated';
      checks.push({ id: 'gh', label: 'GitHub CLI', status: 'ok', detail: who });
    } else {
      checks.push({
        id: 'gh',
        label: 'GitHub CLI',
        status: 'info',
        detail: 'installed, not signed in (optional)',
        fix: 'Run `gh auth login` to clone private repos or publish pull requests.',
      });
    }
  } else {
    checks.push({
      id: 'gh',
      label: 'GitHub CLI',
      status: 'info',
      detail: 'not installed (optional)',
      fix: 'Install GitHub CLI (`gh`) if you work with private GitHub stack repos.',
    });
  }

  // 4. Stack repository
  const resolved = resolveStackPath({ stackPath: opts.stackPath, env, platform: opts.platform });
  let stackOk = false;
  if (resolved) {
    stackOk = true;
    let entryCount = 0;
    let presetCount = 0;
    try {
      const cat = loadCatalog(resolved.path);
      entryCount = Array.isArray(cat) ? cat.length : (Array.isArray(cat?.entries) ? cat.entries.length : 0);
      const presets = loadPresets(resolved.path);
      presetCount = Array.isArray(presets) ? presets.length : (Array.isArray(presets?.presets) ? presets.presets.length : 0);
    } catch {
      // keep zero counts
    }
    const head = getGitHead(resolved.path);
    const remote = getGitRemoteUrl(resolved.path);
    const parts = [
      compactHome(resolved.path, env),
      `${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}`,
    ];
    if (presetCount > 0) parts.push(`${presetCount} ${presetCount === 1 ? 'preset' : 'presets'}`);
    if (resolved.source && resolved.source !== 'config') parts.push(`via ${resolved.source}`);
    checks.push({
      id: 'stack',
      label: 'Stack repository',
      status: 'ok',
      detail: parts.join(' · '),
      meta: { path: resolved.path, source: resolved.source, entries: entryCount, presets: presetCount, commit: head, remote },
    });
  } else {
    checks.push({
      id: 'stack',
      label: 'Stack repository',
      status: 'warn',
      detail: 'not connected yet',
      fix: 'Run `stack setup` to create a local stack or connect an existing repository.',
    });
    nextSteps.push('Run `stack setup` to create or connect a stack repository');
  }

  // 5. Agent harnesses / SKILL.md
  const skills = skillStatus({ env });
  if (skills.detectedCount === 0) {
    checks.push({
      id: 'skills',
      label: 'Agent skills',
      status: 'info',
      detail: 'no agent harnesses detected (optional)',
    });
  } else if (skills.installedCount >= skills.detectedCount) {
    checks.push({
      id: 'skills',
      label: 'Agent skills',
      status: 'ok',
      detail: `installed in ${skills.installedCount}/${skills.detectedCount} detected harness(es)`,
    });
  } else {
    checks.push({
      id: 'skills',
      label: 'Agent skills',
      status: 'warn',
      detail: `${skills.installedCount}/${skills.detectedCount} detected harness(es) configured`,
      fix: 'Run `stack skill install` to register the Stack skill with your coding agents.',
    });
    nextSteps.push('Run `stack skill install` to add the Stack skill to detected agents');
  }

  // 6. Marketplaces
  const cfg = readConfig(env);
  const mpCount = cfg.marketplaces.length;
  if (mpCount > 0) {
    const names = cfg.marketplaces.map((m) => m.name).slice(0, 4).join(', ');
    checks.push({
      id: 'marketplaces',
      label: 'Marketplaces',
      status: 'ok',
      detail: `${mpCount} configured (${names}${mpCount > 4 ? ', …' : ''})`,
    });
  } else {
    checks.push({
      id: 'marketplaces',
      label: 'Marketplaces',
      status: 'info',
      detail: 'none configured (optional)',
      fix: 'Run `stack setup --defaults` to add skills.sh, Anthropic Skills, and shadcn/ui.',
    });
  }

  // 7. Current project
  const hasToml = fs.existsSync(path.join(projectDir, 'stack.toml'));
  const hasLegacyLock = fs.existsSync(path.join(projectDir, 'stack.lock.json'));
  if (hasToml) {
    checks.push({ id: 'project', label: 'Current folder', status: 'ok', detail: 'stack.toml present' });
  } else if (hasLegacyLock) {
    checks.push({
      id: 'project',
      label: 'Current folder',
      status: 'warn',
      detail: 'legacy stack.lock.json found',
      fix: 'Run `stack init` to migrate stack.lock.json to stack.toml.',
    });
    nextSteps.push('Run `stack init` to migrate stack.lock.json to stack.toml');
  } else {
    checks.push({
      id: 'project',
      label: 'Current folder',
      status: 'info',
      detail: 'not initialized (run `stack init` inside a project)',
    });
  }

  const ok = nodeMajor >= 22 && gitRes.ok && stackOk;

  return {
    command: 'doctor',
    ok,
    configPath: getConfigPath(env),
    desktopConfigPath: getDesktopAppConfigPath(env, opts.platform),
    checks,
    nextSteps,
  };
}

function isYes(answer, defaultYes = true) {
  const v = String(answer ?? '').trim().toLowerCase();
  if (!v) return defaultYes;
  return v === 'y' || v === 'yes';
}

/**
 * `stack setup` — guided first-run onboarding (interactive TTY or flag-driven).
 */
export async function runSetup(opts = {}) {
  const env = opts.env || process.env;
  const stdin = opts.stdin || process.stdin;
  const stdout = opts.stdout || process.stdout;
  const ui = opts.ui || null;
  const asJson = Boolean(opts.json);
  const hasExplicitAction = Boolean(opts.init || opts.connect || opts.defaults);
  const interactive = !asJson && !hasExplicitAction && (typeof opts.ask === 'function' || Boolean(stdin.isTTY && stdout.isTTY));

  if (!interactive && !hasExplicitAction) {
    const err = new Error(
      [
        'Interactive setup requires a terminal (TTY). Use non-interactive flags instead:',
        '  stack setup --init ~/stack',
        '  stack setup --connect owner/repo [--dir ~/my-stack]',
        '  stack setup --defaults',
      ].join('\n'),
    );
    err.exitCode = 2;
    throw err;
  }

  let rl = null;
  const ask = typeof opts.ask === 'function'
    ? opts.ask
    : async (question) => {
        if (!rl) {
          rl = readline.createInterface({ input: stdin, output: stdout });
        }
        return rl.question(question);
      };

  const say = (line = '') => {
    if (!asJson && interactive) stdout.write(`${line}\n`);
  };

  try {
    let stackResult = null;
    const existing = resolveStackPath({ stackPath: opts.stackPath, env, platform: opts.platform });

    if (opts.init) {
      const targetDir = typeof opts.init === 'string' ? opts.init : '~/stack';
      const res = repoInit(targetDir, { env, connect: true });
      stackResult = { action: 'init', path: res.path, commit: res.commit, remote: null, cloned: false };
    } else if (opts.connect) {
      if (typeof opts.connect !== 'string' || !opts.connect.trim()) {
        const err = new Error('Usage: stack setup --connect <owner/repo|url|path> [--dir <path>]');
        err.exitCode = 2;
        throw err;
      }
      const res = repoConnect(opts.connect.trim(), { env, dir: opts.dir });
      stackResult = { action: 'connect', path: res.path, commit: getGitHead(res.path), remote: res.remote, cloned: res.cloned };
    } else if (interactive) {
      say('');
      say(ui ? ui.section('stack setup', 'guided first-time setup') : 'stack setup');
      say('');

      let configureRepo = true;
      if (existing) {
        const display = compactHome(existing.path, env);
        say(ui
          ? `  ${ui.c.green(ui.glyph('ok'))} Found stack repository at ${ui.c.bold(display)} ${ui.c.muted(`(${existing.source})`)}`
          : `  Found stack repository at ${display} (${existing.source})`);
        const keep = await ask('  Keep this stack repository? [Y/n] ');
        if (isYes(keep, true)) {
          configureRepo = false;
          // Persist into CLI config if it came from desktop-config or default path
          if (existing.source !== 'config') {
            repoConnect(existing.path, { env });
          }
          stackResult = {
            action: 'kept',
            path: existing.path,
            commit: getGitHead(existing.path),
            remote: getGitRemoteUrl(existing.path),
            cloned: false,
          };
        }
      }

      if (configureRepo) {
        say('  How would you like to set up your stack repository?');
        say('    1) Create a new local stack repository (default)');
        say('    2) Clone a GitHub or Git repository');
        say('    3) Use an existing local folder');
        const choice = (await ask('  Choose [1/2/3] (default 1): ')).trim() || '1';

        if (choice === '1') {
          const dirInput = (await ask('  Folder for new stack [~/stack]: ')).trim() || '~/stack';
          const res = repoInit(dirInput, { env, connect: true });
          stackResult = { action: 'init', path: res.path, commit: res.commit, remote: null, cloned: false };
        } else if (choice === '2') {
          const target = (await ask('  Repository (owner/repo or Git URL): ')).trim();
          if (!target) {
            const err = new Error('Setup cancelled: no repository entered.');
            err.exitCode = 2;
            throw err;
          }
          const destInput = (await ask('  Clone destination [default]: ')).trim();
          const res = repoConnect(target, { env, dir: destInput || undefined });
          stackResult = { action: 'connect', path: res.path, commit: getGitHead(res.path), remote: res.remote, cloned: res.cloned };
        } else if (choice === '3') {
          const folder = (await ask('  Path to existing stack folder: ')).trim();
          if (!folder) {
            const err = new Error('Setup cancelled: no folder entered.');
            err.exitCode = 2;
            throw err;
          }
          const res = repoConnect(folder, { env });
          stackResult = { action: 'connect', path: res.path, commit: getGitHead(res.path), remote: res.remote, cloned: false };
        } else {
          const err = new Error(`Unknown option "${choice}". Choose 1, 2, or 3.`);
          err.exitCode = 2;
          throw err;
        }
      }
    } else if (existing) {
      stackResult = {
        action: 'kept',
        path: existing.path,
        commit: getGitHead(existing.path),
        remote: getGitRemoteUrl(existing.path),
        cloned: false,
      };
    } else {
      // --defaults without an existing stack: scaffold ~/stack
      const res = repoInit('~/stack', { env, connect: true });
      stackResult = { action: 'init', path: res.path, commit: res.commit, remote: null, cloned: false };
    }

    // Step 2: Starter marketplaces
    let marketplacesResult = { added: [], skipped: [], total: readConfig(env).marketplaces.length };
    if (!opts.skipMarketplaces) {
      if (opts.defaults) {
        marketplacesResult = ensureStarterMarketplaces({ env });
      } else if (interactive && marketplacesResult.total === 0) {
        say('');
        const addMp = await ask('  Add starter marketplaces (skills.sh, Anthropic Skills, shadcn/ui)? [Y/n] ');
        if (isYes(addMp, true)) {
          marketplacesResult = ensureStarterMarketplaces({ env });
        }
      }
    }

    // Step 3: Agent skills
    const beforeSkills = skillStatus({ env });
    let skillsResult = {
      installed: [],
      detected: beforeSkills.detectedCount,
      alreadyInstalled: beforeSkills.installedCount,
    };
    if (!opts.skipSkills && beforeSkills.detectedCount > 0 && beforeSkills.installedCount < beforeSkills.detectedCount) {
      let shouldInstall = Boolean(opts.defaults);
      if (interactive) {
        say('');
        const ans = await ask(
          `  Install the Stack skill into ${beforeSkills.detectedCount} detected agent harness(es)? [Y/n] `,
        );
        shouldInstall = isYes(ans, true);
      }
      if (shouldInstall) {
        const res = installSkills({ env });
        skillsResult = {
          installed: res.installed.map((h) => h.id),
          detected: beforeSkills.detectedCount,
          alreadyInstalled: res.skipped.length,
        };
      }
    }

    const nextSteps = [
      { cmd: 'stack list', desc: 'Browse entries in your stack' },
      { cmd: 'stack init', desc: 'Initialize stack.toml in a project folder' },
      { cmd: 'stack import skill/starter', desc: 'Import an entry into your project' },
      { cmd: 'stack doctor', desc: 'Check your full Stack environment anytime' },
    ];

    return {
      command: 'setup',
      stack: stackResult,
      marketplaces: marketplacesResult,
      skills: skillsResult,
      nextSteps,
    };
  } finally {
    if (rl) rl.close();
  }
}
