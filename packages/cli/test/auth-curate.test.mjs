import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { repoCurate, repoInit, repoPublish, repoRemoveEntry, repoUpdateEntry, validateBranchName } from '../src/repo.mjs';
import { authStatus, requireCanContribute, resolveAuth, resolveGitHubAccess } from '../src/auth.mjs';
import { marketplaceAdd } from '../src/marketplace.mjs';
import { runGit } from '../src/config.mjs';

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

describe('validateBranchName', () => {
  it('accepts safe names and rejects git-unsafe ones', () => {
    assert.equal(validateBranchName(' stack/alice/fix-1 '), 'stack/alice/fix-1');
    for (const bad of ['', '-x', 'a..b', 'a b', 'a/', 'x.lock', '/a', 'a//b', 'a@{1}', 'HEAD', 'a~1', 'a:b']) {
      assert.throws(() => validateBranchName(bad), (err) => err.exitCode === 2, bad);
    }
  });
});

describe('GitHub-native auth & repo curation', () => {
  it('resolves all GitHub permission, branch protection, and ruleset combinations', () => {
    // 1. Admin on unprotected default branch -> direct-push
    const adminUnprotected = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: true,
      repoMeta: {
        default_branch: 'main',
        allow_forking: true,
        archived: false,
        permissions: { admin: true, maintain: true, push: true, triage: true, pull: true },
      },
      branchProtection: null,
      branchRules: null,
      stackWritable: true,
    });
    assert.equal(adminUnprotected.role, 'admin');
    assert.equal(adminUnprotected.source, 'github');
    assert.equal(adminUnprotected.defaultBranch, 'main');
    assert.equal(adminUnprotected.defaultBranchProtected, false);
    assert.equal(adminUnprotected.requiresPullRequest, false);
    assert.equal(adminUnprotected.canPushDirect, true);
    assert.equal(adminUnprotected.canOpenPr, true);
    assert.equal(adminUnprotected.canMerge, true);
    assert.equal(adminUnprotected.canManageSettings, true);
    assert.equal(adminUnprotected.recommendedWorkflow, 'direct-push');
    assert.equal(adminUnprotected.publishMode, 'push');

    // 2. Admin on protected branch requiring 1 PR approval (enforce_admins = false)
    const adminProtected = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: true,
      repoMeta: {
        default_branch: 'main',
        allow_forking: true,
        archived: false,
        permissions: { admin: true, maintain: true, push: true, pull: true },
      },
      branchProtection: {
        required_pull_request_reviews: { required_approving_review_count: 1 },
        enforce_admins: { enabled: false },
      },
      stackWritable: true,
    });
    assert.equal(adminProtected.defaultBranchProtected, true);
    assert.equal(adminProtected.requiresPullRequest, true);
    assert.equal(adminProtected.requiredApprovals, 1);
    assert.equal(adminProtected.enforceAdmins, false);
    assert.equal(adminProtected.canPushDirect, true);
    assert.equal(adminProtected.recommendedWorkflow, 'pull-request');
    assert.equal(adminProtected.publishMode, 'pr');

    // 3. Contributor with protected branch requiring PR (via Repository Rulesets)
    const contributorRuleset = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: true,
      repoMeta: {
        default_branch: 'main',
        allow_forking: true,
        archived: false,
        permissions: { admin: false, maintain: false, push: true, pull: true },
      },
      branchProtection: null,
      branchRules: [
        { type: 'non_fast_forward' },
        { type: 'pull_request', parameters: { required_approving_review_count: 2 } },
      ],
      stackWritable: true,
    });
    assert.equal(contributorRuleset.role, 'contributor');
    assert.equal(contributorRuleset.defaultBranchProtected, true);
    assert.equal(contributorRuleset.requiresPullRequest, true);
    assert.equal(contributorRuleset.requiredApprovals, 2);
    assert.equal(contributorRuleset.canPushDirect, false);
    assert.equal(contributorRuleset.canOpenPr, true);
    assert.equal(contributorRuleset.canMerge, false);
    assert.equal(contributorRuleset.canManageSettings, false);
    assert.equal(contributorRuleset.recommendedWorkflow, 'pull-request');
    assert.equal(contributorRuleset.publishMode, 'pr');

    // 4. Reader with allow_forking -> fork-pr
    const readerFork = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: true,
      repoMeta: {
        default_branch: 'main',
        allow_forking: true,
        archived: false,
        permissions: { admin: false, maintain: false, push: false, pull: true },
      },
      stackWritable: true,
    });
    assert.equal(readerFork.role, 'reader');
    assert.equal(readerFork.canPushDirect, false);
    assert.equal(readerFork.canOpenPr, true);
    assert.equal(readerFork.canMerge, false);
    assert.equal(readerFork.canManageSettings, false);
    assert.equal(readerFork.recommendedWorkflow, 'fork-pr');
    assert.equal(readerFork.publishMode, 'pr');

    // 5. Reader on non-forkable repo -> read-only
    const readerNonForkable = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: true,
      repoMeta: {
        default_branch: 'main',
        allow_forking: false,
        archived: false,
        permissions: { admin: false, maintain: false, push: false, pull: true },
      },
      stackWritable: true,
    });
    assert.equal(readerNonForkable.role, 'reader');
    assert.equal(readerNonForkable.canPushDirect, false);
    assert.equal(readerNonForkable.canOpenPr, false);
    assert.equal(readerNonForkable.recommendedWorkflow, 'read-only');

    // 6. Archived repo -> read-only even for admin
    const archivedRepo = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: true,
      repoMeta: {
        default_branch: 'main',
        allow_forking: true,
        archived: true,
        permissions: { admin: true, maintain: true, push: true, pull: true },
      },
      stackWritable: true,
    });
    assert.equal(archivedRepo.archived, true);
    assert.equal(archivedRepo.canPushDirect, false);
    assert.equal(archivedRepo.canOpenPr, false);
    assert.equal(archivedRepo.canMerge, false);
    assert.equal(archivedRepo.recommendedWorkflow, 'read-only');
  });

  it('probes GitHub API with ruleset fallback and enforces exit code 77 on read-only repos', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-gh-probe-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    fs.mkdirSync(fakeHome, { recursive: true });

    const env = {
      ...process.env,
      HOME: fakeHome,
      XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
    };
    delete env.STACK_OFFLINE;
    delete env.STACK_FORCE_USER;
    delete env.STACK_FORCE_ROLE;
    delete env.STACK_FORCE_WORKFLOW;

    try {
      repoInit(stackDir, { env: { ...env, STACK_OFFLINE: '1' } });
      runGit(['remote', 'add', 'origin', 'git@github.com:escacs/stack.git'], stackDir);

      // Mock gh CLI: non-admin contributor gets 403 on /protection, falls back to /rules/branches/main
      const runGhContributor = (args) => {
        const endpoint = args[1];
        if (endpoint === 'user') {
          return { ok: true, stdout: JSON.stringify({ login: 'alex', name: 'Alex', avatar_url: 'https://example.test/a.png' }), stderr: '' };
        }
        if (endpoint === 'repos/escacs/stack') {
          return {
            ok: true,
            stdout: JSON.stringify({
              default_branch: 'main',
              allow_forking: true,
              archived: false,
              permissions: { admin: false, maintain: false, push: true, pull: true },
            }),
            stderr: '',
          };
        }
        if (endpoint === 'repos/escacs/stack/branches/main/protection') {
          return { ok: false, stdout: '', stderr: 'HTTP 403 Forbidden' };
        }
        if (endpoint === 'repos/escacs/stack/rules/branches/main') {
          return {
            ok: true,
            stdout: JSON.stringify([{ type: 'pull_request', parameters: { required_approving_review_count: 1 } }]),
            stderr: '',
          };
        }
        return { ok: false, stdout: '', stderr: 'not found' };
      };

      const contribAuth = resolveAuth(stackDir, { env, runGh: runGhContributor });
      assert.equal(contribAuth.signedIn, true);
      assert.equal(contribAuth.login, 'alex');
      assert.equal(contribAuth.repoSlug, 'escacs/stack');
      assert.equal(contribAuth.role, 'contributor');
      assert.equal(contribAuth.defaultBranchProtected, true);
      assert.equal(contribAuth.requiresPullRequest, true);
      assert.equal(contribAuth.requiredApprovals, 1);
      assert.equal(contribAuth.canPushDirect, false);
      assert.equal(contribAuth.canOpenPr, true);
      assert.equal(contribAuth.recommendedWorkflow, 'pull-request');
      assert.equal(contribAuth.publishMode, 'pr');

      // Mock gh CLI: reader on archived/non-forkable repo -> read-only exit 77
      const runGhReadOnly = (args) => {
        const endpoint = args[1];
        if (endpoint === 'user') {
          return { ok: true, stdout: JSON.stringify({ login: 'guest', name: 'Guest', avatar_url: null }), stderr: '' };
        }
        if (endpoint === 'repos/escacs/stack') {
          return {
            ok: true,
            stdout: JSON.stringify({
              default_branch: 'main',
              allow_forking: false,
              archived: true,
              permissions: { admin: false, maintain: false, push: false, pull: true },
            }),
            stderr: '',
          };
        }
        return { ok: false, stdout: '', stderr: '404' };
      };

      assert.throws(
        () => requireCanContribute(stackDir, { env, runGh: runGhReadOnly }),
        (err) => err.exitCode === 77 && /Forbidden/.test(err.message) && /archived/.test(err.message),
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('enforces exit code 77 for read-only CLI commands and follows recommendedWorkflow in repo publish', () => {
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

      // Default offline writable local checkout -> local-owner (direct-push)
      const localAuth = authStatus({ stackPath: stackDir, env: baseEnv });
      assert.equal(localAuth.role, 'local-owner');
      assert.equal(localAuth.canPushDirect, true);
      assert.equal(localAuth.recommendedWorkflow, 'direct-push');
      assert.equal(localAuth.publishMode, 'push');
      assert.equal(localAuth.user.login, 'alice');

      // CLI `auth status --json`
      const statusJson = JSON.parse(runCli(['auth', 'status', '--stack', stackDir, '--json'], { env: baseEnv }));
      assert.equal(statusJson.role, 'local-owner');
      assert.equal(statusJson.recommendedWorkflow, 'direct-push');
      assert.equal(statusJson.canPushDirect, true);

      // STACK_FORCE_ROLE=reader -> read-only; mutating commands exit with 77
      const readerEnv = { ...baseEnv, STACK_FORCE_ROLE: 'reader' };
      const readerAuth = resolveAuth(stackDir, { env: readerEnv });
      assert.equal(readerAuth.role, 'reader');
      assert.equal(readerAuth.recommendedWorkflow, 'read-only');
      assert.equal(readerAuth.canPushDirect, false);
      assert.equal(readerAuth.canOpenPr, false);

      assert.throws(
        () => runCli(['repo', 'update-entry', 'skill/starter', '--summary', 'hacked', '--stack', stackDir, '--json'], { env: readerEnv }),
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
        () => runCli(['repo', 'remove-entry', 'skill/starter', '--stack', stackDir], { env: readerEnv }),
        (err) => {
          assert.equal(err.status, 77);
          assert.match(err.stderr.toString(), /Forbidden/);
          return true;
        },
      );

      assert.throws(
        () => runCli(['repo', 'publish', '--stack', stackDir, '--json'], { env: readerEnv }),
        (err) => {
          assert.equal(err.status, 77);
          const parsed = JSON.parse(err.stdout.toString());
          assert.equal(parsed.code, 77);
          assert.match(parsed.error, /Forbidden/);
          return true;
        },
      );

      // STACK_FORCE_ROLE=contributor (pull-request workflow) -> repo publish automatically opens PR branch
      const contribEnv = { ...baseEnv, STACK_FORCE_ROLE: 'contributor' };
      repoUpdateEntry(stackDir, 'skill/starter', { env: contribEnv, summary: 'PR-based update' });
      const pubContrib = repoPublish(stackDir, { env: contribEnv, message: 'feat: pr update' });
      assert.equal(pubContrib.mode, 'pr');
      assert.equal(pubContrib.workflow, 'pull-request');
      assert.match(pubContrib.branch, /^stack\/alice\//);
      assert.match(pubContrib.prCommand, /^gh pr create/);

      // --branch / --body: explicit branch name and PR description from the composer
      execFileSync('git', ['checkout', '-q', '-'], { cwd: stackDir });
      repoUpdateEntry(stackDir, 'skill/starter', { env: contribEnv, summary: 'Composer update' });
      const pubNamed = repoPublish(stackDir, {
        env: contribEnv,
        message: 'feat: composer',
        body: 'Explains the change.',
        branch: 'stack/alice/composer-change',
        draft: true,
      });
      assert.equal(pubNamed.branch, 'stack/alice/composer-change');
      assert.match(pubNamed.prCommand, /--body "Explains the change\."/);
      assert.match(pubNamed.prCommand, /--draft$/);
      assert.equal(
        execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: stackDir, encoding: 'utf8' }).trim(),
        'stack/alice/composer-change',
      );
      execFileSync('git', ['checkout', '-q', '-'], { cwd: stackDir });

      // STACK_FORCE_ROLE=reader + STACK_FORCE_WORKFLOW=fork-pr -> fork-pr workflow
      const forkEnv = { ...baseEnv, STACK_FORCE_ROLE: 'reader', STACK_FORCE_WORKFLOW: 'fork-pr' };
      repoUpdateEntry(stackDir, 'skill/starter', { env: forkEnv, summary: 'Fork PR update' });
      const pubFork = repoPublish(stackDir, { env: forkEnv, message: 'feat: fork update' });
      assert.equal(pubFork.mode, 'pr');
      assert.equal(pubFork.workflow, 'fork-pr');
      assert.match(pubFork.prCommand, /gh repo fork/);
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
        if (u === 'https://raw.githubusercontent.com/vercel-labs/skills/main/skills/find-skills/SKILL.md') {
          return {
            ok: true,
            status: 200,
            text: async () => `---\nname: find-skills\ndescription: Discover and install skills from skills.sh\n---\n\n# Find Skills\n`,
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

      // Real curate directly from a skills.sh URL (summary pulled from SKILL.md frontmatter)
      const curatedSkillsSh = await repoCurate(stackDir, 'https://skills.sh/vercel-labs/skills/find-skills', {
        env,
        fetchImpl: mockFetch,
      });
      assert.equal(curatedSkillsSh.id, 'skill/find-skills');
      assert.equal(curatedSkillsSh.summary, 'Discover and install skills from skills.sh');
      assert.equal(curatedSkillsSh.upstream.marketplace, 'skills.sh');
      assert.equal(curatedSkillsSh.upstream.source, 'skills.sh:vercel-labs/skills/find-skills');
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

      // 3. repo publish (direct-push mode -> local commit since no remote)
      const pubPush = repoPublish(stackDir, { env, message: 'feat: curate data-table and code-review' });
      assert.equal(pubPush.nothingToPublish, false);
      assert.equal(pubPush.mode, 'push');
      assert.equal(pubPush.workflow, 'direct-push');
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
      assert.equal(pubPr.workflow, 'pull-request');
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

  it('treats unverified GitHub remotes as read-only (parity with auth.rs)', () => {
    const offlineUnauth = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: false,
      repoMeta: null,
      stackWritable: true,
    });
    assert.equal(offlineUnauth.role, 'reader');
    assert.equal(offlineUnauth.source, 'offline');
    assert.equal(offlineUnauth.recommendedWorkflow, 'read-only');
    assert.equal(offlineUnauth.canPushDirect, false);
    assert.equal(offlineUnauth.canOpenPr, false);

    const hiddenMeta = resolveGitHubAccess({
      hasGithubRemote: true,
      signedIn: true,
      repoMeta: null,
      stackWritable: true,
    });
    assert.equal(hiddenMeta.role, 'reader');
    assert.equal(hiddenMeta.source, 'offline');
    assert.equal(hiddenMeta.recommendedWorkflow, 'read-only');
    assert.equal(hiddenMeta.canPushDirect, false);
  });
});
