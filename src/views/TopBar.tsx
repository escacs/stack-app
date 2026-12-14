// The titlebar's two slots. Center: the Project | Browse switcher
// (a link per view; the hash router stays the source of truth). Right: busy
// text, the command-palette button (Cmd/Ctrl+K; `/` stays the catalog
// search), the project | user split pill (each half opens a small menu to
// switch: recents or workers, plus the full onboarding step), the node face
// only when node is broken, and the theme button.
import { placeFixed } from '../menuPlace';
import { For, Show, createSignal, onCleanup } from 'solid-js';
import { attentionCount, busy, chooseProject, chooseWorker, config, node, project, switchProject, switchTargetDir, switchWorker, workerName, workers } from '../store';
import { href, resolveView } from '../router';
import { Icon } from '../icons';
import { mac } from '../commands';
import { openPalette } from '../overlays';
import { t3Info, worktreeLabel } from '../t3';
import { theme, toggleTheme } from '../theme';
import { Badge, IconButton, Kbd, SegmentedNav } from '../ui';
import { Keys } from './Palette';

const leaf = (p: string): string => p.split(/[\\/]+/).filter(Boolean).pop() ?? p;

const VIEWS = [
  { key: 'project', label: 'Project' },
  { key: 'browse', label: 'Browse' },
] as const;

export function ViewSwitch(props: { scenario: string; segs: string[] }) {
  const view = () => resolveView(props.segs);
  return (
    <div class="topbar-center">
      <SegmentedNav
        label="views"
        current={view()}
        items={VIEWS.map((v) => ({
          key: v.key,
          label: v.label,
          href: href(props.scenario, v.key),
          ...(v.key === 'project' && attentionCount() > 0
            ? { badge: attentionCount(), badgeLabel: `Project, ${attentionCount()} ${attentionCount() === 1 ? 'needs' : 'need'} attention` }
            : {}),
        }))}
      />
      <button
        type="button"
        class="omnibar"
        onClick={openPalette}
        aria-label="Search or run command"
        aria-keyshortcuts={mac ? 'Meta+K' : 'Control+K'}
        title={`Search or run command (${mac ? '⌘K' : 'Ctrl+K'})`}
      >
        <span class="omnibar__l">
          <Icon name="search" size={13} />
          <span class="omnibar__placeholder">Search or run command…</span>
        </span>
        <Kbd>{mac ? '⌘K' : 'Ctrl K'}</Kbd>
      </button>
    </div>
  );
}

type MenuKind = 'project' | 'worker' | 'worktree';

export function TitleTools(props: { scenario: string; segs: string[] }) {
  const [open, setOpen] = createSignal<MenuKind | null>(null);
  const [pos, setPos] = createSignal({ top: 0, right: 0 });
  let trigger: HTMLButtonElement | undefined;
  let menu: HTMLDivElement | undefined;

  const onDoc = (ev: PointerEvent) => {
    const t = ev.target as Node;
    if (!menu?.contains(t) && !trigger?.contains(t)) close(false);
  };
  function show(kind: MenuKind, btn: HTMLButtonElement) {
    if (open() === kind) return close(true);
    trigger = btn;
    const r = btn.getBoundingClientRect();
    setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    setOpen(kind);
    document.addEventListener('pointerdown', onDoc, true);
    queueMicrotask(() => {
      if (menu) placeFixed(menu, r);
      items()[0]?.focus();
    });
  }
  function close(refocus: boolean) {
    setOpen(null);
    document.removeEventListener('pointerdown', onDoc, true);
    if (refocus) trigger?.focus();
  }
  onCleanup(() => document.removeEventListener('pointerdown', onDoc, true));

  const items = (): HTMLButtonElement[] => [...(menu?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];
  const onMenuKey = (ev: KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const k = ev.key;
    if (k === 'ArrowDown') list[(i + 1) % list.length]?.focus();
    else if (k === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus();
    else if (k === 'Home') list[0]?.focus();
    else if (k === 'End') list[list.length - 1]?.focus();
    else if (k === 'Escape') close(true);
    else if (k === 'Tab') {
      close(true);
      return;
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
  };
  const recents = () => (config()?.recentProjects ?? []).filter((p) => p !== project()).slice(0, 5);
  const worktrees = () => t3Info()?.worktrees ?? [];
  const currentWorktree = () => worktrees().find((w) => w.isCurrent) ?? null;

  const pick = (fn: () => void) => () => {
    close(false);
    fn();
  };

  return (
    <>
      <Show when={busy()}>
        <span class="busytxt" role="status">
          {busy()}…
        </span>
      </Show>
      <Show when={node()?.ok === false}>
        <Badge tone="error" title={node()?.error ?? 'node missing'}>
          node missing
        </Badge>
      </Show>
      <Show when={currentWorktree()}>
        {(wt) => (
          <button
            type="button"
            class="wtpill"
            title={worktrees().length > 1 ? `Active worktree: ${wt().path} (click to switch)` : wt().path}
            aria-haspopup={worktrees().length > 1 ? 'menu' : undefined}
            aria-expanded={worktrees().length > 1 ? open() === 'worktree' : undefined}
            disabled={worktrees().length <= 1}
            onClick={(e) => {
              if (worktrees().length > 1) show('worktree', e.currentTarget);
            }}
          >
            <Icon name="branch" size={12} />
            <span class="wtpill__label">{wt().branch ?? (wt().detached ? 'detached' : worktreeLabel(wt()))}</span>
          </button>
        )}
      </Show>
      <Show when={config()}>
        <div class="sa-split-pill" role="group" aria-label="project and user">
          <button
            type="button"
            class="sa-split-pill__segment sa-split-pill__segment--left"
            title={project() ?? 'choose a project'}
            aria-haspopup="menu"
            aria-expanded={open() === 'project'}
            onClick={(e) => show('project', e.currentTarget)}
          >
            <span class="sa-split-pill__icon" aria-hidden="true">
              <Icon name="folder" size={12} />
            </span>
            <span class="sa-split-pill__label">{project() ? leaf(project() as string) : 'project'}</span>
          </button>
          <span class="sa-split-pill__divider" aria-hidden="true" />
          <button
            type="button"
            class="sa-split-pill__segment sa-split-pill__segment--right"
            title="switch worker"
            aria-haspopup="menu"
            aria-expanded={open() === 'worker'}
            onClick={(e) => show('worker', e.currentTarget)}
          >
            <span class="sa-split-pill__icon" aria-hidden="true">
              <Icon name="user" size={12} />
            </span>
            <span class="sa-split-pill__label">{workerName() ?? 'who'}</span>
          </button>
        </div>
      </Show>
      <IconButton
        class="sa-icon-button--sm"
        variant="ghost"
        label="Settings"
        onClick={() => {
          location.hash = href(props.scenario, 'settings');
        }}
      >
        <Icon name="settings" size={14} />
      </IconButton>
      <IconButton class="sa-icon-button--sm" variant="ghost" label="Toggle theme" onClick={toggleTheme}>
        <Icon name={theme() === 'dark' ? 'moon' : 'sun'} size={14} />
      </IconButton>
      <Show when={open()}>
        <div
          ref={menu}
          class="pillmenu"
          role="menu"
          aria-label={open() === 'project' ? 'project' : open() === 'worktree' ? 'worktree' : 'worker'}
          style={{ top: `${pos().top}px`, right: `${pos().right}px` }}
          onKeyDown={onMenuKey}
        >
          <Show when={open() === 'worktree'}>
            <p class="pillmenu__cur">Active worktree</p>
            <For each={worktrees()}>
              {(w) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={w.isCurrent}
                  class="pillmenu__item"
                  title={w.path}
                  onClick={pick(() => !w.isCurrent && void switchTargetDir(w.path))}
                >
                  <Icon name={w.isCurrent ? 'check' : 'branch'} size={14} />
                  <span class="pillmenu__label">{w.branch ?? (w.detached ? 'detached' : worktreeLabel(w))}</span>
                </button>
              )}
            </For>
          </Show>
          <Show when={open() === 'project'}>
            <p class="pillmenu__cur" title={project() ?? ''}>{project() ?? 'No project open'}</p>
            <For each={recents()}>
              {(p) => (
                <button type="button" role="menuitem" class="pillmenu__item" title={p} onClick={pick(() => void chooseProject(p))}>
                  <Icon name="folder" size={14} />
                  <span class="pillmenu__label">{leaf(p)}</span>
                  <span class="pillmenu__meta">{p.split(/[\\/]+/).filter(Boolean).slice(-3, -1).join('/')}</span>
                </button>
              )}
            </For>
            <div class="pillmenu__sep" role="separator" />
            <button type="button" role="menuitem" class="pillmenu__item" onClick={pick(switchProject)}>
              <Icon name="search" size={14} />
              <span class="pillmenu__label">Switch project…</span>
              <Keys combo={{ mod: true, key: 'o' }} />
            </button>
          </Show>
          <Show when={open() === 'worker'}>
            <p class="pillmenu__cur">Working as <strong>{workerName() ?? 'nobody'}</strong></p>
            <For each={workers()}>
              {(w) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={w.name === workerName()}
                  class="pillmenu__item"
                  onClick={pick(() => w.name !== workerName() && void chooseWorker(w.name))}
                >
                  <Icon name={w.name === workerName() ? 'check' : 'user'} size={14} />
                  <span class="pillmenu__label">{w.name}</span>
                </button>
              )}
            </For>
            <div class="pillmenu__sep" role="separator" />
            <button type="button" role="menuitem" class="pillmenu__item" onClick={pick(switchWorker)}>
              <Icon name="search" size={14} />
              <span class="pillmenu__label">Switch worker…</span>
              <Keys combo={{ mod: true, shift: true, key: 'o' }} />
            </button>
          </Show>
        </div>
      </Show>
    </>
  );
}
