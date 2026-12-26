import { h } from 'preact';
import {
  HOST_SEL,
  findComposerFooterAnchor,
  insertSlashCommand,
  isHostStreaming,
} from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import { t } from '../../shared/i18n';
import { clamp } from '../../shared/math';
import type { PulseSnapshot } from '../../shared/protocol';
import { formatTokens } from './collector';
import { PulsePopoverView } from './PulseView';

const RING_CLASS = 'sv2-ctx-ring';
const CHIP_CLASS = HOST_SEL.pulseChip.slice(1);
const STALE_RING_SEL = `.${RING_CLASS}, .${CHIP_CLASS}`;
const MOUNT_JOB_ID = 'pulse:mount';
const ANCHOR_JOB_ID = 'pulse:popover-anchor';
const MUTATION_ID = 'pulse:mutation';
const ROUTE_ID = 'pulse:route';
const WARN_THRESHOLD = 0.75;
const CRIT_THRESHOLD = 0.88;
const CONTEXT_HIGH_COOLDOWN_MS = 600_000;
const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_RADIUS = 6.8;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const RING_DASH = RING_CIRCUMFERENCE.toFixed(2);

type ChipTone = 'neutral' | 'warning' | 'danger';

interface MountMeasure {
  anchor: HTMLElement | null;
  staleChips: Element[];
}

function chipToneFromFraction(fraction: number): ChipTone {
  if (fraction >= CRIT_THRESHOLD) return 'danger';
  if (fraction >= WARN_THRESHOLD) return 'warning';
  return 'neutral';
}

function createRingElements(title: string): {
  button: HTMLButtonElement;
  arc: SVGCircleElement;
} {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${RING_CLASS} ${CHIP_CLASS}`;
  button.setAttribute('data-slate-v2-pulse-ring', '1');
  button.setAttribute('data-tone', 'neutral');
  button.setAttribute('aria-label', title);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('title', title);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'sv2-ctx-ring-svg');
  svg.setAttribute('viewBox', '0 0 18 18');
  svg.setAttribute('aria-hidden', 'true');

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('class', 'sv2-ctx-ring-track');
  track.setAttribute('cx', '9');
  track.setAttribute('cy', '9');
  track.setAttribute('r', String(RING_RADIUS));

  const arc = document.createElementNS(SVG_NS, 'circle');
  arc.setAttribute('class', 'sv2-ctx-ring-arc');
  arc.setAttribute('cx', '9');
  arc.setAttribute('cy', '9');
  arc.setAttribute('r', String(RING_RADIUS));
  arc.setAttribute('stroke-dasharray', RING_DASH);
  arc.setAttribute('stroke-dashoffset', RING_DASH);

  svg.appendChild(track);
  svg.appendChild(arc);
  button.appendChild(svg);
  return { button, arc };
}

export function createPulseModule(): SlateModule {
  let ctxRef: RuntimeContext | null = null;
  let chip: HTMLButtonElement | null = null;
  let chipArc: SVGCircleElement | null = null;
  let snapshot: PulseSnapshot | null = null;
  let loading = false;
  let compactNotice: string | null = null;
  let lastAnchor: DOMRect | null = null;
  let lastContextHighEmitAt = 0;

  let releasePulse: (() => void) | null = null;
  let unsubPulse: (() => void) | null = null;
  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;
  let unsubConfig: (() => void) | null = null;
  let unsubPortalActive: (() => void) | null = null;
  let destroyed = true;

  const getDefaultTitle = (): string => {
    const ctx = ctxRef;
    if (!ctx) return 'Context & Quotas';
    const lang = ctx.getLanguage();
    return `${t(lang, 'overview.context')} & ${t(lang, 'overview.quotas')}`;
  };

  const syncChipActiveState = (isActive: boolean): void => {
    if (!chip) return;
    if (isActive) {
      if (chip.getAttribute('data-active') !== '1') {
        chip.setAttribute('data-active', '1');
      }
      if (chip.getAttribute('aria-expanded') !== 'true') {
        chip.setAttribute('aria-expanded', 'true');
      }
    } else {
      if (chip.hasAttribute('data-active')) {
        chip.removeAttribute('data-active');
      }
      if (chip.getAttribute('aria-expanded') !== 'false') {
        chip.setAttribute('aria-expanded', 'false');
      }
    }
  };

  const updateChipVisual = (): void => {
    if (!chip || !chipArc) return;
    const defaultTitle = getDefaultTitle();
    if (chip.getAttribute('aria-label') !== defaultTitle) {
      chip.setAttribute('aria-label', defaultTitle);
    }
    const ctxSnap = snapshot?.context ?? null;
    if (!ctxSnap) {
      if (chip.getAttribute('data-tone') !== 'neutral') {
        chip.setAttribute('data-tone', 'neutral');
      }
      if (chipArc.getAttribute('stroke-dashoffset') !== RING_DASH) {
        chipArc.setAttribute('stroke-dashoffset', RING_DASH);
      }
      if (chip.getAttribute('title') !== defaultTitle) {
        chip.setAttribute('title', defaultTitle);
      }
      return;
    }
    const clamped = clamp(ctxSnap.fraction, 0, 1);
    const pct = Math.round(clamped * 100);
    const tone = chipToneFromFraction(clamped);
    const nextOffset = (RING_CIRCUMFERENCE * (1 - clamped)).toFixed(2);
    const summary = `${pct}% · ${formatTokens(ctxSnap.usedTokens)} / ${formatTokens(ctxSnap.maxTokens)}`;
    const nextTitle = ctxSnap.model ? `${summary} · ${ctxSnap.model}` : summary;
    if (chip.getAttribute('data-tone') !== tone) {
      chip.setAttribute('data-tone', tone);
    }
    if (chipArc.getAttribute('stroke-dashoffset') !== nextOffset) {
      chipArc.setAttribute('stroke-dashoffset', nextOffset);
    }
    if (chip.getAttribute('title') !== nextTitle) {
      chip.setAttribute('title', nextTitle);
    }
  };

  const syncOpenPopover = (): void => {
    const ctx = ctxRef;
    if (!ctx || destroyed || ctx.portal.getActive() !== 'pulse') return;
    ctx.scheduler.schedule<DOMRect | null>({
      id: ANCHOR_JOB_ID,
      read: () => (chip?.isConnected ? chip.getBoundingClientRect() : null),
      write: (rect) => {
        const activeCtx = ctxRef;
        if (!activeCtx || destroyed || activeCtx.portal.getActive() !== 'pulse') return;
        const anchor = rect ?? lastAnchor;
        lastAnchor = anchor;
        activeCtx.portal.open('pulse', anchor);
      },
    });
  };

  const maybeEmitContextHigh = (next: PulseSnapshot): void => {
    const ctx = ctxRef;
    if (!ctx || !next.context) return;
    const fraction = clamp(next.context.fraction, 0, 1);
    if (fraction < WARN_THRESHOLD) return;
    const now = Date.now();
    if (now - lastContextHighEmitAt < CONTEXT_HIGH_COOLDOWN_MS) return;
    lastContextHighEmitAt = now;
    ctx.events.emit('context-high', { fraction });
  };

  const applySnapshot = (next: PulseSnapshot): void => {
    snapshot = next;
    loading = next.updatedAt === 0;
    updateChipVisual();
    maybeEmitContextHigh(next);
    syncOpenPopover();
  };

  const copyCompactFallback = (ctx: RuntimeContext): void => {
    const msg = t(ctx.getLanguage(), 'overview.compact.copied');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText('/compact').catch(() => void 0);
    }
    compactNotice = msg;
    ctx.showToast(msg, 'warning');
    syncOpenPopover();
  };

  const onChipClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const ctx = ctxRef;
    if (!ctx || destroyed || !chip) return;
    const rect = chip.getBoundingClientRect();
    lastAnchor = rect;
    compactNotice = null;
    ctx.portal.toggle('pulse', rect);
    if (ctx.portal.getActive() === 'pulse') {
      loading = true;
      syncOpenPopover();
      void ctx.pulseStore.refresh(true).finally(() => {
        if (destroyed) return;
        loading = false;
        syncOpenPopover();
      });
    }
  };

  const onCompact = (): void => {
    void (async () => {
      const ctx = ctxRef;
      if (!ctx || destroyed) return;
      if (isHostStreaming()) {
        copyCompactFallback(ctx);
        return;
      }
      if (ctx.portal.getActive() === 'pulse') {
        ctx.portal.close();
      }
      const inserted = await insertSlashCommand('/compact', { autoSubmit: true, silent: true });
      if (destroyed) return;
      if (inserted) {
        compactNotice = null;
      } else {
        copyCompactFallback(ctx);
      }
    })();
  };

  const ensureChipCreated = (): HTMLButtonElement => {
    if (chip) return chip;
    const created = createRingElements(getDefaultTitle());
    created.button.addEventListener('click', onChipClick);
    chip = created.button;
    chipArc = created.arc;
    return created.button;
  };

  const scheduleMount = (): void => {
    const ctx = ctxRef;
    if (!ctx || destroyed) return;
    ctx.scheduler.schedule<MountMeasure>({
      id: MOUNT_JOB_ID,
      read: () => ({
        anchor: findComposerFooterAnchor(),
        staleChips: Array.from(document.querySelectorAll(STALE_RING_SEL)),
      }),
      write: ({ anchor, staleChips }) => {
        if (destroyed) return;
        if (!anchor) {
          for (const el of staleChips) el.remove();
          return;
        }
        const currentChip = ensureChipCreated();
        for (const el of staleChips) {
          if (el !== currentChip) el.remove();
        }
        if (currentChip.parentElement !== anchor) {
          anchor.appendChild(currentChip);
        }
        updateChipVisual();
        syncChipActiveState(ctxRef?.portal.getActive() === 'pulse');
      },
    });
  };

  const mount = (ctx: RuntimeContext): void => {
    if (!destroyed) return;
    destroyed = false;
    ctxRef = ctx;

    ctx.portal.registerView('pulse', ({ onClose, anchor }) =>
      h(PulsePopoverView, {
        snapshot,
        loading,
        lang: ctx.getLanguage(),
        compactNotice,
        onCompact,
        onClose: () => {
          compactNotice = null;
          onClose();
        },
        anchor: anchor ?? lastAnchor,
      }),
    );

    releasePulse = ctx.pulseStore.retain();
    applySnapshot(ctx.pulseStore.getSnapshot());
    unsubPulse = ctx.pulseStore.subscribe((next) => {
      if (destroyed) return;
      applySnapshot(next);
    });

    unsubPortalActive = ctx.portal.subscribeActive((active) => {
      if (destroyed) return;
      const isPulseActive = active === 'pulse';
      syncChipActiveState(isPulseActive);
      if (!isPulseActive) {
        compactNotice = null;
      }
    });
    syncChipActiveState(ctx.portal.getActive() === 'pulse');

    unsubConfig = ctx.subscribeConfig(() => {
      if (destroyed) return;
      updateChipVisual();
      syncOpenPopover();
    });

    scheduleMount();

    unsubMutation = ctx.scheduler.onMutation(MUTATION_ID, () => {
      if (destroyed) return;
      if (!chip || !chip.isConnected) {
        scheduleMount();
      }
    });

    unsubRoute = ctx.scheduler.onRouteChange(ROUTE_ID, () => {
      if (destroyed) return;
      scheduleMount();
    });
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;

    const ctx = ctxRef;
    ctxRef = null;
    if (ctx) {
      ctx.scheduler.cancel(MOUNT_JOB_ID);
      ctx.scheduler.cancel(ANCHOR_JOB_ID);
      if (ctx.portal.getActive() === 'pulse') {
        ctx.portal.close();
      }
      ctx.portal.unregisterView('pulse');
    }

    unsubPulse?.();
    unsubPulse = null;
    releasePulse?.();
    releasePulse = null;
    unsubMutation?.();
    unsubMutation = null;
    unsubRoute?.();
    unsubRoute = null;
    unsubConfig?.();
    unsubConfig = null;
    unsubPortalActive?.();
    unsubPortalActive = null;

    if (chip) {
      chip.removeAttribute('data-active');
      chip.setAttribute('aria-expanded', 'false');
      chip.removeEventListener('click', onChipClick);
      chip.remove();
      chip = null;
      chipArc = null;
    }
    for (const el of Array.from(document.querySelectorAll(STALE_RING_SEL))) {
      el.remove();
    }

    snapshot = null;
    loading = false;
    compactNotice = null;
    lastAnchor = null;
  };

  return {
    id: 'pulse',
    isEnabled: (cfg) => cfg.pulse,
    mount,
    destroy,
  };
}
