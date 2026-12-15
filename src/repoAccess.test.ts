// Tests for stack repo access helpers (src/repoAccess.ts).
import { describe, expect, it } from 'vitest';
import type { AuthReport } from './bridge';
import { branchProtectionSummary, canManageRepo, resolveCapabilities, resolveWorkflow, roleLabel } from './repoAccess';

const auth = (over: Partial<AuthReport> = {}): AuthReport => ({
  signedIn: true,
  login: 'vikas',
  name: null,
  avatarUrl: null,
  role: 'maintainer',
  publishMode: 'pr',
  source: 'github',
  repoSlug: 'escacs/stack',
  defaultBranch: 'main',
  defaultBranchProtected: true,
  requiresPullRequest: true,
  requiredApprovals: 1,
  enforceAdmins: false,
  allowForking: true,
  archived: false,
  canPushDirect: false,
  canOpenPr: true,
  canMerge: true,
  canManageSettings: false,
  recommendedWorkflow: 'pull-request',
  ...over,
});

describe('repo access', () => {
  it('lets contributors with PR or push access manage the repo, never readers', () => {
    expect(canManageRepo(null)).toBe(false);
    expect(canManageRepo(auth())).toBe(true);
    expect(canManageRepo(auth({ canOpenPr: false, canPushDirect: false, recommendedWorkflow: 'direct-push' }))).toBe(false);
    expect(canManageRepo(auth({ recommendedWorkflow: 'read-only' }))).toBe(false);
  });

  it('labels roles and workflows', () => {
    expect(roleLabel('local-owner')).toBe('Local owner');
    expect(roleLabel(undefined)).toBe('Reader');
    expect(resolveWorkflow(null)).toBe('read-only');
    expect(resolveWorkflow(auth())).toBe('pull-request');
  });

  it('summarises branch protection and capabilities', () => {
    expect(branchProtectionSummary(auth())).toBe('main · Protected (PR required, 1 approval)');
    expect(branchProtectionSummary(auth({ defaultBranchProtected: false }))).toBe('main · Direct push allowed');
    const caps = resolveCapabilities(auth());
    expect(caps.map((c) => [c.key, c.allowed])).toEqual([
      ['push', false],
      ['pr', true],
      ['merge', true],
      ['settings', false],
    ]);
  });
});
