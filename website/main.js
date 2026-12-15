// Stack site (/, /download/, /cli/): theme, OS detection, install tabs + copy buttons,
// screenshot stage + lightbox, terminal format switch, sliding tab pill, pointer sheen,
// footer wordmark light, docs table-of-contents spy, mobile menu.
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

  /* ---------- Theme: instant swap, synced color-scheme + theme-color ---------- */
  var toggle = document.getElementById('theme-toggle');
  function applyTheme(t) {
    doc.classList.add('theme-swap');
    doc.setAttribute('data-theme', t);
    doc.style.colorScheme = t;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      metas[i].removeAttribute('media');
      metas[i].setAttribute('content', t === 'light' ? '#fafafa' : '#000000');
    }
    toggle.setAttribute('aria-label', t === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
    void getComputedStyle(document.body).opacity; // force reflow with transitions off
    requestAnimationFrame(function () { doc.classList.remove('theme-swap'); });
  }
  if (toggle) {
    toggle.setAttribute('aria-label', doc.getAttribute('data-theme') === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
    toggle.addEventListener('click', function () {
      var next = doc.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(next);
      store.set('stack-theme', next);
    });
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

  /* ---------- OS detection: labels, primary download card, "Your system" badge ---------- */
  var ua = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
  var os = /mac/i.test(ua) ? 'macOS' : (/win/i.test(ua) ? 'Windows' : (/linux|x11/i.test(ua) ? 'Linux' : ''));
  if (/android|iphone|ipad/i.test(navigator.userAgent || '')) os = '';
  var osKey = os.toLowerCase();
  if (os) {
    document.querySelectorAll('[data-os-download]').forEach(function (a) { a.textContent = 'Download for ' + os; });
    var variant = document.querySelector('[data-dlp="' + osKey + '"]');
    if (variant) {
      document.querySelectorAll('[data-dlp]').forEach(function (v) { v.hidden = v !== variant; });
    }
    var card = document.querySelector('.os-card[data-os="' + osKey + '"]');
    if (card) {
      card.classList.add('is-detected');
      var badge = card.querySelector('.badge');
      if (badge) badge.hidden = false;
    }
  }
  // Intel Macs: Chromium exposes the CPU architecture; promote the Intel .dmg.
  if (osKey === 'macos' && navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    navigator.userAgentData.getHighEntropyValues(['architecture']).then(function (v) {
      if (v.architecture !== 'x86') return;
      document.querySelectorAll('[data-arch-pair]').forEach(function (row) {
        var arm = row.querySelector('[data-arch="arm"]'), x86 = row.querySelector('[data-arch="x86"]');
        if (!arm || !x86) return;
        arm.classList.replace('btn--primary', 'btn--ghost');
        x86.classList.replace('btn--ghost', 'btn--primary');
        row.insertBefore(x86, arm);
      });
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
      copyStatus.textContent = btn.getAttribute('data-copy-msg') || 'Command copied to clipboard';
      if (copyTimers) clearTimeout(copyTimers.get(btn));
      var t = setTimeout(function () {
        btn.classList.remove('is-done');
        copyStatus.textContent = '';
      }, 1500);
      if (copyTimers) copyTimers.set(btn, t);
    }, function () {
      copyStatus.textContent = 'Copy failed. Select the command and copy it manually.';
    });
  });

  var copyTimer;
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      copyText(installText.textContent).then(function () {
        copyBtn.classList.add('is-done');
        copyStatus.textContent = 'Install command copied to clipboard';
        clearTimeout(copyTimer);
        copyTimer = setTimeout(function () {
          copyBtn.classList.remove('is-done');
          copyStatus.textContent = '';
        }, 1500);
      }, function () {
        copyStatus.textContent = 'Copy failed. Select the command and copy it manually.';
      });
    });
  }

  /* ---------- Screenshot stage ---------- */
  var stageTabs = document.querySelector('.stage__tabs');
  if (stageTabs) {
    var st = tablist(stageTabs, function (tab) {
      st && st.tabs.forEach(function (t) {
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        panel.classList.toggle('is-active', t === tab);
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

  /* ---------- Terminal: Human vs --json (stacked panels, crossfade) ---------- */
  var seg = document.querySelector('.seg');
  var termTitle = document.getElementById('term-title');
  if (seg) {
    var swapPanels = function (from, to) {
      if (!to || from === to) return;
      [from, to].forEach(function (el) { el && el.getAnimations().forEach(function (an) { an.cancel(); }); });
      to.hidden = false;
      if (!from) return;
      if (!motionOK()) { from.hidden = true; return; }
      to.animate([
        { opacity: 0, transform: 'translate3d(0,4px,0) scale(.988)' },
        { opacity: 1, transform: 'none' }
      ], { duration: 180, easing: 'ease-out' });
      var out = from.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
      out.onfinish = function () { from.hidden = true; out.cancel(); };
    };
    var termShown = null;
    var tt = tablist(seg, function (tab) {
      var next = document.getElementById(tab.getAttribute('aria-controls'));
      if (!termShown) termShown = seg.closest('.term').querySelector('.term__panel:not([hidden])');
      swapPanels(termShown, next);
      termShown = next;
      termTitle.textContent = tab.id === 'tt-json' ? '$ stack list --json' : '$ stack list';
    });
  }

  /* ---------- Pointer-tracked light: card sheen + footer wordmark ----------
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
  var strip = document.querySelector('.strip');
  if (strip) {
    var cells = Array.prototype.slice.call(strip.children);
    cells.forEach(function (c) { c.classList.add('fx-sheen'); });
    spotlight(strip, cells, '--mx', '--my');
  }
  document.querySelectorAll('.cmds, .diff, .term').forEach(function (card) {
    card.classList.add('fx-sheen');
    spotlight(card, [card], '--mx', '--my');
  });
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
      menuBtn.textContent = 'Close';
      document.addEventListener('keydown', onKey);
      document.addEventListener('click', onOutside, true);
      links()[0].focus();
    };
    var close = function (restore) {
      if (sheet.hidden) return;
      sheet.hidden = true;
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.textContent = 'Menu';
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onOutside, true);
      if (restore) menuBtn.focus();
    };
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

  /* ---------- Footer year ---------- */
  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
