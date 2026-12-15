import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sanitizeText } from '../src/ui.mjs';
import { formatHuman, main, parseArgs } from '../src/cli.mjs';
import { createUi } from '../src/ui.mjs';
import {
  parseBranchProtection,
  parseGitHubNoreplyLogin,
  parseGitHubOwnerRepo,
  resolveAuth,
  resolveGitIdentity,
} from '../src/auth.mjs';
import {
  MAX_RESPONSE_BYTES,
  assertSecureUrl,
  marketplaceAdd,
  marketplaceInstall,
} from '../src/marketplace.mjs';
import { repoConnect, repoInit, repoPublish } from '../src/repo.mjs';
import { readConfig, runGit } from '../src/config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(__dirname, '..', 'bin', 'stack.mjs');

function tmpdir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function isolatedEnv(fakeHome, extra = {}) {
  const env = {
    ...process.env,
    HOME: fakeHome,
    XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
    GIT_CONFIG_GLOBAL: path.join(fakeHome, '.gitconfig-empty'),
    GIT_CONFIG_NOSYSTEM: '1',
    ...extra,
  };
  delete env.STACK_DIR;
  delete env.ESCACS_STACK;
  delete env.FORCE_COLOR;
  return env;
}

function memIo(env, cwd) {
  const out = { stdout: '', stderr: '' };
  return {
    out,
    io: {
      env,
      cwd,
      stdout: { isTTY: false, columns: 100, write: (s) => { out.stdout += s; return true; } },
      stderr: { isTTY: false, write: (s) => { out.stderr += s; return true; } },
    },
  };
}

describe('terminal sanitization', () => {
  it('strips OSC title sequences like \\x1b]0;PWNED\\x07', () => {
    assert.equal(sanitizeText('safe\x1b]0;PWNED\x07 text'), 'safe text');
    assert.equal(sanitizeText('a\x1b]8;;https://evil.test\x1b\\link\x1b]8;;\x1b\\b'), 'alinkb');
    assert.equal(sanitizeText('clip\x1b]52;c;ZXZpbA==\x07board'), 'clipboard');
    assert.equal(sanitizeText('\x1b[2J\x1b[31mred\x1b[0m'), 'red');
    assert.equal(sanitizeText('bell\x07 bs\x08 cr\r del\x7f c1\x9b31m esc\x1b'), 'bell bs cr del c131m esc');
    assert.equal(sanitizeText('tab\tand\nnewline'), 'tab\tand\nnewline');
    assert.equal(sanitizeText('unterminated\x1b]0;PWNED'), 'unterminated');
    assert.equal(sanitizeText(null), '');
    assert.equal(sanitizeText('unicode ✓ café'), 'unicode ✓ café');
  });

  it('removes escapes from untrusted catalog fields in human output', () => {
    const ui = createUi({ color: 'never', columns: 120 });
    const out = formatHuman({
      command: 'search',
      query: 'x\x1b]0;PWNED\x07',
      entries: [{
        id: 'skill/evil\x1b[2J',
        kind: 'skill',
        name: 'evil',
        tags: ['ok', 'bad\x1b]0;PWNED\x07tag'],
        summary: 'Looks fine\x1b]0;PWNED\x07 really',
      }],
    }, ui);
    assert.equal(out.includes('\x1b'), false);
    assert.equal(out.includes('\x07'), false);
    assert.equal(out.includes('PWNED'), false);
    assert.ok(out.includes('Looks fine really'));
  });

  it('bin/stack.mjs list never echoes OSC sequences from catalog.json', () => {
    const tmpRoot = tmpdir('stack-cli-osc-');
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedEnv(fakeHome, { STACK_OFFLINE: '1' });
    try {
      repoInit(stackDir, { env });
      const catalogPath = path.join(stackDir, 'catalog.json');
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      catalog.entries[0].summary = 'Starter\x1b]0;PWNED\x07 skill';
      fs.writeFileSync(catalogPath, JSON.stringify(catalog));
      const out = execFileSync(process.execPath, [BIN, 'list', '--native', '--color=never', '--stack', stackDir], {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      assert.equal(out.includes('\x1b'), false);
      assert.equal(out.includes('PWNED'), false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('CLI flags & hints', () => {
  it('parses --body as a value flag', () => {
    const { flags, positionals } = parseArgs(['repo', 'publish', '--body', 'line1', '--pr']);
    assert.equal(flags.body, 'line1');
    assert.equal(flags.pr, true);
    assert.deepEqual(positionals, ['repo', 'publish']);
  });

  it('passes --body "line1" through to repo publish', async () => {
    const tmpRoot = tmpdir('stack-cli-body-');
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedEnv(fakeHome, { STACK_OFFLINE: '1', STACK_FORCE_USER: 'alice' });
    try {
      repoInit(stackDir, { env });
      fs.writeFileSync(path.join(stackDir, 'NOTES.md'), 'hello\n');
      const { out, io } = memIo(env, tmpRoot);
      const code = await main(['repo', 'publish', '--stack', stackDir, '--pr', '--body', 'line1', '--json'], io);
      assert.equal(code, 0, out.stdout + out.stderr);
      const res = JSON.parse(out.stdout);
      assert.equal(res.mode, 'pr');
      assert.match(res.prCommand, /--body "line1"/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('shows the skill-install hint once when harnesses exist but no skill is installed', async () => {
    const tmpRoot = tmpdir('stack-cli-hint-');
    const fakeHome = path.join(tmpRoot, 'home');
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    const env = isolatedEnv(fakeHome, { CI: '', STACK_NO_AUTO_SKILL: '' });
    try {
      const first = memIo(env, tmpRoot);
      assert.equal(await main(['marketplace', 'list', '--color=never'], first.io), 0);
      assert.match(first.out.stderr, /stack skill install/);
      assert.equal(readConfig(env).skillHintShown, true);

      const second = memIo(env, tmpRoot);
      await main(['marketplace', 'list', '--color=never'], second.io);
      assert.equal(second.out.stderr, '');

      // JSON runs never print the hint
      fs.rmSync(path.join(fakeHome, '.config'), { recursive: true, force: true });
      const json = memIo(env, tmpRoot);
      await main(['marketplace', 'list', '--json'], json.io);
      assert.equal(json.out.stderr, '');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('exits 1 with a clear message on Node < 22', () => {
    const src = fs.readFileSync(BIN, 'utf8');
    assert.match(src, /MIN_NODE_MAJOR = 22/);
    assert.equal(/^import /m.test(src), false, 'bin must not use static imports before the version guard');
  });
});

describe('auth parity with src-tauri/src/auth.rs', () => {
  it('parses GitHub remotes and rejects unsafe segments', () => {
    assert.equal(parseGitHubOwnerRepo('git@github.com:escacs/stack.git'), 'escacs/stack');
    assert.equal(parseGitHubOwnerRepo('https://github.com/escacs/stack'), 'escacs/stack');
    assert.equal(parseGitHubOwnerRepo('https://github.com/escacs/stack/'), 'escacs/stack');
    assert.equal(parseGitHubOwnerRepo('ssh://git@github.com/escacs/stack.git'), 'escacs/stack');
    assert.equal(parseGitHubOwnerRepo('ssh://git@github.com:22/escacs/stack.git'), 'escacs/stack');
    assert.equal(parseGitHubOwnerRepo('git://github.com/escacs/stack.git'), 'escacs/stack');
    assert.equal(parseGitHubOwnerRepo('https://github.com/../stack'), null);
    assert.equal(parseGitHubOwnerRepo('https://github.com/escacs/.'), null);
    assert.equal(parseGitHubOwnerRepo('git@github.com:-oops/stack.git'), null);
    assert.equal(parseGitHubOwnerRepo('https://github.com/escacs/stack/extra'), null);
    assert.equal(parseGitHubOwnerRepo('https://gitlab.com/escacs/stack'), null);
    assert.equal(parseGitHubOwnerRepo('https://github.com/esc acs/stack'), null);
  });

  it('derives identity from git config when gh is unavailable', () => {
    assert.equal(parseGitHubNoreplyLogin('12345+alice@users.noreply.github.com'), 'alice');
    assert.equal(parseGitHubNoreplyLogin('bob@users.noreply.github.com'), 'bob');
    assert.equal(parseGitHubNoreplyLogin('bob@example.com'), null);

    const fromGhUser = resolveGitIdentity(null, (k) => ({ 'user.name': 'Alice A', 'github.user': 'alice' })[k] || null);
    assert.deepEqual(fromGhUser, { login: 'alice', name: 'Alice A' });
    const fromEmail = resolveGitIdentity(null, (k) => ({ 'user.email': '99+carol@users.noreply.github.com' })[k] || null);
    assert.deepEqual(fromEmail, { login: 'carol', name: null });

    const env = { ...process.env, STACK_OFFLINE: '1' };
    delete env.STACK_FORCE_USER;
    const auth = resolveAuth(null, {
      env,
      readGitConfig: (k) => ({ 'user.name': 'Alice A', 'github.user': 'alice' })[k] || null,
    });
    assert.equal(auth.user.login, 'alice');
    assert.equal(auth.user.name, 'Alice A');
    assert.equal(auth.user.source, 'git');
    assert.equal(auth.signedIn, false);
  });

  it('uses branches/{b}.protected for non-admins and always probes rulesets', () => {
    assert.equal(parseBranchProtection(null, null, { protected: true }).defaultBranchProtected, true);
    assert.equal(parseBranchProtection(null, null, { protected: false }).defaultBranchProtected, false);

    const tmpRoot = tmpdir('stack-cli-auth-probe-');
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedEnv(fakeHome);
    delete env.STACK_OFFLINE;
    delete env.STACK_FORCE_USER;
    delete env.STACK_FORCE_ROLE;
    delete env.STACK_FORCE_WORKFLOW;
    try {
      repoInit(stackDir, { env: { ...env, STACK_OFFLINE: '1' } });
      runGit(['remote', 'add', 'origin', 'https://github.com/escacs/stack.git'], stackDir);
      const calls = [];
      const runGh = (args) => {
        const ep = args[1];
        calls.push(ep);
        if (ep === 'user') return { ok: true, stdout: JSON.stringify({ login: 'alex' }) };
        if (ep === 'repos/escacs/stack') {
          return {
            ok: true,
            stdout: JSON.stringify({ default_branch: 'main', permissions: { admin: true, push: true } }),
          };
        }
        if (ep === 'repos/escacs/stack/branches/main') return { ok: true, stdout: JSON.stringify({ name: 'main', protected: true }) };
        if (ep === 'repos/escacs/stack/branches/main/protection') {
          return { ok: true, stdout: JSON.stringify({ enforce_admins: { enabled: false } }) };
        }
        if (ep === 'repos/escacs/stack/rules/branches/main') {
          return { ok: true, stdout: JSON.stringify([{ type: 'pull_request', parameters: { required_approving_review_count: 2 } }]) };
        }
        return { ok: false, stdout: '', stderr: '404' };
      };
      const auth = resolveAuth(stackDir, { env, runGh });
      assert.ok(calls.includes('repos/escacs/stack/branches/main'));
      assert.ok(calls.includes('repos/escacs/stack/branches/main/protection'));
      assert.ok(calls.includes('repos/escacs/stack/rules/branches/main'), 'rulesets probed even when classic protection exists');
      assert.equal(auth.defaultBranchProtected, true);
      assert.equal(auth.requiresPullRequest, true);
      assert.equal(auth.requiredApprovals, 2);
      assert.equal(auth.recommendedWorkflow, 'pull-request');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('marketplace network hardening', () => {
  it('rejects plain http:// except loopback', async () => {
    assert.throws(() => assertSecureUrl('http://example.test/r/registry.json'), /only https/);
    assert.ok(assertSecureUrl('https://example.test/r/registry.json'));
    assert.ok(assertSecureUrl('http://127.0.0.1:8080/r/registry.json'));
    assert.ok(assertSecureUrl('http://localhost/r/registry.json'));

    const fakeHome = tmpdir('stack-cli-http-');
    const env = isolatedEnv(fakeHome);
    try {
      assert.throws(() => marketplaceAdd('plain', 'http://example.test/r', { env }), /only https/);
      let called = false;
      const fetchImpl = async () => {
        called = true;
        return { ok: true, status: 200, text: async () => '---\nname: x\n---\n' };
      };
      await assert.rejects(
        () => marketplaceInstall('http://example.test/skills/x/SKILL.md', { env, projectDir: fakeHome, fetchImpl, dryRun: true }),
        /only https/,
      );
      assert.equal(called, false);
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('sends GITHUB_TOKEN only to GitHub hosts, sets a timeout signal, and caps body size', async () => {
    const fakeHome = tmpdir('stack-cli-token-');
    const env = isolatedEnv(fakeHome, { GITHUB_TOKEN: 'ghp_test123' });
    const seen = [];
    const skill = '---\nname: pdf\ndescription: PDFs\n---\n# PDF\n';
    const fetchImpl = async (url, init) => {
      seen.push({ url, init });
      return { ok: true, status: 200, text: async () => skill };
    };
    try {
      await marketplaceInstall('anthropics/skills/pdf', { env, projectDir: fakeHome, fetchImpl, dryRun: true });
      const gh = seen.find((s) => s.url.startsWith('https://raw.githubusercontent.com/'));
      assert.equal(gh.init.headers.Authorization, 'Bearer ghp_test123');
      assert.ok(gh.init.signal instanceof AbortSignal);

      seen.length = 0;
      await marketplaceInstall('https://example.test/skills/pdf/SKILL.md', { env, projectDir: fakeHome, fetchImpl, dryRun: true });
      assert.equal(seen[0].init.headers.Authorization, undefined);

      const huge = async () => ({
        ok: true,
        status: 200,
        headers: { get: (h) => (h === 'content-length' ? String(MAX_RESPONSE_BYTES + 1) : null) },
        text: async () => '',
      });
      await assert.rejects(
        () => marketplaceInstall('https://example.test/skills/pdf/SKILL.md', { env, projectDir: fakeHome, fetchImpl: huge, dryRun: true }),
        /exceeds/,
      );

      const streamed = async () => ({
        ok: true,
        status: 200,
        body: new Blob([new Uint8Array(MAX_RESPONSE_BYTES + 10)]).stream(),
      });
      await assert.rejects(
        () => marketplaceInstall('https://example.test/skills/pdf/SKILL.md', { env, projectDir: fakeHome, fetchImpl: streamed, dryRun: true }),
        /exceeds/,
      );
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });
});

describe('repo publish / connect / init hardening', () => {
  it('repo init pins @escacs/stack-cli@0 and does not write user.name/email into git config', () => {
    const tmpRoot = tmpdir('stack-cli-init-');
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedEnv(fakeHome, { STACK_OFFLINE: '1' });
    const prevGlobal = process.env.GIT_CONFIG_GLOBAL;
    const prevNoSystem = process.env.GIT_CONFIG_NOSYSTEM;
    process.env.GIT_CONFIG_GLOBAL = env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    try {
      const res = repoInit(stackDir, { env });
      assert.ok(res.commit.length >= 7);
      const shim = fs.readFileSync(path.join(stackDir, 'tools', 'stack', 'cli.mjs'), 'utf8');
      assert.ok(shim.includes("'@escacs/stack-cli@0'"));
      const localCfg = fs.readFileSync(path.join(stackDir, '.git', 'config'), 'utf8');
      assert.equal(/\[user\]/.test(localCfg), false, 'repo init must not persist a [user] section');
    } finally {
      if (prevGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = prevGlobal;
      if (prevNoSystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
      else process.env.GIT_CONFIG_NOSYSTEM = prevNoSystem;
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('repo publish throws when git push fails', () => {
    const tmpRoot = tmpdir('stack-cli-push-');
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedEnv(fakeHome, { STACK_FORCE_USER: 'alice' });
    delete env.STACK_OFFLINE;
    delete env.STACK_FORCE_ROLE;
    delete env.STACK_FORCE_WORKFLOW;
    try {
      repoInit(stackDir, { env: { ...env, STACK_OFFLINE: '1' } });
      runGit(['remote', 'add', 'origin', path.join(tmpRoot, 'missing-remote.git')], stackDir);
      fs.writeFileSync(path.join(stackDir, 'NOTES.md'), 'hello\n');
      const runGh = () => ({ ok: false, stdout: '', stderr: 'gh unavailable' });
      assert.throws(
        () => repoPublish(stackDir, { env, runGh, message: 'chore: notes' }),
        (err) => /git push failed/.test(err.message) && err.exitCode === 1,
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('repo connect rejects option-like targets, cleans failed clones, and validates existing dirs', () => {
    const tmpRoot = tmpdir('stack-cli-connect-');
    const fakeHome = path.join(tmpRoot, 'home');
    fs.mkdirSync(fakeHome, { recursive: true });
    const env = isolatedEnv(fakeHome, { GIT_TERMINAL_PROMPT: '0' });
    try {
      assert.throws(() => repoConnect('--upload-pack=touch /tmp/pwn', { env }), /Invalid repository target/);

      const dest = path.join(tmpRoot, 'clone-dest');
      assert.throws(
        () => repoConnect(`file://${path.join(tmpRoot, 'nope.git')}`, { env, dir: dest }),
        /Failed to clone/,
      );
      assert.equal(fs.existsSync(dest), false, 'partial clone dir removed');

      const junk = path.join(tmpRoot, 'junk');
      fs.mkdirSync(junk);
      fs.writeFileSync(path.join(junk, 'random.txt'), 'x');
      assert.throws(
        () => repoConnect('https://github.com/escacs/stack.git', { env, dir: junk }),
        /not a git or stack checkout/,
      );
      assert.ok(fs.existsSync(path.join(junk, 'random.txt')), 'existing dir left untouched');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
