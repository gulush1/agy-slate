import { HOST_SEL, getActiveModelLabel, getReactFiber, isHostStreaming } from '../../core/host-dom';
import type { ModelBrand } from '../../core/model-meta';
import { createBrandGlyphElement, parseModelLabelInfo } from '../../core/model-meta';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';
import type { ResolvedLang } from '../../shared/i18n';
import { t } from '../../shared/i18n';

const JOB_SCAN = 'exec-viz:scan';
const MUTATION_ID = 'exec-viz:mut';
const ROUTE_ID = 'exec-viz:route';

const SPARK_CLASS = 'sv2-thinking-spark';
const MEM_CARD_CLASS = 'sv2-mem-card';
const ATTR_SPARK_STREAM = 'data-slate-v2-spark-streaming';
const ATTR_MEM_CARD = 'data-slate-v2-mem-card';
const ATTR_MEM_HOOK = 'data-slate-v2-mem-hook';
const ATTR_QCARD = 'data-slate-v2-qcard';
const ATTR_LIVE_SPIN = 'data-slate-v2-live-spin';

const EXCLUDED_SPARK_SEL = `${HOST_SEL.homeRoot}, ${HOST_SEL.subagentTabConversation}`;
const MEM_HOOK_RE = /^(Память|Вспомнил|Memory|Recalled)\s*[·•]\s*/i;
const MEM_RECALL_RE = /^(Вспомнил|Recalled)\s*[·•]/i;
const MEM_HOOK_EXCLUDE_INNER_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}, ${HOST_SEL.toolGroup}, [data-testid="user-input-step"]`;
const QCARD_SEL = '[data-testid="ask-question-entry-readonly"], [data-testid="interaction-takeover-card"]';
const LIVE_GROUP_SEL = `${HOST_SEL.toolGroup}, [data-testid="subagent-group-collapsible"]`;
const LIVE_INDICATOR_SEL = '.animate-shimmer-text, [data-testid="tool-group-elapsed"]';
const RESPONSE_SCOPE_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}`;
const ERROR_HINT_SEL = '[data-testid*="error"], .text-destructive, [role="alert"]';
const MEM_TOOL_RE = /memory_save|memory_forget/i;
const MAX_FIBER_HOPS = 12;
const MAX_MEM_FACT_LEN = 220;
const MAX_HOOK_TEXT_LEN = 600;
const STREAM_THROTTLE_MS = 250;
const SVG_NS = 'http://www.w3.org/2000/svg';

interface FiberNodeLike {
  memoizedProps?: Record<string, unknown> | null;
  return?: FiberNodeLike | null;
}

interface MemoryToolSummary {
  kind: 'save' | 'forget' | 'mixed';
  count: number;
  fact: string;
  meta: string;
}

interface SparkPlan {
  trigger: HTMLElement;
  brand: ModelBrand;
  streaming: boolean;
}

interface MemCardPlan {
  toolGroup: HTMLElement;
  summary: MemoryToolSummary;
}

interface MemHookPlan {
  el: HTMLElement;
  kind: 'session' | 'recall';
}

interface LiveSpinPlan {
  el: HTMLElement;
  active: boolean;
}

interface ScanSnapshot {
  sparks: SparkPlan[];
  memCards: MemCardPlan[];
  memHooks: MemHookPlan[];
  qcards: HTMLElement[];
  liveSpins: LiveSpinPlan[];
  newChangedFilesCount: number;
  streamDone: { durationMs: number; hasError: boolean } | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clipText(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function readStringField(obj: Record<string, unknown>, keys: readonly string[]): string {
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (!k) continue;
    const v = obj[k];
    if (typeof v === 'string' && v.trim().length > 0) {
      return v.trim();
    }
  }
  return '';
}

function parseMaybeJsonObject(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function detectMemoryStepKind(step: Record<string, unknown>): 'save' | 'forget' | null {
  const direct = readStringField(step, ['toolName', 'name', 'tool', 'action', 'kind', 'type']);
  const toolCall = isRecord(step.toolCall) ? step.toolCall : null;
  const metadata = isRecord(step.metadata) ? step.metadata : null;
  const nestedName =
    (toolCall ? readStringField(toolCall, ['name', 'toolName', 'function']) : '') ||
    (metadata ? readStringField(metadata, ['toolName', 'name', 'tool']) : '');
  const probe = `${direct} ${nestedName}`;
  if (!MEM_TOOL_RE.test(probe)) return null;
  return /memory_forget/i.test(probe) ? 'forget' : 'save';
}

function extractMemoryFact(step: Record<string, unknown>): { fact: string; meta: string } {
  const argObj =
    parseMaybeJsonObject(step.args) ??
    parseMaybeJsonObject(step.arguments) ??
    parseMaybeJsonObject(step.input) ??
    parseMaybeJsonObject(step.parameters) ??
    (isRecord(step.toolCall)
      ? (parseMaybeJsonObject(step.toolCall.args) ??
          parseMaybeJsonObject(step.toolCall.arguments) ??
          parseMaybeJsonObject(step.toolCall.input))
      : null);
  const factKeys = ['fact', 'content', 'text', 'summary', 'memory', 'note', 'query', 'key', 'value'];
  const metaKeys = ['scope', 'category', 'domain', 'namespace', 'id'];
  let fact = argObj ? readStringField(argObj, factKeys) : '';
  if (!fact) {
    fact = readStringField(step, ['summary', 'title', 'message', 'text', 'content', 'result', 'output']);
  }
  const meta = argObj ? readStringField(argObj, metaKeys) : readStringField(step, metaKeys);
  return {
    fact: fact ? clipText(fact, MAX_MEM_FACT_LEN) : '',
    meta: meta ? clipText(meta, 80) : '',
  };
}

function inspectToolGroupFiber(toolGroup: HTMLElement): MemoryToolSummary | null {
  let fiber = getReactFiber(toolGroup) as FiberNodeLike | null;
  for (let hop = 0; hop < MAX_FIBER_HOPS && fiber; hop += 1) {
    const steps = fiber.memoizedProps?.steps;
    if (Array.isArray(steps) && steps.length > 0) {
      let saveCount = 0;
      let forgetCount = 0;
      let fact = '';
      let meta = '';
      for (let i = 0; i < steps.length; i += 1) {
        const rawStep = steps[i];
        if (!isRecord(rawStep)) continue;
        const kind = detectMemoryStepKind(rawStep);
        if (!kind) continue;
        if (kind === 'save') saveCount += 1;
        else forgetCount += 1;
        if (!fact || !meta) {
          const info = extractMemoryFact(rawStep);
          if (!fact && info.fact) fact = info.fact;
          if (!meta && info.meta) meta = info.meta;
        }
      }
      const total = saveCount + forgetCount;
      if (total > 0) {
        const kind =
          saveCount > 0 && forgetCount > 0 ? 'mixed' : forgetCount > 0 ? 'forget' : 'save';
        return { kind, count: total, fact, meta };
      }
      return null;
    }
    fiber = fiber.return ?? null;
  }
  return null;
}

function formatMemCardCopy(
  lang: ResolvedLang,
  summary: MemoryToolSummary,
): { title: string; badge: string } {
  if (summary.kind === 'forget') {
    return {
      title: t(lang, 'exec.memForgot'),
      badge: t(lang, 'exec.memBadgeForgot', { n: summary.count }),
    };
  }
  if (summary.kind === 'mixed') {
    return {
      title: t(lang, 'exec.memUpdated'),
      badge: t(lang, 'exec.memBadgeOps', { n: summary.count }),
    };
  }
  return {
    title: t(lang, 'exec.memSaved'),
    badge: t(lang, 'exec.memBadgeSaved', { n: summary.count }),
  };
}

function createMemoryIconSvg(): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('sv2-mem-ico');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z');
  svg.appendChild(path);
  return svg;
}

function buildMemoryCard(lang: ResolvedLang, summary: MemoryToolSummary): HTMLDivElement {
  const copy = formatMemCardCopy(lang, summary);
  const openLabel = t(lang, 'exec.memOpen');
  const card = document.createElement('div');
  card.className = MEM_CARD_CLASS;
  card.setAttribute(ATTR_MEM_CARD, '1');
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', `${copy.title} — ${openLabel}`);
  card.title = openLabel;

  const head = document.createElement('div');
  head.className = 'sv2-mem-head';
  const title = document.createElement('span');
  title.className = 'sv2-mem-title';
  title.appendChild(createMemoryIconSvg());
  const titleText = document.createElement('span');
  titleText.textContent = copy.title;
  title.appendChild(titleText);
  const badge = document.createElement('span');
  badge.className = 'sv2-mem-badge';
  badge.textContent = copy.badge;
  head.appendChild(title);
  head.appendChild(badge);
  card.appendChild(head);

  if (summary.fact) {
    const factEl = document.createElement('div');
    factEl.className = 'sv2-mem-fact';
    factEl.textContent = summary.fact;
    card.appendChild(factEl);
  }
  if (summary.meta) {
    const metaEl = document.createElement('div');
    metaEl.className = 'sv2-mem-meta';
    metaEl.textContent = summary.meta;
    card.appendChild(metaEl);
  }
  return card;
}

function detectLastTurnHasError(): boolean {
  const cv = document.querySelector(HOST_SEL.conversationView);
  if (!cv) return false;
  const responses = cv.querySelectorAll<HTMLElement>(RESPONSE_SCOPE_SEL);
  const lastResp = responses[responses.length - 1];
  if (lastResp && lastResp.querySelector(ERROR_HINT_SEL) !== null) {
    return true;
  }
  const vp = cv.querySelector(HOST_SEL.autoscrollViewport);
  const lastChild = vp?.lastElementChild;
  return Boolean(lastChild && lastChild.querySelector(ERROR_HINT_SEL) !== null);
}

function isOnlyOwnAddedNodes(nodes: NodeList): boolean {
  if (nodes.length === 0) return false;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (
      !(n instanceof Element) ||
      (!n.classList.contains(SPARK_CLASS) && !n.classList.contains(MEM_CARD_CLASS))
    ) {
      return false;
    }
  }
  return true;
}

function recordTouchesConversation(rec: MutationRecord): boolean {
  const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
  if (
    target &&
    (target.matches(HOST_SEL.conversationView) || target.closest(HOST_SEL.conversationView) !== null)
  ) {
    return true;
  }
  if (rec.type === 'childList') {
    for (let i = 0; i < rec.addedNodes.length; i += 1) {
      const n = rec.addedNodes[i];
      if (
        n instanceof Element &&
        (n.matches(HOST_SEL.conversationView) || n.querySelector(HOST_SEL.conversationView) !== null)
      ) {
        return true;
      }
    }
    for (let i = 0; i < rec.removedNodes.length; i += 1) {
      const n = rec.removedNodes[i];
      if (
        n instanceof Element &&
        (n.matches(HOST_SEL.conversationView) || n.querySelector(HOST_SEL.conversationView) !== null)
      ) {
        return true;
      }
    }
  }
  return false;
}

export function createExecVizModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let mounted = false;

  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;

  let memRendered = new WeakSet<Element>();
  let memChecked = new WeakSet<Element>();
  let hookChecked = new WeakSet<Element>();
  let seenChangedFiles = new WeakSet<Element>();
  let needsSeedChangedFiles = true;
  let wasStreaming = false;
  let streamStartMs = 0;
  let throttleTimer = 0;
  let pendingRescan = false;
  let lastScanMs = 0;

  const injectedSparks = new Set<HTMLElement>();
  const injectedMemCards = new Set<HTMLElement>();
  const hookListeners = new Map<
    HTMLElement,
    { onClick: (ev: MouseEvent) => void; onKeyDown: (ev: KeyboardEvent) => void }
  >();

  const clearThrottleTimer = (): void => {
    if (throttleTimer !== 0) {
      window.clearTimeout(throttleTimer);
      throttleTimer = 0;
    }
  };

  const openMemoryOverlay = (ev: Event): void => {
    if (!ctx || !mounted) return;
    ev.preventDefault();
    ev.stopPropagation();
    ctx.portal.open('memory');
  };

  const onMemoryKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    openMemoryOverlay(ev);
  };

  const bindMemoryTarget = (el: HTMLElement): void => {
    if (hookListeners.has(el)) return;
    const onClick = (ev: MouseEvent): void => {
      openMemoryOverlay(ev);
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      onMemoryKeyDown(ev);
    };
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKeyDown);
    hookListeners.set(el, { onClick, onKeyDown });
  };

  const unbindMemoryTarget = (el: HTMLElement): void => {
    const handlers = hookListeners.get(el);
    if (!handlers) return;
    el.removeEventListener('click', handlers.onClick);
    el.removeEventListener('keydown', handlers.onKeyDown);
    hookListeners.delete(el);
  };

  const readScan = (): ScanSnapshot | null => {
    if (!mounted) return null;
    const streaming = isHostStreaming();
    const modelBrand = parseModelLabelInfo(getActiveModelLabel()).brand;
    const cv = document.querySelector<HTMLElement>(HOST_SEL.conversationView);

    const sparks: SparkPlan[] = [];
    const memCards: MemCardPlan[] = [];
    const liveSpins: LiveSpinPlan[] = [];
    const memHooks: MemHookPlan[] = [];
    const qcards: HTMLElement[] = [];
    let newChangedFilesCount = 0;

    if (cv) {
      const rawTriggers = cv.querySelectorAll<HTMLElement>(HOST_SEL.thinkingTrigger);
      const eligible: HTMLElement[] = [];
      for (let i = 0; i < rawTriggers.length; i += 1) {
        const trigger = rawTriggers[i];
        if (!trigger || trigger.closest(EXCLUDED_SPARK_SEL)) continue;
        eligible.push(trigger);
      }
      for (let i = 0; i < eligible.length; i += 1) {
        const trigger = eligible[i];
        if (!trigger) continue;
        const opState =
          trigger.getAttribute('data-op-thought-state') ??
          trigger.closest('[data-op-thought-state]')?.getAttribute('data-op-thought-state') ??
          '';
        const text = (trigger.textContent ?? '').trim();
        const isLast = i === eligible.length - 1;
        const sparkStreaming =
          opState === 'streaming' ||
          (streaming && isLast && (text.endsWith('...') || text.endsWith('…')));
        sparks.push({ trigger, brand: modelBrand, streaming: sparkStreaming });
      }

      const groupNodes = cv.querySelectorAll<HTMLElement>(LIVE_GROUP_SEL);
      for (let i = 0; i < groupNodes.length; i += 1) {
        const group = groupNodes[i];
        if (!group) continue;
        const isLive = group.querySelector(LIVE_INDICATOR_SEL) !== null;
        const markedLive = group.getAttribute(ATTR_LIVE_SPIN) === '1';
        if (isLive !== markedLive) {
          liveSpins.push({ el: group, active: isLive });
        }
        if (group.matches(HOST_SEL.toolGroup) && !memRendered.has(group) && !memChecked.has(group)) {
          const summary = inspectToolGroupFiber(group);
          if (summary) {
            memCards.push({ toolGroup: group, summary });
          } else if (!isLive) {
            memChecked.add(group);
          }
        }
      }

      const vp = cv.querySelector<HTMLElement>(HOST_SEL.autoscrollViewport);
      if (vp) {
        const rows = vp.querySelectorAll<HTMLElement>('div.w-full');
        for (let i = 0; i < rows.length; i += 1) {
          const row = rows[i];
          if (!row || hookChecked.has(row) || row.hasAttribute(ATTR_MEM_HOOK)) continue;
          if (row.closest(`[${ATTR_MEM_HOOK}]`)) {
            hookChecked.add(row);
            continue;
          }
          if (row.querySelector(MEM_HOOK_EXCLUDE_INNER_SEL)) {
            hookChecked.add(row);
            continue;
          }
          const text = (row.textContent ?? '').trim();
          if (!text || text.length > MAX_HOOK_TEXT_LEN || !MEM_HOOK_RE.test(text)) {
            hookChecked.add(row);
            continue;
          }
          const innerRows = row.querySelectorAll<HTMLElement>('div.w-full');
          let hasMatchingInner = false;
          for (let j = 0; j < innerRows.length; j += 1) {
            const inner = innerRows[j];
            if (inner && MEM_HOOK_RE.test((inner.textContent ?? '').trim())) {
              hasMatchingInner = true;
              break;
            }
          }
          if (hasMatchingInner) {
            hookChecked.add(row);
            continue;
          }
          memHooks.push({
            el: row,
            kind: MEM_RECALL_RE.test(text) ? 'recall' : 'session',
          });
        }
      }

      const rawQcards = cv.querySelectorAll<HTMLElement>(QCARD_SEL);
      for (let i = 0; i < rawQcards.length; i += 1) {
        const q = rawQcards[i];
        if (q && q.getAttribute(ATTR_QCARD) !== '1') {
          qcards.push(q);
        }
      }

      const cfHeaders = cv.querySelectorAll<HTMLElement>(HOST_SEL.changedFilesHeader);
      for (let i = 0; i < cfHeaders.length; i += 1) {
        const header = cfHeaders[i];
        if (!header || seenChangedFiles.has(header)) continue;
        seenChangedFiles.add(header);
        if (!needsSeedChangedFiles) {
          newChangedFilesCount += 1;
        }
      }
      needsSeedChangedFiles = false;
    }

    let streamDone: { durationMs: number; hasError: boolean } | null = null;
    if (!wasStreaming && streaming) {
      wasStreaming = true;
      streamStartMs = Date.now();
    } else if (wasStreaming && !streaming) {
      const durationMs = streamStartMs > 0 ? Math.max(0, Date.now() - streamStartMs) : 0;
      wasStreaming = false;
      streamStartMs = 0;
      streamDone = { durationMs, hasError: detectLastTurnHasError() };
    }

    return {
      sparks,
      memCards,
      memHooks,
      qcards,
      liveSpins,
      newChangedFilesCount,
      streamDone,
    };
  };

  const applyScan = (snap: ScanSnapshot | null): void => {
    if (!ctx || !mounted || !snap) return;
    const lang = ctx.getLanguage();

    for (const spark of Array.from(injectedSparks)) {
      if (!spark.isConnected) injectedSparks.delete(spark);
    }
    for (const card of Array.from(injectedMemCards)) {
      if (!card.isConnected) {
        unbindMemoryTarget(card);
        injectedMemCards.delete(card);
      }
    }
    for (const el of Array.from(hookListeners.keys())) {
      if (!el.isConnected) {
        unbindMemoryTarget(el);
      }
    }

    for (let i = 0; i < snap.sparks.length; i += 1) {
      const item = snap.sparks[i];
      if (!item || !item.trigger.isConnected) continue;
      let spark = item.trigger.querySelector<HTMLElement>(`.${SPARK_CLASS}`);
      if (!spark) {
        spark = createBrandGlyphElement(item.brand, 13, SPARK_CLASS);
        item.trigger.prepend(spark);
        injectedSparks.add(spark);
      }
      if (item.streaming) {
        if (spark.getAttribute('data-streaming') !== '1') {
          spark.setAttribute('data-streaming', '1');
        }
        if (item.trigger.getAttribute(ATTR_SPARK_STREAM) !== '1') {
          item.trigger.setAttribute(ATTR_SPARK_STREAM, '1');
        }
      } else {
        if (spark.hasAttribute('data-streaming')) {
          spark.removeAttribute('data-streaming');
        }
        if (item.trigger.hasAttribute(ATTR_SPARK_STREAM)) {
          item.trigger.removeAttribute(ATTR_SPARK_STREAM);
        }
      }
    }

    for (let i = 0; i < snap.memCards.length; i += 1) {
      const item = snap.memCards[i];
      if (!item || !item.toolGroup.isConnected || memRendered.has(item.toolGroup)) continue;
      const nextEl = item.toolGroup.nextElementSibling;
      if (nextEl?.classList.contains(MEM_CARD_CLASS)) {
        memRendered.add(item.toolGroup);
        continue;
      }
      const card = buildMemoryCard(lang, item.summary);
      bindMemoryTarget(card);
      item.toolGroup.after(card);
      injectedMemCards.add(card);
      memRendered.add(item.toolGroup);
    }

    for (let i = 0; i < snap.memHooks.length; i += 1) {
      const item = snap.memHooks[i];
      if (!item || !item.el.isConnected) continue;
      item.el.setAttribute(ATTR_MEM_HOOK, item.kind);
      if (!item.el.hasAttribute('tabindex')) {
        item.el.setAttribute('tabindex', '0');
      }
      bindMemoryTarget(item.el);
    }

    for (let i = 0; i < snap.qcards.length; i += 1) {
      const q = snap.qcards[i];
      if (q && q.isConnected) {
        q.setAttribute(ATTR_QCARD, '1');
      }
    }

    for (let i = 0; i < snap.liveSpins.length; i += 1) {
      const item = snap.liveSpins[i];
      if (!item || !item.el.isConnected) continue;
      if (item.active) {
        item.el.setAttribute(ATTR_LIVE_SPIN, '1');
      } else {
        item.el.removeAttribute(ATTR_LIVE_SPIN);
      }
    }

    if (snap.newChangedFilesCount > 0) {
      ctx.events.emit('files-changed');
    }
    if (snap.streamDone) {
      ctx.events.emit('stream-done', snap.streamDone);
    }
  };

  const runScheduledScan = (): void => {
    if (!ctx || !mounted) return;
    lastScanMs = Date.now();
    pendingRescan = false;
    ctx.scheduler.schedule<ScanSnapshot | null>({
      id: JOB_SCAN,
      read: readScan,
      write: applyScan,
    });
  };

  const requestScan = (forceImmediate: boolean = false): void => {
    if (!ctx || !mounted) return;
    if (forceImmediate || !isHostStreaming()) {
      clearThrottleTimer();
      runScheduledScan();
      return;
    }
    const elapsed = Date.now() - lastScanMs;
    if (elapsed >= STREAM_THROTTLE_MS) {
      clearThrottleTimer();
      runScheduledScan();
      return;
    }
    pendingRescan = true;
    if (throttleTimer === 0) {
      throttleTimer = window.setTimeout(() => {
        throttleTimer = 0;
        if (!mounted) return;
        if (pendingRescan || wasStreaming) {
          runScheduledScan();
        }
      }, Math.max(16, STREAM_THROTTLE_MS - elapsed));
    }
  };

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted) return;
    let relevant = false;
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec) continue;
      if (!recordTouchesConversation(rec)) continue;
      if (rec.type === 'childList' && rec.removedNodes.length === 0 && isOnlyOwnAddedNodes(rec.addedNodes)) {
        continue;
      }
      if (rec.type === 'childList' && rec.addedNodes.length > 0) {
        const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
        if (target) {
          const hostGroup = target.closest(HOST_SEL.toolGroup);
          if (hostGroup) {
            memChecked.delete(hostGroup);
          }
          if (!target.closest(MEM_HOOK_EXCLUDE_INNER_SEL)) {
            const hostRow = target.closest('div.w-full');
            if (hostRow) {
              hookChecked.delete(hostRow);
            }
          }
        }
      }
      relevant = true;
    }
    if (relevant) {
      requestScan(false);
    }
  };

  const handleRouteChange = (): void => {
    needsSeedChangedFiles = true;
    wasStreaming = isHostStreaming();
    streamStartMs = wasStreaming ? Date.now() : 0;
    requestScan(true);
  };

  return {
    id: 'exec-viz',

    isEnabled(config: SlateConfig): boolean {
      return config.execViz;
    },

    mount(nextCtx: RuntimeContext): void {
      if (mounted) return;
      ctx = nextCtx;
      mounted = true;
      needsSeedChangedFiles = true;
      wasStreaming = isHostStreaming();
      streamStartMs = wasStreaming ? Date.now() : 0;
      requestScan(true);
      unsubMutation = nextCtx.scheduler.onMutation(MUTATION_ID, handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange(ROUTE_ID, handleRouteChange);
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      clearThrottleTimer();
      pendingRescan = false;
      lastScanMs = 0;
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      ctx?.scheduler.cancel(JOB_SCAN);
      for (const el of Array.from(hookListeners.keys())) {
        unbindMemoryTarget(el);
      }
      hookListeners.clear();
      for (const spark of Array.from(injectedSparks)) {
        spark.remove();
      }
      injectedSparks.clear();
      const leftoverSparks = document.querySelectorAll(`.${SPARK_CLASS}`);
      for (let i = 0; i < leftoverSparks.length; i += 1) {
        leftoverSparks[i]?.remove();
      }
      for (const card of Array.from(injectedMemCards)) {
        card.remove();
      }
      injectedMemCards.clear();
      const leftoverCards = document.querySelectorAll(`.${MEM_CARD_CLASS}`);
      for (let i = 0; i < leftoverCards.length; i += 1) {
        leftoverCards[i]?.remove();
      }
      const attrTargets = [ATTR_SPARK_STREAM, ATTR_MEM_HOOK, ATTR_QCARD, ATTR_LIVE_SPIN];
      for (let i = 0; i < attrTargets.length; i += 1) {
        const attr = attrTargets[i];
        if (!attr) continue;
        const nodes = document.querySelectorAll(`[${attr}]`);
        for (let j = 0; j < nodes.length; j += 1) {
          nodes[j]?.removeAttribute(attr);
        }
      }
      memRendered = new WeakSet<Element>();
      memChecked = new WeakSet<Element>();
      hookChecked = new WeakSet<Element>();
      seenChangedFiles = new WeakSet<Element>();
      needsSeedChangedFiles = true;
      wasStreaming = false;
      streamStartMs = 0;
      ctx = null;
    },
  };
}
