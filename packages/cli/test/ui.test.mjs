import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createUi, stripAnsi, visibleWidth } from '../src/ui.mjs';
import { cleanTags } from '../src/catalog.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(__dirname, '..', 'bin', 'stack.mjs');
const ANSI_RE = /\x1b\[[0-9;]*m/;

function runCli(args, opts = {}) {
  return execFileSync(process.execPath, [BIN, ...args], {
    cwd: opts.cwd || process.cwd(),
    env: opts.env || process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function assertNoRawJsonLines(output, label) {
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = stripAnsi(line).trim();
    assert.ok(
      !trimmed.startsWith('{'),
      `${label}: expected human output with zero lines starting with "{", got: ${trimmed}`,
    );
  }
}

describe('ui.mjs helpers & cleanTags', () => {
  it('supports color rules, UTF-8/ASCII glyphs, table clamping/truncation, kv, badge, and hint', () => {
    const colorUi = createUi({ color: 'always', columns: 80, utf8: true });
    assert.equal(colorUi.color, true);
    assert.match(colorUi.c.bold('hello'), ANSI_RE);
    assert.equal(stripAnsi(colorUi.c.cyan('hello')), 'hello');
    assert.equal(colorUi.glyph('ok'), '✓');
    assert.equal(colorUi.glyph('err'), '✕');
    assert.equal(colorUi.glyph('warn'), '▲');
    assert.equal(colorUi.glyph('dot'), '●');
    assert.equal(colorUi.glyph('arrow'), '→');
    assert.equal(colorUi.glyph('dash'), '─');

    const asciiUi = createUi({ color: 'never', columns: 60, utf8: false });
    assert.equal(asciiUi.color, false);
    assert.equal(ANSI_RE.test(asciiUi.c.bold('hello')), false);
    assert.equal(asciiUi.glyph('ok'), '+');
    assert.equal(asciiUi.glyph('err'), 'x');
    assert.equal(asciiUi.glyph('warn'), '!');
    assert.equal(asciiUi.glyph('dot'), '*');
    assert.equal(asciiUi.glyph('arrow'), '->');
    assert.equal(asciiUi.glyph('dash'), '-');

    // Table clamping to 60 cols and truncating last column with ellipsis
    const narrowUi = createUi({ color: 'never', columns: 40, utf8: true });
    assert.equal(narrowUi.columns, 60); // clamped to [60, 120]
    const tbl = narrowUi.table(
      [['skill/starter', 'workflow, agents', 'A very long summary description that definitely exceeds sixty terminal columns by a wide margin']],
      ['ENTRY', 'TAGS', 'SUMMARY'],
    );
    const tblLines = tbl.split('\n');
    for (const line of tblLines) {
      assert.ok(visibleWidth(line) <= 60, `Expected line <= 60 cols, got ${visibleWidth(line)}: ${line}`);
    }
    assert.ok(tbl.includes('…'), 'Expected last column to truncate with ellipsis');

    // kv, badge, section, hint
    const kvOut = asciiUi.kv([['Path', '/tmp/stack'], ['Empty', null], ['Commit', 'abc1234']]);
    assert.ok(kvOut.includes('Path'));
    assert.ok(!kvOut.includes('Empty'));
    assert.equal(asciiUi.badge('skill', 'cyan'), '[skill]');
    assert.ok(asciiUi.section('Catalog', '2 entries').includes('Catalog'));
    assert.ok(asciiUi.hint('Run stack list').includes('-> Run stack list'));

    // json: true always disables color even if color: 'always'
    const jsonUi = createUi({ color: 'always', json: true });
    assert.equal(jsonUi.color, false);
    assert.equal(ANSI_RE.test(jsonUi.c.green('ok')), false);
  });

  it('cleanTags strips entry name, slug, kind, kind-plural, and noise tags', () => {
    const cleaned = cleanTags(
      ['starter', 'skill', 'skills', 'skill/starter', 'fixture', 'test', 'wip', 'internal', 'workflow', 'agents', 'Workflow'],
      { name: 'starter', id: 'skill/starter', kind: 'skill' },
    );
    assert.deepEqual(cleaned, ['workflow', 'agents']);
  });
});

describe('CLI human-readable output across every major command', () => {
  it('renders clean human output with zero raw JSON lines and strips ANSI on --color=never / NO_COLOR=1', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-ui-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    const projectDir = path.join(tmpRoot, 'project');
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });

    const baseEnv = {
      ...process.env,
      HOME: fakeHome,
      XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
      STACK_OFFLINE: '1',
      STACK_FORCE_USER: 'alice',
    };
    delete baseEnv.FORCE_COLOR;
    delete baseEnv.NO_COLOR;

    try {
      // Scaffold stack repo & import starter skill so status has rows
      const initOut = runCli(['repo', 'init', stackDir, '--color=never'], { env: baseEnv });
      assertNoRawJsonLines(initOut, 'repo init');
      assert.equal(ANSI_RE.test(initOut), false);

      const projInitOut = runCli(['init', '--project', projectDir, '--color=never'], { env: baseEnv });
      assertNoRawJsonLines(projInitOut, 'init');

      const importOut = runCli(['import', 'skill/starter', '--project', projectDir, '--color=never'], { env: baseEnv });
      assertNoRawJsonLines(importOut, 'import');

      const commands = [
        ['--help'],
        ['list'],
        ['search', 'starter'],
        ['show', 'skill/starter'],
        ['status', '--project', projectDir],
        ['auth', 'status'],
        ['repo', 'info'],
        ['skill', 'status'],
        ['marketplace', 'list'],
        ['preset', 'list'],
        ['preset', 'show', 'starter'],
      ];

      for (const cmdArgs of commands) {
        const label = cmdArgs.join(' ');
        // 1. --color=never
        const outNever = runCli([...cmdArgs, '--color=never'], { env: baseEnv });
        assert.ok(outNever.trim().length > 0, `${label}: expected non-empty output`);
        assertNoRawJsonLines(outNever, label);
        assert.equal(ANSI_RE.test(outNever), false, `${label}: expected no ANSI codes with --color=never`);

        // 2. NO_COLOR=1
        const outNoColor = runCli(cmdArgs, { env: { ...baseEnv, NO_COLOR: '1' } });
        assertNoRawJsonLines(outNoColor, `${label} (NO_COLOR=1)`);
        assert.equal(ANSI_RE.test(outNoColor), false, `${label}: expected no ANSI codes with NO_COLOR=1`);
      }

      // Verify starter skill tags were updated to workflow, agents (not starter, example)
      const showOut = runCli(['show', 'skill/starter', '--color=never'], { env: baseEnv });
      assert.ok(showOut.includes('workflow, agents'), `Expected clean tags in show output, got:\n${showOut}`);
      assert.ok(!showOut.includes('Targets:'), 'Expected no redundant Targets: any in show output');

      // Verify `auth status` displays GitHub-native capabilities & workflow cleanly
      const authOut = runCli(['auth', 'status', '--color=never'], { env: baseEnv });
      assert.ok(authOut.includes('push direct'), `Expected capabilities in auth status, got:\n${authOut}`);
      assert.ok(authOut.includes('open PR'), `Expected open PR capability in auth status, got:\n${authOut}`);
      assert.ok(authOut.includes('merge PR'), `Expected merge PR capability in auth status, got:\n${authOut}`);
      assert.ok(authOut.includes('direct-push'), `Expected workflow in auth status, got:\n${authOut}`);

      const contribAuthOut = runCli(['auth', 'status', '--color=never'], {
        env: { ...baseEnv, STACK_FORCE_ROLE: 'contributor' },
      });
      assert.ok(contribAuthOut.includes('contributor'), `Expected contributor role, got:\n${contribAuthOut}`);
      assert.ok(contribAuthOut.includes('pull-request'), `Expected pull-request workflow, got:\n${contribAuthOut}`);
      assert.ok(contribAuthOut.includes('protected'), `Expected protected branch info, got:\n${contribAuthOut}`);

      // Verify --color=always emits ANSI codes
      const colorList = runCli(['list', '--color=always'], { env: baseEnv });
      assert.match(colorList, ANSI_RE, 'Expected ANSI codes when --color=always is passed');

      // Verify --json NEVER emits ANSI codes even when FORCE_COLOR=1
      const jsonList = runCli(['list', '--json'], { env: { ...baseEnv, FORCE_COLOR: '1' } });
      assert.equal(ANSI_RE.test(jsonList), false, 'Expected zero ANSI codes in --json mode');
      assert.equal(JSON.parse(jsonList).command, 'list');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
