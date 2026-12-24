import { h } from 'preact';
import { HOST_SEL, findComposerFooterAnchor, insertSlashCommand } from '../../core/host-dom';
import type { RuntimeContext, SlateModule } from '../../core/module';
import { clamp } from '../../shared/math';
import type { PulseSnapshot } from '../../shared/protocol';
import { createPulseCollector, formatTokens } from './collector';
import { PulsePopoverView } from './PulseView';

const CHIP_CLASS = HOST_SEL.pulseChip.slice(1);
const MOUNT_JOB_ID = 'pulse:mount';
const ANCHOR_JOB_ID = 'pulse:popover-anchor';
const MUTATION_ID = 'pulse:mutation';
const ROUTE_ID = 'pulse:route';
const OPEN_POLL_MS = 4000;
const CLOSED_POLL_MS = 15000;
const WARN_THRESHOLD = 0.8;
const CRIT_THRESHOLD = 0.85;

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

function createChipElements(): {
  button: HTMLButtonElement;
  label: HTMLSpanElement;
  bar: HTMLSpanElement;
  fill: HTMLSpanElement;
} {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = CHIP_CLASS;
  button.setAttribute('data-tone', 'neutral');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', 'Context window and model quotas');
  button.setAttribute('title', 'Pulse — Context & Quotas');

  const label = document.createElement('span');
  label.className = 'sv2-pulse-label';
  label.textContent = 'Pulse';

  const bar = document.createElement('span');
  bar.className = 'sv2-pulse-bar';
  bar.hidden = true;
  bar.setAttribute('aria-hidden', 'true');

  const fill = document.createElement('span');
  fill.className = 'sv2-pulse-bar-fill';
  bar.appendChild(fill);

  button.appendChild(label);
  button.appendChild(bar);
  return { button, label, bar, fill };
}

export function createPulseModule(): SlateModule {
  const collector = createPulseCollector();
  let ctxRef: RuntimeContext | null = null;
  let chip: HTMLButtonElement | null = null;
  let chipLabel: HTMLSpanElement | null = null;
  let chipBar: HTMLSpanElement | null = null;
  let chipFill: HTMLSpanElement | null = null;
  let snapshot: PulseSnapshot | null = null;
  let loading = false;
  let compactNotice: string | null = null;
  let lastAnchor: DOMRect | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;
  let unsubActive: (() => void) | null = null;
  let unsubPortalActive: (() => void) | null = null;
  let generation = 0;
  let collectSeq = 0;
  let destroyed = true;

  const clearTimer = (): void => {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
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
    if (!chip || !chipLabel || !chipBar || !chipFill) return;
    const ctxSnap = snapshot?.context ?? null;
    if (!ctxSnap) {
      if (chip.getAttribute('data-tone') !== 'neutral') {
        chip.setAttribute('data-tone', 'neutral');
      }
      if (!chipBar.hidden) {
        chipBar.hidden = true;
      }
      if (chipLabel.textContent !== 'Pulse') {
        chipLabel.textContent = 'Pulse';
      }
      if (chipFill.style.width !== '0%') {
        chipFill.style.width = '0%';
      }
      return;
    }
    const clamped = clamp(ctxSnap.fraction, 0, 1);
    const pct = Math.round(clamped * 100);
    const tone = chipToneFromFraction(clamped);
    const nextText = `${pct}% · ${formatTokens(ctxSnap.usedTokens)}`;
    const nextWidth = `${pct}%`;
    if (chipBar.hidden) {
      chipBar.hidden = false;
    }
    if (chip.getAttribute('data-tone') !== tone) {
      chip.setAttribute('data-tone', tone);
    }
    if (chipLabel.textContent !== nextText) {
      chipLabel.textContent = nextText;
    }
    if (chipFill.style.width !== nextWidth) {
      chipFill.style.width = nextWidth;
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

  const scheduleNextPoll = (): void => {
    clearTimer();
    const ctx = ctxRef;
    if (!ctx || destroyed || !ctx.isWindowActive()) return;
    const delay = ctx.portal.getActive() === 'pulse' ? OPEN_POLL_MS : CLOSED_POLL_MS;
    pollTimer = setTimeout(() => {
      pollTimer = null;
      if (!chip || !chip.isConnected) {
        scheduleMount();
      }
      void refresh(false);
    }, delay);
  };

  const refresh = async (forceQuota: boolean): Promise<void> => {
    const ctx = ctxRef;
    if (!ctx || destroyed || !ctx.isWindowActive()) return;
    if (!chip || !chip.isConnected) {
      scheduleMount();
    }
    const reqGen = generation;
    const seq = ++collectSeq;
    if (forceQuota || snapshot === null) {
      loading = true;
      syncOpenPopover();
    }
    try {
      const next = await collector.collect(forceQuota);
      if (destroyed || reqGen !== generation || seq !== collectSeq) return;
      snapshot = next;
    } catch {
      if (destroyed || reqGen !== generation || seq !== collectSeq) return;
    } finally {
      if (!destroyed && reqGen === generation && seq === collectSeq) {
        loading = false;
        updateChipVisual();
        syncOpenPopover();
        scheduleNextPoll();
      }
    }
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
      clearTimer();
      void refresh(true);
    } else {
      scheduleNextPoll();
    }
  };

  const onCompact = (): void => {
    const inserted = insertSlashCommand('/compact');
    if (inserted) {
      compactNotice = null;
      ctxRef?.portal.close();
    } else {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText('/compact').catch(() => void 0);
      }
      compactNotice = 'Draft kept or editor unavailable — /compact copied';
      syncOpenPopover();
    }
    scheduleNextPoll();
  };

  const ensureChipCreated = (): HTMLButtonElement => {
    if (chip) return chip;
    const created = createChipElements();
    created.button.addEventListener('click', onChipClick);
    chip = created.button;
    chipLabel = created.label;
    chipBar = created.bar;
    chipFill = created.fill;
    return created.button;
  };

  const scheduleMount = (): void => {
    const ctx = ctxRef;
    if (!ctx || destroyed) return;
    ctx.scheduler.schedule<MountMeasure>({
      id: MOUNT_JOB_ID,
      read: () => ({
        anchor: findComposerFooterAnchor(),
        staleChips: Array.from(document.querySelectorAll(`.${CHIP_CLASS}`)),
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
          if (anchor.matches(HOST_SEL.composerFooter) && anchor.children.length >= 2) {
            anchor.insertBefore(currentChip, anchor.lastElementChild);
          } else {
            anchor.appendChild(currentChip);
          }
        }
        updateChipVisual();
        syncChipActiveState(ctxRef?.portal.getActive() === 'pulse');
      },
    });
  };

  const mount = (ctx: RuntimeContext): void => {
    if (!destroyed) return;
    destroyed = false;
    generation += 1;
    ctxRef = ctx;

    ctx.portal.registerView('pulse', ({ onClose, anchor }) =>
      h(PulsePopoverView, {
        snapshot,
        loading,
        compactNotice,
        onCompact,
        onClose: () => {
          compactNotice = null;
          onClose();
          scheduleNextPoll();
        },
        anchor: anchor ?? lastAnchor,
      }),
    );

    unsubPortalActive = ctx.portal.subscribeActive((active) => {
      if (destroyed) return;
      const isPulseActive = active === 'pulse';
      syncChipActiveState(isPulseActive);
      if (!isPulseActive) {
        compactNotice = null;
        scheduleNextPoll();
      }
    });
    syncChipActiveState(ctx.portal.getActive() === 'pulse');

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
      if (ctx.isWindowActive()) {
        clearTimer();
        void refresh(false);
      }
    });

    unsubActive = ctx.subscribeWindowActive((active) => {
      if (destroyed) return;
      if (active) {
        scheduleMount();
        void refresh(false);
      } else {
        clearTimer();
      }
    });

    if (ctx.isWindowActive()) {
      void refresh(false);
    }
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    generation += 1;
    clearTimer();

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

    unsubMutation?.();
    unsubMutation = null;
    unsubRoute?.();
    unsubRoute = null;
    unsubActive?.();
    unsubActive = null;
    unsubPortalActive?.();
    unsubPortalActive = null;

    if (chip) {
      chip.removeAttribute('data-active');
      chip.setAttribute('aria-expanded', 'false');
      chip.removeEventListener('click', onChipClick);
      chip.remove();
      chip = null;
      chipLabel = null;
      chipBar = null;
      chipFill = null;
    }
    for (const el of Array.from(document.querySelectorAll(`.${CHIP_CLASS}`))) {
      el.remove();
    }

    collector.resetCache();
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
