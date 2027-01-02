import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { loadTs } from './_load-ts.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNTIME_BUDGET_BYTES = 500 * 1024;

const { createPerfGuardModule, rewriteHostHasSelector } = await loadTs('src/features/perf-guard/index.ts');
const { isChatVeiled, setChatVeiled } = await loadTs('src/core/host-dom.ts');
const { createDomScheduler } = await loadTs('src/core/scheduler.ts');
const { resolveEffortTone } = await loadTs('src/features/workbench/index.ts');
const { ModuleRegistry } = await loadTs('src/core/module.ts');
const { DEFAULT_CONFIG } = await loadTs('src/shared/config.ts');

function createMockElement(tags = {}) {
  class MockElement {
    constructor(flags = {}) {
      this.flags = flags;
      this.parentElement = null;
    }

    matches(selector) {
      return Boolean(this.flags.matches?.(selector));
    }

    closest(selector) {
      return this.flags.closest?.(selector) ?? null;
    }

    querySelector(selector) {
      return this.flags.querySelector?.(selector) ?? null;
    }
  }
  return { MockElement, tags };
}

describe('build artifacts', () => {
  it('dist/runtime.js exists, parses cleanly, and stays within 500 KB', () => {
    const runtimePath = path.join(ROOT_DIR, 'dist', 'runtime.js');
    assert.equal(fs.existsSync(runtimePath), true, 'dist/runtime.js missing');
    const code = fs.readFileSync(runtimePath, 'utf8');
    const bytes = Buffer.byteLength(code, 'utf8');
    assert.ok(bytes <= RUNTIME_BUDGET_BYTES, `dist/runtime.js is ${bytes} bytes (budget ${RUNTIME_BUDGET_BYTES})`);
    assert.doesNotThrow(() => new vm.Script(code, { filename: 'dist/runtime.js' }));
  });

  it('dist/agy-slate-daemon.mjs exists and parses cleanly as ESM', () => {
    const daemonPath = path.join(ROOT_DIR, 'dist', 'agy-slate-daemon.mjs');
    assert.equal(fs.existsSync(daemonPath), true, 'dist/agy-slate-daemon.mjs missing');
    const check = spawnSync(process.execPath, ['--check', daemonPath], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr || check.stdout);
  });
});

describe('perf-guard selector rewrites', () => {
  it('rewrites all 4 AG 2.41.1 :has() patterns with zero :has( remaining', () => {
    const cases = [
      {
        input: '.btn:has(:focus-visible){outline:2px solid red}',
        expectSub: ':focus-within',
      },
      {
        input: '.has-data-\\[popup-open\\]:has([data-popup-open]){display:block}',
        expectSub: 'data-slate-v2-po="1"',
      },
      {
        input: '.msg:not(:has([data-mention-self="true"])){opacity:0.8}',
        expectSub: ':not([data-mention-self="true"])',
      },
      {
        input: 'table:not(:has(> thead)) > tbody:first-of-type tr{border:0}',
        expectSub: '> tbody:first-child',
      },
      {
        input: '.browser-hole-ancestor[data-has-browser-hole="true"] > :not(:has(.browser-hole)){background:transparent}',
        expectSub: '[data-has-browser-hole="true"]',
      },
      {
        input: '.pane:has(.browser-hole){background:transparent}',
        expectSub: '[data-has-browser-hole="true"]',
      },
    ];
    for (const item of cases) {
      const out = rewriteHostHasSelector(item.input);
      assert.equal(out.includes(':has('), false, `still contains :has(: ${out}`);
      assert.equal(out.includes(item.expectSub), true, `expected ${item.expectSub} in ${out}`);
    }
  });
});

describe('DomScheduler', () => {
  it('runs all read() callbacks before any write() callback and ignores input-box mutations except data-popup-open', () => {
    const { MockElement } = createMockElement();
    const rafQueue = [];
    let nextRafId = 1;
    let observerCallback = null;
    const observedConfigs = [];

    class MockMutationObserver {
      constructor(cb) {
        observerCallback = cb;
      }

      observe(_target, opts) {
        observedConfigs.push(opts);
      }

      disconnect() {
        observerCallback = null;
      }
    }

    const saved = {
      Element: globalThis.Element,
      MutationObserver: globalThis.MutationObserver,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
      document: globalThis.document,
      location: globalThis.location,
      history: globalThis.history,
      window: globalThis.window,
    };

    try {
      globalThis.Element = MockElement;
      globalThis.MutationObserver = MockMutationObserver;
      globalThis.requestAnimationFrame = (cb) => {
        const id = nextRafId;
        nextRafId += 1;
        rafQueue.push({ id, cb });
        return id;
      };
      globalThis.cancelAnimationFrame = (id) => {
        const idx = rafQueue.findIndex((item) => item.id === id);
        if (idx !== -1) rafQueue.splice(idx, 1);
      };
      globalThis.document = { body: new MockElement() };
      globalThis.location = { pathname: '/c/test' };
      globalThis.history = { pushState() {}, replaceState() {} };
      globalThis.window = { addEventListener() {}, removeEventListener() {} };

      const scheduler = createDomScheduler();
      scheduler.start();

      const log = [];
      scheduler.schedule({
        id: 'a',
        read: () => {
          log.push('read:a');
          return 1;
        },
        write: (v) => log.push(`write:a:${v}`),
      });
      scheduler.schedule({
        id: 'b',
        read: () => {
          log.push('read:b');
          return 2;
        },
        write: (v) => log.push(`write:b:${v}`),
      });
      scheduler.schedule({
        id: 'c',
        read: () => {
          log.push('read:c');
          return 3;
        },
        write: (v) => log.push(`write:c:${v}`),
      });

      const frame = rafQueue.shift();
      assert.ok(frame);
      frame.cb(0);
      assert.deepEqual(log, ['read:a', 'read:b', 'read:c', 'write:a:1', 'write:b:2', 'write:c:3']);

      const received = [];
      scheduler.onMutation('probe', (records) => received.push(...records));

      const inputEl = new MockElement({
        closest: (sel) => (sel.includes('agent-input-box') ? inputEl : null),
      });
      observerCallback([
        { type: 'childList', target: inputEl, addedNodes: [], removedNodes: [] },
        { type: 'attributes', target: inputEl, attributeName: 'class' },
      ]);
      assert.equal(received.length, 0);

      const popupRecord = { type: 'attributes', target: inputEl, attributeName: 'data-popup-open' };
      observerCallback([popupRecord]);
      assert.equal(received.length, 1);
      assert.equal(received[0], popupRecord);

      received.length = 0;
      const tooltipNode = new MockElement({
        matches: (sel) => sel.includes('[role="tooltip"]'),
      });
      const portalHost = new MockElement({
        matches: (sel) => sel.includes('data-base-ui-portal'),
        querySelector: (sel) => (sel.includes('[role="tooltip"]') ? tooltipNode : null),
      });
      const tooltipPositioner = new MockElement({
        closest: (sel) => (sel.includes('data-base-ui-portal') ? portalHost : null),
        querySelector: (sel) => (sel.includes('[role="tooltip"]') ? tooltipNode : null),
      });
      observerCallback([
        { type: 'attributes', target: tooltipPositioner, attributeName: 'style' },
        { type: 'attributes', target: tooltipPositioner, attributeName: 'class' },
      ]);
      assert.equal(received.length, 0);

      const menuNode = new MockElement({
        matches: (sel) => sel.includes('[role="menu"]'),
      });
      const menuPortalHost = new MockElement({
        matches: (sel) => sel.includes('data-base-ui-portal'),
        querySelector: (sel) => (sel.includes('[role="menu"]') ? menuNode : null),
      });
      const menuPositioner = new MockElement({
        closest: (sel) => (sel.includes('data-base-ui-portal') ? menuPortalHost : null),
        querySelector: (sel) => (sel.includes('[role="menu"]') ? menuNode : null),
      });
      const menuRecord = { type: 'attributes', target: menuPositioner, attributeName: 'style' };
      observerCallback([menuRecord]);
      assert.equal(received.length, 1);
      assert.equal(received[0], menuRecord);

      assert.equal(
        observedConfigs.some((c) => Array.isArray(c?.attributeFilter) && c.attributeFilter.includes('data-model-label')),
        true,
        'DomScheduler must observe data-model-label so model/effort switches re-sync colors',
      );
      received.length = 0;
      const triggerEl = new MockElement({
        closest: (sel) => (sel.includes('model-selector-trigger') ? triggerEl : null),
      });
      const modelLabelRec = { type: 'attributes', target: triggerEl, attributeName: 'data-model-label' };
      observerCallback([modelLabelRec]);
      assert.equal(received.length, 1);
      assert.equal(received[0], modelLabelRec);

      received.length = 0;
      const inputHost = new MockElement({
        closest: (sel) => (sel.includes('agent-input-box') ? inputHost : null),
      });
      const takeoverNode = new MockElement({
        matches: (sel) => sel.includes('interaction-takeover-card'),
      });
      const takeoverRec = { type: 'childList', target: inputHost, addedNodes: [takeoverNode], removedNodes: [] };
      observerCallback([takeoverRec]);
      assert.equal(received.length, 1, 'DomScheduler must forward interaction-takeover-card mounts inside agent-input-box');
      assert.equal(received[0], takeoverRec);

      scheduler.stop();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('resolveEffortTone maps Low/Medium/High/Extra High/Extra/Max including context suffixes', () => {
    assert.equal(resolveEffortTone(' Low'), 'low');
    assert.equal(resolveEffortTone(' Minimal'), 'low');
    assert.equal(resolveEffortTone(' Medium'), 'med');
    assert.equal(resolveEffortTone(' Med · 1M'), 'med');
    assert.equal(resolveEffortTone(' High'), 'high');
    assert.equal(resolveEffortTone(' Extra High'), 'xhigh');
    assert.equal(resolveEffortTone(' Extra'), 'xhigh');
    assert.equal(resolveEffortTone(' XHigh · 1M'), 'xhigh');
    assert.equal(resolveEffortTone(' Max'), 'xhigh');
    assert.equal(resolveEffortTone(' · 1M'), null);
    assert.equal(resolveEffortTone(' None'), null);
  });
});

describe('ModuleRegistry', () => {
  it('mounts enabled modules, updates running ones, and destroys disabled ones', () => {
    const events = [];
    const makeMod = (id, key) => ({
      id,
      isEnabled: (cfg) => Boolean(cfg[key]),
      mount: () => events.push(`mount:${id}`),
      update: () => events.push(`update:${id}`),
      destroy: () => events.push(`destroy:${id}`),
    });

    const registry = new ModuleRegistry();
    registry.register(makeMod('perf', 'perfGuard'));
    registry.register(makeMod('pulse', 'pulse'));
    registry.register(makeMod('memory', 'memory'));

    const ctx = {};
    registry.sync({ ...DEFAULT_CONFIG, perfGuard: true, pulse: false, memory: true }, ctx);
    assert.deepEqual(registry.getActiveIds(), ['perf', 'memory']);
    assert.deepEqual(events, ['mount:perf', 'mount:memory']);

    events.length = 0;
    registry.sync({ ...DEFAULT_CONFIG, perfGuard: true, pulse: true, memory: false }, ctx);
    assert.deepEqual(registry.getActiveIds(), ['perf', 'pulse']);
    assert.deepEqual(events, ['update:perf', 'mount:pulse', 'destroy:memory']);

    events.length = 0;
    registry.destroyAll();
    assert.deepEqual(registry.getActiveIds(), []);
    assert.deepEqual(events, ['destroy:pulse', 'destroy:perf']);
  });
});

function createPerfGuardTestEnv(initialPath) {
  function matchesCompound(el, raw) {
    let s = raw.trim();
    if (!s) return false;
    const notList = [];
    s = s.replace(/:not\(([^)]+)\)/g, (_m, inner) => {
      notList.push(inner.trim());
      return '';
    });
    for (const neg of notList) {
      if (matchesCompound(el, neg)) return false;
    }
    const attrs = [];
    s = s.replace(/\[([^=\]]+)(?:="([^"]*)")?\]/g, (_m, k, v) => {
      attrs.push([k.trim(), v]);
      return '';
    });
    for (const [k, v] of attrs) {
      if (!el.hasAttribute(k)) return false;
      if (v !== undefined && el.getAttribute(k) !== v) return false;
    }
    const classes = [];
    s = s.replace(/\.([a-zA-Z0-9_-]+)/g, (_m, cls) => {
      classes.push(cls);
      return '';
    });
    for (const cls of classes) {
      if (!el.classList.contains(cls)) return false;
    }
    const tag = s.trim();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
    return true;
  }

  function matchesSel(el, selector) {
    return selector.split(',').some((part) => {
      const trimmed = part.trim();
      if (!trimmed) return false;
      const scopeParts = trimmed.split(/\s*:\s*scope\s*>\s*/);
      return matchesCompound(el, scopeParts[scopeParts.length - 1]);
    });
  }

  function queryAll(root, selector, includeRoot = false) {
    const out = [];
    const parts = selector.split(',').map((p) => p.trim()).filter(Boolean);
    const directOnly = parts.length === 1 && parts[0].startsWith(':scope >');
    const cleanSel = directOnly ? parts[0].replace(/^:scope\s*>\s*/, '') : selector;
    if (includeRoot && matchesSel(root, cleanSel)) out.push(root);
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSel(child, cleanSel)) out.push(child);
        if (!directOnly) visit(child);
      }
    };
    visit(root);
    return out;
  }

  const zeroRect = () => ({ top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0 });
  const makeRect = (top, bottom) => ({
    top,
    bottom,
    height: bottom - top,
    left: 0,
    right: 800,
    width: 800,
  });

  let mockDoc = null;
  let docEl = null;

  class MockEl {
    constructor(tag = 'div', attrs = {}, classNames = []) {
      this.tagName = tag.toUpperCase();
      this.id = attrs.id ?? '';
      this.parentElement = null;
      this.children = [];
      this.ownerDocument = mockDoc;
      this._attrs = new Map(Object.entries(attrs));
      this._classes = new Set(classNames);
      this._rect = zeroRect;
      this.scrollHeight = 4000;
      this.scrollTop = 3100;
      this.hidden = false;
      this.textContent = '';
      this.classList = {
        contains: (c) => this._classes.has(c),
        add: (c) => this._classes.add(c),
        remove: (c) => this._classes.delete(c),
      };
    }

    get className() {
      return [...this._classes].join(' ');
    }

    get isConnected() {
      let cur = this;
      while (cur.parentElement) cur = cur.parentElement;
      return cur === docEl;
    }

    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length
        ? this.parentElement.children[idx + 1]
        : null;
    }

    appendChild(child) {
      child.parentElement = this;
      child.ownerDocument = mockDoc;
      this.children.push(child);
      return child;
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    hasAttribute(name) {
      return this._attrs.has(name);
    }

    getAttribute(name) {
      return this._attrs.has(name) ? this._attrs.get(name) : null;
    }

    setAttribute(name, value) {
      this._attrs.set(name, String(value));
    }

    removeAttribute(name) {
      this._attrs.delete(name);
    }

    matches(selector) {
      return matchesSel(this, selector);
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSel(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelector(selector) {
      return queryAll(this, selector, false)[0] ?? null;
    }

    querySelectorAll(selector) {
      return queryAll(this, selector, false);
    }

    getBoundingClientRect() {
      return this._rect();
    }

    addEventListener() {}
    removeEventListener() {}
  }

  class MockHtmlEl extends MockEl {}

  docEl = new MockHtmlEl('html');
  const head = docEl.appendChild(new MockHtmlEl('head'));
  const body = docEl.appendChild(new MockHtmlEl('body'));
  const cv = body.appendChild(new MockHtmlEl('div', { 'data-testid': 'conversation-view' }));
  const vp = cv.appendChild(new MockHtmlEl('div', { 'data-testid': 'autoscroll-viewport' }));
  vp._rect = () => makeRect(40, 940);

  mockDoc = {
    documentElement: docEl,
    head,
    body,
    styleSheets: [],
    adoptedStyleSheets: [],
    querySelector: (sel) => queryAll(docEl, sel, true)[0] ?? null,
    querySelectorAll: (sel) => queryAll(docEl, sel, true),
    addEventListener() {},
    removeEventListener() {},
  };
  docEl.ownerDocument = mockDoc;
  head.ownerDocument = mockDoc;
  body.ownerDocument = mockDoc;
  cv.ownerDocument = mockDoc;
  vp.ownerDocument = mockDoc;

  let nowMs = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const winListeners = new Map();
  const observed = [];
  const ioInstances = [];

  class MockIntersectionObserver {
    constructor(cb, opts) {
      this.cb = cb;
      this.opts = opts;
      this.disconnected = false;
      ioInstances.push(this);
    }

    observe(el) {
      observed.push(el);
    }

    unobserve() {}

    disconnect() {
      this.disconnected = true;
    }
  }

  const mockLocation = { pathname: initialPath, href: `http://127.0.0.1${initialPath}`, protocol: 'http:', hostname: '127.0.0.1' };
  const mockWin = {
    location: mockLocation,
    addEventListener(type, fn) {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    setTimeout(fn, ms = 0) {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };

  const keys = ['Element', 'HTMLElement', 'IntersectionObserver', 'document', 'window', 'location', 'performance'];
  const saved = new Map();
  for (const key of keys) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  const setGlobal = (key, value) => {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  };
  const restoreGlobals = () => {
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  };

  setGlobal('Element', MockEl);
  setGlobal('HTMLElement', MockHtmlEl);
  setGlobal('IntersectionObserver', MockIntersectionObserver);
  setGlobal('document', mockDoc);
  setGlobal('window', mockWin);
  setGlobal('location', mockLocation);
  setGlobal('performance', { now: () => nowMs });

  const jobs = new Map();
  const routeListeners = new Map();
  const mutListeners = new Map();
  const scheduler = {
    schedule(job) {
      jobs.set(job.id, job);
    },
    cancel(id) {
      jobs.delete(id);
    },
    onMutation(id, cb) {
      mutListeners.set(id, cb);
      return () => mutListeners.delete(id);
    },
    onRouteChange(id, cb) {
      routeListeners.set(id, cb);
      return () => routeListeners.delete(id);
    },
  };
  const config = { ...DEFAULT_CONFIG, perfGuard: true, alwaysOpenChat: true };
  const ctx = { scheduler, getConfig: () => config };

  const addTriggers = (specs) => specs.map(({ wrapTop, wrapBottom }) => {
    const wrap = vp.appendChild(new MockHtmlEl('div', {}, ['relative']));
    wrap._rect = () => makeRect(wrapTop, wrapBottom);
    const btn = wrap.appendChild(new MockHtmlEl('button', {
      'data-testid': 'worked-for-collapsible',
      'aria-expanded': 'false',
    }));
    btn._rect = zeroRect;
    btn.clicks = 0;
    btn.click = () => {
      btn.clicks += 1;
      btn.setAttribute('aria-expanded', 'true');
    };
    return btn;
  });

  const flushJob = (id) => {
    const job = jobs.get(id);
    assert.ok(job, `expected scheduled job ${id}`);
    jobs.delete(id);
    const measured = job.read ? job.read() : undefined;
    job.write(measured);
  };

  const triggerRoute = (nextPath) => {
    mockLocation.pathname = nextPath;
    mockLocation.href = `http://127.0.0.1${nextPath}`;
    for (const cb of [...routeListeners.values()]) cb(nextPath);
  };

  const dispatchWindow = (type, ev) => {
    for (const fn of [...(winListeners.get(type) ?? [])]) fn(ev);
  };

  const fireIo = (target) => {
    const io = ioInstances[ioInstances.length - 1];
    assert.ok(io, 'expected IntersectionObserver instance');
    io.cb([{ target, isIntersecting: true }]);
  };

  const runNextTimer = () => {
    let bestId = null;
    let best = null;
    for (const [id, entry] of timers) {
      if (!best || entry.ms < best.ms) {
        bestId = id;
        best = entry;
      }
    }
    if (bestId === null) return false;
    timers.delete(bestId);
    best.fn();
    return true;
  };

  return {
    cv,
    vp,
    jobs,
    timers,
    observed,
    ctx,
    isVeiled: () => cv.getAttribute('data-slate-v2-chat-veil') === '1',
    addTriggers,
    flushJob,
    triggerRoute,
    dispatchWindow,
    fireIo,
    runNextTimer,
    advanceNow: (ms) => { nowMs += ms; },
    restoreGlobals,
  };
}

describe('perf-guard chat-switch unfold & veil', () => {
  it('tracks shared chat-veil state via setChatVeiled/isChatVeiled', () => {
    setChatVeiled(false);
    assert.equal(isChatVeiled(), false);
    setChatVeiled(true);
    assert.equal(isChatVeiled(), true);
    setChatVeiled(false);
    assert.equal(isChatVeiled(), false);
  });

  it('unfolds near-viewport and tail triggers across veiled frame slices even when buttons report 0x0 rects', () => {
    const env = createPerfGuardTestEnv('/c/11111111-1111-1111-1111-111111111111');
    const mod = createPerfGuardModule();
    try {
      mod.mount(env.ctx);
      env.jobs.clear();

      const specs = Array.from({ length: 30 }, (_, i) => {
        if (i < 3) return { wrapTop: -3000, wrapBottom: -2900 };
        if (i < 6) return { wrapTop: -400, wrapBottom: -200 };
        return { wrapTop: 100 + (i - 6) * 35, wrapBottom: 130 + (i - 6) * 35 };
      });
      const btns = env.addTriggers(specs);

      env.triggerRoute('/c/22222222-2222-2222-2222-222222222222');
      assert.equal(env.isVeiled(), true);

      let frames = 0;
      while (env.jobs.has('perf-guard:unfold') && frames < 10) {
        assert.equal(env.isVeiled(), true);
        env.flushJob('perf-guard:unfold');
        frames += 1;
      }
      assert.equal(frames >= 2 && frames <= 6, true, `expected 2..6 veiled unfold frames, got ${frames}`);
      assert.equal(env.jobs.has('perf-guard:unfold'), false, 'all veiled unfold frames should drain');

      for (let i = 3; i < 30; i += 1) {
        assert.equal(btns[i].getAttribute('aria-expanded'), 'true', `trigger ${i} should unfold across veiled frame slices`);
        assert.equal(btns[i].clicks, 1, `trigger ${i} should be clicked once`);
      }
      for (let i = 0; i < 3; i += 1) {
        assert.equal(btns[i].getAttribute('aria-expanded'), 'false', `offscreen trigger ${i} must stay collapsed`);
        assert.equal(env.observed.includes(btns[i]), true, `offscreen trigger ${i} must be observed via IntersectionObserver`);
      }
    } finally {
      mod.destroy();
      env.restoreGlobals();
    }
  });

  it('holds veil across scrollTop jump, ignores self-triggered scroll after live unfold, and defers on real user wheel', () => {
    const env = createPerfGuardTestEnv('/c/11111111-1111-1111-1111-111111111111');
    const mod = createPerfGuardModule();
    try {
      mod.mount(env.ctx);
      env.jobs.clear();

      const specs = Array.from({ length: 27 }, (_, i) => {
        if (i < 3) return { wrapTop: -3000, wrapBottom: -2900 };
        return { wrapTop: 100 + (i - 3) * 35, wrapBottom: 130 + (i - 3) * 35 };
      });
      const btns = env.addTriggers(specs);
      env.vp.scrollHeight = 2000;
      env.vp.scrollTop = 0;

      env.triggerRoute('/c/22222222-2222-2222-2222-222222222222');
      assert.equal(env.isVeiled(), true);
      for (let f = 0; f < 10 && env.jobs.has('perf-guard:unfold'); f += 1) {
        env.flushJob('perf-guard:unfold');
      }
      assert.equal(env.jobs.has('perf-guard:unfold'), false, 'veiled unfold should drain within 10 frames');

      env.advanceNow(20);
      assert.equal(env.runNextTimer(), true);
      assert.equal(env.isVeiled(), true, 'baseline settle tick should schedule stability window');

      env.vp.scrollTop = 1200;
      env.advanceNow(170);
      assert.equal(env.runNextTimer(), true);
      assert.equal(env.isVeiled(), true, 'veil must stay up across large scrollTop settle jump');

      for (let step = 0; step < 10 && env.isVeiled(); step += 1) {
        env.advanceNow(170);
        if (!env.runNextTimer()) break;
      }
      assert.equal(env.isVeiled(), false);

      env.jobs.clear();
      env.fireIo(btns[2]);
      assert.equal(env.jobs.has('perf-guard:unfold'), true);
      env.flushJob('perf-guard:unfold');
      assert.equal(btns[2].clicks, 1);

      env.advanceNow(20);
      env.dispatchWindow('scroll', { target: env.vp });
      env.fireIo(btns[1]);
      assert.equal(env.jobs.has('perf-guard:unfold'), true, 'self-scroll must not delay live unfold');
      env.flushJob('perf-guard:unfold');
      assert.equal(btns[1].clicks, 1);

      env.advanceNow(200);
      env.jobs.clear();
      const timersBeforeWheel = env.timers.size;
      env.dispatchWindow('wheel', { clientX: 10, clientY: 10, target: env.vp });
      env.fireIo(btns[0]);
      assert.equal(env.jobs.has('perf-guard:unfold'), false, 'real wheel must defer live unfold');
      assert.equal(env.timers.size, timersBeforeWheel + 1, 'real wheel must schedule deferred retry timer');
      assert.equal(btns[0].clicks, 0);

      env.advanceNow(200);
      assert.equal(env.runNextTimer(), true);
      assert.equal(env.jobs.has('perf-guard:unfold'), true);
      env.flushJob('perf-guard:unfold');
      assert.equal(btns[0].clicks, 1);
    } finally {
      mod.destroy();
      env.restoreGlobals();
    }
  });
});
