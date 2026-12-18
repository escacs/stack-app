import { Match, Show, Suspense, Switch, createEffect, createSignal, lazy, onCleanup, onMount } from 'solid-js';
import { setActionRunner } from './humanize';
import { actionError, addStackCommand, backgroundRefresh, refreshAuth, refreshLock, refreshReport, revalidateStack, setShowSetup, showSetup, switchProject, boot, bootError, cliNote, config, configNotice, dismissCliNote, projectDone, stack, whoDone, workerSkipped, workers, workersError, workersLoaded } from './store';
import { href, legacyRedirect, parseHash, resolveView } from './router';
import { readSavedRoute, restoreRoute, saveRoute } from './remember';
import { reloadCatalog } from './catalog';
import { REFRESH_VIEW, actionFor } from './actions';
import { goSearch, toggleDetails } from './nav';
import { DialogHost } from './dialog';
import { helpOpen, openPalette, paletteOpen, setPaletteOpen } from './overlays';
import { DEFAULT_SHORTCUTS, detectMac, isTyping, matchSidebarToggle, matchesBinding, parseBinding, recordingShortcut, shortcuts } from './shortcuts';
const mac = detectMac();
import { modalOpen } from './modal';
import { ToastRegion } from './toast';
import TitleBar from './views/TitleBar';
import { Destinations, HeaderTools, ScopeSwitcher, SettingsBack } from './views/TopBar';
import { ContextMenuHost } from './motion';
import { Alert, Button, CliErr, IconButton, Rich } from './ui';
import { Icon } from './icons';
import { onboardStep } from './onboard';

const loadMarketplaces = () => import('./views/Marketplaces');
const loadHome = () => import('./views/Home');
const loadBrowse = () => import('./views/Browse');
const loadProject = () => import('./views/Project');
const loadRepoManage = () => import('./views/RepoManage');
const loadSettings = () => import('./views/Settings');

const VIEW_LOADERS: Record<string, () => Promise<unknown>> = {
  home: loadHome,
  project: loadProject,
  browse: loadBrowse,
  marketplaces: loadMarketplaces,
  repo: loadRepoManage,
  settings: loadSettings,
};

/** Warm a lazy destination chunk on hover/focus or right before boot settles. */
export function preloadView(viewName: string): void {
  const fn = VIEW_LOADERS[viewName];
  if (fn) void fn();
}

const Overlays = lazy(() => import('./views/Palette').then((m) => ({ default: m.Overlays })));
const Marketplaces = lazy(loadMarketplaces);
const Home = lazy(loadHome);
const Browse = lazy(loadBrowse);
const Project = lazy(loadProject);
const RepoManage = lazy(loadRepoManage);
const Settings = lazy(loadSettings);
const NotFound = lazy(() => import('./views/NotFound').then((m) => ({ default: m.NotFound })));
const StackSetup = lazy(() => import('./views/StackSetup'));
const WhoScreen = lazy(() => import('./views/Onboard').then((m) => ({ default: m.WhoScreen })));
const ProjectScreen = lazy(() => import('./views/Onboard').then((m) => ({ default: m.ProjectScreen })));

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

  // The view on screen registers what Refresh means for it (actions.ts
  // REFRESH_VIEW); the fallback re-reads the shared data that view shows.
  const refreshActiveView = () => {
    const own = actionFor(REFRESH_VIEW);
    if (own) {
      void own.run();
      return;
    }
    const v = view();
    if (v === 'project') {
      void refreshLock();
      void refreshReport();
      void reloadCatalog(config());
    } else if (v === 'browse' || v === 'repo' || v === 'marketplaces') {
      if (v === 'marketplaces') void import('./marketplace').then((m) => m.clearMarketplaceCache());
      if (v === 'repo') void import('./repoSync').then((m) => m.refreshRepoSync());
      void reloadCatalog(config());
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
      toggleDetails();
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
    // Settings is its own page: Esc goes back to where it was opened from.
    if (ev.key === 'Escape' && !typing && !ev.defaultPrevented && view() === 'settings' && !document.querySelector('[role="menu"], .popover, .modal-root')) {
      ev.preventDefault();
      location.hash = settingsBackHref();
      return;
    }
    // Only load commands registry when a non-typing key could match a global shortcut.
    if (!typing || ev.metaKey || ev.ctrlKey || ev.altKey) {
      void import('./commands').then((m) => m.runShortcut(ev));
    }
  };
  onMount(() => {
    // Land on the last route when the URL names none.
    const back = restoreRoute(parseHash(location.hash).segs, readSavedRoute());
    if (back) {
      location.replace(href(parseHash(location.hash).scenario, ...back));
    }
    settle();
    // Preload the initial destination chunk in parallel with boot() so it is ready on first render.
    preloadView(resolveView(parseHash(location.hash).segs));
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

  // First Tab stop: jump past the header to the list (Browse) or the page.
  const skipToContent = () => {
    const list = document.getElementById('entry-list');
    if (list) list.focus();
    else document.getElementById('app')?.focus();
  };
  const segs = () => hash().segs;
  const view = () => resolveView(segs());
  // Settings opens over the app, not inside a project: remember the last other route for its Back.
  let lastRoute: string[] = [];
  createEffect(() => {
    if (view() !== 'settings' && view() !== 'missing') lastRoute = segs();
  });
  const settingsBackHref = () => href(hash().scenario, ...(lastRoute.length ? lastRoute : ['home']));
  const onSettings = () => view() === 'settings';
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
  // The header destinations and tools only exist once first-run questions are answered.
  const chrome = () => !step() && !!config();
  const calm = () => chrome() && !blocked();
  // Global notices: at most one at a time, as one strip above the panes.
  // A boot or action failure wins over the info notes; advisory CLI notes
  // wait until onboarding is finished so first-run stays focused.
  const notice = (): 'boot' | 'action' | 'config' | 'cli' | null =>
    bootError() ? 'boot' : actionError() ? 'action' : configNotice() ? 'config' : (calm() && cliNote()) ? 'cli' : null;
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
      data-nosidebar={calm() ? undefined : ''}
      data-calm={calm() ? '' : undefined}
      data-view={calm() ? view() : undefined}
    >
      <TitleBar
        homeHref={calm() ? href(hash().scenario, 'home') : undefined}
        scope={
          <Show when={calm() && view() !== 'home'}>
            <Show when={onSettings()} fallback={<ScopeSwitcher />}>
              <SettingsBack href={settingsBackHref()} />
            </Show>
          </Show>
        }
        center={
          <Show when={calm() && view() !== 'home' && !onSettings()}>
            <Destinations scenario={hash().scenario} segs={segs()} />
          </Show>
        }
        right={
          <Show when={chrome()}>
            <HeaderTools scenario={hash().scenario} segs={segs()} />
          </Show>
        }
      />
      <div class="sa-shell__workspace">
        <div class="sa-shell__sheet-wrap">
      <main id="app" class="sa-shell__sheet" tabindex="-1">
        <Switch>
          <Match when={notice() === 'boot'}>
            <div class="appnotice"><CliErr text={bootError() ?? ''} /></div>
          </Match>
          <Match when={notice() === 'action'}>
            <div class="appnotice"><CliErr text={actionError() ?? ''} /></div>
          </Match>
          <Match when={notice() === 'config'}>
            <div class="appnotice"><Alert tone="info" role="status">{configNotice()}</Alert></div>
          </Match>
          <Match when={notice() === 'cli' && cliNote()}>
            {(n) => (
              <div class="appnotice">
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
              </div>
            )}
          </Match>
        </Switch>
        <Show when={!config() && !bootError()}>
          <p class="empty">starting…</p>
        </Show>
        <Suspense>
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
              <Match when={view() === 'marketplaces'}>
                <Marketplaces scenario={hash().scenario} />
              </Match>
              <Match when={view() === 'repo'}>
                <RepoManage scenario={hash().scenario} segs={segs()} />
              </Match>
              <Match when={view() === 'settings'}>
                <Settings scenario={hash().scenario} segs={segs()} />
              </Match>
              <Match when={true}>
                <NotFound scenario={hash().scenario} segs={segs()} />
              </Match>
            </Switch>
          </Show>
        </Suspense>
      </main>
        </div>
      </div>
    </div>
    <ToastRegion />
    <ContextMenuHost />
    <DialogHost />
    <Show when={paletteOpen() || helpOpen()}>
      <Suspense>
        <Overlays />
      </Suspense>
    </Show>
    </>
  );
}
