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
const SETTINGS_CSS_PATH = path.join(ROOT_DIR, 'lib', 'settings-panel.css');
const MD_READER_CSS_PATH = path.join(ROOT_DIR, 'lib', 'md-reader.css');
const HOME_STUDIO_CSS_PATH = path.join(ROOT_DIR, 'lib', 'home-studio.css');
const CHAT_EXEC_VIZ_CSS_PATH = path.join(ROOT_DIR, 'lib', 'chat-exec-viz.css');
const MEMORY_PANEL_CSS_PATH = path.join(ROOT_DIR, 'lib', 'memory-panel.css');
const DEFERRED_CSS_TARGETS = [
  ['lib/settings-panel.css', SETTINGS_CSS_PATH],
  ['lib/md-reader.css', MD_READER_CSS_PATH],
  ['lib/home-studio.css', HOME_STUDIO_CSS_PATH],
  ['lib/chat-exec-viz.css', CHAT_EXEC_VIZ_CSS_PATH],
  ['lib/memory-panel.css', MEMORY_PANEL_CSS_PATH],
];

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
  '12-home-studio-panel.css',
  '13-chat-exec-viz.css',
  '14-memory-panel.css',
];

function hasUtf8Bom(buf) {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
}

test('all 15 src/styles/*.css modules exist, have LF-only encoding without BOM, and pass lintCssSource', () => {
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

test('style.css and deferred lib/*.css on disk match freshly compiled output byte-for-byte and pass lintCssSource', () => {
  const rawDisk = fs.readFileSync(STYLE_CSS_PATH);
  assert.equal(hasUtf8Bom(rawDisk), false, 'style.css must not contain a UTF-8 BOM');
  const diskCss = rawDisk.toString('utf8');
  assert.equal(diskCss.includes('\r'), false, 'style.css must be LF-only');

  const compiled = buildCss({ write: false });
  assert.equal(compiled.ok, true);
  assert.equal(compiled.files.length, 15);
  assert.equal(compiled.coreFiles.length, 10);
  assert.equal(diskCss, compiled.css, 'style.css on disk is out of sync with core src/styles/*.css');

  const lintRes = lintCssSource(diskCss, 'style.css');
  assert.ok(lintRes.blocksChecked > 100);
  assert.equal(/:has\s*\(/i.test(diskCss), false, 'style.css must never contain :has() selectors');

  for (const [relPath, fullPath] of DEFERRED_CSS_TARGETS) {
    const rawDef = fs.readFileSync(fullPath);
    assert.equal(hasUtf8Bom(rawDef), false, `${relPath} must not contain a UTF-8 BOM`);
    const defCss = rawDef.toString('utf8');
    assert.equal(defCss.includes('\r'), false, `${relPath} must use LF-only line endings`);
    assert.ok(compiled.deferred?.[relPath], `Missing compiled.deferred entry for ${relPath}`);
    assert.equal(defCss, compiled.deferred[relPath].css, `${relPath} on disk is out of sync with src/styles`);
    const defLint = lintCssSource(defCss, relPath);
    assert.ok(defLint.blocksChecked > 0, `${relPath} should contain at least one CSS block`);
    assert.equal(/:has\s*\(/i.test(defCss), false, `${relPath} must never contain :has() selectors`);
  }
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
  assert.throws(() => lintCssSource('.a:has(.b){color:red}', 'has.css'), /:has/i);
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
  const settingsCss = fs.readFileSync(SETTINGS_CSS_PATH, 'utf8');
  const mdReaderCss = fs.readFileSync(MD_READER_CSS_PATH, 'utf8');
  const homeStudioCss = fs.readFileSync(HOME_STUDIO_CSS_PATH, 'utf8');
  assert.ok(settingsCss.includes('#ag-cs-settings-sec'), 'Missing #ag-cs-settings-sec rules in lib/settings-panel.css');
  assert.ok(settingsCss.includes('.ag-cs-settings-topdeck'), 'Missing .ag-cs-settings-topdeck rules in lib/settings-panel.css');
  assert.ok(mdReaderCss.includes('.ag-prism-md-shell'), 'Missing .ag-prism-md-shell rules in lib/md-reader.css');
  assert.ok(mdReaderCss.includes('#ag-prism-img-lightbox'), 'Missing #ag-prism-img-lightbox rules in lib/md-reader.css');
  for (const requiredHomeSel of [
    '.ag-cs-home-panel',
    '.ag-cs-home-panel-seat',
    '.ag-cs-home-panel-head',
    '.ag-cs-quota-wrap',
    '@keyframes ag-cs-pulse',
  ]) {
    assert.ok(homeStudioCss.includes(requiredHomeSel), `Missing ${requiredHomeSel} rules in lib/home-studio.css`);
  }
  for (const excludedSel of [
    '.ag-cs-settings-topdeck',
    '.ag-prism-md-shell',
    '#ag-prism-img-lightbox',
    '#ag-prism-md-modal',
    '.ag-cs-home-panel-seat',
    '.ag-cs-home-panel-head',
    '.ag-cs-quota-wrap',
    '@keyframes ag-cs-pulse',
  ]) {
    assert.equal(diskCss.includes(excludedSel), false, `Core style.css must not include deferred selector ${excludedSel}`);
  }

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
  assert.equal(/:has\s*\(/i.test(diskCss), false, 'style.css must never contain :has() selectors');
  assert.doesNotMatch(
    diskCss,
    /\[data-testid="tiling-splitter"\]\{[^}]*position\s*:\s*relative/i,
    'tiling-splitter must preserve native position:absolute so multi-pane splitters do not stack offscreen'
  );
});

function extractCssBlock(css, marker) {
  const m = marker instanceof RegExp ? css.match(marker) : null;
  const idx = m ? m.index : css.indexOf(marker);
  assert.ok(idx >= 0, `Missing CSS block: ${marker}`);
  const openIdx = css.indexOf('{', idx);
  assert.ok(openIdx >= 0, `Missing opening brace for: ${marker}`);
  let depth = 0;
  let quote = '';
  for (let i = openIdx; i < css.length; i++) {
    const ch = css[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return css.slice(openIdx, i + 1);
    }
  }
  assert.fail(`Unclosed CSS block: ${marker}`);
}

test('bridge, omni-viewer, light-theme, token weight, and claude toggle regressions stay fixed', () => {
  // 1) pulse-vial-bridge.js ROOT_ATTRS alignment and claude palette support
  const bridgeSrc = fs.readFileSync(path.join(ROOT_DIR, 'pulse-vial-bridge.js'), 'utf8');
  const rootAttrsMatch = bridgeSrc.match(/const ROOT_ATTRS = \[([\s\S]*?)\]\.map/);
  assert.ok(rootAttrsMatch, 'Missing ROOT_ATTRS in pulse-vial-bridge.js');
  const rootAttrs = Array.from(rootAttrsMatch[1].matchAll(/'([^']+)'/g), (m) => m[1]);
  const destructMatch = bridgeSrc.match(/const \[([^\]]+)\]\s*=\s*ROOT_ATTRS\s*;/);
  assert.ok(destructMatch, 'Missing ROOT_ATTRS destructuring in pulse-vial-bridge.js');
  const destructSlots = destructMatch[1].split(',').map((s) => s.trim());
  assert.equal(destructSlots[rootAttrs.indexOf('lang')], 'R_LANG', 'R_LANG must align with lang in ROOT_ATTRS');
  assert.equal(destructSlots[rootAttrs.indexOf('theme')], 'R_THEME', 'R_THEME must align with theme in ROOT_ATTRS');
  assert.match(
    bridgeSrc,
    /const getPalette\s*=\s*\(\)\s*=>\s*gE\(R_PALETTE,\s*\[[^\]]*'claude'[^\]]*\]/,
    'pulse-vial-bridge.js getPalette() must include claude'
  );
  assert.ok(
    bridgeSrc.includes('[data-pv-pal="claude"]'),
    'pulse-vial-bridge.js SHADOW_CSS must define [data-pv-pal="claude"]'
  );

  // 2) omni-viewer preserves claude without remapping to warm
  const omniClientSrc = fs.readFileSync(path.join(ROOT_DIR, 'vendor', 'omni-viewer', 'omni-client.js'), 'utf8');
  const vsMatch = omniClientSrc.match(/function readVisualState\(\)\s*\{[\s\S]*?\breturn\s*\{[\s\S]*?\};/);
  assert.ok(vsMatch, 'Missing readVisualState() in vendor/omni-viewer/omni-client.js');
  assert.equal(
    /rawPalette\s*===\s*'claude'\s*\?\s*'warm'/.test(vsMatch[0]),
    false,
    'omni-client.js readVisualState() must not remap claude to warm'
  );
  assert.match(vsMatch[0], /\bpalette:\s*rawPalette\b/, 'omni-client.js readVisualState() must return rawPalette');

  const omniServerSrc = fs.readFileSync(path.join(ROOT_DIR, 'vendor', 'omni-viewer', 'omni-server.mjs'), 'utf8');
  assert.match(
    omniServerSrc,
    /const palette\s*=[^\n]*'claude'/,
    'vendor/omni-viewer/omni-server.mjs must allow claude palette'
  );

  // 3) 10-light-theme.css scopes .rounded-full switches and diff-chip entity pills
  const lightThemeCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '10-light-theme.css'), 'utf8');
  assert.match(
    lightThemeCss,
    /&\s+\[data-testid="model-selector-panel"\]\s+:is\(\.agy-overlay-item,\s*\[role="menuitem"\]\)[^\n{]*\.rounded-full:not\(\[role="switch"\]\)/,
    '10-light-theme.css must scope .rounded-full to [data-testid="model-selector-panel"] with :not([role="switch"])'
  );
  assert.match(
    lightThemeCss,
    /:is\(\[data-testid="entity-pill"\],\s*\.inline-pill\):not\(\[data-ag-diff-chip-file="1"\]\)/,
    '10-light-theme.css must exclude [data-ag-diff-chip-file="1"] from entity-pill'
  );

  // 4) 00-tokens.css restores bold 600, mono/Monaco 400 weight, and claude --_kh token
  const tokensCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '00-tokens.css'), 'utf8');
  const darkBodyBlock = extractCssBlock(tokensCss, /&:not\(\[data-ag-cs-theme="light"\]\)\s*>\s*body\s*\{/);
  assert.match(
    darkBodyBlock,
    /&\s*:is\(b,\s*strong\)\s*\{\s*font-weight:\s*600;\s*\}/,
    '00-tokens.css must define :is(b, strong) { font-weight: 600; } under dark body'
  );
  assert.match(
    tokensCss,
    /&:not\(\[data-ag-cs-theme="light"\]\)\s+:is\([^)]*\.monaco-editor[^)]*\.monaco-diff-editor[^)]*\)\s*\{[^}]*font-weight:\s*400;/,
    '00-tokens.css must set font-weight: 400 on Monaco editor surfaces'
  );
  const monoRuleMatch = tokensCss.match(/\.monaco-editor\s+\.view-lines[\s\S]*?\{([^}]*)\}/);
  assert.ok(monoRuleMatch, 'Missing mono font rule in 00-tokens.css');
  assert.match(monoRuleMatch[1], /font-weight:\s*400;/, '00-tokens.css must set font-weight: 400 on mono code rule');
  assert.equal(
    /font-weight:\s*400\s*!important/.test(monoRuleMatch[1]),
    false,
    '00-tokens.css mono font-weight: 400 must not use !important'
  );
  const claudeTokensBlock = extractCssBlock(tokensCss, /&\[data-ag-cs-palette="claude"\]\s*\{/);
  assert.match(claudeTokensBlock, /--_kh:\s*#[0-9a-fA-F]+;/, '00-tokens.css claude block must define --_kh');

  // 5) Overlay lock exclusion and composer/sidebar restyle toggle gates.
  // Geometry lives in palette-agnostic blocks (same (0,3,1) specificity as claude-dark) so every palette shares one layout.
  const GEOMETRY_MARKER = 'html[data-ag-cs-style][data-ag-cs-style][data-ag-cs-style] {';
  const assertPaletteAgnostic = (block, label, checkHex = true) => {
    assert.equal(block.includes('data-ag-cs-palette'), false, `${label} geometry block must be palette-agnostic`);
    if (checkHex) assert.equal(/:\s*#[0-9a-f]{3,8}\b/i.test(block), false, `${label} geometry block must not hardcode hex colors`);
    assert.equal(/rgba\(255,\s*255,\s*255/.test(block), false, `${label} geometry block must not leak dark-mode white tints`);
  };
  const overlaysCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '06-overview-overlays.css'), 'utf8');
  const claudeOverlays = extractCssBlock(overlaysCss, GEOMETRY_MARKER);
  assertPaletteAgnostic(claudeOverlays, '06-overview-overlays.css');
  assert.match(
    claudeOverlays,
    /&:not\(\[data-ag-cs-motion="off"\]\)\s*:is\(\.agy-overlay[^\n{]*:not\(\[data-ag-cs-model-overlay="1"\]\)/,
    '06-overview-overlays.css must exclude [data-ag-cs-model-overlay="1"] in Claude overlay motion block'
  );
  assert.match(
    claudeOverlays,
    /&\s*:is\(\.agy-overlay[^\n{]*:not\(\[data-ag-cs-model-overlay="1"\]\)[^\n{]*\)\s*\{\s*padding:/,
    '06-overview-overlays.css must exclude [data-ag-cs-model-overlay="1"] in Claude overlay padding block'
  );

  const composerCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '03-composer-effort.css'), 'utf8');
  const claudeComposer = extractCssBlock(
    composerCss,
    'html[data-ag-cs-style][data-ag-cs-palette="claude"]:not([data-ag-cs-theme="light"])'
  );
  const claudeComposerGated = extractCssBlock(claudeComposer, '&[data-ag-cs-composer="on"]');
  assert.ok(claudeComposerGated.includes('.surface-composer-card'));
  assert.ok(claudeComposerGated.includes('[data-testid="send-button"]::after'));
  assert.ok(claudeComposer.includes('.agy-scroll-bottom') && !claudeComposerGated.includes('.agy-scroll-bottom'));
  const composerGeometry = extractCssBlock(composerCss, GEOMETRY_MARKER);
  assertPaletteAgnostic(composerGeometry, '03-composer-effort.css');
  assert.ok(extractCssBlock(composerGeometry, '&[data-ag-cs-composer="on"]').includes('border-radius: 14px'));

  const sidebarCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '05-sidebar-nav.css'), 'utf8');
  const claudeSidebar = extractCssBlock(
    sidebarCss,
    'html[data-ag-cs-style][data-ag-cs-palette="claude"]:not([data-ag-cs-theme="light"])'
  );
  const claudeSidebarGated = extractCssBlock(claudeSidebar, '&[data-ag-cs-sidebar="on"]');
  assert.ok(
    claudeSidebar.includes('[data-testid="sidebar-split"] > div.flex {') &&
      !claudeSidebarGated.includes('[data-testid="sidebar-split"] > div.flex {'),
    '05-sidebar-nav.css must keep #1F1F1F sidebar surface rule outside [data-ag-cs-sidebar="on"]'
  );
  assert.ok(claudeSidebarGated.includes('[data-testid="new-conversation-button"]'));
  assert.ok(claudeSidebarGated.includes('[data-testid="conversation-row-sidebar"]'));
  assert.ok(claudeSidebarGated.includes('[data-testid="section-header"]'));
  assert.ok(claudeSidebarGated.includes('button[data-testid="project-header"]'));
  // 05 merges Claude geometry straight into the palette-agnostic base sidebar block.
  const sidebarGeometry = extractCssBlock(sidebarCss, 'html[data-ag-cs-style] {');
  assertPaletteAgnostic(sidebarGeometry, '05-sidebar-nav.css', false);
  const sidebarGeometryGated = extractCssBlock(sidebarGeometry, '&[data-ag-cs-sidebar="on"]');
  assert.match(sidebarGeometryGated, /\[data-testid="conversation-row-sidebar"\], \.agy-sidebar-row\) \{\s*contain: layout style paint;\s*--ag-sb-row-pr: 10px;/);
  assert.ok(sidebarGeometryGated.includes('svg[fill="none"]:not([data-ag-no-stroke]):not(.ag-solar-ic)'));
  assert.ok(sidebarGeometryGated.includes('button[data-testid="project-header"]'));
  for (const name of ['04-messages-markdown.css', '07-settings-panel.css']) {
    const css = fs.readFileSync(path.join(SRC_STYLES_DIR, name), 'utf8');
    assertPaletteAgnostic(extractCssBlock(css, GEOMETRY_MARKER), name);
  }
});

test('src/styles modules and ui-runtime eliminate universal sibling bombs, broad :hover descendants, and pace 300Hz animations', () => {
  for (const name of [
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
    '12-home-studio-panel.css',
  ]) {
    const css = fs.readFileSync(path.join(SRC_STYLES_DIR, name), 'utf8');
    assert.equal(/>\s*\*\s*\+\s*\*/.test(css), false, `${name} must not use universal sibling > * + * rules`);
    assert.equal(/:hover\s+:is\(svg\b/.test(css), false, `${name} must not use broad :hover :is(svg, ...) descendant rules`);
  }

  const veilCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '02-home-studio.css'), 'utf8');
  assert.match(veilCss, /#ag-prism-chat-veil\s*\{[^}]*pointer-events:\s*none\s*!important/, 'chat-switch veil must remain non-blocking');

  const uiRuntimeSrc = fs.readFileSync(path.join(ROOT_DIR, 'ui-runtime.js'), 'utf8');
  for (const animName of [
    'ag-cs-row-text-shimmer',
    'ag-shimmer-mask',
    'ag-shimmer-track',
    'ag-cs-orbit-spin',
    'ag-cs-unread-spark',
    'ag-cs-pulse',
    'ag-viz-dot-pulse',
    'ag-viz-bar-live',
  ]) {
    assert.ok(uiRuntimeSrc.includes(`'${animName}'`), `STEPPED_ANIM_PACER must include ${animName}`);
  }
  const modalsCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '08-modals-motion.css'), 'utf8');
  const blurBlock = extractCssBlock(
    modalsCss,
    'html[data-ag-cs-style]:is([data-ag-cs-win-blur="1"], [data-ag-lb-open="1"]):not(#_)'
  );
  assert.equal(
    /^\{\s*--ag-row-shimmer-play:\s*paused/m.test(blurBlock),
    false,
    'win-blur rule must never mutate inherited --ag-row-shimmer-play directly on html root'
  );
  assert.equal(
    />\s*span:first-(?:child|of-type)|>\s*\.shrink-0::after/.test(blurBlock),
    false,
    'win-blur rule must target parent attributes rather than rightmost span/.shrink-0 subjects'
  );
  const isMatch = /&\s*:is\s*\(/.exec(blurBlock);
  assert.ok(isMatch, 'win-blur rule must contain an & :is(...) selector group');
  let parenDepth = 0;
  let isEnd = -1;
  const isOpenIdx = blurBlock.indexOf('(', isMatch.index);
  for (let i = isOpenIdx; i < blurBlock.length; i++) {
    if (blurBlock[i] === '(') parenDepth += 1;
    else if (blurBlock[i] === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        isEnd = i;
        break;
      }
    }
  }
  assert.ok(isEnd > isOpenIdx, 'win-blur & :is(...) group must have matching closing parenthesis');
  const isInner = blurBlock.slice(isOpenIdx + 1, isEnd);
  const isItems = isInner
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  assert.ok(isItems.length > 0, 'win-blur & :is(...) group must not be empty');
  for (const item of isItems) {
    const unquoted = item.replace(/"[^"]*"|'[^']*'/g, '""');
    assert.equal(
      /\s|[>+~]/.test(unquoted),
      false,
      `win-blur & :is(...) item must be a flat single-element selector without combinators: ${item}`
    );
  }
  const outsideIs = blurBlock.slice(0, isMatch.index) + blurBlock.slice(isEnd + 1);
  assert.equal(
    isInner.includes('.ag-cs-home-stat-value'),
    false,
    '& [data-skeleton] .ag-cs-home-stat-value must not be placed inside :is(...)'
  );
  assert.match(
    outsideIs,
    /&\s*\[data-skeleton\]\s+\.ag-cs-home-stat-value\b/,
    'win-blur rule must include & [data-skeleton] .ag-cs-home-stat-value outside :is(...)'
  );
  assert.ok(uiRuntimeSrc.includes("':has(:is(:focus-visible))'"), 'patchHostTailwindHas must rewrite AG 2.39 :has(:is(:focus-visible)) rules');
  assert.ok(uiRuntimeSrc.includes('__agPrismFreezeFlight'), 'ui-runtime.js must expose passive __agPrismFreezeFlight recorder');
});

test('style.css blocks conversation-view transitions and hides veiled autoscroll-viewport', () => {
  const diskCss = fs.readFileSync(STYLE_CSS_PATH, 'utf8');
  assert.match(
    diskCss,
    /&\s+\[data-testid="conversation-view"\]\{[^}]*transition:none!important/,
    'compiled style.css must set transition:none!important on [data-testid="conversation-view"]'
  );
  assert.match(
    diskCss,
    /\[data-testid="conversation-view"\]\[data-ag-chat-veil="1"\]\s+\[data-testid="autoscroll-viewport"\]\{[^}]*visibility:hidden!important/,
    'compiled style.css must set visibility:hidden!important on veiled [data-testid="autoscroll-viewport"]'
  );
});

test('compiled style.css and deferred studio/exec-viz CSS declare native steps() timing on all 8 Prism animations without linear fallback', () => {
  const styleCss = fs.readFileSync(STYLE_CSS_PATH, 'utf8');
  const homeStudioCss = fs.readFileSync(HOME_STUDIO_CSS_PATH, 'utf8');
  const chatExecVizCss = fs.readFileSync(CHAT_EXEC_VIZ_CSS_PATH, 'utf8');

  const coreStepped = [
    ['ag-shimmer-mask', /animation:ag-shimmer-mask\s+1\.7s\s+steps\(51\)\s+infinite!important/g],
    ['ag-shimmer-track', /animation:ag-shimmer-track\s+1\.7s\s+steps\(51\)\s+infinite!important/g],
    ['ag-cs-orbit-spin', /animation:ag-cs-orbit-spin\s+\.9s\s+steps\(27\)\s+infinite(?:!important)?/g],
    ['ag-cs-unread-spark', /animation:ag-cs-unread-spark\s+2\.6s\s+steps\(26\)\s+infinite/g],
    ['ag-cs-row-text-shimmer', /animation:ag-cs-row-text-shimmer\s+1\.5s\s+steps\(45\)\s+infinite!important/g],
  ];

  for (const [name, expectedRe] of coreStepped) {
    const matches = styleCss.match(expectedRe) || [];
    assert.ok(matches.length >= 1, `style.css must declare native steps() timing on ${name}`);
    const allAnims = [...styleCss.matchAll(new RegExp(`animation:${name}\\b[^;{}]*`, 'g'))];
    assert.ok(allAnims.length >= 1, `style.css must contain animation:${name} declaration(s)`);
    for (const m of allAnims) {
      assert.match(m[0], /\bsteps\(\d+\)/, `style.css ${name} declaration must use steps(): ${m[0]}`);
      assert.equal(/\blinear\b/i.test(m[0]), false, `style.css ${name} must not use linear timing: ${m[0]}`);
    }
  }
  assert.match(
    styleCss,
    /animation-name:ag-cs-orbit-spin!important;[^}]*animation-duration:\.9s!important;[^}]*animation-timing-function:steps\(27\)!important/,
    'style.css .animate-spin:not(svg) rule must set animation-timing-function:steps(27)!important'
  );

  assert.equal(styleCss.includes('ag-shimmer-mask 1.7s linear'), false, 'style.css must have zero ag-shimmer-mask 1.7s linear');
  assert.equal(styleCss.includes('ag-cs-orbit-spin .85s linear'), false, 'style.css must have zero ag-cs-orbit-spin .85s linear');

  const deferredChecks = [
    ['lib/home-studio.css', homeStudioCss, 'ag-cs-pulse', /animation:ag-cs-pulse\s+1\.5s\s+steps\(15\)\s+infinite/g],
    ['lib/chat-exec-viz.css', chatExecVizCss, 'ag-viz-dot-pulse', /animation:ag-viz-dot-pulse\s+1\.5s\s+steps\(15\)\s+infinite/g],
    ['lib/chat-exec-viz.css', chatExecVizCss, 'ag-viz-bar-live', /animation:ag-viz-bar-live\s+1\.5s\s+steps\(15\)\s+infinite/g],
  ];
  for (const [label, cssText, animName, expectedRe] of deferredChecks) {
    const matches = cssText.match(expectedRe) || [];
    assert.ok(matches.length >= 1, `${label} must declare native steps() timing on ${animName}`);
    const allAnims = [...cssText.matchAll(new RegExp(`animation:${animName}\\b[^;{}]*`, 'g'))];
    assert.ok(allAnims.length >= 1, `${label} must contain animation:${animName} declaration(s)`);
    for (const m of allAnims) {
      assert.match(m[0], /\bsteps\(\d+\)/, `${label} ${animName} declaration must use steps(): ${m[0]}`);
      assert.equal(/\blinear\b/i.test(m[0]), false, `${label} ${animName} must not use linear timing: ${m[0]}`);
    }
  }
});

test('hover-action rows, aux tabs, project headers, and popups keep non-overlapping clearance and concentric 10px/4px/6px radii', () => {
  const overlaysCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '06-overview-overlays.css'), 'utf8');
  const sidebarCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '05-sidebar-nav.css'), 'utf8');
  const modalsCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '08-modals-motion.css'), 'utf8');
  const surfacesCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '09-host-surfaces.css'), 'utf8');
  const uiRuntimeSrc = fs.readFileSync(path.join(ROOT_DIR, 'ui-runtime.js'), 'utf8');

  assert.match(overlaysCss, /& \.agy-hover-row[\s\S]*padding-right:\s*34px\s*!important/, '06 must reserve right clearance on hovered .agy-hover-row');
  assert.match(overlaysCss, /\[data-testid\^="aux-terminal-row-"\]:is\(:hover, :focus-visible, :focus-within\)\s*\{\s*padding-right:\s*60px\s*!important/, '06 must reserve wider right clearance on 2-button terminal rows');
  assert.match(overlaysCss, /& \.agy-aux-tab[\s\S]*--ag-tab-m:\s*linear-gradient/, '06 must fade .agy-aux-tab-title before close button');
  assert.match(overlaysCss, /:not\(\[data-ag-cs-overview-shell="1"\]\)[\s\S]*\.agy-overlay-item/, '06 must exclude overview shell from generic menu button padding');
  assert.match(overlaysCss, /& \[data-hover-card-popup\],[\s\S]*?border-radius:\s*10px\s*!important/, '06 popups/hover-cards must use concentric 10px outer radius');
  assert.match(overlaysCss, /& :is\(\.agy-overlay-item, \[role="menuitem"[^\n]*\)\s*\{\s*border-radius:\s*6px\s*!important/, '06 popup items must use concentric 6px inner radius');
  assert.match(modalsCss, /:is\(\.ag-cs-ctx-menu, \.ag-cs-ctx-toast\)[\s\S]*border-radius:\s*10px\s*!important/, '08 ctx menu/toast must use 10px outer radius');
  assert.match(surfacesCss, /& :is\(\.agy-fastpick,[\s\S]*border-radius:\s*10px\s*!important/, '09 fastpick must use 10px outer radius');
  assert.match(surfacesCss, /\[data-testid="background-task-row"\]\)[\s\S]*border-radius:\s*var\(--ag-cs-r-btn-sm,\s*6px\)\s*!important/, '09 background-task-row must use concentric 6px radius');
  assert.match(sidebarCss, /\[data-testid="project-header-container"\][\s\S]*&:is\(:hover, :focus-within\) button\[data-testid="project-header"\][\s\S]*padding-right:\s*58px\s*!important/, '05 must reserve right clearance for project header hover actions');
  assert.equal(uiRuntimeSrc.includes('--ag-hr-mask'), false, 'ui-runtime must not carry dead --ag-hr-mask rewrite');

  const composerCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '03-composer-effort.css'), 'utf8');
  assert.match(composerCss, /& > div\.border-b\s*\{\s*position:\s*relative\s*!important;/, '03 composer attachments row must stay in-flow (relative) so it never overlaps home pickers');
  assert.equal(composerCss.includes('bottom: calc(100% + 6px)'), false, '03 must not absolutely float attachment strip into pickers above composer');
});

test('Wave 4 layout containment and native CSS ping steps() pacing stay intact', () => {
  const baseLayoutCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '01-base-layout.css'), 'utf8');
  const viewportBlock = extractCssBlock(baseLayoutCss, '& [data-testid="autoscroll-viewport"]');

  let braceDepth = 0;
  let directViewportDecls = '';
  for (let i = 0; i < viewportBlock.length; i++) {
    const ch = viewportBlock[i];
    if (ch === '{') {
      braceDepth += 1;
      continue;
    }
    if (ch === '}') {
      braceDepth -= 1;
      continue;
    }
    if (braceDepth === 1) directViewportDecls += ch;
  }
  assert.match(
    directViewportDecls,
    /\bcontain\s*:\s*layout\s+style(?:\s*!important)?\s*;/,
    '01-base-layout.css must declare contain: layout style directly on [data-testid="autoscroll-viewport"]'
  );

  const turnScope = /div\.flex\.items-start\s*>\s*div\.scroll-mt-4/.test(viewportBlock) ? viewportBlock : baseLayoutCss;
  const turnContainBlock = extractCssBlock(turnScope, /div\.flex\.items-start\s*>\s*div\.scroll-mt-4/);
  assert.match(
    turnContainBlock,
    /\bcontain\s*:\s*layout\s+style(?:\s*!important)?\s*;/,
    '01-base-layout.css must declare contain: layout style on div.flex.items-start > div.scroll-mt-4'
  );

  const modalsCss = fs
    .readFileSync(path.join(SRC_STYLES_DIR, '08-modals-motion.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const pingMatches = [...modalsCss.matchAll(/\.animate-ping\b/g)];
  assert.ok(pingMatches.length >= 1, '08-modals-motion.css must style .animate-ping');
  const pingHasSteps20 = pingMatches.some((m) => {
    const block = extractCssBlock(modalsCss.slice(m.index), /\.animate-ping\b/);
    return /\banimation(?:-timing-function)?\s*:[^;}]*\bsteps\(\s*20\s*\)/.test(block);
  });
  assert.equal(
    pingHasSteps20,
    true,
    '08-modals-motion.css must pace .animate-ping with steps(20)'
  );
});

test('AG 2.41.3 regressions: nested Base UI submenu positioners stay visible and model trigger label keeps descenders unclipped', () => {
  const overlaysCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '06-overview-overlays.css'), 'utf8');
  const composerCss = fs.readFileSync(path.join(SRC_STYLES_DIR, '03-composer-effort.css'), 'utf8');

  const groupPresLine = overlaysCss
    .split(/\r?\n/)
    .find((line) => line.includes('[role="group"]:not([data-testid="model-selector-plan-locked-group"]) > div[role="presentation"]'));
  assert.ok(groupPresLine, '06-overview-overlays.css must contain the overlay group header hide selector');
  for (const guard of [
    ':not([data-nested])',
    ':not([data-side])',
    ':not([data-align])',
    ':not([data-open])',
    ':not([data-closed])',
    ':not([style*="transform"])',
    ':not([style*="position:"])',
  ]) {
    assert.ok(
      groupPresLine.includes(guard),
      `06-overview-overlays.css group header hide rule must exclude Base UI submenu positioners (${guard})`
    );
  }

  for (const selRe of [
    /& \[data-testid="model-selector-trigger"\] > span:not\(\.ag-cs-model-glyph\)/,
    /&\[data-t~="1"\] \[data-testid="model-selector-trigger"\] > span:not\(\.ag-cs-model-glyph\)/,
    /& \[data-testid="permissions-selector-trigger"\] > span/,
    /&\[data-t~="2"\] \[data-testid="permissions-selector-trigger"\] > span/,
  ]) {
    const block = extractCssBlock(composerCss, selRe);
    assert.match(block, /\boverflow-x\s*:\s*clip\s*!important\s*;/, `${selRe} must clip only horizontally`);
    assert.match(block, /\boverflow-y\s*:\s*visible\s*!important\s*;/, `${selRe} must keep vertical descenders visible`);
    assert.equal(
      /\boverflow\s*:\s*hidden\b/.test(block),
      false,
      `${selRe} must not force overflow: hidden (clips AG 2.41.3 text-box trimmed descenders)`
    );
  }
});
