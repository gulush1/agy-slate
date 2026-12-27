import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadTs } from './_load-ts.mjs';

const {
  HOST_ACCEL_GLOBAL,
  SLATE_FOCUS_EXEMPT,
  installHostAccel,
  tryCoalesceAgentStatePayload,
} = await loadTs('src/core/host-accel.ts');

const GLOBAL_KEYS = [
  'window',
  'document',
  'location',
  'history',
  'performance',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'setTimeout',
  'clearTimeout',
  'EventTarget',
  'WebSocket',
  'MessageEvent',
];

function createMockEnv(initialPathname = '/c/chat-a') {
  const savedDescriptors = new Map();
  for (const key of GLOBAL_KEYS) {
    savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }

  let now = 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  let hasFocus = true;

  const rafQueue = new Map();
  const timerQueue = new Map();
  const rawSockets = [];

  class MockEventTarget {
    constructor() {
      this.__listeners = new Map();
    }

    addEventListener(type, listener, options) {
      if (typeof listener !== 'function' && typeof listener?.handleEvent !== 'function') {
        return;
      }
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
      const once = typeof options === 'object' && options !== null ? Boolean(options.once) : false;
      let list = this.__listeners.get(type);
      if (!list) {
        list = [];
        this.__listeners.set(type, list);
      }
      if (list.some((entry) => entry.listener === listener && entry.capture === capture)) {
        return;
      }
      list.push({ listener, capture, once });
    }

    removeEventListener(type, listener, options) {
      const list = this.__listeners.get(type);
      if (!list) {
        return;
      }
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture);
      const idx = list.findIndex((entry) => entry.listener === listener && entry.capture === capture);
      if (idx !== -1) {
        list.splice(idx, 1);
      }
    }

    dispatchEvent(event) {
      const list = this.__listeners.get(event.type);
      if (!list || list.length === 0) {
        return true;
      }
      const snapshot = list.slice();
      for (const entry of snapshot) {
        if (!list.includes(entry)) {
          continue;
        }
        if (entry.once) {
          const idx = list.indexOf(entry);
          if (idx !== -1) {
            list.splice(idx, 1);
          }
        }
        if (typeof entry.listener === 'function') {
          entry.listener.call(this, event);
        } else {
          entry.listener.handleEvent(event);
        }
      }
      return true;
    }
  }

  class MockMessageEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.data = init.data;
      this.origin = init.origin ?? '';
      this.lastEventId = init.lastEventId ?? '';
    }
  }

  class MockWebSocket extends MockEventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor(url, protocols) {
      super();
      this.url = url;
      this.protocols = protocols;
      this.readyState = MockWebSocket.OPEN;
      this.sent = [];
      this._onmessage = null;
      this.closed = false;
      rawSockets.push(this);
    }

    get onmessage() {
      return this._onmessage;
    }

    set onmessage(fn) {
      this._onmessage = typeof fn === 'function' ? fn : null;
    }

    send(data) {
      this.sent.push(data);
    }

    close() {
      this.closed = true;
      this.readyState = MockWebSocket.CLOSED;
    }
  }

  const origAddEventListener = MockEventTarget.prototype.addEventListener;
  const origRemoveEventListener = MockEventTarget.prototype.removeEventListener;
  const origDispatchEvent = MockEventTarget.prototype.dispatchEvent;
  const origOnMessageDesc = Object.getOwnPropertyDescriptor(MockWebSocket.prototype, 'onmessage');

  const location = {
    pathname: initialPathname,
    search: '',
    hash: '',
    href: `https://127.0.0.1${initialPathname}`,
  };

  function applyHistoryUrl(url) {
    if (typeof url === 'string') {
      const parsed = new URL(url, 'https://127.0.0.1');
      location.pathname = parsed.pathname;
      location.search = parsed.search;
      location.hash = parsed.hash;
      location.href = parsed.href;
    }
  }

  const origPushState = function pushState(_state, _title, url) {
    applyHistoryUrl(url);
  };
  const origReplaceState = function replaceState(_state, _title, url) {
    applyHistoryUrl(url);
  };

  const history = {
    pushState: origPushState,
    replaceState: origReplaceState,
  };

  const doc = new MockEventTarget();
  doc.hidden = false;
  doc.hasFocus = () => hasFocus;

  const performance = {
    now: () => now,
  };

  const requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };

  const cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };

  const setTimeoutMock = (cb, delay = 0) => {
    const id = nextTimerId++;
    timerQueue.set(id, { cb, runAt: now + Math.max(0, Number(delay) || 0) });
    return id;
  };

  const clearTimeoutMock = (id) => {
    timerQueue.delete(id);
  };

  const win = new MockEventTarget();
  win.document = doc;
  win.location = location;
  win.history = history;
  win.performance = performance;
  win.requestAnimationFrame = requestAnimationFrame;
  win.cancelAnimationFrame = cancelAnimationFrame;
  win.setTimeout = setTimeoutMock;
  win.clearTimeout = clearTimeoutMock;
  win.EventTarget = MockEventTarget;
  win.WebSocket = MockWebSocket;
  win.MessageEvent = MockMessageEvent;

  const globals = {
    window: win,
    document: doc,
    location,
    history,
    performance,
    requestAnimationFrame,
    cancelAnimationFrame,
    setTimeout: setTimeoutMock,
    clearTimeout: clearTimeoutMock,
    EventTarget: MockEventTarget,
    WebSocket: MockWebSocket,
    MessageEvent: MockMessageEvent,
  };

  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, {
      value,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }

  function flushRaf(stepMs = 16) {
    now += stepMs;
    const batch = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of batch) {
      cb(now);
    }
    return batch.length;
  }

  function advanceTimers(ms) {
    const target = now + ms;
    let fired = 0;
    while (true) {
      let nextEntry = null;
      for (const [id, entry] of timerQueue.entries()) {
        if (entry.runAt <= target && (!nextEntry || entry.runAt < nextEntry[1].runAt)) {
          nextEntry = [id, entry];
        }
      }
      if (!nextEntry) {
        break;
      }
      const [id, entry] = nextEntry;
      timerQueue.delete(id);
      now = Math.max(now, entry.runAt);
      entry.cb();
      fired += 1;
    }
    now = Math.max(now, target);
    return fired;
  }

  function emitServerMessage(rawWs, payloadObj, extra = {}) {
    const data = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj);
    const ev = new MockMessageEvent('message', {
      data,
      origin: 'wss://127.0.0.1',
      lastEventId: '',
      ...extra,
    });
    const nativeHandler = origOnMessageDesc?.get?.call(rawWs);
    if (typeof nativeHandler === 'function') {
      nativeHandler.call(rawWs, ev);
    }
    origDispatchEvent.call(rawWs, ev);
  }

  function emitServerClose(rawWs) {
    rawWs.readyState = MockWebSocket.CLOSED;
    origDispatchEvent.call(rawWs, { type: 'close', code: 1000, reason: '' });
  }

  function restore() {
    for (const [key, desc] of savedDescriptors.entries()) {
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete globalThis[key];
      }
    }
  }

  return {
    window: win,
    document: doc,
    location,
    history,
    rawSockets,
    OrigEventTarget: MockEventTarget,
    OrigWebSocket: MockWebSocket,
    origAddEventListener,
    origRemoveEventListener,
    origPushState,
    origReplaceState,
    getNow: () => now,
    setNow: (value) => {
      now = value;
    },
    setHasFocus: (value) => {
      hasFocus = value;
    },
    pendingRafCount: () => rafQueue.size,
    pendingTimerCount: () => timerQueue.size,
    flushRaf,
    advanceTimers,
    emitServerMessage,
    emitServerClose,
    restore,
  };
}

function makeAgentStateChunk(streamId, convId, trajId, updateExtra = {}) {
  return {
    streamId,
    type: 'data',
    payload: {
      update: {
        conversationId: convId,
        trajectoryId: trajId,
        ...updateExtra,
      },
    },
  };
}

function startStream(ws, streamId, procedure = '/exa.language_server_pb.LanguageServerService/StreamAgentStateUpdates') {
  ws.send(JSON.stringify({ streamId, type: 'start', stream: true, procedure }));
}

function drainActive(env, received, minCount = 1, maxElapsedMs = 64) {
  const start = env.getNow();
  for (let i = 0; i < 6 && received.length < minCount && env.getNow() - start < maxElapsedMs; i += 1) {
    if (env.pendingRafCount() > 0) {
      env.flushRaf(16);
    } else if (env.pendingTimerCount() > 0) {
      env.advanceTimers(16);
    } else {
      break;
    }
  }
}

describe('tryCoalesceAgentStatePayload', () => {
  it('merges overlapping and disjoint stepsUpdate indices and shrinks cleanly on smaller totalLength', () => {
    const prev = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          stepsUpdate: {
            pageBounds: { startIndex: 0, endIndexExclusive: 20 },
            indices: [2, 0, 5],
            steps: [{ id: 's2-old' }, { id: 's0-old' }, { id: 's5-old' }],
            totalLength: 6,
          },
        },
      },
    };
    const next = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          stepsUpdate: {
            pageBounds: { startIndex: 0, endIndexExclusive: 20 },
            indices: [2, 1],
            steps: [{ id: 's2-new' }, { id: 's1-new' }],
            totalLength: 4,
          },
        },
      },
    };

    assert.equal(tryCoalesceAgentStatePayload(prev, next), true);
    assert.deepEqual(prev.update.mainTrajectoryUpdate.stepsUpdate, {
      pageBounds: { startIndex: 0, endIndexExclusive: 20 },
      indices: [0, 1, 2],
      steps: [{ id: 's0-old' }, { id: 's1-new' }, { id: 's2-new' }],
      totalLength: 4,
    });
  });

  it('honors Kda proto3 omission semantics for unconditional vs guarded top-level fields', () => {
    const prev = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        status: 'CASCADE_RUN_STATUS_RUNNING',
        fullyIdle: false,
        stepHooks: [{ hook: 'h1' }],
        executableStatus: 'EXEC_RUNNING',
        executorLoopStatus: 'LOOP_ACTIVE',
        activeHook: 'hook-a',
        executionStatus: 'RUNNING',
        openElsewhere: true,
        creditUsageSummary: { used: 12 },
        contextWindowUsage: { tokens: 1200 },
        costSummary: { usd: 0.04 },
        compactionInfo: { compactedAtStepIndices: [3] },
        mainTrajectoryUpdate: {
          lastStepType: 'CORTEX_STEP_TYPE_USER_INPUT',
        },
      },
    };
    const next = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        compactionInfo: { compactedAtStepIndices: [] },
        mainTrajectoryUpdate: {
          lastStepType: 'CORTEX_STEP_TYPE_UNSPECIFIED',
        },
      },
    };

    assert.equal(tryCoalesceAgentStatePayload(prev, next), true);
    assert.equal('status' in prev.update, false);
    assert.equal('fullyIdle' in prev.update, false);
    assert.equal('stepHooks' in prev.update, false);
    assert.equal('executableStatus' in prev.update, false);
    assert.equal('executorLoopStatus' in prev.update, false);
    assert.equal('activeHook' in prev.update, false);
    assert.equal('executionStatus' in prev.update, false);
    assert.equal('openElsewhere' in prev.update, false);

    assert.deepEqual(prev.update.creditUsageSummary, { used: 12 });
    assert.deepEqual(prev.update.contextWindowUsage, { tokens: 1200 });
    assert.deepEqual(prev.update.costSummary, { usd: 0.04 });
    assert.deepEqual(prev.update.compactionInfo, { compactedAtStepIndices: [3] });
    assert.equal(prev.update.mainTrajectoryUpdate.lastStepType, 'CORTEX_STEP_TYPE_USER_INPUT');

    const updateNext = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        status: 'CASCADE_RUN_STATUS_IDLE',
        fullyIdle: true,
        stepHooks: [],
        creditUsageSummary: { used: 20 },
        costSummary: { usd: 0.09 },
        compactionInfo: { compactedAtStepIndices: [3, 9] },
        mainTrajectoryUpdate: {
          lastStepType: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
        },
      },
    };

    assert.equal(tryCoalesceAgentStatePayload(prev, updateNext), true);
    assert.equal(prev.update.status, 'CASCADE_RUN_STATUS_IDLE');
    assert.equal(prev.update.fullyIdle, true);
    assert.deepEqual(prev.update.stepHooks, []);
    assert.deepEqual(prev.update.creditUsageSummary, { used: 20 });
    assert.deepEqual(prev.update.contextWindowUsage, { tokens: 1200 });
    assert.deepEqual(prev.update.costSummary, { usd: 0.09 });
    assert.deepEqual(prev.update.compactionInfo, { compactedAtStepIndices: [3, 9] });
    assert.equal(prev.update.mainTrajectoryUpdate.lastStepType, 'CORTEX_STEP_TYPE_PLANNER_RESPONSE');
  });

  it('merges turnsUpdate by turn.index and top-level artifactSnapshotsUpdate and backgroundTasksUpdate', () => {
    const prev = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        turnsUpdate: {
          turns: [
            { index: 0, text: 't0' },
            { index: 1, text: 't1-old' },
            { index: 3, text: 't3-drop' },
          ],
          totalLength: 4,
        },
        artifactSnapshotsUpdate: {
          indices: [0, 2],
          artifactSnapshots: [{ id: 'a0' }, { id: 'a2-drop' }],
          totalLength: 3,
        },
        backgroundTasksUpdate: {
          indices: [1],
          backgroundTasks: [{ id: 'b1-old' }],
          totalLength: 2,
        },
      },
    };
    const next = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        turnsUpdate: {
          turns: [
            { index: 2, text: 't2' },
            { index: 1, text: 't1-new' },
          ],
          totalLength: 3,
        },
        artifactSnapshotsUpdate: {
          indices: [1],
          artifactSnapshots: [{ id: 'a1' }],
          totalLength: 2,
        },
        backgroundTasksUpdate: {
          indices: [1, 0],
          backgroundTasks: [{ id: 'b1-new' }, { id: 'b0' }],
          totalLength: 3,
        },
      },
    };

    assert.equal(tryCoalesceAgentStatePayload(prev, next), true);
    assert.deepEqual(prev.update.turnsUpdate, {
      turns: [
        { index: 0, text: 't0' },
        { index: 1, text: 't1-new' },
        { index: 2, text: 't2' },
      ],
      totalLength: 3,
    });
    assert.deepEqual(prev.update.artifactSnapshotsUpdate, {
      indices: [0, 1],
      artifactSnapshots: [{ id: 'a0' }, { id: 'a1' }],
      totalLength: 2,
    });
    assert.deepEqual(prev.update.backgroundTasksUpdate, {
      indices: [0, 1],
      backgroundTasks: [{ id: 'b0' }, { id: 'b1-new' }],
      totalLength: 3,
    });
  });

  it('fails closed without mutating prevPayload on mismatched ids, pageBounds, unknown keys, battleModeInfosUpdate, or non-empty parentReferences', () => {
    const basePrev = () => ({
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        status: 'RUNNING',
        creditUsageSummary: { used: 5 },
        mainTrajectoryUpdate: {
          stepsUpdate: {
            pageBounds: { startIndex: 0, endIndexExclusive: 10 },
            indices: [0],
            steps: [{ id: 's0' }],
            totalLength: 1,
          },
        },
      },
    });

    const cases = [
      {
        name: 'different conversationId',
        next: {
          update: {
            conversationId: 'c2',
            trajectoryId: 't1',
            status: 'IDLE',
          },
        },
      },
      {
        name: 'different trajectoryId',
        next: {
          update: {
            conversationId: 'c1',
            trajectoryId: 't2',
            status: 'IDLE',
          },
        },
      },
      {
        name: 'different pageBounds',
        next: {
          update: {
            conversationId: 'c1',
            trajectoryId: 't1',
            mainTrajectoryUpdate: {
              stepsUpdate: {
                pageBounds: { startIndex: 10, endIndexExclusive: 20 },
                indices: [10],
                steps: [{ id: 's10' }],
                totalLength: 11,
              },
            },
          },
        },
      },
      {
        name: 'unknown key in update',
        next: {
          update: {
            conversationId: 'c1',
            trajectoryId: 't1',
            unknownFutureField: 123,
          },
        },
      },
      {
        name: 'unknown key in mainTrajectoryUpdate',
        next: {
          update: {
            conversationId: 'c1',
            trajectoryId: 't1',
            mainTrajectoryUpdate: {
              unknownTrajectoryField: true,
            },
          },
        },
      },
      {
        name: 'battleModeInfosUpdate present',
        next: {
          update: {
            conversationId: 'c1',
            trajectoryId: 't1',
            mainTrajectoryUpdate: {
              battleModeInfosUpdate: { infos: [] },
            },
          },
        },
      },
      {
        name: 'non-empty parentReferences',
        next: {
          update: {
            conversationId: 'c1',
            trajectoryId: 't1',
            mainTrajectoryUpdate: {
              parentReferences: [{ id: 'parent-1' }],
            },
          },
        },
      },
      {
        name: 'mismatched indexed update lengths',
        next: {
          update: {
            conversationId: 'c1',
            trajectoryId: 't1',
            mainTrajectoryUpdate: {
              stepsUpdate: {
                pageBounds: { startIndex: 0, endIndexExclusive: 10 },
                indices: [0, 1],
                steps: [{ id: 's0' }],
                totalLength: 2,
              },
            },
          },
        },
      },
    ];

    for (const tc of cases) {
      const prev = basePrev();
      const snapshot = structuredClone(prev);
      assert.equal(tryCoalesceAgentStatePayload(prev, tc.next), false, tc.name);
      assert.deepEqual(prev, snapshot, `${tc.name} must not mutate prevPayload`);
    }

    const prevEmptyRef = basePrev();
    assert.equal(
      tryCoalesceAgentStatePayload(prevEmptyRef, {
        update: {
          conversationId: 'c1',
          trajectoryId: 't1',
          status: 'IDLE',
          mainTrajectoryUpdate: { parentReferences: [] },
        },
      }),
      true,
    );
    assert.equal(prevEmptyRef.update.status, 'IDLE');
  });

  it('fails closed on stale lastStepType when stepsUpdate arrives with omitted or unspecified lastStepType', () => {
    const prev = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          lastStepType: 'CORTEX_STEP_TYPE_USER_INPUT',
          stepsUpdate: {
            indices: [0],
            steps: [{ id: 's0' }],
            totalLength: 1,
          },
        },
      },
    };
    const nextOmitted = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        status: 'RUNNING',
        mainTrajectoryUpdate: {
          stepsUpdate: {
            indices: [1],
            steps: [{ id: 's1' }],
            totalLength: 2,
          },
        },
      },
    };
    const snapshot = structuredClone(prev);
    assert.equal(tryCoalesceAgentStatePayload(prev, nextOmitted), false);
    assert.deepEqual(prev, snapshot);

    const nextUnspec = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          lastStepType: 'CORTEX_STEP_TYPE_UNSPECIFIED',
          stepsUpdate: {
            indices: [1],
            steps: [{ id: 's1' }],
            totalLength: 2,
          },
        },
      },
    };
    assert.equal(tryCoalesceAgentStatePayload(prev, nextUnspec), false);
    assert.deepEqual(prev, snapshot);

    const nextExplicit = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          lastStepType: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
          stepsUpdate: {
            indices: [1],
            steps: [{ id: 's1' }],
            totalLength: 2,
          },
        },
      },
    };
    assert.equal(tryCoalesceAgentStatePayload(prev, nextExplicit), true);
    assert.equal(prev.update.mainTrajectoryUpdate.lastStepType, 'CORTEX_STEP_TYPE_PLANNER_RESPONSE');
    assert.deepEqual(prev.update.mainTrajectoryUpdate.stepsUpdate.indices, [0, 1]);
  });

  it('distinguishes pageBounds {} from { endIndexExclusive: 0 } and merges proto3 omitted totalLength/arrays', () => {
    const prevUnbounded = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          stepsUpdate: {
            pageBounds: {},
            indices: [0],
            steps: [{ id: 's0' }],
            totalLength: 1,
          },
        },
      },
    };
    const nextZeroBound = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          stepsUpdate: {
            pageBounds: { endIndexExclusive: 0 },
            indices: [],
            steps: [],
            totalLength: 0,
          },
        },
      },
    };
    const snap = structuredClone(prevUnbounded);
    assert.equal(tryCoalesceAgentStatePayload(prevUnbounded, nextZeroBound), false);
    assert.deepEqual(prevUnbounded, snap);

    const prevEmptyProto3 = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          stepsUpdate: {},
        },
      },
    };
    const nextNonEmpty = {
      update: {
        conversationId: 'c1',
        trajectoryId: 't1',
        mainTrajectoryUpdate: {
          stepsUpdate: {
            indices: [0],
            steps: [{ id: 's0' }],
            totalLength: 1,
          },
        },
      },
    };
    assert.equal(tryCoalesceAgentStatePayload(prevEmptyProto3, nextNonEmpty), true);
    assert.deepEqual(prevEmptyProto3.update.mainTrajectoryUpdate.stepsUpdate, {
      indices: [0],
      steps: [{ id: 's0' }],
      totalLength: 1,
    });

    assert.equal(
      tryCoalesceAgentStatePayload(prevEmptyProto3, {
        update: {
          conversationId: 'c1',
          trajectoryId: 't1',
          mainTrajectoryUpdate: {
            stepsUpdate: {},
          },
        },
      }),
      true,
    );
    assert.deepEqual(prevEmptyProto3.update.mainTrajectoryUpdate.stepsUpdate, {
      indices: [],
      steps: [],
      totalLength: 0,
    });
  });
});

describe('WebSocket pacer and coalescer', () => {
  it('delivers unary RPC (stream: false) synchronously with zero delay and increments wsFramesBypassed', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      assert.equal(env.window[HOST_ACCEL_GLOBAL], handle);
      assert.equal(env.window.WebSocket.CONNECTING, 0);
      assert.equal(env.window.WebSocket.OPEN, 1);
      assert.equal(env.window.WebSocket.CLOSING, 2);
      assert.equal(env.window.WebSocket.CLOSED, 3);

      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      assert.equal(ws instanceof env.OrigWebSocket, true);
      const rawWs = env.rawSockets[0];

      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));

      ws.send(JSON.stringify({ streamId: 'u1', type: 'start', stream: false, procedure: '/rpc/GetState' }));
      env.emitServerMessage(rawWs, { streamId: 'u1', type: 'data', payload: { ok: true } });

      assert.equal(received.length, 1);
      assert.deepEqual(received[0], { streamId: 'u1', type: 'data', payload: { ok: true } });
      assert.equal(env.pendingRafCount(), 0);
      assert.equal(env.pendingTimerCount(), 0);

      const stats = handle.getStats();
      assert.equal(stats.socketsWrapped, 1);
      assert.equal(stats.wsFramesSeen, 1);
      assert.equal(stats.wsFramesBypassed, 1);
      assert.equal(stats.wsFramesDeferred, 0);
      assert.equal(stats.wsFramesCoalesced, 0);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('defers and coalesces 3 back-to-back streaming chunks during active input into 1 merged onmessage callback', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];

      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's1');

      env.window.dispatchEvent({ type: 'keydown', key: 'a' });

      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s1', 'chat-a', 't1', {
          status: 'RUNNING',
          creditUsageSummary: { used: 10 },
          mainTrajectoryUpdate: {
            stepsUpdate: {
              pageBounds: { startIndex: 0, endIndexExclusive: 20 },
              indices: [0],
              steps: [{ text: 'one' }],
              totalLength: 1,
            },
          },
        }),
      );
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s1', 'chat-a', 't1', {
          status: 'RUNNING',
          mainTrajectoryUpdate: {
            stepsUpdate: {
              pageBounds: { startIndex: 0, endIndexExclusive: 20 },
              indices: [1],
              steps: [{ text: 'two' }],
              totalLength: 2,
            },
          },
        }),
      );
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s1', 'chat-a', 't1', {
          status: 'IDLE',
          fullyIdle: true,
          mainTrajectoryUpdate: {
            stepsUpdate: {
              pageBounds: { startIndex: 0, endIndexExclusive: 20 },
              indices: [1, 2],
              steps: [{ text: 'two-final' }, { text: 'three' }],
              totalLength: 3,
            },
          },
        }),
      );

      assert.equal(received.length, 0);
      const beforeFlush = handle.getStats();
      assert.equal(beforeFlush.wsFramesSeen, 3);
      assert.equal(beforeFlush.wsFramesDeferred, 3);
      assert.equal(beforeFlush.wsFramesCoalesced, 2);

      drainActive(env, received, 1);

      assert.equal(received.length, 1);
      assert.equal(received[0].streamId, 's1');
      assert.equal(received[0].type, 'data');
      assert.equal(received[0].payload.update.status, 'IDLE');
      assert.equal(received[0].payload.update.fullyIdle, true);
      assert.deepEqual(received[0].payload.update.creditUsageSummary, { used: 10 });
      assert.deepEqual(received[0].payload.update.mainTrajectoryUpdate.stepsUpdate, {
        pageBounds: { startIndex: 0, endIndexExclusive: 20 },
        indices: [0, 1, 2],
        steps: [{ text: 'one' }, { text: 'two-final' }, { text: 'three' }],
        totalLength: 3,
      });
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('flushes queued frames synchronously before delivering type: end (strict FIFO)', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];

      const received = [];
      ws.addEventListener('message', (ev) => received.push(JSON.parse(ev.data)));
      startStream(ws, 's-end');

      env.window.dispatchEvent({ type: 'keydown', key: 'x' });
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-end', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'a' }], totalLength: 1 },
          },
        }),
      );
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-end', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'b' }], totalLength: 2 },
          },
        }),
      );
      assert.equal(received.length, 0);

      env.emitServerMessage(rawWs, { streamId: 's-end', type: 'end' });
      assert.equal(received.length, 2);
      assert.equal(received[0].type, 'data');
      assert.deepEqual(received[0].payload.update.mainTrajectoryUpdate.stepsUpdate.indices, [0, 1]);
      assert.equal(received[1].type, 'end');
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('purges queued unsent frames when type: cancel is sent via ws.send', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];

      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's-cancel');

      env.window.dispatchEvent({ type: 'keydown', key: 'z' });
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-cancel', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'drop' }], totalLength: 1 },
          },
        }),
      );
      assert.equal(received.length, 0);

      ws.send(JSON.stringify({ streamId: 's-cancel', type: 'cancel' }));
      env.flushRaf(16);
      env.advanceTimers(500);
      assert.equal(received.length, 0);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('defers background chat frames to timer and flushes immediately on history.pushState switch', () => {
    const env = createMockEnv('/c/active-chat');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];

      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's-bg');

      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-bg', 'bg-chat', 't-bg', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'bg-0' }], totalLength: 1 },
          },
        }),
      );
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-bg', 'bg-chat', 't-bg', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'bg-1' }], totalLength: 2 },
          },
        }),
      );

      assert.equal(received.length, 0);
      env.flushRaf(16);
      assert.equal(received.length, 0);
      assert.ok(env.pendingTimerCount() > 0);

      env.history.pushState({}, '', '/c/bg-chat');
      assert.equal(env.location.pathname, '/c/bg-chat');
      assert.equal(received.length, 1);
      assert.deepEqual(received[0].payload.update.mainTrajectoryUpdate.stepsUpdate.indices, [0, 1]);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('bypasses deferral when disabled via setEnabled(false) and restores globals on destroy()', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];

      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's-toggle');

      handle.setEnabled(false);
      assert.equal(handle.getStats().enabled, false);

      env.window.dispatchEvent({ type: 'keydown', key: 'k' });
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-toggle', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'sync' }], totalLength: 1 },
          },
        }),
      );

      assert.equal(received.length, 1);
      assert.equal(handle.getStats().wsFramesDeferred, 0);
      assert.equal(handle.getStats().wsFramesBypassed, 1);

      handle.destroy();
      assert.equal(env.window.WebSocket, env.OrigWebSocket);
      assert.equal(env.history.pushState, env.origPushState);
      assert.equal(env.history.replaceState, env.origReplaceState);
      assert.equal(HOST_ACCEL_GLOBAL in env.window, false);
      handle = null;
    } finally {
      handle?.destroy();
      env.restore();
    }
  });
});

describe('WindowFocusHub staggered focus deferral', () => {
  it('defers regular bubble-phase window focus listeners to rAF and removes them cleanly', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const calls = [];
      const onFocus = (ev) => calls.push(ev.type);

      env.window.addEventListener('focus', onFocus);
      env.window.dispatchEvent({ type: 'focus' });
      env.window.dispatchEvent({ type: 'focus' });

      assert.equal(calls.length, 0);
      assert.ok(handle.getStats().focusDeferred >= 1);

      env.flushRaf(16);
      assert.deepEqual(calls, ['focus']);

      env.window.removeEventListener('focus', onFocus);
      env.window.dispatchEvent({ type: 'focus' });
      env.flushRaf(16);
      assert.deepEqual(calls, ['focus']);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('cancels deferred focus callbacks on rapid blur before rAF and increments focusCancelledOnBlur', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      let called = 0;
      const onFocus = () => {
        called += 1;
      };

      env.window.addEventListener('focus', onFocus);
      env.window.dispatchEvent({ type: 'focus' });
      assert.equal(called, 0);

      env.window.dispatchEvent({ type: 'blur' });
      assert.equal(handle.getStats().focusCancelledOnBlur, 1);

      env.flushRaf(16);
      assert.equal(called, 0);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('executes SLATE_FOCUS_EXEMPT, capture-phase, and once focus listeners synchronously', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const order = [];

      const exemptFn = () => order.push('exempt');
      exemptFn[SLATE_FOCUS_EXEMPT] = true;
      const captureFn = () => order.push('capture');
      const onceFn = () => order.push('once');
      const deferredFn = () => order.push('deferred');

      env.window.addEventListener('focus', exemptFn);
      env.window.addEventListener('focus', captureFn, true);
      env.window.addEventListener('focus', onceFn, { once: true });
      env.window.addEventListener('focus', deferredFn);

      env.window.dispatchEvent({ type: 'focus' });
      assert.deepEqual(order, ['exempt', 'capture', 'once']);

      env.flushRaf(16);
      assert.deepEqual(order, ['exempt', 'capture', 'once', 'deferred']);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('restores EventTarget.prototype.addEventListener and removeEventListener on destroy()', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      assert.notEqual(env.OrigEventTarget.prototype.addEventListener, env.origAddEventListener);
      assert.notEqual(env.OrigEventTarget.prototype.removeEventListener, env.origRemoveEventListener);

      handle.destroy();
      assert.equal(env.OrigEventTarget.prototype.addEventListener, env.origAddEventListener);
      assert.equal(env.OrigEventTarget.prototype.removeEventListener, env.origRemoveEventListener);
      handle = null;
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('swaps deferred focus listeners back on destroy() so later removeEventListener works and leaves signal listeners unwrapped', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      let deferredCalls = 0;
      let signalCalls = 0;
      const deferredFn = () => {
        deferredCalls += 1;
      };
      const signalFn = () => {
        signalCalls += 1;
      };
      const ac = new AbortController();

      env.window.addEventListener('focus', deferredFn);
      env.window.addEventListener('focus', signalFn, { signal: ac.signal });
      env.window.dispatchEvent({ type: 'focus' });

      assert.equal(deferredCalls, 0);
      assert.equal(signalCalls, 1);

      ac.abort();
      env.flushRaf(16);
      assert.equal(deferredCalls, 1);
      assert.equal(signalCalls, 1);

      handle.destroy();
      handle = null;

      env.window.dispatchEvent({ type: 'focus' });
      assert.equal(deferredCalls, 2);

      env.window.removeEventListener('focus', deferredFn);
      env.window.dispatchEvent({ type: 'focus' });
      assert.equal(deferredCalls, 2);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('keeps live StreamWS pacing and coalescing across destroy() -> re-installHostAccel() hot-reload', () => {
    const env = createMockEnv('/c/chat-a');
    let handle1;
    let handle2;
    try {
      handle1 = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      assert.ok(Object.getOwnPropertySymbols(ws).includes(Symbol.for('slate.v2.ws')));

      const received = [];
      const onMsg = (ev) => received.push(JSON.parse(ev.data));
      ws.addEventListener('message', onMsg);
      startStream(ws, 's-reload');

      handle1.destroy();
      handle1 = null;

      handle2 = installHostAccel(true);
      env.window.dispatchEvent({ type: 'keydown', key: 'r' });
      env.setNow(env.getNow() + 5);
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-reload', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'r0' }], totalLength: 1 },
          },
        }),
      );
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-reload', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'r1' }], totalLength: 2 },
          },
        }),
      );

      assert.equal(received.length, 0);
      assert.equal(handle2.getStats().wsFramesDeferred, 2);
      assert.equal(handle2.getStats().wsFramesCoalesced, 1);

      env.flushRaf(16);
      assert.equal(received.length, 0);
      drainActive(env, received, 1);
      assert.equal(received.length, 1);
      assert.deepEqual(received[0].payload.update.mainTrajectoryUpdate.stepsUpdate.indices, [0, 1]);

      ws.removeEventListener('message', onMsg);
      handle2.destroy();
      handle2 = null;

      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-reload', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [2], steps: [{ id: 'r2' }], totalLength: 3 },
          },
        }),
      );
      assert.equal(received.length, 1);
    } finally {
      handle2?.destroy();
      handle1?.destroy();
      env.restore();
    }
  });

  it('defers heavy unary RPCs to next rAF in strict FIFO once frameSpent >= 6 and paces chats on Home /', () => {
    const env = createMockEnv('/');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        received.push(msg);
        if (msg.streamId === 'u-slow') env.setNow(env.getNow() + 10);
      };

      // On Home (/), chat streams are background and paced via 180ms timer
      ws.send(JSON.stringify({ streamId: 's-bg', type: 'start', stream: true, procedure: '/rpc/StreamAgentStateUpdates' }));
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-bg', 'chat-z', 't1', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'bg0' }], totalLength: 1 } },
        }),
      );
      assert.equal(received.length, 0);
      assert.equal(env.pendingTimerCount(), 1);

      // Slow unary RPC runs synchronously and charges frameSpent = 10 (>= 6)
      ws.send(JSON.stringify({ streamId: 'u-slow', type: 'start', stream: false, procedure: '/rpc/GetSkills' }));
      ws.send(JSON.stringify({ streamId: 'u-next', type: 'start', stream: false, procedure: '/rpc/GetMeta' }));
      env.emitServerMessage(rawWs, { streamId: 'u-slow', type: 'data', payload: { big: 1 } });
      assert.equal(received.length, 1);

      // Next unary frames in the same frame defer to next rAF in strict FIFO order
      env.emitServerMessage(rawWs, { streamId: 'u-next', type: 'data', payload: { m: 1 } });
      env.emitServerMessage(rawWs, { streamId: 'u-next', type: 'end', statusCode: 0 });
      assert.equal(received.length, 1);
      assert.ok(env.pendingRafCount() >= 1);

      env.flushRaf(16);
      assert.equal(received.length, 3);
      assert.equal(received[1].streamId, 'u-next');
      assert.equal(received[1].type, 'data');
      assert.equal(received[2].streamId, 'u-next');
      assert.equal(received[2].type, 'end');
    } finally {
      handle?.destroy();
      env.restore();
    }
  });
});
