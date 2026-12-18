/**
 * Minimal, zero-dependency TOML parser & serializer tailored for `stack.toml`.
 * Supports `[stack]` metadata, `[[imports]]` tables, strings (basic & literal),
 * booleans, numbers, arrays (single-line & multi-line), inline tables, and comments.
 */

const BARE_KEY_RE = /^[A-Za-z0-9_-]+$/;
const INT_RE = /^[+-]?\d+$/;
const FLOAT_RE = /^[+-]?\d+\.\d+$/;
const HEX4_RE = /^[0-9a-fA-F]{4}$/;
const HEX8_RE = /^[0-9a-fA-F]{8}$/;
const NEEDS_ESCAPE_RE = /[\\"\b\t\n\f\r]/;
const BRACKET_RE = /[[\]{}]/;

function stripComment(line) {
  if (line.indexOf('#') === -1) return line;
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charCodeAt(i);
    if (inDouble) {
      if (escaped) {
        escaped = false;
      } else if (ch === 92) { // \
        escaped = true;
      } else if (ch === 34) { // "
        inDouble = false;
      }
    } else if (inSingle) {
      if (ch === 39) inSingle = false; // '
    } else {
      if (ch === 34) inDouble = true;
      else if (ch === 39) inSingle = true;
      else if (ch === 35) return line.slice(0, i); // #
    }
  }
  return line;
}

function unescapeBasicString(str) {
  if (str.indexOf('\\') === -1) return str;
  let out = '';
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 92 && i + 1 < str.length) {
      if (i > start) out += str.slice(start, i);
      const next = str[++i];
      switch (next) {
        case 'b': out += '\b'; break;
        case 't': out += '\t'; break;
        case 'n': out += '\n'; break;
        case 'f': out += '\f'; break;
        case 'r': out += '\r'; break;
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case 'u': {
          const hex = str.slice(i + 1, i + 5);
          if (HEX4_RE.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
          } else {
            out += '\\u';
          }
          break;
        }
        case 'U': {
          const hex = str.slice(i + 1, i + 9);
          if (HEX8_RE.test(hex)) {
            out += String.fromCodePoint(parseInt(hex, 16));
            i += 8;
          } else {
            out += '\\U';
          }
          break;
        }
        default:
          out += next;
      }
      start = i + 1;
    }
  }
  if (start < str.length) out += str.slice(start);
  return out;
}

function escapeBasicString(str) {
  if (!NEEDS_ESCAPE_RE.test(str)) return `"${str}"`;
  let out = '"';
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    let rep = null;
    switch (str.charCodeAt(i)) {
      case 92: rep = '\\\\'; break;
      case 34: rep = '\\"'; break;
      case 8: rep = '\\b'; break;
      case 9: rep = '\\t'; break;
      case 10: rep = '\\n'; break;
      case 12: rep = '\\f'; break;
      case 13: rep = '\\r'; break;
    }
    if (rep !== null) {
      if (i > start) out += str.slice(start, i);
      out += rep;
      start = i + 1;
    }
  }
  if (start < str.length) out += str.slice(start);
  return out + '"';
}

function splitTopLevel(str, delimiter = ',') {
  const delimCode = delimiter.charCodeAt(0);
  const parts = [];
  let start = 0;
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  let bracketDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === 92) escaped = true;
      else if (ch === 34) inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === 39) inSingle = false;
      continue;
    }
    if (ch === 34) {
      inDouble = true;
    } else if (ch === 39) {
      inSingle = true;
    } else if (ch === 91) {
      bracketDepth++;
    } else if (ch === 93) {
      bracketDepth--;
    } else if (ch === 123) {
      braceDepth++;
    } else if (ch === 125) {
      braceDepth--;
    } else if (ch === delimCode && bracketDepth === 0 && braceDepth === 0) {
      parts.push(str.slice(start, i));
      start = i + 1;
    }
  }
  const tail = str.slice(start);
  if (tail.trim().length > 0 || parts.length > 0) {
    parts.push(tail);
  }
  return parts;
}

function parseKey(raw) {
  const trimmed = raw.trim();
  const len = trimmed.length;
  if (len >= 2) {
    const first = trimmed.charCodeAt(0);
    const last = trimmed.charCodeAt(len - 1);
    if (first === 34 && last === 34) return unescapeBasicString(trimmed.slice(1, -1));
    if (first === 39 && last === 39) return trimmed.slice(1, -1);
  }
  return trimmed;
}

function formatKey(key) {
  return BARE_KEY_RE.test(key) ? key : escapeBasicString(key);
}

function parseValue(raw) {
  const v = raw.trim();
  const len = v.length;
  if (!len) return '';

  const first = v.charCodeAt(0);
  const last = v.charCodeAt(len - 1);

  if (first === 34 && last === 34 && len >= 2) {
    return unescapeBasicString(v.slice(1, -1));
  }
  if (first === 39 && last === 39 && len >= 2) {
    return v.slice(1, -1);
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (first === 91 && last === 93) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    const items = splitTopLevel(inner, ',');
    const result = [];
    for (let i = 0; i < items.length; i++) {
      const t = items[i].trim();
      if (t) result.push(parseValue(t));
    }
    return result;
  }
  if (first === 123 && last === 125) {
    const inner = v.slice(1, -1).trim();
    const obj = {};
    if (!inner) return obj;
    const pairs = splitTopLevel(inner, ',');
    for (let i = 0; i < pairs.length; i++) {
      const t = pairs[i].trim();
      if (!t) continue;
      const eq = findTopLevelEquals(t);
      if (eq === -1) {
        throw new Error(`Malformed TOML inline table entry (missing "="): ${t}`);
      }
      obj[parseKey(t.slice(0, eq))] = parseValue(t.slice(eq + 1));
    }
    return obj;
  }
  if (INT_RE.test(v)) return Number.parseInt(v, 10);
  if (FLOAT_RE.test(v)) return Number.parseFloat(v);

  return v;
}

function findTopLevelEquals(str) {
  const first = str.charCodeAt(0);
  if (first !== 34 && first !== 39) return str.indexOf('=');
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === 92) escaped = true;
      else if (ch === 34) inDouble = false;
    } else if (inSingle) {
      if (ch === 39) inSingle = false;
    } else {
      if (ch === 34) inDouble = true;
      else if (ch === 39) inSingle = true;
      else if (ch === 61) return i;
    }
  }
  return -1;
}

function countBracketDelta(str) {
  if (!BRACKET_RE.test(str)) return 0;
  let delta = 0;
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === 92) escaped = true;
      else if (ch === 34) inDouble = false;
    } else if (inSingle) {
      if (ch === 39) inSingle = false;
    } else {
      if (ch === 34) inDouble = true;
      else if (ch === 39) inSingle = true;
      else if (ch === 91 || ch === 123) delta++;
      else if (ch === 93 || ch === 125) delta--;
    }
  }
  return delta;
}

/**
 * Parse a TOML document into a plain JS object.
 * Guarantees `imports` is an array when `[[imports]]` is used.
 */
export function parseToml(text) {
  const root = {};
  let current = root;

  const src = String(text || '');
  const rawLines = src.includes('\r') ? src.replace(/\r\n/g, '\n').split('\n') : src.split('\n');
  for (let i = 0; i < rawLines.length; i++) {
    const clean = stripComment(rawLines[i]).trim();
    if (!clean) continue;

    // Array of tables: [[section]]
    if (clean.charCodeAt(0) === 91) {
      if (clean.startsWith('[[') && clean.endsWith(']]')) {
        const name = clean.slice(2, -2).trim();
        let target = root;
        let lastKey;
        if (name.indexOf('.') === -1) {
          lastKey = parseKey(name);
        } else {
          const parts = name.split('.');
          for (let p = 0; p < parts.length - 1; p++) {
            const key = parseKey(parts[p]);
            if (!target[key] || typeof target[key] !== 'object') target[key] = {};
            target = Array.isArray(target[key]) ? target[key][target[key].length - 1] : target[key];
          }
          lastKey = parseKey(parts[parts.length - 1]);
        }
        if (!Array.isArray(target[lastKey])) target[lastKey] = [];
        const entry = {};
        target[lastKey].push(entry);
        current = entry;
        continue;
      }

      // Standard table: [section]
      if (clean.endsWith(']')) {
        const name = clean.slice(1, -1).trim();
        let target = root;
        if (name.indexOf('.') === -1) {
          const key = parseKey(name);
          if (!target[key] || typeof target[key] !== 'object') target[key] = {};
          target = Array.isArray(target[key]) ? target[key][target[key].length - 1] : target[key];
        } else {
          const parts = name.split('.');
          for (let p = 0; p < parts.length; p++) {
            const key = parseKey(parts[p]);
            if (!target[key] || typeof target[key] !== 'object') target[key] = {};
            target = Array.isArray(target[key]) ? target[key][target[key].length - 1] : target[key];
          }
        }
        current = target;
        continue;
      }
    }

    const eqIdx = findTopLevelEquals(clean);
    if (eqIdx === -1) continue;

    const key = parseKey(clean.slice(0, eqIdx));
    let valStr = clean.slice(eqIdx + 1).trim();

    // Handle multi-line arrays / inline tables
    let depth = countBracketDelta(valStr);
    while (depth > 0 && i + 1 < rawLines.length) {
      i++;
      const nextClean = stripComment(rawLines[i]).trim();
      if (!nextClean) continue;
      valStr += ' ' + nextClean;
      depth += countBracketDelta(nextClean);
    }

    current[key] = parseValue(valStr);
  }

  return root;
}

function serializeValue(val) {
  const t = typeof val;
  if (t === 'string') return escapeBasicString(val);
  if (t === 'boolean') return val ? 'true' : 'false';
  if (t === 'number') return String(val);
  if (Array.isArray(val)) {
    const len = val.length;
    if (len === 0) return '[]';
    const items = new Array(len);
    let totalLen = 2 + (len - 1) * 2;
    let hasNewline = false;
    for (let i = 0; i < len; i++) {
      const s = serializeValue(val[i]);
      items[i] = s;
      totalLen += s.length;
      if (!hasNewline && s.indexOf('\n') !== -1) hasNewline = true;
    }
    if (totalLen <= 80 && !hasNewline) {
      return `[${items.join(', ')}]`;
    }
    return `[\n  ${items.join(',\n  ')},\n]`;
  }
  if (val && t === 'object') {
    const parts = [];
    for (const k in val) {
      if (!Object.prototype.hasOwnProperty.call(val, k)) continue;
      const v = val[k];
      if (v === undefined || v === null) continue;
      parts.push(`${formatKey(k)} = ${serializeValue(v)}`);
    }
    return parts.length === 0 ? '{}' : `{ ${parts.join(', ')} }`;
  }
  return escapeBasicString(String(val ?? ''));
}

const IMPORT_KEY_ORDER = ['id', 'path', 'commit', 'source', 'files'];
const IMPORT_KEY_SET = new Set(IMPORT_KEY_ORDER);

/**
 * Serialize a `stack.toml` object (`{ stack?: {...}, imports?: [...] }`) into clean TOML.
 */
export function serializeToml(doc) {
  const lines = [];
  const data = doc || {};

  // Top-level scalar keys (if any)
  for (const k in data) {
    if (!Object.prototype.hasOwnProperty.call(data, k)) continue;
    if (k === 'stack' || k === 'imports') continue;
    const v = data[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'object' || Array.isArray(v)) {
      lines.push(`${formatKey(k)} = ${serializeValue(v)}`);
    }
  }

  // [stack] metadata section
  if (data.stack && typeof data.stack === 'object') {
    const start = lines.length;
    for (const k in data.stack) {
      if (!Object.prototype.hasOwnProperty.call(data.stack, k)) continue;
      const v = data.stack[k];
      if (v === undefined || v === null) continue;
      if (lines.length === start) {
        if (start > 0) lines.push('');
        lines.push('[stack]');
      }
      lines.push(`${formatKey(k)} = ${serializeValue(v)}`);
    }
  }

  // Any other object sections besides stack & imports
  for (const k in data) {
    if (!Object.prototype.hasOwnProperty.call(data, k)) continue;
    if (k === 'stack' || k === 'imports') continue;
    const v = data[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const start = lines.length;
      for (const sk in v) {
        if (!Object.prototype.hasOwnProperty.call(v, sk)) continue;
        const sv = v[sk];
        if (sv === undefined || sv === null) continue;
        if (lines.length === start) {
          if (start > 0) lines.push('');
          lines.push(`[${formatKey(k)}]`);
        }
        lines.push(`${formatKey(sk)} = ${serializeValue(sv)}`);
      }
    }
  }

  // [[imports]] array of tables
  const imports = Array.isArray(data.imports) ? data.imports : [];
  for (let i = 0; i < imports.length; i++) {
    const imp = imports[i];
    if (!imp || typeof imp !== 'object') continue;
    if (lines.length > 0) lines.push('');
    lines.push('[[imports]]');
    for (let j = 0; j < IMPORT_KEY_ORDER.length; j++) {
      const key = IMPORT_KEY_ORDER[j];
      const val = imp[key];
      if (val !== undefined && val !== null) {
        lines.push(`${key} = ${serializeValue(val)}`);
      }
    }
    for (const key in imp) {
      if (!Object.prototype.hasOwnProperty.call(imp, key)) continue;
      if (IMPORT_KEY_SET.has(key)) continue;
      const val = imp[key];
      if (val === undefined || val === null) continue;
      lines.push(`${formatKey(key)} = ${serializeValue(val)}`);
    }
  }

  return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

/**
 * Parse `stack.toml` text into a normalized `{ stack, imports }` structure.
 */
export function parseStackToml(text) {
  const parsed = parseToml(text);
  const stack = parsed.stack && typeof parsed.stack === 'object' && !Array.isArray(parsed.stack)
    ? parsed.stack
    : {};
  const imports = Array.isArray(parsed.imports)
    ? parsed.imports.map((imp) => ({
        ...imp,
        id: String(imp.id || ''),
        path: String(imp.path || ''),
        commit: imp.commit ? String(imp.commit) : '',
        source: imp.source ? String(imp.source) : 'stack',
        files: Array.isArray(imp.files) ? imp.files.map(String) : [],
      }))
    : [];
  return { ...parsed, stack, imports };
}
