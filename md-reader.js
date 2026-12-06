// Obsidian Prism — Flagship Markdown & Artifact Reader + Image Lightbox Module
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!G) return;

  const PREFS_STORAGE_KEY = 'ag-prism:md-reader-prefs';
  const IMG_RE = /\.(png|jpe?g|webp|gif|bmp|svg)(?:$|[#?])/i;
  const MD_RE = /\.(md|markdown|txt)(?:$|[#?])/i;
  const SAFE_IMG_DATA_RE = /^data:image\/(?:png|jpe?g|webp|gif|bmp);base64,[A-Za-z0-9+/=\s]+$/i;
  const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  const MIME_MAP = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
  };

  const UI_COPY = {
    en: {
      outline: 'Outline',
      search: 'Search',
      searchTip: 'Find in document (Ctrl+F)',
      searchPlaceholder: 'Find in document…',
      source: 'Source',
      sourceTip: 'Toggle raw Markdown',
      typoTip: 'Reading appearance',
      copy: 'Copy',
      copyDocTip: 'Copy Markdown',
      copied: 'Copied',
      copyHexTip: 'Click to copy color',
      copyImage: 'Copy image',
      side: 'Side',
      sideTip: 'Open in side panel',
      grid: 'Grid',
      slides: 'Slides',
      wrap: 'Wrap',
      minRead: 'min read',
      words: 'words',
      images: 'images',
      size: 'Size',
      width: 'Width',
      font: 'Font',
      narrow: 'Narrow',
      defaultW: 'Default',
      wide: 'Wide',
      fontSans: 'Sans',
      fontSerif: 'Serif',
      fontMono: 'Mono',
      back: 'Back',
      forward: 'Forward',
      expand: 'Expand',
      restore: 'Restore width',
      close: 'Close (Esc)',
      prev: 'Previous',
      next: 'Next',
      fit: 'Fit',
      fitTip: 'Reset zoom (0)',
      pxTip: 'Pixelated rendering',
      loading: 'Loading…',
      loadFail: 'Failed to load markdown',
      imgLoadFail: 'Failed to load image',
      imgRenderFail: 'Failed to render image',
      details: 'Details',
      linkSection: 'Link to section',
      lines: (n) => `${n} ${n === 1 ? 'line' : 'lines'}`,
      alerts: {
        NOTE: 'Note',
        TIP: 'Tip',
        IMPORTANT: 'Important',
        WARNING: 'Warning',
        CAUTION: 'Caution',
      },
    },
    ru: {
      outline: 'Содержание',
      search: 'Поиск',
      searchTip: 'Поиск по документу (Ctrl+F)',
      searchPlaceholder: 'Найти в документе…',
      source: 'Исходник',
      sourceTip: 'Показать исходный Markdown',
      typoTip: 'Параметры чтения',
      copy: 'Копировать',
      copyDocTip: 'Скопировать Markdown',
      copied: 'Скопировано',
      copyHexTip: 'Нажмите, чтобы скопировать цвет',
      copyImage: 'Скопировать картинку',
      side: 'Панель',
      sideTip: 'Открыть в боковой панели',
      grid: 'Сетка',
      slides: 'Слайды',
      wrap: 'Перенос',
      minRead: 'мин чтения',
      minShort: 'мин',
      words: 'слов',
      images: 'фото',
      size: 'Размер',
      width: 'Ширина',
      font: 'Шрифт',
      narrow: 'Узко',
      defaultW: 'Норма',
      wide: 'Широко',
      fontSans: 'Обычный',
      fontSerif: 'Антиква',
      fontMono: 'Моно',
      back: 'Назад',
      forward: 'Вперёд',
      expand: 'На весь экран',
      restore: 'Обычная ширина',
      close: 'Закрыть (Esc)',
      prev: 'Назад',
      next: 'Вперёд',
      fit: 'Вписать',
      fitTip: 'Сбросить масштаб (0)',
      pxTip: 'Пиксельный режим',
      loading: 'Загрузка…',
      loadFail: 'Не удалось загрузить документ',
      imgLoadFail: 'Не удалось загрузить изображение',
      imgRenderFail: 'Ошибка отображения изображения',
      details: 'Подробнее',
      linkSection: 'Ссылка на раздел',
      lines: (n) => `${n} стр.`,
      alerts: {
        NOTE: 'Заметка',
        TIP: 'Совет',
        IMPORTANT: 'Важно',
        WARNING: 'Внимание',
        CAUTION: 'Осторожно',
      },
    },
  };

  function normLang(lang) {
    return /^ru\b/i.test(String(lang || '').trim()) ? 'ru' : 'en';
  }

  function getUi(lang) {
    return UI_COPY[normLang(lang)] || UI_COPY.en;
  }

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const escAttr = escHtml;

  function fmtNum(n, lang) {
    const str = String(Math.max(0, Math.trunc(Number(n) || 0)));
    const sep = normLang(lang) === 'ru' ? ' ' : ',';
    return str.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  }

  function formatStatsText(readMins, wordCount, imageCount, lang) {
    const code = normLang(lang);
    const ui = getUi(code);
    const mins = Math.max(1, Number(readMins) || 1);
    const minUnit = code === 'ru' ? ui.minShort || ui.minRead : ui.minRead;
    if (imageCount > 0 && wordCount < 80) {
      return `${mins} ${minUnit} · ${fmtNum(imageCount, code)} ${ui.images}`;
    }
    if (imageCount > 0) {
      return `${mins} ${minUnit} · ${fmtNum(wordCount, code)} ${ui.words} · ${fmtNum(imageCount, code)} ${ui.images}`;
    }
    return `${mins} ${minUnit} · ${fmtNum(wordCount, code)} ${ui.words}`;
  }

  // ── Inline SVG Icons (Crisp 12px / 14px / 16px vector strokes) ─────────────
  const CHECK_SVG =
    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.2 5 8.7 9.5 3.5"/></svg>';
  const FILE_SVG =
    '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2H4.5A1.5 1.5 0 0 0 3 3.5v9A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5V5.5L9.5 2z"/><path d="M9.5 2v3.5H13"/></svg>';
  const CAR_PREV_SVG =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>';
  const CAR_NEXT_SVG =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
  const DOC_ICON_SVG =
    '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 1.75H4.25c-.69 0-1.25.56-1.25 1.25v10c0 .69.56 1.25 1.25 1.25h7.5c.69 0 1.25-.56 1.25-1.25V5.25L9.5 1.75z"/><path d="M9.25 1.75v3.75H13"/><path d="M5.5 8.25h5M5.5 11h3.5"/></svg>';
  const TOC_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M2.5 8h7.5M2.5 12h9.5"/></svg>';
  const FIND_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="m10.25 10.25 3.25 3.25"/></svg>';
  const EXPAND_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5 9.25 6.75M2.5 13.5l4.25-4.25"/></svg>';
  const COLLAPSE_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 6H10V2.5M2.5 10H6v3.5M10 6l4-4M6 10l-4 4"/></svg>';
  const BACK_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>';
  const FWD_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';
  const UP_ICON_SVG =
    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5"/></svg>';
  const DOWN_ICON_SVG =
    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>';
  const CLOSE_ICON_SVG =
    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5"/></svg>';

  function alertSvg(type) {
    switch (type) {
      case 'TIP':
        return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 12.5h4M6.5 14.25h3M8 2a4.25 4.25 0 0 0-2.4 7.75c.45.32.75.82.82 1.37h3.16c.07-.55.37-1.05.82-1.37A4.25 4.25 0 0 0 8 2z"/></svg>';
      case 'IMPORTANT':
        return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3.5A1.5 1.5 0 0 1 4.5 2h7A1.5 1.5 0 0 1 13 3.5v6A1.5 1.5 0 0 1 11.5 11H6l-3 2.75V3.5z"/><path d="M8 5v2.5M8 9.25h.01"/></svg>';
      case 'WARNING':
        return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.25 1.75 13.25h12.5L8 2.25z"/><path d="M8 6.25v3M8 11.25h.01"/></svg>';
      case 'CAUTION':
        return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.4 2h5.2L14 5.4v5.2L10.6 14H5.4L2 10.6V5.4L5.4 2z"/><path d="M8 5.25v3.25M8 10.75h.01"/></svg>';
      default:
        return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 7.25v3.75M8 4.85h.01"/></svg>';
    }
  }

  function alertLabel(type, lang) {
    const alerts = getUi(lang).alerts;
    return alerts[type] || alerts.NOTE;
  }

  // ── Built-in Zero-Dependency XSS-Safe Syntax Highlighter ───────────────────
  const CFAMILY_KW = new Set([
    'abstract', 'as', 'async', 'auto', 'await', 'break', 'case', 'catch', 'chan', 'class',
    'companion', 'const', 'constexpr', 'continue', 'crate', 'data', 'debugger', 'default',
    'defer', 'delete', 'do', 'dyn', 'else', 'enum', 'export', 'extends', 'extern',
    'fallthrough', 'false', 'final', 'finally', 'fn', 'for', 'from', 'func', 'function',
    'go', 'goto', 'if', 'impl', 'implements', 'import', 'in', 'inline', 'instanceof',
    'interface', 'internal', 'let', 'loop', 'map', 'match', 'mod', 'module', 'move', 'mut',
    'namespace', 'new', 'nil', 'noexcept', 'null', 'nullptr', 'of', 'out', 'override',
    'package', 'params', 'private', 'protected', 'pub', 'public', 'range', 'readonly',
    'ref', 'register', 'return', 'Satisfies', 'satisfies', 'sealed', 'select', 'self',
    'Self', 'sizeof', 'static', 'struct', 'super', 'suspend', 'switch', 'template', 'this',
    'throw', 'throws', 'trait', 'true', 'try', 'type', 'typeof', 'typename', 'undefined',
    'union', 'unsafe', 'use', 'using', 'val', 'var', 'virtual', 'void', 'volatile', 'when',
    'where', 'while', 'with', 'yield',
  ]);

  const CFAMILY_TY = new Set([
    'any', 'Arc', 'Array', 'bigint', 'bool', 'boolean', 'Box', 'byte', 'char', 'Date',
    'double', 'error', 'Error', 'f32', 'f64', 'float', 'i8', 'i16', 'i32', 'i64', 'i128',
    'Infinity', 'int', 'int8', 'int16', 'int32', 'int64', 'isize', 'long', 'Map', 'NaN',
    'never', 'number', 'Object', 'object', 'Option', 'Partial', 'Promise', 'Rc', 'Readonly',
    'Record', 'RegExp', 'Result', 'rune', 'Set', 'short', 'str', 'String', 'string',
    'symbol', 'u8', 'u16', 'u32', 'u64', 'u128', 'uint', 'uint8', 'uint16', 'uint32',
    'uint64', 'uintptr', 'unknown', 'usize', 'Vec', 'WeakMap', 'WeakSet',
  ]);

  const PY_KW = new Set([
    'and', 'as', 'assert', 'async', 'await', 'break', 'case', 'class', 'cls', 'continue',
    'def', 'del', 'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global',
    'if', 'import', 'in', 'is', 'lambda', 'match', 'None', 'nonlocal', 'not', 'or', 'pass',
    'raise', 'return', 'self', 'True', 'try', 'while', 'with', 'yield',
  ]);

  const PY_TY = new Set([
    'Any', 'bool', 'bytes', 'Callable', 'dict', 'Dict', 'Exception', 'float', 'frozenset',
    'int', 'Iterable', 'Iterator', 'list', 'List', 'Mapping', 'object', 'Optional',
    'Sequence', 'set', 'Set', 'str', 'tuple', 'Tuple', 'Type', 'Union',
  ]);

  const SH_KW = new Set([
    'break', 'case', 'catch', 'cd', 'continue', 'declare', 'do', 'done', 'echo', 'elif',
    'else', 'esac', 'eval', 'exec', 'exit', 'export', 'false', 'fi', 'finally', 'for',
    'foreach', 'function', 'if', 'in', 'local', 'param', 'printf', 'read', 'readonly',
    'return', 'select', 'set', 'shift', 'source', 'sudo', 'switch', 'then', 'trap', 'true',
    'try', 'unset', 'until', 'while',
  ]);

  const SQL_KW = new Set([
    'ADD', 'ALL', 'ALTER', 'AND', 'AS', 'ASC', 'BEGIN', 'BETWEEN', 'BY', 'CASCADE', 'CASE',
    'CHECK', 'COALESCE', 'COMMIT', 'CONSTRAINT', 'COUNT', 'CREATE', 'CROSS', 'DATABASE',
    'DEFAULT', 'DELETE', 'DESC', 'DISTINCT', 'DROP', 'ELSE', 'END', 'EXISTS', 'EXPLAIN',
    'FALSE', 'FETCH', 'FILTER', 'FIRST', 'FOREIGN', 'FROM', 'FULL', 'FUNCTION', 'GRANT',
    'GROUP', 'HAVING', 'IF', 'ILIKE', 'IN', 'INDEX', 'INNER', 'INSERT', 'INTERSECT', 'INTO',
    'IS', 'JOIN', 'KEY', 'LATERAL', 'LEFT', 'LIKE', 'LIMIT', 'MATERIALIZED', 'NOT', 'NULL',
    'OFFSET', 'ON', 'ONLY', 'OR', 'ORDER', 'OUTER', 'OVER', 'PARTITION', 'PRIMARY',
    'PROCEDURE', 'REFERENCES', 'REPLACE', 'RETURNING', 'REVOKE', 'RIGHT', 'ROLLBACK',
    'ROW', 'ROWS', 'SCHEMA', 'SELECT', 'SET', 'TABLE', 'TEMP', 'TEMPORARY', 'THEN', 'TO',
    'TRANSACTION', 'TRIGGER', 'TRUE', 'TRUNCATE', 'UNION', 'UNIQUE', 'UPDATE', 'USING',
    'VALUES', 'VIEW', 'WHEN', 'WHERE', 'WINDOW', 'WITH',
  ]);

  const SQL_TY = new Set([
    'BIGINT', 'BIGSERIAL', 'BLOB', 'BOOL', 'BOOLEAN', 'BYTEA', 'CHAR', 'CHARACTER', 'DATE',
    'DATETIME', 'DECIMAL', 'DOUBLE', 'ENUM', 'FLOAT', 'INT', 'INTEGER', 'INTERVAL', 'JSON',
    'JSONB', 'MONEY', 'NUMERIC', 'REAL', 'SERIAL', 'SMALLINT', 'TEXT', 'TIME', 'TIMESTAMP',
    'TIMESTAMPTZ', 'UUID', 'VARCHAR', 'XML',
  ]);

  function tok(cls, rawSlice) {
    return `<span class="ag-tok-${cls}">${escHtml(rawSlice)}</span>`;
  }

  function scanWithRegex(src, re, onMatch) {
    let out = '';
    let last = 0;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (m.index > last) out += escHtml(src.slice(last, m.index));
      const chunk = m[0];
      if (!chunk) {
        re.lastIndex = m.index + 1;
        continue;
      }
      out += onMatch(m);
      last = m.index + chunk.length;
    }
    if (last < src.length) out += escHtml(src.slice(last));
    return out;
  }

  function highlightHtmlTagInner(tagRaw) {
    const m = /^(<\/?)([A-Za-z][A-Za-z0-9:._-]*)([\s\S]*?)(\/?>)$/.exec(tagRaw);
    if (!m) return escHtml(tagRaw);
    const [, openBr, tagName, attrsRaw, closeBr] = m;
    const attrRe = /([A-Za-z_:][A-Za-z0-9:._-]*)(\s*=\s*)("(?:[^"]*)"|'(?:[^']*)'|[^\s"'=<>`]+)|([A-Za-z_:][A-Za-z0-9:._-]*)/g;
    const attrsHtml = scanWithRegex(attrsRaw, attrRe, (am) => {
      if (am[1]) {
        return tok('prop', am[1]) + tok('op', am[2]) + tok('str', am[3]);
      }
      return tok('prop', am[4]);
    });
    return tok('op', openBr) + tok('ty', tagName) + attrsHtml + tok('op', closeBr);
  }

  function highlightCode(code, lang) {
    const raw = String(code ?? '').replace(/\r\n/g, '\n');
    if (!raw) return '';
    const l = String(lang || '').trim().toLowerCase().replace(/^language-/, '');

    if (!l || l === 'text' || l === 'txt' || l === 'plain' || l === 'plaintext') {
      return escHtml(raw);
    }

    // Diff / Patch
    if (l === 'diff' || l === 'patch' || l === 'udiff') {
      return raw
        .split('\n')
        .map((ln) => {
          if (/^(?:@@.*@@|diff --git |index [0-9a-f]+\.\.|===|\*\*\* )/.test(ln)) return tok('hdr', ln);
          if (/^\+/.test(ln)) return tok('add', ln);
          if (/^-/.test(ln)) return tok('del', ln);
          return escHtml(ln);
        })
        .join('\n');
    }

    // JSON / JSONC / JSONL
    if (l === 'json' || l === 'jsonc' || l === 'jsonl' || l === 'json5') {
      const jsonRe = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\[\s\S]|[^"\\\n])*")(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g;
      return scanWithRegex(raw, jsonRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[2]) return m[3] ? tok('prop', m[2]) + tok('op', m[3]) : tok('str', m[2]);
        if (m[4]) return tok('kw', m[4]);
        if (m[5]) return tok('num', m[5]);
        return escHtml(m[0]);
      });
    }

    // YAML / TOML / INI / ENV
    if (l === 'yaml' || l === 'yml' || l === 'toml' || l === 'ini' || l === 'conf' || l === 'env' || l === 'dotenv') {
      const yamlRe = /(#[^\n]*)|^([ \t]*(?:-\s+)?)([A-Za-z0-9_./-]+|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')([ \t]*:(?=[ \t\n]|$)|[ \t]*=)|("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')|\b(true|false|null|yes|no|on|off)\b|(-?\b0x[0-9a-fA-F]+\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/gim;
      return scanWithRegex(raw, yamlRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[3] && m[4]) return escHtml(m[2] || '') + tok('prop', m[3]) + tok('op', m[4]);
        if (m[5]) return tok('str', m[5]);
        if (m[6]) return tok('kw', m[6]);
        if (m[7]) return tok('num', m[7]);
        return escHtml(m[0]);
      });
    }

    // HTML / XML / SVG / Vue / Svelte
    if (l === 'html' || l === 'htm' || l === 'xml' || l === 'svg' || l === 'vue' || l === 'svelte' || l === 'xhtml') {
      const xmlRe = /(<!--[\s\S]*?-->)|(<!DOCTYPE[^>]*>)|(<\/?[A-Za-z][A-Za-z0-9:._-]*(?:\s+[^<>]*?)?\/?>)|(&[a-zA-Z0-9#]+;)/gi;
      return scanWithRegex(raw, xmlRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[2]) return tok('hdr', m[2]);
        if (m[3]) return highlightHtmlTagInner(m[3]);
        if (m[4]) return tok('num', m[4]);
        return escHtml(m[0]);
      });
    }

    // CSS / SCSS / LESS
    if (l === 'css' || l === 'scss' || l === 'sass' || l === 'less') {
      const cssRe = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|("(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')|(@[a-zA-Z-]+)|(--[a-zA-Z0-9_-]+)|([a-zA-Z-]+)(\s*:)|(#[0-9a-fA-F]{3,8}\b|-?(?:\d+\.?\d*|\.\d+)(?:px|em|rem|vh|vw|vmin|vmax|%|deg|rad|turn|s|ms|fr|ch|ex|dpi|dppx)?\b)|([a-zA-Z_-][a-zA-Z0-9_-]*)(?=\()|(\.[a-zA-Z_-][a-zA-Z0-9_-]*)/g;
      return scanWithRegex(raw, cssRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[2]) return tok('str', m[2]);
        if (m[3]) return tok('kw', m[3]);
        if (m[4]) return tok('prop', m[4]);
        if (m[5] && m[6]) return tok('prop', m[5]) + tok('op', m[6]);
        if (m[7]) return tok('num', m[7]);
        if (m[8]) return tok('fn', m[8]);
        if (m[9]) return tok('ty', m[9]);
        return escHtml(m[0]);
      });
    }

    // Bash / Shell / PowerShell
    if (
      l === 'sh' || l === 'bash' || l === 'zsh' || l === 'shell' || l === 'console' ||
      l === 'ps1' || l === 'pwsh' || l === 'powershell' || l === 'bat' || l === 'cmd'
    ) {
      const shRe = /(#[^\n]*)|("(?:\\[\s\S]|[^"\\])*"|'[^']*'|`(?:\\[\s\S]|[^`\\])*`)|(\$\{[^}\n]+\}|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9?#@*!$-])|((?:^|\s))(--?[A-Za-z][A-Za-z0-9_-]*)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_][A-Za-z0-9_-]*\b)/gm;
      return scanWithRegex(raw, shRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[2]) return tok('str', m[2]);
        if (m[3]) {
          const low = m[3].toLowerCase();
          if (low === '$true' || low === '$false' || low === '$null') return tok('kw', m[3]);
          return tok('prop', m[3]);
        }
        if (m[5]) return escHtml(m[4] || '') + tok('ty', m[5]);
        if (m[6]) return tok('num', m[6]);
        if (m[7]) return SH_KW.has(m[7]) ? tok('kw', m[7]) : escHtml(m[7]);
        return escHtml(m[0]);
      });
    }

    // SQL
    if (l === 'sql' || l === 'postgres' || l === 'postgresql' || l === 'mysql' || l === 'sqlite' || l === 'plsql') {
      const sqlRe = /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:''|\\.|[^'])*'|"(?:\\.|[^"\\])*")|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_][A-Za-z0-9_]*\b)(\s*\()?/g;
      return scanWithRegex(raw, sqlRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[2]) return tok('str', m[2]);
        if (m[3]) return tok('num', m[3]);
        if (m[4]) {
          const up = m[4].toUpperCase();
          if (SQL_KW.has(up)) return tok('kw', m[4]) + escHtml(m[5] || '');
          if (SQL_TY.has(up)) return tok('ty', m[4]) + escHtml(m[5] || '');
          if (m[5]) return tok('fn', m[4]) + escHtml(m[5]);
          return escHtml(m[0]);
        }
        return escHtml(m[0]);
      });
    }

    // Python
    if (l === 'py' || l === 'python' || l === 'py3' || l === 'starlark' || l === 'bzl') {
      const pyRe = /(#[^\n]*)|([rfbuRFBU]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'))|(@[A-Za-z_][A-Za-z0-9_.]*)|(\b0[xXbBoO][0-9a-fA-F_]+\b|\b\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?[\d_]+)?j?\b)|(\b[A-Za-z_][A-Za-z0-9_]*\b)(\s*\()?/g;
      return scanWithRegex(raw, pyRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[2]) return tok('str', m[2]);
        if (m[3]) return tok('fn', m[3]);
        if (m[4]) return tok('num', m[4]);
        if (m[5]) {
          const id = m[5];
          const callParen = m[6] || '';
          if (PY_KW.has(id)) return tok('kw', id) + escHtml(callParen);
          if (PY_TY.has(id) || /^[A-Z][A-Za-z0-9_]*$/.test(id)) return tok('ty', id) + escHtml(callParen);
          if (callParen) return tok('fn', id) + escHtml(callParen);
          return escHtml(m[0]);
        }
        return escHtml(m[0]);
      });
    }

    // C-family / JS / TS / JSX / TSX / Java / Kotlin / C / C++ / C# / Go / Rust / Swift / General
    const isRust = l === 'rs' || l === 'rust';
    const isJsx = l === 'jsx' || l === 'tsx';
    const cRe = isRust
      ? /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(#!?\[[^\]]*\])|(b?"(?:\\[\s\S]|[^"\\])*"|r#*".*?"#*|'(?:\\.|[^'\\\n])')|('[a-zA-Z_][a-zA-Z0-9_]*)|(\b0[xXbBoO][0-9a-fA-F_]+(?:u8|u16|u32|u64|u128|usize|i8|i16|i32|i64|i128|isize)?\b|\b\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?[\d_]+)?(?:f32|f64|u8|u16|u32|u64|usize|i32|i64|isize)?\b)|(\b[a-z_][a-z0-9_]*!)|(\b[A-Za-z_][A-Za-z0-9_]*\b)(\s*\(|\s*:(?!:))?|([=<>!+\-*/%&|^~?]+|::|->|=>)/g
      : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(^[\t ]*#[a-zA-Z_][a-zA-Z0-9_]*[^\n]*)|(`(?:\\[\s\S]|[^`\\])*`|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')|(@[A-Za-z_$][A-Za-z0-9_$.]*)|(\b0[xXbBoO][0-9a-fA-F_]+n?\b|\b\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?[\d_]+)?[fFdDlLuUnm]?\b)|(<\/?[A-Z][A-Za-z0-9.]*)|(\b[A-Za-z_$][A-Za-z0-9_$]*\b)(\s*\(|\s*:(?!:))?|([=<>!+\-*/%&|^~?]+|=>|->)/gm;

    if (isRust) {
      return scanWithRegex(raw, cRe, (m) => {
        if (m[1]) return tok('cm', m[1]);
        if (m[2]) return tok('hdr', m[2]);
        if (m[3]) return tok('str', m[3]);
        if (m[4]) return tok('ty', m[4]);
        if (m[5]) return tok('num', m[5]);
        if (m[6]) return tok('fn', m[6]);
        if (m[7]) {
          const id = m[7];
          const tail = m[8] || '';
          if (CFAMILY_KW.has(id)) return tok('kw', id) + escHtml(tail);
          if (CFAMILY_TY.has(id) || /^[A-Z][A-Za-z0-9_]*$/.test(id)) return tok('ty', id) + escHtml(tail);
          if (tail.includes('(')) return tok('fn', id) + escHtml(tail);
          if (tail.includes(':')) return tok('prop', id) + tok('op', tail);
          return escHtml(m[0]);
        }
        if (m[9]) return tok('op', m[9]);
        return escHtml(m[0]);
      });
    }

    return scanWithRegex(raw, cRe, (m) => {
      if (m[1]) return tok('cm', m[1]);
      if (m[2]) return tok('hdr', m[2]);
      if (m[3]) return tok('str', m[3]);
      if (m[4]) return tok('fn', m[4]);
      if (m[5]) return tok('num', m[5]);
      if (m[6]) return isJsx ? tok('ty', m[6]) : escHtml(m[6]);
      if (m[7]) {
        const id = m[7];
        const tail = m[8] || '';
        if (CFAMILY_KW.has(id)) return tok('kw', id) + escHtml(tail);
        if (CFAMILY_TY.has(id) || /^[A-Z][A-Za-z0-9_]*$/.test(id)) return tok('ty', id) + escHtml(tail);
        if (tail.includes('(')) return tok('fn', id) + escHtml(tail);
        if (tail.includes(':')) return tok('prop', id) + tok('op', tail);
        return escHtml(m[0]);
      }
      if (m[9]) return tok('op', m[9]);
      return escHtml(m[0]);
    });
  }

  // ── Safe URL & Link Helpers ────────────────────────────────────────────────
  function isSafeMdHref(cleanHref) {
    if (!cleanHref || /[\x00-\x1f]/.test(cleanHref)) return false;
    if (cleanHref.startsWith('#')) return true;
    if (/^(?:https?:\/\/|mailto:|file:\/\/|[a-zA-Z]:[\\/]|\\\\)/i.test(cleanHref)) return true;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(cleanHref)) return false;
    return true;
  }

  function isSafeImgSrc(rawSrc) {
    const s = String(rawSrc || '').trim();
    if (!s || /[\x00-\x1f]/.test(s)) return false;
    if (/^data:/i.test(s)) return SAFE_IMG_DATA_RE.test(s);
    if (/^(?:https?:\/\/|file:\/\/|[a-zA-Z]:[\\/]|\\\\)/i.test(s)) return true;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(s)) return false;
    return true;
  }

  function isLocalFileLink(href) {
    if (!href || href.startsWith('#')) return false;
    if (/^(?:https?:\/\/|mailto:)/i.test(href)) return false;
    if (/^(?:file:\/\/|[a-zA-Z]:[\\/]|\\\\|\.{1,2}[\\/]|\/)/i.test(href)) return true;
    return !/^[a-z][a-z0-9+.-]*:/i.test(href);
  }

  function extractLineRangeBadge(href) {
    const hashMatch = /#L(\d+)(?:-L?(\d+))?$/i.exec(href);
    if (hashMatch) {
      const start = Number(hashMatch[1]);
      const end = hashMatch[2] ? Number(hashMatch[2]) : null;
      return {
        badge: end ? `L${start}-L${end}` : `L${start}`,
        lineStart: start,
        lineEnd: end,
        cleanHref: href.slice(0, hashMatch.index),
      };
    }
    if (!/^file:\/\//i.test(href)) {
      const colonMatch = /:(\d+)(?:-(\d+))?$/.exec(href);
      if (colonMatch) {
        const start = Number(colonMatch[1]);
        const end = colonMatch[2] ? Number(colonMatch[2]) : null;
        return {
          badge: end ? `L${start}-L${end}` : `L${start}`,
          lineStart: start,
          lineEnd: end,
          cleanHref: href.slice(0, colonMatch.index),
        };
      }
    }
    return { badge: '', lineStart: null, lineEnd: null, cleanHref: href };
  }

  function stripMarkdownPlain(raw) {
    return String(raw || '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`+([^`]+)`+/g, '$1')
      .replace(/<\/?kbd>/gi, '')
      .replace(/(\*\*|__|~~|\*|_)/g, '')
      .replace(/\\([\\`*_{}[\]()#+\-.!|$~])/g, '$1')
      .trim();
  }

  function countWordsInText(plain) {
    if (!plain) return 0;
    const matches = String(plain).match(/[\p{L}\p{N}_'-]+/gu);
    return matches ? matches.length : 0;
  }

  // ── Rich Inline Markdown Formatter ─────────────────────────────────────────
  function renderInlineMd(raw, state) {
    const ui = getUi(state?.lang);
    let s = String(raw ?? '').replace(/\x00/g, '');
    if (!s) return '';

    const escapes = [];
    const stashed = [];
    const stashEsc = (ch) => {
      escapes.push(escHtml(ch));
      return `\x00E${escapes.length - 1}\x00`;
    };
    const stashHtml = (html) => {
      stashed.push(html);
      return `\x00C${stashed.length - 1}\x00`;
    };

    // 1. Inline code (`...` or ``...``) + automatic CSS hex color swatch
    //    Runs before backslash escapes so backslashes inside code spans remain literal.
    if (s.includes('`')) {
      let out = '';
      let i = 0;
      while (i < s.length) {
        if (s[i] === '\\' && (s[i + 1] === '\\' || s[i + 1] === '`')) {
          out += s.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (s[i] !== '`') {
          out += s[i++];
          continue;
        }
        let ticksLen = 0;
        while (i + ticksLen < s.length && s[i + ticksLen] === '`') ticksLen++;
        let j = i + ticksLen;
        let closeAt = -1;
        while (j < s.length) {
          if (s[j] !== '`') {
            j++;
            continue;
          }
          let closeLen = 0;
          while (j + closeLen < s.length && s[j + closeLen] === '`') closeLen++;
          if (closeLen === ticksLen) {
            closeAt = j;
            break;
          }
          j += closeLen;
        }
        if (closeAt === -1) {
          out += s.slice(i, i + ticksLen);
          i += ticksLen;
          continue;
        }
        let codeTxt = s.slice(i + ticksLen, closeAt);
        if (codeTxt.length >= 2 && codeTxt.startsWith(' ') && codeTxt.endsWith(' ') && codeTxt.trim()) {
          codeTxt = codeTxt.slice(1, -1);
        }
        const trimmed = codeTxt.trim();
        out += HEX_COLOR_RE.test(trimmed)
          ? stashHtml(
              `<code class="ag-md-color" data-md-copy-hex="${escAttr(trimmed)}" title="${escAttr(ui.copyHexTip)}"><span class="ag-md-swatch" style="background-color:${escAttr(trimmed)}"></span>${escHtml(trimmed)}</code>`
            )
          : stashHtml(`<code>${escHtml(codeTxt)}</code>`);
        i = closeAt + ticksLen;
      }
      s = out;
    }

    // 2. Backslash escapes (\$ \| \* \_ \` \~ \[ \] \\)
    s = s.replace(/\\([\\`*_{}[\]()#+\-.!|$~<>])/g, (_, ch) => stashEsc(ch));

    // 3. Safe inline <kbd>...</kbd> and <br>
    s = s.replace(/<\s*kbd\s*>([^<\n]{1,64})<\s*\/\s*kbd\s*>/gi, (_, inner) =>
      stashHtml(`<kbd>${escHtml(inner.trim())}</kbd>`)
    );
    s = s.replace(/<\s*br\s*\/?\s*>/gi, () => stashHtml('<br />'));

    // 4. Inline math $...$ (Pandoc boundary rules so $10 and $20 never match)
    s = s.replace(/(^|[^$\\])\$(?!\s)([^$\n]+?)(?<!\s)\$(?![0-9])/g, (_, pre, expr) =>
      pre + stashHtml(`<span class="ag-md-math">${escHtml(expr)}</span>`)
    );

    // 5. Inline images ![alt](src "title")
    s = s.replace(/!\[([^\]]*)\]\(((?:[^()\s]+|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/g, (_, alt, src) => {
      const cleanSrc = src.trim();
      const cleanAlt = stripMarkdownPlain(alt);
      if (!isSafeImgSrc(cleanSrc)) return escHtml(cleanAlt);
      if (state) state.imageCount++;
      return stashHtml(`<img data-ag-md-img="${escAttr(cleanSrc)}" alt="${escAttr(cleanAlt)}" />`);
    });

    // 6. Markdown links [label](href "title")
    s = s.replace(/\[([^\]]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/g, (_, labelRaw, hrefRaw) => {
      const cleanHref = hrefRaw.trim();
      const formatLabel = (lbl) => {
        let e = escHtml(lbl);
        e = e.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
        e = e.replace(/\*([^*\n]+?)\*/g, '<em>$1</em>');
        return e;
      };
      if (!isSafeMdHref(cleanHref)) return formatLabel(labelRaw);
      if (cleanHref.startsWith('#')) {
        const targetId = cleanHref.slice(1);
        return stashHtml(
          `<a href="${escAttr(cleanHref)}" data-md-anchor="${escAttr(targetId)}">${formatLabel(labelRaw)}</a>`
        );
      }
      if (isLocalFileLink(cleanHref)) {
        const { badge } = extractLineRangeBadge(cleanHref);
        let cleanLabel = labelRaw.trim();
        if (badge && cleanLabel.endsWith(`#${badge}`)) {
          cleanLabel = cleanLabel.slice(0, -(badge.length + 1)) || cleanLabel;
        }
        return stashHtml(
          `<a href="#" class="ag-md-file-link" data-ag-md-link="${escAttr(cleanHref)}" rel="noopener noreferrer">${FILE_SVG}<span>${formatLabel(cleanLabel)}</span>${badge ? `<span class="ag-md-line-badge">${escHtml(badge)}</span>` : ''}</a>`
        );
      }
      return stashHtml(
        `<a href="#" data-ag-md-link="${escAttr(cleanHref)}" rel="noopener noreferrer">${formatLabel(labelRaw)}</a>`
      );
    });

    // 7. Auto-link bare https:// and http:// URLs
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>"'`\x00]+)/gi, (_, lead, rawUrl) => {
      let url = rawUrl;
      let trail = '';
      const trailM = /[.,;:!?)]+$/.exec(url);
      if (trailM) {
        let cut = trailM[0];
        if (cut.includes(')') && (url.slice(0, -cut.length).match(/\(/g) || []).length > (url.slice(0, -cut.length).match(/\)/g) || []).length) {
          const idx = cut.indexOf(')');
          cut = cut.slice(idx + 1);
        }
        if (cut) {
          url = url.slice(0, -cut.length);
          trail = cut;
        }
      }
      if (!isSafeMdHref(url)) return lead + escHtml(rawUrl);
      return lead + stashHtml(`<a href="#" data-ag-md-link="${escAttr(url)}" rel="noopener noreferrer">${escHtml(url)}</a>`) + escHtml(trail);
    });

    // 8. Escape all remaining text
    s = escHtml(s);

    // 9. Strong, Strikethrough, Emphasis (preserving snake_case identifiers)
    s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\p{L}\p{N}_])__([^_\n]+?)__(?=[^\p{L}\p{N}_]|$)/gu, '$1<strong>$2</strong>');
    s = s.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\p{L}\p{N}_])_([^_\n]+?)_(?=[^\p{L}\p{N}_]|$)/gu, '$1<em>$2</em>');

    // 10. Unstash inline tokens & backslash escapes
    for (let pass = 0; pass < 4 && s.includes('\x00C'); pass++) {
      s = s.replace(/\x00C(\d+)\x00/g, (_, idx) => stashed[Number(idx)] || '');
    }
    if (s.includes('\x00E')) {
      s = s.replace(/\x00E(\d+)\x00/g, (_, idx) => escapes[Number(idx)] || '');
    }
    return s;
  }

  // ── Block-Level Markdown Parser Helpers ────────────────────────────────────
  function parseYamlFrontmatter(lines) {
    if (!lines.length || !/^---\s*$/.test(lines[0])) {
      return { frontmatter: {}, endIdx: 0, html: '' };
    }
    let endIdx = -1;
    const maxLine = Math.min(lines.length, 80);
    for (let i = 1; i < maxLine; i++) {
      if (/^(?:---|\.\.\.)\s*$/.test(lines[i])) {
        endIdx = i;
        break;
      }
    }
    if (endIdx < 1) return { frontmatter: {}, endIdx: 0, html: '' };

    const fm = {};
    let lastKey = '';
    for (let i = 1; i < endIdx; i++) {
      const ln = lines[i];
      if (!ln.trim() || /^\s*#/.test(ln)) continue;
      const listM = /^\s*-\s+(.+)$/.exec(ln);
      if (listM && lastKey) {
        const itemVal = listM[1].trim().replace(/^(['"])(.*)\1$/, '$2');
        fm[lastKey] = fm[lastKey] ? `${fm[lastKey]}, ${itemVal}` : itemVal;
        continue;
      }
      const kv = /^\s*([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(ln);
      if (!kv) {
        return { frontmatter: {}, endIdx: 0, html: '' };
      }
      lastKey = kv[1];
      let val = kv[2].trim();
      if (/^\[.*\]$/.test(val)) {
        val = val
          .slice(1, -1)
          .split(',')
          .map((x) => x.trim().replace(/^(['"])(.*)\1$/, '$2'))
          .filter(Boolean)
          .join(', ');
      } else {
        val = val.replace(/^(['"])(.*)\1$/, '$2');
      }
      fm[lastKey] = val;
    }

    const entries = Object.entries(fm).filter(([, v]) => v !== '');
    const chipsHtml = entries.length
      ? `<div class="ag-md-frontmatter">${entries
          .map(
            ([k, v]) =>
              `<span class="ag-md-fm-chip"><span class="ag-md-fm-k">${escHtml(k)}</span><span class="ag-md-fm-v">${escHtml(v)}</span></span>`
          )
          .join('')}</div>`
      : '';

    return { frontmatter: fm, endIdx: endIdx + 1, html: chipsHtml };
  }

  function splitTableRow(rowStr) {
    let s = String(rowStr || '').trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    let inTicks = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '\\' && i + 1 < s.length) {
        if (s[i + 1] === '|') {
          cur += '|';
          i++;
          continue;
        }
        cur += ch + s[i + 1];
        i++;
        continue;
      }
      if (ch === '`') {
        let ticks = 1;
        while (i + ticks < s.length && s[i + ticks] === '`') ticks++;
        if (inTicks === 0) inTicks = ticks;
        else if (inTicks === ticks) inTicks = 0;
        cur += s.slice(i, i + ticks);
        i += ticks - 1;
        continue;
      }
      if (ch === '|' && inTicks === 0) {
        cells.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function isTableDelimiterLine(ln) {
    if (!ln || !ln.includes('|')) return false;
    const cells = splitTableRow(ln);
    return cells.length >= 1 && cells.every((c) => /^:?-{1,}:?$/.test(c));
  }

  function parseTableAlignments(delimLine) {
    return splitTableRow(delimLine).map((c) => {
      const left = c.startsWith(':');
      const right = c.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      return '';
    });
  }

  function measureIndent(ln) {
    let n = 0;
    for (let i = 0; i < ln.length; i++) {
      if (ln[i] === ' ') n += 1;
      else if (ln[i] === '\t') n += 2;
      else break;
    }
    return n;
  }

  function matchListItem(ln) {
    const ul = /^([ \t]*)([-*+])\s+(.*)$/.exec(ln);
    if (ul) {
      return { indent: measureIndent(ul[1]), type: 'ul', startNum: 1, text: ul[3] };
    }
    const ol = /^([ \t]*)(\d+)[.)]\s+(.*)$/.exec(ln);
    if (ol) {
      return { indent: measureIndent(ol[1]), type: 'ol', startNum: Number(ol[2]) || 1, text: ol[3] };
    }
    return null;
  }

  function parseListBlock(lines, startIdx, baseIndent, state) {
    const first = matchListItem(lines[startIdx]);
    if (!first) return { html: '', nextIdx: startIdx + 1 };
    const listType = first.type;
    const startAttr = listType === 'ol' && first.startNum !== 1 ? ` start="${first.startNum}"` : '';
    const itemsHtml = [];
    let i = startIdx;

    while (i < lines.length) {
      if (!lines[i].trim()) {
        if (i + 1 < lines.length) {
          const peek = matchListItem(lines[i + 1]);
          if (peek && peek.indent >= baseIndent && (peek.indent > baseIndent || peek.type === listType)) {
            i++;
            continue;
          }
        }
        break;
      }

      const m = matchListItem(lines[i]);
      if (!m) break;
      if (m.indent < baseIndent) break;
      if (m.indent === baseIndent && m.type !== listType) break;

      if (m.indent > baseIndent) {
        const sub = parseListBlock(lines, i, m.indent, state);
        if (itemsHtml.length) {
          itemsHtml[itemsHtml.length - 1] = itemsHtml[itemsHtml.length - 1].replace(/<\/li>$/, `${sub.html}</li>`);
        } else {
          itemsHtml.push(`<li>${sub.html}</li>`);
        }
        i = sub.nextIdx;
        continue;
      }

      let itemText = m.text;
      i++;

      // Gather lazy wrapped lines belonging to the same list item before any nested sublist
      while (i < lines.length && lines[i].trim()) {
        if (matchListItem(lines[i])) break;
        if (/^(?:\s*`{3,}|\s*~{3,}|\s*#{1,6}\s|\s*>|\s*(?:---|\*\*\*|___)\s*$)/.test(lines[i])) break;
        if (measureIndent(lines[i]) > baseIndent) {
          itemText += ' ' + lines[i].trim();
          i++;
        } else {
          break;
        }
      }

      let subHtml = '';
      while (i < lines.length) {
        let j = i;
        if (!lines[j].trim()) j++;
        if (j < lines.length) {
          const nextItem = matchListItem(lines[j]);
          if (nextItem && nextItem.indent >= baseIndent + 2) {
            const sub = parseListBlock(lines, j, nextItem.indent, state);
            subHtml += sub.html;
            i = sub.nextIdx;
            continue;
          }
        }
        break;
      }

      const taskM = /^\[([ xX])\]\s+(.*)$/.exec(itemText);
      if (taskM) {
        const checked = taskM[1].toLowerCase() === 'x';
        const bodyTxt = taskM[2];
        state.wordCount += countWordsInText(stripMarkdownPlain(bodyTxt));
        itemsHtml.push(
          `<li class="ag-md-task" data-checked="${checked ? '1' : '0'}"><span class="ag-md-chk" aria-hidden="true">${checked ? CHECK_SVG : ''}</span><span class="ag-md-task-txt">${renderInlineMd(bodyTxt, state)}</span>${subHtml}</li>`
        );
      } else {
        state.wordCount += countWordsInText(stripMarkdownPlain(itemText));
        itemsHtml.push(`<li>${renderInlineMd(itemText, state)}${subHtml}</li>`);
      }
    }

    return {
      html: `<${listType}${startAttr}>${itemsHtml.join('')}</${listType}>`,
      nextIdx: i,
    };
  }

  function extractSlideMeta(slideMd, idx) {
    const imgM = /!\[([^\]]*)\]\(((?:[^()\s]+|\([^()\s]*\))+)(?:\s+"[^"]*")?\)/.exec(slideMd);
    const imgSrc = imgM && isSafeImgSrc(imgM[2].trim()) ? imgM[2].trim() : '';
    let cap = imgM ? stripMarkdownPlain(imgM[1]) : '';
    if (!cap) {
      const lines = slideMd.split('\n');
      for (const ln of lines) {
        const t = ln.trim();
        if (!t || /^(`{3,}|~{3,}|<!--)/.test(t)) continue;
        const hm = /^#{1,6}\s+(.+)$/.exec(t);
        cap = stripMarkdownPlain(hm ? hm[1] : t);
        if (cap) break;
      }
    }
    if (cap.length > 140) cap = cap.slice(0, 139).trimEnd() + '…';
    return { cap: cap || `#${idx + 1}`, imgSrc };
  }

  function renderCarouselBlock(innerLines, state) {
    const ui = getUi(state.lang);
    const rawSlides = [];
    let cur = [];
    for (const ln of innerLines) {
      if (/^\s*<!--\s*slide\s*-->\s*$/i.test(ln)) {
        if (cur.join('\n').trim()) rawSlides.push(cur.join('\n'));
        cur = [];
      } else {
        cur.push(ln);
      }
    }
    if (cur.join('\n').trim()) rawSlides.push(cur.join('\n'));
    if (!rawSlides.length) return '';

    state.carouselCount++;
    const slideMetas = [];
    const slidesHtmlParts = [];

    for (let idx = 0; idx < rawSlides.length; idx++) {
      const slideMd = rawSlides[idx];
      const meta = extractSlideMeta(slideMd, idx);
      slideMetas.push(meta);
      const prevInCar = state.inCarousel;
      state.inCarousel = true;
      const slideHtml = parseMarkdownBlocks(slideMd, state);
      state.inCarousel = prevInCar;
      slidesHtmlParts.push(
        `<div class="ag-md-car-slide" data-slide-i="${idx}" data-slide-cap="${escAttr(meta.cap)}"${idx === 0 ? ' data-active="1"' : ''}>${slideHtml}<div class="ag-md-car-grid-cap">${escHtml(meta.cap)}</div></div>`
      );
    }

    const total = rawSlides.length;
    const firstCap = slideMetas[0]?.cap || '';
    const navHtml =
      total > 1
        ? `<button type="button" class="ag-md-car-nav is-prev" data-car-act="prev" aria-label="${escAttr(ui.prev)}" title="${escAttr(ui.prev)}">${CAR_PREV_SVG}</button><button type="button" class="ag-md-car-nav is-next" data-car-act="next" aria-label="${escAttr(ui.next)}" title="${escAttr(ui.next)}">${CAR_NEXT_SVG}</button>`
        : '';

    const thumbsHtml =
      total > 1
        ? `<div class="ag-md-car-thumbs">${slideMetas
            .map((m, idx) => {
              const thumbInner = m.imgSrc
                ? `<img data-ag-md-img="${escAttr(m.imgSrc)}" data-ag-thumb="1" alt="${escAttr(m.cap)}" />`
                : `<span>${idx + 1}</span>`;
              return `<button type="button" class="ag-md-car-thumb" data-car-idx="${idx}"${idx === 0 ? ' data-active="1"' : ''} title="${escAttr(m.cap)}">${thumbInner}</button>`;
            })
            .join('')}</div>`
        : '';

    return (
      `<div class="ag-md-carousel" data-view="slides" data-car-idx="0" data-car-total="${total}">` +
      `<div class="ag-md-car-bar"><span class="ag-md-car-counter">1 / ${total}</span><span class="ag-md-car-cap">${escHtml(firstCap)}</span><button type="button" class="ag-md-car-view-btn" data-car-act="view">${escHtml(ui.grid)}</button></div>` +
      `<div class="ag-md-car-stage"><div class="ag-md-car-slides">${slidesHtmlParts.join('')}</div>${navHtml}</div>` +
      `${thumbsHtml}</div>`
    );
  }

  function renderCodeBlock(buf, rawInfo, state) {
    const ui = getUi(state.lang);
    const langToken = (String(rawInfo || '').trim().split(/\s+/)[0] || '').replace(/[^a-zA-Z0-9_+#.-]/g, '').toLowerCase();
    const codeText = buf.join('\n');
    const lineCount = Math.max(1, buf.length);
    return (
      `<div class="ag-md-codeblock" data-lang="${escAttr(langToken)}">` +
      `<div class="ag-md-code-head"><span class="ag-md-code-lang">${escHtml(langToken || 'text')}</span><span class="ag-md-code-lines">${escHtml(ui.lines(lineCount))}</span><div class="ag-md-code-actions"><button type="button" class="ag-md-code-btn" data-code-act="wrap" title="${escAttr(ui.wrap)}">${escHtml(ui.wrap)}</button><button type="button" class="ag-md-code-btn" data-code-act="copy" title="${escAttr(ui.copy)}">${escHtml(ui.copy)}</button></div></div>` +
      `<pre class="ag-md-pre"><code>${highlightCode(codeText, langToken)}</code></pre></div>`
    );
  }

  function parseMarkdownBlocks(mdText, state) {
    const ui = getUi(state.lang);
    const lines = String(mdText ?? '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    const isBlockBoundary = (idx) => {
      const ln = lines[idx];
      if (!ln || !ln.trim()) return true;
      const fm = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(ln);
      if (fm && !(fm[2][0] === '`' && fm[3].includes('`'))) return true;
      if (/^\s*#{1,6}\s+/.test(ln)) return true;
      if (/^\s*(?:-\s*-\s*-[-\s]*|\*\s*\*\s*\*[\*\s]*|_\s*_\s*_[_\s]*)$/.test(ln)) return true;
      if (/^\s*>\s?/.test(ln)) return true;
      if (/^\s*<details(?:\s+open)?\s*>/i.test(ln)) return true;
      if (/^\s*<!--[\s\S]*?-->\s*$/.test(ln)) return true;
      if (matchListItem(ln)) return true;
      if (ln.includes('|') && idx + 1 < lines.length && isTableDelimiterLine(lines[idx + 1])) return true;
      return false;
    };

    while (i < lines.length) {
      const ln = lines[i];

      if (!ln.trim()) {
        i++;
        continue;
      }

      // Single-line or multi-line HTML comments
      if (/^\s*<!--/.test(ln)) {
        if (/-->\s*$/.test(ln)) {
          i++;
          continue;
        }
        i++;
        while (i < lines.length && !/-->/.test(lines[i])) i++;
        if (i < lines.length) i++;
        continue;
      }

      // Variable-length Fenced Blocks (3, 4, 5+ backticks or tildes)
      const fenceM = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(ln);
      if (fenceM && !(fenceM[2][0] === '`' && fenceM[3].includes('`'))) {
        const fenceChar = fenceM[2][0];
        const fenceLen = fenceM[2].length;
        const info = fenceM[3].trim();
        const closeRe = new RegExp(`^\\s*\\${fenceChar}{${fenceLen},}\\s*$`);
        const buf = [];
        i++;
        while (i < lines.length && !closeRe.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        if (info.toLowerCase() === 'carousel') {
          const carHtml = renderCarouselBlock(buf, state);
          if (carHtml) out.push(carHtml);
        } else {
          out.push(renderCodeBlock(buf, info, state));
        }
        continue;
      }

      // Collapsible <details><summary>...</summary>...</details>
      const detOpenM = /^\s*<details(\s+open)?\s*>(.*)$/i.exec(ln);
      if (detOpenM) {
        const hasOpen = Boolean(detOpenM[1]);
        const detLines = [];
        let restFirst = detOpenM[2] || '';
        if (/<\/details>\s*$/i.test(restFirst)) {
          detLines.push(restFirst.replace(/<\/details>\s*$/i, ''));
          i++;
        } else {
          if (restFirst.trim()) detLines.push(restFirst);
          i++;
          let depth = 1;
          while (i < lines.length && depth > 0) {
            const curLn = lines[i];
            if (/^\s*<details(?:\s+open)?\s*>/i.test(curLn)) depth++;
            if (/<\/details>\s*$/i.test(curLn)) {
              depth--;
              if (depth === 0) {
                const beforeClose = curLn.replace(/<\/details>\s*$/i, '');
                if (beforeClose.trim()) detLines.push(beforeClose);
                i++;
                break;
              }
            }
            detLines.push(curLn);
            i++;
          }
        }
        const joinedDet = detLines.join('\n');
        let sumText = ui.details;
        let bodyMd = joinedDet;
        const sumM = /^\s*<summary\s*>([\s\S]*?)<\/summary\s*>/i.exec(joinedDet);
        if (sumM) {
          sumText = sumM[1].replace(/\s+/g, ' ').trim() || ui.details;
          bodyMd = joinedDet.slice(sumM[0].length);
        }
        state.wordCount += countWordsInText(stripMarkdownPlain(sumText));
        const innerHtml = parseMarkdownBlocks(bodyMd, state);
        out.push(
          `<details class="ag-md-details"${hasOpen ? ' open' : ''}><summary class="ag-md-summary">${renderInlineMd(sumText, state)}</summary><div class="ag-md-details-body">${innerHtml}</div></details>`
        );
        continue;
      }

      // Headings h1..h6
      const hm = /^\s*(#{1,6})\s+(.+?)(?:\s+#+\s*)?$/.exec(ln);
      if (hm) {
        const lv = hm[1].length;
        const rawTitle = hm[2].trim();
        const plainTitle = stripMarkdownPlain(rawTitle);
        const id = `ag-md-h-${state.headingSeq++}`;
        if (!state.inCarousel) {
          state.headings.push({ id, level: lv, text: plainTitle });
        }
        state.wordCount += countWordsInText(plainTitle);
        out.push(
          `<h${lv} id="${id}" data-md-heading="1">${renderInlineMd(rawTitle, state)}<a class="ag-md-anchor" href="#${id}" data-md-anchor="${id}" aria-label="${escAttr(ui.linkSection)}">#</a></h${lv}>`
        );
        i++;
        continue;
      }

      // Horizontal Rule
      if (/^\s*(?:-\s*-\s*-[-\s]*|\*\s*\*\s*\*[\*\s]*|_\s*_\s*_[_\s]*)$/.test(ln)) {
        out.push('<hr />');
        i++;
        continue;
      }

      // GitHub Alerts & Blockquotes
      if (/^\s*>\s?/.test(ln)) {
        const bq = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          bq.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        const am = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(bq[0] || '');
        if (am) {
          const type = am[1].toUpperCase();
          const rest = am[2] ? [am[2], ...bq.slice(1)] : bq.slice(1);
          const innerBlocksHtml = parseMarkdownBlocks(rest.join('\n'), state);
          out.push(
            `<blockquote class="ag-md-alert" data-alert="${type}"><div class="ag-md-alert-head">${alertSvg(type)}<span>${escHtml(alertLabel(type, state.lang))}</span></div><div class="ag-md-alert-body">${innerBlocksHtml}</div></blockquote>`
          );
        } else {
          const innerBlocksHtml = parseMarkdownBlocks(bq.join('\n'), state);
          out.push(`<blockquote>${innerBlocksHtml}</blockquote>`);
        }
        continue;
      }

      // GFM Tables
      if (ln.includes('|') && i + 1 < lines.length && isTableDelimiterLine(lines[i + 1])) {
        const hdr = splitTableRow(ln);
        const aligns = parseTableAlignments(lines[i + 1]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !/^\s*(?:`{3,}|~{3,}|#{1,6}\s|>)/.test(lines[i])) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        for (const c of hdr) state.wordCount += countWordsInText(stripMarkdownPlain(c));
        for (const r of rows) {
          for (const c of r) state.wordCount += countWordsInText(stripMarkdownPlain(c));
        }
        const styleAttr = (colIdx) => {
          const al = aligns[colIdx];
          return al === 'center' || al === 'right' ? ` style="text-align:${al}"` : '';
        };
        const theadHtml = `<thead><tr>${hdr
          .map((c, idx) => `<th${styleAttr(idx)}>${renderInlineMd(c, state)}</th>`)
          .join('')}</tr></thead>`;
        const tbodyHtml = `<tbody>${rows
          .map((r) => {
            const cells = [];
            for (let cIdx = 0; cIdx < hdr.length; cIdx++) {
              cells.push(`<td${styleAttr(cIdx)}>${renderInlineMd(r[cIdx] ?? '', state)}</td>`);
            }
            return `<tr>${cells.join('')}</tr>`;
          })
          .join('')}</tbody>`;
        out.push(
          `<div class="ag-md-table-wrap"><button type="button" class="ag-md-tbl-copy" data-tbl-act="copy">${escHtml(ui.copy)}</button><table>${theadHtml}${tbodyHtml}</table></div>`
        );
        continue;
      }

      // Nested Unordered & Ordered Lists + Task Checkboxes
      const firstItem = matchListItem(ln);
      if (firstItem) {
        const listRes = parseListBlock(lines, i, firstItem.indent, state);
        out.push(listRes.html);
        i = listRes.nextIdx;
        continue;
      }

      // Paragraphs & Standalone Image Figures
      const pBuf = [];
      while (i < lines.length && !isBlockBoundary(i)) {
        pBuf.push(lines[i].trim());
        i++;
      }
      const joinedP = pBuf.join(' ').trim();
      if (!joinedP) continue;

      const soloImgM = /^!\[([^\]]*)\]\(((?:[^()\s]+|\([^()\s]*\))+)(?:\s+"([^"]*)")?\)$/.exec(joinedP);
      if (soloImgM) {
        const alt = stripMarkdownPlain(soloImgM[1]);
        const src = soloImgM[2].trim();
        if (isSafeImgSrc(src)) {
          state.imageCount++;
          if (alt) state.wordCount += countWordsInText(alt);
          const figCap = alt && !state.inCarousel ? `<figcaption class="ag-md-figcaption">${escHtml(alt)}</figcaption>` : '';
          out.push(`<figure class="ag-md-figure"><img data-ag-md-img="${escAttr(src)}" alt="${escAttr(alt)}" />${figCap}</figure>`);
          continue;
        }
      }

      state.wordCount += countWordsInText(stripMarkdownPlain(joinedP));
      out.push(`<p>${renderInlineMd(joinedP, state)}</p>`);
    }

    return out.join('');
  }

  function parseMarkdown(md, opts = { lang: 'en' }) {
    const lang = normLang(opts?.lang);
    const normalized = String(md ?? '').replace(/\x00/g, '').replace(/\r\n/g, '\n');
    if (!normalized.trim()) {
      return {
        html: '',
        headings: [],
        wordCount: 0,
        readMins: 0,
        frontmatter: {},
        imageCount: 0,
        carouselCount: 0,
      };
    }

    const allLines = normalized.split('\n');
    const fmRes = parseYamlFrontmatter(allLines);
    const bodyMd = fmRes.endIdx > 0 ? allLines.slice(fmRes.endIdx).join('\n') : normalized;

    const state = {
      lang,
      headings: [],
      headingSeq: 0,
      wordCount: 0,
      imageCount: 0,
      carouselCount: 0,
      inCarousel: false,
    };

    const bodyHtml = parseMarkdownBlocks(bodyMd, state);
    const readMins = Math.max(1, Math.ceil(state.wordCount / 200 + state.imageCount * 0.12));

    return {
      html: fmRes.html + bodyHtml,
      headings: state.headings,
      wordCount: state.wordCount,
      readMins,
      frontmatter: fmRes.frontmatter,
      imageCount: state.imageCount,
      carouselCount: state.carouselCount,
    };
  }

  function renderMarkdownHtml(md, opts) {
    return parseMarkdown(md, opts).html;
  }

  // ── Controller Factory (`createMdReaderController`) ────────────────────────
  function createMdReaderController(deps = {}) {
    const W = deps.W || (typeof window !== 'undefined' ? window : G);
    const D = deps.D || W?.document || (typeof document !== 'undefined' ? document : null);
    const isFn = deps.isFn || ((v) => typeof v === 'function');
    const AF = deps.AF || ((v) => (v ? Array.from(v) : []));
    const de = deps.de || (() => D?.documentElement || null);
    const qs = deps.qs || ((r, s) => (r && isFn(r.querySelector) ? r.querySelector(s) : null));
    const qa = deps.qa || ((r, s) => (r && isFn(r.querySelectorAll) ? r.querySelectorAll(s) : []));
    const sa = deps.sa || ((el, k, v) => { if (el && isFn(el.setAttribute)) el.setAttribute(k, String(v)); });
    const ra = deps.ra || ((el, k) => { if (el && isFn(el.removeAttribute)) el.removeAttribute(k); });
    const ha = deps.ha || ((el, k) => Boolean(el && isFn(el.hasAttribute) && el.hasAttribute(k)));
    const getLang = deps.getLang || (() => 'en');
    const isDestroyed = deps.isDestroyed || (() => false);

    const URL_CACHE_LIMIT = 64;
    const urlCache = new Map();
    const inflightLoads = new Map();
    const timers = new Set();

    let installed = false;
    let localDestroyed = false;
    let lbEl = null;
    let mdEl = null;
    let lbPrevFocus = null;
    let mdPrevFocus = null;

    // Lightbox state
    let curItems = [];
    let curIdx = 0;
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let pixelMode = false;
    let dragging = false;
    let dSX = 0;
    let dSY = 0;
    let dPX = 0;
    let dPY = 0;
    let lbDragRaf = 0;
    let lbOpenRaf = 0;

    // Markdown reader state
    let mdScrollRaf = 0;
    let mdOpenRaf = 0;
    let historyStack = [];
    let historyIdx = -1;
    let lastActiveCarousel = null;

    const scheduleTimer = (fn, ms) => {
      const id = setTimeout(() => {
        timers.delete(id);
        if (!localDestroyed && !isDestroyed()) fn();
      }, ms);
      timers.add(id);
      return id;
    };

    const clearAllTimersAndRafs = () => {
      for (const id of timers) clearTimeout(id);
      timers.clear();
      const caf = W?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (caf) {
        if (lbDragRaf) caf(lbDragRaf);
        if (lbOpenRaf) caf(lbOpenRaf);
        if (mdScrollRaf) caf(mdScrollRaf);
        if (mdOpenRaf) caf(mdOpenRaf);
      }
      lbDragRaf = 0;
      lbOpenRaf = 0;
      mdScrollRaf = 0;
      mdOpenRaf = 0;
    };

    const reqRaf = (fn) => {
      const raf = W?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (raf) return raf(fn);
      fn();
      return 0;
    };

    const MD_READER_STYLE_ID = 'ag-prism-md-reader-css';
    const setMdReaderCssEnabled = (on) => {
      if (!D) return;
      const st = (isFn(D.getElementById) ? D.getElementById(MD_READER_STYLE_ID) : null) || qs(D, `#${MD_READER_STYLE_ID}`);
      if (!st) return;
      const off = !on;
      if (st.disabled !== off) st.disabled = off;
      if (st.sheet && st.sheet.disabled !== off) st.sheet.disabled = off;
    };

    const cancelRaf = (id) => {
      if (!id) return;
      const caf = W?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (caf) caf(id);
    };

    // ── Reader Preferences Persistence ───────────────────────────────────────
    const VALID_WIDTHS = new Set(['narrow', 'default', 'wide', 'full']);
    const VALID_SIZES = new Set(['sm', 'md', 'lg']);
    const VALID_FONTS = new Set(['sans', 'serif', 'mono']);

    const readPrefs = () => {
      const base = { width: 'default', size: 'md', font: 'sans', tocOpen: null };
      try {
        const raw = W?.localStorage?.getItem?.(PREFS_STORAGE_KEY);
        if (!raw) return base;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (VALID_WIDTHS.has(parsed.width)) base.width = parsed.width;
          if (VALID_SIZES.has(parsed.size)) base.size = parsed.size;
          if (VALID_FONTS.has(parsed.font)) base.font = parsed.font;
          if (typeof parsed.tocOpen === 'boolean') base.tocOpen = parsed.tocOpen;
        }
      } catch {}
      return base;
    };

    let prefs = readPrefs();
    let prevNonFullWidth = prefs.width !== 'full' ? prefs.width : 'default';

    const savePrefs = () => {
      try {
        W?.localStorage?.setItem?.(PREFS_STORAGE_KEY, JSON.stringify(prefs));
      } catch {}
    };

    // ── Antigravity File Reading & URI Resolution (100% Preserved + Upgraded) ─
    const getMime = (s) => {
      const m = String(s || '').match(IMG_RE);
      return m ? MIME_MAP[m[1].toLowerCase()] || 'image/png' : 'image/png';
    };

    const safeDecode = (s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    };

    const pushUniq = (arr, v) => {
      if (v && !arr.includes(v)) arr.push(v);
    };

    const baseName = (p) =>
      String(p || '')
        .split(/[?#]/)[0]
        .replace(/[\\/]+$/, '')
        .split(/[\\/]/)
        .pop() || '';

    const pathToUris = (rawTitle, fiberUri) => {
      const out = [];
      if (fiberUri) pushUniq(out, String(fiberUri).split(/[?#]/)[0]);
      if (rawTitle) {
        const rawStr = String(rawTitle).split(/[?#]/)[0];
        if (/^file:\/\//i.test(rawStr)) {
          pushUniq(out, rawStr);
          const authM = /^file:\/\/([^/]+)(\/.*)?$/i.exec(rawStr);
          if (authM && !/^[a-zA-Z]:$/.test(authM[1])) {
            const host = authM[1];
            const rest = safeDecode(authM[2] || '').replace(/\\/g, '/').replace(/^\/+/, '');
            pushUniq(out, 'file://' + host + (rest ? '/' + encodeURI(rest).replace(/#/g, '%23') : ''));
            pushUniq(out, 'file://' + host + (rest ? '/' + rest : ''));
          } else {
            const clean = safeDecode(rawStr.replace(/^file:\/\//i, '')).replace(/\\/g, '/').replace(/^\/+/, '');
            pushUniq(out, 'file:///' + encodeURI(clean).replace(/:/g, '%3A').replace(/#/g, '%23'));
            pushUniq(out, 'file:///' + clean);
          }
        } else if (/^\\\\/.test(rawStr)) {
          const unc = rawStr.replace(/^\\+/, '').replace(/\\/g, '/');
          const sl = unc.indexOf('/');
          const host = sl >= 0 ? unc.slice(0, sl) : unc;
          const rest = sl >= 0 ? unc.slice(sl + 1).replace(/^\/+/, '') : '';
          pushUniq(out, 'file://' + host + (rest ? '/' + encodeURI(rest).replace(/#/g, '%23') : ''));
          pushUniq(out, 'file://' + host + (rest ? '/' + rest.replace(/#/g, '%23') : ''));
        } else if (rawStr) {
          const clean = rawStr.replace(/\\/g, '/').replace(/^\/+/, '');
          pushUniq(out, 'file:///' + encodeURI(clean).replace(/:/g, '%3A').replace(/#/g, '%23'));
          pushUniq(out, 'file:///' + clean.replace(/#/g, '%23'));
        }
      }
      return out;
    };

    const resolveRelFile = (rawSrc, baseUri) => {
      const s = String(rawSrc || '').trim();
      if (!s) return { path: '', uri: '' };
      if (/^file:\/\//i.test(s)) {
        const noFrag = s.split(/[?#]/)[0];
        const clean = /^file:\/\/\/[a-zA-Z]:/i.test(noFrag)
          ? safeDecode(noFrag.replace(/^file:\/\/\//i, ''))
          : /^file:\/\/[^/]/i.test(noFrag)
          ? '\\\\' + safeDecode(noFrag.replace(/^file:\/\//i, '')).replace(/\//g, '\\')
          : safeDecode(noFrag.replace(/^file:\/\//i, ''));
        return { path: clean, uri: noFrag };
      }
      if (/^(?:[a-zA-Z]:[\\/]|\/|\\\\)/.test(s)) {
        return { path: s.split(/[?#]/)[0], uri: '' };
      }
      if (baseUri && /^file:\/\//i.test(baseUri)) {
        try {
          const normBase = baseUri.replace(/%3A/gi, ':');
          const relPart = s.split(/[?#]/)[0].replace(/\\/g, '/');
          const resolved = new URL(relPart, normBase).href;
          const clean = /^file:\/\/\/[a-zA-Z]:/i.test(resolved)
            ? safeDecode(resolved.replace(/^file:\/\/\//i, ''))
            : /^file:\/\/[^/]/i.test(resolved)
            ? '\\\\' + safeDecode(resolved.replace(/^file:\/\//i, '')).replace(/\//g, '\\')
            : safeDecode(resolved.replace(/^file:\/\//i, ''));
          return { path: clean, uri: resolved };
        } catch {}
      }
      return { path: safeDecode(s.split(/[?#]/)[0]), uri: '' };
    };

    const inspectPillFiber = (btn) => {
      let fileUri = '';
      let readProv = null;
      const walk = (node, checkChildren) => {
        if (!node) return;
        try {
          const fk = Object.keys(node).find((k) => k.startsWith('__reactFiber'));
          let f = fk ? node[fk] : null;
          if (checkChildren && f) {
            const q = [f];
            for (let n = 0; n < 30 && q.length && !fileUri; n++) {
              const c = q.shift();
              const mp = c?.memoizedProps;
              if (mp && (mp.fileUri || mp.uri)) {
                fileUri = String(mp.fileUri || mp.uri);
                break;
              }
              if (c?.child) q.push(c.child);
              if (c?.sibling) q.push(c.sibling);
            }
          }
          for (let i = 0; i < 420 && f; i++) {
            const mp = f.memoizedProps;
            if (mp && !fileUri && (mp.fileUri || mp.uri)) fileUri = String(mp.fileUri || mp.uri);
            if (mp && mp.value && typeof mp.value === 'object' && typeof mp.value.readFile === 'function' && !readProv) {
              readProv = mp.value;
            }
            if (fileUri && readProv) break;
            f = f.return;
          }
        } catch {}
      };
      walk(btn, true);
      if (!readProv && D) {
        walk(qs(D, '[data-testid="conversation-view"]') || D.body?.firstElementChild, false);
      }
      return { fileUri, readProv };
    };

    const readFileBytes = async (el, rawPath, fiberUri, ignoreElUri = false) => {
      const { fileUri, readProv } = inspectPillFiber(el);
      if (!readProv) throw new Error('File reader unavailable');
      const uris = pathToUris(rawPath, fiberUri || (ignoreElUri ? '' : fileUri));
      let bytes = null;
      let resolvedUri = '';
      let lastErr = null;
      for (const uri of uris) {
        try {
          const res = await readProv.readFile({ uri });
          const raw = res && res.content !== undefined ? res.content : res;
          if (typeof raw === 'string') return { bytes: new TextEncoder().encode(raw), uri };
          if (raw && (raw.byteLength || raw.length)) {
            bytes = raw;
            resolvedUri = uri;
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }
      if (!bytes) throw lastErr || new Error('Could not read file');
      return { bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), uri: resolvedUri };
    };

    const buildOmniStreamFallbackUrl = (rawPath, fiberUri) => {
      const meta = W?.__agPrismOmniServerMeta;
      if (!meta || !meta.baseUrl || !meta.token) return '';
      let absPath = String(rawPath || '').trim();
      if (!absPath && fiberUri) {
        absPath = resolveRelFile(fiberUri, '').path;
      } else if (/^file:\/\//i.test(absPath)) {
        absPath = resolveRelFile(absPath, '').path;
      }
      if (!absPath) return '';
      const base = String(meta.baseUrl).replace(/\/+$/, '');
      return `${base}/stream?token=${encodeURIComponent(meta.token)}&path=${encodeURIComponent(absPath)}`;
    };

    const isUrlActiveInUi = (u) => {
      if (!u) return false;
      if (lbEl) {
        if (qs(lbEl, '.ag-prism-lb-img')?.src === u) return true;
        for (const im of AF(qa(lbEl, '.ag-prism-lb-thumb img'))) {
          if (im.src === u) return true;
        }
      }
      if (mdEl) {
        for (const im of AF(qa(mdEl, 'img[data-ag-md-img]'))) {
          if (im.src === u) return true;
        }
      }
      return false;
    };

    const putUrlCache = (key, url) => {
      if (!key || !url) return;
      if (urlCache.size >= URL_CACHE_LIMIT && !urlCache.has(key)) {
        for (const [k, u] of urlCache.entries()) {
          if (isUrlActiveInUi(u)) continue;
          if (String(u).startsWith('blob:')) {
            try {
              URL.revokeObjectURL(u);
            } catch {}
          }
          urlCache.delete(k);
          break;
        }
      }
      urlCache.set(key, url);
    };

    const loadImageFromPath = (el, rawPath, fiberUri, ignoreElUri = false) => {
      const cacheKey = (fiberUri || rawPath || '').trim();
      if (!cacheKey) return Promise.reject(new Error('Empty image path'));
      if (urlCache.has(cacheKey)) return Promise.resolve(urlCache.get(cacheKey));
      if (inflightLoads.has(cacheKey)) return inflightLoads.get(cacheKey);

      const p = (async () => {
        try {
          const { bytes: u8 } = await readFileBytes(el, rawPath, fiberUri, ignoreElUri);
          if (localDestroyed || isDestroyed()) throw new Error('Destroyed');
          const blobUrl = URL.createObjectURL(new Blob([u8], { type: getMime(rawPath || fiberUri) }));
          putUrlCache(cacheKey, blobUrl);
          return blobUrl;
        } catch (primaryErr) {
          if (localDestroyed || isDestroyed()) throw primaryErr;
          const fallbackUrl = buildOmniStreamFallbackUrl(rawPath, fiberUri);
          if (fallbackUrl) {
            putUrlCache(cacheKey, fallbackUrl);
            return fallbackUrl;
          }
          throw primaryErr;
        } finally {
          inflightLoads.delete(cacheKey);
        }
      })();

      inflightLoads.set(cacheKey, p);
      return p;
    };

    const loadItemUrl = async (item) => {
      if (item.directSrc) return item.directSrc;
      return loadImageFromPath(item.el, item.title || item.name, item.fileUri, Boolean(item.ignoreElUri));
    };

    const copyTextSafe = async (txt) => {
      if (!txt) return false;
      try {
        if (W?.navigator?.clipboard?.writeText) {
          await W.navigator.clipboard.writeText(String(txt));
          return true;
        }
      } catch {}
      try {
        if (!D?.body) return false;
        const ta = D.createElement('textarea');
        ta.value = String(txt);
        ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
        D.body.appendChild(ta);
        ta.select();
        const ok = Boolean(D.execCommand?.('copy'));
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    };

    const copyImageToClipboard = async (imgEl, fallbackText) => {
      try {
        if (
          imgEl &&
          imgEl.naturalWidth > 0 &&
          typeof W?.ClipboardItem === 'function' &&
          W?.navigator?.clipboard?.write &&
          D?.createElement
        ) {
          const canvas = D.createElement('canvas');
          canvas.width = imgEl.naturalWidth;
          canvas.height = imgEl.naturalHeight;
          const ctx = canvas.getContext?.('2d');
          if (ctx) {
            ctx.drawImage(imgEl, 0, 0);
            const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (pngBlob) {
              await W.navigator.clipboard.write([new W.ClipboardItem({ 'image/png': pngBlob })]);
              return true;
            }
          }
        }
      } catch {}
      return copyTextSafe(fallbackText || imgEl?.src || '');
    };

    const setSvgInner = (btn, svgMarkup) => {
      if (!btn) return;
      btn.innerHTML = svgMarkup;
    };

    const restoreModalFocus = (el) => {
      if (el && el.isConnected && isFn(el.focus)) {
        try {
          el.focus({ preventScroll: true });
        } catch {}
      }
    };

    const removeOrphanEl = (id) => {
      const el = (isFn(D?.getElementById) ? D.getElementById(id) : null) || qs(D, `#${id}`);
      el?.remove?.();
    };

    const syncLbRootAttr = () => {
      const root = de();
      if (!root) return;
      if (lbEl || mdEl) sa(root, 'data-ag-lb-open', '1');
      else if (ha(root, 'data-ag-lb-open')) ra(root, 'data-ag-lb-open');
    };

    const syncLbHasStripAttr = (targetWrap, targetStrip) => {
      if (!targetWrap) return;
      if (targetStrip && !targetStrip.hidden && (targetStrip.childElementCount ?? targetStrip.children?.length ?? 0) > 0) {
        sa(targetWrap, 'data-has-strip', '1');
      } else if (ha(targetWrap, 'data-has-strip')) {
        ra(targetWrap, 'data-has-strip');
      }
    };

    // ── Upgraded Image Lightbox (`openLightbox` / `closeLightbox`) ───────────
    const applyLbTransform = () => {
      if (!lbEl) return;
      const refs = lbEl.__refs || {};
      const img = refs.img || qs(lbEl, '.ag-prism-lb-img');
      const stage = refs.stage || qs(lbEl, '.ag-prism-lb-stage');
      const meta = refs.meta || qs(lbEl, '.ag-prism-lb-meta');
      const pxBtn = refs.pxBtn || qs(lbEl, '[data-lb-act="px"]');
      if (img) {
        img.style.transform = `translate3d(${panX.toFixed(1)}px,${panY.toFixed(1)}px,0) scale(${zoom.toFixed(3)})`;
        sa(img, 'data-pixel', pixelMode ? '1' : '0');
        sa(img, 'data-dragging', dragging ? '1' : '0');
      }
      if (stage) {
        sa(stage, 'data-zoomed', zoom > 1.05 ? '1' : '0');
        sa(stage, 'data-dragging', dragging ? '1' : '0');
      }
      if (pxBtn) sa(pxBtn, 'data-active', pixelMode ? '1' : '0');
      if (meta) {
        if (img && img.naturalWidth) {
          const idxTxt = curItems.length > 1 ? ` · ${curIdx + 1}/${curItems.length}` : '';
          meta.textContent = `${img.naturalWidth}×${img.naturalHeight} · ${Math.round(zoom * 100)}%${idxTxt}`;
        }
        meta.style.display = meta.textContent ? '' : 'none';
      }
    };

    const resetLbView = () => {
      zoom = 1;
      panX = 0;
      panY = 0;
      applyLbTransform();
    };

    const teardownLightbox = (restoreFocus = true, disableCssIfIdle = true) => {
      if (!lbEl) {
        if (disableCssIfIdle && !mdEl) setMdReaderCssEnabled(false);
        return;
      }
      cancelRaf(lbDragRaf);
      cancelRaf(lbOpenRaf);
      lbDragRaf = 0;
      lbOpenRaf = 0;
      const prev = lbPrevFocus;
      lbPrevFocus = null;
      lbEl.remove();
      lbEl = null;
      curItems = [];
      dragging = false;
      syncLbRootAttr();
      if (disableCssIfIdle && !mdEl) setMdReaderCssEnabled(false);
      if (restoreFocus) restoreModalFocus(prev);
    };

    const closeLightbox = (restoreFocus = true) => teardownLightbox(restoreFocus, true);

    const syncLbStripActive = () => {
      if (!lbEl) return;
      const strip = lbEl.__refs?.strip;
      if (!strip) {
        syncLbHasStripAttr(lbEl, strip);
        return;
      }
      const thumbs = AF(qa(strip, '.ag-prism-lb-thumb'));
      const activeBtn = thumbs[curIdx] || null;
      // Batch layout reads BEFORE any attribute/DOM mutations (zero forced synchronous layout)
      const stripW = strip.clientWidth;
      const needsScroll = Boolean(activeBtn && strip.scrollWidth > stripW);
      const targetLeft = needsScroll
        ? Math.max(0, activeBtn.offsetLeft - stripW / 2 + activeBtn.offsetWidth / 2)
        : 0;

      // Batch DOM writes
      syncLbHasStripAttr(lbEl, strip);
      thumbs.forEach((btn, idx) => {
        if (idx === curIdx) sa(btn, 'data-active', '1');
        else if (ha(btn, 'data-active')) ra(btn, 'data-active');
      });
      if (needsScroll) {
        try {
          strip.scrollTo({ left: targetLeft, behavior: 'smooth' });
        } catch {
          strip.scrollLeft = targetLeft;
        }
      }
    };

    const showLbIndex = async (nextIdx) => {
      if (!lbEl || !curItems.length) return;
      const ui = getUi(getLang());
      curIdx = ((nextIdx % curItems.length) + curItems.length) % curItems.length;
      const item = curItems[curIdx];
      const refs = lbEl.__refs || {};
      const { nameEl, meta: metaEl, img, statusEl, sideBtn, captionEl, strip } = refs;

      if (nameEl) nameEl.textContent = item.name || 'Image';
      if (metaEl) {
        metaEl.textContent = curItems.length > 1 ? `${curIdx + 1}/${curItems.length}` : '';
        metaEl.style.display = metaEl.textContent ? '' : 'none';
      }
      if (sideBtn) sideBtn.style.display = item.el && !item.directSrc && !item.hideSide ? '' : 'none';
      if (captionEl) {
        const capTxt = String(item.caption || '').trim();
        const showCap = Boolean(capTxt && capTxt !== item.name);
        captionEl.textContent = showCap ? capTxt : '';
        captionEl.hidden = !showCap;
      }
      syncLbStripActive();

      if (img) {
        img.onload = null;
        img.onerror = null;
        img.style.display = 'none';
        img.src = '';
      }
      if (statusEl) {
        statusEl.style.display = '';
        statusEl.textContent = ui.loading;
      }
      zoom = 1;
      panX = 0;
      panY = 0;
      const loadGen = (lbEl.__gen = (lbEl.__gen || 0) + 1);
      try {
        const url = await loadItemUrl(item);
        if (!lbEl || lbEl.__gen !== loadGen) return;
        if (strip) {
          const activeThumb = qs(strip, `.ag-prism-lb-thumb[data-lb-idx="${curIdx}"]`);
          if (activeThumb && !qs(activeThumb, 'img')) {
            activeThumb.innerHTML = '';
            const tImg = D.createElement('img');
            tImg.src = url;
            tImg.alt = '';
            tImg.draggable = false;
            activeThumb.appendChild(tImg);
          }
        }
        if (img) {
          img.onload = () => {
            if (!lbEl || lbEl.__gen !== loadGen) return;
            pixelMode = img.naturalWidth <= 256 && img.naturalHeight <= 256;
            if (statusEl) statusEl.style.display = 'none';
            img.style.display = '';
            applyLbTransform();
          };
          img.onerror = () => {
            if (!lbEl || lbEl.__gen !== loadGen) return;
            if (statusEl) {
              statusEl.style.display = '';
              statusEl.textContent = ui.imgRenderFail;
            }
          };
          img.src = url;
        }
      } catch (err) {
        if (!lbEl || lbEl.__gen !== loadGen) return;
        if (statusEl) {
          statusEl.style.display = '';
          statusEl.textContent = String(err?.message || ui.imgLoadFail);
        }
      }
    };

    const openLightbox = (items, startIdx = 0) => {
      if (!D?.body || !Array.isArray(items) || !items.length) return;
      setMdReaderCssEnabled(true);
      const ui = getUi(getLang());
      const existingPrev = lbPrevFocus;
      teardownLightbox(false, false);
      removeOrphanEl('ag-prism-img-lightbox');
      lbPrevFocus = existingPrev || (D.activeElement && D.activeElement !== D.body ? D.activeElement : null);
      curItems = items;
      curIdx = Math.max(0, Math.min(items.length - 1, Number(startIdx) || 0));

      const wrap = D.createElement('div');
      wrap.id = 'ag-prism-img-lightbox';
      wrap.className = 'ag-prism-lightbox';
      wrap.tabIndex = -1;
      sa(wrap, 'data-ag-owned', '1');
      sa(wrap, 'data-ag-no-i18n', '');

      const bar = D.createElement('div');
      bar.className = 'ag-prism-lb-bar';
      const mkBtn = (txt, act, title) => {
        const b = D.createElement('button');
        b.type = 'button';
        b.className = 'ag-prism-lb-btn';
        if (txt) b.textContent = txt;
        sa(b, 'data-lb-act', act);
        if (title) b.title = title;
        return b;
      };

      const nameEl = D.createElement('span');
      nameEl.className = 'ag-prism-lb-name';
      const metaEl = D.createElement('span');
      metaEl.className = 'ag-prism-lb-meta';
      const pxBtnEl = mkBtn('Px', 'px', ui.pxTip);
      const fitBtnEl = mkBtn(ui.fit, 'fit', ui.fitTip);
      const copyBtnEl = mkBtn(ui.copy, 'copy', ui.copyImage);
      const sideBtnEl = mkBtn(ui.side, 'side', ui.sideTip);
      const closeBtnEl = mkBtn('', 'close', ui.close);
      sa(closeBtnEl, 'aria-label', ui.close);
      setSvgInner(closeBtnEl, CLOSE_ICON_SVG);

      bar.append(nameEl, metaEl, pxBtnEl, fitBtnEl, copyBtnEl, sideBtnEl, closeBtnEl);

      const stage = D.createElement('div');
      stage.className = 'ag-prism-lb-stage';
      const statusEl = D.createElement('div');
      statusEl.className = 'ag-prism-lb-status';
      const img = D.createElement('img');
      img.className = 'ag-prism-lb-img';
      img.draggable = false;
      img.decoding = 'async';
      stage.append(statusEl, img);

      const captionEl = D.createElement('div');
      captionEl.className = 'ag-prism-lb-caption';
      captionEl.hidden = true;

      let stripEl = null;
      wrap.append(bar, stage);

      if (items.length > 1) {
        const mkNav = (dir, label, svg) => {
          const b = D.createElement('button');
          b.type = 'button';
          b.className = `ag-prism-lb-nav is-${dir}`;
          sa(b, 'data-lb-act', dir);
          sa(b, 'aria-label', label);
          b.title = `${label} (${dir === 'prev' ? '←' : '→'})`;
          setSvgInner(b, svg);
          return b;
        };
        wrap.append(mkNav('prev', ui.prev, CAR_PREV_SVG), mkNav('next', ui.next, CAR_NEXT_SVG));

        stripEl = D.createElement('div');
        stripEl.className = 'ag-prism-lb-strip';
        items.forEach((it, i) => {
          const tb = D.createElement('button');
          tb.type = 'button';
          tb.className = 'ag-prism-lb-thumb';
          sa(tb, 'data-lb-act', 'jump');
          sa(tb, 'data-lb-idx', String(i));
          if (i === curIdx) sa(tb, 'data-active', '1');
          const tip = it.caption || it.name || `#${i + 1}`;
          tb.title = tip;
          sa(tb, 'aria-label', tip);
          const cached = it.directSrc || urlCache.get((it.fileUri || it.title || '').trim());
          if (cached) {
            const tImg = D.createElement('img');
            tImg.src = cached;
            tImg.alt = '';
            tImg.draggable = false;
            tb.appendChild(tImg);
          } else {
            const dot = D.createElement('span');
            dot.className = 'ag-prism-lb-dot';
            dot.textContent = String(i + 1);
            tb.appendChild(dot);
          }
          stripEl.appendChild(tb);
        });
      }

      wrap.appendChild(captionEl);
      if (stripEl) wrap.appendChild(stripEl);
      syncLbHasStripAttr(wrap, stripEl);

      wrap.__refs = {
        img,
        stage,
        meta: metaEl,
        pxBtn: pxBtnEl,
        nameEl,
        statusEl,
        sideBtn: sideBtnEl,
        copyBtn: copyBtnEl,
        captionEl,
        strip: stripEl,
      };

      wrap.addEventListener(
        'wheel',
        (ev) => {
          if (ev.target?.closest?.('.ag-prism-lb-strip')) return;
          ev.preventDefault();
          ev.stopPropagation();
        },
        { passive: false }
      );

      wrap.addEventListener('click', (ev) => {
        const btn = ev.target?.closest?.('[data-lb-act]');
        if (btn) {
          ev.stopPropagation();
          const act = btn.getAttribute('data-lb-act');
          if (act === 'close') closeLightbox();
          else if (act === 'fit') resetLbView();
          else if (act === 'px') {
            pixelMode = !pixelMode;
            applyLbTransform();
          } else if (act === 'prev') showLbIndex(curIdx - 1);
          else if (act === 'next') showLbIndex(curIdx + 1);
          else if (act === 'jump') {
            const jumpIdx = Number(btn.getAttribute('data-lb-idx'));
            if (Number.isFinite(jumpIdx)) showLbIndex(jumpIdx);
          } else if (act === 'copy') {
            const cur = curItems[curIdx];
            copyImageToClipboard(img, cur?.title || cur?.fileUri || cur?.name || '').then((ok) => {
              if (!ok || !copyBtnEl.isConnected) return;
              const lUi = getUi(getLang());
              copyBtnEl.textContent = lUi.copied;
              sa(copyBtnEl, 'data-active', '1');
              scheduleTimer(() => {
                if (copyBtnEl.isConnected) {
                  copyBtnEl.textContent = getUi(getLang()).copy;
                  ra(copyBtnEl, 'data-active');
                }
              }, 1200);
            });
          } else if (act === 'side') {
            const orig = curItems[curIdx]?.el;
            closeLightbox(false);
            if (orig && orig.isConnected) {
              orig.__agLbBypass = true;
              try {
                orig.click();
              } finally {
                orig.__agLbBypass = false;
              }
            }
          }
          return;
        }
        if (ev.target === wrap || ev.target === stage) closeLightbox();
      });

      stage.addEventListener(
        'wheel',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
          zoom = Math.max(0.25, Math.min(12, zoom * factor));
          if (zoom <= 1.05) {
            panX = 0;
            panY = 0;
          }
          applyLbTransform();
        },
        { passive: false }
      );

      img.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        if (zoom > 1.05) {
          resetLbView();
        } else {
          zoom = pixelMode ? 4 : 2.25;
          panX = 0;
          panY = 0;
          applyLbTransform();
        }
      });

      img.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || zoom <= 1.05) return;
        ev.preventDefault();
        dragging = true;
        dSX = ev.clientX;
        dSY = ev.clientY;
        dPX = panX;
        dPY = panY;
        try {
          img.setPointerCapture(ev.pointerId);
        } catch {}
        applyLbTransform();
      });

      img.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        panX = dPX + (ev.clientX - dSX);
        panY = dPY + (ev.clientY - dSY);
        if (!lbDragRaf) {
          lbDragRaf = reqRaf(() => {
            lbDragRaf = 0;
            applyLbTransform();
          });
        }
      });

      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        applyLbTransform();
      };
      img.addEventListener('pointerup', endDrag);
      img.addEventListener('pointercancel', endDrag);

      D.body.appendChild(wrap);
      lbEl = wrap;
      syncLbRootAttr();
      try {
        wrap.focus({ preventScroll: true });
      } catch {}
      lbOpenRaf = reqRaf(() => {
        lbOpenRaf = 0;
        wrap.classList.add('is-open');
      });
      showLbIndex(curIdx);
    };

    // ── Flagship Markdown Reader (`openMarkdown` / `closeMarkdown`) ──────────
    const teardownMarkdown = (restoreFocus = true, disableCssIfIdle = true) => {
      if (!mdEl) {
        if (disableCssIfIdle && !lbEl) setMdReaderCssEnabled(false);
        return;
      }
      cancelRaf(mdScrollRaf);
      cancelRaf(mdOpenRaf);
      mdScrollRaf = 0;
      mdOpenRaf = 0;
      const ctx = mdEl.__ctx;
      if (ctx) {
        if (ctx.resizeObs) {
          try { ctx.resizeObs.disconnect(); } catch {}
          ctx.resizeObs = null;
        }
        if (ctx.onWinResize && isFn(W?.removeEventListener)) {
          try { W.removeEventListener('resize', ctx.onWinResize); } catch {}
          ctx.onWinResize = null;
        }
        ctx.tocBtnById?.clear?.();
        ctx.activeTocBtn = null;
        ctx.headingEls = [];
        ctx.headingOffsets = [];
      }
      lastActiveCarousel = null;
      historyStack = [];
      historyIdx = -1;
      const prev = mdPrevFocus;
      mdPrevFocus = null;
      mdEl.remove();
      mdEl = null;
      syncLbRootAttr();
      if (disableCssIfIdle && !lbEl) setMdReaderCssEnabled(false);
      if (restoreFocus) restoreModalFocus(prev);
    };

    const closeMarkdown = (restoreFocus = true) => teardownMarkdown(restoreFocus, true);

    const setCarouselSlide = (carEl, nextIdx) => {
      if (!carEl) return;
      const slides = AF(qa(carEl, '.ag-md-car-slide'));
      const total = slides.length || Number(carEl.getAttribute('data-car-total')) || 0;
      if (!total) return;
      const idx = ((nextIdx % total) + total) % total;

      const thumbsWrap = qs(carEl, '.ag-md-car-thumbs');
      const thumbs = thumbsWrap ? AF(qa(thumbsWrap, '.ag-md-car-thumb')) : [];
      const activeTb = thumbs[idx] || null;
      // Batch geometry reads BEFORE any DOM/attribute mutations (zero forced synchronous layout)
      const wrapW = thumbsWrap ? thumbsWrap.clientWidth : 0;
      const needsScroll = Boolean(thumbsWrap && activeTb && thumbsWrap.scrollWidth > wrapW);
      const targetLeft = needsScroll ? Math.max(0, activeTb.offsetLeft - wrapW / 2 + activeTb.offsetWidth / 2) : 0;

      // Batch DOM writes
      sa(carEl, 'data-car-idx', String(idx));
      let activeCap = '';
      slides.forEach((sl, i) => {
        if (i === idx) {
          sa(sl, 'data-active', '1');
          activeCap = sl.getAttribute('data-slide-cap') || '';
        } else if (ha(sl, 'data-active')) {
          ra(sl, 'data-active');
        }
      });
      const counterEl = qs(carEl, '.ag-md-car-counter');
      if (counterEl) counterEl.textContent = `${idx + 1} / ${total}`;
      const capEl = qs(carEl, '.ag-md-car-cap');
      if (capEl) capEl.textContent = activeCap;

      if (thumbsWrap) {
        thumbs.forEach((tb, i) => {
          if (i === idx) sa(tb, 'data-active', '1');
          else if (ha(tb, 'data-active')) ra(tb, 'data-active');
        });
        if (needsScroll) {
          try {
            thumbsWrap.scrollTo({ left: targetLeft, behavior: 'smooth' });
          } catch {
            thumbsWrap.scrollLeft = targetLeft;
          }
        }
      }
      lastActiveCarousel = carEl;
    };

    const findVisibleCarousel = () => {
      if (!mdEl) return null;
      const ctx = mdEl.__ctx;
      if (!ctx || ctx.sourceOpen) return null;
      const carousels = AF(qa(ctx.bodyEl, '.ag-md-carousel[data-view="slides"]'));
      if (!carousels.length) return null;
      if (carousels.length === 1) return carousels[0];
      const vpRect = ctx.scrollEl.getBoundingClientRect?.();
      if (!vpRect || !vpRect.height) return lastActiveCarousel || carousels[0];

      const overlapOf = (el) => {
        const r = el.getBoundingClientRect?.();
        if (!r) return 0;
        return Math.max(0, Math.min(r.bottom, vpRect.bottom) - Math.max(r.top, vpRect.top));
      };
      if (lastActiveCarousel && lastActiveCarousel.isConnected && overlapOf(lastActiveCarousel) > 40) {
        return lastActiveCarousel;
      }
      let best = null;
      let bestOv = 0;
      for (const c of carousels) {
        const ov = overlapOf(c);
        if (ov > bestOv) {
          bestOv = ov;
          best = c;
        }
      }
      return bestOv > 24 ? best : null;
    };

    const replaceImgWithErr = (im, rawSrc) => {
      if (!im || !im.isConnected || !D) return;
      if (im.getAttribute('data-ag-thumb') === '1') {
        const parentBtn = im.parentElement;
        if (parentBtn) {
          const idx = Number(parentBtn.getAttribute('data-car-idx') || 0);
          im.remove();
          const sp = D.createElement('span');
          sp.textContent = String(idx + 1);
          parentBtn.appendChild(sp);
        }
        return;
      }
      const errEl = D.createElement('span');
      errEl.className = 'ag-prism-md-img-err';
      errEl.textContent = im.alt || baseName(rawSrc) || rawSrc || 'Image';
      im.replaceWith(errEl);
    };

    const hydrateMarkdownImages = (bodyEl, sourceEl, resolvedMdUri) => {
      const allImgs = AF(qa(bodyEl, 'img[data-ag-md-img]'));
      if (!allImgs.length) return;

      const localGroups = new Map();

      for (const im of allImgs) {
        const inCarousel = Boolean(im.closest?.('.ag-md-carousel'));
        im.decoding = 'async';
        im.loading = inCarousel ? 'eager' : 'lazy';
        const rawSrc = (im.getAttribute('data-ag-md-img') || '').trim();
        if (!rawSrc) {
          replaceImgWithErr(im, rawSrc);
          continue;
        }
        if (/^data:/i.test(rawSrc)) {
          if (SAFE_IMG_DATA_RE.test(rawSrc)) {
            im.onerror = () => replaceImgWithErr(im, rawSrc);
            im.src = rawSrc;
          } else {
            replaceImgWithErr(im, rawSrc);
          }
          continue;
        }
        if (/^https?:\/\//i.test(rawSrc)) {
          im.referrerPolicy = 'no-referrer';
          im.onload = () => {
            if (im.naturalWidth <= 256 && im.naturalHeight <= 256) sa(im, 'data-pixel', '1');
          };
          im.onerror = () => replaceImgWithErr(im, rawSrc);
          im.src = rawSrc;
          continue;
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(rawSrc) && !/^file:/i.test(rawSrc) && !/^[a-zA-Z]:[\\/]/.test(rawSrc)) {
          replaceImgWithErr(im, rawSrc);
          continue;
        }

        const rel = resolveRelFile(rawSrc, resolvedMdUri);
        const groupKey = (rel.uri || rel.path || rawSrc).trim();
        let group = localGroups.get(groupKey);
        if (!group) {
          group = { rel, rawSrc, imgs: [], eager: false };
          localGroups.set(groupKey, group);
        }
        group.imgs.push(im);
        if (inCarousel) group.eager = true;
      }

      // Hydrate carousel groups first so all slides + thumbs resolve immediately with shared Blob URL
      const orderedGroups = Array.from(localGroups.values()).sort((a, b) => Number(b.eager) - Number(a.eager));
      for (const group of orderedGroups) {
        loadImageFromPath(sourceEl, group.rel.path, group.rel.uri, true)
          .then((blobUrl) => {
            if (localDestroyed || isDestroyed()) return;
            for (const im of group.imgs) {
              if (!im.isConnected) continue;
              im.onload = () => {
                if (im.naturalWidth <= 256 && im.naturalHeight <= 256) sa(im, 'data-pixel', '1');
              };
              im.onerror = () => replaceImgWithErr(im, group.rawSrc);
              im.src = blobUrl;
            }
          })
          .catch(() => {
            if (localDestroyed || isDestroyed()) return;
            for (const im of group.imgs) replaceImgWithErr(im, group.rawSrc);
          });
      }
    };

    const collectSearchableTextNodes = (rootEl) => {
      const nodes = [];
      const isSkippedParent = (p) => {
        if (!p || p === rootEl) return false;
        return Boolean(
          p.closest?.(
            'script, style, mark, button, .ag-md-code-head, .ag-md-car-bar, .ag-md-car-thumbs, .ag-md-car-grid-cap, .ag-md-tbl-copy, .ag-md-anchor'
          )
        );
      };
      if (isFn(D?.createTreeWalker)) {
        const walker = D.createTreeWalker(rootEl, 4);
        let cur;
        while ((cur = walker.nextNode())) {
          if (cur.nodeValue && !isSkippedParent(cur.parentElement)) nodes.push(cur);
        }
        return nodes;
      }
      const walkFallback = (n) => {
        if (!n) return;
        if (n.nodeType === 3) {
          if (n.nodeValue && !isSkippedParent(n.parentElement)) nodes.push(n);
          return;
        }
        for (const ch of AF(n.childNodes)) walkFallback(ch);
      };
      walkFallback(rootEl);
      return nodes;
    };

    const ensureMdShell = () => {
      if (mdEl && mdEl.isConnected) return mdEl;
      if (mdEl) teardownMarkdown(false, false);
      if (!D?.body) return null;
      removeOrphanEl('ag-prism-md-modal');

      const ui = getUi(getLang());
      prefs = readPrefs();
      if (prefs.width !== 'full') prevNonFullWidth = prefs.width;

      const wrap = D.createElement('div');
      wrap.id = 'ag-prism-md-modal';
      wrap.className = 'ag-prism-lightbox';
      wrap.tabIndex = -1;
      sa(wrap, 'data-ag-owned', '1');
      sa(wrap, 'data-ag-no-i18n', '');

      const scrim = D.createElement('div');
      scrim.className = 'ag-prism-lb-scrim';

      const shell = D.createElement('div');
      shell.className = 'ag-prism-md-shell ag-prism-md-card';
      sa(shell, 'data-width', prefs.width);
      sa(shell, 'data-size', prefs.size);
      sa(shell, 'data-font', prefs.font);
      sa(shell, 'data-toc', '0');
      sa(shell, 'data-source', '0');

      const mkActBtn = (act, label, tip, svgMarkup) => {
        const b = D.createElement('button');
        b.type = 'button';
        b.className = 'ag-prism-lb-btn';
        sa(b, 'data-md-act', act);
        if (tip) b.title = tip;
        if (svgMarkup) {
          setSvgInner(b, svgMarkup);
          sa(b, 'aria-label', tip || label || act);
        } else if (label) {
          b.textContent = label;
        }
        return b;
      };

      // Header
      const head = D.createElement('div');
      head.className = 'ag-prism-md-head';

      const headLeft = D.createElement('div');
      headLeft.className = 'ag-prism-md-head-left';

      const navGroup = D.createElement('div');
      navGroup.className = 'ag-prism-md-nav-group';
      navGroup.hidden = true;
      const backBtn = mkActBtn('back', '', ui.back, BACK_ICON_SVG);
      const fwdBtn = mkActBtn('fwd', '', ui.forward, FWD_ICON_SVG);
      navGroup.append(backBtn, fwdBtn);

      const docIcon = D.createElement('span');
      docIcon.className = 'ag-prism-md-doc-icon';
      setSvgInner(docIcon, DOC_ICON_SVG);

      const titleCol = D.createElement('div');
      titleCol.className = 'ag-prism-md-title-col';
      const titleEl = D.createElement('span');
      titleEl.className = 'ag-prism-md-title';
      const statsEl = D.createElement('span');
      statsEl.className = 'ag-prism-md-stats';
      titleCol.append(titleEl, statsEl);

      headLeft.append(navGroup, docIcon, titleCol);

      const headActions = D.createElement('div');
      headActions.className = 'ag-prism-md-head-actions';

      const tocBtn = mkActBtn('toc', '', ui.outline, TOC_ICON_SVG);
      tocBtn.hidden = true;
      const findBtn = mkActBtn('find', '', ui.searchTip, FIND_ICON_SVG);
      const sourceBtn = mkActBtn('source', ui.source, ui.sourceTip);
      const typoBtn = mkActBtn('typo', 'Aa', ui.typoTip);
      const sep = D.createElement('span');
      sep.className = 'ag-prism-md-sep';
      const copyBtn = mkActBtn('copy', ui.copy, ui.copyDocTip);
      const sideBtn = mkActBtn('side', ui.side, ui.sideTip);
      const expandBtn = mkActBtn(
        'expand',
        '',
        prefs.width === 'full' ? ui.restore : ui.expand,
        prefs.width === 'full' ? COLLAPSE_ICON_SVG : EXPAND_ICON_SVG
      );
      if (prefs.width === 'full') sa(expandBtn, 'data-active', '1');
      const closeBtn = mkActBtn('close', '', ui.close, CLOSE_ICON_SVG);

      headActions.append(tocBtn, findBtn, sourceBtn, typoBtn, sep, copyBtn, sideBtn, expandBtn, closeBtn);
      head.append(headLeft, headActions);

      // Reading Progress Hairline
      const progressWrap = D.createElement('div');
      progressWrap.className = 'ag-prism-md-progress';
      const progressFill = D.createElement('div');
      progressFill.className = 'ag-prism-md-progress-fill';
      progressFill.style.transform = 'scaleX(0)';
      progressWrap.appendChild(progressFill);

      // In-Doc Find Bar
      const findBar = D.createElement('div');
      findBar.className = 'ag-prism-md-findbar';
      findBar.hidden = true;
      const findInput = D.createElement('input');
      findInput.type = 'text';
      findInput.className = 'ag-prism-md-find-input';
      findInput.placeholder = ui.searchPlaceholder;
      findInput.autocomplete = 'off';
      findInput.spellcheck = false;
      const findCount = D.createElement('span');
      findCount.className = 'ag-prism-md-find-count';
      const mkFindBtn = (act, tip, svg) => {
        const b = D.createElement('button');
        b.type = 'button';
        b.className = 'ag-prism-lb-btn';
        sa(b, 'data-find-act', act);
        b.title = tip;
        sa(b, 'aria-label', tip);
        setSvgInner(b, svg);
        return b;
      };
      const findPrevBtn = mkFindBtn('prev', ui.prev, UP_ICON_SVG);
      const findNextBtn = mkFindBtn('next', ui.next, DOWN_ICON_SVG);
      const findCloseBtn = mkFindBtn('close', ui.close, CLOSE_ICON_SVG);
      findBar.append(findInput, findCount, findPrevBtn, findNextBtn, findCloseBtn);

      // Typography & Width Popover (`Aa`)
      const typoPop = D.createElement('div');
      typoPop.className = 'ag-prism-md-typo-pop';
      typoPop.hidden = true;
      const buildPopRow = (labelTxt, key, options) => {
        const row = D.createElement('div');
        row.className = 'ag-md-pop-row';
        const lbl = D.createElement('span');
        lbl.className = 'ag-md-pop-label';
        lbl.textContent = labelTxt;
        sa(lbl, 'data-pop-lbl', key);
        const seg = D.createElement('div');
        seg.className = 'ag-md-pop-seg';
        for (const opt of options) {
          const b = D.createElement('button');
          b.type = 'button';
          b.className = 'ag-md-pop-btn';
          sa(b, 'data-typo-k', key);
          sa(b, 'data-typo-v', opt.id);
          b.textContent = opt.label;
          seg.appendChild(b);
        }
        row.append(lbl, seg);
        return row;
      };
      typoPop.append(
        buildPopRow(ui.width, 'width', [
          { id: 'narrow', label: ui.narrow },
          { id: 'default', label: ui.defaultW },
          { id: 'wide', label: ui.wide },
        ]),
        buildPopRow(ui.size, 'size', [
          { id: 'sm', label: 'S' },
          { id: 'md', label: 'M' },
          { id: 'lg', label: 'L' },
        ]),
        buildPopRow(ui.font, 'font', [
          { id: 'sans', label: ui.fontSans },
          { id: 'serif', label: ui.fontSerif },
          { id: 'mono', label: ui.fontMono },
        ])
      );

      // Main Split Workspace (TOC Rail + Scroll Viewport)
      const mainEl = D.createElement('div');
      mainEl.className = 'ag-prism-md-main';

      const tocEl = D.createElement('aside');
      tocEl.className = 'ag-prism-md-toc';
      tocEl.hidden = true;
      const tocTitle = D.createElement('div');
      tocTitle.className = 'ag-prism-md-toc-title';
      tocTitle.textContent = ui.outline;
      const tocList = D.createElement('nav');
      tocList.className = 'ag-prism-md-toc-list';
      tocEl.append(tocTitle, tocList);

      const scrollEl = D.createElement('div');
      scrollEl.className = 'ag-prism-md-scroll';
      const bodyEl = D.createElement('div');
      bodyEl.className = 'ag-prism-md-body';
      const sourceViewEl = D.createElement('div');
      sourceViewEl.className = 'ag-prism-md-source';
      sourceViewEl.hidden = true;
      scrollEl.append(bodyEl, sourceViewEl);

      mainEl.append(tocEl, scrollEl);
      shell.append(head, progressWrap, findBar, typoPop, mainEl);
      wrap.append(scrim, shell);

      const ctx = {
        wrap,
        scrim,
        shell,
        navGroup,
        backBtn,
        fwdBtn,
        titleEl,
        statsEl,
        tocBtn,
        findBtn,
        sourceBtn,
        typoBtn,
        copyBtn,
        sideBtn,
        expandBtn,
        closeBtn,
        progressFill,
        findBar,
        findInput,
        findCount,
        typoPop,
        tocEl,
        tocTitle,
        tocList,
        scrollEl,
        bodyEl,
        sourceViewEl,
        loadGen: 0,
        rawText: '',
        sourceBuiltFor: null,
        sourceOpen: false,
        resolvedMdUri: '',
        curSourceEl: null,
        hideSide: false,
        headings: [],
        headingEls: [],
        headingOffsets: [],
        headingOffsetsDirty: false,
        activeHeadingIdx: -1,
        activeHeadingId: '',
        tocBtnById: new Map(),
        activeTocBtn: null,
        lastProgressStr: '',
        resizeObs: null,
        onWinResize: null,
        findHits: [],
        findIdx: -1,
      };
      wrap.__ctx = ctx;

      const syncTypoUi = () => {
        const curUi = getUi(getLang());
        sa(shell, 'data-width', prefs.width);
        sa(shell, 'data-size', prefs.size);
        sa(shell, 'data-font', prefs.font);
        ctx.headingOffsetsDirty = true;
        const isFull = prefs.width === 'full';
        if (isFull) sa(expandBtn, 'data-active', '1');
        else ra(expandBtn, 'data-active');
        expandBtn.title = isFull ? curUi.restore : curUi.expand;
        sa(expandBtn, 'aria-label', expandBtn.title);
        setSvgInner(expandBtn, isFull ? COLLAPSE_ICON_SVG : EXPAND_ICON_SVG);

        for (const btn of AF(qa(typoPop, '.ag-md-pop-btn'))) {
          const k = btn.getAttribute('data-typo-k');
          const v = btn.getAttribute('data-typo-v');
          if (prefs[k] === v) sa(btn, 'data-active', '1');
          else ra(btn, 'data-active');
        }
      };
      ctx.syncTypoUi = syncTypoUi;
      syncTypoUi();

      const syncLocaleLabels = () => {
        const curUi = getUi(getLang());
        backBtn.title = curUi.back;
        sa(backBtn, 'aria-label', curUi.back);
        fwdBtn.title = curUi.forward;
        sa(fwdBtn, 'aria-label', curUi.forward);
        tocBtn.title = curUi.outline;
        sa(tocBtn, 'aria-label', curUi.outline);
        findBtn.title = curUi.searchTip;
        sa(findBtn, 'aria-label', curUi.searchTip);
        sourceBtn.textContent = curUi.source;
        sourceBtn.title = curUi.sourceTip;
        typoBtn.title = curUi.typoTip;
        copyBtn.textContent = curUi.copy;
        copyBtn.title = curUi.copyDocTip;
        sideBtn.textContent = curUi.side;
        sideBtn.title = curUi.sideTip;
        closeBtn.title = curUi.close;
        sa(closeBtn, 'aria-label', curUi.close);
        findInput.placeholder = curUi.searchPlaceholder;
        tocTitle.textContent = curUi.outline;

        const wLbl = qs(typoPop, '[data-pop-lbl="width"]');
        const sLbl = qs(typoPop, '[data-pop-lbl="size"]');
        const fLbl = qs(typoPop, '[data-pop-lbl="font"]');
        if (wLbl) wLbl.textContent = curUi.width;
        if (sLbl) sLbl.textContent = curUi.size;
        if (fLbl) fLbl.textContent = curUi.font;
        const popMap = {
          'width:narrow': curUi.narrow,
          'width:default': curUi.defaultW,
          'width:wide': curUi.wide,
          'font:sans': curUi.fontSans,
          'font:serif': curUi.fontSerif,
          'font:mono': curUi.fontMono,
        };
        for (const btn of AF(qa(typoPop, '.ag-md-pop-btn'))) {
          const k = `${btn.getAttribute('data-typo-k')}:${btn.getAttribute('data-typo-v')}`;
          if (popMap[k]) btn.textContent = popMap[k];
        }
        syncTypoUi();
      };
      ctx.syncLocaleLabels = syncLocaleLabels;

      const setTocVisible = (open, persistChoice = false) => {
        const allowed = ctx.headings.length >= 2 && open;
        tocEl.hidden = !allowed;
        sa(shell, 'data-toc', allowed ? '1' : '0');
        if (allowed) sa(tocBtn, 'data-active', '1');
        else ra(tocBtn, 'data-active');
        ctx.headingOffsetsDirty = true;
        if (persistChoice) {
          prefs.tocOpen = Boolean(open);
          savePrefs();
        }
      };
      ctx.setTocVisible = setTocVisible;

      const setSourceMode = (open) => {
        ctx.sourceOpen = Boolean(open);
        sa(shell, 'data-source', ctx.sourceOpen ? '1' : '0');
        if (ctx.sourceOpen) sa(sourceBtn, 'data-active', '1');
        else ra(sourceBtn, 'data-active');
        if (ctx.sourceOpen && ctx.sourceBuiltFor !== ctx.rawText) {
          ctx.sourceBuiltFor = ctx.rawText;
          const srcLines = String(ctx.rawText || '').replace(/\r\n/g, '\n').split('\n');
          sourceViewEl.innerHTML = srcLines
            .map(
              (ln, idx) =>
                `<div class="ag-md-src-line"><span class="ag-md-src-ln">${idx + 1}</span><span class="ag-md-src-tx">${escHtml(ln) || ' '}</span></div>`
            )
            .join('');
        }
        bodyEl.hidden = ctx.sourceOpen;
        sourceViewEl.hidden = !ctx.sourceOpen;
        if (!ctx.sourceOpen) ctx.headingOffsetsDirty = true;
      };
      ctx.setSourceMode = setSourceMode;

      const clearFindMarks = () => {
        const marks = AF(qa(bodyEl, 'mark.ag-md-hit'));
        if (!marks.length) {
          ctx.findHits = [];
          ctx.findIdx = -1;
          return;
        }
        const parents = new Set();
        for (const mk of marks) {
          const p = mk.parentNode;
          if (p) {
            parents.add(p);
            p.replaceChild(D.createTextNode(mk.textContent || ''), mk);
          }
        }
        for (const p of parents) {
          try {
            p.normalize?.();
          } catch {}
        }
        ctx.findHits = [];
        ctx.findIdx = -1;
      };
      ctx.clearFindMarks = clearFindMarks;

      const revealHit = (hitEl) => {
        if (!hitEl) return;
        for (let d = hitEl.closest?.('details.ag-md-details'); d; d = d.parentElement?.closest?.('details.ag-md-details')) {
          d.open = true;
        }
        const slide = hitEl.closest?.('.ag-md-car-slide');
        if (slide) {
          const car = slide.closest?.('.ag-md-carousel');
          const sIdx = Number(slide.getAttribute('data-slide-i'));
          if (car && Number.isFinite(sIdx)) setCarouselSlide(car, sIdx);
        }
        try {
          hitEl.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        } catch {}
      };

      const runFind = (rawQuery) => {
        clearFindMarks();
        const q = String(rawQuery || '');
        if (!q) {
          findCount.textContent = '';
          return;
        }
        if (ctx.sourceOpen) setSourceMode(false);
        const qLower = q.toLowerCase();
        const qLen = qLower.length;
        const textNodes = collectSearchableTextNodes(bodyEl);
        const MAX_HITS = 500;

        for (const tn of textNodes) {
          if (ctx.findHits.length >= MAX_HITS) break;
          const val = tn.nodeValue || '';
          const lower = val.toLowerCase();
          let pos = lower.indexOf(qLower);
          if (pos === -1) continue;

          const frag = D.createDocumentFragment();
          let last = 0;
          while (pos !== -1 && ctx.findHits.length < MAX_HITS) {
            if (pos > last) frag.appendChild(D.createTextNode(val.slice(last, pos)));
            const mk = D.createElement('mark');
            mk.className = 'ag-md-hit';
            mk.textContent = val.slice(pos, pos + qLen);
            frag.appendChild(mk);
            ctx.findHits.push(mk);
            last = pos + qLen;
            pos = lower.indexOf(qLower, last);
          }
          if (last < val.length) frag.appendChild(D.createTextNode(val.slice(last)));
          tn.parentNode?.replaceChild(frag, tn);
        }

        if (ctx.findHits.length > 0) {
          ctx.findIdx = 0;
          const active = ctx.findHits[0];
          active.classList.add('is-cur');
          findCount.textContent = `1 / ${ctx.findHits.length}`;
          revealHit(active);
        } else {
          findCount.textContent = '0 / 0';
        }
      };

      const stepFind = (delta) => {
        if (!ctx.findHits.length) {
          if (findInput.value) runFind(findInput.value);
          return;
        }
        const prevHit = ctx.findHits[ctx.findIdx];
        if (prevHit) prevHit.classList.remove('is-cur');
        ctx.findIdx = ((ctx.findIdx + delta) % ctx.findHits.length + ctx.findHits.length) % ctx.findHits.length;
        const curHit = ctx.findHits[ctx.findIdx];
        if (curHit) {
          curHit.classList.add('is-cur');
          findCount.textContent = `${ctx.findIdx + 1} / ${ctx.findHits.length}`;
          revealHit(curHit);
        }
      };

      const openFindBar = () => {
        findBar.hidden = false;
        sa(findBtn, 'data-active', '1');
        try {
          findInput.focus({ preventScroll: true });
          findInput.select?.();
        } catch {}
        if (findInput.value) runFind(findInput.value);
      };
      ctx.openFindBar = openFindBar;

      const closeFindBar = () => {
        clearFindMarks();
        findBar.hidden = true;
        findCount.textContent = '';
        ra(findBtn, 'data-active');
        try {
          wrap.focus({ preventScroll: true });
        } catch {}
      };
      ctx.closeFindBar = closeFindBar;

      findInput.addEventListener('input', () => runFind(findInput.value));
      findInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          stepFind(ev.shiftKey ? -1 : 1);
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          ev.stopPropagation();
          stepFind(1);
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          ev.stopPropagation();
          stepFind(-1);
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation?.();
          closeFindBar();
        }
      });

      const computeOffsetTopInScroll = (el) => {
        let top = 0;
        let cur = el;
        const stopParent = scrollEl.offsetParent || null;
        let guard = 0;
        while (cur && cur !== scrollEl && cur !== stopParent && guard++ < 24) {
          top += Number(cur.offsetTop) || 0;
          const op = cur.offsetParent;
          if (!op || op === cur) break;
          cur = op;
        }
        if (cur === stopParent && stopParent) {
          top -= Number(scrollEl.offsetTop) || 0;
        }
        return top;
      };

      const rebuildHeadingOffsets = () => {
        ctx.headingOffsetsDirty = false;
        if (!ctx.headingEls.length || ctx.sourceOpen) {
          ctx.headingOffsets = [];
          return;
        }
        let lastTop = 0;
        ctx.headingOffsets = ctx.headingEls.map((hEl) => {
          const top = Math.max(lastTop, computeOffsetTopInScroll(hEl));
          lastTop = top;
          return top;
        });
      };
      ctx.rebuildHeadingOffsets = rebuildHeadingOffsets;

      const findActiveHeadingIndex = (offsets, targetTop) => {
        const n = offsets.length;
        if (!n) return -1;
        let lo = 0;
        let hi = n - 1;
        let best = 0;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (offsets[mid] <= targetTop) {
            best = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        return best;
      };

      const setActiveTocHeading = (activeIdx, activeId) => {
        if (activeIdx === ctx.activeHeadingIdx && activeId === ctx.activeHeadingId) return;
        ctx.activeHeadingIdx = activeIdx;
        ctx.activeHeadingId = activeId || '';
        if (ctx.activeTocBtn) {
          ra(ctx.activeTocBtn, 'data-active');
          ctx.activeTocBtn = null;
        }
        if (!activeId) return;
        const nextBtn = ctx.tocBtnById.get(activeId) || null;
        if (nextBtn) {
          sa(nextBtn, 'data-active', '1');
          ctx.activeTocBtn = nextBtn;
        }
      };

      const syncScrollProgressAndSpy = () => {
        const scrollTop = scrollEl.scrollTop;
        const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
        const ratio = maxScroll > 2 ? Math.max(0, Math.min(1, scrollTop / maxScroll)) : 0;
        const ratioStr = ratio.toFixed(4);

        let nextIdx = ctx.activeHeadingIdx;
        let nextId = ctx.activeHeadingId;
        const spyActive = !tocEl.hidden && ctx.headingEls.length > 0 && !ctx.sourceOpen;
        if (spyActive) {
          if (ctx.headingOffsetsDirty || ctx.headingOffsets.length !== ctx.headingEls.length) {
            rebuildHeadingOffsets();
          }
          nextIdx = findActiveHeadingIndex(ctx.headingOffsets, scrollTop + 76);
          nextId = nextIdx >= 0 ? ctx.headingEls[nextIdx]?.id || '' : '';
        }

        if (ctx.lastProgressStr !== ratioStr) {
          ctx.lastProgressStr = ratioStr;
          progressFill.style.transform = `scaleX(${ratioStr})`;
        }
        if (spyActive) setActiveTocHeading(nextIdx, nextId);
      };
      ctx.syncScrollProgressAndSpy = syncScrollProgressAndSpy;

      const handleModalResize = () => {
        if (mdEl !== wrap) return;
        rebuildHeadingOffsets();
        if (!tocEl.hidden && !ctx.sourceOpen && ctx.headingEls.length) syncScrollProgressAndSpy();
      };

      const RO = W?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (RO) {
        try {
          const ro = new RO(handleModalResize);
          ro.observe(scrollEl);
          ro.observe(bodyEl);
          ctx.resizeObs = ro;
        } catch {}
      } else if (isFn(W?.addEventListener)) {
        W.addEventListener('resize', handleModalResize);
        ctx.onWinResize = handleModalResize;
      }

      scrollEl.addEventListener(
        'scroll',
        () => {
          if (mdScrollRaf) return;
          mdScrollRaf = reqRaf(() => {
            mdScrollRaf = 0;
            if (mdEl === wrap) syncScrollProgressAndSpy();
          });
        },
        { passive: true }
      );

      scrim.addEventListener(
        'wheel',
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
        },
        { passive: false }
      );

      const scrollToAnchorId = (targetId) => {
        if (!targetId) return;
        if (ctx.sourceOpen) setSourceMode(false);
        const hEl = bodyEl.querySelector?.(`[id="${String(targetId).replace(/"/g, '\\"')}"]`);
        if (!hEl) return;
        try {
          hEl.scrollIntoView({ block: 'start', behavior: 'smooth' });
        } catch {}
        const idx = ctx.headingEls.indexOf(hEl);
        setActiveTocHeading(idx, targetId);
      };
      ctx.scrollToAnchorId = scrollToAnchorId;

      // Delegated Click Handler inside Markdown Modal
      wrap.addEventListener('click', (ev) => {
        const target = ev.target;
        if (!typoPop.hidden && !target?.closest?.('.ag-prism-md-typo-pop, [data-md-act="typo"]')) {
          typoPop.hidden = true;
          ra(typoBtn, 'data-active');
        }

        // 1. Header actions
        const actBtn = target?.closest?.('[data-md-act]');
        if (actBtn) {
          ev.stopPropagation();
          const act = actBtn.getAttribute('data-md-act');
          if (act === 'close') {
            closeMarkdown();
          } else if (act === 'back' && historyIdx > 0) {
            if (historyStack[historyIdx]) historyStack[historyIdx].scrollTop = scrollEl.scrollTop;
            historyIdx--;
            loadHistoryEntry(historyStack[historyIdx], true);
          } else if (act === 'fwd' && historyIdx < historyStack.length - 1) {
            if (historyStack[historyIdx]) historyStack[historyIdx].scrollTop = scrollEl.scrollTop;
            historyIdx++;
            loadHistoryEntry(historyStack[historyIdx], true);
          } else if (act === 'toc') {
            setTocVisible(tocEl.hidden, true);
          } else if (act === 'find') {
            if (findBar.hidden) openFindBar();
            else closeFindBar();
          } else if (act === 'source') {
            setSourceMode(!ctx.sourceOpen);
          } else if (act === 'typo') {
            typoPop.hidden = !typoPop.hidden;
            if (typoPop.hidden) ra(typoBtn, 'data-active');
            else sa(typoBtn, 'data-active', '1');
          } else if (act === 'expand') {
            if (prefs.width === 'full') {
              prefs.width = prevNonFullWidth || 'default';
            } else {
              prevNonFullWidth = prefs.width;
              prefs.width = 'full';
            }
            syncTypoUi();
            savePrefs();
          } else if (act === 'copy' && ctx.rawText) {
            copyTextSafe(ctx.rawText).then((ok) => {
              if (!ok || !copyBtn.isConnected) return;
              copyBtn.textContent = getUi(getLang()).copied;
              sa(copyBtn, 'data-active', '1');
              scheduleTimer(() => {
                if (copyBtn.isConnected) {
                  copyBtn.textContent = getUi(getLang()).copy;
                  ra(copyBtn, 'data-active');
                }
              }, 1200);
            });
          } else if (act === 'side') {
            const orig = ctx.curSourceEl;
            closeMarkdown(false);
            if (orig && orig.isConnected) {
              orig.__agLbBypass = true;
              try {
                orig.click();
              } finally {
                orig.__agLbBypass = false;
              }
            }
          }
          return;
        }

        // 2. Findbar actions
        const findActBtn = target?.closest?.('[data-find-act]');
        if (findActBtn) {
          ev.stopPropagation();
          const fAct = findActBtn.getAttribute('data-find-act');
          if (fAct === 'prev') stepFind(-1);
          else if (fAct === 'next') stepFind(1);
          else if (fAct === 'close') closeFindBar();
          return;
        }

        // 3. Typography popover options
        const popBtn = target?.closest?.('.ag-md-pop-btn[data-typo-k]');
        if (popBtn) {
          ev.stopPropagation();
          const k = popBtn.getAttribute('data-typo-k');
          const v = popBtn.getAttribute('data-typo-v');
          if (k && v) {
            prefs[k] = v;
            if (k === 'width') prevNonFullWidth = v;
            syncTypoUi();
            savePrefs();
          }
          return;
        }

        // 4. TOC navigation
        const tocItem = target?.closest?.('.ag-prism-md-toc-item[data-toc-id]');
        if (tocItem) {
          ev.stopPropagation();
          const targetId = tocItem.getAttribute('data-toc-id');
          scrollToAnchorId(targetId);
          if ((W?.innerWidth || 1200) <= 780) setTocVisible(false, false);
          return;
        }

        // 5. Carousel controls (prev / next / grid-slides toggle / thumbnail click)
        const carActBtn = target?.closest?.('[data-car-act]');
        if (carActBtn) {
          ev.stopPropagation();
          const carEl = carActBtn.closest?.('.ag-md-carousel');
          if (!carEl) return;
          const act = carActBtn.getAttribute('data-car-act');
          const curSlideIdx = Number(carEl.getAttribute('data-car-idx')) || 0;
          if (act === 'prev') setCarouselSlide(carEl, curSlideIdx - 1);
          else if (act === 'next') setCarouselSlide(carEl, curSlideIdx + 1);
          else if (act === 'view') {
            const curUi = getUi(getLang());
            const isGrid = carEl.getAttribute('data-view') === 'grid';
            const nextView = isGrid ? 'slides' : 'grid';
            sa(carEl, 'data-view', nextView);
            carActBtn.textContent = nextView === 'grid' ? curUi.slides : curUi.grid;
            if (nextView === 'grid') sa(carActBtn, 'data-active', '1');
            else ra(carActBtn, 'data-active');
          }
          return;
        }

        const carThumb = target?.closest?.('.ag-md-car-thumb[data-car-idx]');
        if (carThumb) {
          ev.stopPropagation();
          const carEl = carThumb.closest?.('.ag-md-carousel');
          const idx = Number(carThumb.getAttribute('data-car-idx'));
          if (carEl && Number.isFinite(idx)) setCarouselSlide(carEl, idx);
          return;
        }

        // 6. Code block copy / wrap
        const codeBtn = target?.closest?.('[data-code-act]');
        if (codeBtn) {
          ev.stopPropagation();
          const block = codeBtn.closest?.('.ag-md-codeblock');
          if (!block) return;
          const cAct = codeBtn.getAttribute('data-code-act');
          if (cAct === 'wrap') {
            const pre = qs(block, '.ag-md-pre');
            if (pre) {
              const nextWrap = pre.getAttribute('data-wrap') !== '1';
              if (nextWrap) {
                sa(pre, 'data-wrap', '1');
                sa(codeBtn, 'data-active', '1');
              } else {
                ra(pre, 'data-wrap');
                ra(codeBtn, 'data-active');
              }
            }
          } else if (cAct === 'copy') {
            const codeEl = qs(block, 'code');
            copyTextSafe(codeEl?.textContent || '').then((ok) => {
              if (!ok || !codeBtn.isConnected) return;
              codeBtn.textContent = '✓';
              sa(codeBtn, 'data-copied', '1');
              scheduleTimer(() => {
                if (codeBtn.isConnected) {
                  codeBtn.textContent = getUi(getLang()).copy;
                  ra(codeBtn, 'data-copied');
                }
              }, 1200);
            });
          }
          return;
        }

        // 7. Table TSV copy
        const tblBtn = target?.closest?.('[data-tbl-act="copy"]');
        if (tblBtn) {
          ev.stopPropagation();
          const tblWrap = tblBtn.closest?.('.ag-md-table-wrap');
          const tbl = qs(tblWrap, 'table');
          if (!tbl) return;
          const tsv = AF(qa(tbl, 'tr'))
            .map((tr) =>
              AF(qa(tr, 'th, td'))
                .map((cell) => String(cell.textContent || '').replace(/[\r\n\t]+/g, ' ').trim())
                .join('\t')
            )
            .join('\n');
          copyTextSafe(tsv).then((ok) => {
            if (!ok || !tblBtn.isConnected) return;
            tblBtn.textContent = '✓';
            sa(tblBtn, 'data-copied', '1');
            scheduleTimer(() => {
              if (tblBtn.isConnected) {
                tblBtn.textContent = getUi(getLang()).copy;
                ra(tblBtn, 'data-copied');
              }
            }, 1200);
          });
          return;
        }

        // 8. Hex color chip copy
        const hexCode = target?.closest?.('code.ag-md-color[data-md-copy-hex]');
        if (hexCode) {
          ev.stopPropagation();
          const hex = hexCode.getAttribute('data-md-copy-hex') || '';
          copyTextSafe(hex).then((ok) => {
            if (!ok || !hexCode.isConnected) return;
            sa(hexCode, 'data-copied', '1');
            scheduleTimer(() => {
              if (hexCode.isConnected) ra(hexCode, 'data-copied');
            }, 1000);
          });
          return;
        }

        // 9. Section heading anchor links
        const anchorLink = target?.closest?.('a[data-md-anchor]');
        if (anchorLink) {
          ev.preventDefault();
          ev.stopPropagation();
          scrollToAnchorId(anchorLink.getAttribute('data-md-anchor') || '');
          return;
        }

        // 10. Carousel / Document image -> Upgraded Image Lightbox
        const imgEl = target?.closest?.('img[data-ag-md-img]:not([data-ag-thumb="1"])');
        if (imgEl && imgEl.src) {
          ev.stopPropagation();
          const parentCar = imgEl.closest?.('.ag-md-carousel');
          if (parentCar) lastActiveCarousel = parentCar;
          const scopeRoot = parentCar || bodyEl;
          const allImgs = AF(qa(scopeRoot, 'img[data-ag-md-img]:not([data-ag-thumb="1"])')).filter((x) => x.src);
          const list = allImgs.map((x) => {
            const rawAttr = x.getAttribute('data-ag-md-img') || '';
            const fBase = !/^data:/i.test(rawAttr) ? baseName(rawAttr) : '';
            const slideCap = x.closest?.('.ag-md-car-slide')?.getAttribute('data-slide-cap') || '';
            const cap = x.alt || slideCap || '';
            return {
              directSrc: x.src,
              hideSide: true,
              name: fBase || cap || 'Image',
              caption: cap,
            };
          });
          const idx = Math.max(0, allImgs.indexOf(imgEl));
          openLightbox(list, idx);
          return;
        }

        // 11. External & Local File Links (`a[data-ag-md-link]`)
        const link = target?.closest?.('a[data-ag-md-link]');
        if (link) {
          ev.preventDefault();
          ev.stopPropagation();
          const href = (link.getAttribute('data-ag-md-link') || '').trim();
          if (!href) return;
          if (/^(?:https?:|mailto:)/i.test(href)) {
            try {
              W.open?.(href, '_blank', 'noopener,noreferrer');
            } catch {}
            return;
          }
          const { cleanHref, lineStart, lineEnd } = extractLineRangeBadge(href);
          const hashAnchor = !lineStart && href.includes('#') ? href.split('#').slice(1).join('#') : '';
          const rel = resolveRelFile(cleanHref, ctx.resolvedMdUri);
          const linkText = (qs(link, 'span')?.textContent || link.textContent || '').trim();

          if (IMG_RE.test(cleanHref)) {
            openLightbox(
              [
                {
                  el: ctx.curSourceEl,
                  title: rel.path,
                  fileUri: rel.uri,
                  ignoreElUri: true,
                  hideSide: true,
                  name: linkText || baseName(cleanHref) || 'Image',
                },
              ],
              0
            );
            return;
          }

          if (MD_RE.test(cleanHref)) {
            navigateMarkdownHistory({
              el: ctx.curSourceEl,
              title: linkText || baseName(cleanHref) || 'Markdown',
              rawPath: rel.path,
              fiberUri: rel.uri,
              hideSide: true,
              anchor: hashAnchor,
            });
            return;
          }

          const omni = W?.__agPrismOmni;
          if (omni) {
            if (isFn(omni.openPath)) {
              closeMarkdown(false);
              omni.openPath(rel.path || cleanHref, { lineStart, lineEnd, rawUri: rel.uri || href });
              return;
            }
            if (isFn(omni.openFile)) {
              closeMarkdown(false);
              omni.openFile(rel.uri || rel.path || href, { lineStart, lineEnd, rawUri: rel.uri || href });
              return;
            }
          }
          return;
        }

        if (target === wrap || target === scrim) closeMarkdown();
      });

      D.body.appendChild(wrap);
      mdEl = wrap;
      syncLbRootAttr();
      try {
        wrap.focus({ preventScroll: true });
      } catch {}
      mdOpenRaf = reqRaf(() => {
        mdOpenRaf = 0;
        wrap.classList.add('is-open');
      });
      return wrap;
    };

    const syncHistoryNavButtons = (ctx) => {
      if (!ctx) return;
      ctx.navGroup.hidden = historyStack.length <= 1;
      ctx.backBtn.disabled = historyIdx <= 0;
      ctx.fwdBtn.disabled = historyIdx >= historyStack.length - 1;
    };

    const renderLoadedMarkdownIntoShell = (ctx, entry, textContent, resolvedUri, restoreScroll) => {
      const lang = normLang(getLang());
      ctx.rawText = textContent;
      ctx.sourceBuiltFor = null;
      ctx.resolvedMdUri = resolvedUri || entry.fiberUri || '';
      ctx.setSourceMode(false);
      if (!ctx.findBar.hidden) ctx.closeFindBar();

      const parsed = parseMarkdown(textContent, { lang });
      ctx.headings = parsed.headings;
      ctx.statsEl.textContent = parsed.wordCount || parsed.imageCount
        ? formatStatsText(parsed.readMins, parsed.wordCount, parsed.imageCount, lang)
        : '';

      ctx.bodyEl.innerHTML = parsed.html;
      const tocIdSet = parsed.headings.length ? new Set(parsed.headings.map((h) => h.id)) : null;
      ctx.headingEls = tocIdSet
        ? AF(qa(ctx.bodyEl, '[data-md-heading="1"]')).filter((el) => tocIdSet.has(el.id))
        : [];
      ctx.headingOffsets = [];
      ctx.headingOffsetsDirty = false;
      ctx.activeHeadingIdx = -1;
      ctx.activeHeadingId = '';
      ctx.activeTocBtn = null;
      ctx.tocBtnById.clear();
      ctx.lastProgressStr = '';
      lastActiveCarousel = qs(ctx.bodyEl, '.ag-md-carousel');

      // Populate TOC
      ctx.tocList.innerHTML = '';
      ctx.tocBtn.hidden = parsed.headings.length < 2;
      if (parsed.headings.length >= 2) {
        for (const h of parsed.headings) {
          const btn = D.createElement('button');
          btn.type = 'button';
          btn.className = 'ag-prism-md-toc-item';
          sa(btn, 'data-toc-id', h.id);
          sa(btn, 'data-lv', String(Math.min(4, Math.max(1, h.level))));
          btn.textContent = h.text;
          btn.title = h.text;
          ctx.tocBtnById.set(h.id, btn);
          ctx.tocList.appendChild(btn);
        }
        const shouldOpenToc =
          prefs.tocOpen === true
            ? true
            : prefs.tocOpen === false
            ? false
            : (W?.innerWidth || 1200) >= 1100 && parsed.headings.length >= 3;
        ctx.setTocVisible(shouldOpenToc, false);
      } else {
        ctx.setTocVisible(false, false);
      }

      hydrateMarkdownImages(ctx.bodyEl, entry.el, ctx.resolvedMdUri);

      if (entry.anchor) {
        ctx.scrollToAnchorId(entry.anchor);
      } else if (restoreScroll && entry.scrollTop > 0) {
        ctx.scrollEl.scrollTop = entry.scrollTop;
      } else {
        ctx.scrollEl.scrollTop = 0;
      }
      ctx.rebuildHeadingOffsets();
      ctx.syncScrollProgressAndSpy();
    };

    const loadHistoryEntry = async (entry, restoreScroll = false) => {
      const wrap = ensureMdShell();
      if (!wrap) return;
      const ctx = wrap.__ctx;
      const ui = getUi(getLang());
      ctx.syncLocaleLabels();

      ctx.curSourceEl = entry.el || null;
      ctx.hideSide = Boolean(entry.hideSide);
      ctx.sideBtn.style.display = ctx.hideSide ? 'none' : '';
      ctx.titleEl.textContent = entry.title || 'Document';
      ctx.statsEl.textContent = '';
      syncHistoryNavButtons(ctx);

      const myGen = ++ctx.loadGen;
      const fallbackUri = entry.fiberUri || (entry.rawPath ? pathToUris(entry.rawPath, '')[0] : '') || '';

      if (typeof entry.content === 'string') {
        entry.resolvedUri = fallbackUri;
        renderLoadedMarkdownIntoShell(ctx, entry, entry.content, fallbackUri, restoreScroll);
        return;
      }

      ctx.bodyEl.textContent = ui.loading;
      ctx.setSourceMode(false);

      try {
        const res = await readFileBytes(entry.el, entry.rawPath, entry.fiberUri, Boolean(entry.hideSide || entry.ignoreElUri));
        if (mdEl !== wrap || ctx.loadGen !== myGen) return;
        const decoded = new TextDecoder('utf-8').decode(res.bytes);
        entry.cachedText = decoded;
        entry.resolvedUri = res.uri || fallbackUri;
        renderLoadedMarkdownIntoShell(ctx, entry, decoded, entry.resolvedUri, restoreScroll);
      } catch (primaryErr) {
        if (mdEl !== wrap || ctx.loadGen !== myGen) return;
        const fallbackUrl = buildOmniStreamFallbackUrl(entry.rawPath, entry.fiberUri);
        if (fallbackUrl && isFn(W?.fetch)) {
          try {
            const resp = await W.fetch(fallbackUrl);
            if (resp.ok) {
              const txt = await resp.text();
              if (mdEl !== wrap || ctx.loadGen !== myGen) return;
              entry.resolvedUri = fallbackUri;
              renderLoadedMarkdownIntoShell(ctx, entry, txt, fallbackUri, restoreScroll);
              return;
            }
          } catch {}
        }
        ctx.bodyEl.textContent = String(primaryErr?.message || ui.loadFail);
      }
    };

    const navigateMarkdownHistory = (entry) => {
      if (mdEl && mdEl.__ctx && historyIdx >= 0 && historyStack[historyIdx]) {
        historyStack[historyIdx].scrollTop = mdEl.__ctx.scrollEl.scrollTop;
      }
      historyStack = historyStack.slice(0, historyIdx + 1);
      historyStack.push({ ...entry, scrollTop: 0 });
      historyIdx = historyStack.length - 1;
      return loadHistoryEntry(historyStack[historyIdx], false);
    };

    const openMarkdown = (elOrOpts, title, rawPath, fiberUri, hideSide = false) => {
      if (!D?.body) return Promise.resolve();
      setMdReaderCssEnabled(true);
      const existingPrev = mdPrevFocus;
      if (!mdEl) {
        mdPrevFocus = existingPrev || (D.activeElement && D.activeElement !== D.body ? D.activeElement : null);
      }
      let entry;
      if (
        elOrOpts &&
        typeof elOrOpts === 'object' &&
        !elOrOpts.nodeType &&
        ('rawPath' in elOrOpts || 'path' in elOrOpts || 'content' in elOrOpts || 'markdown' in elOrOpts || 'title' in elOrOpts)
      ) {
        entry = {
          el: elOrOpts.el || null,
          title: elOrOpts.title || baseName(elOrOpts.rawPath || elOrOpts.path) || 'Document',
          rawPath: elOrOpts.rawPath || elOrOpts.path || '',
          fiberUri: elOrOpts.fiberUri || elOrOpts.uri || '',
          hideSide: Boolean(elOrOpts.hideSide),
          ignoreElUri: Boolean(elOrOpts.ignoreElUri),
          content: typeof elOrOpts.content === 'string' ? elOrOpts.content : elOrOpts.markdown,
          scrollTop: 0,
        };
      } else {
        entry = {
          el: elOrOpts || null,
          title: title || baseName(rawPath) || 'Document',
          rawPath: rawPath || '',
          fiberUri: fiberUri || '',
          hideSide: Boolean(hideSide),
          ignoreElUri: Boolean(hideSide),
          scrollTop: 0,
        };
      }
      historyStack = [entry];
      historyIdx = 0;
      return loadHistoryEntry(entry, false);
    };

    // ── Document Click & Global Keyboard Interception ────────────────────────
    const onDocClick = (ev) => {
      if (localDestroyed || isDestroyed()) return;
      if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      if (ev.target?.closest?.('#ag-prism-img-lightbox, #ag-prism-md-modal, [data-ag-diff-chip="1"]')) return;

      const artCard = ev.target?.closest?.('[data-testid="artifact-card"]');
      if (artCard && !artCard.__agLbBypass && !ev.target?.closest?.('button, a')) {
        const { fileUri } = inspectPillFiber(artCard);
        if (fileUri && (MD_RE.test(fileUri) || IMG_RE.test(fileUri))) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation?.();
          const hdr = qs(artCard, '[data-testid="artifact-card-header"] > :first-child');
          const lbl = (hdr?.textContent || '').trim() || baseName(fileUri) || 'Artifact';
          if (IMG_RE.test(fileUri)) {
            openLightbox([{ el: artCard, title: fileUri, fileUri, name: lbl }], 0);
          } else {
            openMarkdown(artCard, lbl, fileUri, fileUri);
          }
          return;
        }
      }

      const pill = ev.target?.closest?.('button.inline-pill, a[href^="file://"]');
      if (!pill || pill.__agLbBypass) return;
      const title = pill.getAttribute('title') || pill.getAttribute('href') || '';
      const name = (pill.textContent || '').trim();

      if (MD_RE.test(title) || MD_RE.test(name)) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        openMarkdown(pill, name || baseName(title) || 'Markdown', title, title.startsWith('file://') ? title : '');
        return;
      }

      if (!IMG_RE.test(title) && !IMG_RE.test(name)) return;
      const scope =
        pill.closest?.('[data-testid="planner-response-text"], [data-testid="agent-response"], [data-testid="autoscroll-viewport"]') || D;
      const siblings = AF(qa(scope, 'button.inline-pill, a[href^="file://"]')).filter((b) => {
        if (b.closest?.('[data-ag-diff-chip="1"]')) return false;
        const t = b.getAttribute('title') || b.getAttribute('href') || '';
        const n = (b.textContent || '').trim();
        return IMG_RE.test(t) || IMG_RE.test(n);
      });
      const items = (siblings.length ? siblings : [pill]).map((el) => {
        const rawT = el.getAttribute('title') || '';
        const rawH = el.getAttribute('href') || '';
        return {
          el,
          title: rawT,
          fileUri: rawH.startsWith('file://') ? rawH : '',
          name: (el.textContent || '').trim() || baseName(rawT || rawH) || 'Image',
        };
      });
      const idx = Math.max(0, items.findIndex((it) => it.el === pill));
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      openLightbox(items, idx);
    };

    const onKeyDown = (ev) => {
      if (localDestroyed || isDestroyed()) return;

      // 1. Image Lightbox active (takes top priority)
      if (lbEl) {
        const noMod = !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation?.();
          closeLightbox();
        } else if (noMod && ev.key === 'ArrowLeft' && curItems.length > 1) {
          ev.preventDefault();
          ev.stopPropagation();
          showLbIndex(curIdx - 1);
        } else if (noMod && ev.key === 'ArrowRight' && curItems.length > 1) {
          ev.preventDefault();
          ev.stopPropagation();
          showLbIndex(curIdx + 1);
        } else if (noMod && ev.key === '0') {
          ev.preventDefault();
          ev.stopPropagation();
          resetLbView();
        }
        return;
      }

      // 2. Markdown Reader active
      if (!mdEl || !mdEl.__ctx) return;
      const ctx = mdEl.__ctx;
      const inFindInput = D?.activeElement === ctx.findInput;

      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (ev.key === 'f' || ev.key === 'F')) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        ctx.openFindBar();
        return;
      }

      if (ev.key === '/' && !inFindInput && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        ev.stopPropagation();
        ctx.openFindBar();
        return;
      }

      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        if (!ctx.typoPop.hidden) {
          ctx.typoPop.hidden = true;
          ra(ctx.typoBtn, 'data-active');
          return;
        }
        if (!ctx.findBar.hidden) {
          ctx.closeFindBar();
          return;
        }
        closeMarkdown();
        return;
      }

      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && !inFindInput) {
        if (ev.key === 'ArrowLeft' && historyIdx > 0) {
          ev.preventDefault();
          ev.stopPropagation();
          if (historyStack[historyIdx]) historyStack[historyIdx].scrollTop = ctx.scrollEl.scrollTop;
          historyIdx--;
          loadHistoryEntry(historyStack[historyIdx], true);
          return;
        }
        if (ev.key === 'ArrowRight' && historyIdx < historyStack.length - 1) {
          ev.preventDefault();
          ev.stopPropagation();
          if (historyStack[historyIdx]) historyStack[historyIdx].scrollTop = ctx.scrollEl.scrollTop;
          historyIdx++;
          loadHistoryEntry(historyStack[historyIdx], true);
          return;
        }
      }

      if (!inFindInput && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
        const car = findVisibleCarousel();
        if (car) {
          const total = Number(car.getAttribute('data-car-total')) || 0;
          if (total > 1) {
            ev.preventDefault();
            ev.stopPropagation();
            const cur = Number(car.getAttribute('data-car-idx')) || 0;
            setCarouselSlide(car, cur + (ev.key === 'ArrowLeft' ? -1 : 1));
          }
        }
      }
    };

    return {
      install() {
        localDestroyed = false;
        if (installed) return;
        installed = true;
        if (isFn(W?.addEventListener)) {
          W.addEventListener('click', onDocClick, true);
          W.addEventListener('keydown', onKeyDown, true);
        }
      },
      destroy() {
        localDestroyed = true;
        if (installed) {
          installed = false;
          if (isFn(W?.removeEventListener)) {
            W.removeEventListener('click', onDocClick, true);
            W.removeEventListener('keydown', onKeyDown, true);
          }
        }
        clearAllTimersAndRafs();
        closeLightbox(false);
        closeMarkdown(false);
        removeOrphanEl('ag-prism-img-lightbox');
        removeOrphanEl('ag-prism-md-modal');
        syncLbRootAttr();
        setMdReaderCssEnabled(false);
        inflightLoads.clear();
        for (const u of urlCache.values()) {
          if (String(u).startsWith('blob:')) {
            try {
              URL.revokeObjectURL(u);
            } catch {}
          }
        }
        urlCache.clear();
      },
      openMarkdown,
      openLightbox,
      closeMarkdown,
      closeLightbox,
      isOpen(kind) {
        if (kind === 'md') return Boolean(mdEl);
        if (kind === 'lb') return Boolean(lbEl);
        return Boolean(mdEl || lbEl);
      },
    };
  }

  const exportedApi = {
    parseMarkdown,
    renderMarkdownHtml,
    highlightCode,
    createMdReaderController,
  };

  if (typeof module === 'object' && module.exports) module.exports = exportedApi;
  G.__agPrismMdReader = exportedApi;
  if (typeof window !== 'undefined' && window !== G) window.__agPrismMdReader = exportedApi;
})(typeof globalThis !== 'undefined' ? globalThis : window);
