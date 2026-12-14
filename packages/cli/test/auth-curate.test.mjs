import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { repoCurate, repoInit, repoPublish, repoRemoveEntry, repoUpdateEntry } from '../src/repo.mjs';
import { authAdminsAdd, authAdminsList, authAdminsRemove, authStatus, resolveAuth } from '../src/auth.mjs';
import { marketplaceAdd } from '../src/marketplace.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(__dirname, '..', 'bin', 'stack.mjs');

function runCli(args, opts = {}) {
  return execFileSync(process.execPath, [BIN, ...args], {
    cwd: opts.cwd || process.cwd(),
    env: opts.env || process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('auth & repo curation', () => {
  it('resolves local-owner vs member roles, enforces exit code 77 for member, and manages stack-admins.json', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-auth-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });

    const baseEnv = {
      ...process.env,
      HOME: fakeHome,
      XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
      STACK_OFFLINE: '1',
      STACK_FORCE_USER: 'alice',
    };

    try {
      repoInit(stackDir, { env: baseEnv });

      // Default offline writable local checkout -> local-owner (canMutate: true)
      const localAuth = authStatus({ stackPath: stackDir, env: baseEnv });
      assert.equal(localAuth.role, 'local-owner');
      assert.equal(localAuth.canMutate, true);
      assert.equal(localAuth.user.login, 'alice');

      // CLI `auth status --json`
      const statusJson = JSON.parse(runCli(['auth', 'status', '--stack', stackDir, '--json'], { env: baseEnv }));
      assert.equal(statusJson.role, 'local-owner');
      assert.equal(statusJson.canMutate, true);

      // STACK_FORCE_ROLE=member -> read-only; mutating commands exit with 77
      const memberEnv = { ...baseEnv, STACK_FORCE_ROLE: 'member' };
      const memberAuth = resolveAuth(stackDir, { env: memberEnv });
      assert.equal(memberAuth.role, 'member');
      assert.equal(memberAuth.canMutate, false);

      assert.throws(
        () => runCli(['repo', 'update-entry', 'skill/starter', '--summary', 'hacked', '--stack', stackDir, '--json'], { env: memberEnv }),
        (err) => {
          assert.equal(err.status, 77);
          const parsed = JSON.parse(err.stdout.toString());
          assert.equal(parsed.ok, false);
          assert.equal(parsed.code, 77);
          assert.match(parsed.error, /Forbidden/);
          return true;
        },
      );

      assert.throws(
        () => runCli(['auth', 'admins', 'add', 'bob', '--stack', stackDir, '--json'], { env: memberEnv }),
        (err) => {
          assert.equal(err.status, 77);
          const parsed = JSON.parse(err.stdout.toString());
          assert.equal(parsed.code, 77);
          assert.match(parsed.error, /Forbidden/);
          return true;
        },
      );

      assert.throws(
        () => runCli(['repo', 'remove-entry', 'skill/starter', '--stack', stackDir], { env: memberEnv }),
        (err) => {
          assert.equal(err.status, 77);
          assert.match(err.stderr.toString(), /Forbidden/);
          return true;
        },
      );

      // Admin/local-owner can add, list, and remove admins
      const added1 = authAdminsAdd(stackDir, 'bob', { env: baseEnv });
      assert.equal(added1.added, true);
      assert.deepEqual(added1.admins, ['bob']);

      const added2 = authAdminsAdd(stackDir, '@acme/platform', { env: baseEnv });
      assert.equal(added2.added, true);
      assert.deepEqual(added2.admins, ['bob', '@acme/platform']);

      const listed = authAdminsList(stackDir, { env: baseEnv });
      assert.deepEqual(listed.admins, ['bob', '@acme/platform']);
      assert.equal(listed.exists, true);

      const removed = authAdminsRemove(stackDir, 'bob', { env: baseEnv });
      assert.equal(removed.removed, true);
      assert.deepEqual(removed.admins, ['@acme/platform']);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('supports repo update-entry, repo remove-entry, repo curate (mocked marketplace), and repo publish', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-curate-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });

    const env = {
      ...process.env,
      HOME: fakeHome,
      XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
      STACK_OFFLINE: '1',
      STACK_FORCE_USER: 'curator',
    };

    try {
      repoInit(stackDir, { env });

      // 1. repo update-entry
      const updated = repoUpdateEntry(stackDir, 'skill/starter', {
        env,
        summary: 'Updated starter workflow skill',
        tags: 'starter,skill,fixture,automation,ci',
        status: 'experimental',
      });
      assert.equal(updated.id, 'skill/starter');
      assert.equal(updated.summary, 'Updated starter workflow skill');
      assert.equal(updated.status, 'experimental');
      assert.deepEqual(updated.tags, ['automation', 'ci']); // filtered by cleanTags

      const catalogAfterUpdate = JSON.parse(fs.readFileSync(path.join(stackDir, 'catalog.json'), 'utf8'));
      const starterRec = catalogAfterUpdate.entries.find((e) => e.id === 'skill/starter');
      assert.equal(starterRec.summary, 'Updated starter workflow skill');
      assert.equal(starterRec.status, 'experimental');
      assert.deepEqual(starterRec.tags, ['automation', 'ci']);

      // 2. repo curate from mocked shadcn + Claude marketplaces
      marketplaceAdd('ui-reg', 'https://example.test/r/registry.json', { env, type: 'shadcn' });
      marketplaceAdd('claude-hub', 'acme/skills', { env, type: 'claude-skills' });

      const mockFetch = async (url) => {
        const u = String(url);
        if (u === 'https://example.test/r/data-table.json') {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                name: 'data-table',
                description: 'Sortable data table component',
                dependencies: ['@tanstack/react-table'],
                files: [
                  { path: 'ui/DataTable.tsx', content: 'export function DataTable() { return null; }\n' },
                ],
              }),
          };
        }
        if (u === 'https://raw.githubusercontent.com/acme/skills/main/.claude-plugin/marketplace.json') {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                plugins: [
                  { name: 'review', description: 'Code review helper', source: '.', skills: ['skills/code-review'] },
                ],
              }),
          };
        }
        if (u === 'https://raw.githubusercontent.com/acme/skills/main/skills/code-review/SKILL.md') {
          return {
            ok: true,
            status: 200,
            text: async () => `---\nname: code-review\ndescription: Thorough PR review workflow\ntags: [code-review, skill, quality, pr]\n---\n\n# Code Review\n`,
          };
        }
        return { ok: false, status: 404, text: async () => 'Not found' };
      };

      // Dry-run curate should not write files
      const dryCurate = await repoCurate(stackDir, 'ui-reg:data-table', {
        env,
        fetchImpl: mockFetch,
        dryRun: true,
      });
      assert.equal(dryCurate.dryRun, true);
      assert.equal(dryCurate.id, 'component/data-table');
      assert.equal(fs.existsSync(path.join(stackDir, 'components', 'data-table')), false);

      // Real curate (shadcn component)
      const curatedComp = await repoCurate(stackDir, 'ui-reg:data-table', {
        env,
        fetchImpl: mockFetch,
        tags: 'table,react,component,wip',
      });
      assert.equal(curatedComp.id, 'component/data-table');
      assert.deepEqual(curatedComp.tags, ['table', 'react']);
      assert.equal(curatedComp.upstream.marketplace, 'ui-reg');
      assert.equal(curatedComp.upstream.curatedBy, 'curator');
      assert.ok(fs.existsSync(path.join(stackDir, 'components', 'data-table', 'DataTable.tsx')));
      const compManifest = JSON.parse(
        fs.readFileSync(path.join(stackDir, 'components', 'data-table', 'stack.json'), 'utf8'),
      );
      assert.equal(compManifest.upstream.source, 'marketplace:ui-reg:data-table');
      assert.equal(compManifest.upstream.curatedBy, 'curator');
      assert.ok(compManifest.upstream.curatedAt);

      // Real curate (Claude skill)
      const curatedSkill = await repoCurate(stackDir, 'claude-hub:code-review', {
        env,
        fetchImpl: mockFetch,
      });
      assert.equal(curatedSkill.id, 'skill/code-review');
      assert.deepEqual(curatedSkill.tags, ['quality', 'pr']);
      assert.ok(fs.existsSync(path.join(stackDir, 'skills', 'code-review', 'SKILL.md')));

      // 3. repo publish (push mode -> local commit since no remote)
      const pubPush = repoPublish(stackDir, { env, message: 'feat: curate data-table and code-review' });
      assert.equal(pubPush.nothingToPublish, false);
      assert.equal(pubPush.mode, 'push');
      assert.ok(pubPush.commit.length >= 7);

      // 4. repo remove-entry + repo publish --pr
      const removed = repoRemoveEntry(stackDir, 'component/data-table', { env });
      assert.equal(removed.removed, true);
      assert.equal(fs.existsSync(path.join(stackDir, 'components', 'data-table')), false);

      const catalogAfterRemove = JSON.parse(fs.readFileSync(path.join(stackDir, 'catalog.json'), 'utf8'));
      assert.equal(
        catalogAfterRemove.entries.some((e) => e.id === 'component/data-table'),
        false,
      );

      const pubPr = repoPublish(stackDir, {
        env,
        pr: true,
        message: 'chore: remove data-table',
      });
      assert.equal(pubPr.mode, 'pr');
      assert.match(pubPr.branch, /^stack\/curator\//);
      assert.ok(pubPr.commit.length >= 7);
      assert.match(pubPr.prCommand, /^gh pr create/);

      // Removing a missing entry throws exitCode 4
      assert.throws(
        () => repoRemoveEntry(stackDir, 'component/does-not-exist', { env }),
        (err) => err.exitCode === 4,
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
