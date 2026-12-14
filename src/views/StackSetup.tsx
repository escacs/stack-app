// First-run gate: when the stack checkout does not validate, every
// stack_run would fail — show the one actionable error and the way out
// instead of the views. Rendered by App above the router.
import { Show, createSignal } from 'solid-js';
import { errText, pickFolder } from '../bridge';
import { Alert, Button, CliErr, HumanBody, Rich } from '../ui';
import { humanizeCliError } from '../humanize';
import { BrandMark } from '../icons';
import {
  chooseStackPath,
  clearStackPath,
  config,
  createLocalStack,
  provisionCheckout,
  revalidateStack,
  setShowSetup,
  stack,
} from '../store';

export default function StackSetup() {
  const [notice, setNotice] = createSignal<string | null>(null);
  const [repoInput, setRepoInput] = createSignal(config()?.stackRepo ?? '');
  const [busy, setBusy] = createSignal<'get' | 'create' | 'pick' | 'auto' | null>(null);

  async function get() {
    setBusy('get');
    setNotice(null);
    const repo = repoInput().trim();
    setNotice(await provisionCheckout(repo ? { repo } : undefined));
    setBusy(null);
  }

  async function createNew() {
    setBusy('create');
    setNotice(null);
    try {
      const dir = await pickFolder();
      if (dir) setNotice(await createLocalStack(dir));
    } catch (err) {
      setNotice(errText(err));
    } finally {
      setBusy(null);
    }
  }

  async function pick() {
    setBusy('pick');
    setNotice(await chooseStackPath());
    setBusy(null);
  }

  async function auto() {
    setBusy('auto');
    setNotice(null);
    await clearStackPath();
    setBusy(null);
  }

  // Which check actually failed decides the heading, the message and the
  // primary action: Node missing -> the Node fix; otherwise -> Clone / Create / Pick.
  const nodeBroken = () => stack()?.node?.ok === false;
  const reason = () => {
    const e = stack()?.error?.trim();
    if (e && e !== '.') return e;
    return nodeBroken()
      ? (stack()?.node?.error ?? 'Node.js 22 or newer was not found.')
      : 'No usable stack repository checkout was found.';
  };

  return (
    <div class="onboard">
      <div class="onboard__mark">
        <BrandMark />
      </div>
      <h1 class="prompt">{nodeBroken() ? 'Install Node.js' : 'Set up your stack repository'}</h1>
      <p class="onboard__lead">
        {nodeBroken()
          ? 'The app runs the stack CLI with Node.js 22 or newer.'
          : 'Clone a stack repository, create a new local stack repository, or pick an existing local checkout.'}
      </p>
      <Show
        when={!stack()?.valid}
        fallback={
          <Alert
            tone="success"
            role="status"
            actions={<Button variant="obsidian" size="sm" onClick={() => setShowSetup(false)}>Back to the app</Button>}
          >
            The stack repository was found and works. Pick or clone another repository below only if you want to switch.
          </Alert>
        }
      >
        <Alert tone="error" icon="alert" role="alert" class="humanerr">
          <HumanBody human={humanizeCliError(reason(), { run: () => {} })} />
        </Alert>
      </Show>
      <Show when={stack()?.path}>
        {(p) => <p class="dimtxt"><Rich text={`Looked for the stack repository in \`${p()}\`${stack()?.source === 'settings' ? ' (the folder you picked)' : ''}.`} /></p>}
      </Show>
      <Show when={notice()}>
        <CliErr text={notice() ?? ''} />
      </Show>
      <Show when={!nodeBroken()}>
        <form
          class="setup-repo"
          onSubmit={(ev) => {
            ev.preventDefault();
            void get();
          }}
        >
          <label class="t3field">
            <span class="t3field__label">Repository URL or owner/repo <span class="t3field__opt">(optional)</span></span>
            <input
              type="text"
              value={repoInput()}
              onInput={(ev) => setRepoInput(ev.currentTarget.value)}
              placeholder="org/stack or https://github.com/org/stack.git"
              autocomplete="off"
              spellcheck={false}
              disabled={busy() !== null}
            />
          </label>
        </form>
      </Show>
      <p class="actions">
        <Show
          when={nodeBroken()}
          fallback={
            <>
              <Button variant="obsidian" disabled={busy() !== null} onClick={() => void get()}>
                {busy() === 'get' ? 'Cloning…' : repoInput().trim() ? 'Clone repository' : 'Get stack'}
              </Button>
              <Button disabled={busy() !== null} onClick={() => void createNew()}>
                {busy() === 'create' ? 'Creating…' : 'Create local stack…'}
              </Button>
              <Button disabled={busy() !== null} onClick={() => void pick()}>
                {busy() === 'pick' ? 'Picking…' : 'Pick existing folder…'}
              </Button>
              <Button variant="ghost" onClick={() => void revalidateStack()}>Re-check</Button>
            </>
          }
        >
          <a
            class="sa-button sa-button--obsidian sa-button--md"
            href="https://nodejs.org/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Get Node.js
          </a>
          <Button onClick={() => void revalidateStack()}>Re-check</Button>
          <Button variant="ghost" disabled={busy() !== null} onClick={() => void pick()}>
            {busy() === 'pick' ? 'Picking…' : 'Pick existing folder…'}
          </Button>
        </Show>
        <Show when={config()?.stackPath}>
          <Button
            variant="ghost"
            title="forget the saved folder, back to the automatic lookup"
            disabled={busy() !== null}
            onClick={() => void auto()}
          >
            {busy() === 'auto' ? 'Auto…' : 'Use automatic lookup'}
          </Button>
        </Show>
      </p>
    </div>
  );
}
