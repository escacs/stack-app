// Send to T3 thread dialog: send the current entry's doc/prompt into an
// existing T3 Code thread or start a new one, optionally importing the entry
// into the thread's workspace first.
import '../styles/lazy/t3.css';
import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import {
  errText,
  stackRun,
  t3SendThread,
  t3StartThread,
  type T3ThreadActionResult,
  type T3ThreadInfo,
} from '../bridge';
import { fromStackOut, importArgs, needsImportDest, type ImportJson, type JsonEntry, type ShowJson } from '../json';
import { config, lock, refreshLock, refreshReport } from '../store';
import {
  buildInjectionPrompt,
  refreshT3Workspace,
  t3Info,
  threadTargetDir,
  type InjectMode,
} from '../t3';
import { Button, CliErr } from '../ui';
import { isRunning, runGuarded, useAction } from '../actions';
import { pushToast } from '../toast';
import { toastFailure } from '../mutations';
import { Field, Sheet } from './Sheet';

const NEW_THREAD = '__new__';

const threadOptionLabel = (t: T3ThreadInfo): string => {
  const where = t.branch ?? (t.worktreePath ? 'worktree' : 'main');
  return `${t.title} (${where} · ${t.status})`;
};

export function T3Inject(props: {
  entry: JsonEntry | null;
  id: string;
  committed: boolean;
  docText: string | null;
  onImported: () => void;
  onClose: () => void;
}) {
  const [target, setTarget] = createSignal<string>('');
  const [mode, setMode] = createSignal<InjectMode>('inline');
  const [note, setNote] = createSignal('');
  const [newTitle, setNewTitle] = createSignal('');
  const [newWorktree, setNewWorktree] = createSignal('');
  const [newBranch, setNewBranch] = createSignal('');
  const [newProvider, setNewProvider] = createSignal('');
  const [newModel, setNewModel] = createSignal('');
  const [sending, setSending] = createSignal(false);
  const [err, setErr] = createSignal<string | null>(null);
  const [done, setDone] = createSignal<{ res: T3ThreadActionResult; action: 'started' | 'sent' } | null>(null);
  let targetRef: HTMLSelectElement | undefined;

  const info = () => t3Info();
  const threads = () => info()?.threads ?? [];

  createEffect(() => {
    const list = threads();
    const cur = target();
    if (!cur || (cur !== NEW_THREAD && !list.some((t) => t.threadId === cur))) {
      setTarget(list.length ? list[0].threadId : NEW_THREAD);
    }
  });

  createEffect(() => {
    props.id;
    setDone(null);
    setErr(null);
  });

  const selectedThread = createMemo<T3ThreadInfo | null>(() => {
    const id = target();
    if (!id || id === NEW_THREAD) return null;
    return threads().find((t) => t.threadId === id) ?? null;
  });

  const branchLabel = (): string => selectedThread()?.branch ?? info()?.worktrees.find((w) => w.isCurrent)?.branch ?? 'the project';

  const canImportIntoTarget = createMemo(() => {
    if (!props.committed) return false;
    if (target() === NEW_THREAD && newWorktree().trim()) return false;
    const e = props.entry;
    return !!e && !needsImportDest(e);
  });

  async function resolveDocBody(): Promise<string | null> {
    if (props.docText) return props.docText;
    const c = config();
    try {
      const out = await stackRun('show', [props.id, '--json'], c?.project ?? '.', c?.stackPath);
      return fromStackOut<ShowJson>(out).doc ?? null;
    } catch {
      return null;
    }
  }

  async function inject(): Promise<void> {
    const c = config();
    const ws = info();
    const e = props.entry;
    if (!c?.project || !ws || !e || sending()) return;

    setSending(true);
    setErr(null);
    setDone(null);
    try {
      const isNew = target() === NEW_THREAD;
      const activeMode: InjectMode = mode() === 'workspace' && canImportIntoTarget() ? 'workspace' : 'inline';
      let importedDest: string | null = null;

      if (activeMode === 'workspace') {
        const destDir = isNew ? c.project : (threadTargetDir(selectedThread(), ws) ?? c.project);
        const alreadyInCurrent =
          destDir === c.project ? lock().rows.find((r) => r.id === e.id)?.path ?? null : null;
        if (alreadyInCurrent) {
          importedDest = alreadyInCurrent;
        } else {
          const impOut = await stackRun('import', importArgs(e.id, ''), destDir, c.stackPath);
          const imp = fromStackOut<ImportJson>(impOut);
          importedDest = imp.imported.find((x) => x.id === e.id)?.path ?? null;
          if (destDir === c.project) {
            await refreshLock();
            await refreshReport();
            props.onImported();
          }
        }
      }

      const docBody = activeMode === 'inline' ? await resolveDocBody() : null;
      const message = buildInjectionPrompt({
        entry: e,
        mode: activeMode,
        dest: importedDest,
        docBody,
        note: note().trim() || null,
      });

      const res = isNew
        ? await t3StartThread({
            projectDir: c.project,
            message,
            title: newTitle().trim() || `${e.id} via stack`,
            worktree: newWorktree().trim() || null,
            branch: newBranch().trim() || null,
            provider: newProvider().trim() || null,
            model: newModel().trim() || null,
          })
        : await t3SendThread(target(), message);

      setDone({ res, action: isNew ? 'started' : 'sent' });
      pushToast({
        tone: 'success',
        title: `Sent ${e.id} to T3 Code`,
        description: isNew ? 'Started a new thread.' : (selectedThread()?.title ?? 'The thread was notified.'),
      });
      void refreshT3Workspace(c.project);
    } catch (e2) {
      setErr(errText(e2));
      toastFailure(`Could not send ${e.id}`, e2);
    } finally {
      setSending(false);
    }
  }

  const send = (): Promise<boolean> => runGuarded('send-thread', inject);
  const sendBusy = (): boolean => sending() || isRunning('send-thread');
  useAction('send-thread', {
    run: inject,
    guard: true,
    title: () => (props.entry ? `Send ${props.entry.name ?? props.entry.id} to T3 thread` : null),
    reason: () => {
      if (!props.entry) return 'The entry is still loading';
      return info()?.t3Available ? null : 'T3 Code is not available';
    },
  });

  return (
    <Sheet
      title={`Send ${props.entry?.name ?? props.id} to T3 thread`}
      onClose={props.onClose}
      initialFocus={() => targetRef}
      footer={
        <>
          <span class="sheet__spacer" />
          <Button onClick={props.onClose}>Close</Button>
          <Button
            variant="obsidian"
            disabled={sendBusy() || !props.entry || !info()?.t3Available}
            aria-busy={sendBusy()}
            onClick={() => void send()}
          >
            {sendBusy() ? 'Sending…' : target() === NEW_THREAD ? 'Start thread' : 'Send'}
          </Button>
        </>
      }
    >
      <div class="fields">
        <Field label="Thread" for="t3-target">
          <span class="repo-select">
            <select
              id="t3-target"
              ref={targetRef}
              value={target()}
              disabled={sending()}
              onChange={(ev) => setTarget(ev.currentTarget.value)}
            >
              <For each={threads()}>{(t) => <option value={t.threadId}>{threadOptionLabel(t)}</option>}</For>
              <option value={NEW_THREAD}>+ New thread</option>
            </select>
          </span>
        </Field>

        <Show when={canImportIntoTarget()}>
          <Field label="Workspace">
            <label class="t3sheet__toggle">
              <span class="switch">
                <input
                  type="checkbox"
                  checked={mode() === 'workspace'}
                  disabled={sending()}
                  onChange={(ev) => setMode(ev.currentTarget.checked ? 'workspace' : 'inline')}
                />
                <span class="switch__track" aria-hidden="true" />
              </span>
              <span>Import into {branchLabel()} first</span>
            </label>
          </Field>
        </Show>

        <Field label="Note" for="t3-note">
          <input
            id="t3-note"
            type="text"
            value={note()}
            disabled={sending()}
            onInput={(ev) => setNote(ev.currentTarget.value)}
            placeholder="Optional instructions…"
            autocomplete="off"
          />
        </Field>

        <Show when={target() === NEW_THREAD}>
          <Field label="Title" for="t3-title">
            <input
              id="t3-title"
              type="text"
              value={newTitle()}
              disabled={sending()}
              onInput={(ev) => setNewTitle(ev.currentTarget.value)}
              placeholder={`${props.id} via stack`}
              autocomplete="off"
            />
          </Field>
          <details class="t3sheet__adv">
            <summary>Advanced</summary>
            <div class="fields">
              <Field label="Provider" for="t3-provider">
                <input
                  id="t3-provider"
                  type="text"
                  value={newProvider()}
                  disabled={sending()}
                  onInput={(ev) => setNewProvider(ev.currentTarget.value)}
                  placeholder="Default (e.g. claude-code, codex)"
                  autocomplete="off"
                  spellcheck={false}
                />
              </Field>
              <Field label="Model" for="t3-model">
                <input
                  id="t3-model"
                  type="text"
                  value={newModel()}
                  disabled={sending()}
                  onInput={(ev) => setNewModel(ev.currentTarget.value)}
                  placeholder="Default model"
                  autocomplete="off"
                  spellcheck={false}
                />
              </Field>
              <Field label="Base branch" for="t3-worktree">
                <input
                  id="t3-worktree"
                  type="text"
                  value={newWorktree()}
                  disabled={sending()}
                  onInput={(ev) => setNewWorktree(ev.currentTarget.value)}
                  placeholder="main"
                  autocomplete="off"
                  spellcheck={false}
                />
              </Field>
              <Show when={newWorktree().trim()}>
                <Field label="Branch name" for="t3-branch">
                  <input
                    id="t3-branch"
                    type="text"
                    value={newBranch()}
                    disabled={sending()}
                    onInput={(ev) => setNewBranch(ev.currentTarget.value)}
                    placeholder="Defaults to base branch"
                    autocomplete="off"
                    spellcheck={false}
                  />
                </Field>
              </Show>
            </div>
          </details>
        </Show>

        <Show when={err()}>{(m) => <CliErr text={m()} />}</Show>
        <Show when={done()}>
          {(d) => (
            <p class="t3sheet__status" role="status">
              {d().action === 'started' ? 'Started' : 'Sent'} → {d().res.title ?? d().res.threadId}
              <Show when={d().res.link}>
                {(url) => (
                  <>
                    {' · '}
                    <a class="textlink" href={url()} target="_blank" rel="noopener noreferrer">
                      Open in T3 Code
                    </a>
                  </>
                )}
              </Show>
            </p>
          )}
        </Show>
      </div>
    </Sheet>
  );
}
