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
      let immediateStopped = false;
      if (typeof event.stopImmediatePropagation === 'function') {
        const prevStop = event.stopImmediatePropagation.bind(event);
        try {
          event.stopImmediatePropagation = () => {
            immediateStopped = true;
            prevStop();
          };
        } catch {
          void 0;
        }
      }
      const raw = list.slice();
      const snapshot =
        event.isTrusted === true
          ? [...raw.filter((entry) => entry.capture), ...raw.filter((entry) => !entry.capture)]
          : raw;
      for (const entry of snapshot) {
        if (immediateStopped || event._immediateStopped) {
          break;
        }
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

  it('defers background chat frames to timer and upgrades to next-frame rAF on history.pushState switch without blocking click', () => {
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

      // Simulate sidebar click (pointerdown -> pushState -> pointerup): must NOT flush synchronously inside pushState
      env.window.dispatchEvent({ type: 'pointerdown' });
      env.history.pushState({}, '', '/c/bg-chat');
      env.window.dispatchEvent({ type: 'pointerup' });
      assert.equal(env.location.pathname, '/c/bg-chat');
      assert.equal(received.length, 0);
      assert.ok(env.pendingRafCount() >= 1);

      // Next single rAF flushes the newly switched chat immediately without waiting for busy() 48ms hold
      env.flushRaf(16);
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

  it('adopts a pre-existing raw WebSocket on first ws.send(), paces/coalesces streams, and restores raw onmessage on destroy()', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      const origProtoSend = env.OrigWebSocket.prototype.send;
      const origProtoOnMsg = Object.getOwnPropertyDescriptor(env.OrigWebSocket.prototype, 'onmessage');

      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      const rawHandler = (ev) => received.push(JSON.parse(ev.data));
      ws.onmessage = rawHandler;

      handle = installHostAccel(true);
      assert.equal(handle.getStats().socketsWrapped, 0);

      startStream(ws, 's-adopted');
      assert.equal(handle.getStats().socketsWrapped, 1);
      assert.equal(ws.onmessage, rawHandler);

      env.window.dispatchEvent({ type: 'keydown', key: 'a' });
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-adopted', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'a0' }], totalLength: 1 },
          },
        }),
      );
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-adopted', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'a1' }], totalLength: 2 },
          },
        }),
      );

      assert.equal(received.length, 0);
      assert.equal(handle.getStats().wsFramesDeferred, 2);
      assert.equal(handle.getStats().wsFramesCoalesced, 1);

      drainActive(env, received, 1);
      assert.equal(received.length, 1);
      assert.deepEqual(received[0].payload.update.mainTrajectoryUpdate.stepsUpdate.indices, [0, 1]);

      handle.destroy();
      handle = null;

      assert.equal(env.OrigWebSocket.prototype.send, origProtoSend);
      assert.deepEqual(Object.getOwnPropertyDescriptor(env.OrigWebSocket.prototype, 'onmessage'), origProtoOnMsg);
      assert.equal(ws.onmessage, rawHandler);

      env.emitServerMessage(rawWs, { streamId: 'u-after', type: 'data', payload: { ok: 1 } });
      assert.equal(received.length, 2);
      assert.deepEqual(received[1], { streamId: 'u-after', type: 'data', payload: { ok: 1 } });
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('auto-learns already-active StreamAgentStateUpdates on an adopted socket without misclassifying unary payloads', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));

      handle = installHostAccel(true);
      ws.send(JSON.stringify({ streamId: 'u-ping', type: 'start', stream: false, procedure: '/rpc/GetUserStatus' }));
      assert.equal(handle.getStats().socketsWrapped, 1);

      env.emitServerMessage(rawWs, { streamId: 'u-ping', type: 'data', payload: { ok: true } });
      assert.equal(received.length, 1);
      assert.equal(handle.getStats().wsFramesBypassed, 1);
      assert.equal(handle.getStats().wsFramesDeferred, 0);

      env.window.dispatchEvent({ type: 'keydown', key: 'm' });
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-inflight', 'chat-a', 't9', {
          executorLoopStatus: 'LOOP_RUNNING',
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'x0' }], totalLength: 1 },
          },
        }),
      );
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-inflight', 'chat-a', 't9', {
          status: 'IDLE',
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'x1' }], totalLength: 2 },
          },
        }),
      );

      assert.equal(received.length, 1);
      assert.equal(handle.getStats().wsFramesDeferred, 2);
      assert.equal(handle.getStats().wsFramesCoalesced, 1);

      drainActive(env, received, 2);
      assert.equal(received.length, 2);
      assert.deepEqual(received[1].payload.update.mainTrajectoryUpdate.stepsUpdate.indices, [0, 1]);
      assert.equal(received[1].payload.update.status, 'IDLE');
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('calls JSON.parse zero times inside host-accel on unary bypass and single-chunk streaming dispatch', () => {
    const env = createMockEnv('/c/chat-a');
    const origParse = JSON.parse;
    let parseCount = 0;
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => {
        received.push(origParse(ev.data));
      };
      startStream(ws, 's-zero-parse');

      const unaryWire = JSON.stringify({
        streamId: 'u-big',
        type: 'data',
        payload: { blob: 'x'.repeat(2048) },
      });
      const streamWire1 = JSON.stringify(
        makeAgentStateChunk('s-zero-parse', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'p0' }], totalLength: 1 },
          },
        }),
      );
      const streamWire2 = JSON.stringify(
        makeAgentStateChunk('s-zero-parse', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'p1' }], totalLength: 2 },
          },
        }),
      );

      JSON.parse = (...args) => {
        parseCount += 1;
        return origParse(...args);
      };

      env.emitServerMessage(rawWs, unaryWire);
      assert.equal(received.length, 1);
      assert.equal(parseCount, 0);

      env.emitServerMessage(rawWs, streamWire1);
      assert.equal(received.length, 2);
      assert.equal(parseCount, 0);

      env.window.dispatchEvent({ type: 'keydown', key: 'q' });
      env.emitServerMessage(rawWs, streamWire2);
      assert.equal(received.length, 2);
      assert.equal(parseCount, 0);

      drainActive(env, received, 3);
      assert.equal(received.length, 3);
      assert.equal(parseCount, 0);
    } finally {
      JSON.parse = origParse;
      handle?.destroy();
      env.restore();
    }
  });

  it('defers unary data and end frames during active keydown (busy) in strict FIFO order', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));

      ws.send(JSON.stringify({ streamId: 'u-busy', type: 'start', stream: false, procedure: '/rpc/ListFiles' }));
      env.window.dispatchEvent({ type: 'keydown', key: 'j' });

      env.emitServerMessage(rawWs, { streamId: 'u-busy', type: 'data', payload: { items: [1, 2, 3] } });
      env.emitServerMessage(rawWs, { streamId: 'u-busy', type: 'end', statusCode: 0 });

      assert.equal(received.length, 0);
      assert.equal(handle.getStats().wsFramesDeferred, 2);
      assert.equal(handle.getStats().wsFramesBypassed, 0);

      drainActive(env, received, 2);
      assert.equal(received.length, 2);
      assert.equal(received[0].streamId, 'u-busy');
      assert.equal(received[0].type, 'data');
      assert.deepEqual(received[0].payload, { items: [1, 2, 3] });
      assert.equal(received[1].streamId, 'u-busy');
      assert.equal(received[1].type, 'end');
    } finally {
      handle?.destroy();
      env.restore();
    }
  });
});

describe('Blur deferral, late-attach flicker gate, and versioned singleton', () => {
  it('defers bubble-phase blur listeners, cancels blur->focus flicker within 24ms, and restores cleanly on destroy()', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const calls = [];
      const onBlur = () => calls.push('blur');
      const exemptBlur = () => calls.push('exempt-blur');
      exemptBlur[SLATE_FOCUS_EXEMPT] = true;

      env.window.addEventListener('blur', onBlur);
      env.window.addEventListener('blur', exemptBlur);

      env.window.dispatchEvent({ type: 'blur' });
      assert.deepEqual(calls, ['exempt-blur']);

      env.advanceTimers(10);
      env.window.dispatchEvent({ type: 'focus' });
      env.advanceTimers(30);
      env.flushRaf(16);
      assert.deepEqual(calls, ['exempt-blur']);

      env.window.dispatchEvent({ type: 'blur' });
      assert.deepEqual(calls, ['exempt-blur', 'exempt-blur']);
      env.advanceTimers(24);
      assert.deepEqual(calls, ['exempt-blur', 'exempt-blur', 'blur']);

      handle.destroy();
      handle = null;

      env.window.dispatchEvent({ type: 'blur' });
      assert.deepEqual(calls, ['exempt-blur', 'exempt-blur', 'blur', 'exempt-blur', 'blur']);

      env.window.removeEventListener('blur', onBlur);
      env.window.removeEventListener('blur', exemptBlur);
      env.window.dispatchEvent({ type: 'blur' });
      assert.equal(calls.length, 5);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('cancels pre-existing blur+focus flicker and defers trusted focus to rAF via late-attach capture gate', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      env.document.readyState = 'complete';
      const calls = [];
      const preBlur = () => calls.push('pre-blur');
      const preFocus = () => calls.push('pre-focus');
      env.window.addEventListener('blur', preBlur);
      env.window.addEventListener('focus', preFocus);

      handle = installHostAccel(true);

      const fireTrusted = (type) => {
        const ev = {
          type,
          isTrusted: true,
          target: env.window,
          _immediateStopped: false,
          stopImmediatePropagation() {
            this._immediateStopped = true;
          },
        };
        env.window.dispatchEvent(ev);
        return ev._immediateStopped;
      };

      env.setHasFocus(false);
      assert.equal(fireTrusted('blur'), true);
      assert.deepEqual(calls, []);

      env.advanceTimers(8);
      env.setHasFocus(true);
      assert.equal(fireTrusted('focus'), true);
      assert.deepEqual(calls, []);

      env.advanceTimers(40);
      env.flushRaf(16);
      assert.deepEqual(calls, []);

      assert.equal(fireTrusted('focus'), true);
      assert.deepEqual(calls, []);
      assert.ok(handle.getStats().focusDeferred >= 1);

      env.flushRaf(16);
      assert.deepEqual(calls, ['pre-focus']);

      env.setHasFocus(false);
      assert.equal(fireTrusted('blur'), true);
      assert.deepEqual(calls, ['pre-focus']);
      env.advanceTimers(24);
      assert.deepEqual(calls, ['pre-focus', 'pre-blur']);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('reuses matching _v singleton handle and upgrades/destroys mismatched _v handle', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      let legacyDestroyed = 0;
      env.window[HOST_ACCEL_GLOBAL] = {
        _v: 1,
        setEnabled() {},
        destroy() {
          legacyDestroyed += 1;
          delete env.window[HOST_ACCEL_GLOBAL];
        },
      };

      handle = installHostAccel(false);
      assert.equal(legacyDestroyed, 1);
      assert.equal(handle._v, 4);
      assert.equal(handle.getStats().enabled, false);

      const reused = installHostAccel(true);
      assert.equal(reused, handle);
      assert.equal(handle.getStats().enabled, true);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });
});

describe('Adversarial review #382 regression suite', () => {
  it('ignores child element capture blur/focus without entering bgMode, resetting ptrDown, or cancelling window focusQ/blurQ', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's-child');

      let winFocusCalls = 0;
      let winBlurCalls = 0;
      const onWinFocus = () => {
        winFocusCalls += 1;
      };
      env.window.addEventListener('focus', onWinFocus);

      // Queue window focusQ and start a pointer drag
      const childDiv = { tagName: 'DIV' };
      env.window.dispatchEvent({ type: 'focus', target: env.window });
      env.window.dispatchEvent({ type: 'pointerdown', target: childDiv });
      assert.equal(winFocusCalls, 0);

      // Child element blur captures through window: must NOT cancel focusQ, reset ptrDown, or flip focused=false
      env.window.dispatchEvent({ type: 'blur', target: childDiv });
      assert.equal(handle.getStats().focusCancelledOnBlur, 0);
      env.flushRaf(16);
      assert.equal(winFocusCalls, 1);
      env.window.removeEventListener('focus', onWinFocus);

      // 200ms into drag (> 48ms keydown window, < 1500ms ptrDown drag window): ptrDown is still active AND not in 180ms bgMode
      env.setNow(env.getNow() + 200);
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-child', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'c0' }], totalLength: 1 },
          },
        }),
      );
      assert.equal(received.length, 0);
      assert.equal(env.pendingTimerCount(), 0);
      assert.equal(env.pendingRafCount(), 1);

      // Release pointer and flush 1 rAF (16ms, NOT 180ms!)
      env.window.dispatchEvent({ type: 'pointerup', target: childDiv });
      env.flushRaf(16);
      assert.equal(received.length, 1);

      // Real window blur queues blurQ (24ms); child element focus must NOT cancel blurQ or restore focused=true
      env.window.addEventListener('blur', () => {
        winBlurCalls += 1;
      });
      env.window.dispatchEvent({ type: 'blur', target: env.window });
      env.advanceTimers(5);
      env.window.dispatchEvent({ type: 'focus', target: { tagName: 'INPUT' } });
      env.advanceTimers(20);
      assert.equal(winBlurCalls, 1);

      // And because focused remained false after window blur (despite child INPUT focus), active chat routes to 180ms bgMode
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-child', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'c1' }], totalLength: 2 },
          },
        }),
      );
      assert.equal(received.length, 1);
      assert.equal(env.pendingRafCount(), 0);
      assert.equal(env.pendingTimerCount(), 1);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('never auto-learns unary RPCs as kind=2 and accurately peeks >1024B frames with nested type:end or nested conversationId', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      const preWs = new env.window.WebSocket('wss://127.0.0.1/pre');
      const preRaw = env.rawSockets[0];
      const preReceived = [];
      preWs.onmessage = (ev) => preReceived.push(JSON.parse(ev.data));

      handle = installHostAccel(true);

      // 1a. Unary RPC on adopted socket returning agent-shaped update for another chat delivers synchronously (0ms, not 180ms)
      preWs.send(JSON.stringify({ streamId: 'u-adopted', type: 'start', stream: false, procedure: '/rpc/GetAgentState' }));
      env.emitServerMessage(preRaw, {
        streamId: 'u-adopted',
        type: 'data',
        payload: {
          update: {
            conversationId: 'other-chat',
            trajectoryId: 't-other',
            mainTrajectoryUpdate: {
              stepsUpdate: { indices: [0], steps: [{ id: 'u0' }], totalLength: 1 },
            },
          },
        },
      });
      env.emitServerMessage(preRaw, { streamId: 'u-adopted', type: 'end', statusCode: 0 });
      assert.equal(preReceived.length, 2);
      assert.equal(env.pendingTimerCount(), 0);

      // 1b. Same unary RPC on StreamWS also delivers synchronously
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[1];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));

      ws.send(JSON.stringify({ streamId: 'u-streamws', type: 'start', stream: false, procedure: '/rpc/GetAgentState' }));
      env.emitServerMessage(rawWs, {
        streamId: 'u-streamws',
        type: 'data',
        payload: {
          update: {
            conversationId: 'other-chat',
            trajectoryId: 't-other',
            mainTrajectoryUpdate: {
              stepsUpdate: { indices: [0], steps: [{ id: 'u1' }], totalLength: 1 },
            },
          },
        },
      });
      env.emitServerMessage(rawWs, { streamId: 'u-streamws', type: 'end', statusCode: 0 });
      assert.equal(received.length, 2);
      assert.equal(handle.getStats().wsFramesDeferred, 0);

      // 2. >1024B frame with "payload" before top-level "type":"data", nested "type":"end", AND nested "conversationId" inside {}
      startStream(ws, 's-tricky');
      env.window.dispatchEvent({ type: 'keydown', key: 'x' });

      const trickyFrame1 =
        '{"streamId":"s-tricky","payload":{"update":{' +
        '"contextWindowUsage":{"conversationId":"wrong-nested-chat","type":"end","tokens":99},' +
        '"conversationId":"chat-a","trajectoryId":"t1",' +
        '"mainTrajectoryUpdate":{"stepsUpdate":{"indices":[0],"steps":[{"type":"end","pad":"' +
        'p'.repeat(1300) +
        '"}],"totalLength":1}}}},"type":"data"}';
      assert.ok(trickyFrame1.length > 1024);

      env.emitServerMessage(rawWs, trickyFrame1);
      // Must be recognized as active chat-a data (rAF, NOT 180ms bg timer) and NOT delete s-tricky from _g
      assert.equal(received.length, 2);
      assert.equal(env.pendingTimerCount(), 0);
      assert.equal(env.pendingRafCount(), 1);

      // Second chunk on s-tricky still coalesces (proving s-tricky was not killed by nested "type":"end")
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-tricky', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 's1' }], totalLength: 2 },
          },
        }),
      );
      assert.equal(handle.getStats().wsFramesCoalesced, 1);
      drainActive(env, received, 3);
      assert.equal(received.length, 3);
      assert.deepEqual(received[2].payload.update.mainTrajectoryUpdate.stepsUpdate.indices, [0, 1]);

      // 3. >1300B background frame where >1100B precedes update.conversationId still extracts exact cid via AST fallback
      const largeBgFrame =
        '{"streamId":"s-tricky","type":"data","payload":{"update":{' +
        `"activeHook":"${'h'.repeat(1150)}",` +
        '"conversationId":"bg-far-chat","trajectoryId":"t-bg",' +
        `"mainTrajectoryUpdate":{"metadata":{"pad":"${'m'.repeat(320)}"}}}}}`;
      env.emitServerMessage(rawWs, largeBgFrame);
      assert.equal(received.length, 3);
      assert.equal(env.pendingTimerCount(), 1);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('fires lateAttach post-install focus on the same rAF without double-deferral and delivers window->iframe blur after 24ms', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      env.document.readyState = 'complete';
      const calls = [];
      env.window.addEventListener('focus', () => calls.push('pre-focus'));
      env.window.addEventListener('blur', () => calls.push('pre-blur'));

      handle = installHostAccel(true);

      env.window.addEventListener('focus', () => calls.push('post-focus'));
      env.window.addEventListener('blur', () => calls.push('post-blur'));

      const fireTrusted = (type) => {
        const ev = {
          type,
          isTrusted: true,
          target: env.window,
          _immediateStopped: false,
          stopImmediatePropagation() {
            this._immediateStopped = true;
          },
        };
        env.window.dispatchEvent(ev);
        return ev._immediateStopped;
      };

      // Trusted focus defers once and fires BOTH pre-focus and post-focus on the SAME first rAF
      env.setHasFocus(true);
      assert.equal(fireTrusted('focus'), true);
      assert.deepEqual(calls, []);
      assert.equal(handle.getStats().focusDeferred, 1);

      env.flushRaf(16);
      assert.deepEqual(calls, ['pre-focus', 'post-focus']);
      assert.equal(handle.getStats().focusDeferred, 1);

      // <24ms OS flicker immediately after does not fire blur or lose the already-delivered post-focus
      assert.equal(fireTrusted('blur'), true);
      env.advanceTimers(6);
      assert.equal(fireTrusted('focus'), true);
      env.advanceTimers(30);
      env.flushRaf(16);
      assert.deepEqual(calls, ['pre-focus', 'post-focus']);

      // Clicking a child <iframe> fires trusted window blur while top document.hasFocus() remains true
      env.setHasFocus(true);
      assert.equal(fireTrusted('blur'), true);
      assert.deepEqual(calls, ['pre-focus', 'post-focus']);

      // After a single 24ms window (not 48ms), BOTH pre-blur and post-blur fire
      env.advanceTimers(24);
      assert.deepEqual(calls, ['pre-focus', 'post-focus', 'pre-blur', 'post-blur']);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('removes pre-adoption message listeners after adoption and preserves StreamWS.onmessage after destroy() without double-firing', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      // Part A: pre-adoption addEventListener('message') removed after adoption
      const preWs = new env.window.WebSocket('wss://127.0.0.1/pre');
      const preRaw = env.rawSockets[0];
      let removedCalls = 0;
      let keptCalls = 0;
      const removedFn = () => {
        removedCalls += 1;
      };
      const keptFn = () => {
        keptCalls += 1;
      };
      preWs.addEventListener('message', removedFn);
      preWs.addEventListener('message', keptFn);

      handle = installHostAccel(true);
      preWs.send(JSON.stringify({ streamId: 'u1', type: 'start', stream: false, procedure: '/rpc/Ping' }));
      assert.equal(handle.getStats().socketsWrapped, 1);

      preWs.removeEventListener('message', removedFn);
      env.emitServerMessage(preRaw, { streamId: 'u1', type: 'data', payload: { pong: 1 } });
      assert.equal(removedCalls, 0);
      assert.equal(keptCalls, 1);

      // Part B: open StreamWS keeps working onmessage getter/setter after destroy() without double-firing
      const streamWs = new env.window.WebSocket('wss://127.0.0.1/live');
      const streamRaw = env.rawSockets[1];
      let fn1Calls = 0;
      let fn2Calls = 0;
      const fn1 = () => {
        fn1Calls += 1;
      };
      const fn2 = () => {
        fn2Calls += 1;
      };
      streamWs.onmessage = fn1;
      assert.equal(streamWs.onmessage, fn1);

      handle.destroy();
      handle = null;

      assert.equal(streamWs.onmessage, fn1);
      streamWs.onmessage = fn2;
      assert.equal(streamWs.onmessage, fn2);

      env.emitServerMessage(streamRaw, { streamId: 'u2', type: 'data', payload: { afterDestroy: true } });
      assert.equal(fn1Calls, 0);
      assert.equal(fn2Calls, 1);

      streamWs.onmessage = null;
      assert.equal(streamWs.onmessage, null);
      env.emitServerMessage(streamRaw, { streamId: 'u3', type: 'data', payload: { afterNull: true } });
      assert.equal(fn1Calls, 0);
      assert.equal(fn2Calls, 1);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });
});

describe('Host-accel v3 frame-yield, size-cap, and bg-busy guards', () => {
  it('yields same-frame rAF (<3ms after slow onmessage >= 6ms) so browser paints before draining', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        received.push(msg.streamId);
        if (msg.streamId === 's-heavy' && received.length === 1) env.setNow(env.getNow() + 25);
      };

      startStream(ws, 's-heavy');
      // Chunk 1 passes synchronously and burns 25ms (>= 6ms -> sets yieldRaf & lastOver)
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-heavy', 'chat-a', 't1', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'a0' }], totalLength: 1 } },
        }),
      );
      // Chunk 2 arrives immediately in same frame (frameSpent >= 6) -> deferred to sRaf
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-heavy', 'chat-a', 't1', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [1], steps: [{ id: 'a1' }], totalLength: 2 } },
        }),
      );
      assert.equal(received.length, 1);

      // Same-frame rAF fires 1ms later (<3ms): bRaf clears frameSpent, sRaf yields to let paint happen
      env.flushRaf(1);
      assert.equal(received.length, 1);
      assert.ok(env.pendingRafCount() >= 1);

      // Next vsync drains cleanly after paint
      env.flushRaf(4);
      assert.equal(received.length, 2);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('skips JSON.parse/stringify coalescing on >64KB frames and caps merged payload at 128KB in strict FIFO', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    const origParse = JSON.parse;
    const origStringify = JSON.stringify;
    let parseCount = 0;
    let stringifyCount = 0;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const rawReceived = [];
      ws.onmessage = (ev) => rawReceived.push(ev.data);
      startStream(ws, 's-big');

      // Pause active dispatch with keydown so frames queue
      env.window.dispatchEvent({ type: 'keydown', key: 'a' });

      const big1 = origStringify(
        makeAgentStateChunk('s-big', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [0], steps: [{ id: 'b0', blob: 'x'.repeat(70000) }], totalLength: 1 },
          },
        }),
      );
      const big2 = origStringify(
        makeAgentStateChunk('s-big', 'chat-a', 't1', {
          mainTrajectoryUpdate: {
            stepsUpdate: { indices: [1], steps: [{ id: 'b1', blob: 'y'.repeat(1000) }], totalLength: 2 },
          },
        }),
      );

      JSON.parse = (...args) => {
        parseCount += 1;
        return origParse(...args);
      };
      JSON.stringify = (...args) => {
        stringifyCount += 1;
        return origStringify(...args);
      };

      env.emitServerMessage(rawWs, big1);
      env.emitServerMessage(rawWs, big2);
      assert.equal(handle.getStats().wsFramesCoalesced, 0);
      assert.equal(parseCount, 0);

      // Flush both frames cleanly in strict FIFO with zero JSON.stringify
      env.flushRaf(60);
      if (rawReceived.length < 2) env.flushRaf(16);
      assert.equal(rawReceived.length, 2);
      assert.equal(rawReceived[0], big1);
      assert.equal(rawReceived[1], big2);
      assert.equal(stringifyCount, 0);

      // Also verify 128KB accumulated coalesce cap (3 x 50KB chunks -> first 2 merge to ~100KB, 3rd queues separately)
      env.window.dispatchEvent({ type: 'keydown', key: 'b' });
      const med = (idx) =>
        origStringify(
          makeAgentStateChunk('s-big', 'chat-a', 't1', {
            mainTrajectoryUpdate: {
              stepsUpdate: { indices: [idx], steps: [{ id: `m${idx}`, blob: 'z'.repeat(50000) }], totalLength: idx + 1 },
            },
          }),
        );
      const m0 = med(10);
      const m1 = med(11);
      const m2 = med(12);
      env.emitServerMessage(rawWs, m0);
      env.emitServerMessage(rawWs, m1);
      env.emitServerMessage(rawWs, m2);
      assert.equal(handle.getStats().wsFramesCoalesced, 1);
    } finally {
      JSON.parse = origParse;
      JSON.stringify = origStringify;
      handle?.destroy();
      env.restore();
    }
  });

  it('defers background timer drain during active user input when focused and flushes once quiet', () => {
    const env = createMockEnv('/c/active-chat');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's-bg-busy');

      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-bg-busy', 'other-chat', 't-bg', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'bg0' }], totalLength: 1 } },
        }),
      );
      assert.equal(received.length, 0);

      // Right before the 180ms bg timer fires, user types (busy = true)
      env.advanceTimers(170);
      env.window.dispatchEvent({ type: 'keydown', key: 'k' });
      env.advanceTimers(20);
      assert.equal(received.length, 0);
      assert.ok(env.pendingTimerCount() >= 1);

      // Once user stops typing (>48ms quiet) and next timer fires, bg frame drains cleanly
      env.advanceTimers(200);
      assert.equal(received.length, 1);
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('preserves strict per-stream FIFO on >64KB frames with payload-first / error-end / nested-before-cid', () => {
    const env = createMockEnv('/c/active-chat');
    let handle;
    const origParse = JSON.parse;
    let parseCount = 0;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(origParse(ev.data));
      startStream(ws, 's-bg');

      // Bug 1A + 2A: Queue <64KB Frame 1 on bg-chat, then >64KB Frame 2 with payload-first AND nested { before cid
      const f1 = JSON.stringify(
        makeAgentStateChunk('s-bg', 'bg-chat', 't-bg', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'bg0' }], totalLength: 1 } },
        }),
      );
      const f2 =
        '{"streamId":"s-bg","payload":{"update":{' +
        '"contextWindowUsage":{"conversationId":"wrong","tokens":1},' +
        '"conversationId":"bg-chat","trajectoryId":"t-bg",' +
        `"mainTrajectoryUpdate":{"stepsUpdate":{"indices":[1],"steps":[{"id":"bg1","blob":"${'x'.repeat(70000)}"}],"totalLength":2}}}},"type":"data"}`;
      const fEnd = `{"streamId":"s-bg","type":"end","error":"${'e'.repeat(70000)}"}`;

      JSON.parse = (...args) => {
        parseCount += 1;
        return origParse(...args);
      };

      env.emitServerMessage(rawWs, f1);
      env.emitServerMessage(rawWs, f2);
      assert.equal(parseCount, 0);
      assert.equal(received.length, 0);

      // sRaf must NOT overtake bgTm and deliver f2 ahead of f1
      env.flushRaf(16);
      assert.equal(received.length, 0);

      // Bug 1B: >64KB non-payload end frame flushes f1 -> f2 BEFORE end, with 0 JSON.parse
      env.emitServerMessage(rawWs, fEnd);
      assert.equal(parseCount, 0);
      assert.equal(received.length, 3);
      assert.equal(received[0].payload.update.mainTrajectoryUpdate.stepsUpdate.totalLength, 1);
      assert.equal(received[1].payload.update.mainTrajectoryUpdate.stepsUpdate.totalLength, 2);
      assert.equal(received[2].type, 'end');
    } finally {
      JSON.parse = origParse;
      handle?.destroy();
      env.restore();
    }
  });

  it('prevents stale sRaf closure and sticky routeCid across rapid pushState switches', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's1');

      // Bug 3A: bg chat-b queues first, then pointerdown + active chat-a arms sRaf, then pushState to chat-b
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s1', 'chat-b', 'tb', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'b0' }], totalLength: 1 } },
        }),
      );
      env.window.dispatchEvent({ type: 'pointerdown' });
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s1', 'chat-a', 'ta', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'a0' }], totalLength: 1 } },
        }),
      );
      env.history.pushState({}, '', '/c/chat-b');
      env.window.dispatchEvent({ type: 'pointerup' });

      // Single rAF flushes chat-b immediately despite recent pointerdown
      env.flushRaf(16);
      assert.equal(received.length, 1);
      assert.equal(received[0].payload.update.conversationId, 'chat-b');

      // Bug 3B: Switch to chat-c with NO queued frames; later typing in chat-c MUST still respect busy() hold
      env.history.pushState({}, '', '/c/chat-c');
      env.window.dispatchEvent({ type: 'keydown', key: 'x' });
      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s1', 'chat-c', 'tc', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'c0' }], totalLength: 1 } },
        }),
      );
      env.flushRaf(16);
      assert.equal(received.length, 1); // still held during 48ms typing window!
      env.flushRaf(40);
      assert.equal(received.length, 2);
      assert.equal(received[1].payload.update.conversationId, 'chat-c');
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('keeps unary data -> end in strict FIFO even if window blurs before end arrives', () => {
    const env = createMockEnv('/c/chat-a');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));

      ws.send(JSON.stringify({ streamId: 'u1', type: 'start', stream: false, procedure: '/rpc/GetState' }));
      env.window.dispatchEvent({ type: 'keydown', key: 'k' });
      env.emitServerMessage(rawWs, { streamId: 'u1', type: 'data', payload: { ok: 1 } });
      assert.equal(received.length, 0);

      // Window blurs (bgMode = true) before unary end arrives
      env.setHasFocus(false);
      env.window.dispatchEvent({ type: 'blur' });
      env.emitServerMessage(rawWs, { streamId: 'u1', type: 'end', statusCode: 0 });
      assert.equal(received.length, 0); // end MUST NOT overtake queued data!

      env.advanceTimers(200);
      assert.equal(received.length, 2);
      assert.equal(received[0].type, 'data');
      assert.equal(received[1].type, 'end');
    } finally {
      handle?.destroy();
      env.restore();
    }
  });

  it('defers background bgTm drain across pointerup click window (160ms) and continuous input beyond 600ms', () => {
    const env = createMockEnv('/c/active-chat');
    let handle;
    try {
      handle = installHostAccel(true);
      const ws = new env.window.WebSocket('wss://127.0.0.1/rpc');
      const rawWs = env.rawSockets[0];
      const received = [];
      ws.onmessage = (ev) => received.push(JSON.parse(ev.data));
      startStream(ws, 's-bg-click');

      env.emitServerMessage(
        rawWs,
        makeAgentStateChunk('s-bg-click', 'other-chat', 't-bg', {
          mainTrajectoryUpdate: { stepsUpdate: { indices: [0], steps: [{ id: 'bg0' }], totalLength: 1 } },
        }),
      );
      assert.equal(received.length, 0);

      // Simulate a normal 80ms mouse click (pointerdown -> 80ms -> pointerup) right before 180ms bgTm fires
      env.advanceTimers(90);
      env.window.dispatchEvent({ type: 'pointerdown' });
      env.advanceTimers(80);
      env.window.dispatchEvent({ type: 'pointerup' });
      // 10ms later bgTm fires at t=180 inside the post-pointerup click paint window: MUST defer -> next at t=360
      env.advanceTimers(10);
      assert.equal(received.length, 0);

      // Keep scrolling past the old 600ms threshold (360, 540, 720, 900ms): bgTm MUST still defer during active scroll
      for (let i = 0; i < 4; i++) {
        env.advanceTimers(165);
        env.window.dispatchEvent({ type: 'wheel' });
        env.advanceTimers(15);
        assert.equal(received.length, 0);
      }

      // Once user stops interacting (>160ms quiet), next bgTm drains cleanly
      env.advanceTimers(200);
      assert.equal(received.length, 1);
      assert.equal(received[0].payload.update.conversationId, 'other-chat');
    } finally {
      handle?.destroy();
      env.restore();
    }
  });
});
