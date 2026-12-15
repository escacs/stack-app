// Context-aware sidebar:
// - Project: Tracked imports (Summary + imported entries + overflow menu)
// - Browse: Catalog kinds (All entries + kinds + Presets when present)
// - Stack Repo (#/repo): Catalog, Changes (live count), Marketplaces, Permissions
// - Settings (#/settings): Section navigation (Account, Stack repository, Appearance, Integrations, Advanced)
// Redundant Worktrees / Active worktree blocks and duplicate Settings footer links are removed.
import { placeFixed } from '../menuPlace';
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { WorktreeInfo } from '../bridge';
import { KINDS, countUpdates, hasMissing, kindOf, pluralOf, rowState, rowTone, rowWord } from '../parse';
import { href, resolveView } from '../router';
import { appVersion, attentionCount, authInfo, config, lock, stack } from '../store';
import { mac } from '../commands';
import { formatShortcut, shortcuts } from '../shortcuts';
import { catalogEntries, catalogQuery, catalogScope, ensureCatalog, kindCount } from '../catalog';
import { countByKind } from '../browseList';
import { ensurePresets, presetCount, presetsState } from '../presets';
import { scoreEntries } from '../site';
import { t3Info } from '../t3';
import { Icon, type IconName } from '../icons';
import { roving } from '../roving';
import { NavItem, Well } from '../ui';
import { LABEL } from '../vocab';
import { Updates } from './Updates';
import { lockedWorktrees, runSyncAllWorktrees, syncing } from '../worktreeSync';
import { actionFor, isRunning } from '../actions';
import { SETTINGS_SECTIONS } from './Settings';
import { resolveRepoTab } from './RepoManage';
import { canManageRepo } from './Home';
import { changeCount } from '../repoSync';

const runAction = (id: string): void => {
  actionFor(id)?.run();
};

export type OverflowItem = {
  key: string;
  label: string;
  title?: string;
  danger?: boolean;
  onPick: () => void;
};

export function OverflowMenu(props: { disabled?: boolean; items: () => OverflowItem[]; label?: string }) {
  const [open, setOpen] = createSignal(false);
  const [pos, setPos] = createSignal({ top: 0, right: 0 });
  let btn: HTMLButtonElement | undefined;
  let menu: HTMLDivElement | undefined;
  const label = () => props.label ?? 'More actions';
  const onDoc = (ev: PointerEvent) => {
    const t = ev.target as Node;
    if (!menu?.contains(t) && !btn?.contains(t)) close();
  };
  const onKey = (ev: KeyboardEvent) => {
    if (open() && ev.key === 'Escape') {
      ev.stopPropagation();
      close();
      btn?.focus();
    }
  };
  function close(): void {
    setOpen(false);
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocus, true);
  }
  const onFocus = (ev: FocusEvent) => {
    const t = ev.target as Node;
    if (!menu?.contains(t) && !btn?.contains(t)) close();
  };
  function show(): void {
    if (props.disabled || !props.items().length) return;
    const r = btn?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: r.bottom + 8, right: window.innerWidth - r.right });
    setOpen(true);
    queueMicrotask(() => menu && placeFixed(menu, r));
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus, true);
  }
  onCleanup(() => {
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocus, true);
  });
  return (
    <>
      <button
        type="button"
        class="sa-button sa-button--ghost sa-button--md ovmenu__btn"
        title={label()}
        aria-label={label()}
        aria-haspopup="menu"
        aria-expanded={open()}
        disabled={props.disabled}
        ref={btn}
        onClick={() => (open() ? close() : show())}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      <Show when={open()}>
        <div
          ref={menu}
          class="pillmenu"
          role="menu"
          aria-label={label()}
          style={{ top: `${pos().top}px`, right: `${pos().right}px` }}
          onKeyDown={(ev) => {
            if (ev.key === 'Escape') {
              close();
              btn?.focus();
            }
          }}
        >
          <For each={props.items()}>
            {(it) => (
              <button
                type="button"
                role="menuitem"
                class="pillmenu__item"
                data-danger={it.danger ? '' : undefined}
                title={it.title}
                onClick={() => {
                  close();
                  btn?.focus();
                  it.onPick();
                }}
              >
                <span class="pillmenu__label">{it.label}</span>
              </button>
            )}
          </For>
        </div>
      </Show>
    </>
  );
}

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

function stackTip(): string {
  const s = stack();
  if (!s?.path) return 'stack checkout not found';
  return `stack ${s.path} (${s.source})`;
}

export default function Sidebar(props: { scenario: string; segs: string[]; collapsed?: boolean; onToggle?: () => void }) {
  const [activeSettingsSection, setActiveSettingsSection] = createSignal<string>(SETTINGS_SECTIONS[0].id);

  const view = () => resolveView(props.segs);
  const onBrowse = () => view() === 'browse';
  const onProject = () => view() === 'project';
  const onRepo = () => view() === 'repo';
  const onSettings = () => view() === 'settings';

  const kinds = () => {
    const have = new Set(catalogEntries().map((e) => e.kind));
    const rest = KINDS.filter((k) => !LEAD.includes(k) && have.has(k));
    return [...LEAD, ...rest];
  };
  const curKind = () => (props.segs[0] === 'browse' ? (catalogScope() ?? props.segs[1] ?? '') : '');
  const searching = () => onBrowse() && catalogQuery().trim().length > 0;
  const matchCounts = createMemo(() => (searching() ? countByKind(scoreEntries(catalogEntries(), catalogQuery())) : new Map<string, number>()));
  const loaded = () => catalogEntries().length > 0;
  const kindMeta = (k: string): string | undefined => (loaded() ? String(searching() ? matchCounts().get(k) ?? 0 : kindCount(k)) : undefined);
  const allMeta = (): string | undefined => (loaded() ? String(searching() ? [...matchCounts().values()].reduce((a, b) => a + b, 0) : catalogEntries().length) : undefined);

  const worktrees = (): WorktreeInfo[] => t3Info()?.worktrees ?? [];
  const curImport = () => (props.segs[0] === 'project' || props.segs[0] === 'installed' ? props.segs.slice(1).join('/') : '');
  const repoTab = () => resolveRepoTab(props.segs);

  createEffect(() => {
    if (stack()?.valid) {
      void ensureCatalog(config());
      void ensurePresets(config());
    }
  });

  const projectOverflow = (): OverflowItem[] => {
    const items: OverflowItem[] = [];
    if (countUpdates(lock().rows) > 0)
      items.push({
        key: 'update all',
        label: 'Update all',
        title: 'Brings the stack\u2019s changes into every import that has an update waiting',
        onPick: () => runAction('update-all'),
      });
    if (hasMissing(lock().rows))
      items.push({
        key: 'sync',
        label: LABEL.restoreFiles,
        title: 'Restores imported files that are missing, from stack.toml; edits are never touched',
        onPick: () => runAction('sync-missing'),
      });
    if (lockedWorktrees() > 0 && worktrees().length > 1)
      items.push({
        key: 'sync worktrees',
        label: 'Sync all worktrees',
        title: 'Sync missing imports across every worktree that holds a lock entry',
        onPick: () => void runSyncAllWorktrees(),
      });
    items.push({
      key: 'adopt',
      label: 'Adopt a folder…',
      title: 'Pick a folder in this project to adopt: the entry is inferred from the folder name',
      onPick: () => runAction('adopt-folder'),
    });
    return items;
  };

  function jumpToSection(id: string): void {
    setActiveSettingsSection(id);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const toggleHint = () => formatShortcut(shortcuts().sidebar, mac);

  return (
    <aside
      class="sa-shell__sidebar"
      data-collapsed={props.collapsed ? '' : undefined}
      aria-label={
        props.collapsed
          ? 'Navigation rail'
          : onBrowse()
            ? 'Catalog kinds'
            : onProject()
              ? 'Tracked imports'
              : onRepo()
                ? 'Stack repository'
                : 'Settings sections'
      }
    >
      <Show
        when={!props.collapsed}
        fallback={
          <div class="sidebar-rail" role="navigation" aria-label="Primary navigation">
            <div class="sidebar-rail__top">
              <button
                type="button"
                class="sidebar-rail__btn sidebar-rail__toggle"
                onClick={() => props.onToggle?.()}
                aria-label="Expand sidebar"
                aria-expanded={false}
                title={`Expand sidebar (${toggleHint()})`}
              >
                <Icon name="sidebar" size={16} />
              </button>
              <a
                class="sidebar-rail__btn"
                href={href(props.scenario, 'home')}
                title="Home"
                aria-label="Home"
              >
                <Icon name="home" size={16} />
              </a>
              <a
                class="sidebar-rail__btn"
                data-active={onProject() ? '' : undefined}
                aria-current={onProject() ? 'page' : undefined}
                href={href(props.scenario, 'project')}
                title={attentionCount() > 0 ? `Project (${attentionCount()} need attention)` : 'Project'}
                aria-label={attentionCount() > 0 ? `Project, ${attentionCount()} need attention` : 'Project'}
              >
                <Icon name="folder" size={16} />
                <Show when={attentionCount() > 0}>
                  <span class="sidebar-rail__dot" aria-hidden="true" />
                </Show>
              </a>
              <a
                class="sidebar-rail__btn"
                data-active={onBrowse() ? '' : undefined}
                aria-current={onBrowse() ? 'page' : undefined}
                href={href(props.scenario, 'browse')}
                title="Browse"
                aria-label="Browse"
              >
                <Icon name="layers" size={16} />
              </a>
              <Show when={canManageRepo(authInfo())}>
                <a
                  class="sidebar-rail__btn"
                  data-active={onRepo() ? '' : undefined}
                  aria-current={onRepo() ? 'page' : undefined}
                  href={href(props.scenario, 'repo')}
                  title="Stack repository"
                  aria-label="Stack repository"
                >
                  <Icon name="shield" size={16} />
                </a>
              </Show>
            </div>
            <div class="sidebar-rail__bottom">
              <a
                class="sidebar-rail__btn"
                data-active={onSettings() ? '' : undefined}
                aria-current={onSettings() ? 'page' : undefined}
                href={href(props.scenario, 'settings')}
                title="Settings"
                aria-label="Settings"
              >
                <Icon name="settings" size={16} />
              </a>
            </div>
          </div>
        }
      >
        <div class="sidebar-rail-head">
          <button
            type="button"
            class="sidebar-rail__toggle sidebar-rail__toggle--inline"
            onClick={() => props.onToggle?.()}
            aria-label="Collapse sidebar"
            aria-expanded={true}
            title={`Collapse sidebar (${toggleHint()})`}
          >
            <Icon name="sidebar" size={15} />
          </button>
        </div>

        <div class="sa-shell__sidebar-body">
          <Switch>
            <Match when={onBrowse()}>
              <section class="navgroup" aria-labelledby="ng-kinds" ref={roving}>
                <h2 class="navgroup__head" id="ng-kinds">
                  <span>Catalog</span>
                </h2>
                <div class="navgroup__list">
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
                </div>
              </section>
            </Match>

            <Match when={onProject()}>
              <section class="navgroup" aria-labelledby="ng-imp" ref={roving}>
                <h2 class="navgroup__head" id="ng-imp">
                  <span>Tracked imports</span>
                  <span class="num">{lock().rows.length}</span>
                  <OverflowMenu
                    disabled={syncing() || isRunning('update-all') || isRunning('sync-missing')}
                    label="Project actions"
                    items={projectOverflow}
                  />
                </h2>
                <div class="navgroup__list">
                  <NavItem
                    label="Summary"
                    icon={<Icon name="compass" size={15} />}
                    state={curImport() === '' && onProject() ? 'selected' : 'default'}
                    href={href(props.scenario, 'project')}
                    title="Project summary: what needs attention and project-level actions"
                  />
                  <For each={lock().rows}>
                    {(r) => {
                      const st = () => rowState(r);
                      return (
                        <NavItem
                          label={r.id}
                          icon={<Icon name={KIND_ICON[kindOf(r.id)] ?? 'list'} size={15} />}
                          tone={rowTone(st())}
                          meta={rowWord(st())}
                          state={curImport() === r.id ? 'selected' : 'default'}
                          href={href(props.scenario, 'project', ...r.id.split('/'))}
                          title={r.path}
                        />
                      );
                    }}
                  </For>
                </div>
              </section>
            </Match>

            <Match when={onRepo()}>
              <section class="navgroup" aria-labelledby="ng-repo" ref={roving}>
                <h2 class="navgroup__head" id="ng-repo">
                  <span>Stack repository</span>
                </h2>
                <div class="navgroup__list">
                  <NavItem
                    label="Catalog"
                    icon={<Icon name="layers" size={15} />}
                    meta={loaded() ? String(catalogEntries().length) : undefined}
                    state={repoTab() === 'catalog' ? 'selected' : 'default'}
                    href={href(props.scenario, 'repo', 'catalog')}
                  />
                  <NavItem
                    label="Changes"
                    icon={<Icon name="edit" size={15} />}
                    meta={changeCount() > 0 ? String(changeCount()) : undefined}
                    state={repoTab() === 'changes' ? 'selected' : 'default'}
                    href={href(props.scenario, 'repo', 'changes')}
                    title="Uncommitted edits and the pull request composer"
                  />
                  <NavItem
                    label="Marketplaces"
                    icon={<Icon name="globe" size={15} />}
                    state={repoTab() === 'marketplaces' ? 'selected' : 'default'}
                    href={href(props.scenario, 'repo', 'marketplaces')}
                  />
                  <NavItem
                    label="Permissions"
                    icon={<Icon name="shield" size={15} />}
                    state={repoTab() === 'access' ? 'selected' : 'default'}
                    href={href(props.scenario, 'repo', 'access')}
                  />
                </div>
              </section>
            </Match>

            <Match when={onSettings()}>
              <section class="navgroup" aria-labelledby="ng-settings" ref={roving}>
                <h2 class="navgroup__head" id="ng-settings">
                  <span>Settings</span>
                </h2>
                <div class="navgroup__list">
                  <For each={SETTINGS_SECTIONS}>
                    {(sec) => (
                      <NavItem
                        label={sec.label}
                        icon={<Icon name={sec.icon} size={15} />}
                        state={activeSettingsSection() === sec.id ? 'selected' : 'default'}
                        onClick={() => jumpToSection(sec.id)}
                      />
                    )}
                  </For>
                </div>
              </section>
            </Match>
          </Switch>
        </div>

        <div class="sa-shell__sidebar-footer">
          <Well variant="footer" class="footcard">
            <Updates version={appVersion()} tip={stackTip()} />
          </Well>
        </div>
      </Show>
    </aside>
  );
}
