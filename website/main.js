// Stack site (/, /download/): theme, OS detection, install tabs + copy buttons, app
// stage tabs, terminal format switch, publish-workflow + sources tablists, harness hub
// command switcher, T3 worktree sync demo, sliding tab pill, footer wordmark light,
// docs table-of-contents spy, mobile menu, refresh-rate-synced smooth scrollbar.
// Card glare/tilt, beams, magnet and decrypt belong to effects.js ([data-fx-*]).
(function () {
  'use strict';
  var doc = document.documentElement;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');
  function motionOK() { return !mqReduce.matches && !doc.hasAttribute('data-reduce-motion'); }
  function pointerFxOK() { return mqFine.matches && motionOK(); }
  var EASE = 'cubic-bezier(.23, 1, .32, 1)';
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  function i18n(key, fallback, vars) {
    if (window.StackI18n && typeof window.StackI18n.t === 'function') {
      var val = window.StackI18n.t(key, vars);
      if (val) return val;
    }
    return fallback;
  }

  /* ---------- Theme: instant swap, synced color-scheme + theme-color ---------- */
  var toggle = document.getElementById('theme-toggle');
  function syncThemeLabel() {
    if (!toggle) return;
    var isLight = doc.getAttribute('data-theme') === 'light';
    toggle.setAttribute('aria-label', isLight ? i18n('theme.toDark', 'Switch to dark theme') : i18n('theme.toLight', 'Switch to light theme'));
  }
  function applyTheme(t) {
    doc.classList.add('theme-swap');
    doc.setAttribute('data-theme', t);
    doc.style.colorScheme = t;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      metas[i].removeAttribute('media');
      metas[i].setAttribute('content', t === 'light' ? '#fafafa' : '#000000');
    }
    syncThemeLabel();
    void getComputedStyle(document.body).opacity; // force reflow with transitions off
    requestAnimationFrame(function () { doc.classList.remove('theme-swap'); });
  }
  if (toggle) {
    syncThemeLabel();
    toggle.addEventListener('click', function () {
      var next = doc.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(next);
      store.set('stack-theme', next);
    });
    window.addEventListener('stack:lang', syncThemeLabel);
  }

  /* ---------- Sliding pill: one absolutely positioned indicator per tablist ----------
     Reads offset* (unaffected by ancestor transforms such as the load rise), writes
     transform + width. Resize-driven moves snap; selection-driven moves glide. */
  function slidingPill(list) {
    var pill = document.createElement('span');
    pill.className = 'tab-pill';
    pill.setAttribute('aria-hidden', 'true');
    list.insertBefore(pill, list.firstChild);
    list.classList.add('has-pill');
    var last = '';
    function place(animate) {
      var t = list.querySelector('[aria-selected="true"]');
      if (!t || !t.offsetWidth) return;
      var key = t.offsetLeft + ',' + t.offsetTop + ',' + t.offsetWidth + ',' + t.offsetHeight;
      if (key === last) return;
      last = key;
      if (!animate) list.classList.remove('pill-ready');
      pill.style.width = t.offsetWidth + 'px';
      pill.style.height = t.offsetHeight + 'px';
      pill.style.transform = 'translate3d(' + t.offsetLeft + 'px,' + t.offsetTop + 'px,0)';
      if (!animate) {
        void pill.offsetWidth; // commit the snapped position before transitions return
        requestAnimationFrame(function () { list.classList.add('pill-ready'); });
      }
    }
    var queued = 0;
    function snap() {
      if (queued) return;
      queued = requestAnimationFrame(function () { queued = 0; place(false); });
    }
    if ('ResizeObserver' in window) {
      var ro = new ResizeObserver(snap);
      ro.observe(list);
      list.querySelectorAll('[role="tab"]').forEach(function (t) { ro.observe(t); });
    } else {
      window.addEventListener('resize', snap, { passive: true });
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(snap);
    window.addEventListener('stack:lang', snap);
    return { place: place };
  }

  /* ---------- Generic tablist: roving tabindex + arrow keys ---------- */
  function tablist(list, onSelect) {
    var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    var pill = slidingPill(list);
    pill.place(false);
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      });
      if (focus) tab.focus();
      pill.place(list.classList.contains('pill-ready'));
      onSelect(tab);
    }
    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () { select(tab, false); });
      tab.addEventListener('keydown', function (e) {
        var n = null;
        if (e.key === 'ArrowRight') n = tabs[(i + 1) % tabs.length];
        else if (e.key === 'ArrowLeft') n = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (e.key === 'Home') n = tabs[0];
        else if (e.key === 'End') n = tabs[tabs.length - 1];
        if (n) { e.preventDefault(); select(n, true); }
      });
    });
    return { tabs: tabs, select: select };
  }

  /* ---------- OS detection: labels + download OS switcher ---------- */
  var ua = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
  var os = /mac/i.test(ua) ? 'macOS' : (/win/i.test(ua) ? 'Windows' : (/linux|x11/i.test(ua) ? 'Linux' : ''));
  if (/android|iphone|ipad/i.test(navigator.userAgent || '')) os = '';
  var osKey = os.toLowerCase();
  function syncOsDownloadLabels() {
    if (!os) return;
    var label = (window.StackI18n && typeof window.StackI18n.formatOsDownload === 'function')
      ? window.StackI18n.formatOsDownload(os)
      : ('Download for ' + os);
    document.querySelectorAll('[data-os-download]').forEach(function (a) { a.textContent = label; });
  }
  if (os) {
    syncOsDownloadLabels();
    window.addEventListener('stack:lang', syncOsDownloadLabels);
  }
  var dlTabs = document.querySelector('.dl-tabs');
  if (dlTabs) {
    var dt = tablist(dlTabs, function (tab) {
      dt.tabs.forEach(function (t) {
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        if (!panel) return;
        var active = t === tab;
        panel.classList.toggle('is-hidden', !active);
        panel.setAttribute('aria-hidden', active ? 'false' : 'true');
        panel.querySelectorAll('a, button').forEach(function (el) {
          el.tabIndex = active ? 0 : -1;
        });
      });
    });
    // Sync initial hidden state without collapsing container height.
    dt.select(dlTabs.querySelector('[aria-selected="true"]') || dt.tabs[0], false);
    if (osKey) {
      var osTab = dlTabs.querySelector('[data-os="' + osKey + '"]');
      if (osTab) {
        osTab.setAttribute('data-detected', 'true');
        dt.select(osTab, false);
      }
    }
  }
  // Intel Macs: Chromium exposes the CPU architecture; promote Intel row first.
  if (osKey === 'macos' && navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    navigator.userAgentData.getHighEntropyValues(['architecture']).then(function (v) {
      if (v.architecture !== 'x86') return;
      var macPanel = document.getElementById('dl-macos');
      if (!macPanel) return;
      var arm = macPanel.querySelector('[data-arch="arm"]'), x86 = macPanel.querySelector('[data-arch="x86"]');
      if (arm && x86) macPanel.insertBefore(x86, arm);
    }, function () {});
  }

  /* ---------- Install tabs + copy ---------- */
  var installTabs = document.querySelector('.install__tabs');
  var installText = document.getElementById('install-text');
  var installPanel = document.getElementById('install-cmd');
  var copyBtn = document.getElementById('copy-btn');
  var copyStatus = document.getElementById('copy-status');
  if (installTabs && installText) {
    var it = tablist(installTabs, function (tab) {
      installText.textContent = tab.getAttribute('data-cmd');
      installPanel.setAttribute('aria-labelledby', tab.id);
      installPanel.querySelector('pre').scrollLeft = 0;
      store.set('stack-install', tab.id);
    });
    var saved = store.get('stack-install');
    var savedTab = (saved && document.getElementById(saved)) || (!saved && os === 'Windows' && document.getElementById('tab-ps'));
    if (savedTab && it.tabs.indexOf(savedTab) > -1) it.select(savedTab, false);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy failed')); }
      catch (err) { reject(err); }
      finally { document.body.removeChild(ta); }
    });
  }
  // Every other copy control on the site: [data-copy] holds the text, or
  // [data-copy-target] names the element whose text is copied. .copy buttons swap
  // Copy -> Copied, .cmd-pill swaps its icon; both via .is-done. One polite live region.
  if (!copyStatus) {
    copyStatus = document.createElement('span');
    copyStatus.className = 'sr-only';
    copyStatus.id = 'copy-status';
    copyStatus.setAttribute('aria-live', 'polite');
    document.body.appendChild(copyStatus);
  }
  var copyTimers = typeof WeakMap === 'function' ? new WeakMap() : null;
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-copy], [data-copy-target]');
    if (!btn) return;
    var text = btn.getAttribute('data-copy');
    if (text === null) {
      var src = document.getElementById(btn.getAttribute('data-copy-target'));
      text = src ? src.textContent.replace(/\s+$/, '') : '';
    }
    if (!text) return;
    copyText(text).then(function () {
      btn.classList.add('is-done');
      copyStatus.textContent = btn.getAttribute('data-copy-msg') || i18n('copy.copied', 'Command copied to clipboard');
      if (copyTimers) clearTimeout(copyTimers.get(btn));
      var t = setTimeout(function () {
        btn.classList.remove('is-done');
        copyStatus.textContent = '';
      }, 1500);
      if (copyTimers) copyTimers.set(btn, t);
    }, function () {
      copyStatus.textContent = i18n('copy.failed', 'Copy failed. Select the command and copy it manually.');
    });
  });

  var copyTimer;
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      copyText(installText.textContent).then(function () {
        copyBtn.classList.add('is-done');
        copyStatus.textContent = i18n('copy.installCopied', 'Install command copied to clipboard');
        clearTimeout(copyTimer);
        copyTimer = setTimeout(function () {
          copyBtn.classList.remove('is-done');
          copyStatus.textContent = '';
        }, 1500);
      }, function () {
        copyStatus.textContent = i18n('copy.failed', 'Copy failed. Select the command and copy it manually.');
      });
    });
  }

  /* ---------- Screenshot stage ---------- */
  var stageTabs = document.querySelector('.stage__tabs');
  if (stageTabs) {
    var st = tablist(stageTabs, function (tab) {
      st && st.tabs.forEach(function (t) {
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.classList.toggle('is-active', t === tab);
      });
    });
    // Warm the next screenshots once the page is idle so tab switches are instant.
    var warm = function () {
      document.querySelectorAll('.stage__panel img[loading="lazy"]').forEach(function (img) { img.loading = 'eager'; });
    };
    if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 3000 });
    else setTimeout(warm, 2000);
  }

  /* ---------- Lightbox: click-to-zoom inspection of the 4 screens ---------- */
  var lb = document.getElementById('lightbox');
  var frame = document.querySelector('.stage__frame');
  var zoomBtn = document.getElementById('stage-zoom');
  if (lb && frame && stageTabs && typeof lb.showModal === 'function') {
    var lbImg = document.getElementById('lb-img');
    var lbTitle = document.getElementById('lb-title');
    var lbCount = document.getElementById('lb-count');
    var lbScrim = lb.querySelector('.lb__scrim');
    var lbChrome = [lb.querySelector('.lb__bar'), lb.querySelector('.lb__close')];
    var panels = st.tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
    var lbIdx = 0, closing = false;

    var hiSrc = function (panel) {
      var src = panel.querySelector('source');
      var m = src && /(\S+)\s+2560w/.exec(src.getAttribute('srcset') || '');
      return m ? new URL(m[1], document.baseURI).href : '';
    };
    var show = function (i, animate) {
      lbIdx = (i + panels.length) % panels.length;
      var pimg = panels[lbIdx].querySelector('img');
      // Paint the already-decoded stage image first, then upgrade to the 2560px source.
      lbImg.src = (pimg.complete && pimg.currentSrc) || pimg.currentSrc || pimg.src;
      lbImg.alt = pimg.alt;
      lbTitle.textContent = st.tabs[lbIdx].textContent;
      lbCount.textContent = (lbIdx + 1) + ' / ' + panels.length;
      var hi = hiSrc(panels[lbIdx]), want = lbIdx;
      if (hi && lbImg.src !== hi) {
        var pre = new Image();
        pre.decoding = 'async';
        pre.onload = function () { if (lbIdx === want && lb.open) lbImg.src = hi; };
        pre.src = hi;
      }
      if (animate && motionOK()) {
        lbImg.animate([
          { opacity: 0, transform: 'translate3d(0,4px,0) scale(.988)', transformOrigin: '50% 50%' },
          { opacity: 1, transform: 'none', transformOrigin: '50% 50%' }
        ], { duration: 180, easing: 'ease-out' });
      }
    };
    // FLIP: transform that maps the lightbox image box onto the stage frame box.
    var flip = function () {
      var a = frame.getBoundingClientRect(), b = lbImg.getBoundingClientRect();
      return 'translate3d(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px,0) scale(' +
        (a.width / b.width) + ',' + (a.height / b.height) + ')';
    };
    var fade = function (els, from, to, dur, delay) {
      els.forEach(function (el) {
        el.animate([{ opacity: from }, { opacity: to }], { duration: dur, delay: delay || 0, easing: 'ease-out', fill: 'both' });
      });
    };
    var cancelAll = function () {
      [lbImg, lbScrim].concat(lbChrome).forEach(function (el) {
        el.getAnimations().forEach(function (an) { an.cancel(); });
      });
    };
    var finish = function () {
      cancelAll();
      closing = false;
      doc.classList.remove('lb-open');
      if (lb.open) lb.close();
    };
    var openLB = function () {
      if (lb.open) return;
      var cur = st.tabs.findIndex(function (t) { return t.getAttribute('aria-selected') === 'true'; });
      closing = false;
      show(Math.max(cur, 0), false);
      doc.classList.add('lb-open');
      lb.showModal();
      if (!motionOK()) return;
      lbImg.animate([{ transform: flip() }, { transform: 'none' }], { duration: 340, easing: EASE });
      fade([lbScrim], 0, 1, 240);
      fade(lbChrome, 0, 1, 200, 120);
    };
    var closeLB = function () {
      if (!lb.open || closing) return;
      closing = true;
      // Leave the stage on the screen the user was inspecting.
      if (st.tabs[lbIdx].getAttribute('aria-selected') !== 'true') st.select(st.tabs[lbIdx], false);
      if (!motionOK()) { finish(); return; }
      cancelAll();
      var target = flip();
      var an = lbImg.animate([{ transform: 'none' }, { transform: target }], { duration: 280, easing: EASE, fill: 'forwards' });
      fade([lbScrim], 1, 0, 240);
      fade(lbChrome, 1, 0, 120);
      an.onfinish = finish;
    };

    zoomBtn.hidden = false;
    frame.classList.add('is-zoomable');
    zoomBtn.addEventListener('click', openLB);
    frame.addEventListener('click', function (e) { if (!e.target.closest('.stage__zoom')) openLB(); });
    lb.addEventListener('click', function (e) { if (e.target.closest('[data-lb-close]')) closeLB(); });
    lbImg.addEventListener('click', closeLB);
    document.getElementById('lb-prev').addEventListener('click', function () { show(lbIdx - 1, true); });
    document.getElementById('lb-next').addEventListener('click', function () { show(lbIdx + 1, true); });
    lb.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); show(lbIdx + 1, true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); show(lbIdx - 1, true); }
    });
    lb.addEventListener('cancel', function (e) { e.preventDefault(); closeLB(); }); // Escape
    lb.addEventListener('close', function () { closing = false; doc.classList.remove('lb-open'); cancelAll(); });
  }

  /* ---------- Stacked tab panels: 180ms crossfade (instant without motion) ----------
     Panels share one grid cell / absolute box, so both are visible during the swap. */
  function swapPanels(from, to) {
    if (!to || from === to) return;
    [from, to].forEach(function (el) { el && el.getAnimations && el.getAnimations().forEach(function (an) { an.cancel(); }); });
    to.hidden = false;
    if (!from) return;
    if (!motionOK() || !to.animate) { from.hidden = true; return; }
    to.animate([
      { opacity: 0, transform: 'translate3d(0,4px,0) scale(.988)' },
      { opacity: 1, transform: 'none' }
    ], { duration: 180, easing: 'ease-out' });
    var out = from.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
    out.onfinish = function () { from.hidden = true; out.cancel(); };
  }
  // A tablist whose tabs each control one panel ([aria-controls]); onSwap(tab) runs after.
  function panelTabs(list, onSwap) {
    var shown = null;
    var api = tablist(list, function (tab) {
      var next = document.getElementById(tab.getAttribute('aria-controls'));
      if (!shown) {
        api.tabs.forEach(function (t) {
          var p = document.getElementById(t.getAttribute('aria-controls'));
          if (p && !p.hidden && p !== next) shown = p;
        });
      }
      swapPanels(shown, next);
      shown = next;
      if (onSwap) onSwap(tab);
    });
    return api;
  }

  /* ---------- Terminal: Human vs --json ---------- */
  var seg = document.querySelector('.seg');
  var termTitle = document.getElementById('term-title');
  if (seg) {
    panelTabs(seg, function (tab) {
      if (termTitle) termTitle.textContent = tab.id === 'tt-json' ? '$ stack list --json' : '$ stack list';
    });
  }

  /* ---------- Bento: publish workflow (direct-push | pull-request | fork-pr | read-only) ---------- */
  var wfTabs = document.querySelector('#workflow .pills') || document.querySelector('.pills[aria-label="Publish workflow"]');
  var wfNote = document.getElementById('wf-note');
  if (wfTabs) {
    panelTabs(wfTabs, function (tab) {
      if (wfNote) wfNote.textContent = tab.getAttribute('data-note') || '';
    });
  }

  /* ---------- Bento: catalog sources (Git repo | Claude Skills | shadcn/ui) ---------- */
  var srcTabs = document.querySelector('#marketplaces .pills') || document.querySelector('.pills[aria-label="Catalog source"]');
  if (srcTabs) panelTabs(srcTabs);

  /* ---------- Harness hub: hover/focus a harness to target it in the command ----------
     The base command text never changes (effects.js may decrypt it); only the flag does. */
  var hub = document.querySelector('[data-fx-beam-stage]');
  var hubCmd = hub && hub.querySelector('.hub__cmd');
  var hubFlag = hub && hub.querySelector('.hub__flag');
  if (hub && hubCmd && hubFlag) {
    var HUB_BASE = 'stack skill install';
    var hubNodes = Array.prototype.slice.call(hub.querySelectorAll('[data-harness]'));
    var hubCurrent = null;
    var setHarness = function (id) {
      if (id === hubCurrent) return;
      hubCurrent = id;
      var cmd = id ? HUB_BASE + ' --harness ' + id : HUB_BASE;
      hubFlag.textContent = id ? ' --harness ' + id : '';
      hubCmd.setAttribute('data-copy', cmd);
      hubCmd.setAttribute('aria-label', 'Copy command: ' + cmd);
      hub.classList.toggle('is-focus', !!id);
      hubNodes.forEach(function (n) { n.classList.toggle('is-active', n.getAttribute('data-harness') === id); });
    };
    hubNodes.forEach(function (n) {
      var id = n.getAttribute('data-harness');
      n.addEventListener('pointerenter', function () { setHarness(id); });
      n.addEventListener('pointerleave', function () { if (hubCurrent === id) setHarness(null); });
      n.addEventListener('focus', function () { setHarness(id); });
      n.addEventListener('blur', function () { if (hubCurrent === id) setHarness(null); });
    });
    // Copy is handled by the global [data-copy] listener; then fire all seven beams.
    hubCmd.addEventListener('click', function () {
      if (window.StackFX && typeof window.StackFX.fireAllBeams === 'function') window.StackFX.fireAllBeams();
    });
  }

  /* ---------- Bento: T3 worktree sync demo (rows tick green in order) ---------- */
  var wtList = document.querySelector('.wt__list');
  var wtBtn = document.getElementById('wt-sync');
  var wtStatus = document.getElementById('wt-status');
  if (wtList && wtBtn) {
    var wtRows = Array.prototype.slice.call(wtList.querySelectorAll('.wt__row'));
    var wtTimers = [];
    var wtBusy = false;
    var wtDone = function () {
      wtBusy = false;
      wtBtn.removeAttribute('aria-busy');
      wtBtn.textContent = i18n('t3.syncBtn', 'Sync worktrees');
      if (wtStatus) wtStatus.textContent = i18n('t3.synced', wtRows.length + ' worktrees synced', { n: wtRows.length });
    };
    var runSync = function () {
      if (wtBusy) return;
      wtBusy = true;
      wtTimers.forEach(clearTimeout);
      wtTimers = [];
      wtBtn.setAttribute('aria-busy', 'true');
      wtBtn.textContent = i18n('t3.syncing', 'Syncing…');
      if (wtStatus) wtStatus.textContent = '';
      if (!motionOK()) {
        wtRows.forEach(function (r) { r.setAttribute('data-state', 'ok'); });
        wtDone();
        return;
      }
      wtRows.forEach(function (r) { r.setAttribute('data-state', 'pending'); });
      var STEP = 360;
      wtRows.forEach(function (r, i) {
        wtTimers.push(setTimeout(function () { r.setAttribute('data-state', 'syncing'); }, 160 + i * STEP));
        wtTimers.push(setTimeout(function () { r.setAttribute('data-state', 'ok'); }, 160 + i * STEP + 300));
      });
      wtTimers.push(setTimeout(wtDone, 160 + wtRows.length * STEP + 120));
    };
    document.querySelectorAll('[data-wt-trigger]').forEach(function (b) { b.addEventListener('click', runSync); });
  }

  /* ---------- Pointer-tracked light: footer wordmark ----------
     Bento cards carry [data-fx-spotlight] and are lit by effects.js only.
     pointermove only stores numbers; one rAF per frame reads rects, then writes vars. */
  function spotlight(group, targets, xVar, yVar) {
    var px = 0, py = 0, raf = 0, inside = false;
    function frameFn() {
      raf = 0;
      if (!inside) return;
      var rects = targets.map(function (t) { return t.getBoundingClientRect(); });
      targets.forEach(function (t, i) {
        t.style.setProperty(xVar, (px - rects[i].left).toFixed(1) + 'px');
        t.style.setProperty(yVar, (py - rects[i].top).toFixed(1) + 'px');
      });
      group.classList.add('is-lit');
    }
    group.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
      px = e.clientX; py = e.clientY; inside = true;
      if (!raf) raf = requestAnimationFrame(frameFn);
    }, { passive: true });
    group.addEventListener('pointerleave', function () {
      inside = false;
      group.classList.remove('is-lit');
    }, { passive: true });
  }
  var wordmark = document.querySelector('.footer__wordmark');
  if (wordmark) spotlight(wordmark, [wordmark], '--fx', '--fy');

  /* ---------- Closer "Install the CLI" focuses the install bar ---------- */
  var focusInstall = document.querySelector('[data-focus-install]');
  if (focusInstall && installTabs) {
    focusInstall.addEventListener('click', function () {
      var sel = installTabs.querySelector('[aria-selected="true"]');
      setTimeout(function () { sel && sel.focus({ preventScroll: true }); }, 400);
    });
  }

  /* ---------- Mobile menu sheet ---------- */
  var menuBtn = document.getElementById('menu-toggle');
  var sheet = document.getElementById('menu-sheet');
  if (menuBtn && sheet) {
    var links = function () { return Array.prototype.slice.call(sheet.querySelectorAll('a')); };
    var open = function () {
      sheet.hidden = false;
      menuBtn.setAttribute('aria-expanded', 'true');
      menuBtn.textContent = i18n('nav.close', 'Close');
      document.addEventListener('keydown', onKey);
      document.addEventListener('click', onOutside, true);
      links()[0].focus();
    };
    var close = function (restore) {
      if (sheet.hidden) return;
      sheet.hidden = true;
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.textContent = i18n('nav.menu', 'Menu');
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onOutside, true);
      if (restore) menuBtn.focus();
    };
    window.addEventListener('stack:lang', function () {
      menuBtn.textContent = sheet.hidden ? i18n('nav.menu', 'Menu') : i18n('nav.close', 'Close');
    });
    var onKey = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
      if (e.key !== 'Tab') return;
      var items = [menuBtn].concat(links());
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    var onOutside = function (e) {
      if (!sheet.contains(e.target) && e.target !== menuBtn) close(false);
    };
    menuBtn.addEventListener('click', function () { sheet.hidden ? open() : close(true); });
    sheet.addEventListener('click', function (e) { if (e.target.closest('a')) close(false); });
    window.matchMedia('(min-width: 721px)').addEventListener('change', function (e) { if (e.matches) close(false); });
  }

  /* ---------- Docs table of contents: highlight the section in view ---------- */
  var toc = document.querySelector('.toc');
  if (toc && 'IntersectionObserver' in window) {
    var tocLinks = Array.prototype.slice.call(toc.querySelectorAll('a[href^="#"]'));
    var secs = tocLinks.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); }).filter(Boolean);
    var visible = new Set();
    var mark = function () {
      var cur = null;
      for (var i = 0; i < secs.length; i++) { if (visible.has(secs[i])) { cur = secs[i]; break; } }
      if (!cur) return;
      tocLinks.forEach(function (a) {
        if (a.getAttribute('href') === '#' + cur.id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    };
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { en.isIntersecting ? visible.add(en.target) : visible.delete(en.target); });
      mark();
    }, { rootMargin: '-15% 0px -70% 0px' });
    secs.forEach(function (sec) { io.observe(sec); });
  }

  /* ---------- Custom smooth scroll & overlay scrollbar (refresh-rate synced) ----------
     Uses dt-normalized exponential damping on requestAnimationFrame so wheel momentum
     and thumb tracking match the user's native display refresh rate (60/120/144/240Hz)
     with identical physical feel, and stops the rAF loop completely when idle. */
  if (pointerFxOK()) {
    doc.classList.add('has-cscroll');
    var track = document.createElement('div');
    track.className = 'cscroll';
    track.setAttribute('aria-hidden', 'true');
    var thumb = document.createElement('div');
    thumb.className = 'cscroll__thumb';
    track.appendChild(thumb);
    document.body.appendChild(track);

    var LAMBDA = 7.2; // buttery exponential glide (~0.7s settle); identical feel across 60–240Hz
    var curY = window.scrollY;
    var tgtY = curY;
    var rafId = 0;
    var lastT = 0;
    var hideTimer = 0;
    var dragging = false;
    var dragStartY = 0;
    var dragStartScroll = 0;
    var maxScroll = 0;
    var trackH = 0;
    var thumbH = 36;
    var lastAppliedY = curY;

    function measure() {
      var vh = window.innerHeight;
      var sh = Math.max(doc.scrollHeight, document.body.scrollHeight);
      maxScroll = Math.max(0, sh - vh);
      track.hidden = maxScroll < 8;
      if (track.hidden) return;
      trackH = track.clientHeight || Math.max(0, vh - 12);
      thumbH = Math.max(36, Math.round((vh / sh) * trackH));
      thumb.style.height = thumbH + 'px';
      paintThumb(curY);
    }

    function paintThumb(y) {
      if (maxScroll <= 0) return;
      var ratio = Math.max(0, Math.min(1, y / maxScroll));
      var ty = ratio * (trackH - thumbH);
      thumb.style.transform = 'translate3d(0,' + ty.toFixed(2) + 'px,0)';
    }

    function flash() {
      track.classList.add('is-visible');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        if (!dragging) track.classList.remove('is-visible');
      }, 1100);
    }

    function canScrollInner(el, dy) {
      while (el && el !== document.body && el !== doc) {
        if (el.tagName === 'DIALOG' && el.open) return true;
        var st = getComputedStyle(el);
        var oy = st.overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
          if ((dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) ||
              (dy < 0 && el.scrollTop > 0)) {
            return true;
          }
        }
        el = el.parentElement;
      }
      return false;
    }

    function applyScroll(y) {
      lastAppliedY = y;
      window.scrollTo(0, y);
      paintThumb(y);
    }

    function tick(now) {
      rafId = 0;
      if (!lastT) lastT = now;
      var dt = Math.min((now - lastT) / 1000, 0.05);
      lastT = now;
      var diff = tgtY - curY;
      if (Math.abs(diff) < 0.35) {
        curY = tgtY;
        applyScroll(curY);
        lastT = 0;
        return;
      }
      var alpha = 1 - Math.exp(-LAMBDA * dt);
      curY += diff * alpha;
      applyScroll(curY);
      rafId = requestAnimationFrame(tick);
    }

    function start() {
      if (!rafId) {
        lastT = 0;
        rafId = requestAnimationFrame(tick);
      }
    }

    window.addEventListener('wheel', function (e) {
      if (e.ctrlKey || e.metaKey || doc.classList.contains('lb-open')) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (canScrollInner(e.target, e.deltaY)) return;
      if (maxScroll <= 0) return;
      e.preventDefault();
      var dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 34;
      else if (e.deltaMode === 2) dy *= window.innerHeight;
      else if (Math.abs(dy) >= 40) dy *= 1.15; // slight boost for notched mouse wheels
      if (!rafId) curY = tgtY = window.scrollY;
      tgtY = Math.max(0, Math.min(maxScroll, tgtY + dy));
      flash();
      start();
    }, { passive: false });

    // Sync only on genuine external scrolls (keyboard, find-in-page, etc.),
    // ignoring async scroll events fired by our own window.scrollTo calls.
    window.addEventListener('scroll', function () {
      var actual = window.scrollY;
      if (Math.abs(actual - lastAppliedY) <= 2) return;
      curY = tgtY = lastAppliedY = actual;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; lastT = 0; }
      paintThumb(curY);
      flash();
    }, { passive: true });

    // Smoothly animate same-page hash anchor clicks through the same rAF loop.
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      if (!a) return;
      var id = a.getAttribute('href').slice(1);
      var el = id ? document.getElementById(id) : null;
      if (!el && id !== 'top') return;
      e.preventDefault();
      var y = id === 'top' ? 0 : Math.max(0, Math.min(maxScroll, el.getBoundingClientRect().top + window.scrollY - 88));
      curY = window.scrollY;
      tgtY = y;
      flash();
      start();
      if (history.pushState) history.pushState(null, '', '#' + id);
    });

    // Thumb drag + track click scrubbing.
    track.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || maxScroll <= 0) return;
      e.preventDefault();
      measure();
      if (e.target === thumb) {
        dragging = true;
        dragStartY = e.clientY;
        dragStartScroll = window.scrollY;
      } else {
        var rect = track.getBoundingClientRect();
        var clickRatio = Math.max(0, Math.min(1, (e.clientY - rect.top - thumbH / 2) / Math.max(1, trackH - thumbH)));
        curY = window.scrollY;
        tgtY = clickRatio * maxScroll;
        dragging = true;
        dragStartY = e.clientY;
        dragStartScroll = tgtY;
        start();
      }
      track.classList.add('is-dragging');
      doc.classList.add('is-cscrolling');
      if (track.setPointerCapture) track.setPointerCapture(e.pointerId);
      flash();
    });

    track.addEventListener('pointermove', function (e) {
      if (!dragging || maxScroll <= 0) return;
      var delta = e.clientY - dragStartY;
      var avail = Math.max(1, trackH - thumbH);
      var next = Math.max(0, Math.min(maxScroll, dragStartScroll + (delta / avail) * maxScroll));
      tgtY = curY = next;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; lastT = 0; }
      applyScroll(curY);
    });

    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      track.classList.remove('is-dragging');
      doc.classList.remove('is-cscrolling');
      if (track.releasePointerCapture && e && e.pointerId != null) {
        try { track.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      flash();
    }
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);

    measure();
    window.addEventListener('resize', measure, { passive: true });
    if ('ResizeObserver' in window) {
      var scrollRo = new ResizeObserver(measure);
      scrollRo.observe(document.body);
    }
  }

  /* ---------- Footer year ---------- */
  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
