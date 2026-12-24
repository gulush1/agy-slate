import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST_STYLE_PREFIX = 'src/styles/';
const TOKENS_REL = 'src/tokens/tokens.css';
const HOST_STYLE_MAX_RULES = 260;
const HOST_STYLE_MAX_BYTES = 26 * 1024;
const MASCOT_ATLAS_REL = 'src/features/mascots/atlas.ts';

const CSS_HEX_ESCAPE_RE = /\\([0-9a-fA-F]{1,6})(\s?)/g;
const HAS_RE = /:has\s*\(/gi;
const BACKDROP_RE = /(?:-webkit-)?backdrop-filter\s*:\s*(?!none\b)/gi;
const HEX_COLOR_RE = /(?<![\w-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/g;
const FUNC_COLOR_RE = /(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color|light-dark)\s*\(/gi;
const HOST_PALETTE_OVERRIDE_RE = /(?<![\w-])--(?:background|sidebar|card|foreground|primary)\s*:[^;}]*!important/gi;
const TW_RING_ZERO_RE = /(--tw-ring-(?:offset-)?shadow\s*:\s*0\s+0\s+)(#0000)(\s*(?:!important)?\s*(?:;|(?=})))/gi;
const BORDER_RADIUS_DECL_RE = /(?<![\w-])border(?:-(?:top|bottom)-(?:left|right)|-(?:start|end)-(?:start|end))?-radius\s*:\s*([^;}]+)/gi;
const Z_INDEX_DECL_RE = /(?<![\w-])z-index\s*:\s*([^;}]+)/gi;
const RADIUS_TOKEN_RE = /^(?:var\(--sl-r-[a-z0-9-]+\)|calc\(\s*var\(--sl-r-[a-z0-9-]+\)\s*[-+]\s*(?:var\(--sl-s-[a-z0-9-]+\)|[0-9.]+px)\s*\)|0|inherit|initial|50%)$/i;
const Z_INDEX_VALUE_RE = /^(?:var\(--sl-z-[a-z0-9-]+\)|0|1|auto)$/i;
const OPAQUE_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const THEME_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const STYLE_ATTR_RE = /\bstyle\s*=\s*\{/g;
const INLINE_FORBIDDEN_PROP_RE = /\b(?:backdropFilter|WebkitBackdropFilter|borderRadius|zIndex)\s*:/g;
const STYLE_PROP_ASSIGN_RE = /\.style\.(backdropFilter|WebkitBackdropFilter|borderRadius|zIndex|color|background(?:Color)?|borderColor)\s*=\s*(['"`])([^'"`]*)\2/g;
const CORE_THEME_SEEDS = ['background', 'foreground', 'primary', 'primaryForeground', 'codeForeground'];
const REQUIRED_THEME_SEEDS = ['background', 'foreground', 'primary'];
const WCAG_AA_MIN = 4.5;

function relPosix(rootDir, filePath) {
  return path.relative(rootDir, filePath).replaceAll('\\', '/');
}

function lineOfIndex(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (entry.isFile() && predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

function stripCssComments(source) {
  let out = '';
  let quote = '';
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = '';
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len) {
        const c = source[i];
        const n = source[i + 1];
        if (c === '*' && n === '/') {
          out += '  ';
          i += 2;
          break;
        }
        out += c === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function unescapeCssHex(css) {
  return css.replace(CSS_HEX_ESCAPE_RE, (full, hex, ws) => {
    const code = Number.parseInt(hex, 16);
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return full;
    const decoded = String.fromCodePoint(code);
    return ws === '\n' ? `${decoded}\n` : decoded;
  });
}

function maskTailwindRingZero(css) {
  return css.replace(TW_RING_ZERO_RE, (_, prefix, zeroHex, suffix) => `${prefix}${' '.repeat(zeroHex.length)}${suffix}`);
}

function countCssRulesOutsideKeyframes(css) {
  let rules = 0;
  let depth = 0;
  let keyframesDepth = 0;
  let pendingKeyframes = false;
  let quote = '';
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\' && i + 1 < css.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '@' && keyframesDepth === 0) {
      if (/^@(?:-webkit-)?keyframes\b/i.test(css.slice(i, i + 20))) {
        pendingKeyframes = true;
      }
      continue;
    }
    if (ch === '{') {
      if (pendingKeyframes) {
        keyframesDepth = depth + 1;
        pendingKeyframes = false;
      } else if (keyframesDepth === 0) {
        rules += 1;
      }
      depth += 1;
      continue;
    }
    if (ch === '}') {
      if (keyframesDepth > 0 && depth === keyframesDepth) {
        keyframesDepth = 0;
      }
      depth = Math.max(0, depth - 1);
    }
  }
  return rules;
}

function splitCssValueTokens(value) {
  const tokens = [];
  let current = '';
  let parenDepth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '(') parenDepth += 1;
    if (ch === ')' && parenDepth > 0) parenDepth -= 1;
    if (/\s/.test(ch) && parenDepth === 0) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

function pushMatchViolations(text, regex, rel, rule, describe, violations) {
  regex.lastIndex = 0;
  let count = 0;
  let match;
  while ((match = regex.exec(text)) !== null) {
    count += 1;
    violations.push({
      file: rel,
      line: lineOfIndex(text, match.index),
      rule,
      message: describe(match),
    });
  }
  return count;
}

function checkCssFile(rootDir, filePath, violations, stats) {
  const rel = relPosix(rootDir, filePath);
  const raw = fs.readFileSync(filePath, 'utf8');
  const stripped = stripCssComments(raw);
  const css = unescapeCssHex(stripped);
  const isTokens = rel === TOKENS_REL;
  const isHostStyle = rel.startsWith(HOST_STYLE_PREFIX) && rel.endsWith('.css');
  const isStrictTokenScope = !isTokens;
  const isTwRingAllowScope = isHostStyle || rel === 'src/ui/primitives.css';

  stats.hasCount += pushMatchViolations(
    css,
    HAS_RE,
    rel,
    'no-has',
    () => 'Forbidden :has() pseudo-selector in CSS',
    violations,
  );

  stats.backdropFilterCount += pushMatchViolations(
    css,
    BACKDROP_RE,
    rel,
    'no-backdrop-filter',
    (m) => `Forbidden ${m[0].replace(/:$/, '').trim()} declaration`,
    violations,
  );

  if (!isTokens) {
    const colorTarget = isTwRingAllowScope ? maskTailwindRingZero(css) : css;
    stats.strayColorCount += pushMatchViolations(
      colorTarget,
      HEX_COLOR_RE,
      rel,
      'no-hardcoded-color',
      (m) => `Hardcoded hex color "${m[0]}" outside ${TOKENS_REL}`,
      violations,
    );
    stats.strayColorCount += pushMatchViolations(
      colorTarget,
      FUNC_COLOR_RE,
      rel,
      'no-hardcoded-color',
      (m) => `Hardcoded color function "${m[0]})" outside ${TOKENS_REL}`,
      violations,
    );
  }

  if (isTokens || isHostStyle) {
    pushMatchViolations(
      css,
      HOST_PALETTE_OVERRIDE_RE,
      rel,
      'no-host-palette-override',
      (m) => `Forbidden !important override on host theme variable (${m[0].split(':')[0].trim()})`,
      violations,
    );
  }

  if (isStrictTokenScope) {
    BORDER_RADIUS_DECL_RE.lastIndex = 0;
    let match;
    while ((match = BORDER_RADIUS_DECL_RE.exec(css)) !== null) {
      const cleaned = match[1].replace(/!important\s*$/i, '').trim();
      const tokens = splitCssValueTokens(cleaned);
      const invalid = tokens.filter((tok) => tok !== '/' && !RADIUS_TOKEN_RE.test(tok));
      if (invalid.length > 0 || tokens.length === 0) {
        violations.push({
          file: rel,
          line: lineOfIndex(css, match.index),
          rule: 'border-radius-token',
          message: `border-radius must use var(--sl-r-*), 0, inherit, initial, or 50% (got "${cleaned}")`,
        });
      }
    }

    Z_INDEX_DECL_RE.lastIndex = 0;
    while ((match = Z_INDEX_DECL_RE.exec(css)) !== null) {
      const cleaned = match[1].replace(/!important\s*$/i, '').trim();
      if (!Z_INDEX_VALUE_RE.test(cleaned)) {
        violations.push({
          file: rel,
          line: lineOfIndex(css, match.index),
          rule: 'z-index-token',
          message: `z-index must use var(--sl-z-*), 0, 1, or auto (got "${cleaned}")`,
        });
      }
    }
  }

  if (isHostStyle) {
    const ruleCount = countCssRulesOutsideKeyframes(stripped);
    const byteSize = Buffer.byteLength(raw, 'utf8');
    stats.hostStyleFiles += 1;
    stats.hostChromeRules += ruleCount;
    stats.hostChromeBytes += byteSize;
    if (ruleCount > HOST_STYLE_MAX_RULES) {
      violations.push({
        file: rel,
        line: 1,
        rule: 'host-style-budget',
        message: `${rel} rule count ${ruleCount} exceeds budget ${HOST_STYLE_MAX_RULES}`,
      });
    }
    if (byteSize > HOST_STYLE_MAX_BYTES) {
      violations.push({
        file: rel,
        line: 1,
        rule: 'host-style-budget',
        message: `${rel} size ${byteSize} bytes exceeds budget ${HOST_STYLE_MAX_BYTES} bytes`,
      });
    }
  }
}

function findBraceEnd(source, openEnd, initialDepth = 1) {
  let depth = initialDepth;
  let quote = '';
  let i = openEnd;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      if (ch === '\\' && i + 1 < source.length) {
        i += 2;
        continue;
      }
      if (ch === quote) quote = '';
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === '{') depth += 1;
    if (ch === '}') depth -= 1;
    i += 1;
  }
  return depth === 0 ? i : source.length;
}

function checkInlineStyleBody(rel, source, bodyStart, body, violations, stats, contextLabel) {
  HEX_COLOR_RE.lastIndex = 0;
  let match;
  while ((match = HEX_COLOR_RE.exec(body)) !== null) {
    stats.strayColorCount += 1;
    violations.push({
      file: rel,
      line: lineOfIndex(source, bodyStart + match.index),
      rule: 'no-jsx-hex-color',
      message: `Hardcoded hex color "${match[0]}" inside ${contextLabel}`,
    });
  }

  FUNC_COLOR_RE.lastIndex = 0;
  while ((match = FUNC_COLOR_RE.exec(body)) !== null) {
    stats.strayColorCount += 1;
    violations.push({
      file: rel,
      line: lineOfIndex(source, bodyStart + match.index),
      rule: 'no-jsx-func-color',
      message: `Hardcoded color function "${match[0]})" inside ${contextLabel}`,
    });
  }

  INLINE_FORBIDDEN_PROP_RE.lastIndex = 0;
  while ((match = INLINE_FORBIDDEN_PROP_RE.exec(body)) !== null) {
    violations.push({
      file: rel,
      line: lineOfIndex(source, bodyStart + match.index),
      rule: 'no-inline-style-token-bypass',
      message: `Inline style "${match[0].replace(/:$/, '').trim()}" bypasses design tokens inside ${contextLabel}`,
    });
  }
}

function checkIdentifierStyleDecls(rel, source, ident, violations, stats, checkedVars) {
  if (checkedVars.has(ident)) return;
  checkedVars.add(ident);
  const escaped = ident.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declRe = new RegExp(`\\b(?:const|let|var)\\s+${escaped}\\b[^=;]*=`, 'g');
  let match;
  while ((match = declRe.exec(source)) !== null) {
    let i = match.index + match[0].length;
    let depth = 0;
    let quote = '';
    while (i < source.length) {
      const ch = source[i];
      const next = source[i + 1];
      if (quote) {
        if (ch === '\\' && i + 1 < source.length) {
          i += 2;
          continue;
        }
        if (ch === quote) quote = '';
        i += 1;
        continue;
      }
      if (ch === '/' && next === '/') {
        i += 2;
        while (i < source.length && source[i] !== '\n') i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
        i += 2;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        i += 1;
        continue;
      }
      if (ch === '{' || ch === '(' || ch === '[') depth += 1;
      if (ch === '}' || ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
      if (ch === ';' && depth === 0) break;
      i += 1;
    }
    const start = match.index + match[0].length;
    const body = source.slice(start, i);
    checkInlineStyleBody(rel, source, start, body, violations, stats, `style={${ident}}`);
  }
}

function checkScriptFile(rootDir, filePath, violations, stats) {
  const rel = relPosix(rootDir, filePath);
  if (rel === MASCOT_ATLAS_REL) return;
  const source = fs.readFileSync(filePath, 'utf8');
  const checkedVars = new Set();

  STYLE_ATTR_RE.lastIndex = 0;
  let match;
  while ((match = STYLE_ATTR_RE.exec(source)) !== null) {
    const start = match.index + match[0].length;
    const isDouble = source[start] === '{';
    const end = findBraceEnd(source, isDouble ? start + 1 : start, isDouble ? 2 : 1);
    const body = source.slice(start, end);
    checkInlineStyleBody(rel, source, start, body, violations, stats, isDouble ? 'style={{ ... }}' : 'style={ ... }');
    if (!isDouble) {
      const ident = body.trim().replace(/}$/, '').trim();
      if (/^[A-Za-z_$][\w$]*$/.test(ident)) {
        checkIdentifierStyleDecls(rel, source, ident, violations, stats, checkedVars);
      }
    }
    STYLE_ATTR_RE.lastIndex = Math.max(STYLE_ATTR_RE.lastIndex, end);
  }

  STYLE_PROP_ASSIGN_RE.lastIndex = 0;
  while ((match = STYLE_PROP_ASSIGN_RE.exec(source)) !== null) {
    const prop = match[1];
    const value = match[3];
    if (prop === 'backdropFilter' || prop === 'WebkitBackdropFilter' || prop === 'borderRadius' || prop === 'zIndex') {
      violations.push({
        file: rel,
        line: lineOfIndex(source, match.index),
        rule: 'no-inline-style-token-bypass',
        message: `Direct .style.${prop} assignment bypasses design tokens`,
      });
    } else {
      checkInlineStyleBody(rel, source, match.index, value, violations, stats, `.style.${prop}`);
    }
  }
}

function parseOpaqueHex(hex) {
  const normalized = hex.length === 4
    ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
    : hex;
  return [
    Number.parseInt(normalized.slice(1, 3), 16),
    Number.parseInt(normalized.slice(3, 5), 16),
    Number.parseInt(normalized.slice(5, 7), 16),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = parseOpaqueHex(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function findJsonKeyLine(raw, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`"${escaped}"\\s*:`).exec(raw);
  return match ? lineOfIndex(raw, match.index) : 1;
}

function checkThemeFile(rootDir, filePath, violations) {
  const rel = relPosix(rootDir, filePath);
  const raw = fs.readFileSync(filePath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    violations.push({
      file: rel,
      line: 1,
      rule: 'theme-json-invalid',
      message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    });
    return false;
  }
  const before = violations.length;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    violations.push({ file: rel, line: 1, rule: 'theme-schema', message: 'Theme root must be a JSON object' });
    return false;
  }
  if (typeof parsed.id !== 'string' || !parsed.id.trim()) {
    violations.push({ file: rel, line: findJsonKeyLine(raw, 'id'), rule: 'theme-schema', message: 'Missing required non-empty string "id"' });
  }
  if (typeof parsed.label !== 'string' || !parsed.label.trim()) {
    violations.push({ file: rel, line: findJsonKeyLine(raw, 'label'), rule: 'theme-schema', message: 'Missing required non-empty string "label"' });
  }
  if (parsed.mode !== 'dark' && parsed.mode !== 'light') {
    violations.push({ file: rel, line: findJsonKeyLine(raw, 'mode'), rule: 'theme-schema', message: '"mode" must be "dark" or "light"' });
  }
  const seeds = parsed.seeds;
  if (!seeds || typeof seeds !== 'object' || Array.isArray(seeds)) {
    violations.push({ file: rel, line: findJsonKeyLine(raw, 'seeds'), rule: 'theme-schema', message: 'Missing required object "seeds"' });
    return false;
  }
  for (const key of REQUIRED_THEME_SEEDS) {
    if (typeof seeds[key] !== 'string' || !seeds[key].trim()) {
      violations.push({
        file: rel,
        line: findJsonKeyLine(raw, key),
        rule: 'theme-schema',
        message: `Missing required seed "seeds.${key}"`,
      });
    }
  }
  for (const key of CORE_THEME_SEEDS) {
    if (seeds[key] === undefined) continue;
    if (typeof seeds[key] !== 'string' || !OPAQUE_HEX_RE.test(seeds[key])) {
      violations.push({
        file: rel,
        line: findJsonKeyLine(raw, key),
        rule: 'theme-opaque-seed',
        message: `Core seed "seeds.${key}" must be opaque #rgb or #rrggbb (got ${JSON.stringify(seeds[key])})`,
      });
    }
  }
  for (const [key, value] of Object.entries(seeds)) {
    if (CORE_THEME_SEEDS.includes(key)) continue;
    if (typeof value !== 'string' || !THEME_HEX_RE.test(value)) {
      violations.push({
        file: rel,
        line: findJsonKeyLine(raw, key),
        rule: 'theme-seed-color',
        message: `Seed "seeds.${key}" must be #rgb, #rrggbb, or #rrggbbaa (got ${JSON.stringify(value)})`,
      });
    }
  }
  if (parsed.syntax !== undefined) {
    if (!parsed.syntax || typeof parsed.syntax !== 'object' || Array.isArray(parsed.syntax)) {
      violations.push({
        file: rel,
        line: findJsonKeyLine(raw, 'syntax'),
        rule: 'theme-schema',
        message: '"syntax" must be an object mapping token names to hex colors',
      });
    } else {
      for (const [key, value] of Object.entries(parsed.syntax)) {
        if (typeof value !== 'string' || !THEME_HEX_RE.test(value)) {
          violations.push({
            file: rel,
            line: findJsonKeyLine(raw, key),
            rule: 'theme-syntax-color',
            message: `Syntax color "syntax.${key}" must be #rgb, #rrggbb, or #rrggbbaa (got ${JSON.stringify(value)})`,
          });
        }
      }
    }
  }
  if (typeof seeds.background === 'string' && OPAQUE_HEX_RE.test(seeds.background)) {
    const lum = relativeLuminance(seeds.background);
    if (parsed.mode === 'dark' && lum >= 0.3) {
      violations.push({
        file: rel,
        line: findJsonKeyLine(raw, 'background'),
        rule: 'theme-mode-polarity',
        message: `Dark theme background ${seeds.background} luminance ${lum.toFixed(3)} must be < 0.3`,
      });
    }
    if (parsed.mode === 'light' && lum <= 0.6) {
      violations.push({
        file: rel,
        line: findJsonKeyLine(raw, 'background'),
        rule: 'theme-mode-polarity',
        message: `Light theme background ${seeds.background} luminance ${lum.toFixed(3)} must be > 0.6`,
      });
    }
  }
  const contrastPairs = [
    ['foreground', 'background'],
    ['foreground', 'card'],
    ['primaryForeground', 'primary'],
  ];
  for (const [fgKey, bgKey] of contrastPairs) {
    const fg = seeds[fgKey];
    const bg = seeds[bgKey];
    if (typeof fg !== 'string' || typeof bg !== 'string') continue;
    if (!OPAQUE_HEX_RE.test(fg) || !OPAQUE_HEX_RE.test(bg)) continue;
    const ratio = contrastRatio(fg, bg);
    if (ratio < WCAG_AA_MIN) {
      violations.push({
        file: rel,
        line: findJsonKeyLine(raw, fgKey),
        rule: 'theme-wcag-contrast',
        message: `WCAG AA contrast failure: seeds.${fgKey} (${fg}) on seeds.${bgKey} (${bg}) is ${ratio.toFixed(2)}:1 (min ${WCAG_AA_MIN}:1)`,
      });
    }
  }
  return violations.length === before;
}

export function lintDesignSystem(rootDir = process.cwd()) {
  const violations = [];
  const stats = {
    hostStyleFiles: 0,
    hostChromeRules: 0,
    hostChromeBytes: 0,
    hasCount: 0,
    backdropFilterCount: 0,
    strayColorCount: 0,
    themeCount: 0,
  };

  const cssFiles = walkFiles(path.join(rootDir, 'src'), (f) => f.endsWith('.css'));
  for (const file of cssFiles) {
    checkCssFile(rootDir, file, violations, stats);
  }

  const scriptFiles = [
    ...walkFiles(path.join(rootDir, 'src', 'ui'), (f) => f.endsWith('.tsx') || f.endsWith('.ts')),
    ...walkFiles(path.join(rootDir, 'src', 'features'), (f) => f.endsWith('.tsx') || f.endsWith('.ts')),
    ...walkFiles(path.join(rootDir, 'src', 'core'), (f) => f.endsWith('.tsx') || f.endsWith('.ts')),
  ];
  for (const file of scriptFiles) {
    checkScriptFile(rootDir, file, violations, stats);
  }

  const themeFiles = walkFiles(path.join(rootDir, 'themes'), (f) => f.endsWith('.json'));
  for (const file of themeFiles) {
    if (checkThemeFile(rootDir, file, violations)) {
      stats.themeCount += 1;
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    stats,
  };
}

export function formatLintReport(result) {
  const { ok, violations, stats } = result;
  if (ok) {
    const kb = (stats.hostChromeBytes / 1024).toFixed(1);
    return `[lint:design] PASS: host-styles ${stats.hostStyleFiles} file(s) / ${stats.hostChromeRules} rules / ${kb} KB, ${stats.hasCount} :has(), ${stats.backdropFilterCount} backdrop-filter, ${stats.strayColorCount} stray colors, ${stats.themeCount} native themes valid`;
  }
  const lines = [`[lint:design] FAIL: ${violations.length} violation(s)`];
  for (const v of violations) {
    lines.push(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
  }
  return lines.join('\n');
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = lintDesignSystem(process.cwd());
  const output = formatLintReport(result);
  if (result.ok) {
    console.log(output);
    process.exitCode = 0;
  } else {
    console.error(output);
    process.exitCode = 1;
  }
}
