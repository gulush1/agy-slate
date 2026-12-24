import { HOST_SEL, RUNNING_STATUS_SEL } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';

const ATTN_SEL = `${HOST_SEL.attentionDot}, .agy-row-status > span.relative`;

const ROW_ATTR = 'data-slate-v2-row';
const OV_PAD_ATTR = 'data-slate-v2-ov-pad';
const OV_PAD_VAR = '--sl-ov-pad';

const JOB_ROWS = 'sidebar-overview:rows';
const JOB_OV = 'sidebar-overview:ov';

type RowState = 'running' | 'attn' | 'unread' | null;

interface RowPlan {
  el: Element;
  next: RowState;
}

interface OverviewPadPlan {
  cv: HTMLElement;
  width: number;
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

function measureGutterWidth(gutter: Element | null): number {
  if (!(gutter instanceof HTMLElement)) {
    return 0;
  }
  if (gutter.hidden || gutter.hasAttribute('data-ending-style')) {
    return 0;
  }
  const rect = gutter.getBoundingClientRect();
  return rect.width >= 1 ? Math.round(rect.width) : 0;
}

function clearRowAttrs(): void {
  const nodes = document.querySelectorAll(`[${ROW_ATTR}]`);
  for (let i = 0; i < nodes.length; i += 1) {
    nodes[i]?.removeAttribute(ROW_ATTR);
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

export function createSidebarOverviewModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let config: SlateConfig | null = null;
  let mounted = false;

  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;
  let lastOvWidths = new WeakMap<HTMLElement, number>();

  const scheduleRows = (): void => {
    if (!ctx || !mounted || !config?.sidebarPolish) return;
    ctx.scheduler.schedule({
      id: JOB_ROWS,
      read: () => {
        const rows = document.querySelectorAll(HOST_SEL.sidebarRow);
        const plans: RowPlan[] = [];
        for (let i = 0; i < rows.length; i += 1) {
          const row = rows[i];
          if (!row) continue;
          const next = classifySidebarRow(row);
          if (row.getAttribute(ROW_ATTR) !== next) {
            plans.push({ el: row, next });
          }
        }
        return plans;
      },
      write: (plans) => {
        if (!mounted || !config?.sidebarPolish || plans.length === 0) return;
        for (const plan of plans) {
          if (!plan.el.isConnected) continue;
          if (plan.next === null) {
            if (plan.el.hasAttribute(ROW_ATTR)) {
              plan.el.removeAttribute(ROW_ATTR);
            }
          } else if (plan.el.getAttribute(ROW_ATTR) !== plan.next) {
            plan.el.setAttribute(ROW_ATTR, plan.next);
          }
        }
      },
    });
  };

  const scheduleOverview = (): void => {
    if (!ctx || !mounted || !config?.flatOverview) return;
    ctx.scheduler.schedule({
      id: JOB_OV,
      read: () => {
        const plans: OverviewPadPlan[] = [];
        const covered = new Set<HTMLElement>();
        const hosts = document.querySelectorAll(HOST_SEL.overviewPanelHost);

        const pushPlan = (cv: HTMLElement, width: number): void => {
          covered.add(cv);
          const prev = lastOvWidths.get(cv) ?? 0;
          const hasAttr = cv.getAttribute(OV_PAD_ATTR) === '1';
          if (width >= 1) {
            if (!hasAttr || Math.abs(width - prev) >= 1) {
              plans.push({ cv, width });
            }
          } else if (hasAttr || prev !== 0 || cv.style.getPropertyValue(OV_PAD_VAR) !== '') {
            plans.push({ cv, width: 0 });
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
          plans.push({ cv: el, width: 0 });
        }

        return plans;
      },
      write: (plans) => {
        if (!mounted || !config?.flatOverview || plans.length === 0) return;
        for (const plan of plans) {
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
      const el = record.target instanceof Element ? record.target : null;
      if (!el) continue;
      if (el.closest(HOST_SEL.autoscrollViewport) || el.closest(HOST_SEL.baseUiPortal)) continue;

      if (config.sidebarPolish && !needRows) {
        if (el.closest(HOST_SEL.sidebar)) {
          needRows = true;
        } else if (record.type === 'childList' && !el.closest(HOST_SEL.conversationView)) {
          needRows = true;
        }
      }

      if (config.flatOverview && !needOv) {
        if (
          el.matches(HOST_SEL.overviewPanelHost) ||
          el.closest(HOST_SEL.overviewGutter) !== null ||
          el.matches(HOST_SEL.conversationView) ||
          (record.type === 'childList' &&
            !el.closest(HOST_SEL.conversationView) &&
            !el.closest(HOST_SEL.sidebar))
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

      if (config.sidebarPolish) {
        scheduleRows();
      }
      if (config.flatOverview) {
        scheduleOverview();
      }

      window.addEventListener('resize', handleResize, { passive: true });
      unsubMutation = nextCtx.scheduler.onMutation('sidebar-overview:mut', handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange('sidebar-overview:route', handleRouteChange);
    },

    update(nextConfig: SlateConfig): void {
      const prev = config;
      config = nextConfig;
      if (!mounted || !prev) return;

      if (!prev.sidebarPolish && nextConfig.sidebarPolish) {
        scheduleRows();
      } else if (prev.sidebarPolish && !nextConfig.sidebarPolish) {
        ctx?.scheduler.cancel(JOB_ROWS);
        clearRowAttrs();
      }

      if (!prev.flatOverview && nextConfig.flatOverview) {
        scheduleOverview();
      } else if (prev.flatOverview && !nextConfig.flatOverview) {
        ctx?.scheduler.cancel(JOB_OV);
        lastOvWidths = new WeakMap<HTMLElement, number>();
        clearOverviewPads();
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
      ctx?.scheduler.cancel(JOB_ROWS);
      ctx?.scheduler.cancel(JOB_OV);
      lastOvWidths = new WeakMap<HTMLElement, number>();
      clearRowAttrs();
      clearOverviewPads();
      ctx = null;
      config = null;
    },
  };
}
