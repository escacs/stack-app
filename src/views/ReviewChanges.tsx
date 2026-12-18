// Review changes: what an update would do to one tracked import, file by
// file, before it runs. The diff compares the installed file against the
// stack's current copy (`show --file`; the installed one is read through
// read_project_file). The CLI keeps only each file's hash of the original
// import, not its text, so a true three-way diff is not available: a file
// only upstream changed shows exactly what the update adds, a file only you
// edited shows your edits against the (unchanged) stack copy, and a file both
// sides changed shows the lines only in yours (−) against the lines only
// upstream (+), never as your lines deleted. In the narrow details pane every
// file is a unified diff; Expand opens the two versions side by side in a wide
// dialog. One banner, not one per file, says when both sides changed. Logic
// lives in ../diff (tested).
import '../styles/lazy/review.css';
import { For, Show, createEffect, createSignal, on, onCleanup } from 'solid-js';
import { Portal } from 'solid-js/web';
import { errText, readProjectFile, stackRun } from '../bridge';
import { bothFiles, choiceOf, choicesFor, mergeFiles, setChoice } from '../choices';
import { bothSides, diffLegend, diffLines, installedPathOf, modeCaption, reviewFiles, reviewHeadline, reviewMode, statParts, upstreamPathOf, type DiffOp, type ReviewMode } from '../diff';
import { fromStackOut, showFileArgs, toShowFile, type FileChoice, type ShowFileJson } from '../json';
import { editedOf, fmtBytes, missingOf, type StatusRow } from '../parse';
import { config } from '../store';
import { Modal } from '../dialog';
import { Icon } from '../icons';
import { NoticeStrip } from '../layout';
import { Alert, Button, Segmented } from '../ui';
import { DiffView } from './DiffView';

type FileReview =
  | { file: string; mode: ReviewMode; kind: 'diff'; ops: DiffOp[]; note?: string }
  | { file: string; mode: ReviewMode; kind: 'note'; note: string };

type Loaded = { phase: 'loading' } | { phase: 'error'; text: string } | { phase: 'ready'; files: FileReview[] };

// The badge words: a badge names the state ('Edited'); the longer 'You
// edited' stays inside sentences (the headline, the captions).
const MODE_WORD: Record<ReviewMode, string> = { upstream: 'Upstream', local: 'Edited', both: 'Both changed', missing: 'Deleted here' };
const MODE_TONE: Record<ReviewMode, 'info' | 'warning' | 'error'> = { upstream: 'info', local: 'warning', both: 'error', missing: 'error' };

/** The per-file choices for a file both sides changed (what each does, in words). */
export const CHOICE_OPTIONS: { value: FileChoice; label: string; title: string }[] = [
  { value: 'mine', label: 'Keep mine', title: 'Leave your version of this file untouched' },
  { value: 'upstream', label: 'Take upstream', title: 'Use the stack’s version; yours is saved next to it as <file>.mine' },
  { value: 'merge', label: 'Merge', title: 'Merge both; where you changed the same lines the file gets <<<<<<< conflict markers' },
];

async function reviewOne(
  c: { project: string; stackPath: string | null },
  row: StatusRow,
  payload: string | null,
  file: string,
  mode: ReviewMode,
): Promise<FileReview> {
  const [installed, up] = await Promise.all([
    readProjectFile(c.project, installedPathOf(row.path, file)).catch((e) => ({ error: errText(e) })),
    stackRun('show', showFileArgs(row.id, upstreamPathOf(file, payload)), c.project, c.stackPath).then(
      (out) => toShowFile(fromStackOut<ShowFileJson>(out)),
      () => null,
    ),
  ]);
  if ('error' in installed) return { file, mode, kind: 'note', note: `Could not read the installed file: ${installed.error}` };
  if (installed.binary || up?.binary) return { file, mode, kind: 'note', note: 'A binary file: it changed, but there are no lines to compare.' };
  if (installed.truncated) return { file, mode, kind: 'note', note: `Too large to compare here (${fmtBytes(installed.size)}).` };
  const have = installed.exists ? (installed.text ?? '') : null;
  const stackText = up ? up.text : null;
  if (have === null && stackText === null) return { file, mode, kind: 'note', note: 'Not in the project and not in the stack.' };
  if (stackText === null && up === null) {
    return { file, mode, kind: 'diff', ops: diffLines(have ?? '', ''), note: 'The stack no longer has this file; a merge removes it unless you edited it.' };
  }
  if (have === null) {
    // Deleted here (in the lock, gone from the project) is not a new upstream file.
    const note = mode === 'missing' ? 'Deleted here: this file is in the stack but not in your project. Its stack copy is shown below.' : 'New upstream file, not in your copy.';
    return { file, mode, kind: 'diff', ops: diffLines('', stackText ?? ''), note };
  }
  // Only-you-edited reads as your edits (stack copy → yours); the rest as what a merge brings (yours → stack).
  const ops = mode === 'local' ? diffLines(stackText ?? '', have) : diffLines(have, stackText ?? '');
  return { file, mode, kind: 'diff', ops };
}

export function ReviewChanges(props: {
  row: StatusRow;
  /** The entry's payload folder (templates), for mapping installed names to stack files. */
  payload: string | null;
  busy: boolean;
  onLoaded: (key: string) => void;
  onUpdate: () => void;
  /** Opens the dry-run preview of the update with the current per-file choices. */
  onPreview?: () => void;
  onClose: () => void;
  updateLabel: string;
  /** Inside the import detail: no card frame, no footer (the page owns the actions). */
  embedded?: boolean;
}) {
  const [state, setState] = createSignal<Loaded>({ phase: 'loading' });
  const up = () => props.row.upstream ?? [];
  const local = () => editedOf(props.row);
  const missing = () => missingOf(props.row);
  // Must match Project.tsx's rowKey: it is how the page knows this review was read.
  const key = () => `${props.row.id}|${props.row.commit}|${up().join(',')}|${props.row.local.join(',')}`;
  let gen = 0;
  onCleanup(() => gen++);

  createEffect(
    on(key, (k) => {
      const my = ++gen;
      const c = config();
      if (!c?.project) return;
      setState({ phase: 'loading' });
      const files = reviewFiles(up(), [...local(), ...missing()]);
      Promise.all(files.map((f) => reviewOne({ project: c.project as string, stackPath: c.stackPath }, props.row, props.payload, f, reviewMode(f, up(), local(), missing()) ?? 'upstream')))
        .then((res) => {
          if (my !== gen) return;
          setState({ phase: 'ready', files: res });
          props.onLoaded(k);
        })
        .catch((e) => {
          if (my === gen) setState({ phase: 'error', text: errText(e) });
        });
    }),
  );

  const head = () => reviewHeadline(up(), props.row.local, missing());
  const facts = () => [head().upstream, head().local, head().missing].filter(Boolean).join(' · ');
  const both = () => bothSides(up(), local());
  const bothList = () => bothFiles(up(), local());
  // Conflict markers are only a prospect while some both-changed file is still on Merge.
  const markersLeft = () => mergeFiles(bothList(), choicesFor(props.row.id)).length > 0;
  const ready = () => state().phase === 'ready';
  const banner = () => {
    const n = bothList().length;
    const lead = `${n === 1 ? '1 file' : `${n} files`} changed on both sides.`;
    return markersLeft() ? `${lead} Choose how to settle each; Merge writes conflict markers.` : `${lead} Each is settled by your choice.`;
  };

  return (
    <section class="review" data-embedded={props.embedded ? '' : undefined} aria-label={`Review changes to ${props.row.id}`}>
      <div class="review__head">
        <h3 class="review__title">Changes</h3>
        <Show when={facts()}>
          <span class="review__facts">{facts()}</span>
        </Show>
      </div>
      <Show when={both() && bothList().length}>
        <NoticeStrip
          tone="warning"
          actions={
            <Show when={props.onPreview}>
              <Button size="sm" disabled={props.busy || !ready()} title="See what updating would do to each file, without changing anything" onClick={() => props.onPreview?.()}>
                Preview
              </Button>
            </Show>
          }
        >
          {banner()}
        </NoticeStrip>
      </Show>
      <Show when={state().phase === 'loading'}>
        <p class="review__loading" role="status">Reading the files…</p>
      </Show>
      <Show when={state().phase === 'error' ? (state() as { text: string }).text : null}>
        {(t) => (
          <Alert tone="error" icon="alert" role="alert">
            {t()}
          </Alert>
        )}
      </Show>
      <Show when={state().phase === 'ready' ? (state() as { files: FileReview[] }).files : null}>
        {(files) => (
          <div class="review__files">
            <For each={files()}>
              {(f, i) => (
                <FileReviewDetails
                  file={f}
                  rowId={props.row.id}
                  busy={props.busy}
                  initialOpen={i() === 0 || files().length <= 2 || f.mode === 'both'}
                />
              )}
            </For>
          </div>
        )}
      </Show>
      <Show when={!props.embedded}>
        <div class="review__foot">
          <Button onClick={() => props.onClose()}>Close</Button>
          <Show when={up().length}>
            <Button variant={both() ? 'raised' : 'obsidian'} disabled={props.busy || !ready()} onClick={() => props.onUpdate()}>
              {props.updateLabel}
            </Button>
          </Show>
        </div>
      </Show>
    </section>
  );
}

/** One file: a compact summary line, its resolution pills when both sides changed it, and a lazy unified diff (Expand: side by side). */
function FileReviewDetails(props: {
  file: FileReview;
  rowId: string;
  busy: boolean;
  initialOpen: boolean;
}) {
  const [open, setOpen] = createSignal(props.initialOpen);
  const [wide, setWide] = createSignal(false);
  const f = props.file;
  const parts = f.kind === 'diff' ? statParts(f.ops) : [];
  // Both sides changed it, yet the lines match (the same edit, or only line endings): nothing to choose.
  const same = f.kind === 'diff' && parts.length === 0;
  const legend = diffLegend(f.mode);
  return (
    <details class="review__file" open={open()} data-mode={f.mode} onToggle={(ev) => setOpen(ev.currentTarget.open)}>
      <summary class="review__summary">
        <span class="review__chev" aria-hidden="true">
          <Icon name="chevronRight" size={12} />
        </span>
        <span class="review__name" title={f.file}>{f.file}</span>
        <span class="review__mode" data-mode={f.mode} title={modeCaption(f.mode)}>
          <span class="statedot" data-tone={MODE_TONE[f.mode]} aria-hidden="true" />
          {MODE_WORD[f.mode]}
        </span>
        <span class="review__stats">
          <Show when={f.kind === 'diff'} fallback={<span class="review__same">No diff</span>}>
            <Show when={parts.length} fallback={<span class="review__same">Same lines</span>}>
              <For each={parts}>{(p) => <span class={p.startsWith('+') ? 'review__add' : 'review__del'}>{p}</span>}</For>
            </Show>
          </Show>
        </span>
        <Show when={f.kind === 'diff' && !same}>
          <button
            type="button"
            class="review__expand"
            title="Expand: the two versions side by side"
            aria-label={`Expand ${f.file} side by side`}
            onClick={(ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              setWide(true);
            }}
          >
            <Icon name="maximize" size={13} />
          </button>
        </Show>
      </summary>
      <Show when={open()}>
        <div class="review__body">
          <Show when={f.mode === 'both' && !same}>
            <Segmented
              label={`What to do with ${f.file}`}
              value={choiceOf(props.rowId, f.file)}
              options={CHOICE_OPTIONS}
              disabled={props.busy}
              onChange={(v) => setChoice(props.rowId, f.file, v)}
            />
          </Show>
          <Show when={f.note}>
            <p class="review__caption">{f.note}</p>
          </Show>
          {f.kind === 'diff' ? (
            <Show when={!same} fallback={<p class="review__caption">{f.mode === 'both' ? 'Your copy already has the same lines as upstream.' : 'No line differences.'}</p>}>
              <DiffView ops={f.ops} label={`${MODE_WORD[f.mode]} ${f.file}`} legend={legend} />
            </Show>
          ) : null}
        </div>
      </Show>
      <Show when={wide() && f.kind === 'diff' ? f : null}>
        {(d) => (
          <Portal>
            <Modal onClose={() => setWide(false)}>
              <div class="sa-dialog__content diffdlg" role="dialog" aria-modal="true" aria-label={`${f.file}, side by side`} tabindex="-1" data-modal-content>
                <header class="diffdlg__head">
                  <span class="diffdlg__name">{f.file}</span>
                  <span class="review__mode" data-mode={f.mode}>
                    <span class="statedot" data-tone={MODE_TONE[f.mode]} aria-hidden="true" />
                    {MODE_WORD[f.mode]}
                  </span>
                  <span class="diffdlg__spacer" />
                  <button type="button" class="details__close" aria-label="Close" title="Close (Esc)" onClick={() => setWide(false)}>
                    <Icon name="x" size={14} />
                  </button>
                </header>
                <DiffView
                  ops={(d() as { ops: DiffOp[] }).ops}
                  label={`${MODE_WORD[f.mode]} ${f.file}`}
                  columns={{ left: legend.minus ?? 'Before', right: legend.plus }}
                />
              </div>
            </Modal>
          </Portal>
        )}
      </Show>
    </details>
  );
}
