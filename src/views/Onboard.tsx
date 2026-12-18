// First-run onboarding: who, then which project. Rendered by App instead of
// the views until both are set. One question per screen, highlighted rows,
// arrows/j/k + enter + 1-9. The remembered worker and project are preselected
// when a screen is reopened to switch; Escape then cancels (keeps what was
// set). On a first run Escape on the project screen goes back to who.
import '../styles/lazy/onboard.css';
import { For, Match, Show, Switch, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { errText, pickFolder, scanProjects, type ScanOut } from '../bridge';
import { compactPath, moveSel, pathLeaf } from '../onboard';
import { BrandMark, Icon } from '../icons';
import { Alert, Button, CliErr, HumanBody, Kbd } from '../ui';
import { humanizeCliError } from '../humanize';
import {
  cancelSwitchProject,
  cancelSwitchWorker,
  chooseProject,
  chooseWorker,
  config,
  refreshWorkers,
  skipWorker,
  switchWorker,
  workerName,
  workerSkipped,
  workers,
  workersError,
  workersLoaded,
} from '../store';

/** Focus once the element is attached (a ref runs before insertion). */
const focusSoon = (el: HTMLElement) => queueMicrotask(() => el.focus());

/** One first-run question on a centred sheet: brand mark, optional step, title, lead. */
function Shell(props: { stepLabel?: string; title: string; lead?: string; children: unknown }) {
  return (
    <div class="onboard">
      <div class="onboard__mark">
        <BrandMark />
      </div>
      <Show when={props.stepLabel}>
        <p class="onboard__step">{props.stepLabel}</p>
      </Show>
      <h1 class="prompt">{props.title}</h1>
      <Show when={props.lead}>
        <p class="onboard__lead">{props.lead}</p>
      </Show>
      {props.children as never}
    </div>
  );
}

type PickRow = { label: string; meta?: string; title?: string };

/**
 * Cursor list: arrows/j/k move, enter picks, 1-9 jump. Mounts only once it
 * has rows, so focusing on mount covers rows that load late. Keys act only
 * when the list itself is focused, never a button beside it.
 */
function PickList(props: {
  label: string;
  icon?: 'user' | 'folder';
  items: () => PickRow[];
  pick: (i: number) => void;
  /** Row to start on (the remembered answer when switching). */
  initial?: () => number;
}) {
  const [sel, setSel] = createSignal(Math.max(0, props.initial?.() ?? 0));
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const len = props.items().length;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault();
      setSel(moveSel(sel(), 1, len));
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      setSel(moveSel(sel(), -1, len));
    } else if (e.key === 'Enter') {
      const i = sel() < 0 ? 0 : sel();
      if (i < len) {
        e.preventDefault();
        props.pick(i);
      }
    } else if (/^[1-9]$/.test(e.key)) {
      const i = Number(e.key) - 1;
      if (i < len) props.pick(i);
    }
  };
  return (
    <div
      class="cursor-list"
      ref={focusSoon}
      tabIndex={0}
      role="listbox"
      aria-label={props.label}
      onKeyDown={onKey}
    >
      <For each={props.items()}>
        {(item, i) => (
          <div
            class={`prow${sel() === i() ? ' sel' : ''}`}
            role="option"
            aria-selected={sel() === i()}
            title={item.title}
            onClick={() => props.pick(i())}
            onMouseEnter={() => setSel(i())}
          >
            <span class="prow__icon" aria-hidden="true">
              <Icon name={props.icon ?? 'user'} size={15} />
            </span>
            <span class="prow__body">
              <span class="nm">{item.label}</span>
              <Show when={item.meta}>
                <span class="prow__meta">{item.meta}</span>
              </Show>
            </span>
            <Show when={i() < 9}>
              <Kbd>{String(i() + 1)}</Kbd>
            </Show>
          </div>
        )}
      </For>
    </div>
  );
}

export function WhoScreen() {
  const rows = createMemo<PickRow[]>(() =>
    workers().map((w) => ({
      label: w.name,
      meta: w.summary?.trim() || undefined,
    })),
  );
  const switching = () => Boolean(config()?.worker || workerSkipped());
  const pick = (i: number) => {
    const w = workers()[i];
    if (w) void chooseWorker(w.name);
  };
  // Escape cancels a switch (the current worker stays); nothing to cancel on a first run.
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && cancelSwitchWorker()) e.preventDefault();
  };
  onMount(() => addEventListener('keydown', onEscape));
  onCleanup(() => removeEventListener('keydown', onEscape));

  return (
    <Shell
      stepLabel={switching() ? undefined : 'Step 1 of 2'}
      title={switching() ? 'Switch worker' : 'Who is working?'}
      lead="Pick the worker profile this machine uses. Its skills and style can be imported into your projects."
    >
      <Switch>
        <Match when={!workersLoaded()}>
          <p class="empty">Reading workers from the stack…</p>
        </Match>
        <Match when={workersError()}>
          <Alert
            tone="error"
            role="alert"
            actions={
              <Button size="sm" ref={focusSoon} onClick={() => void refreshWorkers()}>
                Retry
              </Button>
            }
          >
            <HumanBody human={humanizeCliError(workersError() ?? '')} />
          </Alert>
          <div class="onboard__foot">
            <button type="button" class="linklike" onClick={() => skipWorker()}>
              Continue without a worker
            </button>
          </div>
        </Match>
        <Match when={rows().length === 0}>
          <p class="empty">No workers in this stack.</p>
          <div class="onboard__actions">
            <Button variant="obsidian" ref={focusSoon} onClick={() => skipWorker()}>
              Continue
            </Button>
          </div>
        </Match>
        <Match when={true}>
          <PickList
            label="workers"
            items={rows}
            pick={pick}
            initial={() => workers().findIndex((w) => w.name === (config()?.worker ?? ''))}
          />
          <p class="hint">
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> move · <Kbd>Enter</Kbd> choose · <Kbd>1</Kbd>–<Kbd>9</Kbd> jump
            <Show when={config()?.worker}> · <Kbd>Esc</Kbd> keep {config()?.worker}</Show>
          </p>
          <div class="onboard__foot">
            <Show
              when={switching()}
              fallback={
                <button type="button" class="linklike" onClick={() => skipWorker()}>
                  Continue without a worker
                </button>
              }
            >
              <button type="button" class="linklike" onClick={() => cancelSwitchWorker()}>
                ‹ Cancel{config()?.worker ? `, keep ${config()?.worker}` : ''}
              </button>
              <Show when={config()?.worker}>
                <button type="button" class="linklike" onClick={() => skipWorker()}>
                  Use no worker
                </button>
              </Show>
            </Show>
          </div>
        </Match>
      </Switch>
    </Shell>
  );
}

export function ProjectScreen() {
  // Browse and scan failures stay on this screen; a failed pick from the list
  // reaches the top-level banner through the store's actionError.
  const [notice, setNotice] = createSignal<string | null>(null);
  const [scanning, setScanning] = createSignal(false);
  const [scanRes, setScanRes] = createSignal<ScanOut | null>(null);

  const recentPaths = createMemo(() => config()?.recentProjects ?? []);
  const recentRows = createMemo<PickRow[]>(() =>
    recentPaths().map((p) => ({
      label: pathLeaf(p),
      meta: compactPath(p),
      title: p,
    })),
  );
  const switching = () => Boolean(config()?.project);

  const pickRecent = (i: number) => {
    const p = recentPaths()[i];
    if (p) void chooseProject(p);
  };

  async function browse() {
    setNotice(null);
    let dir: string | null = null;
    try {
      dir = await pickFolder();
    } catch (err) {
      setNotice(errText(err));
      return;
    }
    if (dir) await chooseProject(dir);
  }

  async function scan() {
    const c = config();
    setScanning(true);
    setNotice(null);
    setScanRes(null);
    try {
      const roots = [
        ...(c?.scanRoot?.trim() ? [c.scanRoot.trim()] : []),
        ...(c?.scanRoots ?? []),
      ];
      const out = await scanProjects(
        roots.length ? { roots, stackDir: c?.stackPath } : { stackDir: c?.stackPath },
      );
      setScanRes(out);
    } catch (err) {
      setNotice(errText(err));
    } finally {
      setScanning(false);
    }
  }

  const hasWorkers = () => workers().length > 0;

  // Escape cancels a project switch (the open project stays); on a first
  // run it goes back to who (only if workers exist).
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (!cancelSwitchProject() && hasWorkers()) switchWorker();
  };
  onMount(() => addEventListener('keydown', onEscape));
  onCleanup(() => removeEventListener('keydown', onEscape));

  const scanMeta = (r: { hasLock: boolean; markers: string[]; path: string }) => {
    if (r.hasLock) return 'has imports';
    if (r.markers.length) return r.markers.slice(0, 2).join(' · ');
    return compactPath(r.path);
  };

  return (
    <Shell
      stepLabel={switching() || !hasWorkers() ? undefined : 'Step 2 of 2'}
      title={switching() ? 'Switch project' : 'Choose a project'}
      lead="Pick the folder you want Stack to import skills, styles and components into."
    >
      <Show when={notice()}>
        <CliErr text={notice() ?? ''} />
      </Show>
      <div class="onboard__actions">
        <Button
          variant="obsidian"
          ref={(el) => {
            if (recentPaths().length === 0) focusSoon(el);
          }}
          onClick={() => void browse()}
        >
          <Icon name="folder" size={14} /> Browse folder…
        </Button>
        <Button disabled={scanning()} onClick={() => void scan()}>
          <Icon name="search" size={14} /> {scanning() ? 'Scanning…' : scanRes() ? 'Rescan' : 'Scan for projects'}
        </Button>
      </div>
      <Show when={recentRows().length > 0}>
        <h2 class="onboard__subhead">Recent</h2>
        <PickList
          label="recent projects"
          icon="folder"
          items={recentRows}
          pick={pickRecent}
          initial={() => recentPaths().indexOf(config()?.project ?? '')}
        />
        <p class="hint">
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> move · <Kbd>Enter</Kbd> open · <Kbd>1</Kbd>–<Kbd>9</Kbd> jump · <Kbd>Esc</Kbd>{' '}
          {switching() ? 'cancel' : 'back'}
        </p>
      </Show>
      <Show when={scanRes()}>
        {(s) => (
          <div class="onboard__scan">
            <h2 class="onboard__subhead">
              Found on this computer
              <Show when={s().repos.length > 0}>
                <span class="onboard__count">{s().repos.length}{s().capped ? '+' : ''}</span>
              </Show>
            </h2>
            <Show
              when={s().repos.length > 0}
              fallback={<p class="empty">No project folders found in your workspace roots. Use Browse folder… instead.</p>}
            >
              <div class="onboard__scan-list" role="list" aria-label="Discovered projects">
                <For each={s().repos}>
                  {(r) => (
                    <button
                      type="button"
                      class="prow prow--scan"
                      title={r.path}
                      onClick={() => void chooseProject(r.path)}
                    >
                      <span class="prow__icon" aria-hidden="true">
                        <Icon name="folder" size={15} />
                      </span>
                      <span class="prow__body">
                        <span class="nm">{r.name}</span>
                        <span class="prow__meta">{scanMeta(r)}</span>
                      </span>
                      <span class="prow__go" aria-hidden="true">
                        <Icon name="chevronRight" size={14} />
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </div>
        )}
      </Show>
      <div class="onboard__foot">
        <Show
          when={switching()}
          fallback={
            <Show when={hasWorkers()}>
              <button type="button" class="linklike" onClick={() => switchWorker()}>
                ‹ Back to {workerName() ?? 'who'}
              </button>
            </Show>
          }
        >
          <button type="button" class="linklike" onClick={() => cancelSwitchProject()}>
            ‹ Cancel, stay on {pathLeaf(config()?.project ?? '')}
          </button>
        </Show>
      </div>
    </Shell>
  );
}
