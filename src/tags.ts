// Meaningful tag filtering for catalog entries.
// Hides tags that simply repeat the entry's own name, id slug, kind, kind
// plural, or internal/fixture noise so only informative tags render as chips.
import { pluralOf } from './parse';

const NOISE_TAGS = new Set(['fixture', 'test', 'wip', 'internal']);

export type TagEntryLike = {
  id: string;
  name?: string | null;
  kind: string;
};

/**
 * Filter an entry's tags down to meaningful, non-redundant tags.
 */
export function visibleTags(
  tags: readonly string[] | null | undefined,
  entry: TagEntryLike | null | undefined,
): string[] {
  if (!tags?.length) return [];
  const skip = new Set<string>(NOISE_TAGS);
  if (entry) {
    const kind = entry.kind.trim().toLowerCase();
    if (kind) {
      skip.add(kind);
      skip.add(pluralOf(kind).toLowerCase());
    }
    const id = entry.id.trim().toLowerCase();
    if (id) {
      skip.add(id);
      const slug = id.split('/').pop();
      if (slug) skip.add(slug);
    }
    const name = entry.name?.trim().toLowerCase();
    if (name) {
      skip.add(name);
      skip.add(name.replace(/\s+/g, '-'));
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (skip.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}
