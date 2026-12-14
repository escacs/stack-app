import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getHomeDir } from './config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BUNDLED_SKILL_PATH = path.resolve(__dirname, '..', 'skill', 'SKILL.md');

export function getHarnesses(env = process.env) {
  const home = getHomeDir(env);
  return [
    {
      id: 'claude',
      name: 'Claude Code',
      rootDir: path.join(home, '.claude'),
      skillPath: path.join(home, '.claude', 'skills', 'stack', 'SKILL.md'),
      defaultOnAll: true,
    },
    {
      id: 'agents',
      name: 'Universal Agents',
      rootDir: path.join(home, '.agents'),
      skillPath: path.join(home, '.agents', 'skills', 'stack', 'SKILL.md'),
      defaultOnAll: true,
    },
    {
      id: 'codex',
      name: 'Codex',
      rootDir: path.join(home, '.codex'),
      skillPath: path.join(home, '.codex', 'skills', 'stack', 'SKILL.md'),
      defaultOnAll: false,
    },
    {
      id: 'cursor',
      name: 'Cursor',
      rootDir: path.join(home, '.cursor'),
      skillPath: path.join(home, '.cursor', 'skills', 'stack', 'SKILL.md'),
      defaultOnAll: false,
    },
    {
      id: 'opencode',
      name: 'OpenCode',
      rootDir: path.join(home, '.config', 'opencode'),
      skillPath: path.join(home, '.config', 'opencode', 'skills', 'stack', 'SKILL.md'),
      defaultOnAll: false,
    },
    {
      id: 'gemini',
      name: 'Antigravity / Gemini',
      rootDir: path.join(home, '.gemini'),
      skillPath: path.join(home, '.gemini', 'antigravity', 'skills', 'stack', 'SKILL.md'),
      defaultOnAll: false,
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      rootDir: path.join(home, '.codeium', 'windsurf'),
      skillPath: path.join(home, '.codeium', 'windsurf', 'skills', 'stack', 'SKILL.md'),
      defaultOnAll: false,
    },
  ];
}

export function readBundledSkill() {
  return fs.readFileSync(BUNDLED_SKILL_PATH, 'utf8');
}

export function skillStatus(opts = {}) {
  const env = opts.env || process.env;
  const bundled = readBundledSkill();
  const harnesses = getHarnesses(env).map((h) => {
    const detected = fs.existsSync(h.rootDir);
    const installed = fs.existsSync(h.skillPath);
    let current = false;
    if (installed) {
      try {
        current = fs.readFileSync(h.skillPath, 'utf8') === bundled;
      } catch {
        current = false;
      }
    }
    return {
      id: h.id,
      name: h.name,
      rootDir: h.rootDir,
      skillPath: h.skillPath,
      detected,
      installed,
      current,
    };
  });

  return {
    command: 'skill',
    action: 'status',
    harnesses,
    detectedCount: harnesses.filter((h) => h.detected).length,
    installedCount: harnesses.filter((h) => h.installed).length,
  };
}

export function installSkills(opts = {}) {
  const env = opts.env || process.env;
  const all = Boolean(opts.all);
  const force = Boolean(opts.force);
  const targetHarness = opts.harness ? String(opts.harness).toLowerCase() : null;
  const bundled = readBundledSkill();
  const harnesses = getHarnesses(env);

  if (targetHarness && !harnesses.some((h) => h.id === targetHarness)) {
    throw new Error(
      `Unknown harness "${targetHarness}". Known harnesses: ${harnesses.map((h) => h.id).join(', ')}`,
    );
  }

  const installed = [];
  const upToDate = [];
  const skipped = [];
  const errors = [];

  for (const h of harnesses) {
    if (targetHarness && h.id !== targetHarness) {
      continue;
    }
    const detected = fs.existsSync(h.rootDir);
    const shouldInstall = targetHarness ? true : detected || (all && h.defaultOnAll);

    if (!shouldInstall) {
      skipped.push({ id: h.id, name: h.name, reason: 'not detected' });
      continue;
    }

    try {
      if (fs.existsSync(h.skillPath) && !force) {
        const existing = fs.readFileSync(h.skillPath, 'utf8');
        if (existing === bundled) {
          upToDate.push({ id: h.id, name: h.name, path: h.skillPath });
          continue;
        }
      }
      fs.mkdirSync(path.dirname(h.skillPath), { recursive: true });
      fs.writeFileSync(h.skillPath, bundled, 'utf8');
      installed.push({ id: h.id, name: h.name, path: h.skillPath });
    } catch (err) {
      errors.push({ id: h.id, name: h.name, path: h.skillPath, error: err.message });
    }
  }

  return {
    command: 'skill',
    action: 'install',
    installed,
    upToDate,
    skipped,
    errors,
  };
}

export function uninstallSkills(opts = {}) {
  const env = opts.env || process.env;
  const targetHarness = opts.harness ? String(opts.harness).toLowerCase() : null;
  const harnesses = getHarnesses(env);

  if (targetHarness && !harnesses.some((h) => h.id === targetHarness)) {
    throw new Error(
      `Unknown harness "${targetHarness}". Known harnesses: ${harnesses.map((h) => h.id).join(', ')}`,
    );
  }

  const removed = [];
  const notInstalled = [];
  const errors = [];

  for (const h of harnesses) {
    if (targetHarness && h.id !== targetHarness) continue;
    if (!fs.existsSync(h.skillPath)) {
      notInstalled.push({ id: h.id, name: h.name });
      continue;
    }
    try {
      fs.unlinkSync(h.skillPath);
      const skillDir = path.dirname(h.skillPath);
      try {
        if (fs.readdirSync(skillDir).length === 0) {
          fs.rmdirSync(skillDir);
        }
      } catch {
        // ignore
      }
      removed.push({ id: h.id, name: h.name, path: h.skillPath });
    } catch (err) {
      errors.push({ id: h.id, name: h.name, path: h.skillPath, error: err.message });
    }
  }

  return {
    command: 'skill',
    action: 'uninstall',
    removed,
    notInstalled,
    errors,
  };
}
