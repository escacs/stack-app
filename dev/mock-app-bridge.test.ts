// Tests for the dev-only mock bridge (dev/mock-app-bridge.js): it is never
// bundled, but every UI walk runs against it, so its CLI fidelity needs
// pinning — the import dry-run must plan the same auto-imports (requires
// included) as the real import path, without writing anything.
import { describe, expect, it, vi } from 'vitest';

type StackOut = { stdout: string; stderr: string; code: number };
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<StackOut>;

/** Load a fresh bridge for one scenario: the IIFE reads location.hash once and hangs invoke off window. */
async function loadBridge(scenario: string): Promise<Invoke> {
  vi.resetModules();
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = {};
  g.location = { hash: `#${scenario},/browse` };
  g.localStorage = { setItem: () => {} };
  await import('./mock-app-bridge.js');
  const internals = (g.window as Record<string, unknown>).__TAURI_INTERNALS__ as { invoke: Invoke };
  return internals.invoke;
}

const PROJ = '/home/dev/projects/folio';

describe('mock import dry-run', () => {
  it('lists requires auto-imports like a real import, and writes nothing', async () => {
    const invoke = await loadBridge('batchimport');
    // button requires icon-button; neither is imported in this fixture.
    const dry = await invoke('stack_run', {
      subcommand: 'import',
      args: ['components/react/button', '--dry-run', '--json'],
      projectDir: PROJ,
    });
    expect(dry.code).toBe(0);
    const plan = JSON.parse(dry.stdout) as {
      dryRun: boolean;
      imported: { id: string; path: string; requiredBy?: string }[];
    };
    expect(plan.dryRun).toBe(true);
    expect(plan.imported).toEqual([
      { id: 'components/react/button', path: '.stack/components/react/button' },
      {
        id: 'components/react/icon-button',
        path: '.stack/components/react/icon-button',
        requiredBy: 'components/react/button',
      },
    ]);
    // A dry run writes nothing: the lock still holds only the fixture rows.
    const status = await invoke('stack_run', { subcommand: 'status', args: ['--json'], projectDir: PROJ });
    const rows = (JSON.parse(status.stdout) as { rows: { id: string }[] }).rows;
    expect(rows.map((r) => r.id).sort()).toEqual(['components/batch/avatar', 'skills/file-pr']);
  });

  it('counts a shared dep once across ids, like the real import', async () => {
    const invoke = await loadBridge('batchimport');
    const dry = await invoke('stack_run', {
      subcommand: 'import',
      args: ['components/react/button', 'components/react/icon-button', '--dry-run', '--json'],
      projectDir: PROJ,
    });
    expect(dry.code).toBe(0);
    const plan = JSON.parse(dry.stdout) as { imported: { id: string }[]; already: string[] };
    expect(plan.imported.filter((p) => p.id === 'components/react/icon-button')).toHaveLength(1);
    expect(plan.already).toEqual(['components/react/icon-button']);
  });
});

describe('mock catalog tags and auth/curation commands', () => {
  it('uses realistic domain tags without fixture or any targets', async () => {
    const invoke = await loadBridge('populated');
    const listed = await invoke('stack_run', { subcommand: 'list', args: ['--json'], projectDir: PROJ });
    expect(listed.code).toBe(0);
    const { entries } = JSON.parse(listed.stdout) as {
      entries: { id: string; tags: string[]; targets: string[] }[];
    };
    const byId = new Map(entries.map((e) => [e.id, e]));
    expect(byId.get('skills/file-pr')?.tags).toEqual(['git', 'workflow']);
    expect(byId.get('templates/agents-md')?.tags).toEqual(['agents', 'docs']);
    expect(byId.get('components/react/button')?.tags).toEqual(['ui', 'forms']);
    expect(byId.get('styles/folio-light')?.tags).toEqual(['theme', 'design-system']);
    for (const e of entries) {
      expect(e.tags).not.toContain('fixture');
      expect(e.targets).not.toContain('any');
    }
  });

  it('supports GitHub-native auth_status scenarios and contribution-gated curation', async () => {
    const adminInvoke = (await loadBridge('populated')) as unknown as (
      cmd: string,
      args?: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>;
    const auth = await adminInvoke('auth_status');
    expect(auth).toMatchObject({
      signedIn: true,
      login: 'vikas',
      role: 'admin',
      repoSlug: 'escacs/stack',
      defaultBranch: 'main',
      defaultBranchProtected: true,
      requiresPullRequest: true,
      requiredApprovals: 1,
      canPushDirect: true,
      canOpenPr: true,
      canMerge: true,
      canManageSettings: true,
      recommendedWorkflow: 'pull-request',
      publishMode: 'pr',
    });

    const curated = (await adminInvoke('repo_curate_entry', {
      source: 'anthropics/skills/pdf',
      kind: 'skill',
      name: 'pdf',
      summary: 'Extract PDF text',
      tags: ['docs', 'pdf'],
    })) as unknown as StackOut;
    expect(curated.code).toBe(0);
    expect(JSON.parse(curated.stdout)).toMatchObject({ action: 'curate', id: 'skills/pdf' });

    const contributorInvoke = (await loadBridge('populated+member')) as unknown as (
      cmd: string,
      args?: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>;
    expect(await contributorInvoke('auth_status')).toMatchObject({
      role: 'contributor',
      canPushDirect: false,
      canOpenPr: true,
      canMerge: false,
      canManageSettings: false,
      recommendedWorkflow: 'pull-request',
      publishMode: 'pr',
    });
    const contribCurated = (await contributorInvoke('repo_curate_entry', {
      source: 'anthropics/skills/pdf',
      kind: 'skill',
      name: 'pdf',
    })) as unknown as StackOut;
    expect(contribCurated.code).toBe(0);

    const readonlyInvoke = (await loadBridge('populated+readonly')) as unknown as (
      cmd: string,
      args?: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>;
    expect(await readonlyInvoke('auth_status')).toMatchObject({
      role: 'reader',
      canPushDirect: false,
      canOpenPr: false,
      canMerge: false,
      canManageSettings: false,
      recommendedWorkflow: 'read-only',
    });
    await expect(readonlyInvoke('repo_remove_entry', { id: 'skills/file-pr' })).rejects.toMatch(/Forbidden/);
    await expect(readonlyInvoke('repo_curate_entry', { source: 'anthropics/skills/pdf' })).rejects.toMatch(/Forbidden/);

    const offlineInvoke = (await loadBridge('populated+offline')) as unknown as (
      cmd: string,
      args?: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>;
    expect(await offlineInvoke('auth_status')).toMatchObject({
      signedIn: false,
      role: 'local-owner',
      canPushDirect: true,
      canOpenPr: false,
      canMerge: true,
      canManageSettings: true,
      recommendedWorkflow: 'direct-push',
      publishMode: 'push',
    });
  });
});

describe('mock stack repo working tree', () => {
  type AnyInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

  it('returns real unified diffs for edits and drops reverted files', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const before = (await invoke('repo_sync_status')) as { changedFiles: string[] };
    expect(before.changedFiles).toEqual([]);

    const out = (await invoke('repo_update_entry', { id: 'skills/file-pr', summary: 'Open a PR the escacs way.' })) as StackOut;
    expect(out.code).toBe(0);
    const sync = (await invoke('repo_sync_status')) as { changedFiles: string[]; dirtyCount: number };
    expect(sync.changedFiles).toEqual(['catalog.json', 'skills/file-pr/stack.json']);
    expect(sync.dirtyCount).toBe(2);

    const diff = (await invoke('repo_diff', { path: 'skills/file-pr/stack.json' })) as string;
    expect(diff).toMatch(/^diff --git a\/skills\/file-pr\/stack\.json b\/skills\/file-pr\/stack\.json/);
    expect(diff).toMatch(/^@@ -\d+,\d+ \+\d+,\d+ @@$/m);
    expect(diff).toMatch(/^- {2}"summary": /m);
    expect(diff).toMatch(/^\+ {2}"summary": "Open a PR the escacs way\.",$/m);

    const removed = (await invoke('repo_remove_entry', { id: 'skills/file-pr' })) as StackOut;
    expect(removed.code).toBe(0);
    const gone = (await invoke('repo_diff', { path: 'skills/file-pr/stack.json' })) as string;
    expect(gone).toMatch(/^deleted file mode/m);
    expect(gone).toMatch(/^\+\+\+ \/dev\/null$/m);
  });

  it('honors branch, draft and body when opening a PR', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    await invoke('repo_update_entry', { id: 'skills/file-pr', tags: ['git', 'pr'] });
    const res = (await invoke('repo_publish', {
      message: 'chore(stack): retag file-pr',
      body: 'Why: tidy tags.',
      branch: 'stack/vikas/retag',
      pr: true,
      draft: true,
    })) as StackOut;
    const parsed = JSON.parse(res.stdout) as { branch: string; prNumber: number };
    expect(parsed.branch).toBe('stack/vikas/retag');
    const sync = (await invoke('repo_sync_status')) as {
      branch: string;
      dirtyCount: number;
      currentPr: { number: number; isDraft: boolean } | null;
    };
    expect(sync.branch).toBe('stack/vikas/retag');
    expect(sync.dirtyCount).toBe(0);
    expect(sync.currentPr).toMatchObject({ number: parsed.prNumber, isDraft: true });
    await expect(invoke('repo_publish', { branch: '-x', pr: true })).rejects.toMatch(/invalid branch/);
  });
});

describe('mock remote projects', () => {
  type AnyInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  it('lists T3 Connect environments and ssh hosts, and seeds +remotes', async () => {
    const invoke = (await loadBridge('populated+remotes')) as unknown as AnyInvoke;
    const envs = await invoke('remote_list_t3_environments');
    expect(envs.t3Available).toBe(true);
    expect(envs.desktopCatalogDetected).toBe(false);
    expect(envs.environments.map((e: { name: string }) => e.name)).toEqual(['Mac Studio (office)', 'prod-vps']);
    expect(await invoke('remote_list_ssh_hosts')).toEqual(['devbox', 'prod-vps']);
    const config = await invoke('get_config');
    expect(config.remotes.map((r: { label: string }) => r.label)).toEqual(['devbox', 'prod-vps']);
  });

  it('reports T3 Connect sign-in state and links a machine by address and pairing code', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const envs = await invoke('remote_list_t3_environments');
    expect(envs.connect).toEqual({ authenticated: true, linked: true, revoked: false, reachability: 'reachable' });
    const url = 'https://gpu-box.tail0.ts.net:3773';
    const linked = await invoke('remote_link_t3_environment', { url, pairingCode: 'K7Q2-AB', access: 'approval-required' });
    expect(linked.environments.find((e: { url: string | null }) => e.url === url)).toMatchObject({
      name: 'gpu-box.tail0.ts.net',
      access: 'approval-required',
    });
    await expect(invoke('remote_link_t3_environment', { url: 'gpu-box:3773' })).rejects.toMatch(/https:\/\//);
    await expect(invoke('remote_link_t3_environment', { url, pairingCode: '--access' })).rejects.toMatch(/pairing code/);
    await expect(invoke('remote_link_t3_environment', { url, access: 'root' })).rejects.toMatch(/access mode/);
  });

  it('pushes an entry to the default destination and reports it in status', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const target = { id: 'r', label: 'devbox', kind: 'ssh', host: 'devbox', projectPath: '~/code/folio/' };
    expect((await invoke('remote_test', { target })).reachable).toBe(true);
    const pushed = await invoke('remote_push_entry', { target, entryId: 'skills/file-pr' });
    expect(pushed).toMatchObject({ ok: true, entryId: 'skill/file-pr', remotePath: '~/code/folio/.agents/skills/file-pr' });
    const status = await invoke('remote_project_status', { target });
    expect(status.imported).toContain('skill/file-pr');
  });

  it('explains what an unpaired T3 Connect environment needs, and rejects unsafe hosts', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const t3 = { id: 'r', label: 'Mac', kind: 't3-connect', host: '', projectPath: '~/x', environmentId: 'env-mac-studio' };
    const res = await invoke('remote_push_entry', { target: t3, entryId: 'skill/a' });
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/SSH host/);
    await expect(invoke('remote_test', { target: { ...t3, kind: 'ssh', host: '-oProxyCommand=x' } })).rejects.toMatch(/not allowed/);
  });

  it('scans remote projects, lists remote branches, and runs Option A cli vs Option B shadow mode', async () => {
    const invoke = (await loadBridge('populated+remotes')) as unknown as AnyInvoke;
    const scanned = await invoke('remote_scan_projects', { host: 'devbox' });
    expect(scanned.some((p: { path: string; hasLock: boolean }) => p.path === '~/code/folio' && p.hasLock)).toBe(true);

    const devbox = { id: 'r1', label: 'devbox', kind: 'ssh', host: 'devbox', projectPath: '~/code/folio' };
    const prod = { id: 'r2', label: 'prod-vps', kind: 'ssh', host: 'prod-vps', projectPath: '/srv/folio' };
    const branches = await invoke('remote_project_branches', { target: devbox });
    expect(branches.isGit).toBe(true);
    expect(branches.current).toBe('main');

    const cliOut = await invoke('remote_stack_run', { target: devbox, mode: 'cli', subcommand: 'status', args: ['--json'] });
    expect(cliOut.code).toBe(0);

    // prod-vps lacks stack-cli: Option A (cli) explains how to install or switch to shadow mode; Option B (shadow) works.
    await expect(invoke('remote_stack_run', { target: prod, mode: 'cli', subcommand: 'status', args: ['--json'] })).rejects.toMatch(/shadow mode/i);
    const shadowOut = await invoke('remote_stack_run', { target: prod, mode: 'shadow', subcommand: 'status', args: ['--json'] });
    expect(shadowOut.code).toBe(0);
  });
});

describe('mock stage-1 bridge additions', () => {
  type AnyInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const STACK_PROJ = '/home/dev/projects/folio';

  it('exposes worker GitHub logins in list and show, like the real CLI', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const listed = await invoke('stack_run', { subcommand: 'list', args: ['worker', '--json'], projectDir: STACK_PROJ });
    const byId = new Map((JSON.parse(listed.stdout).entries as { id: string; github?: string[] }[]).map((e) => [e.id, e]));
    expect(byId.get('workers/mel')?.github).toEqual(['9kdr']);
    expect(byId.get('workers/yuno')?.github).toEqual(['skyyuno']);
    const all = await invoke('stack_run', { subcommand: 'list', args: ['--json'], projectDir: STACK_PROJ });
    for (const e of JSON.parse(all.stdout).entries as { id: string; github?: string[] }[]) {
      if (!e.id.startsWith('workers/')) expect(e.github).toBeUndefined();
    }
    const show = await invoke('stack_run', { subcommand: 'show', args: ['workers/mel', '--json'], projectDir: STACK_PROJ });
    expect(JSON.parse(show.stdout).manifest.github).toEqual(['9kdr']);
  });

  it('unlists a project from recents and forgets it as the selection', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const before = await invoke('get_config');
    const path = before.project ?? before.recentProjects[0];
    expect(before.recentProjects).toContain(path);
    const after = await invoke('remove_recent_project', { path });
    expect(after.recentProjects).not.toContain(path);
    if (before.project === path) expect(after.project).toBeNull();
  });

  it('lists discovered ssh-config and Tailscale hosts with linked environments', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const envs = await invoke('remote_list_t3_environments');
    const hosts = envs.discoveredHosts as { name: string; source: string }[];
    expect(hosts.filter((h) => h.source === 'ssh-config').map((h) => h.name)).toEqual(['devbox', 'prod-vps']);
    expect(hosts.some((h) => h.source === 'tailscale')).toBe(true);
  });

  it('lists, creates, tracks and refuses stack branch switches', async () => {
    const invoke = (await loadBridge('populated')) as unknown as AnyInvoke;
    const first = await invoke('repo_branches');
    expect(first.current).toBe('main');
    expect(first.dirty).toBe(false);
    expect(first.branches.find((b: { isRemote: boolean }) => b.isRemote)).toMatchObject({ name: 'stack/yuno/agent-chain-v2' });

    const tracked = await invoke('repo_switch_branch', { branch: 'stack/yuno/agent-chain-v2' });
    expect(tracked).toMatchObject({ previous: 'main', created: true, tracking: 'origin/stack/yuno/agent-chain-v2' });
    const made = await invoke('repo_switch_branch', { branch: 'stack/mel/new', create: true });
    expect(made).toMatchObject({ branch: 'stack/mel/new', created: true, tracking: null });
    const now = await invoke('repo_branches');
    expect(now.current).toBe('stack/mel/new');
    expect(now.branches.some((b: { isRemote: boolean }) => b.isRemote)).toBe(false);

    await expect(invoke('repo_switch_branch', { branch: '-f' })).rejects.toMatch(/start with '-'/);
    await expect(invoke('repo_switch_branch', { branch: 'a..b', create: true })).rejects.toMatch(/not a valid branch name/);
    await expect(invoke('repo_switch_branch', { branch: 'main', create: true })).rejects.toMatch(/already exists/);
    await expect(invoke('repo_switch_branch', { branch: 'nope' })).rejects.toMatch(/no branch named/);

    await invoke('repo_curate_entry', { source: 'skills/dirty-one' });
    expect((await invoke('repo_branches')).dirty).toBe(true);
    await expect(invoke('repo_switch_branch', { branch: 'main' })).rejects.toMatch(/would be overwritten/);
  });

  it('answers project branches without T3, and with T3 worktrees', async () => {
    const plain = (await loadBridge('populated')) as unknown as AnyInvoke;
    const p = await plain('project_branches', { projectDir: STACK_PROJ });
    expect(p).toMatchObject({ isGit: true, current: 'main' });
    expect(p.worktrees).toHaveLength(1);
    expect(p.branches.some((b: { isRemote: boolean }) => b.isRemote)).toBe(true);

    const t3 = (await loadBridge('populated+t3')) as unknown as AnyInvoke;
    const w = await t3('project_branches', { projectDir: STACK_PROJ });
    expect(w.worktrees.map((x: { branch: string }) => x.branch)).toEqual(['main', 't3/feat-ui', 't3/spike']);
    expect(w.branches.find((b: { name: string }) => b.name === 't3/feat-ui')?.worktreePath).toBe('/home/dev/.t3/worktrees/folio/feat-ui');
  });

  it('mocks skills.sh leaderboard, search, and well-known installs', async () => {
    const invoke = (await loadBridge('populated')) as unknown as (
      cmd: string,
      args?: Record<string, unknown>,
    ) => Promise<unknown>;
    const board = JSON.parse(String(await invoke('marketplace_fetch', { url: 'https://skills.sh/api/skills/all-time/0' }))) as {
      skills: { skillId: string }[];
      hasMore: boolean;
      total: number;
    };
    expect(board.skills.some((s) => s.skillId === 'find-skills')).toBe(true);
    expect(board.hasMore).toBe(true);
    expect(board.total).toBe(6);

    const board1 = JSON.parse(String(await invoke('marketplace_fetch', { url: 'https://skills.sh/api/skills/all-time/1' }))) as {
      skills: { skillId: string }[];
      hasMore: boolean;
    };
    expect(board1.skills.map((s) => s.skillId)).toContain('grill-me');
    expect(board1.hasMore).toBe(false);

    const search = JSON.parse(String(await invoke('marketplace_fetch', { url: 'https://skills.sh/api/search?q=react&limit=50' }))) as {
      skills: { skillId: string }[];
    };
    expect(search.skills.map((s) => s.skillId)).toContain('vercel-react-best-practices');

    const installed = (await invoke('marketplace_install', {
      source: 'https://uizze.sh/.well-known/skills/ui-taste/SKILL.md',
      projectDir: STACK_PROJ,
    })) as StackOut;
    expect(installed.code).toBe(0);
    expect(JSON.parse(installed.stdout)).toMatchObject({ id: 'skill/ui-taste', path: '.agents/skills/ui-taste' });
  });
});
