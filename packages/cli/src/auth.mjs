import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getGitRemoteUrl, resolveStackPath } from './config.mjs';

const VALID_ROLES = new Set(['admin', 'member', 'local-owner']);
const PRINCIPAL_RE = /^@?[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?$/;

export function parseGitHubOwnerRepo(remoteUrl) {
  if (!remoteUrl || typeof remoteUrl !== 'string') return null;
  const s = remoteUrl.trim();
  const httpsMatch = s.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git|\/)?$/);
  if (httpsMatch) return httpsMatch[1];
  const sshMatch = s.match(/^(?:ssh:\/\/)?git@github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git|\/)?$/);
  if (sshMatch) return sshMatch[1];
  return null;
}

export function readStackAdmins(stackPath) {
  const filePath = stackPath ? path.join(stackPath, 'stack-admins.json') : null;
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      version: 1,
      admins: [],
      publish: 'push',
      exists: false,
      path: filePath,
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { version: 1, admins: [], publish: 'push', exists: true, path: filePath };
    }
    return {
      version: Number(parsed.version) || 1,
      admins: Array.isArray(parsed.admins) ? parsed.admins.map(String).filter(Boolean) : [],
      publish: parsed.publish === 'pr' ? 'pr' : 'push',
      exists: true,
      path: filePath,
    };
  } catch {
    return { version: 1, admins: [], publish: 'push', exists: true, path: filePath };
  }
}

export function writeStackAdmins(stackPath, config) {
  const filePath = path.join(stackPath, 'stack-admins.json');
  const payload = {
    version: 1,
    admins: Array.isArray(config.admins) ? config.admins.map(String).filter(Boolean) : [],
    publish: config.publish === 'pr' ? 'pr' : 'push',
  };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return { ...payload, exists: true, path: filePath };
}

function runGh(args, opts = {}) {
  try {
    const out = execFileSync('gh', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: opts.timeout || 5000,
      env: opts.env || process.env,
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

function isWritableDir(dirPath) {
  if (!dirPath) return false;
  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function getLocalUsername(env) {
  if (env.USER && env.USER.trim()) return env.USER.trim();
  if (env.USERNAME && env.USERNAME.trim()) return env.USERNAME.trim();
  try {
    return os.userInfo().username || 'local';
  } catch {
    return 'local';
  }
}

function isListedAdmin(login, admins) {
  if (!login || !Array.isArray(admins)) return false;
  const cleanLogin = String(login).replace(/^@/, '').toLowerCase();
  return admins.some((a) => String(a).replace(/^@/, '').toLowerCase() === cleanLogin);
}

export function isAdminRole(role) {
  return role === 'admin' || role === 'local-owner';
}

/**
 * Resolves the caller's identity and authorization role for a stack repository.
 */
export function resolveAuth(stackPath, opts = {}) {
  const env = opts.env || process.env;
  const offline = env.STACK_OFFLINE === '1' || env.STACK_OFFLINE === 'true';
  const adminsConfig = readStackAdmins(stackPath);
  const remote = stackPath ? getGitRemoteUrl(stackPath) : null;
  const ghRepo = parseGitHubOwnerRepo(remote);

  let user = {
    login: getLocalUsername(env),
    name: null,
    avatarUrl: null,
    source: 'local',
  };
  let ghSignedIn = false;

  if (env.STACK_FORCE_USER && env.STACK_FORCE_USER.trim()) {
    const forced = env.STACK_FORCE_USER.trim();
    user = {
      login: forced,
      name: forced,
      avatarUrl: null,
      source: 'env',
    };
    ghSignedIn = !offline;
  } else if (!offline) {
    const statusRes = runGh(['auth', 'status'], { env, timeout: 4000 });
    if (statusRes.ok) {
      const userRes = runGh(['api', 'user'], { env, timeout: 5000 });
      if (userRes.ok && userRes.stdout) {
        try {
          const parsed = JSON.parse(userRes.stdout);
          if (parsed && parsed.login) {
            user = {
              login: String(parsed.login),
              name: parsed.name ? String(parsed.name) : null,
              avatarUrl: parsed.avatar_url ? String(parsed.avatar_url) : null,
              source: 'gh',
            };
            ghSignedIn = true;
          }
        } catch {
          // ignore malformed JSON
        }
      }
    }
  }

  let role = 'member';
  let roleReason = 'default';

  const forcedRole = env.STACK_FORCE_ROLE ? String(env.STACK_FORCE_ROLE).trim().toLowerCase() : '';
  if (forcedRole && VALID_ROLES.has(forcedRole)) {
    role = forcedRole;
    roleReason = 'STACK_FORCE_ROLE';
  } else if (ghRepo && ghSignedIn && !offline) {
    const permRes = runGh(['api', `repos/${ghRepo}`, '--jq', '.permissions'], { env, timeout: 5000 });
    if (permRes.ok && permRes.stdout) {
      try {
        const perms = JSON.parse(permRes.stdout);
        if (perms && (perms.admin || perms.maintain)) {
          role = 'admin';
          roleReason = perms.admin ? 'github-admin' : 'github-maintain';
        } else if (perms && perms.push && isListedAdmin(user.login, adminsConfig.admins)) {
          role = 'admin';
          roleReason = 'github-push+stack-admins';
        } else {
          role = 'member';
          roleReason = 'github-permissions';
        }
      } catch {
        role = 'member';
        roleReason = 'github-permissions-unavailable';
      }
    } else if (isWritableDir(stackPath)) {
      role = 'local-owner';
      roleReason = 'local-writable';
    } else {
      role = 'member';
      roleReason = 'github-permissions-unavailable';
    }
  } else if (isWritableDir(stackPath)) {
    role = 'local-owner';
    roleReason = 'local-writable';
  } else {
    role = 'member';
    roleReason = stackPath ? 'read-only' : 'no-stack-repo';
  }

  return {
    user,
    role,
    roleReason,
    canMutate: isAdminRole(role),
    ghSignedIn,
    offline,
    stackPath: stackPath || null,
    remote,
    githubRepo: ghRepo,
    publishMode: adminsConfig.publish,
    admins: adminsConfig.admins,
    adminsFileExists: adminsConfig.exists,
  };
}

/**
 * Enforces admin or local-owner role for mutating stack repo commands.
 * Throws an error with `exitCode = 77` when the caller has role `member`.
 */
export function requireAdmin(stackPath, opts = {}) {
  const auth = resolveAuth(stackPath, opts);
  if (!auth.canMutate) {
    const err = new Error(
      `Forbidden: admin or local-owner role required (current role: ${auth.role}).`,
    );
    err.exitCode = 77;
    throw err;
  }
  return auth;
}

export function authStatus(opts = {}) {
  const resolved = resolveStackPath(opts);
  const auth = resolveAuth(resolved ? resolved.path : null, opts);
  return {
    command: 'auth',
    action: 'status',
    ...auth,
  };
}

export function authAdminsList(stackPath, opts = {}) {
  const cfg = readStackAdmins(stackPath);
  const auth = resolveAuth(stackPath, opts);
  return {
    command: 'auth',
    action: 'admins-list',
    path: cfg.path,
    exists: cfg.exists,
    publish: cfg.publish,
    admins: cfg.admins,
    role: auth.role,
    canMutate: auth.canMutate,
  };
}

export function authAdminsAdd(stackPath, principal, opts = {}) {
  if (!principal || !PRINCIPAL_RE.test(String(principal).trim())) {
    const err = new Error('Usage: stack auth admins add <user-or-@org/team>');
    err.exitCode = 2;
    throw err;
  }
  requireAdmin(stackPath, opts);
  const clean = String(principal).trim();
  const cfg = readStackAdmins(stackPath);
  const exists = cfg.admins.some((a) => a.toLowerCase() === clean.toLowerCase());
  const nextAdmins = exists ? cfg.admins : [...cfg.admins, clean];
  const saved = writeStackAdmins(stackPath, { ...cfg, admins: nextAdmins });
  return {
    command: 'auth',
    action: 'admins-add',
    principal: clean,
    added: !exists,
    admins: saved.admins,
    path: saved.path,
  };
}

export function authAdminsRemove(stackPath, principal, opts = {}) {
  if (!principal || !String(principal).trim()) {
    const err = new Error('Usage: stack auth admins remove <user-or-@org/team>');
    err.exitCode = 2;
    throw err;
  }
  requireAdmin(stackPath, opts);
  const clean = String(principal).trim();
  const cfg = readStackAdmins(stackPath);
  const nextAdmins = cfg.admins.filter((a) => a.toLowerCase() !== clean.toLowerCase());
  if (nextAdmins.length === cfg.admins.length) {
    const err = new Error(`Admin not found: ${clean}`);
    err.exitCode = 4;
    throw err;
  }
  const saved = writeStackAdmins(stackPath, { ...cfg, admins: nextAdmins });
  return {
    command: 'auth',
    action: 'admins-remove',
    principal: clean,
    removed: true,
    admins: saved.admins,
    path: saved.path,
  };
}
