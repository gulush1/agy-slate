import { HOST_SEL } from './host-dom';

export interface ScheduledJob<T = unknown> {
  id: string;
  read?(): T;
  write(measured: T): void;
}

export interface SchedulerTaskSample {
  readonly id: string;
  readonly startMs: number;
  readonly ms: number;
}

export interface DomScheduler {
  start(): void;
  stop(): void;
  schedule<T = unknown>(job: ScheduledJob<T>): void;
  cancel(id: string): void;
  onMutation(id: string, cb: (records: MutationRecord[]) => void): () => void;
  onRouteChange(id: string, cb: (pathname: string) => void): () => void;
  getRecentTasks(sincePerfMs: number): SchedulerTaskSample[];
}

const TASK_RING_CAPACITY = 64;
const SLOW_TASK_THRESHOLD_MS = 1.5;

function readPerfNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

const OBSERVED_ATTRS = [
  'class',
  'style',
  'data-agy-theme',
  'data-popup-open',
  'aria-expanded',
  'data-selected',
  'data-cascade-id',
  'data-model-label',
];

const ROOT_OBSERVED_ATTRS = ['class', 'style', 'data-agy-theme', 'data-theme'];

const IGNORED_ROOT_SEL = '#slate-v2-portal, .sv2-mascot-stage';
const IGNORED_EDITOR_SEL = `${HOST_SEL.lexicalEditor}, .monaco-editor, [data-testid="side-question-panel"], [data-side-panel-focus-scope="true"], .code-line, [data-diff-type]`;
const PULSE_ANCHOR_SEL = `${HOST_SEL.pulseChip}, ${HOST_SEL.composerFooter}, ${HOST_SEL.inputBottomToolbar}, ${HOST_SEL.modelSelectorTrigger}, [data-testid="interaction-takeover-card"]`;
const PORTAL_HOST_SEL = `${HOST_SEL.baseUiPortal}, body > [role="presentation"]`;
const INTERACTIVE_PORTAL_SEL = `[role="menu"], [role="dialog"], [role="listbox"], ${HOST_SEL.modelSelectorPanel}, ${HOST_SEL.popupOpen}`;

function hasInteractiveContent(node: Element): boolean {
  return node.matches(INTERACTIVE_PORTAL_SEL) || node.querySelector(INTERACTIVE_PORTAL_SEL) !== null;
}

function isTooltipOnlyElement(el: Element): boolean {
  if (hasInteractiveContent(el)) return false;
  return (
    el.matches(HOST_SEL.tooltipOrHover) ||
    el.closest(HOST_SEL.tooltipOrHover) !== null ||
    el.querySelector(HOST_SEL.tooltipOrHover) !== null
  );
}

function nodeTouchesSelector(node: Node, selector: string): boolean {
  return node instanceof Element && (node.matches(selector) || node.querySelector(selector) !== null);
}

function touchesPulseAnchor(record: MutationRecord): boolean {
  if (record.type !== 'childList') return false;
  for (let p = 0; p < 2; p += 1) {
    const list = p === 0 ? record.addedNodes : record.removedNodes;
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i];
      if (node && nodeTouchesSelector(node, PULSE_ANCHOR_SEL)) return true;
    }
  }
  return false;
}

function isPureTooltipChildList(record: MutationRecord): boolean {
  if (record.type !== 'childList') return false;
  let sawElement = false;
  for (let p = 0; p < 2; p += 1) {
    const list = p === 0 ? record.addedNodes : record.removedNodes;
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i];
      if (!(node instanceof Element)) continue;
      sawElement = true;
      if (!isTooltipOnlyElement(node)) return false;
    }
  }
  return sawElement;
}

function classifyMutationTarget(target: Element): number {
  if (target.closest(IGNORED_ROOT_SEL)) return 1;
  if (target.closest(IGNORED_EDITOR_SEL)) return 2;
  if (target.closest(HOST_SEL.modelSelectorTrigger)) return 3;
  if (target.closest(HOST_SEL.agentInputBox)) return 4;
  const portalHost = target.closest(PORTAL_HOST_SEL);
  if (portalHost && !hasInteractiveContent(portalHost)) {
    return target.closest(HOST_SEL.tooltipOrHover) ? 5 : 6;
  }
  return target.closest(HOST_SEL.autoscrollViewport) ? 7 : 0;
}

function shouldIgnoreForTarget(record: MutationRecord, target: Element, kind: number): boolean {
  if (kind === 1) return true;
  const type = record.type;
  if (type === 'characterData') return true;
  const attr = type === 'attributes' ? record.attributeName : null;
  if (type === 'attributes') {
    if (attr?.startsWith('data-slate-v2')) return true;
    if ((attr === 'style' || attr === 'class') && target.classList?.contains('sv2-icon')) {
      return true;
    }
    if (attr === 'data-popup-open') return false;
  }
  if (kind === 2) return true;
  if (kind === 3) return false;
  if (kind === 4) return !touchesPulseAnchor(record);
  if (kind === 5) return true;
  if (kind === 6) {
    if (type === 'attributes') {
      return (
        (attr === 'style' && target.closest(HOST_SEL.autoscrollViewport) !== null) ||
        isTooltipOnlyElement(target)
      );
    }
    return isPureTooltipChildList(record);
  }
  if (kind === 7) return type === 'attributes' && attr === 'style';
  return false;
}

export function createDomScheduler(): DomScheduler {
  const queue = new Map<string, ScheduledJob<unknown>>();
  const mutationListeners = new Map<string, (records: MutationRecord[]) => void>();
  const routeListeners = new Map<string, (pathname: string) => void>();
  const taskRing: Array<SchedulerTaskSample | undefined> = new Array(TASK_RING_CAPACITY);

  let taskRingWrite = 0;
  let taskRingCount = 0;
  let observer: MutationObserver | null = null;
  let rootObserver: MutationObserver | null = null;
  let rafId = 0;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let started = false;
  let lastPathname = '';
  let origPushState: History['pushState'] | null = null;
  let origReplaceState: History['replaceState'] | null = null;
  let patchedPushState: History['pushState'] | null = null;
  let patchedReplaceState: History['replaceState'] | null = null;

  const notifyRouteChange = (): void => {
    const next = location.pathname;
    if (next === lastPathname) return;
    lastPathname = next;
    for (const cb of Array.from(routeListeners.values())) {
      try {
        cb(next);
      } catch {
        void 0;
      }
    }
  };

  const recordTask = (id: string, startMs: number, ms: number): void => {
    if (ms < SLOW_TASK_THRESHOLD_MS) return;
    taskRing[taskRingWrite] = { id, startMs, ms };
    taskRingWrite = (taskRingWrite + 1) % TASK_RING_CAPACITY;
    if (taskRingCount < TASK_RING_CAPACITY) {
      taskRingCount += 1;
    }
  };

  const clearTaskRing = (): void => {
    taskRing.fill(undefined);
    taskRingWrite = 0;
    taskRingCount = 0;
  };

  const getRecentTasks = (sincePerfMs: number): SchedulerTaskSample[] => {
    if (taskRingCount === 0) return [];
    const minStart = Number.isFinite(sincePerfMs) ? sincePerfMs : Number.NEGATIVE_INFINITY;
    const out: SchedulerTaskSample[] = [];
    const startIdx = (taskRingWrite - taskRingCount + TASK_RING_CAPACITY) % TASK_RING_CAPACITY;
    for (let i = 0; i < taskRingCount; i += 1) {
      const sample = taskRing[(startIdx + i) % TASK_RING_CAPACITY];
      if (sample && sample.startMs >= minStart) {
        out.push(sample);
      }
    }
    return out;
  };

  const onMutations = (records: MutationRecord[]): void => {
    const len = records.length;
    if (len === 0) return;
    const t0 = readPerfNow();
    const filtered: MutationRecord[] = [];
    const targetCache = len > 8 ? new Map<Element, number>() : null;
    let lastTarget: Element | null = null;
    let lastTargetKind = 0;
    let lastTargetType = '';
    let lastAttrName: string | null = null;
    let lastIgnored = false;

    for (let i = 0; i < len; i += 1) {
      const record = records[i];
      if (!record) continue;
      const rawTarget = record.target;
      const target = rawTarget instanceof Element ? rawTarget : rawTarget.parentElement;
      if (!target) continue;
      const type = record.type;
      const attr = type === 'attributes' ? record.attributeName : null;
      if (target === lastTarget) {
        if (lastTargetKind === 1 || (lastTargetKind === 2 && attr !== 'data-popup-open')) {
          continue;
        }
        if (type === 'attributes' && lastTargetType === 'attributes' && attr === lastAttrName) {
          if (!lastIgnored) {
            filtered.push(record);
          }
          continue;
        }
      } else {
        let kind = targetCache?.get(target);
        if (kind === undefined) {
          kind = classifyMutationTarget(target);
          targetCache?.set(target, kind);
        }
        lastTarget = target;
        lastTargetKind = kind;
      }
      const ignored = shouldIgnoreForTarget(record, target, lastTargetKind);
      lastTargetType = type;
      lastAttrName = attr;
      lastIgnored = ignored;
      if (!ignored) {
        filtered.push(record);
      }
    }
    if (filtered.length > 0) {
      for (const cb of Array.from(mutationListeners.values())) {
        try {
          cb(filtered);
        } catch {
          void 0;
        }
      }
    }
    recordTask('scheduler:mutations', t0, readPerfNow() - t0);
  };

  const flush = (): void => {
    rafId = 0;
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (queue.size === 0) return;
    const f0 = readPerfNow();
    const jobs = Array.from(queue.values());
    queue.clear();
    const measured: unknown[] = new Array(jobs.length);
    const startTimes: number[] = new Array(jobs.length);
    const readDurs: number[] = new Array(jobs.length);
    for (let i = 0; i < jobs.length; i += 1) {
      const job = jobs[i];
      if (!job?.read) {
        startTimes[i] = -1;
        readDurs[i] = 0;
        continue;
      }
      const t0 = readPerfNow();
      startTimes[i] = t0;
      try {
        measured[i] = job.read();
      } catch {
        measured[i] = undefined;
      }
      readDurs[i] = readPerfNow() - t0;
    }
    let maxJobMs = 0;
    for (let i = 0; i < jobs.length; i += 1) {
      const job = jobs[i];
      if (!job) continue;
      const w0 = readPerfNow();
      const st = startTimes[i] ?? -1;
      const startMs = st >= 0 ? st : w0;
      try {
        job.write(measured[i]);
      } catch {
        void 0;
      }
      const totalMs = (readDurs[i] ?? 0) + (readPerfNow() - w0);
      if (totalMs > maxJobMs) maxJobMs = totalMs;
      recordTask(job.id, startMs, totalMs);
    }
    const flushMs = readPerfNow() - f0;
    if (flushMs >= 3 && flushMs - maxJobMs >= 2) {
      recordTask('scheduler:flush', f0, flushMs);
    }
  };

  const ensureFrame = (): void => {
    if (!started || queue.size === 0) return;
    if (rafId !== 0 || fallbackTimer !== null) return;
    if (typeof document !== 'undefined' && document.hidden) {
      fallbackTimer = setTimeout(flush, 16);
    } else {
      rafId = requestAnimationFrame(flush);
    }
  };

  const start = (): void => {
    if (started) return;
    started = true;
    lastPathname = location.pathname;

    if (document.body) {
      observer = new MutationObserver(onMutations);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: OBSERVED_ATTRS,
      });
    }

    if (document.documentElement) {
      rootObserver = new MutationObserver(onMutations);
      rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ROOT_OBSERVED_ATTRS,
      });
    }

    const wrapHistory = (base: History['pushState']): History['pushState'] =>
      function (this: History, data: unknown, unused: string, url?: string | URL | null): void {
        base.call(this, data, unused, url);
        notifyRouteChange();
      };

    origPushState = history.pushState;
    origReplaceState = history.replaceState;
    patchedPushState = wrapHistory(origPushState);
    patchedReplaceState = wrapHistory(origReplaceState);

    history.pushState = patchedPushState;
    history.replaceState = patchedReplaceState;

    window.addEventListener('popstate', notifyRouteChange);
    ensureFrame();
  };

  const stop = (): void => {
    clearTaskRing();
    if (!started) return;
    started = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (rootObserver) {
      rootObserver.disconnect();
      rootObserver = null;
    }
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (origPushState && history.pushState === patchedPushState) {
      history.pushState = origPushState;
    }
    origPushState = null;
    patchedPushState = null;
    if (origReplaceState && history.replaceState === patchedReplaceState) {
      history.replaceState = origReplaceState;
    }
    origReplaceState = null;
    patchedReplaceState = null;
    window.removeEventListener('popstate', notifyRouteChange);
    queue.clear();
    mutationListeners.clear();
    routeListeners.clear();
  };

  const schedule = <T = unknown>(job: ScheduledJob<T>): void => {
    queue.set(job.id, job as ScheduledJob<unknown>);
    ensureFrame();
  };

  const cancel = (id: string): void => {
    queue.delete(id);
  };

  const onMutation = (id: string, cb: (records: MutationRecord[]) => void): (() => void) => {
    mutationListeners.set(id, cb);
    return () => {
      if (mutationListeners.get(id) === cb) {
        mutationListeners.delete(id);
      }
    };
  };

  const onRouteChange = (id: string, cb: (pathname: string) => void): (() => void) => {
    routeListeners.set(id, cb);
    return () => {
      if (routeListeners.get(id) === cb) {
        routeListeners.delete(id);
      }
    };
  };

  return { start, stop, schedule, cancel, onMutation, onRouteChange, getRecentTasks };
}
