import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(__dirname, '..', 'bin', 'stack.mjs');

function runCli(args, opts = {}) {
  const stdout = execFileSync(process.execPath, [BIN, ...args], {
    cwd: opts.cwd || process.cwd(),
    env: opts.env || process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return stdout;
}

describe('CLI end-to-end (--json)', () => {
  it('runs repo init, list, search, show, init, import, status, remove, preset, marketplace, and skill via bin/stack.mjs', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-e2e-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    const projectDir = path.join(tmpRoot, 'project');
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config') };

    try {
      // --version --json
      const ver = JSON.parse(runCli(['--version', '--json'], { env }));
      assert.match(ver.version, /^\d+\.\d+\.\d+/);

      // repo init --json
      const rInit = JSON.parse(runCli(['repo', 'init', stackDir, '--json'], { env }));
      assert.equal(rInit.command, 'repo');
      assert.equal(rInit.action, 'init');

      // Verify tools/stack/cli.mjs shim exists with @stack-cli-shim marker
      const shimPath = path.join(stackDir, 'tools', 'stack', 'cli.mjs');
      assert.ok(fs.existsSync(shimPath));
      assert.ok(fs.readFileSync(shimPath, 'utf8').includes('@stack-cli-shim'));

      // list --json (runs natively without delegating to shim / infinite recursion)
      const list = JSON.parse(runCli(['list', '--json'], { env }));
      assert.equal(list.command, 'list');
      assert.equal(list.count, 1);

      // search --json
      const search = JSON.parse(runCli(['search', 'starter', '--json'], { env }));
      assert.equal(search.count, 1);

      // show --json
      const show = JSON.parse(runCli(['show', 'skill/starter', '--json'], { env }));
      assert.equal(show.id, 'skill/starter');

      // init + import + status + remove --json
      const init = JSON.parse(runCli(['init', '--project', projectDir, '--json'], { env }));
      assert.equal(init.command, 'init');

      const imp = JSON.parse(runCli(['import', 'skill/starter', '--project', projectDir, '--json'], { env }));
      assert.equal(imp.imported.length, 1);

      const st = JSON.parse(runCli(['status', '--project', projectDir, '--json'], { env }));
      assert.equal(st.rows.length, 1);
      assert.equal(st.rows[0].state, 'up-to-date');

      const rem = JSON.parse(runCli(['remove', 'skill/starter', '--project', projectDir, '--json'], { env }));
      assert.equal(rem.removed, 'skill/starter');

      // preset apply --json
      const pApply = JSON.parse(runCli(['preset', 'apply', 'starter', '--project', projectDir, '--json'], { env }));
      assert.equal(pApply.imported.length, 1);

      // marketplace add/list/remove --json
      const mAdd = JSON.parse(runCli(['marketplace', 'add', 'demo', 'anthropics/skills', '--json'], { env }));
      assert.equal(mAdd.marketplace.type, 'claude-skills');
      const mList = JSON.parse(runCli(['marketplace', 'list', '--json'], { env }));
      assert.equal(mList.count, 1);
      const mRem = JSON.parse(runCli(['marketplace', 'remove', 'demo', '--json'], { env }));
      assert.equal(mRem.removed, 'demo');

      // skill install + status + uninstall --json
      const sInst = JSON.parse(runCli(['skill', 'install', '--json'], { env }));
      assert.equal(sInst.installed.length, 1);
      assert.equal(sInst.installed[0].id, 'claude');
      const sStat = JSON.parse(runCli(['skill', 'status', '--json'], { env }));
      assert.equal(sStat.installedCount, 1);
      const sUninst = JSON.parse(runCli(['skill', 'uninstall', '--json'], { env }));
      assert.equal(sUninst.removed.length, 1);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('exits non-zero with plain-text error on stderr for invalid commands', () => {
    let failed = false;
    try {
      runCli(['nonexistent-command']);
    } catch (err) {
      failed = true;
      assert.equal(err.status, 1);
      assert.match(err.stderr.toString(), /Unknown command/);
    }
    assert.equal(failed, true);
  });

  it('emits parseable JSON { ok: false, error, code: 1 } on error when --json is passed', () => {
    let failed = false;
    try {
      runCli(['nonexistent-command', '--json']);
    } catch (err) {
      failed = true;
      assert.equal(err.status, 1);
      const parsed = JSON.parse(err.stdout.toString());
      assert.equal(parsed.ok, false);
      assert.equal(parsed.code, 1);
      assert.match(parsed.error, /Unknown command/);
    }
    assert.equal(failed, true);
  });

  it('rejects --to ../escaped, t3 inject --provider -x, and --branch without --worktree via CLI', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-sec-e2e-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    const projectDir = path.join(tmpRoot, 'project');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config') };

    try {
      runCli(['repo', 'init', stackDir, '--json'], { env });

      // --to ../escaped rejected
      assert.throws(
        () => runCli(['import', 'skill/starter', '--to', '../escaped', '--project', projectDir, '--json'], { env }),
        (err) => {
          assert.equal(err.status, 1);
          const parsed = JSON.parse(err.stdout.toString());
          assert.equal(parsed.ok, false);
          assert.match(parsed.error, /Unsafe path/);
          return true;
        },
      );

      // t3 inject --provider -x rejected
      assert.throws(
        () => runCli(['t3', 'inject', 'skill/starter', '--provider', '-x', '--project', projectDir, '--json'], { env }),
        (err) => {
          assert.equal(err.status, 1);
          const parsed = JSON.parse(err.stdout.toString());
          assert.equal(parsed.ok, false);
          assert.match(parsed.error, /Invalid --provider/);
          return true;
        },
      );

      // t3 inject --branch foo without --worktree rejected
      assert.throws(
        () => runCli(['t3', 'inject', 'skill/starter', '--branch', 'foo', '--project', projectDir, '--json'], { env }),
        (err) => {
          assert.equal(err.status, 1);
          const parsed = JSON.parse(err.stdout.toString());
          assert.equal(parsed.ok, false);
          assert.match(parsed.error, /--branch requires --worktree/);
          return true;
        },
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
