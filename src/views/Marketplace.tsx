// External Marketplace browser inside Browse (`#/browse/marketplaces`):
// loads enabled Claude Skills marketplaces and shadcn/ui component registries,
// lets the user filter by query/kind, copy the `stack marketplace install`
// command, or run a direct import.
import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { errText, stackRun } from '../bridge';
import { config, refreshLock, refreshReport } from '../store';
import {
  clearMarketplaceCache,
  effectiveMarketplaces,
  fetchMarketplaceSource,
  filterMarketplaceItems,
  marketplaceInstallCommand,
  parseGitHubRepo,
  type MarketplaceItem,
  type MarketplaceItemKind,
} from '../marketplace';
import { href } from '../router';
import { Alert, Badge, Button, LinkButton } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';

export function MarketplaceView(props: {
  scenario: string;
  query: string;
  busy: boolean;
  onBegin: () => void;
  onEnd: () => void;
}) {
  const [items, setItems] = createSignal<MarketplaceItem[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [errors, setErrors] = createSignal<{ name: string; error: string }[]>([]);
  const [kindFilter, setKindFilter] = createSignal<'all' | MarketplaceItemKind>('all');
  const [installingId, setInstallingId] = createSignal<string | null>(null);

  const sources = createMemo(() =>
    effectiveMarketplaces(config()?.marketplaces).filter((m) => m.enabled !== false),
  );

  let loadGen = 0;

  async function loadAll(force = false): Promise<void> {
    const list = sources();
    const gen = ++loadGen;
    if (force) clearMarketplaceCache();
    setLoading(true);
    setErrors([]);
    const collected: MarketplaceItem[] = [];
    const failed: { name: string; error: string }[] = [];
    await Promise.all(
      list.map(async (src) => {
        try {
          const got = await fetchMarketplaceSource(src, { force });
          collected.push(...got);
        } catch (err) {
          failed.push({ name: src.name, error: errText(err) });
        }
      }),
    );
    if (gen !== loadGen) return;
    setItems(collected);
    setErrors(failed);
    setLoading(false);
  }

  createEffect(() => {
    sources();
    void loadAll(false);
  });

  const visible = createMemo(() => filterMarketplaceItems(items(), props.query, kindFilter()));

  async function copyCommand(item: MarketplaceItem): Promise<void> {
    const cmd = marketplaceInstallCommand(item);
    try {
      await navigator.clipboard.writeText(cmd);
      pushToast({ tone: 'success', title: 'Copied install command', description: cmd, ttl: 3000 });
    } catch {
      pushToast({ tone: 'info', title: 'Install command', description: cmd, ttl: 5000 });
    }
  }

  async function installDirect(item: MarketplaceItem): Promise<void> {
    const c = config();
    if (!c?.project || props.busy || installingId()) return;
    const gh = parseGitHubRepo(item.sourceUrl);
    const srcArg = gh ? `${gh.owner}/${gh.repo}` : item.sourceUrl;
    setInstallingId(item.id);
    props.onBegin();
    try {
      const out = await stackRun('marketplace', ['install', srcArg, item.installRef], c.project, c.stackPath);
      if (out.code !== 0) {
        throw new Error(out.stderr.trim() || out.stdout.trim() || `marketplace install exited with code ${out.code}`);
      }
      pushToast({ tone: 'success', title: `Imported ${item.title}`, description: `From ${item.sourceName}` });
      await refreshLock();
      await refreshReport();
    } catch (err) {
      toastFailure(`Could not import ${item.title}`, err);
    } finally {
      setInstallingId(null);
      props.onEnd();
    }
  }

  return (
    <div class="marketplace">
      <div class="marketplace__bar">
        <div class="sa-segmented-control sa-segmented-control--sub" role="group" aria-label="Filter marketplace by kind">
          <button
            type="button"
            class="sa-segmented-control__item"
            aria-pressed={kindFilter() === 'all'}
            data-checked={kindFilter() === 'all' ? '' : undefined}
            onClick={() => setKindFilter('all')}
          >
            All ({items().length})
          </button>
          <button
            type="button"
            class="sa-segmented-control__item"
            aria-pressed={kindFilter() === 'skill'}
            data-checked={kindFilter() === 'skill' ? '' : undefined}
            onClick={() => setKindFilter('skill')}
          >
            Skills ({items().filter((i) => i.kind === 'skill').length})
          </button>
          <button
            type="button"
            class="sa-segmented-control__item"
            aria-pressed={kindFilter() === 'component'}
            data-checked={kindFilter() === 'component' ? '' : undefined}
            onClick={() => setKindFilter('component')}
          >
            Components ({items().filter((i) => i.kind === 'component').length})
          </button>
        </div>
        <div class="marketplace__bar-actions">
          <Button size="sm" variant="ghost" disabled={loading()} onClick={() => void loadAll(true)}>
            <Icon name="refresh" size={13} /> {loading() ? 'Loading…' : 'Refresh'}
          </Button>
          <LinkButton size="sm" variant="ghost" href={href(props.scenario, 'settings')}>
            Manage sources
          </LinkButton>
        </div>
      </div>

      <Show when={errors().length}>
        <Alert tone="warning" icon="alert" role="status">
          <span class="sa-alert__title">Some marketplaces could not be reached</span>
          <span class="sa-alert__description">
            {errors()
              .map((e) => `${e.name}: ${e.error}`)
              .join(' · ')}
          </span>
        </Alert>
      </Show>

      <Show when={!sources().length}>
        <div class="browse__empty">
          <p class="browse__empty-title">No marketplaces enabled</p>
          <p class="dimtxt">Enable or add a Claude Skills marketplace or shadcn registry in Settings.</p>
          <LinkButton href={href(props.scenario, 'settings')}>Open Settings</LinkButton>
        </div>
      </Show>

      <Show when={sources().length && loading() && !items().length}>
        <div class="browse__skeleton" role="status" aria-label="Loading marketplaces">
          <For each={[0, 1, 2, 3, 4]}>{() => <span class="skel skel--row" />}</For>
        </div>
      </Show>

      <Show when={sources().length && !loading() && !visible().length}>
        <div class="browse__empty">
          <p class="browse__empty-title">
            {props.query.trim() ? `No marketplace entries match “${props.query.trim()}”` : 'No marketplace entries found'}
          </p>
        </div>
      </Show>

      <Show when={visible().length > 0}>
        <div class="marketplace__list" role="list" aria-label={`Marketplace entries, ${visible().length}`}>
          <For each={visible()}>
            {(item) => (
              <div class="mktrow" role="listitem">
                <div class="mktrow__main">
                  <div class="mktrow__head">
                    <Icon name={item.kind === 'skill' ? 'terminal' : 'layers'} size={14} />
                    <span class="mktrow__title">{item.title}</span>
                    <Badge tone={item.kind === 'skill' ? 'info' : 'neutral'}>{item.kind}</Badge>
                    <Badge tone="neutral">{item.sourceName}</Badge>
                    <Show when={item.version}>
                      <span class="dimtxt mono">v{item.version}</span>
                    </Show>
                  </div>
                  <Show when={item.description}>
                    <p class="mktrow__desc">{item.description}</p>
                  </Show>
                  <div class="mktrow__meta">
                    <code class="mono mktrow__cmd">{marketplaceInstallCommand(item)}</code>
                    <Show when={item.homepage}>
                      {(url) => (
                        <a class="linklike" href={url()} target="_blank" rel="noopener noreferrer">
                          Docs <Icon name="arrowUpRight" size={12} />
                        </a>
                      )}
                    </Show>
                  </div>
                </div>
                <div class="mktrow__actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    title={`Copy: ${marketplaceInstallCommand(item)}`}
                    onClick={() => void copyCommand(item)}
                  >
                    Copy cmd
                  </Button>
                  <Button
                    size="sm"
                    variant="obsidian"
                    disabled={props.busy || installingId() !== null || !config()?.project}
                    title={config()?.project ? `Import ${item.title} into the current project` : 'Open a project first'}
                    onClick={() => void installDirect(item)}
                  >
                    {installingId() === item.id ? 'Importing…' : 'Import'}
                  </Button>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
