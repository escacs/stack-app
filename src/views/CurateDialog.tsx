// Add to stack repo: curate one marketplace item into the stack checkout as
// a new catalog entry. The edit lands in the working tree; the Repo Changes
// tab is where it becomes a commit or a pull request.
import { For, Show, createSignal } from 'solid-js';
import { errText, repoCurateEntry } from '../bridge';
import { config } from '../store';
import { reloadCatalog } from '../catalog';
import { marketplaceInstallSource, type MarketplaceItem } from '../marketplace';
import { noteRepoAction, refreshRepoSync, repoStackDir } from '../repoSync';
import { href } from '../router';
import { Button, CliErr } from '../ui';
import { pushToast } from '../toast';
import { Field, Sheet } from './Sheet';
import { TagInput } from './TagInput';

const KINDS = ['skill', 'component', 'style', 'template'] as const;
const titleCase = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** `My Skill!` → `my-skill`: the folder name a curated entry gets by default. */
export function slugOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}

export function CurateDialog(props: { scenario: string; item: MarketplaceItem; onClose: () => void }) {
  const [kind, setKind] = createSignal<string>(props.item.kind === 'component' ? 'component' : 'skill');
  const [name, setName] = createSignal(slugOf(props.item.name));
  const [summary, setSummary] = createSignal(props.item.description ?? '');
  const [tags, setTags] = createSignal<string[]>([...(props.item.tags ?? [])]);
  const [busy, setBusy] = createSignal(false);
  const [err, setErr] = createSignal<string | null>(null);
  let nameRef: HTMLInputElement | undefined;

  async function submit(ev?: SubmitEvent): Promise<void> {
    ev?.preventDefault();
    if (busy() || !name().trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const out = await repoCurateEntry({
        stackDir: repoStackDir(),
        source: marketplaceInstallSource(props.item),
        kind: kind(),
        name: name().trim() || undefined,
        summary: summary().trim() || undefined,
        tags: tags().length ? tags() : undefined,
      });
      if (out.code !== 0) throw new Error(out.stderr.trim() || out.stdout.trim() || `Curate failed (exit ${out.code})`);
      // The CLI writes curated entries to `<kind>s/<name>`.
      noteRepoAction(`${kind()}s/${name().trim()}`, 'add');
      await Promise.all([reloadCatalog(config()), refreshRepoSync()]);
      pushToast({
        tone: 'success',
        title: `Added ${props.item.title} to the stack repo`,
        description: 'It is in the working tree. Review it in Repo › Changes.',
      });
      props.onClose();
      location.hash = href(props.scenario, 'repo', 'changes');
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={`Add “${props.item.title}” to the stack repo`}
      description={<span class="mono">{marketplaceInstallSource(props.item)}</span>}
      onClose={props.onClose}
      initialFocus={() => nameRef}
      footer={
        <>
          <span class="sheet__note">Lands in Repo › Changes, ready for a pull request.</span>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="obsidian" disabled={busy() || !name().trim()} onClick={() => void submit()}>
            {busy() ? 'Adding…' : 'Add to stack repo'}
          </Button>
        </>
      }
    >
      <form class="fields" onSubmit={(ev) => void submit(ev)}>
        <Show when={err()}>{(m) => <CliErr text={m()} />}</Show>
        <Field label="Kind" for="curate-kind">
          <span class="repo-select">
            <select id="curate-kind" value={kind()} onChange={(ev) => setKind(ev.currentTarget.value)}>
              <For each={KINDS}>
                {(k) => (
                  <option value={k} selected={k === kind()}>
                    {titleCase(k)}
                  </option>
                )}
              </For>
            </select>
          </span>
        </Field>
        <Field label="Name" for="curate-name" hint={`${kind()}s/${name().trim() || '…'}`}>
          <input id="curate-name" ref={nameRef} type="text" class="mono" value={name()} onInput={(ev) => setName(ev.currentTarget.value)} placeholder="my-entry" required />
        </Field>
        <Field label="Summary" for="curate-summary">
          <input id="curate-summary" type="text" value={summary()} onInput={(ev) => setSummary(ev.currentTarget.value)} placeholder="One line on what this entry is for" />
        </Field>
        <Field label="Tags">
          <TagInput label="Tags" tags={tags()} onChange={setTags} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
