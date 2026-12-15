// Stack landing: theme, install tabs + copy, screenshot stage, terminal format switch, mobile menu.
(function () {
  'use strict';
  var doc = document.documentElement;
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

  /* ---------- Generic tablist: roving tabindex + arrow keys ---------- */
  function tablist(list, onSelect) {
    var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      });
      if (focus) tab.focus();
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
    var ua = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
    var os = /mac/i.test(ua) ? 'macOS' : (/win/i.test(ua) ? 'Windows' : (/linux|x11/i.test(ua) ? 'Linux' : ''));
    if (os) {
      document.querySelectorAll('[data-os-download]').forEach(function (a) { a.textContent = 'Download for ' + os; });
    }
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

  /* ---------- Terminal: Human vs --json ---------- */
  var seg = document.querySelector('.seg');
  var termTitle = document.getElementById('term-title');
  if (seg) {
    var tt = tablist(seg, function (tab) {
      tt && tt.tabs.forEach(function (t) {
        document.getElementById(t.getAttribute('aria-controls')).hidden = t !== tab;
      });
      termTitle.textContent = tab.id === 'tt-json' ? '$ stack list --json' : '$ stack list';
    });
  }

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

  /* ---------- Footer year ---------- */
  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
