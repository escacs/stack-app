import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getGitRemoteUrl, resolveStackPath, runGit } from './config.mjs';

const VALID_ROLES = new Set(['admin', 'maintainer', 'contributor', 'reader', 'local-owner']);
const VALID_WORKFLOWS = new Set(['direct-push', 'pull-request', 'fork-pr', 'read-only']);

export function parseGitHubOwnerRepo(remoteUrl) {
  if (!remoteUrl || typeof remoteUrl !== 'string') return null;
  const s = remoteUrl.trim();
  const httpsMatch = s.match(/^https?:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git|\/)?$/);
  if (httpsMatch) return httpsMatch[1];
  const sshMatch = s.match(/^(?:ssh:\/\/)?git@github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git|\/)?$/);
  if (sshMatch) return sshMatch[1];
  return null;
}

function defaultRunGh(args, opts = {}) {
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

function detectLocalDefaultBranch(stackPath) {
  if (!stackPath) return null;
  const originHead = runGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], stackPath);
  if (originHead.ok && originHead.stdout) {
    return originHead.stdout.replace(/^origin\//, '').trim() || null;
  }
  const head = runGit(['symbolic-ref', '--short', 'HEAD'], stackPath);
  if (head.ok && head.stdout) {
    return head.stdout.trim() || null;
  }
  return null;
}

/**
 * Inspect classic branch protection (`GET /repos/<o>/<r>/branches/<b>/protection`)
 * and/or repository rulesets (`GET /repos/<o>/<r>/rules/branches/<b>`).
 */
export function parseBranchProtection(protection, rules) {
  let defaultBranchProtected = false;
  let requiresPullRequest = false;
  let requiredApprovals = 0;
  let enforceAdmins = false;

  if (protection && typeof protection === 'object' && !Array.isArray(protection)) {
    defaultBranchProtected = true;
    const prReviews = protection.required_pull_request_reviews;
    if (prReviews && typeof prReviews === 'object') {
      requiresPullRequest = true;
      const count = Number(prReviews.required_approving_review_count);
      if (Number.isFinite(count) && count > 0) {
        requiredApprovals = count;
      }
    }
    if (protection.enforce_admins && typeof protection.enforce_admins === 'object') {
      enforceAdmins = Boolean(protection.enforce_admins.enabled);
    }
  }

  if (Array.isArray(rules) && rules.length > 0) {
    for (const rule of rules) {
      if (!rule || typeof rule !== 'object') continue;
      const type = String(rule.type || '');
      if (type === 'pull_request') {
        defaultBranchProtected = true;
        requiresPullRequest = true;
        const count = Number(rule.parameters?.required_approving_review_count);
        if (Number.isFinite(count) && count > requiredApprovals) {
          requiredApprovals = count;
        }
      } else if (type === 'non_fast_forward' || type === 'update' || type === 'deletion' || type === 'required_status_checks') {
        defaultBranchProtected = true;
      }
    }
  }

  return {
    defaultBranchProtected,
    requiresPullRequest,
    requiredApprovals,
    enforceAdmins,
  };
}

/**
 * Pure GitHub-native permissions resolver.
 * Computes role, source, capabilities, recommendedWorkflow, and publishMode.
 */
export function resolveGitHubAccess({
  hasGithubRemote = false,
  signedIn = false,
  repoMeta = null,
  branchProtection = null,
  branchRules = null,
  localDefaultBranch = null,
  stackWritable = false,
} = {}) {
  if (hasGithubRemote && signedIn && repoMeta && typeof repoMeta === 'object') {
    const perms = repoMeta.permissions || {};
    const admin = Boolean(perms.admin);
    const maintain = Boolean(perms.maintain);
    const push = Boolean(perms.push);
    const archived = Boolean(repoMeta.archived);
    const allowForking = Boolean(repoMeta.allow_forking);
    const defaultBranch = repoMeta.default_branch ? String(repoMeta.default_branch) : localDefaultBranch;

    const {
      defaultBranchProtected,
      requiresPullRequest,
      requiredApprovals,
      enforceAdmins,
    } = parseBranchProtection(branchProtection, branchRules);

    let role = 'reader';
    let roleReason = 'github-read';
    if (admin) {
      role = 'admin';
      roleReason = 'github-admin';
    } else if (maintain) {
      role = 'maintainer';
      roleReason = 'github-maintain';
    } else if (push) {
      role = 'contributor';
      roleReason = 'github-push';
    }

    const canPushDirect = !archived && (admin || maintain || push) && (!defaultBranchProtected || (admin && !enforceAdmins));
    const canOpenPr = !archived && (admin || maintain || push || allowForking);
    const canMerge = !archived && (admin || maintain || (push && !requiresPullRequest));
    const canManageSettings = admin || maintain;

    let recommendedWorkflow;
    if (archived) {
      recommendedWorkflow = 'read-only';
    } else if (canPushDirect && !requiresPullRequest) {
      recommendedWorkflow = 'direct-push';
    } else if (admin || maintain || push) {
      recommendedWorkflow = 'pull-request';
    } else if (allowForking) {
      recommendedWorkflow = 'fork-pr';
    } else {
      recommendedWorkflow = 'read-only';
    }

    return {
      role,
      roleReason,
      source: 'github',
      defaultBranch: defaultBranch || null,
      defaultBranchProtected,
      requiresPullRequest,
      requiredApprovals,
      enforceAdmins,
      allowForking,
      archived,
      canPushDirect,
      canOpenPr,
      canMerge,
      canManageSettings,
      recommendedWorkflow,
      publishMode: recommendedWorkflow === 'direct-push' ? 'push' : 'pr',
    };
  }

  // Local-only or offline fallback
  const source = !hasGithubRemote && stackWritable ? 'local-owner' : 'offline';
  if (stackWritable) {
    return {
      role: 'local-owner',
      roleReason: hasGithubRemote ? 'offline-local-writable' : 'local-writable',
      source,
      defaultBranch: localDefaultBranch || null,
      defaultBranchProtected: false,
      requiresPullRequest: false,
      requiredApprovals: 0,
      enforceAdmins: false,
      allowForking: false,
      archived: false,
      canPushDirect: true,
      canOpenPr: false,
      canMerge: true,
      canManageSettings: true,
      recommendedWorkflow: 'direct-push',
      publishMode: 'push',
    };
  }

  return {
    role: 'reader',
    roleReason: hasGithubRemote ? 'offline-read-only' : 'local-read-only',
    source: 'offline',
    defaultBranch: localDefaultBranch || null,
    defaultBranchProtected: false,
    requiresPullRequest: false,
    requiredApprovals: 0,
    enforceAdmins: false,
    allowForking: false,
    archived: false,
    canPushDirect: false,
    canOpenPr: false,
    canMerge: false,
    canManageSettings: false,
    recommendedWorkflow: 'read-only',
    publishMode: 'pr',
  };
}

function applyTestOverrides(access, env) {
  const next = { ...access };
  const forcedRole = env.STACK_FORCE_ROLE ? String(env.STACK_FORCE_ROLE).trim().toLowerCase() : '';
  if (forcedRole && VALID_ROLES.has(forcedRole)) {
    next.role = forcedRole;
    next.roleReason = 'STACK_FORCE_ROLE';
    if (forcedRole === 'admin' || forcedRole === 'maintainer') {
      next.canPushDirect = true;
      next.canOpenPr = true;
      next.canMerge = true;
      next.canManageSettings = true;
      next.recommendedWorkflow = 'direct-push';
    } else if (forcedRole === 'contributor') {
      next.canPushDirect = false;
      next.canOpenPr = true;
      next.canMerge = false;
      next.canManageSettings = false;
      next.defaultBranchProtected = true;
      next.requiresPullRequest = true;
      next.recommendedWorkflow = 'pull-request';
    } else if (forcedRole === 'reader') {
      next.canPushDirect = false;
      next.canOpenPr = false;
      next.canMerge = false;
      next.canManageSettings = false;
      next.recommendedWorkflow = 'read-only';
    } else if (forcedRole === 'local-owner') {
      next.canPushDirect = true;
      next.canOpenPr = false;
      next.canMerge = true;
      next.canManageSettings = true;
      next.recommendedWorkflow = 'direct-push';
    }
  }

  const forcedWorkflow = env.STACK_FORCE_WORKFLOW ? String(env.STACK_FORCE_WORKFLOW).trim().toLowerCase() : '';
  if (forcedWorkflow && VALID_WORKFLOWS.has(forcedWorkflow)) {
    next.recommendedWorkflow = forcedWorkflow;
    next.roleReason = forcedRole ? `${next.roleReason}+STACK_FORCE_WORKFLOW` : 'STACK_FORCE_WORKFLOW';
    if (forcedWorkflow === 'direct-push') {
      next.canPushDirect = true;
      next.requiresPullRequest = false;
    } else if (forcedWorkflow === 'pull-request') {
      next.canPushDirect = false;
      next.canOpenPr = true;
      next.defaultBranchProtected = true;
      next.requiresPullRequest = true;
    } else if (forcedWorkflow === 'fork-pr') {
      next.canPushDirect = false;
      next.canOpenPr = true;
      next.allowForking = true;
    } else if (forcedWorkflow === 'read-only') {
      next.canPushDirect = false;
      next.canOpenPr = false;
      next.canMerge = false;
    }
  }

  next.publishMode = next.recommendedWorkflow === 'direct-push' ? 'push' : 'pr';
  return next;
}

/**
 * Resolves the caller's GitHub identity, repository permissions, branch protection /
 * rulesets, and derived capabilities for a stack repository.
 */
export function resolveAuth(stackPath, opts = {}) {
  const env = opts.env || process.env;
  const runGh = opts.runGh || defaultRunGh;
  const offline = env.STACK_OFFLINE === '1' || env.STACK_OFFLINE === 'true';
  const remote = stackPath ? getGitRemoteUrl(stackPath) : null;
  const repoSlug = parseGitHubOwnerRepo(remote);
  const hasGithubRemote = Boolean(repoSlug);
  const localDefaultBranch = detectLocalDefaultBranch(stackPath);

  let user = {
    login: getLocalUsername(env),
    name: null,
    avatarUrl: null,
    source: 'local',
  };
  let signedIn = false;

  if (env.STACK_FORCE_USER && env.STACK_FORCE_USER.trim()) {
    const forced = env.STACK_FORCE_USER.trim();
    user = {
      login: forced,
      name: forced,
      avatarUrl: null,
      source: 'env',
    };
    signedIn = !offline;
  } else if (!offline) {
    const userRes = runGh(['api', 'user', '--jq', '{login,name,avatar_url}'], { env, timeout: 5000 });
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
          signedIn = true;
        }
      } catch {
        // ignore malformed JSON
      }
    }
  }

  let repoMeta = null;
  let branchProtection = null;
  let branchRules = null;

  if (hasGithubRemote && signedIn && !offline) {
    const repoRes = runGh(['api', `repos/${repoSlug}`], { env, timeout: 5000 });
    if (repoRes.ok && repoRes.stdout) {
      try {
        const parsed = JSON.parse(repoRes.stdout);
        if (parsed && typeof parsed === 'object') {
          repoMeta = parsed;
          const branch = parsed.default_branch ? String(parsed.default_branch) : localDefaultBranch;
          if (branch) {
            const protRes = runGh(
              ['api', `repos/${repoSlug}/branches/${encodeURIComponent(branch)}/protection`],
              { env, timeout: 5000 },
            );
            if (protRes.ok && protRes.stdout) {
              try {
                branchProtection = JSON.parse(protRes.stdout);
              } catch {
                branchProtection = null;
              }
            } else {
              // 404/403 (e.g. org uses Repository Rulesets or caller is non-admin):
              // probe branch rulesets which are readable by anyone with read access.
              const rulesRes = runGh(
                ['api', `repos/${repoSlug}/rules/branches/${encodeURIComponent(branch)}`],
                { env, timeout: 5000 },
              );
              if (rulesRes.ok && rulesRes.stdout) {
                try {
                  const parsedRules = JSON.parse(rulesRes.stdout);
                  if (Array.isArray(parsedRules)) {
                    branchRules = parsedRules;
                  }
                } catch {
                  branchRules = null;
                }
              }
            }
          }
        }
      } catch {
        repoMeta = null;
      }
    }
  }

  const stackWritable = isWritableDir(stackPath);
  const baseAccess = resolveGitHubAccess({
    hasGithubRemote,
    signedIn,
    repoMeta,
    branchProtection,
    branchRules,
    localDefaultBranch,
    stackWritable,
  });
  const access = applyTestOverrides(baseAccess, env);

  return {
    signedIn,
    login: signedIn ? user.login : null,
    name: user.name,
    avatarUrl: user.avatarUrl,
    role: access.role,
    publishMode: access.publishMode,
    source: access.source,
    repoSlug,
    defaultBranch: access.defaultBranch,
    defaultBranchProtected: access.defaultBranchProtected,
    requiresPullRequest: access.requiresPullRequest,
    requiredApprovals: access.requiredApprovals,
    enforceAdmins: access.enforceAdmins,
    allowForking: access.allowForking,
    archived: access.archived,
    canPushDirect: access.canPushDirect,
    canOpenPr: access.canOpenPr,
    canMerge: access.canMerge,
    canManageSettings: access.canManageSettings,
    recommendedWorkflow: access.recommendedWorkflow,
    // CLI convenience fields
    user,
    roleReason: access.roleReason,
    canMutate: access.canPushDirect || access.canOpenPr,
    ghSignedIn: signedIn,
    offline,
    stackPath: stackPath || null,
    remote,
    githubRepo: repoSlug,
  };
}

/**
 * Enforces that the caller can contribute to the stack repository (either
 * push directly or open a pull request / fork PR).
 * Exits with code `77` (Forbidden) if `recommendedWorkflow === 'read-only'`.
 */
export function requireCanContribute(stackPath, opts = {}) {
  const auth = resolveAuth(stackPath, opts);
  if ((!auth.canPushDirect && !auth.canOpenPr) || auth.recommendedWorkflow === 'read-only') {
    let reason;
    if (auth.archived) {
      reason = `repository ${auth.repoSlug || auth.stackPath} is archived on GitHub (read-only).`;
    } else if (auth.repoSlug) {
      reason = `GitHub access to ${auth.repoSlug} is read-only (role: ${auth.role}, allowForking: ${auth.allowForking}). Ask a repository admin for write access or enable forking in GitHub repository settings.`;
    } else {
      reason = `stack repository checkout is read-only (role: ${auth.role}).`;
    }
    const err = new Error(`Forbidden: cannot contribute — ${reason}`);
    err.exitCode = 77;
    throw err;
  }
  return auth;
}

/** Backwards-compatible alias for `requireCanContribute`. */
export const requireAdmin = requireCanContribute;

export function authStatus(opts = {}) {
  const resolved = resolveStackPath(opts);
  const auth = resolveAuth(resolved ? resolved.path : null, opts);
  return {
    command: 'auth',
    action: 'status',
    ...auth,
  };
}
