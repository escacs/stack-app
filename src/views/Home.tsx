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
import { Badge, Button, CliErr, LinkButton } from '../ui';
import { Icon } from '../icons';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';

const leaf = (p: string): string => p.split(/[\\/]+/).filter(Boolean).pop() ?? p;

export function roleLabel(role: AuthReport['role'] | undefined): string {
  if (role === 'admin') return 'Admin';
  if (role === 'local-owner') return 'Local owner';
  return 'Member';
}

export function roleTone(role: AuthReport['role'] | undefined): 'info' | 'success' | 'neutral' {
  if (role === 'admin') return 'info';
  if (role === 'local-owner') return 'success';
  return 'neutral';
}

export function canManageRepo(auth: AuthReport | null): boolean {
  return auth?.role === 'admin' || auth?.role === 'local-owner';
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
              when={auth()?.signedIn && auth()?.login}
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
                <Badge tone={roleTone(a().role)} size="xs">
                  {roleLabel(a().role)}
                </Badge>
              )}
            </Show>
            <Show when={!auth()?.signedIn && auth()?.source === 'offline'}>
              <span class="dimtxt">Offline mode</span>
            </Show>
          </div>
        </div>
        <div class="home__header-actions">
          <Button
            size="sm"
            variant="ghost"
            disabled={authLoading()}
            onClick={() => void handleRefreshAuth()}
            title="Check GitHub CLI authentication and stack repository role"
          >
            <Icon name="refresh" size={13} />
            {authLoading() ? 'Checking…' : auth()?.signedIn ? 'Refresh auth' : 'Sign in / Refresh auth'}
          </Button>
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
                    class="home__project-card"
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
                      <Icon name="folder" size={16} />
                    </span>
                    <span class="home__project-info">
                      <span class="home__project-name">
                        {leaf(p)}
                        <Show when={isCurrent()}>
                          <Badge tone="info" size="xs">Active</Badge>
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
                <Icon name="layers" size={16} />
                <span class="home__repo-name">{repoDisplay()}</span>
                <Show when={auth()}>
                  {(a) => <Badge tone={roleTone(a().role)} size="xs">{roleLabel(a().role)}</Badge>}
                </Show>
              </div>
              <Show when={stack()?.path}>
                <span class="home__repo-path mono" title={stack()?.path ?? ''}>{stack()?.path}</span>
              </Show>
            </div>
            <div class="home__repo-stat">
              <span class="home__repo-count">{catalogEntries().length}</span>
              <span class="home__repo-count-label">catalog entries</span>
            </div>
          </div>

          <Show when={pullErr()}>{(m) => <CliErr text={m()} />}</Show>

          <div class="home__repo-actions">
            <Show
              when={isAdmin()}
              fallback={
                <LinkButton variant="obsidian" href={href(props.scenario, 'browse')}>
                  Browse catalog <Icon name="arrowRight" size={14} />
                </LinkButton>
              }
            >
              <LinkButton variant="obsidian" href={href(props.scenario, 'repo')}>
                Manage stack repo <Icon name="arrowRight" size={14} />
              </LinkButton>
            </Show>
            <Button
              variant="ghost"
              disabled={pulling() || !stack()?.valid}
              onClick={() => void runPull()}
            >
              <Icon name="refresh" size={14} /> {pulling() ? 'Pulling…' : 'Pull latest'}
            </Button>
            <Show when={isAdmin() && project()}>
              <LinkButton variant="ghost" href={href(props.scenario, 'browse')}>
                Browse catalog
              </LinkButton>
            </Show>
          </div>
        </div>
      </section>

      <footer class="home__footer">
        <a class="home__footer-link" href={href(props.scenario, 'settings')}>
          <Icon name="settings" size={14} />
          <span>Settings</span>
        </a>
      </footer>
    </div>
  );
}
