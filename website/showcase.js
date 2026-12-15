/* Stack showcase: interactive native replica of the desktop app's four screens.
   Mounts into #stack-showcase. Follows the .stage__tabs tablist (#st-home, #st-browse,
   #st-detail, #st-changes) and exposes window.StackShowcase.select(screenId). */
(function () {
  'use strict';

  var SCREENS = ['home', 'browse', 'detail', 'changes'];
  var LABELS = { home: 'Home', browse: 'Catalog', detail: 'Entry detail', changes: 'Changes and pull requests' };

  /* ---------- Icons: 24-unit paths, cropped to a 20-unit box, stroke 1.5 ---------- */
  var P = {
    folder: '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h3.6l2 2H19a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
    refresh: '<g class="i-spin"><path d="M19.5 11A7.5 7.5 0 0 0 5.6 7.2"/><path d="M5 3.8v3.7h3.7"/><path d="M4.5 13a7.5 7.5 0 0 0 13.9 3.8"/><path d="M19 20.2v-3.7h-3.7"/></g>',
    gear: '<path d="M12.22 3h-.44a1.8 1.8 0 0 0-1.8 1.8v.16a1.8 1.8 0 0 1-.9 1.56l-.39.22a1.8 1.8 0 0 1-1.8 0l-.13-.07a1.8 1.8 0 0 0-2.46.66l-.22.38a1.8 1.8 0 0 0 .66 2.46l.13.09a1.8 1.8 0 0 1 .9 1.55v.46a1.8 1.8 0 0 1-.9 1.57l-.13.08a1.8 1.8 0 0 0-.66 2.46l.22.38a1.8 1.8 0 0 0 2.46.66l.13-.07a1.8 1.8 0 0 1 1.8 0l.39.22a1.8 1.8 0 0 1 .9 1.56v.16a1.8 1.8 0 0 0 1.8 1.8h.44a1.8 1.8 0 0 0 1.8-1.8v-.16a1.8 1.8 0 0 1 .9-1.56l.39-.22a1.8 1.8 0 0 1 1.8 0l.13.07a1.8 1.8 0 0 0 2.46-.66l.22-.39a1.8 1.8 0 0 0-.66-2.46l-.13-.07a1.8 1.8 0 0 1-.9-1.57v-.45a1.8 1.8 0 0 1 .9-1.57l.13-.08a1.8 1.8 0 0 0 .66-2.46l-.22-.38a1.8 1.8 0 0 0-2.46-.66l-.13.07a1.8 1.8 0 0 1-1.8 0l-.39-.22a1.8 1.8 0 0 1-.9-1.56V4.8A1.8 1.8 0 0 0 12.22 3z"/><circle cx="12" cy="12" r="2.75"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    arrow: '<path d="M5.5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>',
    layers: '<path d="M12 3.5 3.5 8 12 12.5 20.5 8z"/><path d="m3.5 12 8.5 4.5 8.5-4.5"/><path d="m3.5 16 8.5 4.5 8.5-4.5"/>',
    branch: '<path d="M6.5 4v11"/><circle cx="17.5" cy="6.5" r="2.5"/><circle cx="6.5" cy="17.5" r="2.5"/><path d="M17.5 9a8.5 8.5 0 0 1-8.5 8.5"/>',
    pull: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>',
    skill: '<path d="m5 7 4.5 5L5 17M12 17.5h7"/>',
    component: '<path d="M12 3.5 4.5 7.75v8.5L12 20.5l7.5-4.25v-8.5z"/><path d="M4.5 7.75 12 12l7.5-4.25M12 12v8.5"/>',
    style: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c.9 0 1.4-.7 1.4-1.4 0-.4-.2-.8-.5-1.1-.3-.3-.5-.7-.5-1.1 0-.8.7-1.5 1.5-1.5H16a4.5 4.5 0 0 0 4.5-4.5c0-4.1-3.8-7.4-8.5-7.4z"/><circle cx="7.75" cy="11.5" r=".9"/><circle cx="10.25" cy="7.6" r=".9"/><circle cx="14.6" cy="7.9" r=".9"/>',
    template: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.5h16M9.5 9.5V20"/>',
    system: '<rect x="4" y="4.5" width="16" height="6" rx="1.5"/><rect x="4" y="13.5" width="16" height="6" rx="1.5"/><path d="M7.5 7.5h.01M7.5 16.5h.01"/>',
    worker: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/>',
    preset: '<path d="m12 3.5 7.5 4.25v8.5L12 20.5l-7.5-4.25v-8.5z"/><path d="M12 12v8.5M12 12l7.5-4.25M12 12 4.5 7.75"/>',
    list: '<path d="M9 6.5h10.5M9 12h10.5M9 17.5h10.5M4.75 6.5h.01M4.75 12h.01M4.75 17.5h.01"/>',
    pencil: '<path d="M4.5 19.5h3.75L19 8.75 15.25 5 4.5 15.75z"/><path d="m13.25 7 3.75 3.75"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5a13 13 0 0 1 0 17M12 3.5a13 13 0 0 0 0 17"/>',
    shield: '<path d="M12 3.5 19 6.5v5.25c0 4.25-2.9 7.2-7 8.75-4.1-1.55-7-4.5-7-8.75V6.5z"/>',
    sidebar: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/>',
    okc: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.25 2.5 2.5 4.5-5"/>',
    check: '<path d="m5.5 12.5 4 4 9-9.5"/>',
    left: '<path d="m14.5 6-6 6 6 6"/>',
    down: '<path d="m6.5 9.5 5.5 5.5 5.5-5.5"/>',
    more: '<circle cx="6" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18" cy="12" r=".9"/>',
    ext: '<path d="M13.5 4.5h6v6M19.5 4.5l-8.5 8.5"/><path d="M17.5 14v4.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1H10"/>',
    file: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5"/>',
    update: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.25 2.5 2.5 4.5-5"/>'
  };
  function ico(name) {
    return '<svg class="i" viewBox="2 2 20 20" aria-hidden="true" focusable="false">' + P[name] + '</svg>';
  }
  var MARK = '<svg class="ssw__mark" viewBox="344 232 578 780" aria-hidden="true" focusable="false">' +
    '<g fill="currentColor" stroke="currentColor" stroke-width="20" stroke-linejoin="round">' +
    '<path d="M368 448 L575 254 L704 252 L739 308 L902 452 L868 527 L818 535 L716 449 Z"/>' +
    '<path d="M364 490 L868 630 L889 664 L889 786 L386 654 L364 622 Z" opacity="0.72"/>' +
    '<path d="M364 772 L424 736 L861 861 L657 992 L382 832 L364 802 Z" opacity="0.45"/></g></svg>';
  var AVATAR = '<svg class="ssw__avatar" viewBox="0 0 24 24" role="img" aria-label="Alex"><circle cx="12" cy="12" r="12"/>' +
    '<text x="12" y="15.9" text-anchor="middle">A</text></svg>';

  /* ---------- Data ---------- */
  var KIND_ICON = { skill: 'skill', component: 'component', style: 'style', template: 'template', system: 'system', worker: 'worker', preset: 'preset' };
  var KINDS = [
    { id: 'all', label: 'All entries', icon: 'list' },
    { id: 'skill', label: 'Skills', icon: 'skill' },
    { id: 'style', label: 'Styles', icon: 'style' },
    { id: 'component', label: 'Components', icon: 'layers' },
    { id: 'system', label: 'Systems', icon: 'system' },
    { id: 'template', label: 'Templates', icon: 'template' },
    { id: 'worker', label: 'Workers', icon: 'worker' },
    { id: 'preset', label: 'Presets', icon: 'preset' }
  ];
  var PILLS = [['all', 'All'], ['skill', 'Skills'], ['component', 'Components'], ['style', 'Styles']];

  function E(id, summary, tags, status, files) {
    var slash = id.indexOf('/');
    var group = id.slice(0, slash);
    var kind = group === 'styles' ? 'style' : group.replace(/s$/, '');
    return { id: id, name: id.slice(slash + 1), kind: kind, summary: summary, tags: tags, status: status || 'active', files: files || null };
  }
  var ENTRIES = [
    E('skills/file-pr', 'File a concise pull request from the current branch.', ['git', 'workflow'], 'active', [
      ['SKILL.md', 'md',
        '---\nname: file-pr\ndescription: File a concise pull request from the current branch.\ntags: [git, workflow]\n---\n\n' +
        '# File PR\n\nOpen a review-ready pull request for the current branch.\n\n## Steps\n\n' +
        '1. Run `git status` and stop if the tree is dirty.\n2. Summarize the diff in one sentence.\n' +
        '3. Push the branch and run `gh pr create --fill`.\n4. Return the PR URL.']
    ]),
    E('skills/release-notes', 'Draft release notes from merged pull requests since the last tag.', ['release', 'writing'], 'active', [
      ['SKILL.md', 'md',
        '---\nname: release-notes\ndescription: Draft release notes from merged PRs.\ntags: [release, writing]\n---\n\n' +
        '# Release notes\n\nCollect merged PRs since the last tag and group them.\n\n## Sections\n\n' +
        '- Features, fixes and breaking changes.\n- One line per PR, linked by number.\n- Run `git describe --tags` to find the base.']
    ]),
    E('components/command-palette', 'Keyboard-first command palette with fuzzy search.', ['react', 'ui'], 'experimental', [
      ['command-palette.tsx', 'tsx',
        "import { useState } from 'react';\nimport { fuzzy } from './fuzzy';\n\n" +
        'export function CommandPalette({ commands }: Props) {\n' +
        "  const [query, setQuery] = useState('');\n" +
        '  const hits = fuzzy(commands, query).slice(0, 8);\n\n' +
        '  return (\n    <Dialog label="Command palette">\n' +
        '      <Input value={query} onChange={setQuery} />\n' +
        '      <List items={hits} />\n    </Dialog>\n  );\n}']
    ]),
    E('styles/alabaster', 'Crisp white surfaces, ink text and hairline borders.', ['theme', 'design-system'], 'active', [
      ['tokens.css', 'css',
        '/* Alabaster: crisp sheets, one accent */\n:root {\n  --bg: #fafafa;\n  --bg-elev: #ffffff;\n' +
        '  --fg: #111113;\n  --fg-muted: #5c5c66;\n  --border: rgb(17 17 19 / .09);\n  --focus: #1e62e0;\n' +
        '  --radius: 12px;\n}']
    ]),
    E('templates/tauri-solid', 'Tauri 2 and SolidJS desktop app scaffold.', ['tauri', 'desktop'], 'active', [
      ['README.md', 'md',
        '---\nname: tauri-solid\ndescription: Tauri 2 + SolidJS desktop scaffold.\n---\n\n' +
        '# tauri-solid\n\nA minimal desktop app with a typed command bridge.\n\n## Use\n\n' +
        '1. Run `stack add templates/tauri-solid`.\n2. Run `pnpm tauri dev`.']
    ]),
    E('skills/review-diff', 'Review a diff for correctness before it ships.', ['review', 'git']),
    E('components/button', 'Button with variants, sizes and a loading state.', ['react', 'ui']),
    E('components/dialog', 'Accessible modal dialog with a focus trap.', ['react', 'a11y']),
    E('components/toast', 'Stacked toasts with swipe to dismiss.', ['react', 'ui'], 'experimental'),
    E('components/data-table', 'Sortable table with a sticky header.', ['react', 'data']),
    E('systems/engineering-conventions', 'How code is organized, tested and reviewed.', ['architecture', 'standards']),
    E('workers/reviewer', 'Brief for a careful senior code reviewer.', ['review', 'agents']),
    E('workers/release-captain', 'Owns the release checklist end to end.', ['release', 'agents'], 'experimental'),
    E('presets/web-app', 'Skills and styles for a new web app.', ['preset', 'web']),
    E('presets/desktop-app', 'Skills and templates for a desktop app.', ['preset', 'desktop'])
  ];
  var BY_ID = {};
  ENTRIES.forEach(function (e) { BY_ID[e.id] = e; });

  function filesOf(e) {
    var files = (e.files || []).slice();
    if (!files.length) {
      if (e.kind === 'component') {
        var cname = e.name.replace(/(^|-)(\w)/g, function (_, __, c) { return c.toUpperCase(); });
        files.push([e.name + '.tsx', 'tsx', "import type { ReactNode } from 'react';\n\nexport function " + cname +
          '({ children }: { children: ReactNode }) {\n  return <div className="' + e.name + '">{children}</div>;\n}']);
      } else {
        var doc = e.kind === 'skill' ? 'SKILL.md' : 'README.md';
        files.push([doc, 'md', '---\nname: ' + e.name + '\ndescription: ' + e.summary + '\ntags: [' + e.tags.join(', ') + ']\n---\n\n# ' +
          e.name + '\n\n' + e.summary]);
      }
    }
    files.push(['manifest.json', 'json', JSON.stringify({
      id: e.id, kind: e.kind, status: e.status, summary: e.summary, tags: e.tags, files: [files[0][0]]
    }, null, 2).replace(/\[\n\s+("[^"]*")(?:,\n\s+("[^"]*"))?\n\s+\]/g, function (_, a, b) { return '[' + a + (b ? ', ' + b : '') + ']'; })]);
    return files;
  }

  var DIFFS = {
    'catalog.json': { add: 1, del: 1, hunk: '@@ -1,7 +1,7 @@', rows: [
      [' ', 1, 1, '{'],
      [' ', 2, 2, '  "version": 1,'],
      [' ', 3, 3, '  "entries": ['],
      ['-', 4, 0, '    { "id": "skills/file-pr", "status": "active", "summary": "File a concise pull request from the current branch.", "tags": ["git","workflow"] },'],
      ['+', 0, 4, '    { "id": "skills/file-pr", "status": "active", "summary": "File a concise, review-ready pull request from the current branch.", "tags": ["git","workflow"] },'],
      [' ', 5, 5, '    { "id": "skills/release-notes", "status": "active", "summary": "Draft release notes from merged pull requests since the last tag.", "tags": ["release","writing"] },'],
      [' ', 6, 6, '    { "id": "components/command-palette", "status": "experimental", "summary": "Keyboard-first command palette with fuzzy search.", "tags": ["react","ui"] },'],
      [' ', 7, 7, '    { "id": "styles/alabaster", "status": "active", "summary": "Crisp white surfaces, ink text and hairline borders.", "tags": ["theme","design-system"] },']
    ] },
    'skills/file-pr/SKILL.md': { add: 6, del: 2, hunk: '@@ -1,10 +1,14 @@', rows: [
      [' ', 1, 1, '---'],
      [' ', 2, 2, 'name: file-pr'],
      ['-', 3, 0, 'description: File a concise pull request from the current branch.'],
      ['+', 0, 3, 'description: File a concise, review-ready pull request from the current branch.'],
      [' ', 4, 4, 'tags: [git, workflow]'],
      [' ', 5, 5, '---'],
      [' ', 6, 6, ''],
      [' ', 7, 7, '# File PR'],
      [' ', 8, 8, ''],
      ['-', 9, 0, 'Open a pull request for the current branch.'],
      ['+', 0, 9, 'Open a review-ready pull request for the current branch.'],
      ['+', 0, 10, ''],
      ['+', 0, 11, '## Steps'],
      ['+', 0, 12, ''],
      ['+', 0, 13, '1. Run `git status` and stop if the tree is dirty.'],
      ['+', 0, 14, '2. Summarize the diff in one sentence.'],
      [' ', 10, 15, '']
    ] }
  };

  /* ---------- Syntax highlighting (tiny, line-based) ---------- */
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function span(cls, s) { return '<span class="' + cls + '">' + esc(s) + '</span>'; }
  function tok(line, re, fn) {
    var out = '', last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(line))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      out += esc(line.slice(last, m.index)) + fn(m);
      last = m.index + m[0].length;
    }
    return out + esc(line.slice(last));
  }
  function inlineMd(s) { return tok(s, /`[^`]+`/g, function (m) { return span('tk-s', m[0]); }); }
  var HL = {
    json: function (line) {
      return tok(line, /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)|([{}[\],])/g, function (m) {
        if (m[1]) return m[2] ? span('tk-k', m[1]) + span('tk-p', m[2]) : span('tk-s', m[1]);
        if (m[3] || m[4]) return span('tk-n', m[0]);
        return span('tk-p', m[0]);
      });
    },
    md: function (line, st) {
      if (line === '---') { st.fm = !st.fm && !st.done; if (!st.fm) st.done = true; return span('tk-p', line); }
      if (st.fm) {
        var kv = /^([\w-]+)(:)(.*)$/.exec(line);
        return kv ? span('tk-k', kv[1]) + span('tk-p', kv[2]) + span('tk-s', kv[3]) : esc(line);
      }
      var h = /^(#{1,6} )(.*)$/.exec(line);
      if (h) return span('tk-p', h[1]) + span('tk-h', h[2]);
      var li = /^(\s*)(\d+\.|[-*])( .*)$/.exec(line);
      if (li) return esc(li[1]) + span('tk-n', li[2]) + inlineMd(li[3]);
      return inlineMd(line);
    },
    tsx: function (line) {
      return tok(line, /(\/\/.*$)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")|\b(import|from|export|function|const|let|return|type|interface|true|false|null)\b|(<\/?[A-Za-z][\w.]*|\/?>)|\b(\d+)\b/g, function (m) {
        if (m[1]) return span('tk-c', m[0]);
        if (m[2]) return span('tk-s', m[0]);
        if (m[3]) return span('tk-k', m[0]);
        if (m[4]) return span('tk-t', m[0]);
        return span('tk-n', m[0]);
      });
    },
    css: function (line) {
      return tok(line, /(\/\*.*?\*\/)|(--[\w-]+)|(#[0-9a-fA-F]{3,8}\b)|(:root|\.[\w-]+(?=\s*\{))|(\b[a-z-]+(?=\s*:))|(\b\d*\.?\d+(?:px|rem|%)?)/g, function (m) {
        if (m[1]) return span('tk-c', m[0]);
        if (m[2] || m[5]) return span('tk-k', m[0]);
        if (m[4]) return span('tk-t', m[0]);
        return span('tk-n', m[0]);
      });
    }
  };
  function codeHTML(text, lang) {
    var st = {}, hl = HL[lang] || esc;
    return '<pre class="ssw__code">' + text.split('\n').map(function (line, i) {
      return '<span class="ln"><b>' + (i + 1) + '</b><span>' + (hl(line, st) || ' ') + '</span></span>';
    }).join('') + '</pre>';
  }

  /* ---------- Templates ---------- */
  function statusPill(s) {
    return '<span class="ssw__status" data-s="' + s + '">' + (s === 'experimental' ? 'Experimental' : 'Active') + '</span>';
  }
  function sideFoot() {
    return '<div class="ssw__side-foot">' + ico('update') + '<span>App updates</span><span class="ssw__ver mono">v0.1.0</span></div>';
  }
  function repoSide(active) {
    var items = [['detail', 'Catalog', 'layers', 15], ['changes', 'Changes', 'pencil', 2], ['', 'Marketplaces', 'globe'], ['', 'Permissions', 'shield']];
    return '<aside class="ssw__side"><div class="ssw__side-top">' + ico('sidebar') + '</div>' +
      '<div class="ssw__side-h">Stack repository</div><nav class="ssw__nav" aria-label="Stack repository">' +
      items.map(function (it) {
        var on = it[0] === active;
        var target = it[0] === 'detail' ? 'browse' : it[0];
        return '<button type="button"' + (target ? ' data-go="' + target + '"' : ' tabindex="-1"') + (on ? ' aria-current="page"' : '') + '>' +
          ico(it[2]) + '<span>' + it[1] + '</span>' + (it[3] ? '<span class="n">' + it[3] + '</span>' : '') + '</button>';
      }).join('') + '</nav>' + sideFoot() + '</aside>';
  }
  function catalogSide() {
    var counts = { all: ENTRIES.length };
    ENTRIES.forEach(function (e) { counts[e.kind] = (counts[e.kind] || 0) + 1; });
    return '<aside class="ssw__side"><div class="ssw__side-top">' + ico('sidebar') + '</div>' +
      '<div class="ssw__side-h">Catalog</div><nav class="ssw__nav" aria-label="Catalog kinds">' +
      KINDS.map(function (k) {
        return '<button type="button" data-kind="' + k.id + '">' + ico(k.icon) + '<span>' + k.label + '</span><span class="n">' + (counts[k.id] || 0) + '</span></button>';
      }).join('') + '</nav>' + sideFoot() + '</aside>';
  }

  function homeHTML() {
    var projects = [['folio', '~/dev/projects/folio'], ['auralis', '~/dev/projects/auralis']];
    return '<div class="ssw-home"><div class="ssw-home__col">' +
      '<div class="ssw-home__head"><div><h3>Welcome back, Alex</h3>' +
      '<p class="ssw-home__who"><b>@alex</b><i>·</i>Admin</p></div>' +
      '<button type="button" class="ssw__btn ssw__btn--ghost" data-act="spin">' + ico('refresh') + '<span>Refresh auth</span></button></div>' +
      '<div class="ssw-home__sec"><div class="ssw-home__sech"><h4>Projects</h4>' +
      '<button type="button" class="ssw__btn ssw__btn--primary">' + ico('plus') + '<span>Open project…</span></button></div>' +
      '<div class="ssw-proj">' + projects.map(function (p) {
        return '<button type="button" data-project="' + p[0] + '"><span class="ssw-proj__ico">' + ico('folder') + '</span>' +
          '<span><span class="ssw-proj__name">' + p[0] + '<span class="ssw__dot" hidden>Active</span></span>' +
          '<span class="ssw-proj__path mono">' + p[1] + '</span></span><span class="ssw-proj__go">' + ico('arrow') + '</span></button>';
      }).join('') + '</div></div>' +
      '<div class="ssw-home__sec"><div class="ssw-home__sech"><h4>Stack repository</h4></div>' +
      '<div class="ssw-repo"><div class="ssw-repo__top"><div><div class="ssw-repo__name">' + ico('layers') + '<span>escacs/stack</span></div>' +
      '<span class="ssw-repo__path mono">~/dev/escacs/stack</span></div>' +
      '<div class="ssw-repo__count"><b>' + ENTRIES.length + '</b><span>entries</span></div></div>' +
      '<div class="ssw-repo__acts"><button type="button" class="ssw__btn ssw__btn--primary" data-go="changes"><span>Manage stack repo</span>' + ico('arrow') + '</button>' +
      '<button type="button" class="ssw__btn ssw__btn--ghost" data-act="pull">' + ico('refresh') + '<span>Pull latest</span></button></div></div></div>' +
      '</div></div>';
  }

  function browseHTML() {
    return catalogSide() + '<div class="ssw__main"><div class="ssw-br">' +
      '<div class="ssw-br__list"><div class="ssw-br__tools">' +
      '<label class="ssw__input">' + ico('search') + '<input type="search" placeholder="Search the catalog" aria-label="Search the catalog" autocomplete="off" spellcheck="false"></label>' +
      '<div class="ssw-pills" role="group" aria-label="Filter by kind">' + PILLS.map(function (p) {
        return '<button type="button" data-kind="' + p[0] + '" aria-pressed="false">' + p[1] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="ssw-entries" role="listbox" aria-label="Catalog entries"></div></div>' +
      '<div class="ssw-br__pv" aria-live="polite"></div></div></div>';
  }

  function detailHTML() {
    return repoSide('detail') + '<div class="ssw__main">' +
      '<div class="ssw-dt__head"><button type="button" class="ssw-back" data-go="browse">' + ico('left') + '<span>Catalog</span></button>' +
      '<span class="ssw-dt__name"></span><span class="ssw-dt__path mono"></span>' +
      '<button type="button" class="ssw__iconbtn ssw-dt__more" aria-label="More actions">' + ico('more') + '</button></div>' +
      '<div class="ssw-dt__split"><div class="ssw-dt__doc"><div class="ssw-ftabs" role="tablist" aria-label="Entry files"></div>' +
      '<div class="ssw-dt__src"></div></div><aside class="ssw-insp" aria-label="Properties"></aside></div></div>';
  }

  function changesHTML() {
    var names = Object.keys(DIFFS);
    return repoSide('changes') + '<div class="ssw__main"><div class="ssw-ch">' +
      '<div class="ssw-ch__left"><div class="ssw-ch__h">' + names.length + ' changed files</div>' +
      '<div class="ssw-files" role="listbox" aria-label="Changed files">' + names.map(function (n) {
        var d = DIFFS[n];
        return '<button type="button" class="ssw-file" role="option" data-file="' + n + '" aria-selected="false"><span class="ssw-file__n">' + n + '</span>' +
          '<span class="ssw-file__d"><span class="ssw-add">+' + d.add + '</span> <span class="ssw-del">-' + d.del + '</span></span></button>';
      }).join('') + '</div>' +
      '<div class="ssw-pr"><input class="ssw-field" type="text" value="chore(stack): update file-pr" aria-label="Pull request title" spellcheck="false">' +
      '<textarea class="ssw-field" placeholder="Description" aria-label="Pull request description"></textarea>' +
      '<div class="ssw-branch">' + ico('branch') + '<code class="mono">stack/alex/update-file-pr</code><span class="arr">→</span><span class="base mono">main</span></div>' +
      '<div class="ssw-pr__row"><label class="ssw-check"><input type="checkbox"><span>Draft</span></label>' +
      '<button type="button" class="ssw__btn ssw__btn--primary ssw-create"><span class="lbl">Create Pull Request</span><span class="ssw__kbd">Ctrl ↵</span></button>' +
      '<button type="button" class="ssw-opened" aria-label="Pull request 42 opened, checks passing">' + ico('okc') +
      '<b class="ssw-opened__t">PR #42 opened</b><span>· Checks passing</span><span class="ext">' + ico('ext') + '</span></button></div></div></div>' +
      '<div class="ssw-ch__right"><div class="ssw-ch__fh"><span class="mono ssw-ch__fn"></span><span class="d"></span></div>' +
      '<div class="ssw-diff" role="region" aria-label="Diff"></div></div></div></div>';
  }

  function windowHTML() {
    return '<div class="ssw__bar">' +
      '<div class="ssw__lights" aria-hidden="true"><i></i><i></i><i></i></div>' +
      '<div class="ssw__brand">' + MARK + '<span class="ssw__title">stack</span><span class="ssw__crumb"></span></div>' +
      '<div class="ssw__right"><div class="ssw__repo">' +
      '<span class="ssw__chip ssw__chip--branch mono">' + ico('branch') + 'main</span>' +
      '<button type="button" class="ssw__chip ssw__pull" data-act="pull">' + ico('refresh') + '<span class="ssw__pull-label">Pull</span></button></div>' +
      '<button type="button" class="ssw__iconbtn" aria-label="Settings">' + ico('gear') + '</button>' + AVATAR + '</div></div>' +
      '<div class="ssw__body">' + SCREENS.map(function (id) {
        var html = id === 'home' ? homeHTML() : id === 'browse' ? browseHTML() : id === 'detail' ? detailHTML() : changesHTML();
        return '<section class="ssw__screen" data-screen="' + id + '" aria-label="' + LABELS[id] + '">' + html + '</section>';
      }).join('') + '</div>';
  }

  /* ---------- Mount ---------- */
  function mount(host) {
    if (!host || host.__ssw) return host && host.__ssw;
    host.classList.add('ssw-host');
    var root = document.createElement('div');
    root.className = 'ssw';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Interactive preview of the Stack desktop app');
    root.innerHTML = windowHTML();
    host.textContent = '';
    host.appendChild(root);

    var $ = function (sel, el) { return (el || root).querySelector(sel); };
    var $$ = function (sel, el) { return Array.prototype.slice.call((el || root).querySelectorAll(sel)); };
    var screens = {};
    $$('.ssw__screen').forEach(function (s) { screens[s.getAttribute('data-screen')] = s; });

    var state = {
      screen: null, project: 'folio', kind: 'all', q: '', sel: 'skills/file-pr',
      detail: 'skills/file-pr', file: 0, imported: { 'skills/release-notes': true }, diff: 'catalog.json'
    };
    var timers = [];
    function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }

    /* Screens double as the tab panels the stage tabs point at, when those ids are free. */
    var tabsEl = document.querySelector('.stage__tabs');
    SCREENS.forEach(function (id) {
      var s = screens[id];
      if (!document.getElementById('sp-' + id)) {
        s.id = 'sp-' + id;
        s.setAttribute('role', 'tabpanel');
        if (document.getElementById('st-' + id)) { s.setAttribute('aria-labelledby', 'st-' + id); s.removeAttribute('aria-label'); }
      }
    });

    /* ----- Home ----- */
    function renderHome() {
      $$('[data-project]', screens.home).forEach(function (b) {
        var on = b.getAttribute('data-project') === state.project;
        $('.ssw__dot', b).hidden = !on;
      });
      $('.ssw__crumb').textContent = state.screen === 'browse' ? state.project : 'Stack repo';
    }

    /* ----- Browse ----- */
    var list = $('.ssw-entries', screens.browse);
    var pv = $('.ssw-br__pv', screens.browse);
    function visible() {
      var q = state.q.trim().toLowerCase();
      return ENTRIES.filter(function (e) {
        if (state.kind !== 'all' && e.kind !== state.kind) return false;
        if (!q) return true;
        return (e.id + ' ' + e.summary + ' ' + e.tags.join(' ')).toLowerCase().indexOf(q) !== -1;
      });
    }
    function renderList() {
      var items = visible();
      if (items.length && !items.some(function (e) { return e.id === state.sel; })) state.sel = items[0].id;
      list.innerHTML = items.length ? items.map(function (e) {
        var on = e.id === state.sel;
        return '<button type="button" class="ssw-entry' + (state.imported[e.id] ? ' is-imported' : '') + '" role="option" data-id="' + e.id +
          '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '"><span class="ssw-entry__ico">' + ico(KIND_ICON[e.kind]) + '</span>' +
          '<span class="ssw-entry__txt"><span class="ssw-entry__name">' + e.name + '</span><span class="ssw-entry__path mono">' + e.id + '</span></span>' +
          '<span class="ssw-entry__ok" aria-label="' + (state.imported[e.id] ? 'Imported' : '') + '">' + ico('okc') + '</span></button>';
      }).join('') : '<p class="ssw-empty">No entries match “' + esc(state.q) + '”.</p>';
      $$('[data-kind]', screens.browse).forEach(function (b) {
        var on = b.getAttribute('data-kind') === state.kind;
        if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(on));
        else if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
      renderPreview(items.length ? BY_ID[state.sel] : null);
    }
    var shownPreview = null;
    function renderPreview(e) {
      if (!e) { pv.innerHTML = ''; shownPreview = null; return; }
      var f = filesOf(e)[0];
      var imported = !!state.imported[e.id];
      var animate = shownPreview !== e.id;
      shownPreview = e.id;
      pv.innerHTML = '<div class="ssw-pv__head' + (animate ? ' ssw-pv__in' : '') + '"><span class="ssw-pv__tile">' + ico(KIND_ICON[e.kind]) + '</span>' +
        '<div class="ssw-pv__t"><span class="ssw-pv__name">' + e.name + '</span><span class="ssw-pv__path mono">' + e.id + '</span></div>' +
        '<button type="button" class="ssw__btn ' + (imported ? 'ssw__btn--outline is-done' : 'ssw__btn--primary') + ' ssw-import" aria-pressed="' + imported + '">' +
        (imported ? ico('check') + '<span>Imported</span>' : ico('pull') + '<span>Import</span>') + '</button></div>' +
        '<p class="ssw-pv__sum' + (animate ? ' ssw-pv__in' : '') + '">' + esc(e.summary) + '</p>' +
        '<div class="ssw-pv__meta' + (animate ? ' ssw-pv__in' : '') + '">' + statusPill(e.status) + '<span class="sep"></span>' +
        e.tags.map(function (t) { return '<span class="ssw__tag">' + t + '</span>'; }).join('') + '</div>' +
        '<div class="ssw-pv__file' + (animate ? ' ssw-pv__in' : '') + '"><div class="ssw-pv__fh">' + ico('file') + '<span class="mono">' + f[0] + '</span>' +
        '<button type="button" class="ssw__btn ssw__btn--ghost" data-open="' + e.id + '"><span>Open</span>' + ico('arrow') + '</button></div>' +
        '<div class="ssw-pv__fb">' + codeHTML(f[2], f[1]) + '</div></div>';
    }
    function selectEntry(id, focus) {
      state.sel = id;
      $$('.ssw-entry', list).forEach(function (b) {
        var on = b.getAttribute('data-id') === id;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      });
      renderPreview(BY_ID[id]);
    }
    function toggleImport() {
      var id = shownPreview;
      if (!id) return;
      state.imported[id] = !state.imported[id];
      var row = $('.ssw-entry[data-id="' + id + '"]', list);
      if (row) row.classList.toggle('is-imported', state.imported[id]);
      var btn = $('.ssw-import', pv);
      var on = state.imported[id];
      btn.className = 'ssw__btn ' + (on ? 'ssw__btn--outline is-done' : 'ssw__btn--primary') + ' ssw-import';
      btn.setAttribute('aria-pressed', String(on));
      btn.innerHTML = on ? ico('check') + '<span>Imported</span>' : ico('pull') + '<span>Import</span>';
    }

    /* ----- Detail ----- */
    function renderDetail() {
      var e = BY_ID[state.detail];
      var files = filesOf(e);
      if (state.file >= files.length) state.file = 0;
      $('.ssw-dt__name', screens.detail).textContent = e.name;
      $('.ssw-dt__path', screens.detail).textContent = e.id;
      $('.ssw-ftabs', screens.detail).innerHTML = files.map(function (f, i) {
        var on = i === state.file;
        return '<button type="button" role="tab" data-file="' + i + '" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '">' + f[0] + '</button>';
      }).join('');
      renderSource(files);
      $('.ssw-insp', screens.detail).innerHTML =
        '<div class="ssw-insp__l">Summary</div><div class="ssw-insp__box ssw-insp__box--sum">' + esc(e.summary) + '</div>' +
        '<div class="ssw-insp__l">Tags</div><div class="ssw-insp__box ssw-insp__tags">' +
        e.tags.map(function (t) { return '<span class="ssw__tag">' + t + '<span class="x" aria-hidden="true">×</span></span>'; }).join('') + '</div>' +
        '<div class="ssw-insp__l">Status</div><button type="button" class="ssw-insp__box ssw-insp__sel" data-act="status" aria-label="Status: ' +
        (e.status === 'experimental' ? 'Experimental' : 'Active') + '. Click to change.">' + statusPill(e.status) + ico('down') + '</button>' +
        '<div class="ssw-insp__hr"></div><dl class="ssw-insp__kv"><dt>Kind</dt><dd class="mono">' + e.kind + '</dd>' +
        '<dt>Path</dt><dd class="mono">' + e.id + '</dd></dl>';
    }
    function renderSource(files) {
      var f = files[state.file];
      var src = $('.ssw-dt__src', screens.detail);
      src.innerHTML = codeHTML(f[2], f[1]);
      var pre = src.firstChild;
      if (pre && pre.animate && motionOK()) pre.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    }

    /* ----- Changes ----- */
    function renderDiff() {
      var d = DIFFS[state.diff];
      $$('.ssw-file', screens.changes).forEach(function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-file') === state.diff)); });
      $('.ssw-ch__fn', screens.changes).textContent = state.diff.split('/').pop() === 'catalog.json' ? 'catalog.json' : state.diff;
      $('.ssw-ch__fh .d', screens.changes).innerHTML = '<span class="ssw-add">+' + d.add + '</span><span class="ssw-del">-' + d.del + '</span>';
      var diff = $('.ssw-diff', screens.changes);
      diff.innerHTML = '<div class="ssw-diff__hunk">' + d.hunk + '</div>' + d.rows.map(function (r) {
        var cls = r[0] === '+' ? ' add' : r[0] === '-' ? ' del' : '';
        return '<div class="ssw-diff__row' + cls + '"><b>' + (r[1] || '') + '</b><i>' + (r[2] || '') + '</i><em>' + (r[0] === ' ' ? '' : r[0]) +
          '</em><span>' + (esc(r[3]) || ' ') + '</span></div>';
      }).join('');
      if (diff.animate && motionOK()) diff.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    }
    var pr = $('.ssw-pr', screens.changes);
    var creating = false;
    function createPR() {
      if (creating) return;
      if (pr.classList.contains('is-open')) { pr.classList.remove('is-open'); $('.ssw-create', pr).focus(); return; }
      creating = true;
      var btn = $('.ssw-create', pr);
      var draft = $('.ssw-check input', pr).checked;
      btn.classList.add('is-spin');
      $('.lbl', btn).textContent = 'Creating…';
      later(function () {
        creating = false;
        btn.classList.remove('is-spin');
        $('.lbl', btn).textContent = 'Create Pull Request';
        $('.ssw-opened__t', pr).textContent = draft ? 'Draft PR #42 opened' : 'PR #42 opened';
        pr.classList.add('is-open');
        if (root.contains(document.activeElement) && document.activeElement === btn) $('.ssw-opened', pr).focus();
      }, 620);
    }

    /* ----- Small async-feeling actions ----- */
    function spin(btn, doneLabel) {
      if (btn.classList.contains('is-spin')) return;
      var label = btn.querySelector('span');
      var orig = label ? label.textContent : '';
      btn.classList.add('is-spin');
      later(function () {
        btn.classList.remove('is-spin');
        if (!doneLabel || !label) return;
        var icon = btn.querySelector('svg');
        var origIcon = icon.outerHTML;
        icon.outerHTML = ico('check');
        label.textContent = doneLabel;
        btn.classList.add('is-done');
        later(function () {
          btn.classList.remove('is-done');
          btn.querySelector('svg').outerHTML = origIcon;
          label.textContent = orig;
        }, 1600);
      }, 720);
    }

    /* ----- Screen switching ----- */
    function select(id) {
      if (SCREENS.indexOf(id) === -1) return;
      if (id === state.screen) return;
      state.screen = id;
      root.setAttribute('data-screen', id);
      SCREENS.forEach(function (sid) {
        var on = sid === id, s = screens[sid];
        s.classList.toggle('is-active', on);
        s.inert = !on;
        if (!on) s.setAttribute('aria-hidden', 'true'); else s.removeAttribute('aria-hidden');
      });
      if (id === 'detail') renderDetail();
      renderHome();
    }
    function tabFor(id) { return document.getElementById('st-' + id); }
    /* Navigation from inside the window keeps the outer tabs (and their sliding pill) in step. */
    function go(id) {
      var tab = tabsEl && tabFor(id);
      if (tab && tab.getAttribute('aria-selected') !== 'true') {
        tab.click();
        if (tab.getAttribute('aria-selected') !== 'true') {
          SCREENS.forEach(function (sid) {
            var t = tabFor(sid);
            if (t) { t.setAttribute('aria-selected', String(sid === id)); t.tabIndex = sid === id ? 0 : -1; }
          });
        }
      }
      select(id);
    }

    /* ----- Events ----- */
    root.addEventListener('click', function (ev) {
      // Clicks are app interactions, not a request to zoom the stage frame.
      ev.stopPropagation();
      var t = ev.target.closest('button, [data-go]');
      if (!t || !root.contains(t)) return;
      if (t.hasAttribute('data-project')) { state.project = t.getAttribute('data-project'); go('browse'); return; }
      if (t.hasAttribute('data-go')) { go(t.getAttribute('data-go')); return; }
      if (t.hasAttribute('data-open')) { state.detail = t.getAttribute('data-open'); state.file = 0; if (state.screen === 'detail') renderDetail(); go('detail'); return; }
      if (t.hasAttribute('data-kind')) { state.kind = t.getAttribute('data-kind'); renderList(); return; }
      if (t.classList.contains('ssw-entry')) {
        selectEntry(t.getAttribute('data-id'));
        state.detail = state.sel; state.file = 0;
        return;
      }
      if (t.classList.contains('ssw-import')) { toggleImport(); return; }
      if (t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('ssw-ftabs')) {
        state.file = +t.getAttribute('data-file');
        $$('.ssw-ftabs [role="tab"]', screens.detail).forEach(function (b, i) {
          b.setAttribute('aria-selected', String(i === state.file)); b.tabIndex = i === state.file ? 0 : -1;
        });
        renderSource(filesOf(BY_ID[state.detail]));
        return;
      }
      if (t.classList.contains('ssw-file')) { state.diff = t.getAttribute('data-file'); renderDiff(); return; }
      if (t.classList.contains('ssw-create') || t.classList.contains('ssw-opened')) { createPR(); return; }
      var act = t.getAttribute('data-act');
      if (act === 'spin') spin(t);
      else if (act === 'pull') spin(t, 'Up to date');
      else if (act === 'status') {
        var e = BY_ID[state.detail];
        e.status = e.status === 'active' ? 'experimental' : 'active';
        renderDetail();
        $('[data-act="status"]', screens.detail).focus();
        if (shownPreview === e.id) renderPreview(e);
      }
    });
    root.addEventListener('keydown', function (ev) {
      var t = ev.target;
      if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && t.classList && t.classList.contains('ssw-entry')) {
        ev.preventDefault();
        var rows = $$('.ssw-entry', list);
        var i = rows.indexOf(t) + (ev.key === 'ArrowDown' ? 1 : -1);
        if (rows[i]) selectEntry(rows[i].getAttribute('data-id'), true);
      } else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && pr.contains(t)) {
        ev.preventDefault();
        createPR();
      } else if (ev.key === 'Enter' && t.classList && t.classList.contains('ssw-entry')) {
        ev.preventDefault();
        state.detail = t.getAttribute('data-id'); state.file = 0; go('detail');
      }
    });
    var search = $('input[type="search"]', screens.browse);
    search.addEventListener('input', function () { state.q = search.value; renderList(); });
    search.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && search.value) { ev.stopPropagation(); search.value = ''; state.q = ''; renderList(); }
      if (ev.key === 'ArrowDown') { var first = $('.ssw-entry', list); if (first) { ev.preventDefault(); selectEntry(first.getAttribute('data-id'), true); } }
    });

    /* ----- Outer tablist sync (works with or without main.js) ----- */
    function fromTabs() {
      if (!tabsEl) return;
      var cur = tabsEl.querySelector('[role="tab"][aria-selected="true"]');
      if (cur && /^st-/.test(cur.id)) select(cur.id.slice(3));
    }
    if (tabsEl) {
      tabsEl.addEventListener('click', function (ev) {
        var tab = ev.target.closest('[role="tab"]');
        if (tab && /^st-/.test(tab.id)) select(tab.id.slice(3));
      });
      if ('MutationObserver' in window) {
        new MutationObserver(fromTabs).observe(tabsEl, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
      }
    }

    renderList();
    renderDiff();
    renderDetail();
    var initial = tabsEl && tabsEl.querySelector('[role="tab"][aria-selected="true"]');
    select(initial && /^st-/.test(initial.id) && SCREENS.indexOf(initial.id.slice(3)) !== -1 ? initial.id.slice(3) : 'home');

    var api = {
      root: root,
      screens: SCREENS.slice(),
      select: function (id) { go(id); },
      current: function () { return state.screen; },
      destroy: function () { timers.forEach(clearTimeout); host.__ssw = null; host.textContent = ''; host.classList.remove('ssw-host'); }
    };
    host.__ssw = api;
    return api;
  }

  function motionOK() {
    return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  var instance = null, pending = null;
  window.StackShowcase = {
    mount: function (el) {
      instance = mount(el || document.getElementById('stack-showcase'));
      if (instance && pending) { instance.select(pending); pending = null; }
      return instance;
    },
    select: function (id) { if (instance) instance.select(id); else pending = id; },
    current: function () { return instance ? instance.current() : null; }
  };
  function boot() {
    var host = document.getElementById('stack-showcase');
    if (host) window.StackShowcase.mount(host);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
