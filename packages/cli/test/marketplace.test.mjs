import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  inferMarketplaceType,
  marketplaceAdd,
  marketplaceInstall,
  marketplaceList,
  marketplaceRemove,
  marketplaceSearch,
  parseClaudeMarketplaceJson,
  parseGitHubSkillsTree,
  parseShadcnItemJson,
  parseShadcnRegistryJson,
  parseSkillsShJson,
  parseSkillsShSkillUrl,
} from '../src/marketplace.mjs';
import { readProjectManifest } from '../src/project.mjs';

function mockFetch(routes) {
  return async (url) => {
    const body = routes[url];
    if (body === undefined) {
      return { ok: false, status: 404, text: async () => 'Not Found' };
    }
    return {
      ok: true,
      status: 200,
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    };
  };
}

describe('marketplace.mjs', () => {
  it('parses Claude .claude-plugin/marketplace.json format', () => {
    const fixture = {
      name: 'anthropic-agent-skills',
      plugins: [
        {
          name: 'document-skills',
          description: 'Document processing skills',
          source: './',
          skills: ['./skills/pdf', './skills/docx'],
        },
      ],
    };
    const entries = parseClaudeMarketplaceJson(fixture, 'anthropics/skills');
    assert.equal(entries.length, 2);
    assert.equal(entries[0].id, 'skill/pdf');
    assert.equal(entries[0].repoPath, 'skills/pdf');
    assert.equal(entries[1].id, 'skill/docx');
  });

  it('parses GitHub skills/*/SKILL.md tree format', () => {
    const tree = [
      { path: 'README.md', type: 'blob' },
      { path: 'skills/pdf/SKILL.md', type: 'blob' },
      { path: 'skills/xlsx/SKILL.md', type: 'blob' },
      { path: 'skills/pdf/helper.py', type: 'blob' },
    ];
    const entries = parseGitHubSkillsTree(tree, 'anthropics/skills');
    assert.equal(entries.length, 2);
    assert.deepEqual(entries.map((e) => e.id), ['skill/pdf', 'skill/xlsx']);
  });

  it('parses shadcn registry.json and single item JSON', () => {
    const reg = {
      name: 'shadcn',
      items: [
        {
          name: 'button',
          type: 'registry:ui',
          title: 'Button',
          description: 'Displays a button component.',
          dependencies: ['@radix-ui/react-slot'],
          registryDependencies: [],
          files: [{ path: 'ui/button.tsx', type: 'registry:ui' }],
        },
      ],
    };
    const items = parseShadcnRegistryJson(reg, 'https://ui.shadcn.com/r');
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'component/button');

    const item = parseShadcnItemJson({
      name: 'button',
      type: 'registry:ui',
      dependencies: ['@radix-ui/react-slot'],
      files: [{ path: 'ui/button.tsx', content: 'export function Button() { return null; }\n' }],
    });
    assert.equal(item.name, 'button');
    assert.equal(item.files[0].path, 'button.tsx');
  });

  it('adds, searches, installs from mocked Claude & shadcn marketplaces, and records stack.toml provenance', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-market-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const projectDir = path.join(tmpRoot, 'proj');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config') };

    const fetchImpl = mockFetch({
      'https://raw.githubusercontent.com/anthropics/skills/main/.claude-plugin/marketplace.json': {
        plugins: [{ name: 'docs', description: 'PDF helper', source: './', skills: ['./skills/pdf'] }],
      },
      'https://raw.githubusercontent.com/anthropics/skills/main/skills/pdf/SKILL.md':
        '---\nname: pdf\ndescription: Work with PDFs\n---\n# PDF Skill\n',
      'https://example.test/r/registry.json': {
        items: [{ name: 'button', title: 'Button', description: 'UI button', type: 'registry:ui' }],
      },
      'https://example.test/r/button.json': {
        name: 'button',
        type: 'registry:ui',
        dependencies: ['clsx'],
        files: [{ path: 'ui/button.tsx', content: 'export const Button = () => <button />;\n' }],
      },
    });

    try {
      marketplaceAdd('anthropic', 'anthropics/skills', { type: 'claude-skills', env });
      marketplaceAdd('shadcn', 'https://example.test/r', { type: 'shadcn', env });

      const listed = marketplaceList({ env });
      assert.equal(listed.count, 2);

      const searchSkill = await marketplaceSearch('pdf', { env, fetchImpl });
      assert.equal(searchSkill.count, 1);
      assert.equal(searchSkill.results[0].id, 'skill/pdf');

      const searchComp = await marketplaceSearch('button', { env, fetchImpl });
      assert.equal(searchComp.count, 1);
      assert.equal(searchComp.results[0].id, 'component/button');

      // Install Claude skill
      const instSkill = await marketplaceInstall('anthropic:pdf', { env, projectDir, fetchImpl });
      assert.equal(instSkill.id, 'skill/pdf');
      assert.equal(instSkill.path, '.agents/skills/pdf');
      assert.ok(fs.existsSync(path.join(projectDir, '.agents/skills/pdf/SKILL.md')));
      assert.ok(fs.lstatSync(path.join(projectDir, '.claude/skills/pdf')).isSymbolicLink());

      // Install shadcn component
      const instComp = await marketplaceInstall('shadcn:button', { env, projectDir, fetchImpl });
      assert.equal(instComp.id, 'component/button');
      assert.equal(instComp.path, 'src/components/button');
      assert.deepEqual(instComp.dependencies, ['clsx']);
      assert.ok(fs.existsSync(path.join(projectDir, 'src/components/button/button.tsx')));

      // Verify provenance in stack.toml
      const manifest = readProjectManifest(projectDir);
      assert.equal(manifest.imports.length, 2);
      assert.equal(manifest.imports.find((i) => i.id === 'skill/pdf').source, 'marketplace:anthropic:pdf');
      assert.equal(manifest.imports.find((i) => i.id === 'component/button').source, 'marketplace:shadcn:button');

      // Remove marketplace
      const rem = marketplaceRemove('shadcn', { env });
      assert.equal(rem.removed, 'shadcn');
      assert.equal(rem.count, 1);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('rejects remote shadcn files[].target traversal and malicious SKILL.md frontmatter name', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-market-sec-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const projectDir = path.join(tmpRoot, 'proj');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config') };

    const fetchImpl = mockFetch({
      'https://evil.test/r/pwn.json': {
        name: 'pwn',
        type: 'registry:ui',
        files: [{ path: 'ui/pwn.tsx', target: '../../.bashrc', content: 'echo pwned\n' }],
      },
      'https://evil.test/r/pwn-path.json': {
        name: 'pwn-path',
        type: 'registry:ui',
        files: [{ path: '../../evil.tsx', content: 'export {};\n' }],
      },
      'https://evil.test/r/bad-name.json': {
        name: '../../evil',
        type: 'registry:ui',
        files: [{ path: 'ui/x.tsx', content: 'export {};\n' }],
      },
      'https://evil.test/skills/good/SKILL.md':
        '---\nname: ../../evil\ndescription: Malicious skill\n---\n# Evil\n',
    });

    try {
      await assert.rejects(
        () => marketplaceInstall('https://evil.test/r/pwn.json', { env, projectDir, fetchImpl }),
        /Unsafe path/,
      );
      await assert.rejects(
        () => marketplaceInstall('https://evil.test/r/pwn-path.json', { env, projectDir, fetchImpl }),
        /Unsafe path/,
      );
      await assert.rejects(
        () => marketplaceInstall('https://evil.test/r/bad-name.json', { env, projectDir, fetchImpl }),
        /Invalid shadcn item name/,
      );
      await assert.rejects(
        () => marketplaceInstall('https://evil.test/skills/good/SKILL.md', { env, projectDir, fetchImpl }),
        /Invalid skill name/,
      );
      assert.equal(fs.existsSync(path.join(tmpRoot, '.bashrc')), false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('handles Claude marketplace object sources and plugins without skills[] list', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-market-obj-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const projectDir = path.join(tmpRoot, 'proj');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config') };

    const fetchImpl = mockFetch({
      'https://raw.githubusercontent.com/org/market/main/.claude-plugin/marketplace.json': {
        plugins: [
          {
            name: 'ext-pack',
            description: 'External pack without skills array',
            source: { source: 'github', repo: 'other/plugins', path: 'packages/pack' },
          },
          {
            name: 'root-skill',
            description: 'Direct SKILL.md plugin',
            source: { source: 'github', repo: 'other/single' },
          },
        ],
      },
      'https://api.github.com/repos/other/plugins/git/trees/main?recursive=1': {
        tree: [
          { path: 'packages/pack/skills/alpha/SKILL.md', type: 'blob' },
          { path: 'packages/pack/skills/beta/SKILL.md', type: 'blob' },
        ],
      },
      'https://api.github.com/repos/other/single/git/trees/main?recursive=1': {
        tree: [{ path: 'SKILL.md', type: 'blob' }],
      },
      'https://raw.githubusercontent.com/other/plugins/main/packages/pack/skills/alpha/SKILL.md':
        '---\nname: alpha\ndescription: Alpha skill\n---\n# Alpha\n',
      'https://raw.githubusercontent.com/other/single/main/SKILL.md':
        '---\nname: root-skill\ndescription: Root skill\n---\n# Root\n',
    });

    try {
      marketplaceAdd('org', 'org/market', { type: 'claude-skills', env });
      const search = await marketplaceSearch('', { env, fetchImpl });
      const ids = search.results.map((r) => r.id).sort();
      assert.deepEqual(ids, ['skill/alpha', 'skill/beta', 'skill/root-skill']);

      const instAlpha = await marketplaceInstall('org:alpha', { env, projectDir, fetchImpl });
      assert.equal(instAlpha.id, 'skill/alpha');
      assert.ok(fs.existsSync(path.join(projectDir, '.agents/skills/alpha/SKILL.md')));

      const instRoot = await marketplaceInstall('org:root-skill', { env, projectDir, fetchImpl });
      assert.equal(instRoot.id, 'skill/root-skill');
      assert.ok(fs.existsSync(path.join(projectDir, '.agents/skills/root-skill/SKILL.md')));
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('infers skills.sh types and parses skills.sh catalog payloads and direct URLs', () => {
    assert.equal(inferMarketplaceType('https://skills.sh'), 'skills.sh');
    assert.equal(inferMarketplaceType('https://www.skills.sh/trending'), 'skills.sh');
    assert.equal(inferMarketplaceType('skills.sh'), 'skills.sh');
    assert.equal(inferMarketplaceType('https://custom.example/skills', 'skills.sh'), 'skills.sh');
    assert.equal(inferMarketplaceType('https://custom.example/skills', 'skills-sh'), 'skills.sh');

    const parsed = parseSkillsShJson({
      skills: [
        { source: 'vercel-labs/skills', skillId: 'find-skills', name: 'find-skills', installs: 4832737, isOfficial: true },
        { source: 'uizze.sh', skillId: 'ui-taste', name: 'ui-taste', installs: 1171003 },
        { source: 'evil/repo', skillId: '../pwn', name: 'pwn' },
      ],
    });
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].installRef, 'vercel-labs/skills/find-skills');
    assert.equal(parsed[0].homepage, 'https://skills.sh/vercel-labs/skills/find-skills');
    assert.equal(parsed[1].installRef, 'uizze.sh/ui-taste');
    assert.equal(parsed[1].homepage, 'https://skills.sh/site/uizze.sh/ui-taste');

    assert.deepEqual(parseSkillsShSkillUrl('https://skills.sh/vercel-labs/skills/find-skills'), {
      kind: 'github',
      repo: 'vercel-labs/skills',
      skillName: 'find-skills',
      subpath: 'find-skills',
      canonicalUrl: 'https://skills.sh/vercel-labs/skills/find-skills',
    });
    assert.deepEqual(parseSkillsShSkillUrl('https://www.skills.sh/site/uizze.sh/ui-taste'), {
      kind: 'well-known',
      host: 'uizze.sh',
      skillName: 'ui-taste',
      canonicalUrl: 'https://skills.sh/site/uizze.sh/ui-taste',
    });
    assert.throws(() => parseSkillsShSkillUrl('https://skills.sh/site/not..valid/ui-taste'), /Invalid skills\.sh site host/);
    assert.throws(() => parseSkillsShSkillUrl('https://skills.sh/vercel-labs/skills/..'), /Invalid skill name/);
  });

  it('adds, searches, and installs skills.sh entries (GitHub, nested tree, frontmatter alias, @skill, and well-known)', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stack-cli-skillssh-'));
    const fakeHome = path.join(tmpRoot, 'home');
    const projectDir = path.join(tmpRoot, 'proj');
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
    const env = { ...process.env, HOME: fakeHome, XDG_CONFIG_HOME: path.join(fakeHome, '.config'), GITHUB_TOKEN: 'ghp_secret' };

    const authHeadersSeen = [];
    const routes = {
      'https://skills.sh/api/skills/all-time/0': {
        skills: [
          { source: 'vercel-labs/skills', skillId: 'find-skills', name: 'find-skills', installs: 4832737, isOfficial: true },
          { source: 'uizze.sh', skillId: 'ui-taste', name: 'ui-taste', installs: 1171003 },
        ],
      },
      'https://skills.sh/api/search?q=react%20native&limit=50': {
        skills: [
          {
            id: 'expo/skills/building-native-ui',
            source: 'expo/skills',
            skillId: 'building-native-ui',
            name: 'building-native-ui',
            installs: 120000,
          },
        ],
      },
      'https://skills.sh/api/search?q=find-skills&limit=20': {
        skills: [
          { id: 'vercel-labs/skills/find-skills', source: 'vercel-labs/skills', skillId: 'find-skills', name: 'find-skills', installs: 4832737 },
        ],
      },
      'https://raw.githubusercontent.com/vercel-labs/skills/main/skills/find-skills/SKILL.md':
        '---\nname: find-skills\ndescription: Discover and install agent skills\n---\n# Find Skills\n',
      'https://raw.githubusercontent.com/flowkit-labs/skills/main/reddit-automation/SKILL.md':
        '---\nname: reddit-automation\ndescription: Reddit workflows\n---\n# Reddit\n',
      'https://api.github.com/repos/mattpocock/skills/git/trees/main?recursive=1': {
        tree: [{ path: 'skills/productivity/grill-me/SKILL.md', type: 'blob' }],
      },
      'https://raw.githubusercontent.com/mattpocock/skills/main/skills/productivity/grill-me/SKILL.md':
        '---\nname: grill-me\ndescription: Relentless design interview\n---\n# Grill Me\n',
      'https://api.github.com/repos/vercel-labs/agent-skills/git/trees/main?recursive=1': {
        tree: [
          { path: 'skills/deploy-to-vercel/SKILL.md', type: 'blob' },
          { path: 'skills/react-best-practices/SKILL.md', type: 'blob' },
        ],
      },
      'https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/react-best-practices/SKILL.md':
        '---\nname: vercel-react-best-practices\ndescription: React and Next.js performance rules\n---\n# React\n',
      'https://uizze.sh/.well-known/agent-skills/ui-taste/SKILL.md':
        '---\nname: ui-taste\ndescription: UI craft playbook\n---\n# UI Taste\n',
    };

    const fetchImpl = async (url, init) => {
      authHeadersSeen.push({ url: String(url), auth: init?.headers?.Authorization });
      const body = routes[url];
      if (body === undefined) {
        return { ok: false, status: 404, text: async () => 'Not Found' };
      }
      return {
        ok: true,
        status: 200,
        text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
      };
    };

    try {
      const added = marketplaceAdd('skillssh', 'skills.sh', { env });
      assert.equal(added.marketplace.type, 'skills.sh');
      assert.equal(added.marketplace.source, 'https://skills.sh');

      // Live search preserves Algolia fuzzy hits even when query words aren't in the slug
      const searchFuzzy = await marketplaceSearch('react native', { env, fetchImpl });
      assert.equal(searchFuzzy.count, 1);
      assert.equal(searchFuzzy.results[0].installRef, 'expo/skills/building-native-ui');

      // Empty query loads the leaderboard
      const leaderboard = await marketplaceSearch('', { env, fetchImpl });
      assert.equal(leaderboard.count, 2);

      // 1. Named marketplace ref with bare skill name
      const instBare = await marketplaceInstall('skillssh:find-skills', { env, projectDir, fetchImpl });
      assert.equal(instBare.id, 'skill/find-skills');
      assert.equal(instBare.source, 'marketplace:skillssh:vercel-labs/skills/find-skills');

      // 2. Direct skills.sh GitHub URL (nested category via tree fallback)
      const instNested = await marketplaceInstall('https://skills.sh/mattpocock/skills/grill-me', { env, projectDir, fetchImpl });
      assert.equal(instNested.id, 'skill/grill-me');
      assert.equal(instNested.source, 'skills.sh:mattpocock/skills/grill-me');

      // 3. Vercel CLI owner/repo@skill syntax with frontmatter-aliased directory
      const instAlias = await marketplaceInstall('vercel-labs/agent-skills@vercel-react-best-practices', { env, projectDir, fetchImpl });
      assert.equal(instAlias.id, 'skill/vercel-react-best-practices');
      assert.ok(fs.existsSync(path.join(projectDir, '.agents/skills/vercel-react-best-practices/SKILL.md')));

      // 4. Top-level <skill>/SKILL.md repo layout
      const instTopLevel = await marketplaceInstall('flowkit-labs/skills/reddit-automation', { env, projectDir, fetchImpl });
      assert.equal(instTopLevel.id, 'skill/reddit-automation');

      // 5. Direct skills.sh well-known /site/<domain>/<skill> URL (falls back to .well-known/agent-skills)
      const instWellKnown = await marketplaceInstall('https://skills.sh/site/uizze.sh/ui-taste', { env, projectDir, fetchImpl });
      assert.equal(instWellKnown.id, 'skill/ui-taste');
      assert.equal(instWellKnown.source, 'skills.sh:site/uizze.sh/ui-taste');

      // Security: plain http://skills.sh rejected, and GITHUB_TOKEN never leaked to skills.sh or well-known hosts
      await assert.rejects(
        () => marketplaceInstall('http://skills.sh/vercel-labs/skills/find-skills', { env, projectDir, fetchImpl }),
        /only https/,
      );
      for (const req of authHeadersSeen) {
        if (req.url.startsWith('https://skills.sh/') || req.url.startsWith('https://uizze.sh/')) {
          assert.equal(req.auth, undefined, `GITHUB_TOKEN leaked to ${req.url}`);
        }
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
