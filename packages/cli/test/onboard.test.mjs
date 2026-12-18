import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.mjs';
import { getDesktopAppConfigPath, readConfig, resolveStackPath } from '../src/config.mjs';
import { ensureStarterMarketplaces, runDoctor, runSetup } from '../src/onboard.mjs';
import { repoConnect, repoInit } from '../src/repo.mjs';

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-onboard-'));
  const home = path.join(root, 'home');
  const xdg = path.join(root, 'xdg');
  const proj = path.join(root, 'project');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(xdg, { recursive: true });
  fs.mkdirSync(proj, { recursive: true });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: xdg,
    STACK_DIR: '',
    ESCACS_STACK: '',
    NO_COLOR: '1',
  };
  return { root, home, xdg, proj, env };
}

function makeBuffers(isTTY = false) {
  let out = '';
  let err = '';
  return {
    stdout: { isTTY, columns: 100, write: (s) => { out += s; } },
    stderr: { isTTY, columns: 100, write: (s) => { err += s; } },
    stdin: { isTTY },
    getOut: () => out,
    getErr: () => err,
  };
}

describe('CLI onboarding (setup, doctor, desktop fallback)', () => {
  it('falls back to the Stack Desktop App config when CLI config is unset', () => {
    const { root, env } = makeTempEnv();
    try {
      const desktopStack = path.join(root, 'custom-desktop-stack');
      repoInit(desktopStack, { env, connect: false });
      assert.equal(resolveStackPath({ env }), null);

      const desktopCfgPath = getDesktopAppConfigPath(env);
      fs.mkdirSync(path.dirname(desktopCfgPath), { recursive: true });
      fs.writeFileSync(desktopCfgPath, JSON.stringify({ stackPath: desktopStack }), 'utf8');

      const resolved = resolveStackPath({ env });
      assert.ok(resolved);
      assert.equal(resolved.source, 'desktop-config');
      assert.equal(resolved.path, desktopStack);

      // Explicit CLI config takes precedence over desktop config.
      const cliStack = path.join(root, 'cli-stack');
      repoInit(cliStack, { env, connect: true });
      const resolvedCli = resolveStackPath({ env });
      assert.equal(resolvedCli.source, 'config');
      assert.equal(resolvedCli.path, cliStack);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('runDoctor reports missing setup, then passes once setup --init --defaults runs', async () => {
    const { root, home, proj, env } = makeTempEnv();
    try {
      // Simulate a detected Claude Code harness without SKILL.md yet.
      fs.mkdirSync(path.join(home, '.claude'), { recursive: true });

      const before = runDoctor({ env, projectDir: proj });
      assert.equal(before.ok, false);
      assert.equal(before.checks.find((c) => c.id === 'stack').status, 'warn');
      assert.equal(before.checks.find((c) => c.id === 'skills').status, 'warn');
      assert.ok(before.nextSteps.some((s) => s.includes('stack setup')));

      // --strict exits 1 when setup is incomplete
      const strictBuf = makeBuffers(false);
      const strictCode = await main(['doctor', '--strict'], { ...strictBuf, env, cwd: proj });
      assert.equal(strictCode, 1);
      assert.match(strictBuf.getOut(), /Stack Doctor/);
      assert.match(strictBuf.getOut(), /setup needed/);

      // Non-interactive setup with --init and --defaults
      const targetStack = path.join(root, 'my-stack');
      const setupBuf = makeBuffers(false);
      const setupCode = await main(
        ['setup', '--init', targetStack, '--defaults', '--json'],
        { ...setupBuf, env, cwd: proj },
      );
      assert.equal(setupCode, 0);
      const setupJson = JSON.parse(setupBuf.getOut());
      assert.equal(setupJson.command, 'setup');
      assert.equal(setupJson.stack.action, 'init');
      assert.equal(setupJson.stack.path, targetStack);
      assert.deepEqual(setupJson.marketplaces.added, ['skillssh', 'anthropic', 'shadcn']);
      assert.deepEqual(setupJson.skills.installed, ['claude']);

      // Re-running ensureStarterMarketplaces is idempotent
      const again = ensureStarterMarketplaces({ env });
      assert.deepEqual(again.added, []);
      assert.equal(again.total, 3);

      // Doctor is now ready
      const after = runDoctor({ env, projectDir: proj });
      assert.equal(after.ok, true);
      const stackCheck = after.checks.find((c) => c.id === 'stack');
      assert.equal(stackCheck.status, 'ok');
      assert.equal(stackCheck.meta.entries, 1);
      assert.equal(stackCheck.meta.presets, 1);
      assert.match(stackCheck.detail, /1 entry · 1 preset/);
      assert.equal(after.checks.find((c) => c.id === 'skills').status, 'ok');
      assert.equal(after.checks.find((c) => c.id === 'marketplaces').status, 'ok');

      const strictOkBuf = makeBuffers(false);
      const strictOkCode = await main(['doctor', '--strict'], { ...strictOkBuf, env, cwd: proj });
      assert.equal(strictOkCode, 0);
      assert.match(strictOkBuf.getOut(), /ready/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('setup requires a TTY or explicit flags when invoked non-interactively', async () => {
    const { root, proj, env } = makeTempEnv();
    try {
      const buf = makeBuffers(false);
      const code = await main(['setup'], { ...buf, env, cwd: proj });
      assert.equal(code, 2);
      assert.match(buf.getErr(), /Interactive setup requires a terminal/);
      assert.match(buf.getErr(), /stack setup --init/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('runs interactive setup wizard through prompts (repo, marketplaces, skills)', async () => {
    const { root, home, proj, env } = makeTempEnv();
    try {
      fs.mkdirSync(path.join(home, '.agents'), { recursive: true });
      const answers = ['1', '~/wizard-stack', 'y', 'y'];
      let idx = 0;
      const ask = async () => answers[idx++] ?? '';
      const buf = makeBuffers(true);

      const code = await main(['setup'], { ...buf, env, cwd: proj, ask });
      assert.equal(code, 0);
      const out = buf.getOut();
      assert.match(out, /Created and connected local stack repository/);
      assert.match(out, /Added starter marketplaces: skillssh, anthropic, shadcn/);
      assert.match(out, /Installed Stack skill for: agents/);

      const cfg = readConfig(env);
      assert.equal(cfg.stackPath, path.join(home, 'wizard-stack'));
      assert.equal(cfg.marketplaces.length, 3);
      assert.ok(fs.existsSync(path.join(home, '.agents', 'skills', 'stack', 'SKILL.md')));

      // Running setup again offers to keep the existing repo
      const res2 = await runSetup({ env, stdout: buf.stdout, stdin: buf.stdin, ask: async () => 'y' });
      assert.equal(res2.stack.action, 'kept');
      assert.equal(res2.stack.path, path.join(home, 'wizard-stack'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('shows the Getting Started section and onboarding tip on bare `stack` when unconfigured', async () => {
    const { root, proj, env } = makeTempEnv();
    try {
      const unconfBuf = makeBuffers(false);
      const code1 = await main([], { ...unconfBuf, env, cwd: proj });
      assert.equal(code1, 0);
      assert.match(unconfBuf.getOut(), /Getting Started/);
      assert.match(unconfBuf.getOut(), /New here\? Run stack setup/);

      repoInit(path.join(root, 'connected-stack'), { env, connect: true });
      const confBuf = makeBuffers(false);
      const code2 = await main([], { ...confBuf, env, cwd: proj });
      assert.equal(code2, 0);
      assert.match(confBuf.getOut(), /Getting Started/);
      assert.doesNotMatch(confBuf.getOut(), /New here\? Run stack setup/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('repoConnect falls back to git clone when gh is installed but unauthenticated', () => {
    if (process.platform === 'win32') return;
    const { root, env } = makeTempEnv();
    try {
      const originRepo = path.join(root, 'origin-stack');
      repoInit(originRepo, { env, connect: false });

      // Stub `gh` whose `auth status` fails (exit 1), while real `git` stays on PATH.
      const binDir = path.join(root, 'fakebin');
      fs.mkdirSync(binDir, { recursive: true });
      const ghStub = path.join(binDir, 'gh');
      fs.writeFileSync(ghStub, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "gh version 2.0.0"; exit 0; fi\nexit 1\n', { mode: 0o755 });

      const dest = path.join(root, 'cloned-stack');
      const res = repoConnect(`file://${originRepo}`, {
        env: { ...env, PATH: `${binDir}:${env.PATH}` },
        dir: dest,
      });
      assert.equal(res.cloned, true);
      assert.equal(res.path, dest);
      assert.ok(fs.existsSync(path.join(dest, 'catalog.json')));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
