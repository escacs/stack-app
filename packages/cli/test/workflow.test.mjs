import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { repoConnect, repoInfo, repoInit } from '../src/repo.mjs';
import {
  getEntryPath,
  isStackCliShim,
  listEntries,
  listPresets,
  searchEntries,
  showEntry,
  showEntryFile,
  showPreset,
  tryDelegateToStackCli,
} from '../src/catalog.mjs';
import {
  applyPreset,
  importEntry,
  initProject,
  joinInside,
  refreshGitignore,
  removeEntry,
  restoreProject,
  statusProject,
  syncProject,
  updateProject,
  validateGitRef,
} from '../src/project.mjs';
import { parseStackToml } from '../src/toml.mjs';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('repo + catalog + project lifecycle', () => {
  it('scaffolds a stack repo and runs full list/search/show/init/import/status/update/sync/remove/preset lifecycle', () => {
    const tmpRoot = makeTmpDir('stack-cli-workflow-');
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'my-stack');
    const projectDir = path.join(tmpRoot, 'my-app');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config') };

    try {
      // 1. repo init
      const initRepo = repoInit(stackDir, { env });
      assert.equal(initRepo.action, 'init');
      assert.ok(initRepo.commit.length >= 7);
      assert.equal(initRepo.connected, true);

      // Verify desktop-compatible shim was generated and is NOT delegated to (prevents recursion)
      const shimPath = path.join(stackDir, 'tools', 'stack', 'cli.mjs');
      assert.ok(fs.existsSync(shimPath));
      assert.ok(fs.readFileSync(shimPath, 'utf8').includes('@stack-cli-shim'));
      assert.equal(isStackCliShim(shimPath), true);
      assert.deepEqual(tryDelegateToStackCli(stackDir, ['list']), { delegated: false });

      // Add a component entry and commit it
      const compDir = path.join(stackDir, 'components', 'badge');
      fs.mkdirSync(compDir, { recursive: true });
      fs.writeFileSync(
        path.join(compDir, 'manifest.json'),
        JSON.stringify({ name: 'badge', summary: 'Status badge component', tags: ['ui', 'badge'] }),
      );
      fs.writeFileSync(path.join(compDir, 'Badge.tsx'), 'export const Badge = () => "v1";\n');
      execFileSync('git', ['add', '-A'], { cwd: stackDir });
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-m', 'add badge component'], { cwd: stackDir });
      const v1Commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: stackDir, encoding: 'utf8' }).trim();

      // 2. repo info & connect
      const connected = repoConnect(stackDir, { env });
      assert.equal(connected.path, stackDir);
      const info = repoInfo({ env });
      assert.equal(info.configured, true);
      assert.equal(info.totalEntries, 2);
      assert.equal(info.counts.skill, 1);
      assert.equal(info.counts.component, 1);
      assert.equal(info.presets, 1);

      // 3. list / search / show / path
      const listed = listEntries(stackDir);
      assert.equal(listed.count, 2);
      const searched = searchEntries(stackDir, 'badge');
      assert.equal(searched.count, 1);
      assert.equal(searched.entries[0].id, 'component/badge');
      const shown = showEntry(stackDir, 'skill/starter');
      assert.equal(shown.id, 'skill/starter');
      assert.ok(shown.doc.includes('Starter Skill'));
      const entryPath = getEntryPath(stackDir, 'component/badge');
      assert.equal(entryPath.path, compDir);

      // 4. init project + AGENTS.md snippet
      fs.writeFileSync(path.join(projectDir, 'AGENTS.md'), '# Project Agents\n');
      const projInit = initProject(projectDir);
      assert.equal(projInit.command, 'init');
      assert.ok(fs.existsSync(path.join(projectDir, 'stack.toml')));

      // 5. dry-run import + real import
      const dry = importEntry(stackDir, projectDir, 'component/badge', { dryRun: true, to: 'ui/badge' });
      assert.equal(dry.dryRun, true);
      assert.equal(dry.imported[0].path, 'ui/badge');
      assert.equal(fs.existsSync(path.join(projectDir, 'ui/badge/Badge.tsx')), false);

      const imp = importEntry(stackDir, projectDir, 'component/badge', { to: 'ui/badge' });
      assert.equal(imp.imported.length, 1);
      assert.equal(fs.readFileSync(path.join(projectDir, 'ui/badge/Badge.tsx'), 'utf8'), 'export const Badge = () => "v1";\n');

      // 6. preset list / show / apply
      const pList = listPresets(stackDir);
      assert.equal(pList.count, 1);
      const pShow = showPreset(stackDir, 'starter');
      assert.equal(pShow.preset.imports[0].id, 'skill/starter');
      const pApply = applyPreset(stackDir, projectDir, 'starter');
      assert.equal(pApply.imported.length, 1);
      assert.ok(fs.existsSync(path.join(projectDir, '.agents/skills/starter/SKILL.md')));
      assert.ok(fs.existsSync(path.join(projectDir, '.gitignore')));
      assert.match(fs.readFileSync(path.join(projectDir, 'AGENTS.md'), 'utf8'), /stack:managed:start/);

      // 7. status (up-to-date)
      let st = statusProject(stackDir, projectDir);
      assert.equal(st.rows.length, 2);
      assert.equal(st.rows.find((r) => r.id === 'component/badge').state, 'up-to-date');

      // 8. upstream update -> status update-available -> update
      fs.writeFileSync(path.join(compDir, 'Badge.tsx'), 'export const Badge = () => "v2";\n');
      execFileSync('git', ['add', '-A'], { cwd: stackDir });
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-m', 'update badge to v2'], { cwd: stackDir });

      st = statusProject(stackDir, projectDir);
      assert.equal(st.rows.find((r) => r.id === 'component/badge').state, 'update-available');

      const upd = updateProject(stackDir, projectDir, 'component/badge');
      assert.equal(upd.updated.length, 1);
      assert.equal(fs.readFileSync(path.join(projectDir, 'ui/badge/Badge.tsx'), 'utf8'), 'export const Badge = () => "v2";\n');

      // 9. --ref import test (import v1 into another path via --force)
      const refDry = importEntry(stackDir, projectDir, 'component/badge', {
        ref: v1Commit,
        to: 'ui/badge-v1',
        force: true,
      });
      assert.equal(refDry.commit, v1Commit);
      assert.equal(fs.readFileSync(path.join(projectDir, 'ui/badge-v1/Badge.tsx'), 'utf8'), 'export const Badge = () => "v1";\n');

      // 10. sync restores missing files
      fs.unlinkSync(path.join(projectDir, '.agents/skills/starter/SKILL.md'));
      st = statusProject(stackDir, projectDir);
      assert.equal(st.rows.find((r) => r.id === 'skill/starter').state, 'missing');
      const synced = syncProject(stackDir, projectDir);
      assert.deepEqual(synced.restored, ['skill/starter']);
      assert.ok(fs.existsSync(path.join(projectDir, '.agents/skills/starter/SKILL.md')));

      // 11. remove protects locally edited files without --force
      const badgeFile = path.join(projectDir, 'ui/badge-v1/Badge.tsx');
      fs.writeFileSync(badgeFile, 'export const Badge = () => "locally-edited";\n');
      const remSafe = removeEntry(stackDir, projectDir, 'component/badge');
      assert.equal(remSafe.removed, 'component/badge');
      assert.equal(remSafe.kept.length, 1);
      assert.ok(fs.existsSync(badgeFile), 'locally edited file must not be deleted without --force');

      // Clean remove of unedited skill
      const remSkill = removeEntry(stackDir, projectDir, 'skill/starter');
      assert.equal(remSkill.removed, 'skill/starter');
      assert.equal(remSkill.kept.length, 0);
      assert.equal(fs.existsSync(path.join(projectDir, '.agents/skills/starter/SKILL.md')), false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('rejects path traversal, symlink escapes, and unsafe git refs in project operations', () => {
    const tmpRoot = makeTmpDir('stack-cli-sec-');
    const fakeHome = path.join(tmpRoot, 'home');
    const stackDir = path.join(tmpRoot, 'stack');
    const projectDir = path.join(tmpRoot, 'proj');
    const outsideDir = path.join(tmpRoot, 'outside');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config') };

    try {
      repoInit(stackDir, { env });
      initProject(projectDir);

      // joinInside direct checks
      assert.throws(() => joinInside(projectDir, '../escaped'), /Unsafe path/);
      assert.throws(() => joinInside(projectDir, '/etc/passwd'), /Unsafe path/);
      assert.throws(() => joinInside(projectDir, 'a\\b'), /Unsafe path/);
      assert.throws(() => joinInside(projectDir, 'a\0b'), /Unsafe path/);
      assert.throws(() => joinInside(projectDir, ''), /Unsafe path/);

      // Symlink escape check
      fs.symlinkSync(outsideDir, path.join(projectDir, 'escape-link'), 'dir');
      assert.throws(() => joinInside(projectDir, 'escape-link/pwn.txt'), /symlink.*escapes/i);

      // importEntry rejects --to ../escaped and symlink escape
      assert.throws(
        () => importEntry(stackDir, projectDir, 'skill/starter', { to: '../escaped' }),
        /Unsafe path/,
      );
      assert.throws(
        () => importEntry(stackDir, projectDir, 'skill/starter', { to: 'escape-link/sub' }),
        /symlink.*escapes/i,
      );

      // Malicious preset `to` is rejected
      fs.writeFileSync(
        path.join(stackDir, 'presets', 'evil.json'),
        JSON.stringify({ name: 'evil', imports: [{ id: 'skill/starter', to: '../escaped' }] }),
      );
      assert.throws(() => applyPreset(stackDir, projectDir, 'evil'), /Unsafe path/);

      // Unsafe --ref rejected
      assert.throws(() => validateGitRef('--all'), /Invalid git ref/);
      assert.throws(() => validateGitRef('HEAD@{0}'), /Invalid git ref/);
      assert.throws(() => validateGitRef('a..b'), /Invalid git ref/);
      assert.throws(() => validateGitRef('bad ref'), /Invalid git ref/);
      assert.throws(
        () => importEntry(stackDir, projectDir, 'skill/starter', { ref: '--all' }),
        /Invalid git ref/,
      );

      // Tampered stack.toml with traversal in imp.path / files[] is rejected by update/remove/sync
      fs.writeFileSync(
        path.join(projectDir, 'stack.toml'),
        `[[imports]]\nid = "skill/starter"\npath = "../escaped"\ncommit = ""\nsource = "stack"\nfiles = ["SKILL.md"]\n`,
      );
      assert.throws(() => statusProject(stackDir, projectDir), /Unsafe path/);
      assert.throws(() => updateProject(stackDir, projectDir), /Unsafe path/);
      assert.throws(() => syncProject(stackDir, projectDir), /Unsafe path/);
      assert.throws(() => removeEntry(stackDir, projectDir, 'skill/starter'), /Unsafe path/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('preserves edits across plural/singular ids, missing baselines, and supports restore & gitignore', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-interop-'));
    try {
      const stackDir = path.join(tmpRoot, 'my-stack');
      const projectDir = path.join(tmpRoot, 'my-project');
      fs.mkdirSync(projectDir, { recursive: true });
      repoInit(stackDir, { connect: false, env: { HOME: tmpRoot } });

      // Plural alias `skills/starter` resolves cleanly
      const imp = importEntry(stackDir, projectDir, 'skills/starter');
      assert.equal(imp.imported.length, 1);

      // Edit imported file locally
      const skillFile = path.join(projectDir, '.agents', 'skills', 'starter', 'SKILL.md');
      fs.appendFileSync(skillFile, '\n<!-- local edit -->\n');

      // Simulate a stack.toml written with plural id & no stored hashes (and entry gone upstream)
      fs.writeFileSync(
        path.join(projectDir, 'stack.toml'),
        `[[imports]]\nid = "skills/nonexistent"\npath = ".agents/skills/starter"\ncommit = ""\nsource = "stack"\nfiles = ["SKILL.md"]\n`,
      );
      const rm = removeEntry(stackDir, projectDir, 'skills/nonexistent');
      assert.equal(rm.kept.length, 1, 'must keep files when no baseline exists without --force');
      assert.ok(fs.existsSync(skillFile), 'edited file must remain on disk');

      // Re-import and verify restore + gitignore
      fs.unlinkSync(skillFile);
      importEntry(stackDir, projectDir, 'skills/starter');
      fs.writeFileSync(skillFile, 'modified');
      const restored = restoreProject(stackDir, projectDir, 'skills/starter');
      assert.equal(restored.command, 'restore');
      assert.ok(restored.restored.length >= 1);
      assert.notEqual(fs.readFileSync(skillFile, 'utf8'), 'modified');

      const gi = refreshGitignore(projectDir);
      assert.equal(gi.command, 'gitignore');

      // Malformed TOML inline table (JSON colon instead of '=') fails loudly
      assert.throws(
        () => parseStackToml('[[imports]]\nid = "skills/a"\nhashes = {"SKILL.md":"abc"}\n'),
        /Malformed TOML inline table/,
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('supports desktop-app stack_run argv shapes (list kind positional, show --file, confined absolute --to)', async () => {
    const { main } = await import('../src/cli.mjs');
    const tmpRoot = makeTmpDir('stack-cli-desktop-interop-');
    const stackDir = path.join(tmpRoot, 'stack');
    const projectDir = path.join(tmpRoot, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: tmpRoot, STACK_DIR: stackDir };

    const capture = async (argv) => {
      let stdout = '';
      let stderr = '';
      const code = await main(argv, {
        env,
        cwd: projectDir,
        stdout: { write: (s) => { stdout += s; } },
        stderr: { write: (s) => { stderr += s; } },
      });
      return { code, stdout, stderr };
    };

    try {
      repoInit(stackDir, { connect: false, env });

      // Positional kind on `list -- <kind>` filters properly
      const workerList = await capture(['list', '--json', '--project', projectDir, '--', 'worker']);
      assert.equal(workerList.code, 0);
      const parsedWorker = JSON.parse(workerList.stdout);
      assert.equal(parsedWorker.kind, 'worker');
      assert.equal(parsedWorker.count, 0);

      const skillList = await capture(['list', '--json', '--project', projectDir, '--', 'skills']);
      assert.equal(skillList.code, 0);
      const parsedSkill = JSON.parse(skillList.stdout);
      assert.equal(parsedSkill.kind, 'skill');
      assert.equal(parsedSkill.count, 1);

      // `show --file SKILL.md --json -- skill/starter` returns ShowFileJson shape
      const fileRes = await capture([
        'show', '--file', 'SKILL.md', '--json', '--project', projectDir, '--', 'skill/starter',
      ]);
      assert.equal(fileRes.code, 0);
      const fileJson = JSON.parse(fileRes.stdout);
      assert.equal(fileJson.command, 'show');
      assert.equal(fileJson.id, 'skill/starter');
      assert.equal(fileJson.file, 'SKILL.md');
      assert.equal(fileJson.binary, false);
      assert.equal(fileJson.markdown, true);
      assert.equal(fileJson.base64, null);
      assert.ok(fileJson.text.includes('Starter Skill'));

      // Traversal in showEntryFile is rejected
      assert.throws(() => showEntryFile(stackDir, 'skill/starter', '../catalog.json'), /Unsafe path/);

      // Confined absolute `--to` inside projectDir works (as passed by stack_run),
      // including when projectDir itself goes through a symlink (e.g. macOS /var -> /private/var).
      const insideTo = path.join(projectDir, 'custom', 'starter');
      const impOk = await capture([
        'import', '--to', insideTo, '--dry-run', '--json', '--project', projectDir, '--', 'skill/starter',
      ]);
      assert.equal(impOk.code, 0, impOk.stdout);
      const impJson = JSON.parse(impOk.stdout);
      assert.equal(impJson.imported[0].path, 'custom/starter');

      const linkedProj = path.join(tmpRoot, 'proj-link');
      fs.symlinkSync(projectDir, linkedProj, 'dir');
      const impSym = await capture([
        'import', '--to', path.join(linkedProj, 'custom', 'starter'), '--dry-run', '--json', '--project', linkedProj, '--', 'skill/starter',
      ]);
      assert.equal(impSym.code, 0, impSym.stdout);
      assert.equal(JSON.parse(impSym.stdout).imported[0].path, 'custom/starter');

      // Absolute `--to` pointing at the project root gives a clear error
      const impRoot = await capture([
        'import', '--to', projectDir, '--dry-run', '--json', '--project', projectDir, '--', 'skill/starter',
      ]);
      assert.notEqual(impRoot.code, 0);
      assert.match(impRoot.stdout, /project root/i);

      // Absolute `--to` outside projectDir is still rejected
      const outsideTo = path.join(tmpRoot, 'escaped');
      const impBad = await capture([
        'import', '--to', outsideTo, '--dry-run', '--json', '--project', projectDir, '--', 'skill/starter',
      ]);
      assert.notEqual(impBad.code, 0);
      assert.match(impBad.stdout, /Unsafe path/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
