import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_PATH = path.resolve(__dirname, '..', 'package.json');

export const STACK_KNOWN_DIRS = [
  'skills',
  'components',
  'styles',
  'presets',
  'workers',
  'templates',
  'libraries',
];

export function getHomeDir(env = process.env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function expandHome(p, env = process.env) {
  if (!p || typeof p !== 'string') return p;
  if (p === '~') return getHomeDir(env);
  if (p.startsWith('~/') || p.startsWith('~\\')) {
    return path.join(getHomeDir(env), p.slice(2));
  }
  return p;
}

export function getConfigDir(env = process.env) {
  const xdg = env.XDG_CONFIG_HOME;
  if (xdg && xdg.trim()) {
    return path.join(expandHome(xdg.trim(), env), 'stack');
  }
  return path.join(getHomeDir(env), '.config', 'stack');
}

export function getConfigPath(env = process.env) {
  return path.join(getConfigDir(env), 'config.json');
}

/**
 * Location of the Stack Desktop App's persistent config (`codes.escacs.stack`),
 * read as a fallback so a repo configured in the desktop app works in the CLI too.
 */
export function getDesktopAppConfigPath(env = process.env, platform = process.platform) {
  const home = getHomeDir(env);
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'codes.escacs.stack', 'config.json');
  }
  if (platform === 'win32') {
    const appData = env.APPDATA && env.APPDATA.trim()
      ? expandHome(env.APPDATA.trim(), env)
      : path.join(home, 'AppData', 'Roaming');
    return path.join(appData, 'codes.escacs.stack', 'config.json');
  }
  const xdg = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim()
    ? expandHome(env.XDG_CONFIG_HOME.trim(), env)
    : path.join(home, '.config');
  return path.join(xdg, 'codes.escacs.stack', 'config.json');
}

export function readDesktopAppConfig(env = process.env, platform = process.platform) {
  const filePath = getDesktopAppConfigPath(env, platform);
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function defaultConfig() {
  return {
    stackPath: null,
    stackRepo: null,
    marketplaces: [],
    worker: null,
  };
}

export function readConfig(env = process.env) {
  const filePath = getConfigPath(env);
  if (!fs.existsSync(filePath)) {
    return defaultConfig();
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return defaultConfig();
    }
    return {
      ...defaultConfig(),
      ...parsed,
      marketplaces: Array.isArray(parsed.marketplaces) ? parsed.marketplaces : [],
    };
  } catch {
    return defaultConfig();
  }
}

export function writeConfig(config, env = process.env) {
  const filePath = getConfigPath(env);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const normalized = {
    ...defaultConfig(),
    ...config,
    marketplaces: Array.isArray(config?.marketplaces) ? config.marketplaces : [],
  };
  const payload = JSON.stringify(normalized, null, 2) + '\n';
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
  return normalized;
}

export function updateConfig(mutator, env = process.env) {
  const current = readConfig(env);
  const next = typeof mutator === 'function' ? mutator({ ...current }) : { ...current, ...mutator };
  return writeConfig(next, env);
}

export function isStackRepo(dirPath) {
  if (!dirPath) return false;
  try {
    const stat = fs.statSync(dirPath);
    if (!stat.isDirectory()) return false;
  } catch {
    return false;
  }
  if (fs.existsSync(path.join(dirPath, 'catalog.json'))) return true;
  if (fs.existsSync(path.join(dirPath, 'tools', 'stack', 'cli.mjs'))) return true;
  for (const d of STACK_KNOWN_DIRS) {
    try {
      if (fs.statSync(path.join(dirPath, d)).isDirectory()) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

/**
 * Resolves the stack repository path in priority order:
 * 1. Explicit `--stack` CLI option
 * 2. `STACK_DIR` env var
 * 3. `ESCACS_STACK` env var
 * 4. `stackPath` from `~/.config/stack/config.json`
 * 5. `stackPath` from the Stack Desktop App config (if present)
 * 6. `~/stack`
 * 7. `~/escacs/stack`
 */
export function resolveStackPath(opts = {}) {
  const env = opts.env || process.env;
  const candidates = [];

  if (opts.stackPath) {
    candidates.push({ source: 'flag', path: path.resolve(expandHome(opts.stackPath, env)) });
  }
  if (env.STACK_DIR && env.STACK_DIR.trim()) {
    candidates.push({ source: 'STACK_DIR', path: path.resolve(expandHome(env.STACK_DIR.trim(), env)) });
  }
  if (env.ESCACS_STACK && env.ESCACS_STACK.trim()) {
    candidates.push({ source: 'ESCACS_STACK', path: path.resolve(expandHome(env.ESCACS_STACK.trim(), env)) });
  }

  const cfg = readConfig(env);
  if (cfg.stackPath) {
    candidates.push({ source: 'config', path: path.resolve(expandHome(cfg.stackPath, env)) });
  }

  const desktopCfg = readDesktopAppConfig(env, opts.platform);
  if (desktopCfg && typeof desktopCfg.stackPath === 'string' && desktopCfg.stackPath.trim()) {
    candidates.push({ source: 'desktop-config', path: path.resolve(expandHome(desktopCfg.stackPath.trim(), env)) });
  }

  const home = getHomeDir(env);
  candidates.push({ source: 'default:~/stack', path: path.join(home, 'stack') });
  candidates.push({ source: 'default:~/escacs/stack', path: path.join(home, 'escacs', 'stack') });

  for (const c of candidates) {
    if (isStackRepo(c.path)) {
      return c;
    }
  }

  // If explicit flag/env was provided and exists as a directory (even if empty), return it
  for (const c of candidates) {
    if ((c.source === 'flag' || c.source === 'STACK_DIR' || c.source === 'ESCACS_STACK') && fs.existsSync(c.path)) {
      return c;
    }
  }

  return null;
}

export function requireStackPath(opts = {}) {
  const resolved = resolveStackPath(opts);
  if (!resolved) {
    throw new Error(
      'No stack repository found. Run `stack setup`, `stack repo init <dir>`, `stack repo connect <url-or-owner/repo>`, or pass `--stack <path>`.',
    );
  }
  return resolved.path;
}

export function getPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function runGit(args, cwd, opts = {}) {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: opts.timeout || 15000,
    });
    return { ok: true, stdout: out.trim(), stderr: '' };
  } catch (err) {
    return {
      ok: false,
      stdout: (err.stdout || '').toString().trim(),
      stderr: (err.stderr || err.message || '').toString().trim(),
      code: typeof err.status === 'number' ? err.status : 1,
    };
  }
}

export function getGitHead(dir) {
  const res = runGit(['rev-parse', 'HEAD'], dir);
  return res.ok && res.stdout ? res.stdout : null;
}

export function getGitRemoteUrl(dir, remote = 'origin') {
  const res = runGit(['remote', 'get-url', remote], dir);
  return res.ok && res.stdout ? res.stdout : null;
}
