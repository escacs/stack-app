const ANSI_RE = /\x1b\[[0-9;]*m/g;

// OSC (`ESC ] ... BEL` or `ESC ] ... ESC \`), plus DCS/SOS/PM/APC strings which
// share the same string-terminator framing. Unterminated sequences run to end.
const ESC_STRING_RE = /\x1b[\]PX^_][\s\S]*?(?:\x07|\x1b\\|$)/g;
// CSI: `ESC [` params, intermediates, final byte.
const CSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]?/g;
// Other two-byte escapes (`ESC c`, `ESC 7`, `ESC (B`, ...), then any bare ESC.
const ESC_OTHER_RE = /\x1b(?:[ -/]*[0-~])?/g;
// Remaining C0 controls except TAB and LF, DEL, and C1 controls (incl. 8-bit CSI/OSC).
const CONTROL_RE = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/**
 * Remove terminal escape sequences (ANSI/CSI/OSC/DCS) and C0/C1 control
 * characters from untrusted text before it is printed to a terminal. Keeps
 * TAB and LF. Use this on catalog/marketplace titles, summaries, descriptions,
 * tags, and remote names so a hostile entry cannot retitle the terminal, write
 * to the clipboard (OSC 52), or forge hyperlinks (OSC 8).
 */
export function sanitizeText(str) {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(ESC_STRING_RE, '')
    .replace(CSI_RE, '')
    .replace(ESC_OTHER_RE, '')
    .replace(CONTROL_RE, '');
}

/**
 * Deep-copy a JSON-like value with every string passed through `sanitizeText`.
 * Used on command results before human rendering (never for `--json`).
 */
export function sanitizeDeep(value, depth = 0) {
  if (typeof value === 'string') return sanitizeText(value);
  if (value === null || typeof value !== 'object' || depth > 32) return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeDeep(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = sanitizeDeep(v, depth + 1);
  }
  return out;
}

export function stripAnsi(str) {
  return String(str ?? '').replace(ANSI_RE, '');
}

export function visibleWidth(str) {
  return stripAnsi(str).length;
}

/**
 * Determine whether ANSI color output should be enabled.
 * Enabled ONLY when:
 * - not in `--json` mode and not `--color=never`
 * - AND (`--color=always` OR `FORCE_COLOR` is set OR (`isTTY` && `NO_COLOR` unset && `TERM !== 'dumb'`))
 */
export function resolveColorEnabled(opts = {}) {
  if (opts.json) return false;
  const env = opts.env || process.env;
  const mode = opts.color;

  if (mode === false || mode === 'never') return false;
  if (mode === true || mode === 'always') return true;

  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== '' && env.FORCE_COLOR !== '0' && env.FORCE_COLOR !== 'false') {
    return true;
  }
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') {
    return false;
  }
  if (env.TERM === 'dumb') {
    return false;
  }

  const isTTY = opts.isTTY !== undefined ? Boolean(opts.isTTY) : Boolean(process.stdout?.isTTY);
  return isTTY;
}

function resolveUtf8(opts = {}) {
  if (opts.utf8 !== undefined) return Boolean(opts.utf8);
  const env = opts.env || process.env;
  if (env.TERM === 'dumb') return false;
  const lang = String(env.LC_ALL || env.LC_CTYPE || env.LANG || '').trim();
  if (lang === 'C' || lang === 'POSIX') return false;
  return true;
}

function clampColumns(columns) {
  const raw = Number(columns);
  if (!Number.isFinite(raw) || raw <= 0) return 100;
  return Math.max(60, Math.min(120, Math.floor(raw)));
}

function truncateAnsi(str, maxLen, ellipsis) {
  const s = String(str ?? '');
  if (maxLen <= 0) return '';
  if (visibleWidth(s) <= maxLen) return s;

  const ellWidth = ellipsis.length;
  if (maxLen <= ellWidth) return ellipsis.slice(0, maxLen);

  const target = maxLen - ellWidth;
  let visible = 0;
  let out = '';
  let i = 0;
  let sawAnsi = false;

  while (i < s.length && visible < target) {
    if (s[i] === '\x1b' && s[i + 1] === '[') {
      const end = s.indexOf('m', i);
      if (end !== -1) {
        out += s.slice(i, end + 1);
        sawAnsi = true;
        i = end + 1;
        continue;
      }
    }
    out += s[i];
    visible++;
    i++;
  }

  if (sawAnsi) {
    return `${out}\x1b[0m${ellipsis}`;
  }
  return `${out}${ellipsis}`;
}

function padEndVisible(str, width) {
  const s = String(str ?? '');
  const pad = width - visibleWidth(s);
  return pad > 0 ? s + ' '.repeat(pad) : s;
}

const GLYPHS_UTF8 = {
  ok: '✓',
  err: '✕',
  warn: '▲',
  dot: '●',
  arrow: '→',
  dash: '─',
  bullet: '·',
};

const GLYPHS_ASCII = {
  ok: '+',
  err: 'x',
  warn: '!',
  dot: '*',
  arrow: '->',
  dash: '-',
  bullet: '*',
};

export function createUi(opts = {}) {
  const color = resolveColorEnabled(opts);
  const columns = clampColumns(opts.columns ?? process.stdout?.columns ?? 100);
  const utf8 = resolveUtf8(opts);
  const ellipsis = utf8 ? '…' : '...';

  const wrap = (open, close) => (text) => {
    const s = String(text ?? '');
    if (!color || !s) return s;
    return `\x1b[${open}m${s}\x1b[${close}m`;
  };

  const c = {
    bold: wrap('1', '22'),
    dim: wrap('2', '22'),
    accent: wrap('95', '39'),
    green: wrap('32', '39'),
    amber: wrap('33', '39'),
    red: wrap('31', '39'),
    cyan: wrap('36', '39'),
    muted: wrap('90', '39'),
  };

  function glyph(name) {
    const map = utf8 ? GLYPHS_UTF8 : GLYPHS_ASCII;
    return map[name] ?? name;
  }

  function section(title, meta) {
    const head = c.bold(title);
    if (meta !== undefined && meta !== null && String(meta) !== '') {
      return `${head}  ${c.muted(String(meta))}`;
    }
    return head;
  }

  function badge(label, tone = 'muted') {
    const text = `[${label}]`;
    switch (tone) {
      case 'accent':
        return c.accent(text);
      case 'green':
      case 'ok':
      case 'success':
        return c.green(text);
      case 'amber':
      case 'warn':
      case 'warning':
        return c.amber(text);
      case 'red':
      case 'err':
      case 'error':
        return c.red(text);
      case 'cyan':
      case 'info':
        return c.cyan(text);
      case 'bold':
        return c.bold(text);
      case 'dim':
        return c.dim(text);
      case 'muted':
      default:
        return c.muted(text);
    }
  }

  function hint(text) {
    return c.muted(`${glyph('arrow')} ${text}`);
  }

  function kv(pairs, kvOpts = {}) {
    const indent = kvOpts.indent ?? '  ';
    const filtered = (pairs || []).filter(
      (p) => Array.isArray(p) && p.length >= 2 && p[1] !== undefined && p[1] !== null && String(p[1]) !== '',
    );
    if (!filtered.length) return '';
    const maxKey = Math.max(...filtered.map(([k]) => visibleWidth(String(k))));
    return filtered
      .map(([k, v]) => `${indent}${c.muted(padEndVisible(String(k), maxKey))}  ${String(v)}`)
      .join('\n');
  }

  function table(rows, headers = null, tableOpts = {}) {
    const indent = tableOpts.indent ?? '  ';
    const gap = tableOpts.gap ?? 2;
    const maxWidth = clampColumns(tableOpts.columns ?? columns);
    const list = Array.isArray(rows) ? rows : [];
    const colCount = Math.max(
      Array.isArray(headers) ? headers.length : 0,
      ...list.map((r) => (Array.isArray(r) ? r.length : 0)),
      0,
    );
    if (colCount === 0) return '';

    const normalizedRows = list.map((r) => {
      const arr = Array.isArray(r) ? r.map((cell) => String(cell ?? '')) : [String(r ?? '')];
      while (arr.length < colCount) arr.push('');
      return arr;
    });

    const headerRow = Array.isArray(headers) && headers.length
      ? headers.map((h) => String(h ?? ''))
      : null;
    while (headerRow && headerRow.length < colCount) headerRow.push('');

    const widths = new Array(colCount).fill(0);
    if (headerRow) {
      for (let i = 0; i < colCount; i++) {
        widths[i] = Math.max(widths[i], visibleWidth(headerRow[i]));
      }
    }
    for (const row of normalizedRows) {
      for (let i = 0; i < colCount; i++) {
        widths[i] = Math.max(widths[i], visibleWidth(row[i]));
      }
    }

    // Clamp total width to [60, 120] terminal budget; shrink last column first, then other wide columns.
    const available = Math.max(20, maxWidth - visibleWidth(indent) - gap * (colCount - 1));
    let total = widths.reduce((sum, w) => sum + w, 0);
    if (total > available) {
      const last = colCount - 1;
      const otherWidth = total - widths[last];
      const minLast = Math.min(widths[last], 16);
      if (otherWidth + minLast <= available) {
        widths[last] = Math.max(minLast, available - otherWidth);
      } else {
        // Proportionally trim wider non-last columns too if needed
        const minCol = 8;
        let excess = total - available;
        // First shrink last column down to minLast
        const lastCut = Math.min(excess, Math.max(0, widths[last] - minLast));
        widths[last] -= lastCut;
        excess -= lastCut;
        // Then shrink widest remaining columns
        while (excess > 0) {
          let widestIdx = -1;
          let widestVal = minCol;
          for (let i = 0; i < colCount; i++) {
            if (widths[i] > widestVal) {
              widestVal = widths[i];
              widestIdx = i;
            }
          }
          if (widestIdx === -1) break;
          widths[widestIdx]--;
          excess--;
        }
      }
    }

    const spacer = ' '.repeat(gap);
    const lines = [];

    if (headerRow) {
      const hLine = headerRow
        .map((cell, i) => {
          const cut = truncateAnsi(cell, widths[i], ellipsis);
          const styled = c.muted(cut);
          return i === colCount - 1 ? styled : padEndVisible(styled, widths[i]);
        })
        .join(spacer);
      lines.push((indent + hLine).trimEnd());
      const sepLine = widths.map((w) => c.muted(glyph('dash').repeat(Math.min(w, 40)))).join(spacer);
      lines.push((indent + sepLine).trimEnd());
    }

    for (const row of normalizedRows) {
      const rLine = row
        .map((cell, i) => {
          const cut = truncateAnsi(cell, widths[i], ellipsis);
          return i === colCount - 1 ? cut : padEndVisible(cut, widths[i]);
        })
        .join(spacer);
      lines.push((indent + rLine).trimEnd());
    }

    return lines.join('\n');
  }

  return {
    color,
    columns,
    utf8,
    c,
    glyph,
    section,
    table,
    kv,
    badge,
    hint,
    stripAnsi,
    visibleWidth,
    truncate: (s, maxLen) => truncateAnsi(s, maxLen, ellipsis),
  };
}

const defaultUi = createUi();
export const c = defaultUi.c;
export const glyph = defaultUi.glyph;
export const section = defaultUi.section;
export const table = defaultUi.table;
export const kv = defaultUi.kv;
export const badge = defaultUi.badge;
export const hint = defaultUi.hint;
