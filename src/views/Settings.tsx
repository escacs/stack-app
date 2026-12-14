// Settings view (`#/settings`): stack repository path/URL/pull, scan roots,
// CLI symlink status, external marketplace sources, and T3 Code connection.
import { For, Show, createMemo, createSignal, onMount } from 'solid-js';
import {
  errText,
  pickFolder,
  pullStack,
  stackCliStatus,
  t3OpenApp,
  t3RegisterProject,
  type CliStatus,
  type MarketplaceSource,
} from '../bridge';
import {
  addStackCommand,
  chooseStackPath,
  clearStackPath,
  config,
  revalidateStack,
  saveAppConfig,
  setShowSetup,
  stack,
} from '../store';
import { refreshT3Workspace, t3Info, t3Loading } from '../t3';
import { clearMarketplaceCache, DEFAULT_MARKETPLACES, effectiveMarketplaces } from '../marketplace';
import { clearCatalogs } from '../browseData';
import { Alert, Badge, Button, CliErr, LinkButton } from '../ui';
import { Icon } from '../icons';
import { href } from '../router';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { cliStatusText } from '../humanize';

export default function Settings(props: { scenario: string }) {
  const [repoDraft, setRepoDraft] = createSignal(config()?.stackRepo ?? '');
  const [savingRepo, setSavingRepo] = createSignal(false);
  const [pulling, setPulling] = createSignal(false);
  const [pullNote, setPullNote] = createSignal<string | null>(null);
  const [stackErr, setStackErr] = createSignal<string | null>(null);

  const [newRoot, setNewRoot] = createSignal('');
  const [cliState, setCliState] = createSignal<CliStatus | null>(null);
  const [cliBusy, setCliBusy] = createSignal(false);

  const [mktName, setMktName] = createSignal('');
  const [mktUrl, setMktUrl] = createSignal('');
  const [mktKind, setMktKind] = createSignal<MarketplaceSource['kind']>('claude-skills');
  const [t3Busy, setT3Busy] = createSignal(false);

  const scanRoots = createMemo(() => {
    const c = config();
    if (!c) return [];
    const list: string[] = [];
    if (c.scanRoot?.trim()) list.push(c.scanRoot.trim());
    for (const r of c.scanRoots ?? []) {
      const t = r.trim();
      if (t && !list.includes(t)) list.push(t);
    }
    return list;
  });

  const marketplaces = createMemo(() => effectiveMarketplaces(config()?.marketplaces));

  async function refreshCli(): Promise<void> {
    try {
      setCliState(await stackCliStatus(config()?.stackPath));
    } catch {
      setCliState(null);
    }
  }

  onMount(() => {
    void refreshCli();
  });

  async function saveRepoUrl(): Promise<void> {
    setSavingRepo(true);
    setStackErr(null);
    const val = repoDraft().trim() || null;
    const err = await saveAppConfig({ stackRepo: val });
    setSavingRepo(false);
    if (err) {
      setStackErr(err);
    } else {
      pushToast({ tone: 'success', title: 'Stack repository URL saved', ttl: 2500 });
    }
  }

  async function runPull(): Promise<void> {
    if (pulling()) return;
    setPulling(true);
    setPullNote(null);
    setStackErr(null);
    try {
      const msg = await pullStack(config()?.stackPath ?? undefined);
      clearCatalogs();
      await revalidateStack();
      setPullNote(msg || 'Up to date.');
      pushToast({ tone: 'success', title: 'Pulled latest stack', description: msg || 'Catalog refreshed.' });
    } catch (err) {
      setStackErr(errText(err));
      toastFailure('Could not pull stack repository', err);
    } finally {
      setPulling(false);
    }
  }

  async function pickStack(): Promise<void> {
    setStackErr(null);
    const err = await chooseStackPath();
    if (err) setStackErr(err);
    else {
      await refreshCli();
      pushToast({ tone: 'success', title: 'Stack repository updated' });
    }
  }

  async function addScanRoot(dir: string): Promise<void> {
    const trimmed = dir.trim();
    if (!trimmed) return;
    const current = scanRoots();
    if (current.includes(trimmed)) return;
    const next = [...current, trimmed];
    const err = await saveAppConfig({ scanRoot: next[0] ?? null, scanRoots: next.slice(1) });
    if (!err) {
      setNewRoot('');
      pushToast({ tone: 'success', title: 'Scan root added', description: trimmed, ttl: 2500 });
    }
  }

  async function pickScanRoot(): Promise<void> {
    try {
      const dir = await pickFolder();
      if (dir) await addScanRoot(dir);
    } catch (err) {
      toastFailure('Could not pick folder', err);
    }
  }

  async function removeScanRoot(target: string): Promise<void> {
    const next = scanRoots().filter((r) => r !== target);
    const err = await saveAppConfig({ scanRoot: next[0] ?? null, scanRoots: next.slice(1) });
    if (!err) pushToast({ tone: 'info', title: 'Scan root removed', description: target, ttl: 2500 });
  }

  async function installCli(): Promise<void> {
    setCliBusy(true);
    try {
      await addStackCommand();
      await refreshCli();
    } finally {
      setCliBusy(false);
    }
  }

  async function saveMarketplaces(next: MarketplaceSource[]): Promise<void> {
    const err = await saveAppConfig({ marketplaces: next });
    if (!err) clearMarketplaceCache();
  }

  async function addMarketplace(): Promise<void> {
    const name = mktName().trim();
    const url = mktUrl().trim();
    if (!name || !url) return;
    const list = marketplaces();
    if (list.some((m) => m.url === url)) {
      pushToast({ tone: 'warning', title: 'Marketplace already exists', description: url });
      return;
    }
    await saveMarketplaces([...list, { name, url, kind: mktKind(), enabled: true }]);
    setMktName('');
    setMktUrl('');
    pushToast({ tone: 'success', title: `Added ${name}`, ttl: 2500 });
  }

  async function toggleMarketplace(url: string): Promise<void> {
    const next = marketplaces().map((m) => (m.url === url ? { ...m, enabled: m.enabled === false } : m));
    await saveMarketplaces(next);
  }

  async function removeMarketplace(url: string): Promise<void> {
    const next = marketplaces().filter((m) => m.url !== url);
    await saveMarketplaces(next);
    pushToast({ tone: 'info', title: 'Marketplace removed', ttl: 2500 });
  }

  async function resetMarketplaces(): Promise<void> {
    await saveMarketplaces(DEFAULT_MARKETPLACES.map((m) => ({ ...m })));
    pushToast({ tone: 'success', title: 'Restored default marketplaces', ttl: 2500 });
  }

  async function registerT3(): Promise<void> {
    const proj = config()?.project;
    if (!proj || t3Busy()) return;
    setT3Busy(true);
    try {
      await t3RegisterProject(proj);
      pushToast({ tone: 'success', title: 'Registered in T3 Code', description: proj });
      await refreshT3Workspace(proj);
    } catch (err) {
      toastFailure('Could not register project in T3 Code', err);
    } finally {
      setT3Busy(false);
    }
  }

  async function openT3(): Promise<void> {
    const proj = config()?.project;
    if (!proj || t3Busy()) return;
    setT3Busy(true);
    try {
      await t3OpenApp(proj);
    } catch (err) {
      toastFailure('Could not open T3 Code', err);
    } finally {
      setT3Busy(false);
    }
  }

  return (
    <div class="settings">
      <header class="doc-head page-head">
        <div class="doc-head__main">
          <div class="doc-crumb">
            <span>Settings</span>
          </div>
          <h1 class="doc-title">Preferences</h1>
          <p class="doc-lead">Configure your stack repository, scan roots, CLI link, marketplaces, and T3 Code.</p>
        </div>
      </header>

      {/* 1. Stack Repository */}
      <section class="settings__section" aria-labelledby="set-stack">
        <h2 id="set-stack" class="settings__head">Stack repository</h2>
        <div class="facts">
          <div class="fact fact--wide">
            <div class="fact__label">Local checkout</div>
            <div class="fact__value fact__value--path">{stack()?.path ?? 'Not configured'}</div>
          </div>
          <div class="fact">
            <div class="fact__label">Source</div>
            <div class="fact__value">{stack()?.source ?? 'unknown'}</div>
          </div>
          <div class="fact">
            <div class="fact__label">Status</div>
            <div class="fact__value">
              <Badge tone={stack()?.valid ? 'success' : 'error'}>
                {stack()?.valid ? 'Valid' : 'Needs setup'}
              </Badge>
            </div>
          </div>
        </div>
        <Show when={stackErr()}>{(m) => <CliErr text={m()} />}</Show>
        <Show when={pullNote()}>
          {(m) => <Alert tone="success" role="status">{m()}</Alert>}
        </Show>
        <div class="settings__actions">
          <Button variant="obsidian" disabled={pulling() || !stack()?.valid} onClick={() => void runPull()}>
            <Icon name="refresh" size={14} /> {pulling() ? 'Pulling…' : 'Pull latest'}
          </Button>
          <Button onClick={() => void pickStack()}>Pick folder…</Button>
          <Show when={config()?.stackPath}>
            <Button variant="ghost" onClick={() => void clearStackPath()}>Use automatic lookup</Button>
          </Show>
          <Button variant="ghost" onClick={() => setShowSetup(true)}>Open stack setup</Button>
        </div>
        <form
          class="settings__row-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            void saveRepoUrl();
          }}
        >
          <label class="t3field settings__grow">
            <span class="t3field__label">Custom repository URL or owner/repo</span>
            <input
              type="text"
              value={repoDraft()}
              onInput={(ev) => setRepoDraft(ev.currentTarget.value)}
              placeholder="org/stack or https://github.com/org/stack.git"
              autocomplete="off"
              spellcheck={false}
            />
          </label>
          <Button type="submit" size="sm" disabled={savingRepo()}>
            {savingRepo() ? 'Saving…' : 'Save URL'}
          </Button>
        </form>
      </section>

      {/* 2. Scan Roots */}
      <section class="settings__section" aria-labelledby="set-roots">
        <h2 id="set-roots" class="settings__head">Project scan roots</h2>
        <p class="dimtxt">Folders searched when scanning for projects during onboarding.</p>
        <Show
          when={scanRoots().length > 0}
          fallback={<p class="dimtxt">Using default scan roots (stack parent, ~/Projects, ~/dev, ~/code).</p>}
        >
          <ul class="settings__list">
            <For each={scanRoots()}>
              {(root) => (
                <li class="settings__item">
                  <Icon name="folder" size={14} />
                  <span class="settings__item-text mono">{root}</span>
                  <Button size="sm" variant="ghost" onClick={() => void removeScanRoot(root)}>
                    Remove
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <form
          class="settings__row-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            void addScanRoot(newRoot());
          }}
        >
          <input
            type="text"
            class="settings__grow"
            value={newRoot()}
            onInput={(ev) => setNewRoot(ev.currentTarget.value)}
            placeholder="/path/to/projects"
            aria-label="Add scan root path"
            spellcheck={false}
          />
          <Button type="submit" size="sm" disabled={!newRoot().trim()}>Add</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => void pickScanRoot()}>Browse…</Button>
        </form>
      </section>

      {/* 3. CLI Symlink */}
      <section class="settings__section" aria-labelledby="set-cli">
        <h2 id="set-cli" class="settings__head">CLI command</h2>
        <Show when={cliState()} fallback={<p class="dimtxt">Checking CLI status…</p>}>
          {(st) => (
            <>
              <div class="settings__cli-row">
                <Badge tone={st().status === 'linked-ok' ? 'success' : 'warning'}>
                  {st().status === 'linked-ok' ? 'Linked' : st().status}
                </Badge>
                <span class="dimtxt">{cliStatusText(st())}</span>
              </div>
              <div class="settings__actions">
                <Show when={st().status !== 'linked-ok'}>
                  <Button variant="obsidian" size="sm" disabled={cliBusy()} onClick={() => void installCli()}>
                    {cliBusy() ? 'Installing…' : 'Install stack CLI link'}
                  </Button>
                </Show>
                <Button size="sm" variant="ghost" onClick={() => void refreshCli()}>
                  Re-check
                </Button>
              </div>
            </>
          )}
        </Show>
      </section>

      {/* 4. Marketplaces */}
      <section class="settings__section" aria-labelledby="set-mkt">
        <div class="proj-summary__head-row">
          <h2 id="set-mkt" class="settings__head">Marketplaces</h2>
          <div class="proj-summary__head-actions">
            <LinkButton size="sm" variant="ghost" href={href(props.scenario, 'browse', 'marketplaces')}>
              Browse marketplaces
            </LinkButton>
            <Button size="sm" variant="ghost" onClick={() => void resetMarketplaces()}>
              Reset defaults
            </Button>
          </div>
        </div>
        <p class="dimtxt">External Claude Skills marketplaces and shadcn/ui component registries.</p>
        <Show
          when={marketplaces().length > 0}
          fallback={<p class="dimtxt">No marketplaces configured. Add one below or click Reset defaults.</p>}
        >
          <ul class="settings__list">
            <For each={marketplaces()}>
              {(m) => (
                <li class="settings__item">
                  <Badge tone={m.enabled !== false ? 'info' : 'neutral'}>{m.kind}</Badge>
                  <span class="settings__item-name">{m.name}</span>
                  <span class="settings__item-text mono dimtxt">{m.url}</span>
                  <Button size="sm" variant="ghost" onClick={() => void toggleMarketplace(m.url)}>
                    {m.enabled !== false ? 'Disable' : 'Enable'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void removeMarketplace(m.url)}>
                    Remove
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <form
          class="settings__mkt-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            void addMarketplace();
          }}
        >
          <input
            type="text"
            value={mktName()}
            onInput={(ev) => setMktName(ev.currentTarget.value)}
            placeholder="Name (e.g. Community Skills)"
            aria-label="Marketplace name"
          />
          <input
            type="text"
            class="settings__grow"
            value={mktUrl()}
            onInput={(ev) => setMktUrl(ev.currentTarget.value)}
            placeholder="owner/repo or https://.../registry.json"
            aria-label="Marketplace URL"
            spellcheck={false}
          />
          <select
            aria-label="Marketplace kind"
            value={mktKind()}
            onChange={(ev) => setMktKind(ev.currentTarget.value as MarketplaceSource['kind'])}
          >
            <option value="claude-skills">Claude Skills</option>
            <option value="shadcn">shadcn Registry</option>
            <option value="github">GitHub Repo</option>
          </select>
          <Button type="submit" size="sm" disabled={!mktName().trim() || !mktUrl().trim()}>
            Add source
          </Button>
        </form>
      </section>

      {/* 5. T3 Code */}
      <section class="settings__section" aria-labelledby="set-t3">
        <h2 id="set-t3" class="settings__head">T3 Code</h2>
        <div class="settings__cli-row">
          <Badge tone={t3Info()?.t3Available ? 'success' : 'warning'}>
            {t3Info()?.t3Available ? `Connected${t3Info()?.t3Version ? ` (${t3Info()?.t3Version})` : ''}` : 'Not connected'}
          </Badge>
          <Show when={t3Info()?.t3Available}>
            <span class="dimtxt">
              {t3Info()?.registered
                ? `${t3Info()?.threads.length ?? 0} thread(s) · ${t3Info()?.worktrees.length ?? 0} worktree(s)`
                : 'Current project is not registered in T3 Code yet.'}
            </span>
          </Show>
          <Show when={!t3Info()?.t3Available && t3Info()?.t3Error}>
            <span class="dimtxt">{t3Info()?.t3Error}</span>
          </Show>
        </div>
        <div class="settings__actions">
          <Button
            size="sm"
            disabled={t3Loading() || !config()?.project}
            onClick={() => void refreshT3Workspace(config()?.project ?? null)}
          >
            <Icon name="refresh" size={13} /> {t3Loading() ? 'Checking…' : 'Check connection'}
          </Button>
          <Show when={t3Info()?.t3Available && !t3Info()?.registered && config()?.project}>
            <Button size="sm" variant="obsidian" disabled={t3Busy()} onClick={() => void registerT3()}>
              {t3Busy() ? 'Registering…' : 'Register in T3 Code'}
            </Button>
          </Show>
          <Show when={t3Info()?.t3Available && t3Info()?.registered && config()?.project}>
            <Button size="sm" variant="ghost" disabled={t3Busy()} onClick={() => void openT3()}>
              Open in T3 Code <Icon name="arrowUpRight" size={13} />
            </Button>
          </Show>
        </div>
      </section>
    </div>
  );
}
