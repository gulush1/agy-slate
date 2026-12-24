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

function hasComposerAttachments(anchor: HTMLElement): boolean {
  return Boolean(
    anchor.querySelector(`:scope > div.relative.w-full > ${ATTACHMENT_STRIP_SEL}, :scope > ${ATTACHMENT_STRIP_SEL}`),
  );
}

function isComposerPopupOpen(anchor: HTMLElement): boolean {
  if (hasComposerAttachments(anchor)) return false;
  if (anchor.querySelector(HOST_SEL.popupOpen)) return true;
  return Boolean(document.querySelector(HOST_SEL.modelSelectorPanel));
}

export function createMascotsModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let stage: MascotStageController | null = null;
  let anchor: HTMLElement | null = null;
  let species: MascotSpecies[] = [];
  let dozeMs = 45000;
  let sleeping = false;
  let currentState: MascotState = 'idle';
  let dozeTimer: number | null = null;
  let checkTimer: number | null = null;
  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;
  let unsubActive: (() => void) | null = null;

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
    if (next === 'idle') {
      scheduleDoze();
    }
  };

  const wakeAndInteract = (sp: MascotSpecies): void => {
    const wasSleeping = sleeping;
    sleeping = false;
    stage?.triggerHop(sp);
    if (wasSleeping || currentState === 'sleep') {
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
        const nextAnchor = findComposerCardAnchor();
        const streaming = nextAnchor ? isHostStreaming() : false;
        const popupOpen = nextAnchor ? isComposerPopupOpen(nextAnchor) : false;
        const active = ctx?.isWindowActive() ?? false;
        return { nextAnchor, streaming, popupOpen, active };
      },
      write: ({ nextAnchor, streaming, popupOpen, active }) => {
        if (!ctx) return;
        if (!nextAnchor) {
          anchor = null;
          stage?.root.remove();
          clearDozeTimer();
          return;
        }
        if (!stage) {
          stage = createMascotStage(wakeAndInteract);
          stage.setSpecies(species);
          stage.setState(currentState);
        }
        if (anchor !== nextAnchor || stage.root.parentElement !== nextAnchor) {
          anchor = nextAnchor;
          for (const stale of document.querySelectorAll('.sv2-mascot-stage')) {
            if (stale !== stage.root) stale.remove();
          }
          nextAnchor.appendChild(stage.root);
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

      syncStage();
    },
    update(cfg: SlateConfig): void {
      const nextSpecies = [...cfg.mascots];
      const dozeChanged = dozeMs !== cfg.mascotDozeMs;
      species = nextSpecies;
      dozeMs = cfg.mascotDozeMs;
      stage?.setSpecies(species);
      if (dozeChanged && currentState === 'idle' && !sleeping) {
        scheduleDoze();
      }
      syncStage();
    },
    destroy(): void {
      clearDozeTimer();
      clearCheckTimer();
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      unsubActive?.();
      unsubActive = null;
      ctx?.scheduler.cancel(JOB_SYNC);
      stage?.destroy();
      stage = null;
      anchor = null;
      ctx = null;
      sleeping = false;
      currentState = 'idle';
    },
  };
}
