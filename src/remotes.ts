// Saved remote projects (SSH hosts and T3 Connect environments): pure
// helpers for labels, the add form and push feedback. The Rust side
// (src-tauri/src/remote.rs) re-validates everything; these checks only keep
// the form honest before a round trip.
import type { AppConfig, DiscoveredHost, RemotePushResult, RemoteTarget, RemoteTestReport, T3ConnectState, T3EnvironmentsReport, T3LinkedEnv } from './bridge';

export type RemoteKind = RemoteTarget['kind'];
export type RemoteMode = 'cli' | 'shadow';

export const REMOTE_PROJECT_PREFIX = 'remote:';

/** Encode a saved remote target id as a project key (`remote:<id>`). */
export const remoteProjectKey = (id: string): string => `${REMOTE_PROJECT_PREFIX}${id}`;

/** True when a project path/key addresses a saved remote project. */
export const isRemoteProject = (path: string | null | undefined): boolean =>
  !!path && path.startsWith(REMOTE_PROJECT_PREFIX);

/** Extract the `RemoteTarget.id` from a `remote:<id>` key, or null for local paths. */
export const remoteProjectId = (path: string | null | undefined): string | null =>
  path && path.startsWith(REMOTE_PROJECT_PREFIX) ? path.slice(REMOTE_PROJECT_PREFIX.length) : null;

/** Resolve a `remote:<id>` project key against saved remotes. */
export const findRemoteTarget = (
  path: string | null | undefined,
  remotes: readonly RemoteTarget[],
): RemoteTarget | null => {
  const id = remoteProjectId(path);
  return id ? (remotes.find((r) => r.id === id) ?? null) : null;
};

/** Short display name for a remote project (label, else folder basename, else host). */
export const remoteProjectName = (t: RemoteTarget): string =>
  t.label.trim() || t.projectPath.split(/[\\/]+/).filter(Boolean).pop() || t.host;

/** Effective remote execution mode: `'cli'` (Option A, default) or `'shadow'` (Option B, experimental). */
export const remoteModeOf = (c: AppConfig | null | undefined): RemoteMode =>
  c?.remoteMode === 'shadow' ? 'shadow' : 'cli';

export type RemoteDraft = {
  label: string;
  kind: RemoteKind;
  host: string;
  projectPath: string;
  /** Free text from the form; empty means ssh's default (22). */
  port: string;
  environmentId: string;
};

export const emptyDraft = (): RemoteDraft => ({
  label: '',
  kind: 'ssh',
  host: '',
  projectPath: '',
  port: '',
  environmentId: '',
});

/** Saved remotes from the config (always an array). */
export const remotesOf = (c: AppConfig | null | undefined): RemoteTarget[] => c?.remotes ?? [];

export const remoteKindLabel = (kind: RemoteKind): string => (kind === 't3-connect' ? 'T3 Connect' : 'SSH');

/** `host:path` (with `:port` when set); just the path for an unpaired T3 environment. */
export function remoteWhere(t: RemoteTarget): string {
  const host = t.host.trim();
  if (!host) return t.projectPath;
  return `${host}${t.port ? `:${t.port}` : ''}:${t.projectPath}`;
}

/** Quiet one-line metadata: `SSH · devbox:~/code/app`. */
export const remoteMeta = (t: RemoteTarget): string => `${remoteKindLabel(t.kind)} · ${remoteWhere(t)}`;

/** Mirrors validate_ssh_host in remote.rs. */
export function hostError(host: string): string | null {
  const h = host.trim();
  if (!h) return 'Enter a host: an alias from ~/.ssh/config or user@host.';
  if (h.length > 255) return 'Host is too long.';
  if (h.startsWith('-')) return "Host can't start with '-'.";
  if (!/^[A-Za-z0-9._@:%[\]-]+$/.test(h)) return 'Host can only use letters, digits and . _ - @ : [ ] %.';
  const ats = h.split('@').length - 1;
  if (ats > 1 || h.startsWith('@') || h.endsWith('@')) return 'Use user@host.';
  if (ats === 1 && h.slice(h.indexOf('@') + 1).startsWith('-')) return "Host can't start with '-'.";
  return null;
}

/** Mirrors validate_remote_path in remote.rs. */
export function pathError(path: string): string | null {
  const p = path.trim();
  if (!p) return 'Enter the project folder on the remote, like ~/code/app.';
  if (p.length > 1024) return 'Path is too long.';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000\r\n]/.test(p)) return 'Path has a control character.';
  if (p.includes('\\')) return "Path can't contain a backslash.";
  if (p.startsWith('-')) return "Path can't start with '-'.";
  if (p.startsWith('~') && p !== '~' && !p.startsWith('~/')) return 'Only ~/ paths are supported.';
  return null;
}

export function portError(port: string): string | null {
  const p = port.trim();
  if (!p) return null;
  if (!/^\d+$/.test(p)) return 'Port must be a number.';
  const n = Number(p);
  return n >= 1 && n <= 65535 ? null : 'Port must be between 1 and 65535.';
}

/** First problem with the add form, or null when it can be saved. */
export function draftError(d: RemoteDraft): string | null {
  const label = d.label.trim();
  if (!label) return 'Give the remote a label.';
  // eslint-disable-next-line no-control-regex
  if (label.length > 200 || /[\u0000\r\n]/.test(label)) return 'Label is too long or has a control character.';
  if (d.kind === 't3-connect') {
    if (!d.environmentId.trim() && !d.host.trim()) return 'Pick a T3 Connect environment or enter an SSH host.';
    if (d.host.trim()) {
      const h = hostError(d.host);
      if (h) return h;
    }
  } else {
    const h = hostError(d.host);
    if (h) return h;
  }
  return pathError(d.projectPath) ?? portError(d.port);
}

export function newRemoteId(now: number = Date.now(), rand: () => number = Math.random): string {
  return `rmt-${now.toString(36)}-${Math.floor(rand() * 36 ** 4).toString(36).padStart(4, '0')}`;
}

/** The saved shape of a valid draft (trimmed; optional fields dropped when empty). */
export function draftToRemote(d: RemoteDraft, id: string): RemoteTarget {
  const t: RemoteTarget = {
    id,
    label: d.label.trim(),
    kind: d.kind,
    host: d.host.trim(),
    projectPath: d.projectPath.trim().replace(/(.)\/+$/, '$1'),
  };
  if (d.port.trim()) t.port = Number(d.port.trim());
  if (d.kind === 't3-connect' && d.environmentId.trim()) t.environmentId = d.environmentId.trim();
  return t;
}

/** A draft that attaches a project to a linked T3 environment, pairing the SSH alias of the same name when there is one. */
export function draftForEnv(env: T3LinkedEnv, sshHosts: readonly string[]): RemoteDraft {
  const alias = sshHosts.find((h) => h.toLowerCase() === env.name.toLowerCase()) ?? '';
  return { ...emptyDraft(), kind: 't3-connect', label: env.name, environmentId: env.environmentId, host: alias };
}

/** Host suggestions for the form's datalist: ssh aliases first, then T3 environment names, deduplicated. */
export function hostSuggestions(sshHosts: readonly string[], envs: readonly T3LinkedEnv[]): string[] {
  const out: string[] = [];
  for (const h of [...sshHosts, ...envs.map((e) => e.name)]) {
    if (h && !out.includes(h) && hostError(h) === null) out.push(h);
  }
  return out;
}

/** One quiet line for a finished remote test. */
export function testSummary(r: RemoteTestReport): string {
  if (!r.reachable) return r.error ?? 'Unreachable';
  if (!r.pathExists) return r.error ?? 'Project folder not found';
  const parts = ['Reachable'];
  parts.push(r.hasStackToml ? 'stack.toml' : 'no stack.toml');
  if (r.cliAvailable) parts.push('stack-cli');
  if (r.nodeVersion) parts.push(`node ${r.nodeVersion}`);
  if (r.latencyMs > 0) parts.push(`${r.latencyMs} ms`);
  return parts.join(' · ');
}

export const testOk = (r: RemoteTestReport): boolean => r.reachable && r.pathExists;

/** Inline feedback after a push: `Pushed to devbox:~/code/app/.agents/skills/foo`. */
export function pushLine(r: RemotePushResult, t: RemoteTarget): string {
  if (!r.ok) return r.message;
  return `Pushed to ${t.label || t.host}:${r.remotePath}`;
}

/** A host found in ~/.ssh/config or on the tailnet, as a form draft: name and host filled, only the project path left to type. */
export function draftForDiscovered(h: { name: string; host: string; port?: number }): RemoteDraft {
  return { ...emptyDraft(), label: h.name, kind: 'ssh', host: h.host, port: h.port && h.port !== 22 ? String(h.port) : '' };
}

/** One quiet line for a discovered host: `user@HostName:port` for an ssh alias, the OS and address for a Tailscale peer. */
export function discoveredMeta(h: { host: string; source: string; hostName?: string; user?: string; port?: number; os?: string }): string {
  if (h.source === 'tailscale') return [h.os, h.host].filter(Boolean).join(' · ');
  const target = `${h.user ? `${h.user}@` : ''}${h.hostName ?? h.host}${h.port && h.port !== 22 ? `:${h.port}` : ''}`;
  return target;
}

/**
 * Parse a typed SSH destination such as `devbox`, `user@host`, `user@host:2222`,
 * `[::1]:2222`, or `ssh://user@host:2222`. Returns null if the string is empty
 * or not a valid SSH host/port specification.
 */
export function parseHostSpec(raw: string): { host: string; port?: number } | null {
  let s = raw.trim();
  if (!s) return null;
  if (/^ssh:\/\//i.test(s)) s = s.slice(6).replace(/\/+$/, '');
  if (!s || /\s/.test(s)) return null;

  let host = s;
  let port: number | undefined;

  // Bracketed IPv6: `[::1]:2222` or `user@[::1]:2222`
  const bracketPort = s.match(/^(.*\[[^\]]+\]):(\d+)$/);
  if (bracketPort) {
    host = bracketPort[1];
    port = Number(bracketPort[2]);
  } else {
    // Plain `host:2222` or `user@host:2222` (only a single trailing `:digits` after any `@`)
    const at = s.lastIndexOf('@');
    const hostPart = at >= 0 ? s.slice(at + 1) : s;
    const colon = hostPart.lastIndexOf(':');
    if (colon > 0 && hostPart.indexOf(':') === colon) {
      const maybePort = hostPart.slice(colon + 1);
      if (/^\d+$/.test(maybePort)) {
        host = s.slice(0, (at >= 0 ? at + 1 : 0) + colon);
        port = Number(maybePort);
      }
    }
  }

  if (hostError(host) !== null) return null;
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) return null;
  return port && port !== 22 ? { host, port } : { host };
}

export type ScanMachine = {
  id: string;
  name: string;
  host: string;
  port?: number;
  meta: string;
  source: 'ssh-config' | 'tailscale' | 't3-connect';
  online?: boolean;
  /** Linked T3 Connect environment id when this machine also maps to one. */
  environmentId?: string;
};

function hostnameOfUrl(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const h = new URL(url).hostname;
    if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1') return '';
    return h;
  } catch {
    return '';
  }
}

/**
 * Unify discovered SSH/Tailscale hosts and (when T3 Code is detected) linked
 * T3 Connect environments into one deduplicated list of scannable machines.
 */
export function mergeScanMachines(
  discovered: readonly DiscoveredHost[],
  t3Envs: readonly T3LinkedEnv[],
  includeT3: boolean,
): ScanMachine[] {
  const machines: ScanMachine[] = discovered.map((h) => ({
    id: `${h.source}:${h.host}:${h.port ?? 22}`,
    name: h.name,
    host: h.host,
    ...(h.port && h.port !== 22 ? { port: h.port } : {}),
    meta: discoveredMeta(h),
    source: h.source === 'tailscale' ? 'tailscale' : 'ssh-config',
    online: h.online,
  }));

  if (!includeT3 || t3Envs.length === 0) return machines;

  for (const env of t3Envs) {
    const urlHost = hostnameOfUrl(env.url);
    const nameLower = env.name.trim().toLowerCase();
    const urlLower = urlHost.toLowerCase();
    const existing = machines.find((m) => {
      const mHost = m.host.toLowerCase();
      const mName = m.name.toLowerCase();
      return (
        (urlLower && (mHost === urlLower || mName === urlLower)) ||
        (nameLower && (mHost === nameLower || mName === nameLower))
      );
    });
    if (existing) {
      existing.environmentId = env.environmentId;
      if (env.reachable) existing.online = true;
      continue;
    }
    if (urlHost && hostError(urlHost) === null) {
      machines.unshift({
        id: `t3:${env.environmentId}`,
        name: env.name,
        host: urlHost,
        meta: [env.reachable ? 'Reachable' : 'Offline', urlHost].join(' · '),
        source: 't3-connect',
        online: env.reachable,
        environmentId: env.environmentId,
      });
    }
  }

  return machines;
}

export type SshFixHint = {
  summary: string;
  command: string;
};

/** Contextual fix hint + copyable command when an SSH host probe fails. */
export function sshFixHint(
  host: string,
  port: number | undefined,
  errorKind: 'auth' | 'hostkey' | 'unreachable' | 'other' | null | undefined,
): SshFixHint {
  const h = host.trim();
  const pFlag = port && port !== 22 ? ` -p ${port}` : '';
  if (errorKind === 'auth') {
    return {
      summary: 'Key-based SSH auth is required (Stack never prompts for passwords).',
      command: `ssh-copy-id${pFlag} ${h}`,
    };
  }
  if (errorKind === 'hostkey') {
    return {
      summary: 'The host key changed. Verify the machine before clearing the old key.',
      command: `ssh-keygen -R ${h.replace(/^[^@]*@/, '')}`,
    };
  }
  return {
    summary: 'Check the host address, network/Tailscale connection, and SSH service.',
    command: `ssh${pFlag} ${h}`,
  };
}

/** Quiet one-line diagnostic when T3 Code is present locally but no linked T3 Connect environments were returned. */
export function t3ConnectNote(report: T3EnvironmentsReport | null, showT3: boolean): string | null {
  if (!report || report.environments.length > 0) return null;
  if (report.desktopCatalogDetected) {
    return "T3 Code Desktop remotes are stored in an encrypted local catalog and aren't exported by t3 environment list. Run t3 up --connect and t3 environment link to list them here, or connect over SSH above.";
  }
  if (!showT3) return null;
  if (report.error) return `T3 Connect: ${report.error}`;
  if (report.t3Available) {
    return 'No T3 machines linked here yet. Machines you connected to your T3 account in the browser still need linking here once: run t3 pair on that machine, then link it with its address and pairing code.';
  }
  return null;
}

/** One quiet line for the T3 Connect sign-in state, or null when t3 did not report it. */
export function t3ConnectStateLine(state: T3ConnectState | null | undefined): string | null {
  if (!state) return null;
  if (!state.authenticated) return 'T3 Connect: not signed in on this machine.';
  if (state.revoked) return 'T3 Connect: signed in, but this machine’s link was revoked.';
  const parts = ['signed in', state.linked ? 'this machine is linked' : 'this machine is not linked'];
  if (state.linked && state.reachability) parts.push(state.reachability);
  return `T3 Connect: ${parts.join(' · ')}.`;
}

/** First problem with a Link a machine draft, or null. The backend validates again. */
export function t3LinkDraftError(url: string, pairingCode: string): string | null {
  const u = url.trim();
  if (!u) return "Enter the machine's T3 address.";
  if (!/^https?:\/\/[^\s/?#@]+/i.test(u) || /\s/.test(u)) {
    return 'The address must start with https:// (or http:// on this machine or your LAN).';
  }
  const code = pairingCode.trim();
  if (code && (code.length > 64 || code.startsWith('-') || !/^[A-Za-z0-9_-]+$/.test(code))) {
    return 'The pairing code should be the letters and digits t3 pair printed.';
  }
  return null;
}
