import { getActiveConversationId, HOST_SEL, isHostStreaming } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';

const SLATE_STYLE_PREFIX = 'slate-v2-';
const sv2 = (s: string): string => 'data-' + SLATE_STYLE_PREFIX + s;
const pgId = (s: string): string => 'perf-guard:' + s;
const HAS_TOKEN = ':has(';
const REL_DIV_SEL = 'div.relative';
const PO_ATTR = sv2('po');
const PO_CLASS_MARKER = 'has-data-[popup-open]';
const PO_EXTRA_HOST_SEL = `${HOST_SEL.sidebarRow}, [data-testid="project-header-container"]`;
const NATIVE_SCROLLBAR_ATTR = 'data-native-scrollbar';
const OV_HOST_ATTR = 'data-autoscroll-overlay-host';
const TID_ATTR = 'data-testid';
const ARIA_EXP = 'aria-expanded';
const SB_PTR_EVENTS = ['pointerenter', 'pointerleave', 'pointerover'] as const;
const PREARM_EVENTS = ['pointerdown', 'click'] as const;
const OVERLAY_SCROLLBAR_SEL = '[data-testid="overlay-scrollbar"], [data-overlay-scrollbar-track]';
const STEP_PLAN_CHIP_SEL = '[data-testid="step-plan-chip"]';
const UNFOLD_TRIGGER_SEL = `${HOST_SEL.workedFor}, ${STEP_PLAN_CHIP_SEL}`;
const WF_SEL = `${HOST_SEL.workedFor}:not(.hidden), ${STEP_PLAN_CHIP_SEL}:not(.hidden)`;
const WF_DONE_ATTR = sv2('wf-done');
const WF_BODY_ATTR = sv2('wf-body');
const WF_WRAP_ATTR = sv2('wf-wrap');
const PLAN_CHIP_WRAP_ATTR = sv2('plan-chip-wrap');
const VEIL_ATTR = sv2('chat-veil');
const FIND_ATTR = sv2('find');
const FIND_BAR_SEL = '[data-testid="find-bar-match-count"]';
const CHAT_STEP_SEL = `[data-testid="user-input-step"], ${HOST_SEL.agentResponse}, ${HOST_SEL.plannerResponse}, ${HOST_SEL.workedFor}, ${STEP_PLAN_CHIP_SEL}`;
const STREAM_PROSE_SEL = HOST_SEL.plannerResponse;
const SIDEBAR_PREARM_EXCLUDE_SEL =
  '[data-testid="conversation-kebab"], .agy-row-actions, input, textarea, [contenteditable="true"]';

const WF_PRIORITY_TAIL = 4;
const WF_BATCH_LIMIT_VEIL = 2;
const WF_BATCH_LIMIT_LIVE = 1;
const WF_SLICE_BUDGET_MS = 5;
const WF_BATCH_COOLDOWN_MS = 40;
const WF_CLICK_COOLDOWN_MS = 250;
const WF_MAX_CLICKS = 8;
const VEIL_SETTLE_MS = 16;
const VEIL_POLL_MS = 16;
const VEIL_MAX_MS = 380;
const WHEEL_GUARD_MS = 135;
const WHEEL_GUARD_MOVE_PX = 2;
const SIDEBAR_OVERSCAN_FULL_MAX = 160;
const SIDEBAR_OVERSCAN_LARGE = 45;
const SIDEBAR_FIBER_MAX_DEPTH = 18;
const SIDEBAR_HYDRATE_DELAY_MS = 120;
const PASSIVE_OPT: AddEventListenerOptions = { passive: true };
const CAP_PASSIVE = { capture: true, passive: true } as const;

const JOB_CSS = pgId('css');
const JOB_PO = pgId('po');
const JOB_UNFOLD = pgId('unfold');
const JOB_NATIVE_SB = pgId('native-sb');

const ALERT_CSS_MARKER = 'remark-github-blockquote-alert';
const ALERT_FALLBACK_RE = /\[data-markdown-root\][^{]*:has\([^{]*\{[^}]*\}/g;
const CHAT_ROUTE_RE = /(?:^|\/)c\/[^/]+/;

interface CssRuleContainer {
  readonly cssRules: CSSRuleList;
  deleteRule(index: number): void;
  insertRule(rule: string, index?: number): number;
}

interface RulePatch {
  parent: CssRuleContainer;
  index: number;
  origCss: string;
  replaced: boolean;
}

interface UnfoldMeasure {
  candidates: HTMLElement[];
  toStamp: HTMLElement[];
  toObserve: Array<[Element, HTMLElement]>;
  nextRetryMs: number;
}

interface SidebarVirtualizerOptions extends Record<string, unknown> {
  count?: unknown;
  overscan?: unknown;
  onChange?: (instance: SidebarVirtualizer, sync: boolean) => void;
}

interface SidebarVirtualizer {
  options: SidebarVirtualizerOptions;
  getVirtualItems: (...args: unknown[]) => unknown;
  setOptions: (opts: Record<string, unknown>) => unknown;
}

interface PatchedSidebar {
  el: Element;
  inst: SidebarVirtualizer;
  origSetOptions: (opts: Record<string, unknown>) => unknown;
  lastRawOverscan: number;
}

interface SidebarFiberNode {
  return?: SidebarFiberNode | null;
  memoizedState?: unknown;
}

function isSidebarVirtualizer(v: unknown): v is SidebarVirtualizer {
  if (typeof v !== 'object' || v === null) return false;
  const cand = v as Record<string, unknown>;
  return (
    typeof cand.getVirtualItems === 'function' &&
    typeof cand.setOptions === 'function' &&
    Boolean(cand.options) &&
    typeof cand.options === 'object'
  );
}

function findSidebarVirtualizer(sb: Element): SidebarVirtualizer | null {
  const rec = sb as unknown as Record<string, unknown>;
  let fiber: SidebarFiberNode | null = null;
  for (const key of Object.keys(rec)) {
    if (key.startsWith('__reactFiber$')) {
      const val = rec[key];
      if (typeof val === 'object' && val !== null) {
        fiber = val as SidebarFiberNode;
      }
      break;
    }
  }
  for (let depth = 0; fiber && depth <= SIDEBAR_FIBER_MAX_DEPTH; depth += 1) {
    let hook = fiber.memoizedState;
    for (let step = 0; step < 64 && typeof hook === 'object' && hook !== null; step += 1) {
      const hookRec = hook as Record<string, unknown>;
      const state = hookRec.memoizedState;
      if (isSidebarVirtualizer(state)) return state;
      if (typeof state === 'object' && state !== null) {
        const inner = Array.isArray(state)
          ? state[0]
          : (state as Record<string, unknown>).current;
        if (isSidebarVirtualizer(inner)) return inner;
      }
      hook = hookRec.next;
    }
    fiber = fiber.return ?? null;
  }
  return null;
}

const docEl = (): HTMLElement => document.documentElement;
const isEl = (v: unknown): v is Element => v instanceof Element;
const hasIo = (): boolean => typeof IntersectionObserver !== 'undefined';
const stopTimer = (id: number): number => {
  if (id !== 0) window.clearTimeout(id);
  return 0;
};

function attr(el: Element, name: string): string | null {
  return el.getAttribute(name);
}

function hasFlag(el: Element | null | undefined, name: string): boolean {
  return Boolean(el && attr(el, name) === '1');
}

function rmAttr(el: Element | null | undefined, name: string): void {
  el?.removeAttribute(name);
}

function qs<T extends Element = Element>(sel: string, root: ParentNode = document): T | null {
  return root.querySelector<T>(sel);
}

function qsa<T extends Element = Element>(sel: string, root: ParentNode = document): NodeListOf<T> {
  return root.querySelectorAll<T>(sel);
}

function isOverlayPointerEvent(type: string): boolean {
  return (SB_PTR_EVENTS as readonly string[]).includes(type);
}

function isOverlayScrollbarHost(el: Element): boolean {
  if (el.hasAttribute(OV_HOST_ATTR)) return true;
  const tid = attr(el, TID_ATTR);
  if (
    tid === 'autoscroll-viewport' ||
    tid === 'conversation-list-sidebar' ||
    tid === 'conversation-view'
  ) {
    return true;
  }
  if (tid === 'overlay-scrollbar') return false;
  const p = el.parentElement;
  if (!p || p.hasAttribute(OV_HOST_ATTR) || attr(p, TID_ATTR) === 'conversation-view') return false;
  const next = el.nextElementSibling;
  return next !== null && attr(next, TID_ATTR) === 'overlay-scrollbar';
}

function setFlag(el: Element | null, name: string): void {
  if (el && !hasFlag(el, name)) {
    el.setAttribute(name, '1');
  }
}

export function rewriteHostHasSelector(css: string): string {
  if (!css || !css.includes(HAS_TOKEN)) {
    return css;
  }
  return css
    .replaceAll(':has(:is(:focus-visible))', ':focus-within')
    .replace(/:has\((?:\*:is\(:focus-visible\)|>\s*:focus-visible|:focus-visible)\)/g, ':focus-within')
    .replace(/:has\(\*?\[data-popup-open\]\)/g, ':is(:focus-within,[data-slate-v2-po="1"])')
    .replace(/:not\(:has\(\*?\[data-mention-self="true"\]\)\)/g, ':not([data-mention-self="true"])')
    .replace(/:not\(:has\(\s*>\s*thead\s*\)\)\s*>\s*tbody:first-of-type/g, ' > tbody:first-child')
    .replace(
      /:not\(:has\((?:\([^)]*\)|[^()])*browser-hole(?:\([^)]*\)|[^()])*\)\)/g,
      ':not([data-has-browser-hole="true"])',
    )
    .replace(
      /:has\((?:\([^)]*\)|[^()])*browser-hole(?:\([^)]*\)|[^()])*\)/g,
      '[data-has-browser-hole="true"]',
    );
}

function isRuleContainer(rule: CSSRule): rule is CSSRule & CssRuleContainer {
  const candidate = rule as Partial<CssRuleContainer>;
  return (
    candidate.cssRules !== undefined &&
    typeof candidate.deleteRule === 'function' &&
    typeof candidate.insertRule === 'function'
  );
}

function findPopupOpenHosts(el: Element | null): HTMLElement[] {
  const hosts: HTMLElement[] = [];
  let cur: HTMLElement | null = el instanceof HTMLElement ? el : el ? el.parentElement : null;
  while (cur) {
    if (
      (typeof cur.className === 'string' && cur.className.includes(PO_CLASS_MARKER)) ||
      cur.matches(PO_EXTRA_HOST_SEL)
    ) {
      hosts.push(cur);
    }
    cur = cur.parentElement;
  }
  return hosts;
}

function isSlateOwnedSheet(sheet: CSSStyleSheet): boolean {
  const owner = sheet.ownerNode;
  return isEl(owner) && owner.id.startsWith(SLATE_STYLE_PREFIX);
}

export function createPerfGuardModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let config: SlateConfig | null = null;
  let mounted = false;

  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;

  let patchedSheets = new WeakMap<CSSStyleSheet, CSSRule | null>();
  const rulePatches: RulePatch[] = [];
  const inlineAlertPatches = new Map<HTMLStyleElement, string>();
  const pendingPoHosts = new Set<HTMLElement>();
  const activePoHosts = new Set<HTMLElement>();
  const stampedNativeScrollbars = new Set<Element>();
  let wfLastClick = new WeakMap<Element, number>();
  let wfClickCount = new WeakMap<Element, number>();
  let readyUnfoldTriggers = new WeakSet<Element>();
  let observedUnfoldBtns = new WeakSet<Element>();
  const unfoldObservers = new Map<Element, IntersectionObserver>();
  const sbWrapMap = new WeakMap<EventListenerOrEventListenerObject, EventListener>();
  const sbTracked: Array<
    [WeakRef<Element>, string, EventListenerOrEventListenerObject, EventListener]
  > = [];
  let origElAdd: typeof Element.prototype.addEventListener | null = null;
  let origElRemove: typeof Element.prototype.removeEventListener | null = null;
  let patchedElAdd: typeof Element.prototype.addEventListener | null = null;
  let patchedElRemove: typeof Element.prototype.removeEventListener | null = null;

  let lastSheetCount = -1;
  let lastAdoptedCount = -1;
  let wfBatchTimer = 0;
  let wfRetryTimer = 0;
  let wfRetryDue = 0;
  let veilSettleTimer = 0;
  let veilMaxTimer = 0;
  let veilAwaitingContent = false;
  let veilHost: Element | null = null;
  let veilPrevStep: Element | null = null;
  let veilOriginChatId: string | null = null;
  let lastChatId: string | null = null;
  let findActive = false;
  let wheelGuardListening = false;
  let wheelGuardUntil = 0;
  let wheelGuardX = -9999;
  let wheelGuardY = -9999;
  let patchedSidebar: PatchedSidebar | null = null;
  let sbHydrateId: number | null = null;
  let sbHydrateIdle = false;

  const isGateActive = (): boolean => mounted && Boolean(config?.perfGuard);

  const cancelSidebarHydrate = (): void => {
    if (sbHydrateId === null) return;
    if (
      sbHydrateIdle &&
      typeof window !== 'undefined' &&
      typeof window.cancelIdleCallback === 'function'
    ) {
      window.cancelIdleCallback(sbHydrateId);
    } else if (typeof window !== 'undefined') {
      window.clearTimeout(sbHydrateId);
    }
    sbHydrateId = null;
    sbHydrateIdle = false;
  };

  const restoreSidebarVirtualizer = (): void => {
    cancelSidebarHydrate();
    const entry = patchedSidebar;
    if (!entry) return;
    patchedSidebar = null;
    const { el, inst, origSetOptions, lastRawOverscan } = entry;
    inst.setOptions = origSetOptions;
    try {
      origSetOptions.call(inst, { ...inst.options, overscan: lastRawOverscan });
      if (el.isConnected && typeof inst.options.onChange === 'function') {
        inst.options.onChange(inst, false);
      }
    } catch {
      return;
    }
  };

  const syncSidebarVirtualizer = (): void => {
    if (!isGateActive()) return;
    if (patchedSidebar && !patchedSidebar.el.isConnected) {
      restoreSidebarVirtualizer();
    }
    const sb = qs(HOST_SEL.sidebar);
    if (!sb || sb === patchedSidebar?.el) return;
    if (patchedSidebar) restoreSidebarVirtualizer();
    const inst = findSidebarVirtualizer(sb);
    if (!inst) return;
    const origSetOptions = inst.setOptions;
    const entry: PatchedSidebar = {
      el: sb,
      inst,
      origSetOptions,
      lastRawOverscan: typeof inst.options.overscan === 'number' ? inst.options.overscan : 10,
    };
    inst.setOptions = (opts: Record<string, unknown>): unknown => {
      if (!opts || typeof opts !== 'object') {
        return origSetOptions.call(inst, opts);
      }
      const raw =
        opts === inst.options
          ? entry.lastRawOverscan
          : typeof opts.overscan === 'number'
            ? opts.overscan
            : 10;
      entry.lastRawOverscan = raw;
      const count = typeof opts.count === 'number' ? opts.count : 0;
      const target =
        count > 0 && count <= SIDEBAR_OVERSCAN_FULL_MAX
          ? count
          : SIDEBAR_OVERSCAN_LARGE;
      const nextOverscan = raw >= target ? raw : target;
      return origSetOptions.call(
        inst,
        nextOverscan !== opts.overscan ? { ...opts, overscan: nextOverscan } : opts,
      );
    };
    patchedSidebar = entry;
    inst.setOptions(inst.options);
    const hydrate = (): void => {
      sbHydrateId = null;
      sbHydrateIdle = false;
      if (!isGateActive() || patchedSidebar !== entry || !entry.el.isConnected) return;
      if (typeof entry.inst.options.onChange === 'function') {
        entry.inst.options.onChange(entry.inst, false);
      }
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      sbHydrateIdle = true;
      sbHydrateId = window.requestIdleCallback(hydrate, { timeout: 300 });
    } else if (typeof window !== 'undefined') {
      sbHydrateIdle = false;
      sbHydrateId = window.setTimeout(hydrate, SIDEBAR_HYDRATE_DELAY_MS);
    }
  };

  const stampBodyScrollbar = (body: HTMLElement | null): void => {
    if (body && !body.hasAttribute(NATIVE_SCROLLBAR_ATTR)) {
      body.setAttribute(NATIVE_SCROLLBAR_ATTR, '1');
      stampedNativeScrollbars.add(body);
    }
  };

  const syncNativeScrollbarsNow = (): void => {
    if (isGateActive()) stampBodyScrollbar(document.body);
  };

  const scheduleNativeScrollbarSync = (): void => {
    if (!ctx || !isGateActive()) return;
    ctx.scheduler.schedule({
      id: JOB_NATIVE_SB,
      write: syncNativeScrollbarsNow,
    });
  };

  const restoreNativeScrollbars = (): void => {
    for (const el of stampedNativeScrollbars) {
      rmAttr(el, NATIVE_SCROLLBAR_ATTR);
    }
    stampedNativeScrollbars.clear();
  };

  const syncFindBar = (next = isGateActive() && qs(FIND_BAR_SEL) !== null): void => {
    if (next !== findActive) {
      findActive = next;
      if (next) setFlag(docEl(), FIND_ATTR);
      else rmAttr(docEl(), FIND_ATTR);
    }
  };

  const dropSbTracked = (
    target: Element,
    type: string,
    fn: EventListenerOrEventListenerObject,
  ): void => {
    for (let i = sbTracked.length - 1; i >= 0; i -= 1) {
      const item = sbTracked[i];
      const el = item?.[0].deref();
      if (!el || (el === target && item?.[1] === type && item[2] === fn)) {
        sbTracked.splice(i, 1);
      }
    }
  };

  const installScrollbarGate = (): void => {
    if (
      origElAdd ||
      typeof Element === 'undefined' ||
      typeof Element.prototype?.addEventListener !== 'function' ||
      typeof Element.prototype?.removeEventListener !== 'function'
    ) {
      return;
    }
    const rawAdd = Element.prototype.addEventListener;
    const rawRemove = Element.prototype.removeEventListener;
    origElAdd = rawAdd;
    origElRemove = rawRemove;
    patchedElAdd = function (
      this: unknown,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ): void {
      if (
        isGateActive() &&
        isOverlayPointerEvent(type) &&
        typeof options === 'object' &&
        options !== null &&
        options.passive === true &&
        !options.capture &&
        !options.once &&
        !options.signal &&
        listener !== null &&
        (typeof listener === 'function' || typeof listener === 'object') &&
        isEl(this) &&
        this !== this.ownerDocument?.documentElement &&
        isOverlayScrollbarHost(this)
      ) {
        let wrapped = sbWrapMap.get(listener);
        if (!wrapped) {
          wrapped = function (this: unknown, ev: Event): void {
            if (isGateActive()) return;
            if (typeof listener === 'function') listener.call(this, ev);
            else if (typeof listener.handleEvent === 'function') listener.handleEvent(ev);
          };
          sbWrapMap.set(listener, wrapped);
        }
        dropSbTracked(this, type, listener);
        sbTracked.push([new WeakRef(this), type, listener, wrapped]);
        rawAdd.call(this, type, wrapped, options);
        return;
      }
      rawAdd.call(this, type, listener as EventListenerOrEventListenerObject, options);
    } as typeof Element.prototype.addEventListener;

    patchedElRemove = function (
      this: unknown,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | EventListenerOptions,
    ): void {
      if (
        !(typeof options === 'boolean' ? options : options?.capture) &&
        isOverlayPointerEvent(type) &&
        listener !== null &&
        (typeof listener === 'function' || typeof listener === 'object')
      ) {
        const wrapped = sbWrapMap.get(listener);
        if (wrapped) {
          rawRemove.call(this, type, wrapped, options);
          if (isEl(this)) dropSbTracked(this, type, listener);
        }
      }
      rawRemove.call(this, type, listener as EventListenerOrEventListenerObject, options);
    } as typeof Element.prototype.removeEventListener;

    Element.prototype.addEventListener = patchedElAdd;
    Element.prototype.removeEventListener = patchedElRemove;
  };

  const uninstallScrollbarGate = (): void => {
    if (!origElAdd || !origElRemove) return;
    const rawAdd = origElAdd;
    const rawRemove = origElRemove;
    for (const [ref, type, listener, wrapped] of sbTracked) {
      const el = ref.deref();
      if (el) {
        rawRemove.call(el, type, wrapped, PASSIVE_OPT);
        rawAdd.call(el, type, listener, PASSIVE_OPT);
      }
    }
    sbTracked.length = 0;
    if (
      typeof Element !== 'undefined' &&
      Element.prototype?.addEventListener === patchedElAdd &&
      Element.prototype.removeEventListener === patchedElRemove
    ) {
      Element.prototype.addEventListener = rawAdd;
      Element.prototype.removeEventListener = rawRemove;
      origElAdd = null;
      origElRemove = null;
      patchedElAdd = null;
      patchedElRemove = null;
    }
  };

  const onWindowWheel = (ev: WheelEvent): void => {
    if (!isGateActive()) return;
    wheelGuardUntil = performance.now() + WHEEL_GUARD_MS;
    wheelGuardX = ev.clientX;
    wheelGuardY = ev.clientY;
  };

  const hasPointerMoved = (ev: PointerEvent): boolean =>
    Math.abs(ev.clientX - wheelGuardX) >= WHEEL_GUARD_MOVE_PX ||
    Math.abs(ev.clientY - wheelGuardY) >= WHEEL_GUARD_MOVE_PX;

  const onWindowPointerMove = (ev: PointerEvent): void => {
    if (wheelGuardUntil > 0 && hasPointerMoved(ev)) {
      wheelGuardUntil = 0;
    }
  };

  const onWindowPointerOver = (ev: PointerEvent): void => {
    if (!isGateActive() || wheelGuardUntil <= 0) return;
    if (performance.now() >= wheelGuardUntil || (Number.isFinite(wheelGuardX) && hasPointerMoved(ev))) {
      wheelGuardUntil = 0;
      return;
    }
    if (isEl(ev.target) && ev.target.closest(OVERLAY_SCROLLBAR_SEL) !== null) return;
    ev.stopImmediatePropagation();
    ev.stopPropagation();
  };

  const isSidebarRowHoverCardTarget = (target: EventTarget | null): boolean => {
    if (!isEl(target)) return false;
    const item = target.closest('[data-index]');
    if (!item || item.closest(HOST_SEL.sidebar) === null) return false;
    return target.closest(HOST_SEL.sidebarRow) !== null || qs(HOST_SEL.sidebarRow, item) !== null;
  };

  const onWindowSidebarCardHover = (ev: MouseEvent): void => {
    if (!isGateActive() || ev.buttons !== 0) return;
    if (isSidebarRowHoverCardTarget(ev.target)) ev.stopImmediatePropagation();
  };

  const onWindowScrollbarPointer = (ev: PointerEvent): void => {
    if (!isGateActive()) return;
    if (
      (isEl(ev.target) && isOverlayScrollbarHost(ev.target)) ||
      (ev.buttons === 0 && isSidebarRowHoverCardTarget(ev.target))
    ) {
      ev.stopImmediatePropagation();
    }
  };

  const wheelBindings = [
    ['wheel', onWindowWheel, CAP_PASSIVE],
    ['pointermove', onWindowPointerMove, CAP_PASSIVE],
    [SB_PTR_EVENTS[2], onWindowPointerOver, true],
    [SB_PTR_EVENTS[0], onWindowScrollbarPointer, true],
    [SB_PTR_EVENTS[1], onWindowScrollbarPointer, true],
    ['mouseenter', onWindowSidebarCardHover, true],
    ['mouseleave', onWindowSidebarCardHover, true],
    ['mousemove', onWindowSidebarCardHover, true],
  ] as const;

  const bindWheelGuard = (): void => {
    if (wheelGuardListening || typeof window === 'undefined') return;
    wheelGuardListening = true;
    for (const [ev, fn, opt] of wheelBindings) {
      window.addEventListener(ev, fn as EventListener, opt);
    }
  };

  const unbindWheelGuard = (): void => {
    wheelGuardUntil = 0;
    wheelGuardX = -9999;
    wheelGuardY = -9999;
    if (!wheelGuardListening || typeof window === 'undefined') return;
    wheelGuardListening = false;
    for (const [ev, fn] of wheelBindings) {
      window.removeEventListener(ev, fn as EventListener, true);
    }
  };

  const findWorkedForBody = (btn: Element): HTMLElement | null => {
    const host = btn.closest(REL_DIV_SEL);
    return host ? qs<HTMLElement>(':scope > div.bleed-contain', host) : null;
  };

  const findUnfoldWrap = (btn: Element): HTMLElement | null => {
    if (btn.matches(HOST_SEL.workedFor)) {
      return btn.closest<HTMLElement>(REL_DIV_SEL);
    }
    const p = btn.parentElement;
    if (!p) return null;
    if (qs(HOST_SEL.workedFor, p) !== null) {
      return p.closest<HTMLElement>(REL_DIV_SEL);
    }
    const gp = p.parentElement;
    if (gp?.matches('[data-step-list]')) return gp;
    const rel = p.closest<HTMLElement>(REL_DIV_SEL);
    if (rel && qs(`:scope > ${HOST_SEL.workedFor}, :scope > div > ${HOST_SEL.workedFor}`, rel)) {
      return rel;
    }
    return gp && qs(HOST_SEL.stepPlan, gp) ? gp : null;
  };

  const findPlanChipWrap = (btn: Element): HTMLElement | null => {
    const p = btn.parentElement;
    if (!p) return null;
    if (btn.matches(STEP_PLAN_CHIP_SEL)) {
      const siblingWf = qs(HOST_SEL.workedFor, p);
      if (siblingWf) {
        return attr(siblingWf, ARIA_EXP) === 'true' ? p : null;
      }
      return p.children.length === 1 ? p : null;
    }
    const siblingChip = qs(STEP_PLAN_CHIP_SEL, p);
    return siblingChip && attr(siblingChip, ARIA_EXP) === 'true' ? p : null;
  };

  const hasUnstampedWorkedForBody = (btn: Element): boolean => {
    if (btn.matches(HOST_SEL.workedFor)) {
      const body = findWorkedForBody(btn);
      if (body && !hasFlag(body, WF_BODY_ATTR)) return true;
    }
    const wrap = findUnfoldWrap(btn);
    if (wrap && !hasFlag(wrap, WF_WRAP_ATTR)) return true;
    const chipWrap = findPlanChipWrap(btn);
    return Boolean(chipWrap && !hasFlag(chipWrap, PLAN_CHIP_WRAP_ATTR));
  };

  const stampWorkedForDone = (btn: Element): void => {
    wfClickCount.delete(btn);
    setFlag(btn, WF_DONE_ATTR);
    if (btn.matches(HOST_SEL.workedFor)) {
      setFlag(findWorkedForBody(btn), WF_BODY_ATTR);
    }
    setFlag(findUnfoldWrap(btn), WF_WRAP_ATTR);
    setFlag(findPlanChipWrap(btn), PLAN_CHIP_WRAP_ATTR);
  };

  const clearWorkedForBodyOnBtn = (btn: Element): void => {
    rmAttr(findWorkedForBody(btn), WF_BODY_ATTR);
    rmAttr(btn.parentElement, PLAN_CHIP_WRAP_ATTR);
  };

  const swapRule = (
    parent: CssRuleContainer,
    index: number,
    origCss: string,
    nextCss: string,
  ): boolean => {
    if (!nextCss || nextCss === origCss) return false;
    let deleted = false;
    try {
      parent.deleteRule(index);
      deleted = true;
      parent.insertRule(nextCss, index);
      rulePatches.push({ parent, index, origCss, replaced: true });
      return true;
    } catch {
      if (deleted) {
        try {
          parent.insertRule(origCss, index);
        } catch {
          return false;
        }
      }
      return false;
    }
  };

  const walkRuleContainer = (parent: CssRuleContainer): boolean => {
    let didPatchPopupOpen = false;
    let rules: CSSRuleList;
    try {
      rules = parent.cssRules;
    } catch {
      return false;
    }
    for (let i = rules.length - 1; i >= 0; i -= 1) {
      const rule = rules[i];
      if (!rule) continue;
      const origCss = rule.cssText || '';
      if (!origCss.includes(HAS_TOKEN)) continue;
      const sel =
        'selectorText' in rule ? String((rule as CSSStyleRule).selectorText ?? '') : '';
      if (rule.type === 1) {
        const nextCss = rewriteHostHasSelector(origCss);
        if (nextCss !== origCss && !nextCss.includes(HAS_TOKEN)) {
          if (swapRule(parent, i, origCss, nextCss)) {
            if (nextCss.includes(PO_ATTR)) didPatchPopupOpen = true;
            continue;
          }
        }
        if (sel.includes(HAS_TOKEN)) {
          try {
            parent.deleteRule(i);
            rulePatches.push({ parent, index: i, origCss, replaced: false });
          } catch {
            continue;
          }
          continue;
        }
      }
      if (isRuleContainer(rule) && rule.cssRules.length > 0 && walkRuleContainer(rule)) {
        didPatchPopupOpen = true;
      }
    }
    return didPatchPopupOpen;
  };

  const flushPopupOpenHosts = (): void => {
    if (!ctx || pendingPoHosts.size === 0) return;
    ctx.scheduler.schedule({
      id: JOB_PO,
      read: () => {
        const updates: Array<{ host: HTMLElement; open: boolean }> = [];
        for (const host of pendingPoHosts) {
          if (!host.isConnected) {
            activePoHosts.delete(host);
            continue;
          }
          const open = host.matches(HOST_SEL.popupOpen) || qs(HOST_SEL.popupOpen, host) !== null;
          if (open !== hasFlag(host, PO_ATTR)) {
            updates.push({ host, open });
          } else if (!open) {
            activePoHosts.delete(host);
          }
        }
        pendingPoHosts.clear();
        return updates;
      },
      write: (updates) => {
        if (!isGateActive()) return;
        for (const item of updates) {
          if (!item.host.isConnected) {
            activePoHosts.delete(item.host);
          } else if (item.open) {
            setFlag(item.host, PO_ATTR);
            activePoHosts.add(item.host);
          } else {
            rmAttr(item.host, PO_ATTR);
            activePoHosts.delete(item.host);
          }
        }
      },
    });
  };

  const stampAllPopupOpenHosts = (): void => {
    for (const node of qsa(HOST_SEL.popupOpen)) {
      for (const host of findPopupOpenHosts(node)) {
        pendingPoHosts.add(host);
      }
    }
    flushPopupOpenHosts();
  };

  const patchInlineAlertStyles = (): void => {
    for (const styleEl of qsa<HTMLStyleElement>('style')) {
      if (styleEl.id.startsWith(SLATE_STYLE_PREFIX)) continue;
      const text = styleEl.textContent ?? '';
      if (!text.includes(ALERT_CSS_MARKER) || !text.includes(HAS_TOKEN)) continue;
      if (!inlineAlertPatches.has(styleEl)) {
        inlineAlertPatches.set(styleEl, text);
      }
      const cleaned = rewriteHostHasSelector(text).replace(ALERT_FALLBACK_RE, '');
      if (cleaned !== text) styleEl.textContent = cleaned;
    }
  };

  const syncHostStyles = (forceStampPo = false): void => {
    if (!isGateActive()) return;
    patchInlineAlertStyles();
    let didPatchPopupOpen = false;
    const styleSheets = document.styleSheets;
    const adoptedSheets = document.adoptedStyleSheets ?? [];
    lastSheetCount = styleSheets.length;
    lastAdoptedCount = adoptedSheets.length;
    for (let pass = 0; pass < 2; pass += 1) {
      const list = pass === 0 ? styleSheets : adoptedSheets;
      for (let s = 0; s < list.length; s += 1) {
        const sheet = list[s];
        if (!sheet || sheet.disabled || (pass === 0 && isSlateOwnedSheet(sheet))) continue;
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        const firstRule = rules[0] ?? null;
        if (rules.length === 0 || patchedSheets.get(sheet) === firstRule) continue;
        if (walkRuleContainer(sheet)) didPatchPopupOpen = true;
        let nextFirst: CSSRule | null = null;
        try {
          nextFirst = sheet.cssRules[0] ?? null;
        } catch {
          nextFirst = null;
        }
        patchedSheets.set(sheet, nextFirst);
      }
    }
    if (forceStampPo || didPatchPopupOpen) stampAllPopupOpenHosts();
  };

  const restoreCssPatches = (): void => {
    patchedSheets = new WeakMap<CSSStyleSheet, CSSRule | null>();
    lastSheetCount = -1;
    lastAdoptedCount = -1;
    for (let k = rulePatches.length - 1; k >= 0; k -= 1) {
      const patch = rulePatches[k];
      if (!patch) continue;
      try {
        if (patch.replaced && patch.index < patch.parent.cssRules.length) {
          patch.parent.deleteRule(patch.index);
        }
        if (patch.index <= patch.parent.cssRules.length) {
          patch.parent.insertRule(patch.origCss, patch.index);
        }
      } catch {
        continue;
      }
    }
    rulePatches.length = 0;
    for (const [styleEl, origText] of inlineAlertPatches) {
      try {
        styleEl.textContent = origText;
      } catch {
        continue;
      }
    }
    inlineAlertPatches.clear();
    pendingPoHosts.clear();
    activePoHosts.clear();
    for (const el of qsa(`[${PO_ATTR}]`)) {
      rmAttr(el, PO_ATTR);
    }
  };

  const clearWfBatchTimer = (): void => {
    wfBatchTimer = stopTimer(wfBatchTimer);
  };

  const clearWfRetryTimer = (): void => {
    wfRetryTimer = stopTimer(wfRetryTimer);
    wfRetryDue = 0;
  };

  const pruneUnfoldObservers = (): void => {
    for (const [vp, io] of unfoldObservers) {
      if (!vp.isConnected) {
        io.disconnect();
        unfoldObservers.delete(vp);
      }
    }
  };

  const clearUnfoldObservers = (): void => {
    for (const io of unfoldObservers.values()) {
      io.disconnect();
    }
    unfoldObservers.clear();
    readyUnfoldTriggers = new WeakSet<Element>();
    observedUnfoldBtns = new WeakSet<Element>();
  };

  const getUnfoldObserver = (vp: Element): IntersectionObserver | null => {
    if (!hasIo()) return null;
    let io = unfoldObservers.get(vp);
    if (!io) {
      const obs = new IntersectionObserver(
        (entries) => {
          if (!mounted || !config?.alwaysOpenChat) return;
          let hit = false;
          for (const entry of entries) {
            if (entry.isIntersecting) {
              readyUnfoldTriggers.add(entry.target);
              obs.unobserve(entry.target);
              hit = true;
            }
          }
          if (hit) scheduleUnfold();
        },
        { root: vp, rootMargin: '900px 0px' },
      );
      unfoldObservers.set(vp, obs);
      io = obs;
    }
    return io;
  };

  const clearWfAttrs = (): void => {
    clearWfBatchTimer();
    clearWfRetryTimer();
    clearUnfoldObservers();
    wfLastClick = new WeakMap<Element, number>();
    wfClickCount = new WeakMap<Element, number>();
    for (const name of [WF_DONE_ATTR, WF_BODY_ATTR, WF_WRAP_ATTR, PLAN_CHIP_WRAP_ATTR]) {
      for (const el of qsa(`[${name}]`)) {
        rmAttr(el, name);
      }
    }
  };

  const scheduleCssSync = (): void => {
    if (!ctx || !isGateActive()) return;
    ctx.scheduler.schedule({
      id: JOB_CSS,
      write: () => syncHostStyles(false),
    });
  };

  const scheduleUnfoldCooldown = (): void => {
    if (wfBatchTimer !== 0 || !mounted || !config?.alwaysOpenChat) return;
    wfBatchTimer = window.setTimeout(() => {
      wfBatchTimer = 0;
      scheduleUnfold();
    }, WF_BATCH_COOLDOWN_MS);
  };

  const scheduleUnfoldRetry = (delayMs: number): void => {
    if (!mounted || !config?.alwaysOpenChat) return;
    const waitMs = Math.max(16, delayMs);
    const due = Date.now() + waitMs;
    if (wfRetryTimer !== 0 && wfRetryDue <= due) return;
    clearWfRetryTimer();
    wfRetryDue = due;
    wfRetryTimer = window.setTimeout(() => {
      wfRetryTimer = 0;
      wfRetryDue = 0;
      scheduleUnfold();
    }, waitMs);
  };

  const getWfCooldown = (btn: Element, now: number): number => {
    const last = wfLastClick.get(btn);
    return last === undefined ? 0 : Math.max(0, WF_CLICK_COOLDOWN_MS - (now - last));
  };

  const scheduleUnfold = (): void => {
    if (!ctx || !mounted || !config?.alwaysOpenChat) return;
    ctx.scheduler.schedule<UnfoldMeasure>({
      id: JOB_UNFOLD,
      read: () => {
        const noIo = !hasIo();
        const candidates: HTMLElement[] = [];
        const toStamp: HTMLElement[] = [];
        const toObserve: Array<[Element, HTMLElement]> = [];
        let nextRetryMs = 0;
        const now = Date.now();
        const enqueue = (btn: HTMLElement): void => {
          const rem = getWfCooldown(btn, now);
          if (rem > 0) {
            if (nextRetryMs === 0 || rem < nextRetryMs) nextRetryMs = rem;
          } else {
            candidates.push(btn);
          }
        };
        for (const vp of qsa(HOST_SEL.autoscrollViewport)) {
          const collapsed: HTMLElement[] = [];
          const readyList: HTMLElement[] = [];
          for (const btn of qsa<HTMLElement>(WF_SEL, vp)) {
            const expanded = attr(btn, ARIA_EXP);
            if (expanded === 'true') {
              wfClickCount.delete(btn);
              if (!hasFlag(btn, WF_DONE_ATTR) || hasUnstampedWorkedForBody(btn)) {
                toStamp.push(btn);
              }
            } else if (expanded === 'false' && (wfClickCount.get(btn) ?? 0) < WF_MAX_CLICKS) {
              if (!noIo && readyUnfoldTriggers.has(btn)) readyList.push(btn);
              else if (noIo || !observedUnfoldBtns.has(btn)) collapsed.push(btn);
            }
          }
          const tailStart = noIo ? 0 : Math.max(0, collapsed.length - WF_PRIORITY_TAIL);
          for (let i = 0; i < tailStart; i += 1) {
            const btn = collapsed[i];
            if (btn) toObserve.push([vp, btn]);
          }
          for (let i = collapsed.length - 1; i >= tailStart; i -= 1) {
            const btn = collapsed[i];
            if (btn) enqueue(btn);
          }
          for (let i = readyList.length - 1; i >= 0; i -= 1) {
            const btn = readyList[i];
            if (btn) enqueue(btn);
          }
        }
        return { candidates, toStamp, toObserve, nextRetryMs };
      },
      write: ({ candidates, toStamp, toObserve, nextRetryMs }) => {
        if (!mounted || !config?.alwaysOpenChat) return;
        if (unfoldObservers.size > 0) pruneUnfoldObservers();
        for (const [vp, btn] of toObserve) {
          if (vp.isConnected && btn.isConnected && !observedUnfoldBtns.has(btn)) {
            const io = getUnfoldObserver(vp);
            if (io) {
              observedUnfoldBtns.add(btn);
              io.observe(btn);
            }
          }
        }
        for (const btn of toStamp) {
          if (btn.isConnected && attr(btn, ARIA_EXP) === 'true') {
            stampWorkedForDone(btn);
          }
        }
        let hasMore = false;
        let retryMs = nextRetryMs;
        if (candidates.length > 0) {
          const batchLimit = isChatVeilActive() ? WF_BATCH_LIMIT_VEIL : WF_BATCH_LIMIT_LIVE;
          const now = Date.now();
          let clicked = 0;
          const loopStart = performance.now();
          for (const btn of candidates) {
            if (!btn.isConnected) continue;
            const expanded = attr(btn, ARIA_EXP);
            if (expanded === 'true') {
              stampWorkedForDone(btn);
              continue;
            }
            if (expanded !== 'false') continue;
            rmAttr(btn, WF_DONE_ATTR);
            const attempts = wfClickCount.get(btn) ?? 0;
            if (attempts >= WF_MAX_CLICKS) continue;
            const rem = getWfCooldown(btn, now);
            if (rem > 0) {
              if (retryMs === 0 || rem < retryMs) retryMs = rem;
              continue;
            }
            if (clicked > 0 && performance.now() - loopStart >= WF_SLICE_BUDGET_MS) {
              hasMore = true;
              break;
            }
            if (clicked >= batchLimit) {
              hasMore = true;
              break;
            }
            wfLastClick.set(btn, now);
            wfClickCount.set(btn, attempts + 1);
            clicked += 1;
            if (typeof btn.click === 'function') btn.click();
            if (attr(btn, ARIA_EXP) === 'true') {
              stampWorkedForDone(btn);
            } else if (attempts + 1 < WF_MAX_CLICKS && (retryMs === 0 || WF_CLICK_COOLDOWN_MS < retryMs)) {
              retryMs = WF_CLICK_COOLDOWN_MS;
            }
          }
        }
        if (retryMs > 0) scheduleUnfoldRetry(retryMs + 4);
        if (hasMore) {
          if (isChatVeilActive()) {
            clearWfBatchTimer();
            scheduleUnfold();
          } else {
            scheduleUnfoldCooldown();
          }
          return;
        }
        if (
          veilAwaitingContent &&
          veilMaxTimer !== 0 &&
          hasViewportContent() &&
          !hasCollapsedWorkedFor()
        ) {
          veilAwaitingContent = false;
          scheduleVeilSettle(VEIL_SETTLE_MS);
        }
      },
    });
  };

  const hasCollapsedWorkedFor = (): boolean => {
    if (!mounted || !config?.alwaysOpenChat) return false;
    const noIo = !hasIo();
    for (const vp of qsa(HOST_SEL.autoscrollViewport)) {
      for (const btn of qsa(WF_SEL, vp)) {
        if (
          attr(btn, ARIA_EXP) === 'false' &&
          (wfClickCount.get(btn) ?? 0) < WF_MAX_CLICKS &&
          (noIo || readyUnfoldTriggers.has(btn) || !observedUnfoldBtns.has(btn))
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const isChatVeilActive = (): boolean =>
    Boolean(veilHost?.isConnected && hasFlag(veilHost, VEIL_ATTR)) || hasFlag(docEl(), VEIL_ATTR);

  const syncVeilHost = (): void => {
    const views = qsa(HOST_SEL.conversationView);
    const next = (views.length === 1 ? views[0] : null) ?? docEl();
    if (veilHost && veilHost !== next) rmAttr(veilHost, VEIL_ATTR);
    veilHost = next;
    setFlag(next, VEIL_ATTR);
  };

  const queryFirstViewportStep = (): Element | null => {
    for (const vp of qsa(HOST_SEL.autoscrollViewport)) {
      const step = qs(CHAT_STEP_SEL, vp);
      if (step) return step;
    }
    return null;
  };

  const hasViewportContent = (): boolean => {
    if (veilPrevStep !== null) {
      if (!veilPrevStep.isConnected) veilPrevStep = null;
      else return false;
    }
    return queryFirstViewportStep() !== null;
  };

  const releaseChatVeil = (): void => {
    veilSettleTimer = stopTimer(veilSettleTimer);
    veilMaxTimer = stopTimer(veilMaxTimer);
    veilAwaitingContent = false;
    veilPrevStep = null;
    veilOriginChatId = null;
    rmAttr(veilHost, VEIL_ATTR);
    veilHost = null;
    for (const el of qsa(`[${VEIL_ATTR}]`)) rmAttr(el, VEIL_ATTR);
    rmAttr(docEl(), VEIL_ATTR);
  };

  const scheduleVeilSettle = (delayMs: number): void => {
    stopTimer(veilSettleTimer);
    veilSettleTimer = window.setTimeout(trySettleChatVeil, delayMs);
  };

  const trySettleChatVeil = (): void => {
    veilSettleTimer = 0;
    if (!isGateActive() || !config?.alwaysOpenChat || veilMaxTimer === 0) {
      releaseChatVeil();
      return;
    }
    if (veilAwaitingContent && !hasViewportContent()) {
      scheduleVeilSettle(VEIL_POLL_MS);
      return;
    }
    if (hasCollapsedWorkedFor()) {
      scheduleUnfold();
      scheduleVeilSettle(VEIL_POLL_MS);
      return;
    }
    if (veilAwaitingContent) {
      veilAwaitingContent = false;
      scheduleVeilSettle(VEIL_SETTLE_MS);
      return;
    }
    releaseChatVeil();
  };

  const armChatVeil = (awaitContent = false): void => {
    if (!isGateActive() || !config?.alwaysOpenChat) return;
    if (awaitContent) veilAwaitingContent = true;
    syncVeilHost();
    scheduleUnfold();
    scheduleVeilSettle(veilAwaitingContent ? VEIL_POLL_MS : VEIL_SETTLE_MS);
    stopTimer(veilMaxTimer);
    veilMaxTimer = window.setTimeout(releaseChatVeil, VEIL_MAX_MS);
  };

  const onChatSwitched = (prevChatId: string | null): boolean => {
    const skipVeil = !veilAwaitingContent && prevChatId === null && isHostStreaming();
    if (!skipVeil && config?.perfGuard && config.alwaysOpenChat) {
      armChatVeil(true);
      return false;
    }
    return Boolean(config?.alwaysOpenChat);
  };

  const handleSidebarPreArm = (event: MouseEvent): void => {
    if (!isGateActive() || !config?.alwaysOpenChat) return;
    if (event.button !== 0 || event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = isEl(event.target) ? event.target : null;
    if (!target || target.closest(SIDEBAR_PREARM_EXCLUDE_SEL) !== null) return;
    const row = target.closest(HOST_SEL.sidebarRow);
    if (!row || attr(row, 'data-selected') === 'true') return;
    const rowCid = attr(row, 'data-cascade-id');
    if (rowCid && rowCid === lastChatId) return;
    const currentCid = getActiveConversationId();
    if (!isChatVeilActive() || (veilOriginChatId !== null && currentCid === veilOriginChatId)) {
      veilOriginChatId = currentCid;
      veilPrevStep = queryFirstViewportStep();
    }
    armChatVeil(true);
  };

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted || !config) return;
    let needCss = false;
    let needPo = false;
    let needUnfold = false;
    let needNativeSb = false;
    let needFind = false;
    let needPruneUnfold = false;
    let needSidebarVirt = false;

    if (config.perfGuard) {
      const adoptedLen = document.adoptedStyleSheets?.length ?? 0;
      if (document.styleSheets.length !== lastSheetCount || adoptedLen !== lastAdoptedCount) {
        needCss = true;
      }
      if (document.body && !document.body.hasAttribute(NATIVE_SCROLLBAR_ATTR)) {
        needNativeSb = true;
      }
      if (veilMaxTimer !== 0 && veilHost !== null && !veilHost.isConnected) {
        syncVeilHost();
      }
    }

    for (const record of records) {
      const target = isEl(record.target) ? record.target : record.target.parentElement;
      const inViewport = target !== null && target.closest(HOST_SEL.autoscrollViewport) !== null;

      if (config.perfGuard && record.type === 'attributes' && record.attributeName === 'data-popup-open') {
        if (inViewport && target?.closest(STREAM_PROSE_SEL)) continue;
        for (const host of findPopupOpenHosts(target)) {
          pendingPoHosts.add(host);
          needPo = true;
        }
        continue;
      }
      if (record.type === 'attributes') {
        if (
          target &&
          !inViewport &&
          ((record.attributeName === 'data-cascade-id' &&
            (target.matches(HOST_SEL.sidebarRow) || target.matches(HOST_SEL.conversationView))) ||
            (record.attributeName === 'data-selected' &&
              target.matches(HOST_SEL.sidebarRow) &&
              attr(target, 'data-selected') === 'true'))
        ) {
          const prevChatId = lastChatId;
          const nextChatId = getActiveConversationId();
          if (nextChatId && nextChatId !== prevChatId) {
            lastChatId = nextChatId;
            if (onChatSwitched(prevChatId)) needUnfold = true;
          }
        }
        if (
          config.alwaysOpenChat &&
          (record.attributeName === ARIA_EXP || record.attributeName === 'class')
        ) {
          if (target?.matches(UNFOLD_TRIGGER_SEL) && !target.classList.contains('hidden')) {
            const expanded = attr(target, ARIA_EXP);
            if (expanded === 'true') {
              stampWorkedForDone(target);
            } else if (expanded === 'false') {
              rmAttr(target, WF_DONE_ATTR);
              clearWorkedForBodyOnBtn(target);
              observedUnfoldBtns.delete(target);
              if ((wfClickCount.get(target) ?? 0) < WF_MAX_CLICKS) needUnfold = true;
            }
          }
          continue;
        }
      }
      if (record.type === 'childList') {
        const inStreamProse = inViewport && target?.closest(STREAM_PROSE_SEL) != null;
        if (unfoldObservers.size > 0 && record.removedNodes.length > 0) {
          needPruneUnfold = true;
        }
        if (
          config.perfGuard &&
          (!inViewport || findActive) &&
          (record.addedNodes.length > 0 || record.removedNodes.length > 0)
        ) {
          needFind = true;
        }
        if (
          config.perfGuard &&
          !needSidebarVirt &&
          !inViewport &&
          record.addedNodes.length > 0 &&
          !patchedSidebar?.el.isConnected
        ) {
          needSidebarVirt = true;
        }

        if (config.perfGuard && !needCss) {
          if (record.target === document.head || target?.tagName === 'STYLE') {
            needCss = true;
          } else if (!inViewport) {
            for (const node of record.addedNodes) {
              if (
                isEl(node) &&
                (node.tagName === 'STYLE' ||
                  node.tagName === 'LINK' ||
                  qs('style, link', node) !== null)
              ) {
                needCss = true;
                break;
              }
            }
          }
        }

        if (config.perfGuard && activePoHosts.size > 0 && record.removedNodes.length > 0) {
          let hasRemovedElement = false;
          for (const node of record.removedNodes) {
            if (isEl(node)) {
              hasRemovedElement = true;
              break;
            }
          }
          if (hasRemovedElement) {
            for (const host of activePoHosts) {
              if (!host.isConnected || (target !== null && host.contains(target))) {
                pendingPoHosts.add(host);
                needPo = true;
              }
            }
          }
        }

        if (
          veilPrevStep !== null &&
          inViewport &&
          (veilOriginChatId === null || getActiveConversationId() !== veilOriginChatId)
        ) {
          veilPrevStep = null;
          veilOriginChatId = null;
        }

        if (
          config.alwaysOpenChat &&
          !needUnfold &&
          record.addedNodes.length > 0 &&
          (!inStreamProse || veilAwaitingContent)
        ) {
          const stepSel = veilAwaitingContent
            ? CHAT_STEP_SEL
            : `${UNFOLD_TRIGGER_SEL}, ${HOST_SEL.stepPlan}`;
          const isWorkedForHost =
            target !== null &&
            target.classList.contains('relative') &&
            qs(HOST_SEL.workedFor, target) !== null;
          for (const node of record.addedNodes) {
            if (
              isEl(node) &&
              (node.matches(stepSel) ||
                qs(stepSel, node) !== null ||
                (isWorkedForHost && node.classList.contains('bleed-contain')))
            ) {
              needUnfold = true;
              break;
            }
          }
        }
      }
    }

    if (needPruneUnfold) pruneUnfoldObservers();
    if (needFind) syncFindBar();
    if (needSidebarVirt) syncSidebarVirtualizer();
    if (needNativeSb) scheduleNativeScrollbarSync();
    if (needCss) scheduleCssSync();
    if (needPo) flushPopupOpenHosts();
    if (needUnfold) scheduleUnfold();
  };

  const handleRouteChange = (): void => {
    if (!mounted || !config) return;
    pruneUnfoldObservers();
    const prevChatId = lastChatId;
    const nextChatId = getActiveConversationId();
    lastChatId = nextChatId;
    if (config.perfGuard) {
      if (document.body && !document.body.hasAttribute(NATIVE_SCROLLBAR_ATTR)) {
        scheduleNativeScrollbarSync();
      }
      syncFindBar();
      scheduleCssSync();
      syncSidebarVirtualizer();
    }
    if (CHAT_ROUTE_RE.test(window.location.pathname) || nextChatId !== null) {
      if (prevChatId !== nextChatId && onChatSwitched(prevChatId)) {
        scheduleUnfold();
      }
    } else {
      clearUnfoldObservers();
      releaseChatVeil();
    }
  };

  const startPerf = (): void => {
    installScrollbarGate();
    syncNativeScrollbarsNow();
    syncFindBar();
    bindWheelGuard();
    syncHostStyles(true);
    syncSidebarVirtualizer();
  };

  const stopPerf = (): void => {
    for (const job of [JOB_CSS, JOB_PO, JOB_NATIVE_SB]) {
      ctx?.scheduler.cancel(job);
    }
    findActive = false;
    rmAttr(docEl(), FIND_ATTR);
    unbindWheelGuard();
    uninstallScrollbarGate();
    releaseChatVeil();
    restoreSidebarVirtualizer();
    restoreCssPatches();
    restoreNativeScrollbars();
  };

  const stopUnfold = (): void => {
    ctx?.scheduler.cancel(JOB_UNFOLD);
    releaseChatVeil();
    clearWfAttrs();
  };

  return {
    id: 'perf-guard',

    isEnabled(nextConfig: SlateConfig): boolean {
      return nextConfig.perfGuard || nextConfig.alwaysOpenChat;
    },

    mount(nextCtx: RuntimeContext): void {
      if (mounted) return;
      ctx = nextCtx;
      config = nextCtx.getConfig();
      mounted = true;
      lastChatId = getActiveConversationId();

      if (config.perfGuard) startPerf();
      if (config.alwaysOpenChat) scheduleUnfold();

      for (const ev of PREARM_EVENTS) document.addEventListener(ev, handleSidebarPreArm, true);
      unsubMutation = nextCtx.scheduler.onMutation(pgId('mut'), handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange(pgId('route'), handleRouteChange);
    },

    update(nextConfig: SlateConfig): void {
      const prev = config;
      config = nextConfig;
      if (!mounted || !prev) return;

      if (!prev.perfGuard && nextConfig.perfGuard) startPerf();
      else if (prev.perfGuard && !nextConfig.perfGuard) stopPerf();

      if (!prev.alwaysOpenChat && nextConfig.alwaysOpenChat) scheduleUnfold();
      else if (prev.alwaysOpenChat && !nextConfig.alwaysOpenChat) stopUnfold();
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      for (const ev of PREARM_EVENTS) document.removeEventListener(ev, handleSidebarPreArm, true);
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      stopPerf();
      stopUnfold();
      lastChatId = null;
      ctx = null;
      config = null;
    },
  };
}
