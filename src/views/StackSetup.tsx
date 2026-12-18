// First-run gate: when the stack checkout does not validate, every
// stack_run would fail — show a calm setup screen (or the one actionable
// error when Node or a configured folder failed) instead of the views.
// Rendered by App above the router.
import '../styles/lazy/onboard.css';
import { Show, createSignal, onCleanup, onMount } from 'solid-js';
import { errText, pickFolder } from '../bridge';
import { Alert, Button, CliErr, HumanBody, Rich } from '../ui';
import { humanizeCliError } from '../humanize';
import { BrandMark, Icon } from '../icons';
import { cloneDestPreview, isFirstRunSetup } from '../onboard';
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

// Accepts `owner/repo` or a git URL (https, ssh, scp-style). Anything else
// keeps the Clone button disabled, so an empty field never falls back to a
// default (private) repository.
const OWNER_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GIT_URL = /^(?:https:\/\/|ssh:\/\/|git@)[^\s]+$/;
export function isCloneTarget(raw: string): boolean {
  const v = raw.trim();
  if (!v || v.startsWith('-')) return false;
  return OWNER_REPO.test(v) || GIT_URL.test(v);
}

export default function StackSetup() {
  const [notice, setNotice] = createSignal<string | null>(null);
  const [repoInput, setRepoInput] = createSignal(config()?.stackRepo ?? '');
  const [busy, setBusy] = createSignal<'get' | 'create' | 'pick' | 'auto' | 'recheck' | null>(null);

  const canClone = () => isCloneTarget(repoInput());

  // Escape leaves setup when it was opened over a working stack.
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && stack()?.valid && busy() === null) {
      e.preventDefault();
      setShowSetup(false);
    }
  };
  onMount(() => addEventListener('keydown', onEscape));
  onCleanup(() => removeEventListener('keydown', onEscape));

  async function get() {
    const repo = repoInput().trim();
    if (!isCloneTarget(repo)) return;
    setBusy('get');
    setNotice(null);
    setNotice(await provisionCheckout({ repo }));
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

  async function recheck() {
    setBusy('recheck');
    setNotice(null);
    await revalidateStack();
    setBusy(null);
  }

  // Which check actually failed decides the heading, the message and the
  // primary action: Node missing -> the Node fix; fresh install -> calm
  // welcome without a red alert; broken path -> actionable error + options.
  const nodeBroken = () => stack()?.node?.ok === false;
  const firstRun = () => isFirstRunSetup(stack(), config()?.stackPath);
  const reason = () => {
    const e = stack()?.error?.trim();
    if (e && e !== '.') return e;
    return nodeBroken()
      ? (stack()?.node?.error ?? 'Node.js 22 or newer was not found.')
      : 'No usable stack repository checkout was found.';
  };
  const heading = () => {
    if (nodeBroken()) return 'Install Node.js 22+';
    if (stack()?.valid) return 'Switch stack repository';
    return firstRun() ? 'Connect a stack repository' : 'Fix your stack repository';
  };
  const lead = () => {
    if (nodeBroken()) return 'Stack runs operations with Node.js 22 or newer. Install it, then check again.';
    if (stack()?.valid) return 'Clone another repository, create a new local stack, or pick an existing folder.';
    return 'A stack repository stores your reusable skills, components, styles and presets. Choose how to start.';
  };

  return (
    <div class="onboard">
      <div class="onboard__mark">
        <BrandMark />
      </div>
      <Show when={firstRun()}>
        <p class="onboard__step">Welcome to Stack</p>
      </Show>
      <h1 class="prompt">{heading()}</h1>
      <p class="onboard__lead">{lead()}</p>

      <Show when={stack()?.valid}>
        <Alert
          tone="success"
          role="status"
          actions={
            <Button variant="obsidian" size="sm" onClick={() => setShowSetup(false)}>
              Back to the app
            </Button>
          }
        >
          Your current stack repository works. Choose another below only if you want to switch.
        </Alert>
      </Show>

      <Show when={!stack()?.valid && !firstRun()}>
        <Alert tone="error" role="alert" class="humanerr">
          <HumanBody human={humanizeCliError(reason(), { run: () => {} })} />
        </Alert>
      </Show>

      <Show when={!firstRun() && !nodeBroken() ? stack()?.path : null}>
        {(p) => (
          <p class="onboard__path dimtxt">
            <Rich text={`Looked in \`${p()}\`${stack()?.source === 'settings' ? ' (saved folder)' : ''}.`} />
          </p>
        )}
      </Show>

      <Show when={notice()}>
        <CliErr text={notice() ?? ''} />
      </Show>

      <Show
        when={!nodeBroken()}
        fallback={
          <div class="onboard__actions">
            <a
              class="sa-button sa-button--obsidian sa-button--md"
              href="https://nodejs.org/"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="arrowUpRight" size={14} /> Get Node.js
            </a>
            <Button disabled={busy() !== null} onClick={() => void recheck()}>
              <Icon name="refresh" size={14} /> {busy() === 'recheck' ? 'Checking…' : 'Check again'}
            </Button>
            <Button variant="ghost" disabled={busy() !== null} onClick={() => void pick()}>
              {busy() === 'pick' ? 'Picking…' : 'Pick existing folder…'}
            </Button>
          </div>
        }
      >
        <div class="setup-options" role="region" aria-label="Stack repository options">
          <form
            class="setup-opt setup-opt--clone"
            onSubmit={(ev) => {
              ev.preventDefault();
              void get();
            }}
          >
            <div class="setup-opt__head">
              <span class="setup-opt__icon" aria-hidden="true">
                <Icon name="download" size={16} />
              </span>
              <div class="setup-opt__copy">
                <label class="setup-opt__title" for="setup-repo-input">Clone a repository</label>
                <p class="setup-opt__desc">
                  Uses your existing <code class="mono">gh</code> login or SSH keys · clones into{' '}
                  <code class="mono">{cloneDestPreview(repoInput())}</code>
                </p>
              </div>
            </div>
            <div class="setup-opt__row">
              <input
                id="setup-repo-input"
                class="setup-opt__input"
                type="text"
                value={repoInput()}
                onInput={(ev) => setRepoInput(ev.currentTarget.value)}
                placeholder="owner/repo or https://github.com/org/stack.git"
                autocomplete="off"
                spellcheck={false}
                disabled={busy() !== null}
              />
              <Button
                type="submit"
                variant={canClone() ? 'obsidian' : 'secondary'}
                disabled={busy() !== null || !canClone()}
                title={canClone() ? undefined : 'Enter owner/repo or a Git URL to clone'}
              >
                {busy() === 'get' ? 'Cloning…' : 'Clone'}
              </Button>
            </div>
          </form>

          <div class="setup-opt">
            <div class="setup-opt__head">
              <span class="setup-opt__icon" aria-hidden="true">
                <Icon name="plus" size={16} />
              </span>
              <div class="setup-opt__copy">
                <span class="setup-opt__title">Create a new local stack</span>
                <p class="setup-opt__desc">Scaffold a fresh Git-backed stack repository in a folder you choose.</p>
              </div>
              <Button
                variant={canClone() ? 'secondary' : 'obsidian'}
                disabled={busy() !== null}
                onClick={() => void createNew()}
              >
                {busy() === 'create' ? 'Creating…' : 'Create…'}
              </Button>
            </div>
          </div>

          <div class="setup-opt">
            <div class="setup-opt__head">
              <span class="setup-opt__icon" aria-hidden="true">
                <Icon name="folder" size={16} />
              </span>
              <div class="setup-opt__copy">
                <span class="setup-opt__title">Use an existing folder</span>
                <p class="setup-opt__desc">Point Stack at a repository you already cloned on this computer.</p>
              </div>
              <Button disabled={busy() !== null} onClick={() => void pick()}>
                {busy() === 'pick' ? 'Picking…' : 'Pick folder…'}
              </Button>
            </div>
          </div>
        </div>
      </Show>

      <div class="onboard__foot">
        <Show when={!nodeBroken()}>
          <button
            type="button"
            class="linklike"
            disabled={busy() !== null}
            onClick={() => void recheck()}
          >
            {busy() === 'recheck' ? 'Checking…' : 'Re-check automatically'}
          </button>
        </Show>
        <Show when={config()?.stackPath}>
          <button
            type="button"
            class="linklike"
            title="Forget the saved folder and return to automatic lookup"
            disabled={busy() !== null}
            onClick={() => void auto()}
          >
            {busy() === 'auto' ? 'Resetting…' : 'Use automatic lookup'}
          </button>
        </Show>
      </div>
    </div>
  );
}
