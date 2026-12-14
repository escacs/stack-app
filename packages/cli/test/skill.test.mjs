import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { installSkills, skillStatus, uninstallSkills } from '../src/skill.mjs';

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

  it('postinstall respects STACK_NO_AUTO_SKILL=1 and installs quietly otherwise', () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-postinstall-'));
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });

    try {
      execFileSync(process.execPath, [POSTINSTALL], {
        env: { ...process.env, HOME: fakeHome, STACK_NO_AUTO_SKILL: '1', CI: '' },
      });
      assert.equal(fs.existsSync(path.join(fakeHome, '.claude/skills/stack/SKILL.md')), false);

      execFileSync(process.execPath, [POSTINSTALL], {
        env: { ...process.env, HOME: fakeHome, STACK_NO_AUTO_SKILL: '', CI: '' },
      });
      assert.equal(fs.existsSync(path.join(fakeHome, '.claude/skills/stack/SKILL.md')), true);
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });
});
