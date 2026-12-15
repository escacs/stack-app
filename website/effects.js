// Stack frontier visual effects & dual-theme choreography (zero external dependencies).
// 1. Sculptural WebGL2 Volumetric Beams & Iridescent Strata ([data-fx-hero-shader])
// 2. Kinetic Hero Typography ([data-fx-blur-text]) & Reactive 48px Grid ([data-fx-reactive-grid])
// 3. Animated SVG Hub-and-Spoke Beams ([data-fx-beam-stage], window.StackFX)
// 4. Shared Spring 3D Tilt + Dual-Layer Specular Glare + Light Cast Shadow ([data-fx-tilt], [data-fx-spotlight])
// 5. Scroll-Scrubbed Choreography (.fx-progress, [data-fx-stage-settle], [data-fx-parallax], [data-fx-reveal])
// 6. Spring Physics Magnetic CTAs ([data-fx-magnet]) & Monospace Hover Decrypt ([data-fx-decrypt])
// Honors prefers-reduced-motion, [data-reduce-motion], forced-colors, and live Dark <-> Light theme swaps.
(function () {
  'use strict';

  var doc = document.documentElement;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');
  var mqDark = window.matchMedia('(prefers-color-scheme: dark)');
  var mqForced = window.matchMedia('(forced-colors: active)');
  var isTouchMobile = !mqFine.matches && window.innerWidth <= 900;

  function motionOK() {
    return !mqReduce.matches && !doc.hasAttribute('data-reduce-motion') && !mqForced.matches;
  }

  function pointerFxOK() {
    return mqFine.matches && motionOK();
  }

  function isSaveData() {
    var conn = navigator.connection;
    return !!(conn && (conn.saveData || /2g$/.test(conn.effectiveType || '')));
  }

  function effectsTier() {
    if (mqForced.matches) return 'off';
    if (mqReduce.matches || doc.hasAttribute('data-reduce-motion')) return 'static';
    if (isSaveData()) return 'static';
    if ((navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) < 4) return 'lite';
    if (!mqFine.matches && window.innerWidth < 768) return 'lite';
    return 'full';
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  /* ---------- Fixed-substep semi-implicit Euler spring (identical across 60/120/240Hz) ---------- */
  var SPRING_SUBSTEP = 1 / 120;
  function stepSpring1D(state, target, k, c, dt) {
    var rem = Math.min(dt, 0.05);
    while (rem > 1e-5) {
      var h = rem < SPRING_SUBSTEP ? rem : SPRING_SUBSTEP;
      var a = -k * (state.x - target) - c * state.v;
      state.v += a * h;
      state.x += state.v * h;
      rem -= h;
    }
  }

  /* ---------- Token color resolver (hex, rgb, oklch, color-mix, space-separated triplets) ---------- */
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
     1. Sculptural WebGL2 Volumetric Beams & Iridescent Strata
        Signature: 3-strata volumetric light ribbons because Stack layers
        skills, components, and styles in one Git repository.
     ========================================================================= */
  var VS_SRC = '#version 300 es\n' +
    'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}';

  var FS_SRC = [
    '#version 300 es',
    'precision highp float;',
    'uniform vec2  uRes;',
    'uniform float uTime;',
    'uniform vec2  uPointer;',
    'uniform vec2  uPointerVel;',
    'uniform float uPointerActive;',
    'uniform float uDpr;',
    'uniform float uIntensity;',
    'uniform vec2  uTextCenter;',
    'uniform vec2  uTextRadii;',
    'uniform vec3  uC0;', // --bg
    'uniform vec3  uC1;', // --ink
    'uniform vec3  uC2;', // --focus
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
    'float bayer2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }',
    'float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }',
    'float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
    'mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }',
    '',
    'vec2 evalStrataBeams(vec2 q, float t){',
    '  vec2 rq = rot(-0.42) * q;',
    '  float n1 = fbm(rq * vec2(1.15, 0.72) + vec2(t * 0.42, -t * 0.24));',
    '  float n2 = fbm(rq * vec2(1.90, 1.35) + vec2(-t * 0.28, t * 0.36) + n1 * 0.95);',
    '  float warp = (n1 - 0.5) * 0.72 + (n2 - 0.5) * 0.34;',
    '',
    '  // Angled volumetric light shafts',
    '  float shaftPhase = rq.x * 5.2 + warp * 2.4 + sin(rq.y * 1.4 - t * 0.5) * 0.35;',
    '  float shaftCore  = pow(0.5 + 0.5 * cos(shaftPhase), 3.0);',
    '  float shaftFine  = pow(0.5 + 0.5 * sin(rq.x * 11.2 + warp * 3.6 - t * 0.35), 4.8);',
    '  float beamBody   = shaftCore * 0.80 + shaftFine * 0.34;',
    '',
    '  // Three sculptural architectural strata slabs (skills, components, styles)',
    '  float axis = q.y + q.x * 0.19 + (n1 - 0.5) * 0.34 + (n2 - 0.5) * 0.14;',
    '  float slab1 = smoothstep(0.24, 0.0, abs(axis - 0.23));',
    '  float slab2 = smoothstep(0.26, 0.0, abs(axis - 0.01)) * 0.86;',
    '  float slab3 = smoothstep(0.28, 0.0, abs(axis + 0.22)) * 0.64;',
    '  float strata = clamp(slab1 + slab2 + slab3, 0.0, 1.35);',
    '',
    '  // Sharp frosted-glass bevel ridges along slab crests',
    '  float r1 = exp(-pow((axis - 0.245) * 26.0, 2.0));',
    '  float r2 = exp(-pow((axis - 0.025) * 24.0, 2.0)) * 0.82;',
    '  float r3 = exp(-pow((axis + 0.205) * 22.0, 2.0)) * 0.58;',
    '  float ridge = clamp(r1 + r2 + r3 + shaftFine * strata * 0.56, 0.0, 1.45);',
    '',
    '  float body = clamp(beamBody * (0.46 + 0.68 * strata) + strata * 0.30, 0.0, 1.28);',
    '  return vec2(body, ridge);',
    '}',
    '',
    'void main(){',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  float minSide = min(uRes.x, uRes.y);',
    '  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / minSide;',
    '  vec2 ptr = (uPointer * uRes - 0.5 * uRes) / minSide;',
    '',
    '  // Damped pointer optical lens + subtle velocity wake',
    '  vec2 toPtr = p - ptr;',
    '  float dist2 = dot(toPtr, toPtr);',
    '  float dist  = sqrt(dist2 + 1e-4);',
    '  float lens  = exp(-dist2 * 3.6) * uPointerActive;',
    '  float wake  = sin(dist * 18.0 - uTime * 3.2) * exp(-dist * 3.5) * uPointerActive * min(1.0, length(uPointerVel) * 4.0 + 0.22);',
    '  vec2 pw = p - toPtr * (lens * 0.14 + wake * 0.018);',
    '',
    '  float t = uTime * 0.16;',
    '  vec2 f0 = evalStrataBeams(pw, t);',
    '  vec2 fX = evalStrataBeams(pw + vec2(0.018, 0.010), t);',
    '  float body  = f0.x;',
    '  float ridge = f0.y;',
    '  float slope = clamp((fX.x - f0.x) * 14.0, -1.0, 1.0);',
    '',
    '  // Architectural dome envelope: full across upper crown & flanks, zero seam at bottom',
    '  vec2 env = (uv - vec2(0.50, 0.62)) * vec2(0.92, 1.32);',
    '  float dome = exp(-dot(env, env) * 0.95) * smoothstep(0.0, 0.25, uv.y);',
    '  float upperCrown = smoothstep(0.18, 0.90, uv.y);',
    '  float flankPresence = smoothstep(0.08, 0.46, abs(uv.x - 0.50));',
    '',
    '  // Dynamic optical calm channel tracking actual <h1> + .hero__sub bounds (headline >= 10:1, sub >= 4.7:1)',
    '  vec2 textNorm = (uv - uTextCenter) / max(uTextRadii, vec2(0.08));',
    '  float inTextBox = 1.0 - smoothstep(0.55, 1.48, length(textNorm));',
    '',
    '  // Token-derived harmonics (cobalt --focus -> indigo-violet -> silver-ice)',
    '  vec3 cobalt = uC2;',
    '  vec3 violet = clamp(vec3(',
    '    uC2.r * 0.92 + uC2.b * 0.38,',
    '    uC2.g * 0.62 + uC2.r * 0.10,',
    '    min(1.0, uC2.b * 1.04 + 0.08)',
    '  ), 0.0, 1.0);',
    '  vec3 skyIce = mix(uC2, vec3(0.86, 0.94, 1.0), 0.54);',
    '',
    '  float filmPhase = clamp(0.5 + 0.5 * sin(slope * 3.1 + body * 2.6 + uv.x * 1.8 - t * 0.7), 0.0, 1.0);',
    '  vec3 prismBand = mix(cobalt, violet, smoothstep(0.15, 0.85, filmPhase));',
    '  prismBand = mix(prismBand, skyIce, clamp(ridge * 0.46 + lens * 0.36, 0.0, 0.74));',
    '',
    '  float isLight = smoothstep(0.45, 0.55, luma(uC0));',
    '',
    '  // DARK MODE (#000): Additive luminous cobalt -> indigo-violet -> silver-ice ribbons',
    '  float darkCalm = mix(1.0, 0.22, inTextBox);',
    '  float darkEnergy = (body * (0.48 + 0.28 * flankPresence) + lens * 0.25) * (0.74 + 0.36 * upperCrown);',
    '  float darkCrest  = ridge * (0.46 + 0.30 * lens + 0.22 * flankPresence);',
    '  vec3 darkRibbon   = prismBand * darkEnergy * 0.84;',
    '  vec3 darkSpecular = mix(skyIce, uC1, 0.64) * darkCrest * 0.62;',
    '  vec3 darkDisp = vec3(',
    '    max(0.0, slope) * 0.15,',
    '    abs(slope) * 0.06,',
    '    max(0.0, -slope) * 0.22',
    '  ) * ridge * (1.0 - inTextBox * 0.86);',
    '  vec3 colDark = uC0 + (darkRibbon + darkSpecular + darkDisp) * darkCalm * uIntensity;',
    '  colDark = colDark / (1.0 + colDark * 0.20);',
    '',
    '  // LIGHT MODE (#fafafa): Transmissive frosted-prism alabaster ribbons + crisp white crests',
    '  float lightCalm = mix(1.0, 0.28, inTextBox);',
    '  vec3 pearlCobalt = mix(uC0, cobalt, 0.50);',
    '  vec3 pearlViolet = mix(uC0, violet, 0.46);',
    '  vec3 pearlSlate  = mix(uC0, mix(uC1, cobalt, 0.58), 0.30);',
    '  vec3 lightRibbon = mix(pearlCobalt, pearlViolet, smoothstep(0.16, 0.84, filmPhase));',
    '  lightRibbon = mix(lightRibbon, pearlSlate, clamp(0.32 * (1.0 - ridge), 0.0, 0.44));',
    '  float lightVeil = clamp(',
    '    (body * (0.64 + 0.26 * flankPresence) + lens * 0.26) * (0.76 + 0.34 * upperCrown) * lightCalm * uIntensity,',
    '    0.0, 0.84',
    '  );',
    '  vec3 colLight = mix(uC0, lightRibbon, lightVeil);',
    '  vec3 lightDisp = mix(vec3(0.72, 0.87, 1.0), vec3(0.85, 0.80, 1.0), step(0.0, slope));',
    '  colLight = mix(colLight, lightDisp, clamp(abs(slope) * ridge * 0.46 * lightCalm, 0.0, 0.38));',
    '  float lightBevel = clamp(ridge * (0.52 + 0.30 * lens) * (0.58 + 0.42 * lightVeil), 0.0, 0.72);',
    '  colLight = mix(colLight, vec3(1.0), lightBevel);',
    '',
    '  vec3 col = mix(colDark, colLight, isLight);',
    '',
    '  // 24fps film grain + ordered Bayer 4x4 micro-dither (eliminates 8-bit banding)',
    '  vec2 cssPx = floor(gl_FragCoord.xy / max(1.0, uDpr));',
    '  float grainTick = floor(uTime * 24.0);',
    '  float grain = (bayer4(cssPx) - 0.5) * 0.55 + (hash(gl_FragCoord.xy + fract(grainTick * 0.137) * 97.0) - 0.5) * 0.45;',
    '  col += grain * mix(0.022, 0.011, isLight) * dome;',
    '  col = clamp(col, 0.0, 1.0);',
    '',
    '  float alpha = clamp(dome * 1.08, 0.0, 1.0);',
    '  outColor = vec4(col * alpha, alpha);',
    '}'
  ].join('\n');

  function mountHeroSurface(heroEl) {
    if (!heroEl.hasAttribute('data-fx-hero-shader') && heroEl.getAttribute('data-fx') !== 'hero-field') {
      heroEl.setAttribute('data-fx-hero-shader', heroEl.classList.contains('page-hero') ? 'subtle' : 'intense');
    }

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
    var lastActivityT = performance.now();
    var sleeping = false;
    var intensity = (heroEl.getAttribute('data-fx-hero-shader') === 'subtle' || heroEl.classList.contains('page-hero')) ? 0.68 : 1.0;
    var themeColors = [[0, 0, 0], [1, 1, 1], [0.43, 0.63, 1]];
    var textCenter = [0.5, 0.66];
    var textRadii = [0.34, 0.16];
    var canvasRect = null;

    var ptr = {
      rawX: -1,
      rawY: -1,
      inside: false,
      lastMove: 0,
      x: 0.5,
      y: 0.62,
      vx: 0,
      vy: 0,
      active: 0
    };

    function getDprCap() {
      return effectsTier() === 'lite' ? 1 : 1.5;
    }

    function syncHeroHeight() {
      if (heroEl.getAttribute('data-fx') === 'hero-field') return;
      var stageTarget = heroEl.querySelector('.showcase__window, .stage__frame, .stage, #stack-showcase');
      if (!stageTarget) return;
      var hRect = heroEl.getBoundingClientRect();
      var sRect = stageTarget.getBoundingClientRect();
      if (!hRect.height || !sRect.height) return;
      var headerH = parseFloat(getComputedStyle(doc).getPropertyValue('--header-h')) || 76;
      var targetH = Math.round(clamp((sRect.top - hRect.top) + sRect.height * 0.48 + headerH, 760, 1280));
      heroEl.style.setProperty('--fx-hero-h', targetH + 'px');
      heroEl.style.setProperty('--intro-fx-h', targetH + 'px');
    }

    function measureTextCalm(rect) {
      var h1 = heroEl.querySelector('h1');
      if (!h1 || !rect || !rect.width || !rect.height) {
        textCenter = [0.5, 0.66];
        textRadii = [0.34, 0.16];
        return;
      }
      var r1 = h1.getBoundingClientRect();
      var sub = heroEl.querySelector('.hero__sub');
      var top = r1.top;
      var bottom = r1.bottom;
      var left = r1.left;
      var right = r1.right;
      if (sub) {
        var r2 = sub.getBoundingClientRect();
        if (r2.width > 0 && r2.height > 0) {
          top = Math.min(top, r2.top);
          bottom = Math.max(bottom, r2.bottom);
          left = Math.min(left, r2.left);
          right = Math.max(right, r2.right);
        }
      }
      var cx = ((left + right) * 0.5 - rect.left) / rect.width;
      var cy = 1 - ((top + bottom) * 0.5 - rect.top) / rect.height;
      var rx = ((right - left) * 0.5 + 36) / rect.width;
      var ry = ((bottom - top) * 0.5 + 24) / rect.height;
      textCenter = [clamp(cx, 0.15, 0.85), clamp(cy, 0.25, 0.88)];
      textRadii = [clamp(rx, 0.18, 0.48), clamp(ry, 0.10, 0.28)];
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

      var names = [
        'uRes', 'uTime', 'uPointer', 'uPointerVel', 'uPointerActive',
        'uDpr', 'uIntensity', 'uTextCenter', 'uTextRadii', 'uC0', 'uC1', 'uC2'
      ];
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
      // Always repaint one frame immediately on theme toggle (even while paused/sleeping/reduced-motion)
      var tier = effectsTier();
      if (!raf && tier !== 'off') {
        draw(performance.now(), 0);
      }
    }

    function resize() {
      syncHeroHeight();
      var rect = canvas.getBoundingClientRect();
      canvasRect = rect;
      if (!rect.width || !rect.height) return;
      measureTextCalm(rect);
      var tier = effectsTier();
      var scale = tier === 'lite' ? 0.78 : 1.0;
      var dpr = Math.min(window.devicePixelRatio || 1, getDprCap());
      var w = Math.max(1, Math.round(rect.width * dpr * scale));
      var h = Math.max(1, Math.round(rect.height * dpr * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (!gl || gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(prog);
      gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform1f(u.uDpr, dpr * scale);
      gl.uniform1f(u.uIntensity, intensity);
      gl.uniform2f(u.uTextCenter, textCenter[0], textCenter[1]);
      gl.uniform2f(u.uTextRadii, textRadii[0], textRadii[1]);
    }

    function draw(now, dt) {
      if (!gl || gl.isContextLost()) return;

      var tier = effectsTier();
      var tx = 0.5;
      var ty = 0.62;
      var targetActive = 0;

      if (tier === 'full' && ptr.inside && pointerFxOK()) {
        var r = canvasRect || canvas.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && ptr.rawY <= r.bottom + 80) {
          tx = clamp((ptr.rawX - r.left) / r.width, 0, 1);
          ty = clamp(1 - (ptr.rawY - r.top) / r.height, 0, 1);
          targetActive = 1;
        }
      }

      var k = dt > 0 ? 1 - Math.exp(-5.5 * dt) : 1;
      var prevX = ptr.x;
      var prevY = ptr.y;
      ptr.x += (tx - ptr.x) * k;
      ptr.y += (ty - ptr.y) * k;
      if (dt > 0.001) {
        var instVx = (ptr.x - prevX) / dt;
        var instVy = (ptr.y - prevY) / dt;
        var vk = 1 - Math.exp(-8 * dt);
        ptr.vx += (instVx - ptr.vx) * vk;
        ptr.vy += (instVy - ptr.vy) * vk;
      } else {
        ptr.vx = 0;
        ptr.vy = 0;
      }
      ptr.active += (targetActive - ptr.active) * (dt > 0 ? 1 - Math.exp(-4.5 * dt) : 1);

      var renderTime = tier === 'static' ? 2.4 : elapsed;

      gl.useProgram(prog);
      gl.uniform1f(u.uTime, renderTime);
      gl.uniform2f(u.uPointer, ptr.x, ptr.y);
      gl.uniform2f(u.uPointerVel, clamp(ptr.vx, -2, 2), clamp(ptr.vy, -2, 2));
      gl.uniform1f(u.uPointerActive, tier === 'static' ? 0 : ptr.active);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (!live) {
        live = true;
        requestAnimationFrame(function () {
          if (live && !destroyed && effectsTier() !== 'off') {
            canvas.classList.add('is-live');
            heroEl.classList.add('fx-webgl-live');
          }
        });
      }
    }

    function loop(now) {
      raf = 0;
      if (destroyed || !visible || document.hidden) return;
      var tier = effectsTier();
      if (tier === 'static' || tier === 'off') return;

      // Idle sleep after 18s without pointer/scroll activity (WCAG 2.2.2 + battery friendly)
      if (now - lastActivityT > 18000) {
        sleeping = true;
        lastFrameT = 0;
        return;
      }

      raf = requestAnimationFrame(loop);

      var interactive = tier === 'full' && pointerFxOK() && (now - ptr.lastMove < 1400);
      var minInterval = tier === 'lite' ? 41.6 : (interactive ? 16 : 33.3);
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
      sleeping = false;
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

    function wake() {
      lastActivityT = performance.now();
      if (sleeping && visible && !document.hidden) {
        start();
      }
    }

    function hideFallback() {
      stop();
      live = false;
      canvas.classList.remove('is-live');
      heroEl.classList.remove('fx-webgl-live');
    }

    function syncMotion() {
      var tier = effectsTier();
      if (tier === 'off') {
        hideFallback();
        return;
      }
      if (tier === 'static') {
        stop();
        if (isSaveData()) {
          hideFallback();
          return;
        }
        if (!gl) {
          if (compile()) draw(performance.now(), 0);
        } else {
          resize();
          readTheme();
          draw(performance.now(), 0);
        }
        return;
      }
      if (visible && !document.hidden) {
        lastActivityT = performance.now();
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
          if (visible) {
            lastActivityT = performance.now();
            start();
          } else {
            stop();
          }
        }, { rootMargin: '120px' })
      : null;

    var ro = 'ResizeObserver' in window
      ? new ResizeObserver(function () {
          resize();
          if (!raf && gl && effectsTier() !== 'off') draw(performance.now(), 0);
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
      else { lastActivityT = performance.now(); start(); }
    }

    function onMove(e) {
      if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
      ptr.rawX = e.clientX;
      ptr.rawY = e.clientY;
      ptr.inside = true;
      ptr.lastMove = performance.now();
      wake();
    }

    function onLeave() {
      ptr.inside = false;
    }

    function onScrollWake() {
      canvasRect = null;
      wake();
    }

    function onLost(e) {
      e.preventDefault();
      hideFallback();
    }

    function onRestored() {
      var tier = effectsTier();
      if (tier === 'off' || (tier === 'static' && isSaveData())) return;
      if (compile()) {
        draw(performance.now(), 0);
        if (tier !== 'static') start();
      }
    }

    function onPageHide() { stop(); }
    function onPageShow() { if (visible) { lastActivityT = performance.now(); start(); } }

    function boot() {
      if (destroyed) return;
      syncHeroHeight();
      if (io) io.observe(heroEl);
      else visible = true;
      if (ro) {
        ro.observe(heroEl);
        ro.observe(canvas);
      }
      mo.observe(doc, { attributes: true, attributeFilter: ['data-theme', 'class', 'data-reduce-motion'] });
      document.addEventListener('visibilitychange', onVis);
      mqDark.addEventListener('change', readTheme);
      mqReduce.addEventListener('change', syncMotion);
      mqForced.addEventListener('change', syncMotion);
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('scroll', onScrollWake, { passive: true });
      doc.addEventListener('pointerleave', onLeave, { passive: true });
      window.addEventListener('blur', onLeave);
      canvas.addEventListener('webglcontextlost', onLost);
      canvas.addEventListener('webglcontextrestored', onRestored);
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);

      var tier = effectsTier();
      if (tier === 'off' || (tier === 'static' && isSaveData())) return;
      if (compile()) {
        draw(performance.now(), 0);
        if (visible && tier !== 'static') start();
      }
    }

    requestAnimationFrame(boot);
  }

  var heroHost = document.querySelector('[data-fx-hero-shader], [data-fx="hero-field"], .intro, .hero, .page-hero');
  if (heroHost && !isTouchMobile) mountHeroSurface(heroHost);

  /* =========================================================================
     2A. Kinetic Hero Typography ([data-fx-blur-text], [data-fx="split"])
         Progressive WAAPI word-by-word blur-to-sharp entrance.
     ========================================================================= */
  function initBlurText() {
    if (!motionOK() || isTouchMobile || (window.scrollY || 0) >= 80) return;
    var el = document.querySelector('[data-fx-blur-text], [data-fx="split"]');
    if (!el || typeof el.animate !== 'function') return;

    var fullText = (el.textContent || '').trim().replace(/\s+/g, ' ');
    if (!fullText) return;
    if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', fullText);

    var tier = effectsTier();
    var stagger = parseInt(el.getAttribute('data-fx-blur-stagger'), 10);
    if (!stagger || stagger < 10) stagger = 42;

    var wordEls = Array.prototype.slice.call(el.querySelectorAll('.w'));
    if (wordEls.length) {
      wordEls.forEach(function (w) {
        w.classList.add('fx-word');
        w.setAttribute('aria-hidden', 'true');
      });
    } else {
      wordEls = [];
      function splitNode(parent) {
        var children = Array.prototype.slice.call(parent.childNodes);
        for (var i = 0; i < children.length; i++) {
          var node = children[i];
          if (node.nodeType === 3) {
            var txt = node.nodeValue;
            if (!txt || !/\S/.test(txt)) continue;
            var frag = document.createDocumentFragment();
            var parts = txt.split(/(\s+)/);
            for (var j = 0; j < parts.length; j++) {
              var part = parts[j];
              if (!part) continue;
              if (/^\s+$/.test(part)) {
                frag.appendChild(document.createTextNode(part));
              } else {
                var sp = document.createElement('span');
                sp.className = 'fx-word';
                sp.setAttribute('aria-hidden', 'true');
                sp.textContent = part;
                frag.appendChild(sp);
                wordEls.push(sp);
              }
            }
            parent.replaceChild(frag, node);
          } else if (node.nodeType === 1) {
            if (node.tagName === 'CODE') {
              node.classList.add('fx-word');
              node.setAttribute('aria-hidden', 'true');
              wordEls.push(node);
            } else {
              splitNode(node);
            }
          }
        }
      }
      splitNode(el);
    }

    if (!wordEls.length) return;

    function runEntrance() {
      var useBlur = tier === 'full';
      var keyframes = useBlur
        ? [
            { opacity: 0.08, transform: 'translate3d(0, 14px, 0) scale(0.985)', filter: 'blur(9px)' },
            { opacity: 0.94, transform: 'translate3d(0, -1px, 0) scale(1.002)', filter: 'blur(1.5px)', offset: 0.62 },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)', filter: 'blur(0px)' }
          ]
        : [
            { opacity: 0.08, transform: 'translate3d(0, 12px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' }
          ];

      for (var i = 0; i < wordEls.length; i++) {
        (function (w, idx) {
          var delay = Math.min(idx * stagger, 380);
          w.classList.add('is-animating');
          var anim = w.animate(keyframes, {
            duration: useBlur ? 560 : 420,
            delay: delay,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'both'
          });
          var cleaned = false;
          function cleanup() {
            if (cleaned) return;
            cleaned = true;
            try { anim.cancel(); } catch (_) {}
            w.classList.remove('is-animating');
            w.style.opacity = '';
            w.style.transform = '';
            w.style.filter = '';
          }
          anim.onfinish = cleanup;
          setTimeout(cleanup, delay + 660);
        })(wordEls[i], i);
      }
    }

    // Race document.fonts.ready against a 120ms cap so slow font loads never stall entrance
    var started = false;
    function kick() {
      if (started) return;
      started = true;
      runEntrance();
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(kick, kick);
      setTimeout(kick, 120);
    } else {
      kick();
    }
  }

  initBlurText();

  /* =========================================================================
     2B. Interactive Reactive 48px Grid ([data-fx-reactive-grid], .hero__grid)
         Cursor-illuminated mask + 10-tile pooled SVG hover trail (zero extra canvas).
     ========================================================================= */
  function initReactiveGrid() {
    var gridScope = document.querySelector('[data-fx-reactive-grid]');
    var grid = (gridScope && (gridScope.classList.contains('hero__grid') ? gridScope : gridScope.querySelector('.hero__grid')))
      || gridScope
      || document.querySelector('.hero__grid');
    if (!grid) return;

    grid.classList.add('fx-grid-host');
    var size = parseInt(
      grid.getAttribute('data-fx-grid-size') || (gridScope && gridScope.getAttribute('data-fx-grid-size')),
      10
    ) || 48;
    grid.style.setProperty('--fx-grid-size', size + 'px');

    var POOL_SIZE = 10;
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'fx-grid-cells');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    var pool = [];
    for (var i = 0; i < POOL_SIZE; i++) {
      var rectEl = document.createElementNS(SVG_NS, 'rect');
      rectEl.setAttribute('class', 'fx-grid-cell');
      rectEl.setAttribute('width', String(size - 1));
      rectEl.setAttribute('height', String(size - 1));
      rectEl.setAttribute('rx', '3');
      rectEl.setAttribute('x', '-999');
      rectEl.setAttribute('y', '-999');
      svg.appendChild(rectEl);
      pool.push({ el: rectEl, anim: null });
    }
    grid.appendChild(svg);

    var poolIdx = 0;
    var lastCellKey = '';
    var gridRect = null;
    var gx = 0;
    var gy = 0;
    var tGx = 0;
    var tGy = 0;
    var ga = 0;
    var tGa = 0;
    var inside = false;
    var raf = 0;
    var lastT = 0;

    function fireCell(x, y) {
      var item = pool[poolIdx];
      poolIdx = (poolIdx + 1) % POOL_SIZE;
      if (item.anim) {
        try { item.anim.cancel(); } catch (_) {}
      }
      item.el.setAttribute('x', (x + 1).toFixed(1));
      item.el.setAttribute('y', (y + 1).toFixed(1));
      if (typeof item.el.animate === 'function') {
        item.anim = item.el.animate(
          [
            { opacity: 0, transform: 'scale(0.92)' },
            { opacity: 1, transform: 'scale(1)', offset: 0.22 },
            { opacity: 0, transform: 'scale(0.98)' }
          ],
          { duration: 820, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
        );
      }
    }

    function step(now) {
      raf = 0;
      if (!pointerFxOK() || effectsTier() !== 'full') {
        ga = 0;
        tGa = 0;
        grid.style.setProperty('--ga', '0');
        return;
      }
      var dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 0.016;
      lastT = now;

      var kPos = 1 - Math.exp(-14 * dt);
      var kAlpha = 1 - Math.exp(-(inside ? 12 : 7) * dt);
      gx += (tGx - gx) * kPos;
      gy += (tGy - gy) * kPos;
      ga += (tGa - ga) * kAlpha;

      grid.style.setProperty('--gx', gx.toFixed(1) + 'px');
      grid.style.setProperty('--gy', gy.toFixed(1) + 'px');
      grid.style.setProperty('--ga', ga.toFixed(3));

      if (!inside && ga < 0.008) {
        ga = 0;
        grid.style.setProperty('--ga', '0');
        lastT = 0;
        return;
      }
      if (inside || Math.abs(tGx - gx) > 0.3 || Math.abs(tGy - gy) > 0.3 || Math.abs(tGa - ga) > 0.008) {
        raf = requestAnimationFrame(step);
      } else {
        lastT = 0;
      }
    }

    function kick() {
      if (!raf) {
        lastT = 0;
        raf = requestAnimationFrame(step);
      }
    }

    window.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || !pointerFxOK() || effectsTier() !== 'full') return;
      if (!gridRect) gridRect = grid.getBoundingClientRect();
      if (!gridRect.width || !gridRect.height) return;
      var lx = e.clientX - gridRect.left;
      var ly = e.clientY - gridRect.top;
      if (lx >= 0 && lx <= gridRect.width && ly >= 0 && ly <= gridRect.height) {
        if (!inside) {
          gx = lx;
          gy = ly;
        }
        tGx = lx;
        tGy = ly;
        tGa = 1;
        inside = true;
        // Align quantized cell exactly with CSS `background-position: center top`
        var originX = (((gridRect.width * 0.5 - size * 0.5) % size) + size) % size;
        var col = Math.floor((lx - originX) / size);
        var row = Math.floor(ly / size);
        var key = col + ':' + row;
        if (key !== lastCellKey) {
          lastCellKey = key;
          fireCell(originX + col * size, row * size);
        }
        kick();
      } else if (inside) {
        inside = false;
        tGa = 0;
        lastCellKey = '';
        kick();
      }
    }, { passive: true });

    function onLeave() {
      if (!inside) return;
      inside = false;
      tGa = 0;
      lastCellKey = '';
      kick();
    }

    doc.addEventListener('pointerleave', onLeave, { passive: true });
    window.addEventListener('blur', onLeave);
    window.addEventListener('scroll', function () { gridRect = null; }, { passive: true });
    window.addEventListener('resize', function () { gridRect = null; }, { passive: true });
  }

  initReactiveGrid();

  /* =========================================================================
     3. Animated SVG Hub-and-Spoke Beams ([data-fx-beam-stage])
        Exposes window.StackFX = { fireAllBeams, refreshBeams }
     ========================================================================= */
  var beamController = {
    fireAllBeams: function () {},
    refreshBeams: function () {}
  };

  function initHubBeams() {
    var stage = document.querySelector('[data-fx-beam-stage], [data-fx="beams"] .hub, [data-fx="beams"]');
    if (!stage) return;

    var hub = stage.querySelector('[data-fx-beam-hub], [data-beam-src]');
    var nodes = Array.prototype.slice.call(stage.querySelectorAll('[data-fx-beam-node], [data-beam-target]'));
    if (!hub || !nodes.length) return;

    stage.setAttribute('data-fx-beam-stage', stage.getAttribute('data-fx-beam-stage') || 'auto');

    var svg = stage.querySelector('svg.hub__svg, svg[data-fx-beams-svg], svg.hub__beams, svg.fx-beams-svg');
    if (!svg) {
      svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'hub__svg fx-beams-svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      stage.insertBefore(svg, stage.firstChild);
    } else {
      svg.classList.add('hub__svg', 'fx-beams-svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
    }

    var labelEl = stage.querySelector('[data-fx-beams-label]');
    var defaultLabel = labelEl ? labelEl.textContent : '';
    var fireBtn = stage.querySelector('[data-fx-beams-fire]');

    // Build SVG DOM structure once
    svg.textContent = '';
    var defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);

    var beams = [];
    var CYCLE = 3.2;
    var ACTIVE_DUR = 2.05;
    var BURST_DUR = 0.50;

    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var id = node.getAttribute('data-fx-beam-node') || node.getAttribute('data-beam-target') || ('node-' + i);
      var gradId = 'fx-beam-g-' + i;

      var grad = document.createElementNS(SVG_NS, 'linearGradient');
      grad.setAttribute('id', gradId);
      grad.setAttribute('gradientUnits', 'userSpaceOnUse');
      grad.setAttribute('x1', '0');
      grad.setAttribute('y1', '0');
      grad.setAttribute('x2', '1');
      grad.setAttribute('y2', '0');

      var stops = [
        { off: '0%', cls: 'fx-bstop-tail', op: '0' },
        { off: '32%', cls: 'fx-bstop-mid', op: '0.96' },
        { off: '78%', cls: 'fx-bstop-head', op: '1' },
        { off: '100%', cls: 'fx-bstop-head', op: '0' }
      ];
      for (var s = 0; s < stops.length; s++) {
        var st = document.createElementNS(SVG_NS, 'stop');
        st.setAttribute('offset', stops[s].off);
        st.setAttribute('class', stops[s].cls);
        st.setAttribute('stop-opacity', stops[s].op);
        grad.appendChild(st);
      }
      defs.appendChild(grad);

      var g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'fx-beam-group');
      g.setAttribute('data-node', id);

      var track = document.createElementNS(SVG_NS, 'path');
      track.setAttribute('class', 'fx-beam__track');

      var halo = document.createElementNS(SVG_NS, 'path');
      halo.setAttribute('class', 'fx-beam__halo');
      halo.setAttribute('stroke', 'url(#' + gradId + ')');

      var core = document.createElementNS(SVG_NS, 'path');
      core.setAttribute('class', 'fx-beam__core');
      core.setAttribute('stroke', 'url(#' + gradId + ')');

      var dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('class', 'fx-beam__dot');
      dot.setAttribute('r', '2.75');

      g.appendChild(track);
      g.appendChild(halo);
      g.appendChild(core);
      g.appendChild(dot);
      svg.appendChild(g);

      beams.push({
        id: id,
        index: i,
        node: node,
        g: g,
        grad: grad,
        track: track,
        halo: halo,
        core: core,
        dot: dot,
        x0: 0, y0: 0, x1: 0, y1: 0,
        phase: (i / nodes.length) * CYCLE,
        burstStart: -1,
        burstDelay: 0,
        hitTimer: 0,
        doneTimer: 0
      });
    }

    var visible = false;
    var raf = 0;
    var lastT = 0;
    var simTime = 0;
    var lastHubFire = 0;
    var hubPulseTimer = 0;

    function refreshBeams() {
      var sr = stage.getBoundingClientRect();
      if (!sr.width || !sr.height) return;
      var hr = hub.getBoundingClientRect();
      var nodeRects = [];
      var minNodeLeft = sr.width;
      for (var i = 0; i < beams.length; i++) {
        var nr = beams[i].node.getBoundingClientRect();
        nodeRects.push(nr);
        var relLeft = nr.left - sr.left;
        if (relLeft < minNodeLeft) minNodeLeft = relLeft;
      }

      svg.setAttribute('viewBox', '0 0 ' + sr.width.toFixed(1) + ' ' + sr.height.toFixed(1));

      var hx = hr.left - sr.left + hr.width * 0.5;
      var hy = hr.top - sr.top + hr.height * 0.5;
      var hubBottom = hr.bottom - sr.top;
      var isMobile = window.innerWidth <= 760 || sr.width <= 640;
      var n = beams.length;

      for (var j = 0; j < n; j++) {
        var b = beams[j];
        var nr2 = nodeRects[j];
        var nx = nr2.left - sr.left + nr2.width * 0.5;
        var ny = nr2.top - sr.top + nr2.height * 0.5;
        var d, x0, y0, x1, y1;

        if (isMobile) {
          // Vertical trunk down the left gutter (aligns with .hub__nodes padding-left: 28px -> x = 10px)
          var trunkX = minNodeLeft >= 16 ? Math.max(8, Math.round(minNodeLeft * 0.36)) : 4;
          x0 = trunkX;
          y0 = hubBottom;
          x1 = nr2.left - sr.left;
          y1 = ny;
          var elbowR = Math.min(10, Math.max(4, Math.abs(x1 - trunkX) * 0.55), Math.max(4, (y1 - y0) * 0.25));
          d = 'M ' + trunkX.toFixed(1) + ',' + y0.toFixed(1) +
              ' L ' + trunkX.toFixed(1) + ',' + (y1 - elbowR).toFixed(1) +
              ' Q ' + trunkX.toFixed(1) + ',' + y1.toFixed(1) +
              ' ' + x1.toFixed(1) + ',' + y1.toFixed(1);
        } else {
          var dx = nx - hx;
          var dy = ny - hy;
          var spreadIdx = j - (n - 1) * 0.5;
          if (Math.abs(dx) >= Math.abs(dy) * 0.42) {
            // Horizontal fan (supports both left-hub and bilateral hub-in-center)
            var signX = dx >= 0 ? 1 : -1;
            var ySpread = Math.min(7, (hr.height * 0.42) / Math.max(1, n - 1));
            x0 = hx + signX * (hr.width * 0.5);
            y0 = hy + spreadIdx * ySpread;
            x1 = nx - signX * (nr2.width * 0.5);
            y1 = ny;
            var spanX = x1 - x0;
            d = 'M ' + x0.toFixed(1) + ',' + y0.toFixed(1) +
                ' C ' + (x0 + spanX * 0.52).toFixed(1) + ',' + y0.toFixed(1) +
                ' ' + (x1 - spanX * 0.48).toFixed(1) + ',' + y1.toFixed(1) +
                ' ' + x1.toFixed(1) + ',' + y1.toFixed(1);
          } else {
            // Vertical fan (hub above/below grid)
            var signY = dy >= 0 ? 1 : -1;
            var xSpread = Math.min(10, (hr.width * 0.40) / Math.max(1, n - 1));
            x0 = hx + spreadIdx * xSpread;
            y0 = hy + signY * (hr.height * 0.5);
            x1 = nx;
            y1 = ny - signY * (nr2.height * 0.5);
            var spanY = y1 - y0;
            d = 'M ' + x0.toFixed(1) + ',' + y0.toFixed(1) +
                ' C ' + x0.toFixed(1) + ',' + (y0 + spanY * 0.54).toFixed(1) +
                ' ' + x1.toFixed(1) + ',' + (y1 - spanY * 0.54).toFixed(1) +
                ' ' + x1.toFixed(1) + ',' + y1.toFixed(1);
          }
        }

        b.x0 = x0; b.y0 = y0; b.x1 = x1; b.y1 = y1;
        b.track.setAttribute('d', d);
        b.halo.setAttribute('d', d);
        b.core.setAttribute('d', d);
        b.dot.setAttribute('cx', x1.toFixed(1));
        b.dot.setAttribute('cy', y1.toFixed(1));
      }

      stage.classList.add('is-drawn');
    }

    function setGradientPos(b, headNorm, tailSpan) {
      var dx = b.x1 - b.x0;
      var dy = b.y1 - b.y0;
      if (Math.hypot(dx, dy) < 1) return;
      var s0 = headNorm - tailSpan;
      var s1 = headNorm;
      b.grad.setAttribute('x1', (b.x0 + dx * s0).toFixed(1));
      b.grad.setAttribute('y1', (b.y0 + dy * s0).toFixed(1));
      b.grad.setAttribute('x2', (b.x0 + dx * s1).toFixed(1));
      b.grad.setAttribute('y2', (b.y0 + dy * s1).toFixed(1));
    }

    function flashHub() {
      hub.classList.add('is-pulsing');
      clearTimeout(hubPulseTimer);
      hubPulseTimer = setTimeout(function () {
        hub.classList.remove('is-pulsing');
      }, 620);
    }

    function triggerBurst(b, delaySec, flashDone) {
      if (!motionOK()) {
        if (flashDone) {
          b.node.classList.add('is-done');
          clearTimeout(b.doneTimer);
          b.doneTimer = setTimeout(function () { b.node.classList.remove('is-done'); }, 750);
        }
        return;
      }
      b.burstStart = simTime + (delaySec || 0);
      b.g.classList.add('is-burst');
      clearTimeout(b.hitTimer);
      b.hitTimer = setTimeout(function () {
        b.g.classList.add('is-hit');
        if (flashDone) {
          b.node.classList.add('is-done');
          clearTimeout(b.doneTimer);
          b.doneTimer = setTimeout(function () { b.node.classList.remove('is-done'); }, 880);
        }
        setTimeout(function () {
          b.g.classList.remove('is-hit');
        }, 320);
      }, Math.round(((delaySec || 0) + BURST_DUR * 0.82) * 1000));
      startLoop();
    }

    function fireAllBeams() {
      flashHub();
      for (var i = 0; i < beams.length; i++) {
        triggerBurst(beams[i], i * 0.055, true);
      }
    }

    var activeBeam = null;

    function setActiveBeam(beam) {
      activeBeam = beam;
      stage.classList.add('is-focus');
      stage.setAttribute('data-active-node', beam.id);
      for (var i = 0; i < beams.length; i++) {
        var on = beams[i] === beam;
        beams[i].g.classList.toggle('is-active', on);
        beams[i].node.classList.toggle('is-active', on);
      }
      if (labelEl && defaultLabel) {
        labelEl.textContent = 'stack skill install --harness ' + beam.id;
      }
      flashHub();
      triggerBurst(beam, 0, false);
    }

    function clearActiveBeam(beam) {
      if (beam && activeBeam && activeBeam !== beam) return;
      activeBeam = null;
      stage.classList.remove('is-focus');
      stage.removeAttribute('data-active-node');
      for (var i = 0; i < beams.length; i++) {
        beams[i].g.classList.remove('is-active');
        beams[i].node.classList.remove('is-active');
      }
      if (labelEl && defaultLabel) {
        labelEl.textContent = defaultLabel;
      }
    }

    beams.forEach(function (b) {
      b.node.addEventListener('pointerenter', function (e) {
        if (e.pointerType !== 'mouse') return;
        setActiveBeam(b);
      }, { passive: true });
      b.node.addEventListener('pointerleave', function () {
        clearActiveBeam(b);
      }, { passive: true });
      b.node.addEventListener('focusin', function () {
        setActiveBeam(b);
      });
      b.node.addEventListener('focusout', function () {
        clearActiveBeam(b);
      });
      b.node.addEventListener('click', function () {
        flashHub();
        triggerBurst(b, 0, true);
      });
    });

    function onHubTrigger() {
      var now = performance.now();
      if (now - lastHubFire < 420) return;
      lastHubFire = now;
      fireAllBeams();
    }

    hub.addEventListener('pointerenter', function (e) {
      if (e.pointerType !== 'mouse') return;
      onHubTrigger();
    }, { passive: true });
    hub.addEventListener('focusin', onHubTrigger);
    if (fireBtn) {
      fireBtn.addEventListener('click', function () {
        lastHubFire = performance.now();
        fireAllBeams();
      });
    }

    function tick(now) {
      raf = 0;
      if (!visible || document.hidden || !motionOK()) return;
      var anyBurst = false;
      for (var k = 0; k < beams.length; k++) {
        if (beams[k].burstStart >= 0) { anyBurst = true; break; }
      }
      if (isTouchMobile && !anyBurst) return;
      raf = requestAnimationFrame(tick);

      var tier = effectsTier();
      var minInt = tier === 'lite' ? 41.6 : 16;
      if (lastT && (now - lastT) < minInt) return;
      var dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 0.016;
      lastT = now;
      simTime += dt;

      for (var i = 0; i < beams.length; i++) {
        var b = beams[i];
        if (b.burstStart >= 0) {
          var bt = simTime - b.burstStart;
          if (bt < 0) {
            setGradientPos(b, -0.4, 0.34);
            continue;
          }
          if (bt <= BURST_DUR) {
            var bu = bt / BURST_DUR;
            var be = 1 - Math.pow(2, -10 * bu);
            setGradientPos(b, -0.18 + be * 1.56, 0.44);
            continue;
          }
          b.burstStart = -1;
          b.g.classList.remove('is-burst');
        }

        var localT = (simTime + b.phase) % CYCLE;
        if (localT <= ACTIVE_DUR) {
          var u = localT / ACTIVE_DUR;
          var eased = 1 - Math.pow(1 - u, 2.8);
          setGradientPos(b, -0.12 + eased * 1.46, 0.36);
        } else {
          setGradientPos(b, -0.5, 0.34);
        }
      }
    }

    function startLoop() {
      if (raf || !visible || document.hidden || !motionOK()) return;
      lastT = performance.now();
      raf = requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      lastT = 0;
    }

    refreshBeams();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(refreshBeams, function () {});
    }

    if ('ResizeObserver' in window) {
      var ro = new ResizeObserver(refreshBeams);
      ro.observe(stage);
      ro.observe(hub);
      for (var k = 0; k < nodes.length; k++) ro.observe(nodes[k]);
    } else {
      window.addEventListener('resize', refreshBeams, { passive: true });
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) {
          refreshBeams();
          startLoop();
        } else {
          stopLoop();
        }
      }, { rootMargin: '100px' });
      io.observe(stage);
    } else {
      visible = true;
      startLoop();
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopLoop();
      else startLoop();
    });
    mqReduce.addEventListener('change', function () {
      if (motionOK()) startLoop();
      else stopLoop();
    });

    beamController.fireAllBeams = fireAllBeams;
    beamController.refreshBeams = refreshBeams;
  }

  initHubBeams();
  window.StackFX = {
    fireAllBeams: function () { beamController.fireAllBeams(); },
    refreshBeams: function () { beamController.refreshBeams(); }
  };

  /* =========================================================================
     4. Shared Spring 3D Tilt + Dual-Layer Specular Glare + Light Cast Shadow
        Single Euler damped spring rAF (k=240, c=24, fixed 1/120s substep).
        Tilt capped <= 4.5deg so text stays sharp & inner controls stay crisp.
     ========================================================================= */
  function initTiltAndSpotlight() {
    var nodes = document.querySelectorAll('[data-fx-tilt], [data-fx-spotlight], [data-fx-card]');
    if (!nodes.length) return;

    var TILT_K = 240;
    var TILT_C = 24;
    var activeCards = new Set();
    var raf = 0;
    var lastT = 0;
    var cards = [];

    function tickCards(now) {
      raf = 0;
      if (!pointerFxOK() || effectsTier() !== 'full') {
        activeCards.forEach(resetCard);
        activeCards.clear();
        return;
      }
      var dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 0.016;
      lastT = now;

      activeCards.forEach(function (c) {
        if (c.hasTilt) {
          stepSpring1D(c.rx, c.tRx, TILT_K, TILT_C, dt);
          stepSpring1D(c.ry, c.tRy, TILT_K, TILT_C, dt);
          c.el.style.setProperty('--tilt-rx', c.rx.x.toFixed(3) + 'deg');
          c.el.style.setProperty('--tilt-ry', c.ry.x.toFixed(3) + 'deg');
          c.el.classList.add('is-tilting');
        }
        var k = 1 - Math.exp(-16 * dt);
        c.nx += (c.tNx - c.nx) * k;
        c.ny += (c.tNy - c.ny) * k;
        c.el.style.setProperty('--nx', c.nx.toFixed(3));
        c.el.style.setProperty('--ny', c.ny.toFixed(3));

        var tiltSettled = !c.hasTilt || (
          Math.abs(c.rx.x - c.tRx) < 0.01 &&
          Math.abs(c.ry.x - c.tRy) < 0.01 &&
          Math.abs(c.rx.v) < 0.01 &&
          Math.abs(c.ry.v) < 0.01
        );
        var normSettled = Math.abs(c.nx - c.tNx) < 0.005 && Math.abs(c.ny - c.tNy) < 0.005;

        if (!c.inside && tiltSettled && normSettled) {
          resetCard(c);
          activeCards.delete(c);
        } else if (c.inside && tiltSettled && normSettled) {
          activeCards.delete(c);
        }
      });

      if (activeCards.size > 0) {
        raf = requestAnimationFrame(tickCards);
      } else {
        lastT = 0;
      }
    }

    function resetCard(c) {
      c.rx.x = c.rx.v = c.tRx = 0;
      c.ry.x = c.ry.v = c.tRy = 0;
      c.nx = c.ny = c.tNx = c.tNy = 0;
      c.inside = false;
      c.rect = null;
      c.el.classList.remove('is-tilting', 'is-spot-active');
      c.el.style.removeProperty('--tilt-rx');
      c.el.style.removeProperty('--tilt-ry');
      c.el.style.setProperty('--spot-o', '0');
      c.el.style.setProperty('--nx', '0');
      c.el.style.setProperty('--ny', '0');
    }

    function kick() {
      if (!raf && activeCards.size > 0) {
        lastT = 0;
        raf = requestAnimationFrame(tickCards);
      }
    }

    for (var i = 0; i < nodes.length; i++) {
      (function (el) {
        var hasTilt = el.hasAttribute('data-fx-tilt');
        var attrMax = parseFloat(el.getAttribute('data-fx-tilt-max'));
        var pop = el.querySelector('[data-fx-tilt-pop]');
        if (pop) {
          var popPx = parseFloat(pop.getAttribute('data-fx-tilt-pop'));
          if (popPx > 0) pop.style.setProperty('--fx-pop', Math.min(popPx, 6) + 'px');
        }

        var c = {
          el: el,
          hasTilt: hasTilt,
          attrMax: isNaN(attrMax) ? 0 : Math.min(attrMax, 4.5),
          rect: null,
          inside: false,
          rx: { x: 0, v: 0 },
          ry: { x: 0, v: 0 },
          tRx: 0,
          tRy: 0,
          nx: 0,
          ny: 0,
          tNx: 0,
          tNy: 0
        };
        cards.push(c);

        function updatePointer(clientX, clientY) {
          if (!c.rect) c.rect = el.getBoundingClientRect();
          if (!c.rect.width || !c.rect.height) return;
          var lx = clamp(clientX - c.rect.left, 0, c.rect.width);
          var ly = clamp(clientY - c.rect.top, 0, c.rect.height);
          var nx = (lx / c.rect.width) * 2 - 1;
          var ny = (ly / c.rect.height) * 2 - 1;

          el.style.setProperty('--mx', lx.toFixed(1) + 'px');
          el.style.setProperty('--my', ly.toFixed(1) + 'px');
          el.style.setProperty('--spot-o', '1');
          el.classList.add('is-spot-active');

          c.tNx = nx;
          c.tNy = ny;
          if (hasTilt) {
            var maxDeg = c.attrMax || (c.rect.width > 460 ? 3.2 : 4.2);
            c.tRx = -ny * maxDeg;
            c.tRy = nx * maxDeg;
          }
          activeCards.add(c);
          kick();
        }

        el.addEventListener('pointerenter', function (e) {
          if (e.pointerType !== 'mouse' || !pointerFxOK() || effectsTier() !== 'full') return;
          c.rect = el.getBoundingClientRect();
          c.inside = true;
          updatePointer(e.clientX, e.clientY);
        }, { passive: true });

        el.addEventListener('pointermove', function (e) {
          if (e.pointerType !== 'mouse' || !pointerFxOK() || effectsTier() !== 'full') return;
          c.inside = true;
          updatePointer(e.clientX, e.clientY);
        }, { passive: true });

        function onLeave() {
          if (!c.inside) return;
          c.inside = false;
          c.rect = null;
          c.tRx = 0;
          c.tRy = 0;
          c.tNx = 0;
          c.tNy = 0;
          el.style.setProperty('--spot-o', '0');
          el.classList.remove('is-spot-active');
          activeCards.add(c);
          kick();
        }

        el.addEventListener('pointerleave', onLeave, { passive: true });
        el.addEventListener('pointercancel', onLeave, { passive: true });
      })(nodes[i]);
    }

    function invalidateRects() {
      for (var j = 0; j < cards.length; j++) cards[j].rect = null;
    }
    window.addEventListener('scroll', invalidateRects, { passive: true });
    window.addEventListener('resize', invalidateRects, { passive: true });
  }

  initTiltAndSpotlight();

  /* =========================================================================
     5. Scroll-Scrubbed Choreography (Unified Passive rAF Coordinator)
        - Top 2px luminous scroll progress hairline (.fx-progress)
        - 3D showcase perspective settle ([data-fx-stage-settle])
        - Subtle hero parallax ([data-fx-parallax], clamped <= 24px)
     ========================================================================= */
  var progressBar = document.createElement('div');
  progressBar.className = 'fx-progress';
  progressBar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(progressBar);

  var stageWrap = document.querySelector('[data-fx-stage-settle], [data-fx="stage"], .stage-wrap');
  var stageTarget = stageWrap
    ? (stageWrap.querySelector('[data-fx-stage-target], .stage, .showcase__window') || stageWrap)
    : null;
  var stageHalo = stageWrap ? stageWrap.querySelector('[data-fx="halo"], .showcase__halo') : null;
  var stageMaxTilt = stageWrap ? (parseFloat(stageWrap.getAttribute('data-fx-stage-tilt')) || 7) : 7;
  var parallaxNodes = Array.prototype.slice.call(document.querySelectorAll('[data-fx-parallax]'));
  var maxScroll = 0;
  var scrollRaf = 0;

  function measureScroll() {
    var vh = window.innerHeight;
    var sh = Math.max(doc.scrollHeight, document.body.scrollHeight);
    maxScroll = Math.max(0, sh - vh);
  }

  function resetStage() {
    if (!stageTarget) return;
    stageTarget.style.transform = '';
    stageTarget.style.removeProperty('--stage-sheen');
    stageTarget.classList.remove('fx-stage-tilted');
    if (stageHalo) stageHalo.style.removeProperty('--halo-p');
  }

  function resetParallax() {
    for (var i = 0; i < parallaxNodes.length; i++) {
      parallaxNodes[i].style.transform = '';
    }
  }

  function updateScrollChoreography() {
    scrollRaf = 0;
    var sy = window.scrollY || window.pageYOffset || 0;
    var vh = window.innerHeight;
    var desktopFx = pointerFxOK() && window.innerWidth >= 768 && !doc.classList.contains('lb-open');

    // Phase 1: batched layout reads
    var stageRect = (stageWrap && stageTarget && desktopFx) ? stageWrap.getBoundingClientRect() : null;
    var heroH = heroHost ? Math.max(320, heroHost.offsetHeight || vh) : vh;

    // Phase 2: batched style writes
    // 5a. Top 2px luminous progress hairline
    if (maxScroll > 8 && !mqForced.matches) {
      var ratio = clamp(sy / maxScroll, 0, 1);
      progressBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
      progressBar.classList.toggle('is-active', sy > 2);
    } else {
      progressBar.classList.remove('is-active');
      progressBar.style.transform = 'scaleX(0)';
    }

    // 5b. 3D showcase perspective settle (rotateX(7deg) scale(0.975) -> flat 0deg)
    if (stageWrap && stageTarget) {
      if (!desktopFx || !stageRect) {
        resetStage();
      } else {
        var anchor = stageRect.top + Math.min(stageRect.height * 0.45, vh * 0.44);
        var start = vh * 0.98;
        var end = vh * 0.50;
        var clamped = clamp((start - anchor) / Math.max(140, start - end), 0, 1);
        var eased = 1 - Math.pow(1 - clamped, 2.3);

        if (stageHalo) stageHalo.style.setProperty('--halo-p', eased.toFixed(3));

        if (eased >= 0.998) {
          resetStage();
        } else {
          var rotX = stageMaxTilt * (1 - eased);
          var ty = 14 * (1 - eased);
          var sc = 0.975 + 0.025 * eased;
          var sheen = Math.sin(eased * Math.PI) * 0.85 + eased * 0.15;
          stageTarget.classList.add('fx-stage-tilted');
          stageTarget.style.setProperty('--stage-sheen', sheen.toFixed(3));
          stageTarget.style.transform =
            'perspective(1400px) translate3d(0,' + ty.toFixed(2) + 'px,0) rotateX(' +
            rotX.toFixed(3) + 'deg) scale(' + sc.toFixed(4) + ')';
        }
      }
    }

    // 5c. Subtle hero parallax (clamped strictly to +-24px)
    if (parallaxNodes.length) {
      if (!desktopFx || effectsTier() !== 'full') {
        resetParallax();
      } else {
        var p = clamp(sy / heroH, 0, 1);
        for (var i = 0; i < parallaxNodes.length; i++) {
          var node = parallaxNodes[i];
          var speed = clamp(parseFloat(node.getAttribute('data-fx-parallax')) || 0, -0.25, 0.25);
          var offset = clamp(p * speed * 120, -24, 24);
          node.style.transform = Math.abs(offset) < 0.05 ? '' : 'translate3d(0,' + offset.toFixed(2) + 'px,0)';
        }
      }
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
     5D. Strictly Below-the-Fold Staggered Blur-to-Sharp Reveals ([data-fx-reveal])
         Never hides above-fold items; cleans up filter/will-change after reveal.
     ========================================================================= */
  function initReveals() {
    if (!motionOK() || !('IntersectionObserver' in window)) return;

    var explicit = document.querySelectorAll('[data-fx-reveal]');
    var targets = explicit.length
      ? Array.prototype.slice.call(explicit)
      : Array.prototype.slice.call(document.querySelectorAll('[data-fx="bento"] > [data-fx-card], .dl-box, .faq > div'));

    if (!targets.length) return;

    var foldCut = window.innerHeight * 0.94;
    var tier = effectsTier();
    var parentCounts = new Map();
    var pending = [];

    // Single read pass
    for (var i = 0; i < targets.length; i++) {
      var el = targets[i];
      if (el.hasAttribute('data-rise')) continue;
      var top = el.getBoundingClientRect().top;
      if (top < foldCut) continue;

      var parent = el.closest('[data-fx-stagger]') || el.parentElement;
      var stepAttr = parent && parent.hasAttribute('data-fx-stagger')
        ? (parseInt(parent.getAttribute('data-fx-stagger'), 10) || 50)
        : (el.matches('[data-fx-card], .faq > div') ? 55 : 0);
      var idx = parentCounts.get(parent) || 0;
      parentCounts.set(parent, idx + 1);
      var delay = stepAttr ? Math.min(idx * stepAttr, 300) : 0;
      pending.push({ el: el, delay: delay });
    }

    if (!pending.length) return;

    // Single write pass
    var activeSet = new Set();
    for (var j = 0; j < pending.length; j++) {
      var item = pending[j];
      if (tier === 'lite' && !item.el.getAttribute('data-fx-reveal')) {
        item.el.setAttribute('data-fx-reveal', 'rise');
      }
      if (item.delay) item.el.style.setProperty('--fx-delay', item.delay + 'ms');
      item.el.classList.add('fx-reveal');
      activeSet.add(item.el);
    }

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
        if (en.boundingClientRect.top < 0) {
          en.target.style.removeProperty('--fx-delay');
          revealEl(en.target, true);
        } else {
          revealEl(en.target, false);
        }
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });

    activeSet.forEach(function (el) { revIO.observe(el); });

    function revealAllNow() {
      if (motionOK()) return;
      revIO.disconnect();
      Array.prototype.slice.call(activeSet).forEach(finishReveal);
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
     6A. Spring Physics Magnetic CTAs ([data-fx-magnet], .btn--primary, .nav__cta)
         Fixed-substep (1/120s) damped spring (k=280, c=20), fine pointers only.
     ========================================================================= */
  function initMagnetic() {
    var nodes = document.querySelectorAll('[data-fx-magnet], .btn--primary, .nav__cta');
    if (!nodes.length) return;

    var MAG_K = 280;
    var MAG_C = 20;
    var activeMags = new Set();
    var allMags = [];
    var raf = 0;
    var lastT = 0;

    function clearMag(m) {
      m.sx.x = m.sx.v = m.tx = 0;
      m.sy.x = m.sy.v = m.ty = 0;
      m.inside = false;
      m.rect = null;
      m.el.style.removeProperty('--mag-x');
      m.el.style.removeProperty('--mag-y');
      m.el.style.removeProperty('--mag-ix');
      m.el.style.removeProperty('--mag-iy');
      m.el.classList.remove('fx-mag');
    }

    function stepMags(now) {
      raf = 0;
      if (!pointerFxOK()) {
        activeMags.forEach(clearMag);
        activeMags.clear();
        return;
      }
      var dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 0.016;
      lastT = now;

      activeMags.forEach(function (m) {
        stepSpring1D(m.sx, m.tx, MAG_K, MAG_C, dt);
        stepSpring1D(m.sy, m.ty, MAG_K, MAG_C, dt);

        var posErr = Math.hypot(m.sx.x - m.tx, m.sy.x - m.ty);
        var velMag = Math.hypot(m.sx.v, m.sy.v);

        if (!m.inside && posErr < 0.03 && velMag < 0.03) {
          clearMag(m);
          activeMags.delete(m);
          return;
        }

        m.el.classList.add('fx-mag');
        m.el.style.setProperty('--mag-x', m.sx.x.toFixed(2) + 'px');
        m.el.style.setProperty('--mag-y', m.sy.x.toFixed(2) + 'px');
        if (m.hasInner) {
          m.el.style.setProperty('--mag-ix', (m.sx.x * 0.42).toFixed(2) + 'px');
          m.el.style.setProperty('--mag-iy', (m.sy.x * 0.42).toFixed(2) + 'px');
        }

        if (m.inside && posErr < 0.03 && velMag < 0.03) {
          activeMags.delete(m);
        }
      });

      if (activeMags.size > 0) {
        raf = requestAnimationFrame(stepMags);
      } else {
        lastT = 0;
      }
    }

    function kick() {
      if (!raf && activeMags.size > 0) {
        lastT = 0;
        raf = requestAnimationFrame(stepMags);
      }
    }

    for (var i = 0; i < nodes.length; i++) {
      (function (el) {
        var customMax = parseFloat(el.getAttribute('data-fx-magnet'));
        var maxPull = (customMax > 0) ? Math.min(customMax, 6) : 4.5;
        var m = {
          el: el,
          maxPull: maxPull,
          hasInner: !!el.querySelector('[data-fx-magnet-inner]'),
          sx: { x: 0, v: 0 },
          sy: { x: 0, v: 0 },
          tx: 0,
          ty: 0,
          rect: null,
          inside: false
        };
        allMags.push(m);

        function updateTarget(clientX, clientY) {
          if (!m.rect) {
            var r = el.getBoundingClientRect();
            m.rect = { left: r.left - m.sx.x, top: r.top - m.sy.x, width: r.width, height: r.height };
          }
          if (!m.rect.width || !m.rect.height) return;
          var nx = clamp(((clientX - m.rect.left) / m.rect.width) * 2 - 1, -1, 1);
          var ny = clamp(((clientY - m.rect.top) / m.rect.height) * 2 - 1, -1, 1);
          m.tx = nx * m.maxPull;
          m.ty = ny * m.maxPull;
          activeMags.add(m);
          kick();
        }

        el.addEventListener('pointerenter', function (e) {
          if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
          var r = el.getBoundingClientRect();
          m.rect = { left: r.left - m.sx.x, top: r.top - m.sy.x, width: r.width, height: r.height };
          m.inside = true;
          updateTarget(e.clientX, e.clientY);
        }, { passive: true });

        el.addEventListener('pointermove', function (e) {
          if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
          m.inside = true;
          updateTarget(e.clientX, e.clientY);
        }, { passive: true });

        function onLeave() {
          if (!m.inside) return;
          m.inside = false;
          m.rect = null;
          m.tx = 0;
          m.ty = 0;
          activeMags.add(m);
          kick();
        }

        el.addEventListener('pointerleave', onLeave, { passive: true });
        el.addEventListener('pointercancel', onLeave, { passive: true });
      })(nodes[i]);
    }

    window.addEventListener('scroll', function () {
      for (var j = 0; j < allMags.length; j++) allMags[j].rect = null;
    }, { passive: true });
  }

  initMagnetic();

  /* =========================================================================
     6B. Monospace Hover Decrypt ([data-fx-decrypt])
         Crisp 260ms sequential reveal, 600ms cooldown, CLS = 0, screen-reader safe.
     ========================================================================= */
  function initDecrypt() {
    var nodes = document.querySelectorAll('[data-fx-decrypt]');
    if (!nodes.length) return;

    var GLYPHS = '01abcdef/._-~:';
    var KEEP_RE = /[\s/.\-~:$]/;

    for (var i = 0; i < nodes.length; i++) {
      (function (el) {
        // Target inner <code> if element wraps icons + code so icons are never destroyed
        var target = (el.children.length > 0 && el.querySelector('code')) || el;
        if (target.children.length > 0) return;

        var duration = parseInt(el.getAttribute('data-fx-decrypt-speed'), 10) || 260;
        var timer = 0;
        var lastRun = 0;
        var activeOriginal = null;

        function restore() {
          if (timer) {
            clearInterval(timer);
            timer = 0;
          }
          if (activeOriginal !== null) {
            target.textContent = activeOriginal;
            activeOriginal = null;
          }
          target.style.minWidth = '';
        }

        function trigger() {
          if (!motionOK()) return;
          var now = performance.now();
          if (timer || (now - lastRun) < 600) return;

          var original = target.textContent || '';
          if (original.length < 2) return;

          lastRun = now;
          activeOriginal = original;
          if (!el.getAttribute('aria-label')) {
            el.setAttribute('aria-label', original);
          }

          // Lock exact current width during the 260ms scramble for guaranteed CLS = 0
          var w = target.getBoundingClientRect().width;
          if (w > 0) target.style.minWidth = w.toFixed(1) + 'px';

          var start = now;
          var len = original.length;

          timer = setInterval(function () {
            var p = clamp((performance.now() - start) / duration, 0, 1);
            if (p >= 1) {
              restore();
              return;
            }
            var locked = Math.floor(p * len);
            var out = '';
            for (var c = 0; c < len; c++) {
              var ch = original.charAt(c);
              if (c < locked || KEEP_RE.test(ch)) {
                out += ch;
              } else {
                out += GLYPHS.charAt(Math.floor(Math.random() * GLYPHS.length));
              }
            }
            target.textContent = out;
          }, 36);
        }

        // Bind hover/focus on enclosing button/link if present so hovering anywhere on a harness/cmd pill decrypts smoothly
        var triggerEl = (el.closest && el.closest('button, a')) || el;
        triggerEl.addEventListener('pointerenter', function (e) {
          if (e.pointerType !== 'mouse' || !pointerFxOK()) return;
          trigger();
        }, { passive: true });
        triggerEl.addEventListener('focusin', trigger);
        triggerEl.addEventListener('pointerleave', restore, { passive: true });
        triggerEl.addEventListener('focusout', restore);
      })(nodes[i]);
    }
  }

  initDecrypt();
})();
