import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const manifest = require('../lib/manifest.cjs');
const cdp = require('../cdp.js');
const settingsPanel = require('../settings-panel.js');
const installer = require('../tools/install-plugin.cjs');

const DELETED_MODULES = [
  'ripple-core',
  'vial-core',
  'conv-aura',
  'motion-engine',
  'crystal-prism-core',
  'prism-rim-canvas',
  'home-ripple-host',
];

test('lib/manifest.cjs lists 12 live Ch1 modules, 6 deferred modules, 8 live channels, zero deleted modules, and all files exist on disk', () => {
  assert.equal(manifest.CH1_RUNTIME_PARTS.length, 12);
  assert.equal(manifest.DEFERRED_ROOT_MODULES.length, 6);
  assert.equal(manifest.LIVE_CHANNELS.length, 8);
  assert.equal(manifest.CH1_RUNTIME_PARTS.includes('md-reader.js'), false);
  assert.equal(manifest.DEFERRED_ROOT_MODULES.includes('md-reader.js'), true);
  assert.equal(manifest.LIVE_CHANNELS.includes('mdReader'), true);
  assert.equal(manifest.CH1_RUNTIME_PARTS.includes('chat-exec-viz.js'), false);
  assert.equal(manifest.DEFERRED_ROOT_MODULES.includes('chat-exec-viz.js'), true);
  assert.equal(manifest.LIVE_CHANNELS.includes('chatExecViz'), true);

  const allEntries = [
    ...manifest.CH1_RUNTIME_PARTS,
    ...manifest.DEFERRED_ROOT_MODULES,
    ...manifest.SYNC_ROOT_FILES,
  ];
  for (const deleted of DELETED_MODULES) {
    assert.equal(
      allEntries.some((entry) => entry.includes(deleted)),
      false,
      `Deleted module "${deleted}" must not appear in manifest.cjs`
    );
  }

  for (const rel of allEntries) {
    const full = path.join(ROOT_DIR, rel);
    assert.ok(fs.existsSync(full), `Manifest file missing on disk: ${rel}`);
    assert.ok(fs.statSync(full).isFile(), `Manifest entry is not a file: ${rel}`);
  }

  for (const dirRel of manifest.SYNC_DIRS) {
    const full = path.join(ROOT_DIR, dirRel);
    assert.ok(fs.existsSync(full), `Manifest dir missing on disk: ${dirRel}`);
    assert.ok(fs.statSync(full).isDirectory(), `Manifest dir is not a directory: ${dirRel}`);
  }
});

test('cdp.js channel builders and REMOVE_EXPRESSION compile with vm.Script and satisfy Ch1 budget + src-hash contract', () => {
  const noCacheOpts = { noDiskCache: true };
  const activeMascotCfg = { mascot: 'r:c1,k1,w1', homeLayout: 'studio' };

  const expressions = [
    ['buildInjectExpression', cdp.buildInjectExpression(null, noCacheOpts)],
    ['buildConfigRefreshExpression', cdp.buildConfigRefreshExpression(null)],
    ['buildOmniClientExpression', cdp.buildOmniClientExpression({ baseUrl: 'http://127.0.0.1:0', token: 'test' }, null, noCacheOpts)],
    ['buildInlineDiffInjectExpression', cdp.buildInlineDiffInjectExpression(null, noCacheOpts)],
    ['buildSettingsChannelExpression', cdp.buildSettingsChannelExpression(null, noCacheOpts)],
    ['buildMascotChannelExpression', cdp.buildMascotChannelExpression(activeMascotCfg, noCacheOpts)],
    ['buildHomeStudioChannelExpression', cdp.buildHomeStudioChannelExpression(activeMascotCfg, noCacheOpts)],
    ['buildMdReaderChannelExpression', cdp.buildMdReaderChannelExpression(null, noCacheOpts)],
    ['MD_READER_REMOVE_EXPRESSION', cdp.MD_READER_REMOVE_EXPRESSION],
    ['buildChatExecVizChannelExpression', cdp.buildChatExecVizChannelExpression(null, noCacheOpts)],
    ['CHAT_EXEC_VIZ_REMOVE_EXPRESSION', cdp.CHAT_EXEC_VIZ_REMOVE_EXPRESSION],
    ['REMOVE_EXPRESSION', cdp.REMOVE_EXPRESSION],
  ];

  for (const [name, expr] of expressions) {
    assert.equal(typeof expr, 'string', `${name} must return a string`);
    assert.ok(expr.length > 0, `${name} returned empty expression`);
    assert.doesNotThrow(() => new vm.Script(expr), `${name} must compile as valid JS`);
    const hash = cdp.getExpressionCodeHash(expr);
    assert.equal(typeof hash, 'string', `${name} hash must be string`);
    assert.ok(hash.length > 0, `${name} hash must be non-empty`);
  }

  assert.equal(cdp.buildChatExecVizChannelExpression({ execVizModule: 'off' }, noCacheOpts), '');

  const ch1Expr = expressions[0][1];
  const ch1Bytes = Buffer.byteLength(ch1Expr, 'utf8');
  assert.ok(ch1Bytes < 465 * 1024, `Ch1 bundle exceeded budget: ${ch1Bytes} bytes`);

  // Regression guard: CSS-in-JS folding must NEVER strip descendant space before :is()
  const rawBridge = fs.readFileSync(path.join(ROOT_DIR, 'pulse-vial-bridge.js'), 'utf8');
  const prepBridge = cdp.prepareRuntimePart('pulse-vial-bridge.js', rawBridge);
  assert.equal(prepBridge.includes(']):is(#context-fill'), false, 'Descendant space before :is() was stripped');

  // Regression guard: tokenizeJs/mangleSafeLocals must handle unescaped [ inside regex [...] without corrupting following identifiers
  const rawReader = fs.readFileSync(path.join(ROOT_DIR, 'md-reader.js'), 'utf8');
  const minReader = cdp.minifyJs(rawReader);
  assert.doesNotThrow(() => new vm.Script(minReader), 'Minified md-reader.js must compile cleanly');
  const readerBox = { globalThis: {} };
  readerBox.globalThis = readerBox;
  vm.runInNewContext(minReader, readerBox);
  const parsedMin = readerBox.globalThis.__agPrismMdReader.parseMarkdown('# Hello (`#FC7D5C`)\n\n````carousel\n![A](C:/a.png)\n<!-- slide -->\n![B](C:/b.png)\n````');
  assert.equal(parsedMin.carouselCount, 1, 'Minified md-reader.js must parse 4-backtick carousel without ReferenceError');
  assert.ok(parsedMin.html.includes('ag-md-color'), 'Minified md-reader.js must render hex swatch');

  // Verify fixed data-ag-cs-src-hash cache-key contract across wrapper, Ch1 bundle, and ui-runtime.js
  assert.ok(
    ch1Expr.includes('data-ag-cs-src-hash') || (ch1Expr.includes('cs-src-hash') && ch1Expr.includes('data-ag-')),
    'Ch1 expression must carry data-ag-cs-src-hash cache key'
  );
  const cdpSource = fs.readFileSync(path.join(ROOT_DIR, 'cdp.js'), 'utf8');
  const uiRuntimeSource = fs.readFileSync(path.join(ROOT_DIR, 'ui-runtime.js'), 'utf8');
  assert.ok(cdpSource.includes("'data-ag-cs-src-hash'"), 'cdp.js wrapper must set data-ag-cs-src-hash');
  assert.ok(uiRuntimeSource.includes("'data-ag-cs-src-hash'"), 'ui-runtime.js must read data-ag-cs-src-hash');
});

test('cdp.readWindowsPreferredUiLanguage completes without spawning reg.exe (< 50ms)', () => {
  cdp._setWindowsUiLocaleReaderForTest(null);
  const t0 = performance.now();
  const lang = cdp.readWindowsPreferredUiLanguage();
  const elapsedMs = performance.now() - t0;
  assert.equal(typeof lang, 'string');
  assert.ok(elapsedMs < 50, `readWindowsPreferredUiLanguage took ${elapsedMs.toFixed(2)}ms (expected < 50ms)`);
});

test('100% parity between settings-panel.js PRISM_SETTINGS_SCHEMA and cdp.validateConfigEntry + legacy tolerance', () => {
  const schemaEntries = Object.entries(settingsPanel.PRISM_SETTINGS_SCHEMA);
  assert.equal(schemaEntries.length, 23);

  for (const [key, spec] of schemaEntries) {
    assert.equal(
      cdp.validateConfigEntry(key, spec.default),
      true,
      `Default value ${JSON.stringify(spec.default)} rejected for key ${key}`
    );
    for (const allowedVal of spec.allowed) {
      assert.equal(
        cdp.validateConfigEntry(key, allowedVal),
        true,
        `Allowed value ${JSON.stringify(allowedVal)} rejected for key ${key}`
      );
    }
    if (spec.aliases) {
      for (const aliasKey of Object.keys(spec.aliases)) {
        assert.equal(
          cdp.validateConfigEntry(key, aliasKey),
          true,
          `Alias value ${JSON.stringify(aliasKey)} rejected for key ${key}`
        );
      }
    }
  }
  assert.equal(settingsPanel.PRISM_SETTINGS_SCHEMA.palette.allowed.includes('claude'), true);
  assert.equal(settingsPanel.PRISM_SETTINGS_SCHEMA.palette.aliases, undefined);
  assert.equal(cdp.validateConfigEntry('palette', 'claude'), true);

  // Legacy / unknown keys must be safely rejected by validateConfigEntry and tolerated by reconcile/config-refresh
  assert.equal(cdp.validateConfigEntry('unknownLegacyKey', 'anything'), false);
  assert.equal(cdp.validateConfigEntry('thoughtTranslate', true), false);

  const reconciled = cdp.reconcileConfigAliases({
    palette: 'obsidian',
    thoughtTranslate: true,
    wallpaper: 'aurora',
    periodicModelPicker: true,
    sidebarStudio: true,
    hostLocalization: true,
    suggester: true,
    unknownLegacyExtra: { nested: true },
  });
  assert.equal(reconciled.palette, 'obsidian');
  assert.equal('thoughtTranslate' in reconciled, false);
  assert.equal('wallpaper' in reconciled, false);
  assert.equal('periodicModelPicker' in reconciled, false);
  assert.equal(reconciled.unknownLegacyExtra.nested, true);

  const refreshExpr = cdp.buildConfigRefreshExpression({
    palette: 'obsidian',
    unknownLegacyExtra: 'legacy',
    thoughtTranslate: true,
  });
  assert.doesNotThrow(() => new vm.Script(refreshExpr));
});

test('sidecars/daemon/main.mjs exports daemon symbols and instantiates PrismDaemon cleanly', async () => {
  const daemonMod = await import('../sidecars/daemon/main.mjs');
  for (const sym of [
    'PrismDaemon',
    'METRICS_BINDING',
    'USAGE_BINDING',
    'INLINE_DIFF_BINDING',
    'OMNI_BINDING',
    'OmniServer',
    'resolveUsageCachePath',
  ]) {
    assert.ok(daemonMod[sym] !== undefined, `Missing daemon export: ${sym}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-daemon-test-'));
  try {
    const daemon = new daemonMod.PrismDaemon({
      rootDir: ROOT_DIR,
      bundleCachePath: path.join(tmpDir, 'bundle-cache.json'),
      usageCachePath: path.join(tmpDir, 'obsidian-prism-usage-rollup-cache.json'),
      portFile: path.join(tmpDir, 'DevToolsActivePort'),
      silent: true,
      enabledCheck: () => false,
    });
    assert.equal(daemon.rootDir, ROOT_DIR);
    assert.equal(daemon.running, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('tools/install-plugin.cjs temp-dir sync & pruning removes stale entries while preserving user data', () => {
  const tmpTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-sync-test-'));
  try {
    // Seed stale artifacts that should be pruned
    fs.writeFileSync(path.join(tmpTarget, 'ripple-core.js'), '// stale module\n', 'utf8');
    fs.mkdirSync(path.join(tmpTarget, 'vendor', 'periodic-picker'), { recursive: true });
    fs.writeFileSync(path.join(tmpTarget, 'vendor', 'periodic-picker', 'x.js'), '// stale vendor\n', 'utf8');
    fs.mkdirSync(path.join(tmpTarget, 'assets', 'screenshots'), { recursive: true });
    fs.writeFileSync(path.join(tmpTarget, 'assets', 'screenshots', 'hero.webp'), 'stale-webp', 'utf8');

    // Seed protected user files that must remain untouched
    const cfgSentinel = '{"palette":"obsidian","mascot":"r:c1,k1,w1"}\n';
    const pidSentinel = '{"pid":999999,"token":"keep"}\n';
    const metricsSentinel = '{"tokens":12345}\n';
    fs.writeFileSync(path.join(tmpTarget, 'config.json'), cfgSentinel, 'utf8');
    fs.writeFileSync(path.join(tmpTarget, '.daemon.pid'), pidSentinel, 'utf8');
    fs.mkdirSync(path.join(tmpTarget, 'telemetry'), { recursive: true });
    fs.writeFileSync(path.join(tmpTarget, 'telemetry', 'metrics.json'), metricsSentinel, 'utf8');

    // Perform isolated sync + prune using manifest & install-plugin helpers
    for (const rel of manifest.SYNC_ROOT_FILES) {
      const src = path.join(ROOT_DIR, rel);
      if (fs.existsSync(src) && fs.statSync(src).isFile()) {
        fs.copyFileSync(src, path.join(tmpTarget, rel));
      }
    }
    for (const dirName of manifest.SYNC_DIRS) {
      installer.copyDirRecursiveSync(path.join(ROOT_DIR, dirName), path.join(tmpTarget, dirName));
    }
    const prunedCount = installer.pruneStaleTargetEntriesSync(ROOT_DIR, tmpTarget);
    assert.ok(prunedCount >= 3, `Expected at least 3 pruned entries, got ${prunedCount}`);

    // Verify stale files/dirs removed
    assert.equal(fs.existsSync(path.join(tmpTarget, 'ripple-core.js')), false);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'vendor', 'periodic-picker')), false);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'assets', 'screenshots')), false);

    // Verify live files synced
    assert.equal(fs.existsSync(path.join(tmpTarget, 'ui-runtime.js')), true);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'lib', 'manifest.cjs')), true);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'sidecars', 'daemon', 'main.mjs')), true);
    assert.equal(fs.existsSync(path.join(tmpTarget, 'assets', 'logo.svg')), true);

    // Verify protected user files remain 100% untouched
    assert.equal(fs.readFileSync(path.join(tmpTarget, 'config.json'), 'utf8'), cfgSentinel);
    assert.equal(fs.readFileSync(path.join(tmpTarget, '.daemon.pid'), 'utf8'), pidSentinel);
    assert.equal(fs.readFileSync(path.join(tmpTarget, 'telemetry', 'metrics.json'), 'utf8'), metricsSentinel);
  } finally {
    fs.rmSync(tmpTarget, { recursive: true, force: true });
  }
});
