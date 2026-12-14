import { Match, Show, Switch, createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { setActionRunner } from './humanize';
import { actionError, addStackCommand, backgroundRefresh, project, refreshAuth, refreshLock, revalidateStack, setShowSetup, showSetup, switchProject, boot, bootError, cliNote, config, configNotice, dismissCliNote, projectDone, stack, whoDone, workerSkipped, workers, workersError, workersLoaded } from './store';
import { href, legacyRedirect, parseHash, resolveView } from './router';
import { readSavedRoute, restoreRoute, saveRoute } from './remember';
import { mac, runShortcut } from './commands';
import { clearCatalogs } from './browseData';
import { ensureCatalog } from './catalog';
import { goSearch } from './nav';
import { DialogHost } from './dialog';
import { openPalette, paletteOpen, setPaletteOpen, sidebarCollapsed, toggleSidebar } from './overlays';
import { DEFAULT_SHORTCUTS, isTyping, matchSidebarToggle, matchesBinding, parseBinding, recordingShortcut, shortcuts } from './shortcuts';
import { modalOpen } from './modal';
import { ToastRegion } from './toast';
import { Overlays } from './views/Palette';
import TitleBar from './views/TitleBar';
import { TitleTools, ViewSwitch } from './views/TopBar';
import Sidebar from './views/Sidebar';
import Home from './views/Home';
import Browse from './views/Browse';
import Project from './views/Project';
import RepoManage from './views/RepoManage';
import Settings from './views/Settings';
import { NotFound } from './views/NotFound';
import StackSetup from './views/StackSetup';
import { Alert, Button, CliErr, IconButton, Rich } from './ui';
import { Icon } from './icons';
import { onboardStep } from './onboard';
import { ProjectScreen, WhoScreen } from './views/Onboard';

export default function App() {
  const [hash, setHash] = createSignal(parseHash(location.hash));
  // Old routes that moved (`#/presets` is Browse's Presets kind) are replaced in the URL.
  const settle = () => {
    const cur = parseHash(location.hash);
    const to = legacyRedirect(cur.segs);
    if (to) location.replace(href(cur.scenario, ...to));
    setHash(parseHash(location.hash));
  };
  const onHash = settle;
  const leaf = (p: string): string => p.split(/[\\/]+/).filter(Boolean).pop() ?? p;

  const refreshActiveView = () => {
    const v = view();
    if (v === 'project') {
      void refreshLock();
    } else if (v === 'browse' || v === 'repo') {
      clearCatalogs();
      void ensureCatalog(config());
    } else {
      void refreshAuth();
      void revalidateStack();
    }
  };

  // Configurable shortcuts + command shortcuts. Inside a modal or while
  // recording a new shortcut in Settings, global keys stay quiet.
  const onKey = (ev: KeyboardEvent) => {
    if (!chrome() || blocked() || modalOpen() || recordingShortcut()) return;
    const sc = shortcuts();
    const typing = isTyping(ev.target);
    const hasModOrAlt = (binding: string) => {
      const c = parseBinding(binding);
      return Boolean(c?.mod || c?.alt);
    };

    if (matchesBinding(ev, sc.palette, mac) && (hasModOrAlt(sc.palette) || !typing)) {
      ev.preventDefault();
      if (paletteOpen()) setPaletteOpen(false);
      else openPalette();
      return;
    }
    if (
      (matchesBinding(ev, sc.sidebar, mac) && (hasModOrAlt(sc.sidebar) || !typing)) ||
      (sc.sidebar === DEFAULT_SHORTCUTS.sidebar && matchSidebarToggle(ev, mac))
    ) {
      ev.preventDefault();
      toggleSidebar();
      return;
    }
    if (matchesBinding(ev, sc.search, mac) && (hasModOrAlt(sc.search) || !typing)) {
      if (config()?.project) {
        ev.preventDefault();
        goSearch();
      }
      return;
    }
    if (matchesBinding(ev, sc.refresh, mac) && (hasModOrAlt(sc.refresh) || !typing)) {
      ev.preventDefault();
      refreshActiveView();
      return;
    }
    runShortcut(ev);
  };
  onMount(() => {
    // Land on the last route when the URL names none.
    const back = restoreRoute(parseHash(location.hash).segs, readSavedRoute());
    if (back) {
      location.replace(href(parseHash(location.hash).scenario, ...back));
    }
    settle();
    addEventListener('hashchange', onHash);
    addEventListener('keydown', onKey);
    // Project tab badge: a light background read on focus / when the window
    // becomes visible again, and every five minutes. Skips while an op runs.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void backgroundRefresh();
    };
    const onFocus = () => void backgroundRefresh();
    addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    const every = setInterval(() => void backgroundRefresh(), 5 * 60 * 1000);
    cleanupBg = () => {
      removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(every);
    };
    setActionRunner((id) => {
      const scenario = parseHash(location.hash).scenario;
      switch (id) {
        case 'open-setup':
          setShowSetup(true);
          break;
        case 'recheck':
          void revalidateStack();
          break;
        case 'run-init':
        case 'restore':
          location.hash = href(scenario, 'project');
          break;
        case 'open-project':
          switchProject();
          break;
        case 'add-command':
          void addStackCommand();
          break;
        case 'get-node':
          window.open('https://nodejs.org/', '_blank', 'noopener,noreferrer');
          break;
        default:
          break;
      }
    });
    void boot();
  });
  let cleanupBg = () => {};
  onCleanup(() => {
    cleanupBg();
    removeEventListener('hashchange', onHash);
    removeEventListener('keydown', onKey);
  });

  // First Tab stop: jump past the titlebar and sidebar to the list (Browse) or the page.
  const skipToContent = () => {
    const list = document.getElementById('entry-list');
    if (list) list.focus();
    else document.getElementById('app')?.focus();
  };
  const segs = () => hash().segs;
  const view = () => resolveView(segs());
  const blocked = () => (stack() != null && !stack()?.valid) || showSetup();
  // First run: one question per screen (who, then which project) instead
  // of the router. The shell chrome hides until both are answered.
  // Stacks with 0 workers skip the worker step automatically.
  const step = () => {
    const c = config();
    if (!c) return null;
    const hasWorkers = workersLoaded() ? workers().length > 0 || !!workersError() : true;
    return onboardStep(c.worker, c.project, workerSkipped(), whoDone(), projectDone(), hasWorkers);
  };
  // The sidebar and the titlebar tools only exist once first-run questions are answered.
  const chrome = () => !step() && !!config();
  const isHome = () => chrome() && !blocked() && view() === 'home';
  const showSidebar = () => chrome() && !blocked() && view() !== 'home';
  const titleBreadcrumb = (): string | null => {
    if (!chrome() || blocked()) return null;
    const v = view();
    if (v === 'home') return null;
    if (v === 'project' || v === 'browse') return project() ? leaf(project() as string) : 'Project';
    if (v === 'repo') return 'Stack repo';
    if (v === 'settings') return 'Settings';
    return null;
  };
  // Remember the route once the shell shows (not while onboarding).
  createEffect(() => {
    if (chrome() && !blocked()) saveRoute(segs());
  });

  return (
    <>
    <button type="button" class="skip-link" onClick={skipToContent}>
      Skip to content
    </button>
    <div
      id="shell"
      class="sa-shell"
      data-nosidebar={showSidebar() || isHome() ? undefined : ''}
      data-fullbleed={isHome() ? '' : undefined}
      data-sidebar-collapsed={showSidebar() && sidebarCollapsed() ? '' : undefined}
    >
      <TitleBar
        homeHref={chrome() && !blocked() ? href(hash().scenario, 'home') : undefined}
        breadcrumb={titleBreadcrumb()}
        center={
          <Show when={chrome() && !blocked()}>
            <ViewSwitch scenario={hash().scenario} segs={segs()} />
          </Show>
        }
        right={
          <Show when={chrome()}>
            <TitleTools scenario={hash().scenario} segs={segs()} />
          </Show>
        }
      />
      <div class="sa-shell__workspace">
        <Show when={showSidebar()}>
          <Sidebar scenario={hash().scenario} segs={segs()} collapsed={sidebarCollapsed()} onToggle={toggleSidebar} />
        </Show>
        <div class="sa-shell__sheet-wrap">
      <main id="app" class="sa-shell__sheet" tabindex="-1">
        <Show when={bootError()}>
          <CliErr text={bootError() ?? ''} />
        </Show>
        <Show when={actionError()}>
          <CliErr text={actionError() ?? ''} />
        </Show>
        <Show when={configNotice()}>
          <Alert tone="info" role="status">{configNotice()}</Alert>
        </Show>
        <Show when={cliNote()}>
          {(n) => (
            <Alert
              tone="info"
              role="status"
              actions={
                <>
                  <Show when={n().offerLink}>
                    <Button onClick={() => void addStackCommand()}>Add stack command</Button>
                  </Show>
                  <IconButton label="dismiss" variant="ghost" onClick={dismissCliNote}>
                    <Icon name="x" size={14} />
                  </IconButton>
                </>
              }
            >
              <Rich text={n().text} />
            </Alert>
          )}
        </Show>
        <Show when={!config() && !bootError()}>
          <p class="empty">starting…</p>
        </Show>
        <Show when={config() && blocked()}>
          <StackSetup />
        </Show>
        <Show when={config() && !blocked() && step() === 'who'}>
          <WhoScreen />
        </Show>
        <Show when={config() && !blocked() && step() === 'project'}>
          <ProjectScreen />
        </Show>
        <Show when={config() && !blocked() && !step()}>
          <Switch>
            <Match when={view() === 'home'}>
              <Home scenario={hash().scenario} />
            </Match>
            <Match when={view() === 'project'}>
              <Project scenario={hash().scenario} segs={segs()} />
            </Match>
            <Match when={view() === 'browse'}>
              <Browse scenario={hash().scenario} segs={segs()} />
            </Match>
            <Match when={view() === 'repo'}>
              <RepoManage scenario={hash().scenario} segs={segs()} />
            </Match>
            <Match when={view() === 'settings'}>
              <Settings scenario={hash().scenario} />
            </Match>
            <Match when={true}>
              <NotFound scenario={hash().scenario} segs={segs()} />
            </Match>
          </Switch>
        </Show>
      </main>
        </div>
      </div>
    </div>
    <ToastRegion />
    <DialogHost />
    <Overlays />
    </>
  );
}
