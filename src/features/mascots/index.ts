import type { MascotSpecies, SlateConfig } from '../../shared/config';
import type { RuntimeContext, SlateModule } from '../../core/module';
import { HOST_SEL, findComposerCardAnchor, isHostStreaming } from '../../core/host-dom';
import type { MascotState } from './atlas';
import { createMascotStage, type MascotStageController } from './renderer';

const JOB_SYNC = 'mascots:sync';
const MUTATION_ID = 'mascots:mutation';
const ROUTE_ID = 'mascots:route';
const CHECK_DEBOUNCE_MS = 90;
const COMPOSER_WRAPPER_SEL = ':scope > div.relative.w-full';
const COMPOSER_CAPSULE_SEL = ':scope > div.relative.w-full > div.w-full.rounded-lg';
const ATTACHMENT_STRIP_SEL = ':scope > div.relative.w-full > div.border-b, :scope > div.border-b';
const POPUP_TRIGGER_IN_CARD_SEL = `${COMPOSER_CAPSULE_SEL} [data-popup-open]:not([data-tooltip-id]), ${HOST_SEL.composerFooter} [data-popup-open]:not([data-tooltip-id]), ${HOST_SEL.inputBottomToolbar} [data-popup-open]:not([data-tooltip-id])`;
const GLOBAL_COMPOSER_POPUP_SEL = `${HOST_SEL.modelSelectorPanel}, [data-testid="slash-command-menu"], ${HOST_SEL.permissionsMenu}`;
const TAKEOVER_CARD_SEL = '[data-testid="interaction-takeover-card"], [data-testid="queued-messages-card"], [data-testid="side-question-panel"]';
const MASCOT_IGNORED_MUTATION_SCOPE_SEL = `${HOST_SEL.autoscrollViewport}, ${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}, ${HOST_SEL.sidebar}, ${HOST_SEL.overviewPanel}`;
const MASCOT_RELEVANT_TOUCH_SEL = `${HOST_SEL.agentInputBox}, ${HOST_SEL.composerCard}, ${HOST_SEL.stopButton}, ${HOST_SEL.inputCancelButton}, ${GLOBAL_COMPOSER_POPUP_SEL}, ${TAKEOVER_CARD_SEL}`;
const THUMB_SAFE_PAD_PX = 12;
const PER_MASCOT_SPAN_PX = 68;
const BASE_REQUIRED_SPAN_PX = 40;
const capsuleClips = new WeakMap<HTMLElement, boolean>();

interface StageTargetMeasurement {
  readonly anchor: HTMLElement;
  readonly card: HTMLElement;
  readonly wrapper: HTMLElement | null;
  readonly strip: HTMLElement | null;
  readonly width: number;
  readonly minSafeX: number;
}

function measureAttachmentRightEdge(
  strip: HTMLElement,
  containerWidth: number,
): { rightPx: number; fullRow: boolean } {
  if (strip.children.length === 0) return { rightPx: 0, fullRow: false };
  const stripH = strip.offsetHeight;
  if (stripH <= 0) return { rightPx: 0, fullRow: false };

  let items: Element[] = Array.from(strip.children);
  for (let depth = 0; depth < 2; depth += 1) {
    if (items.length !== 1) break;
    const only = items[0];
    if (!(only instanceof HTMLElement) || only.children.length === 0) break;
    if (containerWidth > 0 && only.offsetWidth >= containerWidth - 20) {
      items = Array.from(only.children);
    } else {
      break;
    }
  }

  let maxRight = 0;
  let maxBottom = 0;
  let firstTop: number | null = null;
  let wrappedRows = false;

  for (const node of items) {
    if (!(node instanceof HTMLElement)) continue;
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    if (w <= 0 && h <= 0) continue;
    const top = node.offsetTop;
    if (firstTop === null) firstTop = top;
    else if (Math.abs(top - firstTop) > 18) wrappedRows = true;
    const right = node.offsetLeft + w;
    const bottom = top + h;
    if (right > maxRight) maxRight = right;
    if (bottom > maxBottom) maxBottom = bottom;
  }

  if (maxRight <= 0) {
    return { rightPx: containerWidth, fullRow: true };
  }
  if (wrappedRows || (containerWidth > 0 && maxRight >= containerWidth - 24) || maxBottom > 96) {
    return { rightPx: maxRight, fullRow: true };
  }
  return { rightPx: maxRight, fullRow: false };
}

function isComposerPopupOpen(card: HTMLElement): boolean {
  if (card.querySelector(POPUP_TRIGGER_IN_CARD_SEL)) return true;
  return document.querySelector(GLOBAL_COMPOSER_POPUP_SEL) !== null;
}

function isTakeoverCardOpen(): boolean {
  return document.querySelector(TAKEOVER_CARD_SEL) !== null;
}

function doesCapsuleClip(cand: HTMLElement): boolean {
  const cached = capsuleClips.get(cand);
  if (cached !== undefined) return cached;
  const cs = getComputedStyle(cand);
  const clips =
    cs.overflowX === 'hidden' ||
    cs.overflowX === 'clip' ||
    cs.overflowY === 'hidden' ||
    cs.overflowY === 'clip';
  capsuleClips.set(cand, clips);
  return clips;
}

function listTouchesMascotTarget(nodes: NodeList): boolean {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (
      node instanceof Element &&
      (node.matches(MASCOT_RELEVANT_TOUCH_SEL) ||
        node.querySelector(MASCOT_RELEVANT_TOUCH_SEL) !== null)
    ) {
      return true;
    }
  }
  return false;
}

function isRelevantMascotMutation(records: readonly MutationRecord[]): boolean {
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (!record) continue;
    if (record.type === 'attributes' && record.attributeName === 'data-popup-open') {
      return true;
    }
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (!target) continue;
    if (target.closest(MASCOT_RELEVANT_TOUCH_SEL) !== null) {
      return true;
    }
    if (
      record.type === 'childList' &&
      (listTouchesMascotTarget(record.addedNodes) || listTouchesMascotTarget(record.removedNodes))
    ) {
      return true;
    }
  }
  return false;
}

function measureStageAnchor(
  speciesCount: number,
  knownCard: HTMLElement | null,
  knownWidth: number,
): StageTargetMeasurement | null {
  const card = findComposerCardAnchor();
  if (!card) return null;

  const wrapper = card.classList.contains('surface-composer-card')
    ? card.querySelector<HTMLElement>(COMPOSER_WRAPPER_SEL)
    : null;
  let capsule: HTMLElement | null = null;
  if (card.classList.contains('surface-composer-card')) {
    const cand = card.querySelector<HTMLElement>(COMPOSER_CAPSULE_SEL);
    if (cand && !doesCapsuleClip(cand)) {
      capsule = cand;
    }
  }

  const baseAnchor = capsule ?? wrapper ?? card;
  const width = card === knownCard && knownWidth > 0 ? knownWidth : baseAnchor.clientWidth || card.clientWidth;
  const strip = card.querySelector<HTMLElement>(ATTACHMENT_STRIP_SEL);

  if (!strip || strip.children.length === 0) {
    return { anchor: baseAnchor, card, wrapper, strip, width, minSafeX: 0 };
  }

  const { rightPx, fullRow } = measureAttachmentRightEdge(strip, width);
  if (rightPx <= 0 && !fullRow) {
    return { anchor: baseAnchor, card, wrapper, strip, width, minSafeX: 0 };
  }

  const requiredSpan = Math.max(112, Math.max(1, speciesCount) * PER_MASCOT_SPAN_PX + BASE_REQUIRED_SPAN_PX);
  const candidateMinX = Math.ceil(rightPx + THUMB_SAFE_PAD_PX);

  if (!fullRow && width > 0 && width - candidateMinX >= requiredSpan) {
    return {
      anchor: baseAnchor,
      card,
      wrapper,
      strip,
      width,
      minSafeX: candidateMinX,
    };
  }

  const elevatedAnchor = wrapper ?? card;
  const elevatedWidth = elevatedAnchor.clientWidth || width;
  return {
    anchor: elevatedAnchor,
    card,
    wrapper,
    strip,
    width: elevatedWidth,
    minSafeX: 0,
  };
}

export function createMascotsModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let stage: MascotStageController | null = null;
  let anchor: HTMLElement | null = null;
  let observedCard: HTMLElement | null = null;
  let observedWrapper: HTMLElement | null = null;
  let observedStrip: HTMLElement | null = null;
  let localMutObserver: MutationObserver | null = null;
  let cardResizeObserver: ResizeObserver | null = null;
  let observedCardWidth = 0;
  let lastWidth = 0;
  let lastMinSafeX = -1;
  let species: MascotSpecies[] = [];
  let dozeMs = 45000;
  let sleeping = false;
  let currentState: MascotState = 'idle';
  let dozeTimer: number | null = null;
  let checkTimer: number | null = null;
  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;
  let unsubActive: (() => void) | null = null;
  let unsubFiles: (() => void) | null = null;
  let unsubStreamDone: (() => void) | null = null;
  let unsubContextHigh: (() => void) | null = null;

  const clearDozeTimer = (): void => {
    if (dozeTimer !== null) {
      window.clearTimeout(dozeTimer);
      dozeTimer = null;
    }
  };

  const clearCheckTimer = (): void => {
    if (checkTimer !== null) {
      window.clearTimeout(checkTimer);
      checkTimer = null;
    }
  };

  const disconnectLocalObservers = (): void => {
    localMutObserver?.disconnect();
    localMutObserver = null;
    cardResizeObserver?.disconnect();
    cardResizeObserver = null;
    observedCard = null;
    observedWrapper = null;
    observedStrip = null;
    observedCardWidth = 0;
  };

  const scheduleDoze = (): void => {
    clearDozeTimer();
    if (!ctx || !ctx.isWindowActive() || currentState !== 'idle' || sleeping) return;
    dozeTimer = window.setTimeout(() => {
      dozeTimer = null;
      if (!ctx || !ctx.isWindowActive() || currentState !== 'idle') return;
      sleeping = true;
      currentState = 'sleep';
      stage?.setState('sleep');
    }, dozeMs);
  };

  const applyState = (next: MascotState): void => {
    if (next === 'work' || next === 'peek') {
      sleeping = false;
      clearDozeTimer();
    }
    if (next !== currentState) {
      currentState = next;
      stage?.setState(next);
    }
    if (next === 'idle') scheduleDoze();
  };

  const handleWake = (): void => {
    if (sleeping || currentState === 'sleep') {
      sleeping = false;
      currentState = 'idle';
      stage?.setState('idle');
    }
    scheduleDoze();
  };

  const queueCheck = (): void => {
    if (checkTimer !== null || !ctx || !ctx.isWindowActive()) return;
    checkTimer = window.setTimeout(() => {
      checkTimer = null;
      if (!ctx || !ctx.isWindowActive()) return;
      syncStage();
    }, CHECK_DEBOUNCE_MS);
  };

  const syncLocalObservers = (target: StageTargetMeasurement): void => {
    const sameTargets =
      observedCard === target.card &&
      observedWrapper === target.wrapper &&
      observedStrip === target.strip;
    if (sameTargets) return;

    disconnectLocalObservers();
    observedCard = target.card;
    observedWrapper = target.wrapper;
    observedStrip = target.strip;

    if (typeof MutationObserver === 'function') {
      localMutObserver = new MutationObserver(() => {
        queueCheck();
      });
      if (target.wrapper) {
        localMutObserver.observe(target.wrapper, { childList: true });
      }
      if (target.strip) {
        localMutObserver.observe(target.strip, { childList: true, subtree: true });
      }
    }

    if (typeof ResizeObserver === 'function') {
      cardResizeObserver = new ResizeObserver((entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          if (entry && entry.target === observedCard) {
            const w = Math.round(entry.contentRect.width);
            if (w > 0) observedCardWidth = w;
          }
        }
        queueCheck();
      });
      cardResizeObserver.observe(target.card);
      if (target.strip) {
        cardResizeObserver.observe(target.strip);
      }
    }
  };

  const syncStage = (): void => {
    if (!ctx) return;
    ctx.scheduler.schedule({
      id: JOB_SYNC,
      read: () => {
        const target = measureStageAnchor(species.length, observedCard, observedCardWidth);
        const streaming = target ? isHostStreaming() : false;
        const popupOpen = target ? isComposerPopupOpen(target.card) : false;
        const takeoverOpen = target ? isTakeoverCardOpen() : false;
        const active = ctx?.isWindowActive() ?? false;
        return { target, streaming, popupOpen, takeoverOpen, active };
      },
      write: ({ target, streaming, popupOpen, takeoverOpen, active }) => {
        if (!ctx) return;
        if (!target) {
          anchor = null;
          lastWidth = 0;
          lastMinSafeX = -1;
          disconnectLocalObservers();
          stage?.root.remove();
          clearDozeTimer();
          return;
        }

        syncLocalObservers(target);

        if (!stage) {
          stage = createMascotStage(handleWake, target.width, target.minSafeX);
          stage.setSpecies(species);
          stage.setState(currentState);
          lastWidth = target.width > 0 ? target.width : 0;
          lastMinSafeX = target.minSafeX;
        }

        if (anchor !== target.anchor || stage.root.parentElement !== target.anchor) {
          anchor = target.anchor;
          for (const stale of document.querySelectorAll('.sv2-mascot-stage')) {
            if (stale !== stage.root) stale.remove();
          }
          target.anchor.appendChild(stage.root);
          lastWidth = 0;
          lastMinSafeX = -1;
        }

        if (takeoverOpen) {
          stage.root.setAttribute('data-takeover-hidden', '1');
        } else {
          stage.root.removeAttribute('data-takeover-hidden');
        }

        const widthChanged = target.width > 0 && Math.abs(target.width - lastWidth) >= 2;
        const safeChanged = target.minSafeX !== lastMinSafeX;
        if (widthChanged || safeChanged) {
          if (target.width > 0) lastWidth = target.width;
          lastMinSafeX = target.minSafeX;
          stage.setStageBounds(target.width, target.minSafeX);
        }

        stage.setPaused(!active);
        if (!active) {
          clearDozeTimer();
          return;
        }

        if (takeoverOpen || popupOpen) applyState('peek');
        else if (streaming) applyState('work');
        else if (sleeping) applyState('sleep');
        else applyState('idle');
      },
    });
  };

  return {
    id: 'mascots',
    isEnabled(cfg: SlateConfig): boolean {
      return cfg.mascots.length > 0;
    },
    mount(runtimeCtx: RuntimeContext): void {
      ctx = runtimeCtx;
      const cfg = runtimeCtx.getConfig();
      species = [...cfg.mascots];
      dozeMs = cfg.mascotDozeMs;
      sleeping = false;
      currentState = 'idle';

      window.addEventListener('resize', queueCheck, { passive: true });
      unsubMutation = runtimeCtx.scheduler.onMutation(MUTATION_ID, (records) => {
        if (isRelevantMascotMutation(records)) {
          queueCheck();
        }
      });
      unsubRoute = runtimeCtx.scheduler.onRouteChange(ROUTE_ID, () => {
        sleeping = false;
        syncStage();
      });
      unsubActive = runtimeCtx.subscribeWindowActive((active) => {
        if (!active) {
          stage?.setPaused(true);
          clearDozeTimer();
          clearCheckTimer();
          return;
        }
        syncStage();
      });
      unsubFiles = runtimeCtx.events.on('files-changed', () => {
        if (ctx?.isWindowActive()) stage?.triggerReaction('files');
      });
      unsubStreamDone = runtimeCtx.events.on('stream-done', (detail) => {
        if (!ctx?.isWindowActive()) return;
        if (currentState === 'work') applyState('idle');
        const hasError =
          typeof detail === 'object' &&
          detail !== null &&
          'error' in detail &&
          Boolean((detail as { error?: unknown }).error);
        stage?.triggerReaction(hasError ? 'error' : 'complete');
      });
      unsubContextHigh = runtimeCtx.events.on('context-high', () => {
        if (ctx?.isWindowActive()) stage?.triggerReaction('warn');
      });
      syncStage();
    },
    update(cfg: SlateConfig): void {
      const dozeChanged = dozeMs !== cfg.mascotDozeMs;
      species = [...cfg.mascots];
      dozeMs = cfg.mascotDozeMs;
      stage?.setSpecies(species);
      if (dozeChanged && currentState === 'idle' && !sleeping) scheduleDoze();
      syncStage();
    },
    destroy(): void {
      window.removeEventListener('resize', queueCheck);
      clearDozeTimer();
      clearCheckTimer();
      disconnectLocalObservers();
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      unsubActive?.();
      unsubActive = null;
      unsubFiles?.();
      unsubFiles = null;
      unsubStreamDone?.();
      unsubStreamDone = null;
      unsubContextHigh?.();
      unsubContextHigh = null;
      ctx?.scheduler.cancel(JOB_SYNC);
      stage?.destroy();
      stage = null;
      anchor = null;
      lastWidth = 0;
      lastMinSafeX = -1;
      ctx = null;
      sleeping = false;
      currentState = 'idle';
    },
  };
}
