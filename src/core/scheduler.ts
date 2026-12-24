import { HOST_SEL } from './host-dom';

export interface ScheduledJob<T = unknown> {
  id: string;
  read?(): T;
  write(measured: T): void;
}

export interface DomScheduler {
  start(): void;
  stop(): void;
  schedule<T = unknown>(job: ScheduledJob<T>): void;
  cancel(id: string): void;
  onMutation(id: string, cb: (records: MutationRecord[]) => void): () => void;
  onRouteChange(id: string, cb: (pathname: string) => void): () => void;
}

const OBSERVED_ATTRS = [
  'class',
  'style',
  'data-agy-theme',
  'data-popup-open',
  'aria-expanded',
  'data-selected',
  'data-cascade-id',
];

const ROOT_OBSERVED_ATTRS = ['class', 'style', 'data-agy-theme', 'data-theme'];

const IGNORED_ROOT_SEL = '#slate-v2-portal, .sv2-mascot-stage';
const IGNORED_EDITOR_SEL = `${HOST_SEL.lexicalEditor}, .monaco-editor, [data-testid="side-question-panel"], [data-side-panel-focus-scope="true"]`;
const PULSE_ANCHOR_SEL = `${HOST_SEL.pulseChip}, ${HOST_SEL.composerFooter}, ${HOST_SEL.inputBottomToolbar}, ${HOST_SEL.modelSelectorTrigger}`;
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
  for (let i = 0; i < record.addedNodes.length; i += 1) {
    const node = record.addedNodes[i];
    if (node && nodeTouchesSelector(node, PULSE_ANCHOR_SEL)) return true;
  }
  for (let i = 0; i < record.removedNodes.length; i += 1) {
    const node = record.removedNodes[i];
    if (node && nodeTouchesSelector(node, PULSE_ANCHOR_SEL)) return true;
  }
  return false;
}

function isPureTooltipMutation(record: MutationRecord, target: Element): boolean {
  const portalHost = target.closest(PORTAL_HOST_SEL);
  if (!portalHost || hasInteractiveContent(portalHost)) return false;
  if (target.closest(HOST_SEL.tooltipOrHover)) return true;
  if (record.type === 'attributes') return isTooltipOnlyElement(target);
  if (record.type !== 'childList') return false;
  let sawElement = false;
  for (let i = 0; i < record.addedNodes.length; i += 1) {
    const node = record.addedNodes[i];
    if (!(node instanceof Element)) continue;
    sawElement = true;
    if (!isTooltipOnlyElement(node)) return false;
  }
  for (let i = 0; i < record.removedNodes.length; i += 1) {
    const node = record.removedNodes[i];
    if (!(node instanceof Element)) continue;
    sawElement = true;
    if (!isTooltipOnlyElement(node)) return false;
  }
  return sawElement;
}

function shouldIgnoreMutation(record: MutationRecord): boolean {
  const target = record.target instanceof Element ? record.target : record.target.parentElement;
  if (!target) return true;
  if (target.closest(IGNORED_ROOT_SEL)) return true;
  if (record.type === 'attributes' && record.attributeName?.startsWith('data-slate-v2')) return true;
  if (record.type === 'attributes' && record.attributeName === 'data-popup-open') return false;
  if (target.closest(IGNORED_EDITOR_SEL)) return true;
  if (target.closest(HOST_SEL.modelSelectorTrigger)) return false;
  if (record.type === 'characterData') return true;
  if (target.closest(HOST_SEL.agentInputBox)) return !touchesPulseAnchor(record);
  return isPureTooltipMutation(record, target);
}

export function createDomScheduler(): DomScheduler {
  const queue = new Map<string, ScheduledJob<unknown>>();
  const mutationListeners = new Map<string, (records: MutationRecord[]) => void>();
  const routeListeners = new Map<string, (pathname: string) => void>();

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

  const onPopState = (): void => {
    notifyRouteChange();
  };

  const onMutations = (records: MutationRecord[]): void => {
    const filtered: MutationRecord[] = [];
    for (let i = 0; i < records.length; i += 1) {
      const record = records[i];
      if (record && !shouldIgnoreMutation(record)) {
        filtered.push(record);
      }
    }
    if (filtered.length === 0) return;
    for (const cb of Array.from(mutationListeners.values())) {
      try {
        cb(filtered);
      } catch {
        void 0;
      }
    }
  };

  const flush = (): void => {
    rafId = 0;
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (queue.size === 0) return;
    const jobs = Array.from(queue.values());
    queue.clear();
    const measured: unknown[] = new Array(jobs.length);
    for (let i = 0; i < jobs.length; i += 1) {
      const job = jobs[i];
      if (!job?.read) continue;
      try {
        measured[i] = job.read();
      } catch {
        measured[i] = undefined;
      }
    }
    for (let i = 0; i < jobs.length; i += 1) {
      const job = jobs[i];
      if (!job) continue;
      try {
        job.write(measured[i]);
      } catch {
        void 0;
      }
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
        characterData: true,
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

    origPushState = history.pushState;
    origReplaceState = history.replaceState;
    const pushBase = origPushState;
    const replaceBase = origReplaceState;

    patchedPushState = function pushState(
      this: History,
      data: unknown,
      unused: string,
      url?: string | URL | null,
    ): void {
      pushBase.call(this, data, unused, url);
      notifyRouteChange();
    };

    patchedReplaceState = function replaceState(
      this: History,
      data: unknown,
      unused: string,
      url?: string | URL | null,
    ): void {
      replaceBase.call(this, data, unused, url);
      notifyRouteChange();
    };

    history.pushState = patchedPushState;
    history.replaceState = patchedReplaceState;

    window.addEventListener('popstate', onPopState);
    ensureFrame();
  };

  const stop = (): void => {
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
    window.removeEventListener('popstate', onPopState);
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

  return { start, stop, schedule, cancel, onMutation, onRouteChange };
}
