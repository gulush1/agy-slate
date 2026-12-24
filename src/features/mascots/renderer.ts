import type { MascotSpecies } from '../../shared/config';
import { clamp } from '../../shared/math';
import {
  MASCOT_ACTION_META,
  MASCOT_FRAME_H,
  MASCOT_FRAME_W,
  MASCOT_ORIGIN_X,
  MASCOT_ORIGIN_Y,
  MASCOT_PIXEL_SCALE,
  MASCOT_SPECIES_LABELS,
  composeActionFrames,
  getPalette,
  type MascotAction,
  type MascotState,
  type SpriteLayer,
} from './atlas';

interface PetActor {
  readonly species: MascotSpecies;
  readonly actorEl: HTMLDivElement;
  readonly spriteEl: HTMLDivElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  action: MascotAction;
  renderedKey: string;
  frameIdx: number;
  frameElapsedMs: number;
  actionEndsAt: number;
  nextAutoAt: number;
  walkTargetX: number | null;
  dragging: boolean;
  inFlight: boolean;
  placed: boolean;
}

export type MascotReactionKind = 'files' | 'complete' | 'error' | 'warn';

export interface MascotStageController {
  readonly root: HTMLDivElement;
  setSpecies(species: readonly MascotSpecies[]): void;
  setState(state: MascotState): void;
  setStageWidth(width: number): void;
  setPaused(paused: boolean): void;
  triggerReaction(kind: MascotReactionKind): void;
  destroy(): void;
}

const FRAME_URL_CACHE = new Map<string, string>();
const NO_MIRROR_ACTIONS = new Set<MascotAction>(['sleep', 'work', 'mail']);
const GRAVITY_PX_S2 = 1900;
const WALL_RESTITUTION = 0.55;
const GROUND_BOUNCE_VY = 540;
const GROUND_RESTITUTION = 0.28;
const TICK_AWAKE_MS = 160;
const TICK_SLEEP_MS = 650;
const WALK_STEP_PX = 6;
const DRAG_THRESHOLD_PX = 5;
const PEEK_Y_PX = 6;
const STAGE_PAD_X = 12;
const SIBLING_GAP_PX = 92;

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function randBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function drawLayers(ctx: CanvasRenderingContext2D, palette: Readonly<Record<string, string>>, layers: readonly SpriteLayer[]): void {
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
        while (rx + run < row.length && row[rx + run] === ch) run += 1;
        if (color !== lastFill) {
          ctx.fillStyle = color;
          lastFill = color;
        }
        ctx.fillRect((MASCOT_ORIGIN_X + part.ox + rx) * MASCOT_PIXEL_SCALE, py, run * MASCOT_PIXEL_SCALE, MASCOT_PIXEL_SCALE);
        rx += run;
      }
    }
  }
}

export function renderFrameDataUrl(species: MascotSpecies, action: MascotAction, frameIdx: number): string {
  const frames = composeActionFrames(species, action);
  const idx = frames.length > 0 ? frameIdx % frames.length : 0;
  const key = `${species}:${action}:${idx}`;
  const cached = FRAME_URL_CACHE.get(key);
  if (cached !== undefined) return cached;

  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = MASCOT_FRAME_W;
    scratchCanvas.height = MASCOT_FRAME_H;
    scratchCtx = scratchCanvas.getContext('2d');
  }

  let dataUrl = '';
  if (scratchCtx) {
    scratchCtx.clearRect(0, 0, MASCOT_FRAME_W, MASCOT_FRAME_H);
    scratchCtx.imageSmoothingEnabled = false;
    const frame = frames[idx];
    if (frame) drawLayers(scratchCtx, getPalette(species), frame);
    dataUrl = scratchCanvas.toDataURL('image/png');
  }
  FRAME_URL_CACHE.set(key, dataUrl);
  return dataUrl;
}

export function clearMascotFrameCache(): void {
  FRAME_URL_CACHE.clear();
}

export function createMascotStage(onWake: () => void, initialWidth = 640): MascotStageController {
  const root = document.createElement('div');
  root.className = 'sv2-mascot-stage';
  root.setAttribute('aria-hidden', 'true');
  root.dataset.state = 'idle';

  const actors = new Map<MascotSpecies, PetActor>();
  const cleanups = new Map<MascotSpecies, () => void>();
  let mode: MascotState = 'idle';
  let paused = false;
  let stageWidth = initialWidth > 0 ? initialWidth : 640;
  let ceilingY = -360;
  let tickTimer: number | null = null;
  let lastTickTs = performance.now();
  let physRafId: number | null = null;
  let lastPhysTs = 0;

  const getMaxX = (): number => Math.max(0, stageWidth - MASCOT_FRAME_W);

  const applySprite = (pet: PetActor): void => {
    const meta = MASCOT_ACTION_META[pet.action];
    const idx = pet.frameIdx % meta.frames;
    const key = `${pet.species}:${pet.action}:${idx}`;
    if (pet.renderedKey !== key) {
      pet.renderedKey = key;
      const url = renderFrameDataUrl(pet.species, pet.action, idx);
      pet.spriteEl.style.backgroundImage = url ? `url("${url}")` : '';
      pet.actorEl.dataset.action = pet.action;
    }
    const mirror = pet.facing < 0 && !NO_MIRROR_ACTIONS.has(pet.action);
    pet.spriteEl.style.transform = mirror ? 'scaleX(-1)' : '';
  };

  const applyTransform = (pet: PetActor, smoothWalk: boolean): void => {
    pet.actorEl.style.transition = smoothWalk ? `transform ${TICK_AWAKE_MS}ms linear` : 'none';
    pet.actorEl.style.transform = `translate3d(${Math.round(pet.x)}px, ${Math.round(pet.y)}px, 0)`;
    const mirror = pet.facing < 0 && !NO_MIRROR_ACTIONS.has(pet.action);
    pet.spriteEl.style.transform = mirror ? 'scaleX(-1)' : '';
  };

  const setAction = (pet: PetActor, action: MascotAction, now: number, durationMs = 0): void => {
    if (pet.action !== action) {
      pet.action = action;
      pet.frameIdx = 0;
      pet.frameElapsedMs = 0;
      if (NO_MIRROR_ACTIONS.has(action)) pet.facing = 1;
    }
    if (action !== 'walk') pet.walkTargetX = null;
    pet.actionEndsAt = durationMs > 0 ? now + durationMs : 0;
    applySprite(pet);
  };

  const stopPhysics = (): void => {
    if (physRafId !== null) {
      window.cancelAnimationFrame(physRafId);
      physRafId = null;
    }
  };

  const stepPhysics = (ts: number): void => {
    physRafId = null;
    if (paused) return;
    const dt = lastPhysTs > 0 ? clamp((ts - lastPhysTs) / 1000, 0.001, 0.05) : 0.016;
    lastPhysTs = ts;
    const drag = Math.pow(0.985, dt * 60);
    const maxX = getMaxX();
    let anyActive = false;

    for (const pet of actors.values()) {
      if (!pet.inFlight || pet.dragging) continue;
      pet.vy += GRAVITY_PX_S2 * dt;
      pet.vx *= drag;
      pet.x += pet.vx * dt;
      pet.y += pet.vy * dt;

      if (pet.x < 0) {
        pet.x = 0;
        pet.vx = Math.abs(pet.vx) * WALL_RESTITUTION;
        pet.facing = 1;
      } else if (pet.x > maxX) {
        pet.x = maxX;
        pet.vx = -Math.abs(pet.vx) * WALL_RESTITUTION;
        pet.facing = -1;
      }
      if (pet.y < ceilingY) {
        pet.y = ceilingY;
        pet.vy = Math.abs(pet.vy) * 0.4;
      }

      if (pet.y >= 0) {
        pet.y = 0;
        if (pet.vy > GROUND_BOUNCE_VY) {
          pet.vy = -pet.vy * GROUND_RESTITUTION;
          pet.vx *= 0.55;
          if (!(pet.action === 'pet' && ts < pet.actionEndsAt)) setAction(pet, 'land', ts, 120);
          anyActive = true;
        } else {
          pet.vx = 0;
          pet.vy = 0;
          pet.inFlight = false;
          if (!(pet.action === 'pet' && ts < pet.actionEndsAt)) {
            setAction(pet, 'land', ts, MASCOT_ACTION_META.land.frameMs);
          }
        }
      } else {
        anyActive = true;
      }
      applyTransform(pet, false);
    }

    if (anyActive) {
      physRafId = window.requestAnimationFrame(stepPhysics);
    } else {
      lastPhysTs = 0;
    }
  };

  const ensurePhysics = (): void => {
    if (paused || physRafId !== null) return;
    lastPhysTs = performance.now();
    physRafId = window.requestAnimationFrame(stepPhysics);
  };

  const pickWalkTarget = (pet: PetActor): number => {
    const maxX = getMaxX();
    if (maxX < 24) return pet.x;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = Math.round(randBetween(0, maxX));
      if (Math.abs(candidate - pet.x) < 28) continue;
      let overlaps = false;
      for (const other of actors.values()) {
        if (other !== pet && Math.abs(other.x - candidate) < 70) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) return candidate;
    }
    return Math.round(clamp(pet.x + (pet.x > maxX / 2 ? -80 : 80), 0, maxX));
  };

  const pickAutonomousAction = (pet: PetActor, now: number): void => {
    const maxX = getMaxX();
    const r = Math.random();
    if (r < 0.34 && maxX >= 24) {
      pet.walkTargetX = pickWalkTarget(pet);
      pet.facing = pet.walkTargetX >= pet.x ? 1 : -1;
      setAction(pet, 'walk', now);
      return;
    }
    if (r < 0.46) {
      pet.vy = -380;
      pet.vx = (Math.random() - 0.5) * 90;
      pet.inFlight = true;
      setAction(pet, 'hop', now, 700);
      ensurePhysics();
      return;
    }
    if (r < 0.58) {
      setAction(pet, 'sip', now, 3200);
    } else if (r < 0.70) {
      setAction(pet, 'butterfly', now, 3400);
    } else if (r < 0.82) {
      setAction(pet, 'snack', now, 3000);
    } else if (r < 0.91) {
      setAction(pet, 'mail', now, 3600);
    } else {
      let nearest: PetActor | null = null;
      let best = Infinity;
      for (const other of actors.values()) {
        if (other === pet) continue;
        const d = Math.abs(other.x - pet.x);
        if (d < best) {
          best = d;
          nearest = other;
        }
      }
      if (nearest) pet.facing = nearest.x >= pet.x ? 1 : -1;
      setAction(pet, 'wave', now, 2200);
    }
  };

  const stopTicker = (): void => {
    if (tickTimer !== null) {
      window.clearTimeout(tickTimer);
      tickTimer = null;
    }
  };

  const getTickDelay = (): number => {
    if (mode === 'peek') return TICK_SLEEP_MS;
    for (const pet of actors.values()) {
      if (pet.dragging || pet.inFlight || pet.action !== 'sleep') return TICK_AWAKE_MS;
    }
    return TICK_SLEEP_MS;
  };

  const runTick = (): void => {
    tickTimer = null;
    if (paused || actors.size === 0) return;
    const now = performance.now();
    const dtMs = clamp(now - lastTickTs, 16, 1000);
    lastTickTs = now;
    const maxX = getMaxX();

    for (const pet of actors.values()) {
      const meta = MASCOT_ACTION_META[pet.action];
      pet.frameElapsedMs += dtMs;
      if (pet.frameElapsedMs >= meta.frameMs) {
        pet.frameElapsedMs %= meta.frameMs;
        pet.frameIdx = (pet.frameIdx + 1) % meta.frames;
        applySprite(pet);
      }
      if (pet.dragging || pet.inFlight) continue;

      if (mode === 'peek') {
        pet.y = PEEK_Y_PX;
        setAction(pet, 'peek', now);
        applyTransform(pet, false);
        continue;
      }

      if (pet.y !== 0) {
        pet.y = 0;
        applyTransform(pet, false);
      }

      if (pet.action === 'pet' && now < pet.actionEndsAt) continue;

      if (pet.action === 'land') {
        if (now >= pet.actionEndsAt) {
          setAction(pet, mode === 'work' ? 'work' : mode === 'sleep' ? 'sleep' : 'idle', now);
          pet.nextAutoAt = now + randBetween(5000, 11000);
        }
        continue;
      }

      if (mode === 'work') {
        setAction(pet, 'work', now);
        continue;
      }

      if (mode === 'sleep') {
        if (pet.action === 'yawn' && now >= pet.actionEndsAt) setAction(pet, 'sleep', now);
        else if (pet.action !== 'yawn' && pet.action !== 'sleep') setAction(pet, 'yawn', now, 960);
        continue;
      }

      if (pet.action === 'walk') {
        const target = pet.walkTargetX ?? pet.x;
        const delta = target - pet.x;
        if (Math.abs(delta) <= WALK_STEP_PX) {
          pet.x = clamp(target, 0, maxX);
          setAction(pet, 'idle', now);
          pet.nextAutoAt = now + randBetween(5000, 11000);
          applyTransform(pet, true);
        } else {
          pet.facing = delta > 0 ? 1 : -1;
          pet.x = clamp(pet.x + (delta > 0 ? WALK_STEP_PX : -WALK_STEP_PX), 0, maxX);
          applyTransform(pet, true);
        }
        continue;
      }

      if (pet.action !== 'idle') {
        if (pet.action === 'sleep' || (pet.actionEndsAt > 0 && now >= pet.actionEndsAt)) {
          setAction(pet, 'idle', now);
          pet.nextAutoAt = now + randBetween(5000, 11000);
        }
        continue;
      }

      if (now >= pet.nextAutoAt) {
        pickAutonomousAction(pet, now);
      }
    }

    scheduleTick();
  };

  const scheduleTick = (): void => {
    stopTicker();
    if (paused || actors.size === 0) return;
    tickTimer = window.setTimeout(runTick, getTickDelay());
  };

  const attachListeners = (pet: PetActor): (() => void) => {
    const el = pet.actorEl;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let stageLeft = 0;
    let stageBottom = 0;
    let grabX = 0;
    let grabY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let lastMoveTs = 0;
    let moved = false;

    const onPointerDown = (ev: PointerEvent): void => {
      if (ev.button !== 0 || pointerId !== null || paused || mode === 'peek') return;
      const rect = root.getBoundingClientRect();
      if (rect.width > 0) stageWidth = rect.width;
      stageLeft = rect.left;
      stageBottom = rect.bottom;
      ceilingY = -Math.max(260, stageBottom - MASCOT_FRAME_H);
      pointerId = ev.pointerId;
      startX = ev.clientX;
      startY = ev.clientY;
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      lastMoveTs = performance.now();
      grabX = ev.clientX - (stageLeft + pet.x);
      grabY = ev.clientY - (stageBottom - MASCOT_FRAME_H + pet.y);
      moved = false;
      pet.vx = 0;
      pet.vy = 0;
      pet.walkTargetX = null;
      pet.inFlight = false;
      pet.dragging = true;
      applyTransform(pet, false);
      el.dataset.dragging = '1';
      root.appendChild(el);
      el.setPointerCapture(pointerId);
      onWake();
      scheduleTick();
    };

    const onPointerMove = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= DRAG_THRESHOLD_PX) {
        moved = true;
        setAction(pet, 'dangle', performance.now());
      }
      if (!moved) return;
      const now = performance.now();
      const dtS = Math.max(0.008, (now - lastMoveTs) / 1000);
      const instVx = (ev.clientX - lastClientX) / dtS;
      const instVy = (ev.clientY - lastClientY) / dtS;
      pet.vx = pet.vx * 0.4 + instVx * 0.6;
      pet.vy = pet.vy * 0.4 + instVy * 0.6;
      if (Math.abs(pet.vx) > 40) pet.facing = pet.vx > 0 ? 1 : -1;
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      lastMoveTs = now;
      pet.x = clamp(ev.clientX - stageLeft - grabX, 0, getMaxX());
      pet.y = clamp(ev.clientY - stageBottom + MASCOT_FRAME_H - grabY, ceilingY, 0);
      applyTransform(pet, false);
    };

    const finishDrag = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
      pointerId = null;
      pet.dragging = false;
      delete el.dataset.dragging;
      const now = performance.now();

      if (!moved) {
        setAction(pet, 'pet', now, 1400);
        pet.vy = -340;
        pet.vx = 0;
        pet.inFlight = true;
        ensurePhysics();
        scheduleTick();
        return;
      }

      if (now - lastMoveTs > 90) {
        pet.vx = 0;
        pet.vy = 0;
      } else {
        pet.vx = clamp(pet.vx, -1400, 1400);
        pet.vy = clamp(pet.vy, -1400, 600);
      }
      if (pet.y >= 0 && Math.abs(pet.vy) < 80 && Math.abs(pet.vx) < 60) {
        pet.y = 0;
        pet.vx = 0;
        pet.vy = 0;
        setAction(pet, 'land', now, MASCOT_ACTION_META.land.frameMs);
        applyTransform(pet, false);
      } else {
        pet.inFlight = true;
        setAction(pet, 'dangle', now);
        ensurePhysics();
      }
      scheduleTick();
    };

    const onDblClick = (): void => {
      if (paused || mode === 'peek') return;
      onWake();
      pet.vy = -560;
      pet.vx = (Math.random() - 0.5) * 160;
      pet.inFlight = true;
      setAction(pet, 'hop', performance.now(), 900);
      ensurePhysics();
      scheduleTick();
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', finishDrag);
    el.addEventListener('pointercancel', finishDrag);
    el.addEventListener('dblclick', onDblClick);

    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', finishDrag);
      el.removeEventListener('pointercancel', finishDrag);
      el.removeEventListener('dblclick', onDblClick);
    };
  };

  const placeDefaultPositions = (): void => {
    const list = Array.from(actors.values());
    const maxX = getMaxX();
    for (let i = 0; i < list.length; i += 1) {
      const pet = list[i];
      if (!pet) continue;
      if (!pet.placed) {
        const fromRight = (list.length - 1 - i) * SIBLING_GAP_PX + STAGE_PAD_X;
        pet.x = Math.round(clamp(maxX - fromRight, 0, maxX));
        pet.y = mode === 'peek' ? PEEK_Y_PX : 0;
        pet.placed = true;
      } else {
        pet.x = Math.round(clamp(pet.x, 0, maxX));
      }
      applyTransform(pet, false);
    }
  };

  const createActor = (species: MascotSpecies): PetActor => {
    const actorEl = document.createElement('div');
    actorEl.className = 'sv2-mascot-actor';
    actorEl.dataset.species = species;
    actorEl.title = MASCOT_SPECIES_LABELS[species];
    actorEl.style.position = 'absolute';
    actorEl.style.bottom = '0';
    actorEl.style.left = '0';
    actorEl.style.width = `${MASCOT_FRAME_W}px`;
    actorEl.style.height = `${MASCOT_FRAME_H}px`;
    actorEl.style.overflow = 'visible';
    actorEl.style.marginBottom = '-3px';
    actorEl.style.transformOrigin = 'center bottom';

    const spriteEl = document.createElement('div');
    spriteEl.className = 'sv2-mascot-sprite';
    spriteEl.style.width = `${MASCOT_FRAME_W}px`;
    spriteEl.style.height = `${MASCOT_FRAME_H}px`;
    spriteEl.style.setProperty('--sv2-strip-w', `${MASCOT_FRAME_W}px`);
    spriteEl.style.backgroundSize = `${MASCOT_FRAME_W}px ${MASCOT_FRAME_H}px`;
    spriteEl.style.backgroundRepeat = 'no-repeat';
    spriteEl.style.animation = 'none';
    spriteEl.style.transformOrigin = 'center bottom';
    actorEl.appendChild(spriteEl);

    const now = performance.now();
    const pet: PetActor = {
      species,
      actorEl,
      spriteEl,
      x: 0,
      y: mode === 'peek' ? PEEK_Y_PX : 0,
      vx: 0,
      vy: 0,
      facing: 1,
      action: mode,
      renderedKey: '',
      frameIdx: 0,
      frameElapsedMs: 0,
      actionEndsAt: 0,
      nextAutoAt: now + randBetween(4500, 9500),
      walkTargetX: null,
      dragging: false,
      inFlight: false,
      placed: false,
    };
    applySprite(pet);
    cleanups.set(species, attachListeners(pet));
    return pet;
  };

  const setSpecies = (speciesList: readonly MascotSpecies[]): void => {
    const desired = new Set<MascotSpecies>(speciesList);
    for (const [sp, pet] of actors) {
      if (!desired.has(sp)) {
        cleanups.get(sp)?.();
        cleanups.delete(sp);
        pet.actorEl.remove();
        actors.delete(sp);
      }
    }
    for (const sp of speciesList) {
      let pet = actors.get(sp);
      if (!pet) {
        pet = createActor(sp);
        actors.set(sp, pet);
      }
      if (pet.actorEl.parentElement !== root) root.appendChild(pet.actorEl);
    }
    placeDefaultPositions();
    scheduleTick();
  };

  const setState = (next: MascotState): void => {
    const prev = mode;
    mode = next;
    root.dataset.state = next;
    const now = performance.now();
    for (const pet of actors.values()) {
      if (pet.dragging || pet.inFlight) continue;
      if (next === 'peek') {
        pet.y = PEEK_Y_PX;
        setAction(pet, 'peek', now);
        applyTransform(pet, false);
      } else if (next === 'work') {
        pet.y = 0;
        setAction(pet, 'work', now);
        applyTransform(pet, false);
      } else if (next === 'sleep') {
        pet.y = 0;
        if (prev !== 'sleep') setAction(pet, 'yawn', now, 960);
        else setAction(pet, 'sleep', now);
        applyTransform(pet, false);
      } else if (prev === 'peek' || prev === 'work' || prev === 'sleep') {
        pet.y = 0;
        setAction(pet, 'idle', now);
        pet.nextAutoAt = now + randBetween(4000, 9000);
        applyTransform(pet, false);
      }
    }
    scheduleTick();
  };

  const setStageWidth = (width: number): void => {
    if (!Number.isFinite(width) || width <= 0) return;
    stageWidth = width;
    placeDefaultPositions();
  };

  const setPaused = (nextPaused: boolean): void => {
    if (paused === nextPaused) return;
    paused = nextPaused;
    if (paused) {
      root.dataset.slateV2Paused = '1';
      stopTicker();
      stopPhysics();
      const now = performance.now();
      for (const pet of actors.values()) {
        if (pet.inFlight) {
          pet.inFlight = false;
          pet.vx = 0;
          pet.vy = 0;
          pet.y = mode === 'peek' ? PEEK_Y_PX : 0;
          setAction(pet, mode, now);
          applyTransform(pet, false);
        }
      }
    } else {
      delete root.dataset.slateV2Paused;
      lastTickTs = performance.now();
      scheduleTick();
    }
  };

  const triggerReaction = (kind: MascotReactionKind): void => {
    if (paused || mode === 'peek' || mode === 'work' || mode === 'sleep' || actors.size === 0) return;
    const eligible: PetActor[] = [];
    for (const pet of actors.values()) {
      if (pet.dragging || pet.inFlight) continue;
      if (
        pet.action === 'work' ||
        pet.action === 'pet' ||
        pet.action === 'dangle' ||
        pet.action === 'land'
      ) {
        continue;
      }
      eligible.push(pet);
    }
    if (eligible.length === 0) return;
    const pet = eligible[Math.floor(Math.random() * eligible.length)];
    if (!pet) return;
    const now = performance.now();
    if (kind === 'files') {
      setAction(pet, 'mail', now, 2800);
    } else if (kind === 'complete') {
      if (Math.random() < 0.5) {
        setAction(pet, 'wave', now, 2200);
      } else {
        pet.vy = -380;
        pet.vx = (Math.random() - 0.5) * 90;
        pet.inFlight = true;
        setAction(pet, 'hop', now, 700);
        ensurePhysics();
      }
    } else if (kind === 'error') {
      if (Math.random() < 0.5) {
        setAction(pet, 'peek', now, 1300);
      } else {
        setAction(pet, 'yawn', now, 960);
      }
    } else {
      setAction(pet, 'sip', now, 2800);
    }
    scheduleTick();
  };

  const destroy = (): void => {
    stopTicker();
    stopPhysics();
    for (const cleanup of cleanups.values()) cleanup();
    cleanups.clear();
    for (const pet of actors.values()) pet.actorEl.remove();
    actors.clear();
    root.remove();
  };

  return { root, setSpecies, setState, setStageWidth, setPaused, triggerReaction, destroy };
}
