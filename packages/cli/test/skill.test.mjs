import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  SKILL_HASH_FILE,
  installSkills,
  readBundledSkill,
  sha256Text,
  skillStatus,
  uninstallSkills,
} from '../src/skill.mjs';
import { shouldAutoInstall } from '../scripts/postinstall.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const POSTINSTALL = path.resolve(__dirname, '..', 'scripts', 'postinstall.mjs');

describe('skill.mjs auto-discovery & installer', () => {
  it('auto-detects installed harnesses, installs idempotently, reports status, and uninstalls cleanly', () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-skill-'));
    const env = { ...process.env, HOME: fakeHome };

    try {
      // Simulate Claude Code, Cursor, OpenCode, and Gemini being installed
      fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
      fs.mkdirSync(path.join(fakeHome, '.cursor'), { recursive: true });
      fs.mkdirSync(path.join(fakeHome, '.config', 'opencode'), { recursive: true });
      fs.mkdirSync(path.join(fakeHome, '.gemini'), { recursive: true });

      let st = skillStatus({ env });
      assert.equal(st.detectedCount, 4);
      assert.equal(st.installedCount, 0);

      // Install into detected harnesses
      const inst1 = installSkills({ env });
      assert.equal(inst1.installed.length, 4);
      assert.equal(inst1.errors.length, 0);
      assert.ok(fs.existsSync(path.join(fakeHome, '.claude/skills/stack/SKILL.md')));
      assert.ok(fs.existsSync(path.join(fakeHome, '.cursor/skills/stack/SKILL.md')));
      assert.ok(fs.existsSync(path.join(fakeHome, '.config/opencode/skills/stack/SKILL.md')));
      assert.ok(fs.existsSync(path.join(fakeHome, '.gemini/antigravity/skills/stack/SKILL.md')));

      // Second install is idempotent (upToDate)
      const inst2 = installSkills({ env });
      assert.equal(inst2.installed.length, 0);
      assert.equal(inst2.upToDate.length, 4);

      // --all also creates ~/.agents/skills/stack/SKILL.md
      const instAll = installSkills({ env, all: true });
      assert.equal(instAll.installed.length, 1);
      assert.equal(instAll.installed[0].id, 'agents');
      assert.ok(fs.existsSync(path.join(fakeHome, '.agents/skills/stack/SKILL.md')));

      st = skillStatus({ env });
      assert.equal(st.installedCount, 5);
      assert.equal(st.harnesses.filter((h) => h.current).length, 5);

      // Uninstall all
      const uninst = uninstallSkills({ env });
      assert.equal(uninst.removed.length, 5);
      assert.equal(fs.existsSync(path.join(fakeHome, '.claude/skills/stack/SKILL.md')), false);
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('postinstall only runs for global, non-CI, non-root installs and respects STACK_NO_AUTO_SKILL=1', () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-postinstall-'));
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    const skillFile = path.join(fakeHome, '.claude/skills/stack/SKILL.md');
    const base = { ...process.env, HOME: fakeHome, STACK_NO_AUTO_SKILL: '', CI: '', npm_config_global: 'true' };
    delete base.SUDO_USER;
    const run = (env) => execFileSync(process.execPath, [POSTINSTALL], { env });

    try {
      run({ ...base, npm_config_global: '' });
      assert.equal(fs.existsSync(skillFile), false, 'local (non-global) install must not write');

      run({ ...base, CI: 'true' });
      assert.equal(fs.existsSync(skillFile), false, 'CI=true must not write');
      run({ ...base, CI: '1' });
      assert.equal(fs.existsSync(skillFile), false, 'CI=1 must not write');

      run({ ...base, STACK_NO_AUTO_SKILL: '1' });
      assert.equal(fs.existsSync(skillFile), false, 'STACK_NO_AUTO_SKILL=1 must not write');

      run({ ...base, SUDO_USER: 'someone' });
      assert.equal(fs.existsSync(skillFile), false, 'sudo installs must not write');

      run(base);
      assert.equal(fs.existsSync(skillFile), true);
      assert.equal(
        fs.readFileSync(path.join(fakeHome, '.claude/skills/stack', SKILL_HASH_FILE), 'utf8').trim(),
        sha256Text(fs.readFileSync(skillFile, 'utf8')),
      );
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it('shouldAutoInstall gates on global flag, CI, opt-out, root, and sudo', () => {
    const user = { getuid: () => 1000 };
    const root = { getuid: () => 0 };
    const g = { npm_config_global: 'true' };
    assert.equal(shouldAutoInstall({}, user).run, false);
    assert.equal(shouldAutoInstall(g, user).run, true);
    assert.equal(shouldAutoInstall({ ...g, CI: 'true' }, user).run, false);
    assert.equal(shouldAutoInstall({ ...g, CI: '1' }, user).run, false);
    assert.equal(shouldAutoInstall({ ...g, STACK_NO_AUTO_SKILL: '1' }, user).run, false);
    assert.equal(shouldAutoInstall(g, root).run, false);
    assert.equal(shouldAutoInstall({ ...g, SUDO_USER: 'alice' }, user).run, false);
  });

  it('never overwrites a user-edited SKILL.md without --force, but upgrades pristine copies', () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-skill-edit-'));
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    const skillFile = path.join(fakeHome, '.claude/skills/stack/SKILL.md');
    const env = { ...process.env, HOME: fakeHome, STACK_NO_AUTO_SKILL: '', CI: '', npm_config_global: 'true' };
    delete env.SUDO_USER;
    const bundled = readBundledSkill();

    try {
      installSkills({ env });
      assert.equal(fs.readFileSync(skillFile, 'utf8'), bundled);

      // User edits the installed skill
      const edited = `${bundled}\n## My team notes\nAlways run lint first.\n`;
      fs.writeFileSync(skillFile, edited, 'utf8');

      // postinstall (quiet) must preserve it
      execFileSync(process.execPath, [POSTINSTALL], { env });
      assert.equal(fs.readFileSync(skillFile, 'utf8'), edited);

      // plain `stack skill install` also preserves and reports it
      const res = installSkills({ env });
      assert.equal(res.installed.length, 0);
      assert.equal(res.preserved.length, 1);
      assert.equal(res.preserved[0].id, 'claude');
      assert.equal(fs.readFileSync(skillFile, 'utf8'), edited);

      const st = skillStatus({ env });
      const claude = st.harnesses.find((h) => h.id === 'claude');
      assert.equal(claude.modified, true);
      assert.equal(claude.current, false);

      // --force overwrites
      const forced = installSkills({ env, force: true });
      assert.equal(forced.installed.length, 1);
      assert.equal(fs.readFileSync(skillFile, 'utf8'), bundled);

      // A pristine older shipped copy (hash matches the sidecar) is upgraded quietly
      const olderShipped = '---\nname: stack\n---\n# old shipped skill\n';
      fs.writeFileSync(skillFile, olderShipped, 'utf8');
      fs.writeFileSync(path.join(path.dirname(skillFile), SKILL_HASH_FILE), `${sha256Text(olderShipped)}\n`, 'utf8');
      const upgraded = installSkills({ env, quiet: true });
      assert.equal(upgraded.installed.length, 1);
      assert.equal(fs.readFileSync(skillFile, 'utf8'), bundled);

      // Uninstall removes the sidecar and the empty directory
      uninstallSkills({ env });
      assert.equal(fs.existsSync(path.dirname(skillFile)), false);
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });
});
