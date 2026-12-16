// The Project pane's Branches and Threads tabs. Branches works for any git
// project (no T3 Code needed): its worktrees (where imports land, lock
// state; a row switches the target), then local branches and remote-only
// ones. Threads shows only when T3 Code is detected and has threads here.
// Their one header action (Sync all worktrees, Open in T3 Code) lives in the
// pane header.
import { For, Show, createSignal } from 'solid-js';
import { t3Info, t3Loading, worktreeLabel } from '../../t3';
import { config, switchTargetDir } from '../../store';
import { refreshT3Workspace } from '../../t3';
import { LABEL, hintOf, threadWord, toneOf, wordFor } from '../../vocab';
import { Button } from '../../ui';
import { EmptyState, ListRow, SectionHeader, Skeleton, StateWord, copyText, openContextMenu } from '../../layout';
import { errText, projectBranches, type ProjectBranchesReport } from '../../bridge';
import { pushToast } from '../../toast';

const tildify = (p: string): string => p.replace(/^\/(?:home|Users)\/[^/]+/, '~');

const [branchInfo, setBranchInfo] = createSignal<ProjectBranchesReport | null>(null);
const [branchError, setBranchError] = createSignal<string | null>(null);
let branchSeq = 0;
let branchFor: string | null = null;

/** The open project's branches and worktrees (read-only git; no T3 Code needed). */
export { branchInfo };

/** Re-read the project's branches; a project switch drops the old answer first. */
export async function refreshProjectBranches(project: string | null): Promise<void> {
  const seq = ++branchSeq;
  if (project !== branchFor) {
    branchFor = project;
    setBranchInfo(null);
    setBranchError(null);
  }
  if (!project) return;
  try {
    const r = await projectBranches(project);
    if (seq === branchSeq) {
      setBranchInfo(r);
      setBranchError(null);
    }
  } catch (err) {
    if (seq === branchSeq) setBranchError(errText(err));
  }
}

const copyBranch = async (name: string) => {
  const ok = await copyText(name);
  pushToast({ tone: ok ? 'success' : 'info', title: ok ? 'Copied branch name' : 'Branch', description: name, ttl: 2500 });
};

export function BranchesTab() {
  const info = branchInfo;
  const worktrees = () => info()?.worktrees ?? [];
  const local = () => (info()?.branches ?? []).filter((b) => !b.isRemote);
  const remote = () => (info()?.branches ?? []).filter((b) => b.isRemote);
  const threadsOn = (branch: string) => (t3Info()?.threads ?? []).filter((t) => t.branch === branch).length;
  return (
    <Show when={info()} fallback={<Show when={branchError()} fallback={<Skeleton rows={4} label="Reading branches" />}>{(e) => <EmptyState title="Could not read branches" body={e()} />}</Show>}>
      {(r) => (
        <Show
          when={r().isGit}
          fallback={<EmptyState icon="branch" title="Not a git repository" body="Branches and worktrees show up here once this project folder is a git repository." />}
        >
          <Show when={worktrees().length > 1}>
            <div class="group">
              <SectionHeader label="Worktrees" count={worktrees().length} note="Click one to import there" />
              <div class="list" role="list" aria-label="Worktrees">
                <For each={worktrees()}>
                  {(w) => {
                    const word = () => wordFor(w.hasLock ? 'Tracked' : 'No lock');
                    return (
                      <ListRow
                        tall
                        icon="folder"
                        name={w.branch ?? (w.detached ? 'detached' : worktreeLabel(w))}
                        meta={
                          <>
                            <span class="mono">{tildify(w.path)}</span>
                            <Show when={w.isCurrent}>
                              <span> · {LABEL.importingHere}</span>
                            </Show>
                          </>
                        }
                        title={w.path}
                        selected={w.isCurrent}
                        onOpen={w.isCurrent ? undefined : () => void switchTargetDir(w.path)}
                        onContextMenu={(ev) =>
                          openContextMenu(ev, [
                            { key: 'use', label: 'Import here', icon: 'check', disabled: w.isCurrent, onPick: () => void switchTargetDir(w.path) },
                            { key: 'copy', label: 'Copy path', icon: 'copy', onPick: () => void copyText(w.path) },
                          ])
                        }
                        state={
                          <StateWord tone={toneOf(word())} title={hintOf(word())}>
                            {word()}
                          </StateWord>
                        }
                      />
                    );
                  }}
                </For>
              </div>
            </div>
          </Show>
          <div class="group">
            <SectionHeader label="Branches" count={local().length} note={r().dirty ? 'Uncommitted changes' : undefined} />
            <div class="list" role="list" aria-label="Branches">
              <For each={local()}>
                {(b) => (
                  <ListRow
                    icon={b.isCurrent ? 'check' : 'branch'}
                    name={<span class="mono">{b.name}</span>}
                    meta={b.upstream ?? (b.worktreePath ? tildify(b.worktreePath) : undefined)}
                    title={[b.name, b.upstream && `tracks ${b.upstream}`, b.worktreePath && `worktree ${b.worktreePath}`].filter(Boolean).join(' · ')}
                    selected={b.isCurrent}
                    aside={
                      <Show when={threadsOn(b.name)}>
                        {(n) => <span class="pill" title="T3 Code threads on this branch">{n()} {n() === 1 ? 'thread' : 'threads'}</span>}
                      </Show>
                    }
                    state={
                      <Show when={b.isCurrent} fallback={<Show when={b.worktreePath}><span class="dimtxt">Worktree</span></Show>}>
                        <StateWord tone="success">Checked out</StateWord>
                      </Show>
                    }
                    onContextMenu={(ev) => openContextMenu(ev, [{ key: 'copy', label: 'Copy branch name', icon: 'copy', onPick: () => void copyBranch(b.name) }])}
                  />
                )}
              </For>
            </div>
          </div>
          <Show when={remote().length}>
            <div class="group">
              <SectionHeader label="Remote only" count={remote().length} />
              <div class="list" role="list" aria-label="Remote branches">
                <For each={remote()}>
                  {(b) => (
                    <ListRow
                      dim
                      icon="branch"
                      name={<span class="mono">{b.upstream ?? `origin/${b.name}`}</span>}
                      title={b.upstream ?? b.name}
                      onContextMenu={(ev) => openContextMenu(ev, [{ key: 'copy', label: 'Copy branch name', icon: 'copy', onPick: () => void copyBranch(b.name) }])}
                    />
                  )}
                </For>
              </div>
            </div>
          </Show>
        </Show>
      )}
    </Show>
  );
}

export function ThreadsTab() {
  const threads = () => t3Info()?.threads ?? [];
  return (
    <Show
      when={t3Info()?.t3Available}
      fallback={
        <EmptyState
          title="T3 Code unavailable"
          body={t3Info()?.t3Error ?? 'T3 Code could not be reached.'}
          actions={
            <Button disabled={t3Loading()} onClick={() => void refreshT3Workspace(config()?.project ?? null)}>
              {t3Loading() ? 'Checking…' : 'Retry'}
            </Button>
          }
        />
      }
    >
      <Show
        when={threads().length}
        fallback={
          <EmptyState
            title={t3Info()?.registered ? 'No threads yet' : 'Not registered in T3 Code'}
            body={
              t3Info()?.registered
                ? 'Threads you start in T3 Code for this project show up here.'
                : 'Register this project in T3 Code to list its threads and send entries into them.'
            }
          />
        }
      >
        <div class="list" role="list" aria-label="T3 threads">
          <For each={threads()}>
            {(t) => {
              const word = () => threadWord(t.status);
              const meta = () => [t.branch ?? (t.worktreePath ? 'worktree' : 'main'), t.model, t.provider].filter(Boolean).join(' · ');
              return (
                <ListRow
                  icon="terminal"
                  name={
                    <Show when={t.link} fallback={t.title}>
                      {(l) => (
                        <a href={l()} target="_blank" rel="noopener noreferrer" title="Open the thread in T3 Code">
                          {t.title}
                        </a>
                      )}
                    </Show>
                  }
                  meta={meta()}
                  aside={
                    <Show when={(t.pendingRequestCount ?? 0) > 0}>
                      <span class="pill" data-tone="warning">{t.pendingRequestCount} pending</span>
                    </Show>
                  }
                  state={<StateWord tone={toneOf(word())}>{word()}</StateWord>}
                />
              );
            }}
          </For>
        </div>
      </Show>
    </Show>
  );
}
