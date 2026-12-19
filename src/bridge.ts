// Typed wrapper over the Tauri bridge (see README.md "Bridge command
// surface"). In a plain browser the dev mock (dev/mock-app-bridge.js)
// provides window.__TAURI_INTERNALS__, so invoke() works unchanged.
import { invoke } from '@tauri-apps/api/core';
import { withOffline } from './stackArgs';

export type MarketplaceSource = {
  name: string;
  url: string;
  kind: 'claude-skills' | 'shadcn' | 'github' | 'skills.sh';
  enabled?: boolean;
};

export type AppConfig = {
  recentProjects: string[];
  stackPath: string | null;
  /** Custom git repo URL or owner/repo slug for provisioning a non-default stack. */
  stackRepo?: string | null;
  scanRoot: string | null;
  /** Extra scan roots beyond scanRoot; round-tripped verbatim by save_config. */
  scanRoots: string[];
  worker: string | null;
  project: string | null;
  /** Optional external marketplaces (claude-skills, skills.sh, shadcn, github). */
  marketplaces?: MarketplaceSource[];
  /** Saved remote projects (SSH hosts, T3 Connect environments). Hosts and paths only, no secrets. */
  remotes?: RemoteTarget[];
  /** Remote project execution mode: 'cli' (default) or 'shadow' (experimental agentless sync). */
  remoteMode?: 'cli' | 'shadow' | null;
  /** One-line notice when get_config recovered from a corrupt file, else null. Never persisted. */
  notice: string | null;
};

/** A project on another machine: an SSH host + folder, or a T3 Connect environment (optionally paired with an SSH host). */
export type RemoteTarget = {
  id: string;
  label: string;
  kind: 'ssh' | 't3-connect';
  /** ~/.ssh/config alias or user@host; empty for a T3 Connect environment with no SSH pairing yet. */
  host: string;
  port?: number | null;
  /** Project folder on the remote: /abs, ~/rel or login-relative. */
  projectPath: string;
  environmentId?: string | null;
};

export type ProjectReport = {
  path: string;
  valid: boolean;
  markers: string[];
  errors: string[];
};

/** Project-relative folders that could be unimported stack entries. */
export type ProjectFolders = { folders: string[] };

export type NodeStatus = {
  ok: boolean;
  version: string | null;
  major: number | null;
  error: string | null;
};

export type StackOut = { stdout: string; stderr: string; code: number; truncated: boolean };

export type ScanRepo = { path: string; name: string; hasLock: boolean; markers: string[] };

export type ScanOut = { root: string; roots: string[]; repos: ScanRepo[]; capped: boolean };

export type ScanRoots = { roots: string[]; stackPath: string | null };

export type StackLocation = { path: string | null; source: 'settings' | 'env' | 'auto' | 'missing' };

export type StackReport = {
  path: string;
  valid: boolean;
  source: string;
  git: boolean;
  cli: boolean;
  node: NodeStatus;
  /** Exactly one actionable message when valid is false, else null. */
  error: string | null;
};

/** Outcome of in-app provisioning: kept / cloned-gh / cloned-ssh / initialized, or manual with the one actionable error. */
export type ProvisionReport = {
  status: 'kept' | 'cloned-gh' | 'cloned-ssh' | 'initialized' | 'manual';
  path: string | null;
  message: string;
};

/** State of the ~/.local/bin/stack link. bin-not-on-PATH means linked but off PATH. */
export type CliStatus = {
  status: 'linked-ok' | 'missing' | 'points-elsewhere' | 'foreign-file' | 'bin-not-on-PATH';
  link: string;
  expected: string;
  actual: string | null;
  onPath: boolean;
  message: string;
};

export const pickFolder = (): Promise<string | null> => invoke('pick_folder');

/**
 * Adopt picker: native dialog starting in the project, confined to it. The
 * shell returns the project-relative folder, null on cancel, or a short
 * rejection (outside the project, not a folder).
 */
export const pickAdoptFolder = (projectDir: string): Promise<string | null> =>
  invoke('pick_adopt_folder', { projectDir });

export const getConfig = (): Promise<AppConfig> => invoke('get_config');

export const saveConfig = (config: AppConfig): Promise<null> =>
  invoke('save_config', { config });

export const addRecentProject = (path: string): Promise<AppConfig> =>
  invoke('add_recent_project', { path });

/**
 * Unlist a project: drop it from recents (and forget it as the remembered
 * selection). Only the app config changes; nothing on disk is touched.
 */
export const removeRecentProject = (path: string): Promise<AppConfig> =>
  invoke('remove_recent_project', { path });

type RemoteContext = {
  remotes: readonly RemoteTarget[];
  mode: 'cli' | 'shadow';
  stackPath: string | null;
};

let remoteCtxProvider: (() => RemoteContext) | null = null;

/** Registered once by store.ts so `remote:<id>` project keys route transparently. */
export function setRemoteProjectResolver(fn: () => RemoteContext): void {
  remoteCtxProvider = fn;
}

const REMOTE_KEY_PREFIX = 'remote:';

function resolveRemoteProject(projectDir: string): { target: RemoteTarget; mode: 'cli' | 'shadow'; stackPath: string | null } | null {
  if (!projectDir.startsWith(REMOTE_KEY_PREFIX)) return null;
  const id = projectDir.slice(REMOTE_KEY_PREFIX.length);
  const ctx = remoteCtxProvider?.();
  const target = ctx?.remotes.find((r) => r.id === id) ?? null;
  if (!target) throw new Error(`Saved remote project "${id}" was not found.`);
  return { target, mode: ctx?.mode ?? 'cli', stackPath: ctx?.stackPath ?? null };
}

function isCatalogOnlyStackCmd(subcommand: string, args: string[]): boolean {
  if (subcommand === 'list' || subcommand === 'show' || subcommand === 'search') return true;
  if (subcommand === 'preset' && (args[0] === 'list' || args[0] === 'show')) return true;
  return false;
}

export async function validateProject(path: string): Promise<ProjectReport> {
  const remote = resolveRemoteProject(path);
  if (remote) {
    const r = await remoteTest(remote.target);
    const valid = r.reachable && r.pathExists;
    const markers: string[] = [];
    if (r.hasStackToml) markers.push('stack.toml');
    const errors: string[] = [];
    if (!valid) errors.push(r.error ?? `${remote.target.label || remote.target.host}:${remote.target.projectPath} could not be reached.`);
    return { path, valid, markers, errors };
  }
  return invoke('validate_project', { path });
}

/** Folders that could be stack entries imported by hand (adopt suggestions). */
export function projectFolders(path: string): Promise<ProjectFolders> {
  if (path.startsWith(REMOTE_KEY_PREFIX)) return Promise.resolve({ folders: [] });
  return invoke('project_folders', { path });
}

/** One project file for the review-changes diff (read-only, confined to the project). */
export type ProjectFile = {
  exists: boolean;
  size: number;
  binary: boolean;
  /** Over the read cap: size only, no text. */
  truncated: boolean;
  text: string | null;
};

export function readProjectFile(projectDir: string, path: string): Promise<ProjectFile> {
  const remote = resolveRemoteProject(projectDir);
  if (remote) return invoke('remote_read_project_file', { target: remote.target, path });
  return invoke('read_project_file', { projectDir, path });
}

export const nodeStatus = (): Promise<NodeStatus> => invoke('node_status');

export function stackRun(
  subcommand: string,
  args: string[],
  projectDir: string,
  stackDir?: string | null,
): Promise<StackOut> {
  const finalArgs = withOffline(subcommand, args);
  const remote = resolveRemoteProject(projectDir);
  if (remote) {
    if (isCatalogOnlyStackCmd(subcommand, finalArgs)) {
      const localDir = stackDir || remote.stackPath || '.';
      return invoke('stack_run', {
        subcommand,
        args: finalArgs,
        projectDir: localDir,
        ...(stackDir ? { stackDir } : {}),
      });
    }
    return invoke('remote_stack_run', {
      target: remote.target,
      mode: remote.mode,
      subcommand,
      args: finalArgs,
      ...(stackDir ? { stackDir } : {}),
    });
  }
  return invoke('stack_run', {
    subcommand,
    args: finalArgs,
    projectDir,
    ...(stackDir ? { stackDir } : {}),
  });
}

/**
 * Scan configured roots for project folders (depth 1, stack.toml holders
 * first, 200-result cap). Explicit roots win; with neither, the shell scans its
 * defaults (stack parent plus ~/Projects, ~/dev, ~/code when they exist).
 * Explicit roots fail loudly; default roots are best-effort.
 */
export function scanProjects(opts: {
  root?: string | null;
  roots?: string[];
  stackDir?: string | null;
}): Promise<ScanOut> {
  return invoke('scan_projects', {
    ...(opts.root ? { root: opts.root } : {}),
    ...(opts.roots?.length ? { roots: opts.roots } : {}),
    ...(opts.stackDir ? { stackDir: opts.stackDir } : {}),
  });
}

/**
 * First-run validation: the dir must be a git checkout with HEAD, contain
 * tools/stack/cli.mjs, and node 22+ must be present.
 */
export function validateStack(stackDir?: string | null): Promise<StackReport> {
  return invoke('validate_stack', { ...(stackDir ? { stackDir } : {}) });
}

/**
 * Provision the stack checkout from the app: keep an existing checkout, else
 * gh clone, else batch-mode git/ssh clone. Accepts optional custom repo and
 * destination overrides. Never throws: failure is status manual.
 */
export function provisionStack(opts?: {
  repo?: string | null;
  dest?: string | null;
}): Promise<ProvisionReport> {
  return invoke('provision_stack', {
    ...(opts?.repo ? { repo: opts.repo } : {}),
    ...(opts?.dest ? { dest: opts.dest } : {}),
  });
}

/** Scaffold a new local stack repository at destDir and pin stackPath. */
export const initStackRepo = (destDir: string): Promise<ProvisionReport> =>
  invoke('init_stack_repo', { destDir });

/** Fast-forward pull the stack repository (`git -C <stackDir> pull --ff-only`). */
export function pullStack(stackDir?: string | null): Promise<string> {
  return invoke('pull_stack', { ...(stackDir ? { stackDir } : {}) });
}

/** Where the stack command link stands (never changes anything). */
export function stackCliStatus(stackDir?: string | null): Promise<CliStatus> {
  return invoke('stack_cli_status', { ...(stackDir ? { stackDir } : {}) });
}

/**
 * Link ~/.local/bin/stack at the checkout's bin/stack. Never replaces a
 * non-symlink or a link to something else (reports instead).
 */
export function linkStackCli(stackDir?: string | null): Promise<CliStatus> {
  return invoke('link_stack_cli', { ...(stackDir ? { stackDir } : {}) });
}

export type T3Status = {
  available: boolean;
  version: string | null;
  error: string | null;
};

export type WorktreeInfo = {
  path: string;
  branch: string | null;
  detached: boolean;
  isMain: boolean;
  isT3: boolean;
  hasLock: boolean;
  isCurrent: boolean;
};

export type T3ThreadInfo = {
  threadId: string;
  title: string;
  status: string;
  provider: string | null;
  model: string | null;
  branch: string | null;
  worktreePath: string | null;
  link: string | null;
  updatedAt: string | null;
  settled?: boolean;
  archived?: boolean;
  pinned?: boolean;
  pendingRequestCount?: number;
};

export type T3WorkspaceReport = {
  t3Available: boolean;
  t3Version: string | null;
  t3Error: string | null;
  registered: boolean;
  mainRoot: string;
  worktrees: WorktreeInfo[];
  threads: T3ThreadInfo[];
};

export type T3ThreadActionResult = {
  threadId: string;
  title: string | null;
  link: string | null;
  status: string | null;
};

export const t3Status = (): Promise<T3Status> => invoke('t3_status');

export const t3Workspace = (projectDir: string): Promise<T3WorkspaceReport> =>
  invoke('t3_workspace', { projectDir });

export const t3SendThread = (threadId: string, message: string): Promise<T3ThreadActionResult> =>
  invoke('t3_send_thread', { threadId, message });

export function t3StartThread(opts: {
  projectDir: string;
  message: string;
  title?: string | null;
  worktree?: string | null;
  branch?: string | null;
  provider?: string | null;
  model?: string | null;
}): Promise<T3ThreadActionResult> {
  return invoke('t3_start_thread', {
    projectDir: opts.projectDir,
    message: opts.message,
    ...(opts.title ? { title: opts.title } : {}),
    ...(opts.worktree ? { worktree: opts.worktree } : {}),
    ...(opts.branch ? { branch: opts.branch } : {}),
    ...(opts.provider ? { provider: opts.provider } : {}),
    ...(opts.model ? { model: opts.model } : {}),
  });
}

export function t3RegisterProject(projectDir: string, title?: string | null): Promise<string> {
  return invoke('t3_register_project', {
    projectDir,
    ...(title ? { title } : {}),
  });
}

export const t3OpenApp = (projectDir: string): Promise<void> =>
  invoke('t3_open_app', { projectDir });

/** A linked T3 Connect environment from `t3 environment list --json`. */
export type T3LinkedEnv = {
  environmentId: string;
  name: string;
  url: string | null;
  reachable: boolean;
  access: string | null;
};

/** A machine found locally that could become a remote host. */
export type DiscoveredHost = {
  /** ssh alias or Tailscale machine name. */
  name: string;
  /** Value for RemoteTarget.host: the ssh alias, or the MagicDNS name / Tailscale IP. */
  host: string;
  source: 'ssh-config' | 'tailscale';
  /** HostName from ~/.ssh/config (ssh-config only). */
  hostName?: string;
  user?: string;
  port?: number;
  /** Peer OS as Tailscale reports it (tailscale only). */
  os?: string;
  /** Always true for listed Tailscale peers; absent for ssh-config hosts (not probed). */
  online?: boolean;
};

export type T3EnvironmentsReport = {
  t3Available: boolean;
  /** Linked environments merged across T3CODE_HOME and every ~/.t3 / ~/.t3-* home. */
  environments: T3LinkedEnv[];
  error: string | null;
  /** ~/.ssh/config aliases, then online Tailscale peers no alias already reaches. */
  discoveredHosts: DiscoveredHost[];
  /** True when T3 Code Desktop's encrypted local connection-catalog.json exists. */
  desktopCatalogDetected?: boolean;
  /** Sign-in state from `t3 connect status --json`; null when t3 is missing or did not answer. */
  connect?: T3ConnectState | null;
};

/** T3 Connect sign-in state: booleans and a status word only, never account ids or tokens. */
export type T3ConnectState = {
  authenticated: boolean;
  linked: boolean;
  revoked: boolean;
  /** `reachability.status` as t3 reports it, e.g. "reachable". */
  reachability: string | null;
};

/** `--access` choices for `t3 environment link`. */
export const T3_ACCESS_MODES = ['read-only', 'approval-required', 'auto-accept-edits', 'auto', 'full-access'] as const;
export type T3AccessMode = (typeof T3_ACCESS_MODES)[number];

export type RemoteTestReport = {
  reachable: boolean;
  pathExists: boolean;
  hasStackToml: boolean;
  cliAvailable: boolean;
  nodeAvailable: boolean;
  nodeVersion: string | null;
  remoteOs: string | null;
  latencyMs: number;
  error: string | null;
};

export type RemoteStatusReport = {
  reachable: boolean;
  pathExists: boolean;
  hasStackToml: boolean;
  /** Entry ids imported in the remote project. */
  imported: string[];
  cliAvailable: boolean;
  source: 'stack-cli' | 'stack.toml' | 'none';
  error: string | null;
};

export type RemotePushResult = {
  ok: boolean;
  entryId: string;
  /** `<projectPath>/<dest>` on the remote. */
  remotePath: string;
  filesTransferred: number;
  message: string;
};

export type RemoteDiscoveredProject = {
  path: string;
  name: string;
  hasLock: boolean;
  markers: string[];
};

export type RemoteHostProbe = {
  reachable: boolean;
  latencyMs: number;
  remoteOs: string | null;
  gitAvailable: boolean;
  tarAvailable: boolean;
  nodeAvailable: boolean;
  nodeVersion: string | null;
  npmAvailable: boolean;
  cliAvailable: boolean;
  cliVersion: string | null;
  errorKind: 'auth' | 'hostkey' | 'unreachable' | 'other' | null;
  error: string | null;
};

export type RemoteSetupResult = {
  ok: boolean;
  cliAvailable: boolean;
  cliVersion: string | null;
  message: string;
};

/** Linked T3 Connect environments plus discovered hosts; never rejects for a missing t3 (t3Available: false). */
export const remoteListT3Environments = (): Promise<T3EnvironmentsReport> =>
  invoke('remote_list_t3_environments');

/** Runs `t3 environment link <url>` with an optional pairing code (from `t3 pair` there) and access mode; resolves to the refreshed list. */
export const remoteLinkT3Environment = (args: {
  url: string;
  pairingCode?: string | null;
  access?: T3AccessMode | null;
}): Promise<T3EnvironmentsReport> =>
  invoke('remote_link_t3_environment', {
    url: args.url,
    pairingCode: args.pairingCode ?? null,
    access: args.access ?? null,
  });

/** Concrete Host aliases from ~/.ssh/config (read-only). */
export const remoteListSshHosts = (): Promise<string[]> => invoke('remote_list_ssh_hosts');

/** Probe an SSH host for reachability, OS, git, tar, node, npm, and stack-cli. */
export function remoteProbeHost(opts: { host: string; port?: number | null }): Promise<RemoteHostProbe> {
  return invoke('remote_probe_host', {
    host: opts.host,
    ...(opts.port ? { port: opts.port } : {}),
  });
}

/** Install @escacs/stack-cli globally on a remote SSH host via npm. */
export function remoteSetupCli(opts: { host: string; port?: number | null }): Promise<RemoteSetupResult> {
  return invoke('remote_setup_cli', {
    host: opts.host,
    ...(opts.port ? { port: opts.port } : {}),
  });
}

/** Scan a remote host over SSH for project directories (`.git` / `stack.toml`). */
export function remoteScanProjects(opts: {
  host: string;
  port?: number | null;
  roots?: string[] | null;
}): Promise<RemoteDiscoveredProject[]> {
  return invoke('remote_scan_projects', {
    host: opts.host,
    ...(opts.port ? { port: opts.port } : {}),
    ...(opts.roots?.length ? { roots: opts.roots } : {}),
  });
}

/** SSH reachability plus project folder, stack.toml, stack-cli and node on the remote. */
export const remoteTest = (target: RemoteTarget): Promise<RemoteTestReport> =>
  invoke('remote_test', { target });

/** What the remote project has imported (stack-cli status, else stack.toml). */
export const remoteProjectStatus = (target: RemoteTarget): Promise<RemoteStatusReport> =>
  invoke('remote_project_status', { target });

/** Copy one stack entry's files into a remote project over SSH (no stack-cli needed there). */
export function remotePushEntry(opts: {
  target: RemoteTarget;
  entryId: string;
  stackPath?: string | null;
  dest?: string | null;
}): Promise<RemotePushResult> {
  return invoke('remote_push_entry', {
    target: opts.target,
    entryId: opts.entryId,
    ...(opts.stackPath ? { stackPathOverride: opts.stackPath } : {}),
    ...(opts.dest ? { destOverride: opts.dest } : {}),
  });
}

/** Fetch an external HTTPS marketplace catalog via the Rust shell (avoids loosening webview CSP). */
export const marketplaceFetch = (url: string): Promise<string> =>
  invoke('marketplace_fetch', { url });

/** Install a marketplace skill or component into projectDir via @escacs/stack-cli (or SSH for remote projects). */
export function marketplaceInstall(opts: {
  source: string;
  projectDir: string;
  to?: string | null;
  dryRun?: boolean;
}): Promise<StackOut> {
  const remote = resolveRemoteProject(opts.projectDir);
  if (remote) {
    return invoke('remote_marketplace_install', {
      target: remote.target,
      mode: remote.mode,
      source: opts.source,
      ...(opts.to ? { to: opts.to } : {}),
      ...(opts.dryRun ? { dryRun: true } : {}),
    });
  }
  return invoke('marketplace_install', {
    source: opts.source,
    projectDir: opts.projectDir,
    ...(opts.to ? { to: opts.to } : {}),
    ...(opts.dryRun ? { dryRun: true } : {}),
  });
}

export type AuthReport = {
  signedIn: boolean;
  login: string | null;
  name: string | null;
  avatarUrl: string | null;
  role: 'admin' | 'maintainer' | 'contributor' | 'reader' | 'member' | 'local-owner';
  publishMode: 'pr' | 'push';
  source: 'github' | 'local-owner' | 'offline';
  repoSlug: string | null;
  defaultBranch: string | null;
  defaultBranchProtected: boolean;
  requiresPullRequest: boolean;
  requiredApprovals: number;
  enforceAdmins: boolean;
  allowForking: boolean;
  archived: boolean;
  canPushDirect: boolean;
  canOpenPr: boolean;
  canMerge: boolean;
  canManageSettings: boolean;
  recommendedWorkflow: 'direct-push' | 'pull-request' | 'fork-pr' | 'read-only';
};

/** Probe GitHub / local auth status, repository permissions, and branch protection / rulesets. */
export function authStatus(stackDir?: string | null): Promise<AuthReport> {
  return invoke('auth_status', { ...(stackDir ? { stackDir } : {}) });
}

/** Update stack-admins.json (add/remove admin or set publish mode). Admin/local-owner only. */
export function repoManageAdmins(opts: {
  stackDir?: string | null;
  action: 'add' | 'remove' | 'set-publish';
  target?: string | null;
  publishMode?: 'pr' | 'push' | null;
}): Promise<AuthReport> {
  return invoke('repo_manage_admins', {
    ...(opts.stackDir ? { stackDir: opts.stackDir } : {}),
    action: opts.action,
    ...(opts.target ? { target: opts.target } : {}),
    ...(opts.publishMode ? { publishMode: opts.publishMode } : {}),
  });
}

/** Curate a new entry into the stack repository. Admin/local-owner only. */
export function repoCurateEntry(opts: {
  stackDir?: string | null;
  source: string;
  kind?: string | null;
  name?: string | null;
  summary?: string | null;
  tags?: string[] | null;
}): Promise<StackOut> {
  return invoke('repo_curate_entry', {
    ...(opts.stackDir ? { stackDir: opts.stackDir } : {}),
    source: opts.source,
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.name ? { name: opts.name } : {}),
    ...(opts.summary ? { summary: opts.summary } : {}),
    ...(opts.tags?.length ? { tags: opts.tags } : {}),
  });
}

/** Update metadata (summary, tags, status) of a stack catalog entry. Admin/local-owner only. */
export function repoUpdateEntry(opts: {
  stackDir?: string | null;
  id: string;
  summary?: string | null;
  tags?: string[] | null;
  status?: string | null;
}): Promise<StackOut> {
  return invoke('repo_update_entry', {
    ...(opts.stackDir ? { stackDir: opts.stackDir } : {}),
    id: opts.id,
    ...(opts.summary ? { summary: opts.summary } : {}),
    ...(opts.tags ? { tags: opts.tags } : {}),
    ...(opts.status ? { status: opts.status } : {}),
  });
}

/** Remove an entry from the stack repository. Admin/local-owner only. */
export function repoRemoveEntry(opts: {
  stackDir?: string | null;
  id: string;
}): Promise<StackOut> {
  return invoke('repo_remove_entry', {
    ...(opts.stackDir ? { stackDir: opts.stackDir } : {}),
    id: opts.id,
  });
}

export type RepoPrInfo = {
  number: number;
  title: string;
  url: string;
  branch: string;
  state: string;
  isDraft: boolean;
  reviewDecision: string | null;
  mergeable: string | null;
  checksState: 'passing' | 'failing' | 'pending' | 'none';
};

export type RepoSyncStatus = {
  branch: string;
  defaultBranch: string;
  dirtyCount: number;
  changedFiles: string[];
  ahead: number;
  behind: number;
  currentPr: RepoPrInfo | null;
  openPrs: RepoPrInfo[];
};

export type RepoPublishResult = {
  command: 'repo';
  action: 'publish';
  nothingToPublish: boolean;
  mode: 'pr' | 'push';
  workflow: 'direct-push' | 'pull-request' | 'fork-pr' | 'read-only';
  path: string;
  branch: string;
  commit: string;
  message?: string;
  filesChanged?: number;
  pushed: boolean;
  updatedExistingPr?: boolean;
  prUrl?: string | null;
  prNumber?: number | null;
  prCommand?: string;
};

/** Live git + GitHub PR synchronization status for the stack checkout. */
export function repoSyncStatus(stackDir?: string | null): Promise<RepoSyncStatus> {
  return invoke('repo_sync_status', { ...(stackDir ? { stackDir } : {}) });
}

/**
 * Unified diff of uncommitted changes in the stack checkout; with `filePath`
 * (as `RepoSyncStatus.changedFiles` lists it) only that file. Empty string
 * when the file is unchanged.
 */
export function repoDiff(stackDir?: string | null, filePath?: string | null): Promise<string> {
  return invoke('repo_diff', {
    ...(stackDir ? { stackDir } : {}),
    ...(filePath ? { path: filePath } : {}),
  });
}

/** Commit and publish curated stack repo changes (direct push or streamlined PR). */
export function repoPublish(opts: {
  stackDir?: string | null;
  message?: string | null;
  /** Pull request description (multi-line). */
  body?: string | null;
  /** Branch to create when publishing from the default branch (`stack/<login>/...`). */
  branch?: string | null;
  pr?: boolean;
  draft?: boolean;
}): Promise<StackOut> {
  return invoke('repo_publish', {
    ...(opts.stackDir ? { stackDir: opts.stackDir } : {}),
    ...(opts.message ? { message: opts.message } : {}),
    ...(opts.body?.trim() ? { body: opts.body } : {}),
    ...(opts.branch?.trim() ? { branch: opts.branch.trim() } : {}),
    ...(opts.pr !== undefined ? { pr: opts.pr } : {}),
    ...(opts.draft !== undefined ? { draft: opts.draft } : {}),
  });
}

/** A git branch. Remote-only branches use the name without the remote. */
export type RepoBranch = {
  name: string;
  isCurrent: boolean;
  /** Exists only on a remote; switching creates a local tracking branch. */
  isRemote: boolean;
  /** `origin/main` style upstream (the remote ref itself when isRemote). */
  upstream?: string;
  /** Worktree that has this branch checked out. */
  worktreePath?: string;
};

export type RepoBranchesReport = {
  /** Checked-out branch; null on a detached HEAD. */
  current: string | null;
  /** Local branches by name, then remote-only branches. */
  branches: RepoBranch[];
  /** Uncommitted changes (untracked files count). */
  dirty: boolean;
};

export type RepoSwitchReport = {
  branch: string;
  previous: string | null;
  /** A local branch was created (create, or tracking a remote-only branch). */
  created: boolean;
  tracking: string | null;
  /** One line for a toast. */
  message: string;
};

/** Branches and worktrees of a project; works without T3 Code. */
export type ProjectBranchesReport = {
  /** False outside a git repository (lists are then empty). */
  isGit: boolean;
  mainRoot: string;
  current: string | null;
  branches: RepoBranch[];
  worktrees: WorktreeInfo[];
  dirty: boolean;
};

/** Branches of the stack checkout (read-only git). */
export function repoBranches(stackDir?: string | null): Promise<RepoBranchesReport> {
  return invoke('repo_branches', { ...(stackDir ? { stackDir } : {}) });
}

/**
 * Switch the stack checkout to a branch: an existing local one, a remote-only
 * one (tracked), or a new one from HEAD with `create`. Never forces: rejects
 * with one sentence when local changes would be overwritten.
 */
export function repoSwitchBranch(opts: {
  stackDir?: string | null;
  branch: string;
  create?: boolean;
}): Promise<RepoSwitchReport> {
  return invoke('repo_switch_branch', {
    ...(opts.stackDir ? { stackDir: opts.stackDir } : {}),
    branch: opts.branch,
    ...(opts.create ? { create: true } : {}),
  });
}

/** Branches and worktrees of a project folder (read-only; works for local and remote projects). */
export function projectBranches(projectDir: string): Promise<ProjectBranchesReport> {
  const remote = resolveRemoteProject(projectDir);
  if (remote) return invoke('remote_project_branches', { target: remote.target });
  return invoke('project_branches', { projectDir });
}

/**
 * Relaunch the app cleanly after installing an update (on Linux, ensures the
 * AppImage is executable and strips stale mount env vars before spawning).
 */
export const relaunchApp = (): Promise<void> => invoke('relaunch_app');

// Bridge errors arrive as rejected strings (real shell) or nulls (mock
// miss). Normalize to a displayable message.
export function errText(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  return String(err ?? 'unknown bridge error');
}
