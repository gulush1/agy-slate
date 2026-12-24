import { getActiveConversationId, HOST_SEL, isHostStreaming } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';

const SLATE_STYLE_PREFIX = 'slate-v2-';
const PO_ATTR = 'data-slate-v2-po';
const PO_CLASS_MARKER = 'has-data-[popup-open]';
const WF_SEL = `${HOST_SEL.workedFor}:not(.hidden)`;
const WF_DONE_ATTR = 'data-slate-v2-wf-done';
const VEIL_ATTR = 'data-slate-v2-chat-veil';

const WF_BATCH_LIMIT = 32;
const WF_BATCH_COOLDOWN_MS = 40;
const WF_CLICK_COOLDOWN_MS = 1500;
const WF_MAX_CLICKS = 3;
const VEIL_SETTLE_MS = 80;
const VEIL_MAX_MS = 280;

const JOB_CSS = 'perf-guard:css';
const JOB_PO = 'perf-guard:po';
const JOB_UNFOLD = 'perf-guard:unfold';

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
  let cur: HTMLElement | null = el ? el.parentElement : null;
  while (cur) {
    if (typeof cur.className === 'string' && cur.className.includes(PO_CLASS_MARKER)) {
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
  let wfLastClick = new WeakMap<Element, number>();
  let wfClickCount = new WeakMap<Element, number>();

  let lastSheetCount = -1;
  let lastAdoptedCount = -1;
  let wfBatchTimer = 0;
  let veilSettleTimer = 0;
  let veilMaxTimer = 0;
  let lastChatId: string | null = null;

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
          const open = host.querySelector(HOST_SEL.popupOpen) !== null;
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

  const clearWfAttrs = (): void => {
    clearWfBatchTimer();
    wfLastClick = new WeakMap<Element, number>();
    wfClickCount = new WeakMap<Element, number>();
    const marked = document.querySelectorAll(`[${WF_DONE_ATTR}]`);
    for (let i = 0; i < marked.length; i += 1) {
      marked[i]?.removeAttribute(WF_DONE_ATTR);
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

  const scheduleUnfold = (): void => {
    if (!ctx || !mounted || !config?.alwaysOpenChat) return;
    ctx.scheduler.schedule<UnfoldMeasure>({
      id: JOB_UNFOLD,
      read: () => {
        const viewports = document.querySelectorAll(HOST_SEL.autoscrollViewport);
        const candidates: HTMLElement[] = [];
        const toStamp: HTMLElement[] = [];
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
              if (btn.getAttribute(WF_DONE_ATTR) !== '1') {
                toStamp.push(btn);
              }
              continue;
            }
            if (expanded !== 'false') continue;
            if ((wfClickCount.get(btn) ?? 0) >= WF_MAX_CLICKS) continue;
            const last = wfLastClick.get(btn) ?? 0;
            if (now - last < WF_CLICK_COOLDOWN_MS) continue;
            candidates.push(btn);
          }
        }
        return { candidates, toStamp };
      },
      write: ({ candidates, toStamp }) => {
        if (!mounted || !config?.alwaysOpenChat) return;
        for (const btn of toStamp) {
          if (btn.isConnected && btn.getAttribute('aria-expanded') === 'true') {
            wfClickCount.delete(btn);
            btn.setAttribute(WF_DONE_ATTR, '1');
          }
        }
        if (candidates.length === 0) return;
        const now = Date.now();
        let clicked = 0;
        let hasMore = false;
        for (let i = 0; i < candidates.length; i += 1) {
          const btn = candidates[i];
          if (!btn || !btn.isConnected) continue;
          const expanded = btn.getAttribute('aria-expanded');
          if (expanded === 'true') {
            wfClickCount.delete(btn);
            btn.setAttribute(WF_DONE_ATTR, '1');
            continue;
          }
          if (expanded !== 'false') continue;
          if (btn.hasAttribute(WF_DONE_ATTR)) {
            btn.removeAttribute(WF_DONE_ATTR);
          }
          const attempts = wfClickCount.get(btn) ?? 0;
          if (attempts >= WF_MAX_CLICKS) continue;
          const last = wfLastClick.get(btn) ?? 0;
          if (now - last < WF_CLICK_COOLDOWN_MS) continue;
          if (clicked >= WF_BATCH_LIMIT) {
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
            wfClickCount.delete(btn);
            btn.setAttribute(WF_DONE_ATTR, '1');
          }
        }
        if (hasMore) {
          scheduleUnfoldCooldown();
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

  const releaseChatVeil = (): void => {
    if (veilSettleTimer !== 0) {
      window.clearTimeout(veilSettleTimer);
      veilSettleTimer = 0;
    }
    if (veilMaxTimer !== 0) {
      window.clearTimeout(veilMaxTimer);
      veilMaxTimer = 0;
    }
    document.documentElement.removeAttribute(VEIL_ATTR);
  };

  const trySettleChatVeil = (): void => {
    veilSettleTimer = 0;
    if (!mounted || !config?.perfGuard || !config.alwaysOpenChat) {
      releaseChatVeil();
      return;
    }
    if (veilMaxTimer !== 0 && hasCollapsedWorkedFor()) {
      scheduleUnfold();
      veilSettleTimer = window.setTimeout(trySettleChatVeil, WF_BATCH_COOLDOWN_MS);
      return;
    }
    releaseChatVeil();
  };

  const armChatVeil = (): void => {
    if (!mounted || !config?.perfGuard || !config.alwaysOpenChat) return;
    if (document.documentElement.getAttribute(VEIL_ATTR) !== '1') {
      document.documentElement.setAttribute(VEIL_ATTR, '1');
    }
    scheduleUnfold();
    if (veilSettleTimer !== 0) {
      window.clearTimeout(veilSettleTimer);
    }
    veilSettleTimer = window.setTimeout(trySettleChatVeil, VEIL_SETTLE_MS);
    if (veilMaxTimer !== 0) {
      window.clearTimeout(veilMaxTimer);
    }
    veilMaxTimer = window.setTimeout(releaseChatVeil, VEIL_MAX_MS);
  };

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted || !config) return;
    let needCss = false;
    let needPo = false;
    let needUnfold = false;

    if (config.perfGuard) {
      const adoptedLen = document.adoptedStyleSheets?.length ?? 0;
      if (document.styleSheets.length !== lastSheetCount || adoptedLen !== lastAdoptedCount) {
        needCss = true;
      }
    }

    for (let i = 0; i < records.length; i += 1) {
      const record = records[i];
      if (!record) continue;
      if (config.perfGuard && record.type === 'attributes' && record.attributeName === 'data-popup-open') {
        const target = record.target instanceof Element ? record.target : null;
        for (const host of findPopupOpenHosts(target)) {
          pendingPoHosts.add(host);
          needPo = true;
        }
        continue;
      }
      if (record.type === 'attributes') {
        const target = record.target instanceof Element ? record.target : null;
        if (
          target &&
          target.closest(HOST_SEL.autoscrollViewport) === null &&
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
            const skipVeil = prevChatId === null && isHostStreaming();
            if (!skipVeil && config.perfGuard && config.alwaysOpenChat) {
              armChatVeil();
            } else if (config.alwaysOpenChat) {
              needUnfold = true;
            }
          }
        }
      }
      if (config.alwaysOpenChat && record.type === 'attributes' && record.attributeName === 'aria-expanded') {
        const target = record.target instanceof Element ? record.target : null;
        if (target && target.matches(HOST_SEL.workedFor)) {
          const expanded = target.getAttribute('aria-expanded');
          if (expanded === 'true') {
            wfClickCount.delete(target);
            target.setAttribute(WF_DONE_ATTR, '1');
          } else if (expanded === 'false') {
            target.removeAttribute(WF_DONE_ATTR);
            if ((wfClickCount.get(target) ?? 0) < WF_MAX_CLICKS) {
              needUnfold = true;
            }
          }
        }
        continue;
      }
      if (record.type === 'childList') {
        if (config.perfGuard && !needCss) {
          if (record.target === document.head) {
            needCss = true;
          } else {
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
        if (config.perfGuard && !needPo && activePoHosts.size > 0 && record.removedNodes.length > 0) {
          for (let j = 0; j < record.removedNodes.length; j += 1) {
            if (record.removedNodes[j] instanceof Element) {
              for (const host of activePoHosts) {
                pendingPoHosts.add(host);
              }
              needPo = true;
              break;
            }
          }
        }
        if (config.alwaysOpenChat && !needUnfold && record.addedNodes.length > 0) {
          for (let j = 0; j < record.addedNodes.length; j += 1) {
            const node = record.addedNodes[j];
            if (
              node instanceof Element &&
              (node.matches(HOST_SEL.workedFor) || node.querySelector(HOST_SEL.workedFor) !== null)
            ) {
              needUnfold = true;
              break;
            }
          }
        }
      }
    }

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
      scheduleCssSync();
    }
    if (CHAT_ROUTE_RE.test(window.location.pathname) || nextChatId !== null) {
      if (prevChatId !== nextChatId) {
        const skipVeil = prevChatId === null && isHostStreaming();
        if (!skipVeil && config.perfGuard && config.alwaysOpenChat) {
          armChatVeil();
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
        syncHostStyles(true);
      }
      if (config.alwaysOpenChat) {
        scheduleUnfold();
      }

      unsubMutation = nextCtx.scheduler.onMutation('perf-guard:mut', handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange('perf-guard:route', handleRouteChange);
    },

    update(nextConfig: SlateConfig): void {
      const prev = config;
      config = nextConfig;
      if (!mounted || !prev) return;

      if (!prev.perfGuard && nextConfig.perfGuard) {
        syncHostStyles(true);
      } else if (prev.perfGuard && !nextConfig.perfGuard) {
        ctx?.scheduler.cancel(JOB_CSS);
        ctx?.scheduler.cancel(JOB_PO);
        releaseChatVeil();
        restoreCssPatches();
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
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      ctx?.scheduler.cancel(JOB_CSS);
      ctx?.scheduler.cancel(JOB_PO);
      ctx?.scheduler.cancel(JOB_UNFOLD);
      releaseChatVeil();
      restoreCssPatches();
      clearWfAttrs();
      lastChatId = null;
      ctx = null;
      config = null;
    },
  };
}
