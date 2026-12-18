// Settings → Integrations → Marketplace sources: enable, remove, reset, and add
// external registries (skills.sh, Claude Skills, shadcn/ui, GitHub skills repos).
// Saves directly to app config and invalidates the in-memory marketplace cache.
import '../styles/lazy/remotes.css';
import { For, Show, createMemo, createSignal } from 'solid-js';
import type { MarketplaceSource } from '../bridge';
import { config, saveAppConfig } from '../store';
import { DEFAULT_MARKETPLACES, clearMarketplaceCache, effectiveMarketplaces, isSkillsShUrl } from '../marketplace';
import { Button, CliErr } from '../ui';
import { SectionHeader } from '../layout';
import { Icon } from '../icons';
import { pushToast } from '../toast';

const SOURCE_KINDS: { value: MarketplaceSource['kind']; label: string; hint: string; placeholder: string }[] = [
  { value: 'skills.sh', label: 'skills.sh (Vercel)', hint: 'https://skills.sh, /trending, /hot, or /<owner>', placeholder: 'https://skills.sh' },
  { value: 'claude-skills', label: 'Claude Skills', hint: 'GitHub repo with .claude-plugin/marketplace.json or skills/*', placeholder: 'https://github.com/org/skills' },
  { value: 'shadcn', label: 'shadcn/ui registry', hint: 'URL of a registry.json', placeholder: 'https://ui.shadcn.com/r/registry.json' },
  { value: 'github', label: 'GitHub skills repo', hint: 'owner/repo with skills/*/SKILL.md', placeholder: 'https://github.com/org/skills' },
];

export function MarketplaceSources() {
  const sources = createMemo(() => effectiveMarketplaces(config()?.marketplaces));
  const [adding, setAdding] = createSignal(false);
  const [name, setName] = createSignal('');
  const [url, setUrl] = createSignal('');
  const [kind, setKind] = createSignal<MarketplaceSource['kind']>('claude-skills');
  const [kindTouched, setKindTouched] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [err, setErr] = createSignal<string | null>(null);
  let nameRef: HTMLInputElement | undefined;

  const isDefault = createMemo(() => {
    const cur = sources();
    if (cur.length !== DEFAULT_MARKETPLACES.length) return false;
    return cur.every(
      (m, i) =>
        m.name === DEFAULT_MARKETPLACES[i].name &&
        m.url === DEFAULT_MARKETPLACES[i].url &&
        m.kind === DEFAULT_MARKETPLACES[i].kind &&
        (m.enabled !== false) === (DEFAULT_MARKETPLACES[i].enabled !== false),
    );
  });

  async function persist(next: MarketplaceSource[], toastTitle?: string): Promise<boolean> {
    setSaving(true);
    setErr(null);
    const e = await saveAppConfig({ marketplaces: next });
    setSaving(false);
    if (e) {
      setErr(e);
      return false;
    }
    clearMarketplaceCache();
    if (toastTitle) pushToast({ tone: 'success', title: toastTitle, ttl: 2500 });
    return true;
  }

  const onUrlInput = (nextUrl: string) => {
    setUrl(nextUrl);
    if (kindTouched()) return;
    const trimmed = nextUrl.trim().toLowerCase();
    if (isSkillsShUrl(trimmed)) setKind('skills.sh');
    else if (trimmed.includes('registry.json') || trimmed.includes('/r/') || trimmed.endsWith('/r') || trimmed.includes('shadcn')) setKind('shadcn');
  };

  async function toggleEnabled(index: number, enabled: boolean): Promise<void> {
    const next = sources().map((m, i) => (i === index ? { ...m, enabled } : m));
    await persist(next);
  }

  async function removeSource(index: number): Promise<void> {
    const target = sources()[index];
    const next = sources().filter((_, i) => i !== index);
    if (await persist(next)) {
      pushToast({ tone: 'info', title: 'Marketplace source removed', description: target?.name, ttl: 2500 });
    }
  }

  async function resetDefaults(): Promise<void> {
    await persist(
      DEFAULT_MARKETPLACES.map((m) => ({ ...m })),
      'Restored default marketplace sources',
    );
  }

  async function addSource(ev: SubmitEvent): Promise<void> {
    ev.preventDefault();
    const n = name().trim();
    const u = url().trim();
    if (!n || !u) {
      setErr('A source needs a name and a URL.');
      return;
    }
    if (sources().some((m) => m.name.toLowerCase() === n.toLowerCase())) {
      setErr(`A source named “${n}” already exists.`);
      return;
    }
    const ok = await persist([...sources(), { name: n, url: u, kind: kind(), enabled: true }], `Added ${n}`);
    if (!ok) return;
    setName('');
    setUrl('');
    setKindTouched(false);
    setAdding(false);
  }

  return (
    <section class="setgroup" aria-label="Marketplace sources">
      <SectionHeader
        label="Marketplace sources"
        action={
          <>
            <Show when={!isDefault()}>
              <Button size="sm" variant="ghost" disabled={saving()} onClick={() => void resetDefaults()}>
                Reset defaults
              </Button>
            </Show>
            <Show when={!adding()}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setAdding(true);
                  setErr(null);
                  queueMicrotask(() => nameRef?.focus());
                }}
              >
                <Icon name="plus" size={13} /> Add source
              </Button>
            </Show>
          </>
        }
      />
      <div class="setcard">
        <Show when={sources().length} fallback={<div class="setrow"><div class="setrow__text"><span class="setrow__title">No sources configured</span><span class="setrow__desc">Add skills.sh, a Claude Skills repo, or a shadcn/ui registry.</span></div></div>}>
          <For each={sources()}>
            {(m, i) => (
              <div class="setrow" data-dim={m.enabled === false ? '' : undefined}>
                <div class="setrow__text">
                  <span class="setrow__title">{m.name}</span>
                  <span class="setrow__desc mono" title={m.url}>{m.url}</span>
                </div>
                <div class="setrow__control">
                  <label class="switch" title={m.enabled === false ? 'Turned off' : 'Turned on'}>
                    <input
                      type="checkbox"
                      checked={m.enabled !== false}
                      disabled={saving()}
                      aria-label={`Use ${m.name}`}
                      onChange={(ev) => void toggleEnabled(i(), ev.currentTarget.checked)}
                    />
                    <span class="switch__track" aria-hidden="true" />
                  </label>
                  <Button size="sm" variant="ghost" disabled={saving()} title={`Remove ${m.name}`} onClick={() => void removeSource(i())}>
                    Remove
                  </Button>
                </div>
              </div>
            )}
          </For>
        </Show>
        <Show when={err()}>{(m) => <div class="setrow setrow--full"><CliErr text={m()} /></div>}</Show>
        <Show when={adding()}>
          <div class="setrow setrow--full">
            <form class="remote-form" aria-label="Add marketplace source" onSubmit={(ev) => void addSource(ev)}>
              <label class="remote-form__field">
                <span>Name</span>
                <input
                  ref={nameRef}
                  type="text"
                  value={name()}
                  onInput={(ev) => setName(ev.currentTarget.value)}
                  placeholder="Team skills"
                  autocomplete="off"
                />
              </label>
              <label class="remote-form__field remote-form__field--narrow">
                <span>Type</span>
                <select
                  value={kind()}
                  onChange={(ev) => {
                    setKindTouched(true);
                    setKind(ev.currentTarget.value as MarketplaceSource['kind']);
                  }}
                >
                  <For each={SOURCE_KINDS}>{(k) => <option value={k.value}>{k.label}</option>}</For>
                </select>
              </label>
              <label class="remote-form__field remote-form__field--wide">
                <span>URL</span>
                <input
                  type="text"
                  class="mono"
                  value={url()}
                  onInput={(ev) => onUrlInput(ev.currentTarget.value)}
                  placeholder={SOURCE_KINDS.find((k) => k.value === kind())?.placeholder ?? 'https://github.com/org/skills'}
                  autocomplete="off"
                  spellcheck={false}
                />
              </label>
              <div class="remote-form__actions">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setAdding(false);
                    setErr(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" variant="obsidian" disabled={saving() || !name().trim() || !url().trim()}>
                  {saving() ? 'Adding…' : 'Add'}
                </Button>
              </div>
            </form>
          </div>
        </Show>
      </div>
    </section>
  );
}
