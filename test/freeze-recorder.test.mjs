import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  analyzeFreezeRecords,
  formatFreezeReport,
  parseCliArgs,
  parseDurationMs,
  readFreezeFiles,
} from '../tools/check-freezes.mjs';
import { loadTs } from './_load-ts.mjs';

const { createFreezeLogWriter } = await loadTs('src/daemon/freeze-log.ts');
const { createDomScheduler } = await loadTs('src/core/scheduler.ts');
const { createBridgeClient } = await loadTs('src/core/bridge-client.ts');
const { createFreezeRecorder } = await loadTs('src/core/freeze-recorder.ts');
const { BRIDGE_BINDING, BRIDGE_RESOLVE_FN } = await loadTs('src/shared/protocol.ts');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'slate-v2-freeze-test-'));
}

describe('freeze-log writer (daemon)', () => {
  it('writes validated JSONL batches, caps string lengths/batches, drops invalid events, and redacts secrets', async () => {
    const tmp = makeTempDir();
    try {
      const writer = createFreezeLogWriter(tmp);
      assert.equal(writer.getLogPath(), path.join(tmp, 'telemetry', 'freezes.jsonl'));

      const secretBearer = 'Bearer sk_live_super_secret_token_123456789';
      const secretHeader = 'x-memory-token=mem_secret_987654321';
      const longTgt = `div#box-${'a'.repeat(140)}`;

      const oversizedEvents = [];
      oversizedEvents.push({ k: 'invalid-kind', ts: 1000, dur: 50 });
      oversizedEvents.push({ k: 'loaf', ts: Number.NaN, dur: 50 });
      oversizedEvents.push({ k: 'loaf', ts: 1000, dur: -5 });
      oversizedEvents.push(null);

      for (let i = 0; i < 40; i += 1) {
        oversizedEvents.push({
          k: i === 0 ? 'loaf' : 'frame-drop',
          ts: 1_700_000_000_000 + i * 10,
          dur: 55 + i,
          block: i === 0 ? 40 : undefined,
          tgt: i === 0 ? `${secretHeader} ${longTgt}` : 'div[autoscroll-viewport]',
          slate: i === 0 ? `exec-viz:scan:14ms,${secretBearer}:4ms` : undefined,
          scripts:
            i === 0
              ? [
                  {
                    fn: 'renderChat',
                    inv: `http://127.0.0.1:4123/app.js?token=url_query_secret_555 ${secretBearer}`,
                    invType: 'event-listener',
                    src: 'workbench.desktop.main.js',
                    pos: 4120,
                    ms: 48,
                    fsl: 12,
                  },
                ]
              : undefined,
        });
      }

      await writer.enqueue(
        {
          v: 2,
          url: '/c/123?token=top_secret_query_token',
          events: oversizedEvents,
        },
        { targetId: 'target-1' },
      );

      await writer.enqueue({ v: 2, url: '/empty', events: [{ k: 'bad', ts: -1, dur: -1 }] }, { targetId: 't2' });

      const raw = fs.readFileSync(writer.getLogPath(), 'utf8');
      assert.equal(raw.includes('sk_live_super_secret_token_123456789'), false);
      assert.equal(raw.includes('mem_secret_987654321'), false);
      assert.equal(raw.includes('url_query_secret_555'), false);
      assert.equal(raw.includes('top_secret_query_token'), false);
      assert.equal(raw.includes('[REDACTED]'), true);

      const lines = raw.trim().split('\n');
      assert.equal(lines.length, 1);
      const parsed = JSON.parse(lines[0]);
      assert.equal(parsed.v, 2);
      assert.equal(parsed.targetId, 'target-1');
      assert.equal(parsed.events.length, 32);
      assert.ok(parsed.events[0].tgt.length <= 80);
      assert.equal(parsed.events[0].scripts.length, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('rotates freezes.jsonl to freezes.jsonl.1 when exceeding maxBytes', async () => {
    const tmp = makeTempDir();
    try {
      const logPath = path.join(tmp, 'freezes.jsonl');
      const writer = createFreezeLogWriter(tmp, { logPath, maxBytes: 260 });

      await writer.enqueue(
        {
          v: 2,
          url: '/c/first',
          events: [{ k: 'input', ts: 1_700_000_000_100, dur: 42, delayMs: 20, procMs: 14, paintMs: 8, ev: 'keydown', tgt: 'div[agent-input-box]' }],
        },
        { targetId: 't-first' },
      );

      assert.equal(fs.existsSync(logPath), true);
      assert.equal(fs.existsSync(`${logPath}.1`), false);

      await writer.enqueue(
        {
          v: 2,
          url: '/c/second',
          events: [{ k: 'loaf', ts: 1_700_000_000_500, dur: 96, block: 46, styleMs: 15, uiWaitMs: 12, slate: 'exec-viz:scan:18ms' }],
        },
        { targetId: 't-second' },
      );

      assert.equal(fs.existsSync(logPath), true);
      assert.equal(fs.existsSync(`${logPath}.1`), true);

      const rotatedObj = JSON.parse(fs.readFileSync(`${logPath}.1`, 'utf8').trim());
      const activeObj = JSON.parse(fs.readFileSync(logPath, 'utf8').trim());
      assert.equal(rotatedObj.url, '/c/first');
      assert.equal(activeObj.url, '/c/second');

      const combined = readFreezeFiles(logPath);
      assert.equal(combined.filesRead.length, 2);
      const analysis = analyzeFreezeRecords(combined.records);
      assert.equal(analysis.total, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('tools/check-freezes.mjs CLI & analyzer', () => {
  it('parses duration strings accurately', () => {
    assert.equal(parseDurationMs('250'), 250);
    assert.equal(parseDurationMs('250ms'), 250);
    assert.equal(parseDurationMs('10s'), 10_000);
    assert.equal(parseDurationMs('10m'), 600_000);
    assert.equal(parseDurationMs('1.5h'), 5_400_000);
    assert.equal(parseDurationMs('1d'), 86_400_000);
    assert.equal(parseDurationMs(500), 500);
    assert.equal(parseDurationMs('bad'), null);
    assert.equal(parseDurationMs(''), null);
  });

  it('aggregates LoAF scripts, Slate v2 job attribution, frame-drop/input/cls stats, and filters by --since/--min/--kind', () => {
    const baseNow = 1_700_001_000_000;
    const records = [
      {
        v: 2,
        url: '/c/alpha',
        events: [
          {
            k: 'loaf',
            ts: baseNow - 120_000,
            dur: 140,
            block: 90,
            styleMs: 28,
            uiWaitMs: 18,
            streaming: true,
            slate: 'exec-viz:scan:22ms,perf-guard:unfold:8ms',
            scripts: [
              { src: 'workbench.js', pos: 120, fn: 'reconcile', inv: 'TimerHandler:setTimeout', invType: 'classic-script', ms: 85, fsl: 24 },
              { src: 'runtime.js', pos: 44, fn: 'flush', inv: 'FrameRequestCallback', invType: 'user-callback', ms: 30, fsl: 4 },
            ],
          },
          {
            k: 'loaf',
            ts: baseNow - 60_000,
            dur: 80,
            block: 30,
            styleMs: 12,
            uiWaitMs: 0,
            slate: 'exec-viz:scan:14ms,scheduler:mutations:6ms',
            scripts: [
              { src: 'workbench.js', pos: 120, fn: 'reconcile', inv: 'TimerHandler:setTimeout', invType: 'classic-script', ms: 55, fsl: 10 },
            ],
          },
          {
            k: 'frame-drop',
            ts: baseNow - 45_000,
            dur: 28.4,
            dropped: 7,
            hzEst: 300,
            act: 'wheel',
            tgt: 'div[autoscroll-viewport]',
            slate: 'perf-guard:unfold:5ms',
          },
          {
            k: 'input',
            ts: baseNow - 30_000,
            dur: 46,
            delayMs: 22,
            procMs: 16,
            paintMs: 8,
            ev: 'keydown',
            tgt: 'div[lexical-editor]',
          },
          {
            k: 'cls',
            ts: baseNow - 15_000,
            dur: 0,
            score: 0.0425,
            tgt: 'div.message-card[@conversation-view]',
          },
          {
            k: 'loaf',
            ts: baseNow - 7_200_000,
            dur: 300,
            block: 250,
            slate: 'old:job:99ms',
          },
        ],
      },
    ];

    const recent = analyzeFreezeRecords(records, { now: baseNow, since: '10m', tail: 10 });
    assert.equal(recent.rawTotal, 6);
    assert.equal(recent.total, 5);
    assert.equal(recent.byKind.loaf.count, 2);
    assert.equal(recent.byKind.loaf.max, 140);
    assert.equal(recent.byKind['frame-drop'].count, 1);
    assert.equal(recent.byKind.input.count, 1);
    assert.equal(recent.byKind.cls.count, 1);
    assert.equal(recent.byKind.cls.totalScore, 0.0425);
    assert.equal(recent.byKind.cls.maxScore, 0.0425);

    assert.equal(recent.topScripts[0].src, 'workbench.js');
    assert.equal(recent.topScripts[0].count, 2);
    assert.equal(recent.topScripts[0].totalMs, 140);
    assert.equal(recent.topScripts[0].totalFslMs, 34);

    assert.equal(recent.topSlateJobs[0].id, 'exec-viz:scan');
    assert.equal(recent.topSlateJobs[0].count, 2);
    assert.equal(recent.topSlateJobs[0].totalMs, 36);
    assert.equal(recent.topSlateJobs[1].id, 'perf-guard:unfold');
    assert.equal(recent.topSlateJobs[1].totalMs, 13);

    assert.ok(recent.topTargets.some((t) => t.key === 'div[lexical-editor] (keydown)'));
    assert.ok(recent.topTargets.some((t) => t.key === 'div[autoscroll-viewport] (wheel)'));

    const reportText = formatFreezeReport(recent, { file: 'test.jsonl' });
    assert.ok(reportText.includes('Top Scripts (LoAF):'));
    assert.ok(reportText.includes('Top Slate v2 Jobs:'));
    assert.ok(reportText.includes('exec-viz:scan'));
    assert.ok(reportText.includes('Top Targets:'));
    assert.ok(reportText.includes('Recent tail (5):'));

    const filteredMinKind = analyzeFreezeRecords(records, {
      now: baseNow,
      since: '10m',
      min: 40,
      kind: 'loaf,input',
    });
    assert.equal(filteredMinKind.total, 3);
    assert.equal(filteredMinKind.byKind['frame-drop'].count, 0);
    assert.equal(filteredMinKind.byKind.cls.count, 0);

    const parsedCli = parseCliArgs(['--since', '1h', '--min', '30', '--kind', 'loaf,cls', '--tail', '5', '--json']);
    assert.equal(parsedCli.since, '1h');
    assert.equal(parsedCli.min, 30);
    assert.equal(parsedCli.kind, 'loaf,cls');
    assert.equal(parsedCli.tail, 5);
    assert.equal(parsedCli.json, true);
  });

  it('handles missing and empty freeze log files gracefully', () => {
    const tmp = makeTempDir();
    try {
      const missingPath = path.join(tmp, 'nonexistent', 'freezes.jsonl');
      const missing = readFreezeFiles(missingPath);
      assert.deepEqual(missing.filesRead, []);
      assert.deepEqual(missing.records, []);
      const missingAnalysis = analyzeFreezeRecords(missing.records);
      assert.equal(missingAnalysis.total, 0);
      assert.equal(missingAnalysis.window, null);
      assert.ok(formatFreezeReport(missingAnalysis, { file: missingPath }).includes('Total events: 0'));

      const emptyPath = path.join(tmp, 'empty.jsonl');
      fs.writeFileSync(emptyPath, '\n  \n{corrupt-json\n', 'utf8');
      const emptyRead = readFreezeFiles(emptyPath);
      assert.equal(emptyRead.filesRead.length, 1);
      assert.deepEqual(emptyRead.records, []);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('DomScheduler getRecentTasks & freeze recorder lifecycle', () => {
  it('records slow scheduled tasks and mutations (>=1.5ms) in a 64-entry ring and clears on stop()', () => {
    class MockElement {
      matches() {
        return false;
      }
      closest() {
        return null;
      }
      querySelector() {
        return null;
      }
    }

    let nowCursor = 100;
    let mutationCb = null;
    const rafQueue = [];

    const saved = {
      Element: globalThis.Element,
      MutationObserver: globalThis.MutationObserver,
      performance: globalThis.performance,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
      document: globalThis.document,
      location: globalThis.location,
      history: globalThis.history,
      window: globalThis.window,
    };

    try {
      globalThis.Element = MockElement;
      globalThis.MutationObserver = class {
        constructor(cb) {
          mutationCb = cb;
        }
        observe() {}
        disconnect() {}
      };
      globalThis.performance = { now: () => nowCursor };
      globalThis.requestAnimationFrame = (cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
      };
      globalThis.cancelAnimationFrame = () => {};
      globalThis.document = { body: new MockElement(), hidden: false };
      globalThis.location = { pathname: '/c/123' };
      globalThis.history = { pushState() {}, replaceState() {} };
      globalThis.window = { addEventListener() {}, removeEventListener() {} };

      const scheduler = createDomScheduler();
      scheduler.start();

      scheduler.schedule({
        id: 'fast:job',
        read: () => {
          nowCursor += 0.4;
          return 1;
        },
        write: () => {
          nowCursor += 0.5;
        },
      });
      scheduler.schedule({
        id: 'exec-viz:scan',
        read: () => {
          nowCursor += 4.0;
          return 2;
        },
        write: () => {
          nowCursor += 2.5;
        },
      });

      const flushFrame = rafQueue.shift();
      assert.ok(flushFrame);
      flushFrame(nowCursor);

      scheduler.onMutation('heavy-mut', () => {
        nowCursor += 3.2;
      });
      mutationCb([{ type: 'childList', target: new MockElement(), addedNodes: [], removedNodes: [] }]);

      const tasks = scheduler.getRecentTasks(0);
      assert.equal(tasks.length, 2);
      assert.equal(tasks[0].id, 'exec-viz:scan');
      assert.equal(tasks[0].ms, 6.5);
      assert.equal(tasks[1].id, 'scheduler:mutations');
      assert.ok(tasks[1].ms >= 3.2);

      const onlyRecent = scheduler.getRecentTasks(tasks[1].startMs);
      assert.equal(onlyRecent.length, 1);
      assert.equal(onlyRecent[0].id, 'scheduler:mutations');

      for (let i = 0; i < 70; i += 1) {
        scheduler.schedule({
          id: `ring:${i}`,
          write: () => {
            nowCursor += 2.0;
          },
        });
        const cb = rafQueue.shift();
        cb(nowCursor);
      }
      const capped = scheduler.getRecentTasks(0);
      assert.equal(capped.length, 64);
      assert.equal(capped[0].id, 'ring:6');
      assert.equal(capped[63].id, 'ring:69');

      scheduler.stop();
      assert.deepEqual(scheduler.getRecentTasks(0), []);
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('uses fire-and-forget bridge reporting, cancels rAF probe on blur, and tears down cleanly', () => {
    const winListeners = new Map();
    const docListeners = new Map();
    const bindingCalls = [];
    const observers = [];
    const rafMap = new Map();
    let rafSeq = 0;
    let nowCursor = 500;
    let active = true;
    const activeSubs = new Set();

    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };

    try {
      const mockWin = {
        addEventListener(type, fn) {
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          winListeners.get(type)?.delete(fn);
        },
        [BRIDGE_BINDING](raw) {
          bindingCalls.push(JSON.parse(raw));
        },
      };
      const mockDoc = {
        hidden: false,
        addEventListener(type, fn) {
          if (!docListeners.has(type)) docListeners.set(type, new Set());
          docListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          docListeners.get(type)?.delete(fn);
        },
        querySelector() {
          return null;
        },
        querySelectorAll() {
          return [];
        },
        getElementById() {
          return null;
        },
      };

      class MockPerformanceObserver {
        static supportedEntryTypes = ['long-animation-frame', 'event', 'layout-shift'];
        constructor(cb) {
          this.cb = cb;
          this.disconnected = false;
          this.opts = null;
        }
        observe(opts) {
          this.opts = opts;
          observers.push(this);
        }
        disconnect() {
          this.disconnected = true;
        }
      }

      globalThis.window = mockWin;
      globalThis.document = mockDoc;
      globalThis.location = { pathname: '/c/abc-123' };
      globalThis.performance = { now: () => nowCursor };
      globalThis.PerformanceObserver = MockPerformanceObserver;
      globalThis.requestAnimationFrame = (cb) => {
        const id = ++rafSeq;
        rafMap.set(id, cb);
        return id;
      };
      globalThis.cancelAnimationFrame = (id) => {
        rafMap.delete(id);
      };

      const bridge = createBridgeClient();
      assert.equal(typeof mockWin[BRIDGE_RESOLVE_FN], 'function');

      const fakeScheduler = {
        getRecentTasks: () => [{ id: 'exec-viz:scan', startMs: 510, ms: 14.2 }],
      };

      const recorder = createFreezeRecorder({
        scheduler: fakeScheduler,
        bridge,
        isWindowActive: () => active,
        subscribeWindowActive: (cb) => {
          activeSubs.add(cb);
          return () => activeSubs.delete(cb);
        },
      });

      recorder.start();
      assert.equal(rafMap.size, 0);
      assert.ok(mockWin.__slateV2Freezes);

      const loafObs = observers.find((o) => o.opts?.type === 'long-animation-frame');
      assert.ok(loafObs);
      loafObs.cb({
        getEntries: () => [
          {
            startTime: 500,
            duration: 72,
            blockingDuration: 22,
            styleAndLayoutStart: 560,
            firstUIEventTimestamp: 490,
            scripts: [
              {
                sourceFunctionName: 'heavyWork',
                invoker: 'DOMWindow.onclick',
                invokerType: 'event-listener',
                sourceURL: 'vscode-file://vscode-app/out/workbench.js?secret=123',
                sourceCharPosition: 88,
                duration: 54,
                forcedStyleAndLayoutDuration: 9,
              },
            ],
          },
        ],
      });

      const recent = recorder.getRecent();
      assert.equal(recent.length, 1);
      assert.equal(recent[0].k, 'loaf');
      assert.equal(recent[0].slate, 'exec-viz:scan:14ms');
      assert.equal(recent[0].scripts[0].src, 'workbench.js');

      for (const fn of winListeners.get('wheel') ?? []) {
        fn({ target: { tagName: 'DIV', getAttribute: (n) => (n === 'data-testid' ? 'autoscroll-viewport' : null) } });
      }
      assert.equal(rafMap.size, 1);

      const step1 = Array.from(rafMap.values())[0];
      rafMap.clear();
      nowCursor = 503.33;
      step1(503.33);
      const step2 = Array.from(rafMap.values())[0];
      rafMap.clear();
      nowCursor = 506.66;
      step2(506.66);
      const step3 = Array.from(rafMap.values())[0];
      rafMap.clear();
      nowCursor = 531.66;
      step3(531.66);

      assert.equal(recorder.getRecent().length, 2);
      assert.equal(recorder.getRecent()[1].k, 'frame-drop');
      assert.equal(recorder.getRecent()[1].hzEst, 300);
      assert.ok(rafMap.size === 1);

      active = false;
      for (const cb of activeSubs) cb(false);
      assert.equal(rafMap.size, 0);

      recorder.destroy();
      assert.equal(mockWin.__slateV2Freezes, undefined);
      assert.equal(observers.every((o) => o.disconnected), true);
      assert.equal(bindingCalls.length, 1);
      assert.equal(bindingCalls[0].method, 'telemetry:freeze');
      assert.ok(bindingCalls[0].id.startsWith('ff_'));
      assert.equal(bindingCalls[0].payload.v, 2);
      assert.equal(bindingCalls[0].payload.events.length, 2);

      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('falls back to longtask when LoAF is unsupported and captures input + cls events', () => {
    const observers = [];
    const bindingCalls = [];
    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
    };

    try {
      const mockWin = {
        addEventListener() {},
        removeEventListener() {},
        [BRIDGE_BINDING](raw) {
          bindingCalls.push(JSON.parse(raw));
        },
      };
      globalThis.window = mockWin;
      globalThis.document = {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      globalThis.location = { pathname: '/c/fallback' };
      globalThis.performance = { now: () => 1000 };
      globalThis.PerformanceObserver = class {
        static supportedEntryTypes = ['longtask', 'event', 'layout-shift'];
        constructor(cb) {
          this.cb = cb;
        }
        observe(opts) {
          this.opts = opts;
          observers.push(this);
        }
        disconnect() {}
      };

      const bridge = createBridgeClient();
      const recorder = createFreezeRecorder({
        scheduler: { getRecentTasks: () => [] },
        bridge,
        isWindowActive: () => true,
        subscribeWindowActive: () => () => {},
      });
      recorder.start();

      assert.equal(observers.some((o) => o.opts?.type === 'long-animation-frame'), false);
      const ltObs = observers.find((o) => o.opts?.type === 'longtask');
      const evObs = observers.find((o) => o.opts?.type === 'event');
      const clsObs = observers.find((o) => o.opts?.type === 'layout-shift');
      assert.ok(ltObs && evObs && clsObs);

      ltObs.cb({ getEntries: () => [{ startTime: 200, duration: 84 }] });
      evObs.cb({
        getEntries: () => [
          { name: 'keydown', startTime: 300, processingStart: 318, processingEnd: 330, duration: 40, target: { tagName: 'DIV', id: 'editor' } },
          { name: 'mousemove', startTime: 350, processingStart: 380, processingEnd: 390, duration: 50 },
        ],
      });
      clsObs.cb({
        getEntries: () => [
          { value: 0.05, hadRecentInput: true, sources: [] },
          { value: 0.025, hadRecentInput: false, sources: [{ node: { tagName: 'SECTION', getAttribute: (k) => (k === 'class' ? 'chat-pane extra' : null) } }] },
        ],
      });

      const recent = recorder.getRecent();
      assert.equal(recent.length, 3);
      assert.equal(recent[0].k, 'longtask');
      assert.equal(recent[0].block, 34);
      assert.equal(recent[1].k, 'input');
      assert.equal(recent[1].delayMs, 18);
      assert.equal(recent[1].procMs, 12);
      assert.equal(recent[1].paintMs, 10);
      assert.equal(recent[1].tgt, 'div#editor');
      assert.equal(recent[2].k, 'cls');
      assert.equal(recent[2].score, 0.025);
      assert.equal(recent[2].tgt, 'section.chat-pane');

      recorder.flush();
      assert.equal(bindingCalls.length, 1);
      assert.equal(bindingCalls[0].payload.events.length, 3);

      recorder.destroy();
      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
