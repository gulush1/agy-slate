import { createPulseCollector } from '../features/pulse/collector';
import type { PulseSnapshot } from '../shared/protocol';
import { getActiveConversationId } from './host-dom';
import type { DomScheduler } from './scheduler';

export interface PulseStore {
  getSnapshot(): PulseSnapshot;
  subscribe(cb: (snap: PulseSnapshot) => void): () => void;
  refresh(force?: boolean): Promise<PulseSnapshot>;
  retain(): () => void;
  destroy(): void;
}

const POLL_INTERVAL_MS = 12000;
const ROUTE_REFRESH_DELAY_MS = 350;
const ROUTE_LISTENER_ID = 'pulse-store:route';
const EMPTY_SNAPSHOT: PulseSnapshot = {
  context: null,
  quotas: [],
  updatedAt: 0,
};

export function createPulseStore(
  scheduler: DomScheduler,
  isWindowActive: () => boolean,
  subscribeWindowActive: (cb: (active: boolean) => void) => () => void,
): PulseStore {
  const collector = createPulseCollector();
  const subscribers = new Set<(snap: PulseSnapshot) => void>();
  let snapshot: PulseSnapshot = EMPTY_SNAPSHOT;
  let refCount = 0;
  let missingRetries = 0;
  let lastCid: string | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubRoute: (() => void) | null = null;
  let seq = 0;
  let destroyed = false;

  const clearTimer = (): void => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  };

  const notify = (): void => {
    for (const cb of Array.from(subscribers)) {
      try {
        cb(snapshot);
      } catch {
        void 0;
      }
    }
  };

  const scheduleNextPoll = (): void => {
    clearTimer();
    if (destroyed || refCount <= 0 || !isWindowActive()) return;
    const fastRetry =
      snapshot.context === null && getActiveConversationId() !== null && missingRetries < 4;
    const delay = fastRetry
      ? missingRetries === 0
        ? 950
        : missingRetries === 1
          ? 1800
          : 3500
      : POLL_INTERVAL_MS;
    pollTimer = setTimeout(() => {
      pollTimer = null;
      if (fastRetry) missingRetries += 1;
      void refresh(false);
    }, delay);
  };

  const refresh = async (force: boolean = false): Promise<PulseSnapshot> => {
    if (destroyed) return snapshot;
    const curCid = getActiveConversationId()?.toLowerCase() ?? null;
    if (curCid !== lastCid) {
      lastCid = curCid;
      missingRetries = 0;
    }
    const mySeq = ++seq;
    try {
      const next = await collector.collect(force);
      if (destroyed || mySeq !== seq) return snapshot;
      snapshot = next;
      if (snapshot.context !== null) {
        missingRetries = 0;
      }
      notify();
    } catch {
      void 0;
    } finally {
      if (!destroyed && mySeq === seq) {
        scheduleNextPoll();
      }
    }
    return snapshot;
  };

  const startActive = (): void => {
    if (destroyed || unsubRoute) return;
    unsubRoute = scheduler.onRouteChange(ROUTE_LISTENER_ID, () => {
      if (destroyed || refCount <= 0) return;
      missingRetries = 0;
      clearTimer();
      if (!isWindowActive()) return;
      pollTimer = setTimeout(() => {
        pollTimer = null;
        void refresh(false);
      }, ROUTE_REFRESH_DELAY_MS);
    });
    if (isWindowActive()) {
      void refresh(false);
    }
  };

  const stopActive = (): void => {
    missingRetries = 0;
    lastCid = null;
    clearTimer();
    if (unsubRoute) {
      unsubRoute();
      unsubRoute = null;
    }
  };

  const unsubActive = subscribeWindowActive((active) => {
    if (destroyed || refCount <= 0) return;
    if (active) {
      void refresh(false);
    } else {
      clearTimer();
    }
  });

  const getSnapshot = (): PulseSnapshot => snapshot;

  const subscribe = (cb: (snap: PulseSnapshot) => void): (() => void) => {
    if (destroyed) return () => void 0;
    subscribers.add(cb);
    return () => {
      subscribers.delete(cb);
    };
  };

  const retain = (): (() => void) => {
    if (destroyed) return () => void 0;
    let released = false;
    refCount += 1;
    if (refCount === 1) {
      startActive();
    }
    return () => {
      if (released || destroyed) return;
      released = true;
      refCount = Math.max(0, refCount - 1);
      if (refCount === 0) {
        stopActive();
      }
    };
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    refCount = 0;
    missingRetries = 0;
    lastCid = null;
    stopActive();
    unsubActive();
    subscribers.clear();
    collector.resetCache();
    snapshot = EMPTY_SNAPSHOT;
  };

  return { getSnapshot, subscribe, refresh, retain, destroy };
}
