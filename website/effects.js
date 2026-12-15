// Stack visual effects & scroll choreography:
// 1. Hero WebGL2 ambient strata / caustic field (token-driven, dark + light, auto-pausing)
// 2. Scroll-driven choreography (top progress hairline, 3D showcase settle, blur-to-sharp reveals)
// 3. Tactile micro-interactions (damped magnetic CTA pull)
// Zero external dependencies. Honors prefers-reduced-motion, data-reduce-motion, and forced-colors.
(function () {
  'use strict';

  var doc = document.documentElement;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');
  var mqDark = window.matchMedia('(prefers-color-scheme: dark)');
  var mqForced = window.matchMedia('(forced-colors: active)');

  function motionOK() {
    return !mqReduce.matches && !doc.hasAttribute('data-reduce-motion') && !mqForced.matches;
  }

  function pointerFxOK() {
    return mqFine.matches && motionOK();
  }

  function effectsTier() {
    if (mqForced.matches) return 'off';
    if (mqReduce.matches || doc.hasAttribute('data-reduce-motion')) return 'static';
    var conn = navigator.connection;
    if (conn && (conn.saveData || /2g$/.test(conn.effectiveType || ''))) return 'static';
    if ((navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) < 4) return 'lite';
    if (!mqFine.matches && window.innerWidth < 768) return 'lite';
    return 'full';
  }

  /* ---------- Token color resolver (handles hex, rgb, oklch, color-mix, and space-separated RGB triplets like --ink) ---------- */
  var colorProbe = null;
  var colorCtx = null;

  function ensureColorCtx() {
    if (colorCtx) return colorCtx;
    try {
      if (typeof OffscreenCanvas === 'function') {
        colorCtx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      }
    } catch (_) {}
    if (!colorCtx) {
      var c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      colorCtx = c.getContext('2d', { willReadFrequently: true });
    }
    return colorCtx;
  }

  function tokenRGB(name, el) {
    var root = el || doc;
    var raw = getComputedStyle(root).getPropertyValue(name).trim();
    // Handle space-separated RGB channel tokens such as `--ink: 255 255 255`
    var triplet = /^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/.exec(raw);
    if (triplet) {
      return [
        Math.min(255, Number(triplet[1])) / 255,
        Math.min(255, Number(triplet[2])) / 255,
        Math.min(255, Number(triplet[3])) / 255
      ];
    }
    if (!colorProbe) {
      colorProbe = document.createElement('i');
      colorProbe.setAttribute('aria-hidden', 'true');
      colorProbe.style.cssText = 'position:fixed;width:0;height:0;visibility:hidden;pointer-events:none';
    }
    colorProbe.style.color = '';
    colorProbe.style.color = 'var(' + name + ')';
    root.appendChild(colorProbe);
    var resolved = getComputedStyle(colorProbe).color;
    colorProbe.remove();

    var ctx = ensureColorCtx();
    if (!ctx) return [0, 0, 0];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = resolved || '#000';
    ctx.fillRect(0, 0, 1, 1);
    var d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255];
  }

  /* =========================================================================
     1. Hero WebGL2 Ambient Strata / Caustic Field
     Signature: Architectural light strata field because Stack layers skills,
     components, and styles into one repository.
     ========================================================================= */
  var VS_SRC = '#version 300 es\n' +
    'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}';

  var FS_SRC = [
    '#version 300 es',
    'precision highp float;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform vec2 uPointer;',
    'uniform float uPointerActive;',
    'uniform float uDpr;',
    'uniform vec3 uC0;', // --bg
    'uniform vec3 uC1;', // --ink
    'uniform vec3 uC2;', // --focus
    'out vec4 outColor;',
    '',
    'float hash(vec2 p){',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    'float noise(vec2 p){',
    '  vec2 i = floor(p), f = fract(p);',
    '  vec2 u = f * f * (3.0 - 2.0 * f);',
    '  return mix(',
    '    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),',
    '    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),',
    '    u.y',
    '  );',
    '}',
    'float fbm(vec2 p){',
    '  float v = 0.0, a = 0.5;',
    '  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);',
    '  for (int i = 0; i < 4; i++) {',
    '    v += a * noise(p);',
    '    p = m * p;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    'float caustic(vec2 p, float t){',
    '  float c = 0.0;',
    '  for (int i = 1; i <= 3; i++) {',
    '    float fi = float(i);',
    '    p += vec2(sin(p.y * fi + t * 0.42), cos(p.x * fi - t * 0.31)) * (0.36 / fi);',
    '    c += abs(sin(p.x + p.y));',
    '  }',
    '  float v = clamp(1.0 - c / 3.0, 0.0, 1.0);',
    '  float v2 = v * v;',
    '  return v2 * v2;',
    '}',
    'float bayer2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }',
    'float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }',
    'float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
    '',
    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  float minSide = min(uRes.x, uRes.y);',
    '  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / minSide;',
    '  vec2 ptr = (uPointer * uRes - 0.5 * uRes) / minSide;',
    '',
    '  vec2 toPtr = p - ptr;',
    '  float ptrDist2 = dot(toPtr, toPtr);',
    '  float ptrField = exp(-ptrDist2 * 3.0) * uPointerActive;',
    '  vec2 pw = p - toPtr * (ptrField * 0.075);',
    '',
    '  float t = uTime * 0.055;',
    '  float w1 = fbm(pw * 1.35 + vec2(t * 0.6, -t * 0.32));',
    '  float w2 = fbm(pw * 2.05 + vec2(-t * 0.38, t * 0.46) + w1 * 0.85);',
    '',
    '  // Three angled architectural strata bands echoing Stack\'s 3-slab identity',
    '  float axis = pw.y + pw.x * 0.16 + (w1 - 0.5) * 0.36 + (w2 - 0.5) * 0.15;',
    '  float s1 = smoothstep(0.19, 0.0, abs(axis - 0.20));',
    '  float s2 = smoothstep(0.21, 0.0, abs(axis - 0.01)) * 0.74;',
    '  float s3 = smoothstep(0.23, 0.0, abs(axis + 0.19)) * 0.48;',
    '  float strata = clamp(s1 + s2 + s3, 0.0, 1.35);',
    '',
    '  // Fine luminous strata ridges',
    '  float d1 = (axis - 0.22) * 32.0;',
    '  float d2 = (axis - 0.03) * 28.0;',
    '  float d3 = (axis + 0.17) * 24.0;',
    '  float c1 = exp(-d1 * d1);',
    '  float c2 = exp(-d2 * d2) * 0.72;',
    '  float c3 = exp(-d3 * d3) * 0.45;',
    '  float ridges = c1 + c2 + c3;',
    '',
    '  // Restrained caustic shimmer nested within the strata',
    '  float caust = caustic(pw * 2.15 + vec2(w1 * 0.75, -w2 * 0.55), uTime * 0.34);',
    '',
    '  // Smooth architectural dome envelope; fades to alpha 0 at edges & bottom',
    '  vec2 env = (uv - vec2(0.5, 0.68)) * vec2(1.28, 1.52);',
    '  float dome = exp(-dot(env, env) * 1.4) * smoothstep(0.0, 0.28, uv.y);',
    '  // Keep center headline region extra calm for >= 4.5:1 worst-case contrast',
    '  float textCalm = mix(0.76, 1.0, smoothstep(0.10, 0.44, length((uv - vec2(0.5, 0.64)) * vec2(1.05, 2.1))));',
    '',
    '  float isLight = step(0.5, luma(uC0));',
    '  float field = strata * 0.46 + caust * (0.24 + 0.46 * strata) + ptrField * 0.18;',
    '  float crest = ridges * (0.52 + 0.48 * caust + 0.25 * ptrField);',
    '',
    '  // Dark obsidian: subtle cool-ink strata & focus caustic highlights over --bg',
    '  vec3 darkBand = mix(uC2, uC1, 0.30);',
    '  vec3 darkCrest = mix(uC1, uC2, 0.45);',
    '  vec3 colDark = uC0 + (darkBand * field * 0.13 + darkCrest * crest * 0.068) * textCalm;',
    '',
    '  // Light alabaster: crisp mineral focus tint + delicate daylight ridge sheen',
    '  vec3 lightTint = mix(uC2, uC1, 0.28);',
    '  float veil = clamp((field * 0.068 + crest * 0.036) * textCalm, 0.0, 0.088);',
    '  vec3 colLight = mix(uC0, lightTint, veil);',
    '  colLight = mix(colLight, vec3(1.0), clamp(crest * 0.11 * (1.0 - veil), 0.0, 0.055));',
    '',
    '  vec3 col = mix(colDark, colLight, isLight);',
    '',
    '  // Fine-grain ordered Bayer + temporal dither to eliminate 8-bit banding',
    '  vec2 cssPx = floor(gl_FragCoord.xy / max(1.0, uDpr));',
    '  float dither = (bayer4(cssPx) - 0.5) * 0.6 + (hash(gl_FragCoord.xy + fract(uTime * 0.37) * 89.0) - 0.5) * 0.4;',
    '  col += dither * mix(0.014, 0.008, isLight) * dome;',
    '  col = clamp(col, 0.0, 1.0);',
    '',
    '  float alpha = clamp(dome, 0.0, 1.0);',
    '  outColor = vec4(col * alpha, alpha);',
    '}'
  ].join('\n');

  function mountHeroSurface(heroEl) {
    var canvas = document.createElement('canvas');
    canvas.className = 'fx-hero-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    heroEl.insertBefore(canvas, heroEl.firstChild);

    var gl = null;
    var prog = null;
    var vao = null;
    var u = {};
    var raf = 0;
    var visible = false;
    var live = false;
    var destroyed = false;
    var elapsed = 0;
    var lastFrameT = 0;
    var lastDrawT = 0;
    var themeColors = [[0, 0, 0], [1, 1, 1], [0.43, 0.63, 1]];

    // Damped pointer state (pointermove writes raw coords only; rAF reads & damps)
    var ptr = {
      rawX: -1,
      rawY: -1,
      inside: false,
      lastMove: 0,
      x: 0.5,
      y: 0.62,
      active: 0
    };

    function getDprCap() {
      var tier = effectsTier();
      return tier === 'lite' ? 1 : 2;
    }

    function compile() {
      if (destroyed) return false;
      try {
        gl = canvas.getContext('webgl2', {
          antialias: false,
          alpha: true,
          premultipliedAlpha: true,
          powerPreference: 'low-power',
          preserveDrawingBuffer: false,
          depth: false,
          stencil: false
        });
      } catch (_) {
        gl = null;
      }
      if (!gl) return false;

      function makeShader(type, src) {
        var s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          gl.deleteShader(s);
          return null;
        }
        return s;
      }

      var vs = makeShader(gl.VERTEX_SHADER, VS_SRC);
      var fs = makeShader(gl.FRAGMENT_SHADER, FS_SRC);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        gl = null;
        return false;
      }

      prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        prog = null;
        gl = null;
        return false;
      }

      gl.useProgram(prog);
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      var names = ['uRes', 'uTime', 'uPointer', 'uPointerActive', 'uDpr', 'uC0', 'uC1', 'uC2'];
      for (var i = 0; i < names.length; i++) {
        u[names[i]] = gl.getUniformLocation(prog, names[i]);
      }

      resize();
      readTheme();
      return true;
    }

    function readTheme() {
      themeColors = [
        tokenRGB('--bg'),
        tokenRGB('--ink'),
        tokenRGB('--focus')
      ];
      if (!gl || gl.isContextLost()) return;
      gl.useProgram(prog);
      gl.uniform3fv(u.uC0, themeColors[0]);
      gl.uniform3fv(u.uC1, themeColors[1]);
      gl.uniform3fv(u.uC2, themeColors[2]);
      if (!raf && visible && motionOK()) draw(performance.now(), 0);
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var dpr = Math.min(window.devicePixelRatio || 1, getDprCap());
      var w = Math.max(1, Math.round(rect.width * dpr));
      var h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (!gl || gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform1f(u.uDpr, dpr);
    }

    function draw(now, dt) {
      if (!gl || gl.isContextLost()) return;

      // Damped pointer inertia inside rAF (one rect read per frame)
      var tx = 0.5;
      var ty = 0.62;
      var targetActive = 0;
      if (ptr.inside && pointerFxOK()) {
        var r = canvas.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && ptr.rawY <= r.bottom + 80) {
          tx = Math.max(0, Math.min(1, (ptr.rawX - r.left) / r.width));
          ty = Math.max(0, Math.min(1, 1 - (ptr.rawY - r.top) / r.height));
          targetActive = 1;
        }
      }
      var k = dt > 0 ? 1 - Math.exp(-5.5 * dt) : 1;
      ptr.x += (tx - ptr.x) * k;
      ptr.y += (ty - ptr.y) * k;
      ptr.active += (targetActive - ptr.active) * (dt > 0 ? 1 - Math.exp(-4.5 * dt) : 1);

      gl.useProgram(prog);
      gl.uniform1f(u.uTime, elapsed);
      gl.uniform2f(u.uPointer, ptr.x, ptr.y);
      gl.uniform1f(u.uPointerActive, ptr.active);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (!live) {
        live = true;
        requestAnimationFrame(function () {
          if (live && !destroyed && motionOK()) {
            canvas.classList.add('is-live');
            heroEl.classList.add('fx-webgl-live');
          }
        });
      }
    }

    function loop(now) {
      raf = requestAnimationFrame(loop);
      // Run at up to 60fps briefly while pointer actively glides, 30fps ambient otherwise
      var interactive = pointerFxOK() && (now - ptr.lastMove < 1200);
      var minInterval = interactive ? 16 : 33.3;
      if (lastDrawT && (now - lastDrawT) < minInterval) return;

      var dt = lastFrameT ? Math.min((now - lastFrameT) / 1000, 0.1) : 0.016;
      lastFrameT = now;
      lastDrawT = now;
      elapsed += dt;
      draw(now, dt);
    }

    function start() {
      var tier = effectsTier();
      if (destroyed || raf || !visible || document.hidden || tier === 'static' || tier === 'off') return;
      if (!gl && !compile()) return;
      lastFrameT = performance.now();
      lastDrawT = 0;
      raf = requestAnimationFrame(loop);
    }

    function stop() {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      lastFrameT = 0;
    }

    function hideFallback() {
      stop();
      live = false;
      canvas.classList.remove('is-live');
      heroEl.classList.remove('fx-webgl-live');
    }

    function syncMotion() {
      var tier = effectsTier();
      if (tier === 'static' || tier === 'off') {
        hideFallback();
      } else if (visible && !document.hidden) {
        if (!gl) {
          if (compile()) draw(performance.now(), 0);
        } else {
          resize();
          readTheme();
          draw(performance.now(), 0);
        }
        start();
      }
    }

    var io = 'IntersectionObserver' in window
      ? new IntersectionObserver(function (entries) {
          visible = entries[0].isIntersecting;
          if (visible) start();
          else stop();
        }, { rootMargin: '100px' })
      : null;

    var ro = 'ResizeObserver' in window
      ? new ResizeObserver(function () {
          resize();
          if (!raf && gl && visible && motionOK()) draw(performance.now(), 0);
        })
      : null;

    var mo = new MutationObserver(function (muts) {
      var needTheme = false;
      var needMotion = false;
      for (var i = 0; i < muts.length; i++) {
        var attr = muts[i].attributeName;
        if (attr === 'data-reduce-motion') needMotion = true;
        else needTheme = true;
      }
      if (needMotion) syncMotion();
      if (needTheme) readTheme();
    });

    function onVis() {
      if (document.hidden) stop();
      else start();
    }

    function onMove(e) {
      if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
      ptr.rawX = e.clientX;
      ptr.rawY = e.clientY;
      ptr.inside = true;
      ptr.lastMove = performance.now();
    }

    function onLeave() {
      ptr.inside = false;
    }

    function onLost(e) {
      e.preventDefault();
      hideFallback();
    }

    function onRestored() {
      if (effectsTier() === 'static' || effectsTier() === 'off') return;
      if (compile()) {
        draw(performance.now(), 0);
        start();
      }
    }

    function onPageHide() { stop(); }
    function onPageShow() { if (visible) start(); }

    // Defer initial WebGL2 setup until after first paint so hero LCP is untouched
    function boot() {
      if (destroyed) return;
      if (io) io.observe(heroEl);
      else visible = true;
      if (ro) ro.observe(canvas);
      mo.observe(doc, { attributes: true, attributeFilter: ['data-theme', 'class', 'data-reduce-motion'] });
      document.addEventListener('visibilitychange', onVis);
      mqDark.addEventListener('change', readTheme);
      mqReduce.addEventListener('change', syncMotion);
      mqForced.addEventListener('change', syncMotion);
      window.addEventListener('pointermove', onMove, { passive: true });
      doc.addEventListener('pointerleave', onLeave, { passive: true });
      window.addEventListener('blur', onLeave);
      canvas.addEventListener('webglcontextlost', onLost);
      canvas.addEventListener('webglcontextrestored', onRestored);
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);

      var tier = effectsTier();
      if (tier === 'static' || tier === 'off') return;
      if (compile()) {
        draw(performance.now(), 0);
        if (visible) start();
      }
    }

    requestAnimationFrame(boot);

    return function destroy() {
      destroyed = true;
      hideFallback();
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      mo.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      mqDark.removeEventListener('change', readTheme);
      mqReduce.removeEventListener('change', syncMotion);
      mqForced.removeEventListener('change', syncMotion);
      window.removeEventListener('pointermove', onMove);
      doc.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      if (gl && !gl.isContextLost()) {
        var lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
      canvas.remove();
    };
  }

  var hero = document.querySelector('.hero, .page-hero');
  if (hero) mountHeroSurface(hero);

  /* =========================================================================
     2. Scroll-Driven Choreography (Unified rAF-throttled coordinator)
        - Top 1.5px luminous scroll progress hairline (.fx-progress)
        - 3D showcase perspective settle (.stage-wrap / .stage)
     ========================================================================= */
  var progressBar = document.createElement('div');
  progressBar.className = 'fx-progress';
  progressBar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(progressBar);

  var stageWrap = document.querySelector('.stage-wrap');
  var stageEl = stageWrap ? stageWrap.querySelector('.stage') : null;
  var maxScroll = 0;
  var scrollRaf = 0;

  function measureScroll() {
    var vh = window.innerHeight;
    var sh = Math.max(doc.scrollHeight, document.body.scrollHeight);
    maxScroll = Math.max(0, sh - vh);
  }

  function resetStage() {
    if (!stageEl) return;
    stageEl.style.transform = '';
    stageEl.classList.remove('fx-stage-tilted');
  }

  function updateScrollChoreography() {
    scrollRaf = 0;
    var sy = window.scrollY || window.pageYOffset || 0;

    // 2a. Progress hairline
    if (maxScroll > 8 && !mqForced.matches) {
      var ratio = Math.max(0, Math.min(1, sy / maxScroll));
      progressBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
      progressBar.classList.toggle('is-active', sy > 2);
    } else {
      progressBar.classList.remove('is-active');
      progressBar.style.transform = 'scaleX(0)';
    }

    // 2b. 3D showcase perspective settle (desktop fine pointer + motion OK only)
    if (!stageWrap || !stageEl) return;
    if (!pointerFxOK() || window.innerWidth < 768) {
      resetStage();
      return;
    }
    if (doc.classList.contains('lb-open')) return;

    var rect = stageWrap.getBoundingClientRect();
    var vh = window.innerHeight;
    // Measure untransformed wrapper to avoid transform feedback jitter
    var anchor = rect.top + Math.min(rect.height * 0.5, vh * 0.45);
    var start = vh * 0.96;
    var end = vh * 0.50;
    var raw = (start - anchor) / Math.max(120, start - end);
    var clamped = Math.max(0, Math.min(1, raw));
    var eased = 1 - Math.pow(1 - clamped, 2.2);

    if (eased >= 0.998) {
      resetStage();
    } else {
      var rotX = 5 * (1 - eased);
      var scale = 0.975 + 0.025 * eased;
      stageEl.classList.add('fx-stage-tilted');
      stageEl.style.transform =
        'perspective(1400px) rotateX(' + rotX.toFixed(3) + 'deg) scale(' + scale.toFixed(4) + ')';
    }
  }

  function queueScrollUpdate() {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(updateScrollChoreography);
  }

  measureScroll();
  updateScrollChoreography();
  window.addEventListener('scroll', queueScrollUpdate, { passive: true });
  window.addEventListener('resize', function () {
    measureScroll();
    queueScrollUpdate();
  }, { passive: true });

  if ('ResizeObserver' in window) {
    var bodyRo = new ResizeObserver(function () {
      measureScroll();
      queueScrollUpdate();
    });
    bodyRo.observe(document.body);
  }

  mqReduce.addEventListener('change', queueScrollUpdate);
  mqFine.addEventListener('change', queueScrollUpdate);
  mqForced.addEventListener('change', queueScrollUpdate);

  /* =========================================================================
     3. Staggered Blur-to-Sharp Section & Item Reveals
     Triggers once via IntersectionObserver, never hides above-the-fold items,
     cleans up will-change/filter after reveal, instant no-op under reduced motion.
     ========================================================================= */
  function initReveals() {
    if (!motionOK() || !('IntersectionObserver' in window)) return;

    var selectors = [
      { sel: '.section .two-tone', step: 0, cap: 0 },
      { sel: '.strip > li', step: 45, cap: 315 },
      { sel: '.row', step: 0, cap: 0 },
      { sel: '.cmds dl > div', step: 45, cap: 225 },
      { sel: '.dl-box', step: 0, cap: 0 },
      { sel: '.faq > div', step: 60, cap: 240 },
      { sel: '.closer', step: 0, cap: 0 }
    ];

    var vh = window.innerHeight;
    var foldCut = vh * 0.94;
    var pending = [];
    var seen = new Set();

    // Single read pass: collect strictly below-the-fold candidates without layout thrash
    for (var s = 0; s < selectors.length; s++) {
      var cfg = selectors[s];
      var nodes = document.querySelectorAll(cfg.sel);
      var parentCounts = new Map();
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (seen.has(el) || el.hasAttribute('data-rise')) continue;
        seen.add(el);
        var top = el.getBoundingClientRect().top;
        if (top < foldCut) continue; // Never hide already-visible or above-fold items
        var parent = el.parentElement;
        var idx = parentCounts.get(parent) || 0;
        parentCounts.set(parent, idx + 1);
        var delay = cfg.step ? Math.min(idx * cfg.step, cfg.cap) : 0;
        pending.push({ el: el, delay: delay });
      }
    }

    if (!pending.length) return;

    // Single write pass
    for (var j = 0; j < pending.length; j++) {
      var item = pending[j];
      if (item.delay) item.el.style.setProperty('--fx-delay', item.delay + 'ms');
      item.el.classList.add('fx-reveal');
    }

    var activeSet = new Set(pending.map(function (p) { return p.el; }));

    function finishReveal(el) {
      el.classList.remove('fx-reveal', 'is-in');
      el.style.removeProperty('--fx-delay');
      activeSet.delete(el);
    }

    function revealEl(el, immediate) {
      if (!activeSet.has(el)) return;
      if (immediate) {
        finishReveal(el);
        return;
      }
      var delayMs = parseFloat(el.style.getPropertyValue('--fx-delay')) || 0;
      el.classList.add('is-in');
      // Release filter/will-change cleanly once transition completes
      var cleaned = false;
      function done() {
        if (cleaned) return;
        cleaned = true;
        finishReveal(el);
      }
      el.addEventListener('transitionend', function onEnd(e) {
        if (e.target !== el || e.propertyName !== 'opacity') return;
        el.removeEventListener('transitionend', onEnd);
        done();
      });
      setTimeout(done, delayMs + 720);
    }

    var revIO = new IntersectionObserver(function (entries) {
      for (var k = 0; k < entries.length; k++) {
        var en = entries[k];
        if (!en.isIntersecting && en.boundingClientRect.top >= 0) continue;
        revIO.unobserve(en.target);
        // If user jumped past element (top < 0), reveal immediately without delay
        if (en.boundingClientRect.top < 0) {
          en.target.style.removeProperty('--fx-delay');
          revealEl(en.target, true);
        } else {
          revealEl(en.target, false);
        }
      }
    }, { threshold: 0.06, rootMargin: '0px 0px -6% 0px' });

    activeSet.forEach(function (el) { revIO.observe(el); });

    function revealAllNow() {
      if (motionOK()) return;
      revIO.disconnect();
      Array.prototype.slice.call(activeSet).forEach(function (el) {
        finishReveal(el);
      });
    }

    mqReduce.addEventListener('change', revealAllNow);
    mqForced.addEventListener('change', revealAllNow);
    new MutationObserver(revealAllNow).observe(doc, {
      attributes: true,
      attributeFilter: ['data-reduce-motion']
    });
  }

  initReveals();

  /* =========================================================================
     4. Subtle Magnetic CTA Pull (.btn--primary & .nav__cta)
     Damped ±3.5px pull on fine mouse pointers only; snaps cleanly back on leave.
     Zero layout reads inside pointermove (rects cached on enter / rAF).
     ========================================================================= */
  function initMagnetic() {
    var MAX_PULL = 3.5;
    var buttons = document.querySelectorAll('.btn--primary, .nav__cta');
    if (!buttons.length) return;

    buttons.forEach(function (btn) {
      var x = 0;
      var y = 0;
      var tx = 0;
      var ty = 0;
      var rawX = 0;
      var rawY = 0;
      var inside = false;
      var rect = null;
      var raf = 0;
      var lastT = 0;

      function clearMag() {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        x = y = tx = ty = 0;
        inside = false;
        rect = null;
        lastT = 0;
        btn.style.removeProperty('--mag-x');
        btn.style.removeProperty('--mag-y');
        btn.classList.remove('fx-mag');
      }

      function step(now) {
        raf = 0;
        if (!pointerFxOK()) {
          clearMag();
          return;
        }
        var dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 0.016;
        lastT = now;

        if (inside) {
          if (!rect) {
            var r = btn.getBoundingClientRect();
            rect = { left: r.left - x, top: r.top - y, width: r.width, height: r.height };
          }
          if (rect.width > 0 && rect.height > 0) {
            var nx = Math.max(-1, Math.min(1, ((rawX - rect.left) / rect.width) * 2 - 1));
            var ny = Math.max(-1, Math.min(1, ((rawY - rect.top) / rect.height) * 2 - 1));
            tx = nx * MAX_PULL;
            ty = ny * MAX_PULL;
          }
        } else {
          tx = 0;
          ty = 0;
        }

        var speed = inside ? 16 : 12;
        var k = 1 - Math.exp(-speed * dt);
        x += (tx - x) * k;
        y += (ty - y) * k;

        if (!inside && Math.abs(x) < 0.04 && Math.abs(y) < 0.04) {
          clearMag();
          return;
        }

        btn.classList.add('fx-mag');
        btn.style.setProperty('--mag-x', x.toFixed(2) + 'px');
        btn.style.setProperty('--mag-y', y.toFixed(2) + 'px');

        if (Math.abs(tx - x) >= 0.04 || Math.abs(ty - y) >= 0.04) {
          raf = requestAnimationFrame(step);
        } else {
          x = tx;
          y = ty;
          btn.style.setProperty('--mag-x', x.toFixed(2) + 'px');
          btn.style.setProperty('--mag-y', y.toFixed(2) + 'px');
          lastT = 0;
        }
      }

      function kick() {
        if (!raf) {
          lastT = 0;
          raf = requestAnimationFrame(step);
        }
      }

      btn.addEventListener('pointerenter', function (e) {
        if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
        var r = btn.getBoundingClientRect();
        rect = { left: r.left - x, top: r.top - y, width: r.width, height: r.height };
        rawX = e.clientX;
        rawY = e.clientY;
        inside = true;
        kick();
      }, { passive: true });

      btn.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
        rawX = e.clientX;
        rawY = e.clientY;
        inside = true;
        kick();
      }, { passive: true });

      function onLeave() {
        if (!inside && !raf) return;
        inside = false;
        rect = null;
        kick();
      }

      btn.addEventListener('pointerleave', onLeave, { passive: true });
      btn.addEventListener('pointercancel', onLeave, { passive: true });
      window.addEventListener('scroll', function () { rect = null; }, { passive: true });
    });
  }

  initMagnetic();
})();
