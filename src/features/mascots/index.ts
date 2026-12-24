import type { MascotSpecies, SlateConfig } from '../../shared/config';
import type { RuntimeContext, SlateModule } from '../../core/module';
import { HOST_SEL, findComposerCardAnchor, isHostStreaming } from '../../core/host-dom';
import type { MascotState } from './atlas';
import { createMascotStage, type MascotStageController } from './renderer';

const JOB_SYNC = 'mascots:sync';
const MUTATION_ID = 'mascots:mutation';
const ROUTE_ID = 'mascots:route';
const CHECK_DEBOUNCE_MS = 120;
const ATTACHMENT_STRIP_SEL = '.border-b:not(:empty)';
const COMPOSER_CAPSULE_SEL = ':scope > div.relative.w-full > div.w-full.rounded-lg';

function hasComposerAttachments(card: HTMLElement): boolean {
  return Boolean(
    card.querySelector(`:scope > div.relative.w-full > ${ATTACHMENT_STRIP_SEL}, :scope > ${ATTACHMENT_STRIP_SEL}`),
  );
}

function isComposerPopupOpen(card: HTMLElement): boolean {
  if (hasComposerAttachments(card)) return false;
  if (card.querySelector(HOST_SEL.popupOpen)) return true;
  return Boolean(document.querySelector(HOST_SEL.modelSelectorPanel));
}

function findStageAnchor(): { anchor: HTMLElement; card: HTMLElement; width: number } | null {
  const card = findComposerCardAnchor();
  if (!card) return null;
  let anchor: HTMLElement = card;
  if (card.classList.contains('surface-composer-card')) {
    const capsule = card.querySelector<HTMLElement>(COMPOSER_CAPSULE_SEL);
    if (capsule) {
      const cs = getComputedStyle(capsule);
      const clips =
        cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowY === 'hidden' || cs.overflowY === 'clip';
      if (!clips) anchor = capsule;
    }
  }
  const width = anchor.clientWidth || card.clientWidth;
  return { anchor, card, width };
}

export function createMascotsModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let stage: MascotStageController | null = null;
  let anchor: HTMLElement | null = null;
  let lastWidth = 0;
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

  const syncStage = (): void => {
    if (!ctx) return;
    ctx.scheduler.schedule({
      id: JOB_SYNC,
      read: () => {
        const target = findStageAnchor();
        const streaming = target ? isHostStreaming() : false;
        const popupOpen = target ? isComposerPopupOpen(target.card) : false;
        const active = ctx?.isWindowActive() ?? false;
        return { target, streaming, popupOpen, active };
      },
      write: ({ target, streaming, popupOpen, active }) => {
        if (!ctx) return;
        if (!target) {
          anchor = null;
          lastWidth = 0;
          stage?.root.remove();
          clearDozeTimer();
          return;
        }
        if (!stage) {
          stage = createMascotStage(handleWake, target.width);
          stage.setSpecies(species);
          stage.setState(currentState);
          lastWidth = target.width > 0 ? target.width : 0;
        }
        if (anchor !== target.anchor || stage.root.parentElement !== target.anchor) {
          anchor = target.anchor;
          for (const stale of document.querySelectorAll('.sv2-mascot-stage')) {
            if (stale !== stage.root) stale.remove();
          }
          target.anchor.appendChild(stage.root);
          lastWidth = 0;
        }
        if (target.width > 0 && Math.abs(target.width - lastWidth) >= 2) {
          lastWidth = target.width;
          stage.setStageWidth(target.width);
        }
        stage.setPaused(!active);
        if (!active) {
          clearDozeTimer();
          return;
        }
        if (streaming) applyState('work');
        else if (popupOpen) applyState('peek');
        else if (sleeping) applyState('sleep');
        else applyState('idle');
      },
    });
  };

  const queueCheck = (): void => {
    if (checkTimer !== null || !ctx || !ctx.isWindowActive()) return;
    checkTimer = window.setTimeout(() => {
      checkTimer = null;
      if (!ctx || !ctx.isWindowActive()) return;
      syncStage();
    }, CHECK_DEBOUNCE_MS);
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
      unsubMutation = runtimeCtx.scheduler.onMutation(MUTATION_ID, queueCheck);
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
      unsubStreamDone = runtimeCtx.events.on('stream-done', () => {
        if (!ctx?.isWindowActive()) return;
        if (currentState === 'work') applyState('idle');
        stage?.triggerReaction('complete');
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
      ctx = null;
      sleeping = false;
      currentState = 'idle';
    },
  };
}
