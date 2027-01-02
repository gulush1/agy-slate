import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintDesignSystem } from '../tools/lint-design-system.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEGACY_TOKENS = ['ag-cs-', 'agPrism', 'obsidian-prism', 'ag-prism-'];
const OPAQUE_HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const CORE_SEED_KEYS = ['background', 'foreground', 'primary', 'primaryForeground', 'codeForeground'];
const HOST_CHROME_MAX_BYTES = 25 * 1024;

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function hexToLinear(channel) {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * hexToLinear((n >> 16) & 255) + 0.7152 * hexToLinear((n >> 8) & 255) + 0.0722 * hexToLinear(n & 255);
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('design system invariants', () => {
  it('plugin.json uses canonical agy-slate plugin name', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'plugin.json'), 'utf8'));
    assert.equal(manifest.name, 'agy-slate');
  });

  it('lintDesignSystem passes with zero violations', () => {
    const result = lintDesignSystem(ROOT_DIR);
    assert.equal(result.violations.length, 0, JSON.stringify(result.violations, null, 2));
    assert.equal(result.ok, true);
  });

  it('contains zero legacy v1 identifiers across src/ and themes/', () => {
    const files = [
      ...walkFiles(path.join(ROOT_DIR, 'src')),
      ...walkFiles(path.join(ROOT_DIR, 'themes')),
    ];
    const hits = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      const rel = path.relative(ROOT_DIR, file).replaceAll('\\', '/');
      for (const token of LEGACY_TOKENS) {
        if (text.includes(token)) {
          hits.push(`${rel} contains "${token}"`);
        }
      }
    }
    assert.deepEqual(hits, []);
  });

  it('all host styles in src/styles/*.css stay <= 26 KB each with zero :has(), zero backdrop-filter, GPU mascots, and safe tw-ring-shadow', () => {
    const stylesDir = path.join(ROOT_DIR, 'src', 'styles');
    const styleFiles = walkFiles(stylesDir).filter((file) => file.endsWith('.css'));
    assert.ok(styleFiles.length >= 3, 'expected modular host CSS files');
    for (const stylePath of styleFiles) {
      const rel = path.relative(ROOT_DIR, stylePath).replaceAll('\\', '/');
      const raw = fs.readFileSync(stylePath, 'utf8');
      const bytes = Buffer.byteLength(raw, 'utf8');
      const stripped = stripCssComments(raw);
      assert.ok(bytes <= 26 * 1024, `${rel} is ${bytes} bytes (max ${26 * 1024})`);
      assert.equal(stripped.match(/:has\s*\(/gi)?.length ?? 0, 0, `${rel} contains :has(`);
      assert.equal(stripped.match(/(?:-webkit-)?backdrop-filter\s*:\s*(?!none\b)/gi)?.length ?? 0, 0, `${rel} contains non-none backdrop-filter`);
      assert.equal(/\bbackground-position(?:-[xy])?\b/i.test(stripped), false, `${rel} must not animate background-position`);
      assert.equal(/--tw-ring-shadow\s*:\s*none\b/i.test(stripped), false, `${rel} must not set --tw-ring-shadow: none`);
    }

    const rootAliases = new Map();
    for (const stylePath of styleFiles) {
      const rel = path.relative(ROOT_DIR, stylePath).replaceAll('\\', '/');
      const raw = stripCssComments(fs.readFileSync(stylePath, 'utf8'));
      const m = raw.match(/html\[data-slate-v2="1"\]\{([^{}]*)/);
      if (!m) continue;
      for (const hit of m[1].matchAll(/(--_[a-z0-9]+)\s*:\s*([^;]+)/gi)) {
        const [, name, val] = hit;
        const cleanVal = val.trim();
        const prev = rootAliases.get(name);
        if (prev && prev.val !== cleanVal) {
          assert.fail(`CSS root alias collision for ${name}: ${prev.rel} (${prev.val}) vs ${rel} (${cleanVal})`);
        }
        rootAliases.set(name, { rel, val: cleanVal });
      }
    }
  });

  it('slate-dark and slate-light themes are valid with opaque #rrggbb core seeds and WCAG AA contrast', () => {
    const dark = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'themes', 'slate-dark.json'), 'utf8'));
    const light = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'themes', 'slate-light.json'), 'utf8'));

    assert.equal(dark.mode, 'dark');
    assert.equal(light.mode, 'light');
    assert.notEqual(dark.id, light.id);
    assert.equal(dark.label, 'Slate');
    assert.equal(light.label, 'Slate');

    for (const theme of [dark, light]) {
      for (const key of CORE_SEED_KEYS) {
        assert.match(theme.seeds?.[key] ?? '', OPAQUE_HEX6_RE, `${theme.id}.seeds.${key}`);
      }
      assert.match(theme.seeds?.card ?? '', OPAQUE_HEX6_RE, `${theme.id}.seeds.card`);
      const pairs = [
        ['foreground', 'background'],
        ['foreground', 'card'],
        ['primaryForeground', 'primary'],
      ];
      for (const [fgKey, bgKey] of pairs) {
        const ratio = contrastRatio(theme.seeds[fgKey], theme.seeds[bgKey]);
        assert.ok(ratio >= 4.5, `${theme.id} ${fgKey}/${bgKey} contrast ${ratio.toFixed(2)} < 4.5`);
      }
    }
  });
});
