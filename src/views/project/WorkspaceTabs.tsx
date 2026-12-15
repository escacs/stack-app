// The Project pane's Worktrees and Threads tabs: one ListRow per worktree
// (branch, where imports land, lock state) and per T3 Code thread (title
// linking into T3, status word, pending requests). Their one header action
// (Sync all worktrees, Register / Open in T3 Code) lives in the pane header.
import { For, Show } from 'solid-js';
import { t3Info, t3Loading, worktreeLabel } from '../../t3';
import { config } from '../../store';
import { refreshT3Workspace } from '../../t3';
import { LABEL, hintOf, threadWord, toneOf, wordFor } from '../../vocab';
import { Button } from '../../ui';
import { EmptyState, ListRow, StateWord } from '../../layout';

const tildify = (p: string): string => p.replace(/^\/(?:home|Users)\/[^/]+/, '~');

export function WorktreesTab() {
  const worktrees = () => t3Info()?.worktrees ?? [];
  return (
    <div class="list" role="list" aria-label="Worktrees">
      <For each={worktrees()}>
        {(w) => {
          const word = () => wordFor(w.hasLock ? 'Tracked' : 'No lock');
          return (
            <ListRow
              tall
              icon="branch"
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
