// Tests for hash routing (src/router.ts): scenario/route splitting.
import { describe, expect, it } from 'vitest';
import { destinationOf, href, legacyRedirect, parseHash, resolveSettingsTab, resolveView } from './router';

describe('parseHash', () => {
  it('defaults an empty hash to populated + home', () => {
    expect(parseHash('')).toEqual({ scenario: 'populated', segs: [] });
    expect(parseHash('#')).toEqual({ scenario: 'populated', segs: [] });
  });

  it('splits scenario,route', () => {
    expect(parseHash('#conflicts,/project')).toEqual({ scenario: 'conflicts', segs: ['project'] });
    expect(parseHash('#populated,/browse/skills/file-pr')).toEqual({
      scenario: 'populated',
      segs: ['browse', 'skills', 'file-pr'],
    });
  });

  it('treats a bare word as scenario-only (home route)', () => {
    expect(parseHash('#empty')).toEqual({ scenario: 'empty', segs: [] });
  });

  it('treats a bare /route as route-only', () => {
    expect(parseHash('#/browse')).toEqual({ scenario: 'populated', segs: ['browse'] });
  });

  it('decodes segments', () => {
    expect(parseHash('#populated,/browse/skills/a%20b')).toEqual({
      scenario: 'populated',
      segs: ['browse', 'skills', 'a b'],
    });
  });
});

describe('href', () => {
  it('encodes per segment and keeps entry slashes', () => {
    expect(href('populated', 'browse', 'skills/a b')).toBe('#populated,/browse/skills/a%20b');
    expect(href('empty')).toBe('#empty,/');
  });
});

describe('resolveView', () => {
  it('defaults an empty route and /home to the home hub', () => {
    expect(resolveView([])).toBe('home');
    expect(resolveView(['home'])).toBe('home');
  });

  it('maps project, browse, repo, and settings routes', () => {
    expect(resolveView(['project'])).toBe('project');
    expect(resolveView(['browse'])).toBe('browse');
    expect(resolveView(['browse', 'skills', 'file-pr'])).toBe('browse');
    expect(resolveView(['repo'])).toBe('repo');
    expect(resolveView(['repo', 'catalog'])).toBe('repo');
    expect(resolveView(['repo', 'marketplaces'])).toBe('repo');
    expect(resolveView(['repo', 'access'])).toBe('repo');
    expect(resolveView(['settings'])).toBe('settings');
  });

  it('redirects the old presets route into Browse', () => {
    expect(resolveView(['presets'])).toBe('browse');
    expect(legacyRedirect(['presets'])).toEqual(['browse', 'presets']);
    expect(legacyRedirect(['browse', 'presets'])).toBeNull();
    expect(legacyRedirect(['project'])).toBeNull();
  });

  it('maps the marketplaces destination', () => {
    expect(resolveView(['marketplaces'])).toBe('marketplaces');
  });

  it('redirects moved marketplace, permissions and settings routes', () => {
    expect(legacyRedirect(['browse', 'marketplaces'])).toEqual(['marketplaces']);
    expect(legacyRedirect(['repo', 'marketplaces'])).toEqual(['marketplaces']);
    expect(legacyRedirect(['repo', 'access'])).toEqual(['repo', 'catalog']);
    expect(legacyRedirect(['repo', 'catalog', 'skills', 'x'])).toBeNull();
    expect(legacyRedirect(['settings', 'settings-remotes'])).toEqual(['settings', 'integrations']);
    expect(legacyRedirect(['settings', 'nope'])).toEqual(['settings']);
    expect(legacyRedirect(['settings', 'stack'])).toBeNull();
    expect(legacyRedirect(['settings'])).toBeNull();
  });

  it('keeps the old installed route as a project alias', () => {
    expect(resolveView(['installed'])).toBe('project');
  });

  it('reports unknown routes as missing', () => {
    expect(resolveView(['nope'])).toBe('missing');
  });
});

describe('destinationOf', () => {
  it('lights one header tab per working view and none on Home or Settings', () => {
    expect(destinationOf('project')).toBe('project');
    expect(destinationOf('browse')).toBe('browse');
    expect(destinationOf('marketplaces')).toBe('marketplaces');
    expect(destinationOf('repo')).toBe('repo');
    expect(destinationOf('home')).toBeNull();
    expect(destinationOf('settings')).toBeNull();
    expect(destinationOf('missing')).toBeNull();
  });
});

describe('resolveSettingsTab', () => {
  it('defaults to General and reads the tab from the route', () => {
    expect(resolveSettingsTab(['settings'])).toBe('general');
    expect(resolveSettingsTab(['settings', 'shortcuts'])).toBe('shortcuts');
    expect(resolveSettingsTab(['settings', 'settings-appearance'])).toBe('general');
    expect(resolveSettingsTab(['settings', 'settings-account'])).toBe('stack');
    expect(resolveSettingsTab(['home'])).toBe('general');
  });
});
