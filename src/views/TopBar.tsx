// The header's three slots (see TitleBar for the frame). The header is the
// same on every working screen; only the active tab and the status text
// change.
// - ScopeSwitcher: `project · worktree ▾`, one neutral control for the open
//   project, recent projects, worktrees and Switch project… (⌘O).
// - Destinations: Project | Browse | Marketplaces | Repo text tabs; Project
//   carries a count badge when imports need attention. Home and Settings are
//   reached by the brand and the gear, so no tab is lit there.
// - HeaderTools: a status slot (the running op, or "node missing"), the
//   Settings gear, and the account menu (identity, command palette, workers,
//   and Install update… when one is ready). Theme and Home are not in it:
//   each already has one home (Settings › General, the brand).
import { placeFixed } from '../menuPlace';
import { For, Show, createEffect, createSignal, onCleanup } from 'solid-js';
import { Portal } from 'solid-js/web';
import {
  activeRemote,
  appUpdate,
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
  unlistProject,
  workerName,
  workers,
} from '../store';
import { remoteMeta, remoteProjectKey, remoteProjectName, remoteWhere, remotesOf } from '../remotes';
import { pushToast } from '../toast';
import { DESTINATIONS, destinationOf, href, resolveView, type Destination } from '../router';
import { Icon } from '../icons';
import { openPalette } from '../overlays';
import { parseBinding, shortcuts } from '../shortcuts';
import { t3Info, worktreeLabel } from '../t3';
import { rovingGroup } from '../roving';
import { roleLabel } from '../repoAccess';
import { Keys } from '../ui';
import { slideIndicator, usePresence } from '../motion';
import { preloadView } from '../App';

const leaf = (p: string): string => p.split(/[\\/]+/).filter(Boolean).pop() ?? p;
const tildify = (p: string): string => p.replace(/^\/(?:home|Users)\/[^/]+/, '~');

const DEST_LABEL: Record<Destination, string> = {
  project: 'Project',
  browse: 'Browse',
  marketplaces: 'Marketplaces',
  repo: 'Repo',
};

/** Menus share one keyboard model: arrows move, Home/End jump, Esc/Tab close. */
function useMenu() {
  const [open, setOpen] = createSignal(false);
  const pres = usePresence(open);
  const [pos, setPos] = createSignal({ top: 0, left: 0, right: 0 });
  let trigger: HTMLButtonElement | undefined;
  let menu: HTMLDivElement | undefined;
  const items = (): HTMLElement[] => [...(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
  const onDoc = (ev: PointerEvent) => {
    const t = ev.target as Node;
    if (!menu?.contains(t) && !trigger?.contains(t)) close(false);
  };
  function close(refocus: boolean) {
    setOpen(false);
    document.removeEventListener('pointerdown', onDoc, true);
    if (refocus) trigger?.focus();
  }
  function show(btn: HTMLButtonElement) {
    if (open()) return close(true);
    trigger = btn;
    const r = btn.getBoundingClientRect();
    const align = r.left + r.width / 2 < window.innerWidth / 2 ? 'start' : 'end';
    setPos({ top: r.bottom + 4, left: r.left, right: Math.max(8, window.innerWidth - r.right) });
    setOpen(true);
    document.addEventListener('pointerdown', onDoc, true);
    queueMicrotask(() => {
      if (menu) placeFixed(menu, r, 4, align);
      items()[0]?.focus();
    });
  }
  onCleanup(() => document.removeEventListener('pointerdown', onDoc, true));
  const onKey = (ev: KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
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
  const pick = (fn: () => void) => () => {
    close(false);
    fn();
  };
  return { open, mounted: pres.mounted, leaving: pres.leaving, pos, show, close, onKey, pick, setMenu: (el: HTMLDivElement) => (menu = el) };
}

/** `my-app · main ▾` (or `my-app · devbox ▾` for a remote project): the open project and worktree, and the way to switch either. */
export function ScopeSwitcher() {
  const m = useMenu();
  const remote = () => activeRemote();
  const recents = () => (config()?.recentProjects ?? []).filter((p) => p !== project() && !p.startsWith('remote:')).slice(0, 5);
  const otherRemotes = () => remotesOf(config()).filter((r) => remoteProjectKey(r.id) !== project());
  const worktrees = () => (remote() ? [] : (t3Info()?.worktrees ?? []));
  const current = () => worktrees().find((w) => w.isCurrent) ?? null;
  const wtName = (w: NonNullable<ReturnType<typeof current>>) => w.branch ?? (w.detached ? 'detached' : worktreeLabel(w));
  const scopeTitle = () => {
    const r = remote();
    if (r) return `${remoteProjectName(r)} · ${remoteMeta(r)}`;
    return project() ? `${project()}${current() ? `\nWorktree: ${current()?.path}` : ''}` : 'Open a project folder';
  };

  return (
    <>
      <button
        type="button"
        class="scopepill"
        title={scopeTitle()}
        aria-haspopup="menu"
        aria-expanded={m.open()}
        onClick={(e) => (project() ? m.show(e.currentTarget) : switchProject())}
      >
        <Show when={project()} fallback={<span class="scopepill__label">Open project…</span>}>
          <Show when={remote()} fallback={<span class="scopepill__label">{leaf(project() as string)}</span>}>
            {(r) => (
              <>
                <Icon name="server" size={12} class="scopepill__caret" />
                <span class="scopepill__label">{remoteProjectName(r())}</span>
                <Show when={r().host && r().host !== remoteProjectName(r())}>
                  <span class="scopepill__sep" aria-hidden="true">·</span>
                  <span class="scopepill__wt">{r().host}</span>
                </Show>
              </>
            )}
          </Show>
          <Show when={!remote() && current() && worktrees().length > 1}>
            <span class="scopepill__sep" aria-hidden="true">·</span>
            <span class="scopepill__wt">{wtName(current() as NonNullable<ReturnType<typeof current>>)}</span>
          </Show>
          <Icon name="chevronDown" size={11} class="scopepill__caret" />
        </Show>
      </button>
      <Show when={m.mounted()}>
        <Portal>
        <div
          ref={m.setMenu}
          class="pillmenu"
          role="menu"
          aria-label="Project and worktree"
          data-leaving={m.leaving() ? '' : undefined}
          style={{ top: `${m.pos().top}px`, left: `${m.pos().left}px` }}
          onKeyDown={m.onKey}
        >
          <p class="pillmenu__cur mono" title={remote() ? remoteWhere(remote()!) : (project() ?? '')}>
            {remote() ? remoteWhere(remote()!) : (project() ? tildify(project() as string) : 'No project open')}
          </p>
          <Show when={worktrees().length > 1}>
            <p class="pillmenu__group">Worktrees</p>
            <For each={worktrees()}>
              {(w) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={w.isCurrent}
                  class="pillmenu__item"
                  title={w.path}
                  onClick={m.pick(() => !w.isCurrent && void switchTargetDir(w.path))}
                >
                  <Icon name={w.isCurrent ? 'check' : 'branch'} size={14} />
                  <span class="pillmenu__label">{wtName(w)}</span>
                </button>
              )}
            </For>
            <div class="pillmenu__sep" role="separator" />
          </Show>
          <Show when={recents().length || otherRemotes().length}>
            <p class="pillmenu__group">Projects</p>
            <For each={recents()}>
              {(p) => (
                <div class="pillmenu__row">
                  <button type="button" role="menuitem" class="pillmenu__item" title={p} onClick={m.pick(() => void chooseProject(p))}>
                    <Icon name="folder" size={14} />
                    <span class="pillmenu__label">{leaf(p)}</span>
                    <span class="pillmenu__meta">{p.split(/[\\/]+/).filter(Boolean).slice(-3, -1).join('/')}</span>
                  </button>
                  <button
                    type="button"
                    class="pillmenu__x"
                    tabindex="-1"
                    aria-label={`Unlist ${leaf(p)}`}
                    title="Unlist: remove from recent projects (files on disk stay)"
                    onClick={() => void unlistWithToast(p)}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </div>
              )}
            </For>
            <For each={otherRemotes()}>
              {(r) => (
                <button
                  type="button"
                  role="menuitem"
                  class="pillmenu__item"
                  title={remoteMeta(r)}
                  onClick={m.pick(() => void chooseProject(remoteProjectKey(r.id)))}
                >
                  <Icon name="server" size={14} />
                  <span class="pillmenu__label">{remoteProjectName(r)}</span>
                  <span class="pillmenu__meta">{r.host}</span>
                </button>
              )}
            </For>
            <div class="pillmenu__sep" role="separator" />
          </Show>
          <button type="button" role="menuitem" class="pillmenu__item" onClick={m.pick(switchProject)}>
            <Icon name="search" size={14} />
            <span class="pillmenu__label">Switch project…</span>
            <Keys combo={{ mod: true, key: 'o' }} />
          </button>
        </div>
        </Portal>
      </Show>
    </>
  );
}

/** Unlist a recent project and say so; nothing on disk is touched. */
export async function unlistWithToast(path: string): Promise<void> {
  const err = await unlistProject(path);
  if (err) pushToast({ tone: 'error', title: 'Could not unlist the project', description: err });
  else pushToast({ tone: 'success', title: 'Removed from list', description: `${leaf(path)}: files on disk untouched.`, ttl: 3000 });
}

/** On Settings the header swaps the project scope and destinations for one way back and the page name. */
export function SettingsBack(props: { href: string }) {
  return (
    <div class="setback">
      <a class="setback__btn" href={props.href} title="Back (Esc)" aria-label="Back">
        <Icon name="chevronLeft" size={16} />
        <span>Back</span>
      </a>
      <span class="setback__sep" aria-hidden="true" />
      <h1 class="setback__title">Settings</h1>
    </div>
  );
}

/** Project | Browse | Marketplaces | Repo, the same on every screen; one pill glides to the active one. */
export function Destinations(props: { scenario: string; segs: string[] }) {
  const active = () => destinationOf(resolveView(props.segs));
  const badge = () => attentionCount();
  return (
    <nav
      class="destinations"
      aria-label="Destinations"
      ref={(el) => {
        rovingGroup('a.destinations__tab', 'horizontal')(el);
        slideIndicator(el, '.destinations__tab[data-active]');
      }}
    >
      <For each={DESTINATIONS}>
        {(d) => (
          <a
            class="destinations__tab"
            href={href(props.scenario, d)}
            data-active={active() === d ? '' : undefined}
            aria-current={active() === d ? 'page' : undefined}
            aria-label={d === 'project' && badge() > 0 ? `Project, ${badge()} ${badge() === 1 ? 'needs' : 'need'} attention` : undefined}
            onPointerEnter={() => preloadView(d)}
            onFocus={() => preloadView(d)}
          >
            {DEST_LABEL[d]}
            <Show when={d === 'project' && badge() > 0}>
              <span class="destinations__badge" aria-hidden="true">{badge()}</span>
            </Show>
          </a>
        )}
      </For>
    </nav>
  );
}

/** Status slot, Settings gear, account menu. */
export function HeaderTools(props: { scenario: string; segs: string[] }) {
  const m = useMenu();
  const [avatarFailed, setAvatarFailed] = createSignal(false);
  createEffect(() => {
    // Reset the image error whenever the synced avatar URL changes.
    authInfo()?.avatarUrl;
    setAvatarFailed(false);
  });
  const onSettings = () => resolveView(props.segs) === 'settings';
  const userInitial = () => {
    const name = authInfo()?.login || workerName();
    return name ? name.slice(0, 1).toUpperCase() : null;
  };

  return (
    <>
      <span class="hstatus" role="status" aria-live="polite">
        <Show when={busy()}>
          <span class="hstatus__busy">
            <span class="hstatus__spin" aria-hidden="true" />
            {busy()}…
          </span>
        </Show>
        <Show when={!busy() && node()?.ok === false}>
          <span class="hstatus__warn" title={node()?.error ?? 'node missing'}>
            node missing
          </span>
        </Show>
      </span>
      <a
        href={href(props.scenario, 'settings')}
        class="hicon"
        aria-label="Settings"
        aria-current={onSettings() ? 'page' : undefined}
        data-active={onSettings() ? '' : undefined}
        title="Settings"
        onPointerEnter={() => preloadView('settings')}
        onFocus={() => preloadView('settings')}
      >
        <Icon name="settings" size={15} />
      </a>
      <button
        type="button"
        class="avatar-btn"
        aria-label={appUpdate() ? 'Account and menu, an app update is ready' : 'Account and menu'}
        aria-haspopup="menu"
        aria-expanded={m.open()}
        title={authInfo()?.login ? `@${authInfo()?.login}` : authInfo()?.name ?? workerName() ?? 'Account'}
        onClick={(e) => m.show(e.currentTarget)}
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
        <Show when={appUpdate()}>
          <span class="avatar-btn__dot" aria-hidden="true" />
        </Show>
      </button>

      <Show when={m.mounted()}>
        <Portal>
        <div
          ref={m.setMenu}
          class="pillmenu"
          role="menu"
          aria-label="Account"
          data-leaving={m.leaving() ? '' : undefined}
          style={{ top: `${m.pos().top}px`, right: `${m.pos().right}px` }}
          onKeyDown={m.onKey}
        >
          <p class="pillmenu__cur">
            <Show when={authInfo()?.login} fallback={<span>{workerName() ? `Worker: ${workerName()}` : 'Not signed in to GitHub'}</span>}>
              <strong>@{authInfo()?.login}</strong> · {roleLabel(authInfo()?.role)}
            </Show>
          </p>
          <button type="button" role="menuitem" class="pillmenu__item" onClick={m.pick(openPalette)}>
            <Icon name="command" size={14} />
            <span class="pillmenu__label">Command palette</span>
            <Show when={parseBinding(shortcuts().palette)}>{(c) => <Keys combo={c()} />}</Show>
          </button>
          <Show when={appUpdate()}>
            <button
              type="button"
              role="menuitem"
              class="pillmenu__item"
              onClick={m.pick(() => {
                location.hash = href(props.scenario, 'settings', 'general');
              })}
            >
              <Icon name="download" size={14} />
              <span class="pillmenu__label">Install update…</span>
              <span class="pillmenu__meta">v{appUpdate()}</span>
            </button>
          </Show>
          <Show when={workers().length > 0}>
            <div class="pillmenu__sep" role="separator" />
            <p class="pillmenu__group">Worker</p>
            <For each={workers()}>
              {(w) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={w.name === workerName()}
                  class="pillmenu__item"
                  onClick={m.pick(() => w.name !== workerName() && void chooseWorker(w.name))}
                >
                  <Icon name={w.name === workerName() ? 'check' : 'user'} size={14} />
                  <span class="pillmenu__label">{w.name}</span>
                </button>
              )}
            </For>
          </Show>
        </div>
        </Portal>
      </Show>
    </>
  );
}
