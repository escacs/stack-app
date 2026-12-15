// Navigation the shell and the palette share: go to a view, and the `/`
// catalog search (Browse owns the one search box; elsewhere it lands there
// first, then focuses it).
import { actionFor } from './actions';
import { href, parseHash } from './router';

/** Browse registers this while mounted: it closes its open entry, or reopens the last one. */
export const BROWSE_TOGGLE_DETAILS = 'browse-toggle-details';

export const currentScenario = (): string => parseHash(location.hash).scenario;

export function go(view: 'home' | 'project' | 'browse' | 'marketplaces' | 'repo' | 'settings'): void {
  location.hash = href(currentScenario(), view);
}

/** Browse, scoped to the Presets kind. */
export function goPresets(): void {
  location.hash = href(currentScenario(), 'browse', 'presets');
}

/** The Marketplaces destination (external skills and component registries). */
export function goMarketplaces(): void {
  location.hash = href(currentScenario(), 'marketplaces');
}

/**
 * Close the details pane of the current list (Project, Browse or Repo
 * catalog), or reopen the last one closed this way: the old sidebar
 * shortcut's new job. Browse owns its route shape (an entry id or a kind),
 * so it handles the toggle itself.
 */
let lastDetail: string | null = null;
export function toggleDetails(): void {
  const { scenario, segs } = parseHash(location.hash);
  const head = segs[0];
  if (head === 'browse') {
    void actionFor(BROWSE_TOGGLE_DETAILS)?.run();
    return;
  }
  if (head === 'project' || head === 'installed') {
    if (segs.length > 1) {
      lastDetail = location.hash;
      location.hash = href(scenario, 'project');
    } else if (lastDetail && parseHash(lastDetail).segs[0] === head) location.hash = lastDetail;
    return;
  }
  if (head === 'repo' && (segs[1] ?? 'catalog') === 'catalog') {
    if (segs.length > 2) {
      lastDetail = location.hash;
      location.hash = href(scenario, 'repo', 'catalog');
    } else if (lastDetail && parseHash(lastDetail).segs[0] === 'repo') location.hash = lastDetail;
  }
}

export function goSearch(): void {
  const focus = (): boolean => {
    const el = document.getElementById('q');
    if (el) el.focus();
    return !!el;
  };
  if (parseHash(location.hash).segs[0] === 'browse') {
    focus();
    return;
  }
  go('browse');
  // Browse mounts on the hash change; the prompt exists a tick later.
  setTimeout(focus, 60);
}
