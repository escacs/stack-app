// Home Hub (`#/home` and `#/`): clean entry point to open a project,
// inspect or manage the stack repository, or jump to Settings.
import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { errText, pickFolder, pullStack, type AuthReport } from '../bridge';
import {
  authInfo,
  authLoading,
  chooseProject,
  config,
  project,
  refreshAuth,
  revalidateStack,
  stack,
} from '../store';
import { catalogEntries, ensureCatalog } from '../catalog';
import { clearCatalogs } from '../browseData';
import { href } from '../router';
import { Button, CliErr, LinkButton } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { remoteMeta, remotesOf } from '../remotes';

const leaf = (p: string): string => p.split(/[\\/]+/).filter(Boolean).pop() ?? p;

export type RepoWorkflow = NonNullable<AuthReport['recommendedWorkflow']>;

export function roleLabel(role: AuthReport['role'] | undefined): string {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'maintainer':
      return 'Maintainer';
    case 'contributor':
      return 'Contributor';
    case 'reader':
      return 'Reader';
    case 'local-owner':
      return 'Local owner';
    default:
      return 'Reader';
  }
}

export function resolveWorkflow(auth: AuthReport | null): RepoWorkflow {
  if (!auth) return 'read-only';
  if (auth.recommendedWorkflow) return auth.recommendedWorkflow;
  if (auth.canPushDirect) return 'direct-push';
  if (auth.canOpenPr) return 'pull-request';
  if (auth.role === 'admin' || auth.role === 'maintainer' || auth.role === 'local-owner') {
    return auth.publishMode === 'push' ? 'direct-push' : 'pull-request';
  }
  if (auth.role === 'contributor') return 'pull-request';
  return 'read-only';
}

export function workflowLabel(wf: RepoWorkflow): string {
  switch (wf) {
    case 'direct-push':
      return 'Direct push';
    case 'pull-request':
      return 'Pull request';
    case 'fork-pr':
      return 'Fork & PR';
    case 'read-only':
      return 'Read-only';
  }
}

export function canManageRepo(auth: AuthReport | null): boolean {
  if (!auth) return false;
  if (auth.recommendedWorkflow === 'read-only') return false;
  if (auth.canPushDirect !== undefined || auth.canOpenPr !== undefined) {
    return Boolean(auth.canPushDirect || auth.canOpenPr);
  }
  return (
    auth.role === 'admin' ||
    auth.role === 'maintainer' ||
    auth.role === 'contributor' ||
    auth.role === 'local-owner'
  );
}

export default function Home(props: { scenario: string }) {
  const [pulling, setPulling] = createSignal(false);
  const [pullErr, setPullErr] = createSignal<string | null>(null);

  createEffect(() => {
    if (stack()?.valid) void ensureCatalog(config());
  });

  const auth = () => authInfo();
  const isAdmin = () => canManageRepo(auth());

  const projects = createMemo(() => {
    const c = config();
    const list: string[] = [];
    if (c?.project) list.push(c.project);
    for (const p of c?.recentProjects ?? []) {
      if (p && !list.includes(p)) list.push(p);
    }
    return list;
  });

  const remotes = createMemo(() => remotesOf(config()));

  const repoDisplay = createMemo(() => {
    const slug = auth()?.repoSlug || config()?.stackRepo;
    if (slug) return slug;
    const p = stack()?.path;
    return p ? leaf(p) : 'Stack repository';
  });

  async function openProjectPicker(): Promise<void> {
    try {
      const dir = await pickFolder();
      if (dir) await chooseProject(dir);
    } catch (err) {
      toastFailure('Could not open project folder', err);
    }
  }

  async function runPull(): Promise<void> {
    if (pulling() || !stack()?.valid) return;
    setPulling(true);
    setPullErr(null);
    try {
      const msg = await pullStack(config()?.stackPath ?? undefined);
      clearCatalogs();
      await revalidateStack();
      await ensureCatalog(config());
      pushToast({ tone: 'success', title: 'Pulled latest stack', description: msg || 'Catalog refreshed.' });
    } catch (err) {
      setPullErr(errText(err));
      toastFailure('Could not pull stack repository', err);
    } finally {
      setPulling(false);
    }
  }

  async function handleRefreshAuth(): Promise<void> {
    const res = await refreshAuth();
    if (res) {
      pushToast({
        tone: 'success',
        title: res.signedIn && res.login ? `Signed in as @${res.login}` : 'Auth status refreshed',
        description: `Role: ${roleLabel(res.role)}`,
        ttl: 2500,
      });
    }
  }

  return (
    <div class="home">
      <header class="home__header">
        <div class="home__greeting">
          <h1 class="home__title">
            <Show
              when={auth()?.name || auth()?.login}
              fallback="Welcome to Stack"
            >
              Welcome back, {auth()?.name || `@${auth()?.login}`}
            </Show>
          </h1>
          <div class="home__identity">
            <Show when={auth()?.login}>
              <span class="home__handle">@{auth()?.login}</span>
            </Show>
            <Show when={auth()}>
              {(a) => (
                <>
                  <Show when={a().login}>
                    <span class="dimtxt" aria-hidden="true">·</span>
                  </Show>
                  <span class="dimtxt">{roleLabel(a().role)}</span>
                </>
              )}
            </Show>
            <Show when={!auth()?.signedIn && auth()?.source === 'offline'}>
              <span class="dimtxt">· Offline mode</span>
            </Show>
          </div>
        </div>
        <div class="home__header-actions">
          <button
            type="button"
            class="home__refresh-link"
            disabled={authLoading()}
            onClick={() => void handleRefreshAuth()}
            title="Check GitHub CLI authentication and stack repository permissions"
          >
            <Icon name="refresh" size={12} />
            <span>{authLoading() ? 'Checking…' : auth()?.signedIn ? 'Refresh auth' : 'Sign in / Refresh auth'}</span>
          </button>
        </div>
      </header>

      {/* Projects */}
      <section class="home__section" aria-labelledby="home-projects">
        <div class="home__section-head">
          <h2 id="home-projects" class="home__section-title">Projects</h2>
          <Button size="sm" variant="obsidian" onClick={() => void openProjectPicker()}>
            <Icon name="plus" size={13} /> Open project…
          </Button>
        </div>

        <Show
          when={projects().length > 0}
          fallback={
            <div class="home__empty">
              <p class="home__empty-title">No recent projects yet</p>
              <p class="dimtxt">Open a local project folder to browse, import, and sync entries from your stack.</p>
              <Button variant="obsidian" onClick={() => void openProjectPicker()}>
                <Icon name="folder" size={14} /> Open project…
              </Button>
            </div>
          }
        >
          <div class="home__projects" role="list">
            <For each={projects()}>
              {(p) => {
                const isCurrent = () => p === project();
                return (
                  <button
                    type="button"
                    role="listitem"
                    class="home__project-row"
                    data-current={isCurrent() ? '' : undefined}
                    onClick={() => {
                      if (isCurrent()) {
                        location.hash = href(props.scenario, 'project');
                      } else {
                        void chooseProject(p);
                      }
                    }}
                  >
                    <span class="home__project-icon">
                      <Icon name="folder" size={15} />
                    </span>
                    <span class="home__project-info">
                      <span class="home__project-name">
                        <span>{leaf(p)}</span>
                        <Show when={isCurrent()}>
                          <span class="home__active-indicator" title="Active project">
                            <span class="home__active-dot" aria-hidden="true" />
                            <span>Active</span>
                          </span>
                        </Show>
                      </span>
                      <span class="home__project-path mono" title={p}>{p}</span>
                    </span>
                    <span class="home__project-arrow" aria-hidden="true">
                      <Icon name="arrowRight" size={14} />
                    </span>
                  </button>
                );
              }}
            </For>
          </div>
        </Show>

        <Show when={remotes().length > 0}>
          <div class="home__remote-head">
            <h3 class="home__remote-title">Remote</h3>
            <a class="home__remote-manage" href={href(props.scenario, 'settings')}>Manage remotes</a>
          </div>
          <div class="home__projects" role="list" aria-label="Remote projects">
            <For each={remotes()}>
              {(r) => (
                <a role="listitem" class="home__project-row" href={href(props.scenario, 'settings')} title={`${r.label} · ${remoteMeta(r)}`}>
                  <span class="home__project-icon">
                    <Icon name="server" size={15} />
                  </span>
                  <span class="home__project-info">
                    <span class="home__project-name">
                      <span>{r.label}</span>
                    </span>
                    <span class="home__project-path mono">{remoteMeta(r)}</span>
                  </span>
                  <span class="home__project-arrow" aria-hidden="true">
                    <Icon name="arrowRight" size={14} />
                  </span>
                </a>
              )}
            </For>
          </div>
        </Show>
      </section>

      {/* Stack Repository */}
      <section class="home__section" aria-labelledby="home-repo">
        <div class="home__section-head">
          <h2 id="home-repo" class="home__section-title">Stack repository</h2>
        </div>

        <div class="home__repo-card">
          <div class="home__repo-top">
            <div class="home__repo-meta">
              <div class="home__repo-name-row">
                <Icon name="layers" size={15} />
                <span class="home__repo-name">{repoDisplay()}</span>
              </div>
              <Show when={stack()?.path}>
                <span class="home__repo-path mono" title={stack()?.path ?? ''}>{stack()?.path}</span>
              </Show>
            </div>
            <div class="home__repo-stat">
              <span class="home__repo-count">{catalogEntries().length}</span>
              <span class="home__repo-count-label">{catalogEntries().length === 1 ? 'entry' : 'entries'}</span>
            </div>
          </div>

          <Show when={pullErr()}>{(m) => <CliErr text={m()} />}</Show>

          <div class="home__repo-actions">
            <Show
              when={isAdmin()}
              fallback={
                <LinkButton variant="obsidian" size="sm" href={href(props.scenario, 'browse')}>
                  Browse catalog <Icon name="arrowRight" size={14} />
                </LinkButton>
              }
            >
              <LinkButton variant="obsidian" size="sm" href={href(props.scenario, 'repo')}>
                Manage stack repo <Icon name="arrowRight" size={14} />
              </LinkButton>
            </Show>
            <Button
              variant="ghost"
              size="sm"
              disabled={pulling() || !stack()?.valid}
              onClick={() => void runPull()}
            >
              <Icon name="refresh" size={13} /> {pulling() ? 'Pulling…' : 'Pull latest'}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
