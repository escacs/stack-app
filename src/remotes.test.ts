import { describe, expect, it } from 'vitest';
import {
  discoveredMeta,
  draftError,
  draftForDiscovered,
  draftForEnv,
  draftToRemote,
  emptyDraft,
  findRemoteTarget,
  hostError,
  hostSuggestions,
  isRemoteProject,
  mergeScanMachines,
  newRemoteId,
  parseHostSpec,
  pathError,
  portError,
  pushLine,
  remoteMeta,
  remoteModeOf,
  remoteProjectId,
  remoteProjectKey,
  remoteProjectName,
  remotesOf,
  sshFixHint,
  t3ConnectNote,
  t3ConnectStateLine,
  t3LinkDraftError,
  testSummary,
} from './remotes';
import type { RemoteTarget, RemoteTestReport, T3LinkedEnv } from './bridge';

const devbox: RemoteTarget = { id: 'r1', label: 'devbox', kind: 'ssh', host: 'devbox', projectPath: '~/code/app' };
const env: T3LinkedEnv = { environmentId: 'env-prod', name: 'prod-vps', url: null, reachable: true, access: 'full' };

describe('remote labels', () => {
  it('renders quiet kind · host:path metadata', () => {
    expect(remoteMeta(devbox)).toBe('SSH · devbox:~/code/app');
    expect(remoteMeta({ ...devbox, port: 2222 })).toBe('SSH · devbox:2222:~/code/app');
    expect(remoteMeta({ ...devbox, kind: 't3-connect', host: '' })).toBe('T3 Connect · ~/code/app');
  });

  it('reads remotes from any config', () => {
    expect(remotesOf(null)).toEqual([]);
    expect(remotesOf({ remotes: [devbox] } as never)).toEqual([devbox]);
  });
});

describe('remote form validation', () => {
  it('mirrors the Rust host rules', () => {
    for (const ok of ['devbox', 'me@example.com', '10.0.0.2', '[fe80::1%eth0]']) expect(hostError(ok)).toBeNull();
    for (const bad of ['', '-oProxyCommand=x', 'a b', 'a;b', '$(id)', 'a@b@c', 'user@']) expect(hostError(bad)).not.toBeNull();
  });

  it('mirrors the Rust path rules', () => {
    for (const ok of ['~/code/app', '/srv/app', 'code/my app', '~']) expect(pathError(ok)).toBeNull();
    for (const bad of ['', 'a\nb', 'C:\\x', '-rf', '~root/x']) expect(pathError(bad)).not.toBeNull();
  });

  it('checks ports and whole drafts', () => {
    expect(portError('')).toBeNull();
    expect(portError('22')).toBeNull();
    expect(portError('0')).not.toBeNull();
    expect(portError('70000')).not.toBeNull();
    expect(portError('2x')).not.toBeNull();
    expect(draftError(emptyDraft())).toMatch(/label/);
    expect(draftError({ ...emptyDraft(), label: 'x', host: 'devbox', projectPath: '~/a' })).toBeNull();
    expect(draftError({ ...emptyDraft(), label: 'x', kind: 't3-connect', projectPath: '~/a' })).toMatch(/environment/);
    expect(draftError({ ...emptyDraft(), label: 'x', kind: 't3-connect', environmentId: 'e', projectPath: '~/a' })).toBeNull();
  });
});

describe('remote drafts', () => {
  it('saves trimmed targets and drops empty optionals', () => {
    const t = draftToRemote({ label: ' devbox ', kind: 'ssh', host: ' devbox ', projectPath: '~/code/app/', port: '', environmentId: 'ignored' }, 'r9');
    expect(t).toEqual({ id: 'r9', label: 'devbox', kind: 'ssh', host: 'devbox', projectPath: '~/code/app' });
    expect(draftToRemote({ ...emptyDraft(), label: 'r', host: 'h', projectPath: '/', port: '2222' }, 'x')).toMatchObject({ projectPath: '/', port: 2222 });
  });

  it('attaches to a T3 environment, pairing a same-named ssh alias', () => {
    expect(draftForEnv(env, ['devbox', 'prod-vps'])).toMatchObject({ kind: 't3-connect', label: 'prod-vps', host: 'prod-vps', environmentId: 'env-prod' });
    expect(draftForEnv({ ...env, name: 'Mac Studio (office)' }, ['devbox']).host).toBe('');
  });

  it('suggests ssh aliases then valid T3 names', () => {
    expect(hostSuggestions(['devbox', 'prod-vps'], [env, { ...env, name: 'Mac Studio (office)' }])).toEqual(['devbox', 'prod-vps']);
  });

  it('makes distinct ids', () => {
    expect(newRemoteId(1, () => 0.5)).toMatch(/^rmt-1-[0-9a-z]{4}$/);
    expect(newRemoteId(1, () => 0.1)).not.toBe(newRemoteId(1, () => 0.9));
  });
});

describe('remote feedback lines', () => {
  const report: RemoteTestReport = {
    reachable: true, pathExists: true, hasStackToml: true, cliAvailable: false,
    nodeAvailable: true, nodeVersion: 'v22.11.0', remoteOs: 'Linux x86_64', latencyMs: 23, error: null,
  };

  it('summarizes tests', () => {
    expect(testSummary(report)).toBe('Reachable · stack.toml · node v22.11.0 · 23 ms');
    expect(testSummary({ ...report, reachable: false, error: 'devbox: Permission denied' })).toBe('devbox: Permission denied');
    expect(testSummary({ ...report, pathExists: false, error: null })).toBe('Project folder not found');
  });

  it('names where a push landed', () => {
    const ok = { ok: true, entryId: 'skill/foo', remotePath: '~/code/app/.agents/skills/foo', filesTransferred: 2, message: '' };
    expect(pushLine(ok, devbox)).toBe('Pushed to devbox:~/code/app/.agents/skills/foo');
    expect(pushLine({ ...ok, ok: false, message: 'no SSH host' }, devbox)).toBe('no SSH host');
  });
});

describe('discovered hosts', () => {
  it('prefills an ssh draft with the alias and a non-default port, leaving the path to type', () => {
    const d = draftForDiscovered({ name: 'devbox', host: 'devbox', port: 2222 });
    expect(d).toMatchObject({ label: 'devbox', kind: 'ssh', host: 'devbox', port: '2222', projectPath: '' });
    expect(draftForDiscovered({ name: 'gpu', host: 'gpu.tail0.ts.net', port: 22 }).port).toBe('');
    expect(draftError(d)).not.toBeNull();
  });

  it('describes an ssh alias by its target and a Tailscale peer by OS and address', () => {
    expect(discoveredMeta({ host: 'devbox', source: 'ssh-config', hostName: '10.0.0.5', user: 'dev', port: 2222 })).toBe('dev@10.0.0.5:2222');
    expect(discoveredMeta({ host: 'web', source: 'ssh-config' })).toBe('web');
    expect(discoveredMeta({ host: 'gpu.tail0.ts.net', source: 'tailscale', os: 'linux' })).toBe('linux · gpu.tail0.ts.net');
  });
});

describe('first-class remote project keys and mode', () => {
  it('encodes, detects, and resolves remote:<id> project keys', () => {
    const key = remoteProjectKey('r1');
    expect(key).toBe('remote:r1');
    expect(isRemoteProject(key)).toBe(true);
    expect(isRemoteProject('/home/dev/projects/folio')).toBe(false);
    expect(remoteProjectId(key)).toBe('r1');
    expect(remoteProjectId('/home/dev/projects/folio')).toBeNull();
    expect(findRemoteTarget(key, [devbox])).toEqual(devbox);
    expect(remoteProjectName(devbox)).toBe('devbox');
    expect(remoteProjectName({ ...devbox, label: '' })).toBe('app');
  });

  it('defaults remote execution mode to cli and honors experimental shadow', () => {
    expect(remoteModeOf(null)).toBe('cli');
    expect(remoteModeOf({ recentProjects: [], stackPath: null, scanRoot: null, scanRoots: [], worker: null, project: null, notice: null })).toBe('cli');
    expect(remoteModeOf({ recentProjects: [], stackPath: null, scanRoot: null, scanRoots: [], worker: null, project: null, remoteMode: 'shadow', notice: null })).toBe('shadow');
  });
});

describe('remote scan dialog helpers', () => {
  it('parses host, user@host, host:port, ipv6, and ssh:// specs', () => {
    expect(parseHostSpec('devbox')).toEqual({ host: 'devbox' });
    expect(parseHostSpec('dev@10.0.0.5:2222')).toEqual({ host: 'dev@10.0.0.5', port: 2222 });
    expect(parseHostSpec('devbox:22')).toEqual({ host: 'devbox' });
    expect(parseHostSpec('ssh://deploy@prod.example.net:2200/')).toEqual({ host: 'deploy@prod.example.net', port: 2200 });
    expect(parseHostSpec('[::1]:2222')).toEqual({ host: '[::1]', port: 2222 });
    expect(parseHostSpec('')).toBeNull();
    expect(parseHostSpec('not a host')).toBeNull();
    expect(parseHostSpec('devbox:99999')).toBeNull();
    expect(parseHostSpec('-oProxyCommand=x')).toBeNull();
  });

  it('merges SSH, Tailscale, and linked T3 Connect machines without duplicates', () => {
    const discovered = [
      { host: 'devbox', name: 'devbox', source: 'ssh-config' as const, hostName: '10.0.0.5', user: 'dev', port: 2222 },
      { host: 'mac-studio.tail0.ts.net', name: 'mac-studio', source: 'tailscale' as const, os: 'macOS', online: true },
    ];
    const t3Envs: T3LinkedEnv[] = [
      { environmentId: 'env-mac', name: 'Mac Studio (office)', url: 'https://mac-studio.tail0.ts.net:3773', reachable: true, access: 'full' },
      { environmentId: 'env-vps', name: 'staging-vps', url: 'https://staging.example.net:3773', reachable: true, access: 'full' },
      { environmentId: 'env-local', name: 'Local', url: 'http://localhost:3773', reachable: true, access: 'full' },
    ];

    // Without T3 detected: T3 Connect environments stay hidden
    const withoutT3 = mergeScanMachines(discovered, t3Envs, false);
    expect(withoutT3.map((m) => m.name)).toEqual(['devbox', 'mac-studio']);
    expect(withoutT3.every((m) => !m.environmentId)).toBe(true);

    // With T3 detected: matching Tailscale peer gets environmentId, unique URL host gets added, localhost ignored
    const withT3 = mergeScanMachines(discovered, t3Envs, true);
    expect(withT3.map((m) => m.name)).toEqual(['staging-vps', 'devbox', 'mac-studio']);
    expect(withT3[0]).toMatchObject({ source: 't3-connect', host: 'staging.example.net', environmentId: 'env-vps', online: true });
    expect(withT3[2]).toMatchObject({ host: 'mac-studio.tail0.ts.net', environmentId: 'env-mac', online: true });
  });

  it('produces contextual SSH troubleshooting commands', () => {
    expect(sshFixHint('dev@10.0.0.5', 2222, 'auth').command).toBe('ssh-copy-id -p 2222 dev@10.0.0.5');
    expect(sshFixHint('dev@prod-vps', undefined, 'hostkey').command).toBe('ssh-keygen -R prod-vps');
    expect(sshFixHint('devbox', undefined, 'unreachable').command).toBe('ssh devbox');
  });

  it('explains T3 Desktop encrypted catalog vs missing linked T3 Connect server environments', () => {
    const empty = { t3Available: false, environments: [], error: null, discoveredHosts: [] };
    expect(t3ConnectNote(null, false)).toBeNull();
    expect(t3ConnectNote(empty, false)).toBeNull();
    expect(t3ConnectNote({ ...empty, desktopCatalogDetected: true }, false)).toMatch(/encrypted local catalog/);
    expect(t3ConnectNote({ ...empty, t3Available: true }, true)).toMatch(/linking here once.*t3 pair/);
    expect(t3ConnectNote({ ...empty, error: 'server not running' }, true)).toBe('T3 Connect: server not running');
    expect(t3ConnectNote({ ...empty, t3Available: true, desktopCatalogDetected: true, environments: [env] }, true)).toBeNull();
  });

  it('describes T3 Connect sign-in state in one line', () => {
    const base = { authenticated: false, linked: false, revoked: false, reachability: null };
    expect(t3ConnectStateLine(null)).toBeNull();
    expect(t3ConnectStateLine(undefined)).toBeNull();
    expect(t3ConnectStateLine(base)).toBe('T3 Connect: not signed in on this machine.');
    expect(t3ConnectStateLine({ ...base, authenticated: true })).toBe('T3 Connect: signed in · this machine is not linked.');
    expect(t3ConnectStateLine({ ...base, authenticated: true, linked: true, reachability: 'reachable' })).toBe(
      'T3 Connect: signed in · this machine is linked · reachable.',
    );
    expect(t3ConnectStateLine({ ...base, authenticated: true, linked: true, revoked: true })).toMatch(/revoked/);
  });

  it('checks a Link a machine draft before calling t3', () => {
    expect(t3LinkDraftError('', '')).toMatch(/address/);
    expect(t3LinkDraftError('mac-studio:3773', '')).toMatch(/https:\/\//);
    expect(t3LinkDraftError('https://a b', '')).toMatch(/https:\/\//);
    expect(t3LinkDraftError('https://mac-studio.tail0.ts.net:3773', '')).toBeNull();
    expect(t3LinkDraftError('http://192.168.1.5:3773', 'K7Q2-AB')).toBeNull();
    expect(t3LinkDraftError('https://h', '--access')).toMatch(/pairing code/);
    expect(t3LinkDraftError('https://h', 'ab cd')).toMatch(/pairing code/);
  });
});
