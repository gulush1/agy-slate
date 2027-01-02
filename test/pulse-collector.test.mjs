import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadTs } from './_load-ts.mjs';

const { PulseCollector } = await loadTs('src/features/pulse/collector.ts');

const CID_WARM = '11111111-1111-1111-1111-111111111111';
const CID_COLD = '22222222-2222-2222-2222-222222222222';

function createCollectorTestEnv(initialCid, initialStates = {}, initialSummaries = {}, opts = {}) {
  let nowMs = 1_000_000;
  const states = new Map(Object.entries(initialStates));
  const summaries = { ...initialSummaries };
  const gmCalls = [];
  const quotaCalls = [];
  let nextGmResponse = { generatorMetadata: [] };

  const rawLs = {
    async getCascadeTrajectoryGeneratorMetadata(args) {
      gmCalls.push(args);
      return nextGmResponse;
    },
  };

  const quotaSvc = {
    async retrieveUserQuotaSummary(forceRefresh) {
      quotaCalls.push(forceRefresh);
      return {
        groups: [
          {
            displayName: 'Gemini',
            buckets: [
              {
                bucketId: 'gemini-5h',
                window: '5h',
                remainingFraction: 0.75,
                resetTime: new Date(nowMs + 3_600_000).toISOString(),
              },
            ],
          },
        ],
      };
    },
  };

  const store = {
    getState: () => ({
      trajectorySummaries: {
        summaries,
      },
    }),
  };

  const agentManager = {
    peek(id) {
      const state = states.get(id) ?? states.get(id.toLowerCase());
      if (!state) return null;
      return { getState: () => state };
    },
    getAgentStates: () => ({}),
  };

  const storeFiber = {
    memoizedProps: { store },
    memoizedState: null,
    dependencies: null,
    child: null,
    sibling: null,
    return: null,
  };

  const managerFiber = {
    memoizedProps: { value: agentManager },
    memoizedState: null,
    dependencies: null,
    child: null,
    sibling: opts.storeAfterLs ? storeFiber : null,
    return: null,
  };

  const rootFiber = {
    memoizedProps: opts.storeAfterLs ? {} : { store },
    memoizedState: {
      memoizedState: {
        current: {
          services: {
            core: {
              cloudCodeService: quotaSvc,
              authService: { _lsClient: rawLs },
            },
          },
        },
      },
      next: null,
    },
    dependencies: null,
    child: managerFiber,
    sibling: null,
    return: null,
  };
  managerFiber.return = rootFiber;
  storeFiber.return = rootFiber;

  const rootEl = {
    __reactContainer$test: { current: rootFiber },
  };
  const modelEl = { textContent: 'Gemini 4 Carbon' };

  const mockLocation = {
    pathname: `/c/${initialCid}`,
    href: `http://127.0.0.1/c/${initialCid}`,
    protocol: 'http:',
    hostname: '127.0.0.1',
  };

  const mockDoc = {
    body: rootEl,
    documentElement: { getAttribute: () => null },
    getElementById(id) {
      if (id === 'root') return rootEl;
      if (id === 'context-model') return modelEl;
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  class MockElement {}

  const globalKeys = ['document', 'location', 'Element'];
  const savedGlobals = new Map();
  for (const key of globalKeys) {
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  const savedDateNow = Object.getOwnPropertyDescriptor(Date, 'now');

  Object.defineProperty(globalThis, 'document', { value: mockDoc, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'location', { value: mockLocation, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'Element', { value: MockElement, configurable: true, writable: true });
  Object.defineProperty(Date, 'now', { value: () => nowMs, configurable: true, writable: true });

  const restoreGlobals = () => {
    for (const [key, desc] of savedGlobals) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
    if (savedDateNow) Object.defineProperty(Date, 'now', savedDateNow);
  };

  return {
    gmCalls,
    quotaCalls,
    setPeekState(cid, state) {
      if (state === null) states.delete(cid);
      else states.set(cid, state);
    },
    setSummary(cid, summary) {
      summaries[cid] = summary;
    },
    setRoute(cid) {
      mockLocation.pathname = `/c/${cid}`;
      mockLocation.href = `http://127.0.0.1/c/${cid}`;
    },
    setNextGmResponse(res) {
      nextGmResponse = res;
    },
    advanceNow(ms) {
      nowMs += ms;
    },
    restoreGlobals,
  };
}

describe('PulseCollector tail-windowed RPC & cache-skip', () => {
  it('tail-windows generatorMetadata RPC, skips RPC on unchanged forceQuota click, and fetches incrementally on new turn', async () => {
    const env = createCollectorTestEnv(CID_WARM, {
      [CID_WARM]: {
        contextWindowUsage: {
          estimatedTokensUsed: 120_000,
          maxContextTokens: 1_000_000,
          modelUsageProportion: 0.12,
        },
        trajectorySlice: {
          totalGeneratorMetadataLength: 5165,
        },
      },
    });
    const collector = new PulseCollector();
    try {
      env.setNextGmResponse({
        generatorMetadata: [
          {
            chatModel: {
              modelDisplayName: 'Gemini 4 Carbon',
              timeToFirstToken: '1.5s',
              streamingDuration: '2s',
              usage: {
                responseId: 'r-1',
                inputTokens: 200,
                cacheReadTokens: 800,
                responseOutputTokens: 120,
                outputTokens: 150,
                thinkingOutputTokens: 30,
              },
            },
          },
        ],
      });

      const snap1 = await collector.collect(false);
      assert.equal(env.gmCalls.length, 1);
      assert.equal(env.gmCalls[0].cascadeId, CID_WARM);
      assert.equal(env.gmCalls[0].generatorMetadataOffset, 5159);
      assert.notEqual(env.gmCalls[0].generatorMetadataOffset, 0);
      assert.deepEqual(env.quotaCalls, [false]);
      assert.ok(snap1.context);
      assert.equal(snap1.context.source, 'peek');
      assert.equal(snap1.context.usedTokens, 120_000);
      assert.equal(snap1.context.maxTokens, 1_000_000);
      assert.equal(snap1.context.tps, 60);
      assert.equal(snap1.context.ttftSeconds, 1.5);
      assert.equal(snap1.context.cacheHitRate, 0.8);

      env.advanceNow(1_000);
      const snap2 = await collector.collect(true);
      assert.equal(env.gmCalls.length, 1, 'forceQuota click must not re-fetch unchanged generatorMetadata');
      assert.deepEqual(env.quotaCalls, [false, true], 'forceQuota click must still refresh quota summary');
      assert.ok(snap2.context);
      assert.equal(snap2.context.usedTokens, 120_000);
      assert.equal(snap2.context.tps, 60);
      assert.equal(snap2.context.ttftSeconds, 1.5);
      assert.equal(snap2.context.cacheHitRate, 0.8);

      env.setPeekState(CID_WARM, {
        contextWindowUsage: {
          estimatedTokensUsed: 125_000,
          maxContextTokens: 1_000_000,
          modelUsageProportion: 0.125,
        },
        trajectorySlice: {
          totalGeneratorMetadataLength: 5166,
        },
      });
      env.setNextGmResponse({
        generatorMetadata: [
          {
            chatModel: {
              modelDisplayName: 'Gemini 4 Carbon',
              timeToFirstToken: '0.5s',
              streamingDuration: '2s',
              usage: {
                responseId: 'r-2',
                inputTokens: 100,
                cacheReadTokens: 900,
                responseOutputTokens: 200,
                outputTokens: 240,
                thinkingOutputTokens: 40,
              },
            },
          },
        ],
      });
      env.advanceNow(25_000);
      const snap3 = await collector.collect(false);
      assert.equal(env.gmCalls.length, 2, 'new turn must trigger incremental tail RPC');
      assert.equal(env.gmCalls[1].cascadeId, CID_WARM);
      assert.equal(env.gmCalls[1].generatorMetadataOffset, 5160);
      assert.notEqual(env.gmCalls[1].generatorMetadataOffset, 0);
      assert.ok(snap3.context);
      assert.equal(snap3.context.usedTokens, 125_000);
      assert.equal(snap3.context.tps, 100);
      assert.equal(snap3.context.ttftSeconds, 0.5);
      assert.equal(snap3.context.cacheHitRate, 0.9);
    } finally {
      collector.resetCache();
      env.restoreGlobals();
    }
  });

  it('refuses blind offset: 0 RPC on an unhydrated huge chat using trajectorySummaries.stepCount', async () => {
    const env = createCollectorTestEnv(
      CID_WARM,
      {
        [CID_WARM]: {
          contextWindowUsage: {
            estimatedTokensUsed: 80_000,
            maxContextTokens: 1_000_000,
            modelUsageProportion: 0.08,
          },
          trajectorySlice: {
            totalGeneratorMetadataLength: 100,
          },
        },
      },
      {
        [CID_COLD]: { stepCount: 250 },
      },
    );
    const collector = new PulseCollector();
    try {
      env.setNextGmResponse({
        generatorMetadata: [
          {
            chatModel: {
              modelDisplayName: 'Gemini 4 Carbon',
              timeToFirstToken: '1s',
              streamingDuration: '1s',
              usage: {
                responseId: 'r-warm',
                inputTokens: 100,
                cacheReadTokens: 400,
                responseOutputTokens: 50,
              },
            },
          },
        ],
      });
      await collector.collect(false);
      assert.equal(env.gmCalls.length, 1);
      assert.equal(env.gmCalls[0].generatorMetadataOffset, 94);

      env.setRoute(CID_COLD);
      env.setPeekState(CID_COLD, null);
      env.advanceNow(25_000);

      const snapCold = await collector.collect(false);
      assert.equal(env.gmCalls.length, 1, 'must refuse blind offset: 0 RPC on cold 250-step chat');
      assert.equal(snapCold.context, null);
    } finally {
      collector.resetCache();
      env.restoreGlobals();
    }
  });

  it('captures storeRef on cold start directly onto an unhydrated huge chat and uses cwu index when totalGm is 0', async () => {
    const env = createCollectorTestEnv(
      CID_COLD,
      {},
      {
        [CID_COLD]: { stepCount: 250 },
      },
      { storeAfterLs: true },
    );
    const collector = new PulseCollector();
    try {
      const snapCold = await collector.collect(false);
      assert.equal(env.gmCalls.length, 0, 'fresh collector on cold 250-step chat must make 0 blind RPCs');
      assert.equal(snapCold.context, null);

      env.setRoute(CID_WARM);
      env.setPeekState(CID_WARM, {
        contextWindowUsage: {
          estimatedTokensUsed: 50_000,
          maxContextTokens: 1_000_000,
          modelUsageProportion: 0.05,
          generatorMetadataIndex: 5164,
        },
        trajectorySlice: {
          totalGeneratorMetadataLength: 0,
        },
      });
      env.advanceNow(25_000);
      await collector.collect(false);
      assert.equal(env.gmCalls.length, 1);
      assert.equal(env.gmCalls[0].generatorMetadataOffset, 5159, 'cwu.generatorMetadataIndex must override totalGm=0');
    } finally {
      collector.resetCache();
      env.restoreGlobals();
    }
  });
});
