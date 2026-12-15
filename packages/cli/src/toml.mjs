/**
 * Minimal, zero-dependency TOML parser & serializer tailored for `stack.toml`.
 * Supports `[stack]` metadata, `[[imports]]` tables, strings (basic & literal),
 * booleans, numbers, arrays (single-line & multi-line), inline tables, and comments.
 */

function stripComment(line) {
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inDouble) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
    } else if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      }
    } else {
      if (ch === '"') inDouble = true;
      else if (ch === "'") inSingle = true;
      else if (ch === '#') return line.slice(0, i);
    }
  }
  return line;
}

function unescapeBasicString(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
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
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
          } else {
            out += '\\u';
          }
          break;
        }
        case 'U': {
          const hex = str.slice(i + 1, i + 9);
          if (/^[0-9a-fA-F]{8}$/.test(hex)) {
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
    } else {
      out += ch;
    }
  }
  return out;
}

function escapeBasicString(str) {
  let out = '"';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    switch (ch) {
      case '\\': out += '\\\\'; break;
      case '"': out += '\\"'; break;
      case '\b': out += '\\b'; break;
      case '\t': out += '\\t'; break;
      case '\n': out += '\\n'; break;
      case '\f': out += '\\f'; break;
      case '\r': out += '\\r'; break;
      default: out += ch;
    }
  }
  return out + '"';
}

function splitTopLevel(str, delimiter = ',') {
  const parts = [];
  let cur = '';
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  let bracketDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inDouble) {
      cur += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      cur += ch;
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      cur += ch;
    } else if (ch === "'") {
      inSingle = true;
      cur += ch;
    } else if (ch === '[') {
      bracketDepth++;
      cur += ch;
    } else if (ch === ']') {
      bracketDepth--;
      cur += ch;
    } else if (ch === '{') {
      braceDepth++;
      cur += ch;
    } else if (ch === '}') {
      braceDepth--;
      cur += ch;
    } else if (ch === delimiter && bracketDepth === 0 && braceDepth === 0) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0 || parts.length > 0) {
    parts.push(cur);
  }
  return parts;
}

function parseKey(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return unescapeBasicString(trimmed.slice(1, -1));
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function formatKey(key) {
  if (/^[A-Za-z0-9_-]+$/.test(key)) return key;
  return escapeBasicString(key);
}

function parseValue(raw) {
  const v = raw.trim();
  if (!v) return '';

  if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
    return unescapeBasicString(v.slice(1, -1));
  }
  if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) {
    return v.slice(1, -1);
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^[+-]?\d+$/.test(v)) return Number.parseInt(v, 10);
  if (/^[+-]?\d+\.\d+$/.test(v)) return Number.parseFloat(v);

  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    const items = splitTopLevel(inner, ',');
    const result = [];
    for (const item of items) {
      const t = item.trim();
      if (!t) continue;
      result.push(parseValue(t));
    }
    return result;
  }

  if (v.startsWith('{') && v.endsWith('}')) {
    const inner = v.slice(1, -1).trim();
    const obj = {};
    if (!inner) return obj;
    const pairs = splitTopLevel(inner, ',');
    for (const pair of pairs) {
      const t = pair.trim();
      if (!t) continue;
      const eq = findTopLevelEquals(t);
      if (eq === -1) {
        throw new Error(`Malformed TOML inline table entry (missing "="): ${t}`);
      }
      const k = parseKey(t.slice(0, eq));
      const val = parseValue(t.slice(eq + 1));
      obj[k] = val;
    }
    return obj;
  }

  return v;
}

function findTopLevelEquals(str) {
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
    } else if (inSingle) {
      if (ch === "'") inSingle = false;
    } else {
      if (ch === '"') inDouble = true;
      else if (ch === "'") inSingle = true;
      else if (ch === '=') return i;
    }
  }
  return -1;
}

function countBracketDelta(str) {
  let delta = 0;
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
    } else if (inSingle) {
      if (ch === "'") inSingle = false;
    } else {
      if (ch === '"') inDouble = true;
      else if (ch === "'") inSingle = true;
      else if (ch === '[' || ch === '{') delta++;
      else if (ch === ']' || ch === '}') delta--;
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

  const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < rawLines.length; i++) {
    const clean = stripComment(rawLines[i]).trim();
    if (!clean) continue;

    // Array of tables: [[section]]
    if (clean.startsWith('[[') && clean.endsWith(']]')) {
      const name = clean.slice(2, -2).trim();
      const parts = name.split('.').map(parseKey);
      let target = root;
      for (let p = 0; p < parts.length - 1; p++) {
        const key = parts[p];
        if (!target[key] || typeof target[key] !== 'object') {
          target[key] = {};
        }
        target = Array.isArray(target[key]) ? target[key][target[key].length - 1] : target[key];
      }
      const lastKey = parts[parts.length - 1];
      if (!Array.isArray(target[lastKey])) {
        target[lastKey] = [];
      }
      const entry = {};
      target[lastKey].push(entry);
      current = entry;
      continue;
    }

    // Standard table: [section]
    if (clean.startsWith('[') && clean.endsWith(']')) {
      const name = clean.slice(1, -1).trim();
      const parts = name.split('.').map(parseKey);
      let target = root;
      for (const key of parts) {
        if (!target[key] || typeof target[key] !== 'object') {
          target[key] = {};
        }
        target = Array.isArray(target[key]) ? target[key][target[key].length - 1] : target[key];
      }
      current = target;
      continue;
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
  if (typeof val === 'string') return escapeBasicString(val);
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return String(val);
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    const items = val.map((item) => serializeValue(item));
    const singleLine = `[${items.join(', ')}]`;
    if (singleLine.length <= 80 && !items.some((s) => s.includes('\n'))) {
      return singleLine;
    }
    return `[\n${items.map((s) => `  ${s},`).join('\n')}\n]`;
  }
  if (val && typeof val === 'object') {
    const entries = Object.entries(val).filter(([, v]) => v !== undefined && v !== null);
    if (entries.length === 0) return '{}';
    return `{ ${entries.map(([k, v]) => `${formatKey(k)} = ${serializeValue(v)}`).join(', ')} }`;
  }
  return escapeBasicString(String(val ?? ''));
}

const IMPORT_KEY_ORDER = ['id', 'path', 'commit', 'source', 'files'];

/**
 * Serialize a `stack.toml` object (`{ stack?: {...}, imports?: [...] }`) into clean TOML.
 */
export function serializeToml(doc) {
  const lines = [];
  const data = doc || {};

  // Top-level scalar keys (if any)
  for (const [k, v] of Object.entries(data)) {
    if (k === 'stack' || k === 'imports') continue;
    if (v === undefined || v === null) continue;
    if (typeof v !== 'object' || Array.isArray(v)) {
      lines.push(`${formatKey(k)} = ${serializeValue(v)}`);
    }
  }

  // [stack] metadata section
  if (data.stack && typeof data.stack === 'object') {
    const stackEntries = Object.entries(data.stack).filter(([, v]) => v !== undefined && v !== null);
    if (stackEntries.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push('[stack]');
      for (const [k, v] of stackEntries) {
        lines.push(`${formatKey(k)} = ${serializeValue(v)}`);
      }
    }
  }

  // Any other object sections besides stack & imports
  for (const [k, v] of Object.entries(data)) {
    if (k === 'stack' || k === 'imports') continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const entries = Object.entries(v).filter(([, val]) => val !== undefined && val !== null);
      if (entries.length === 0) continue;
      if (lines.length > 0) lines.push('');
      lines.push(`[${formatKey(k)}]`);
      for (const [sk, sv] of entries) {
        lines.push(`${formatKey(sk)} = ${serializeValue(sv)}`);
      }
    }
  }

  // [[imports]] array of tables
  const imports = Array.isArray(data.imports) ? data.imports : [];
  for (const imp of imports) {
    if (!imp || typeof imp !== 'object') continue;
    if (lines.length > 0) lines.push('');
    lines.push('[[imports]]');
    const seen = new Set();
    for (const key of IMPORT_KEY_ORDER) {
      if (imp[key] !== undefined && imp[key] !== null) {
        lines.push(`${formatKey(key)} = ${serializeValue(imp[key])}`);
        seen.add(key);
      }
    }
    for (const [key, val] of Object.entries(imp)) {
      if (seen.has(key) || val === undefined || val === null) continue;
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
