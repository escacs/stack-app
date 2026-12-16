// Home (`#/home` and `#/`): "Open a project". One centred column on the
// ground, no pane chrome: the Projects list with its one primary action
// (Open project…), saved remotes, one quiet line for the Stack repository,
// and a sign-in notice only when GitHub auth is missing. No greeting, no
// Refresh auth, no Pull latest: each of those has its one home elsewhere
// (Settings › Stack, Browse / Repo).
import { For, Show, createEffect, createMemo } from 'solid-js';
import { pickFolder } from '../bridge';
import { attentionCount, authInfo, authLoading, chooseProject, config, lock, project, refreshAuth, stack } from '../store';
import { catalogEntries, ensureCatalog } from '../catalog';
import { href } from '../router';
import { Button } from '../ui';
import { EmptyState, ListRow, SectionHeader, StateWord, copyText, openContextMenu } from '../layout';
import { pushToast } from '../toast';
import { unlistWithToast } from './TopBar';
import { Icon } from '../icons';
import { toastFailure } from '../mutations';
import { remoteMeta, remotesOf } from '../remotes';
import { canManageRepo } from '../repoAccess';
import { repoSync } from '../repoSync';

// The access helpers moved to ../repoAccess; re-exported for older imports.
export { canManageRepo, resolveWorkflow, roleLabel, workflowLabel, type RepoWorkflow } from '../repoAccess';

const leaf = (p: string): string => p.split(/[\\/]+/).filter(Boolean).pop() ?? p;
const tildify = (p: string): string => p.replace(/^\/(?:home|Users)\/[^/]+/, '~');

export default function Home(props: { scenario: string }) {
  createEffect(() => {
    if (stack()?.valid) void ensureCatalog(config());
  });

  const auth = () => authInfo();
  const signedOut = () => !!auth() && !auth()?.signedIn;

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

  const repoName = createMemo(() => {
    const slug = auth()?.repoSlug || config()?.stackRepo;
    if (slug) return slug;
    const p = stack()?.path;
    return p ? leaf(p) : 'Stack repository';
  });

  const repoMeta = () => {
    const bits: string[] = [];
    const n = catalogEntries().length;
    if (n) bits.push(`${n} ${n === 1 ? 'entry' : 'entries'}`);
    const sync = repoSync();
    if (sync?.branch) bits.push(sync.branch);
    if (!n && stack()?.path) bits.push(tildify(stack()?.path ?? ''));
    return bits.join(' · ');
  };

  async function openProjectPicker(): Promise<void> {
    try {
      const dir = await pickFolder();
      if (dir) await chooseProject(dir);
    } catch (err) {
      toastFailure('Could not open project folder', err);
    }
  }

  const openProject = (p: string) => {
    if (p === project()) location.hash = href(props.scenario, 'project');
    else void chooseProject(p);
  };
  const copyPath = async (p: string) => {
    const ok = await copyText(p);
    pushToast({ tone: ok ? 'success' : 'info', title: ok ? 'Copied path' : 'Project path', description: p, ttl: 2500 });
  };

  const projectState = (p: string) => {
    if (p !== project()) return null;
    const n = lock().rows.length;
    const need = attentionCount();
    if (!n) return <span class="dimtxt">No imports</span>;
    return need > 0 ? (
      <StateWord tone="warning">{`${n} imports · ${need} need you`}</StateWord>
    ) : (
      <span class="dimtxt">{`${n} ${n === 1 ? 'import' : 'imports'}`}</span>
    );
  };

  return (
    <div class="home">
      <header class="home__head">
        <h1 class="home__title">Projects</h1>
        <Button variant="obsidian" onClick={() => void openProjectPicker()}>
          <Icon name="folder" size={14} /> Open project…
        </Button>
      </header>

      <Show
        when={projects().length > 0}
        fallback={
          <EmptyState
            icon="folder"
            title="No projects yet"
            body="Open a project folder to import skills, styles and components from your stack."
          />
        }
      >
        <div class="list" role="list" aria-label="Projects">
          <For each={projects()}>
            {(p) => (
              <ListRow
                tall
                icon="folder"
                name={leaf(p)}
                meta={<span class="mono">{tildify(p)}</span>}
                title={p}
                state={projectState(p)}
                aside={
                  <Show when={p === project()}>
                    <span class="home__current" title="Open project">
                      <span class="statedot" data-tone="success" aria-hidden="true" />
                      Open
                    </span>
                  </Show>
                }
                onOpen={() => openProject(p)}
                menu={
                  <button
                    type="button"
                    class="rowx"
                    aria-label={`Unlist ${leaf(p)}`}
                    title="Unlist: remove from this list (files on disk stay)"
                    onClick={() => void unlistWithToast(p)}
                  >
                    <Icon name="x" size={13} />
                  </button>
                }
                onContextMenu={(ev) =>
                  openContextMenu(
                    ev,
                    [
                      { key: 'open', label: 'Open', icon: 'folder', onPick: () => openProject(p) },
                      { key: 'copy', label: 'Copy path', icon: 'copy', onPick: () => void copyPath(p) },
                      { key: 'sep', separator: true },
                      { key: 'unlist', label: 'Unlist project', icon: 'x', title: 'Remove from the list; files on disk stay', onPick: () => void unlistWithToast(p) },
                    ],
                    `Project ${leaf(p)}`,
                  )
                }
              />
            )}
          </For>
        </div>
      </Show>

      <Show when={remotes().length > 0}>
        <div class="home__group">
          <SectionHeader
            label="Remote"
            count={remotes().length}
            action={
              <a class="textlink" href={href(props.scenario, 'settings', 'integrations')}>
                Manage in Settings
              </a>
            }
          />
          <div class="list" role="list" aria-label="Remote projects">
            <For each={remotes()}>{(r) => <ListRow tall icon="server" name={r.label} meta={<span class="mono">{remoteMeta(r)}</span>} title={`${r.label} · ${remoteMeta(r)}`} />}</For>
          </div>
        </div>
      </Show>

      <div class="home__group">
        <SectionHeader label="Stack" />
        <div class="list" role="list" aria-label="Stack repository">
          <ListRow
            icon="shield"
            name={repoName()}
            meta={repoMeta()}
            title={canManageRepo(auth()) ? `Open the stack repo${stack()?.path ? ` · ${stack()?.path}` : ''}` : `Browse the catalog${stack()?.path ? ` · ${stack()?.path}` : ''}`}
            href={canManageRepo(auth()) ? href(props.scenario, 'repo') : href(props.scenario, 'browse')}
            state={<Icon name="chevronRight" size={14} />}
          />
        </div>
        <Show when={signedOut()}>
          <div class="home__auth" role="status">
            <StateWord tone="warning">
              {auth()?.source === 'offline' ? 'Offline: GitHub could not be reached. Repo editing is off.' : 'Not signed in to GitHub. Repo editing is off.'}
            </StateWord>
            <Button size="sm" disabled={authLoading()} onClick={() => void refreshAuth()}>
              {authLoading() ? 'Checking…' : 'Sign in'}
            </Button>
          </div>
        </Show>
      </div>
    </div>
  );
}
