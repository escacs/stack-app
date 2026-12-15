// The titlebar's two slots.
// Center: ONLY the clean Project | Browse segmented switcher inside a project
// (#/project, #/browse); completely empty on Home, Settings, and Stack Repo.
// Right: busy indicator, node-missing badge, compact worktree pill + project
// picker (only inside a project), the stack repo chrome (branch, Pull N, open
// PR; only in Stack repo), and the clean avatar/account menu button.
import { placeFixed } from '../menuPlace';
import { For, Show, createEffect, createSignal, onCleanup } from 'solid-js';
import {
  attentionCount,
  authInfo,
  busy,
  chooseProject,
  chooseWorker,
  config,
  node,
  project,
  switchProject,
  switchTargetDir,
  switchWorker,
  workerName,
  workers,
} from '../store';
import { href, resolveView } from '../router';
import { Icon } from '../icons';
import { openPalette } from '../overlays';
import { parseBinding, shortcuts } from '../shortcuts';
import { t3Info, worktreeLabel } from '../t3';
import { theme, toggleTheme } from '../theme';
import { SegmentedNav } from '../ui';
import { Keys } from './Palette';
import { canManageRepo, roleLabel } from './Home';
import { prStatusText, pullRepo, repoPulling, repoSync } from '../repoSync';

/** `stack/vikas/add-pdf-tags` → `…/add-pdf-tags` once it would crowd the toolbar. */
function shortBranch(b: string): string {
  if (b.length <= 24) return b;
  const leaf = b.split('/').pop() ?? b;
  return leaf.length <= 22 ? `…/${leaf}` : `${leaf.slice(0, 21)}…`;
}

/** Branch, `Pull N` when origin is ahead, and the branch's open PR: the Stack repo's git state, native-toolbar style. */
function RepoChrome() {
  return (
    <Show when={repoSync()}>
      {(st) => (
        <div class="repochrome">
          <span class="repochrome__branch" title={`On branch ${st().branch}`}>
            <Icon name="branch" size={12} />
            <span class="mono">{shortBranch(st().branch)}</span>
          </span>
          <Show when={st().behind > 0}>
            <button
              type="button"
              class="repochrome__btn"
              disabled={repoPulling()}
              title={`Pull ${st().behind} new ${st().behind === 1 ? 'commit' : 'commits'} from origin`}
              onClick={() => void pullRepo()}
            >
              <Icon name="download" size={12} />
              {repoPulling() ? 'Pulling…' : `Pull ${st().behind}`}
            </button>
          </Show>
          <Show when={st().currentPr}>
            {(pr) => (
              <a
                class="repochrome__pr"
                href={pr().url}
                target="_blank"
                rel="noopener noreferrer"
                data-checks={pr().checksState}
                title={[`#${pr().number} ${pr().title}`, prStatusText(pr()), 'Open on GitHub'].filter(Boolean).join('\n')}
              >
                <span class="repochrome__dot" aria-hidden="true" />#{pr().number}
              </a>
            )}
          </Show>
        </div>
      )}
    </Show>
  );
}

const leaf = (p: string): string => p.split(/[\\/]+/).filter(Boolean).pop() ?? p;

const PROJECT_VIEWS = [
  { key: 'project', label: 'Project' },
  { key: 'browse', label: 'Browse' },
] as const;

export function ViewSwitch(props: { scenario: string; segs: string[] }) {
  const view = () => resolveView(props.segs);
  const inProjectContext = () => view() === 'project' || view() === 'browse';

  return (
    <Show when={inProjectContext()}>
      <div class="topbar-center">
        <SegmentedNav
          label="views"
          current={view()}
          items={PROJECT_VIEWS.map((v) => ({
            key: v.key,
            label: v.label,
            href: href(props.scenario, v.key),
            ...(v.key === 'project' && attentionCount() > 0
              ? { badge: attentionCount(), badgeLabel: `Project, ${attentionCount()} ${attentionCount() === 1 ? 'needs' : 'need'} attention` }
              : {}),
          }))}
        />
      </div>
    </Show>
  );
}

type MenuKind = 'project' | 'user' | 'worktree';

export function TitleTools(props: { scenario: string; segs: string[] }) {
  const [open, setOpen] = createSignal<MenuKind | null>(null);
  const [pos, setPos] = createSignal({ top: 0, right: 0 });
  const [avatarFailed, setAvatarFailed] = createSignal(false);
  createEffect(() => {
    // Reset image error state whenever the synced avatar URL updates.
    authInfo()?.avatarUrl;
    setAvatarFailed(false);
  });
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

  const view = () => resolveView(props.segs);
  const inProjectContext = () => view() === 'project' || view() === 'browse';
  const recents = () => (config()?.recentProjects ?? []).filter((p) => p !== project()).slice(0, 5);
  const worktrees = () => t3Info()?.worktrees ?? [];
  const currentWorktree = () => worktrees().find((w) => w.isCurrent) ?? null;

  const userInitial = () => {
    const name = authInfo()?.login || workerName();
    return name ? name.slice(0, 1).toUpperCase() : null;
  };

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
        <span class="topbar-warn" title={node()?.error ?? 'node missing'}>
          node missing
        </span>
      </Show>
      <Show when={inProjectContext() && currentWorktree()}>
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
      <Show when={inProjectContext() && config()}>
        <button
          type="button"
          class="projpill"
          title={project() ?? 'Choose a project'}
          aria-haspopup="menu"
          aria-expanded={open() === 'project'}
          onClick={(e) => show('project', e.currentTarget)}
        >
          <Icon name="folder" size={12} />
          <span class="projpill__label">{project() ? leaf(project() as string) : 'Project'}</span>
          <Icon name="chevronDown" size={11} class="projpill__caret" />
        </button>
      </Show>
      <Show when={view() === 'repo'}>
        <RepoChrome />
      </Show>
      <a
        href={href(props.scenario, 'settings')}
        class="topbar-icon-btn"
        aria-label="Settings"
        aria-current={view() === 'settings' ? 'page' : undefined}
        data-active={view() === 'settings' ? '' : undefined}
        title="Settings"
      >
        <Icon name="settings" size={14} />
      </a>
      <button
        type="button"
        class="avatar-btn"
        aria-label="Account and menu"
        aria-haspopup="menu"
        aria-expanded={open() === 'user'}
        title={authInfo()?.login ? `@${authInfo()?.login}` : authInfo()?.name ?? workerName() ?? 'Account'}
        onClick={(e) => show('user', e.currentTarget)}
      >
        <Show
          when={authInfo()?.avatarUrl && !avatarFailed()}
          fallback={
            <Show when={userInitial()} fallback={<Icon name="user" size={13} />}>
              {(ch) => <span class="avatar-btn__initial">{ch()}</span>}
            </Show>
          }
        >
          <img
            class="avatar-btn__img"
            src={authInfo()?.avatarUrl ?? ''}
            alt=""
            draggable={false}
            referrerpolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
          />
        </Show>
      </button>

      <Show when={open()}>
        <div
          ref={menu}
          class="pillmenu"
          role="menu"
          aria-label={open() === 'project' ? 'project' : open() === 'worktree' ? 'worktree' : 'account'}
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

          <Show when={open() === 'user'}>
            <p class="pillmenu__cur">
              <Show when={authInfo()?.login} fallback={<span>{workerName() ? `Worker: ${workerName()}` : 'Stack'}</span>}>
                <strong>@{authInfo()?.login}</strong> · {roleLabel(authInfo()?.role)}
              </Show>
            </p>
            <button
              type="button"
              role="menuitem"
              class="pillmenu__item"
              onClick={pick(openPalette)}
            >
              <Icon name="command" size={14} />
              <span class="pillmenu__label">Command palette</span>
              <Show when={parseBinding(shortcuts().palette)}>
                {(c) => <Keys combo={c()} />}
              </Show>
            </button>
            <button
              type="button"
              role="menuitem"
              class="pillmenu__item"
              onClick={pick(() => {
                location.hash = href(props.scenario, 'home');
              })}
            >
              <Icon name="home" size={14} />
              <span class="pillmenu__label">Home</span>
            </button>
            <Show when={canManageRepo(authInfo())}>
              <button
                type="button"
                role="menuitem"
                class="pillmenu__item"
                onClick={pick(() => {
                  location.hash = href(props.scenario, 'repo');
                })}
              >
                <Icon name="shield" size={14} />
                <span class="pillmenu__label">Manage stack repo</span>
              </button>
            </Show>
            <button
              type="button"
              role="menuitem"
              class="pillmenu__item"
              onClick={pick(() => {
                location.hash = href(props.scenario, 'settings');
              })}
            >
              <Icon name="settings" size={14} />
              <span class="pillmenu__label">Settings</span>
              <Keys combo={{ mod: true, key: ',' }} />
            </button>
            <button type="button" role="menuitem" class="pillmenu__item" onClick={pick(toggleTheme)}>
              <Icon name={theme() === 'dark' ? 'sun' : 'moon'} size={14} />
              <span class="pillmenu__label">{theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}</span>
            </button>
            <Show when={workers().length > 0}>
              <div class="pillmenu__sep" role="separator" />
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
              <button type="button" role="menuitem" class="pillmenu__item" onClick={pick(switchWorker)}>
                <Icon name="search" size={14} />
                <span class="pillmenu__label">Switch worker…</span>
                <Keys combo={{ mod: true, shift: true, key: 'o' }} />
              </button>
            </Show>
          </Show>
        </div>
      </Show>
    </>
  );
}
