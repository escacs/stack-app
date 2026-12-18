export const KIND_TO_DIR = {
  skill: 'skills',
  component: 'components',
  style: 'styles',
  worker: 'workers',
  template: 'templates',
  library: 'libraries',
};

export const DIR_TO_KIND = Object.fromEntries(
  Object.entries(KIND_TO_DIR).map(([k, v]) => [v, k]),
);

const NOISE_TAGS = new Set(['fixture', 'test', 'wip', 'internal']);

/**
 * Filters out redundant tags (matching entry name, slug, kind, kind-plural)
 * and reserved noise tags (`fixture`, `test`, `wip`, `internal`).
 */
export function cleanTags(tags, { name, id, kind } = {}) {
  if (!Array.isArray(tags) || tags.length === 0) return [];
  const excluded = new Set(NOISE_TAGS);
  const addExcluded = (val) => {
    if (!val) return;
    const s = String(val).trim().toLowerCase();
    if (s) excluded.add(s);
  };

  addExcluded(name);
  addExcluded(id);
  if (id) {
    const sid = String(id);
    const slash = sid.indexOf('/');
    if (slash >= 0) {
      addExcluded(sid.slice(0, slash));
      addExcluded(sid.slice(slash + 1));
    }
  }
  if (kind) {
    const k = String(kind).trim().toLowerCase();
    addExcluded(k);
    if (KIND_TO_DIR[k]) addExcluded(KIND_TO_DIR[k]);
    addExcluded(`${k}s`);
  }

  const seen = new Set();
  const out = [];
  for (let i = 0; i < tags.length; i++) {
    const t = String(tags[i] ?? '').trim();
    if (!t) continue;
    const lower = t.toLowerCase();
    if (excluded.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    out.push(t);
  }
  return out;
}

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const FM_ARRAY_RE = /^\s*-\s+/;
const FM_KV_RE = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/;
const FM_QUOTES_RE = /^["']|["']$/g;

/**
 * Minimal YAML frontmatter parser for SKILL.md / README.md files.
 */
export function parseFrontmatter(text) {
  const str = String(text || '');
  if (!str.startsWith('---')) return { data: {}, body: str };
  const match = FM_RE.exec(str);
  if (!match) return { data: {}, body: str };

  const yamlText = match[1];
  const body = match[2];
  const data = {};
  const lines = yamlText.split(/\r?\n/);

  let currentArrayKey = null;
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (currentArrayKey && FM_ARRAY_RE.test(rawLine)) {
      const val = rawLine.replace(FM_ARRAY_RE, '').trim().replace(FM_QUOTES_RE, '');
      data[currentArrayKey].push(val);
      continue;
    }

    const kv = FM_KV_RE.exec(rawLine);
    if (!kv) {
      currentArrayKey = null;
      continue;
    }
    const key = kv[1];
    const val = kv[2].trim();
    if (!val) {
      data[key] = [];
      currentArrayKey = key;
      continue;
    }
    currentArrayKey = null;

    if (val.startsWith('[') && val.endsWith(']')) {
      data[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(FM_QUOTES_RE, ''))
        .filter(Boolean);
    } else if (val === 'true') {
      data[key] = true;
    } else if (val === 'false') {
      data[key] = false;
    } else {
      data[key] = val.replace(FM_QUOTES_RE, '');
    }
  }

  return { data, body };
}
