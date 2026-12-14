import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runGit } from './config.mjs';
import { showEntry } from './catalog.mjs';
import { importEntry, syncProject } from './project.mjs';

const MAX_INLINE_DOC_CHARS = 16000;

export function validateCliValue(name, val) {
  if (typeof val !== 'string' || val.length === 0) {
    throw new Error(`Invalid --${name} value: must be a non-empty string`);
  }
  if (val.startsWith('-') || val.includes('\0') || val.includes('\r') || val.includes('\n')) {
    throw new Error(`Invalid --${name} value "${val}": must not start with "-" or contain NUL/newline`);
  }
  return val;
}

export function isValidThreadId(id) {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 128 &&
    !id.startsWith('-') &&
    /^[A-Za-z0-9:._-]+$/.test(id)
  );
}

export function isValidGitRef(ref) {
  return (
    typeof ref === 'string' &&
    ref.length > 0 &&
    ref.length <= 200 &&
    !ref.startsWith('-') &&
    !/[\s~^:?*[\]\\]/.test(ref) &&
    !ref.includes('..')
  );
}

export function parseWorktreeListPorcelain(raw, currentDir = '') {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const worktrees = [];
  let cur = null;

  const flush = () => {
    if (!cur || !cur.path) return;
    if (!cur.bare) {
      const norm = cur.path.replace(/\\/g, '/');
      const leaf = path.basename(cur.path);
      const isT3 = norm.includes('/.t3/worktrees/') || norm.includes('/.t3-2/worktrees/') || leaf.startsWith('t3-');
      const hasLock =
        fs.existsSync(path.join(cur.path, 'stack.toml')) ||
        fs.existsSync(path.join(cur.path, 'stack.lock.json'));
      worktrees.push({
        path: cur.path,
        branch: cur.branch || null,
        detached: Boolean(cur.detached),
        isMain: worktrees.length === 0,
        isT3,
        hasLock,
        isCurrent: Boolean(currentDir && path.resolve(cur.path) === path.resolve(currentDir)),
      });
    }
    cur = null;
  };

  for (const line of lines) {
    if (!line.trim()) {
      flush();
      continue;
    }
    if (line.startsWith('worktree ')) {
      flush();
      cur = { path: line.slice('worktree '.length).trim(), branch: null, detached: false, bare: false };
    } else if (cur) {
      if (line.startsWith('branch ')) {
        cur.branch = line.slice('branch '.length).trim().replace(/^refs\/heads\//, '');
      } else if (line === 'detached') {
        cur.detached = true;
      } else if (line === 'bare') {
        cur.bare = true;
      }
    }
  }
  flush();

  const mainRoot = worktrees[0]?.path || currentDir || process.cwd();
  return { mainRoot, worktrees };
}

export function parseThreadListJson(raw) {
  const parsed = JSON.parse(raw);
  const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.threads) ? parsed.threads : null;
  if (!arr) {
    throw new Error('Expected JSON array from t3 thread list');
  }
  return arr
    .filter((item) => item && typeof item === 'object' && typeof item.threadId === 'string')
    .map((item) => ({
      threadId: item.threadId,
      title: typeof item.title === 'string' ? item.title : '(untitled)',
      status: typeof item.status === 'string' ? item.status : 'unknown',
      provider: typeof item.providerInstanceId === 'string' ? item.providerInstanceId : null,
      model: typeof item.model === 'string' ? item.model : null,
      branch: typeof item.branch === 'string' ? item.branch : null,
      worktreePath: typeof item.worktreePath === 'string' ? item.worktreePath : null,
      link: typeof item.link === 'string' ? item.link : null,
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : null,
    }));
}

export function parseThreadActionJson(raw, fallbackThreadId = null) {
  try {
    const val = JSON.parse(raw);
    const obj = val && typeof val === 'object' && val.thread ? val.thread : val;
    return {
      threadId: String(obj?.threadId || val?.threadId || val?.id || fallbackThreadId || ''),
      title: typeof obj?.title === 'string' ? obj.title : typeof val?.title === 'string' ? val.title : null,
      link: typeof obj?.link === 'string' ? obj.link : typeof val?.link === 'string' ? val.link : null,
      status: typeof obj?.status === 'string' ? obj.status : typeof val?.status === 'string' ? val.status : null,
    };
  } catch {
    return {
      threadId: fallbackThreadId || String(raw || '').trim(),
      title: null,
      link: null,
      status: null,
    };
  }
}

export function buildT3SendArgs(threadId) {
  if (!isValidThreadId(threadId)) {
    throw new Error(`Invalid T3 thread id: ${threadId}`);
  }
  return ['thread', 'send', '--json', threadId, '-'];
}

export function buildT3StartArgs(projectRoot, opts = {}) {
  if (!projectRoot) {
    throw new Error('projectRoot is required');
  }
  if (opts.branch && !opts.worktree) {
    throw new Error('--branch requires --worktree to be specified');
  }
  const args = ['thread', 'start', '--json'];
  if (opts.title !== undefined && opts.title !== null && opts.title !== '') {
    const clean = validateCliValue('title', String(opts.title).trim());
    args.push('--title', clean);
  }
  if (opts.worktree !== undefined && opts.worktree !== null && opts.worktree !== '') {
    const wt = validateCliValue('worktree', String(opts.worktree));
    if (!isValidGitRef(wt)) {
      throw new Error(`Invalid worktree ref: ${wt}`);
    }
    args.push('--worktree', wt);
  }
  if (opts.branch !== undefined && opts.branch !== null && opts.branch !== '') {
    const br = validateCliValue('branch', String(opts.branch));
    if (!isValidGitRef(br)) {
      throw new Error(`Invalid branch name: ${br}`);
    }
    args.push('--branch', br);
  }
  if (opts.provider !== undefined && opts.provider !== null && opts.provider !== '') {
    args.push('--provider', validateCliValue('provider', String(opts.provider)));
  }
  if (opts.model !== undefined && opts.model !== null && opts.model !== '') {
    args.push('--model', validateCliValue('model', String(opts.model)));
  }
  args.push(projectRoot, '-');
  return args;
}

export function buildT3RegisterArgs(projectRoot, opts = {}) {
  const args = ['project', 'add'];
  if (opts.title !== undefined && opts.title !== null && opts.title !== '') {
    const clean = validateCliValue('title', String(opts.title).trim());
    args.push('--title', clean);
  }
  args.push(projectRoot);
  return args;
}

export function buildInjectionMessage({ entry, mode = 'inline', dest = null, docBody = null, prompt = null }) {
  const lines = [];
  if (prompt && String(prompt).trim()) {
    lines.push(String(prompt).trim(), '');
  }

  if (mode === 'workspace') {
    const mention = entry.kind === 'skill' && entry.name ? `$${entry.name}` : null;
    const head = mention
      ? `Use ${mention} (stack entry \`${entry.id}\`)`
      : `Use stack entry \`${entry.id}\``;
    const where = dest ? ` imported at \`${dest}\`` : '';
    lines.push(`${head}${where}.`);
    if (entry.summary) lines.push('', entry.summary);
    return lines.join('\n');
  }

  lines.push(`Apply stack entry \`${entry.id}\` (${entry.kind}, usage: ${entry.usage || 'copy'}).`);
  if (entry.summary) lines.push('', entry.summary);
  const body = docBody ? String(docBody).trim() : '';
  if (body) {
    const clipped =
      body.length > MAX_INLINE_DOC_CHARS
        ? `${body.slice(0, MAX_INLINE_DOC_CHARS)}\n\n…[truncated ${body.length - MAX_INLINE_DOC_CHARS} chars]`
        : body;
    lines.push('', '---', '', clipped);
  }
  return lines.join('\n');
}

function runT3(args, opts = {}) {
  const execFn = opts.execFn || execFileSync;
  try {
    const stdout = execFn('t3', args, {
      encoding: 'utf8',
      input: opts.input !== undefined ? opts.input : undefined,
      stdio: [opts.input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      timeout: opts.timeout || 20000,
    });
    return { ok: true, stdout: String(stdout || '').trim(), stderr: '' };
  } catch (err) {
    return {
      ok: false,
      stdout: (err.stdout || '').toString().trim(),
      stderr: (err.stderr || err.message || '').toString().trim(),
      code: typeof err.status === 'number' ? err.status : 1,
    };
  }
}

export function discoverWorktrees(projectDir) {
  const absProject = path.resolve(projectDir || process.cwd());
  const res = runGit(['worktree', 'list', '--porcelain'], absProject);
  if (!res.ok || !res.stdout) {
    const hasLock =
      fs.existsSync(path.join(absProject, 'stack.toml')) ||
      fs.existsSync(path.join(absProject, 'stack.lock.json'));
    return {
      mainRoot: absProject,
      worktrees: [
        {
          path: absProject,
          branch: null,
          detached: false,
          isMain: true,
          isT3: false,
          hasLock,
          isCurrent: true,
        },
      ],
    };
  }
  return parseWorktreeListPorcelain(res.stdout, absProject);
}

export function t3Status(opts = {}) {
  const absProject = path.resolve(opts.projectDir || process.cwd());
  const { mainRoot, worktrees } = discoverWorktrees(absProject);

  const ver = runT3(['--version'], opts);
  const t3Available = ver.ok;
  const t3Version = ver.ok ? ver.stdout || null : null;
  const t3Error = ver.ok ? null : ver.stderr || 't3 CLI not found on PATH';

  let threads = [];
  let registered = false;

  if (t3Available) {
    const listRes = runT3(['thread', 'list', '--project', mainRoot, '--json'], opts);
    if (listRes.ok && listRes.stdout) {
      try {
        threads = parseThreadListJson(listRes.stdout);
        registered = true;
      } catch {
        // leave empty
      }
    }
  }

  return {
    command: 't3',
    action: 'status',
    t3Available,
    t3Version,
    t3Error,
    registered,
    mainRoot,
    worktrees,
    threads,
  };
}

export function t3Register(opts = {}) {
  const absProject = path.resolve(opts.projectDir || process.cwd());
  const { mainRoot } = discoverWorktrees(absProject);
  const args = buildT3RegisterArgs(mainRoot, { title: opts.title });
  const res = runT3(args, opts);
  if (!res.ok) {
    throw new Error(`t3 project add failed: ${res.stderr || res.stdout}`);
  }
  let parsed = null;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {
    parsed = { output: res.stdout };
  }
  return {
    command: 't3',
    action: 'register',
    projectRoot: mainRoot,
    result: parsed,
  };
}

export function t3Inject(stackPath, id, opts = {}) {
  if (!id) {
    throw new Error('Usage: stack t3 inject <id> [--thread <id> | --new] [--prompt <text>] [--inline | --workspace]');
  }
  const absProject = path.resolve(opts.projectDir || process.cwd());
  const { mainRoot } = discoverWorktrees(absProject);
  const mode = opts.workspace ? 'workspace' : 'inline';

  const shown = showEntry(stackPath, id);
  let dest = null;
  if (mode === 'workspace') {
    const impRes = importEntry(stackPath, absProject, shown.id, { to: opts.to, force: opts.force });
    dest = impRes.imported[0]?.path || null;
  }

  const message = buildInjectionMessage({
    entry: shown.manifest,
    mode,
    dest,
    docBody: shown.doc,
    prompt: opts.prompt,
  });

  let args;
  if (opts.thread) {
    args = buildT3SendArgs(opts.thread);
  } else {
    args = buildT3StartArgs(mainRoot, {
      title: opts.title || `Stack: ${shown.id}`,
      worktree: opts.worktree,
      branch: opts.branch,
      provider: opts.provider,
      model: opts.model,
    });
  }

  const res = runT3(args, { ...opts, input: message });
  if (!res.ok) {
    throw new Error(`t3 ${opts.thread ? 'thread send' : 'thread start'} failed: ${res.stderr || res.stdout}`);
  }
  const actionResult = parseThreadActionJson(res.stdout, opts.thread || null);

  return {
    command: 't3',
    action: 'inject',
    id: shown.id,
    mode,
    dest,
    threadId: actionResult.threadId,
    title: actionResult.title,
    link: actionResult.link,
    status: actionResult.status,
  };
}

export function t3SyncWorktrees(stackPath, opts = {}) {
  const absProject = path.resolve(opts.projectDir || process.cwd());
  const { mainRoot, worktrees } = discoverWorktrees(absProject);

  const rows = [];
  let synced = 0;
  let skipped = 0;
  let failed = 0;

  for (const wt of worktrees) {
    const label = wt.branch || path.basename(wt.path);
    if (!wt.hasLock) {
      skipped++;
      rows.push({ path: wt.path, label, status: 'skipped', detail: 'no stack.toml' });
      continue;
    }
    try {
      const res = syncProject(stackPath, wt.path, { dryRun: opts.dryRun, restore: opts.restore });
      synced++;
      const parts = [];
      if (res.restored.length) parts.push(`${res.restored.length} restored`);
      if (res.kept.length) parts.push(`${res.kept.length} kept`);
      if (res.skipped.length) parts.push(`${res.skipped.length} skipped`);
      rows.push({
        path: wt.path,
        label,
        status: 'synced',
        detail: parts.length ? parts.join(' · ') : 'up to date',
        result: res,
      });
    } catch (err) {
      failed++;
      rows.push({ path: wt.path, label, status: 'error', detail: err.message });
    }
  }

  return {
    command: 't3',
    action: 'sync-worktrees',
    mainRoot,
    synced,
    skipped,
    failed,
    rows,
  };
}
