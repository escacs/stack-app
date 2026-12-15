// Marketplaces (`#/marketplaces`): external Claude Skills marketplaces and
// shadcn/ui registries, as one calm list grouped by source. One toolbar row
// (search, source, kind, refresh, Sources…). Row actions appear on hover or
// focus: Add to project (when a project is open) beside the row's ⋯, which
// holds Add to stack repo (when you can push to or open pull requests on the
// stack repo), Copy command and Docs. Sources are added, toggled and removed
// in one dialog; the list is saved in the app config.
import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { errText, marketplaceInstall, type MarketplaceSource } from '../bridge';
import { authInfo, config, refreshLock, refreshReport, saveAppConfig } from '../store';
import {
  DEFAULT_MARKETPLACES,
  clearMarketplaceCache,
  effectiveMarketplaces,
  fetchMarketplaceSource,
  filterMarketplaceItems,
  groupBySource,
  marketplaceInstallCommand,
  marketplaceInstallSource,
  type MarketplaceItem,
  type MarketplaceItemKind,
} from '../marketplace';
import { canManageRepo } from '../repoAccess';
import { Button, CliErr, OverflowMenu, Picker, type OverflowItem } from '../ui';
import { EmptyState, ListRow, NoticeStrip, Pane, PaneHeader, SearchField, SectionHeader, Skeleton, StateWord } from '../layout';
import { Icon, kindIcon } from '../icons';
import { REFRESH_VIEW, useAction } from '../actions';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { readCollapsed, toggleKey, writeCollapsed } from '../remember';
import { CurateDialog } from './CurateDialog';
import { Field, Sheet } from './Sheet';

const SOURCE_KINDS: { value: MarketplaceSource['kind']; label: string; hint: string }[] = [
  { value: 'claude-skills', label: 'Claude Skills', hint: 'GitHub repo with .claude-plugin/marketplace.json or skills/*' },
  { value: 'shadcn', label: 'shadcn/ui registry', hint: 'URL of a registry.json' },
  { value: 'github', label: 'GitHub skills repo', hint: 'owner/repo with skills/*/SKILL.md' },
];

export default function Marketplaces(props: { scenario: string }) {
  const [items, setItems] = createSignal<MarketplaceItem[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [errors, setErrors] = createSignal<{ name: string; error: string }[]>([]);
  const [query, setQuery] = createSignal('');
  const [kind, setKind] = createSignal<'all' | MarketplaceItemKind>('all');
  const [source, setSource] = createSignal('all');
  const [installingId, setInstallingId] = createSignal<string | null>(null);
  const [curating, setCurating] = createSignal<MarketplaceItem | null>(null);
  const [editingSources, setEditingSources] = createSignal(false);
  const [collapsed, setCollapsed] = createSignal(readCollapsed('marketplaces'));

  const configured = createMemo(() => effectiveMarketplaces(config()?.marketplaces));
  const sources = createMemo(() => configured().filter((m) => m.enabled !== false));
  const hasProject = () => !!config()?.project;
  const canCurate = () => canManageRepo(authInfo());

  let gen = 0;
  async function loadAll(force = false): Promise<void> {
    const list = sources();
    const g = ++gen;
    if (force) clearMarketplaceCache();
    setLoading(true);
    setErrors([]);
    const collected: MarketplaceItem[] = [];
    const failed: { name: string; error: string }[] = [];
    await Promise.all(
      list.map(async (src) => {
        try {
          collected.push(...(await fetchMarketplaceSource(src, { force })));
        } catch (err) {
          failed.push({ name: src.name, error: errText(err) });
        }
      }),
    );
    if (g !== gen) return;
    setItems(collected);
    setErrors(failed);
    setLoading(false);
  }

  createEffect(() => {
    sources();
    void loadAll(false);
  });

  // A source filter naming a source that was removed or turned off would hide everything.
  createEffect(() => {
    const cur = source();
    if (cur !== 'all' && !sources().some((s) => s.name === cur)) setSource('all');
  });

  // The shell's Refresh shortcut reloads every source, like the toolbar button.
  useAction(REFRESH_VIEW, { run: () => loadAll(true) });

  const visible = createMemo(() => {
    const list = filterMarketplaceItems(items(), query(), kind());
    return source() === 'all' ? list : list.filter((i) => i.sourceName === source());
  });
  const groups = createMemo(() => groupBySource(visible(), sources().map((s) => s.name)));
  const count = (k: MarketplaceItemKind) => items().filter((i) => i.kind === k).length;

  const toggle = (name: string) => {
    const next = toggleKey(collapsed(), name);
    setCollapsed(next);
    writeCollapsed('marketplaces', next);
  };

  async function copyCommand(item: MarketplaceItem): Promise<void> {
    const cmd = marketplaceInstallCommand(item);
    try {
      await navigator.clipboard.writeText(cmd);
      pushToast({ tone: 'success', title: 'Copied install command', description: cmd, ttl: 3000 });
    } catch {
      pushToast({ tone: 'info', title: 'Install command', description: cmd, ttl: 5000 });
    }
  }

  async function addToProject(item: MarketplaceItem): Promise<void> {
    const c = config();
    if (!c?.project || installingId()) return;
    setInstallingId(item.id);
    try {
      const out = await marketplaceInstall({ source: marketplaceInstallSource(item), projectDir: c.project });
      if (out.code !== 0) throw new Error(out.stderr.trim() || out.stdout.trim() || `marketplace install exited with code ${out.code}`);
      pushToast({ tone: 'success', title: `Added ${item.title} to the project`, description: `From ${item.sourceName}` });
      await refreshLock();
      await refreshReport();
    } catch (err) {
      toastFailure(`Could not add ${item.title} to the project`, err);
    } finally {
      setInstallingId(null);
    }
  }

  const rowMenu = (item: MarketplaceItem) => (): OverflowItem[] => {
    const out: OverflowItem[] = [];
    if (canCurate()) {
      out.push({ key: 'curate', label: 'Add to stack repo…', title: 'Curate this item into the stack repo as a new catalog entry', onPick: () => setCurating(item) });
    }
    out.push({ key: 'copy', label: 'Copy install command', title: marketplaceInstallCommand(item), onPick: () => void copyCommand(item) });
    // Only open web links: a registry could hand us any scheme.
    const home = item.homepage;
    if (home && /^https?:\/\//i.test(home)) out.push({ key: 'docs', label: 'Open docs', title: home, onPick: () => window.open(home, '_blank', 'noopener,noreferrer') });
    return out;
  };

  const meta = () => {
    if (!sources().length) return 'No sources';
    const n = items().length;
    return `${n} ${n === 1 ? 'item' : 'items'} · ${sources().length} ${sources().length === 1 ? 'source' : 'sources'}`;
  };

  return (
    <div class="workspace">
      <Pane
        class="pane--list"
        label="Marketplaces"
        header={
          <PaneHeader
            title="Marketplaces"
            meta={meta()}
            controls={
              <>
                <SearchField value={query()} onInput={setQuery} placeholder="Search marketplaces" />
                <Picker
                  label="Source"
                  variant="ghost"
                  placement="down"
                  value={source()}
                  onChange={setSource}
                  options={[{ value: 'all', label: 'All sources' }, ...sources().map((s) => ({ value: s.name, label: s.name, hint: String(items().filter((i) => i.sourceName === s.name).length) }))]}
                />
                <Picker
                  label="Kind"
                  variant="ghost"
                  placement="down"
                  value={kind()}
                  onChange={(v) => setKind(v as 'all' | MarketplaceItemKind)}
                  options={[
                    { value: 'all', label: 'All kinds', hint: String(items().length) },
                    { value: 'skill', label: 'Skills', hint: String(count('skill')) },
                    { value: 'component', label: 'Components', hint: String(count('component')) },
                  ]}
                />
                <Button size="sm" variant="ghost" disabled={loading()} title="Reload every source" onClick={() => void loadAll(true)}>
                  <Icon name="refresh" size={13} />
                  <span class="visually-hidden">Refresh</span>
                </Button>
                <Button size="sm" onClick={() => setEditingSources(true)}>
                  Sources…
                </Button>
              </>
            }
          />
        }
        notice={
          <Show when={errors().length}>
            <NoticeStrip tone="warning" actions={<Button size="sm" variant="ghost" onClick={() => void loadAll(true)}>Retry</Button>}>
              {errors().length === 1 ? `${errors()[0].name} could not be reached` : `${errors().length} sources could not be reached`}
              <span class="dimtxt" title={errors().map((e) => `${e.name}: ${e.error}`).join('\n')}> · {errors().map((e) => e.name).join(', ')}</span>
            </NoticeStrip>
          </Show>
        }
      >
        <Show when={sources().length} fallback={
          <EmptyState
            icon="globe"
            title="No marketplaces enabled"
            body="Add a Claude Skills marketplace or a shadcn/ui registry to browse its items here."
            actions={<Button variant="obsidian" onClick={() => setEditingSources(true)}>Add a source…</Button>}
          />
        }>
          <Show when={!(loading() && !items().length)} fallback={<Skeleton rows={6} label="Loading marketplaces" />}>
            <Show
              when={visible().length}
              fallback={
                <EmptyState
                  title={query().trim() ? `Nothing matches “${query().trim()}”` : 'No items found'}
                  body={query().trim() ? 'Try another word, or clear the source and kind filters.' : 'The enabled sources returned no skills or components.'}
                />
              }
            >
              <For each={groups()}>
                {(g) => (
                  <div class="group">
                    <SectionHeader label={g.name} count={g.items.length} collapsed={collapsed().has(g.name)} onToggle={() => toggle(g.name)} />
                    <Show when={!collapsed().has(g.name)}>
                      <div class="list" role="list" aria-label={g.name}>
                        <For each={g.items}>
                          {(item) => (
                            <ListRow
                              icon={kindIcon(item.kind)}
                              name={item.title}
                              meta={item.description}
                              title={item.description}
                              state={item.version ? <span class="dimtxt">v{item.version}</span> : undefined}
                              action={installingId() === item.id ? <StateWord tone="info">Adding…</StateWord> : undefined}
                              menu={
                                <span class="lrow__btns">
                                  <Show when={hasProject()}>
                                    <Button
                                      size="sm"
                                      disabled={installingId() !== null}
                                      title={`Import ${item.title} into ${config()?.project ?? 'the open project'}`}
                                      onClick={() => void addToProject(item)}
                                    >
                                      Add to project
                                    </Button>
                                  </Show>
                                  <OverflowMenu label={`More for ${item.title}`} items={rowMenu(item)} />
                                </span>
                              }
                            />
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>
                )}
              </For>
              <Show when={!hasProject() && !canCurate()}>
                <p class="pane__foot dimtxt">Open a project to add items to it. Adding to the stack repo needs push or pull-request access.</p>
              </Show>
            </Show>
          </Show>
        </Show>
      </Pane>
      <Show when={curating()}>{(item) => <CurateDialog scenario={props.scenario} item={item()} onClose={() => setCurating(null)} />}</Show>
      <Show when={editingSources()}>
        <SourcesDialog initial={configured()} onClose={() => setEditingSources(false)} />
      </Show>
    </div>
  );
}

/** Add, toggle and remove marketplace sources; saved as one list in the app config. */
function SourcesDialog(props: { initial: MarketplaceSource[]; onClose: () => void }) {
  const [list, setList] = createSignal<MarketplaceSource[]>(props.initial.map((m) => ({ ...m })));
  const [name, setName] = createSignal('');
  const [url, setUrl] = createSignal('');
  const [kind, setKind] = createSignal<MarketplaceSource['kind']>('claude-skills');
  const [err, setErr] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);
  let nameRef: HTMLInputElement | undefined;

  const addOne = (ev?: SubmitEvent) => {
    ev?.preventDefault();
    const n = name().trim();
    const u = url().trim();
    if (!n || !u) {
      setErr('A source needs a name and a URL.');
      return;
    }
    if (list().some((m) => m.name.toLowerCase() === n.toLowerCase())) {
      setErr(`A source named “${n}” already exists.`);
      return;
    }
    setList([...list(), { name: n, url: u, kind: kind(), enabled: true }]);
    setName('');
    setUrl('');
    setErr(null);
    nameRef?.focus();
  };

  async function save(): Promise<void> {
    setSaving(true);
    const e = await saveAppConfig({ marketplaces: list() });
    setSaving(false);
    if (e) {
      setErr(e);
      return;
    }
    clearMarketplaceCache();
    pushToast({ tone: 'success', title: 'Marketplace sources saved', ttl: 2500 });
    props.onClose();
  }

  return (
    <Sheet
      title="Marketplace sources"
      description="Sources are read over HTTPS when this tab opens. Turn one off to hide its items without removing it."
      onClose={props.onClose}
      wide
      initialFocus={() => nameRef}
      footer={
        <>
          <Button variant="ghost" onClick={() => setList(DEFAULT_MARKETPLACES.map((m) => ({ ...m })))}>
            Reset to defaults
          </Button>
          <span class="sheet__spacer" />
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="obsidian" disabled={saving()} onClick={() => void save()}>
            {saving() ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div class="list sheet__list" role="list" aria-label="Sources">
        <Show when={list().length} fallback={<p class="dimtxt">No sources. Add one below.</p>}>
          <For each={list()}>
            {(m, i) => (
              <ListRow
                icon="globe"
                name={m.name}
                meta={<span class="mono">{m.url}</span>}
                dim={m.enabled === false}
                state={
                  <label class="switch" title={m.enabled === false ? 'Turned off' : 'Turned on'}>
                    <input
                      type="checkbox"
                      checked={m.enabled !== false}
                      aria-label={`Use ${m.name}`}
                      onChange={(ev) => setList(list().map((x, j) => (j === i() ? { ...x, enabled: ev.currentTarget.checked } : x)))}
                    />
                    <span class="switch__track" aria-hidden="true" />
                  </label>
                }
                action={
                  <Button size="sm" variant="ghost" title={`Remove ${m.name}`} onClick={() => setList(list().filter((_, j) => j !== i()))}>
                    Remove
                  </Button>
                }
              />
            )}
          </For>
        </Show>
      </div>
      <form class="fields sheet__add" onSubmit={addOne}>
        <p class="fields__head">Add a source</p>
        <Show when={err()}>{(m) => <CliErr text={m()} />}</Show>
        <Field label="Name" for="src-name">
          <input id="src-name" ref={nameRef} type="text" value={name()} onInput={(ev) => setName(ev.currentTarget.value)} placeholder="Team skills" />
        </Field>
        <Field label="Type" for="src-kind" hint={SOURCE_KINDS.find((k) => k.value === kind())?.hint}>
          <span class="repo-select">
            <select id="src-kind" value={kind()} onChange={(ev) => setKind(ev.currentTarget.value as MarketplaceSource['kind'])}>
              <For each={SOURCE_KINDS}>{(k) => <option value={k.value} selected={k.value === kind()}>{k.label}</option>}</For>
            </select>
          </span>
        </Field>
        <Field label="URL" for="src-url">
          <input id="src-url" type="text" class="mono" value={url()} onInput={(ev) => setUrl(ev.currentTarget.value)} placeholder="https://github.com/org/skills" spellcheck={false} />
        </Field>
        <div class="fields__actions">
          <Button type="submit" size="sm" disabled={!name().trim() || !url().trim()}>
            <Icon name="plus" size={13} /> Add source
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
