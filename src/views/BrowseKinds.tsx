// Browse's kind list (All entries, each kind with its count, Presets). The
// context sidebar is gone from every other screen; Browse keeps this quiet
// rail until its pane header grows the Kind menu (docs/UX_REWORK_SPEC.md
// §4.3, the Browse rework). It never changes meaning: it only ever lists
// catalog kinds, and it only renders on Browse. Marketplaces are their own
// destination now, so they are not a kind here.
import { For, Show, createEffect, createMemo } from 'solid-js';
import { KINDS, pluralOf } from '../parse';
import { href } from '../router';
import { config, stack } from '../store';
import { catalogEntries, catalogQuery, catalogScope, ensureCatalog, kindCount } from '../catalog';
import { countByKind } from '../browseList';
import { ensurePresets, presetCount, presetsState } from '../presets';
import { scoreEntries } from '../site';
import { Icon, type IconName } from '../icons';
import { roving } from '../roving';
import { NavItem } from '../ui';

const KIND_ICON: Record<string, IconName> = {
  skill: 'terminal',
  style: 'palette',
  component: 'layers',
  system: 'server',
  library: 'folder',
  asset: 'image',
  template: 'file',
  worker: 'user',
};

const LEAD = ['skill', 'style', 'component'];

export default function BrowseKinds(props: { scenario: string; segs: string[] }) {
  createEffect(() => {
    if (stack()?.valid) {
      void ensureCatalog(config());
      void ensurePresets(config());
    }
  });
  const kinds = () => {
    const have = new Set(catalogEntries().map((e) => e.kind));
    return [...LEAD, ...KINDS.filter((k) => !LEAD.includes(k) && have.has(k))];
  };
  const curKind = () => catalogScope() ?? props.segs[1] ?? '';
  const searching = () => catalogQuery().trim().length > 0;
  const matchCounts = createMemo(() => (searching() ? countByKind(scoreEntries(catalogEntries(), catalogQuery())) : new Map<string, number>()));
  const loaded = () => catalogEntries().length > 0;
  const kindMeta = (k: string): string | undefined => (loaded() ? String(searching() ? matchCounts().get(k) ?? 0 : kindCount(k)) : undefined);
  const allMeta = (): string | undefined =>
    loaded() ? String(searching() ? [...matchCounts().values()].reduce((a, b) => a + b, 0) : catalogEntries().length) : undefined;

  return (
    <nav class="kindrail" aria-label="Catalog kinds" ref={roving}>
      <p class="kindrail__head">Catalog</p>
      <NavItem
        label="All entries"
        icon={<Icon name="list" size={15} />}
        meta={allMeta()}
        state={curKind() === '' || curKind() === 'all' ? 'selected' : 'default'}
        href={href(props.scenario, 'browse')}
      />
      <For each={kinds()}>
        {(k) => (
          <div class="navgroup__kind" data-empty={searching() && !(matchCounts().get(k) ?? 0) ? '' : undefined}>
            <NavItem
              label={pluralOf(k).replace(/^./, (c) => c.toUpperCase())}
              icon={<Icon name={KIND_ICON[k] ?? 'list'} size={15} />}
              meta={kindMeta(k)}
              state={curKind() === pluralOf(k) ? 'selected' : 'default'}
              href={href(props.scenario, 'browse', pluralOf(k))}
            />
          </div>
        )}
      </For>
      <Show when={presetsState().loaded && presetCount() > 0}>
        <NavItem
          label="Presets"
          icon={<Icon name="box" size={15} />}
          meta={String(presetCount())}
          state={curKind() === 'presets' ? 'selected' : 'default'}
          href={href(props.scenario, 'browse', 'presets')}
          title="Named bundles of entries"
        />
      </Show>
    </nav>
  );
}
