import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseStackToml, parseToml, serializeToml } from '../src/toml.mjs';

describe('toml.mjs', () => {
  it('round-trips [stack] metadata and [[imports]] entries', () => {
    const doc = {
      stack: {
        repo: 'escacs/stack',
        branch: 'main',
        version: 1,
      },
      imports: [
        {
          id: 'skill/testing',
          path: '.agents/skills/testing',
          commit: 'abcdef1234567890',
          source: 'stack',
          files: ['SKILL.md', 'references/guide.md'],
          hashes: { 'SKILL.md': 'abc123', 'references/guide.md': 'def456' },
        },
        {
          id: 'component/button',
          path: 'src/components/button',
          commit: '',
          source: 'marketplace:shadcn:button',
          files: ['button.tsx'],
        },
      ],
    };

    const text = serializeToml(doc);
    assert.match(text, /\[stack\]/);
    assert.match(text, /\[\[imports\]\]/);

    const parsed = parseStackToml(text);
    assert.deepEqual(parsed.stack, doc.stack);
    assert.equal(parsed.imports.length, 2);
    assert.equal(parsed.imports[0].id, 'skill/testing');
    assert.deepEqual(parsed.imports[0].files, ['SKILL.md', 'references/guide.md']);
    assert.deepEqual(parsed.imports[0].hashes, { 'SKILL.md': 'abc123', 'references/guide.md': 'def456' });
    assert.equal(parsed.imports[1].source, 'marketplace:shadcn:button');
  });

  it('handles comments, escaped strings, single-quoted literals, and multi-line arrays', () => {
    const raw = `
# Project stack manifest
[stack]
repo = "owner/my-stack" # inline comment
note = 'literal \\path\\stay'
enabled = true

[[imports]]
id = "skill/quotes"
path = ".agents/skills/quotes"
commit = "1234567"
source = "stack"
files = [
  "SKILL.md", # main doc
  "docs/with \\"quotes\\".md",
]
`;
    const parsed = parseToml(raw);
    assert.equal(parsed.stack.repo, 'owner/my-stack');
    assert.equal(parsed.stack.note, 'literal \\path\\stay');
    assert.equal(parsed.stack.enabled, true);
    assert.equal(parsed.imports.length, 1);
    assert.deepEqual(parsed.imports[0].files, ['SKILL.md', 'docs/with "quotes".md']);
  });
});
