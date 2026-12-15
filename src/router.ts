// Hash routing. The mock bridge reads its scenario from the same hash, so
// both share one shape: `#<scenario>,<route…>` — e.g. `#populated,/browse`
// or `#conflicts,/project`. A bare `#empty` (or no hash) means
// scenario-only with the default (project) route; a bare `#/browse` means
// route-only.
export type Hash = { scenario: string; segs: string[] };

/** Top-level view: Home hub, project page, browse catalog, marketplaces, stack repo management, settings, or no such route. */
export type View = 'home' | 'project' | 'browse' | 'marketplaces' | 'repo' | 'settings' | 'missing';

/** The header destinations, in order. Home and Settings are not tabs (brand and gear reach them). */
export const DESTINATIONS = ['project', 'browse', 'marketplaces', 'repo'] as const;
export type Destination = (typeof DESTINATIONS)[number];

/** The destination tab a view lights up, or null on Home, Settings and unknown routes. */
export function destinationOf(view: View): Destination | null {
  return (DESTINATIONS as readonly string[]).includes(view) ? (view as Destination) : null;
}

/**
 * Map route segments onto a view. `installed` is the old project-page route
 * and stays working as an alias so old links don't break.
 */
export function resolveView(segs: string[]): View {
  const v = segs[0] ?? '';
  if (v === '' || v === 'home') return 'home';
  if (v === 'project' || v === 'installed') return 'project';
  if (v === 'browse') return 'browse';
  if (v === 'marketplaces') return 'marketplaces';
  if (v === 'repo') return 'repo';
  if (v === 'settings') return 'settings';
  // Old `#/presets` links: Presets is a catalog kind now (see `legacyRedirect`).
  if (v === 'presets') return 'browse';
  return 'missing';
}

/**
 * Old routes that moved. Returns the segments to replace the URL with, or
 * null when the route stands:
 * - `#/presets` is the Presets kind of Browse;
 * - marketplaces are their own destination (`#/marketplaces`), whether the
 *   old link came through Browse or the Repo tab;
 * - the Repo Permissions tab became the role chip's popover (`#/repo/catalog`);
 * - old Settings anchors (`#/settings/settings-remotes`) land on their tab.
 */
export function legacyRedirect(segs: string[]): string[] | null {
  if (segs[0] === 'presets') return ['browse', 'presets'];
  if (segs[0] === 'browse' && segs[1] === 'marketplaces') return ['marketplaces'];
  if (segs[0] === 'repo' && segs[1] === 'marketplaces') return ['marketplaces'];
  if (segs[0] === 'repo' && segs[1] === 'access') return ['repo', 'catalog'];
  if (segs[0] === 'settings' && segs[1] && !isSettingsTab(segs[1])) {
    const tab = SETTINGS_ANCHORS[segs[1]];
    return tab ? ['settings', tab] : ['settings'];
  }
  return null;
}

/** Settings is four tabs; the tab lives in the route (`#/settings/stack`). */
export const SETTINGS_TABS = [
  { key: 'general', label: 'General' },
  { key: 'stack', label: 'Stack' },
  { key: 'integrations', label: 'Integrations' },
  { key: 'shortcuts', label: 'Shortcuts' },
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]['key'];

export const isSettingsTab = (s: string): s is SettingsTab => SETTINGS_TABS.some((t) => t.key === s);

/** The old scroll-spy anchors, each mapped to the tab that holds its settings now. */
export const SETTINGS_ANCHORS: Readonly<Record<string, SettingsTab>> = {
  'settings-account': 'stack',
  'settings-stack': 'stack',
  'settings-advanced': 'stack',
  'settings-appearance': 'general',
  'settings-shortcuts': 'shortcuts',
  'settings-integrations': 'integrations',
  'settings-remotes': 'integrations',
};

/** The Settings tab a route opens (`#/settings` → General). */
export function resolveSettingsTab(segs: string[]): SettingsTab {
  const t = segs[0] === 'settings' ? segs[1] ?? '' : '';
  if (isSettingsTab(t)) return t;
  return SETTINGS_ANCHORS[t] ?? 'general';
}

export const DEFAULT_SCENARIO = 'populated';

export function parseHash(hash: string): Hash {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  const ci = h.indexOf(',');
  if (ci < 0) {
    if (!h) return { scenario: DEFAULT_SCENARIO, segs: [] };
    if (h.startsWith('/')) return { scenario: DEFAULT_SCENARIO, segs: segsOf(h) };
    return { scenario: h.split('/')[0] || DEFAULT_SCENARIO, segs: segsOf(h) };
  }
  return {
    scenario: h.slice(0, ci) || DEFAULT_SCENARIO,
    segs: segsOf(h.slice(ci + 1)),
  };
}

// `#/browse/skills/foo` (no scenario): the first segment after the leading
// slash is the route; a scenario-looking first segment without a leading
// slash (e.g. `#empty`) is scenario-only, home route.
function segsOf(h: string): string[] {
  const parts = h.split('/').filter(Boolean);
  if (!h.startsWith('/') && parts.length) parts.shift();
  return parts.map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
}

export function href(scenario: string, ...segs: string[]): string {
  const enc = segs.map((s) => s.split('/').map(encodeURIComponent).join('/')).join('/');
  return `#${scenario},/${enc}`;
}
