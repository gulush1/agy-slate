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

test('lib/manifest.cjs lists 12 live Ch1 modules, 7 deferred modules, 9 live channels, zero deleted modules, and all files exist on disk', () => {
  assert.equal(manifest.CH1_RUNTIME_PARTS.length, 12);
  assert.equal(manifest.DEFERRED_ROOT_MODULES.length, 7);
  assert.equal(manifest.LIVE_CHANNELS.length, 9);
  assert.equal(manifest.CH1_RUNTIME_PARTS.includes('md-reader.js'), false);
  assert.equal(manifest.DEFERRED_ROOT_MODULES.includes('md-reader.js'), true);
  assert.equal(manifest.LIVE_CHANNELS.includes('mdReader'), true);
  assert.equal(manifest.CH1_RUNTIME_PARTS.includes('chat-exec-viz.js'), false);
  assert.equal(manifest.DEFERRED_ROOT_MODULES.includes('chat-exec-viz.js'), true);
  assert.equal(manifest.LIVE_CHANNELS.includes('chatExecViz'), true);
  assert.equal(manifest.CH1_RUNTIME_PARTS.includes('memory-panel.js'), false);
  assert.equal(manifest.DEFERRED_ROOT_MODULES.includes('memory-panel.js'), true);
  assert.equal(manifest.LIVE_CHANNELS.includes('memoryPanel'), true);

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
    ['buildMemoryPanelChannelExpression', cdp.buildMemoryPanelChannelExpression(null, noCacheOpts)],
    ['MEMORY_PANEL_REMOVE_EXPRESSION', cdp.MEMORY_PANEL_REMOVE_EXPRESSION],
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
  assert.equal(cdp.buildMemoryPanelChannelExpression({ memoryPanel: 'off' }, noCacheOpts), '');

  const ch1Expr = expressions[0][1];
  const ch1Bytes = Buffer.byteLength(ch1Expr, 'utf8');
  assert.ok(ch1Bytes < 465 * 1024, `Ch1 bundle exceeded budget: ${ch1Bytes} bytes`);

  // Regression guard: Ch1 unified bundle must execute cleanly at runtime without TDZ or ReferenceError
  {
    const mkEl = (tag) => {
      const attrs = new Map();
      return {
        tagName: String(tag || 'DIV').toUpperCase(),
        nodeType: 1,
        isConnected: true,
        children: [],
        childElementCount: 0,
        style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        hasAttribute(k) { return attrs.has(k); },
        removeAttribute(k) { attrs.delete(k); },
        appendChild(c) { if (c) c.parentNode = c.parentElement = this; return c; },
        remove() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        getElementsByTagName() { return []; },
        closest() { return null; },
        addEventListener() {},
        removeEventListener() {},
        getAnimations() { return []; },
        getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
      };
    };
    const htmlEl = mkEl('HTML');
    const headEl = mkEl('HEAD');
    const bodyEl = mkEl('BODY');
    const docMock = {
      readyState: 'complete',
      hidden: false,
      documentElement: htmlEl,
      head: headEl,
      body: bodyEl,
      styleSheets: [],
      createElement: (t) => mkEl(t),
      createElementNS: (_ns, t) => mkEl(t),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementsByTagName: () => [],
      getAnimations: () => [],
      hasFocus: () => true,
      addEventListener() {},
      removeEventListener() {},
    };
    const box = {
      document: docMock,
      navigator: { language: 'en-US', userAgent: 'Antigravity/2.40.0' },
      location: { href: 'http://127.0.0.1:0/', pathname: '/' },
      performance: { now: () => 0 },
      setTimeout: () => 1,
      clearTimeout() {},
      setInterval: () => 1,
      clearInterval() {},
      requestAnimationFrame: () => 1,
      cancelAnimationFrame() {},
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      MutationObserver: class { observe() {} disconnect() {} },
      ResizeObserver: class { observe() {} disconnect() {} },
      PerformanceObserver: class { observe() {} disconnect() {} },
      CSSStyleSheet: class {},
      Node: { prototype: {} },
      Element: { prototype: {} },
      Event: class { constructor(t) { this.type = t; } },
      CustomEvent: class { constructor(t) { this.type = t; } },
    };
    box.window = box;
    box.globalThis = box;
    const bootRes = vm.runInNewContext(ch1Expr, box);
    assert.equal(
      String(bootRes?.status || '').startsWith('error:'),
      false,
      `Ch1 bundle threw at boot: ${bootRes?.status}`
    );
    box.__agPrism?.destroy?.();
  }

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
  assert.equal(schemaEntries.length, 24);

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
    'MEMORY_BINDING',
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
    assert.equal(daemonMod.MEMORY_BINDING, '__agPrismMemoryCall');
    assert.equal(cdp.MEMORY_BINDING, '__agPrismMemoryCall');

    // Verify memoryPanel channel disk-cache roundtrip
    const cacheFile = path.join(tmpDir, 'mem-channel-cache.json');
    cdp.resetBundleCacheStats();
    const expr1 = cdp.buildMemoryPanelChannelExpression(null, { cachePath: cacheFile });
    assert.ok(expr1.includes('ag-prism-memory-panel-css'));
    assert.ok(expr1.includes('__agPrismMemoryPanel'));
    assert.equal(cdp.getBundleCacheStats().channelDiskMisses, 1);
    cdp.clearPathFromAllChannelCaches(cacheFile);
    // Force disk hit by clearing RAM cache sig via fresh read after clearing cachedPaths
    const hitDiskRaw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    assert.ok(hitDiskRaw.channels?.memoryPanel?.codeHash, 'memoryPanel channel cache entry must be persisted');

    // Verify CHAT_EXEC_VIZ_REMOVE_EXPRESSION and MEMORY_PANEL_REMOVE_EXPRESSION cover memory DOM artifacts
    assert.ok(cdp.CHAT_EXEC_VIZ_REMOVE_EXPRESSION.includes('.ag-viz-mem-host'));
    assert.ok(cdp.CHAT_EXEC_VIZ_REMOVE_EXPRESSION.includes('data-ag-mem-card'));
    assert.ok(cdp.CHAT_EXEC_VIZ_REMOVE_EXPRESSION.includes('data-ag-mem-project'));
    assert.ok(cdp.MEMORY_PANEL_REMOVE_EXPRESSION.includes('ag-prism-memory-panel-css'));
    assert.ok(cdp.MEMORY_PANEL_REMOVE_EXPRESSION.includes('ag-prism-memory-modal'));
    assert.ok(cdp.MEMORY_PANEL_REMOVE_EXPRESSION.includes('ag-prism-memory-button'));
    assert.ok(cdp.MEMORY_PANEL_REMOVE_EXPRESSION.includes('__agPrismMemoryResolve'));

    // Verify PrismDaemon.handleBindingCall MEMORY_BINDING trusted main-frame guard, 256KB cap, and contextId resolution
    const sentCommands = [];
    const mockEntry = {
      mainFrameId: 'frame-main',
      hasFrameTree: true,
      hostDomVerified: true,
      docGen: 0,
      verifiedDocGen: 0,
      contextFrames: new Map([
        [7, { frameId: 'frame-main', isDefault: true, type: 'default', docGen: 0 }],
        [8, { frameId: 'frame-sub', isDefault: true, type: 'default', docGen: 0 }],
      ]),
      session: {
        closed: false,
        send: async (method, params) => {
          sentCommands.push({ method, params });
          return {};
        },
      },
    };

    // Unverified host DOM must be ignored
    mockEntry.hostDomVerified = false;
    await daemon.handleBindingCall(mockEntry, {
      name: daemonMod.MEMORY_BINDING,
      executionContextId: 7,
      payload: JSON.stringify({ id: 99, method: 'GET', path: '/api/health' }),
    });
    assert.equal(sentCommands.length, 0);
    mockEntry.hostDomVerified = true;

    // Untrusted subframe must be ignored
    await daemon.handleBindingCall(mockEntry, {
      name: daemonMod.MEMORY_BINDING,
      executionContextId: 8,
      payload: JSON.stringify({ id: 1, method: 'GET', path: '/api/health' }),
    });
    assert.equal(sentCommands.length, 0);

    // Oversized payload (> 256KB) must be ignored
    await daemon.handleBindingCall(mockEntry, {
      name: daemonMod.MEMORY_BINDING,
      executionContextId: 7,
      payload: JSON.stringify({ id: 2, method: 'POST', path: '/api/save-fact', body: { pad: 'x'.repeat(270 * 1024) } }),
    });
    assert.equal(sentCommands.length, 0);

    // Negative id must be ignored
    await daemon.handleBindingCall(mockEntry, {
      name: daemonMod.MEMORY_BINDING,
      executionContextId: 7,
      payload: JSON.stringify({ id: -1, method: 'GET', path: '/api/health' }),
    });
    assert.equal(sentCommands.length, 0);

    // Without installed memory plugin (no plugin.json / api.json), memory panel & binding stay cleanly disabled
    const prevEnv = process.env.AGY_MEMORY_API_JSON;
    const fakePluginDir = path.join(tmpDir, 'fake-memory-plugin');
    fs.mkdirSync(path.join(fakePluginDir, 'data'), { recursive: true });
    process.env.AGY_MEMORY_API_JSON = path.join(fakePluginDir, 'data', 'api.json');
    try {
      await daemon.handleBindingCall(mockEntry, {
        name: daemonMod.MEMORY_BINDING,
        executionContextId: 7,
        payload: JSON.stringify({ id: 41, method: 'GET', path: '/api/health' }),
      });
      assert.equal(sentCommands.length, 0);

      // Once memory plugin is installed (plugin.json present), trusted main-frame call resolves via __agPrismMemoryResolve
      fs.writeFileSync(path.join(fakePluginDir, 'plugin.json'), '{"name":"memory"}\n', 'utf8');
      const memBridge = require('../lib/memory-bridge.cjs');
      memBridge.isMemoryPluginInstalled(process.env.AGY_MEMORY_API_JSON, { forceReload: true });
      await daemon.handleBindingCall(mockEntry, {
        name: daemonMod.MEMORY_BINDING,
        executionContextId: 7,
        payload: JSON.stringify({ id: 42, method: 'GET', path: '/api/health' }),
      });
    } finally {
      if (prevEnv === undefined) delete process.env.AGY_MEMORY_API_JSON;
      else process.env.AGY_MEMORY_API_JSON = prevEnv;
      require('../lib/memory-bridge.cjs').isMemoryPluginInstalled(undefined, { forceReload: true });
    }
    assert.equal(sentCommands.length, 1);
    assert.equal(sentCommands[0].method, 'Runtime.evaluate');
    assert.equal(sentCommands[0].params.contextId, 7);
    assert.match(sentCommands[0].params.expression, /^window\.__agPrismMemoryResolve\?\.\(42,/);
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
