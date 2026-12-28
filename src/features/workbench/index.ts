import { HOST_SEL, RUNNING_STATUS_SEL, isHostStreaming } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { CornerStyle, DensityScale, SlateConfig } from '../../shared/config';
import type { ResolvedLang } from '../../shared/i18n';
import { t } from '../../shared/i18n';

const JOB_SIDECAR = 'workbench:sidecar';
const JOB_CODE = 'workbench:code';
const JOB_PERMS = 'workbench:perms';
const JOB_FORK = 'workbench:fork';
const MUTATION_ID = 'workbench:mut';
const ROUTE_ID = 'workbench:route';

const SIDECAR_IFRAME_SEL =
  'iframe[data-testid="sidecar-iframe"], [data-testid="sidecar-iframe-slot"] iframe';
const CODE_SCOPE_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}, [data-testid="artifact-view"]`;
const STREAM_CODE_SCOPE_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}`;
const CODE_FOLD_BTN_CLASS = 'sv2-code-fold-btn';
const ATTR_CODE_STICKY = 'data-slate-v2-code-sticky';
const ATTR_CODE_FOLDED = 'data-slate-v2-code-folded';
const ATTR_SONAR = 'data-slate-v2-sonar';
const ATTR_QUEUED_ACT = 'data-slate-v2-queued-act';
const ATTR_PERM_SELECTED = 'data-slate-v2-perm-selected';
const ATTR_HIDE_SEP = 'data-slate-v2-hide-sep';
const ATTR_EFFORT = 'data-slate-v2-effort';
const MODEL_VIEW_USAGE_SEL = '[data-testid="model-selector-view-usage"]';
const MODEL_TRIGGER_EFFORT_SPAN_SEL =
  '[data-testid="model-selector-trigger"] [data-testid="model-selector-trigger-label"] > span';
const MODEL_POPUP_CLICK_SEL =
  '[data-testid="model-selector-panel"], [data-testid="context-menu-submenu-popup"], [role="menu"], [role="listbox"]';
const EFFORT_XHIGH_RE = /^(?:extra\s+high|xhigh|max)$/;
const EFFORT_HIGH_RE = /^high$/;
const EFFORT_MED_RE = /^medium$/;
const EFFORT_LOW_RE = /^(?:low|minimal)$/;
const PERM_OPTION_SEL = '[data-testid^="permissions-preset-option-"]';
const TURN_PRIMARY_SEL = '[data-testid="user-input-step"]';
const SCROLL_BOTTOM_SEL = '.agy-scroll-bottom';
const QUEUED_BTN_SEL = '[data-testid="queued-messages-card"] button';
const FORK_BANNER_SEL =
  'div.relative.self-stretch.flex-grow.basis-0.min-h-0 > div.w-full.bg-background.border-b.border-border, [data-testid="fork-banner-deleted-parent"]';
const FORK_PILL_CLASS = 'sv2-fork-pill';
const ATTR_FORK_HIDDEN = 'data-slate-v2-fork-hidden';
const TITLEBAR_HOST_SEL =
  '[class*="@container/titlebar"] > .agy-layout-vars:not([data-testid="pane-titlebar-toolbar"])';
const SVG_NS = 'http://www.w3.org/2000/svg';

const MIN_FOLD_LINES = 48;
const CODE_STREAM_THROTTLE_MS = 420;
const DOM_STREAMING_SEL = `${HOST_SEL.inputCancelButton}:not([hidden]), ${HOST_SEL.stopButton}:not([hidden]), ${HOST_SEL.conversationView} ${RUNNING_STATUS_SEL}, ${HOST_SEL.sidebarRow}[data-selected="true"] ${RUNNING_STATUS_SEL}`;
const SONAR_DURATION_MS = 700;
const QUEUED_FLASH_MS = 220;
const GLIDE_DURATION_MS = 140;
const GLIDE_JUMP_FACTOR = 2.2;
const GLIDE_LAND_OFFSET_FACTOR = 1.1;
const GLIDE_ABORT_EVENTS = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;

const SIDECAR_CSS_VARS: readonly string[] =
  '--background,--content,--shell,--body-background,--sidebar,--sidebar-muted,--sidebar-secondary,--card,--card-border,--border,--secondary,--secondary-foreground,--muted,--muted-foreground,--foreground,--placeholder,--primary,--primary-foreground,--accent,--link,--error,--warning,--success,--scrim,--font-sans,--sl-r-sm,--sl-r-md,--sl-r-lg,--sl-r-xl,--sl-s-1,--sl-s-2,--sl-s-3'.split(
    ',',
  );

interface CodeFoldCandidate {
  pre: HTMLElement;
  card: HTMLElement;
  header: HTMLElement;
  lineCount: number;
}

interface FoldRecord {
  btn: HTMLButtonElement;
  card: HTMLElement;
  header: HTMLElement;
  lineCount: number;
}

interface SidecarSnapshot {
  iframes: HTMLIFrameElement[];
  isLight: boolean;
  cssVariables: Record<string, string>;
  sig: string;
}

interface EffortWrite {
  el: HTMLElement;
  tone: string;
}

interface PermsSyncPlan {
  sepToClear: HTMLElement[];
  sepToSet: HTMLElement[];
  effortToClear: HTMLElement[];
  effortToSet: EffortWrite[];
  permToClear: HTMLElement[];
  permToSet: HTMLElement[];
}

function foldLabel(lang: ResolvedLang, expanded: boolean, lineCount: number): string {
  return t(lang, expanded ? 'wb.fold' : 'wb.expand', { n: lineCount });
}

function resolveSidecarTargetOrigin(iframe: HTMLIFrameElement): string | null {
  const raw = (iframe.getAttribute('src') ?? iframe.src ?? '').trim();
  if (!raw) return null;
  try {
    const u = new URL(raw, location.href);
    if (u.protocol === 'plugin:' || u.protocol === 'vscode-webview:') {
      return '*';
    }
    if (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
    ) {
      return u.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : document.activeElement;
  if (!(el instanceof Element)) return false;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    return true;
  }
  return el.closest('[contenteditable="true"], [contenteditable=""], .monaco-editor') !== null;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function findCodeParts(pre: HTMLElement): { card: HTMLElement; header: HTMLElement; body: HTMLElement } | null {
  const card = pre.querySelector<HTMLElement>(':scope > div');
  if (!card || card.children.length < 2) return null;
  const header = card.firstElementChild;
  const body = header?.nextElementSibling ?? null;
  if (!(header instanceof HTMLElement) || !(body instanceof HTMLElement)) return null;
  const isHeader =
    header.classList.contains('border-b') ||
    (header.classList.contains('justify-between') && header.querySelector('button') !== null);
  if (!isHeader) return null;
  return { card, header, body };
}

function countCodeLines(body: HTMLElement): number {
  const lines = body.querySelectorAll('.code-line');
  if (lines.length > 0) return lines.length;
  const text = body.textContent ?? '';
  if (!text) return 0;
  let count = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) count += 1;
  }
  if (text.endsWith('\n')) count -= 1;
  return count;
}

function findStreamingTailPre(): HTMLElement | null {
  const root = document.querySelector(HOST_SEL.conversationView) ?? document;
  const containers = root.querySelectorAll<HTMLElement>(STREAM_CODE_SCOPE_SEL);
  const lastContainer = containers[containers.length - 1];
  if (!lastContainer) return null;
  const pres = lastContainer.querySelectorAll<HTMLElement>('pre');
  return pres[pres.length - 1] ?? null;
}

function isOnlyOwnWorkbenchNodes(nodes: NodeList): boolean {
  if (nodes.length === 0) return false;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (
      !(n instanceof Element) ||
      (!n.classList.contains(CODE_FOLD_BTN_CLASS) && !n.classList.contains(FORK_PILL_CLASS))
    ) {
      return false;
    }
  }
  return true;
}

function createForkSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const circles: ReadonlyArray<readonly [string, string]> = [
    ['12', '18'],
    ['6', '6'],
    ['18', '6'],
  ];
  for (let i = 0; i < circles.length; i += 1) {
    const pair = circles[i];
    if (!pair) continue;
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', pair[0]);
    c.setAttribute('cy', pair[1]);
    c.setAttribute('r', '3');
    svg.appendChild(c);
  }
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9m6 3v3');
  svg.appendChild(p);
  return svg;
}

function resolveForkTitleHost(banner: HTMLElement): HTMLElement | null {
  let cur = banner.closest<HTMLElement>('[data-pane-id]');
  while (cur) {
    const paneHost = cur.querySelector<HTMLElement>(TITLEBAR_HOST_SEL);
    if (paneHost) return paneHost;
    cur = cur.parentElement?.closest<HTMLElement>('[data-pane-id]') ?? null;
  }
  const distinctPaneIds = new Set<string>();
  const panes = document.querySelectorAll<HTMLElement>('[data-pane-id]');
  for (let i = 0; i < panes.length; i += 1) {
    const id = panes[i]?.getAttribute('data-pane-id')?.trim();
    if (id) distinctPaneIds.add(id);
  }
  if (distinctPaneIds.size > 1) return null;
  return document.querySelector<HTMLElement>(TITLEBAR_HOST_SEL);
}

function targetIn(el: Element, selector: string): boolean {
  return el.matches(selector) || el.closest(selector) !== null;
}

function nodeTouches(node: Node, selector: string): boolean {
  if (!(node instanceof Element)) return false;
  return node.matches(selector) || node.closest(selector) !== null || node.querySelector(selector) !== null;
}

function nodeTouchesPre(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return (
    node.tagName === 'PRE' ||
    node.closest('pre') !== null ||
    node.getElementsByTagName('pre').length > 0
  );
}

function resolveEffortTone(raw: string): string | null {
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[·•\-–—/|(\s]+|[)\s]+$/g, '');
  if (!norm) return null;
  if (EFFORT_XHIGH_RE.test(norm)) return 'xhigh';
  if (EFFORT_HIGH_RE.test(norm)) return 'high';
  if (EFFORT_MED_RE.test(norm)) return 'med';
  if (EFFORT_LOW_RE.test(norm)) return 'low';
  return null;
}

function isOpenPopupElement(el: HTMLElement | null): el is HTMLElement {
  if (
    !el ||
    !el.isConnected ||
    el.hidden ||
    el.classList.contains('hidden') ||
    el.hasAttribute('data-ending-style') ||
    el.style.display === 'none'
  ) {
    return false;
  }
  return el.closest('.hidden, [hidden], [inert], [aria-hidden="true"], [data-ending-style]') === null;
}

export function createWorkbenchModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let mounted = false;
  let lastDensity: DensityScale | null = null;
  let lastCornerStyle: CornerStyle | null = null;
  let lastLang: ResolvedLang | null = null;

  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;
  let unsubTheme: (() => void) | null = null;
  let unsubConfig: (() => void) | null = null;

  let iframeSigs = new WeakMap<HTMLIFrameElement, string>();
  const iframeListeners = new Map<HTMLIFrameElement, () => void>();
  let processedPres = new WeakSet<HTMLElement>();
  const foldRecords = new Set<FoldRecord>();
  const forkPills = new Map<HTMLElement, { pill: HTMLButtonElement; labelEl: HTMLSpanElement; target: HTMLElement | null; sig: string }>();
  const queuedTimers = new Map<Element, ReturnType<typeof setTimeout>>();

  let activeSonarEl: HTMLElement | null = null;
  let sonarTimer: ReturnType<typeof setTimeout> | null = null;
  let effortClickTimer: ReturnType<typeof setTimeout> | null = null;
  let codeThrottleTimer = 0;
  let lastCodeScanMs = 0;
  let cachedStreaming = false;
  let pendingCodeRescan = false;

  let glideRaf = 0;
  let glideAbortListening = false;

  const clearCodeThrottleTimer = (): void => {
    if (codeThrottleTimer !== 0) {
      window.clearTimeout(codeThrottleTimer);
      codeThrottleTimer = 0;
    }
  };

  const stopGlide = (): void => {
    if (glideRaf !== 0) {
      cancelAnimationFrame(glideRaf);
      glideRaf = 0;
    }
    if (glideAbortListening) {
      for (const ev of GLIDE_ABORT_EVENTS) {
        window.removeEventListener(ev, stopGlide, true);
      }
      glideAbortListening = false;
    }
  };

  const startGlideAbortListeners = (): void => {
    if (glideAbortListening) return;
    glideAbortListening = true;
    for (const ev of GLIDE_ABORT_EVENTS) {
      window.addEventListener(ev, stopGlide, { capture: true, passive: true });
    }
  };

  let cachedSidecarKey = '';
  let cachedSidecarVars: Record<string, string> | null = null;
  let cachedSidecarSig = '';

  const readSidecarSnapshot = (): SidecarSnapshot | null => {
    if (!ctx || !mounted) return null;
    const iframes = Array.from(document.querySelectorAll<HTMLIFrameElement>(SIDECAR_IFRAME_SEL));
    if (iframes.length === 0) return null;
    const isLight = ctx.isLightTheme();
    const cfg = ctx.getConfig();
    const key = `${isLight ? 'L' : 'D'}|${cfg.density}|${cfg.cornerStyle}`;
    if (!cachedSidecarVars || cachedSidecarKey !== key) {
      const cssVariables: Record<string, string> = {};
      const computed = getComputedStyle(document.documentElement);
      const sigParts: string[] = [isLight ? 'L' : 'D'];
      for (let i = 0; i < SIDECAR_CSS_VARS.length; i += 1) {
        const name = SIDECAR_CSS_VARS[i];
        if (!name) continue;
        const val = computed.getPropertyValue(name).trim();
        if (val) {
          cssVariables[name] = val;
          sigParts.push(`${name}:${val}`);
        }
      }
      cachedSidecarKey = key;
      cachedSidecarVars = cssVariables;
      cachedSidecarSig = sigParts.join(';');
    }
    return {
      iframes,
      isLight,
      cssVariables: cachedSidecarVars,
      sig: cachedSidecarSig,
    };
  };

  const postThemeToIframe = (
    iframe: HTMLIFrameElement,
    snap: SidecarSnapshot,
    force: boolean,
  ): void => {
    if (!iframe.isConnected) return;
    if (!force && iframeSigs.get(iframe) === snap.sig) return;
    const targetOrigin = resolveSidecarTargetOrigin(iframe);
    if (!targetOrigin) return;
    const win = iframe.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        {
          type: 'theme-change',
          payload: {
            theme: snap.isLight ? 'Slate Light' : 'Slate Dark',
            themeType: snap.isLight ? 'light' : 'dark',
            cssVariables: snap.cssVariables,
          },
        },
        targetOrigin,
      );
      iframeSigs.set(iframe, snap.sig);
    } catch {
      void 0;
    }
  };

  const pruneIframeListeners = (): void => {
    for (const [iframe, onLoad] of Array.from(iframeListeners.entries())) {
      if (!iframe.isConnected) {
        iframe.removeEventListener('load', onLoad);
        iframeListeners.delete(iframe);
      }
    }
  };

  const scheduleSidecarSync = (force: boolean = false): void => {
    if (!ctx || !mounted) return;
    if (force) cachedSidecarVars = null;
    ctx.scheduler.schedule<SidecarSnapshot | null>({
      id: JOB_SIDECAR,
      read: readSidecarSnapshot,
      write: (snap) => {
        if (!mounted || !snap) return;
        pruneIframeListeners();
        for (let i = 0; i < snap.iframes.length; i += 1) {
          const iframe = snap.iframes[i];
          if (!iframe) continue;
          if (!iframeListeners.has(iframe)) {
            const onLoad = (): void => {
              const latest = readSidecarSnapshot();
              if (latest && mounted) {
                postThemeToIframe(iframe, latest, true);
              }
            };
            iframe.addEventListener('load', onLoad);
            iframeListeners.set(iframe, onLoad);
          }
          postThemeToIframe(iframe, snap, force);
        }
      },
    });
  };

  const readCodeFoldCandidates = (): CodeFoldCandidate[] => {
    if (!mounted) return [];
    const streaming = isHostStreaming();
    cachedStreaming = streaming;
    const tailPre = streaming ? findStreamingTailPre() : null;
    const scopes = document.querySelectorAll<HTMLElement>(CODE_SCOPE_SEL);
    const out: CodeFoldCandidate[] = [];
    for (let i = 0; i < scopes.length; i += 1) {
      const scope = scopes[i];
      if (!scope) continue;
      const pres = scope.querySelectorAll<HTMLElement>('pre');
      for (let j = 0; j < pres.length; j += 1) {
        const pre = pres[j];
        if (!pre || processedPres.has(pre)) continue;
        if (streaming && pre === tailPre) continue;
        const parts = findCodeParts(pre);
        if (!parts) {
          if (!streaming && pre.childElementCount > 0) {
            processedPres.add(pre);
          }
          continue;
        }
        const lineCount = countCodeLines(parts.body);
        processedPres.add(pre);
        if (lineCount >= MIN_FOLD_LINES) {
          out.push({
            pre,
            card: parts.card,
            header: parts.header,
            lineCount,
          });
        }
      }
    }
    return out;
  };

  const applyFoldCandidates = (items: CodeFoldCandidate[]): void => {
    if (!ctx || !mounted) return;
    for (const rec of Array.from(foldRecords)) {
      if (!rec.btn.isConnected || !rec.card.isConnected) {
        foldRecords.delete(rec);
      }
    }
    if (items.length === 0) return;
    const activeCtx = ctx;
    const lang = activeCtx.getLanguage();
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || !item.card.isConnected || !item.header.isConnected) continue;
      if (item.header.querySelector(`.${CODE_FOLD_BTN_CLASS}`)) continue;
      item.header.setAttribute(ATTR_CODE_STICKY, '1');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = CODE_FOLD_BTN_CLASS;
      btn.setAttribute('aria-expanded', 'true');
      btn.textContent = foldLabel(lang, true, item.lineCount);
      const onClick = (ev: MouseEvent): void => {
        ev.preventDefault();
        ev.stopPropagation();
        if (!ctx) return;
        const isFolded = item.card.getAttribute(ATTR_CODE_FOLDED) === '1';
        const nextFolded = !isFolded;
        if (nextFolded) {
          const vp = document.querySelector<HTMLElement>(HOST_SEL.autoscrollViewport);
          const vpTopBefore = vp ? vp.getBoundingClientRect().top : 0;
          const cardTopBefore = item.card.getBoundingClientRect().top;
          const scrollTopBefore = vp ? vp.scrollTop : 0;
          item.card.setAttribute(ATTR_CODE_FOLDED, '1');
          btn.setAttribute('aria-expanded', 'false');
          btn.textContent = foldLabel(ctx.getLanguage(), false, item.lineCount);
          if (vp && cardTopBefore < vpTopBefore) {
            vp.scrollTop = Math.max(0, scrollTopBefore + (cardTopBefore - vpTopBefore));
          }
        } else {
          item.card.removeAttribute(ATTR_CODE_FOLDED);
          btn.setAttribute('aria-expanded', 'true');
          btn.textContent = foldLabel(ctx.getLanguage(), true, item.lineCount);
        }
      };
      btn.addEventListener('click', onClick);
      const existingBtnParent = item.header.querySelector('button')?.parentElement ?? null;
      if (existingBtnParent && existingBtnParent !== item.header) {
        existingBtnParent.insertBefore(btn, existingBtnParent.firstChild);
      } else {
        item.header.appendChild(btn);
      }
      foldRecords.add({
        btn,
        card: item.card,
        header: item.header,
        lineCount: item.lineCount,
      });
    }
  };

  const scheduleCodeFoldScan = (): void => {
    if (!ctx || !mounted) return;
    lastCodeScanMs = Date.now();
    pendingCodeRescan = false;
    ctx.scheduler.schedule<CodeFoldCandidate[]>({
      id: JOB_CODE,
      read: readCodeFoldCandidates,
      write: applyFoldCandidates,
    });
  };

  const requestCodeFoldScan = (forceImmediate = false): void => {
    if (!ctx || !mounted) return;
    if (forceImmediate) {
      clearCodeThrottleTimer();
      scheduleCodeFoldScan();
      return;
    }
    const elapsed = Date.now() - lastCodeScanMs;
    if (elapsed >= CODE_STREAM_THROTTLE_MS) {
      clearCodeThrottleTimer();
      scheduleCodeFoldScan();
      return;
    }
    const streamingActive = cachedStreaming || document.querySelector(DOM_STREAMING_SEL) !== null;
    if (!streamingActive) {
      clearCodeThrottleTimer();
      scheduleCodeFoldScan();
      return;
    }
    pendingCodeRescan = true;
    if (codeThrottleTimer === 0) {
      codeThrottleTimer = window.setTimeout(() => {
        codeThrottleTimer = 0;
        if (mounted && (pendingCodeRescan || cachedStreaming)) {
          scheduleCodeFoldScan();
        }
      }, Math.max(16, CODE_STREAM_THROTTLE_MS - elapsed));
    }
  };

  const syncFoldLabels = (): void => {
    if (!ctx || !mounted) return;
    const lang = ctx.getLanguage();
    if (lang === lastLang) return;
    lastLang = lang;
    for (const rec of foldRecords) {
      if (!rec.btn.isConnected) continue;
      const expanded = rec.card.getAttribute(ATTR_CODE_FOLDED) !== '1';
      rec.btn.textContent = foldLabel(lang, expanded, rec.lineCount);
    }
  };

  const readPermissionsPlan = (): PermsSyncPlan | null => {
    if (!mounted) return null;
    const sepToClear: HTMLElement[] = [];
    const sepToSet: HTMLElement[] = [];
    const effortToClear: HTMLElement[] = [];
    const effortToSet: EffortWrite[] = [];
    const permToClear: HTMLElement[] = [];
    const permToSet: HTMLElement[] = [];

    const staleSep = document.querySelectorAll<HTMLElement>(`[${ATTR_HIDE_SEP}]`);
    const rawPanel = document.querySelector<HTMLElement>(HOST_SEL.modelSelectorPanel);
    const panel = isOpenPopupElement(rawPanel) ? rawPanel : null;
    const usage = panel?.querySelector<HTMLElement>(MODEL_VIEW_USAGE_SEL) ?? null;
    const hideTargets = new Set<HTMLElement>();
    let cur: HTMLElement | null = usage;
    for (let hop = 0; hop <= 3 && cur && cur !== panel; hop += 1) {
      if (cur !== usage && cur.children.length === 1) {
        hideTargets.add(cur);
      }
      const prev = cur.previousElementSibling;
      if (prev instanceof HTMLElement && prev.matches('[role="separator"]')) {
        hideTargets.add(prev);
        break;
      }
      cur = cur.parentElement;
    }
    if (panel) {
      const seps = panel.querySelectorAll<HTMLElement>('[role="separator"]');
      for (let i = 0; i < seps.length; i += 1) {
        const sep = seps[i];
        if (!sep || hideTargets.has(sep)) continue;
        let hasVisibleNext = false;
        let sib = sep.nextElementSibling;
        while (sib) {
          if (sib.matches('[role="separator"]')) break;
          if (
            (!(sib instanceof HTMLElement) ||
              (!hideTargets.has(sib) &&
                !sib.hidden &&
                !sib.classList.contains('hidden') &&
                sib.style.display !== 'none')) &&
            getComputedStyle(sib).display !== 'none' &&
            sib.getBoundingClientRect().height > 0.5
          ) {
            hasVisibleNext = true;
            break;
          }
          sib = sib.nextElementSibling;
        }
        if (!hasVisibleNext) {
          hideTargets.add(sep);
        }
      }
    }
    for (let i = 0; i < staleSep.length; i += 1) {
      const el = staleSep[i];
      if (el && !hideTargets.has(el)) {
        sepToClear.push(el);
      }
    }
    for (const el of hideTargets) {
      if (el.getAttribute(ATTR_HIDE_SEP) !== '1') {
        sepToSet.push(el);
      }
    }

    const spans = document.querySelectorAll<HTMLElement>(MODEL_TRIGGER_EFFORT_SPAN_SEL);
    const activeEffort = new Set<HTMLElement>();
    const clearedEffort = new Set<HTMLElement>();
    for (let i = 0; i < spans.length; i += 1) {
      const span = spans[i];
      if (!span) continue;
      const tone = resolveEffortTone(span.textContent ?? '');
      if (tone) {
        activeEffort.add(span);
        if (span.getAttribute(ATTR_EFFORT) !== tone) {
          effortToSet.push({ el: span, tone });
        }
      } else if (span.hasAttribute(ATTR_EFFORT)) {
        clearedEffort.add(span);
        effortToClear.push(span);
      }
    }
    const stampedEffort = document.querySelectorAll<HTMLElement>(`[${ATTR_EFFORT}]`);
    for (let i = 0; i < stampedEffort.length; i += 1) {
      const el = stampedEffort[i];
      if (el && !activeEffort.has(el) && !clearedEffort.has(el)) {
        effortToClear.push(el);
      }
    }

    const menu = document.querySelector<HTMLElement>(HOST_SEL.permissionsMenu);
    if (menu) {
      const options = menu.querySelectorAll<HTMLElement>(PERM_OPTION_SEL);
      for (let i = 0; i < options.length; i += 1) {
        const opt = options[i];
        if (!opt) continue;
        const selected =
          opt.getAttribute('aria-checked') === 'true' ||
          opt.getAttribute('aria-selected') === 'true' ||
          opt.getAttribute('data-selected') === 'true';
        if (selected) {
          if (opt.getAttribute(ATTR_PERM_SELECTED) !== '1') {
            permToSet.push(opt);
          }
        } else if (opt.hasAttribute(ATTR_PERM_SELECTED)) {
          permToClear.push(opt);
        }
      }
    }

    return {
      sepToClear,
      sepToSet,
      effortToClear,
      effortToSet,
      permToClear,
      permToSet,
    };
  };

  const applyPermissionsPlan = (plan: PermsSyncPlan | null): void => {
    if (!mounted || !plan) return;
    for (const el of plan.sepToClear) el.removeAttribute(ATTR_HIDE_SEP);
    for (const el of plan.sepToSet) {
      if (el.isConnected) el.setAttribute(ATTR_HIDE_SEP, '1');
    }
    for (const el of plan.effortToClear) el.removeAttribute(ATTR_EFFORT);
    for (const item of plan.effortToSet) {
      if (item.el.isConnected) item.el.setAttribute(ATTR_EFFORT, item.tone);
    }
    for (const el of plan.permToClear) el.removeAttribute(ATTR_PERM_SELECTED);
    for (const el of plan.permToSet) {
      if (el.isConnected) el.setAttribute(ATTR_PERM_SELECTED, '1');
    }
  };

  const schedulePermissionsSync = (): void => {
    if (!ctx || !mounted) return;
    ctx.scheduler.schedule<PermsSyncPlan | null>({
      id: JOB_PERMS,
      read: readPermissionsPlan,
      write: applyPermissionsPlan,
    });
  };

  const clearSonar = (): void => {
    if (sonarTimer !== null) {
      clearTimeout(sonarTimer);
      sonarTimer = null;
    }
    if (activeSonarEl) {
      activeSonarEl.removeAttribute(ATTR_SONAR);
      activeSonarEl = null;
    }
  };

  const pulseSonar = (el: HTMLElement): void => {
    clearSonar();
    activeSonarEl = el;
    el.setAttribute(ATTR_SONAR, '1');
    sonarTimer = setTimeout(() => {
      if (activeSonarEl === el) {
        el.removeAttribute(ATTR_SONAR);
        activeSonarEl = null;
      }
      sonarTimer = null;
    }, SONAR_DURATION_MS);
  };

  const handleTurnJump = (direction: 'up' | 'down'): boolean => {
    const vp = document.querySelector<HTMLElement>(HOST_SEL.autoscrollViewport);
    if (!vp) return false;
    let turns = Array.from(vp.querySelectorAll<HTMLElement>(TURN_PRIMARY_SEL));
    if (turns.length === 0) {
      turns = Array.from(vp.querySelectorAll<HTMLElement>(HOST_SEL.userBubble));
    }
    if (turns.length === 0) return false;
    const vpRect = vp.getBoundingClientRect();
    let target: HTMLElement | null = null;
    if (direction === 'up') {
      for (let i = turns.length - 1; i >= 0; i -= 1) {
        const turn = turns[i];
        if (!turn) continue;
        if (turn.getBoundingClientRect().top < vpRect.top - 8) {
          target = turn;
          break;
        }
      }
    } else {
      for (let i = 0; i < turns.length; i += 1) {
        const turn = turns[i];
        if (!turn) continue;
        if (turn.getBoundingClientRect().top > vpRect.top + 32) {
          target = turn;
          break;
        }
      }
    }
    if (!target) return false;
    const targetRect = target.getBoundingClientRect();
    const top = Math.max(0, vp.scrollTop + (targetRect.top - vpRect.top) - 16);
    vp.scrollTo({
      top,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
    pulseSonar(target);
    return true;
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (!mounted) return;
    if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    if (isEditableTarget(ev.target)) return;
    const jumped = handleTurnJump(ev.key === 'ArrowUp' ? 'up' : 'down');
    if (jumped) {
      ev.preventDefault();
    }
  };

  const startFastScrollBottom = (vp: HTMLElement): void => {
    stopGlide();
    const clientH = vp.clientHeight;
    const maxScroll = Math.max(0, vp.scrollHeight - clientH);
    const dist = maxScroll - vp.scrollTop;
    if (dist <= 1) return;
    if (prefersReducedMotion()) {
      vp.scrollTop = maxScroll;
      return;
    }
    if (dist > clientH * GLIDE_JUMP_FACTOR) {
      vp.scrollTop = Math.max(vp.scrollTop, maxScroll - clientH * GLIDE_LAND_OFFSET_FACTOR);
    }
    const startTop = vp.scrollTop;
    const startTime = performance.now();
    startGlideAbortListeners();
    const step = (now: number): void => {
      if (!mounted || !vp.isConnected) {
        stopGlide();
        return;
      }
      const p = Math.min(1, (now - startTime) / GLIDE_DURATION_MS);
      if (p < 1) {
        const eased = 1 - (1 - p) ** 3;
        vp.scrollTop = startTop + (maxScroll - startTop) * eased;
        glideRaf = requestAnimationFrame(step);
      } else {
        vp.scrollTop = Math.max(0, vp.scrollHeight - vp.clientHeight);
        stopGlide();
      }
    };
    glideRaf = requestAnimationFrame(step);
  };

  const onCaptureClick = (ev: MouseEvent): void => {
    if (!mounted || !(ev.target instanceof Element)) return;
    const scrollBtn = ev.target.closest(SCROLL_BOTTOM_SEL);
    if (scrollBtn) {
      const vp = document.querySelector<HTMLElement>(HOST_SEL.autoscrollViewport);
      if (vp) {
        ev.preventDefault();
        ev.stopPropagation();
        startFastScrollBottom(vp);
      }
      return;
    }
    const queuedBtn = ev.target.closest(QUEUED_BTN_SEL);
    if (queuedBtn) {
      const existing = queuedTimers.get(queuedBtn);
      if (existing !== undefined) {
        clearTimeout(existing);
      }
      queuedBtn.setAttribute(ATTR_QUEUED_ACT, '1');
      const timer = setTimeout(() => {
        queuedBtn.removeAttribute(ATTR_QUEUED_ACT);
        queuedTimers.delete(queuedBtn);
      }, QUEUED_FLASH_MS);
      queuedTimers.set(queuedBtn, timer);
    }
    if (ev.target.closest(MODEL_POPUP_CLICK_SEL)) {
      if (effortClickTimer !== null) {
        clearTimeout(effortClickTimer);
      }
      effortClickTimer = setTimeout(() => {
        effortClickTimer = null;
        schedulePermissionsSync();
      }, 0);
    }
  };

  const syncForkPills = (): void => {
    if (!mounted) return;
    const banners = document.querySelectorAll<HTMLElement>(FORK_BANNER_SEL);
    const activeHosts = new Set<HTMLElement>();
    const activeBanners = new Set<HTMLElement>();
    for (let i = 0; i < banners.length; i += 1) {
      const banner = banners[i];
      if (!banner) continue;
      const isDeleted = banner.getAttribute('data-testid') === 'fork-banner-deleted-parent';
      if (!isDeleted && !banner.querySelector('span.shrink-0.select-none')) continue;
      const nativeBtn = isDeleted ? null : banner.querySelector<HTMLButtonElement>('button');
      const label = (
        nativeBtn?.querySelector('span.truncate')?.textContent ??
        banner.querySelector('span.truncate')?.textContent ??
        ''
      ).trim();
      if (!label) continue;
      const host = resolveForkTitleHost(banner);
      if (!host) continue;
      const prefix = (banner.querySelector('span.shrink-0.select-none')?.textContent ?? '').trim();
      const tooltip = (nativeBtn?.getAttribute('title') || (prefix ? `${prefix} ${label}` : label)).trim();
      const clickTarget = isDeleted ? null : (nativeBtn ?? banner);
      const sig = `${isDeleted ? '1' : '0'}|${label}|${tooltip}`;
      activeHosts.add(host);
      activeBanners.add(banner);
      if (banner.getAttribute(ATTR_FORK_HIDDEN) !== '1') {
        banner.setAttribute(ATTR_FORK_HIDDEN, '1');
      }
      const existing = forkPills.get(host);
      if (existing && existing.pill.isConnected && existing.pill.parentElement === host) {
        existing.target = clickTarget;
        if (existing.sig !== sig) {
          existing.sig = sig;
          existing.labelEl.textContent = label;
          existing.pill.title = tooltip;
          existing.pill.disabled = isDeleted;
        }
        continue;
      }
      if (existing) {
        existing.pill.remove();
        forkPills.delete(host);
      }
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = FORK_PILL_CLASS;
      pill.title = tooltip;
      pill.disabled = isDeleted;
      pill.appendChild(createForkSvg());
      const labelEl = document.createElement('span');
      labelEl.className = 'sv2-fork-pill-label';
      labelEl.textContent = label;
      pill.appendChild(labelEl);
      const record = { pill, labelEl, target: clickTarget, sig };
      pill.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
      });
      pill.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (record.target && record.target.isConnected) {
          record.target.click();
        }
      });
      host.appendChild(pill);
      forkPills.set(host, record);
    }
    document.querySelectorAll<HTMLElement>(`[${ATTR_FORK_HIDDEN}]`).forEach((el) => {
      if (!activeBanners.has(el)) el.removeAttribute(ATTR_FORK_HIDDEN);
    });
    for (const [host, rec] of Array.from(forkPills.entries())) {
      if (!activeHosts.has(host) || !host.isConnected) {
        rec.pill.remove();
        forkPills.delete(host);
      }
    }
  };

  const scheduleForkSync = (): void => {
    if (!ctx || !mounted) return;
    ctx.scheduler.schedule({
      id: JOB_FORK,
      write: () => {
        syncForkPills();
      },
    });
  };

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted) return;
    let shouldSidecar = false;
    let shouldCode = false;
    let forceCodeImmediate = false;
    let shouldPerms = false;
    let shouldFork = false;
    for (let i = 0; i < records.length; i += 1) {
      if (shouldSidecar && shouldPerms && shouldCode && forceCodeImmediate && shouldFork) break;
      const rec = records[i];
      if (!rec) continue;
      const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
      if (!target) continue;
      if (target.closest(HOST_SEL.sidebar) !== null) {
        if (
          !forceCodeImmediate &&
          rec.type === 'childList' &&
          rec.removedNodes.length > 0 &&
          target.closest(`${HOST_SEL.sidebarRow}[data-selected="true"]`) !== null
        ) {
          for (let j = 0; j < rec.removedNodes.length; j += 1) {
            const n = rec.removedNodes[j];
            if (n && nodeTouches(n, RUNNING_STATUS_SEL)) {
              shouldCode = true;
              forceCodeImmediate = true;
              break;
            }
          }
        }
        continue;
      }
      const inViewport = target.closest(HOST_SEL.autoscrollViewport) !== null;

      if (rec.type === 'attributes') {
        const attr = rec.attributeName;
        if (
          !inViewport &&
          (target === document.documentElement || target === document.body) &&
          (attr === 'class' || attr === 'style' || attr === 'data-theme' || attr === 'data-agy-theme')
        ) {
          cachedSidecarVars = null;
          shouldSidecar = true;
        }
        if (
          !inViewport &&
          rec.attributeName === 'data-cascade-id' &&
          target.matches(HOST_SEL.conversationView)
        ) {
          shouldPerms = true;
          shouldFork = true;
        }
        if (
          !shouldPerms &&
          !inViewport &&
          (targetIn(target, HOST_SEL.permissionsMenu) ||
            targetIn(target, HOST_SEL.permissionsTrigger) ||
            targetIn(target, HOST_SEL.modelSelectorPanel) ||
            targetIn(target, HOST_SEL.modelSelectorTrigger))
        ) {
          shouldPerms = true;
        }
        if (
          !inViewport &&
          (target.matches(HOST_SEL.inputCancelButton) || target.matches(HOST_SEL.stopButton))
        ) {
          shouldCode = true;
          forceCodeImmediate = true;
        }
        continue;
      }
      if (rec.type === 'characterData') {
        if (!shouldFork && !inViewport && targetIn(target, FORK_BANNER_SEL)) {
          shouldFork = true;
        }
        continue;
      }
      if (rec.type === 'childList') {
        if (rec.removedNodes.length === 0 && isOnlyOwnWorkbenchNodes(rec.addedNodes)) {
          continue;
        }
        if (rec.addedNodes.length === 0 && isOnlyOwnWorkbenchNodes(rec.removedNodes)) {
          continue;
        }
        if (inViewport) {
          if (!shouldCode && targetIn(target, CODE_SCOPE_SEL)) {
            if (target.closest('pre') !== null) {
              shouldCode = true;
            } else {
              for (let j = 0; j < rec.addedNodes.length; j += 1) {
                const n = rec.addedNodes[j];
                if (n && nodeTouchesPre(n)) {
                  shouldCode = true;
                  break;
                }
              }
            }
          } else if (!shouldCode) {
            for (let j = 0; j < rec.addedNodes.length; j += 1) {
              const n = rec.addedNodes[j];
              if (n && nodeTouchesPre(n)) {
                shouldCode = true;
                break;
              }
            }
          }
          continue;
        }

        if (targetIn(target, CODE_SCOPE_SEL) && target.closest('pre') !== null) {
          shouldCode = true;
        }
        if (!shouldFork && targetIn(target, FORK_BANNER_SEL)) {
          shouldFork = true;
        }
        if (
          !shouldPerms &&
          (targetIn(target, HOST_SEL.modelSelectorTrigger) ||
            targetIn(target, HOST_SEL.modelSelectorPanel) ||
            targetIn(target, HOST_SEL.permissionsMenu))
        ) {
          shouldPerms = true;
        }
        for (let j = 0; j < rec.addedNodes.length; j += 1) {
          const n = rec.addedNodes[j];
          if (!n) continue;
          if (!shouldSidecar && nodeTouches(n, SIDECAR_IFRAME_SEL)) shouldSidecar = true;
          if (
            !shouldCode &&
            (nodeTouchesPre(n) ||
              ((nodeTouches(n, CODE_SCOPE_SEL) || nodeTouches(n, HOST_SEL.conversationView)) &&
                n instanceof Element &&
                n.getElementsByTagName('pre').length > 0))
          ) {
            shouldCode = true;
          }
          if (
            !shouldPerms &&
            (nodeTouches(n, HOST_SEL.permissionsMenu) ||
              nodeTouches(n, HOST_SEL.modelSelectorPanel) ||
              nodeTouches(n, HOST_SEL.modelSelectorTrigger))
          ) {
            shouldPerms = true;
          }
          if (
            !shouldFork &&
            (nodeTouches(n, FORK_BANNER_SEL) ||
              nodeTouches(n, TITLEBAR_HOST_SEL) ||
              nodeTouches(n, HOST_SEL.conversationView))
          ) {
            shouldFork = true;
          }
        }
        for (let j = 0; j < rec.removedNodes.length; j += 1) {
          const n = rec.removedNodes[j];
          if (!n) continue;
          if (
            nodeTouches(n, HOST_SEL.inputCancelButton) ||
            nodeTouches(n, HOST_SEL.stopButton) ||
            nodeTouches(n, RUNNING_STATUS_SEL)
          ) {
            shouldCode = true;
            forceCodeImmediate = true;
          }
          if (
            !shouldPerms &&
            (nodeTouches(n, HOST_SEL.permissionsMenu) ||
              nodeTouches(n, HOST_SEL.modelSelectorPanel) ||
              nodeTouches(n, HOST_SEL.modelSelectorTrigger))
          ) {
            shouldPerms = true;
          }
          if (
            !shouldFork &&
            (target.matches('div.relative.self-stretch.flex-grow.basis-0.min-h-0') ||
              nodeTouches(n, 'div.w-full.bg-background.border-b.border-border') ||
              nodeTouches(n, '[data-testid="fork-banner-deleted-parent"]') ||
              nodeTouches(n, TITLEBAR_HOST_SEL) ||
              nodeTouches(n, HOST_SEL.conversationView))
          ) {
            shouldFork = true;
          }
        }
      }
    }
    if (shouldSidecar) scheduleSidecarSync(false);
    if (shouldCode) requestCodeFoldScan(forceCodeImmediate);
    if (shouldPerms) schedulePermissionsSync();
    if (shouldFork) scheduleForkSync();
  };

  const handleRouteChange = (): void => {
    scheduleSidecarSync(false);
    requestCodeFoldScan(true);
    schedulePermissionsSync();
    scheduleForkSync();
  };

  return {
    id: 'workbench',

    isEnabled(config: SlateConfig): boolean {
      return config.workbench;
    },

    mount(nextCtx: RuntimeContext): void {
      if (mounted) return;
      ctx = nextCtx;
      mounted = true;
      const cfg = nextCtx.getConfig();
      lastDensity = cfg.density;
      lastCornerStyle = cfg.cornerStyle;
      lastLang = nextCtx.getLanguage();
      scheduleSidecarSync(true);
      requestCodeFoldScan(true);
      schedulePermissionsSync();
      scheduleForkSync();
      unsubMutation = nextCtx.scheduler.onMutation(MUTATION_ID, handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange(ROUTE_ID, handleRouteChange);
      unsubTheme = nextCtx.subscribeTheme(() => {
        scheduleSidecarSync(false);
      });
      unsubConfig = nextCtx.subscribeConfig((nextCfg) => {
        const densityChanged = nextCfg.density !== lastDensity;
        const cornerChanged = nextCfg.cornerStyle !== lastCornerStyle;
        if (densityChanged || cornerChanged) {
          lastDensity = nextCfg.density;
          lastCornerStyle = nextCfg.cornerStyle;
          scheduleSidecarSync(false);
        }
        syncFoldLabels();
      });
      window.addEventListener('keydown', onKeyDown);
      document.addEventListener('click', onCaptureClick, true);
    },

    update(config: SlateConfig): void {
      if (!mounted) return;
      if (config.density !== lastDensity || config.cornerStyle !== lastCornerStyle) {
        lastDensity = config.density;
        lastCornerStyle = config.cornerStyle;
        scheduleSidecarSync(false);
      }
      syncFoldLabels();
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      unsubTheme?.();
      unsubTheme = null;
      unsubConfig?.();
      unsubConfig = null;
      ctx?.scheduler.cancel(JOB_SIDECAR);
      ctx?.scheduler.cancel(JOB_CODE);
      ctx?.scheduler.cancel(JOB_PERMS);
      ctx?.scheduler.cancel(JOB_FORK);
      clearCodeThrottleTimer();
      lastCodeScanMs = 0;
      cachedStreaming = false;
      pendingCodeRescan = false;
      cachedSidecarKey = '';
      cachedSidecarVars = null;
      cachedSidecarSig = '';
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onCaptureClick, true);
      stopGlide();
      clearSonar();
      if (effortClickTimer !== null) {
        clearTimeout(effortClickTimer);
        effortClickTimer = null;
      }
      for (const [el, timer] of Array.from(queuedTimers.entries())) {
        clearTimeout(timer);
        el.removeAttribute(ATTR_QUEUED_ACT);
      }
      queuedTimers.clear();
      for (const [iframe, onLoad] of Array.from(iframeListeners.entries())) {
        iframe.removeEventListener('load', onLoad);
      }
      iframeListeners.clear();
      iframeSigs = new WeakMap<HTMLIFrameElement, string>();
      for (const rec of Array.from(foldRecords)) {
        rec.btn.remove();
        rec.header.removeAttribute(ATTR_CODE_STICKY);
        rec.card.removeAttribute(ATTR_CODE_FOLDED);
      }
      foldRecords.clear();
      for (const rec of Array.from(forkPills.values())) {
        rec.pill.remove();
      }
      forkPills.clear();
      document.querySelectorAll(`.${CODE_FOLD_BTN_CLASS},.${FORK_PILL_CLASS}`).forEach((el) => el.remove());
      for (const attr of [
        ATTR_CODE_STICKY,
        ATTR_CODE_FOLDED,
        ATTR_PERM_SELECTED,
        ATTR_HIDE_SEP,
        ATTR_EFFORT,
        ATTR_QUEUED_ACT,
        ATTR_SONAR,
        ATTR_FORK_HIDDEN,
      ]) {
        document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
      }
      processedPres = new WeakSet<HTMLElement>();
      lastDensity = null;
      lastCornerStyle = null;
      lastLang = null;
      ctx = null;
    },
  };
}
