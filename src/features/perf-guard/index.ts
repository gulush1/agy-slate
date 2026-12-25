import { getActiveConversationId, HOST_SEL, isHostStreaming } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';

const SLATE_STYLE_PREFIX = 'slate-v2-';
const PO_ATTR = 'data-slate-v2-po';
const PO_CLASS_MARKER = 'has-data-[popup-open]';
const PO_EXTRA_HOST_SEL = `${HOST_SEL.sidebarRow}, [data-testid="project-header-container"]`;
const NATIVE_SCROLLBAR_ATTR = 'data-native-scrollbar';
const NATIVE_SCROLLBAR_SEL = `${HOST_SEL.autoscrollViewport}, ${HOST_SEL.sidebar}`;
const OVERLAY_SCROLLBAR_SEL = '[data-testid="overlay-scrollbar"], [data-overlay-scrollbar-track]';
const STEP_PLAN_CHIP_SEL = '[data-testid="step-plan-chip"]';
const UNFOLD_TRIGGER_SEL = `${HOST_SEL.workedFor}, ${STEP_PLAN_CHIP_SEL}`;
const WF_SEL = `${HOST_SEL.workedFor}:not(.hidden), ${STEP_PLAN_CHIP_SEL}:not(.hidden)`;
const WF_DONE_ATTR = 'data-slate-v2-wf-done';
const WF_BODY_ATTR = 'data-slate-v2-wf-body';
const WF_WRAP_ATTR = 'data-slate-v2-wf-wrap';
const PLAN_CHIP_WRAP_ATTR = 'data-slate-v2-plan-chip-wrap';
const VEIL_ATTR = 'data-slate-v2-chat-veil';
const CHAT_STEP_SEL = `[data-testid="user-input-step"], ${HOST_SEL.agentResponse}, ${HOST_SEL.plannerResponse}, ${HOST_SEL.workedFor}, ${STEP_PLAN_CHIP_SEL}`;
const STREAM_PROSE_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}`;
const SIDEBAR_PREARM_EXCLUDE_SEL =
  '[data-testid="conversation-kebab"], .agy-row-actions, input, textarea, [contenteditable="true"]';

const WF_BATCH_LIMIT_VEIL = 24;
const WF_BATCH_LIMIT_LIVE = 8;
const WF_BATCH_COOLDOWN_MS = 40;
const WF_CLICK_COOLDOWN_MS = 250;
const WF_MAX_CLICKS = 8;
const VEIL_SETTLE_MS = 60;
const VEIL_POLL_MS = 24;
const VEIL_MAX_MS = 420;
const WHEEL_GUARD_MS = 135;
const WHEEL_GUARD_MOVE_PX = 2;

const JOB_CSS = 'perf-guard:css';
const JOB_PO = 'perf-guard:po';
const JOB_UNFOLD = 'perf-guard:unfold';
const JOB_NATIVE_SB = 'perf-guard:native-sb';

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
  nextRetryMs: number;
}

export function rewriteHostHasSelector(css: string): string {
  if (!css || !css.includes(':has(')) {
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

function cleanAlertStyleText(raw: string): string {
  return rewriteHostHasSelector(raw).replace(ALERT_FALLBACK_RE, '');
}

function isSlateOwnedSheet(sheet: CSSStyleSheet): boolean {
  const owner = sheet.ownerNode;
  return owner instanceof Element && owner.id.startsWith(SLATE_STYLE_PREFIX);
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

  let lastSheetCount = -1;
  let lastAdoptedCount = -1;
  let wfBatchTimer = 0;
  let wfRetryTimer = 0;
  let wfRetryDue = 0;
  let veilSettleTimer = 0;
  let veilMaxTimer = 0;
  let veilAwaitingContent = false;
  let veilPrevStep: Element | null = null;
  let veilOriginChatId: string | null = null;
  let lastChatId: string | null = null;
  let wheelGuardListening = false;
  let wheelGuardUntil = 0;
  let wheelGuardX = -9999;
  let wheelGuardY = -9999;

  const pruneDetachedNativeScrollbars = (): void => {
    for (const el of Array.from(stampedNativeScrollbars)) {
      if (!el.isConnected) {
        el.removeAttribute(NATIVE_SCROLLBAR_ATTR);
        stampedNativeScrollbars.delete(el);
      }
    }
  };

  const syncNativeScrollbarsNow = (): void => {
    if (!mounted || !config?.perfGuard) return;
    pruneDetachedNativeScrollbars();
    const nodes = document.querySelectorAll(NATIVE_SCROLLBAR_SEL);
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      if (el && !el.hasAttribute(NATIVE_SCROLLBAR_ATTR)) {
        el.setAttribute(NATIVE_SCROLLBAR_ATTR, '1');
        stampedNativeScrollbars.add(el);
      }
    }
  };

  const scheduleNativeScrollbarSync = (): void => {
    if (!ctx || !mounted || !config?.perfGuard) return;
    ctx.scheduler.schedule<Element[]>({
      id: JOB_NATIVE_SB,
      read: () => {
        const out: Element[] = [];
        const nodes = document.querySelectorAll(NATIVE_SCROLLBAR_SEL);
        for (let i = 0; i < nodes.length; i += 1) {
          const el = nodes[i];
          if (el && !el.hasAttribute(NATIVE_SCROLLBAR_ATTR)) {
            out.push(el);
          }
        }
        return out;
      },
      write: (targets) => {
        if (!mounted || !config?.perfGuard) return;
        pruneDetachedNativeScrollbars();
        for (let i = 0; i < targets.length; i += 1) {
          const el = targets[i];
          if (el && el.isConnected && !el.hasAttribute(NATIVE_SCROLLBAR_ATTR)) {
            el.setAttribute(NATIVE_SCROLLBAR_ATTR, '1');
            stampedNativeScrollbars.add(el);
          }
        }
      },
    });
  };

  const restoreNativeScrollbars = (): void => {
    for (const el of stampedNativeScrollbars) {
      el.removeAttribute(NATIVE_SCROLLBAR_ATTR);
    }
    stampedNativeScrollbars.clear();
  };

  const onWindowWheel = (ev: WheelEvent): void => {
    if (!mounted || !config?.perfGuard) return;
    wheelGuardUntil = performance.now() + WHEEL_GUARD_MS;
    wheelGuardX = ev.clientX;
    wheelGuardY = ev.clientY;
  };

  const onWindowPointerMove = (ev: PointerEvent): void => {
    if (wheelGuardUntil <= 0) return;
    if (
      Math.abs(ev.clientX - wheelGuardX) >= WHEEL_GUARD_MOVE_PX ||
      Math.abs(ev.clientY - wheelGuardY) >= WHEEL_GUARD_MOVE_PX
    ) {
      wheelGuardUntil = 0;
    }
  };

  const onWindowPointerOver = (ev: PointerEvent): void => {
    if (!mounted || !config?.perfGuard || wheelGuardUntil <= 0) return;
    if (performance.now() >= wheelGuardUntil) {
      wheelGuardUntil = 0;
      return;
    }
    if (
      Number.isFinite(wheelGuardX) &&
      (Math.abs(ev.clientX - wheelGuardX) >= WHEEL_GUARD_MOVE_PX ||
        Math.abs(ev.clientY - wheelGuardY) >= WHEEL_GUARD_MOVE_PX)
    ) {
      wheelGuardUntil = 0;
      return;
    }
    const target = ev.target instanceof Element ? ev.target : null;
    if (target && target.closest(OVERLAY_SCROLLBAR_SEL) !== null) return;
    ev.stopImmediatePropagation();
    ev.stopPropagation();
  };

  const bindWheelGuard = (): void => {
    if (wheelGuardListening || typeof window === 'undefined') return;
    wheelGuardListening = true;
    window.addEventListener('wheel', onWindowWheel, { capture: true, passive: true });
    window.addEventListener('pointermove', onWindowPointerMove, { capture: true, passive: true });
    window.addEventListener('pointerover', onWindowPointerOver, true);
  };

  const unbindWheelGuard = (): void => {
    wheelGuardUntil = 0;
    wheelGuardX = -9999;
    wheelGuardY = -9999;
    if (!wheelGuardListening || typeof window === 'undefined') return;
    wheelGuardListening = false;
    window.removeEventListener('wheel', onWindowWheel, true);
    window.removeEventListener('pointermove', onWindowPointerMove, true);
    window.removeEventListener('pointerover', onWindowPointerOver, true);
  };

  const findWorkedForBody = (btn: Element): HTMLElement | null => {
    const host = btn.closest('div.relative');
    return host?.querySelector<HTMLElement>(':scope > div.bleed-contain') ?? null;
  };

  const findUnfoldWrap = (btn: Element): HTMLElement | null => {
    if (btn.matches(HOST_SEL.workedFor)) {
      return btn.closest<HTMLElement>('div.relative');
    }
    const rel = btn.closest<HTMLElement>('div.relative');
    if (rel && rel.querySelector(HOST_SEL.workedFor) !== null) {
      return rel;
    }
    const p = btn.parentElement;
    if (p && p.parentElement && p.parentElement.querySelector(HOST_SEL.stepPlan) !== null) {
      return p.parentElement;
    }
    return rel;
  };

  const findPlanChipWrap = (btn: Element): HTMLElement | null => {
    const p = btn.parentElement;
    if (!p) return null;
    if (btn.matches(STEP_PLAN_CHIP_SEL)) {
      const siblingWf = p.querySelector(HOST_SEL.workedFor);
      if (siblingWf) {
        return siblingWf.getAttribute('aria-expanded') === 'true' ? p : null;
      }
      if (p.children.length === 1) return p;
      return null;
    }
    const siblingChip = p.querySelector(STEP_PLAN_CHIP_SEL);
    if (siblingChip && siblingChip.getAttribute('aria-expanded') === 'true') {
      return p;
    }
    return null;
  };

  const hasUnstampedWorkedForBody = (btn: Element): boolean => {
    if (btn.matches(HOST_SEL.workedFor)) {
      const body = findWorkedForBody(btn);
      if (body !== null && body.getAttribute(WF_BODY_ATTR) !== '1') return true;
    }
    const wrap = findUnfoldWrap(btn);
    if (wrap !== null && wrap.getAttribute(WF_WRAP_ATTR) !== '1') return true;
    const chipWrap = findPlanChipWrap(btn);
    return chipWrap !== null && chipWrap.getAttribute(PLAN_CHIP_WRAP_ATTR) !== '1';
  };

  const stampWorkedForDone = (btn: Element): void => {
    wfClickCount.delete(btn);
    if (btn.getAttribute(WF_DONE_ATTR) !== '1') {
      btn.setAttribute(WF_DONE_ATTR, '1');
    }
    if (btn.matches(HOST_SEL.workedFor)) {
      const body = findWorkedForBody(btn);
      if (body && body.getAttribute(WF_BODY_ATTR) !== '1') {
        body.setAttribute(WF_BODY_ATTR, '1');
      }
    }
    const wrap = findUnfoldWrap(btn);
    if (wrap && wrap.getAttribute(WF_WRAP_ATTR) !== '1') {
      wrap.setAttribute(WF_WRAP_ATTR, '1');
    }
    const chipWrap = findPlanChipWrap(btn);
    if (chipWrap && chipWrap.getAttribute(PLAN_CHIP_WRAP_ATTR) !== '1') {
      chipWrap.setAttribute(PLAN_CHIP_WRAP_ATTR, '1');
    }
  };

  const clearWorkedForBodyOnBtn = (btn: Element): void => {
    const body = findWorkedForBody(btn);
    if (body && body.hasAttribute(WF_BODY_ATTR)) {
      body.removeAttribute(WF_BODY_ATTR);
    }
    const p = btn.parentElement;
    if (p && p.hasAttribute(PLAN_CHIP_WRAP_ATTR)) {
      p.removeAttribute(PLAN_CHIP_WRAP_ATTR);
    }
  };

  const swapRule = (
    parent: CssRuleContainer,
    index: number,
    origCss: string,
    nextCss: string,
  ): boolean => {
    if (!nextCss || nextCss === origCss) {
      return false;
    }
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
      if (!origCss.includes(':has(')) continue;
      const sel =
        'selectorText' in rule ? String((rule as CSSStyleRule).selectorText ?? '') : '';
      if (rule.type === 1) {
        const nextCss = rewriteHostHasSelector(origCss);
        if (nextCss !== origCss && !nextCss.includes(':has(')) {
          if (swapRule(parent, i, origCss, nextCss)) {
            if (nextCss.includes(PO_ATTR)) {
              didPatchPopupOpen = true;
            }
            continue;
          }
        }
        if (sel.includes(':has(')) {
          try {
            parent.deleteRule(i);
            rulePatches.push({ parent, index: i, origCss, replaced: false });
          } catch {
            continue;
          }
          continue;
        }
      }
      if (isRuleContainer(rule) && rule.cssRules.length > 0) {
        if (walkRuleContainer(rule)) {
          didPatchPopupOpen = true;
        }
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
          const open =
            host.matches(HOST_SEL.popupOpen) || host.querySelector(HOST_SEL.popupOpen) !== null;
          const hasAttr = host.getAttribute(PO_ATTR) === '1';
          if (open !== hasAttr) {
            updates.push({ host, open });
          } else if (!open) {
            activePoHosts.delete(host);
          }
        }
        pendingPoHosts.clear();
        return updates;
      },
      write: (updates) => {
        if (!mounted || !config?.perfGuard) return;
        for (const item of updates) {
          if (!item.host.isConnected) {
            activePoHosts.delete(item.host);
            continue;
          }
          if (item.open) {
            if (item.host.getAttribute(PO_ATTR) !== '1') {
              item.host.setAttribute(PO_ATTR, '1');
            }
            activePoHosts.add(item.host);
          } else {
            if (item.host.hasAttribute(PO_ATTR)) {
              item.host.removeAttribute(PO_ATTR);
            }
            activePoHosts.delete(item.host);
          }
        }
      },
    });
  };

  const stampAllPopupOpenHosts = (): void => {
    const nodes = document.querySelectorAll(HOST_SEL.popupOpen);
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;
      for (const host of findPopupOpenHosts(node)) {
        pendingPoHosts.add(host);
      }
    }
    flushPopupOpenHosts();
  };

  const patchInlineAlertStyles = (): void => {
    const styles = document.querySelectorAll('style');
    for (let i = 0; i < styles.length; i += 1) {
      const styleEl = styles[i];
      if (!styleEl || styleEl.id.startsWith(SLATE_STYLE_PREFIX)) continue;
      const text = styleEl.textContent ?? '';
      if (!text.includes(ALERT_CSS_MARKER) || !text.includes(':has(')) continue;
      if (!inlineAlertPatches.has(styleEl)) {
        inlineAlertPatches.set(styleEl, text);
      }
      const cleaned = cleanAlertStyleText(text);
      if (cleaned !== text) {
        styleEl.textContent = cleaned;
      }
    }
  };

  const syncHostStyles = (forceStampPo = false): void => {
    if (!mounted || !config?.perfGuard) return;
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
        if (!sheet || sheet.disabled) continue;
        if (pass === 0 && isSlateOwnedSheet(sheet)) continue;
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        const firstRule = rules[0] ?? null;
        if (rules.length === 0 || patchedSheets.get(sheet) === firstRule) continue;
        if (walkRuleContainer(sheet)) {
          didPatchPopupOpen = true;
        }
        let nextFirst: CSSRule | null = null;
        try {
          nextFirst = sheet.cssRules[0] ?? null;
        } catch {
          nextFirst = null;
        }
        patchedSheets.set(sheet, nextFirst);
      }
    }
    if (forceStampPo || didPatchPopupOpen) {
      stampAllPopupOpenHosts();
    }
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
    const stamped = document.querySelectorAll(`[${PO_ATTR}]`);
    for (let i = 0; i < stamped.length; i += 1) {
      stamped[i]?.removeAttribute(PO_ATTR);
    }
  };

  const clearWfBatchTimer = (): void => {
    if (wfBatchTimer !== 0) {
      window.clearTimeout(wfBatchTimer);
      wfBatchTimer = 0;
    }
  };

  const clearWfRetryTimer = (): void => {
    if (wfRetryTimer !== 0) {
      window.clearTimeout(wfRetryTimer);
      wfRetryTimer = 0;
    }
    wfRetryDue = 0;
  };

  const clearWfAttrs = (): void => {
    clearWfBatchTimer();
    clearWfRetryTimer();
    wfLastClick = new WeakMap<Element, number>();
    wfClickCount = new WeakMap<Element, number>();
    for (const attr of [WF_DONE_ATTR, WF_BODY_ATTR, WF_WRAP_ATTR, PLAN_CHIP_WRAP_ATTR]) {
      document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
    }
  };

  const scheduleCssSync = (): void => {
    if (!ctx || !mounted || !config?.perfGuard) return;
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

  const scheduleUnfold = (): void => {
    if (!ctx || !mounted || !config?.alwaysOpenChat) return;
    ctx.scheduler.schedule<UnfoldMeasure>({
      id: JOB_UNFOLD,
      read: () => {
        const viewports = document.querySelectorAll(HOST_SEL.autoscrollViewport);
        const candidates: HTMLElement[] = [];
        const toStamp: HTMLElement[] = [];
        let nextRetryMs = 0;
        const now = Date.now();
        for (let v = 0; v < viewports.length; v += 1) {
          const vp = viewports[v];
          if (!vp) continue;
          const nodes = vp.querySelectorAll<HTMLElement>(WF_SEL);
          for (let i = 0; i < nodes.length; i += 1) {
            const btn = nodes[i];
            if (!btn) continue;
            const expanded = btn.getAttribute('aria-expanded');
            if (expanded === 'true') {
              wfClickCount.delete(btn);
              if (btn.getAttribute(WF_DONE_ATTR) !== '1' || hasUnstampedWorkedForBody(btn)) {
                toStamp.push(btn);
              }
              continue;
            }
            if (expanded !== 'false') continue;
            if ((wfClickCount.get(btn) ?? 0) >= WF_MAX_CLICKS) continue;
            const last = wfLastClick.get(btn);
            if (last !== undefined) {
              const elapsed = now - last;
              if (elapsed < WF_CLICK_COOLDOWN_MS) {
                const rem = WF_CLICK_COOLDOWN_MS - elapsed;
                if (nextRetryMs === 0 || rem < nextRetryMs) {
                  nextRetryMs = rem;
                }
                continue;
              }
            }
            candidates.push(btn);
          }
        }
        return { candidates, toStamp, nextRetryMs };
      },
      write: ({ candidates, toStamp, nextRetryMs }) => {
        if (!mounted || !config?.alwaysOpenChat) return;
        for (const btn of toStamp) {
          if (btn.isConnected && btn.getAttribute('aria-expanded') === 'true') {
            stampWorkedForDone(btn);
          }
        }
        let hasMore = false;
        let retryMs = nextRetryMs;
        if (candidates.length > 0) {
          const batchLimit = isChatVeilActive() ? WF_BATCH_LIMIT_VEIL : WF_BATCH_LIMIT_LIVE;
          const now = Date.now();
          let clicked = 0;
          for (let i = 0; i < candidates.length; i += 1) {
            const btn = candidates[i];
            if (!btn || !btn.isConnected) continue;
            const expanded = btn.getAttribute('aria-expanded');
            if (expanded === 'true') {
              stampWorkedForDone(btn);
              continue;
            }
            if (expanded !== 'false') continue;
            if (btn.hasAttribute(WF_DONE_ATTR)) {
              btn.removeAttribute(WF_DONE_ATTR);
            }
            const attempts = wfClickCount.get(btn) ?? 0;
            if (attempts >= WF_MAX_CLICKS) continue;
            const last = wfLastClick.get(btn);
            if (last !== undefined) {
              const elapsed = now - last;
              if (elapsed < WF_CLICK_COOLDOWN_MS) {
                const rem = WF_CLICK_COOLDOWN_MS - elapsed;
                if (retryMs === 0 || rem < retryMs) {
                  retryMs = rem;
                }
                continue;
              }
            }
            if (clicked >= batchLimit) {
              hasMore = true;
              break;
            }
            wfLastClick.set(btn, now);
            wfClickCount.set(btn, attempts + 1);
            clicked += 1;
            if (typeof btn.click === 'function') {
              btn.click();
            }
            if (btn.getAttribute('aria-expanded') === 'true') {
              stampWorkedForDone(btn);
            } else if (attempts + 1 < WF_MAX_CLICKS) {
              if (retryMs === 0 || WF_CLICK_COOLDOWN_MS < retryMs) {
                retryMs = WF_CLICK_COOLDOWN_MS;
              }
            }
          }
        }
        if (retryMs > 0) {
          scheduleUnfoldRetry(retryMs + 4);
        }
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
    const viewports = document.querySelectorAll(HOST_SEL.autoscrollViewport);
    for (let v = 0; v < viewports.length; v += 1) {
      const vp = viewports[v];
      if (!vp) continue;
      const collapsed = vp.querySelectorAll(`${WF_SEL}[aria-expanded="false"]`);
      for (let i = 0; i < collapsed.length; i += 1) {
        const btn = collapsed[i];
        if (btn && (wfClickCount.get(btn) ?? 0) < WF_MAX_CLICKS) {
          return true;
        }
      }
    }
    return false;
  };

  const isChatVeilActive = (): boolean =>
    document.documentElement.getAttribute(VEIL_ATTR) === '1';

  const queryFirstViewportStep = (): Element | null => {
    const viewports = document.querySelectorAll(HOST_SEL.autoscrollViewport);
    for (let v = 0; v < viewports.length; v += 1) {
      const step = viewports[v]?.querySelector(CHAT_STEP_SEL) ?? null;
      if (step) return step;
    }
    return null;
  };

  const hasViewportContent = (): boolean => {
    if (veilPrevStep !== null) {
      if (!veilPrevStep.isConnected) {
        veilPrevStep = null;
      } else {
        return false;
      }
    }
    return queryFirstViewportStep() !== null;
  };

  const releaseChatVeil = (): void => {
    if (veilSettleTimer !== 0) {
      window.clearTimeout(veilSettleTimer);
      veilSettleTimer = 0;
    }
    if (veilMaxTimer !== 0) {
      window.clearTimeout(veilMaxTimer);
      veilMaxTimer = 0;
    }
    veilAwaitingContent = false;
    veilPrevStep = null;
    veilOriginChatId = null;
    document.documentElement.removeAttribute(VEIL_ATTR);
  };

  const scheduleVeilSettle = (delayMs: number): void => {
    if (veilSettleTimer !== 0) {
      window.clearTimeout(veilSettleTimer);
    }
    veilSettleTimer = window.setTimeout(trySettleChatVeil, delayMs);
  };

  const trySettleChatVeil = (): void => {
    veilSettleTimer = 0;
    if (!mounted || !config?.perfGuard || !config.alwaysOpenChat || veilMaxTimer === 0) {
      releaseChatVeil();
      return;
    }
    if (veilAwaitingContent) {
      if (!hasViewportContent()) {
        scheduleVeilSettle(VEIL_POLL_MS);
        return;
      }
      if (hasCollapsedWorkedFor()) {
        scheduleUnfold();
        scheduleVeilSettle(VEIL_POLL_MS);
        return;
      }
      veilAwaitingContent = false;
      scheduleVeilSettle(VEIL_SETTLE_MS);
      return;
    }
    if (hasCollapsedWorkedFor()) {
      scheduleUnfold();
      scheduleVeilSettle(VEIL_POLL_MS);
      return;
    }
    releaseChatVeil();
  };

  const armChatVeil = (awaitContent = false): void => {
    if (!mounted || !config?.perfGuard || !config.alwaysOpenChat) return;
    if (awaitContent) {
      veilAwaitingContent = true;
    }
    if (!isChatVeilActive()) {
      document.documentElement.setAttribute(VEIL_ATTR, '1');
    }
    scheduleUnfold();
    scheduleVeilSettle(veilAwaitingContent ? VEIL_POLL_MS : VEIL_SETTLE_MS);
    if (veilMaxTimer !== 0) {
      window.clearTimeout(veilMaxTimer);
    }
    veilMaxTimer = window.setTimeout(releaseChatVeil, VEIL_MAX_MS);
  };

  const handleSidebarPreArm = (event: MouseEvent): void => {
    if (!mounted || !config?.perfGuard || !config.alwaysOpenChat) return;
    if (event.button !== 0 || event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest(SIDEBAR_PREARM_EXCLUDE_SEL) !== null) return;
    const row = target.closest(HOST_SEL.sidebarRow);
    if (!row || row.getAttribute('data-selected') === 'true') return;
    const rowCid = row.getAttribute('data-cascade-id');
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

    if (config.perfGuard) {
      const adoptedLen = document.adoptedStyleSheets?.length ?? 0;
      if (document.styleSheets.length !== lastSheetCount || adoptedLen !== lastAdoptedCount) {
        needCss = true;
      }
    }

    for (let i = 0; i < records.length; i += 1) {
      const record = records[i];
      if (!record) continue;
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      const vpAncestor = target ? target.closest(HOST_SEL.autoscrollViewport) : null;
      const inViewport = vpAncestor !== null;

      if (config.perfGuard && record.type === 'attributes' && record.attributeName === 'data-popup-open') {
        if (inViewport && target && target.closest(STREAM_PROSE_SEL) !== null) {
          continue;
        }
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
              target.getAttribute('data-selected') === 'true'))
        ) {
          const prevChatId = lastChatId;
          const nextChatId = getActiveConversationId();
          if (nextChatId && nextChatId !== prevChatId) {
            lastChatId = nextChatId;
            const skipVeil = !veilAwaitingContent && prevChatId === null && isHostStreaming();
            if (!skipVeil && config.perfGuard && config.alwaysOpenChat) {
              armChatVeil(true);
            } else if (config.alwaysOpenChat) {
              needUnfold = true;
            }
          }
        }
      }
      if (
        config.alwaysOpenChat &&
        record.type === 'attributes' &&
        (record.attributeName === 'aria-expanded' || record.attributeName === 'class')
      ) {
        if (target && target.matches(UNFOLD_TRIGGER_SEL)) {
          if (target.classList.contains('hidden')) continue;
          const expanded = target.getAttribute('aria-expanded');
          if (expanded === 'true') {
            stampWorkedForDone(target);
          } else if (expanded === 'false') {
            target.removeAttribute(WF_DONE_ATTR);
            clearWorkedForBodyOnBtn(target);
            if ((wfClickCount.get(target) ?? 0) < WF_MAX_CLICKS) {
              needUnfold = true;
            }
          }
        }
        continue;
      }
      if (record.type === 'childList') {
        const inStreamProse = inViewport && target !== null && target.closest(STREAM_PROSE_SEL) !== null;

        if (config.perfGuard && !needNativeSb && record.addedNodes.length > 0) {
          if (vpAncestor && !vpAncestor.hasAttribute(NATIVE_SCROLLBAR_ATTR)) {
            needNativeSb = true;
          } else if (!inViewport) {
            for (let j = 0; j < record.addedNodes.length; j += 1) {
              const node = record.addedNodes[j];
              if (
                node instanceof Element &&
                (node.matches(NATIVE_SCROLLBAR_SEL) || node.querySelector(NATIVE_SCROLLBAR_SEL) !== null)
              ) {
                needNativeSb = true;
                break;
              }
            }
          }
        }

        if (config.perfGuard && !needCss) {
          if (record.target === document.head || (target && target.tagName === 'STYLE')) {
            needCss = true;
          } else if (!inViewport) {
            for (let j = 0; j < record.addedNodes.length; j += 1) {
              const node = record.addedNodes[j];
              if (
                node instanceof Element &&
                (node.tagName === 'STYLE' ||
                  node.tagName === 'LINK' ||
                  node.querySelector('style, link') !== null)
              ) {
                needCss = true;
                break;
              }
            }
          }
        }

        if (config.perfGuard && activePoHosts.size > 0 && record.removedNodes.length > 0) {
          let hasRemovedElement = false;
          for (let j = 0; j < record.removedNodes.length; j += 1) {
            if (record.removedNodes[j] instanceof Element) {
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
            target.querySelector(HOST_SEL.workedFor) !== null;
          for (let j = 0; j < record.addedNodes.length; j += 1) {
            const node = record.addedNodes[j];
            if (!(node instanceof Element)) continue;
            if (
              node.matches(stepSel) ||
              node.querySelector(stepSel) !== null ||
              (isWorkedForHost && node.classList.contains('bleed-contain'))
            ) {
              needUnfold = true;
              break;
            }
          }
        }
      }
    }

    if (needNativeSb) scheduleNativeScrollbarSync();
    if (needCss) scheduleCssSync();
    if (needPo) flushPopupOpenHosts();
    if (needUnfold) scheduleUnfold();
  };

  const handleRouteChange = (): void => {
    if (!mounted || !config) return;
    const prevChatId = lastChatId;
    const nextChatId = getActiveConversationId();
    lastChatId = nextChatId;
    if (config.perfGuard) {
      scheduleNativeScrollbarSync();
      scheduleCssSync();
    }
    if (CHAT_ROUTE_RE.test(window.location.pathname) || nextChatId !== null) {
      if (prevChatId !== nextChatId) {
        const skipVeil = !veilAwaitingContent && prevChatId === null && isHostStreaming();
        if (!skipVeil && config.perfGuard && config.alwaysOpenChat) {
          armChatVeil(true);
        } else if (config.alwaysOpenChat) {
          scheduleUnfold();
        }
      }
    } else {
      releaseChatVeil();
    }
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

      if (config.perfGuard) {
        syncNativeScrollbarsNow();
        bindWheelGuard();
        syncHostStyles(true);
      }
      if (config.alwaysOpenChat) {
        scheduleUnfold();
      }

      document.addEventListener('pointerdown', handleSidebarPreArm, true);
      document.addEventListener('click', handleSidebarPreArm, true);
      unsubMutation = nextCtx.scheduler.onMutation('perf-guard:mut', handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange('perf-guard:route', handleRouteChange);
    },

    update(nextConfig: SlateConfig): void {
      const prev = config;
      config = nextConfig;
      if (!mounted || !prev) return;

      if (!prev.perfGuard && nextConfig.perfGuard) {
        syncNativeScrollbarsNow();
        bindWheelGuard();
        syncHostStyles(true);
      } else if (prev.perfGuard && !nextConfig.perfGuard) {
        ctx?.scheduler.cancel(JOB_CSS);
        ctx?.scheduler.cancel(JOB_PO);
        ctx?.scheduler.cancel(JOB_NATIVE_SB);
        unbindWheelGuard();
        releaseChatVeil();
        restoreCssPatches();
        restoreNativeScrollbars();
      }

      if (!prev.alwaysOpenChat && nextConfig.alwaysOpenChat) {
        scheduleUnfold();
      } else if (prev.alwaysOpenChat && !nextConfig.alwaysOpenChat) {
        ctx?.scheduler.cancel(JOB_UNFOLD);
        releaseChatVeil();
        clearWfAttrs();
      }
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      document.removeEventListener('pointerdown', handleSidebarPreArm, true);
      document.removeEventListener('click', handleSidebarPreArm, true);
      unbindWheelGuard();
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      ctx?.scheduler.cancel(JOB_CSS);
      ctx?.scheduler.cancel(JOB_PO);
      ctx?.scheduler.cancel(JOB_UNFOLD);
      ctx?.scheduler.cancel(JOB_NATIVE_SB);
      releaseChatVeil();
      restoreCssPatches();
      restoreNativeScrollbars();
      clearWfAttrs();
      lastChatId = null;
      ctx = null;
      config = null;
    },
  };
}
