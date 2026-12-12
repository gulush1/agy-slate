import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const i18nCore = require('../i18n-core.js');
const i18nLocales = require('../i18n-locales.js');
const settingsPanel = require('../settings-panel.js');
const usageCore = require('../usage-core.js');
const pulseBridge = require('../pulse-vial-bridge.js');
const contextMenuBtw = require('../context-menu-btw.js');
const streamChoreo = require('../stream-choreography.js');
const modelGlyphCrystal = require('../model-glyph-crystal.js');
const hostWorkbenchEnhancer = require('../host-workbench-enhancer.js');
const chatExecViz = require('../chat-exec-viz.js');
const cdp = require('../cdp.js');

function createMiniDom() {
  const attrs = (el) => el._attrs;
  class MiniElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this._attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.parentElement = null;
      this.style = {
        _props: new Map(),
        setProperty: (k, v) => this.style._props.set(k, String(v)),
        removeProperty: (k) => this.style._props.delete(k),
      };
      this.listeners = new Map();
      this.hidden = false;
      this.tabIndex = 0;
      this.isConnected = false;
      this._text = '';
      this._innerHTML = '';
      this.classList = {
        _set: new Set(),
        add: (...cls) => {
          for (const c of cls) if (c) this.classList._set.add(c);
          this._attrs.set('class', Array.from(this.classList._set).join(' '));
        },
        remove: (...cls) => {
          for (const c of cls) this.classList._set.delete(c);
          this._attrs.set('class', Array.from(this.classList._set).join(' '));
        },
        contains: (c) => this.classList._set.has(c),
      };
    }
    get id() {
      return this._attrs.get('id') || '';
    }
    set id(v) {
      this._attrs.set('id', String(v));
    }
    get className() {
      return this._attrs.get('class') || '';
    }
    set className(v) {
      this.classList._set = new Set(String(v || '').split(/\s+/).filter(Boolean));
      this._attrs.set('class', String(v || ''));
    }
    get textContent() {
      if (this._text) return this._text;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._text = String(v ?? '');
      this.children = [];
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
    }
    setAttribute(k, v) {
      const key = String(k);
      if (key === 'class') this.className = v;
      else attrs(this).set(key, String(v));
    }
    getAttribute(k) {
      return attrs(this).has(String(k)) ? attrs(this).get(String(k)) : null;
    }
    hasAttribute(k) {
      return attrs(this).has(String(k));
    }
    removeAttribute(k) {
      attrs(this).delete(String(k));
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      child.parentElement = this;
      child.isConnected = this.isConnected;
      const markConn = (n, conn) => {
        n.isConnected = conn;
        for (const ch of n.children || []) markConn(ch, conn);
      };
      markConn(child, this.isConnected);
      this.children.push(child);
      return child;
    }
    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      }
      this.parentNode = null;
      this.parentElement = null;
      this.isConnected = false;
    }
    contains(node) {
      if (node === this) return true;
      return this.children.some((c) => c.contains?.(node));
    }
    addEventListener(ev, fn) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
      this.listeners.get(ev).add(fn);
    }
    removeEventListener(ev, fn) {
      this.listeners.get(ev)?.delete(fn);
    }
    dispatchEvent(ev) {
      for (const fn of this.listeners.get(ev?.type) || []) fn(ev);
      return true;
    }
    _matchesSingle(sel) {
      const s = sel.trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      const attrMatch = /^([a-z0-9_-]*)\[([^\]=]+)(?:="([^"]*)")?\]$/i.exec(s);
      if (attrMatch) {
        const [, tag, attrName, attrVal] = attrMatch;
        if (tag && this.tagName !== tag.toUpperCase()) return false;
        if (!this.hasAttribute(attrName)) return false;
        return attrVal === undefined ? true : this.getAttribute(attrName) === attrVal;
      }
      if (s.includes('.')) {
        const [tag, ...classes] = s.split('.');
        if (tag && this.tagName !== tag.toUpperCase()) return false;
        return classes.every((c) => this.classList.contains(c));
      }
      return this.tagName === s.toUpperCase();
    }
    matches(selector) {
      return String(selector)
        .split(',')
        .some((part) => {
          const tokens = part.trim().split(/\s+/);
          return this._matchesSingle(tokens[tokens.length - 1]);
        });
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const parts = String(selector).split(',').map((p) => p.trim()).filter(Boolean);
      const walk = (node) => {
        for (const ch of node.children || []) {
          for (const part of parts) {
            const chain = part.split(/\s+/);
            if (chain.length === 1 && ch._matchesSingle(chain[0])) {
              out.push(ch);
              break;
            }
            if (chain.length === 2 && ch._matchesSingle(chain[1]) && ch.parentElement?.closest?.(chain[0])) {
              out.push(ch);
              break;
            }
          }
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 248, height: 220 };
    }
  }

  const rootEl = new MiniElement('html');
  rootEl.isConnected = true;
  const headEl = new MiniElement('head');
  const bodyEl = new MiniElement('body');
  rootEl.appendChild(headEl);
  rootEl.appendChild(bodyEl);
  const doc = {
    documentElement: rootEl,
    head: headEl,
    body: bodyEl,
    createElement: (tag) => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    getElementById: (id) => rootEl.querySelector(`#${id}`),
    querySelector: (s) => rootEl.querySelector(s),
    querySelectorAll: (s) => rootEl.querySelectorAll(s),
    addEventListener: (ev, fn) => rootEl.addEventListener(ev, fn),
    removeEventListener: (ev, fn) => rootEl.removeEventListener(ev, fn),
  };
  return { doc, rootEl, bodyEl, headEl };
}

test('i18n-core.js exports SUPPORTED_LANG_IDS and normalizes locale variants cleanly', () => {
  assert.deepEqual(i18nCore.SUPPORTED_LANG_IDS, ['auto', 'en', 'ru']);
  assert.equal(i18nCore.normalizeLanguage('ru-RU'), 'ru');
  assert.equal(i18nCore.normalizeLanguage('en-US'), 'en');
  assert.equal(i18nCore.normalizeLanguage('fr'), 'en');
  assert.equal(i18nCore.normalizeLanguage('auto'), 'en');
  assert.equal(i18nCore.normalizeLanguage('auto', 'ru'), 'ru');
  assert.equal(i18nCore.normalizeLanguage(null, 'ru'), 'ru');
});

test('i18n-locales.js has exact en/ru key parity, zero empty strings, and zero \\u04xx escapes', () => {
  assert.deepEqual(i18nLocales.SUPPORTED_LANGS, ['en', 'ru']);

  const enKeys = Object.keys(i18nLocales.UI_STRINGS.en).sort();
  const ruKeys = Object.keys(i18nLocales.UI_STRINGS.ru).sort();
  assert.deepEqual(enKeys, ruKeys);
  assert.ok(enKeys.length > 50);

  for (const k of enKeys) {
    const enVal = i18nLocales.UI_STRINGS.en[k];
    const ruVal = i18nLocales.UI_STRINGS.ru[k];
    assert.equal(typeof enVal, 'string');
    assert.equal(typeof ruVal, 'string');
    assert.ok(enVal.trim().length > 0, `Empty en string for key ${k}`);
    assert.ok(ruVal.trim().length > 0, `Empty ru string for key ${k}`);
  }

  const localeSrc = fs.readFileSync(path.join(ROOT_DIR, 'i18n-locales.js'), 'utf8');
  assert.equal(/\\u04[0-9a-fA-F]{2}/.test(localeSrc), false, 'i18n-locales.js must not contain \\u04xx escapes');

  const enResolved = i18nLocales.resolveUiStrings('en');
  const ruResolved = i18nLocales.resolveUiStrings('ru');
  assert.equal(enResolved.subTabAppearance, 'Appearance');
  assert.equal(ruResolved.subTabAppearance, 'Оформление');
  assert.equal(enResolved.setExecVizTitle, 'Execution Visualizer');
  assert.equal(ruResolved.setExecVizTitle, 'Визуализатор выполнения');
  assert.equal(enResolved.showMoreN(3), 'Show 3 more');
  assert.equal(ruResolved.showMoreN(3), 'Показать ещё 3');
  assert.equal(typeof ruResolved.swarmSplitSub(70, 30), 'string');
});

test('settings-panel.js exports schema/helpers, round-trips export/import, and has zero \\u04xx escapes', () => {
  for (const key of [
    'SETTINGS_SEC_ID',
    'PRISM_SETTINGS_SCHEMA',
    'parseMascotSpec',
    'encodeMascotSpec',
    'getDefaultSettingsPatch',
    'buildSanitizedConfigExport',
    'validateImportedConfigJson',
    'mountOrSyncSettingsSection',
  ]) {
    assert.ok(settingsPanel[key] !== undefined, `Missing settings-panel export: ${key}`);
  }

  const settingsSrc = fs.readFileSync(path.join(ROOT_DIR, 'settings-panel.js'), 'utf8');
  assert.equal(/\\u04[0-9a-fA-F]{2}/.test(settingsSrc), false, 'settings-panel.js must not contain \\u04xx escapes');

  const defaults = settingsPanel.getDefaultSettingsPatch();
  assert.equal(Object.keys(defaults).length, Object.keys(settingsPanel.PRISM_SETTINGS_SCHEMA).length);
  assert.equal(defaults.palette, 'host');
  assert.equal(defaults.language, 'auto');
  assert.equal(defaults.execVizModule, 'on');

  const exported = settingsPanel.buildSanitizedConfigExport(
    {
      palette: 'obsidian',
      lightPreset: 'alabaster',
      mascot: 'r:c1,k1,w1',
      language: 'ru',
      composerRestyle: false,
    },
    null,
    '1.0.8-beta.2'
  );
  assert.equal(exported.schema, 'obsidian-prism-config-v1');
  const roundTrip = settingsPanel.validateImportedConfigJson(JSON.stringify(exported));
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.settings.palette, 'obsidian');
  assert.equal(roundTrip.settings.lightPreset, 'alabaster');
  assert.equal(roundTrip.settings.mascot, 'r:c1,k1,w1');
  assert.equal(roundTrip.settings.language, 'ru');
  assert.equal(roundTrip.settings.composerRestyle, false);
  assert.equal(roundTrip.settings.execVizModule, 'on');

  const boolExecViz = settingsPanel.validateImportedConfigJson('{"execVizModule":false}');
  assert.equal(boolExecViz.ok, true);
  assert.equal(boolExecViz.settings.execVizModule, 'off');

  // Reject invalid JSON, non-object JSON, oversized payload, and empty/unrecognized keys
  assert.deepEqual(settingsPanel.validateImportedConfigJson('{bad json'), { ok: false, error: 'invalid-json' });
  assert.deepEqual(settingsPanel.validateImportedConfigJson('[1,2,3]'), { ok: false, error: 'invalid-root' });
  assert.deepEqual(settingsPanel.validateImportedConfigJson('x'.repeat(131073)), { ok: false, error: 'payload-too-large' });
  assert.deepEqual(settingsPanel.validateImportedConfigJson('{"unknownKey":1,"apiKey":"secret"}'), {
    ok: false,
    error: 'no-valid-keys',
  });

  // Safe no-op without document, and clean mount inside minimal DOM
  assert.doesNotThrow(() => settingsPanel.mountOrSyncSettingsSection({ getLang: () => 'en', uiText: () => ({}) }));

  const prevDoc = globalThis.document;
  const prevStorage = globalThis.localStorage;
  try {
    const { doc, bodyEl } = createMiniDom();
    const dlg = doc.createElement('div');
    dlg.setAttribute('role', 'dialog');
    const panel = doc.createElement('div');
    panel.className = 'p-6';
    const h2 = doc.createElement('h2');
    h2.textContent = 'Appearance';
    const hostGroup = doc.createElement('div');
    hostGroup.className = 'space-y-2';
    panel.appendChild(h2);
    panel.appendChild(hostGroup);
    dlg.appendChild(panel);
    bodyEl.appendChild(dlg);

    const storeMap = new Map();
    globalThis.document = doc;
    globalThis.localStorage = {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => storeMap.set(k, String(v)),
      removeItem: (k) => storeMap.delete(k),
    };

    const cfg = { ...defaults, language: 'ru' };
    settingsPanel.mountOrSyncSettingsSection({
      version: '1.0.8-beta.2',
      getLang: () => 'ru',
      uiText: (l) => i18nLocales.resolveUiStrings(l),
      i18nCore,
      getConfig: () => cfg,
      saveSetting: (k, v) => { cfg[k] = v; },
      saveSettingsBatch: (p) => Object.assign(cfg, p),
      lazyFold: false,
    });
    const mounted = doc.getElementById(settingsPanel.SETTINGS_SEC_ID);
    assert.ok(mounted, 'Settings section should mount in minimal DOM');
    assert.equal(mounted.getAttribute('data-ag-cs-lang'), 'ru');
    assert.ok(mounted.querySelectorAll('button[data-ag-cs-key]').length >= 20);
    assert.ok(mounted.querySelector('button[data-ag-cs-key="execVizModule"]'));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});

test('usage-core.js, pulse-vial-bridge.js, context-menu-btw.js, stream-choreography.js, and model-glyph-crystal.js load and operate cleanly', () => {
  // usage-core.js
  assert.equal(usageCore.resolveLang('en-US'), 'en');
  assert.equal(usageCore.fmtK(1500), '1.5K');
  assert.equal(usageCore.fmtPct(42.5, 1), '42.5%');
  const rollup = usageCore.aggregateUsageRollup([], { days: 7 });
  assert.equal(typeof rollup, 'object');

  // pulse-vial-bridge.js
  assert.equal(pulseBridge.detectCamp('Claude Sonnet 4.6'), 'claude');
  assert.equal(pulseBridge.detectCamp('Gemini 2.5 Pro'), 'gemini');
  const ratios = pulseBridge.computeLayerRatios(0.5, 512000, 40);
  assert.equal(Array.isArray(ratios), true);
  assert.equal(ratios.length, 3);
  assert.ok(ratios.every((n) => Number.isFinite(n) && n >= 0));

  // context-menu-btw.js (EN + RU)
  const { doc } = createMiniDom();
  const winListeners = new Map();
  const winMock = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: (ev, fn) => winListeners.set(ev, fn),
    removeEventListener: (ev) => winListeners.delete(ev),
    dispatchEvent: () => true,
    getSelection: () => ({ isCollapsed: true, toString: () => '' }),
    setTimeout,
    clearTimeout,
  };
  const btwCtrl = contextMenuBtw.createContextMenuController({
    doc,
    win: winMock,
    enabled: true,
    lang: 'en',
  });
  try {
    const enMenu = btwCtrl.openAt(120, 120, { lang: 'en', selectedText: 'hello world' });
    assert.ok(enMenu);
    assert.equal(enMenu.getAttribute('data-ag-cs-ctx-lang'), 'en');
    assert.ok(enMenu.textContent.includes('Ask /btw on selection'));
    assert.ok(enMenu.textContent.includes('Compact context'));

    const ruMenu = btwCtrl.openAt(120, 120, { lang: 'ru', selectedText: 'привет' });
    assert.ok(ruMenu);
    assert.equal(ruMenu.getAttribute('data-ag-cs-ctx-lang'), 'ru');
    assert.ok(ruMenu.textContent.includes('Спросить /btw о выделенном'));
    assert.ok(ruMenu.textContent.includes('Сжать контекст'));
  } finally {
    btwCtrl.destroy();
  }
  assert.equal(btwCtrl.getState().destroyed, true);

  // stream-choreography.js
  const choreo = streamChoreo.createStreamChoreographyController({
    isDestroyed: () => false,
    isMotionStandardOrUltra: () => true,
    isConvRunning: () => false,
    setAttrIfChanged: (el, k, v) => el?.setAttribute?.(k, v),
    runGuardedMut: (fn) => fn(),
    cloneCachedSvgElement: () => null,
    buildBrandMarkSvg: () => null,
    notifyMascot: () => {},
  });
  assert.equal(choreo.heroState.routeInitialized, false);
  assert.equal(choreo.hasStreamObserver(), false);
  assert.doesNotThrow(() => choreo.destroy());

  // model-glyph-crystal.js
  const parsedClaude = modelGlyphCrystal.parseModelLabelInfo('Claude Sonnet 4.6 (high)');
  assert.equal(parsedClaude.brand, 'claude');
  assert.equal(parsedClaude.tier, 'high');
  assert.equal(parsedClaude.camp, 'claude');
  assert.equal(modelGlyphCrystal.resolveMascotCamp('Gemini 2.5 Pro'), 'gemini');
  const glyphCtl = modelGlyphCrystal.createModelGlyphCrystalController({
    animatedIcons: null,
    isDestroyed: () => false,
    isComposerRestyleEnabled: () => true,
    setAttrIfChanged: () => {},
    runGuardedMut: (fn) => fn(),
  });
  assert.equal(typeof glyphCtl.syncModelGlyphOnButton, 'function');
  assert.doesNotThrow(() => glyphCtl.teardownCrystalMount());
});

test('context-menu-btw.js auto-submits /compact and /learn via delayed send button and respects split-pane origin', async () => {
  const makePane = (id) => {
    let sendMounted = false;
    let clicks = 0;
    const sendBtn = {
      tagName: 'BUTTON',
      disabled: false,
      getAttribute: (k) => (k === 'data-testid' ? 'send-button' : null),
      hasAttribute: () => false,
      closest: () => null,
      click: () => { clicks += 1; },
    };
    const ed = {
      tagName: 'DIV',
      textContent: '',
      isConnected: true,
      focus: () => {},
      dispatchEvent: () => true,
      getAttribute: () => null,
      querySelector: () => null,
      closest: (sel) => (sel.includes('agent-input-box') ? box : null),
    };
    const box = {
      id,
      isConnected: true,
      querySelector: (sel) => (sel.includes('contenteditable') ? ed : null),
      querySelectorAll: (sel) => (sendMounted && sel.includes('agy-send-button') ? [sendBtn] : []),
    };
    const conv = {
      isConnected: true,
      querySelector: (sel) => (sel.includes('contenteditable') ? ed : null),
    };
    return { conv, box, ed, mountSend: () => { sendMounted = true; }, reset: () => { ed.textContent = ''; sendMounted = false; clicks = 0; }, getClicks: () => clicks };
  };

  const p1 = makePane('pane1');
  const p2 = makePane('pane2');
  const docMock = {
    documentElement: { lang: 'en', getAttribute: () => 'en' },
    body: { appendChild: () => {} },
    querySelector: (sel) => (sel.includes('contenteditable') ? p1.ed : null),
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const winMock = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    getSelection: () => ({ isCollapsed: true, toString: () => '' }),
    setTimeout,
    clearTimeout,
  };
  const ctrl = contextMenuBtw.createContextMenuController({
    doc: docMock,
    win: winMock,
    enabled: true,
    lang: 'en',
    stepDelayMs: 5,
  });
  try {
    setTimeout(() => p2.mountSend(), 18);
    const rLearn = await ctrl.triggerSlashCommand('/learn', '', p2.conv);
    assert.equal(rLearn.ok, true);
    assert.equal(rLearn.submitMethod, 'click-send-button');
    assert.equal(p2.getClicks(), 1);
    assert.equal(p1.getClicks(), 0);
    assert.equal(p2.ed.textContent, '/learn');

    p2.reset();
    setTimeout(() => p2.mountSend(), 18);
    const rCompact = await ctrl.triggerSlashCommand('/compact', '', p2.conv);
    assert.equal(rCompact.ok, true);
    assert.equal(rCompact.submitMethod, 'click-send-button');
    assert.equal(p2.getClicks(), 1);
    assert.equal(p2.ed.textContent, '/compact');

    p2.reset();
    p2.mountSend();
    const rGrill = await ctrl.triggerSlashCommand('/grill-me', '', p2.conv);
    assert.equal(rGrill.ok, true);
    assert.equal(rGrill.submitMethod, 'prefill-only');
    assert.equal(p2.getClicks(), 0);
  } finally {
    ctrl.destroy();
  }
});

test('AG 2.39.0 Settings chrome ignores display:none tabs in settings-main-scroller and highlights active nav', () => {
  const { doc: mockDoc } = createMiniDom();
  const dlg = mockDoc.createElement('div');
  dlg.setAttribute('role', 'dialog');
  dlg.className = 'agy-dialog settings-modal-container';
  mockDoc.body.appendChild(dlg);

  const sidebar = mockDoc.createElement('div');
  sidebar.setAttribute('data-testid', 'settings-sidebar');
  const btnAccount = mockDoc.createElement('button');
  btnAccount.setAttribute('data-testid', 'settings-nav-item-Account');
  btnAccount.textContent = 'Account';
  const btnGeneral = mockDoc.createElement('button');
  btnGeneral.setAttribute('data-testid', 'settings-nav-item-General');
  btnGeneral.textContent = 'General';
  const btnAppear = mockDoc.createElement('button');
  btnAppear.setAttribute('data-testid', 'settings-nav-item-Appearance');
  btnAppear.className = 'bg-sidebar-secondary';
  btnAppear.textContent = 'Appearance';
  sidebar.appendChild(btnAccount);
  sidebar.appendChild(btnGeneral);
  sidebar.appendChild(btnAppear);
  dlg.appendChild(sidebar);

  const scroller = mockDoc.createElement('div');
  scroller.setAttribute('data-testid', 'settings-main-scroller');
  const wrap = mockDoc.createElement('div');
  wrap.className = 'grow w-full';

  const mkTab = (title, shown) => {
    const tab = mockDoc.createElement('div');
    tab.style.display = shown ? 'block' : 'none';
    const p6 = mockDoc.createElement('div');
    p6.className = 'p-6 flex flex-col gap-4';
    const h2 = mockDoc.createElement('h2');
    h2.textContent = title;
    const sec = mockDoc.createElement('div');
    sec.className = 'space-y-2';
    const card = mockDoc.createElement('div');
    card.className = 'agy-card divide-y';
    sec.appendChild(card);
    p6.appendChild(h2);
    p6.appendChild(sec);
    tab.appendChild(p6);
    return tab;
  };

  wrap.appendChild(mkTab('Account', false));
  wrap.appendChild(mkTab('General', false));
  wrap.appendChild(mkTab('Appearance', true));
  scroller.appendChild(wrap);
  dlg.appendChild(scroller);

  hostWorkbenchEnhancer.syncSettingsDialogChrome(mockDoc);
  assert.equal(dlg.getAttribute('data-ag-cs-settings-dlg'), '1');
  assert.equal(sidebar.getAttribute('data-ag-cs-settings-nav'), '1');
  assert.equal(btnAppear.getAttribute('data-ag-cs-nav-active'), '1');
  assert.equal(btnAccount.getAttribute('data-ag-cs-nav-active'), null);
  assert.equal(btnGeneral.getAttribute('data-ag-cs-nav-active'), null);
});

test('AG 2.39.0 renderer-rpc-adapter RetrieveUserQuotaSummary resolves cloudCodeService when activeLs lacks it', async () => {
  const { buildRendererRpcExpression } = await import('../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs');
  const expr = buildRendererRpcExpression('RetrieveUserQuotaSummary', { forceRefresh: true });
  let calledWith = null;
  const fakeLs = { getUserStatus: async () => ({}), getCascadeTrajectory: async () => ({}) };
  const fakeCloudCode = {
    retrieveUserQuotaSummary: async (force) => {
      calledWith = force;
      return {
        response: {
          groups: [
            {
              displayName: 'Gemini Models',
              buckets: [
                { bucketId: 'gemini-5h', window: '5h', remaining: { case: 'remainingFraction', value: 0.94 }, resetTime: { seconds: '1796841508', nanos: 0 } },
                { bucketId: 'gemini-weekly', window: 'weekly', remaining: { case: 'remainingFraction', value: 0.34 }, resetTime: { seconds: '1797112330', nanos: 0 } },
              ],
            },
          ],
        },
      };
    },
  };
  const fiber = {
    memoizedProps: { value: fakeLs },
    memoizedState: { memoizedState: { current: { services: { core: { cloudCodeService: fakeCloudCode } } } }, next: null },
    child: null,
    sibling: null,
  };
  const rootEl = { __reactContainer$test: fiber };
  const sandbox = {
    globalThis: {},
    document: { getElementById: (id) => (id === 'root' ? rootEl : null), body: rootEl },
    WeakRef,
    Set,
    Map,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Date,
    Math,
    RegExp,
    JSON,
  };
  sandbox.window = sandbox.globalThis;
  const res = await vm.runInNewContext(expr, sandbox);
  assert.equal(calledWith, true);
  assert.equal(res.ok, true);
  assert.equal(res.data.response.groups.length, 1);
  assert.equal(res.data.response.groups[0].buckets.length, 2);
  assert.equal(res.data.response.groups[0].buckets[1].window, 'weekly');
});

test('chat-exec-viz.js extractWaterfallData detects parallel overlap, classifies kinds/statuses, and extracts path basenames', () => {
  const baseSec = 1700000000;
  const ts = (offsetMs) => ({
    seconds: baseSec + Math.floor(offsetMs / 1000),
    nanos: (offsetMs % 1000) * 1e6,
  });
  const steps = [
    {
      status: 3,
      step: { case: 'plannerResponse', value: { response: 'Planning', toolCalls: [{}] } },
      metadata: { createdAt: ts(0), completedAt: ts(100) },
    },
    {
      status: 3,
      step: {
        case: 'read_file',
        value: { args: { Path: 'C:\\Users\\dev\\obsidian-prism\\src\\styles\\08-modals-motion.css' } },
      },
      metadata: {
        toolCall: { id: 'call-read', name: 'read_file' },
        startedAt: ts(1000),
        completedAt: ts(1400),
      },
    },
    {
      status: 3,
      step: {
        case: 'run_command',
        value: { args: { CommandLine: 'npm test' } },
      },
      metadata: {
        toolCall: { id: 'call-cmd', name: 'run_command' },
        toolSummary: 'Run unit tests',
        startedAt: ts(2000),
        completedAt: ts(4000),
      },
    },
    {
      status: 3,
      step: {
        case: 'edit_file',
        value: { args: { Path: '/workspace/app/settings-panel.js' } },
      },
      metadata: {
        toolCall: { id: 'call-edit', name: 'edit_file' },
        startedAt: ts(2200),
        completedAt: ts(3800),
      },
    },
    {
      status: 7,
      error: { message: 'Permission denied' },
      step: {
        case: 'write_file',
        value: { args: { Path: '/workspace/app/locked.txt' } },
      },
      metadata: {
        toolCall: { id: 'call-err', name: 'write_file' },
        startedAt: ts(4100),
        completedAt: ts(4500),
      },
    },
    {
      status: 2,
      step: {
        case: 'read_file',
        value: { args: { Path: '/workspace/app/i18n-locales.js' } },
      },
      metadata: {
        toolCall: { id: 'call-live', name: 'read_file' },
        startedAt: ts(4600),
      },
    },
  ];
  const nowMs = baseSec * 1000 + 5600;
  const wf = chatExecViz.extractWaterfallData(steps, true, nowMs);

  assert.equal(wf.items.length, 5);
  assert.equal(wf.hasParallel, true);
  assert.ok(wf.maxConcurrency >= 2, `Expected maxConcurrency >= 2, got ${wf.maxConcurrency}`);
  assert.ok(wf.speedup > 1, `Expected speedup > 1, got ${wf.speedup}`);
  assert.equal(wf.hasRunning, true);

  assert.equal(wf.items[0].kind, 'read');
  assert.equal(wf.items[1].kind, 'cmd');
  assert.equal(wf.items[2].kind, 'edit');
  assert.equal(wf.items[3].kind, 'error');
  assert.equal(wf.items[3].status, 'error');
  assert.equal(wf.items[4].kind, 'read');
  assert.equal(wf.items[4].status, 'running');

  for (const item of wf.items) {
    assert.ok(item.leftPct >= 0 && item.leftPct <= 100, `leftPct out of bounds: ${item.leftPct}`);
    assert.ok(item.widthPct > 0 && item.widthPct <= 100, `widthPct out of bounds: ${item.widthPct}`);
    assert.ok(item.leftPct + item.widthPct <= 100.01, `bar exceeds 100%: ${item.leftPct} + ${item.widthPct}`);
  }

  assert.equal(wf.items[0].label.includes('08-modals-motion.css'), true);
  assert.equal(wf.items[0].label.includes('Users'), false);
  assert.equal(wf.items[1].label, 'Run unit tests');
  assert.equal(wf.items[2].label.includes('settings-panel.js'), true);

  const winLabel = chatExecViz.extractStepLabel({
    step: { case: 'read_file', value: { args: { Path: 'C:\\repo\\sub\\cdp.js' } } },
    metadata: { toolCall: { name: 'read_file' } },
  });
  assert.equal(winLabel.includes('cdp.js'), true);
  assert.equal(winLabel.includes('repo'), false);
});

test('chat-exec-viz.js extractSubagentGraphData parses swarm worker labels, sorts by state, and tallies counts', () => {
  const cleaned = chatExecViz.cleanWorkerLabel('Swarm Worker (claude-chat-coder)', 'Subagent', '');
  const cleanedLabel = typeof cleaned === 'string' ? cleaned : cleaned?.label;
  assert.equal(cleanedLabel, 'claude-chat-coder');
  if (cleaned && typeof cleaned === 'object') {
    assert.equal(cleaned.isSwarm, true);
  }

  const parentId = 'parent-coord-1';
  const baseSec = 1700001000;
  const ts = (offsetSec) => ({ seconds: baseSec + offsetSec, nanos: 0 });
  const trajectorySummaries = {
    indexes: {
      byParent: {
        [parentId]: ['cid-killed', 'cid-done', 'cid-wait', 'cid-run'],
      },
    },
    summaries: {
      'cid-killed': {
        killed: true,
        summary: 'Swarm Worker (stale-helper)',
        stepCount: 4,
        createdTime: ts(10),
        lastModifiedTime: ts(20),
      },
      'cid-done': {
        status: 3,
        summary: 'Swarm Worker (core-css-coder)',
        stepCount: 11,
        createdTime: ts(15),
        lastModifiedTime: ts(40),
      },
      'cid-wait': {
        waitingSteps: [{ id: 'wait-1' }],
        summary: 'Swarm Worker (reviewer)',
        stepCount: 7,
        createdTime: ts(25),
        lastModifiedTime: ts(30),
      },
      'cid-run': {
        status: 2,
        notFullyIdle: true,
        summary: 'Swarm Worker (claude-chat-coder)',
        stepCount: 16,
        createdTime: ts(20),
        lastModifiedTime: ts(50),
      },
    },
  };

  const graph = chatExecViz.extractSubagentGraphData(parentId, trajectorySummaries, null, (baseSec + 65) * 1000);
  assert.equal(graph.parentId, parentId);
  assert.equal(graph.isSwarm, true);
  assert.equal(graph.totalCount, 4);
  assert.equal(graph.activeCount, 1);
  assert.equal(graph.waitingCount, 1);
  const doneOnly = graph.nodes.filter((n) => n.status === 'done').length;
  const terminalCount = graph.nodes.filter((n) => n.status === 'done' || n.status === 'killed' || n.status === 'error').length;
  assert.ok(
    graph.doneCount === terminalCount || graph.doneCount === doneOnly,
    `Unexpected doneCount=${graph.doneCount} (expected ${doneOnly} or ${terminalCount})`
  );

  assert.deepEqual(
    graph.nodes.map((n) => n.id),
    ['cid-run', 'cid-wait', 'cid-done', 'cid-killed']
  );
  assert.equal(graph.nodes[0].label, 'claude-chat-coder');
  assert.equal(graph.nodes[0].status, 'running');
  assert.equal(graph.nodes[1].status, 'waiting');
  assert.equal(graph.nodes[2].status, 'done');
  assert.equal(graph.nodes[3].status, 'killed');
});

test('chat-exec-viz.js formatDurationMs formats intervals and minified bundle compiles cleanly in vm.Script', () => {
  assert.equal(chatExecViz.formatDurationMs(42), '42ms');
  assert.equal(chatExecViz.formatDurationMs(1850), '1.85s');
  assert.equal(chatExecViz.formatDurationMs(12400), '12.4s');
  assert.equal(chatExecViz.formatDurationMs(65000), '1m 5s');

  const rawChatExecViz = fs.readFileSync(path.join(ROOT_DIR, 'chat-exec-viz.js'), 'utf8');
  const minChatExecViz = cdp.minifyJs(rawChatExecViz);
  assert.doesNotThrow(() => new vm.Script(minChatExecViz), 'Minified chat-exec-viz.js must compile cleanly');

  const box = { globalThis: {} };
  box.globalThis = box;
  vm.runInNewContext(minChatExecViz, box);
  assert.ok(box.globalThis.__agPrismExecViz, 'Minified chat-exec-viz.js must expose __agPrismExecViz');
  assert.equal(typeof box.globalThis.__agPrismExecViz.extractWaterfallData, 'function');
  assert.equal(typeof box.globalThis.__agPrismExecViz.extractSubagentGraphData, 'function');
  assert.equal(typeof box.globalThis.__agPrismExecViz.formatDurationMs, 'function');
});

test('GetCascadeTrajectoryGeneratorMetadata delta RPC, proto3-0 guard, and AntigravityClient incremental merge work without 90MB full-trajectory fetches', async () => {
  const { buildRendererRpcExpression, normalizeRendererTrajectory } = await import('../vendor/pulse-dashboard/sidecars/panel/renderer-rpc-adapter.mjs');
  const { AntigravityClient } = await import('../vendor/pulse-dashboard/sidecars/panel/client.mjs');

  const gmCalls = [];
  let fullTrajCalls = 0;
  const allGms = [
    { stepIndices: [1, 2], chatModel: { model: 'MODEL_PLACEHOLDER_M26', usage: { inputTokens: '1200', outputTokens: '300' }, promptDebugStr: 'HUGE_BLOAT' } },
    { stepIndices: [4], chatModel: { model: 'MODEL_PLACEHOLDER_M26', usage: { inputTokens: '1600', outputTokens: '250' } } },
    { stepIndices: [7, 8], chatModel: { model: 'MODEL_PLACEHOLDER_M26', usage: { inputTokens: '2100', outputTokens: '400' } } },
  ];
  const fakeRawLs = {
    getCascadeTrajectoryGeneratorMetadata: async (req) => {
      gmCalls.push(req);
      const off = Number(req?.generatorMetadataOffset) || 0;
      return {
        generatorMetadata: allGms.slice(off),
        numTotalGeneratorMetadata: 0, // proto3 default 0 scalar when unpopulated!
      };
    },
  };
  const fakeLs = {
    getCascadeTrajectory: async () => {
      fullTrajCalls += 1;
      return { numTotalSteps: 9, trajectory: { steps: [], generatorMetadata: allGms } };
    },
  };
  const fakeAgentMgr = {
    peek: (cid) =>
      cid === 'cid-main'
        ? {
            getState: () => ({
              status: 'CASCADE_RUN_STATUS_RUNNING',
              contextWindowUsage: { estimatedTokensUsed: 2500, maxContextTokens: 1000000, lastStepIndex: 8, generatorMetadataIndex: 2 },
            }),
          }
        : null,
  };
  const fakeReduxStore = {
    getState: () => ({
      trajectorySummaries: {
        summaries: { 'cid-main': { status: 'CASCADE_RUN_STATUS_RUNNING', stepCount: 9 } },
        indexes: { byParent: { 'cid-main': ['cid-sub-1', 'cid-sub-2'] } },
      },
    }),
  };
  const fiber = {
    memoizedProps: { value: fakeLs, store: fakeReduxStore },
    memoizedState: {
      memoizedState: { current: { services: { core: { authService: { _lsClient: fakeRawLs }, agentManager: fakeAgentMgr } } } },
      next: null,
    },
    child: null,
    sibling: null,
  };
  const rootEl = { __reactContainer$gm: fiber };
  const mkSandbox = () => {
    const sb = {
      globalThis: {},
      document: { getElementById: (id) => (id === 'root' ? rootEl : null), body: rootEl },
      WeakRef, Set, Map, Object, Array, Number, String, Boolean, Date, Math, RegExp, JSON,
    };
    sb.window = sb.globalThis;
    return sb;
  };

  // 1) Cold fetch at offset 0 uses rawLs.getCascadeTrajectoryGeneratorMetadata (0 full-trajectory calls!), strips promptDebugStr, and synthesizes subagent stubs
  const sb = mkSandbox();
  const coldRaw = await vm.runInNewContext(
    buildRendererRpcExpression('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: 'cid-main', generatorMetadataOffset: 0 }),
    sb
  );
  assert.equal(coldRaw.ok, true);
  assert.equal(fullTrajCalls, 0);
  assert.equal(gmCalls.length, 1);
  assert.equal(gmCalls[0].includeMessages, false);
  const coldNorm = normalizeRendererTrajectory(coldRaw.data, 'cid-main');
  assert.equal(coldNorm.trajectory.generatorMetadata.length, 3);
  assert.equal(coldNorm.trajectory.generatorMetadata[0].chatModel.promptDebugStr, undefined);
  assert.equal(coldNorm.numTotalSteps, 9);
  const mappedSubIds = Array.from(coldNorm.trajectory.steps, (s) => String(s.subagentId)).sort();
  assert.deepEqual(mappedSubIds, ['cid-sub-1', 'cid-sub-2']);

  // 2) Empty delta poll at offset 3 with proto3 numTotalGeneratorMetadata=0 does NOT collapse numTotalSteps to 0 or false-trigger rewind
  const idleRaw = await vm.runInNewContext(
    buildRendererRpcExpression('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: 'cid-main', generatorMetadataOffset: 3 }),
    sb
  );
  assert.equal(idleRaw.ok, true);
  assert.equal(idleRaw.data.isDelta, true);
  assert.equal(idleRaw.data.trajectory.generatorMetadata.length, 0);
  assert.ok(idleRaw.data.numTotalGeneratorMetadata >= 3, `Expected >= 3, got ${idleRaw.data.numTotalGeneratorMetadata}`);

  // 3) AntigravityClient incremental merge + transparent fallback for legacy GetCascadeTrajectory mocks
  let serverGms = allGms.slice(0, 2);
  const rpcLog = [];
  const client = new AntigravityClient({
    rendererRpc: async (method, params) => {
      rpcLog.push({ method, offset: params?.generatorMetadataOffset || 0 });
      if (method === 'GetCascadeTrajectoryGeneratorMetadata') {
        const off = params?.generatorMetadataOffset || 0;
        return {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          numTotalSteps: serverGms.length * 3,
          numTotalGeneratorMetadata: serverGms.length,
          generatorMetadataOffset: off,
          isDelta: off > 0,
          trajectory: {
            cascadeId: params.cascadeId,
            steps: [{ subagentId: 'cid-sub-1' }],
            generatorMetadata: serverGms.slice(off),
          },
        };
      }
      throw new Error(`Unexpected method ${method}`);
    },
  });
  client.discover = async () => ({ mode: 'renderer-proxy' });
  const first = await client.trajectory('cid-inc', { summary: { stepCount: 6, status: 'CASCADE_RUN_STATUS_RUNNING', lastModifiedTime: 't1' } });
  assert.equal(first.trajectory.generatorMetadata.length, 2);
  assert.deepEqual(rpcLog[0], { method: 'GetCascadeTrajectoryGeneratorMetadata', offset: 0 });

  serverGms = allGms.slice(0, 3);
  const second = await client.trajectory('cid-inc', { summary: { stepCount: 9, status: 'CASCADE_RUN_STATUS_IDLE', lastModifiedTime: 't2' } });
  assert.equal(second.trajectory.generatorMetadata.length, 3);
  assert.deepEqual(rpcLog[1], { method: 'GetCascadeTrajectoryGeneratorMetadata', offset: 2 });

  const legacyClient = new AntigravityClient({
    rendererRpc: async (method, params) => {
      if (method !== 'GetCascadeTrajectory') throw new Error(`Unsupported RPC: ${method}`);
      return { status: 'CASCADE_RUN_STATUS_IDLE', numTotalSteps: 4, trajectory: { cascadeId: params.cascadeId, steps: [], generatorMetadata: allGms.slice(0, 1) } };
    },
  });
  legacyClient.discover = async () => ({ mode: 'renderer-proxy' });
  const legacyRes = await legacyClient.trajectory('cid-legacy');
  assert.equal(legacyRes.trajectory.generatorMetadata.length, 1);
});

test('Freeze flight recorder daemon sink and check-freezes CLI analyze LoAF, 300Hz frame-drop, input lag, and CLS events', async () => {
  const os = await import('node:os');
  const { PrismDaemon, FREEZE_REPORT_BINDING } = await import('../sidecars/daemon/main.mjs');
  const { analyzeFreezeRecords } = require('../tools/check-freezes.cjs');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-freeze-test-'));
  const logFile = path.join(tmpDir, 'freezes.jsonl');
  try {
    assert.equal(FREEZE_REPORT_BINDING, '__agPrismReportFreeze');
    const daemon = new PrismDaemon({ rootDir: ROOT_DIR, freezeLogPath: logFile, silent: true });
    await daemon._enqueueFreezeReport(
      { pageId: 'PAGE123', url: 'https://127.0.0.1/c/test' },
      JSON.stringify({
        v: 1,
        url: '/c/test-split',
        events: [
          { k: 'loaf', ts: 1700000001000, dur: 142, block: 92, styleMs: 18, uiWaitMs: 12, scripts: [{ fn: 'onMsg', inv: 'DOMWebSocket.onmessage', src: 'main.js', pos: 5059844, ms: 120, fsl: 4 }] },
          { k: 'frame-drop', ts: 1700000002000, dur: 26.4, dropped: 7, hzEst: 300, act: 'wheel', tgt: 'div[autoscroll-viewport]' },
          { k: 'input', ts: 1700000003000, ev: 'click', dur: 38, delayMs: 22, procMs: 6, paintMs: 10, tgt: 'button[send-button]' },
          { k: 'cls', ts: 1700000004000, dur: 0, score: 0.042, tgt: 'div[conversation-view]' },
        ],
      })
    );

    const lines = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 4);
    assert.equal(lines[0].target, 'PAGE123');
    assert.equal(lines[1].k, 'frame-drop');

    const report = analyzeFreezeRecords(lines);
    assert.equal(report.total, 4);
    assert.equal(report.byKind.loaf.count, 1);
    assert.equal(report.byKind['frame-drop'].count, 1);
    assert.equal(report.byKind.input.count, 1);
    assert.equal(report.byKind.cls.count, 1);
    assert.ok(report.topScripts.length >= 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('syncWorkedForAutoUnfold handles raw NodeList without .slice and cdp channels emit sourceURL pragmas', () => {
  const vm = require('node:vm');
  const cdp = require('../cdp.js');
  const choreoSrc = fs.readFileSync(path.join(ROOT_DIR, 'stream-choreography.js'), 'utf8');

  const makeRawNodeList = (arr) => {
    const nl = { length: arr.length, [Symbol.iterator]: () => arr[Symbol.iterator]() };
    for (let i = 0; i < arr.length; i++) nl[i] = arr[i];
    return nl;
  };
  const clicked = [];
  const makeBtn = (id) => ({
    id,
    isConnected: true,
    classList: { contains: () => false },
    getAttribute: (k) => (k === 'aria-expanded' ? 'false' : k === 'data-testid' ? 'worked-for-collapsible' : null),
    click: () => { clicked.push(id); },
    parentElement: null,
  });
  const btns = [makeBtn('wf-1'), makeBtn('wf-2'), makeBtn('wf-3'), makeBtn('wf-4'), makeBtn('wf-5')];
  const convView = {
    isConnected: true,
    hidden: false,
    style: {},
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => makeRawNodeList(btns),
  };
  const mockDoc = {
    querySelector: () => null,
    querySelectorAll: (sel) =>
      String(sel).includes('conversation-view') ? makeRawNodeList([convView]) : makeRawNodeList(btns),
  };
  const sandbox = { window: {}, globalThis: {}, document: mockDoc, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(choreoSrc, sandbox);
  const createChoreo = sandbox.__agPrismStreamChoreography?.createStreamChoreographyController;
  assert.equal(typeof createChoreo, 'function');

  const ctl = createChoreo({
    isDestroyed: () => false,
    runGuardedMut: (fn) => fn(),
  });
  ctl.syncWorkedForAutoUnfold();
  assert.deepEqual(Array.from(clicked, String), ['wf-5', 'wf-4', 'wf-3']);

  assert.match(cdp.buildInjectExpression({}), /\/\/# sourceURL=obsidian-prism-core\.js$/);
  assert.match(cdp.buildChatExecVizChannelExpression({}), /\/\/# sourceURL=obsidian-prism-exec-viz\.js$/);
  assert.match(cdp.buildMemoryPanelChannelExpression({}), /\/\/# sourceURL=obsidian-prism-memory-panel\.js$/);
});

test('smooth-caret applyMutations never calls caret.getAnimations on typing or cursor moves and clears typing attr after idle timer', () => {
  const smoothCaretSrc = fs.readFileSync(path.join(ROOT_DIR, 'smooth-caret.js'), 'utf8');
  const { doc, bodyEl } = createMiniDom();
  let getAnimationsCalls = 0;
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    el.getAnimations = () => {
      getAnimationsCalls += 1;
      return [];
    };
    return el;
  };
  let nextTimerId = 1;
  const timers = new Map();
  const sandbox = {
    window: null,
    globalThis: null,
    document: doc,
    devicePixelRatio: 1,
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    requestAnimationFrame: (cb) => {
      cb();
      return 1;
    },
    cancelAnimationFrame: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(smoothCaretSrc, sandbox);

  const ctl = sandbox.__agPrismSmoothCaret.createSmoothCaretController({
    isDestroyed: () => false,
    isEnabled: () => true,
    setAttrIfChanged: (el, k, v) => {
      if (el.getAttribute(k) !== String(v)) el.setAttribute(k, String(v));
    },
    runGuardedMut: (fn) => fn(),
  });

  const host = doc.createElement('div');
  const ed = doc.createElement('div');
  host.appendChild(ed);
  bodyEl.appendChild(host);

  const makeSnap = (left, top) => [
    {
      ed,
      host,
      isFocused: true,
      measured: { collapsed: true, left, top, height: 18 },
      hostRect: { left: 0, top: 0 },
      clientLeft: 0,
      clientTop: 0,
      scrollLeft: 0,
      scrollTop: 0,
      isNowEmpty: false,
      scrolledOnly: false,
    },
  ];

  try {
    ctl.applyMutations(makeSnap(10, 12), true);
    const caret = host.querySelector('.ag-cs-smooth-caret');
    assert.ok(caret);
    assert.equal(getAnimationsCalls, 0);
    assert.equal(caret.getAttribute('data-ag-cs-caret-typing'), '1');
    assert.equal(timers.size, 1);
    const [firstTimer] = timers.values();
    assert.equal(firstTimer.ms, 420);
    firstTimer.fn();
    timers.clear();
    assert.equal(caret.getAttribute('data-ag-cs-caret-typing'), null);

    // Non-typing cursor moves (x delta then y delta) keep getAnimations untouched and reset typing after idle timer
    ctl.applyMutations(makeSnap(28, 12), false);
    assert.equal(getAnimationsCalls, 0);
    assert.equal(caret.getAttribute('data-ag-cs-caret-typing'), '1');
    assert.equal(timers.size, 1);

    ctl.applyMutations(makeSnap(28, 30), false);
    assert.equal(getAnimationsCalls, 0);
    assert.equal(caret.getAttribute('data-ag-cs-caret-typing'), '1');
    assert.equal(timers.size, 1);
    const [moveTimer] = timers.values();
    assert.equal(moveTimer.ms, 420);
    moveTimer.fn();
    timers.clear();
    assert.equal(caret.getAttribute('data-ag-cs-caret-typing'), null);
  } finally {
    ctl.teardown();
  }
});

test('check-freezes renders prism tag on [LOAF] tail lines when ev.prism is present', () => {
  const { analyzeFreezeRecords, formatTailLine, formatTextReport } = require('../tools/check-freezes.cjs');
  const analysis = analyzeFreezeRecords([
    {
      k: 'loaf',
      ts: 1700000001000,
      dur: 84,
      block: 34,
      styleMs: 9,
      uiWaitMs: 5,
      prism: 'runSync:14ms',
      scripts: [{ fn: 'runSync', src: 'ui-runtime.js', pos: 100, ms: 14 }],
    },
    {
      k: 'loaf',
      ts: 1700000002000,
      dur: 62,
      block: 12,
      styleMs: 4,
      uiWaitMs: 2,
      scripts: [],
    },
  ]);

  assert.equal(analysis.tail.length, 2);
  assert.equal(analysis.tail[0].prism, 'runSync:14ms');

  const withPrismLine = formatTailLine(analysis.tail[0]);
  assert.match(withPrismLine, /\[LOAF\].*uiWait=5ms prism=runSync:14ms \|/);

  const withoutPrismLine = formatTailLine(analysis.tail[1]);
  assert.equal(withoutPrismLine.includes('prism='), false);

  const reportText = formatTextReport(analysis);
  assert.match(reportText, /\[LOAF\][^\n]*prism=runSync:14ms/);
});

test('STEPPED_ANIM_PACER omits ag-cs-caret-blink and host-workbench-enhancer sync({ c: true }) skips __agPrismInlineDiff.sync while sync({ l: true }) runs it', () => {
  const uiRuntimeSrc = fs.readFileSync(path.join(ROOT_DIR, 'ui-runtime.js'), 'utf8');
  const pacerMatch = /const STEPPED_ANIM_PACER = \{[\s\S]*?\n  \};/.exec(uiRuntimeSrc);
  assert.ok(pacerMatch, 'STEPPED_ANIM_PACER declaration must exist in ui-runtime.js');
  assert.equal(
    pacerMatch[0].includes('ag-cs-caret-blink'),
    false,
    'STEPPED_ANIM_PACER must not include ag-cs-caret-blink'
  );

  const { doc } = createMiniDom();
  let inlineDiffSyncCalls = 0;
  const mockWin = {
    navigator: { language: 'en' },
    __agPrismInlineDiff: {
      sync: () => {
        inlineDiffSyncCalls += 1;
      },
      unbindHooks: () => {},
    },
  };
  const ctrl = hostWorkbenchEnhancer.createHostEnhancerController({
    doc,
    win: mockWin,
    getLang: () => 'en',
    getConfig: () => ({}),
    runGuardedMut: (fn) => fn(),
  });
  try {
    ctrl.sync({ c: true });
    assert.equal(inlineDiffSyncCalls, 0, 'sync({ c: true }) must not invoke __agPrismInlineDiff.sync');

    ctrl.sync({ l: true });
    assert.equal(inlineDiffSyncCalls, 1, 'sync({ l: true }) must invoke __agPrismInlineDiff.sync');
  } finally {
    ctrl.destroy();
  }
});

test('stream-choreography syncWorkedForAutoUnfold unfolds bottom 3 synchronously (syncCap = 3) and respects manual re-collapse', () => {
  const choreoSrc = fs.readFileSync(path.join(ROOT_DIR, 'stream-choreography.js'), 'utf8');
  const { doc, bodyEl } = createMiniDom();
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  bodyEl.appendChild(convView);

  const clickLog = [];
  const makeTrigger = (id) => {
    const btn = doc.createElement('button');
    btn.setAttribute('data-testid', 'worked-for-collapsible');
    btn.setAttribute('aria-expanded', 'false');
    btn.id = id;
    btn.click = () => {
      clickLog.push(id);
      btn.setAttribute('aria-expanded', 'true');
    };
    convView.appendChild(btn);
    return btn;
  };
  const btns = [makeTrigger('wf-1'), makeTrigger('wf-2'), makeTrigger('wf-3'), makeTrigger('wf-4')];

  const origConvQsa = convView.querySelectorAll.bind(convView);
  convView.querySelectorAll = (sel) => {
    if (String(sel).includes('worked-for-collapsible')) {
      return btns.filter((b) => !b.classList.contains('hidden'));
    }
    return origConvQsa(sel);
  };

  let rafCalls = 0;
  let timerCalls = 0;
  const sandbox = {
    window: null,
    globalThis: null,
    document: doc,
    performance: { now: () => 100 },
    requestAnimationFrame: () => {
      rafCalls += 1;
      return rafCalls;
    },
    cancelAnimationFrame: () => {},
    setTimeout: () => {
      timerCalls += 1;
      return timerCalls;
    },
    clearTimeout: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(choreoSrc, sandbox);

  const ctl = sandbox.__agPrismStreamChoreography.createStreamChoreographyController({
    isDestroyed: () => false,
    runGuardedMut: (fn) => fn(),
  });
  try {
    ctl.syncWorkedForAutoUnfold();
    assert.deepEqual(clickLog, ['wf-4', 'wf-3', 'wf-2'], 'must unfold all 3 bottom closed triggers synchronously');
    assert.equal(rafCalls, 0, 'all 3 bottom triggers fit within syncCap = 3 without scheduling rAF overflow');
    assert.equal(timerCalls, 0, 'all 3 bottom triggers fit within syncCap = 3 without scheduling timer overflow');
    for (const b of btns.slice(1)) {
      assert.equal(b.getAttribute('aria-expanded'), 'true');
      assert.equal(b.getAttribute('data-ag-cs-auto-unfolded'), '1');
    }
    assert.equal(btns[0].getAttribute('aria-expanded'), 'false');
    assert.equal(btns[0].getAttribute('data-ag-cs-auto-unfolded'), null);

    // User manually collapses one previously auto-unfolded trigger while data-ag-cs-auto-unfolded="1" remains
    btns[2].setAttribute('aria-expanded', 'false');
    assert.equal(btns[2].getAttribute('data-ag-cs-auto-unfolded'), '1');

    ctl.syncWorkedForAutoUnfold();
    assert.deepEqual(clickLog, ['wf-4', 'wf-3', 'wf-2'], 'must not re-click a trigger collapsed by the user');
    assert.equal(btns[2].getAttribute('aria-expanded'), 'false');
  } finally {
    ctl.destroy();
  }
});

test('host-workbench-enhancer caches measureOverviewChatCenter geometry and gates __agPrismInlineDiff.sync on flags.scope', () => {
  const { doc, bodyEl } = createMiniDom();
  const host = doc.createElement('div');
  host.setAttribute('data-testid', 'overview-panel-host');
  const cv = doc.createElement('div');
  cv.setAttribute('data-testid', 'conversation-view');
  const gutter = doc.createElement('div');
  gutter.setAttribute('data-testid', 'overview-panel-host-gutter');
  gutter.offsetWidth = 260;

  let hostRectCalls = 0;
  let gutterRectCalls = 0;
  let gutterWidth = 260;
  host.getBoundingClientRect = () => {
    hostRectCalls += 1;
    return { left: 0, right: 1200, width: 1200, top: 0, bottom: 800, height: 800 };
  };
  gutter.getBoundingClientRect = () => {
    gutterRectCalls += 1;
    return { left: 1200 - gutterWidth, right: 1200, width: gutterWidth, top: 0, bottom: 800, height: 800 };
  };
  host.appendChild(cv);
  host.appendChild(gutter);
  bodyEl.appendChild(host);

  const plainBox = doc.createElement('div');
  const triggerBtn = doc.createElement('button');
  plainBox.appendChild(triggerBtn);
  bodyEl.appendChild(plainBox);

  const preBox = doc.createElement('div');
  const preEl = doc.createElement('pre');
  preEl.textContent = 'const x = 1;';
  preBox.appendChild(preEl);
  bodyEl.appendChild(preBox);

  const diffBox = doc.createElement('div');
  const diffCount = doc.createElement('span');
  diffCount.setAttribute('data-testid', 'diff-line-count');
  const diffBtn = doc.createElement('button');
  diffBox.appendChild(diffCount);
  diffBox.appendChild(diffBtn);
  bodyEl.appendChild(diffBox);

  let inlineDiffSyncCalls = 0;
  const mockWin = {
    navigator: { language: 'en' },
    __agPrismInlineDiff: {
      sync: () => {
        inlineDiffSyncCalls += 1;
      },
      unbindHooks: () => {},
    },
  };

  const ctrl = hostWorkbenchEnhancer.createHostEnhancerController({
    doc,
    win: mockWin,
    getLang: () => 'en',
    getConfig: () => ({}),
    runGuardedMut: (fn) => fn(),
  });
  try {
    const firstPlans = ctrl.measureOverviewChatCenter(false);
    assert.deepEqual(firstPlans, [{ cv, px: '260px' }]);
    assert.equal(hostRectCalls, 1);
    assert.equal(gutterRectCalls, 1);

    const cachedPlans = ctrl.measureOverviewChatCenter(false);
    assert.deepEqual(cachedPlans, [{ cv, px: '260px' }]);
    assert.equal(hostRectCalls, 1, 'second measureOverviewChatCenter(false) must invoke 0 host layout reads');
    assert.equal(gutterRectCalls, 1, 'second measureOverviewChatCenter(false) must invoke 0 gutter layout reads');

    gutterWidth = 300;
    gutter.offsetWidth = 300;
    const forcedPlans = ctrl.measureOverviewChatCenter(true);
    assert.deepEqual(forcedPlans, [{ cv, px: '300px' }]);
    assert.equal(hostRectCalls, 2, 'measureOverviewChatCenter(true) must re-measure host rect');
    assert.equal(gutterRectCalls, 2, 'measureOverviewChatCenter(true) must re-measure gutter rect');

    ctrl.sync({ l: true, scope: new Set([triggerBtn]) });
    assert.equal(
      inlineDiffSyncCalls,
      0,
      'sync({ l: true, scope: new Set([triggerBtn]) }) must skip __agPrismInlineDiff.sync when parent lacks diff/code/table elements'
    );

    ctrl.sync({ l: true });
    assert.equal(inlineDiffSyncCalls, 1, 'unscoped sync({ l: true }) must invoke __agPrismInlineDiff.sync');

    ctrl.sync({ l: true, scope: new Set([preEl]) });
    assert.equal(inlineDiffSyncCalls, 2, 'sync({ l: true, scope }) containing <pre> must invoke __agPrismInlineDiff.sync');

    ctrl.sync({ l: true, scope: new Set([diffBtn]) });
    assert.equal(
      inlineDiffSyncCalls,
      3,
      'sync({ l: true, scope }) with sibling [data-testid="diff-line-count"] must invoke __agPrismInlineDiff.sync'
    );
  } finally {
    ctrl.destroy();
  }
});
