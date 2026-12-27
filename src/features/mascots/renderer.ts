import type { MascotSpecies } from '../../shared/config';
import { clamp } from '../../shared/math';
import {
  CANVAS_H,
  CANVAS_W,
  MASCOT_SPECIES_LABELS,
  OX,
  OY,
  PX,
  composePoseLayers,
  computeLayersSignature,
  drawFxParticle,
  getPalette,
  renderPixelLayers,
  type FxParticleKind,
  type MascotBlinkStage,
  type MascotPoseKey,
  type MascotState,
} from './atlas';

export type MascotReactionKind = 'files' | 'complete' | 'error' | 'warn';

export interface MascotStageController {
  readonly root: HTMLDivElement;
  setSpecies(species: readonly MascotSpecies[]): void;
  setState(state: MascotState): void;
  setStageWidth(width: number): void;
  setStageBounds(width: number, minSafeX?: number): void;
  setPaused(paused: boolean): void;
  triggerReaction(kind: MascotReactionKind): void;
  destroy(): void;
}

type SeqStep = readonly [
  pose: MascotPoseKey,
  ticks: number,
  sqW: number,
  sqH: number,
  liftPx: number,
];

interface FxParticle {
  k: FxParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  sa: number;
  sf: number;
  ph: number;
  age: number;
  max: number;
  ci: number;
  fl: boolean;
  af: boolean;
}

type FlightSample = readonly [
  step: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  rot: number,
  bnc: number,
];

interface ActiveFlight {
  readonly gen: number;
  readonly t0: number;
  readonly steps: number;
  readonly samples: readonly FlightSample[];
  readonly pos: Animation;
  readonly rot: Animation;
}

type DragSample = [x: number, y: number, t: number];

interface SimState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bnc: number;
  dir: 1 | -1;
}

interface PetActor extends SimState {
  readonly sp: MascotSpecies;
  readonly el: HTMLDivElement;
  readonly cv: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  rot: number;
  mir: boolean;
  pose: MascotPoseKey;
  cp: MascotPoseKey | null;
  cTick: number;
  cEnd: number;
  cRot: number;
  cArg: number | null;
  sym: string | null;
  symEnd: number;
  seq: readonly SeqStep[] | null;
  seqTick: number;
  walkX: number | null;
  autoAt: number;
  ph: number;
  bkAt: number;
  bk2: boolean;
  bkNext: number;
  brAt: number;
  brNext: number;
  twAt: number;
  twLen: number;
  twSide: 'L' | 'R';
  twNext: number;
  snAt: number;
  snSide: 'L' | 'R';
  snNext: number;
  glDir: -1 | 0 | 1;
  glEnd: number;
  gl2: boolean;
  glNext: number;
  pokes: number;
  pokeAt: number;
  on: MascotSpecies | null;
  sx: number;
  sy: number;
  sAt: number;
  ny: number;
  nAt: number;
  bRot: number;
  px: number;
  noSnap: boolean;
  drag: boolean;
  fly: boolean;
  fl: ActiveFlight | null;
  placed: boolean;
  abort: (() => void) | null;
  fSig: string;
  rSig: string;
  dx: number;
  dy: number;
  dr: number;
  ds: boolean;
}

interface SeparationBody {
  readonly pet: PetActor;
  cx: number;
  readonly hw: number;
  readonly lk: boolean;
}

interface ClipOpts {
  sym?: string | null;
  symMs?: number;
  mir?: boolean;
  dir?: 1 | -1;
  rot?: number;
  arg?: number | null;
}

const TICK_AWAKE_MS = 160;
const TICK_SLEEP_MS = 650;
const GRAVITY_PX_S2 = 1900;
const WALL_RESTITUTION = 0.55;
const CEILING_RESTITUTION = 0.4;
const GROUND_BOUNCE_VY = 520;
const GROUND_RESTITUTION = 0.28;
const FLIGHT_STEP_S = 1 / 60;
const FLIGHT_MAX_STEPS = 192;
const FLIGHT_AIR_DRAG = 0.985;
const DRAG_THRESHOLD_PX = 5;
const DRAG_WINDOW_MS = 65;
const DRAG_MAX_SAMPLES = 6;
const STALE_VEL_GUARD_MS = 90;
const WALK_STEP_PX = 7;
const PEEK_Y_PX = 2;
const FX_CANVAS_H = 164;
const FX_MAX_PARTICLES = 36;
const FX_MAX_AGE_CAP_S = 1.55;
const STACK_STEP_H = 26;
const STACK_SNAP_DX = 38;
const STACK_SETTLE_MS = 140;
const ACTOR_CENTER_OFFSET_X = (OX + 8) * PX;
const ACTOR_ANCHOR_Y = (OY + 10) * PX;
const ACTOR_SEP_HALF_W = 29;
const ACTOR_SEP_GAP = 6;
const MIN_SIBLING_DIST_PX = ACTOR_SEP_HALF_W * 2 + ACTOR_SEP_GAP;
const RIGHT_SPAWN_FIRST_OFFSET = 104;
const RIGHT_SPAWN_STEP = 68;
const MIN_VALID_STAGE_WIDTH = 140;

const BLINK_SINGLE: readonly MascotBlinkStage[] = ['half', 'closed', 'half'];
const BLINK_DOUBLE: readonly MascotBlinkStage[] = ['half', 'closed', 'half', 'closed', 'half'];
const MIRROR_WHEN_LEFT_POSES = new Set<MascotPoseKey>([
  'wave',
  'salute',
  'highFive',
  'sip',
  'feedCoffee',
  'nightSip',
  'snack',
  'feedDonut',
  'polish',
]);

const BOUNCE_FLAT_STEPS: readonly SeqStep[] = [['flat', 1, 2, -1, 0]];

const LAND_LIGHT_STEPS: readonly SeqStep[] = [
  ['flat', 1, 2, -1, 0],
  ['idle', 1, -1, 1, 0],
  ['idle', 1, 1, -1, 0],
];

const CARRIER_CUSHION_STEPS: readonly SeqStep[] = [
  ['squash', 1, 2, -1, 0],
  ['squash', 1, 1, 0, 0],
];

const LAND_HEAVY_STEPS: readonly SeqStep[] = [
  ['flat', 2, 2, -1, 0],
  ['squash', 1, 2, -1, 0],
  ['idle', 1, -2, 1, -PX],
  ['idle', 1, 1, -1, 0],
];

const HOP_SEQ_STEPS: readonly SeqStep[] = [
  ['squash', 1, 2, -1, 0],
  ['spinHop', 1, -1, 1, -2 * PX],
  ['spinHop', 1, 0, 0, -4 * PX],
  ['spinHop', 1, 0, 0, -3 * PX],
  ['idle', 1, 2, -1, 0],
];

const round2 = (n: number): number => Math.round(n * 100) / 100;
const tiltFromVx = (vx: number): number => clamp(-vx * 0.014, -14, 14);

function randBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function ticksBetween(minMs: number, maxMs: number): number {
  return Math.max(1, Math.round(randBetween(minMs, maxMs) / TICK_AWAKE_MS));
}

function readDpr(): number {
  return typeof window === 'undefined' ? 1 : clamp(Math.ceil(window.devicePixelRatio || 1), 1, 2);
}

function isDocHidden(): boolean {
  return typeof document !== 'undefined' && Boolean(document.hidden);
}

function isLateNightHour(): boolean {
  const h = new Date().getHours();
  return h >= 23 || h < 5;
}

function resolveGroundSeparation(
  bodies: SeparationBody[],
  stageMinCx: number,
  stageMaxCx: number,
  minGap: number,
): void {
  if (bodies.length === 0) return;
  if (bodies.length === 1) {
    const single = bodies[0];
    if (single && !single.lk) single.cx = clamp(single.cx, stageMinCx, stageMaxCx);
    return;
  }

  const span = Math.max(0, stageMaxCx - stageMinCx);
  const pairBodies = (bodies.length - 1) * (ACTOR_SEP_HALF_W * 2);
  const maxFeasibleGap = Math.max(-ACTOR_SEP_HALF_W, (span - pairBodies) / (bodies.length - 1));
  const effGap = Math.min(minGap, maxFeasibleGap);

  const ordered = [...bodies].sort((a, b) => a.cx - b.cx);
  for (const item of ordered) {
    if (!item.lk) item.cx = clamp(item.cx, stageMinCx, stageMaxCx);
  }

  for (let iter = 0; iter < 6; iter += 1) {
    let moved = false;
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const left = ordered[i];
      const right = ordered[i + 1];
      if (!left || !right) continue;
      const req = left.hw + right.hw + effGap;
      const dist = right.cx - left.cx;
      if (dist >= req - 0.05) continue;
      const overlap = req - dist;
      moved = true;
      if (left.lk && right.lk) continue;
      if (left.lk) {
        right.cx = clamp(right.cx + overlap, stageMinCx, stageMaxCx);
      } else if (right.lk) {
        left.cx = clamp(left.cx - overlap, stageMinCx, stageMaxCx);
      } else {
        const leftRoom = Math.max(0, left.cx - stageMinCx);
        const rightRoom = Math.max(0, stageMaxCx - right.cx);
        const totalRoom = leftRoom + rightRoom;
        const wRight = totalRoom > 1 ? rightRoom / totalRoom : 0.5;
        left.cx = clamp(left.cx - overlap * (1 - wRight), stageMinCx, stageMaxCx);
        right.cx = clamp(right.cx + overlap * wRight, stageMinCx, stageMaxCx);
      }
    }
    if (!moved) break;
  }
}

export function createMascotStage(
  onWake: () => void,
  initialWidth = 640,
  initialMinSafeX = 0,
): MascotStageController {
  const root = document.createElement('div');
  root.className = 'sv2-mascot-stage';
  root.setAttribute('aria-hidden', 'true');
  root.dataset.state = 'idle';

  const fxCanvas = document.createElement('canvas');
  fxCanvas.className = 'sv2-mascot-fx';
  Object.assign(fxCanvas.style, {
    position: 'absolute',
    left: '0',
    bottom: '0',
    pointerEvents: 'none',
    imageRendering: 'pixelated',
  });
  let fxCtx: CanvasRenderingContext2D | null = null;
  let fxReleased = false;

  const releaseFxCanvas = (): void => {
    if (fxReleased && fxCanvas.width === 0 && fxCanvas.height === 0) return;
    fxCanvas.width = 0;
    fxCanvas.height = 0;
    Object.assign(fxCanvas.style, { width: '0px', height: '0px', display: 'none' });
    fxReleased = true;
  };

  releaseFxCanvas();
  root.appendChild(fxCanvas);

  const actors = new Map<MascotSpecies, PetActor>();
  const cleanups = new Map<MascotSpecies, () => void>();
  const particles: FxParticle[] = [];

  let dpr = readDpr();
  let mode: MascotState = 'idle';
  let paused = false;
  let hasValidLayout = Number.isFinite(initialWidth) && initialWidth >= MIN_VALID_STAGE_WIDTH;
  let stageWidth = hasValidLayout ? initialWidth : 640;
  let minSafeX = Math.max(0, Math.round(initialMinSafeX));
  let ceilingY = -320;
  let tickIdx = 0;
  let tickTimer: number | null = null;
  let activeRafId: number | null = null;
  let lastRafTs = 0;
  let dragRenderDirty = false;
  let lastSocialAt = 0;
  let nextFlightGen = 0;

  const scheduleNextAuto = (pet: PetActor, now: number, minMs = 5000, maxMs = 11000): void => {
    pet.autoAt = now + randBetween(minMs, maxMs);
  };

  const clearStackLink = (pet: PetActor): void => {
    pet.on = null;
    delete pet.el.dataset.stacked;
  };

  const resetMotionState = (pet: PetActor): void => {
    pet.sAt = 0;
    pet.sx = 0;
    pet.sy = 0;
    pet.nAt = 0;
    pet.ny = 0;
    pet.bRot = 0;
    pet.noSnap = false;
  };

  const resetActorPhysics = (pet: PetActor): void => {
    pet.vx = 0;
    pet.vy = 0;
    pet.rot = 0;
    pet.bnc = 0;
    pet.fly = false;
    pet.noSnap = false;
  };

  const getBoundsX = (): readonly [minX: number, maxX: number] => {
    const rawMax = Math.max(0, Math.round(stageWidth - CANVAS_W));
    return [Math.min(rawMax, Math.max(0, minSafeX)), rawMax];
  };

  const clampActorX = (x: number): number => {
    const [minX, maxX] = getBoundsX();
    return clamp(x, minX, maxX);
  };

  const getActorCx = (pet: PetActor): number => pet.x + ACTOR_CENTER_OFFSET_X;

  const findDirectRider = (holderSp: MascotSpecies): PetActor | null => {
    for (const pet of actors.values()) {
      if (pet.on === holderSp) return pet;
    }
    return null;
  };

  const getTowerRoot = (sp: MascotSpecies): PetActor | null => {
    let cur = actors.get(sp) ?? null;
    if (!cur) return null;
    const seen = new Set<MascotSpecies>([sp]);
    while (cur.on !== null && !seen.has(cur.on)) {
      const base = actors.get(cur.on);
      if (!base) break;
      seen.add(base.sp);
      cur = base;
    }
    return cur;
  };

  const getTowerMembers = (sp: MascotSpecies): PetActor[] => {
    const rootPet = getTowerRoot(sp);
    if (!rootPet) return [];
    const chain: PetActor[] = [rootPet];
    const seen = new Set<MascotSpecies>([rootPet.sp]);
    let curSp = rootPet.sp;
    while (chain.length < 3) {
      const next = findDirectRider(curSp);
      if (!next || seen.has(next.sp)) break;
      seen.add(next.sp);
      chain.push(next);
      curSp = next.sp;
    }
    return chain;
  };

  const getStackTop = (sp: MascotSpecies): PetActor | null => {
    const chain = getTowerMembers(sp);
    return chain.length > 0 ? (chain[chain.length - 1] ?? null) : (actors.get(sp) ?? null);
  };

  const computeWorldFootY = (pet: PetActor): number => {
    if (pet.on === null) return pet.y;
    const seen = new Set<MascotSpecies>([pet.sp]);
    let cur: PetActor = pet;
    let depth = 0;
    while (cur.on !== null && !seen.has(cur.on) && depth < 3) {
      const base = actors.get(cur.on);
      if (!base) break;
      seen.add(cur.on);
      depth += 1;
      cur = base;
    }
    return cur.y - depth * STACK_STEP_H;
  };

  const isAfterHolderBeforeFx = (holderEl: HTMLElement, riderEl: HTMLElement): boolean => {
    let cur = holderEl.nextElementSibling;
    while (cur !== null && cur !== fxCanvas) {
      if (cur === riderEl) return true;
      cur = cur.nextElementSibling;
    }
    return false;
  };

  const isSmoothWalking = (pet: PetActor): boolean => {
    if (pet.drag || pet.fly) return false;
    const rootPet = pet.on !== null ? getTowerRoot(pet.sp) : pet;
    return rootPet !== null && !rootPet.drag && !rootPet.fly && rootPet.cp === 'walk';
  };

  const syncDprIfNeeded = (): void => {
    const nextDpr = readDpr();
    if (nextDpr === dpr) return;
    dpr = nextDpr;
    for (const pet of actors.values()) {
      pet.cv.width = Math.round(CANVAS_W * dpr);
      pet.cv.height = Math.round(CANVAS_H * dpr);
      pet.fSig = '';
      pet.rSig = '';
    }
  };

  const activeSeqStep = (pet: PetActor): SeqStep | null => {
    if (!pet.seq) return null;
    let rem = Math.max(0, tickIdx - pet.seqTick);
    for (const st of pet.seq) {
      if (rem < st[1]) return st;
      rem -= st[1];
    }
    pet.seq = null;
    return null;
  };

  const startSeq = (pet: PetActor, steps: readonly SeqStep[]): void => {
    pet.seq = steps;
    pet.seqTick = tickIdx;
  };

  const startClip = (
    pet: PetActor,
    pose: MascotPoseKey,
    now: number,
    durationMs: number,
    opts?: ClipOpts,
  ): void => {
    pet.cp = pose;
    pet.cTick = tickIdx;
    pet.cEnd = durationMs > 0 ? now + durationMs : 0;
    pet.cRot = opts?.rot ?? 0;
    pet.cArg = opts?.arg ?? null;
    if (opts?.dir !== undefined) pet.dir = opts.dir;
    pet.mir = opts?.mir ?? (pet.dir < 0 && MIRROR_WHEN_LEFT_POSES.has(pose));
    if (pose !== 'walk') pet.walkX = null;
    if (opts?.sym) {
      pet.sym = opts.sym;
      pet.symEnd = now + (opts.symMs ?? durationMs);
    }
  };

  const clearClip = (pet: PetActor): void => {
    pet.cp = null;
    pet.cEnd = 0;
    pet.cRot = 0;
    pet.cArg = null;
    pet.mir = false;
  };

  const resolvePose = (pet: PetActor, now: number): MascotPoseKey => {
    if (pet.drag) return 'dangle';
    const st = activeSeqStep(pet);
    if (st) return st[0];
    if (pet.fly && (pet.fl !== null || pet.y < -2)) {
      if (pet.cp === 'spinHop' || pet.cp === 'pet' || pet.cp === 'happy') return pet.cp;
      return 'dangle';
    }
    if (mode === 'peek') return 'peek';
    if (pet.cp && (pet.cEnd === 0 || now < pet.cEnd)) return pet.cp;
    if (pet.cp && pet.cEnd > 0 && now >= pet.cEnd) clearClip(pet);
    if (mode === 'work') return 'write';
    if (mode === 'sleep') return 'sleep';
    return pet.pose;
  };

  const resolveDozeSym = (pet: PetActor): string => {
    if (isLateNightHour()) {
      return (tickIdx + pet.ph) % 10 < 5 ? 'sleepBubble0' : 'sleepBubble1';
    }
    const ph = (tickIdx + pet.ph) % 12;
    return ph < 3 ? 'dozeZ0' : ph < 6 ? 'dozeZ1' : ph < 9 ? 'dozeZ2' : 'dozeZ1';
  };

  const renderActorCanvas = (pet: PetActor, now: number): void => {
    if (!pet.ctx) {
      pet.ctx = pet.cv.getContext('2d');
      if (!pet.ctx) return;
    }
    let poseKey = resolvePose(pet, now);
    if (pet.on !== null && poseKey === 'idle' && Math.abs(pet.bRot) > 1.5) {
      poseKey = 'balance';
    }
    const st = activeSeqStep(pet);

    if (tickIdx >= pet.bkNext) {
      pet.bkAt = tickIdx;
      pet.bk2 = Math.random() < 0.16;
      pet.bkNext = tickIdx + ticksBetween(2400, 5800) + (pet.bk2 ? 5 : 3);
    }
    const bk = tickIdx - pet.bkAt;
    const bSeq = pet.bk2 ? BLINK_DOUBLE : BLINK_SINGLE;
    const blinkStage: MascotBlinkStage = bk >= 0 && bk < bSeq.length ? (bSeq[bk] ?? null) : null;

    let breath = false;
    let earTwitch: 'L' | 'R' | null = null;
    let clawSnap: 'L' | 'R' | null = null;
    let glance: -1 | 0 | 1 = 0;

    if (poseKey === 'idle' && pet.seq === null && !pet.drag && !pet.fly) {
      if (tickIdx >= pet.brNext) {
        pet.brAt = tickIdx;
        pet.brNext = tickIdx + ticksBetween(2800, 4200);
      }
      const brk = tickIdx - pet.brAt;
      breath = brk >= 0 && brk < 2;

      if (pet.sp === 'k' || pet.sp === 'w') {
        if (tickIdx >= pet.twNext) {
          pet.twAt = tickIdx;
          pet.twLen = Math.random() < 0.5 ? 1 : 2;
          pet.twSide = Math.random() < 0.5 ? 'L' : 'R';
          pet.twNext = tickIdx + ticksBetween(5800, 9800);
        }
        const tk = tickIdx - pet.twAt;
        if (tk >= 0 && tk < pet.twLen) earTwitch = pet.twSide;
      }

      if (pet.sp === 'c' || pet.sp === 'w') {
        if (tickIdx >= pet.snNext) {
          pet.snAt = tickIdx;
          pet.snSide = Math.random() < 0.5 ? 'L' : 'R';
          pet.snNext = tickIdx + ticksBetween(7500, 11800);
        }
        const sk = tickIdx - pet.snAt;
        if (sk >= 0 && sk < 3 && sk % 2 === 0) clawSnap = pet.snSide;
      }

      if (pet.glDir === 0 && now >= pet.glNext) {
        pet.glDir = Math.random() < 0.5 ? -1 : 1;
        pet.glEnd = now + randBetween(650, 1750);
        pet.gl2 = Math.random() < 0.3;
      } else if (pet.glDir !== 0 && now >= pet.glEnd) {
        if (pet.gl2) {
          pet.glDir = pet.glDir < 0 ? 1 : -1;
          pet.glEnd = now + randBetween(520, 1300);
          pet.gl2 = false;
        } else {
          pet.glDir = 0;
          pet.glNext = now + randBetween(4000, 8800);
        }
      }
      glance = pet.glDir;
    }

    const hasRider = findDirectRider(pet.sp) !== null;
    const effectivePose: MascotPoseKey = hasRider && poseKey === 'idle' ? 'squash' : poseKey;

    const activeSym =
      pet.sym && now < pet.symEnd
        ? pet.sym
        : effectivePose === 'sleep'
          ? resolveDozeSym(pet)
          : effectivePose === 'loaf' && tickIdx % 10 < 4
            ? 'z1'
            : null;

    const sqW = st ? st[2] : 0;
    let sqH = st ? st[3] : 0;
    if (!st && hasRider && poseKey !== 'idle' && effectivePose !== 'peek') {
      sqH = -1;
    }
    const sulkLift = effectivePose === 'sulk' && tickIdx % 4 >= 2 ? -PX : 0;
    const tyPx = (st ? st[4] : 0) + sulkLift;
    const dir: 'left' | 'right' = pet.dir < 0 ? 'left' : 'right';
    const eyeScan: -1 | 0 | 1 = effectivePose === 'walk' ? (pet.dir < 0 ? -1 : 1) : glance;
    const mirror =
      effectivePose === 'sulk'
        ? true
        : pet.mir || (pet.dir < 0 && MIRROR_WHEN_LEFT_POSES.has(effectivePose));

    const cw = pet.cv.width;
    const ch = pet.cv.height;
    const clipTick = Math.max(0, tickIdx - pet.cTick);
    const fastSig = `${effectivePose}|${tickIdx}|${clipTick}|${activeSym ?? ''}|${blinkStage ?? ''}|${breath ? 1 : 0}|${earTwitch ?? ''}|${clawSnap ?? ''}|${pet.cArg ?? ''}|${eyeScan}|${pet.dir}|${mirror ? 1 : 0}|${sqW}|${sqH}|${tyPx}|${cw}x${ch}`;
    if (pet.fSig === fastSig && pet.rSig !== '') return;
    pet.fSig = fastSig;

    const layers = composePoseLayers(pet.sp, effectivePose, tickIdx, {
      clipTick,
      sym: activeSym,
      blinkStage,
      breath,
      earTwitch,
      clawSnap,
      clipParam: pet.cArg,
      eyeScan,
      dir,
    });

    const sig = `${pet.sp}|${effectivePose}|${computeLayersSignature(layers)}|${pet.dir}|${mirror ? 1 : 0}|${sqW}|${sqH}|${tyPx}|${blinkStage ?? ''}|${cw}x${ch}`;
    if (pet.rSig === sig) return;

    pet.rSig = sig;
    pet.el.dataset.action = effectivePose;
    renderPixelLayers(pet.ctx, CANVAS_W, CANVAS_H, dpr, OX, OY, PX, getPalette(pet.sp), layers, {
      mirror,
      tyPx,
      sqW,
      sqH,
      clipBottomY: effectivePose === 'peek' ? ACTOR_ANCHOR_Y : undefined,
    });
  };

  const applyActorDomTransform = (pet: PetActor, smoothWalk: boolean, now: number): void => {
    if (pet.fl !== null) return;
    let sDx = 0;
    let sDy = 0;
    let sActive = false;
    if (pet.sAt > 0) {
      const elapsed = now - pet.sAt;
      if (elapsed >= STACK_SETTLE_MS) {
        pet.sAt = 0;
        pet.sx = 0;
        pet.sy = 0;
      } else {
        const t = clamp(elapsed / STACK_SETTLE_MS, 0, 1);
        const inv = 1 - t;
        sDx = pet.sx * inv * inv * inv;
        sDy = pet.sy * inv * inv + Math.sin(Math.PI * t) * (pet.sy <= 2 ? 3 : -2);
        sActive = true;
      }
    }

    let nod = 0;
    if (pet.nAt > 0) {
      const elapsed = now - pet.nAt;
      if (elapsed >= STACK_SETTLE_MS) {
        pet.nAt = 0;
        pet.ny = 0;
      } else {
        nod = Math.sin(Math.PI * clamp(elapsed / STACK_SETTLE_MS, 0, 1)) * pet.ny;
      }
    }

    const direct = pet.drag || pet.fly || sActive || pet.nAt > 0 || !smoothWalk;
    const nextSmooth = !direct;
    if (pet.ds !== nextSmooth) {
      pet.ds = nextSmooth;
      pet.el.style.transition = nextSmooth ? `transform ${TICK_AWAKE_MS}ms linear` : 'none';
    }
    const xVis = pet.x + sDx;
    const yBase = mode === 'peek' && !pet.drag ? PEEK_Y_PX : pet.y + sDy + nod;
    const tx = direct ? round2(xVis) : Math.round(xVis);
    const ty = direct ? round2(yBase) : Math.round(yBase);
    if (pet.dx !== tx || pet.dy !== ty) {
      pet.dx = tx;
      pet.dy = ty;
      pet.el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    }
    const rawRot =
      pet.drag || pet.fly
        ? pet.rot
        : now < pet.cEnd && pet.cRot !== 0
          ? pet.cRot
          : pet.on !== null
            ? pet.bRot
            : 0;
    const rot = Math.abs(rawRot) < 0.1 ? 0 : Math.round(rawRot * 10) / 10;
    if (pet.dr !== rot) {
      pet.dr = rot;
      pet.cv.style.transform = rot !== 0 ? `rotate(${rot}deg)` : '';
    }
  };

  const syncAllStackedFollowers = (now: number, smoothWalk = false): void => {
    for (const pet of actors.values()) {
      if (pet.on === null && pet.el.dataset.stacked !== undefined) {
        delete pet.el.dataset.stacked;
      }
    }
    for (const rootPet of actors.values()) {
      if (rootPet.on !== null || rootPet.drag || rootPet.fly) continue;
      const chain = getTowerMembers(rootPet.sp);
      if (chain.length < 2) continue;
      const smooth = smoothWalk || rootPet.cp === 'walk';
      for (let i = 1; i < chain.length; i += 1) {
        const rider = chain[i];
        const holder = chain[i - 1];
        if (!rider || !holder || rider.drag) continue;
        rider.x = rootPet.x;
        rider.y = rootPet.y - i * STACK_STEP_H;
        resetActorPhysics(rider);
        rider.walkX = null;
        if (!isAfterHolderBeforeFx(holder.el, rider.el)) {
          root.insertBefore(rider.el, fxCanvas);
        }
        if (rider.el.dataset.stacked !== '1') {
          rider.el.dataset.stacked = '1';
        }
        applyActorDomTransform(rider, smooth, now);
      }
    }
  };

  const enforceGroundSeparation = (lockedPet: PetActor | null = null, smooth = false): void => {
    const [minX, maxX] = getBoundsX();
    const minCx = minX + ACTOR_CENTER_OFFSET_X;
    const maxCx = maxX + ACTOR_CENTER_OFFSET_X;
    const bodies: SeparationBody[] = [];
    for (const pet of actors.values()) {
      if (pet.on !== null || pet.drag || pet.fly || pet.y < -2) continue;
      bodies.push({
        pet,
        cx: getActorCx(pet),
        hw: ACTOR_SEP_HALF_W,
        lk: pet === lockedPet,
      });
    }
    const now = performance.now();
    if (bodies.length >= 1) {
      resolveGroundSeparation(bodies, minCx, maxCx, ACTOR_SEP_GAP);
      for (const b of bodies) {
        if (b.lk) continue;
        const nextX = clampActorX(Math.round(b.cx - ACTOR_CENTER_OFFSET_X));
        if (Math.abs(nextX - b.pet.x) >= 0.5) {
          b.pet.x = nextX;
          applyActorDomTransform(b.pet, smooth, now);
        }
      }
    }
    syncAllStackedFollowers(now, smooth);
  };

  const renderAllActors = (now: number): void => {
    if (actors.size === 0) return;
    const inactive = paused || isDocHidden();
    let needsPaint = false;
    for (const pet of actors.values()) {
      if (!inactive || pet.rSig === '') {
        needsPaint = true;
        break;
      }
    }
    if (!needsPaint) return;
    syncDprIfNeeded();
    syncAllStackedFollowers(now, false);
    for (const pet of actors.values()) {
      if (inactive && pet.rSig !== '') continue;
      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, isSmoothWalking(pet), now);
    }
  };

  const emitParticle = (
    k: FxParticleKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    g: number,
    max: number,
    ci = 0,
    sa = 0,
    sf = 0,
    ph = 0,
    af = true,
    fl = false,
  ): void => {
    if (paused || isDocHidden() || mode === 'peek') return;
    if (particles.length >= FX_MAX_PARTICLES) particles.shift();
    particles.push({
      k,
      x,
      y,
      vx,
      vy,
      g,
      sa,
      sf,
      ph,
      age: 0,
      max: Math.min(max, FX_MAX_AGE_CAP_S),
      ci,
      fl,
      af,
    });
    ensureActiveRaf();
  };

  const spawnHearts = (pet: PetActor, count = 4): void => {
    const baseCx = getActorCx(pet);
    const baseY = FX_CANVAS_H - 54 + pet.y;
    for (let i = 0; i < count; i += 1) {
      emitParticle(
        i % 2 === 0 ? 'heart' : 'miniHeart',
        baseCx - 10 + (i - (count - 1) / 2) * 11 + randBetween(-3, 3),
        baseY - i * 4 + randBetween(-3, 2),
        randBetween(-6, 6),
        -randBetween(26, 42),
        -4,
        randBetween(0.95, 1.4),
        i,
        randBetween(5, 10),
        randBetween(5.5, 8),
        randBetween(0, Math.PI * 2),
      );
    }
  };

  const spawnSparks = (pet: PetActor, count = 7, gentle = false): void => {
    const baseCx = getActorCx(pet);
    const baseY = FX_CANVAS_H - 46 + pet.y;
    for (let i = 0; i < count; i += 1) {
      const angle = gentle
        ? -Math.PI * randBetween(0.22, 0.78)
        : (i / Math.max(1, count)) * Math.PI * 2 + randBetween(-0.2, 0.2);
      const speed = gentle ? randBetween(24, 52) : randBetween(55, 115);
      emitParticle(
        i % 3 === 0 ? 'sparkPlus' : 'sparkDot',
        baseCx + randBetween(-8, 8),
        baseY + randBetween(-8, 4),
        Math.cos(angle) * speed,
        Math.sin(angle) * speed - (gentle ? 24 : 42),
        165,
        gentle ? randBetween(0.55, 0.85) : randBetween(0.7, 1.15),
        i,
      );
    }
  };

  const spawnCoffeeSteam = (pet: PetActor): void => {
    const baseCx = getActorCx(pet) + (pet.dir < 0 ? -16 : 16);
    const baseY = FX_CANVAS_H - 46 + pet.y;
    for (let i = 0; i < 3; i += 1) {
      emitParticle(
        i % 2 === 0 ? 'steam0' : 'steam1',
        baseCx + (i - 1) * 4,
        baseY - i * 6,
        randBetween(-3, 3),
        -randBetween(16, 24),
        -2,
        randBetween(1.0, 1.45),
        i,
        randBetween(3, 6),
        randBetween(4, 6),
        i * 1.4,
      );
    }
  };

  const spawnFlutterButterfly = (pet: PetActor): void => {
    emitParticle(
      'bfUp',
      getActorCx(pet) + (pet.dir < 0 ? -18 : 14),
      FX_CANVAS_H - 58 + pet.y,
      pet.dir < 0 ? 12 : -10,
      -10,
      4,
      1.5,
      pet.sp === 'k' ? 1 : 0,
      14,
      6.5,
      randBetween(0, Math.PI),
      false,
      true,
    );
  };

  const stepAndPaintFx = (dtS: number): boolean => {
    if (particles.length === 0) {
      releaseFxCanvas();
      return false;
    }
    fxReleased = false;
    const wCss = Math.max(160, Math.round(stageWidth));
    const tw = Math.round(wCss * dpr);
    const th = Math.round(FX_CANVAS_H * dpr);
    if (fxCanvas.style.display === 'none') fxCanvas.style.display = 'block';
    if (fxCanvas.width !== tw || fxCanvas.height !== th) {
      fxCanvas.width = tw;
      fxCanvas.height = th;
      fxCanvas.style.width = `${wCss}px`;
      fxCanvas.style.height = `${FX_CANVAS_H}px`;
    }
    if (!fxCtx) fxCtx = fxCanvas.getContext('2d');
    if (!fxCtx) {
      particles.length = 0;
      releaseFxCanvas();
      return false;
    }
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxCtx.clearRect(0, 0, wCss, FX_CANVAS_H);
    fxCtx.imageSmoothingEnabled = false;

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      if (!p) continue;
      p.age += dtS;
      if (p.age >= p.max) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.g * dtS;
      p.x += p.vx * dtS;
      p.y += p.vy * dtS;
      const swayX = p.sa !== 0 ? Math.sin(p.age * p.sf + p.ph) * p.sa : 0;
      const swayY = p.fl ? Math.cos(p.age * 9 + p.ph) * 5 : 0;
      const drawKind: FxParticleKind = p.fl
        ? Math.floor(p.age * 10) % 2 === 0
          ? 'bfUp'
          : 'bfDn'
        : p.k;
      const lifeLeft = 1 - p.age / p.max;
      fxCtx.globalAlpha = p.af && lifeLeft < 0.35 ? clamp(lifeLeft / 0.35, 0.15, 1) : 1;
      drawFxParticle(fxCtx, drawKind, p.x + swayX, p.y + swayY, p.ci, PX);
    }
    fxCtx.globalAlpha = 1;

    if (particles.length === 0) {
      releaseFxCanvas();
      return false;
    }
    return true;
  };

  const integrateFlightStep = (
    st: SimState,
    dt: number,
    airDrag: number,
    minX: number,
    maxX: number,
  ): boolean => {
    let bounced = false;
    st.vy += GRAVITY_PX_S2 * dt;
    st.vx *= airDrag;
    st.x += st.vx * dt;
    st.y += st.vy * dt;

    if (st.x < minX) {
      st.x = minX;
      st.vx = Math.abs(st.vx) * WALL_RESTITUTION;
      st.dir = 1;
      bounced = true;
    } else if (st.x > maxX) {
      st.x = maxX;
      st.vx = -Math.abs(st.vx) * WALL_RESTITUTION;
      st.dir = -1;
      bounced = true;
    }

    if (st.y < ceilingY) {
      st.y = ceilingY;
      st.vy = Math.abs(st.vy) * CEILING_RESTITUTION;
      bounced = true;
    }
    return bounced;
  };

  const findHitSibling = (self: PetActor, x: number, y: number, vx: number): PetActor | null => {
    if (Math.abs(vx) <= 95) return null;
    for (const other of actors.values()) {
      if (other === self || other.drag || other.fly) continue;
      const dx = other.x - x;
      if (Math.abs(dx) < 44 && Math.abs(other.y - y) < 26 && ((dx > 0 && vx > 0) || (dx < 0 && vx < 0))) {
        return other;
      }
    }
    return null;
  };

  const querySnapTarget = (
    mover: PetActor,
    x: number,
    y: number,
    fromRelease: boolean,
  ): { top: PetActor; root: PetActor; depth: number } | null => {
    if (mode === 'peek' || mover.noSnap) return null;
    const moverChain = getTowerMembers(mover.sp);
    const moverIdx = moverChain.indexOf(mover);
    const moverChainLen = moverIdx >= 0 ? moverChain.length - moverIdx : 1;
    const ownSet = new Set<MascotSpecies>(moverChain.map((p) => p.sp));
    const cx = x + ACTOR_CENTER_OFFSET_X;

    let best: { top: PetActor; root: PetActor; depth: number } | null = null;
    let bestDx = Infinity;

    for (const rootPet of actors.values()) {
      if (rootPet.on !== null || ownSet.has(rootPet.sp)) continue;
      if (rootPet.drag || rootPet.fly || rootPet.y < -4) continue;

      const baseChain = getTowerMembers(rootPet.sp);
      if (baseChain.length + moverChainLen > 3) continue;
      const top = getStackTop(rootPet.sp);
      if (!top || top.drag || top.fly) continue;

      const topFootY = computeWorldFootY(top);
      const targetY = topFootY - STACK_STEP_H;
      const minSnapY = fromRelease ? targetY - 26 : targetY - 22;
      const maxSnapY = fromRelease ? topFootY + 4 : targetY + 14;
      const dx = Math.abs(cx - getActorCx(top));
      if (dx <= STACK_SNAP_DX && y >= minSnapY && y <= maxSnapY && dx < bestDx) {
        bestDx = dx;
        best = { top, root: rootPet, depth: baseChain.length };
      }
    }
    return best;
  };

  const cancelFlight = (pet: PetActor, commitSample: boolean): void => {
    const fl = pet.fl;
    if (!fl) return;
    pet.fl = null;
    if (commitSample && fl.samples.length > 0) {
      const elapsedMs = typeof fl.pos.currentTime === 'number' ? fl.pos.currentTime : performance.now() - fl.t0;
      const elapsedSteps = clamp(elapsedMs * 0.06, 0, fl.steps);
      let a = fl.samples[0];
      let b = fl.samples[fl.samples.length - 1];
      for (let i = 1; i < fl.samples.length; i += 1) {
        const cur = fl.samples[i];
        if (cur && cur[0] >= elapsedSteps) {
          a = fl.samples[i - 1] ?? cur;
          b = cur;
          break;
        }
      }
      if (a && b) {
        const span = b[0] - a[0];
        const k = span > 0 ? (elapsedSteps - a[0]) / span : 0;
        pet.x = a[1] + (b[1] - a[1]) * k;
        pet.y = a[2] + (b[2] - a[2]) * k;
        pet.vx = a[3] + (b[3] - a[3]) * k;
        pet.vy = a[4] + (b[4] - a[4]) * k;
        pet.rot = a[5] + (b[5] - a[5]) * k;
        pet.bnc = a[6];
        if (Math.abs(pet.vx) > 45) pet.dir = pet.vx > 0 ? 1 : -1;
      }
    }
    fl.pos.onfinish = null;
    pet.dx = Number.NaN;
    pet.dy = Number.NaN;
    pet.dr = Number.NaN;
    applyActorDomTransform(pet, false, performance.now());
    try {
      fl.pos.cancel();
      fl.rot.cancel();
    } catch {
      void 0;
    }
  };

  const releaseActorDom = (pet: PetActor): void => {
    cancelFlight(pet, false);
    pet.cv.width = 0;
    pet.cv.height = 0;
    pet.ctx = null;
    pet.el.remove();
  };

  const finishLanding = (pet: PetActor, heavy: boolean, now: number): void => {
    pet.y = 0;
    resetActorPhysics(pet);
    if (!(pet.cp === 'pet' && now < pet.cEnd)) {
      clearClip(pet);
      startSeq(pet, heavy ? LAND_HEAVY_STEPS : LAND_LIGHT_STEPS);
    }
    scheduleNextAuto(pet, now);
    enforceGroundSeparation(null, false);
    renderActorCanvas(pet, now);
    applyActorDomTransform(pet, false, now);
  };

  const knockbackSibling = (pet: PetActor, other: PetActor, baseVx: number, now: number): void => {
    const pushSign: 1 | -1 = other.x - pet.x >= 0 ? 1 : -1;
    pet.vx = -baseVx * 0.45;
    pet.rot = tiltFromVx(pet.vx);
    detachActorFromStack(other, now);
    startClip(other, 'wow', now, 850, { sym: 'bang', dir: pushSign < 0 ? 1 : -1 });
    other.vx = clamp(pushSign * 165, -420, 420);
    other.vy = -240;
    other.bnc = 0;
    launchFlight(other, now);
  };

  const launchFlight = (pet: PetActor, now: number): void => {
    cancelFlight(pet, false);
    if (paused || isDocHidden() || mode === 'peek') {
      resetActorPhysics(pet);
      if (pet.on === null) pet.y = 0;
      return;
    }
    if (Math.abs(pet.vx) > 45) pet.dir = pet.vx > 0 ? 1 : -1;
    pet.fly = true;

    if (typeof pet.el.animate !== 'function' || typeof pet.cv.animate !== 'function') {
      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, false, now);
      ensureActiveRaf();
      return;
    }

    pet.el.style.transition = 'none';
    pet.ds = false;

    const [minX, maxX] = getBoundsX();
    const canInteract = actors.size > 1;
    const sim: SimState = {
      x: pet.x,
      y: pet.y,
      vx: pet.vx,
      vy: pet.vy,
      bnc: pet.bnc,
      dir: pet.dir,
    };
    let rot = pet.rot;

    const samples: FlightSample[] = [[0, sim.x, sim.y, sim.vx, sim.vy, rot, sim.bnc]];
    let endKind: 'snap' | 'hit' | 'land' | 'continue' = 'continue';
    let hitOther: PetActor | null = null;
    let heavy = false;

    for (let step = 1; step <= FLIGHT_MAX_STEPS; step += 1) {
      let ev = integrateFlightStep(sim, FLIGHT_STEP_S, FLIGHT_AIR_DRAG, minX, maxX);

      if (canInteract && sim.vy >= 0 && sim.y >= -90 && querySnapTarget(pet, sim.x, sim.y, false) !== null) {
        rot = 0;
        endKind = 'snap';
        samples.push([step, sim.x, sim.y, sim.vx, sim.vy, 0, sim.bnc]);
        break;
      }

      if (canInteract) {
        const hit = findHitSibling(pet, sim.x, sim.y, sim.vx);
        if (hit) {
          hitOther = hit;
          endKind = 'hit';
          rot = tiltFromVx(sim.vx);
          samples.push([step, sim.x, sim.y, sim.vx, sim.vy, rot, sim.bnc]);
          break;
        }
      }

      if (sim.y >= 0) {
        sim.y = 0;
        ev = true;
        if (sim.vy > GROUND_BOUNCE_VY && sim.bnc < 2) {
          sim.vy = -sim.vy * GROUND_RESTITUTION;
          sim.vx *= 0.58;
          sim.bnc += 1;
          rot = tiltFromVx(sim.vx);
        } else {
          heavy = sim.vy > 360 || sim.bnc > 0;
          sim.vx = 0;
          sim.vy = 0;
          rot = 0;
          endKind = 'land';
          samples.push([step, sim.x, 0, 0, 0, 0, sim.bnc]);
          break;
        }
      } else {
        rot = tiltFromVx(sim.vx);
      }

      if (ev || step % 2 === 0 || step === FLIGHT_MAX_STEPS) {
        samples.push([step, sim.x, sim.y, sim.vx, sim.vy, rot, sim.bnc]);
      }
    }

    const lastIdx = samples.length - 1;
    const totalSteps = Math.max(1, samples[lastIdx]?.[0] ?? 1);
    const totalMs = totalSteps * (1000 / 60);
    const posFrames: Keyframe[] = [];
    const rotFrames: Keyframe[] = [];

    for (let i = 0; i <= lastIdx; i += 1) {
      const s = samples[i];
      if (!s) continue;
      const offset = i === lastIdx ? 1 : i === 0 ? 0 : s[0] / totalSteps;
      const r = Math.abs(s[5]) < 0.1 ? 0 : Math.round(s[5] * 10) / 10;
      posFrames.push({ transform: `translate3d(${round2(s[1])}px, ${round2(s[2])}px, 0)`, offset });
      rotFrames.push({ transform: `rotate(${r}deg)`, offset });
    }

    const animOpts: KeyframeAnimationOptions = {
      duration: totalMs,
      easing: 'linear',
      fill: 'forwards',
    };
    const pos = pet.el.animate(posFrames, animOpts);
    const rotAnim = pet.cv.animate(rotFrames, animOpts);
    const gen = ++nextFlightGen;
    pet.fl = { gen, t0: now, steps: totalSteps, samples, pos, rot: rotAnim };
    renderActorCanvas(pet, now);

    pos.onfinish = () => {
      if (pet.fl?.gen !== gen) return;
      pet.x = sim.x;
      pet.y = sim.y;
      pet.vx = sim.vx;
      pet.vy = sim.vy;
      pet.bnc = sim.bnc;
      pet.dir = sim.dir;
      pet.rot = 0;
      cancelFlight(pet, false);
      if (paused || isDocHidden()) {
        resetActorPhysics(pet);
        if (pet.on === null) pet.y = 0;
        applyActorDomTransform(pet, false, performance.now());
        return;
      }
      const finNow = performance.now();

      if (endKind === 'snap') {
        if (!trySnapToStack(pet, finNow, false)) {
          launchFlight(pet, finNow);
        }
        scheduleTick(finNow);
        return;
      }

      if (endKind === 'hit' && hitOther) {
        if (
          actors.has(hitOther.sp) &&
          !hitOther.drag &&
          !hitOther.fly &&
          Math.abs(hitOther.x - pet.x) < 56 &&
          Math.abs(hitOther.y - pet.y) < 34
        ) {
          knockbackSibling(pet, hitOther, sim.vx, finNow);
        }
        launchFlight(pet, finNow);
        scheduleTick(finNow);
        return;
      }

      if (endKind === 'continue' && pet.y < 0) {
        launchFlight(pet, finNow);
        return;
      }

      finishLanding(pet, heavy, finNow);
      scheduleTick(finNow);
    };
  };

  const stopActiveRaf = (): void => {
    if (activeRafId !== null) {
      window.cancelAnimationFrame(activeRafId);
      activeRafId = null;
    }
    lastRafTs = 0;
    dragRenderDirty = false;
  };

  const stepActiveRaf = (ts: number): void => {
    activeRafId = null;
    if (paused || isDocHidden()) {
      lastRafTs = 0;
      particles.length = 0;
      releaseFxCanvas();
      return;
    }
    const dt = lastRafTs > 0 ? clamp((ts - lastRafTs) / 1000, 0.001, 0.05) : 0.016;
    lastRafTs = ts;

    let anyDrag = false;
    const dirtyDrag = dragRenderDirty;
    dragRenderDirty = false;
    for (const pet of actors.values()) {
      if (pet.drag) {
        anyDrag = true;
        if (dirtyDrag) {
          renderActorCanvas(pet, ts);
          applyActorDomTransform(pet, false, ts);
        }
      }
    }

    const airDrag = Math.pow(FLIGHT_AIR_DRAG, dt * 60);
    const [minX, maxX] = getBoundsX();
    let anyFlight = false;

    for (const pet of actors.values()) {
      if (!pet.fly || pet.drag || pet.fl !== null) continue;
      integrateFlightStep(pet, dt, airDrag, minX, maxX);

      if (pet.vy >= 0 && trySnapToStack(pet, ts, false)) continue;

      const hit = findHitSibling(pet, pet.x, pet.y, pet.vx);
      if (hit) {
        knockbackSibling(pet, hit, pet.vx, ts);
        anyFlight = true;
      }

      if (pet.y >= 0) {
        pet.y = 0;
        if (pet.vy > GROUND_BOUNCE_VY && pet.bnc < 2) {
          pet.vy = -pet.vy * GROUND_RESTITUTION;
          pet.vx *= 0.58;
          pet.bnc += 1;
          startSeq(pet, BOUNCE_FLAT_STEPS);
          anyFlight = true;
          renderActorCanvas(pet, ts);
          applyActorDomTransform(pet, false, ts);
        } else {
          finishLanding(pet, pet.vy > 360 || pet.bnc > 0, ts);
        }
      } else {
        pet.rot = tiltFromVx(pet.vx);
        anyFlight = true;
        renderActorCanvas(pet, ts);
        applyActorDomTransform(pet, false, ts);
      }
    }

    let anySettle = false;
    for (const pet of actors.values()) {
      if (pet.sAt > 0 || pet.nAt > 0) {
        anySettle = true;
        break;
      }
    }
    if (anySettle) {
      syncAllStackedFollowers(ts, false);
      let stillSettling = false;
      for (const pet of actors.values()) {
        if (pet.nAt > 0) applyActorDomTransform(pet, isSmoothWalking(pet), ts);
        if (pet.sAt > 0 || pet.nAt > 0) stillSettling = true;
      }
      anySettle = stillSettling;
    }

    const anyFx = stepAndPaintFx(dt);
    if (anyFlight || anyFx || anyDrag || dragRenderDirty || anySettle) {
      if (activeRafId === null) {
        activeRafId = window.requestAnimationFrame(stepActiveRaf);
      }
    } else if (activeRafId === null) {
      lastRafTs = 0;
    }
  };

  const ensureActiveRaf = (): void => {
    if (paused || isDocHidden() || activeRafId !== null) return;
    lastRafTs = performance.now();
    activeRafId = window.requestAnimationFrame(stepActiveRaf);
  };

  const detachActorFromStack = (pet: PetActor, now: number): void => {
    const prevHolder = pet.on;
    const keepNoSnap = pet.noSnap;
    resetMotionState(pet);
    pet.noSnap = keepNoSnap;
    if (pet.on !== null) clearStackLink(pet);

    const prevHolderPet = prevHolder !== null ? (actors.get(prevHolder) ?? null) : null;
    const directRider = findDirectRider(pet.sp);
    if (!directRider) {
      if (prevHolderPet) renderActorCanvas(prevHolderPet, now);
      return;
    }
    if (prevHolder !== null && prevHolderPet) {
      const prevRiderX = directRider.x;
      const prevRiderY = directRider.y;
      directRider.on = prevHolder;
      syncAllStackedFollowers(now, false);
      directRider.sx = prevRiderX - directRider.x;
      directRider.sy = prevRiderY - directRider.y;
      directRider.sAt = now;
      prevHolderPet.ny = 2.2;
      prevHolderPet.nAt = now;
      renderActorCanvas(prevHolderPet, now);
      ensureActiveRaf();
      return;
    }
    let cur: PetActor | null = directRider;
    const seen = new Set<MascotSpecies>();
    while (cur && !seen.has(cur.sp)) {
      seen.add(cur.sp);
      const nextRider = findDirectRider(cur.sp);
      clearStackLink(cur);
      resetMotionState(cur);
      resetActorPhysics(cur);
      launchFlight(cur, now);
      cur = nextRider;
    }
  };

  const trySnapToStack = (mover: PetActor, now: number, fromRelease = false): boolean => {
    const hit = querySnapTarget(mover, mover.x, mover.y, fromRelease);
    if (!hit) return false;

    const { top: bestTop, root: bestRoot, depth: bestDepth } = hit;
    cancelFlight(mover, false);
    const initDx = mover.x - bestRoot.x;
    const initDy = mover.y - (bestRoot.y - bestDepth * STACK_STEP_H);

    mover.on = bestTop.sp;
    resetMotionState(mover);
    resetActorPhysics(mover);
    mover.walkX = null;
    mover.seq = null;
    mover.sx = initDx;
    mover.sy = initDy;
    mover.sAt = now;

    bestTop.bkAt = tickIdx;
    bestTop.bk2 = false;
    bestTop.bkNext = tickIdx + ticksBetween(2600, 5600);
    bestTop.ny = 2.5;
    bestTop.nAt = now;
    if (bestTop.cp === null) startSeq(bestTop, CARRIER_CUSHION_STEPS);
    if (bestRoot !== bestTop) {
      bestRoot.ny = 1.8;
      bestRoot.nAt = now;
      if (bestRoot.cp === null) startSeq(bestRoot, CARRIER_CUSHION_STEPS);
    }

    startClip(mover, 'happy', now, 900, { sym: 'heart' });
    spawnHearts(mover, 3);
    syncAllStackedFollowers(now, false);
    renderAllActors(now);
    ensureActiveRaf();
    return true;
  };

  const pickWalkTarget = (pet: PetActor): number => {
    const [minX, maxX] = getBoundsX();
    if (maxX - minX < 36) return pet.x;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = Math.round(randBetween(minX, maxX));
      if (Math.abs(candidate - pet.x) < 32) continue;
      let clear = true;
      for (const other of actors.values()) {
        if (other !== pet && other.on === null && Math.abs(other.x - candidate) < MIN_SIBLING_DIST_PX + 6) {
          clear = false;
          break;
        }
      }
      if (clear) return candidate;
    }
    const mid = (minX + maxX) / 2;
    return Math.round(clamp(pet.x + (pet.x > mid ? -76 : 76), minX, maxX));
  };

  const triggerSiblingDuet = (pet: PetActor, sibling: PetActor, now: number): void => {
    lastSocialAt = now;
    const faceToSib: 1 | -1 = sibling.x >= pet.x ? 1 : -1;
    const faceBack: 1 | -1 = faceToSib === 1 ? -1 : 1;

    if (Math.abs(sibling.x - pet.x) <= 92 && Math.random() < 0.52) {
      startClip(pet, 'highFive', now, 1600, { dir: faceToSib, mir: faceToSib < 0, sym: 'spark' });
      startClip(sibling, 'highFive', now, 1600, { dir: faceBack, mir: faceBack < 0, sym: 'heart' });
      spawnHearts(sibling, 2);
      spawnSparks(pet, 5, true);
    } else {
      startClip(pet, 'wave', now, 1900, { dir: faceToSib, mir: faceToSib < 0, sym: 'note' });
      startClip(sibling, 'lookNod', now, 1800, { dir: faceBack, mir: false, arg: 2 });
    }
    scheduleNextAuto(pet, now, 5500, 11000);
    scheduleNextAuto(sibling, now, 5500, 11000);
  };

  const pickAutonomousAction = (pet: PetActor, now: number): void => {
    const isStacked = pet.on !== null;
    const [minX, maxX] = getBoundsX();
    let nearest: PetActor | null = null;
    let nearestDist = Infinity;
    if (!isStacked) {
      for (const other of actors.values()) {
        if (other === pet || other.on !== null || other.drag || other.fly || other.cp !== null) continue;
        const d = Math.abs(other.x - pet.x);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = other;
        }
      }
    }

    const r = Math.random();
    if (!isStacked && nearest && now - lastSocialAt > 7500 && r < 0.16) {
      triggerSiblingDuet(pet, nearest, now);
      return;
    }
    if (!isStacked && r < 0.36 && maxX - minX >= 44) {
      const target = pickWalkTarget(pet);
      if (Math.abs(target - pet.x) >= 20) {
        pet.walkX = target;
        startClip(pet, 'walk', now, 0, { dir: target >= pet.x ? 1 : -1 });
        return;
      }
    }
    if (r < 0.47) {
      startClip(pet, pet.sp === 'c' ? 'stretch' : 'loaf', now, 4200, { dir: 1 });
      return;
    }
    if (r < 0.58) {
      startClip(pet, isLateNightHour() ? 'nightSip' : 'sip', now, 3200, { dir: 1 });
      spawnCoffeeSteam(pet);
      return;
    }
    if (r < 0.69) {
      startClip(pet, 'butterflies', now, 4400, { dir: 1 });
      spawnFlutterButterfly(pet);
      return;
    }
    if (r < 0.80) {
      const snackPose: MascotPoseKey =
        pet.sp === 'k'
          ? Math.random() < 0.65
            ? 'eatFish'
            : 'snack'
          : pet.sp === 'w'
            ? Math.random() < 0.55
              ? 'whaleSpout'
              : 'eatFish'
            : Math.random() < 0.55
              ? 'eat'
              : 'snack';
      startClip(pet, snackPose, now, 3800, { dir: 1 });
      return;
    }
    if (r < 0.89) {
      startClip(pet, 'mail', now, 3800, { dir: 1 });
      return;
    }
    if (r < 0.95) {
      startSeq(pet, HOP_SEQ_STEPS);
      startClip(pet, 'spinHop', now, 900, { sym: 'spark' });
      spawnSparks(pet, 5, true);
      return;
    }
    const extraPose: MascotPoseKey =
      pet.sp === 'k'
        ? !isStacked && Math.random() < 0.5
          ? 'chaseDot'
          : 'groom'
        : pet.sp === 'c'
          ? isStacked || Math.random() < 0.5
            ? 'polish'
            : 'plant'
          : 'wave';
    startClip(pet, extraPose, now, extraPose === 'plant' ? 4600 : 2800, { dir: 1 });
  };

  const stopTicker = (): void => {
    if (tickTimer !== null) {
      window.clearTimeout(tickTimer);
      tickTimer = null;
    }
  };

  const getNextTickDelay = (now: number): number => {
    if (mode === 'peek') return TICK_SLEEP_MS;
    if (mode === 'sleep') {
      for (const pet of actors.values()) {
        if (pet.drag || pet.fly || pet.seq !== null) return TICK_AWAKE_MS;
        if (pet.cp !== null && (pet.cEnd === 0 || now < pet.cEnd)) return TICK_AWAKE_MS;
      }
      return TICK_SLEEP_MS;
    }
    return TICK_AWAKE_MS;
  };

  const updateTowerBalance = (): void => {
    for (const pet of actors.values()) {
      if (pet.on === null || pet.drag || pet.fly) {
        pet.bRot = 0;
        continue;
      }
      const rootPet = getTowerRoot(pet.sp);
      if (!rootPet || rootPet.drag || rootPet.fly) {
        pet.bRot = 0;
        continue;
      }
      const dx = rootPet.x - rootPet.px;
      let target = 0;
      if (rootPet.cp === 'walk' && Math.abs(dx) > 0.5) {
        const depth = Math.max(1, getTowerMembers(rootPet.sp).indexOf(pet));
        const sway = (tickIdx % 2 === 0 ? 1 : -1) * 2.2;
        target = clamp((-dx * 0.65 + sway) * (depth >= 2 ? 1.25 : 1), -8, 8);
      }
      pet.bRot = Math.abs(target) >= Math.abs(pet.bRot) ? target : pet.bRot * 0.45 + target * 0.55;
      if (Math.abs(pet.bRot) < 0.4) pet.bRot = 0;
    }
    for (const pet of actors.values()) {
      pet.px = pet.x;
    }
  };

  const runTick = (): void => {
    tickTimer = null;
    if (paused || isDocHidden() || actors.size === 0) return;
    syncDprIfNeeded();

    const now = performance.now();
    tickIdx += 1;
    let anyWalkStep = false;
    const roots: PetActor[] = [];
    const riders: PetActor[] = [];
    for (const pet of actors.values()) {
      if (pet.on === null) roots.push(pet);
      else riders.push(pet);
    }

    const stepSingleActor = (pet: PetActor): void => {
      if (pet.drag || pet.fly) {
        renderActorCanvas(pet, now);
        return;
      }

      if (mode === 'peek') {
        clearClip(pet);
        pet.seq = null;
        pet.y = 0;
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
        return;
      }

      if (pet.on === null && pet.y !== 0) pet.y = 0;

      if (mode === 'work' || mode === 'sleep') {
        if (mode === 'work' && pet.cp && pet.cp !== 'salute' && pet.cp !== 'worry') {
          clearClip(pet);
        } else if (pet.cp && pet.cEnd > 0 && now >= pet.cEnd) {
          clearClip(pet);
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
        return;
      }

      if (pet.on !== null && pet.cp === 'walk') clearClip(pet);

      if (pet.cp === 'walk') {
        const target = pet.walkX ?? pet.x;
        const delta = target - pet.x;
        const stepDir: 1 | -1 = delta >= 0 ? 1 : -1;
        let blockedBySibling: PetActor | null = null;
        const proposedX = pet.x + stepDir * WALK_STEP_PX;

        for (const other of actors.values()) {
          if (other === pet || other.on !== null || other.drag || other.fly) continue;
          const distNow = Math.abs(other.x - pet.x);
          const distNext = Math.abs(other.x - proposedX);
          if (distNext < MIN_SIBLING_DIST_PX && distNext < distNow) {
            blockedBySibling = other;
            break;
          }
        }

        if (blockedBySibling) {
          clearClip(pet);
          if (now - lastSocialAt > 4000 && blockedBySibling.cp === null) {
            triggerSiblingDuet(pet, blockedBySibling, now);
          } else {
            scheduleNextAuto(pet, now, 5000, 10000);
          }
          enforceGroundSeparation(null, true);
          renderActorCanvas(pet, now);
          applyActorDomTransform(pet, false, now);
          return;
        }

        anyWalkStep = true;
        if (Math.abs(delta) <= WALK_STEP_PX) {
          pet.x = clampActorX(target);
          clearClip(pet);
          scheduleNextAuto(pet, now);
          enforceGroundSeparation(pet, true);
        } else {
          pet.dir = stepDir;
          pet.x = clampActorX(proposedX);
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, true, now);
        syncAllStackedFollowers(now, true);
        return;
      }

      if (pet.cp !== null) {
        if (
          (pet.cp === 'sip' || pet.cp === 'nightSip' || pet.cp === 'feedCoffee') &&
          tickIdx - pet.cTick === 9
        ) {
          spawnCoffeeSteam(pet);
        }
        if (pet.cEnd > 0 && now >= pet.cEnd) {
          clearClip(pet);
          scheduleNextAuto(pet, now);
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, isSmoothWalking(pet), now);
        return;
      }

      if (pet.seq === null && now >= pet.autoAt && !(pet.on !== null && isSmoothWalking(pet))) {
        pickAutonomousAction(pet, now);
      }

      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, isSmoothWalking(pet), now);
    };

    for (const rootPet of roots) stepSingleActor(rootPet);
    updateTowerBalance();
    for (const riderPet of riders) stepSingleActor(riderPet);

    enforceGroundSeparation(null, anyWalkStep);
    scheduleTick(now);
  };

  const scheduleTick = (now = performance.now()): void => {
    stopTicker();
    if (paused || isDocHidden() || actors.size === 0) return;
    tickTimer = window.setTimeout(runTick, getNextTickDelay(now));
  };

  const computeHomePositions = (list: readonly PetActor[]): number[] => {
    const [minX, maxX] = getBoundsX();
    const out: number[] = [];
    const n = list.length;
    if (n === 0) return out;
    const avail = Math.max(0, maxX - minX);
    const step = n > 1 ? Math.min(RIGHT_SPAWN_STEP, Math.max(MIN_SIBLING_DIST_PX, Math.floor(avail / n))) : RIGHT_SPAWN_STEP;
    const rightmost = clamp(Math.round(stageWidth - RIGHT_SPAWN_FIRST_OFFSET), minX, maxX);
    for (let i = 0; i < n; i += 1) {
      out.push(clamp(rightmost - (n - 1 - i) * step, minX, maxX));
    }
    return out;
  };

  const syncActorLayout = (forceReposition = false): void => {
    const list = Array.from(actors.values());
    if (list.length === 0) return;
    const homes = computeHomePositions(list);
    const now = performance.now();

    for (let i = 0; i < list.length; i += 1) {
      const pet = list[i];
      if (!pet) continue;
      if (!pet.placed || forceReposition) {
        pet.x = homes[i] ?? clampActorX(pet.x);
        if (pet.on === null) pet.y = 0;
        if (hasValidLayout) pet.placed = true;
      } else if (!pet.drag) {
        pet.x = clampActorX(pet.x);
        if (pet.walkX !== null) pet.walkX = clampActorX(pet.walkX);
      }
    }
    enforceGroundSeparation(null, false);
    for (const pet of list) {
      pet.px = pet.x;
      applyActorDomTransform(pet, false, now);
    }
  };

  const attachPointerListeners = (pet: PetActor): (() => void) => {
    const el = pet.el;
    const dragSamples: DragSample[] = [];
    let pointerId: number | null = null;
    let startClientX = 0;
    let startClientY = 0;
    let stageLeft = 0;
    let stageBottom = 0;
    let grabOffsetX = 0;
    let grabOffsetY = 0;
    let lastMoveTs = 0;
    let moved = false;
    let winDragBound = false;

    const detachWinDrag = (): void => {
      if (!winDragBound) return;
      winDragBound = false;
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerEnd, true);
      window.removeEventListener('pointercancel', onPointerEnd, true);
      window.removeEventListener('blur', abortActiveDrag);
    };

    const attachWinDrag = (): void => {
      if (winDragBound) return;
      winDragBound = true;
      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerEnd, true);
      window.addEventListener('pointercancel', onPointerEnd, true);
      window.addEventListener('blur', abortActiveDrag);
    };

    const releaseCapture = (): void => {
      if (pointerId !== null && el.hasPointerCapture(pointerId)) {
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          void 0;
        }
      }
      pointerId = null;
    };

    const abortActiveDrag = (): void => {
      detachWinDrag();
      if (pointerId === null) return;
      releaseCapture();
      dragSamples.length = 0;
      moved = false;
      pet.drag = false;
      resetActorPhysics(pet);
      delete el.dataset.dragging;
      const now = performance.now();
      if (pet.on !== null) {
        syncAllStackedFollowers(now, false);
      } else if (pet.y < 0 && !paused && !isDocHidden()) {
        launchFlight(pet, now);
      } else {
        pet.y = 0;
        applyActorDomTransform(pet, false, now);
      }
    };

    pet.abort = abortActiveDrag;

    const onPointerDown = (ev: PointerEvent): void => {
      if (ev.button !== 0 || pointerId !== null || paused || mode === 'peek') return;
      ev.preventDefault();
      ev.stopPropagation();

      cancelFlight(pet, true);

      const rect = root.getBoundingClientRect();
      if (rect.width >= MIN_VALID_STAGE_WIDTH) {
        stageWidth = rect.width;
        hasValidLayout = true;
      }
      stageLeft = rect.left;
      stageBottom = rect.bottom;
      ceilingY = -Math.max(240, Math.min(520, stageBottom - CANVAS_H));

      const now = performance.now();
      pointerId = ev.pointerId;
      startClientX = ev.clientX;
      startClientY = ev.clientY;
      lastMoveTs = now;
      dragSamples.length = 0;
      dragSamples.push([ev.clientX, ev.clientY, now]);
      grabOffsetX = ev.clientX - (stageLeft + pet.x);
      grabOffsetY = ev.clientY - (stageBottom - CANVAS_H + pet.y);
      moved = false;

      resetActorPhysics(pet);
      pet.walkX = null;
      pet.seq = null;

      if (el.nextSibling !== fxCanvas) root.insertBefore(el, fxCanvas);
      if (findDirectRider(pet.sp) !== null) syncAllStackedFollowers(now, false);
      try {
        el.setPointerCapture(pointerId);
      } catch {
        void 0;
      }
      attachWinDrag();
      onWake();
      scheduleTick(now);
    };

    const onPointerMove = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      ev.stopPropagation();
      ev.preventDefault();
      if (ev.pointerType === 'mouse' && (ev.buttons & 1) === 0) {
        onPointerEnd(ev);
        return;
      }

      const now = performance.now();
      if (!moved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) >= DRAG_THRESHOLD_PX) {
        moved = true;
        pet.drag = true;
        detachActorFromStack(pet, now);
        clearClip(pet);
        el.dataset.dragging = '1';
      }
      if (!moved) return;

      while (dragSamples.length > 1 && now - (dragSamples[0]?.[2] ?? now) > DRAG_WINDOW_MS) {
        dragSamples.shift();
      }
      const tail = dragSamples[dragSamples.length - 1];
      const prev = dragSamples[dragSamples.length - 2];
      if (tail && prev && now - prev[2] < 11) {
        tail[0] = ev.clientX;
        tail[1] = ev.clientY;
        tail[2] = now;
      } else {
        dragSamples.push([ev.clientX, ev.clientY, now]);
        if (dragSamples.length > DRAG_MAX_SAMPLES) dragSamples.shift();
      }
      if (dragSamples.length > 1 && now - (dragSamples[0]?.[2] ?? now) > DRAG_WINDOW_MS) {
        dragSamples.shift();
      }

      const oldest = dragSamples[0];
      if (oldest) {
        const dtS = (now - oldest[2]) / 1000;
        if (dtS >= 0.008) {
          const vx = (ev.clientX - oldest[0]) / dtS;
          pet.vx = vx;
          pet.vy = (ev.clientY - oldest[1]) / dtS;
          if (Math.abs(vx) > 45) pet.dir = vx > 0 ? 1 : -1;
          pet.rot = pet.rot * 0.45 + clamp(-vx * 0.012, -14, 14) * 0.55;
        }
      }

      lastMoveTs = now;

      const [minX, maxX] = getBoundsX();
      pet.x = clamp(ev.clientX - stageLeft - grabOffsetX, minX, maxX);
      pet.y = clamp(ev.clientY - stageBottom + CANVAS_H - grabOffsetY, ceilingY, 0);

      dragRenderDirty = true;
      ensureActiveRaf();
    };

    const onPointerEnd = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      ev.stopPropagation();
      ev.preventDefault();
      if (ev.type === 'pointercancel') {
        abortActiveDrag();
        return;
      }
      detachWinDrag();
      releaseCapture();
      const wasDragging = pet.drag;
      pet.drag = false;
      delete el.dataset.dragging;
      const now = performance.now();

      if (!moved && !wasDragging) {
        dragSamples.length = 0;
        if (now - pet.pokeAt > 4200) pet.pokes = 0;
        pet.pokes += 1;
        pet.pokeAt = now;

        if (ev.altKey) {
          startClip(pet, 'feedCoffee', now, 2400, { sym: 'heart', dir: 1 });
          spawnCoffeeSteam(pet);
          spawnHearts(pet, 3);
        } else if (pet.pokes <= 3) {
          startClip(pet, 'pet', now, 1350, { sym: 'heart' });
          spawnHearts(pet, 4);
          if (pet.on === null && findDirectRider(pet.sp) === null) {
            pet.vy = -330;
            pet.vx = 0;
            pet.bnc = 0;
            launchFlight(pet, now);
            scheduleTick(now);
            return;
          }
          startSeq(pet, LAND_LIGHT_STEPS);
        } else if (pet.pokes === 4) {
          startClip(pet, 'poke', now, 1000, { sym: 'note' });
          spawnSparks(pet, 6, true);
        } else if (pet.pokes === 5) {
          startClip(pet, 'tilt', now, 1150, { sym: 'q', rot: -9 });
        } else {
          pet.pokes = 0;
          startClip(pet, 'sulk', now, 2600, { sym: 'vein', mir: true });
        }
        if (pet.on === null && pet.y < -1) {
          launchFlight(pet, now);
        } else {
          renderActorCanvas(pet, now);
          applyActorDomTransform(pet, false, now);
        }
        scheduleTick(now);
        return;
      }

      moved = false;
      let vx = 0;
      let vy = 0;
      const latest = dragSamples[dragSamples.length - 1];
      if (latest && now - lastMoveTs <= STALE_VEL_GUARD_MS) {
        const oldest = dragSamples.find((s) => latest[2] - s[2] <= DRAG_WINDOW_MS) ?? latest;
        const dtS = (latest[2] - oldest[2]) / 1000;
        if (dtS >= 0.008) {
          vx = clamp((latest[0] - oldest[0]) / dtS, -1450, 1450);
          vy = clamp((latest[1] - oldest[1]) / dtS, -1450, 650);
        }
      }
      dragSamples.length = 0;
      pet.vx = vx;
      pet.vy = vy;

      if (Math.hypot(vx, vy) < 620 && trySnapToStack(pet, now, true)) {
        scheduleTick(now);
        return;
      }

      if (pet.y >= -1 && Math.abs(vy) < 85 && Math.abs(vx) < 65) {
        pet.y = 0;
        resetActorPhysics(pet);
        startSeq(pet, LAND_LIGHT_STEPS);
        enforceGroundSeparation(null, false);
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
      } else {
        pet.bnc = 0;
        launchFlight(pet, now);
      }
      scheduleTick(now);
    };

    const onDblClick = (ev: MouseEvent): void => {
      if (paused || mode === 'peek') return;
      ev.preventDefault();
      ev.stopPropagation();
      onWake();
      const now = performance.now();
      const wasStacked = pet.on !== null;
      cancelFlight(pet, true);
      detachActorFromStack(pet, now);
      pet.pokes = 0;
      pet.vy = -560;
      pet.vx = wasStacked ? (Math.random() < 0.5 ? -1 : 1) * randBetween(85, 145) : randBetween(-85, 85);
      pet.bnc = 0;
      pet.noSnap = wasStacked;
      startClip(pet, 'spinHop', now, 1050, { sym: 'spark' });
      spawnSparks(pet, 8, false);
      launchFlight(pet, now);
      scheduleTick(now);
    };

    const onContextMenu = (ev: MouseEvent): void => {
      if (paused || mode === 'peek') return;
      ev.preventDefault();
      ev.stopPropagation();
      onWake();
      const now = performance.now();
      pet.pokes = 0;
      startClip(pet, pet.sp === 'k' ? 'eatFish' : 'feedDonut', now, 2600, { sym: 'heart', dir: 1 });
      spawnHearts(pet, 3);
      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, false, now);
      scheduleTick(now);
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('dblclick', onDblClick);
    el.addEventListener('contextmenu', onContextMenu);

    return () => {
      abortActiveDrag();
      pet.abort = null;
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('dblclick', onDblClick);
      el.removeEventListener('contextmenu', onContextMenu);
    };
  };

  const createActor = (species: MascotSpecies, index: number): PetActor => {
    const actorEl = document.createElement('div');
    actorEl.className = 'sv2-mascot-actor';
    actorEl.dataset.species = species;
    actorEl.title = MASCOT_SPECIES_LABELS[species];

    const canvas = document.createElement('canvas');
    canvas.className = 'sv2-mascot-sprite';
    canvas.width = Math.round(CANVAS_W * dpr);
    canvas.height = Math.round(CANVAS_H * dpr);
    Object.assign(canvas.style, {
      width: `${CANVAS_W}px`,
      height: `${CANVAS_H}px`,
      display: 'block',
      imageRendering: 'pixelated',
      transformOrigin: `${ACTOR_CENTER_OFFSET_X}px ${ACTOR_ANCHOR_Y}px`,
    });
    actorEl.appendChild(canvas);

    const now = performance.now();
    const phaseSeed = species === 'k' ? 7 : species === 'w' ? 13 : 0;
    const pet: PetActor = {
      sp: species,
      el: actorEl,
      cv: canvas,
      ctx: canvas.getContext('2d'),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rot: 0,
      dir: 1,
      mir: false,
      pose: 'idle',
      cp: null,
      cTick: 0,
      cEnd: 0,
      cRot: 0,
      cArg: null,
      sym: null,
      symEnd: 0,
      seq: null,
      seqTick: 0,
      walkX: null,
      autoAt: now + randBetween(4800, 9600) + index * 1100,
      ph: index * 4 + phaseSeed,
      bkAt: -99,
      bk2: false,
      bkNext: tickIdx + phaseSeed + ticksBetween(2200, 5200),
      brAt: -99,
      brNext: tickIdx + phaseSeed + ticksBetween(2400, 4000),
      twAt: -99,
      twLen: 1,
      twSide: 'R',
      twNext: tickIdx + phaseSeed + ticksBetween(5200, 9200),
      snAt: -99,
      snSide: 'R',
      snNext: tickIdx + phaseSeed + ticksBetween(6500, 10500),
      glDir: 0,
      glEnd: 0,
      gl2: false,
      glNext: now + randBetween(3200, 7200),
      pokes: 0,
      pokeAt: 0,
      on: null,
      sx: 0,
      sy: 0,
      sAt: 0,
      ny: 0,
      nAt: 0,
      bRot: 0,
      px: 0,
      noSnap: false,
      drag: false,
      fly: false,
      bnc: 0,
      fl: null,
      placed: false,
      abort: null,
      fSig: '',
      rSig: '',
      dx: Number.NaN,
      dy: Number.NaN,
      dr: Number.NaN,
      ds: false,
    };

    cleanups.set(species, attachPointerListeners(pet));
    return pet;
  };

  const setSpecies = (speciesList: readonly MascotSpecies[]): void => {
    const desired = new Set<MascotSpecies>(speciesList);
    let added = false;
    for (const [sp, pet] of actors) {
      if (!desired.has(sp)) {
        cleanups.get(sp)?.();
        cleanups.delete(sp);
        releaseActorDom(pet);
        actors.delete(sp);
      }
    }
    for (const rider of actors.values()) {
      if (rider.on !== null && !actors.has(rider.on)) {
        clearStackLink(rider);
        rider.y = 0;
      }
    }
    for (let i = 0; i < speciesList.length; i += 1) {
      const sp = speciesList[i];
      if (!sp) continue;
      let pet = actors.get(sp);
      if (!pet) {
        pet = createActor(sp, i);
        actors.set(sp, pet);
        added = true;
      }
      if (pet.el.parentElement !== root) {
        root.insertBefore(pet.el, fxCanvas);
      }
    }
    if (actors.size === 0) {
      stopTicker();
      stopActiveRaf();
      particles.length = 0;
      releaseFxCanvas();
      return;
    }
    syncActorLayout(added && actors.size > 1 && !Array.from(actors.values()).every((p) => p.placed));
    renderAllActors(performance.now());
    scheduleTick();
  };

  const setState = (next: MascotState): void => {
    if (mode === next && root.dataset.state === next) return;
    const prev = mode;
    mode = next;
    root.dataset.state = next;
    const now = performance.now();
    let idx = 0;

    for (const pet of actors.values()) {
      if (next === 'peek') {
        clearStackLink(pet);
        pet.abort?.();
        cancelFlight(pet, true);
        pet.x = clampActorX(pet.x);
        resetMotionState(pet);
        resetActorPhysics(pet);
        pet.y = 0;
        clearClip(pet);
        pet.seq = null;
      } else if (!pet.drag && !pet.fly) {
        if (pet.on === null) pet.y = 0;
        if (next === 'work') {
          clearClip(pet);
          pet.seq = null;
        } else if (next === 'sleep') {
          pet.seq = null;
          if (prev !== 'sleep') {
            const yawnPose: MascotPoseKey = isLateNightHour() ? 'nightSip' : pet.sp === 'k' ? 'yawnStretch' : 'yawn';
            startClip(pet, yawnPose, now, (yawnPose === 'yawnStretch' ? 2400 : 1760) + idx * 240, { dir: 1 });
          } else {
            clearClip(pet);
          }
        } else if (prev === 'sleep') {
          startClip(pet, pet.sp === 'w' ? 'whaleSpout' : 'stretch', now, 1280, { dir: 1 });
          scheduleNextAuto(pet, now);
        } else if (prev === 'work' || prev === 'peek') {
          clearClip(pet);
          scheduleNextAuto(pet, now);
        }
      }
      idx += 1;
    }

    if (next === 'peek') enforceGroundSeparation(null, false);
    else syncAllStackedFollowers(now, false);
    renderAllActors(now);
    scheduleTick(now);
  };

  const setStageBounds = (width: number, nextMinSafeX = minSafeX): void => {
    const cleanMin = Math.max(0, Math.round(Number.isFinite(nextMinSafeX) ? nextMinSafeX : 0));
    const widthValid = Number.isFinite(width) && width >= MIN_VALID_STAGE_WIDTH;
    if (!widthValid && cleanMin === minSafeX) return;

    const firstValidMeasurement = widthValid && !hasValidLayout;
    const nextWidth = widthValid ? Math.round(width) : stageWidth;
    if (!firstValidMeasurement && nextWidth === stageWidth && cleanMin === minSafeX) return;

    const flying: PetActor[] = [];
    for (const pet of actors.values()) {
      if (pet.fl !== null) {
        if (firstValidMeasurement) {
          cancelFlight(pet, false);
          resetActorPhysics(pet);
        } else {
          cancelFlight(pet, true);
          flying.push(pet);
        }
      }
    }

    if (widthValid) {
      stageWidth = nextWidth;
      hasValidLayout = true;
    }
    minSafeX = cleanMin;
    syncActorLayout(firstValidMeasurement);
    const now = performance.now();
    for (const pet of flying) {
      if (pet.y < 0 || Math.abs(pet.vx) > 20 || Math.abs(pet.vy) > 20) {
        launchFlight(pet, now);
      } else {
        finishLanding(pet, false, now);
      }
    }
    renderAllActors(now);
  };

  const setStageWidth = (width: number): void => {
    setStageBounds(width, minSafeX);
  };

  const haltActors = (): void => {
    stopTicker();
    particles.length = 0;
    releaseFxCanvas();
    const now = performance.now();
    for (const pet of actors.values()) {
      pet.abort?.();
      cancelFlight(pet, true);
      pet.x = clampActorX(pet.x);
      resetMotionState(pet);
      if (pet.fly) resetActorPhysics(pet);
      if (pet.on === null) pet.y = 0;
      if (pet.pose === 'dangle') pet.pose = 'idle';
      if (pet.cp === 'dangle' || pet.cp === 'walk') clearClip(pet);
      pet.seq = null;
    }
    enforceGroundSeparation(null, false);
    syncDprIfNeeded();
    for (const pet of actors.values()) {
      pet.px = pet.x;
      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, false, now);
    }
    stopActiveRaf();
  };

  const setPaused = (nextPaused: boolean): void => {
    if (paused === nextPaused) return;
    paused = nextPaused;
    if (paused) {
      root.dataset.slateV2Paused = '1';
      haltActors();
    } else {
      delete root.dataset.slateV2Paused;
      const now = performance.now();
      renderAllActors(now);
      scheduleTick(now);
    }
  };

  const triggerReaction = (kind: MascotReactionKind): void => {
    if (paused || isDocHidden() || mode === 'peek' || actors.size === 0) return;
    const eligible: PetActor[] = [];
    for (const pet of actors.values()) {
      if (!pet.drag && !pet.fly) eligible.push(pet);
    }
    if (eligible.length === 0) return;
    const now = performance.now();

    if (kind === 'complete') {
      const first = eligible[0];
      const second = eligible[1];
      for (const pet of eligible) {
        let face: 1 | -1 = 1;
        if (first && second) {
          const partner = pet === first ? second : first;
          face = partner.x >= pet.x ? 1 : -1;
        }
        const celPose: MascotPoseKey = pet.sp === 'w' ? 'whaleSpout' : Math.random() < 0.35 ? 'cheerSticks' : 'happy';
        startClip(pet, celPose, now, 2000, {
          dir: face,
          mir: false,
          sym: pet.sp === 'c' ? 'heart' : 'spark',
        });
        startSeq(pet, HOP_SEQ_STEPS);
        spawnSparks(pet, 6, true);
      }
      renderAllActors(now);
      scheduleTick(now);
      return;
    }

    const picked = eligible[Math.floor(Math.random() * eligible.length)];
    if (!picked) return;

    if (kind === 'files') {
      if (mode === 'work') {
        startClip(picked, 'salute', now, 900, { sym: 'spark' });
        spawnSparks(picked, 4, true);
      } else {
        startClip(picked, 'mail', now, 3400, { dir: 1 });
      }
    } else if (kind === 'error') {
      startClip(picked, Math.random() < 0.5 ? 'worry' : 'sulk', now, 2200, { sym: 'sweat' });
    } else {
      startClip(picked, 'worry', now, 2200, { sym: 'sweat' });
    }

    renderActorCanvas(picked, now);
    applyActorDomTransform(picked, false, now);
    scheduleTick(now);
  };

  const onVisibilityChange = (): void => {
    if (isDocHidden()) {
      haltActors();
      return;
    }
    if (!paused && actors.size > 0) {
      const now = performance.now();
      renderAllActors(now);
      scheduleTick(now);
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  const destroy = (): void => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    stopTicker();
    stopActiveRaf();
    particles.length = 0;
    releaseFxCanvas();
    fxCtx = null;
    for (const cleanup of cleanups.values()) cleanup();
    cleanups.clear();
    for (const pet of actors.values()) releaseActorDom(pet);
    actors.clear();
    fxCanvas.remove();
    root.remove();
  };

  return {
    root,
    setSpecies,
    setState,
    setStageWidth,
    setStageBounds,
    setPaused,
    triggerReaction,
    destroy,
  };
}
