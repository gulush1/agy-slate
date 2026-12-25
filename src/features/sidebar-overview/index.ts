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

const ROW_ATTR = 'data-slate-v2-row';
const HIDDEN_ATTR = 'data-slate-v2-hidden';
const PROJ_CHILD_ATTR = 'data-slate-v2-proj-child';
const PROJ_CHILD_LAST_ATTR = 'data-slate-v2-proj-child-last';
const PROJ_INDENT_CLASS_RE = /\bpl-(?:[4-9]|1[0-2])\b/;
const OV_PAD_ATTR = 'data-slate-v2-ov-pad';
const OV_PAD_VAR = '--sl-ov-pad';
const OV_ICO_ATTR = 'data-slate-v2-ov-ico';
const OV_SHELL_ATTR = 'data-slate-v2-ov-shell';
const OV_EMBED_ATTR = 'data-slate-v2-ov-embed';
const OV_STEALTH_ATTR = 'data-slate-v2-ov-stealth';

const PLUGINS_ROW_SEL = '[data-testid="overview-panel-row-plugins"], [data-testid="plugins-button"]';
const SWARM_BOARD_ITEM_SEL = '[data-testid="plugins-submenu-item"][data-sidecar-id="swarm/swarm_board"]';

const JOB_ROWS = 'sidebar-overview:rows';
const JOB_OV = 'sidebar-overview:ov';

const RUN_HOLD_MS = 450;
const CTX_WARN_FRACTION = 0.75;
const CTX_DANGER_FRACTION = 0.88;
const SWARM_POLL_LIVE_MS = 3000;
const SWARM_POLL_IDLE_MS = 7000;
const STEALTH_MAX_MS = 450;
const STEALTH_RETRY_MS = 40;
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

function mutationNodesTouch(record: MutationRecord, selector: string): boolean {
  for (let i = 0; i < record.addedNodes.length; i += 1) {
    const n = record.addedNodes[i];
    if (n instanceof Element && (n.matches(selector) || n.querySelector(selector) !== null)) {
      return true;
    }
  }
  for (let i = 0; i < record.removedNodes.length; i += 1) {
    const n = record.removedNodes[i];
    if (n instanceof Element && (n.matches(selector) || n.querySelector(selector) !== null)) {
      return true;
    }
  }
  return false;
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

interface ContextEmbedRefs {
  root: HTMLDivElement;
  trigger: HTMLButtonElement;
  label: HTMLSpanElement;
  meta: HTMLSpanElement;
  body: HTMLDivElement;
}

interface SwarmEmbedRefs {
  root: HTMLDivElement;
  trigger: HTMLButtonElement;
  label: HTMLSpanElement;
  meta: HTMLSpanElement;
  body: HTMLDivElement;
}

function resolveOverviewIconKey(btn: Element): OverviewIconKey | null {
  const label = (btn.querySelector('.agy-hover-label')?.textContent ?? btn.textContent ?? '').trim();
  if (!label) return null;
  for (let i = 0; i < OV_ICON_RULES.length; i += 1) {
    const rule = OV_ICON_RULES[i];
    if (rule && rule[0].test(label)) return rule[1];
  }
  return null;
}

function classifySidebarRow(row: Element): RowState {
  if (row.querySelector(RUNNING_STATUS_SEL)) {
    return 'running';
  }
  if (row.querySelector(ATTN_SEL)) {
    return 'attn';
  }
  if (row.querySelector(HOST_SEL.statusUnreadDot)) {
    return 'unread';
  }
  return null;
}

function isMemoryWorkerRow(row: Element): boolean {
  const titleEl = row.querySelector('span.truncate') ?? row.querySelector('.truncate');
  const raw = (titleEl?.textContent ?? row.textContent ?? '').trim().toLowerCase();
  return raw.startsWith(MEMORY_WORKER_PREFIX);
}

function isPanelVisible(panel: HTMLElement): boolean {
  return (
    panel.isConnected &&
    !panel.hidden &&
    !panel.classList.contains('hidden') &&
    !panel.hasAttribute('data-ending-style') &&
    panel.style.display !== 'none' &&
    panel.closest(HIDDEN_BOX_ANC_SEL) === null
  );
}

function measureGutterWidth(gutter: Element | null): number {
  if (!(gutter instanceof HTMLElement) || !isPanelVisible(gutter)) {
    return 0;
  }
  const rect = gutter.getBoundingClientRect();
  return rect.width >= 1 ? Math.round(rect.width) : 0;
}

function formatShortSwarmModel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower.includes('carbon')) return 'Carbon';
  if (lower.includes('helium')) return 'Helium';
  if (lower.includes('neon')) return 'Neon';
  if (lower.includes('hydrogen')) return 'Hydrogen';
  if (lower.includes('argon')) return 'Argon';
  if (/flash[-_\s]?lite/.test(lower)) return 'Flash Lite';
  if (lower.includes('flash')) return 'Flash';
  if (/\bpro\b|-pro(?:-|$)/.test(lower)) return 'Pro';
  if (lower.includes('opus')) return 'Opus';
  if (lower.includes('sonnet')) return 'Sonnet';
  if (lower.includes('haiku')) return 'Haiku';
  if (lower.includes('orchestrator')) return 'Orchestrator';
  if (/gpt[-_\s]?5\.4/.test(lower)) return 'GPT-5.4';
  if (/gpt[-_\s]?4o/.test(lower)) return 'GPT-4o';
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
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'sv2-ov-chev');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'm9 18 6-6-6-6');
  svg.appendChild(path);
  return svg;
}

function createEmbedShell(
  kind: 'context' | 'swarm',
  expanded: boolean,
  onToggle: () => void,
): {
  root: HTMLDivElement;
  trigger: HTMLButtonElement;
  label: HTMLSpanElement;
  meta: HTMLSpanElement;
  body: HTMLDivElement;
} {
  const root = document.createElement('div');
  root.className = 'p-1 sv2-ov-embed';
  root.setAttribute(OV_EMBED_ATTR, kind);

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'sv2-ov-trigger';
  trigger.setAttribute(OV_ICO_ATTR, kind);
  trigger.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  trigger.addEventListener('click', onToggle);

  const label = document.createElement('span');
  const meta = document.createElement('span');
  meta.className = 'sv2-ov-meta';

  trigger.appendChild(label);
  trigger.appendChild(meta);
  trigger.appendChild(createChevronSvg());

  const body = document.createElement('div');
  body.className = 'sv2-ov-body';
  body.hidden = !expanded;

  root.appendChild(trigger);
  root.appendChild(body);
  return { root, trigger, label, meta, body };
}

function computeContextSegments(ctxSnap: PulseContextSnapshot): CtxSegmentRow[] {
  let msgTokens = 0;
  let toolTokens = 0;
  let sysTokens = 0;
  for (let i = 0; i < ctxSnap.breakdown.length; i += 1) {
    const item = ctxSnap.breakdown[i];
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
  const nodes = document.querySelectorAll(`[${ROW_ATTR}]`);
  for (let i = 0; i < nodes.length; i += 1) {
    nodes[i]?.removeAttribute(ROW_ATTR);
  }
  const hiddenRows = document.querySelectorAll<HTMLElement>(`[${HIDDEN_ATTR}]`);
  for (let i = 0; i < hiddenRows.length; i += 1) {
    const el = hiddenRows[i];
    if (!el) continue;
    el.hidden = false;
    el.removeAttribute(HIDDEN_ATTR);
  }
  const projChildren = document.querySelectorAll(`[${PROJ_CHILD_ATTR}], [${PROJ_CHILD_LAST_ATTR}]`);
  for (let i = 0; i < projChildren.length; i += 1) {
    const el = projChildren[i];
    if (!el) continue;
    el.removeAttribute(PROJ_CHILD_ATTR);
    el.removeAttribute(PROJ_CHILD_LAST_ATTR);
  }
}

function clearOverviewPads(): void {
  const marked = document.querySelectorAll(`[${OV_PAD_ATTR}], [style*="${OV_PAD_VAR}"]`);
  for (let i = 0; i < marked.length; i += 1) {
    const el = marked[i];
    if (!(el instanceof HTMLElement)) continue;
    el.removeAttribute(OV_PAD_ATTR);
    el.style.removeProperty(OV_PAD_VAR);
  }
}

function clearOverviewStamps(): void {
  const stamped = document.querySelectorAll(`[${OV_ICO_ATTR}], [${OV_SHELL_ATTR}]`);
  for (let i = 0; i < stamped.length; i += 1) {
    const el = stamped[i];
    if (!el || el.classList.contains('sv2-ov-trigger')) continue;
    if (el.hasAttribute(OV_ICO_ATTR)) el.removeAttribute(OV_ICO_ATTR);
    if (el.hasAttribute(OV_SHELL_ATTR)) el.removeAttribute(OV_SHELL_ATTR);
  }
}

function clearAllEmbeds(): void {
  const embeds = document.querySelectorAll(`[${OV_EMBED_ATTR}]`);
  for (let i = 0; i < embeds.length; i += 1) {
    embeds[i]?.remove();
  }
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
  let lastRunningAt = new WeakMap<Element, number>();
  let lastRowCid = new WeakMap<Element, string>();
  let runHoldTimer = 0;

  let ctxEmbed: ContextEmbedRefs | null = null;
  let swarmEmbed: SwarmEmbedRefs | null = null;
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

  let stealthTimer = 0;
  let stealthDeadline = 0;

  const clearRunHoldTimer = (): void => {
    if (runHoldTimer !== 0) {
      window.clearTimeout(runHoldTimer);
      runHoldTimer = 0;
    }
  };

  const clearSwarmPollTimer = (): void => {
    if (swarmPollTimer !== 0) {
      window.clearTimeout(swarmPollTimer);
      swarmPollTimer = 0;
    }
  };

  const clearStealth = (): void => {
    if (stealthTimer !== 0) {
      window.clearTimeout(stealthTimer);
      stealthTimer = 0;
    }
    stealthDeadline = 0;
    document.documentElement.removeAttribute(OV_STEALTH_ATTR);
  };

  const renderContextEmbed = (): void => {
    if (!ctxEmbed || !ctx) return;
    const lang = ctx.getLanguage();
    const snap = pulseSnapshot?.context ?? null;

    ctxEmbed.label.textContent = t(lang, 'overview.context');
    ctxEmbed.trigger.setAttribute('aria-expanded', ctxExpanded ? 'true' : 'false');
    ctxEmbed.body.hidden = !ctxExpanded;

    if (!snap) {
      ctxEmbed.root.removeAttribute('data-level');
      ctxEmbed.meta.textContent = '';
      const empty = document.createElement('div');
      empty.className = 'sv2-ov-empty';
      empty.textContent =
        pulseSnapshot && pulseSnapshot.updatedAt > 0
          ? t(lang, 'overview.noActiveChat')
          : t(lang, 'overview.readingContext');
      ctxEmbed.body.replaceChildren(empty);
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
    ctxEmbed.root.setAttribute('data-level', level);
    ctxEmbed.meta.textContent = `${formatTokenCount(snap.usedTokens, { lower: true })} / ${formatTokenCount(snap.maxTokens, { lower: true })} (${pct}%)`;

    const segments = computeContextSegments(snap);
    const bar = document.createElement('div');
    bar.className = 'sv2-ov-ctx-bar';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(pct));

    for (let i = 0; i < 3; i += 1) {
      const seg = segments[i];
      if (!seg || seg.pct <= 0) continue;
      const span = document.createElement('span');
      span.className = 'sv2-ov-ctx-seg';
      span.setAttribute('data-seg', seg.id);
      span.style.width = `${seg.pct}%`;
      bar.appendChild(span);
    }

    const list = document.createElement('div');
    list.className = 'sv2-ov-ctx-list';
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (!seg) continue;
      const row = document.createElement('div');
      row.className = 'sv2-ov-ctx-row';

      const dot = document.createElement('span');
      dot.className = 'sv2-ov-ctx-dot';
      dot.setAttribute('data-seg', seg.id);
      dot.setAttribute('aria-hidden', 'true');

      const labelEl = document.createElement('span');
      labelEl.className = 'sv2-ov-ctx-label';
      labelEl.textContent = t(lang, SEG_LABEL_KEYS[seg.id]);

      const tokensEl = document.createElement('span');
      tokensEl.className = 'sv2-ov-ctx-tokens';
      tokensEl.textContent = formatTokenCount(seg.tokens, { lower: true });

      const pctEl = document.createElement('span');
      pctEl.className = 'sv2-ov-ctx-pct';
      pctEl.textContent = `${Math.round(seg.pct)}%`;

      row.appendChild(dot);
      row.appendChild(labelEl);
      row.appendChild(tokensEl);
      row.appendChild(pctEl);
      list.appendChild(row);
    }

    ctxEmbed.body.replaceChildren(bar, list);
  };

  const openSwarmBoard = (): void => {
    const direct = document.querySelector<HTMLElement>(SWARM_BOARD_ITEM_SEL);
    if (direct) {
      direct.click();
      return;
    }
    const pluginsBtn = document.querySelector<HTMLElement>(PLUGINS_ROW_SEL);
    if (!pluginsBtn) return;

    clearStealth();
    document.documentElement.setAttribute(OV_STEALTH_ATTR, '1');
    stealthDeadline = Date.now() + STEALTH_MAX_MS;
    pluginsBtn.click();

    const attempt = (): void => {
      stealthTimer = 0;
      if (!mounted || !config?.flatOverview) {
        clearStealth();
        return;
      }
      const item = document.querySelector<HTMLElement>(SWARM_BOARD_ITEM_SEL);
      if (item) {
        item.click();
        clearStealth();
        return;
      }
      if (Date.now() >= stealthDeadline) {
        clearStealth();
        return;
      }
      stealthTimer = window.setTimeout(attempt, STEALTH_RETRY_MS);
    };
    stealthTimer = window.setTimeout(attempt, STEALTH_RETRY_MS);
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
    swarmEmbed.trigger.setAttribute('aria-expanded', swarmExpanded ? 'true' : 'false');
    swarmEmbed.body.hidden = !swarmExpanded;

    const head = document.createElement('div');
    head.className = 'sv2-ov-swm-head';

    const title = document.createElement('span');
    title.className = 'sv2-ov-swm-title';
    title.textContent = snap.title || t(lang, 'overview.swarm');

    const live = document.createElement('span');
    live.className = 'sv2-ov-swm-live';
    if (snap.liveCount > 0) {
      live.setAttribute('data-live', '1');
      live.textContent = t(lang, 'overview.swarm.live', { count: snap.liveCount });
    } else {
      live.textContent = t(lang, 'overview.swarm.tasks', {
        done: snap.doneTasks,
        total: snap.totalTasks,
      });
    }
    head.appendChild(title);
    head.appendChild(live);

    const children: Node[] = [head];

    const segCounts = { done: 0, working: 0, waiting: 0, error: 0 };
    for (let i = 0; i < snap.workers.length; i += 1) {
      const w = snap.workers[i];
      if (!w) continue;
      if (w.state === 'done') segCounts.done += 1;
      else if (w.state === 'working') segCounts.working += 1;
      else if (w.state === 'waiting') segCounts.waiting += 1;
      else if (w.state === 'error') segCounts.error += 1;
    }

    const bar = document.createElement('div');
    bar.className = 'sv2-ov-swm-bar';
    if (snap.totalTasks > 0) {
      const donePct = clamp((snap.doneTasks / snap.totalTasks) * 100, 0, 100);
      if (donePct > 0) {
        const doneSeg = document.createElement('span');
        doneSeg.className = 'sv2-ov-swm-seg';
        doneSeg.setAttribute('data-seg', 'done');
        doneSeg.style.width = `${donePct}%`;
        bar.appendChild(doneSeg);
      }
      const remPct = Math.max(0, 100 - donePct);
      const activeSum = segCounts.working + segCounts.waiting + segCounts.error;
      if (remPct > 0 && activeSum > 0) {
        const activeEntries: Array<readonly ['working' | 'waiting' | 'error', number]> = [
          ['working', segCounts.working],
          ['waiting', segCounts.waiting],
          ['error', segCounts.error],
        ];
        for (const [kind, count] of activeEntries) {
          if (count <= 0) continue;
          const seg = document.createElement('span');
          seg.className = 'sv2-ov-swm-seg';
          seg.setAttribute('data-seg', kind);
          seg.style.width = `${(count / activeSum) * remPct}%`;
          bar.appendChild(seg);
        }
      }
      children.push(bar);
    } else {
      const workerTotal = segCounts.done + segCounts.working + segCounts.waiting + segCounts.error;
      if (workerTotal > 0) {
        const entries: Array<readonly ['done' | 'working' | 'waiting' | 'error', number]> = [
          ['done', segCounts.done],
          ['working', segCounts.working],
          ['waiting', segCounts.waiting],
          ['error', segCounts.error],
        ];
        for (const [kind, count] of entries) {
          if (count <= 0) continue;
          const seg = document.createElement('span');
          seg.className = 'sv2-ov-swm-seg';
          seg.setAttribute('data-seg', kind);
          seg.style.width = `${(count / workerTotal) * 100}%`;
          bar.appendChild(seg);
        }
        children.push(bar);
      }
    }

    if (snap.workers.length > 0) {
      const workersWrap = document.createElement('div');
      workersWrap.className = 'sv2-ov-swm-workers';
      for (let i = 0; i < snap.workers.length; i += 1) {
        const w = snap.workers[i];
        if (!w) continue;
        const item = document.createElement('div');
        item.className = 'sv2-ov-swm-worker';
        item.setAttribute('data-state', w.state);

        const top = document.createElement('div');
        top.className = 'sv2-ov-swm-worker-top';

        const nameEl = document.createElement('span');
        nameEl.className = 'sv2-ov-swm-name';
        nameEl.setAttribute('data-state', w.state);
        nameEl.textContent = w.name;

        top.appendChild(nameEl);

        if (w.model) {
          const shortModel = formatShortSwarmModel(w.model);
          if (shortModel) {
            const modelEl = document.createElement('span');
            modelEl.className = 'sv2-ov-swm-model';
            modelEl.textContent = shortModel;
            if (shortModel !== w.model) {
              modelEl.title = w.model;
            }
            top.appendChild(modelEl);
          }
        }
        item.appendChild(top);

        if (w.summary) {
          const sumEl = document.createElement('div');
          sumEl.className = 'sv2-ov-swm-summary';
          sumEl.textContent = w.summary;
          item.appendChild(sumEl);
        }
        workersWrap.appendChild(item);
      }
      children.push(workersWrap);
    }

    if (snap.groups.length > 0) {
      const groupsWrap = document.createElement('div');
      groupsWrap.className = 'sv2-ov-swm-groups';
      for (let i = 0; i < snap.groups.length; i += 1) {
        const g = snap.groups[i];
        if (!g) continue;
        const row = document.createElement('div');
        row.className = 'sv2-ov-swm-group';

        const gTitle = document.createElement('span');
        gTitle.className = 'sv2-ov-swm-group-title';
        gTitle.textContent = g.title;

        const gCount = document.createElement('span');
        gCount.className = 'sv2-ov-swm-group-count';
        gCount.textContent = `${g.done}/${g.total}`;

        row.appendChild(gTitle);
        row.appendChild(gCount);
        groupsWrap.appendChild(row);
      }
      children.push(groupsWrap);
    }

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'sv2-ov-swm-open';
    openBtn.textContent = `${t(lang, 'overview.openSwarmBoard')} ↗`;
    openBtn.addEventListener('click', openSwarmBoard);
    children.push(openBtn);

    swarmEmbed.body.replaceChildren(...children);
  };

  const ensureContextEmbed = (): ContextEmbedRefs => {
    if (ctxEmbed) return ctxEmbed;
    const shell = createEmbedShell('context', ctxExpanded, () => {
      ctxExpanded = !ctxExpanded;
      if (ctxEmbed) {
        ctxEmbed.trigger.setAttribute('aria-expanded', ctxExpanded ? 'true' : 'false');
        ctxEmbed.body.hidden = !ctxExpanded;
      }
    });
    ctxEmbed = shell;
    return shell;
  };

  const ensureSwarmEmbed = (): SwarmEmbedRefs => {
    if (swarmEmbed) return swarmEmbed;
    const shell = createEmbedShell('swarm', swarmExpanded, () => {
      swarmUserToggled = true;
      swarmExpanded = !swarmExpanded;
      if (swarmEmbed) {
        swarmEmbed.trigger.setAttribute('aria-expanded', swarmExpanded ? 'true' : 'false');
        swarmEmbed.body.hidden = !swarmExpanded;
      }
    });
    shell.root.hidden = swarmSnapshot === null;
    swarmEmbed = shell;
    return shell;
  };

  const detachContextEmbed = (): void => {
    if (ctxEmbed) {
      ctxEmbed.root.remove();
      ctxEmbed = null;
    }
  };

  const detachSwarmEmbed = (): void => {
    if (swarmEmbed) {
      swarmEmbed.root.remove();
      swarmEmbed = null;
    }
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
    clearSwarmPollTimer();
    if (!mounted || !ctx || !config?.flatOverview) return;
    if (!overviewVisible || !ctx.isWindowActive() || !activeCid) return;
    const delay =
      swarmSnapshot && swarmSnapshot.liveCount > 0 ? SWARM_POLL_LIVE_MS : SWARM_POLL_IDLE_MS;
    swarmPollTimer = window.setTimeout(() => {
      swarmPollTimer = 0;
      void fetchSwarmOverview();
    }, delay);
  };

  const fetchSwarmOverview = async (): Promise<void> => {
    if (!mounted || !ctx || !config?.flatOverview) return;
    if (!overviewVisible || !ctx.isWindowActive()) {
      clearSwarmPollTimer();
      return;
    }
    const cid = getActiveConversationId();
    if (cid !== activeCid) {
      activeCid = cid;
      swarmEtag = '';
      swarmSnapshot = null;
      swarmUserToggled = false;
      swarmExpanded = false;
      renderSwarmEmbed();
    }
    if (!cid) {
      clearSwarmPollTimer();
      return;
    }
    if (swarmInFlight) return;
    swarmInFlight = true;
    const reqSeq = ++swarmReqSeq;
    const reqCid = cid;
    try {
      const res = await ctx.bridge.readSwarmOverview({
        conversationId: reqCid,
        etag: swarmEtag || undefined,
      });
      if (!mounted || !config?.flatOverview || reqSeq !== swarmReqSeq || reqCid !== activeCid) {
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
    clearSwarmPollTimer();
    swarmReqSeq += 1;
    swarmInFlight = false;
  };

  const scheduleRows = (): void => {
    if (!ctx || !mounted || !config?.sidebarPolish) return;
    ctx.scheduler.schedule<RowsMeasure>({
      id: JOB_ROWS,
      read: () => {
        const rows = document.querySelectorAll<HTMLElement>(HOST_SEL.sidebarRow);
        const plans: RowPlan[] = [];
        const now = Date.now();
        let nextHoldDelayMs = 0;

        for (let i = 0; i < rows.length; i += 1) {
          const row = rows[i];
          if (!row) continue;

          const cid = row.getAttribute('data-cascade-id') ?? '';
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
          const curState = row.getAttribute(ROW_ATTR);
          const curHidden = row.getAttribute(HIDDEN_ATTR) === '1';
          if (curState !== next || curHidden !== hide || row.hidden !== hide) {
            plans.push({ el: row, next, hide });
          }
        }

        const indexedNodes = document.querySelectorAll<HTMLElement>(`${HOST_SEL.sidebar} [data-index]`);
        const entries: Array<{ el: HTMLElement; idx: number; isChild: boolean }> = [];
        for (let i = 0; i < indexedNodes.length; i += 1) {
          const item = indexedNodes[i];
          if (!item) continue;
          const idxRaw = item.getAttribute('data-index');
          const idx = idxRaw !== null && idxRaw.trim() !== '' ? Number(idxRaw) : Number.NaN;
          if (!Number.isFinite(idx)) continue;
          const first = item.firstElementChild;
          const cls = typeof item.className === 'string' ? item.className : '';
          const isChild =
            !item.hidden &&
            first instanceof HTMLElement &&
            !first.matches('[data-testid="project-header-container"], [data-testid$="section-header"]') &&
            (item.classList.contains('pl-5') || PROJ_INDENT_CLASS_RE.test(cls));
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
          const curChild = entry.el.getAttribute(PROJ_CHILD_ATTR) === '1';
          const curLast = entry.el.getAttribute(PROJ_CHILD_LAST_ATTR) === '1';
          if (curChild !== entry.isChild || curLast !== isLast) {
            projPlans.push({ el: entry.el, isChild: entry.isChild, isLast });
          }
        }

        return { plans, projPlans, nextHoldDelayMs };
      },
      write: ({ plans, projPlans, nextHoldDelayMs }) => {
        if (!mounted || !config?.sidebarPolish) return;
        for (let i = 0; i < plans.length; i += 1) {
          const plan = plans[i];
          if (!plan || !plan.el.isConnected) continue;
          if (plan.next === null) {
            if (plan.el.hasAttribute(ROW_ATTR)) {
              plan.el.removeAttribute(ROW_ATTR);
            }
          } else if (plan.el.getAttribute(ROW_ATTR) !== plan.next) {
            plan.el.setAttribute(ROW_ATTR, plan.next);
          }
          if (plan.hide) {
            if (plan.el.getAttribute(HIDDEN_ATTR) !== '1') {
              plan.el.setAttribute(HIDDEN_ATTR, '1');
            }
            if (!plan.el.hidden) {
              plan.el.hidden = true;
            }
          } else if (plan.el.hasAttribute(HIDDEN_ATTR)) {
            plan.el.hidden = false;
            plan.el.removeAttribute(HIDDEN_ATTR);
          }
        }
        for (let i = 0; i < projPlans.length; i += 1) {
          const plan = projPlans[i];
          if (!plan || !plan.el.isConnected) continue;
          if (plan.isChild) {
            if (plan.el.getAttribute(PROJ_CHILD_ATTR) !== '1') {
              plan.el.setAttribute(PROJ_CHILD_ATTR, '1');
            }
          } else if (plan.el.hasAttribute(PROJ_CHILD_ATTR)) {
            plan.el.removeAttribute(PROJ_CHILD_ATTR);
          }
          if (plan.isLast) {
            if (plan.el.getAttribute(PROJ_CHILD_LAST_ATTR) !== '1') {
              plan.el.setAttribute(PROJ_CHILD_LAST_ATTR, '1');
            }
          } else if (plan.el.hasAttribute(PROJ_CHILD_LAST_ATTR)) {
            plan.el.removeAttribute(PROJ_CHILD_LAST_ATTR);
          }
        }
        clearRunHoldTimer();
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
        const hosts = document.querySelectorAll(HOST_SEL.overviewPanelHost);

        const pushPlan = (cv: HTMLElement, width: number): void => {
          covered.add(cv);
          const prev = lastOvWidths.get(cv) ?? 0;
          const hasAttr = cv.getAttribute(OV_PAD_ATTR) === '1';
          if (width >= 1) {
            if (!hasAttr || Math.abs(width - prev) >= 1) {
              padPlans.push({ cv, width });
            }
          } else if (hasAttr || prev !== 0 || cv.style.getPropertyValue(OV_PAD_VAR) !== '') {
            padPlans.push({ cv, width: 0 });
          }
        };

        if (hosts.length > 0) {
          for (let i = 0; i < hosts.length; i += 1) {
            const host = hosts[i];
            if (!host) continue;
            const cv = host.querySelector<HTMLElement>(HOST_SEL.conversationView);
            if (!cv) continue;
            const gutter = host.querySelector(HOST_SEL.overviewGutter);
            pushPlan(cv, measureGutterWidth(gutter));
          }
        } else {
          const gutter = document.querySelector(HOST_SEL.overviewGutter);
          const cv = document.querySelector<HTMLElement>(HOST_SEL.conversationView);
          if (cv) {
            pushPlan(cv, measureGutterWidth(gutter));
          }
        }

        const stamped = document.querySelectorAll<HTMLElement>(`[${OV_PAD_ATTR}]`);
        for (let i = 0; i < stamped.length; i += 1) {
          const el = stamped[i];
          if (!el || covered.has(el)) continue;
          padPlans.push({ cv: el, width: 0 });
        }

        const panels = document.querySelectorAll<HTMLElement>(HOST_SEL.overviewPanel);
        let activePanel: HTMLElement | null = null;
        let divideY: HTMLElement | null = null;

        for (let i = 0; i < panels.length; i += 1) {
          const panel = panels[i];
          if (!panel) continue;
          const parent = panel.parentElement;
          if (
            parent &&
            parent.tagName === 'DIV' &&
            parent !== document.body &&
            parent.childElementCount === 1 &&
            !parent.matches(OV_SHELL_EXCLUDED_SEL) &&
            parent.getAttribute(OV_SHELL_ATTR) !== '1'
          ) {
            shells.push(parent);
          }
          const buttons = panel.querySelectorAll('.p-1 > button');
          for (let j = 0; j < buttons.length; j += 1) {
            const btn = buttons[j];
            if (!btn || btn.classList.contains('sv2-ov-trigger')) continue;
            const key = resolveOverviewIconKey(btn);
            if (key && btn.getAttribute(OV_ICO_ATTR) !== key) {
              iconPlans.push({ btn, key });
            }
          }
          if (!activePanel && isPanelVisible(panel)) {
            const inner = panel.querySelector<HTMLElement>(':scope > .divide-y');
            if (inner) {
              activePanel = panel;
              divideY = inner;
            }
          }
        }

        const allEmbeds = document.querySelectorAll(`[${OV_EMBED_ATTR}]`);
        const staleEmbeds: Element[] = [];
        for (let i = 0; i < allEmbeds.length; i += 1) {
          const node = allEmbeds[i];
          if (!node) continue;
          const isOwned = node === ctxEmbed?.root || node === swarmEmbed?.root;
          if (!isOwned) {
            staleEmbeds.push(node);
          }
        }

        return { padPlans, iconPlans, shells, activePanel, divideY, staleEmbeds };
      },
      write: ({ padPlans, iconPlans, shells, divideY, staleEmbeds }) => {
        if (!mounted || !config?.flatOverview) return;
        for (let i = 0; i < staleEmbeds.length; i += 1) {
          staleEmbeds[i]?.remove();
        }
        for (const plan of padPlans) {
          if (!plan.cv.isConnected) continue;
          if (plan.width >= 1) {
            plan.cv.style.setProperty(OV_PAD_VAR, `${plan.width}px`);
            if (plan.cv.getAttribute(OV_PAD_ATTR) !== '1') {
              plan.cv.setAttribute(OV_PAD_ATTR, '1');
            }
            lastOvWidths.set(plan.cv, plan.width);
          } else {
            plan.cv.style.removeProperty(OV_PAD_VAR);
            plan.cv.removeAttribute(OV_PAD_ATTR);
            lastOvWidths.delete(plan.cv);
          }
        }
        for (const shell of shells) {
          if (shell.isConnected && shell.getAttribute(OV_SHELL_ATTR) !== '1') {
            shell.setAttribute(OV_SHELL_ATTR, '1');
          }
        }
        for (const plan of iconPlans) {
          if (plan.btn.isConnected && plan.btn.getAttribute(OV_ICO_ATTR) !== plan.key) {
            plan.btn.setAttribute(OV_ICO_ATTR, plan.key);
          }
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
          if (contextEl.root.parentElement !== divideY) {
            divideY.appendChild(contextEl.root);
          }
          renderContextEmbed();
        } else {
          detachContextEmbed();
        }

        const swarmEl = ensureSwarmEmbed();
        if (swarmEl.root.parentElement !== divideY) {
          divideY.appendChild(swarmEl.root);
        }
        renderSwarmEmbed();

        const cid = getActiveConversationId();
        if (cid !== activeCid) {
          activeCid = cid;
          swarmEtag = '';
          swarmSnapshot = null;
          swarmUserToggled = false;
          swarmExpanded = false;
          renderSwarmEmbed();
          stopSwarmPoll();
        }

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

    for (let i = 0; i < records.length; i += 1) {
      const record = records[i];
      if (!record) continue;
      const el = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!el) continue;
      if (el.closest('.sv2-ov-embed') || el.closest(STREAM_CHAT_IGNORE_SEL)) continue;
      if (el.closest(HOST_SEL.baseUiPortal)) {
        if (
          config.flatOverview &&
          !needOv &&
          (el.closest(HOST_SEL.overviewPanel) !== null ||
            (record.type === 'childList' && mutationNodesTouch(record, HOST_SEL.overviewPanel)))
        ) {
          needOv = true;
        }
        continue;
      }

      const inSidebar = el.closest(HOST_SEL.sidebar) !== null;
      const inOverview =
        el.matches(HOST_SEL.overviewPanelHost) ||
        el.closest(HOST_SEL.overviewPanel) !== null ||
        el.closest(HOST_SEL.overviewGutter) !== null;
      const inConversation = el.closest(HOST_SEL.conversationView) !== null;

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
          (el.matches(HOST_SEL.conversationView) &&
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
    activeCid = getActiveConversationId();
    swarmEtag = '';
    swarmSnapshot = null;
    swarmUserToggled = false;
    swarmExpanded = false;
    renderContextEmbed();
    renderSwarmEmbed();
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
      activeCid = getActiveConversationId();

      syncPulseStoreSubscription();

      if (config.sidebarPolish) {
        scheduleRows();
      }
      if (config.flatOverview) {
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
        clearRunHoldTimer();
        lastRunningAt = new WeakMap<Element, number>();
        lastRowCid = new WeakMap<Element, string>();
        clearRowAttrs();
      }

      if (!prev.flatOverview && nextConfig.flatOverview) {
        scheduleOverview();
      } else if (prev.flatOverview && !nextConfig.flatOverview) {
        ctx?.scheduler.cancel(JOB_OV);
        stopSwarmPoll();
        clearStealth();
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
      clearRunHoldTimer();
      stopSwarmPoll();
      clearStealth();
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
