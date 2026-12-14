import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  marketplaceAdd,
  marketplaceInstall,
  marketplaceList,
  marketplaceRemove,
  marketplaceSearch,
  parseClaudeMarketplaceJson,
  parseGitHubSkillsTree,
  parseShadcnItemJson,
  parseShadcnRegistryJson,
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
});
