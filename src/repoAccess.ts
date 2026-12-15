// Who may do what on the stack repository, from the auth report: the role
// word, the publish workflow, and the capability list the Repo role chip
// shows. Pure; shared by the header, Home, Repo, Marketplaces and Settings.
import type { AuthReport } from './bridge';

export type RepoWorkflow = NonNullable<AuthReport['recommendedWorkflow']>;

export function roleLabel(role: AuthReport['role'] | undefined): string {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'maintainer':
      return 'Maintainer';
    case 'contributor':
      return 'Contributor';
    case 'reader':
      return 'Reader';
    case 'local-owner':
      return 'Local owner';
    default:
      return 'Reader';
  }
}

export function resolveWorkflow(auth: AuthReport | null): RepoWorkflow {
  if (!auth) return 'read-only';
  if (auth.recommendedWorkflow) return auth.recommendedWorkflow;
  if (auth.canPushDirect) return 'direct-push';
  if (auth.canOpenPr) return 'pull-request';
  if (auth.role === 'admin' || auth.role === 'maintainer' || auth.role === 'local-owner') {
    return auth.publishMode === 'push' ? 'direct-push' : 'pull-request';
  }
  if (auth.role === 'contributor') return 'pull-request';
  return 'read-only';
}

export function workflowLabel(wf: RepoWorkflow): string {
  switch (wf) {
    case 'direct-push':
      return 'Direct push';
    case 'pull-request':
      return 'Pull request';
    case 'fork-pr':
      return 'Fork & PR';
    case 'read-only':
      return 'Read-only';
  }
}

/** True when the account can push to, or open pull requests on, the stack repo. */
export function canManageRepo(auth: AuthReport | null): boolean {
  if (!auth) return false;
  if (auth.recommendedWorkflow === 'read-only') return false;
  if (auth.canPushDirect !== undefined || auth.canOpenPr !== undefined) {
    return Boolean(auth.canPushDirect || auth.canOpenPr);
  }
  return (
    auth.role === 'admin' ||
    auth.role === 'maintainer' ||
    auth.role === 'contributor' ||
    auth.role === 'local-owner'
  );
}

export function branchProtectionSummary(auth: AuthReport | null): string {
  const branch = auth?.defaultBranch || 'main';
  if (auth?.defaultBranchProtected) {
    if (auth.requiresPullRequest) {
      const n = auth.requiredApprovals ?? 0;
      const approvalText = n > 0 ? `, ${n} ${n === 1 ? 'approval' : 'approvals'}` : '';
      return `${branch} · Protected (PR required${approvalText})`;
    }
    return `${branch} · Protected`;
  }
  return `${branch} · Direct push allowed`;
}

export type Capability = { key: string; label: string; allowed: boolean };

export function resolveCapabilities(auth: AuthReport | null): Capability[] {
  const isOwnerOrAdmin = auth?.role === 'admin' || auth?.role === 'local-owner';
  const isMaintainer = auth?.role === 'maintainer';
  const isContributor = auth?.role === 'contributor';
  const canPushDirect =
    auth?.canPushDirect ?? (isOwnerOrAdmin && !auth?.defaultBranchProtected && auth?.publishMode !== 'pr');
  const canOpenPr = auth?.canOpenPr ?? (isOwnerOrAdmin || isMaintainer || isContributor);
  const canMerge = auth?.canMerge ?? (isOwnerOrAdmin || isMaintainer);
  const canManageSettings = auth?.canManageSettings ?? isOwnerOrAdmin;
  return [
    { key: 'push', label: 'Push directly', allowed: Boolean(canPushDirect) },
    { key: 'pr', label: 'Open pull requests', allowed: Boolean(canOpenPr) },
    { key: 'merge', label: 'Merge pull requests', allowed: Boolean(canMerge) },
    { key: 'settings', label: 'Manage settings', allowed: Boolean(canManageSettings) },
  ];
}
