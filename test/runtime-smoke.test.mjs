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

const { rewriteHostHasSelector } = await loadTs('src/features/perf-guard/index.ts');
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
