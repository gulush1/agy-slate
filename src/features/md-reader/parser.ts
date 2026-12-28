export type MdAlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';
export type MdTableAlign = 'left' | 'center' | 'right' | null;

export type MdInline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string; swatch?: string }
  | { type: 'strong'; children: MdInline[] }
  | { type: 'em'; children: MdInline[] }
  | { type: 'del'; children: MdInline[] }
  | { type: 'kbd'; text: string }
  | { type: 'math'; text: string }
  | { type: 'br' }
  | { type: 'link'; href: string; children: MdInline[] }
  | { type: 'image'; src: string; alt: string; title?: string };

export interface MdListItem {
  checked: boolean | null;
  children: MdBlock[];
}

export type MdBlock =
  | { type: 'heading'; id: string; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; inlines: MdInline[] }
  | { type: 'paragraph'; inlines: MdInline[] }
  | { type: 'code'; lang: string; code: string }
  | { type: 'carousel'; slides: MdBlock[][] }
  | { type: 'hr' }
  | { type: 'blockquote'; blocks: MdBlock[] }
  | { type: 'alert'; kind: MdAlertKind; blocks: MdBlock[] }
  | { type: 'list'; ordered: boolean; start: number; items: MdListItem[] }
  | { type: 'table'; headers: MdInline[][]; aligns: MdTableAlign[]; rows: MdInline[][][] }
  | { type: 'details'; summary: MdInline[]; blocks: MdBlock[] };

export interface MdDocument {
  frontmatter: Array<[string, string]>;
  headings: Array<{ id: string; level: number; text: string }>;
  blocks: MdBlock[];
  wordCount: number;
  imageCount: number;
}

interface ParseState {
  headings: Array<{ id: string; level: number; text: string }>;
  slugCounts: Map<string, number>;
  imageCount: number;
}

interface TickRunList {
  starts: number[];
  ptr: number;
}

interface InlineScanner {
  src: string;
  tickRuns: Map<number, TickRunList> | null;
  brackets: Map<number, number> | null;
  noBrackets: boolean;
  star2Pos: number;
  tilde2Pos: number;
  dollar2Pos: number;
  under2Pos: number;
  under2Exhausted: boolean;
  starHit: number;
  underHit: number;
  dollarStop: number;
  nextNlPos: number;
  dblQuotePos: number;
  sglQuotePos: number;
  closeParenPos: number;
  noCloseParenFrom: number;
  noCloseParenUntil: number;
  skipBareUrlUntil: number;
}

const MAX_INLINE_DEPTH = 16;
const MAX_LINK_PAREN_DEPTH = 32;
const MAX_TITLE_SCAN = 4096;
const MAX_BARE_URL_LEN = 2048;

const CTRL_OR_NULL_RE = /[\x00-\x1f\x7f]|%00/i;
const SAFE_RASTER_DATA_RE = /^data:image\/(?:png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/]+=*$/i;
const HEX_SWATCH_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const WIN_DRIVE_RE = /^[a-zA-Z]:[\\/]/;
const ESCAPABLE_CHARS = new Set(['\\', '`', '*', '_', '{', '}', '[', ']', '(', ')', '#', '+', '-', '.', '!', '|', '$', '~', '<', '>']);
const HR_RE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/;
const LIST_ITEM_RE = /^( *)([-*+]|\d+[.)])[ \t]+(.*)$/;
const ALERT_TAG_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+(.*))?$/i;
const KBD_HEAD_RE = /^<kbd>([^<\n]{1,48})<\/kbd>/i;
const UNICODE_ALNUM_RE = /[\p{L}\p{N}]/u;
const INLINE_TRIGGER_ASCII = (() => {
  const table = new Uint8Array(128);
  for (const ch of ['\\', '\n', '`', '<', '$', '!', '[', 'h', 'H', '~', '*', '_']) {
    table[ch.charCodeAt(0)] = 1;
  }
  return table;
})();

function isBlankLine(line: string): boolean {
  for (let i = 0; i < line.length; i += 1) {
    const c = line.charCodeAt(i);
    if (c !== 32 && c !== 9) return false;
  }
  return true;
}

export function parseAtxHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  let pos = 0;
  while (pos < line.length && pos < 4 && line.charCodeAt(pos) === 32) pos += 1;
  if (pos > 3) return null;
  const hashStart = pos;
  while (pos < line.length && pos - hashStart < 7 && line.charCodeAt(pos) === 35) pos += 1;
  const hashCount = pos - hashStart;
  if (hashCount < 1 || hashCount > 6) return null;
  if (pos < line.length) {
    const afterHash = line.charCodeAt(pos);
    if (afterHash !== 32 && afterHash !== 9) return null;
  }
  while (pos < line.length && (line.charCodeAt(pos) === 32 || line.charCodeAt(pos) === 9)) pos += 1;
  let end = line.length;
  while (end > pos && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) end -= 1;
  let hashEnd = end;
  while (hashEnd > pos && line.charCodeAt(hashEnd - 1) === 35) hashEnd -= 1;
  if (hashEnd < end) {
    if (hashEnd === pos) {
      end = hashEnd;
    } else if (line.charCodeAt(hashEnd - 1) === 32 || line.charCodeAt(hashEnd - 1) === 9) {
      end = hashEnd;
      while (end > pos && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) end -= 1;
    }
  }
  return { level: hashCount as 1 | 2 | 3 | 4 | 5 | 6, text: line.slice(pos, end) };
}

function isTableDelimLine(line: string): boolean {
  let pos = 0;
  while (pos < line.length && pos < 4 && line.charCodeAt(pos) === 32) pos += 1;
  if (pos > 3) return false;
  let end = line.length;
  while (end > pos && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) end -= 1;
  if (pos >= end) return false;

  const leadingPipe = line.charCodeAt(pos) === 124;
  if (leadingPipe) pos += 1;
  const trailingPipe = end > pos && line.charCodeAt(end - 1) === 124;
  if (trailingPipe) end -= 1;

  let cells = 0;
  let hasInteriorPipe = false;
  let cursor = pos;
  while (cursor <= end) {
    let pipeIdx = line.indexOf('|', cursor);
    if (pipeIdx === -1 || pipeIdx > end) pipeIdx = end;
    else hasInteriorPipe = true;

    let cStart = cursor;
    let cEnd = pipeIdx;
    while (cStart < cEnd && (line.charCodeAt(cStart) === 32 || line.charCodeAt(cStart) === 9)) cStart += 1;
    while (cEnd > cStart && (line.charCodeAt(cEnd - 1) === 32 || line.charCodeAt(cEnd - 1) === 9)) cEnd -= 1;
    if (cStart >= cEnd) return false;
    if (line.charCodeAt(cStart) === 58) cStart += 1;
    if (cEnd > cStart && line.charCodeAt(cEnd - 1) === 58) cEnd -= 1;
    if (cStart >= cEnd) return false;
    for (let k = cStart; k < cEnd; k += 1) {
      if (line.charCodeAt(k) !== 45) return false;
    }
    cells += 1;
    if (pipeIdx === end) break;
    cursor = pipeIdx + 1;
  }

  if (cells === 0) return false;
  if (cells === 1) return leadingPipe && trailingPipe;
  return hasInteriorPipe;
}

export function sanitizeMarkdownUrl(rawUrl: string, allowRasterData = false): string | null {
  if (!rawUrl || CTRL_OR_NULL_RE.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#')) return trimmed;
  if (/^[/\\]{2}/.test(trimmed)) return null;
  if (WIN_DRIVE_RE.test(trimmed)) {
    return trimmed.indexOf(':', 2) === -1 ? trimmed : null;
  }
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = (schemeMatch[1] ?? '').toLowerCase();
    if (scheme === 'https' || scheme === 'http') {
      try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : null;
      } catch {
        return null;
      }
    }
    if (scheme === 'file') {
      if (!/^file:\/\//i.test(trimmed)) return null;
      try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'file:' && parsed.hostname === '' ? trimmed : null;
      } catch {
        return null;
      }
    }
    if (scheme === 'data') {
      return allowRasterData && SAFE_RASTER_DATA_RE.test(trimmed) ? trimmed : null;
    }
    return null;
  }
  const colonIdx = trimmed.indexOf(':');
  const slashIdx = trimmed.search(/[/?#]/);
  if (colonIdx !== -1 && (slashIdx === -1 || colonIdx < slashIdx)) return null;
  return trimmed;
}

export function resolveLocalTargetPath(
  baseFilePath: string,
  rawHref: string,
): { filePath: string; anchor: string } | null {
  const safe = sanitizeMarkdownUrl(rawHref, false);
  if (!safe || /^https?:\/\//i.test(safe)) return null;
  if (safe.startsWith('#')) return { filePath: '', anchor: safe.slice(1) };

  const hashIdx = safe.indexOf('#');
  const anchor = hashIdx === -1 ? '' : safe.slice(hashIdx + 1);
  const withoutHash = hashIdx === -1 ? safe : safe.slice(0, hashIdx);
  const qIdx = withoutHash.indexOf('?');
  const rawPart = (qIdx === -1 ? withoutHash : withoutHash.slice(0, qIdx)).trim();
  if (!rawPart) return anchor ? { filePath: '', anchor } : null;

  if (/^file:\/\//i.test(rawPart)) {
    try {
      const u = new URL(rawPart);
      if (u.hostname !== '') return null;
      let decoded = decodeURIComponent(u.pathname);
      if (/^\/[a-zA-Z]:\//.test(decoded)) decoded = decoded.slice(1);
      return { filePath: decoded, anchor };
    } catch {
      return null;
    }
  }
  if (WIN_DRIVE_RE.test(rawPart) || rawPart.startsWith('/')) {
    let norm = rawPart.replaceAll('\\', '/');
    if (/^\/[a-zA-Z]:\//.test(norm)) norm = norm.slice(1);
    if (/%[0-9a-fA-F]{2}/.test(norm)) {
      try {
        const dec = decodeURIComponent(norm);
        if (!CTRL_OR_NULL_RE.test(dec)) norm = dec;
      } catch {
        void 0;
      }
    }
    return { filePath: norm, anchor };
  }

  const normBase = baseFilePath.replaceAll('\\', '/');
  const lastSlash = normBase.lastIndexOf('/');
  if (lastSlash === -1) return null;
  const dir = normBase.slice(0, lastSlash);
  const driveMatch = /^[a-zA-Z]:/.exec(dir);
  const rootPrefix = driveMatch ? driveMatch[0] : dir.startsWith('/') ? '' : '';
  const dirBody = driveMatch ? dir.slice(2) : dir;
  const stack = dirBody.split('/').filter(Boolean);
  for (const part of rawPart.replaceAll('\\', '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  const joined = `${rootPrefix}/${stack.join('/')}`;
  return { filePath: joined, anchor };
}

function pushText(out: MdInline[], text: string): void {
  if (!text) return;
  const prev = out[out.length - 1];
  if (prev && prev.type === 'text') {
    prev.text += text;
    return;
  }
  out.push({ type: 'text', text });
}

function isWordCharAt(src: string, idx: number): boolean {
  if (idx < 0 || idx >= src.length) return false;
  const code = src.charCodeAt(idx);
  if (code < 128) {
    return (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      code === 95
    );
  }
  const step = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
  return UNICODE_ALNUM_RE.test(step === 2 ? src.slice(idx, idx + 2) : (src[idx] ?? ''));
}

function isEscapedAt(src: string, idx: number): boolean {
  let bs = 0;
  let k = idx - 1;
  while (k >= 0 && src.charCodeAt(k) === 92) {
    bs += 1;
    k -= 1;
  }
  return (bs & 1) === 1;
}

function createInlineScanner(src: string): InlineScanner {
  return {
    src,
    tickRuns: null,
    brackets: null,
    noBrackets: false,
    star2Pos: -2,
    tilde2Pos: -2,
    dollar2Pos: -2,
    under2Pos: -2,
    under2Exhausted: false,
    starHit: -2,
    underHit: -2,
    dollarStop: -2,
    nextNlPos: -2,
    dblQuotePos: -2,
    sglQuotePos: -2,
    closeParenPos: -2,
    noCloseParenFrom: -1,
    noCloseParenUntil: -1,
    skipBareUrlUntil: -1,
  };
}

function ensureTickRuns(sc: InlineScanner): Map<number, TickRunList> {
  if (sc.tickRuns) return sc.tickRuns;
  const map = new Map<number, TickRunList>();
  const s = sc.src;
  let p = s.indexOf('`');
  while (p !== -1) {
    let runLen = 1;
    while (p + runLen < s.length && s.charCodeAt(p + runLen) === 96) runLen += 1;
    let entry = map.get(runLen);
    if (!entry) {
      entry = { starts: [], ptr: 0 };
      map.set(runLen, entry);
    }
    entry.starts.push(p);
    p = s.indexOf('`', p + runLen);
  }
  sc.tickRuns = map;
  return map;
}

function findClosingTicks(sc: InlineScanner, tickLen: number, searchFrom: number, end: number): number {
  const entry = ensureTickRuns(sc).get(tickLen);
  if (!entry) return -1;
  while (entry.ptr < entry.starts.length && (entry.starts[entry.ptr] ?? -1) < searchFrom) {
    entry.ptr += 1;
  }
  const hit = entry.starts[entry.ptr];
  if (hit === undefined || hit + tickLen > end) return -1;
  return hit;
}

function ensureBrackets(sc: InlineScanner): Map<number, number> {
  if (sc.brackets) return sc.brackets;
  const pairs = new Map<number, number>();
  const s = sc.src;
  const firstLinkSep = s.indexOf('](');
  if (firstLinkSep === -1 || s.indexOf(')', firstLinkSep + 2) === -1) {
    sc.brackets = pairs;
    sc.noBrackets = true;
    return pairs;
  }
  const stack: number[] = [];
  const hasTicks = s.indexOf('`') !== -1;
  const tickMap = hasTicks ? ensureTickRuns(sc) : null;
  const localPtrs = hasTicks ? new Map<number, number>() : null;
  let p = 0;
  while (p < s.length) {
    const code = s.charCodeAt(p);
    if (code === 92) {
      p += 2;
      continue;
    }
    if (code === 96 && tickMap && localPtrs) {
      let runLen = 1;
      while (p + runLen < s.length && s.charCodeAt(p + runLen) === 96) runLen += 1;
      const list = tickMap.get(runLen);
      if (list) {
        let ptr = localPtrs.get(runLen) ?? 0;
        while (ptr < list.starts.length && (list.starts[ptr] ?? -1) < p + runLen) ptr += 1;
        localPtrs.set(runLen, ptr);
        const closeTick = list.starts[ptr];
        if (closeTick !== undefined) {
          p = closeTick + runLen;
          continue;
        }
      }
      p += runLen;
      continue;
    }
    if (code === 91) {
      stack.push(p);
    } else if (code === 93 && stack.length > 0) {
      const openIdx = stack.pop();
      if (openIdx !== undefined && p + 1 < s.length && s.charCodeAt(p + 1) === 40) {
        pairs.set(openIdx, p);
      }
    }
    p += 1;
  }
  sc.brackets = pairs;
  sc.noBrackets = pairs.size === 0;
  return pairs;
}

function findClosingBracket(sc: InlineScanner, openIdx: number, end: number): number {
  if (sc.noBrackets) return -1;
  const map = sc.brackets ?? ensureBrackets(sc);
  if (sc.noBrackets) return -1;
  const close = map.get(openIdx);
  return close !== undefined && close < end ? close : -1;
}

function findNextToken2(
  sc: InlineScanner,
  key: 'star2Pos' | 'tilde2Pos' | 'dollar2Pos',
  token: string,
  searchFrom: number,
  end: number,
): number {
  let pos = sc[key];
  if (pos === -1) return -1;
  if (pos < searchFrom) {
    pos = sc.src.indexOf(token, searchFrom);
    sc[key] = pos;
  }
  if (pos === -1 || pos + 2 > end) return -1;
  return pos;
}

function findNextQuote(sc: InlineScanner, quote: '"' | "'", searchFrom: number, end: number): number {
  const key = quote === '"' ? 'dblQuotePos' : 'sglQuotePos';
  let pos = sc[key];
  if (pos === -1) return -1;
  if (pos < searchFrom) {
    pos = sc.src.indexOf(quote, searchFrom);
    sc[key] = pos;
  }
  if (pos === -1 || pos >= end) return -1;
  return pos;
}

function findNextClosingUnder2(sc: InlineScanner, searchFrom: number, end: number): number {
  if (sc.under2Exhausted) return -1;
  let pos = sc.under2Pos;
  if (pos < searchFrom) {
    let next = sc.src.indexOf('__', Math.max(searchFrom, pos + 1));
    while (next !== -1 && isWordCharAt(sc.src, next + 2)) {
      next = sc.src.indexOf('__', next + 1);
    }
    if (next === -1) {
      sc.under2Exhausted = true;
      return -1;
    }
    pos = next;
    sc.under2Pos = pos;
  }
  return pos + 2 <= end ? pos : -1;
}

function findNextClosingStar(sc: InlineScanner, minPos: number, end: number): number {
  if (sc.starHit === -1) return -1;
  if (sc.starHit < minPos) {
    const s = sc.src;
    let p = Math.max(minPos, sc.starHit + 1);
    let found = -1;
    while (p < s.length) {
      const idx = s.indexOf('*', p);
      if (idx === -1) break;
      if (s.charCodeAt(idx - 1) !== 32 && !isEscapedAt(s, idx)) {
        found = idx;
        break;
      }
      p = idx + 1;
    }
    sc.starHit = found;
  }
  return sc.starHit !== -1 && sc.starHit < end ? sc.starHit : -1;
}

function findNextClosingUnder(sc: InlineScanner, minPos: number, end: number): number {
  if (sc.underHit === -1) return -1;
  if (sc.underHit < minPos) {
    const s = sc.src;
    let p = Math.max(minPos, sc.underHit + 1);
    let found = -1;
    while (p < s.length) {
      const idx = s.indexOf('_', p);
      if (idx === -1) break;
      if (s.charCodeAt(idx - 1) !== 32 && !isWordCharAt(s, idx + 1) && !isEscapedAt(s, idx)) {
        found = idx;
        break;
      }
      p = idx + 1;
    }
    sc.underHit = found;
  }
  return sc.underHit !== -1 && sc.underHit < end ? sc.underHit : -1;
}

function findInlineMathEnd(sc: InlineScanner, openIdx: number, end: number): number {
  const minPos = openIdx + 1;
  if (sc.dollarStop === -1) return -1;
  if (sc.dollarStop < minPos) {
    const s = sc.src;
    let p = Math.max(minPos, sc.dollarStop + 1);
    if (sc.nextNlPos !== -1 && sc.nextNlPos < p) {
      sc.nextNlPos = s.indexOf('\n', p);
    }
    const nl = sc.nextNlPos === -1 ? s.length : sc.nextNlPos;
    let hit = -1;
    while (p <= nl) {
      const idx = s.indexOf('$', p);
      if (idx === -1 || idx > nl) {
        hit = nl < s.length ? nl : -1;
        break;
      }
      if (!isEscapedAt(s, idx)) {
        hit = idx;
        break;
      }
      p = idx + 1;
    }
    sc.dollarStop = hit;
  }
  const close = sc.dollarStop;
  if (close === -1 || close >= end || sc.src.charCodeAt(close) !== 36) return -1;
  const prevCode = sc.src.charCodeAt(close - 1);
  const nextCode = close + 1 < sc.src.length ? sc.src.charCodeAt(close + 1) : -1;
  if (prevCode !== 32 && prevCode !== 9 && !(nextCode >= 48 && nextCode <= 57)) {
    return close;
  }
  return -1;
}

function parseLinkDest(
  sc: InlineScanner,
  openParenIdx: number,
  end: number,
): { url: string; title?: string; endIdx: number } | null {
  const src = sc.src;
  if (sc.closeParenPos === -1) return null;
  if (sc.closeParenPos < openParenIdx + 1) {
    sc.closeParenPos = src.indexOf(')', openParenIdx + 1);
    if (sc.closeParenPos === -1) return null;
  }
  if (sc.closeParenPos >= end) return null;
  let i = openParenIdx + 1;
  while (i < end && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i += 1;
  if (i >= end) return null;

  let url = '';
  if (src.charCodeAt(i) === 60) {
    let gt = i + 1;
    while (gt < end) {
      const c = src.charCodeAt(gt);
      if (c === 62 || c === 60 || c === 10) break;
      gt += c === 92 ? 2 : 1;
    }
    if (gt >= end || src.charCodeAt(gt) !== 62) return null;
    url = src.slice(i + 1, gt);
    i = gt + 1;
  } else {
    if (openParenIdx >= sc.noCloseParenFrom && openParenIdx < sc.noCloseParenUntil) return null;
    const start = i;
    let depth = 0;
    let sawCloseParen = false;
    while (i < end) {
      const c = src.charCodeAt(i);
      if (c === 92 && i + 1 < end) {
        i += 2;
        continue;
      }
      if (c === 40) {
        depth += 1;
        if (depth > MAX_LINK_PAREN_DEPTH) return null;
        i += 1;
        continue;
      }
      if (c === 41) {
        sawCloseParen = true;
        if (depth === 0) break;
        depth -= 1;
        i += 1;
        continue;
      }
      if (c === 32 || c === 9 || c === 10) break;
      i += 1;
    }
    if (!sawCloseParen && (i >= end || src.charCodeAt(i) !== 41)) {
      let check = i;
      while (check < end && (src.charCodeAt(check) === 32 || src.charCodeAt(check) === 9)) check += 1;
      if (
        check >= end ||
        (src.charCodeAt(check) !== 41 && src.charCodeAt(check) !== 34 && src.charCodeAt(check) !== 39)
      ) {
        if (openParenIdx >= sc.noCloseParenFrom && openParenIdx <= sc.noCloseParenUntil) {
          sc.noCloseParenUntil = Math.max(sc.noCloseParenUntil, i);
        } else {
          sc.noCloseParenFrom = openParenIdx;
          sc.noCloseParenUntil = i;
        }
        return null;
      }
    }
    url = src.slice(start, i);
  }

  while (i < end && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i += 1;
  let title: string | undefined;
  if (i < end && (src.charCodeAt(i) === 34 || src.charCodeAt(i) === 39)) {
    const q = src[i] as '"' | "'";
    const closeQ = findNextQuote(sc, q, i + 1, Math.min(end, i + 1 + MAX_TITLE_SCAN));
    if (closeQ !== -1) {
      title = src.slice(i + 1, closeQ);
      i = closeQ + 1;
      while (i < end && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i += 1;
    }
  }
  if (i >= end || src.charCodeAt(i) !== 41) return null;
  return { url, title, endIdx: i + 1 };
}

function parseInlinesRange(
  sc: InlineScanner,
  start: number,
  end: number,
  state: Pick<ParseState, 'imageCount'> | undefined,
  depth: number,
): MdInline[] {
  const src = sc.src;
  const out: MdInline[] = [];
  let textStart = -1;
  const flush = (upto: number): void => {
    if (textStart !== -1 && upto > textStart) {
      pushText(out, src.slice(textStart, upto));
    }
    textStart = -1;
  };

  let i = start;
  while (i < end) {
    const code = src.charCodeAt(i);
    if (code >= 128 || INLINE_TRIGGER_ASCII[code] === 0) {
      if (textStart === -1) textStart = i;
      i += 1;
      while (i < end) {
        const c2 = src.charCodeAt(i);
        if (c2 < 128 && INLINE_TRIGGER_ASCII[c2] === 1) break;
        i += 1;
      }
      continue;
    }

    if (code === 92 && i + 1 < end) {
      const next = src[i + 1];
      if (next === '\n') {
        flush(i);
        out.push({ type: 'br' });
        i += 2;
        continue;
      }
      if (next && ESCAPABLE_CHARS.has(next)) {
        flush(i);
        pushText(out, next);
        i += 2;
        continue;
      }
    } else if (
      code === 10 &&
      textStart !== -1 &&
      i - textStart >= 2 &&
      src.charCodeAt(i - 1) === 32 &&
      src.charCodeAt(i - 2) === 32
    ) {
      let trimEnd = i - 2;
      while (trimEnd > textStart && src.charCodeAt(trimEnd - 1) === 32) trimEnd -= 1;
      flush(trimEnd);
      out.push({ type: 'br' });
      i += 1;
      continue;
    } else if (code === 96) {
      let tickLen = 1;
      while (i + tickLen < end && src.charCodeAt(i + tickLen) === 96) tickLen += 1;
      const closeIdx = findClosingTicks(sc, tickLen, i + tickLen, end);
      if (closeIdx !== -1) {
        flush(i);
        let codeText = src.slice(i + tickLen, closeIdx);
        if (codeText.length >= 2 && codeText.startsWith(' ') && codeText.endsWith(' ') && codeText.trim().length > 0) {
          codeText = codeText.slice(1, -1);
        }
        const trimmed = codeText.trim();
        const swatch = HEX_SWATCH_RE.test(trimmed) ? trimmed : undefined;
        out.push(swatch ? { type: 'code', text: codeText, swatch } : { type: 'code', text: codeText });
        i = closeIdx + tickLen;
        continue;
      }
      if (textStart === -1) textStart = i;
      i += tickLen;
      continue;
    } else if (code === 60 && i + 10 < end && (src.charCodeAt(i + 1) === 107 || src.charCodeAt(i + 1) === 75)) {
      const m = KBD_HEAD_RE.exec(src.slice(i, Math.min(end, i + 60)));
      if (m) {
        flush(i);
        out.push({ type: 'kbd', text: m[1] ?? '' });
        i += m[0].length;
        continue;
      }
    } else if (code === 36) {
      if (i + 1 < end && src.charCodeAt(i + 1) === 36) {
        const close = findNextToken2(sc, 'dollar2Pos', '$$', i + 2, end);
        if (close > i + 2) {
          flush(i);
          out.push({ type: 'math', text: src.slice(i + 2, close).trim() });
          i = close + 2;
          continue;
        }
      } else if (i + 1 < end) {
        const afterCode = src.charCodeAt(i + 1);
        if (afterCode !== 32 && afterCode !== 9 && afterCode !== 10) {
          const found = findInlineMathEnd(sc, i, end);
          if (found !== -1) {
            flush(i);
            out.push({ type: 'math', text: src.slice(i + 1, found) });
            i = found + 1;
            continue;
          }
        }
      }
    } else if (code === 33 && i + 1 < end && src.charCodeAt(i + 1) === 91) {
      const closeBracket = findClosingBracket(sc, i + 1, end);
      if (closeBracket !== -1 && closeBracket + 1 < end && src.charCodeAt(closeBracket + 1) === 40) {
        const dest = parseLinkDest(sc, closeBracket + 1, end);
        if (dest) {
          flush(i);
          const alt = src.slice(i + 2, closeBracket);
          const safeSrc = sanitizeMarkdownUrl(dest.url, true);
          if (safeSrc) {
            if (state) state.imageCount += 1;
            out.push(dest.title ? { type: 'image', src: safeSrc, alt, title: dest.title } : { type: 'image', src: safeSrc, alt });
          } else {
            pushText(out, alt || '[image]');
          }
          i = dest.endIdx;
          continue;
        }
      }
    } else if (code === 91 && depth < MAX_INLINE_DEPTH) {
      const closeBracket = findClosingBracket(sc, i, end);
      if (closeBracket !== -1 && closeBracket + 1 < end && src.charCodeAt(closeBracket + 1) === 40) {
        const savedCloseParen = sc.closeParenPos;
        const savedDblQuote = sc.dblQuotePos;
        const savedSglQuote = sc.sglQuotePos;
        const dest = parseLinkDest(sc, closeBracket + 1, end);
        if (dest) {
          const postCloseParen = sc.closeParenPos;
          const postDblQuote = sc.dblQuotePos;
          const postSglQuote = sc.sglQuotePos;
          sc.closeParenPos = savedCloseParen;
          sc.dblQuotePos = savedDblQuote;
          sc.sglQuotePos = savedSglQuote;
          flush(i);
          const labelChildren = parseInlinesRange(sc, i + 1, closeBracket, state, depth + 1);
          sc.closeParenPos = postCloseParen;
          sc.dblQuotePos = postDblQuote;
          sc.sglQuotePos = postSglQuote;
          const safeHref = sanitizeMarkdownUrl(dest.url, false);
          if (safeHref) {
            out.push({ type: 'link', href: safeHref, children: labelChildren.length > 0 ? labelChildren : [{ type: 'text', text: safeHref }] });
          } else {
            for (const child of labelChildren) {
              if (child.type === 'text') pushText(out, child.text);
              else out.push(child);
            }
          }
          i = dest.endIdx;
          continue;
        }
        sc.closeParenPos = savedCloseParen;
        sc.dblQuotePos = savedDblQuote;
        sc.sglQuotePos = savedSglQuote;
      }
    } else if (
      (code === 104 || code === 72) &&
      i + 7 < end &&
      (src.charCodeAt(i + 1) === 116 || src.charCodeAt(i + 1) === 84) &&
      i >= sc.skipBareUrlUntil &&
      (i === start || /[\s([<]/.test(src[i - 1] ?? ''))
    ) {
      const head = src.slice(i, Math.min(end, i + 8)).toLowerCase();
      if (head.startsWith('https://') || head.startsWith('http://')) {
        const cap = Math.min(end, i + MAX_BARE_URL_LEN);
        let uEnd = i + 7;
        while (uEnd < cap && !/[\s<>[\]"'`]/.test(src[uEnd] ?? '')) uEnd += 1;
        if (uEnd === cap && uEnd < end && !/[\s<>[\]"'`]/.test(src[uEnd] ?? '')) {
          let skip = uEnd;
          while (skip < end && !/[\s<>[\]"'`]/.test(src[skip] ?? '')) skip += 1;
          sc.skipBareUrlUntil = skip;
        } else {
          let rawUrl = src.slice(i, uEnd);
          while (/[.,;:!?]$/.test(rawUrl) || (rawUrl.endsWith(')') && !rawUrl.includes('('))) {
            rawUrl = rawUrl.slice(0, -1);
          }
          const safeHref = sanitizeMarkdownUrl(rawUrl, false);
          if (safeHref) {
            flush(i);
            out.push({ type: 'link', href: safeHref, children: [{ type: 'text', text: safeHref }] });
            i += rawUrl.length;
            continue;
          }
          sc.skipBareUrlUntil = uEnd;
        }
      }
    } else if (code === 126 && depth < MAX_INLINE_DEPTH && i + 1 < end && src.charCodeAt(i + 1) === 126) {
      const close = findNextToken2(sc, 'tilde2Pos', '~~', i + 2, end);
      if (close > i + 2) {
        flush(i);
        out.push({ type: 'del', children: parseInlinesRange(sc, i + 2, close, state, depth + 1) });
        i = close + 2;
        continue;
      }
    } else if ((code === 42 || code === 95) && depth < MAX_INLINE_DEPTH && i + 1 < end) {
      const nextCode = src.charCodeAt(i + 1);
      if (nextCode === code) {
        if (code === 42 || !(i > start && isWordCharAt(src, i - 1))) {
          const close = code === 42
            ? findNextToken2(sc, 'star2Pos', '**', i + 2, end)
            : findNextClosingUnder2(sc, i + 2, end);
          if (close > i + 2) {
            flush(i);
            out.push({ type: 'strong', children: parseInlinesRange(sc, i + 2, close, state, depth + 1) });
            i = close + 2;
            continue;
          }
        }
      } else if (nextCode !== 32 && (code === 42 || !(i > start && isWordCharAt(src, i - 1)))) {
        const found = code === 42
          ? findNextClosingStar(sc, i + 2, end)
          : findNextClosingUnder(sc, i + 2, end);
        if (found > i + 1) {
          flush(i);
          out.push({ type: 'em', children: parseInlinesRange(sc, i + 1, found, state, depth + 1) });
          i = found + 1;
          continue;
        }
      }
    }

    if (textStart === -1) textStart = i;
    i += 1;
  }
  flush(end);
  return out;
}

export function parseInlines(src: string, state?: Pick<ParseState, 'imageCount'>): MdInline[] {
  if (!src) return [];
  const sc = createInlineScanner(src);
  return parseInlinesRange(sc, 0, src.length, state, 0);
}

export function inlinesToPlainText(inlines: ReadonlyArray<MdInline>): string {
  let out = '';
  for (const node of inlines) {
    if (node.type === 'text' || node.type === 'code' || node.type === 'kbd' || node.type === 'math') out += node.text;
    else if (node.type === 'image') out += node.alt;
    else if (node.type === 'br') out += ' ';
    else out += inlinesToPlainText(node.children);
  }
  return out;
}

function makeUniqueSlug(text: string, counts: Map<string, number>): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]+/gu, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
  const prev = counts.get(base) ?? 0;
  counts.set(base, prev + 1);
  return prev === 0 ? base : `${base}-${prev + 1}`;
}

function splitTableRow(raw: string): string[] {
  let trimmed = raw.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const c = trimmed[i] ?? '';
    if (c === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i += 1;
      continue;
    }
    if (c === '`') inCode = !inCode;
    if (c === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function isTableStart(lines: ReadonlyArray<string>, idx: number): boolean {
  const cur = lines[idx];
  const next = lines[idx + 1];
  return Boolean(cur && next && cur.includes('|') && isTableDelimLine(next));
}

function isBlockStarter(lines: ReadonlyArray<string>, idx: number): boolean {
  const line = lines[idx] ?? '';
  if (isBlankLine(line)) return true;
  return (
    FENCE_OPEN_RE.test(line) ||
    parseAtxHeading(line) !== null ||
    HR_RE.test(line) ||
    /^ {0,3}>/.test(line) ||
    LIST_ITEM_RE.test(line) ||
    /^ {0,3}<details\b/i.test(line) ||
    isTableStart(lines, idx)
  );
}

function parseBlocks(lines: ReadonlyArray<string>, state: ParseState, depth = 0): MdBlock[] {
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (isBlankLine(line)) {
      i += 1;
      continue;
    }
    const fenceMatch = FENCE_OPEN_RE.exec(line);
    if (fenceMatch) {
      const fence = fenceMatch[1] ?? '```';
      const fenceChar = fence[0] ?? '`';
      const info = (fenceMatch[2] ?? '').trim();
      const lang = (info.split(/\s+/)[0] ?? '').toLowerCase();
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fence.length},}[ \\t]*$`);
      const bodyLines: string[] = [];
      i += 1;
      while (i < lines.length && !closeRe.test(lines[i] ?? '')) {
        bodyLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1;
      if (lang === 'carousel' && depth < 4) {
        const rawSlides = bodyLines.join('\n').split(/^[ \t]*<!--[ \t]*slide[ \t]*-->[ \t]*$/im);
        const slides = rawSlides
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => parseBlocks(s.split('\n'), state, depth + 1));
        if (slides.length > 0) {
          blocks.push({ type: 'carousel', slides });
          continue;
        }
      }
      blocks.push({ type: 'code', lang, code: bodyLines.join('\n') });
      continue;
    }
    const heading = parseAtxHeading(line);
    if (heading) {
      const inlines = parseInlines(heading.text, state);
      const text = inlinesToPlainText(inlines).trim();
      const id = makeUniqueSlug(text, state.slugCounts);
      if (heading.level <= 4 && depth === 0) state.headings.push({ id, level: heading.level, text });
      blocks.push({ type: 'heading', id, level: heading.level, text, inlines });
      i += 1;
      continue;
    }
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }
    if (/^ {0,3}<details\b/i.test(line) && depth < 6) {
      const chunk: string[] = [line];
      let tagDepth = 1;
      if (/<\/details>/i.test(line)) tagDepth = 0;
      i += 1;
      while (i < lines.length && tagDepth > 0) {
        const cur = lines[i] ?? '';
        if (/<details\b/i.test(cur)) tagDepth += 1;
        if (/<\/details>/i.test(cur)) tagDepth -= 1;
        chunk.push(cur);
        i += 1;
      }
      let joined = chunk.join('\n');
      const openEnd = joined.indexOf('>');
      if (openEnd !== -1 && /^ {0,3}<details(?:\s|$)/i.test(joined.slice(0, openEnd))) {
        joined = joined.slice(openEnd + 1);
      }
      const trimmedEnd = joined.trimEnd();
      if (trimmedEnd.toLowerCase().endsWith('</details>')) {
        joined = trimmedEnd.slice(0, trimmedEnd.length - 10);
      }
      let summaryRaw = 'Details';
      const lowerJoined = joined.toLowerCase();
      let sumPos = lowerJoined.indexOf('<summary');
      while (sumPos !== -1) {
        const afterTag = lowerJoined.charCodeAt(sumPos + 8);
        const isBoundary =
          afterTag === 62 || afterTag === 32 || afterTag === 9 || afterTag === 10 || afterTag === 13 || afterTag === 47;
        if (isBoundary) {
          const sumOpenEnd = joined.indexOf('>', sumPos + 8);
          if (sumOpenEnd !== -1) {
            const sumCloseStart = lowerJoined.indexOf('</summary>', sumOpenEnd + 1);
            if (sumCloseStart !== -1) {
              summaryRaw = joined.slice(sumOpenEnd + 1, sumCloseStart).trim() || 'Details';
              joined = joined.slice(0, sumPos) + joined.slice(sumCloseStart + 10);
            }
          }
          break;
        }
        sumPos = lowerJoined.indexOf('<summary', sumPos + 8);
      }
      blocks.push({
        type: 'details',
        summary: parseInlines(summaryRaw, state),
        blocks: parseBlocks(joined.trim().split('\n'), state, depth + 1),
      });
      continue;
    }
    if (/^ {0,3}>/.test(line) && depth < 6) {
      const qLines: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i] ?? '')) {
        qLines.push((lines[i] ?? '').replace(/^ {0,3}> ?/, ''));
        i += 1;
      }
      const firstTrim = (qLines[0] ?? '').trim();
      const alertMatch = ALERT_TAG_RE.exec(firstTrim);
      if (alertMatch) {
        const kind = (alertMatch[1] ?? 'note').toLowerCase() as MdAlertKind;
        const rest = alertMatch[2]?.trim() ? [alertMatch[2].trim(), ...qLines.slice(1)] : qLines.slice(1);
        blocks.push({
          type: 'alert',
          kind,
          blocks: parseBlocks(rest, state, depth + 1),
        });
      } else {
        blocks.push({
          type: 'blockquote',
          blocks: parseBlocks(qLines, state, depth + 1),
        });
      }
      continue;
    }
    if (isTableStart(lines, i)) {
      const headerCells = splitTableRow(lines[i] ?? '');
      const delimCells = splitTableRow(lines[i + 1] ?? '');
      const colCount = headerCells.length;
      const aligns: MdTableAlign[] = headerCells.map((_, idx) => {
        const d = (delimCells[idx] ?? '').trim();
        const left = d.startsWith(':');
        const right = d.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        if (left) return 'left';
        return null;
      });
      const headers = headerCells.map((c) => parseInlines(c, state));
      const rows: MdInline[][][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i] ?? '';
        if (!rowLine.trim() || !rowLine.includes('|') || FENCE_OPEN_RE.test(rowLine) || parseAtxHeading(rowLine) !== null) break;
        const rawCells = splitTableRow(rowLine);
        const row: MdInline[][] = [];
        for (let c = 0; c < colCount; c += 1) {
          row.push(parseInlines(rawCells[c] ?? '', state));
        }
        rows.push(row);
        i += 1;
      }
      blocks.push({ type: 'table', headers, aligns, rows });
      continue;
    }
    const listMatch = LIST_ITEM_RE.exec(line);
    if (listMatch && depth < 8) {
      const baseIndent = (listMatch[1] ?? '').length;
      const marker = listMatch[2] ?? '-';
      const ordered = /^\d/.test(marker);
      const start = ordered ? Number.parseInt(marker, 10) || 1 : 1;
      const items: MdListItem[] = [];
      while (i < lines.length) {
        const curLine = lines[i] ?? '';
        const m = LIST_ITEM_RE.exec(curLine);
        if (!m || (m[1] ?? '').length !== baseIndent || (/^\d/.test(m[2] ?? '') !== ordered)) break;
        let firstContent = m[3] ?? '';
        let checked: boolean | null = null;
        const taskMatch = /^\[([ xX])\][ \t]+(.*)$/.exec(firstContent);
        if (taskMatch) {
          checked = (taskMatch[1] ?? '').toLowerCase() === 'x';
          firstContent = taskMatch[2] ?? '';
        }
        const itemLines: string[] = [firstContent];
        i += 1;
        while (i < lines.length) {
          const nextLine = lines[i] ?? '';
          if (!nextLine.trim()) {
            const afterBlank = lines[i + 1] ?? '';
            const afterMatch = LIST_ITEM_RE.exec(afterBlank);
            if (afterMatch && (afterMatch[1] ?? '').length === baseIndent) {
              i += 1;
              break;
            }
            if (afterBlank.startsWith(' '.repeat(baseIndent + 2))) {
              itemLines.push('');
              i += 1;
              continue;
            }
            break;
          }
          const subMatch = LIST_ITEM_RE.exec(nextLine);
          if (subMatch && (subMatch[1] ?? '').length <= baseIndent) break;
          if (!subMatch && !nextLine.startsWith(' '.repeat(baseIndent + 2)) && isBlockStarter(lines, i)) break;
          itemLines.push(nextLine.startsWith(' '.repeat(baseIndent + 2)) ? nextLine.slice(baseIndent + 2) : nextLine.trimStart());
          i += 1;
        }
        items.push({
          checked,
          children: parseBlocks(itemLines, state, depth + 1),
        });
      }
      blocks.push({ type: 'list', ordered, start, items });
      continue;
    }
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push({ type: 'paragraph', inlines: parseInlines(paraLines.join('\n'), state) });
  }
  return blocks;
}

function countWordsInLines(lines: ReadonlyArray<string>): number {
  let count = 0;
  for (let l = 0; l < lines.length; l += 1) {
    const line = lines[l] ?? '';
    let inWord = false;
    for (let i = 0; i < line.length; ) {
      const code = line.charCodeAt(i);
      let step = 1;
      let isWord = false;
      if (code < 128) {
        isWord =
          (code >= 48 && code <= 57) ||
          (code >= 65 && code <= 90) ||
          (code >= 97 && code <= 122) ||
          code === 95 ||
          code === 39 ||
          code === 45;
      } else {
        step = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
        isWord = UNICODE_ALNUM_RE.test(step === 2 ? line.slice(i, i + 2) : (line[i] ?? ''));
      }
      if (isWord) {
        if (!inWord) {
          count += 1;
          inWord = true;
        }
      } else {
        inWord = false;
      }
      i += step;
    }
  }
  return count;
}

export function parseMarkdown(rawContent: string): MdDocument {
  const normalized = rawContent.indexOf('\r') === -1 ? rawContent : rawContent.replace(/\r\n?/g, '\n');
  const allLines = normalized.split('\n');
  const frontmatter: Array<[string, string]> = [];
  let bodyStart = 0;

  const firstLine = allLines[0] ?? '';
  if (firstLine.length <= 32 && firstLine.trim() === '---') {
    let endIdx = -1;
    const limit = Math.min(allLines.length, 64);
    for (let i = 1; i < limit; i += 1) {
      const t = (allLines[i] ?? '').trim();
      if (t === '---' || t === '...') {
        endIdx = i;
        break;
      }
    }
    if (endIdx !== -1) {
      for (let i = 1; i < endIdx; i += 1) {
        const fmLine = allLines[i] ?? '';
        const colon = fmLine.indexOf(':');
        if (colon > 0) {
          const key = fmLine.slice(0, colon).trim();
          let val = fmLine.slice(colon + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (key) frontmatter.push([key, val]);
        }
      }
      bodyStart = endIdx + 1;
    }
  }

  const bodyLines = bodyStart > 0 ? allLines.slice(bodyStart) : allLines;
  const state: ParseState = {
    headings: [],
    slugCounts: new Map<string, number>(),
    imageCount: 0,
  };
  const blocks = parseBlocks(bodyLines, state);

  return {
    frontmatter,
    headings: state.headings,
    blocks,
    wordCount: countWordsInLines(bodyLines),
    imageCount: state.imageCount,
  };
}
