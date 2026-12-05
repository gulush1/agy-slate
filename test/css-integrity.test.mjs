import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_STYLES_DIR = path.join(ROOT_DIR, 'src', 'styles');
const STYLE_CSS_PATH = path.join(ROOT_DIR, 'style.css');

const { buildCss, lintCssSource, minifyCssCompact } = require('../tools/build-css.cjs');

const EXPECTED_STYLE_MODULES = [
  '00-tokens.css',
  '01-base-layout.css',
  '02-home-studio.css',
  '03-composer-effort.css',
  '04-messages-markdown.css',
  '05-sidebar-nav.css',
  '06-overview-overlays.css',
  '07-settings-panel.css',
  '08-modals-motion.css',
  '09-host-surfaces.css',
  '10-light-theme.css',
  '11-md-reader.css',
];

function hasUtf8Bom(buf) {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
}

test('all 12 src/styles/*.css modules exist, have LF-only encoding without BOM, and pass lintCssSource', () => {
  const actual = fs
    .readdirSync(SRC_STYLES_DIR)
    .filter((name) => name.endsWith('.css'))
    .sort();
  assert.deepEqual(actual, EXPECTED_STYLE_MODULES);

  for (const name of EXPECTED_STYLE_MODULES) {
    const filePath = path.join(SRC_STYLES_DIR, name);
    const raw = fs.readFileSync(filePath);
    assert.equal(hasUtf8Bom(raw), false, `${name} must not contain a UTF-8 BOM`);
    const text = raw.toString('utf8');
    assert.equal(text.includes('\r'), false, `${name} must use LF-only line endings`);
    const lintRes = lintCssSource(text, `src/styles/${name}`);
    assert.ok(lintRes.blocksChecked > 0, `${name} should contain at least one CSS block`);
  }
});

test('style.css on disk matches freshly compiled output byte-for-byte and passes lintCssSource', () => {
  const rawDisk = fs.readFileSync(STYLE_CSS_PATH);
  assert.equal(hasUtf8Bom(rawDisk), false, 'style.css must not contain a UTF-8 BOM');
  const diskCss = rawDisk.toString('utf8');
  assert.equal(diskCss.includes('\r'), false, 'style.css must be LF-only');

  const compiled = buildCss({ write: false });
  assert.equal(compiled.ok, true);
  assert.equal(compiled.files.length, 12);
  assert.equal(diskCss, compiled.css, 'style.css on disk is out of sync with src/styles/*.css');

  const lintRes = lintCssSource(diskCss, 'style.css');
  assert.ok(lintRes.blocksChecked > 100);
});

test('minifyCssCompact produces valid compact LF-only CSS', () => {
  const input = '/* header */\r\n.foo { color: red; background: url("a;b.png"); }\r\n';
  const out = minifyCssCompact(input);
  assert.equal(out, '.foo{color:red;background:url("a;b.png")}\n');
  assert.equal(out.includes('\r'), false);
});

test('lintCssSource rejects BOM, CRLF, unbalanced delimiters, and CSSOM var()+longhand traps', () => {
  assert.throws(() => lintCssSource('\uFEFF.a{color:red}', 'bom.css'), /BOM/i);
  assert.throws(() => lintCssSource('.a{color:red}\r\n', 'crlf.css'), /CRLF/i);
  assert.throws(() => lintCssSource('.a{color:red\r}', 'cr.css'), /CRLF|CR/i);

  assert.throws(() => lintCssSource('.a{color:red', 'open-brace.css'), /unclosed brace/i);
  assert.throws(() => lintCssSource('.a{color:red}}', 'close-brace.css'), /unmatched closing "\}"/i);
  assert.throws(() => lintCssSource('.a{width:calc(1px}', 'open-paren.css'), /unbalanced parentheses|unexpected/i);
  assert.throws(() => lintCssSource('.a{width:calc(1px))}', 'close-paren.css'), /unmatched closing "\)"/i);
  assert.throws(() => lintCssSource('.a[x{color:red}', 'open-bracket.css'), /unbalanced brackets|unexpected/i);
  assert.throws(() => lintCssSource('.a]{color:red}', 'close-bracket.css'), /unmatched closing "\]"/i);
  assert.throws(() => lintCssSource('.a{content:"unterminated}', 'str.css'), /unterminated string/i);
  assert.throws(() => lintCssSource('/* unterminated', 'cmt.css'), /unterminated CSS comment/i);

  assert.throws(
    () => lintCssSource('.trap{background:var(--bg);background-color:#111}', 'trap-bg.css'),
    /CSSOM flattener trap/i
  );
  assert.throws(
    () => lintCssSource('.trap{border:1px solid var(--bd);border-color:#fff}', 'trap-bd.css'),
    /CSSOM flattener trap/i
  );
});

test('style.css preserves key visual invariants and excludes removed regressions', () => {
  const diskCss = fs.readFileSync(STYLE_CSS_PATH, 'utf8');

  // Light theme & 5 palette/preset modes (host, obsidian, warm, claude, alabaster light preset)
  assert.match(diskCss, /\[data-ag-cs-theme="light"\]/);
  for (const palette of ['host', 'obsidian', 'warm', 'claude']) {
    assert.ok(
      diskCss.includes(`[data-ag-cs-palette="${palette}"]`),
      `Missing palette selector for ${palette}`
    );
  }
  assert.ok(
    diskCss.includes('[data-ag-cs-light-preset="alabaster"]'),
    'Missing alabaster light preset selector'
  );

  // Key centering & settings rules
  assert.match(
    diskCss,
    /\[data-testid="input-attachment-remove"\][^}]*align-items:center!important;justify-content:center!important/
  );
  assert.match(
    diskCss,
    /\[data-testid="revert-button"\][^}]*align-items:center!important;justify-content:center!important/
  );
  assert.ok(diskCss.includes('#ag-cs-settings-sec'), 'Missing #ag-cs-settings-sec rules');

  // Removed glide-pill animations must stay absent
  assert.equal(diskCss.includes('glide-pill'), false, 'glide-pill must not be reintroduced');
  assert.equal(diskCss.includes('ag-cs-sidebar-glide-pill'), false, 'sidebar glide pill must stay removed');

  // Composer focus outline must remain neutral (no terracotta #D97757 / rgba(217,119,87))
  const composerIdx = diskCss.indexOf('& .surface-composer-card');
  assert.ok(composerIdx >= 0, 'Missing .surface-composer-card rule');
  const composerRuleLine = diskCss.slice(composerIdx, diskCss.indexOf('\n', composerIdx));
  assert.match(composerRuleLine, /&:focus-within\{border-color:color-mix\(in srgb,var\(--foreground\)/);
  assert.equal(/#d97757|217,\s*119,\s*87|terracotta/i.test(composerRuleLine), false);

  // Antigravity 2.36 / 2.37 surface invariants
  assert.equal(
    diskCss.includes('model-selector-panel"]>:is(div,button,hr,section):not(:first-child)'),
    false,
    'Must not hide 2.37.0 model-selector footer/View Usage'
  );
  assert.ok(
    diskCss.includes('.surface-composer-card:not(.agy-floating-composer-pill'),
    'Must not crush 2.36/2.37 floating composer pill'
  );
  for (const sel of [
    'model-quota-panel',
    'model-selector-plan-footer',
    'model-selector-plan-locked-group',
    'aux-pane-floating-composer',
    'chat-mention-chip',
    'session-ref-pill',
    'plugin-suggestion-card-unavailable',
  ]) {
    assert.ok(diskCss.includes(sel), `Missing Antigravity 2.36/2.37 selector: ${sel}`);
  }
  assert.match(
    diskCss,
    /\.md-table-host\{[^}]*margin-inline-start:0!important[^}]*transform:none!important/,
    'Chat markdown tables must stay flush with the conversation column (no bleed shift)'
  );
  assert.ok(
    diskCss.includes('[data-testid="model-selector-icon"]'),
    'Must hide duplicate 2.38.0 native model-selector-icon beside Prism glyphs'
  );
  assert.match(
    diskCss,
    /\[data-testid="holiday-frost-overlay"\]\{[^}]*bottom:34px!important[^}]*border-radius:14px!important/,
    'Must clip 2.38.0 holiday frost overlay cleanly to the rounded composer input pill'
  );
  assert.ok(
    diskCss.includes('--ag-cs-serif-stack:') && diskCss.includes('[data-ag-cs-chat-font="serif"]'),
    'Must define --ag-cs-serif-stack and [data-ag-cs-chat-font="serif"] response typography'
  );
  assert.ok(
    diskCss.includes('.shimmer-text-track'),
    'Must pause .shimmer-text-track alongside .shimmer-text-mask/.shimmer-text-content to prevent 2.38 sliding shimmer desync'
  );
  assert.equal(
    diskCss.includes('[data-testid="conversation-view"]>div.pointer-events-none{'),
    false,
    'Must not hide non-empty conversation-view pointer-events-none wrappers (hides 2.38 conversation-navigator rail)'
  );
});
