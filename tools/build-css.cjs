'use strict';

/**
 * Obsidian Prism modular CSS bundler and lint checker (tools/build-css.cjs).
 * Concatenates src/styles/*.css lexicographically, enforces syntax, encoding,
 * and CSSOM-flattener invariants, and emits compact LF-only style.css.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_SRC_DIR = path.join(ROOT_DIR, 'src', 'styles');
const DEFAULT_OUT_FILE = path.join(ROOT_DIR, 'style.css');
const DEFERRED_STYLE_BUNDLES = Object.freeze({
  '07-settings-panel.css': 'lib/settings-panel.css',
  '11-md-reader.css': 'lib/md-reader.css',
  '12-home-studio-panel.css': 'lib/home-studio.css',
  '13-chat-exec-viz.css': 'lib/chat-exec-viz.css',
  '14-memory-panel.css': 'lib/memory-panel.css',
});

const BG_LONGHAND_RE = /^background-(?:color|image|position|size|repeat)$/;
const BORDER_LONGHAND_RE = /^border-(?:top|right|bottom|left|color|width|style)$/;
const NO_SPACE_AFTER = new Set(['{', '}', ';', ',', '>', '~', '(', ':']);
const NO_SPACE_BEFORE = new Set(['{', '}', ';', ',', '>', '~', ')']);

function assertCleanEncoding(text, label) {
  if (text.charCodeAt(0) === 0xfeff) {
    throw new Error(`${label}: UTF-8 BOM is forbidden`);
  }
  if (text.includes('\r')) {
    const idx = text.indexOf('\r');
    const line = text.slice(0, idx).split('\n').length;
    throw new Error(`${label}:${line}: CRLF / CR line ending is forbidden (LF-only required)`);
  }
}

function splitTopLevelDecls(declText) {
  const decls = [];
  let start = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = '';
  for (let i = 0; i < declText.length; i++) {
    const ch = declText[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === ';' && parenDepth === 0 && bracketDepth === 0) {
      const part = declText.slice(start, i).trim();
      if (part) decls.push(part);
      start = i + 1;
    }
  }
  const tail = declText.slice(start).trim();
  if (tail) decls.push(tail);
  return decls;
}

function splitDeclPropVal(decl) {
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = '';
  for (let i = 0; i < decl.length; i++) {
    const ch = decl[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === ':' && parenDepth === 0 && bracketDepth === 0) {
      return [decl.slice(0, i).trim().toLowerCase(), decl.slice(i + 1).trim()];
    }
  }
  return null;
}

function flushPendingDeclPrefix(frame) {
  const buf = frame.buf;
  let lastSemi = -1;
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = '';
  for (let i = 0; i < buf.length; i++) {
    const ch = buf[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === ';' && parenDepth === 0 && bracketDepth === 0) {
      lastSemi = i;
    }
  }
  if (lastSemi >= 0) {
    frame.ownDecls += buf.slice(0, lastSemi + 1);
    const sel = buf.slice(lastSemi + 1).trim();
    frame.buf = '';
    return sel;
  }
  const sel = buf.trim();
  frame.buf = '';
  return sel;
}

function checkBlockForCssomTraps(frame, label) {
  const decls = splitTopLevelDecls(frame.ownDecls + frame.buf);
  let bgVar = '';
  let bgLong = '';
  let bdVar = '';
  let bdLong = '';
  for (const decl of decls) {
    const pair = splitDeclPropVal(decl);
    if (!pair) continue;
    const [prop, val] = pair;
    if (prop === 'background' && /\bvar\s*\(/i.test(val)) {
      if (!bgVar) bgVar = decl;
    } else if (BG_LONGHAND_RE.test(prop)) {
      if (!bgLong) bgLong = decl;
    } else if (prop === 'border' && /\bvar\s*\(/i.test(val)) {
      if (!bdVar) bdVar = decl;
    } else if (BORDER_LONGHAND_RE.test(prop)) {
      if (!bdLong) bdLong = decl;
    }
  }
  if (bgVar && bgLong) {
    throw new Error(
      `${label}:${frame.startLine}: CSSOM flattener trap in "${frame.selector}" — "${bgVar}" paired with "${bgLong}"`
    );
  }
  if (bdVar && bdLong) {
    throw new Error(
      `${label}:${frame.startLine}: CSSOM flattener trap in "${frame.selector}" — "${bdVar}" paired with "${bdLong}"`
    );
  }
}

function hasHasPseudoSelector(sel) {
  if (!sel || sel.startsWith('@')) return false;
  let quote = '';
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ':' && sel.slice(i, i + 5).toLowerCase() === ':has(') {
      return true;
    }
  }
  return false;
}

/**
 * Validates exact {}, (), [] balance, clean string/comment termination,
 * and CSSOM flattener traps across every declaration block.
 */
function lintCssSource(css, label) {
  assertCleanEncoding(css, label);
  const stack = [{ selector: '<root>', startLine: 1, ownDecls: '', buf: '' }];
  let line = 1;
  let parenDepth = 0;
  let bracketDepth = 0;
  let blocksChecked = 0;

  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '\n') {
      line++;
      stack[stack.length - 1].buf += ' ';
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      const startLine = line;
      let j = i + 1;
      let closed = false;
      while (j < css.length) {
        const c = css[j];
        if (c === '\\') {
          if (css[j + 1] === '\n') line++;
          j += 2;
          continue;
        }
        if (c === '\n') line++;
        if (c === q) {
          closed = true;
          j++;
          break;
        }
        j++;
      }
      if (!closed) {
        throw new Error(`${label}:${startLine}: unterminated string literal`);
      }
      stack[stack.length - 1].buf += css.slice(i, j);
      i = j - 1;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const startLine = line;
      let j = i + 2;
      let closed = false;
      while (j < css.length) {
        if (css[j] === '\n') line++;
        if (css[j] === '*' && css[j + 1] === '/') {
          closed = true;
          j += 2;
          break;
        }
        j++;
      }
      if (!closed) {
        throw new Error(`${label}:${startLine}: unterminated CSS comment`);
      }
      stack[stack.length - 1].buf += ' ';
      i = j - 1;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      stack[stack.length - 1].buf += ch;
      continue;
    }
    if (ch === ')') {
      parenDepth--;
      if (parenDepth < 0) {
        throw new Error(`${label}:${line}: unmatched closing ")"`);
      }
      stack[stack.length - 1].buf += ch;
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      stack[stack.length - 1].buf += ch;
      continue;
    }
    if (ch === ']') {
      bracketDepth--;
      if (bracketDepth < 0) {
        throw new Error(`${label}:${line}: unmatched closing "]"`);
      }
      stack[stack.length - 1].buf += ch;
      continue;
    }
    if (ch === '{') {
      if (parenDepth !== 0 || bracketDepth !== 0) {
        throw new Error(`${label}:${line}: unexpected "{" inside () or []`);
      }
      const parent = stack[stack.length - 1];
      const sel = flushPendingDeclPrefix(parent);
      if (hasHasPseudoSelector(sel)) {
        throw new Error(
          `${label}:${line}: forbidden :has() selector "${sel}" — :has() triggers Blink full-document invalidation`
        );
      }
      stack.push({ selector: sel || '<anonymous>', startLine: line, ownDecls: '', buf: '' });
      continue;
    }
    if (ch === '}') {
      if (parenDepth !== 0 || bracketDepth !== 0) {
        throw new Error(`${label}:${line}: unexpected "}" inside () or []`);
      }
      if (stack.length <= 1) {
        throw new Error(`${label}:${line}: unmatched closing "}"`);
      }
      const done = stack.pop();
      checkBlockForCssomTraps(done, label);
      blocksChecked++;
      continue;
    }
    stack[stack.length - 1].buf += ch;
  }

  if (parenDepth !== 0) {
    throw new Error(`${label}: unbalanced parentheses (remaining open=${parenDepth})`);
  }
  if (bracketDepth !== 0) {
    throw new Error(`${label}: unbalanced brackets (remaining open=${bracketDepth})`);
  }
  if (stack.length !== 1) {
    const top = stack[stack.length - 1];
    throw new Error(`${label}:${top.startLine}: unclosed brace for "${top.selector}" (open=${stack.length - 1})`);
  }
  return { blocksChecked };
}

/**
 * Strips CSS comments and minifies whitespace into compact single-line-per-rule CSS (LF-only).
 */
function minifyCssCompact(css) {
  const n = css.length;
  const out = [];
  let i = 0;
  let pendingWs = false;
  let braceDepth = 0;

  while (i < n) {
    const ch = css[i];

    if (ch === '"' || ch === "'") {
      if (pendingWs && out.length > 0 && !NO_SPACE_AFTER.has(out[out.length - 1]) && out[out.length - 1] !== '\n') {
        out.push(' ');
      }
      pendingWs = false;
      let j = i + 1;
      while (j < n) {
        if (css[j] === '\\') {
          j += 2;
          continue;
        }
        if (css[j] === ch) {
          j++;
          break;
        }
        j++;
      }
      out.push(css.slice(i, j));
      i = j;
      continue;
    }

    if (ch === '/' && css[i + 1] === '*') {
      i += 2;
      while (i < n && !(css[i] === '*' && css[i + 1] === '/')) i++;
      i += 2;
      pendingWs = true;
      continue;
    }

    if (
      (ch === 'u' || ch === 'U') &&
      (css[i + 1] === 'r' || css[i + 1] === 'R') &&
      (css[i + 2] === 'l' || css[i + 2] === 'L') &&
      css[i + 3] === '('
    ) {
      if (pendingWs && out.length > 0 && !NO_SPACE_AFTER.has(out[out.length - 1]) && out[out.length - 1] !== '\n') {
        out.push(' ');
      }
      pendingWs = false;
      let j = i + 4;
      let q = '';
      while (j < n) {
        const c = css[j];
        if (q) {
          if (c === '\\') {
            j += 2;
            continue;
          }
          if (c === q) q = '';
        } else {
          if (c === '"' || c === "'") q = c;
          else if (c === ')') {
            j++;
            break;
          }
        }
        j++;
      }
      out.push(css.slice(i, j));
      i = j;
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      pendingWs = true;
      i++;
      continue;
    }

    if (ch === '}' && out.length > 0 && out[out.length - 1] === ';') {
      out.pop();
    }

    if (ch === '{') {
      pendingWs = false;
      braceDepth++;
      out.push('{');
      i++;
      continue;
    }

    if (ch === '}') {
      pendingWs = false;
      braceDepth = Math.max(0, braceDepth - 1);
      out.push('}');
      if (braceDepth <= 1) {
        out.push('\n');
      }
      i++;
      continue;
    }

    if (NO_SPACE_BEFORE.has(ch) || (ch === '!' && css.startsWith('!important', i))) {
      pendingWs = false;
      out.push(ch);
      i++;
      continue;
    }

    if (pendingWs && out.length > 0 && !NO_SPACE_AFTER.has(out[out.length - 1]) && out[out.length - 1] !== '\n') {
      out.push(' ');
    }
    pendingWs = false;
    out.push(ch);
    i++;
  }

  let res = out.join('').replace(/\n{2,}/g, '\n').trim();
  if (res && !res.endsWith('\n')) res += '\n';
  return res;
}

function writeAtomicUtf8(filePath, content) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpFile = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpFile, content, 'utf8');
  fs.renameSync(tmpFile, filePath);
}

function compileCssBundle(combinedSource, lintLabel, outFile, shouldWrite) {
  lintCssSource(combinedSource, lintLabel);
  const compiled = minifyCssCompact(combinedSource);
  const compiledCheck = lintCssSource(compiled, path.basename(outFile));
  if (shouldWrite) {
    writeAtomicUtf8(outFile, compiled);
  }
  const bytes = Buffer.byteLength(compiled, 'utf8');
  const lines = compiled ? compiled.split('\n').length - 1 : 0;
  return {
    css: compiled,
    bytes,
    lines,
    blocksChecked: compiledCheck.blocksChecked,
  };
}

function buildCss(options = {}) {
  const deferredRoot = options.rootDir
    ? path.resolve(options.rootDir)
    : options.outFile
      ? path.dirname(path.resolve(options.outFile))
      : ROOT_DIR;
  const srcDir = options.srcDir ? path.resolve(options.srcDir) : path.join(deferredRoot, 'src', 'styles');
  const outFile = options.outFile ? path.resolve(options.outFile) : path.join(deferredRoot, 'style.css');
  const shouldWrite = options.write !== false;

  if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) {
    throw new Error(`CSS source directory not found: ${srcDir}`);
  }

  const fileNames = fs
    .readdirSync(srcDir)
    .filter((name) => name.endsWith('.css'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  if (fileNames.length === 0) {
    throw new Error(`No .css files found in ${srcDir}`);
  }

  const fileStats = [];
  const coreStats = [];
  const coreChunks = [];
  const deferredSources = [];
  let sourceBytes = 0;
  let totalBlocks = 0;

  for (const name of fileNames) {
    const fullPath = path.join(srcDir, name);
    const raw = fs.readFileSync(fullPath);
    if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
      throw new Error(`${name}: UTF-8 BOM bytes detected`);
    }
    const text = raw.toString('utf8');
    const { blocksChecked } = lintCssSource(text, path.posix.join('src/styles', name));
    sourceBytes += raw.length;
    totalBlocks += blocksChecked;
    const entryStat = { name, bytes: raw.length, blocks: blocksChecked };
    fileStats.push(entryStat);
    const deferredTarget = DEFERRED_STYLE_BUNDLES[name];
    if (deferredTarget) {
      deferredSources.push({ name, target: deferredTarget, text });
    } else {
      coreStats.push(entryStat);
      coreChunks.push(text);
    }
  }

  const combined = coreChunks.join('\n');
  const coreBundle = compileCssBundle(combined, 'combined-sources', outFile, shouldWrite);

  const deferred = {};
  for (const item of deferredSources) {
    const defOutFile = path.join(deferredRoot, ...item.target.split('/'));
    const defBundle = compileCssBundle(item.text, path.posix.join('src/styles', item.name), defOutFile, shouldWrite);
    deferred[item.target] = {
      source: item.name,
      outFile: defOutFile,
      css: defBundle.css,
      bytes: defBundle.bytes,
      lines: defBundle.lines,
      blocksChecked: defBundle.blocksChecked,
    };
  }

  return {
    ok: true,
    outFile,
    files: fileStats,
    coreFiles: coreStats,
    sourceBytes,
    outputBytes: coreBundle.bytes,
    bytes: coreBundle.bytes,
    lines: coreBundle.lines,
    blocksChecked: totalBlocks,
    compiledBlocks: coreBundle.blocksChecked,
    css: coreBundle.css,
    deferred,
  };
}

if (require.main === module) {
  try {
    const prevBytes = fs.existsSync(DEFAULT_OUT_FILE) ? fs.statSync(DEFAULT_OUT_FILE).size : 0;
    const res = buildCss();
    const deferredSummary = Object.entries(res.deferred || {})
      .map(([relOut, info]) => `${relOut} (${info.bytes} B, ${info.lines} lines)`)
      .join(', ');
    console.log(
      `[build-css] PASS: ${res.files.length} files (${res.sourceBytes} B src) -> ${path.relative(ROOT_DIR, res.outFile)} (${res.coreFiles.length} core, ${res.outputBytes} B, ${res.lines} lines, prev ${prevBytes} B, ${res.blocksChecked} blocks checked)` +
        (deferredSummary ? ` | deferred: ${deferredSummary}` : '')
    );
  } catch (err) {
    console.error(`[build-css] FAIL: ${err && err.message ? err.message : String(err)}`);
    process.exit(1);
  }
}

module.exports = {
  buildCss,
  lintCssSource,
  minifyCssCompact,
  DEFERRED_STYLE_BUNDLES,
};
