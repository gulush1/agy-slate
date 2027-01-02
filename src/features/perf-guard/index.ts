import { getActiveConversationId, HOST_SEL, isHostStreaming, setChatVeiled } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';

const SLATE_STYLE_PREFIX = 'slate-v2-';
const sv2 = (s: string): string => 'data-' + SLATE_STYLE_PREFIX + s;
const pgId = (s: string): string => 'perf-guard:' + s;
const HAS_TOKEN = ':has(';
const REL_DIV_SEL = 'div.relative';
const TID_ATTR = 'data-testid';
const tidSel = (s: string): string => `[${TID_ATTR}="${s}"]`;
const OV_SB_TID = 'overlay-scrollbar';
const CV_TID = 'conversation-view';
const {
  workedFor: S_WF,
  autoscrollViewport: S_VP,
  sidebarRow: S_ROW,
  sidebar: S_SB,
  popupOpen: S_PO,
  stepPlan: S_SP,
  conversationView: S_CV,
  plannerResponse: S_PR,
  agentResponse: S_AR,
} = HOST_SEL;
const PO_ATTR = sv2('po');
const PO_CLASS_MARKER = 'has-data-[popup-open]';
const PO_EXTRA_HOST_SEL = `${S_ROW}, ${tidSel('project-header-container')}`;
const NATIVE_SCROLLBAR_ATTR = 'data-native-scrollbar';
const OV_HOST_ATTR = 'data-autoscroll-overlay-host';
const ARIA_EXP = 'aria-expanded';
const AE = 'addEventListener';
const RE = 'removeEventListener';
const DR = 'deleteRule';
const IR = 'insertRule';
const SB_PTR_EVENTS = ['pointerenter', 'pointerleave', 'pointerover'] as const;
const PREARM_EVENTS = ['pointerdown', 'click'] as const;
const OVERLAY_SCROLLBAR_SEL = `${tidSel(OV_SB_TID)}, [data-overlay-scrollbar-track]`;
const STEP_PLAN_CHIP_SEL = tidSel('step-plan-chip');
const UNFOLD_TRIGGER_SEL = `${S_WF}, ${STEP_PLAN_CHIP_SEL}`;
const WF_SEL = `${S_WF}:not(.hidden), ${STEP_PLAN_CHIP_SEL}:not(.hidden)`;
const WF_DONE_ATTR = sv2('wf-done');
const WF_BODY_ATTR = sv2('wf-body');
const WF_WRAP_ATTR = sv2('wf-wrap');
const PLAN_CHIP_WRAP_ATTR = sv2('plan-chip-wrap');
const VEIL_ATTR = sv2('chat-veil');
const FIND_ATTR = sv2('find');
const FIND_BAR_SEL = tidSel('find-bar-match-count');
const CHAT_STEP_SEL = `${tidSel('user-input-step')}, ${S_AR}, ${S_PR}, ${S_WF}, ${STEP_PLAN_CHIP_SEL}`;
const SIDEBAR_PREARM_EXCLUDE_SEL = `${tidSel('conversation-kebab')}, .agy-row-actions, input, textarea, [contenteditable="true"]`;

const WF_PRIORITY_TAIL = 24;
const WF_BATCH_LIMIT_VEIL = 28;
const WF_BATCH_LIMIT_LIVE = 4;
const WF_SLICE_BUDGET_MS = 8;
const WF_SLICE_BUDGET_VEIL_MS = 45;
const WF_BATCH_COOLDOWN_MS = 16;
const WF_CLICK_COOLDOWN_MS = 250;
const WF_MAX_CLICKS = 8;
const VEIL_SETTLE_MS = 160;
const VEIL_POLL_MS = 16;
const VEIL_MAX_MS = 1200;
const WHEEL_GUARD_MS = 135;
const SCROLL_QUIET_MS = 140;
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
  p: CssRuleContainer;
  i: number;
  c: string;
  r: boolean;
}

interface UnfoldMeasure {
  c: HTMLElement[];
  s: HTMLElement[];
  o: Array<[Element, HTMLElement]>;
  r: number;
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
  orig: (opts: Record<string, unknown>) => unknown;
  raw: number;
}

interface SidebarFiberNode {
  return?: SidebarFiberNode | null;
  memoizedState?: unknown;
}

const isFn = (v: unknown): v is (...args: unknown[]) => unknown => typeof v === 'function';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number';
const isListener = (v: unknown): v is EventListenerOrEventListenerObject =>
  v !== null && (isFn(v) || isObj(v));
const hasWin = (): boolean => typeof window !== 'undefined';
const hasIo = (): boolean => typeof IntersectionObserver !== 'undefined';
const pNow = (): number => performance.now();
const dNow = (): number => Date.now();
const doc = (): Document => document;
const docEl = (): HTMLElement => doc().documentElement;
const isEl = (v: unknown): v is Element => v instanceof Element;
const isConn = (el: Element | null | undefined): boolean => Boolean(el?.isConnected);
const hasAttr = (el: Element, name: string): boolean => el.hasAttribute(name);
const attr = (el: Element, name: string): string | null => el.getAttribute(name);
const hasFlag = (el: Element | null | undefined, name: string): boolean =>
  Boolean(el && attr(el, name) === '1');
const rmAttr = (el: Element | null | undefined, name: string): void => {
  el?.removeAttribute(name);
};
const setFlag = (el: Element | null, name: string): void => {
  if (el && !hasFlag(el, name)) el.setAttribute(name, '1');
};
const mt = (el: Element, s: string): boolean => el.matches(s);
const cl = <T extends Element = Element>(el: Element, s: string): T | null => el.closest<T>(s);
const pe = (el: Node): HTMLElement | null => el.parentElement;
const inc = (s: string, t: string): boolean => s.includes(t);
const qs = <T extends Element = Element>(sel: string, root: ParentNode = doc()): T | null =>
  root.querySelector<T>(sel);
const qsa = <T extends Element = Element>(sel: string, root: ParentNode = doc()): NodeListOf<T> =>
  root.querySelectorAll<T>(sel);
const clearAttrAll = (name: string): void => {
  for (const el of qsa(`[${name}]`)) rmAttr(el, name);
};
const setT = (fn: () => void, ms: number): number => window.setTimeout(fn, ms);
const clearT = (id: number): void => window.clearTimeout(id);
const stopTimer = (id: number): number => {
  if (id !== 0) clearT(id);
  return 0;
};

function isSidebarVirtualizer(v: unknown): v is SidebarVirtualizer {
  return isObj(v) && isFn(v.getVirtualItems) && isFn(v.setOptions) && isObj(v.options);
}

function findSidebarVirtualizer(sb: Element): SidebarVirtualizer | null {
  const rec = sb as unknown as Record<string, unknown>;
  let fiber: SidebarFiberNode | null = null;
  for (const key of Object.keys(rec)) {
    if (key.startsWith('__reactFiber$')) {
      const val = rec[key];
      if (isObj(val)) fiber = val as SidebarFiberNode;
      break;
    }
  }
  for (let depth = 0; fiber && depth <= SIDEBAR_FIBER_MAX_DEPTH; depth += 1) {
    let hook = fiber.memoizedState;
    for (let step = 0; step < 64 && isObj(hook); step += 1) {
      const state = hook.memoizedState;
      if (isSidebarVirtualizer(state)) return state;
      if (isObj(state)) {
        const inner = Array.isArray(state) ? state[0] : state.current;
        if (isSidebarVirtualizer(inner)) return inner;
      }
      hook = hook.next;
    }
    fiber = fiber.return ?? null;
  }
  return null;
}

const isOverlayPointerEvent = (type: string): boolean =>
  (SB_PTR_EVENTS as readonly string[]).includes(type);

function isOverlayScrollbarHost(el: Element): boolean {
  if (hasAttr(el, OV_HOST_ATTR)) return true;
  const tid = attr(el, TID_ATTR);
  if (tid === 'autoscroll-viewport' || tid === 'conversation-list-sidebar' || tid === CV_TID) {
    return true;
  }
  if (tid === OV_SB_TID) return false;
  const p = pe(el);
  if (!p || hasAttr(p, OV_HOST_ATTR) || attr(p, TID_ATTR) === CV_TID) return false;
  const next = el.nextElementSibling;
  return next !== null && attr(next, TID_ATTR) === OV_SB_TID;
}

export function rewriteHostHasSelector(css: string): string {
  if (!css || !inc(css, HAS_TOKEN)) {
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

const isRuleContainer = (rule: CSSRule): rule is CSSRule & CssRuleContainer => {
  const cand = rule as Partial<CssRuleContainer>;
  return cand.cssRules !== undefined && isFn(cand[DR]) && isFn(cand[IR]);
};

function findPopupOpenHosts(el: Element | null): HTMLElement[] {
  const hosts: HTMLElement[] = [];
  let cur: HTMLElement | null = el instanceof HTMLElement ? el : el ? pe(el) : null;
  while (cur) {
    if ((typeof cur.className === 'string' && inc(cur.className, PO_CLASS_MARKER)) || mt(cur, PO_EXTRA_HOST_SEL)) {
      hosts.push(cur);
    }
    cur = pe(cur);
  }
  return hosts;
}

const isSlateOwnedSheet = (sheet: CSSStyleSheet): boolean => {
  const owner = sheet.ownerNode;
  return isEl(owner) && owner.id.startsWith(SLATE_STYLE_PREFIX);
};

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
  let veilLastSh = -1;
  let veilLastSt = -1;
  let veilSettleHits = 0;
  let lastChatId: string | null = null;
  let findActive = false;
  let wheelGuardListening = false;
  let wheelGuardUntil = 0;
  let scrollQuietUntil = 0;
  let selfScrollUntil = 0;
  let wheelGuardX = -9999;
  let wheelGuardY = -9999;
  let patchedSidebar: PatchedSidebar | null = null;
  let sbHydrateId: number | null = null;
  let sbHydrateIdle = false;

  const isGateActive = (): boolean => mounted && Boolean(config?.perfGuard);
  const isOpen = (): boolean => mounted && Boolean(config?.alwaysOpenChat);
  const getSched = () => ctx?.scheduler;

  const cancelSidebarHydrate = (): void => {
    if (sbHydrateId === null) return;
    if (hasWin()) {
      if (sbHydrateIdle && isFn(window.cancelIdleCallback)) window.cancelIdleCallback(sbHydrateId);
      else clearT(sbHydrateId);
    }
    sbHydrateId = null;
    sbHydrateIdle = false;
  };

  const restoreSidebarVirtualizer = (): void => {
    cancelSidebarHydrate();
    const entry = patchedSidebar;
    if (!entry) return;
    patchedSidebar = null;
    const { el, inst, orig, raw } = entry;
    inst.setOptions = orig;
    try {
      orig.call(inst, { ...inst.options, overscan: raw });
      if (isConn(el) && isFn(inst.options.onChange)) inst.options.onChange(inst, false);
    } catch {
      return;
    }
  };

  const syncSidebarVirtualizer = (): void => {
    if (!isGateActive()) return;
    if (patchedSidebar && !isConn(patchedSidebar.el)) restoreSidebarVirtualizer();
    const sb = qs(S_SB);
    if (!sb || sb === patchedSidebar?.el) return;
    if (patchedSidebar) restoreSidebarVirtualizer();
    const inst = findSidebarVirtualizer(sb);
    if (!inst) return;
    const orig = inst.setOptions;
    const entry: PatchedSidebar = {
      el: sb,
      inst,
      orig,
      raw: isNum(inst.options.overscan) ? inst.options.overscan : 10,
    };
    inst.setOptions = (opts: Record<string, unknown>): unknown => {
      if (!isObj(opts)) return orig.call(inst, opts);
      const raw = opts === inst.options ? entry.raw : isNum(opts.overscan) ? opts.overscan : 10;
      entry.raw = raw;
      const count = isNum(opts.count) ? opts.count : 0;
      const target = count > 0 && count <= SIDEBAR_OVERSCAN_FULL_MAX ? count : SIDEBAR_OVERSCAN_LARGE;
      const next = raw >= target ? raw : target;
      return orig.call(inst, next !== opts.overscan ? { ...opts, overscan: next } : opts);
    };
    patchedSidebar = entry;
    inst.setOptions(inst.options);
    const hydrate = (): void => {
      sbHydrateId = null;
      sbHydrateIdle = false;
      if (isGateActive() && patchedSidebar === entry && isConn(entry.el) && isFn(inst.options.onChange)) {
        inst.options.onChange(inst, false);
      }
    };
    if (hasWin()) {
      if (isFn(window.requestIdleCallback)) {
        sbHydrateIdle = true;
        sbHydrateId = window.requestIdleCallback(hydrate, { timeout: 300 });
      } else {
        sbHydrateIdle = false;
        sbHydrateId = setT(hydrate, SIDEBAR_HYDRATE_DELAY_MS);
      }
    }
  };

  const syncNativeScrollbarsNow = (): void => {
    const body = doc().body;
    if (isGateActive() && body && !hasAttr(body, NATIVE_SCROLLBAR_ATTR)) {
      body.setAttribute(NATIVE_SCROLLBAR_ATTR, '1');
      stampedNativeScrollbars.add(body);
    }
  };

  const scheduleNativeScrollbarSync = (): void => {
    if (isGateActive()) getSched()?.schedule({ id: JOB_NATIVE_SB, write: syncNativeScrollbarsNow });
  };

  const restoreNativeScrollbars = (): void => {
    for (const el of stampedNativeScrollbars) rmAttr(el, NATIVE_SCROLLBAR_ATTR);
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
      if (!el || (el === target && item?.[1] === type && item[2] === fn)) sbTracked.splice(i, 1);
    }
  };

  const installScrollbarGate = (): void => {
    const ep = typeof Element !== 'undefined' ? Element.prototype : null;
    if (origElAdd || !ep || !isFn(ep[AE]) || !isFn(ep[RE])) return;
    const rawAdd = ep[AE];
    const rawRemove = ep[RE];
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
        isObj(options) &&
        options.passive === true &&
        !options.capture &&
        !options.once &&
        !options.signal &&
        isListener(listener) &&
        isEl(this) &&
        this !== this.ownerDocument?.documentElement &&
        isOverlayScrollbarHost(this)
      ) {
        let wrapped = sbWrapMap.get(listener);
        if (!wrapped) {
          wrapped = function (this: unknown, ev: Event): void {
            if (isGateActive()) return;
            if (isFn(listener)) listener.call(this, ev);
            else if (isFn((listener as EventListenerObject).handleEvent)) {
              (listener as EventListenerObject).handleEvent(ev);
            }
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
        isListener(listener)
      ) {
        const wrapped = sbWrapMap.get(listener);
        if (wrapped) {
          rawRemove.call(this, type, wrapped, options);
          if (isEl(this)) dropSbTracked(this, type, listener);
        }
      }
      rawRemove.call(this, type, listener as EventListenerOrEventListenerObject, options);
    } as typeof Element.prototype.removeEventListener;

    ep[AE] = patchedElAdd;
    ep[RE] = patchedElRemove;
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
    const ep = typeof Element !== 'undefined' ? Element.prototype : null;
    if (ep && ep[AE] === patchedElAdd && ep[RE] === patchedElRemove) {
      ep[AE] = rawAdd;
      ep[RE] = rawRemove;
      origElAdd = null;
      origElRemove = null;
      patchedElAdd = null;
      patchedElRemove = null;
    }
  };

  const onWindowWheel = (ev: WheelEvent): void => {
    if (!isGateActive()) return;
    const now = pNow();
    wheelGuardUntil = now + WHEEL_GUARD_MS;
    scrollQuietUntil = now + SCROLL_QUIET_MS;
    wheelGuardX = ev.clientX;
    wheelGuardY = ev.clientY;
  };

  const onWindowScroll = (ev: Event): void => {
    if (isGateActive() && !isChatVeilActive() && pNow() >= selfScrollUntil && isEl(ev.target) && mt(ev.target, S_VP)) {
      scrollQuietUntil = pNow() + SCROLL_QUIET_MS;
    }
  };

  const hasPointerMoved = (ev: PointerEvent): boolean =>
    Math.abs(ev.clientX - wheelGuardX) >= WHEEL_GUARD_MOVE_PX ||
    Math.abs(ev.clientY - wheelGuardY) >= WHEEL_GUARD_MOVE_PX;

  const onWindowPointerMove = (ev: PointerEvent): void => {
    if (wheelGuardUntil > 0 && hasPointerMoved(ev)) wheelGuardUntil = 0;
  };

  const onWindowPointerOver = (ev: PointerEvent): void => {
    if (!isGateActive() || wheelGuardUntil <= 0) return;
    if (pNow() >= wheelGuardUntil || (Number.isFinite(wheelGuardX) && hasPointerMoved(ev))) {
      wheelGuardUntil = 0;
      return;
    }
    if (isEl(ev.target) && cl(ev.target, OVERLAY_SCROLLBAR_SEL) !== null) return;
    ev.stopImmediatePropagation();
    ev.stopPropagation();
  };

  const isSidebarRowHoverCardTarget = (target: EventTarget | null): boolean => {
    if (!isEl(target)) return false;
    const item = cl(target, '[data-index]');
    if (!item || cl(item, S_SB) === null) return false;
    return cl(target, S_ROW) !== null || qs(S_ROW, item) !== null;
  };

  const onWindowSidebarCardHover = (ev: MouseEvent): void => {
    if (isGateActive() && ev.buttons === 0 && isSidebarRowHoverCardTarget(ev.target)) {
      ev.stopImmediatePropagation();
    }
  };

  const onWindowScrollbarPointer = (ev: PointerEvent): void => {
    if (
      isGateActive() &&
      ((isEl(ev.target) && isOverlayScrollbarHost(ev.target)) ||
        (ev.buttons === 0 && isSidebarRowHoverCardTarget(ev.target)))
    ) {
      ev.stopImmediatePropagation();
    }
  };

  const wheelBindings = [
    ['wheel', onWindowWheel, CAP_PASSIVE],
    ['scroll', onWindowScroll, CAP_PASSIVE],
    ['pointermove', onWindowPointerMove, CAP_PASSIVE],
    [SB_PTR_EVENTS[2], onWindowPointerOver, true],
    [SB_PTR_EVENTS[0], onWindowScrollbarPointer, true],
    [SB_PTR_EVENTS[1], onWindowScrollbarPointer, true],
    ['mouseenter', onWindowSidebarCardHover, true],
    ['mouseleave', onWindowSidebarCardHover, true],
    ['mousemove', onWindowSidebarCardHover, true],
  ] as const;

  const toggleWheel = (on: boolean): void => {
    for (const [ev, fn, opt] of wheelBindings) {
      if (on) window[AE](ev, fn as EventListener, opt);
      else window[RE](ev, fn as EventListener, true);
    }
  };

  const bindWheelGuard = (): void => {
    if (wheelGuardListening || !hasWin()) return;
    wheelGuardListening = true;
    toggleWheel(true);
  };

  const unbindWheelGuard = (): void => {
    wheelGuardUntil = 0;
    scrollQuietUntil = 0;
    selfScrollUntil = 0;
    wheelGuardX = -9999;
    wheelGuardY = -9999;
    if (!wheelGuardListening || !hasWin()) return;
    wheelGuardListening = false;
    toggleWheel(false);
  };

  const findWorkedForBody = (btn: Element): HTMLElement | null => {
    const host = cl(btn, REL_DIV_SEL);
    return host ? qs<HTMLElement>(':scope > div.bleed-contain', host) : null;
  };

  const findUnfoldWrap = (btn: Element): HTMLElement | null => {
    if (mt(btn, S_WF)) return cl<HTMLElement>(btn, REL_DIV_SEL);
    const p = pe(btn);
    if (!p) return null;
    if (qs(S_WF, p) !== null) return cl<HTMLElement>(p, REL_DIV_SEL);
    const gp = pe(p);
    if (gp && mt(gp, '[data-step-list]')) return gp;
    const rel = cl<HTMLElement>(p, REL_DIV_SEL);
    if (rel && qs(`:scope > ${S_WF}, :scope > div > ${S_WF}`, rel)) return rel;
    return gp && qs(S_SP, gp) ? gp : null;
  };

  const findPlanChipWrap = (btn: Element): HTMLElement | null => {
    const p = pe(btn);
    if (!p) return null;
    if (mt(btn, STEP_PLAN_CHIP_SEL)) {
      const siblingWf = qs(S_WF, p);
      if (siblingWf) return attr(siblingWf, ARIA_EXP) === 'true' ? p : null;
      return p.children.length === 1 ? p : null;
    }
    const siblingChip = qs(STEP_PLAN_CHIP_SEL, p);
    return siblingChip && attr(siblingChip, ARIA_EXP) === 'true' ? p : null;
  };

  const hasUnstampedWorkedForBody = (btn: Element): boolean => {
    if (mt(btn, S_WF)) {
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
    if (mt(btn, S_WF)) setFlag(findWorkedForBody(btn), WF_BODY_ATTR);
    setFlag(findUnfoldWrap(btn), WF_WRAP_ATTR);
    setFlag(findPlanChipWrap(btn), PLAN_CHIP_WRAP_ATTR);
  };

  const clearWorkedForBodyOnBtn = (btn: Element): void => {
    rmAttr(findWorkedForBody(btn), WF_BODY_ATTR);
    rmAttr(pe(btn), PLAN_CHIP_WRAP_ATTR);
  };

  const swapRule = (p: CssRuleContainer, i: number, c: string, nextCss: string): boolean => {
    if (!nextCss || nextCss === c) return false;
    let deleted = false;
    try {
      p[DR](i);
      deleted = true;
      p[IR](nextCss, i);
      rulePatches.push({ p, i, c, r: true });
      return true;
    } catch {
      if (deleted) {
        try {
          p[IR](c, i);
        } catch {
          return false;
        }
      }
      return false;
    }
  };

  const walkRuleContainer = (parent: CssRuleContainer): boolean => {
    let didPatchPo = false;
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
      if (!inc(origCss, HAS_TOKEN)) continue;
      const sel = 'selectorText' in rule ? String((rule as CSSStyleRule).selectorText ?? '') : '';
      if (rule.type === 1) {
        const nextCss = rewriteHostHasSelector(origCss);
        if (nextCss !== origCss && !inc(nextCss, HAS_TOKEN)) {
          if (swapRule(parent, i, origCss, nextCss)) {
            if (inc(nextCss, PO_ATTR)) didPatchPo = true;
            continue;
          }
        }
        if (inc(sel, HAS_TOKEN)) {
          try {
            parent[DR](i);
            rulePatches.push({ p: parent, i, c: origCss, r: false });
          } catch {
            continue;
          }
          continue;
        }
      }
      if (isRuleContainer(rule) && rule.cssRules.length > 0 && walkRuleContainer(rule)) {
        didPatchPo = true;
      }
    }
    return didPatchPo;
  };

  const flushPopupOpenHosts = (): void => {
    const sched = getSched();
    if (!sched || pendingPoHosts.size === 0) return;
    sched.schedule({
      id: JOB_PO,
      read: () => {
        const updates: Array<[HTMLElement, boolean]> = [];
        for (const host of pendingPoHosts) {
          if (!isConn(host)) {
            activePoHosts.delete(host);
            continue;
          }
          const open = mt(host, S_PO) || qs(S_PO, host) !== null;
          if (open !== hasFlag(host, PO_ATTR)) updates.push([host, open]);
          else if (!open) activePoHosts.delete(host);
        }
        pendingPoHosts.clear();
        return updates;
      },
      write: (updates) => {
        if (!isGateActive()) return;
        for (const [host, open] of updates) {
          if (!isConn(host)) activePoHosts.delete(host);
          else if (open) {
            setFlag(host, PO_ATTR);
            activePoHosts.add(host);
          } else {
            rmAttr(host, PO_ATTR);
            activePoHosts.delete(host);
          }
        }
      },
    });
  };

  const stampAllPopupOpenHosts = (): void => {
    for (const node of qsa(S_PO)) {
      for (const host of findPopupOpenHosts(node)) pendingPoHosts.add(host);
    }
    flushPopupOpenHosts();
  };

  const patchInlineAlertStyles = (): void => {
    for (const styleEl of qsa<HTMLStyleElement>('style')) {
      if (styleEl.id.startsWith(SLATE_STYLE_PREFIX)) continue;
      const text = styleEl.textContent ?? '';
      if (!inc(text, ALERT_CSS_MARKER) || !inc(text, HAS_TOKEN)) continue;
      if (!inlineAlertPatches.has(styleEl)) inlineAlertPatches.set(styleEl, text);
      const cleaned = rewriteHostHasSelector(text).replace(ALERT_FALLBACK_RE, '');
      if (cleaned !== text) styleEl.textContent = cleaned;
    }
  };

  const syncHostStyles = (forceStampPo = false): void => {
    if (!isGateActive()) return;
    patchInlineAlertStyles();
    let didPatchPo = false;
    const d = doc();
    const styleSheets = d.styleSheets;
    const adoptedSheets = d.adoptedStyleSheets ?? [];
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
        if (walkRuleContainer(sheet)) didPatchPo = true;
        let nextFirst: CSSRule | null = null;
        try {
          nextFirst = sheet.cssRules[0] ?? null;
        } catch {
          nextFirst = null;
        }
        patchedSheets.set(sheet, nextFirst);
      }
    }
    if (forceStampPo || didPatchPo) stampAllPopupOpenHosts();
  };

  const restoreCssPatches = (): void => {
    patchedSheets = new WeakMap<CSSStyleSheet, CSSRule | null>();
    lastSheetCount = -1;
    lastAdoptedCount = -1;
    for (let k = rulePatches.length - 1; k >= 0; k -= 1) {
      const patch = rulePatches[k];
      if (!patch) continue;
      try {
        if (patch.r && patch.i < patch.p.cssRules.length) patch.p[DR](patch.i);
        if (patch.i <= patch.p.cssRules.length) patch.p[IR](patch.c, patch.i);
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
    clearAttrAll(PO_ATTR);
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
      if (!isConn(vp)) {
        io.disconnect();
        unfoldObservers.delete(vp);
      }
    }
  };

  const clearUnfoldObservers = (): void => {
    for (const io of unfoldObservers.values()) io.disconnect();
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
          if (!isOpen()) return;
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
      clearAttrAll(name);
    }
  };

  const scheduleCssSync = (): void => {
    if (isGateActive()) getSched()?.schedule({ id: JOB_CSS, write: () => syncHostStyles(false) });
  };

  const scheduleUnfoldCooldown = (): void => {
    if (wfBatchTimer !== 0 || !isOpen()) return;
    wfBatchTimer = setT(() => {
      wfBatchTimer = 0;
      scheduleUnfold();
    }, WF_BATCH_COOLDOWN_MS);
  };

  const scheduleUnfoldRetry = (delayMs: number): void => {
    if (!isOpen()) return;
    const waitMs = Math.max(16, delayMs);
    const due = dNow() + waitMs;
    if (wfRetryTimer !== 0 && wfRetryDue <= due) return;
    clearWfRetryTimer();
    wfRetryDue = due;
    wfRetryTimer = setT(() => {
      wfRetryTimer = 0;
      wfRetryDue = 0;
      scheduleUnfold();
    }, waitMs);
  };

  const getWfCooldown = (btn: Element, now: number): number => {
    const last = wfLastClick.get(btn);
    return last === undefined ? 0 : Math.max(0, WF_CLICK_COOLDOWN_MS - (now - last));
  };

  const isChatVeilActive = (): boolean =>
    Boolean(isConn(veilHost) && hasFlag(veilHost, VEIL_ATTR)) || hasFlag(docEl(), VEIL_ATTR);

  const scrollQuietLeft = (): number => (isChatVeilActive() ? 0 : scrollQuietUntil - pNow());

  const isNearVp = (btn: Element, vr: DOMRect | null): boolean => {
    if (!vr || vr.height <= 0) return true;
    const anchor = (mt(btn, S_WF) ? cl(btn, REL_DIV_SEL) : null) ?? pe(btn) ?? btn;
    const r = anchor.getBoundingClientRect();
    if (r.width === 0 && r.height === 0 && r.top === 0 && r.bottom === 0) return false;
    return r.bottom >= vr.top - 900 && r.top <= vr.bottom + 900;
  };

  const hasLoadingImg = (vp: Element | null): boolean => {
    if (!vp) return false;
    const vr = vp.getBoundingClientRect();
    for (const img of qsa<HTMLImageElement>('img', vp)) {
      if (img.complete) continue;
      const r = img.getBoundingClientRect();
      if (vr.height <= 0 || (r.bottom >= vr.top - 900 && r.top <= vr.bottom + 900)) return true;
    }
    return false;
  };

  const scanVpBtns = (
    vp: Element,
    noIo: boolean,
    veiled: boolean,
    onExpanded?: (btn: HTMLElement) => void,
    onObserve?: (btn: HTMLElement) => void,
    onEager?: (btn: HTMLElement) => void,
  ): boolean => {
    const all = qsa<HTMLElement>(WF_SEL, vp);
    const len = all.length;
    if (len === 0) return false;
    const tailStart = noIo ? 0 : Math.max(0, len - WF_PRIORITY_TAIL);
    let vr: DOMRect | null | undefined;
    let found = false;
    for (let i = len - 1; i >= 0; i -= 1) {
      const btn = all[i];
      if (!btn) continue;
      const exp = attr(btn, ARIA_EXP);
      if (exp === 'true') {
        onExpanded?.(btn);
        continue;
      }
      if (exp !== 'false' || (wfClickCount.get(btn) ?? 0) >= WF_MAX_CLICKS) continue;
      let eager = noIo || readyUnfoldTriggers.has(btn) || i >= tailStart;
      if (!eager && veiled) {
        if (vr === undefined) vr = vp.getBoundingClientRect();
        eager = isNearVp(btn, vr);
      }
      if (eager) {
        found = true;
        if (onEager) onEager(btn);
        else return true;
      } else if (onObserve && !observedUnfoldBtns.has(btn)) {
        onObserve(btn);
      }
    }
    return found;
  };

  const scheduleUnfold = (): void => {
    const sched = getSched();
    if (!sched || !isOpen()) return;
    const quietRem = scrollQuietLeft();
    if (quietRem > 0) {
      scheduleUnfoldRetry(quietRem + 8);
      return;
    }
    sched.schedule<UnfoldMeasure>({
      id: JOB_UNFOLD,
      read: () => {
        const noIo = !hasIo();
        const veiled = isChatVeilActive();
        const c: HTMLElement[] = [];
        const s: HTMLElement[] = [];
        const o: Array<[Element, HTMLElement]> = [];
        let r = 0;
        const now = dNow();
        const enqueue = (btn: HTMLElement): void => {
          const rem = getWfCooldown(btn, now);
          if (rem > 0) {
            if (r === 0 || rem < r) r = rem;
          } else {
            c.push(btn);
          }
        };
        for (const vp of qsa(S_VP)) {
          scanVpBtns(
            vp,
            noIo,
            veiled,
            (btn) => {
              wfClickCount.delete(btn);
              if (!hasFlag(btn, WF_DONE_ATTR) || hasUnstampedWorkedForBody(btn)) s.push(btn);
            },
            (btn) => o.push([vp, btn]),
            enqueue,
          );
        }
        return { c, s, o, r };
      },
      write: ({ c, s, o, r }) => {
        if (!isOpen()) return;
        if (unfoldObservers.size > 0) pruneUnfoldObservers();
        for (const [vp, btn] of o) {
          if (isConn(vp) && isConn(btn) && !observedUnfoldBtns.has(btn)) {
            const io = getUnfoldObserver(vp);
            if (io) {
              observedUnfoldBtns.add(btn);
              io.observe(btn);
            }
          }
        }
        for (const btn of s) {
          if (isConn(btn) && attr(btn, ARIA_EXP) === 'true') stampWorkedForDone(btn);
        }
        let hasMore = false;
        let retryMs = r;
        let didClick = false;
        if (c.length > 0) {
          const wQuiet = scrollQuietLeft();
          if (wQuiet > 0) {
            retryMs = wQuiet + 4;
          } else {
            const veiled = isChatVeilActive();
            const batchLimit = veiled ? WF_BATCH_LIMIT_VEIL : WF_BATCH_LIMIT_LIVE;
            const sliceBudget = veiled ? WF_SLICE_BUDGET_VEIL_MS : WF_SLICE_BUDGET_MS;
            const now = dNow();
            let clicked = 0;
            const loopStart = pNow();
            for (const btn of c) {
              if (!isConn(btn)) continue;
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
              if ((clicked > 0 && pNow() - loopStart >= sliceBudget) || clicked >= batchLimit) {
                hasMore = true;
                break;
              }
              wfLastClick.set(btn, now);
              wfClickCount.set(btn, attempts + 1);
              clicked += 1;
              selfScrollUntil = pNow() + 80;
              if (isFn(btn.click)) btn.click();
              if (attr(btn, ARIA_EXP) === 'true') {
                stampWorkedForDone(btn);
              } else if (attempts + 1 < WF_MAX_CLICKS && (retryMs === 0 || WF_CLICK_COOLDOWN_MS < retryMs)) {
                retryMs = WF_CLICK_COOLDOWN_MS;
              }
            }
            if (clicked > 0) {
              didClick = true;
              selfScrollUntil = pNow() + 80;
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
        if (veilMaxTimer !== 0 && isChatVeilActive()) {
          if (didClick) {
            veilLastSh = -1;
            scheduleVeilSettle(VEIL_POLL_MS);
          } else if (veilAwaitingContent && hasViewportContent()) {
            scheduleVeilSettle(VEIL_POLL_MS);
          }
        }
      },
    });
  };

  const hasCollapsedWorkedFor = (): boolean => {
    if (!isOpen()) return false;
    const noIo = !hasIo();
    const veiled = isChatVeilActive();
    for (const vp of qsa(S_VP)) {
      if (scanVpBtns(vp, noIo, veiled)) return true;
    }
    return false;
  };

  const syncVeilHost = (): void => {
    const views = qsa(S_CV);
    const next = (views.length === 1 ? views[0] : null) ?? docEl();
    if (veilHost && veilHost !== next) rmAttr(veilHost, VEIL_ATTR);
    veilHost = next;
    setFlag(next, VEIL_ATTR);
    setChatVeiled(true);
  };

  const queryFirstViewportStep = (): Element | null => {
    for (const vp of qsa(S_VP)) {
      const step = qs(CHAT_STEP_SEL, vp);
      if (step) return step;
    }
    return null;
  };

  const hasViewportContent = (): boolean => {
    if (veilPrevStep !== null) {
      if (!isConn(veilPrevStep)) veilPrevStep = null;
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
    veilLastSh = -1;
    veilLastSt = -1;
    veilSettleHits = 0;
    setChatVeiled(false);
    rmAttr(veilHost, VEIL_ATTR);
    veilHost = null;
    clearAttrAll(VEIL_ATTR);
    rmAttr(docEl(), VEIL_ATTR);
  };

  const scheduleVeilSettle = (delayMs: number): void => {
    stopTimer(veilSettleTimer);
    veilSettleTimer = setT(trySettleChatVeil, delayMs);
  };

  const trySettleChatVeil = (): void => {
    veilSettleTimer = 0;
    if (!isGateActive() || !isOpen() || veilMaxTimer === 0) {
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
    const vp = qs(S_VP);
    if (hasLoadingImg(vp)) {
      scheduleVeilSettle(VEIL_POLL_MS);
      return;
    }
    const sh = vp ? vp.scrollHeight : -1;
    const st = vp ? Math.round(vp.scrollTop) : -1;
    if (veilLastSh < 0) {
      veilLastSh = sh;
      veilLastSt = st;
      veilAwaitingContent = false;
      scheduleVeilSettle(VEIL_SETTLE_MS);
      return;
    }
    const tol = isHostStreaming() ? 64 : 8;
    const jumped = Math.abs(sh - veilLastSh) > tol || Math.abs(st - veilLastSt) > tol;
    veilLastSh = sh;
    veilLastSt = st;
    if (jumped && veilSettleHits < 3) {
      veilSettleHits += 1;
      scheduleVeilSettle(VEIL_SETTLE_MS);
      return;
    }
    releaseChatVeil();
  };

  const armChatVeil = (awaitContent = false): void => {
    if (!isGateActive() || !isOpen()) return;
    if (awaitContent) veilAwaitingContent = true;
    veilLastSh = -1;
    veilLastSt = -1;
    veilSettleHits = 0;
    syncVeilHost();
    scheduleUnfold();
    scheduleVeilSettle(veilAwaitingContent ? VEIL_POLL_MS : VEIL_SETTLE_MS);
    stopTimer(veilMaxTimer);
    veilMaxTimer = setT(releaseChatVeil, VEIL_MAX_MS);
  };

  const onChatSwitched = (prevChatId: string | null): boolean => {
    const ao = Boolean(config?.alwaysOpenChat);
    const skipVeil = !veilAwaitingContent && prevChatId === null && isHostStreaming();
    if (!skipVeil && config?.perfGuard && ao) {
      armChatVeil(true);
      return false;
    }
    return ao;
  };

  const handleSidebarPreArm = (event: MouseEvent): void => {
    if (!isGateActive() || !isOpen() || event.button !== 0 || event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = isEl(event.target) ? event.target : null;
    if (!target || cl(target, SIDEBAR_PREARM_EXCLUDE_SEL) !== null) return;
    const row = cl(target, S_ROW);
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
    const { perfGuard: pg, alwaysOpenChat: ao } = config;
    const d = doc();
    let needCss = false;
    let needPo = false;
    let needUnfold = false;
    let needNativeSb = false;
    let needFind = false;
    let needPruneUnfold = false;
    let needSidebarVirt = false;

    if (pg) {
      const adoptedLen = d.adoptedStyleSheets?.length ?? 0;
      if (d.styleSheets.length !== lastSheetCount || adoptedLen !== lastAdoptedCount) needCss = true;
      if (d.body && !hasAttr(d.body, NATIVE_SCROLLBAR_ATTR)) needNativeSb = true;
      if (veilMaxTimer !== 0 && veilHost !== null && !isConn(veilHost)) syncVeilHost();
    }

    for (const record of records) {
      const target = isEl(record.target) ? record.target : pe(record.target);
      const inVp = target !== null && cl(target, S_VP) !== null;
      const { type, attributeName: an, addedNodes: added, removedNodes: removed } = record;

      if (pg && type === 'attributes' && an === 'data-popup-open') {
        if (inVp && target?.closest(S_PR)) continue;
        for (const host of findPopupOpenHosts(target)) {
          pendingPoHosts.add(host);
          needPo = true;
        }
        continue;
      }
      if (type === 'attributes') {
        if (
          target &&
          !inVp &&
          ((an === 'data-cascade-id' && (mt(target, S_ROW) || mt(target, S_CV))) ||
            (an === 'data-selected' && mt(target, S_ROW) && attr(target, 'data-selected') === 'true'))
        ) {
          const prevChatId = lastChatId;
          const nextChatId = getActiveConversationId();
          if (nextChatId && nextChatId !== prevChatId) {
            lastChatId = nextChatId;
            if (onChatSwitched(prevChatId)) needUnfold = true;
          }
        }
        if (ao && (an === ARIA_EXP || an === 'class')) {
          if (target && mt(target, UNFOLD_TRIGGER_SEL) && !target.classList.contains('hidden')) {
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
      if (type === 'childList') {
        const inStreamProse = inVp && target?.closest(S_PR) != null;
        if (unfoldObservers.size > 0 && removed.length > 0) needPruneUnfold = true;
        if (pg && (!inVp || findActive) && (added.length > 0 || removed.length > 0)) needFind = true;
        if (pg && !needSidebarVirt && !inVp && added.length > 0 && !isConn(patchedSidebar?.el)) {
          needSidebarVirt = true;
        }
        if (pg && !needCss) {
          if (record.target === d.head || target?.tagName === 'STYLE') {
            needCss = true;
          } else if (!inVp) {
            for (const node of added) {
              if (
                isEl(node) &&
                (node.tagName === 'STYLE' || node.tagName === 'LINK' || qs('style, link', node) !== null)
              ) {
                needCss = true;
                break;
              }
            }
          }
        }
        if (pg && activePoHosts.size > 0 && removed.length > 0) {
          let hasRemovedEl = false;
          for (const node of removed) {
            if (isEl(node)) {
              hasRemovedEl = true;
              break;
            }
          }
          if (hasRemovedEl) {
            for (const host of activePoHosts) {
              if (!isConn(host) || (target !== null && host.contains(target))) {
                pendingPoHosts.add(host);
                needPo = true;
              }
            }
          }
        }
        if (
          veilPrevStep !== null &&
          inVp &&
          (veilOriginChatId === null || getActiveConversationId() !== veilOriginChatId)
        ) {
          veilPrevStep = null;
          veilOriginChatId = null;
        }
        if (ao && !needUnfold && added.length > 0 && (!inStreamProse || veilAwaitingContent)) {
          const stepSel = veilAwaitingContent ? CHAT_STEP_SEL : `${UNFOLD_TRIGGER_SEL}, ${S_SP}`;
          const isWfHost =
            target !== null && target.classList.contains('relative') && qs(S_WF, target) !== null;
          for (const node of added) {
            if (
              isEl(node) &&
              (mt(node, stepSel) ||
                qs(stepSel, node) !== null ||
                (isWfHost && node.classList.contains('bleed-contain')))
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
      const body = doc().body;
      if (body && !hasAttr(body, NATIVE_SCROLLBAR_ATTR)) scheduleNativeScrollbarSync();
      syncFindBar();
      scheduleCssSync();
      syncSidebarVirtualizer();
    }
    if (CHAT_ROUTE_RE.test(window.location.pathname) || nextChatId !== null) {
      if (prevChatId !== nextChatId && onChatSwitched(prevChatId)) scheduleUnfold();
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
    const sched = getSched();
    for (const job of [JOB_CSS, JOB_PO, JOB_NATIVE_SB]) sched?.cancel(job);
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
    getSched()?.cancel(JOB_UNFOLD);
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

      const d = doc();
      for (const ev of PREARM_EVENTS) d[AE](ev, handleSidebarPreArm, true);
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
      const d = doc();
      for (const ev of PREARM_EVENTS) d[RE](ev, handleSidebarPreArm, true);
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
