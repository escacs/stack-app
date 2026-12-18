// The one 48px window header (the OS frame is off, decorations: false):
// traffic lights (real minimize / maximize / close), the brand mark (goes
// Home), and three slots the app fills once onboarding is done: the
// project / worktree scope switcher (after the brand), the destination tabs
// (center) and the status / Settings / account cluster (right). No
// breadcrumb: the scope switcher is the location.
// Always rendered, even during onboarding: a frameless window needs its
// close button. Under the mock bridge the window calls resolve to no-ops.
import type { JSX } from 'solid-js';
import { Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { BrandMark } from '../icons';
import { appVersion } from '../store';
import { isNightly } from '../version';
import { currentWindowLabel } from '../windowShape';

function winCmd(cmd: 'close' | 'minimize' | 'toggle_maximize') {
  return () => {
    const label = currentWindowLabel();
    if (label) void invoke(`plugin:window|${cmd}`, { label }).catch(() => {});
  };
}

export default function TitleBar(props: {
  homeHref?: string;
  scope?: JSX.Element;
  center?: JSX.Element;
  right?: JSX.Element;
}) {
  // Dragging and double-click-to-maximize are Tauri's own: its injected script
  // handles `data-tauri-drag-region` (start_dragging, internal_toggle_maximize),
  // which needs `core:window:allow-start-dragging` in capabilities/default.json.
  // No dblclick handler here: it would toggle a second time and undo it.
  return (
    <header id="titlebar" class="sa-shell__titlebar" data-tauri-drag-region>
      <div class="sa-shell__titlebar-left" data-tauri-drag-region>
        <div class="sa-shell__traffic" role="group" aria-label="window controls">
          <button
            type="button"
            class="sa-shell__traffic-btn sa-shell__traffic-btn--close"
            tabindex="-1"
            title="close"
            aria-label="close"
            onClick={winCmd('close')}
          />
          <button
            type="button"
            class="sa-shell__traffic-btn sa-shell__traffic-btn--minimize"
            tabindex="-1"
            title="minimize"
            aria-label="minimize"
            onClick={winCmd('minimize')}
          />
          <button
            type="button"
            class="sa-shell__traffic-btn sa-shell__traffic-btn--maximize"
            tabindex="-1"
            title="maximize"
            aria-label="maximize"
            onClick={winCmd('toggle_maximize')}
          />
        </div>
        <div class="sa-shell__brand" data-tauri-drag-region>
          <Show
            when={props.homeHref}
            fallback={
              <span class="sa-shell__brand-static">
                <BrandMark />
                <span class="sa-shell__brand-title">stack</span>
              </span>
            }
          >
            {(home) => (
              <a class="sa-shell__brand-link" href={home()} title="Home" aria-label="Stack, go to Home">
                <BrandMark />
                <span class="sa-shell__brand-title">stack</span>
              </a>
            )}
          </Show>
          <Show when={isNightly(appVersion())}>
            <span
              class="sa-shell__channel"
              title={`Nightly build v${appVersion()}: ahead of the next stable release, expect rough edges. It updates itself to the next stable release.`}
            >
              nightly
            </span>
          </Show>
        </div>
        <Show when={props.scope}>
          <div class="sa-shell__scope">{props.scope}</div>
        </Show>
      </div>
      <div class="sa-shell__titlebar-center" data-tauri-drag-region>{props.center}</div>
      <div class="sa-shell__titlebar-right" data-tauri-drag-region>{props.right}</div>
    </header>
  );
}
