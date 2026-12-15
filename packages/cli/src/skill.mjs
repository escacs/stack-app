import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getHomeDir } from './config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BUNDLED_SKILL_PATH = path.resolve(__dirname, '..', 'skill', 'SKILL.md');

/** Sidecar file written next to each installed SKILL.md with the SHA-256 we wrote. */
export const SKILL_HASH_FILE = '.stack-skill-hash';

/**
 * SHA-256 of every SKILL.md the CLI has shipped before. An installed file that
 * matches one of these (or the sidecar hash) is pristine and safe to upgrade.
 * Anything else is treated as user-edited and never overwritten without --force.
 */
export const KNOWN_SHIPPED_SKILL_HASHES = new Set([
  '0862700f892daa49f60e85b24af55301a6b2a0e0ddb6357f35a1da531f8c2735',
  '2646b8be18f96adc46afff9f3494c819921f6ef1415c593a1826826069b9b85b',
  '9f942670b35703ad5b2803f5f6ca4af4d7214391b0b05032ff9a4350a7f41f1a',
  'd2f35673eb3a5ce742a3a1f55faba8d5aafcc1f0b9ecdeac3dad2f3e4cd36e15',
  'ecafeaaa1bec7554a9378fb04854fc6b65001f030a2425c06715cc32d5b76bfe',
  'd81e14b970ffc3dac4a5db9af5351af95e369fe165bdee91ff1391e0cbf5ff6d',
]);

export function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function hashFileFor(skillPath) {
  return path.join(path.dirname(skillPath), SKILL_HASH_FILE);
}

function readRecordedHash(skillPath) {
  try {
    return fs.readFileSync(hashFileFor(skillPath), 'utf8').trim();
  } catch {
    return null;
  }
}

/**
 * Classify an installed SKILL.md:
 * - `missing`: no file
 * - `current`: identical to the bundled skill
 * - `pristine`: an older shipped version the user never edited (safe to upgrade)
 * - `modified`: edited by the user (preserve unless --force)
 */
export function classifyInstalledSkill(skillPath, bundled) {
  let existing;
  try {
    existing = fs.readFileSync(skillPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return 'missing';
    throw err;
  }
  if (existing === bundled) return 'current';
  const hash = sha256Text(existing);
  const recorded = readRecordedHash(skillPath);
  if ((recorded && recorded === hash) || KNOWN_SHIPPED_SKILL_HASHES.has(hash)) {
    return 'pristine';
  }
  return 'modified';
}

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
    let state = 'missing';
    if (installed) {
      try {
        state = classifyInstalledSkill(h.skillPath, bundled);
      } catch {
        state = 'modified';
      }
    }
    const current = state === 'current';
    return {
      id: h.id,
      name: h.name,
      rootDir: h.rootDir,
      skillPath: h.skillPath,
      detected,
      installed,
      current,
      modified: state === 'modified',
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

  const bundledHash = sha256Text(bundled);
  const installed = [];
  const upToDate = [];
  const preserved = [];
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
      const state = classifyInstalledSkill(h.skillPath, bundled);
      if (state === 'current' && !force) {
        if (readRecordedHash(h.skillPath) !== bundledHash) {
          fs.writeFileSync(hashFileFor(h.skillPath), `${bundledHash}\n`, 'utf8');
        }
        upToDate.push({ id: h.id, name: h.name, path: h.skillPath });
        continue;
      }
      if (state === 'modified' && !force) {
        // Never clobber a user-edited SKILL.md; `stack skill install --force` overwrites.
        preserved.push({ id: h.id, name: h.name, path: h.skillPath, reason: 'user-modified' });
        continue;
      }
      fs.mkdirSync(path.dirname(h.skillPath), { recursive: true });
      fs.writeFileSync(h.skillPath, bundled, 'utf8');
      fs.writeFileSync(hashFileFor(h.skillPath), `${bundledHash}\n`, 'utf8');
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
    preserved,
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
      try {
        fs.unlinkSync(hashFileFor(h.skillPath));
      } catch {
        // no sidecar
      }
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
