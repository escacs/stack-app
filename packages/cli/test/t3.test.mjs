import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInjectionMessage,
  buildT3RegisterArgs,
  buildT3SendArgs,
  buildT3StartArgs,
  isValidGitRef,
  isValidThreadId,
  parseThreadActionJson,
  parseThreadListJson,
  parseWorktreeListPorcelain,
  validateCliValue,
} from '../src/t3.mjs';

describe('t3.mjs argument building & JSON parsing', () => {
  it('validates thread IDs and git refs', () => {
    assert.equal(isValidThreadId('thr_abc-123:45'), true);
    assert.equal(isValidThreadId('-bad'), false);
    assert.equal(isValidThreadId('bad id'), false);

    assert.equal(isValidGitRef('origin/main'), true);
    assert.equal(isValidGitRef('feat/cli-pkg'), true);
    assert.equal(isValidGitRef('--evil'), false);
    assert.equal(isValidGitRef('a..b'), false);
  });

  it('builds t3 thread send, thread start, and project add argv arrays', () => {
    assert.deepEqual(buildT3SendArgs('thr_123'), ['thread', 'send', '--json', 'thr_123', '-']);
    assert.throws(() => buildT3SendArgs('--bad'));

    const startArgs = buildT3StartArgs('/repo/app', {
      title: 'Apply skill',
      worktree: 'origin/main',
      branch: 't3/my-branch',
      provider: 'anthropic',
      model: 'claude-sonnet',
    });
    assert.deepEqual(startArgs, [
      'thread',
      'start',
      '--json',
      '--title',
      'Apply skill',
      '--worktree',
      'origin/main',
      '--branch',
      't3/my-branch',
      '--provider',
      'anthropic',
      '--model',
      'claude-sonnet',
      '/repo/app',
      '-',
    ]);

    assert.deepEqual(buildT3RegisterArgs('/repo/app', { title: 'App' }), [
      'project',
      'add',
      '--title',
      'App',
      '/repo/app',
    ]);
  });

  it('rejects flag injection on CLI values and --branch without --worktree', () => {
    assert.throws(() => validateCliValue('provider', '-x'), /must not start with "-"/);
    assert.throws(() => validateCliValue('model', '--evil'), /must not start with "-"/);
    assert.throws(() => validateCliValue('title', 'bad\0title'), /NUL/);
    assert.throws(() => validateCliValue('title', 'bad\ntitle'), /newline/);

    assert.throws(
      () => buildT3StartArgs('/repo/app', { provider: '-x' }),
      /Invalid --provider/,
    );
    assert.throws(
      () => buildT3StartArgs('/repo/app', { model: '--evil' }),
      /Invalid --model/,
    );
    assert.throws(
      () => buildT3StartArgs('/repo/app', { title: '-bad-title' }),
      /Invalid --title/,
    );
    assert.throws(
      () => buildT3RegisterArgs('/repo/app', { title: '--bad' }),
      /Invalid --title/,
    );
    assert.throws(
      () => buildT3StartArgs('/repo/app', { branch: 'feat/foo' }),
      /--branch requires --worktree/,
    );
  });

  it('parses git worktree porcelain output and t3 thread JSON', () => {
    const porcelain = [
      'worktree /tmp/repo',
      'HEAD 1111111',
      'branch refs/heads/main',
      '',
      'worktree /tmp/.t3/worktrees/repo/t3-abc',
      'HEAD 2222222',
      'branch refs/heads/t3/feature',
      '',
    ].join('\n');

    const { mainRoot, worktrees } = parseWorktreeListPorcelain(porcelain, '/tmp/.t3/worktrees/repo/t3-abc');
    assert.equal(mainRoot, '/tmp/repo');
    assert.equal(worktrees.length, 2);
    assert.equal(worktrees[0].isMain, true);
    assert.equal(worktrees[0].branch, 'main');
    assert.equal(worktrees[1].isT3, true);
    assert.equal(worktrees[1].isCurrent, true);

    const threads = parseThreadListJson(
      JSON.stringify([
        {
          threadId: 'thr_1',
          title: 'Build CLI',
          status: 'running',
          providerInstanceId: 'codex',
          model: 'gpt-5',
          branch: 't3/feature',
          worktreePath: '/tmp/.t3/worktrees/repo/t3-abc',
          link: 't3://thread/thr_1',
        },
      ]),
    );
    assert.equal(threads.length, 1);
    assert.equal(threads[0].threadId, 'thr_1');
    assert.equal(threads[0].provider, 'codex');

    const action = parseThreadActionJson(
      JSON.stringify({ thread: { threadId: 'thr_2', title: 'New', link: 't3://thread/thr_2', status: 'queued' } }),
    );
    assert.equal(action.threadId, 'thr_2');
    assert.equal(action.link, 't3://thread/thr_2');
  });

  it('builds inline and workspace injection messages', () => {
    const entry = { id: 'skill/testing', kind: 'skill', name: 'testing', summary: 'Run tests', usage: 'agent-skill' };
    const inline = buildInjectionMessage({ entry, mode: 'inline', docBody: '# Guide\nUse node:test', prompt: 'Please apply:' });
    assert.match(inline, /Please apply:/);
    assert.match(inline, /Apply stack entry `skill\/testing`/);
    assert.match(inline, /Use node:test/);

    const ws = buildInjectionMessage({ entry, mode: 'workspace', dest: '.agents/skills/testing' });
    assert.match(ws, /Use \$testing \(stack entry `skill\/testing`\) imported at `\.agents\/skills\/testing`\./);
  });
});
