import type { MascotSpecies } from '../../shared/config';
import { clamp } from '../../shared/math';
import {
  MASCOT_FRAME_H,
  MASCOT_FRAME_W,
  MASCOT_ORIGIN_X,
  MASCOT_ORIGIN_Y,
  MASCOT_PIXEL_SCALE,
  MASCOT_SPECIES_LABELS,
  MASCOT_STATE_META,
  composeStateFrames,
  getPalette,
  type MascotState,
  type SpriteLayer,
} from './atlas';

interface CachedStrip {
  readonly dataUrl: string;
  readonly frames: number;
  readonly durationMs: number;
}

interface ActorHandle {
  readonly species: MascotSpecies;
  readonly actorEl: HTMLDivElement;
  readonly spriteEl: HTMLDivElement;
  state: MascotState | null;
  hopTimer: number | null;
}

export interface MascotStageController {
  readonly root: HTMLDivElement;
  setSpecies(species: readonly MascotSpecies[]): void;
  setState(state: MascotState): void;
  setPaused(paused: boolean): void;
  triggerHop(species: MascotSpecies): void;
  destroy(): void;
}

const STRIP_CACHE = new Map<string, CachedStrip>();
const HOP_DURATION_MS = 240;
const DRAG_THRESHOLD_PX = 4;

function drawLayers(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  palette: Readonly<Record<string, string>>,
  layers: readonly SpriteLayer[],
): void {
  let lastFill = '';
  for (const part of layers) {
    for (let ry = 0; ry < part.rows.length; ry += 1) {
      const row = part.rows[ry];
      if (!row) continue;
      const py = (MASCOT_ORIGIN_Y + part.oy + ry) * MASCOT_PIXEL_SCALE;
      let rx = 0;
      while (rx < row.length) {
        const ch = row[rx];
        if (!ch || ch === '.' || ch === ' ') {
          rx += 1;
          continue;
        }
        const color = palette[ch];
        if (!color) {
          rx += 1;
          continue;
        }
        let run = 1;
        while (rx + run < row.length && row[rx + run] === ch) {
          run += 1;
        }
        if (color !== lastFill) {
          ctx.fillStyle = color;
          lastFill = color;
        }
        ctx.fillRect(
          offsetX + (MASCOT_ORIGIN_X + part.ox + rx) * MASCOT_PIXEL_SCALE,
          py,
          run * MASCOT_PIXEL_SCALE,
          MASCOT_PIXEL_SCALE,
        );
        rx += run;
      }
    }
  }
}

export function renderSpriteStrip(species: MascotSpecies, state: MascotState): CachedStrip {
  const key = `${species}:${state}`;
  const cached = STRIP_CACHE.get(key);
  if (cached) return cached;

  const meta = MASCOT_STATE_META[state];
  const frames = composeStateFrames(species, state);
  const canvas = document.createElement('canvas');
  canvas.width = MASCOT_FRAME_W * meta.frames;
  canvas.height = MASCOT_FRAME_H;

  let dataUrl = '';
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    const palette = getPalette(species);
    for (let i = 0; i < frames.length; i += 1) {
      const frame = frames[i];
      if (frame) {
        drawLayers(ctx, i * MASCOT_FRAME_W, palette, frame);
      }
    }
    dataUrl = canvas.toDataURL('image/png');
  }

  const strip: CachedStrip = {
    dataUrl,
    frames: meta.frames,
    durationMs: meta.durationMs,
  };
  STRIP_CACHE.set(key, strip);
  return strip;
}

export function clearSpriteStripCache(): void {
  STRIP_CACHE.clear();
}

function applyActorState(handle: ActorHandle, state: MascotState): void {
  if (handle.state === state) return;
  handle.state = state;
  const strip = renderSpriteStrip(handle.species, state);
  handle.actorEl.dataset.state = state;
  handle.spriteEl.style.setProperty('--sv2-frames', String(strip.frames));
  handle.spriteEl.style.setProperty('--sv2-dur', `${strip.durationMs}ms`);
  handle.spriteEl.style.setProperty('--sv2-strip-w', `${MASCOT_FRAME_W * strip.frames}px`);
  handle.spriteEl.style.backgroundImage = strip.dataUrl ? `url("${strip.dataUrl}")` : '';
}

export function createMascotStage(
  onInteract: (species: MascotSpecies) => void,
): MascotStageController {
  const root = document.createElement('div');
  root.className = 'sv2-mascot-stage';
  root.setAttribute('aria-hidden', 'true');

  const actors = new Map<MascotSpecies, ActorHandle>();
  const offsets = new Map<MascotSpecies, number>();
  let currentState: MascotState = 'idle';
  root.dataset.state = currentState;

  const clearHop = (handle: ActorHandle): void => {
    if (handle.hopTimer !== null) {
      window.clearTimeout(handle.hopTimer);
      handle.hopTimer = null;
    }
    delete handle.actorEl.dataset.hop;
  };

  const triggerHop = (species: MascotSpecies): void => {
    const handle = actors.get(species);
    if (!handle) return;
    clearHop(handle);
    handle.actorEl.dataset.hop = '1';
    handle.hopTimer = window.setTimeout(() => {
      handle.hopTimer = null;
      delete handle.actorEl.dataset.hop;
    }, HOP_DURATION_MS);
  };

  const attachDragAndClick = (handle: ActorHandle): void => {
    const el = handle.actorEl;
    let pointerId: number | null = null;
    let startX = 0;
    let startDx = 0;
    let minDx = 0;
    let maxDx = 0;
    let moved = false;

    const finish = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      if (el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
      pointerId = null;
      delete el.dataset.dragging;
      if (!moved) {
        onInteract(handle.species);
      }
    };

    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || pointerId !== null) return;
      pointerId = ev.pointerId;
      startX = ev.clientX;
      startDx = offsets.get(handle.species) ?? 0;
      const stageRect = root.getBoundingClientRect();
      const actorRect = el.getBoundingClientRect();
      minDx = startDx + (stageRect.left - actorRect.left);
      maxDx = startDx + (stageRect.right - actorRect.right);
      if (minDx > maxDx) {
        minDx = startDx;
        maxDx = startDx;
      }
      moved = false;
      el.dataset.dragging = '1';
      el.setPointerCapture(pointerId);
    });

    el.addEventListener('pointermove', (ev) => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      const delta = ev.clientX - startX;
      if (!moved && Math.abs(delta) > DRAG_THRESHOLD_PX) {
        moved = true;
      }
      if (!moved) return;
      const nextDx = Math.round(clamp(startDx + delta, minDx, maxDx));
      offsets.set(handle.species, nextDx);
      el.style.transform = `translateX(${nextDx}px)`;
    });

    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
  };

  const createActor = (species: MascotSpecies): ActorHandle => {
    const actorEl = document.createElement('div');
    actorEl.className = 'sv2-mascot-actor';
    actorEl.dataset.species = species;
    actorEl.title = MASCOT_SPECIES_LABELS[species];
    const dx = offsets.get(species) ?? 0;
    if (dx !== 0) {
      actorEl.style.transform = `translateX(${dx}px)`;
    }

    const spriteEl = document.createElement('div');
    spriteEl.className = 'sv2-mascot-sprite';
    actorEl.appendChild(spriteEl);

    const handle: ActorHandle = {
      species,
      actorEl,
      spriteEl,
      state: null,
      hopTimer: null,
    };
    attachDragAndClick(handle);
    applyActorState(handle, currentState);
    return handle;
  };

  const setSpecies = (speciesList: readonly MascotSpecies[]): void => {
    const desired = new Set<MascotSpecies>(speciesList);
    for (const [sp, handle] of actors) {
      if (!desired.has(sp)) {
        clearHop(handle);
        handle.actorEl.remove();
        actors.delete(sp);
      }
    }
    for (const sp of speciesList) {
      let handle = actors.get(sp);
      if (!handle) {
        handle = createActor(sp);
        actors.set(sp, handle);
      }
      if (handle.actorEl.parentElement !== root) {
        root.appendChild(handle.actorEl);
      }
    }
  };

  const setState = (state: MascotState): void => {
    currentState = state;
    root.dataset.state = state;
    for (const handle of actors.values()) {
      applyActorState(handle, state);
    }
  };

  const setPaused = (paused: boolean): void => {
    if (paused) {
      root.dataset.slateV2Paused = '1';
    } else {
      delete root.dataset.slateV2Paused;
    }
  };

  const clampOffsets = (): void => {
    if (!root.isConnected || actors.size === 0) return;
    const stageRect = root.getBoundingClientRect();
    const updates: Array<{ sp: MascotSpecies; handle: ActorHandle; nextDx: number }> = [];
    for (const [sp, handle] of actors) {
      const curDx = offsets.get(sp) ?? 0;
      if (curDx === 0) continue;
      const actorRect = handle.actorEl.getBoundingClientRect();
      const minDx = curDx + (stageRect.left - actorRect.left);
      const maxDx = curDx + (stageRect.right - actorRect.right);
      const nextDx = minDx > maxDx ? 0 : Math.round(clamp(curDx, minDx, maxDx));
      if (nextDx !== curDx) {
        updates.push({ sp, handle, nextDx });
      }
    }
    for (const { sp, handle, nextDx } of updates) {
      offsets.set(sp, nextDx);
      handle.actorEl.style.transform = nextDx === 0 ? '' : `translateX(${nextDx}px)`;
    }
  };

  window.addEventListener('resize', clampOffsets, { passive: true });

  const destroy = (): void => {
    window.removeEventListener('resize', clampOffsets);
    for (const handle of actors.values()) {
      clearHop(handle);
      handle.actorEl.remove();
    }
    actors.clear();
    root.remove();
  };

  return {
    root,
    setSpecies,
    setState,
    setPaused,
    triggerHop,
    destroy,
  };
}
