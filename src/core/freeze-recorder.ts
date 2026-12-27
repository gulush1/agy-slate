import { clamp } from '../shared/math';
import type { FreezeEvent, FreezeReportPayload, FreezeScriptFrame, FreezeViewKind } from '../shared/protocol';
import type { BridgeClient } from './bridge-client';
import { isHostStreaming } from './host-dom';
import type { DomScheduler } from './scheduler';

export interface FreezeRecorderDeps {
  scheduler: DomScheduler;
  bridge: BridgeClient;
  isWindowActive: () => boolean;
  subscribeWindowActive: (cb: (active: boolean) => void) => () => void;
}

export interface FreezeRecorderStats {
  recorded: number;
  sent: number;
  dropped: number;
  queued: number;
  minFrameDt: number;
  hzEst: number;
  paused: boolean;
}

export interface FreezeDebugGlobal {
  getRecent(): FreezeEvent[];
  clear(): void;
  flush(): void;
  stats(): FreezeRecorderStats;
}

export interface FreezeRecorder {
  start(): void;
  destroy(): void;
  flush(): void;
  getRecent(): FreezeEvent[];
}

interface LoafScriptTiming {
  duration?: number;
  forcedStyleAndLayoutDuration?: number;
  invoker?: string;
  invokerType?: string;
  sourceURL?: string;
  sourceFunctionName?: string;
  sourceCharPosition?: number;
}

interface LoafEntry extends PerformanceEntry {
  blockingDuration?: number;
  styleAndLayoutStart?: number;
  firstUIEventTimestamp?: number;
  scripts?: readonly LoafScriptTiming[];
}

interface EventTimingEntry extends PerformanceEntry {
  processingStart?: number;
  processingEnd?: number;
  target?: unknown;
}

interface LayoutShiftSource {
  node?: unknown;
}

interface LayoutShiftEntry extends PerformanceEntry {
  value?: number;
  hadRecentInput?: boolean;
  sources?: readonly LayoutShiftSource[];
}

interface ExtendedObserverInit extends PerformanceObserverInit {
  durationThreshold?: number;
}

interface ElementLike {
  tagName?: unknown;
  id?: unknown;
  parentElement?: ElementLike | null;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => ElementLike | null;
}

const FREEZES_GLOBAL_KEY = '__slateV2Freezes';
const RING_CAPACITY = 160;
const MAX_OUTBOUND_QUEUE = 128;
const FLUSH_BATCH_SIZE = 32;
const IDLE_FLUSH_TIMEOUT_MS = 2500;
const TIMER_FLUSH_DELAY_MS = 1500;
const PROBE_BURST_MS = 1800;
const MAX_BURST_DROPS = 32;
const ARM_THROTTLE_MS = 200;
const MIN_DT_FLOOR = 2.2;
const MIN_DT_CEIL = 16.7;
const LOAF_MIN_MS = 50;
const CLS_MIN_SCORE = 0.015;
const RECENT_ACT_WINDOW_MS = 2000;
const CAPTURE_PASSIVE: AddEventListenerOptions = { capture: true, passive: true };
const HOST_VER_RE = /(?:^|\/)main\.js\?v=([A-Za-z0-9][A-Za-z0-9._-]{0,23})(?:[&#]|$)/i;

const TRACKED_INPUT_EVENTS = new Set([
  'keydown',
  'keyup',
  'pointerdown',
  'pointerup',
  'pointercancel',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'contextmenu',
  'wheel',
  'input',
  'paste',
]);

function readPerfNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function asElementLike(raw: unknown): ElementLike | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as ElementLike;
  if (typeof candidate.tagName === 'string') return candidate;
  if (candidate.parentElement && typeof candidate.parentElement.tagName === 'string') {
    return candidate.parentElement;
  }
  return null;
}

function readTestId(el: ElementLike | null | undefined): string {
  if (!el || typeof el.getAttribute !== 'function') return '';
  return (el.getAttribute('data-testid') ?? '').trim().slice(0, 36);
}

function describeTarget(raw: unknown): string {
  const el = asElementLike(raw);
  if (!el || typeof el.tagName !== 'string') return '';
  const tag = el.tagName.toLowerCase().slice(0, 20);
  const rawId = typeof el.id === 'string' ? el.id.trim().replace(/\s+/g, '') : '';
  const idPart = rawId ? `#${rawId.slice(0, 28)}` : '';
  const tid = readTestId(el) || readTestId(el.parentElement);
  if (!idPart && !tid) {
    const clsAttr = typeof el.getAttribute === 'function' ? (el.getAttribute('class') ?? '') : '';
    const firstClass = clsAttr.trim().split(/\s+/)[0] ?? '';
    const ancTid = typeof el.closest === 'function' ? readTestId(el.closest('[data-testid]')) : '';
    return `${tag}${firstClass ? `.${firstClass.slice(0, 24)}` : ''}${ancTid ? `[@${ancTid}]` : ''}`.slice(0, 64);
  }
  return `${tag}${idPart}${tid ? `[${tid}]` : ''}`.slice(0, 64);
}

function extractSourceBasename(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl) return '';
  const clean = rawUrl.split(/[?#]/)[0] ?? '';
  const base = clean.split(/[\\/]/).pop() ?? '';
  return base.slice(0, 48);
}

function sanitizeInvoker(rawInv: unknown): string {
  if (typeof rawInv !== 'string' || !rawInv) return '';
  return rawInv.replace(/[?#][^\s]*/g, '').slice(0, 56);
}

function extractTopScripts(rawScripts: readonly LoafScriptTiming[] | undefined): FreezeScriptFrame[] {
  if (!Array.isArray(rawScripts) || rawScripts.length === 0) return [];
  const copy = rawScripts.slice();
  copy.sort((a, b) => (Number(b?.duration) || 0) - (Number(a?.duration) || 0));
  const out: FreezeScriptFrame[] = [];
  const limit = Math.min(3, copy.length);
  for (let i = 0; i < limit; i += 1) {
    const s = copy[i];
    if (!s) continue;
    const rawPos = s.sourceCharPosition;
    const pos = typeof rawPos === 'number' && Number.isFinite(rawPos) && rawPos >= 0 ? Math.round(rawPos) : -1;
    out.push({
      fn: String(s.sourceFunctionName ?? '').slice(0, 48),
      inv: sanitizeInvoker(s.invoker),
      invType: String(s.invokerType ?? '').slice(0, 24),
      src: extractSourceBasename(s.sourceURL),
      pos,
      ms: Math.max(0, Math.round(Number(s.duration) || 0)),
      fsl: Math.max(0, Math.round(Number(s.forcedStyleAndLayoutDuration) || 0)),
    });
  }
  return out;
}

function safeStreamingFlag(): boolean {
  try {
    return isHostStreaming();
  } catch {
    return false;
  }
}

function currentUrlPath(): string {
  if (typeof location === 'undefined') return '';
  return String(location.pathname ?? '').slice(0, 120);
}

function currentViewKind(): FreezeViewKind {
  if (typeof location === 'undefined') return 'other';
  const p = String(location.pathname ?? '');
  return /^\/c\//.test(p) ? 'chat' : p === '/' ? 'home' : 'other';
}

function detectHostVersion(): string {
  if (typeof document === 'undefined' || !document.scripts) return '';
  const scripts = document.scripts;
  for (let i = 0; i < scripts.length; i += 1) {
    const src = scripts[i]?.src;
    if (!src) continue;
    const m = HOST_VER_RE.exec(src);
    const v = m?.[1];
    if (v && !v.includes('..')) return v;
  }
  return '';
}

export function createFreezeRecorder(deps: FreezeRecorderDeps): FreezeRecorder {
  const ring: Array<FreezeEvent | undefined> = new Array(RING_CAPACITY);
  const queue: FreezeEvent[] = [];
  const observers: PerformanceObserver[] = [];

  let ringWrite = 0;
  let ringCount = 0;
  let recordedCount = 0;
  let sentCount = 0;
  let droppedCount = 0;
  let started = false;
  let destroyed = false;

  let idleHandle: number | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubActive: (() => void) | null = null;

  let probeRaf = 0;
  let probePrev = 0;
  let probeUntil = 0;
  let minFrameDt = MIN_DT_CEIL;
  let burstDrops = 0;
  let lastAct = '';
  let lastTgt = '';
  let lastActTs = 0;
  let lastDragArmTs = -ARM_THROTTLE_MS;
  let lastScrollArmTs = -ARM_THROTTLE_MS;
  let slowFrames = 0;
  let hostVer = '';

  const isPaused = (): boolean => {
    if (destroyed) return true;
    if (typeof document !== 'undefined' && Boolean(document.hidden)) return true;
    return !deps.isWindowActive();
  };

  const buildSlateAttribution = (winStartMs: number, winEndMs: number): string | undefined => {
    const tasks = deps.scheduler.getRecentTasks(winStartMs);
    if (tasks.length === 0) return undefined;
    const sums = new Map<string, number>();
    for (let i = 0; i < tasks.length; i += 1) {
      const t = tasks[i];
      if (!t) continue;
      if (t.startMs >= winStartMs && t.startMs <= winEndMs) {
        sums.set(t.id, (sums.get(t.id) ?? 0) + t.ms);
      }
    }
    if (sums.size === 0) return undefined;
    const top = Array.from(sums.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    return top
      .map(([id, ms]) => `${id}:${Math.round(ms)}ms`)
      .join(',')
      .slice(0, 160);
  };

  const cancelScheduledFlush = (): void => {
    if (idleHandle !== null) {
      const w = window as unknown as { cancelIdleCallback?: (id: number) => void };
      try {
        w.cancelIdleCallback?.(idleHandle);
      } catch {
        void 0;
      }
      idleHandle = null;
    }
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const sendBatch = (url: string, batch: FreezeEvent[]): void => {
    sentCount += batch.length;
    const payload: FreezeReportPayload = { v: 2, url, events: batch };
    if (hostVer) payload.hostVer = hostVer;
    deps.bridge.reportFreeze(payload);
  };

  const attachRecentAct = (ev: FreezeEvent, startTime: number, duration: number): void => {
    if (
      lastAct &&
      lastActTs > 0 &&
      lastActTs <= startTime + Math.max(0, duration) + 16 &&
      startTime - lastActTs <= RECENT_ACT_WINDOW_MS
    ) {
      ev.act = lastAct;
      if (lastTgt) ev.tgt = lastTgt;
    }
  };

  const flushNextBatch = (): void => {
    cancelScheduledFlush();
    if (destroyed || queue.length === 0) return;
    sendBatch(currentUrlPath(), queue.splice(0, FLUSH_BATCH_SIZE));
    if (queue.length > 0) {
      scheduleFlush();
    }
  };

  const flush = (): void => {
    cancelScheduledFlush();
    if (destroyed || queue.length === 0) return;
    const url = currentUrlPath();
    while (queue.length > 0) {
      sendBatch(url, queue.splice(0, FLUSH_BATCH_SIZE));
    }
  };

  const scheduleFlush = (): void => {
    if (destroyed || idleHandle !== null || flushTimer !== null || queue.length === 0) return;
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof w.requestIdleCallback === 'function') {
      idleHandle = w.requestIdleCallback(
        () => {
          idleHandle = null;
          flushNextBatch();
        },
        { timeout: IDLE_FLUSH_TIMEOUT_MS },
      );
    } else {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        flushNextBatch();
      }, TIMER_FLUSH_DELAY_MS);
    }
  };

  const pushEvent = (ev: FreezeEvent): void => {
    if (destroyed) return;
    recordedCount += 1;
    ring[ringWrite] = ev;
    ringWrite = (ringWrite + 1) % RING_CAPACITY;
    if (ringCount < RING_CAPACITY) {
      ringCount += 1;
    }
    if (queue.length >= MAX_OUTBOUND_QUEUE) {
      queue.shift();
      droppedCount += 1;
    }
    queue.push(ev);
    scheduleFlush();
  };

  const getRecent = (): FreezeEvent[] => {
    if (ringCount === 0) return [];
    const out: FreezeEvent[] = [];
    const startIdx = (ringWrite - ringCount + RING_CAPACITY) % RING_CAPACITY;
    for (let i = 0; i < ringCount; i += 1) {
      const item = ring[(startIdx + i) % RING_CAPACITY];
      if (item) out.push(item);
    }
    return out;
  };

  const clear = (): void => {
    ring.fill(undefined);
    ringWrite = 0;
    ringCount = 0;
    queue.length = 0;
    cancelScheduledFlush();
  };

  const cancelProbe = (): void => {
    if (probeRaf !== 0) {
      try {
        cancelAnimationFrame(probeRaf);
      } catch {
        void 0;
      }
      probeRaf = 0;
    }
    probePrev = 0;
    probeUntil = 0;
    slowFrames = 0;
  };

  const stepProbe = (ts: number): void => {
    probeRaf = 0;
    if (isPaused()) {
      probePrev = 0;
      probeUntil = 0;
      slowFrames = 0;
      return;
    }
    const t = typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? ts : readPerfNow();
    if (probePrev > 0) {
      const dt = t - probePrev;
      if (dt >= MIN_DT_FLOOR && dt < minFrameDt) {
        minFrameDt = clamp(dt, MIN_DT_FLOOR, MIN_DT_CEIL);
        slowFrames = 0;
      } else if (dt > minFrameDt * 1.4 && dt <= 22) {
        slowFrames += 1;
        if (slowFrames >= 8) {
          minFrameDt = clamp(dt, MIN_DT_FLOOR, MIN_DT_CEIL);
          slowFrames = 0;
        }
      } else {
        slowFrames = 0;
      }
      const threshold = Math.max(12, minFrameDt * 2.5);
      if (dt >= threshold && dt <= 5000 && burstDrops < MAX_BURST_DROPS) {
        burstDrops += 1;
        const base = clamp(minFrameDt, MIN_DT_FLOOR, MIN_DT_CEIL);
        const slate = buildSlateAttribution(probePrev - 4, t + 16);
        const ev: FreezeEvent = {
          k: 'frame-drop',
          ts: Date.now(),
          dur: Math.round(dt * 10) / 10,
          dropped: Math.max(1, Math.round(dt / base) - 1),
          hzEst: Math.round(1000 / base),
          act: lastAct,
          streaming: safeStreamingFlag(),
        };
        if (lastTgt) ev.tgt = lastTgt;
        if (slate) ev.slate = slate;
        pushEvent(ev);
      }
    }
    probePrev = t;
    if (t < probeUntil && typeof requestAnimationFrame === 'function') {
      probeRaf = requestAnimationFrame(stepProbe);
    } else {
      probePrev = 0;
    }
  };

  const armProbe = (act: string, ev: Event, now = readPerfNow()): boolean => {
    if (ev.isTrusted === false || isPaused() || typeof requestAnimationFrame !== 'function') return false;
    probeUntil = now + PROBE_BURST_MS;
    lastAct = act;
    lastActTs = now;
    lastTgt = describeTarget(ev.target);
    burstDrops = 0;
    if (probeRaf === 0) {
      probePrev = 0;
      probeRaf = requestAnimationFrame(stepProbe);
    }
    return true;
  };

  const onScroll = (ev: Event): void => {
    const now = readPerfNow();
    if (now - lastScrollArmTs >= ARM_THROTTLE_MS && armProbe('scroll', ev, now)) {
      lastScrollArmTs = now;
    }
  };

  const onPointerMove = (ev: Event): void => {
    if (!(ev as PointerEvent).buttons) return;
    const now = readPerfNow();
    if (now - lastDragArmTs >= ARM_THROTTLE_MS && armProbe('pointermove', ev, now)) {
      lastDragArmTs = now;
    }
  };

  const probeListeners: ReadonlyArray<readonly [string, EventListener]> = [
    ['wheel', (ev) => { armProbe('wheel', ev); }],
    ['pointerdown', (ev) => { armProbe('pointerdown', ev); }],
    ['pointerup', (ev) => { armProbe('pointerup', ev); }],
    ['click', (ev) => { armProbe('click', ev); }],
    ['keydown', (ev) => { armProbe('keydown', ev); }],
    ['scroll', onScroll],
    ['pointermove', onPointerMove],
  ];

  const onWindowBlur = (): void => {
    cancelProbe();
  };

  const onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      cancelProbe();
    }
  };

  const onPageHide = (): void => {
    cancelProbe();
    flush();
  };

  const tryObserve = (init: ExtendedObserverInit, handler: (entries: PerformanceEntryList) => void): boolean => {
    if (typeof PerformanceObserver !== 'function') return false;
    try {
      const po = new PerformanceObserver((list) => {
        if (isPaused()) return;
        try {
          handler(list.getEntries());
        } catch {
          void 0;
        }
      });
      po.observe(init as PerformanceObserverInit);
      observers.push(po);
      return true;
    } catch {
      return false;
    }
  };

  const debugApi: FreezeDebugGlobal = {
    getRecent,
    clear,
    flush,
    stats: () => ({
      recorded: recordedCount,
      sent: sentCount,
      dropped: droppedCount,
      queued: queue.length,
      minFrameDt: Math.round(minFrameDt * 100) / 100,
      hzEst: Math.round(1000 / clamp(minFrameDt, MIN_DT_FLOOR, MIN_DT_CEIL)),
      paused: isPaused(),
    }),
  };

  const start = (): void => {
    if (started || destroyed) return;
    started = true;
    hostVer = detectHostVersion();

    const win = window as unknown as Record<string, unknown>;
    win[FREEZES_GLOBAL_KEY] = debugApi;

    unsubActive = deps.subscribeWindowActive((active) => {
      if (!active || isPaused()) {
        cancelProbe();
      }
    });

    for (const [type, fn] of probeListeners) {
      window.addEventListener(type, fn, CAPTURE_PASSIVE);
    }
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('pagehide', onPageHide);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    if (typeof PerformanceObserver !== 'function') return;
    const supported = Array.isArray(PerformanceObserver.supportedEntryTypes)
      ? PerformanceObserver.supportedEntryTypes
      : null;

    let loafObserved = false;
    if (!supported || supported.includes('long-animation-frame')) {
      loafObserved = tryObserve({ type: 'long-animation-frame', buffered: false }, (entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const e = entries[i] as LoafEntry | undefined;
          if (!e || !(e.duration >= LOAF_MIN_MS)) continue;
          const scripts = extractTopScripts(e.scripts);
          const styleStart = typeof e.styleAndLayoutStart === 'number' ? e.styleAndLayoutStart : 0;
          const uiTs = typeof e.firstUIEventTimestamp === 'number' ? e.firstUIEventTimestamp : 0;
          const slate = buildSlateAttribution(e.startTime - 4, e.startTime + e.duration + 16);
          const ev: FreezeEvent = {
            k: 'loaf',
            ts: Date.now(),
            dur: Math.round(e.duration),
            block: Math.max(0, Math.round(Number(e.blockingDuration) || 0)),
            styleMs: styleStart > 0 ? Math.max(0, Math.round(e.startTime + e.duration - styleStart)) : 0,
            uiWaitMs: uiTs > 0 ? Math.max(0, Math.round(e.startTime - uiTs)) : 0,
            view: currentViewKind(),
            streaming: safeStreamingFlag(),
            scripts,
          };
          if (slate) ev.slate = slate;
          attachRecentAct(ev, e.startTime, e.duration);
          pushEvent(ev);
        }
      });
    }

    if (!loafObserved && (!supported || supported.includes('longtask'))) {
      tryObserve({ type: 'longtask', buffered: false }, (entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const e = entries[i];
          if (!e || !(e.duration >= LOAF_MIN_MS)) continue;
          const slate = buildSlateAttribution(e.startTime - 4, e.startTime + e.duration + 16);
          const ev: FreezeEvent = {
            k: 'longtask',
            ts: Date.now(),
            dur: Math.round(e.duration),
            block: Math.max(0, Math.round(e.duration - LOAF_MIN_MS)),
            view: currentViewKind(),
            streaming: safeStreamingFlag(),
          };
          if (slate) ev.slate = slate;
          attachRecentAct(ev, e.startTime, e.duration);
          pushEvent(ev);
        }
      });
    }

    if (!supported || supported.includes('event')) {
      tryObserve({ type: 'event', durationThreshold: 16, buffered: false }, (entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const e = entries[i] as EventTimingEntry | undefined;
          if (!e || !TRACKED_INPUT_EVENTS.has(e.name)) continue;
          const startTime = e.startTime;
          const procStart =
            typeof e.processingStart === 'number' && e.processingStart > startTime
              ? e.processingStart
              : startTime;
          const procEnd =
            typeof e.processingEnd === 'number' && e.processingEnd > procStart
              ? e.processingEnd
              : procStart;
          const delayMs = Math.max(0, Math.round(procStart - startTime));
          const procMs = Math.max(0, Math.round(procEnd - procStart));
          const dur = Math.max(0, Math.round(e.duration || 0));
          if (dur < (minFrameDt < 10 ? 24 : 34) && delayMs < 8 && procMs < 8) continue;
          const paintMs = Math.max(0, dur - delayMs - procMs);
          if (paintMs > 10_000) continue;
          const tgt = describeTarget(e.target);
          const slate = buildSlateAttribution(startTime - 4, startTime + (e.duration || 0) + 16);
          const ev: FreezeEvent = {
            k: 'input',
            ts: Date.now(),
            dur,
            delayMs,
            procMs,
            paintMs,
            ev: e.name,
            view: currentViewKind(),
            streaming: safeStreamingFlag(),
          };
          if (tgt) ev.tgt = tgt;
          if (slate) ev.slate = slate;
          pushEvent(ev);
        }
      });
    }

    if (!supported || supported.includes('layout-shift')) {
      tryObserve({ type: 'layout-shift', buffered: false }, (entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const e = entries[i] as LayoutShiftEntry | undefined;
          const val = typeof e?.value === 'number' ? e.value : 0;
          if (!e || e.hadRecentInput || !(val >= CLS_MIN_SCORE)) continue;
          const tgt = describeTarget(e.sources?.[0]?.node);
          const ev: FreezeEvent = {
            k: 'cls',
            ts: Date.now(),
            dur: 0,
            score: Math.round(val * 10000) / 10000,
          };
          if (tgt) ev.tgt = tgt;
          pushEvent(ev);
        }
      });
    }
  };

  const destroy = (): void => {
    if (destroyed) return;
    flush();
    destroyed = true;
    started = false;
    cancelProbe();
    cancelScheduledFlush();
    while (observers.length > 0) {
      try {
        observers.pop()?.disconnect();
      } catch {
        void 0;
      }
    }
    if (unsubActive) {
      unsubActive();
      unsubActive = null;
    }
    if (typeof window !== 'undefined') {
      for (const [type, fn] of probeListeners) {
        window.removeEventListener(type, fn, true);
      }
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('pagehide', onPageHide);
      const win = window as unknown as Record<string, unknown>;
      if (win[FREEZES_GLOBAL_KEY] === debugApi) {
        delete win[FREEZES_GLOBAL_KEY];
      }
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    ring.fill(undefined);
    ringWrite = 0;
    ringCount = 0;
    queue.length = 0;
    lastAct = '';
    lastTgt = '';
    lastActTs = 0;
    lastDragArmTs = -ARM_THROTTLE_MS;
    lastScrollArmTs = -ARM_THROTTLE_MS;
    hostVer = '';
  };

  return { start, destroy, flush, getRecent };
}
