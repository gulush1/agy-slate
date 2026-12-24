export type HighlightTokenType =
  | 'plain'
  | 'kw'
  | 'str'
  | 'num'
  | 'cmt'
  | 'fn'
  | 'type'
  | 'key'
  | 'add'
  | 'del'
  | 'op';

export interface HighlightToken {
  type: HighlightTokenType;
  text: string;
}

export const TOKEN_CLASS_MAP: Readonly<Record<Exclude<HighlightTokenType, 'plain'>, string>> = {
  kw: 'sl-tok-kw',
  str: 'sl-tok-str',
  num: 'sl-tok-num',
  cmt: 'sl-tok-cm',
  fn: 'sl-tok-fn',
  type: 'sl-tok-type',
  key: 'sl-tok-attr',
  add: 'sl-tok-add',
  del: 'sl-tok-del',
  op: 'sl-tok-op',
};

const MAX_HIGHLIGHT_CHARS = 120_000;
const MAX_HIGHLIGHT_LINES = 3_600;

const CFAM_KW = new Set([
  'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'defer', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'extern', 'false',
  'fi', 'final', 'finally', 'fn', 'for', 'from', 'func', 'function', 'go', 'if', 'impl',
  'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'loop', 'match', 'mod',
  'move', 'mut', 'namespace', 'new', 'nil', 'null', 'of', 'override', 'package', 'private',
  'protected', 'pub', 'public', 'readonly', 'ref', 'return', 'satisfies', 'select', 'self',
  'static', 'struct', 'super', 'switch', 'then', 'this', 'throw', 'throws', 'trait', 'true',
  'try', 'type', 'typeof', 'undefined', 'unsafe', 'use', 'var', 'where', 'while', 'yield',
]);

const PY_KW = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'match', 'nonlocal', 'not', 'or', 'pass', 'raise',
  'return', 'self', 'try', 'while', 'with', 'yield',
]);

const SQL_KW = new Set([
  'add', 'all', 'alter', 'and', 'as', 'asc', 'between', 'by', 'case', 'cast', 'coalesce',
  'column', 'constraint', 'count', 'create', 'cross', 'database', 'default', 'delete', 'desc',
  'distinct', 'drop', 'else', 'end', 'exists', 'false', 'foreign', 'from', 'full', 'group',
  'having', 'if', 'in', 'index', 'inner', 'insert', 'into', 'is', 'join', 'key', 'left',
  'like', 'limit', 'not', 'null', 'offset', 'on', 'or', 'order', 'outer', 'primary',
  'references', 'replace', 'returning', 'right', 'select', 'set', 'table', 'then', 'true',
  'union', 'unique', 'update', 'using', 'values', 'view', 'when', 'where', 'with',
]);

const BUILTIN_TYPES = new Set([
  'any', 'bigint', 'bool', 'boolean', 'byte', 'char', 'dict', 'double', 'f32', 'f64', 'float',
  'i16', 'i32', 'i64', 'i8', 'int', 'isize', 'list', 'never', 'number', 'object', 'set',
  'str', 'string', 'symbol', 'tuple', 'u16', 'u32', 'u64', 'u8', 'unknown', 'usize', 'void',
]);

const CFAM_LANGS = new Set([
  'c', 'cc', 'cpp', 'cs', 'cxx', 'go', 'h', 'hpp', 'java', 'js', 'jsx', 'kt', 'mjs', 'cjs',
  'ps1', 'powershell', 'rs', 'rust', 'sh', 'bash', 'zsh', 'swift', 'ts', 'tsx',
]);

function emit(out: HighlightToken[], type: HighlightTokenType, text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === type && type === 'plain') {
    last.text += text;
    return;
  }
  out.push({ type, text });
}

function isIdentStart(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36;
}

function isIdentPart(code: number): boolean {
  return isIdentStart(code) || (code >= 48 && code <= 57);
}

function scanQuoted(src: string, start: number, quote: string, multiline: boolean): number {
  let i = start + quote.length;
  while (i < src.length) {
    if (src.charCodeAt(i) === 92) {
      i += 2;
      continue;
    }
    if (!multiline && src.charCodeAt(i) === 10) return i;
    if (src.startsWith(quote, i)) return i + quote.length;
    i += 1;
  }
  return src.length;
}

function tokenizeDiff(src: string, out: HighlightToken[]): void {
  let pos = 0;
  let lines = 0;
  while (pos < src.length) {
    if (lines >= MAX_HIGHLIGHT_LINES) {
      emit(out, 'plain', src.slice(pos));
      return;
    }
    const nl = src.indexOf('\n', pos);
    const lineEnd = nl === -1 ? src.length : nl;
    const line = src.slice(pos, lineEnd);
    lines += 1;
    if (line.startsWith('@@')) emit(out, 'fn', line);
    else if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') || line.startsWith('index ')) emit(out, 'cmt', line);
    else if (line.startsWith('+')) emit(out, 'add', line);
    else if (line.startsWith('-')) emit(out, 'del', line);
    else emit(out, 'plain', line);
    if (nl !== -1) emit(out, 'plain', '\n');
    pos = lineEnd + 1;
  }
}

function tokenizeMarkup(src: string, out: HighlightToken[]): void {
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      const next = end === -1 ? src.length : end + 3;
      emit(out, 'cmt', src.slice(i, next));
      i = next;
      continue;
    }
    if (src.charCodeAt(i) === 60 && i + 1 < src.length) {
      const c1 = src.charCodeAt(i + 1);
      if (c1 === 47 || c1 === 33 || isIdentStart(c1)) {
        let j = i + (c1 === 47 || c1 === 33 ? 2 : 1);
        emit(out, 'op', src.slice(i, j));
        const nameStart = j;
        while (j < src.length && (isIdentPart(src.charCodeAt(j)) || src.charCodeAt(j) === 45 || src.charCodeAt(j) === 58)) j += 1;
        emit(out, c1 === 33 ? 'cmt' : 'kw', src.slice(nameStart, j));
        while (j < src.length && src.charCodeAt(j) !== 62) {
          const ch = src[j] ?? '';
          if (ch === '"' || ch === "'") {
            const qEnd = scanQuoted(src, j, ch, true);
            emit(out, 'str', src.slice(j, qEnd));
            j = qEnd;
          } else if (isIdentStart(src.charCodeAt(j))) {
            const aStart = j;
            while (j < src.length && (isIdentPart(src.charCodeAt(j)) || src.charCodeAt(j) === 45 || src.charCodeAt(j) === 58)) j += 1;
            emit(out, 'key', src.slice(aStart, j));
          } else if (ch === '=' || ch === '/') {
            emit(out, 'op', ch);
            j += 1;
          } else {
            emit(out, 'plain', ch);
            j += 1;
          }
        }
        if (j < src.length && src.charCodeAt(j) === 62) {
          emit(out, 'op', '>');
          j += 1;
        }
        i = j;
        continue;
      }
    }
    const nextLt = src.indexOf('<', i + 1);
    const stop = nextLt === -1 ? src.length : nextLt;
    emit(out, 'plain', src.slice(i, stop));
    i = stop;
  }
}

function tokenizeConfig(src: string, isIni: boolean, out: HighlightToken[]): void {
  let pos = 0;
  let lines = 0;
  while (pos < src.length) {
    if (lines >= MAX_HIGHLIGHT_LINES) {
      emit(out, 'plain', src.slice(pos));
      return;
    }
    const nl = src.indexOf('\n', pos);
    const lineEnd = nl === -1 ? src.length : nl;
    const line = src.slice(pos, lineEnd);
    lines += 1;
    const trimmed = line.trimStart();
    const indent = line.slice(0, line.length - trimmed.length);
    if (indent) emit(out, 'plain', indent);
    if (trimmed.startsWith('#') || (isIni && trimmed.startsWith(';'))) {
      emit(out, 'cmt', trimmed);
    } else if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      emit(out, 'type', trimmed);
    } else {
      const m = /^(-[ \t]+)?([A-Za-z0-9_.-]+)([ \t]*[:=])(.*)$/.exec(trimmed);
      if (m) {
        if (m[1]) emit(out, 'op', m[1]);
        emit(out, 'key', m[2] ?? '');
        emit(out, 'op', m[3] ?? '');
        tokenizeCodeSlice(m[4] ?? '', 'json', out);
      } else {
        tokenizeCodeSlice(trimmed, 'json', out);
      }
    }
    if (nl !== -1) emit(out, 'plain', '\n');
    pos = lineEnd + 1;
  }
}

function tokenizeCodeSlice(src: string, mode: 'c' | 'py' | 'sql' | 'json' | 'css' | 'sh', out: HighlightToken[]): void {
  let i = 0;
  let lines = 0;
  while (i < src.length) {
    if (lines >= MAX_HIGHLIGHT_LINES) {
      emit(out, 'plain', src.slice(i));
      return;
    }
    const ch = src[i] ?? '';
    const code = src.charCodeAt(i);
    if (code === 10) {
      lines += 1;
      emit(out, 'plain', '\n');
      i += 1;
      continue;
    }
    if ((mode === 'c' || mode === 'json' || mode === 'css') && src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      const next = end === -1 ? src.length : end + 2;
      emit(out, 'cmt', src.slice(i, next));
      i = next;
      continue;
    }
    if (((mode === 'c' || mode === 'json' || mode === 'css') && src.startsWith('//', i)) ||
        ((mode === 'py' || mode === 'sh') && ch === '#') ||
        (mode === 'sql' && src.startsWith('--', i))) {
      const nl = src.indexOf('\n', i);
      const next = nl === -1 ? src.length : nl;
      emit(out, 'cmt', src.slice(i, next));
      i = next;
      continue;
    }
    if (mode === 'py' && (src.startsWith('"""', i) || src.startsWith("'''", i))) {
      const q = src.slice(i, i + 3);
      const next = scanQuoted(src, i, q, true);
      emit(out, 'str', src.slice(i, next));
      i = next;
      continue;
    }
    if (ch === '"' || ch === "'" || (mode === 'c' && ch === '`')) {
      const next = scanQuoted(src, i, ch, ch === '`');
      let k = next;
      while (mode === 'json' && k < src.length && (src.charCodeAt(k) === 32 || src.charCodeAt(k) === 9)) k += 1;
      const isJsonKey = mode === 'json' && src[k] === ':';
      emit(out, isJsonKey ? 'key' : 'str', src.slice(i, next));
      i = next;
      continue;
    }
    if ((code >= 48 && code <= 57) || (mode === 'css' && ch === '#' && /[0-9a-fA-F]/.test(src[i + 1] ?? ''))) {
      let j = i + 1;
      while (j < src.length && /[0-9a-fA-FxXoObBeE._%-]/.test(src[j] ?? '')) j += 1;
      emit(out, 'num', src.slice(i, j));
      i = j;
      continue;
    }
    if ((ch === '@' && isIdentStart(src.charCodeAt(i + 1))) || (mode === 'css' && (ch === '.' || ch === '-') && isIdentStart(src.charCodeAt(i + 1)))) {
      let j = i + 1;
      while (j < src.length && (isIdentPart(src.charCodeAt(j)) || src.charCodeAt(j) === 45)) j += 1;
      emit(out, ch === '@' && mode === 'css' ? 'kw' : ch === '-' ? 'key' : 'type', src.slice(i, j));
      i = j;
      continue;
    }
    if (isIdentStart(code)) {
      let j = i + 1;
      while (j < src.length && (isIdentPart(src.charCodeAt(j)) || (mode === 'css' && src.charCodeAt(j) === 45))) j += 1;
      const word = src.slice(i, j);
      let k = j;
      while (k < src.length && (src.charCodeAt(k) === 32 || src.charCodeAt(k) === 9)) k += 1;
      const nextCh = src[k] ?? '';
      if (mode === 'css') {
        emit(out, nextCh === '(' ? 'fn' : nextCh === ':' ? 'key' : 'type', word);
      } else if ((mode === 'sql' && SQL_KW.has(word.toLowerCase())) ||
                 (mode === 'py' && PY_KW.has(word)) ||
                 (mode === 'json' && (word === 'true' || word === 'false' || word === 'null')) ||
                 ((mode === 'c' || mode === 'sh') && CFAM_KW.has(word))) {
        emit(out, 'kw', word);
      } else if (BUILTIN_TYPES.has(word) || (code >= 65 && code <= 90)) {
        emit(out, 'type', word);
      } else if (nextCh === '(') {
        emit(out, 'fn', word);
      } else if (nextCh === ':' && src[k + 1] !== ':') {
        emit(out, 'key', word);
      } else {
        emit(out, 'plain', word);
      }
      i = j;
      continue;
    }
    if ('+-*/%=<>!&|^~?:;,.()[]{}'.includes(ch)) {
      emit(out, 'op', ch);
      i += 1;
      continue;
    }
    emit(out, 'plain', ch);
    i += 1;
  }
}

export function tokenizeCode(code: string, rawLang: string): HighlightToken[] {
  if (!code) return [];
  const lang = (rawLang.trim().toLowerCase().split(/\s+/)[0] ?? '').replace(/^language-/, '');
  const head = code.length > MAX_HIGHLIGHT_CHARS ? code.slice(0, MAX_HIGHLIGHT_CHARS) : code;
  const tail = code.length > MAX_HIGHLIGHT_CHARS ? code.slice(MAX_HIGHLIGHT_CHARS) : '';
  const out: HighlightToken[] = [];

  if (lang === 'diff' || lang === 'patch' || lang === 'git') {
    tokenizeDiff(head, out);
  } else if (lang === 'html' || lang === 'xml' || lang === 'svg') {
    tokenizeMarkup(head, out);
  } else if (lang === 'yaml' || lang === 'yml' || lang === 'toml' || lang === 'ini' || lang === 'env' || lang === 'dotenv' || lang === 'conf' || lang === 'properties') {
    tokenizeConfig(head, lang === 'ini' || lang === 'toml', out);
  } else if (lang === 'json' || lang === 'jsonc') {
    tokenizeCodeSlice(head, 'json', out);
  } else if (lang === 'css' || lang === 'scss' || lang === 'less') {
    tokenizeCodeSlice(head, 'css', out);
  } else if (lang === 'sql') {
    tokenizeCodeSlice(head, 'sql', out);
  } else if (lang === 'py' || lang === 'python') {
    tokenizeCodeSlice(head, 'py', out);
  } else if (lang === 'sh' || lang === 'bash' || lang === 'zsh' || lang === 'ps1' || lang === 'powershell') {
    tokenizeCodeSlice(head, 'sh', out);
  } else if (CFAM_LANGS.has(lang)) {
    tokenizeCodeSlice(head, 'c', out);
  } else {
    emit(out, 'plain', head);
  }

  if (tail) emit(out, 'plain', tail);
  return out;
}
