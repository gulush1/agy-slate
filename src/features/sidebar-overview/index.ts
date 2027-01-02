import {
  HOST_SEL,
  RUNNING_STATUS_SEL,
  formatTokenCount,
  getActiveConversationId,
} from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';
import { t } from '../../shared/i18n';
import { clamp } from '../../shared/math';
import type { PulseContextSnapshot, PulseSnapshot, SwarmOverviewSnapshot } from '../../shared/protocol';

const ATTN_SEL = `${HOST_SEL.attentionDot}, .agy-row-status > span.relative`;

const ds = (s: string): string => 'data-slate-v2-' + s;
const ROW_ATTR = ds('row');
const HIDDEN_ATTR = ds('hidden');
const PROJ_CHILD_ATTR = ds('proj-child');
const PROJ_CHILD_LAST_ATTR = ds('proj-child-last');
const PROJ_INDENT_CLASS_RE = /\bpl-(?:[4-9]|1[0-2])\b/;
const OV_PAD_ATTR = ds('ov-pad');
const OV_PAD_VAR = '--sl-ov-pad';
const OV_ICO_ATTR = ds('ov-ico');
const OV_SHELL_ATTR = ds('ov-shell');
const OV_EMBED_ATTR = ds('ov-embed');
const ARIA_EXP = 'aria-expanded';
const TRIG_CLS = 'sv2-ov-trigger';

const JOB_ROWS = 'sidebar-overview:rows';
const JOB_OV = 'sidebar-overview:ov';

const RUN_HOLD_MS = 450;
const CTX_WARN_FRACTION = 0.75;
const CTX_DANGER_FRACTION = 0.88;
const SWARM_POLL_LIVE_MS = 3000;
const SWARM_POLL_IDLE_MS = 7000;
const MEMORY_WORKER_PREFIX = '[memory-worker]';
const SVG_NS = 'http://www.w3.org/2000/svg';

type RowState = 'running' | 'attn' | 'unread' | null;
type OverviewIconKey = 'subagents' | 'tasks' | 'goals' | 'artifacts';
type CtxSegId = 'messages' | 'tools' | 'system' | 'free';

const OV_ICON_RULES: ReadonlyArray<readonly [RegExp, OverviewIconKey]> = [
  [/subagent|субагент/i, 'subagents'],
  [/background|фонов|task|задач/i, 'tasks'],
  [/goal|цел/i, 'goals'],
  [/artifact|артефакт/i, 'artifacts'],
];

const OV_SHELL_EXCLUDED_SEL = `${HOST_SEL.overviewPanelHost}, ${HOST_SEL.overviewGutter}, ${HOST_SEL.baseUiPortal}, ${HOST_SEL.root}`;
const HIDDEN_BOX_ANC_SEL = '.hidden, [hidden], [inert], [aria-hidden="true"], [data-ending-style]';
const STREAM_CHAT_IGNORE_SEL = `${HOST_SEL.autoscrollViewport}, ${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}, ${HOST_SEL.subagentTabConversation}`;
const SIDEBAR_TOUCH_SEL = `${HOST_SEL.sidebar}, ${HOST_SEL.sidebarRow}`;
const OVERVIEW_TOUCH_SEL = `${HOST_SEL.overviewPanelHost}, ${HOST_SEL.overviewPanel}, ${HOST_SEL.overviewGutter}, ${HOST_SEL.conversationView}`;

const doc = (): Document => document;
const qs = <T extends Element = Element>(s: string, r: ParentNode = doc()): T | null =>
  r.querySelector<T>(s);
const qsa = <T extends Element = Element>(s: string, r: ParentNode = doc()): NodeListOf<T> =>
  r.querySelectorAll<T>(s);
const ga = (e: Element, k: string): string | null => e.getAttribute(k);
const sa = (e: Element, k: string, v: string): void => e.setAttribute(k, v);
const ra = (e: Element, k: string): void => e.removeAttribute(k);
const ha = (e: Element, k: string): boolean => e.hasAttribute(k);
const ap = (p: Element, ...n: Node[]): void => p.append(...n);
const mt = (e: Element, s: string): boolean => e.matches(s);
const cl = <T extends Element = Element>(e: Element, s: string): T | null => e.closest<T>(s);
const sat = (e: Element, m: Record<string, string>): void => {
  for (const [k, v] of Object.entries(m)) sa(e, k, v);
};
const setAttr = (e: Element, k: string, v: string | null): void => {
  if (v === null) {
    if (ha(e, k)) ra(e, k);
  } else if (ga(e, k) !== v) {
    sa(e, k, v);
  }
};
const hasCls = (e: Element, c: string): boolean => e.classList.contains(c);
const fmtTok = (n: number): string => formatTokenCount(n, { lower: true });
const stopT = (id: number): number => {
  if (id !== 0) window.clearTimeout(id);
  return 0;
};

const MODEL_RULES: ReadonlyArray<string | readonly [RegExp, string]> = [
  'Carbon',
  'Helium',
  'Neon',
  'Hydrogen',
  'Argon',
  [/flash[-_\s]?lite/, 'Flash Lite'],
  'Flash',
  [/\bpro\b|-pro(?:-|$)/, 'Pro'],
  'Opus',
  'Sonnet',
  'Haiku',
  'Orchestrator',
  [/gpt[-_\s]?5\.4/, 'GPT-5.4'],
  [/gpt[-_\s]?4o/, 'GPT-4o'],
];

function mutationNodesTouch(record: MutationRecord, selector: string): boolean {
  for (const list of [record.addedNodes, record.removedNodes]) {
    for (const n of list) {
      if (n instanceof Element && (mt(n, selector) || qs(selector, n) !== null)) return true;
    }
  }
  return false;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc().createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SEG_LABEL_KEYS: Record<CtxSegId, string> = {
  messages: 'overview.messages',
  tools: 'overview.tools',
  system: 'overview.system',
  free: 'overview.free',
};

interface RowPlan {
  el: HTMLElement;
  next: RowState;
  hide: boolean;
}

interface ProjChildPlan {
  el: HTMLElement;
  isChild: boolean;
  isLast: boolean;
}

interface RowsMeasure {
  plans: RowPlan[];
  projPlans: ProjChildPlan[];
  nextHoldDelayMs: number;
}

interface OverviewPadPlan {
  cv: HTMLElement;
  width: number;
}

interface OverviewIconPlan {
  btn: Element;
  key: OverviewIconKey;
}

interface OverviewMeasure {
  padPlans: OverviewPadPlan[];
  iconPlans: OverviewIconPlan[];
  shells: Element[];
  activePanel: HTMLElement | null;
  divideY: HTMLElement | null;
  staleEmbeds: Element[];
}

interface CtxSegmentRow {
  id: CtxSegId;
  tokens: number;
  pct: number;
}

interface EmbedRefs {
  root: HTMLDivElement;
  trigger: HTMLButtonElement;
  label: HTMLSpanElement;
  meta: HTMLSpanElement;
  body: HTMLDivElement;
}

const syncExp = (r: EmbedRefs, open: boolean): void => {
  sa(r.trigger, ARIA_EXP, open ? 'true' : 'false');
  r.body.hidden = !open;
};

function resolveOverviewIconKey(btn: Element): OverviewIconKey | null {
  const label = (qs('.agy-hover-label', btn)?.textContent ?? btn.textContent ?? '').trim();
  if (!label) return null;
  for (const [re, key] of OV_ICON_RULES) {
    if (re.test(label)) return key;
  }
  return null;
}

function classifySidebarRow(row: Element): RowState {
  if (qs(RUNNING_STATUS_SEL, row)) return 'running';
  if (qs(ATTN_SEL, row)) return 'attn';
  if (qs(HOST_SEL.statusUnreadDot, row)) return 'unread';
  return null;
}

function isMemoryWorkerRow(row: Element): boolean {
  const titleEl = qs('span.truncate', row) ?? qs('.truncate', row);
  const raw = (titleEl?.textContent ?? row.textContent ?? '').trim().toLowerCase();
  return raw.startsWith(MEMORY_WORKER_PREFIX);
}

function isPanelVisible(panel: HTMLElement): boolean {
  return (
    panel.isConnected &&
    !panel.hidden &&
    !hasCls(panel, 'hidden') &&
    !ha(panel, 'data-ending-style') &&
    panel.style.display !== 'none' &&
    cl(panel, HIDDEN_BOX_ANC_SEL) === null
  );
}

function formatShortSwarmModel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  for (const rule of MODEL_RULES) {
    if (typeof rule === 'string') {
      if (lower.includes(rule.toLowerCase())) return rule;
    } else if (rule[0].test(lower)) {
      return rule[1];
    }
  }
  const oMatch = /^(o[134])\b/.exec(lower);
  if (oMatch?.[1]) return oMatch[1].toUpperCase();
  return trimmed
    .replace(
      /(?:\s*\((?:extra\s+high|xhigh|max|high|medium|med|low|minimal)\)|[-_\s]+(?:xhigh|high|medium|med|low|minimal))+$/i,
      '',
    )
    .trim();
}

function createChevronSvg(): SVGSVGElement {
  const svg = doc().createElementNS(SVG_NS, 'svg');
  sat(svg, {
    class: 'sv2-ov-chev',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  const path = doc().createElementNS(SVG_NS, 'path');
  sa(path, 'd', 'm9 18 6-6-6-6');
  ap(svg, path);
  return svg;
}

function createEmbedShell(
  kind: 'context' | 'swarm',
  expanded: boolean,
  onToggle: () => void,
): EmbedRefs {
  const root = makeEl('div', 'p-1 sv2-ov-embed');
  sa(root, OV_EMBED_ATTR, kind);

  const trigger = makeEl('button', TRIG_CLS);
  trigger.type = 'button';
  sat(trigger, { [OV_ICO_ATTR]: kind, [ARIA_EXP]: expanded ? 'true' : 'false' });
  trigger.addEventListener('click', onToggle);

  const label = makeEl('span');
  const meta = makeEl('span', 'sv2-ov-meta');
  ap(trigger, label, meta, createChevronSvg());

  const body = makeEl('div', 'sv2-ov-body');
  body.hidden = !expanded;

  ap(root, trigger, body);
  return { root, trigger, label, meta, body };
}

function computeContextSegments(ctxSnap: PulseContextSnapshot): CtxSegmentRow[] {
  let msgTokens = 0;
  let toolTokens = 0;
  let sysTokens = 0;
  for (const item of ctxSnap.breakdown) {
    if (!item || !Number.isFinite(item.tokens)) continue;
    const tokens = Math.max(0, item.tokens);
    if (item.id === 'tools') {
      toolTokens += tokens;
    } else if (item.id === 'system') {
      sysTokens += tokens;
    } else {
      msgTokens += tokens;
    }
  }
  const maxTokens = Math.max(0, ctxSnap.maxTokens);
  const usedSum = msgTokens + toolTokens + sysTokens;
  if (usedSum <= 0 && ctxSnap.usedTokens > 0) {
    msgTokens = ctxSnap.usedTokens;
  }
  const freeTokens = Math.max(0, maxTokens - (msgTokens + toolTokens + sysTokens));
  const toPct = (tokens: number): number =>
    maxTokens > 0 ? clamp((tokens / maxTokens) * 100, 0, 100) : 0;

  return [
    { id: 'messages', tokens: msgTokens, pct: toPct(msgTokens) },
    { id: 'tools', tokens: toolTokens, pct: toPct(toolTokens) },
    { id: 'system', tokens: sysTokens, pct: toPct(sysTokens) },
    { id: 'free', tokens: freeTokens, pct: toPct(freeTokens) },
  ];
}

function clearRowAttrs(): void {
  for (const n of qsa(`[${ROW_ATTR}]`)) ra(n, ROW_ATTR);
  for (const el of qsa<HTMLElement>(`[${HIDDEN_ATTR}]`)) {
    el.hidden = false;
    ra(el, HIDDEN_ATTR);
  }
  for (const el of qsa(`[${PROJ_CHILD_ATTR}], [${PROJ_CHILD_LAST_ATTR}]`)) {
    ra(el, PROJ_CHILD_ATTR);
    ra(el, PROJ_CHILD_LAST_ATTR);
  }
}

function clearOverviewPads(): void {
  for (const el of qsa(`[${OV_PAD_ATTR}], [style*="${OV_PAD_VAR}"]`)) {
    if (!(el instanceof HTMLElement)) continue;
    ra(el, OV_PAD_ATTR);
    el.style.removeProperty(OV_PAD_VAR);
  }
}

function clearOverviewStamps(): void {
  for (const el of qsa(`[${OV_ICO_ATTR}], [${OV_SHELL_ATTR}]`)) {
    if (hasCls(el, TRIG_CLS)) continue;
    if (ha(el, OV_ICO_ATTR)) ra(el, OV_ICO_ATTR);
    if (ha(el, OV_SHELL_ATTR)) ra(el, OV_SHELL_ATTR);
  }
}

function clearAllEmbeds(): void {
  for (const el of qsa(`[${OV_EMBED_ATTR}]`)) el.remove();
}

export function createSidebarOverviewModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let config: SlateConfig | null = null;
  let mounted = false;

  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;
  let unsubConfig: (() => void) | null = null;
  let unsubActive: (() => void) | null = null;
  let unsubPulse: (() => void) | null = null;
  let releasePulse: (() => void) | null = null;

  let lastOvWidths = new WeakMap<HTMLElement, number>();
  let gutterObserver: ResizeObserver | null = null;
  let gutterWidths = new WeakMap<Element, number>();
  let observedGutters = new WeakSet<Element>();
  let lastRunningAt = new WeakMap<Element, number>();
  let lastRowCid = new WeakMap<Element, string>();
  let runHoldTimer = 0;

  let ctxEmbed: EmbedRefs | null = null;
  let swarmEmbed: EmbedRefs | null = null;
  let ctxExpanded = true;
  let swarmExpanded = false;
  let swarmUserToggled = false;
  let pulseSnapshot: PulseSnapshot | null = null;

  let overviewVisible = false;
  let activeCid: string | null = null;
  let swarmSnapshot: SwarmOverviewSnapshot | null = null;
  let swarmEtag = '';
  let swarmPollTimer = 0;
  let swarmInFlight = false;
  let swarmReqSeq = 0;

  const resetGutterObserver = (): void => {
    if (gutterObserver) {
      gutterObserver.disconnect();
      gutterObserver = null;
    }
    gutterWidths = new WeakMap<Element, number>();
    observedGutters = new WeakSet<Element>();
  };

  const ensureGutterObserver = (): ResizeObserver | null => {
    if (gutterObserver || typeof ResizeObserver !== 'function') return gutterObserver;
    gutterObserver = new ResizeObserver((entries) => {
      if (!mounted || !config?.flatOverview) return;
      let changed = false;
      for (const entry of entries) {
        const rawWidth = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
        const next = rawWidth >= 1 ? Math.round(rawWidth) : 0;
        if (gutterWidths.get(entry.target) !== next) {
          gutterWidths.set(entry.target, next);
          changed = true;
        }
      }
      if (changed) scheduleOverview();
    });
    return gutterObserver;
  };

  const measureGutterWidth = (gutter: Element | null): number => {
    if (!(gutter instanceof HTMLElement) || !isPanelVisible(gutter)) {
      return 0;
    }
    const observer = ensureGutterObserver();
    if (observer && !observedGutters.has(gutter)) {
      observer.observe(gutter);
      observedGutters.add(gutter);
    }
    if (gutterWidths.has(gutter)) {
      return gutterWidths.get(gutter) ?? 0;
    }
    const rect = gutter.getBoundingClientRect();
    const width = rect.width >= 1 ? Math.round(rect.width) : 0;
    gutterWidths.set(gutter, width);
    return width;
  };

  const renderContextEmbed = (): void => {
    if (!ctxEmbed || !ctx) return;
    const lang = ctx.getLanguage();
    const snap = pulseSnapshot?.context ?? null;

    ctxEmbed.label.textContent = t(lang, 'overview.context');
    syncExp(ctxEmbed, ctxExpanded);

    if (!snap) {
      ra(ctxEmbed.root, 'data-level');
      ctxEmbed.meta.textContent = '';
      ctxEmbed.body.replaceChildren(
        makeEl(
          'div',
          'sv2-ov-empty',
          pulseSnapshot && pulseSnapshot.updatedAt > 0
            ? t(lang, 'overview.noActiveChat')
            : t(lang, 'overview.readingContext'),
        ),
      );
      return;
    }

    const fraction = clamp(snap.fraction, 0, 1);
    const pct = Math.round(fraction * 100);
    const level =
      fraction >= CTX_DANGER_FRACTION
        ? 'crit'
        : fraction >= CTX_WARN_FRACTION
          ? 'warn'
          : 'normal';
    sa(ctxEmbed.root, 'data-level', level);
    ctxEmbed.meta.textContent = `${fmtTok(snap.usedTokens)} / ${fmtTok(snap.maxTokens)} (${pct}%)`;

    const segments = computeContextSegments(snap);
    const bar = makeEl('div', 'sv2-ov-ctx-bar');
    sat(bar, {
      role: 'progressbar',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(pct),
    });

    for (let i = 0; i < 3; i += 1) {
      const seg = segments[i];
      if (!seg || seg.pct <= 0) continue;
      const span = makeEl('span', 'sv2-ov-ctx-seg');
      sa(span, 'data-seg', seg.id);
      span.style.width = `${seg.pct}%`;
      ap(bar, span);
    }

    const list = makeEl('div', 'sv2-ov-ctx-list');
    for (const seg of segments) {
      const row = makeEl('div', 'sv2-ov-ctx-row');
      const dot = makeEl('span', 'sv2-ov-ctx-dot');
      sat(dot, { 'data-seg': seg.id, 'aria-hidden': 'true' });
      ap(
        row,
        dot,
        makeEl('span', 'sv2-ov-ctx-label', t(lang, SEG_LABEL_KEYS[seg.id])),
        makeEl('span', 'sv2-ov-ctx-tokens', fmtTok(seg.tokens)),
        makeEl('span', 'sv2-ov-ctx-pct', `${Math.round(seg.pct)}%`),
      );
      ap(list, row);
    }

    ctxEmbed.body.replaceChildren(bar, list);
  };

  const renderSwarmEmbed = (): void => {
    if (!swarmEmbed || !ctx) return;
    const snap = swarmSnapshot;
    if (!snap) {
      swarmEmbed.root.hidden = true;
      return;
    }
    swarmEmbed.root.hidden = false;

    const lang = ctx.getLanguage();
    swarmEmbed.label.textContent = t(lang, 'overview.swarm');
    swarmEmbed.meta.textContent =
      snap.liveCount > 0
        ? t(lang, 'overview.swarm.live', { count: snap.liveCount })
        : snap.totalTasks > 0
          ? `${snap.doneTasks}/${snap.totalTasks}`
          : '';
    syncExp(swarmEmbed, swarmExpanded);

    const children: Node[] = [];
    const activeWorkers = snap.workers.filter(
      (w) => w && (w.state === 'working' || w.state === 'error'),
    );

    if (activeWorkers.length > 0) {
      const workersWrap = makeEl('div', 'sv2-ov-swm-workers');
      for (const w of activeWorkers) {
        const item = makeEl('div', 'sv2-ov-swm-worker');
        sa(item, 'data-state', w.state);

        const top = makeEl('div', 'sv2-ov-swm-worker-top');
        const nameEl = makeEl('span', 'sv2-ov-swm-name', w.name);
        sa(nameEl, 'data-state', w.state);
        ap(top, nameEl);

        if (w.model) {
          const shortModel = formatShortSwarmModel(w.model);
          if (shortModel) {
            const modelEl = makeEl('span', 'sv2-ov-swm-model', shortModel);
            if (shortModel !== w.model) modelEl.title = w.model;
            ap(top, modelEl);
          }
        }
        ap(item, top);

        if (w.summary) ap(item, makeEl('div', 'sv2-ov-swm-summary', w.summary));
        ap(workersWrap, item);
      }
      children.push(workersWrap);
    }

    if (snap.groups.length > 0) {
      const groupsWrap = makeEl('div', 'sv2-ov-swm-groups');
      for (const g of snap.groups) {
        if (!g) continue;
        const row = makeEl('div', 'sv2-ov-swm-group');
        ap(
          row,
          makeEl('span', 'sv2-ov-swm-group-title', g.title),
          makeEl('span', 'sv2-ov-swm-group-count', `${g.done}/${g.total}`),
        );
        ap(groupsWrap, row);
      }
      children.push(groupsWrap);
    }

    if (children.length === 0) {
      children.push(makeEl('div', 'sv2-ov-empty', snap.title || '—'));
    }

    swarmEmbed.body.replaceChildren(...children);
  };

  const ensureContextEmbed = (): EmbedRefs => {
    if (ctxEmbed) return ctxEmbed;
    const shell = createEmbedShell('context', ctxExpanded, () => {
      ctxExpanded = !ctxExpanded;
      if (ctxEmbed) syncExp(ctxEmbed, ctxExpanded);
      if (ctxExpanded && !pulseSnapshot?.context) {
        void ctx?.pulseStore.refresh(true);
      }
    });
    ctxEmbed = shell;
    return shell;
  };

  const ensureSwarmEmbed = (): EmbedRefs => {
    if (swarmEmbed) return swarmEmbed;
    const shell = createEmbedShell('swarm', swarmExpanded, () => {
      swarmUserToggled = true;
      swarmExpanded = !swarmExpanded;
      if (swarmEmbed) syncExp(swarmEmbed, swarmExpanded);
    });
    shell.root.hidden = swarmSnapshot === null;
    swarmEmbed = shell;
    return shell;
  };

  const detachContextEmbed = (): void => {
    ctxEmbed?.root.remove();
    ctxEmbed = null;
  };

  const detachSwarmEmbed = (): void => {
    swarmEmbed?.root.remove();
    swarmEmbed = null;
  };

  const detachPulseStore = (): void => {
    unsubPulse?.();
    unsubPulse = null;
    releasePulse?.();
    releasePulse = null;
    pulseSnapshot = null;
  };

  const syncPulseStoreSubscription = (): void => {
    const want = Boolean(mounted && ctx && config?.flatOverview && config?.pulse);
    if (want && ctx && !releasePulse) {
      releasePulse = ctx.pulseStore.retain();
      pulseSnapshot = ctx.pulseStore.getSnapshot();
      unsubPulse = ctx.pulseStore.subscribe((next) => {
        if (!mounted) return;
        pulseSnapshot = next;
        renderContextEmbed();
      });
    } else if (!want) {
      detachPulseStore();
      detachContextEmbed();
    }
  };

  const scheduleNextSwarmPoll = (): void => {
    swarmPollTimer = stopT(swarmPollTimer);
    if (!mounted || !ctx || !config?.flatOverview) return;
    if (!overviewVisible || !ctx.isWindowActive() || !activeCid) return;
    const delay =
      swarmSnapshot && swarmSnapshot.liveCount > 0 ? SWARM_POLL_LIVE_MS : SWARM_POLL_IDLE_MS;
    swarmPollTimer = window.setTimeout(() => {
      swarmPollTimer = 0;
      void fetchSwarmOverview();
    }, delay);
  };

  const resetSwarmState = (): void => {
    swarmEtag = '';
    swarmSnapshot = null;
    swarmUserToggled = false;
    swarmExpanded = false;
    renderSwarmEmbed();
  };

  const syncActiveCid = (stopPoll = false): string | null => {
    const cid = getActiveConversationId();
    const cidKey = cid?.toLowerCase() ?? null;
    if (cidKey !== activeCid) {
      activeCid = cidKey;
      resetSwarmState();
      if (stopPoll) stopSwarmPoll();
      if (cid && config?.pulse) {
        void ctx?.pulseStore.refresh(false);
      }
    }
    return cid;
  };

  const fetchSwarmOverview = async (): Promise<void> => {
    if (!mounted || !ctx || !config?.flatOverview) return;
    if (!overviewVisible || !ctx.isWindowActive()) {
      swarmPollTimer = stopT(swarmPollTimer);
      return;
    }
    const cid = syncActiveCid();
    const reqKey = activeCid;
    if (!cid || !reqKey) {
      swarmPollTimer = stopT(swarmPollTimer);
      return;
    }
    if (swarmInFlight) return;
    swarmInFlight = true;
    const reqSeq = ++swarmReqSeq;
    try {
      const res = await ctx.bridge.readSwarmOverview({
        conversationId: cid,
        etag: swarmEtag || undefined,
      });
      if (!mounted || !config?.flatOverview || reqSeq !== swarmReqSeq || reqKey !== activeCid) {
        return;
      }
      if (res.ok && res.data) {
        swarmEtag = res.data.etag || '';
        if (!res.data.unchanged) {
          swarmSnapshot = res.data.swarm;
          if (!swarmUserToggled) {
            swarmExpanded = Boolean(swarmSnapshot && swarmSnapshot.liveCount > 0);
          }
          renderSwarmEmbed();
        }
      }
    } catch {
      void 0;
    } finally {
      if (reqSeq === swarmReqSeq) {
        swarmInFlight = false;
        scheduleNextSwarmPoll();
      }
    }
  };

  const stopSwarmPoll = (): void => {
    swarmPollTimer = stopT(swarmPollTimer);
    swarmReqSeq += 1;
    swarmInFlight = false;
  };

  const scheduleRows = (): void => {
    if (!ctx || !mounted || !config?.sidebarPolish) return;
    ctx.scheduler.schedule<RowsMeasure>({
      id: JOB_ROWS,
      read: () => {
        const plans: RowPlan[] = [];
        const now = Date.now();
        let nextHoldDelayMs = 0;

        for (const row of qsa<HTMLElement>(HOST_SEL.sidebarRow)) {
          const cid = ga(row, 'data-cascade-id') ?? '';
          const prevCid = lastRowCid.get(row);
          if (prevCid !== undefined && prevCid !== cid) {
            lastRunningAt.delete(row);
          }
          lastRowCid.set(row, cid);

          const raw = classifySidebarRow(row);
          let next = raw;
          if (raw === 'running') {
            lastRunningAt.set(row, now);
          } else {
            const lastRun = lastRunningAt.get(row);
            if (lastRun !== undefined) {
              const elapsed = now - lastRun;
              if (elapsed < RUN_HOLD_MS) {
                next = 'running';
                const remaining = RUN_HOLD_MS - elapsed;
                if (nextHoldDelayMs === 0 || remaining < nextHoldDelayMs) {
                  nextHoldDelayMs = remaining;
                }
              } else {
                lastRunningAt.delete(row);
              }
            }
          }

          const hide = isMemoryWorkerRow(row);
          if (ga(row, ROW_ATTR) !== next || (ga(row, HIDDEN_ATTR) === '1') !== hide || row.hidden !== hide) {
            plans.push({ el: row, next, hide });
          }
        }

        const entries: Array<{ el: HTMLElement; idx: number; isChild: boolean }> = [];
        for (const item of qsa<HTMLElement>(`${HOST_SEL.sidebar} [data-index]`)) {
          const idxRaw = ga(item, 'data-index');
          const idx = idxRaw !== null && idxRaw.trim() !== '' ? Number(idxRaw) : Number.NaN;
          if (!Number.isFinite(idx)) continue;
          const first = item.firstElementChild;
          const cls = typeof item.className === 'string' ? item.className : '';
          const isChild =
            !item.hidden &&
            first instanceof HTMLElement &&
            !mt(first, '[data-testid="project-header-container"], [data-testid$="section-header"]') &&
            (hasCls(item, 'pl-5') || PROJ_INDENT_CLASS_RE.test(cls));
          entries.push({ el: item, idx, isChild });
        }
        entries.sort((a, b) => a.idx - b.idx);

        const projPlans: ProjChildPlan[] = [];
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          if (!entry) continue;
          const nextEntry = entries[i + 1];
          const isLast =
            entry.isChild &&
            (!nextEntry || !nextEntry.isChild || nextEntry.idx !== entry.idx + 1);
          if (
            (ga(entry.el, PROJ_CHILD_ATTR) === '1') !== entry.isChild ||
            (ga(entry.el, PROJ_CHILD_LAST_ATTR) === '1') !== isLast
          ) {
            projPlans.push({ el: entry.el, isChild: entry.isChild, isLast });
          }
        }

        return { plans, projPlans, nextHoldDelayMs };
      },
      write: ({ plans, projPlans, nextHoldDelayMs }) => {
        if (!mounted || !config?.sidebarPolish) return;
        for (const plan of plans) {
          if (!plan.el.isConnected) continue;
          setAttr(plan.el, ROW_ATTR, plan.next);
          if (plan.hide) {
            setAttr(plan.el, HIDDEN_ATTR, '1');
            if (!plan.el.hidden) plan.el.hidden = true;
          } else if (ha(plan.el, HIDDEN_ATTR)) {
            plan.el.hidden = false;
            ra(plan.el, HIDDEN_ATTR);
          }
        }
        for (const plan of projPlans) {
          if (!plan.el.isConnected) continue;
          setAttr(plan.el, PROJ_CHILD_ATTR, plan.isChild ? '1' : null);
          setAttr(plan.el, PROJ_CHILD_LAST_ATTR, plan.isLast ? '1' : null);
        }
        runHoldTimer = stopT(runHoldTimer);
        if (nextHoldDelayMs > 0) {
          runHoldTimer = window.setTimeout(() => {
            runHoldTimer = 0;
            scheduleRows();
          }, Math.max(nextHoldDelayMs, 16));
        }
      },
    });
  };

  const scheduleOverview = (): void => {
    if (!ctx || !mounted || !config?.flatOverview) return;
    ctx.scheduler.schedule<OverviewMeasure>({
      id: JOB_OV,
      read: () => {
        const padPlans: OverviewPadPlan[] = [];
        const iconPlans: OverviewIconPlan[] = [];
        const shells: Element[] = [];
        const covered = new Set<HTMLElement>();
        const hosts = qsa(HOST_SEL.overviewPanelHost);

        const pushPlan = (cv: HTMLElement, width: number): void => {
          covered.add(cv);
          const prev = lastOvWidths.get(cv) ?? 0;
          const hasAttr = ga(cv, OV_PAD_ATTR) === '1';
          if (width >= 1) {
            if (!hasAttr || Math.abs(width - prev) >= 1) {
              padPlans.push({ cv, width });
            }
          } else if (hasAttr || prev !== 0 || cv.style.getPropertyValue(OV_PAD_VAR) !== '') {
            padPlans.push({ cv, width: 0 });
          }
        };

        if (hosts.length > 0) {
          for (const host of hosts) {
            const cv = qs<HTMLElement>(HOST_SEL.conversationView, host);
            if (!cv) continue;
            pushPlan(cv, measureGutterWidth(qs(HOST_SEL.overviewGutter, host)));
          }
        } else {
          const cv = qs<HTMLElement>(HOST_SEL.conversationView);
          if (cv) pushPlan(cv, measureGutterWidth(qs(HOST_SEL.overviewGutter)));
        }

        for (const el of qsa<HTMLElement>(`[${OV_PAD_ATTR}]`)) {
          if (!covered.has(el)) padPlans.push({ cv: el, width: 0 });
        }

        let activePanel: HTMLElement | null = null;
        let divideY: HTMLElement | null = null;

        for (const panel of qsa<HTMLElement>(HOST_SEL.overviewPanel)) {
          const parent = panel.parentElement;
          if (
            parent &&
            parent.tagName === 'DIV' &&
            parent !== doc().body &&
            parent.childElementCount === 1 &&
            !mt(parent, OV_SHELL_EXCLUDED_SEL) &&
            ga(parent, OV_SHELL_ATTR) !== '1'
          ) {
            shells.push(parent);
          }
          for (const btn of qsa('.p-1 > button', panel)) {
            if (hasCls(btn, TRIG_CLS)) continue;
            const key = resolveOverviewIconKey(btn);
            if (key && ga(btn, OV_ICO_ATTR) !== key) iconPlans.push({ btn, key });
          }
          if (!activePanel && isPanelVisible(panel)) {
            const inner = qs<HTMLElement>(':scope > .divide-y', panel);
            if (inner) {
              activePanel = panel;
              divideY = inner;
            }
          }
        }

        const staleEmbeds: Element[] = [];
        for (const node of qsa(`[${OV_EMBED_ATTR}]`)) {
          if (node !== ctxEmbed?.root && node !== swarmEmbed?.root) staleEmbeds.push(node);
        }

        return { padPlans, iconPlans, shells, activePanel, divideY, staleEmbeds };
      },
      write: ({ padPlans, iconPlans, shells, divideY, staleEmbeds }) => {
        if (!mounted || !config?.flatOverview) return;
        for (const node of staleEmbeds) node.remove();
        for (const plan of padPlans) {
          if (!plan.cv.isConnected) continue;
          if (plan.width >= 1) {
            plan.cv.style.setProperty(OV_PAD_VAR, `${plan.width}px`);
            setAttr(plan.cv, OV_PAD_ATTR, '1');
            lastOvWidths.set(plan.cv, plan.width);
          } else {
            plan.cv.style.removeProperty(OV_PAD_VAR);
            ra(plan.cv, OV_PAD_ATTR);
            lastOvWidths.delete(plan.cv);
          }
        }
        for (const shell of shells) {
          if (shell.isConnected) setAttr(shell, OV_SHELL_ATTR, '1');
        }
        for (const plan of iconPlans) {
          if (plan.btn.isConnected) setAttr(plan.btn, OV_ICO_ATTR, plan.key);
        }

        const nextVisible = Boolean(divideY && divideY.isConnected);
        const wasVisible = overviewVisible;
        overviewVisible = nextVisible;

        if (!divideY || !divideY.isConnected) {
          stopSwarmPoll();
          return;
        }

        if (config.pulse) {
          const contextEl = ensureContextEmbed();
          if (contextEl.root.parentElement !== divideY) ap(divideY, contextEl.root);
          renderContextEmbed();
        } else {
          detachContextEmbed();
        }

        const swarmEl = ensureSwarmEmbed();
        if (swarmEl.root.parentElement !== divideY) ap(divideY, swarmEl.root);
        renderSwarmEmbed();

        syncActiveCid(true);

        if (ctx?.isWindowActive() && activeCid && (!wasVisible || swarmPollTimer === 0)) {
          void fetchSwarmOverview();
        }
      },
    });
  };

  const handleResize = (): void => {
    scheduleOverview();
  };

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted || !config) return;
    let needRows = false;
    let needOv = false;

    for (const record of records) {
      const el = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!el || cl(el, '.sv2-ov-embed') || cl(el, STREAM_CHAT_IGNORE_SEL)) continue;
      if (cl(el, HOST_SEL.baseUiPortal)) {
        if (
          config.flatOverview &&
          !needOv &&
          (cl(el, HOST_SEL.overviewPanel) !== null ||
            (record.type === 'childList' && mutationNodesTouch(record, HOST_SEL.overviewPanel)))
        ) {
          needOv = true;
        }
        continue;
      }

      const inSidebar = cl(el, HOST_SEL.sidebar) !== null;
      const inOverview =
        mt(el, HOST_SEL.overviewPanelHost) ||
        cl(el, HOST_SEL.overviewPanel) !== null ||
        cl(el, HOST_SEL.overviewGutter) !== null;
      const inConversation = cl(el, HOST_SEL.conversationView) !== null;

      if (config.sidebarPolish && !needRows) {
        if (inSidebar) {
          needRows = true;
        } else if (
          record.type === 'childList' &&
          !inConversation &&
          !inOverview &&
          mutationNodesTouch(record, SIDEBAR_TOUCH_SEL)
        ) {
          needRows = true;
        }
      }

      if (config.flatOverview && !needOv) {
        if (
          inOverview ||
          (mt(el, HOST_SEL.conversationView) &&
            (record.type !== 'attributes' || record.attributeName !== 'style'))
        ) {
          needOv = true;
        } else if (
          record.type === 'childList' &&
          !inConversation &&
          !inSidebar &&
          mutationNodesTouch(record, OVERVIEW_TOUCH_SEL)
        ) {
          needOv = true;
        }
      }

      if (needRows && needOv) break;
    }

    if (needRows) scheduleRows();
    if (needOv) scheduleOverview();
  };

  const handleRouteChange = (): void => {
    stopSwarmPoll();
    activeCid = getActiveConversationId()?.toLowerCase() ?? null;
    resetSwarmState();
    renderContextEmbed();
    scheduleRows();
    scheduleOverview();
  };

  return {
    id: 'sidebar-overview',

    isEnabled(nextConfig: SlateConfig): boolean {
      return nextConfig.sidebarPolish || nextConfig.flatOverview;
    },

    mount(nextCtx: RuntimeContext): void {
      if (mounted) return;
      ctx = nextCtx;
      config = nextCtx.getConfig();
      mounted = true;
      activeCid = getActiveConversationId()?.toLowerCase() ?? null;

      syncPulseStoreSubscription();

      if (config.sidebarPolish) {
        scheduleRows();
      }
      if (config.flatOverview) {
        ensureGutterObserver();
        scheduleOverview();
      }

      window.addEventListener('resize', handleResize, { passive: true });
      unsubMutation = nextCtx.scheduler.onMutation('sidebar-overview:mut', handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange('sidebar-overview:route', handleRouteChange);
      unsubConfig = nextCtx.subscribeConfig((nextCfg) => {
        if (!mounted) return;
        config = nextCfg;
        syncPulseStoreSubscription();
        renderContextEmbed();
        renderSwarmEmbed();
      });
      unsubActive = nextCtx.subscribeWindowActive((active) => {
        if (!mounted) return;
        if (active && config?.flatOverview && overviewVisible) {
          void fetchSwarmOverview();
        } else {
          stopSwarmPoll();
        }
      });
    },

    update(nextConfig: SlateConfig): void {
      const prev = config;
      config = nextConfig;
      if (!mounted || !prev) return;

      syncPulseStoreSubscription();

      if (!prev.sidebarPolish && nextConfig.sidebarPolish) {
        scheduleRows();
      } else if (prev.sidebarPolish && !nextConfig.sidebarPolish) {
        ctx?.scheduler.cancel(JOB_ROWS);
        runHoldTimer = stopT(runHoldTimer);
        lastRunningAt = new WeakMap<Element, number>();
        lastRowCid = new WeakMap<Element, string>();
        clearRowAttrs();
      }

      if (!prev.flatOverview && nextConfig.flatOverview) {
        ensureGutterObserver();
        scheduleOverview();
      } else if (prev.flatOverview && !nextConfig.flatOverview) {
        ctx?.scheduler.cancel(JOB_OV);
        stopSwarmPoll();
        resetGutterObserver();
        overviewVisible = false;
        detachContextEmbed();
        detachSwarmEmbed();
        clearAllEmbeds();
        lastOvWidths = new WeakMap<HTMLElement, number>();
        clearOverviewPads();
        clearOverviewStamps();
      } else if (prev.pulse !== nextConfig.pulse && nextConfig.flatOverview) {
        scheduleOverview();
      }
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      window.removeEventListener('resize', handleResize);
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      unsubConfig?.();
      unsubConfig = null;
      unsubActive?.();
      unsubActive = null;
      ctx?.scheduler.cancel(JOB_ROWS);
      ctx?.scheduler.cancel(JOB_OV);
      runHoldTimer = stopT(runHoldTimer);
      stopSwarmPoll();
      resetGutterObserver();
      detachPulseStore();
      detachContextEmbed();
      detachSwarmEmbed();
      clearAllEmbeds();
      lastOvWidths = new WeakMap<HTMLElement, number>();
      lastRunningAt = new WeakMap<Element, number>();
      lastRowCid = new WeakMap<Element, string>();
      clearRowAttrs();
      clearOverviewPads();
      clearOverviewStamps();
      overviewVisible = false;
      activeCid = null;
      swarmSnapshot = null;
      swarmEtag = '';
      swarmUserToggled = false;
      swarmExpanded = false;
      ctxExpanded = true;
      ctx = null;
      config = null;
    },
  };
}
