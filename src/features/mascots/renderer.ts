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

interface SeqStep {
  readonly pose: MascotPoseKey;
  readonly ticks: number;
  readonly sqW: number;
  readonly sqH: number;
  readonly liftPx: number;
}

interface FxParticle {
  kind: FxParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  ageS: number;
  maxAgeS: number;
  colorIdx: number;
  flutter: boolean;
  alphaFade: boolean;
}

interface PetActor {
  readonly species: MascotSpecies;
  readonly actorEl: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  ctx2d: CanvasRenderingContext2D | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotDeg: number;
  facing: 1 | -1;
  mirror: boolean;
  pose: MascotPoseKey;
  clipPose: MascotPoseKey | null;
  clipStartTick: number;
  clipEndsAt: number;
  clipRotDeg: number;
  clipParam: number | null;
  sym: string | null;
  symEndsAt: number;
  seq: readonly SeqStep[] | null;
  seqStartTick: number;
  walkTargetX: number | null;
  nextAutoAt: number;
  phaseOff: number;
  blinkTick: number;
  blinkDouble: boolean;
  nextBlinkTick: number;
  breathTick: number;
  nextBreathTick: number;
  twitchTick: number;
  twitchLen: number;
  twitchSide: 'L' | 'R';
  nextTwitchTick: number;
  snapTick: number;
  snapSide: 'L' | 'R';
  nextSnapTick: number;
  glanceDir: -1 | 0 | 1;
  glanceEndsAt: number;
  glanceSecond: boolean;
  nextGlanceAt: number;
  pokeCount: number;
  lastPokeAt: number;
  stackedOn: MascotSpecies | null;
  settleFromX: number;
  settleFromY: number;
  settleStartAt: number;
  nodY: number;
  nodStartAt: number;
  balRotDeg: number;
  prevX: number;
  noSnapFlight: boolean;
  dragging: boolean;
  inFlight: boolean;
  bounces: number;
  placed: boolean;
  cancelDrag: (() => void) | null;
  lastRenderSig: string;
  lastDomX: number;
  lastDomY: number;
  lastDomRot: number;
  lastDomSmooth: boolean;
}

interface SeparationBody {
  readonly pet: PetActor;
  cx: number;
  readonly halfW: number;
  readonly locked: boolean;
}

const TICK_AWAKE_MS = 160;
const TICK_SLEEP_MS = 650;
const GRAVITY_PX_S2 = 1900;
const WALL_RESTITUTION = 0.55;
const CEILING_RESTITUTION = 0.4;
const GROUND_BOUNCE_VY = 520;
const GROUND_RESTITUTION = 0.28;
const DRAG_THRESHOLD_PX = 5;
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

const LAND_LIGHT_STEPS: readonly SeqStep[] = [
  { pose: 'flat', ticks: 1, sqW: 2, sqH: -1, liftPx: 0 },
  { pose: 'idle', ticks: 1, sqW: -1, sqH: 1, liftPx: 0 },
  { pose: 'idle', ticks: 1, sqW: 1, sqH: -1, liftPx: 0 },
];

const CARRIER_CUSHION_STEPS: readonly SeqStep[] = [
  { pose: 'squash', ticks: 1, sqW: 2, sqH: -1, liftPx: 0 },
  { pose: 'squash', ticks: 1, sqW: 1, sqH: 0, liftPx: 0 },
];

const LAND_HEAVY_STEPS: readonly SeqStep[] = [
  { pose: 'flat', ticks: 2, sqW: 2, sqH: -1, liftPx: 0 },
  { pose: 'squash', ticks: 1, sqW: 2, sqH: -1, liftPx: 0 },
  { pose: 'idle', ticks: 1, sqW: -2, sqH: 1, liftPx: -PX },
  { pose: 'idle', ticks: 1, sqW: 1, sqH: -1, liftPx: 0 },
];

const HOP_SEQ_STEPS: readonly SeqStep[] = [
  { pose: 'squash', ticks: 1, sqW: 2, sqH: -1, liftPx: 0 },
  { pose: 'spinHop', ticks: 1, sqW: -1, sqH: 1, liftPx: -2 * PX },
  { pose: 'spinHop', ticks: 1, sqW: 0, sqH: 0, liftPx: -4 * PX },
  { pose: 'spinHop', ticks: 1, sqW: 0, sqH: 0, liftPx: -3 * PX },
  { pose: 'idle', ticks: 1, sqW: 2, sqH: -1, liftPx: 0 },
];

function randBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function ticksBetween(minMs: number, maxMs: number): number {
  return Math.max(1, Math.round(randBetween(minMs, maxMs) / TICK_AWAKE_MS));
}

function readDpr(): number {
  if (typeof window === 'undefined') return 1;
  return clamp(Math.ceil(window.devicePixelRatio || 1), 1, 2);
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
    if (single && !single.locked) {
      single.cx = clamp(single.cx, stageMinCx, stageMaxCx);
    }
    return;
  }

  const span = Math.max(0, stageMaxCx - stageMinCx);
  const pairBodies = (bodies.length - 1) * (ACTOR_SEP_HALF_W * 2);
  const maxFeasibleGap = bodies.length > 1 ? Math.max(-ACTOR_SEP_HALF_W, (span - pairBodies) / (bodies.length - 1)) : minGap;
  const effGap = Math.min(minGap, maxFeasibleGap);

  const ordered = [...bodies].sort((a, b) => a.cx - b.cx);
  for (const item of ordered) {
    if (!item.locked) item.cx = clamp(item.cx, stageMinCx, stageMaxCx);
  }

  for (let iter = 0; iter < 6; iter += 1) {
    let moved = false;
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const left = ordered[i];
      const right = ordered[i + 1];
      if (!left || !right) continue;
      const req = left.halfW + right.halfW + effGap;
      const dist = right.cx - left.cx;
      if (dist >= req - 0.05) continue;
      const overlap = req - dist;
      moved = true;
      if (left.locked && right.locked) continue;
      if (left.locked) {
        right.cx = clamp(right.cx + overlap, stageMinCx, stageMaxCx);
      } else if (right.locked) {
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
  fxCanvas.style.position = 'absolute';
  fxCanvas.style.left = '0';
  fxCanvas.style.bottom = '0';
  fxCanvas.style.pointerEvents = 'none';
  fxCanvas.style.imageRendering = 'pixelated';
  let fxCtx: CanvasRenderingContext2D | null = null;
  let fxReleased = false;

  const releaseFxCanvas = (): void => {
    if (fxReleased && fxCanvas.width === 0 && fxCanvas.height === 0) return;
    fxCanvas.width = 0;
    fxCanvas.height = 0;
    fxCanvas.style.width = '0px';
    fxCanvas.style.height = '0px';
    fxCanvas.style.display = 'none';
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

  const getBoundsX = (): { minX: number; maxX: number } => {
    const rawMax = Math.max(0, Math.round(stageWidth - CANVAS_W));
    const clampedMin = Math.min(rawMax, Math.max(0, minSafeX));
    return { minX: clampedMin, maxX: rawMax };
  };

  const clampActorX = (x: number): number => {
    const { minX, maxX } = getBoundsX();
    return clamp(x, minX, maxX);
  };

  const getActorCx = (pet: PetActor): number => pet.x + ACTOR_CENTER_OFFSET_X;

  const findDirectRider = (holderSp: MascotSpecies): PetActor | null => {
    for (const pet of actors.values()) {
      if (pet.stackedOn === holderSp) return pet;
    }
    return null;
  };

  const getTowerRoot = (sp: MascotSpecies): PetActor | null => {
    let cur = actors.get(sp) ?? null;
    if (!cur) return null;
    const seen = new Set<MascotSpecies>([sp]);
    while (cur.stackedOn !== null) {
      if (seen.has(cur.stackedOn)) break;
      const base = actors.get(cur.stackedOn);
      if (!base) break;
      seen.add(base.species);
      cur = base;
    }
    return cur;
  };

  const getTowerMembers = (sp: MascotSpecies): PetActor[] => {
    const rootPet = getTowerRoot(sp);
    if (!rootPet) return [];
    const chain: PetActor[] = [rootPet];
    const seen = new Set<MascotSpecies>([rootPet.species]);
    let curSp = rootPet.species;
    while (chain.length < 3) {
      const next = findDirectRider(curSp);
      if (!next || seen.has(next.species)) break;
      seen.add(next.species);
      chain.push(next);
      curSp = next.species;
    }
    return chain;
  };

  const getStackTop = (sp: MascotSpecies): PetActor | null => {
    const chain = getTowerMembers(sp);
    return chain.length > 0 ? (chain[chain.length - 1] ?? null) : (actors.get(sp) ?? null);
  };

  const computeWorldFootY = (pet: PetActor): number => {
    if (pet.stackedOn === null) return pet.y;
    const seen = new Set<MascotSpecies>([pet.species]);
    let cur: PetActor = pet;
    let depth = 0;
    while (cur.stackedOn !== null && !seen.has(cur.stackedOn) && depth < 3) {
      const base = actors.get(cur.stackedOn);
      if (!base) break;
      seen.add(cur.stackedOn);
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
    if (pet.dragging || pet.inFlight) return false;
    const rootPet = pet.stackedOn !== null ? getTowerRoot(pet.species) : pet;
    return rootPet !== null && !rootPet.dragging && !rootPet.inFlight && rootPet.clipPose === 'walk';
  };

  const syncDprIfNeeded = (): void => {
    const nextDpr = readDpr();
    if (nextDpr === dpr) return;
    dpr = nextDpr;
    for (const pet of actors.values()) {
      pet.canvas.width = Math.round(CANVAS_W * dpr);
      pet.canvas.height = Math.round(CANVAS_H * dpr);
      pet.lastRenderSig = '';
    }
  };

  const activeSeqStep = (pet: PetActor): SeqStep | null => {
    if (!pet.seq) return null;
    let rem = Math.max(0, tickIdx - pet.seqStartTick);
    for (const st of pet.seq) {
      if (rem < st.ticks) return st;
      rem -= st.ticks;
    }
    pet.seq = null;
    return null;
  };

  const startSeq = (pet: PetActor, steps: readonly SeqStep[]): void => {
    pet.seq = steps;
    pet.seqStartTick = tickIdx;
  };

  const startClip = (
    pet: PetActor,
    pose: MascotPoseKey,
    now: number,
    durationMs: number,
    opts?: {
      sym?: string | null;
      symMs?: number;
      mirror?: boolean;
      facing?: 1 | -1;
      rotDeg?: number;
      param?: number | null;
    },
  ): void => {
    pet.clipPose = pose;
    pet.clipStartTick = tickIdx;
    pet.clipEndsAt = durationMs > 0 ? now + durationMs : 0;
    pet.clipRotDeg = opts?.rotDeg ?? 0;
    pet.clipParam = opts?.param ?? null;
    if (opts?.facing !== undefined) pet.facing = opts.facing;
    pet.mirror = opts?.mirror ?? (pet.facing < 0 && MIRROR_WHEN_LEFT_POSES.has(pose));
    if (pose !== 'walk') pet.walkTargetX = null;
    if (opts?.sym) {
      pet.sym = opts.sym;
      pet.symEndsAt = now + (opts.symMs ?? durationMs);
    }
  };

  const clearClip = (pet: PetActor): void => {
    pet.clipPose = null;
    pet.clipEndsAt = 0;
    pet.clipRotDeg = 0;
    pet.clipParam = null;
    pet.mirror = false;
  };

  const resolvePose = (pet: PetActor, now: number): MascotPoseKey => {
    if (pet.dragging) return 'dangle';
    const st = activeSeqStep(pet);
    if (st) return st.pose;
    if (pet.inFlight && pet.y < -2) {
      if (pet.clipPose && (pet.clipPose === 'spinHop' || pet.clipPose === 'pet' || pet.clipPose === 'happy')) {
        return pet.clipPose;
      }
      return 'dangle';
    }
    if (mode === 'peek') return 'peek';
    if (pet.clipPose && (pet.clipEndsAt === 0 || now < pet.clipEndsAt)) {
      return pet.clipPose;
    }
    if (pet.clipPose && pet.clipEndsAt > 0 && now >= pet.clipEndsAt) {
      clearClip(pet);
    }
    if (mode === 'work') return 'write';
    if (mode === 'sleep') return 'sleep';
    return pet.pose;
  };

  const resolveDozeSym = (pet: PetActor): string | null => {
    if (isLateNightHour()) {
      const ph = (tickIdx + pet.phaseOff) % 10;
      return ph < 5 ? 'sleepBubble0' : 'sleepBubble1';
    }
    const ph = (tickIdx + pet.phaseOff) % 12;
    return ph < 3 ? 'dozeZ0' : ph < 6 ? 'dozeZ1' : ph < 9 ? 'dozeZ2' : 'dozeZ1';
  };

  const computeIdleFx = (
    pet: PetActor,
    poseKey: MascotPoseKey,
    now: number,
  ): {
    blinkStage: MascotBlinkStage;
    breath: boolean;
    earTwitch: 'L' | 'R' | null;
    clawSnap: 'L' | 'R' | null;
    glance: -1 | 0 | 1;
  } => {
    if (tickIdx >= pet.nextBlinkTick) {
      pet.blinkTick = tickIdx;
      pet.blinkDouble = Math.random() < 0.16;
      pet.nextBlinkTick = tickIdx + ticksBetween(2400, 5800) + (pet.blinkDouble ? 5 : 3);
    }
    const bk = tickIdx - pet.blinkTick;
    const seq = pet.blinkDouble ? BLINK_DOUBLE : BLINK_SINGLE;
    const blinkStage: MascotBlinkStage = bk >= 0 && bk < seq.length ? (seq[bk] ?? null) : null;

    if (poseKey !== 'idle' || pet.seq !== null || pet.dragging || pet.inFlight) {
      return { blinkStage, breath: false, earTwitch: null, clawSnap: null, glance: 0 };
    }

    if (tickIdx >= pet.nextBreathTick) {
      pet.breathTick = tickIdx;
      pet.nextBreathTick = tickIdx + ticksBetween(2800, 4200);
    }
    const brk = tickIdx - pet.breathTick;
    const breath = brk >= 0 && brk < 2;

    let earTwitch: 'L' | 'R' | null = null;
    if (pet.species === 'k' || pet.species === 'w') {
      if (tickIdx >= pet.nextTwitchTick) {
        pet.twitchTick = tickIdx;
        pet.twitchLen = Math.random() < 0.5 ? 1 : 2;
        pet.twitchSide = Math.random() < 0.5 ? 'L' : 'R';
        pet.nextTwitchTick = tickIdx + ticksBetween(5800, 9800);
      }
      const tk = tickIdx - pet.twitchTick;
      if (tk >= 0 && tk < pet.twitchLen) earTwitch = pet.twitchSide;
    }

    let clawSnap: 'L' | 'R' | null = null;
    if (pet.species === 'c' || pet.species === 'w') {
      if (tickIdx >= pet.nextSnapTick) {
        pet.snapTick = tickIdx;
        pet.snapSide = Math.random() < 0.5 ? 'L' : 'R';
        pet.nextSnapTick = tickIdx + ticksBetween(7500, 11800);
      }
      const sk = tickIdx - pet.snapTick;
      if (sk >= 0 && sk < 3 && sk % 2 === 0) clawSnap = pet.snapSide;
    }

    if (pet.glanceDir === 0 && now >= pet.nextGlanceAt) {
      pet.glanceDir = Math.random() < 0.5 ? -1 : 1;
      pet.glanceEndsAt = now + randBetween(650, 1750);
      pet.glanceSecond = Math.random() < 0.3;
    } else if (pet.glanceDir !== 0 && now >= pet.glanceEndsAt) {
      if (pet.glanceSecond) {
        pet.glanceDir = pet.glanceDir < 0 ? 1 : -1;
        pet.glanceEndsAt = now + randBetween(520, 1300);
        pet.glanceSecond = false;
      } else {
        pet.glanceDir = 0;
        pet.nextGlanceAt = now + randBetween(4000, 8800);
      }
    }

    return { blinkStage, breath, earTwitch, clawSnap, glance: pet.glanceDir };
  };

  const renderActorCanvas = (pet: PetActor, now: number): void => {
    if (!pet.ctx2d) {
      pet.ctx2d = pet.canvas.getContext('2d');
      if (!pet.ctx2d) return;
    }
    let poseKey = resolvePose(pet, now);
    if (pet.stackedOn !== null && poseKey === 'idle' && Math.abs(pet.balRotDeg) > 1.5) {
      poseKey = 'balance';
    }
    const st = activeSeqStep(pet);
    const fx = computeIdleFx(pet, poseKey, now);
    const hasRider = findDirectRider(pet.species) !== null;
    const effectivePose: MascotPoseKey = hasRider && poseKey === 'idle' ? 'squash' : poseKey;

    const activeSym =
      pet.sym && now < pet.symEndsAt
        ? pet.sym
        : effectivePose === 'sleep'
          ? resolveDozeSym(pet)
          : effectivePose === 'loaf' && tickIdx % 10 < 4
            ? 'z1'
            : null;

    const sqW = st ? st.sqW : 0;
    let sqH = st ? st.sqH : 0;
    if (!st && hasRider && poseKey !== 'idle' && effectivePose !== 'peek') {
      sqH = -1;
    }
    const sulkLift = effectivePose === 'sulk' && tickIdx % 4 >= 2 ? -PX : 0;
    const tyPx = (st ? st.liftPx : 0) + sulkLift;
    const dir: 'left' | 'right' = pet.facing < 0 ? 'left' : 'right';
    const eyeScan: -1 | 0 | 1 =
      effectivePose === 'walk' ? (pet.facing < 0 ? -1 : 1) : fx.glance;
    const mirror =
      effectivePose === 'sulk'
        ? true
        : pet.mirror || (pet.facing < 0 && MIRROR_WHEN_LEFT_POSES.has(effectivePose));

    const layers = composePoseLayers(pet.species, effectivePose, tickIdx, {
      clipTick: Math.max(0, tickIdx - pet.clipStartTick),
      sym: activeSym,
      blinkStage: fx.blinkStage,
      breath: fx.breath,
      earTwitch: fx.earTwitch,
      clawSnap: fx.clawSnap,
      clipParam: pet.clipParam,
      eyeScan,
      dir,
    });

    const layersSig = computeLayersSignature(layers);
    const cw = pet.canvas.width;
    const ch = pet.canvas.height;
    const sig = `${pet.species}|${effectivePose}|${layersSig}|${pet.facing}|${mirror ? 1 : 0}|${sqW}|${sqH}|${tyPx}|${fx.blinkStage ?? ''}|${cw}x${ch}`;
    if (pet.lastRenderSig === sig) return;

    pet.lastRenderSig = sig;
    pet.actorEl.dataset.action = effectivePose;
    renderPixelLayers(pet.ctx2d, CANVAS_W, CANVAS_H, dpr, OX, OY, PX, getPalette(pet.species), layers, {
      mirror,
      tyPx,
      sqW,
      sqH,
      clipBottomY: effectivePose === 'peek' ? ACTOR_ANCHOR_Y : undefined,
    });
  };

  const evalCarrierNod = (pet: PetActor, now: number): number => {
    if (pet.nodStartAt <= 0) return 0;
    const elapsed = now - pet.nodStartAt;
    if (elapsed >= STACK_SETTLE_MS) {
      pet.nodStartAt = 0;
      pet.nodY = 0;
      return 0;
    }
    const t = clamp(elapsed / STACK_SETTLE_MS, 0, 1);
    return Math.sin(Math.PI * t) * pet.nodY;
  };

  const evalStackSettle = (
    pet: PetActor,
    now: number,
  ): { dx: number; dy: number; active: boolean } => {
    if (pet.settleStartAt <= 0) return { dx: 0, dy: 0, active: false };
    const elapsed = now - pet.settleStartAt;
    if (elapsed >= STACK_SETTLE_MS) {
      pet.settleStartAt = 0;
      pet.settleFromX = 0;
      pet.settleFromY = 0;
      return { dx: 0, dy: 0, active: false };
    }
    const t = clamp(elapsed / STACK_SETTLE_MS, 0, 1);
    const inv = 1 - t;
    const dx = pet.settleFromX * inv * inv * inv;
    const dip = Math.sin(Math.PI * t) * (pet.settleFromY <= 2 ? 3 : -2);
    const dy = pet.settleFromY * inv * inv + dip;
    return { dx, dy, active: true };
  };

  const applyActorDomTransform = (pet: PetActor, smoothWalk: boolean, now: number): void => {
    const settle = evalStackSettle(pet, now);
    const nod = evalCarrierNod(pet, now);
    const isSettling = settle.active || pet.nodStartAt > 0;
    const direct = pet.dragging || pet.inFlight || isSettling || !smoothWalk;
    const nextSmooth = !direct;
    if (pet.lastDomSmooth !== nextSmooth) {
      pet.lastDomSmooth = nextSmooth;
      pet.actorEl.style.transition = nextSmooth ? `transform ${TICK_AWAKE_MS}ms linear` : 'none';
    }
    const xVis = pet.x + settle.dx;
    const yBase = mode === 'peek' && !pet.dragging ? PEEK_Y_PX : pet.y + settle.dy + nod;
    const tx = direct ? Math.round(xVis * 100) / 100 : Math.round(xVis);
    const ty = direct ? Math.round(yBase * 100) / 100 : Math.round(yBase);
    if (pet.lastDomX !== tx || pet.lastDomY !== ty) {
      pet.lastDomX = tx;
      pet.lastDomY = ty;
      pet.actorEl.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    }
    const rawRot =
      pet.dragging || pet.inFlight
        ? pet.rotDeg
        : now < pet.clipEndsAt && pet.clipRotDeg !== 0
          ? pet.clipRotDeg
          : pet.stackedOn !== null
            ? pet.balRotDeg
            : 0;
    const rot = Math.abs(rawRot) < 0.1 ? 0 : Math.round(rawRot * 10) / 10;
    if (pet.lastDomRot !== rot) {
      pet.lastDomRot = rot;
      pet.canvas.style.transform = rot !== 0 ? `rotate(${rot}deg)` : '';
    }
  };

  const syncAllStackedFollowers = (now: number, smoothWalk = false): void => {
    for (const pet of actors.values()) {
      if (pet.stackedOn === null && pet.actorEl.dataset.stacked !== undefined) {
        delete pet.actorEl.dataset.stacked;
      }
    }
    for (const rootPet of actors.values()) {
      if (rootPet.stackedOn !== null || rootPet.dragging || rootPet.inFlight) continue;
      const chain = getTowerMembers(rootPet.species);
      if (chain.length < 2) continue;
      const smooth = smoothWalk || rootPet.clipPose === 'walk';
      for (let i = 1; i < chain.length; i += 1) {
        const rider = chain[i];
        const holder = chain[i - 1];
        if (!rider || !holder) continue;
        if (rider.dragging) continue;
        rider.x = rootPet.x;
        rider.y = rootPet.y - i * STACK_STEP_H;
        rider.vx = 0;
        rider.vy = 0;
        rider.rotDeg = 0;
        rider.inFlight = false;
        rider.noSnapFlight = false;
        rider.walkTargetX = null;
        if (!isAfterHolderBeforeFx(holder.actorEl, rider.actorEl)) {
          root.insertBefore(rider.actorEl, fxCanvas);
        }
        if (rider.actorEl.dataset.stacked !== '1') {
          rider.actorEl.dataset.stacked = '1';
        }
        applyActorDomTransform(rider, smooth, now);
      }
    }
  };

  const enforceGroundSeparation = (lockedPet: PetActor | null = null, smooth = false): void => {
    const { minX, maxX } = getBoundsX();
    const minCx = minX + ACTOR_CENTER_OFFSET_X;
    const maxCx = maxX + ACTOR_CENTER_OFFSET_X;
    const bodies: SeparationBody[] = [];
    for (const pet of actors.values()) {
      if (pet.stackedOn !== null || pet.dragging || pet.inFlight || pet.y < -2) continue;
      bodies.push({
        pet,
        cx: getActorCx(pet),
        halfW: ACTOR_SEP_HALF_W,
        locked: pet === lockedPet,
      });
    }
    const now = performance.now();
    if (bodies.length >= 1) {
      resolveGroundSeparation(bodies, minCx, maxCx, ACTOR_SEP_GAP);
      for (const b of bodies) {
        if (b.locked) continue;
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
      if (!inactive || pet.lastRenderSig === '') {
        needsPaint = true;
        break;
      }
    }
    if (!needsPaint) return;
    syncDprIfNeeded();
    syncAllStackedFollowers(now, false);
    for (const pet of actors.values()) {
      if (inactive && pet.lastRenderSig !== '') continue;
      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, isSmoothWalking(pet), now);
    }
  };

  const pushParticle = (p: FxParticle): void => {
    if (paused || isDocHidden() || mode === 'peek') return;
    if (particles.length >= FX_MAX_PARTICLES) particles.shift();
    p.maxAgeS = Math.min(p.maxAgeS, FX_MAX_AGE_CAP_S);
    particles.push(p);
    ensureActiveRaf();
  };

  const spawnHearts = (pet: PetActor, count = 4): void => {
    const baseCx = getActorCx(pet);
    const baseY = FX_CANVAS_H - 54 + pet.y;
    for (let i = 0; i < count; i += 1) {
      pushParticle({
        kind: i % 2 === 0 ? 'heart' : 'miniHeart',
        x: baseCx - 10 + (i - (count - 1) / 2) * 11 + randBetween(-3, 3),
        y: baseY - i * 4 + randBetween(-3, 2),
        vx: randBetween(-6, 6),
        vy: -randBetween(26, 42),
        gravity: -4,
        swayAmp: randBetween(5, 10),
        swayFreq: randBetween(5.5, 8),
        phase: randBetween(0, Math.PI * 2),
        ageS: 0,
        maxAgeS: randBetween(0.95, 1.4),
        colorIdx: i,
        flutter: false,
        alphaFade: true,
      });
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
      pushParticle({
        kind: i % 3 === 0 ? 'sparkPlus' : 'sparkDot',
        x: baseCx + randBetween(-8, 8),
        y: baseY + randBetween(-8, 4),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (gentle ? 24 : 42),
        gravity: 165,
        swayAmp: 0,
        swayFreq: 0,
        phase: 0,
        ageS: 0,
        maxAgeS: gentle ? randBetween(0.55, 0.85) : randBetween(0.7, 1.15),
        colorIdx: i,
        flutter: false,
        alphaFade: true,
      });
    }
  };

  const spawnCoffeeSteam = (pet: PetActor): void => {
    const side = pet.facing < 0 ? -16 : 16;
    const baseCx = getActorCx(pet) + side;
    const baseY = FX_CANVAS_H - 46 + pet.y;
    for (let i = 0; i < 3; i += 1) {
      pushParticle({
        kind: i % 2 === 0 ? 'steam0' : 'steam1',
        x: baseCx + (i - 1) * 4,
        y: baseY - i * 6,
        vx: randBetween(-3, 3),
        vy: -randBetween(16, 24),
        gravity: -2,
        swayAmp: randBetween(3, 6),
        swayFreq: randBetween(4, 6),
        phase: i * 1.4,
        ageS: 0,
        maxAgeS: randBetween(1.0, 1.45),
        colorIdx: i,
        flutter: false,
        alphaFade: true,
      });
    }
  };

  const spawnFlutterButterfly = (pet: PetActor): void => {
    const baseCx = getActorCx(pet) + (pet.facing < 0 ? -18 : 14);
    const baseY = FX_CANVAS_H - 58 + pet.y;
    pushParticle({
      kind: 'bfUp',
      x: baseCx,
      y: baseY,
      vx: pet.facing < 0 ? 12 : -10,
      vy: -10,
      gravity: 4,
      swayAmp: 14,
      swayFreq: 6.5,
      phase: randBetween(0, Math.PI),
      ageS: 0,
      maxAgeS: 1.5,
      colorIdx: pet.species === 'k' ? 1 : 0,
      flutter: true,
      alphaFade: false,
    });
  };

  const stepAndPaintFx = (dtS: number): boolean => {
    if (particles.length === 0) {
      releaseFxCanvas();
      return false;
    }
    fxReleased = false;
    const wCss = Math.max(160, Math.round(stageWidth));
    const hCss = FX_CANVAS_H;
    const tw = Math.round(wCss * dpr);
    const th = Math.round(hCss * dpr);
    if (fxCanvas.style.display === 'none') fxCanvas.style.display = 'block';
    if (fxCanvas.width !== tw || fxCanvas.height !== th) {
      fxCanvas.width = tw;
      fxCanvas.height = th;
      fxCanvas.style.width = `${wCss}px`;
      fxCanvas.style.height = `${hCss}px`;
    }
    if (!fxCtx) fxCtx = fxCanvas.getContext('2d');
    if (!fxCtx) {
      particles.length = 0;
      releaseFxCanvas();
      return false;
    }
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxCtx.clearRect(0, 0, wCss, hCss);
    fxCtx.imageSmoothingEnabled = false;

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      if (!p) continue;
      p.ageS += dtS;
      if (p.ageS >= p.maxAgeS) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dtS;
      p.x += p.vx * dtS;
      p.y += p.vy * dtS;
      const swayX = p.swayAmp !== 0 ? Math.sin(p.ageS * p.swayFreq + p.phase) * p.swayAmp : 0;
      const swayY = p.flutter ? Math.cos(p.ageS * 9 + p.phase) * 5 : 0;
      const drawKind: FxParticleKind = p.flutter
        ? Math.floor(p.ageS * 10) % 2 === 0
          ? 'bfUp'
          : 'bfDn'
        : p.kind;
      const lifeLeft = 1 - p.ageS / p.maxAgeS;
      fxCtx.globalAlpha = p.alphaFade && lifeLeft < 0.35 ? clamp(lifeLeft / 0.35, 0.15, 1) : 1;
      drawFxParticle(fxCtx, drawKind, p.x + swayX, p.y + swayY, p.colorIdx, PX);
    }
    fxCtx.globalAlpha = 1;

    if (particles.length === 0) {
      releaseFxCanvas();
      return false;
    }
    return true;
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

    if (dragRenderDirty) {
      dragRenderDirty = false;
      for (const pet of actors.values()) {
        if (pet.dragging) {
          renderActorCanvas(pet, ts);
          applyActorDomTransform(pet, false, ts);
        }
      }
    }

    const airDrag = Math.pow(0.985, dt * 60);
    const { minX, maxX } = getBoundsX();
    let anyFlight = false;

    for (const pet of actors.values()) {
      if (!pet.inFlight || pet.dragging) continue;
      pet.vy += GRAVITY_PX_S2 * dt;
      pet.vx *= airDrag;
      pet.x += pet.vx * dt;
      pet.y += pet.vy * dt;

      if (pet.x < minX) {
        pet.x = minX;
        pet.vx = Math.abs(pet.vx) * WALL_RESTITUTION;
        pet.facing = 1;
      } else if (pet.x > maxX) {
        pet.x = maxX;
        pet.vx = -Math.abs(pet.vx) * WALL_RESTITUTION;
        pet.facing = -1;
      }

      if (pet.y < ceilingY) {
        pet.y = ceilingY;
        pet.vy = Math.abs(pet.vy) * CEILING_RESTITUTION;
      }

      if (pet.vy >= 0 && trySnapToStack(pet, ts, false)) {
        continue;
      }

      for (const other of actors.values()) {
        if (other === pet || other.dragging || other.inFlight) continue;
        const dx = other.x - pet.x;
        if (Math.abs(dx) < 44 && Math.abs(other.y - pet.y) < 26 && Math.abs(pet.vx) > 95) {
          if ((dx > 0 && pet.vx > 0) || (dx < 0 && pet.vx < 0)) {
            const pushSign: 1 | -1 = dx >= 0 ? 1 : -1;
            pet.vx = -pet.vx * 0.45;
            detachActorFromStack(other, ts);
            startClip(other, 'wow', ts, 850, { sym: 'bang', facing: pushSign < 0 ? 1 : -1 });
            other.vx = clamp(pushSign * 165, -420, 420);
            other.vy = -240;
            other.bounces = 0;
            other.inFlight = true;
            anyFlight = true;
          }
        }
      }

      if (pet.y >= 0) {
        pet.y = 0;
        if (pet.vy > GROUND_BOUNCE_VY && pet.bounces < 2) {
          pet.vy = -pet.vy * GROUND_RESTITUTION;
          pet.vx *= 0.58;
          pet.bounces += 1;
          startSeq(pet, [{ pose: 'flat', ticks: 1, sqW: 2, sqH: -1, liftPx: 0 }]);
          anyFlight = true;
        } else {
          const heavy = pet.vy > 360 || pet.bounces > 0;
          pet.vx = 0;
          pet.vy = 0;
          pet.rotDeg = 0;
          pet.bounces = 0;
          pet.inFlight = false;
          pet.noSnapFlight = false;
          if (!(pet.clipPose === 'pet' && ts < pet.clipEndsAt)) {
            clearClip(pet);
            startSeq(pet, heavy ? LAND_HEAVY_STEPS : LAND_LIGHT_STEPS);
          }
          pet.nextAutoAt = ts + randBetween(5000, 11000);
          enforceGroundSeparation(null, false);
        }
      } else {
        pet.rotDeg = clamp(-pet.vx * 0.014, -14, 14);
        anyFlight = true;
      }

      renderActorCanvas(pet, ts);
      applyActorDomTransform(pet, false, ts);
    }

    let anySettle = false;
    for (const pet of actors.values()) {
      if (pet.settleStartAt > 0 || pet.nodStartAt > 0) {
        anySettle = true;
        break;
      }
    }
    if (anySettle) {
      syncAllStackedFollowers(ts, false);
      let stillSettling = false;
      for (const pet of actors.values()) {
        if (pet.nodStartAt > 0) {
          applyActorDomTransform(pet, isSmoothWalking(pet), ts);
        }
        if (pet.settleStartAt > 0 || pet.nodStartAt > 0) {
          stillSettling = true;
        }
      }
      anySettle = stillSettling;
    }

    const anyFx = stepAndPaintFx(dt);
    if (anyFlight || anyFx || dragRenderDirty || anySettle) {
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
    const prevHolder = pet.stackedOn;
    pet.settleStartAt = 0;
    pet.settleFromX = 0;
    pet.settleFromY = 0;
    pet.nodStartAt = 0;
    pet.nodY = 0;
    pet.balRotDeg = 0;
    if (pet.stackedOn !== null) {
      pet.stackedOn = null;
      delete pet.actorEl.dataset.stacked;
    }
    const prevHolderPet = prevHolder !== null ? (actors.get(prevHolder) ?? null) : null;
    const directRider = findDirectRider(pet.species);
    if (!directRider) {
      if (prevHolderPet) {
        renderActorCanvas(prevHolderPet, now);
      }
      return;
    }
    if (prevHolder !== null && prevHolderPet) {
      const prevRiderX = directRider.x;
      const prevRiderY = directRider.y;
      directRider.stackedOn = prevHolder;
      syncAllStackedFollowers(now, false);
      directRider.settleFromX = prevRiderX - directRider.x;
      directRider.settleFromY = prevRiderY - directRider.y;
      directRider.settleStartAt = now;
      prevHolderPet.nodY = 2.2;
      prevHolderPet.nodStartAt = now;
      renderActorCanvas(prevHolderPet, now);
      ensureActiveRaf();
      return;
    }
    let cur: PetActor | null = directRider;
    const seen = new Set<MascotSpecies>();
    while (cur && !seen.has(cur.species)) {
      seen.add(cur.species);
      const nextRider = findDirectRider(cur.species);
      cur.stackedOn = null;
      delete cur.actorEl.dataset.stacked;
      cur.settleStartAt = 0;
      cur.settleFromX = 0;
      cur.settleFromY = 0;
      cur.nodStartAt = 0;
      cur.nodY = 0;
      cur.balRotDeg = 0;
      cur.vx = 0;
      cur.vy = 0;
      cur.bounces = 0;
      cur.noSnapFlight = false;
      cur.inFlight = true;
      cur = nextRider;
    }
    ensureActiveRaf();
  };

  const trySnapToStack = (mover: PetActor, now: number, fromRelease = false): boolean => {
    if (mode === 'peek' || mover.noSnapFlight) return false;
    const moverChain = getTowerMembers(mover.species);
    const moverIdx = moverChain.indexOf(mover);
    const moverSubChain = moverIdx >= 0 ? moverChain.slice(moverIdx) : [mover];
    const moverChainLen = moverSubChain.length;
    const ownTowerSet = new Set<MascotSpecies>(moverChain.map((p) => p.species));
    const moverCx = getActorCx(mover);

    let bestTop: PetActor | null = null;
    let bestRoot: PetActor | null = null;
    let bestDepth = 1;
    let bestDx = Infinity;

    for (const rootPet of actors.values()) {
      if (rootPet.stackedOn !== null) continue;
      if (ownTowerSet.has(rootPet.species)) continue;
      if (rootPet.dragging || rootPet.inFlight || rootPet.y < -4) continue;

      const baseChain = getTowerMembers(rootPet.species);
      if (baseChain.length + moverChainLen > 3) continue;
      const top = getStackTop(rootPet.species);
      if (!top || top.dragging || top.inFlight) continue;

      const topFootY = computeWorldFootY(top);
      const targetY = topFootY - STACK_STEP_H;
      const minSnapY = fromRelease ? targetY - 26 : targetY - 22;
      const maxSnapY = fromRelease ? topFootY + 4 : targetY + 14;
      const dx = Math.abs(moverCx - getActorCx(top));
      if (dx <= STACK_SNAP_DX && mover.y >= minSnapY && mover.y <= maxSnapY && dx < bestDx) {
        bestDx = dx;
        bestTop = top;
        bestRoot = rootPet;
        bestDepth = baseChain.length;
      }
    }

    if (!bestTop || !bestRoot) return false;

    const targetX = bestRoot.x;
    const targetY = bestRoot.y - bestDepth * STACK_STEP_H;
    const initDx = mover.x - targetX;
    const initDy = mover.y - targetY;

    mover.stackedOn = bestTop.species;
    mover.inFlight = false;
    mover.noSnapFlight = false;
    mover.bounces = 0;
    mover.vx = 0;
    mover.vy = 0;
    mover.rotDeg = 0;
    mover.balRotDeg = 0;
    mover.walkTargetX = null;
    mover.seq = null;
    mover.settleFromX = initDx;
    mover.settleFromY = initDy;
    mover.settleStartAt = now;
    mover.nodY = 0;
    mover.nodStartAt = 0;

    bestTop.blinkTick = tickIdx;
    bestTop.blinkDouble = false;
    bestTop.nextBlinkTick = tickIdx + ticksBetween(2600, 5600);
    bestTop.nodY = 2.5;
    bestTop.nodStartAt = now;
    if (bestTop.clipPose === null) {
      startSeq(bestTop, CARRIER_CUSHION_STEPS);
    }
    if (bestRoot !== bestTop) {
      bestRoot.nodY = 1.8;
      bestRoot.nodStartAt = now;
      if (bestRoot.clipPose === null) {
        startSeq(bestRoot, CARRIER_CUSHION_STEPS);
      }
    }

    startClip(mover, 'happy', now, 900, { sym: 'heart' });
    spawnHearts(mover, 3);
    syncAllStackedFollowers(now, false);
    renderAllActors(now);
    ensureActiveRaf();
    return true;
  };

  const pickWalkTarget = (pet: PetActor): number => {
    const { minX, maxX } = getBoundsX();
    if (maxX - minX < 36) return pet.x;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = Math.round(randBetween(minX, maxX));
      if (Math.abs(candidate - pet.x) < 32) continue;
      let clear = true;
      for (const other of actors.values()) {
        if (other !== pet && other.stackedOn === null && Math.abs(other.x - candidate) < MIN_SIBLING_DIST_PX + 6) {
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
    const closeEnough = Math.abs(sibling.x - pet.x) <= 92;

    if (closeEnough && Math.random() < 0.52) {
      startClip(pet, 'highFive', now, 1600, {
        facing: faceToSib,
        mirror: faceToSib < 0,
        sym: 'spark',
      });
      startClip(sibling, 'highFive', now, 1600, {
        facing: faceBack,
        mirror: faceBack < 0,
        sym: 'heart',
      });
      spawnHearts(sibling, 2);
      spawnSparks(pet, 5, true);
    } else {
      startClip(pet, 'wave', now, 1900, {
        facing: faceToSib,
        mirror: faceToSib < 0,
        sym: 'note',
      });
      startClip(sibling, 'lookNod', now, 1800, {
        facing: faceBack,
        mirror: false,
        param: 2,
      });
    }
    pet.nextAutoAt = now + randBetween(5500, 11000);
    sibling.nextAutoAt = now + randBetween(5500, 11000);
  };

  const pickAutonomousAction = (pet: PetActor, now: number): void => {
    const isStacked = pet.stackedOn !== null;
    const { minX, maxX } = getBoundsX();
    const span = maxX - minX;
    let nearest: PetActor | null = null;
    let nearestDist = Infinity;
    if (!isStacked) {
      for (const other of actors.values()) {
        if (other === pet || other.stackedOn !== null || other.dragging || other.inFlight || other.clipPose !== null) {
          continue;
        }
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
    if (!isStacked && r < 0.36 && span >= 44) {
      const target = pickWalkTarget(pet);
      if (Math.abs(target - pet.x) >= 20) {
        pet.walkTargetX = target;
        const dir: 1 | -1 = target >= pet.x ? 1 : -1;
        startClip(pet, 'walk', now, 0, { facing: dir, mirror: false });
        return;
      }
    }
    if (r < 0.47) {
      pet.facing = 1;
      startClip(pet, pet.species === 'c' ? 'stretch' : 'loaf', now, 4200, { mirror: false });
      return;
    }
    if (r < 0.58) {
      const pose: MascotPoseKey = isLateNightHour() ? 'nightSip' : 'sip';
      startClip(pet, pose, now, 3200, { facing: 1, mirror: false });
      spawnCoffeeSteam(pet);
      return;
    }
    if (r < 0.69) {
      startClip(pet, 'butterflies', now, 4400, { facing: 1, mirror: false });
      spawnFlutterButterfly(pet);
      return;
    }
    if (r < 0.80) {
      const snackPose: MascotPoseKey =
        pet.species === 'k'
          ? Math.random() < 0.65
            ? 'eatFish'
            : 'snack'
          : pet.species === 'w'
            ? Math.random() < 0.55
              ? 'whaleSpout'
              : 'eatFish'
            : Math.random() < 0.55
              ? 'eat'
              : 'snack';
      startClip(pet, snackPose, now, 3800, { facing: 1, mirror: false });
      return;
    }
    if (r < 0.89) {
      startClip(pet, 'mail', now, 3800, { facing: 1, mirror: false });
      return;
    }
    if (r < 0.95) {
      startSeq(pet, HOP_SEQ_STEPS);
      startClip(pet, 'spinHop', now, 900, { sym: 'spark' });
      spawnSparks(pet, 5, true);
      return;
    }
    const extraPose: MascotPoseKey =
      pet.species === 'k'
        ? !isStacked && Math.random() < 0.5
          ? 'chaseDot'
          : 'groom'
        : pet.species === 'c'
          ? isStacked || Math.random() < 0.5
            ? 'polish'
            : 'plant'
          : 'wave';
    startClip(pet, extraPose, now, extraPose === 'plant' ? 4600 : 2800, { facing: 1, mirror: false });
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
        if (pet.dragging || pet.inFlight || pet.seq !== null) return TICK_AWAKE_MS;
        if (pet.clipPose !== null && (pet.clipEndsAt === 0 || now < pet.clipEndsAt)) return TICK_AWAKE_MS;
      }
      return TICK_SLEEP_MS;
    }
    return TICK_AWAKE_MS;
  };

  const updateTowerBalance = (): void => {
    for (const pet of actors.values()) {
      if (pet.stackedOn === null || pet.dragging || pet.inFlight) {
        pet.balRotDeg = 0;
        continue;
      }
      const rootPet = getTowerRoot(pet.species);
      if (!rootPet || rootPet.dragging || rootPet.inFlight) {
        pet.balRotDeg = 0;
        continue;
      }
      const dx = rootPet.x - rootPet.prevX;
      let target = 0;
      if (rootPet.clipPose === 'walk' && Math.abs(dx) > 0.5) {
        const chain = getTowerMembers(rootPet.species);
        const depth = Math.max(1, chain.indexOf(pet));
        const sway = (tickIdx % 2 === 0 ? 1 : -1) * 2.2;
        const scale = depth >= 2 ? 1.25 : 1;
        target = clamp((-dx * 0.65 + sway) * scale, -8, 8);
      }
      pet.balRotDeg =
        Math.abs(target) >= Math.abs(pet.balRotDeg)
          ? target
          : pet.balRotDeg * 0.45 + target * 0.55;
      if (Math.abs(pet.balRotDeg) < 0.4) {
        pet.balRotDeg = 0;
      }
    }
    for (const pet of actors.values()) {
      pet.prevX = pet.x;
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
      if (pet.stackedOn === null) roots.push(pet);
      else riders.push(pet);
    }

    const stepSingleActor = (pet: PetActor): void => {
      if (pet.dragging || pet.inFlight) {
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

      if (pet.stackedOn === null && pet.y !== 0) {
        pet.y = 0;
      }

      if (mode === 'work') {
        if (pet.clipPose && pet.clipPose !== 'salute' && pet.clipPose !== 'worry') {
          clearClip(pet);
        }
        if (pet.clipPose && pet.clipEndsAt > 0 && now >= pet.clipEndsAt) {
          clearClip(pet);
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
        return;
      }

      if (mode === 'sleep') {
        if (pet.clipPose && pet.clipEndsAt > 0 && now >= pet.clipEndsAt) {
          clearClip(pet);
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
        return;
      }

      if (pet.stackedOn !== null && pet.clipPose === 'walk') {
        clearClip(pet);
      }

      if (pet.clipPose === 'walk') {
        const target = pet.walkTargetX ?? pet.x;
        const delta = target - pet.x;
        const stepDir: 1 | -1 = delta >= 0 ? 1 : -1;
        let blockedBySibling: PetActor | null = null;
        const proposedX = pet.x + stepDir * WALK_STEP_PX;

        for (const other of actors.values()) {
          if (other === pet || other.stackedOn !== null || other.dragging || other.inFlight) continue;
          const distNow = Math.abs(other.x - pet.x);
          const distNext = Math.abs(other.x - proposedX);
          if (distNext < MIN_SIBLING_DIST_PX && distNext < distNow) {
            blockedBySibling = other;
            break;
          }
        }

        if (blockedBySibling) {
          clearClip(pet);
          if (now - lastSocialAt > 4000 && blockedBySibling.clipPose === null) {
            triggerSiblingDuet(pet, blockedBySibling, now);
          } else {
            pet.nextAutoAt = now + randBetween(5000, 10000);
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
          pet.nextAutoAt = now + randBetween(5000, 11000);
          enforceGroundSeparation(pet, true);
          renderActorCanvas(pet, now);
          applyActorDomTransform(pet, true, now);
          syncAllStackedFollowers(now, true);
        } else {
          pet.facing = stepDir;
          pet.x = clampActorX(proposedX);
          renderActorCanvas(pet, now);
          applyActorDomTransform(pet, true, now);
          syncAllStackedFollowers(now, true);
        }
        return;
      }

      if (pet.clipPose !== null) {
        if (
          (pet.clipPose === 'sip' || pet.clipPose === 'nightSip' || pet.clipPose === 'feedCoffee') &&
          (tickIdx - pet.clipStartTick) === 9
        ) {
          spawnCoffeeSteam(pet);
        }
        if (pet.clipEndsAt > 0 && now >= pet.clipEndsAt) {
          clearClip(pet);
          pet.nextAutoAt = now + randBetween(5000, 11000);
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, isSmoothWalking(pet), now);
        return;
      }

      if (pet.seq === null && now >= pet.nextAutoAt && !(pet.stackedOn !== null && isSmoothWalking(pet))) {
        pickAutonomousAction(pet, now);
      }

      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, isSmoothWalking(pet), now);
    };

    for (const rootPet of roots) {
      stepSingleActor(rootPet);
    }
    updateTowerBalance();
    for (const riderPet of riders) {
      stepSingleActor(riderPet);
    }

    enforceGroundSeparation(null, anyWalkStep);
    scheduleTick(now);
  };

  const scheduleTick = (now = performance.now()): void => {
    stopTicker();
    if (paused || isDocHidden() || actors.size === 0) return;
    tickTimer = window.setTimeout(runTick, getNextTickDelay(now));
  };

  const computeHomePositions = (list: readonly PetActor[]): number[] => {
    const { minX, maxX } = getBoundsX();
    const out: number[] = [];
    const n = list.length;
    if (n === 0) return out;
    const avail = Math.max(0, maxX - minX);
    const step = n > 1 ? Math.min(RIGHT_SPAWN_STEP, Math.max(MIN_SIBLING_DIST_PX, Math.floor(avail / n))) : RIGHT_SPAWN_STEP;
    const rightmost = clamp(Math.round(stageWidth - RIGHT_SPAWN_FIRST_OFFSET), minX, maxX);
    for (let i = 0; i < n; i += 1) {
      const idxFromRight = n - 1 - i;
      out.push(clamp(rightmost - idxFromRight * step, minX, maxX));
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
        if (pet.stackedOn === null) pet.y = 0;
        if (hasValidLayout) pet.placed = true;
      } else if (!pet.dragging) {
        pet.x = clampActorX(pet.x);
        if (pet.walkTargetX !== null) {
          pet.walkTargetX = clampActorX(pet.walkTargetX);
        }
      }
    }
    enforceGroundSeparation(null, false);
    for (const pet of list) {
      pet.prevX = pet.x;
      applyActorDomTransform(pet, false, now);
    }
  };

  const attachPointerListeners = (pet: PetActor): (() => void) => {
    const el = pet.actorEl;
    let pointerId: number | null = null;
    let startClientX = 0;
    let startClientY = 0;
    let stageLeft = 0;
    let stageBottom = 0;
    let grabOffsetX = 0;
    let grabOffsetY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let lastMoveTs = 0;
    let moved = false;
    let winDragBound = false;

    const detachWinDrag = (): void => {
      if (!winDragBound) return;
      winDragBound = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('blur', onWindowBlur);
    };

    const attachWinDrag = (): void => {
      if (winDragBound) return;
      winDragBound = true;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
      window.addEventListener('blur', onWindowBlur);
    };

    const abortActiveDrag = (): void => {
      detachWinDrag();
      if (pointerId === null) return;
      if (el.hasPointerCapture(pointerId)) {
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          void 0;
        }
      }
      pointerId = null;
      moved = false;
      pet.dragging = false;
      pet.vx = 0;
      pet.vy = 0;
      pet.rotDeg = 0;
      delete el.dataset.dragging;
      const now = performance.now();
      if (pet.stackedOn !== null) {
        pet.inFlight = false;
        syncAllStackedFollowers(now, false);
      } else if (pet.y < 0 && !paused && !isDocHidden()) {
        pet.inFlight = true;
        ensureActiveRaf();
      } else {
        pet.inFlight = false;
        pet.y = 0;
        applyActorDomTransform(pet, false, now);
      }
    };

    const onWindowBlur = (): void => {
      abortActiveDrag();
    };

    pet.cancelDrag = abortActiveDrag;

    const onPointerDown = (ev: PointerEvent): void => {
      if (ev.button !== 0 || pointerId !== null || paused || mode === 'peek') return;
      ev.preventDefault();
      ev.stopPropagation();

      const rect = root.getBoundingClientRect();
      if (rect.width >= MIN_VALID_STAGE_WIDTH) {
        stageWidth = rect.width;
        hasValidLayout = true;
      }
      stageLeft = rect.left;
      stageBottom = rect.bottom;
      ceilingY = -Math.max(240, Math.min(520, stageBottom - CANVAS_H));

      pointerId = ev.pointerId;
      startClientX = ev.clientX;
      startClientY = ev.clientY;
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      lastMoveTs = performance.now();
      grabOffsetX = ev.clientX - (stageLeft + pet.x);
      grabOffsetY = ev.clientY - (stageBottom - CANVAS_H + pet.y);
      moved = false;

      pet.vx = 0;
      pet.vy = 0;
      pet.rotDeg = 0;
      pet.bounces = 0;
      pet.inFlight = false;
      pet.noSnapFlight = false;
      pet.walkTargetX = null;
      pet.seq = null;

      if (el.nextSibling !== fxCanvas) {
        root.insertBefore(el, fxCanvas);
      }
      if (findDirectRider(pet.species) !== null) {
        syncAllStackedFollowers(lastMoveTs, false);
      }
      try {
        el.setPointerCapture(pointerId);
      } catch {
        void 0;
      }
      attachWinDrag();
      onWake();
      scheduleTick();
    };

    const onPointerMove = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      if (ev.pointerType === 'mouse' && (ev.buttons & 1) === 0) {
        onPointerEnd(ev);
        return;
      }
      const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
      if (!moved && dist >= DRAG_THRESHOLD_PX) {
        moved = true;
        pet.dragging = true;
        detachActorFromStack(pet, performance.now());
        clearClip(pet);
        el.dataset.dragging = '1';
      }
      if (!moved) return;

      const now = performance.now();
      const dtS = Math.max(0.006, (now - lastMoveTs) / 1000);
      const instVx = (ev.clientX - lastClientX) / dtS;
      const instVy = (ev.clientY - lastClientY) / dtS;
      pet.vx = pet.vx * 0.4 + instVx * 0.6;
      pet.vy = pet.vy * 0.4 + instVy * 0.6;
      if (Math.abs(pet.vx) > 45) pet.facing = pet.vx > 0 ? 1 : -1;
      pet.rotDeg = clamp(-pet.vx * 0.012, -14, 14);

      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      lastMoveTs = now;

      const { minX, maxX } = getBoundsX();
      pet.x = clamp(ev.clientX - stageLeft - grabOffsetX, minX, maxX);
      pet.y = clamp(ev.clientY - stageBottom + CANVAS_H - grabOffsetY, ceilingY, 0);

      dragRenderDirty = true;
      ensureActiveRaf();
    };

    const onPointerEnd = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      detachWinDrag();
      if (el.hasPointerCapture(pointerId)) {
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          void 0;
        }
      }
      pointerId = null;
      const wasDragging = pet.dragging;
      pet.dragging = false;
      delete el.dataset.dragging;
      const now = performance.now();

      if (!moved && !wasDragging) {
        if (now - pet.lastPokeAt > 4200) pet.pokeCount = 0;
        pet.pokeCount += 1;
        pet.lastPokeAt = now;

        if (ev.altKey) {
          startClip(pet, 'feedCoffee', now, 2400, { sym: 'heart', facing: 1, mirror: false });
          spawnCoffeeSteam(pet);
          spawnHearts(pet, 3);
        } else if (pet.pokeCount <= 3) {
          startClip(pet, 'pet', now, 1350, { sym: 'heart' });
          spawnHearts(pet, 4);
          if (pet.stackedOn === null && findDirectRider(pet.species) === null) {
            pet.vy = -330;
            pet.vx = 0;
            pet.bounces = 0;
            pet.inFlight = true;
            ensureActiveRaf();
          } else {
            startSeq(pet, LAND_LIGHT_STEPS);
          }
        } else if (pet.pokeCount === 4) {
          startClip(pet, 'poke', now, 1000, { sym: 'note' });
          spawnSparks(pet, 6, true);
        } else if (pet.pokeCount === 5) {
          startClip(pet, 'tilt', now, 1150, { sym: 'q', rotDeg: -9 });
        } else {
          pet.pokeCount = 0;
          startClip(pet, 'sulk', now, 2600, { sym: 'vein', mirror: true });
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
        scheduleTick(now);
        return;
      }

      moved = false;
      if (now - lastMoveTs > STALE_VEL_GUARD_MS) {
        pet.vx = 0;
        pet.vy = 0;
      } else {
        pet.vx = clamp(pet.vx, -1450, 1450);
        pet.vy = clamp(pet.vy, -1450, 650);
      }

      if (Math.hypot(pet.vx, pet.vy) < 620 && trySnapToStack(pet, now, true)) {
        scheduleTick(now);
        return;
      }

      if (pet.y >= -1 && Math.abs(pet.vy) < 85 && Math.abs(pet.vx) < 65) {
        pet.y = 0;
        pet.vx = 0;
        pet.vy = 0;
        pet.rotDeg = 0;
        startSeq(pet, LAND_LIGHT_STEPS);
        enforceGroundSeparation(null, false);
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
      } else {
        pet.bounces = 0;
        pet.inFlight = true;
        ensureActiveRaf();
      }
      scheduleTick(now);
    };

    const onDblClick = (ev: MouseEvent): void => {
      if (paused || mode === 'peek') return;
      ev.preventDefault();
      ev.stopPropagation();
      onWake();
      const now = performance.now();
      const wasStacked = pet.stackedOn !== null;
      detachActorFromStack(pet, now);
      pet.pokeCount = 0;
      pet.vy = -560;
      pet.vx = wasStacked ? (Math.random() < 0.5 ? -1 : 1) * randBetween(85, 145) : randBetween(-85, 85);
      pet.bounces = 0;
      pet.noSnapFlight = wasStacked;
      pet.inFlight = true;
      startClip(pet, 'spinHop', now, 1050, { sym: 'spark' });
      spawnSparks(pet, 8, false);
      ensureActiveRaf();
      scheduleTick(now);
    };

    const onContextMenu = (ev: MouseEvent): void => {
      if (paused || mode === 'peek') return;
      ev.preventDefault();
      ev.stopPropagation();
      onWake();
      const now = performance.now();
      pet.pokeCount = 0;
      const foodPose: MascotPoseKey = pet.species === 'k' ? 'eatFish' : 'feedDonut';
      startClip(pet, foodPose, now, 2600, { sym: 'heart', facing: 1, mirror: false });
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
      pet.cancelDrag = null;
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
    canvas.style.width = `${CANVAS_W}px`;
    canvas.style.height = `${CANVAS_H}px`;
    canvas.style.display = 'block';
    canvas.style.imageRendering = 'pixelated';
    canvas.style.transformOrigin = `${ACTOR_CENTER_OFFSET_X}px ${ACTOR_ANCHOR_Y}px`;
    actorEl.appendChild(canvas);

    const now = performance.now();
    const phaseSeed = species === 'k' ? 7 : species === 'w' ? 13 : 0;
    const pet: PetActor = {
      species,
      actorEl,
      canvas,
      ctx2d: canvas.getContext('2d'),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rotDeg: 0,
      facing: 1,
      mirror: false,
      pose: 'idle',
      clipPose: null,
      clipStartTick: 0,
      clipEndsAt: 0,
      clipRotDeg: 0,
      clipParam: null,
      sym: null,
      symEndsAt: 0,
      seq: null,
      seqStartTick: 0,
      walkTargetX: null,
      nextAutoAt: now + randBetween(4800, 9600) + index * 1100,
      phaseOff: index * 4 + phaseSeed,
      blinkTick: -99,
      blinkDouble: false,
      nextBlinkTick: tickIdx + phaseSeed + ticksBetween(2200, 5200),
      breathTick: -99,
      nextBreathTick: tickIdx + phaseSeed + ticksBetween(2400, 4000),
      twitchTick: -99,
      twitchLen: 1,
      twitchSide: 'R',
      nextTwitchTick: tickIdx + phaseSeed + ticksBetween(5200, 9200),
      snapTick: -99,
      snapSide: 'R',
      nextSnapTick: tickIdx + phaseSeed + ticksBetween(6500, 10500),
      glanceDir: 0,
      glanceEndsAt: 0,
      glanceSecond: false,
      nextGlanceAt: now + randBetween(3200, 7200),
      pokeCount: 0,
      lastPokeAt: 0,
      stackedOn: null,
      settleFromX: 0,
      settleFromY: 0,
      settleStartAt: 0,
      nodY: 0,
      nodStartAt: 0,
      balRotDeg: 0,
      prevX: 0,
      noSnapFlight: false,
      dragging: false,
      inFlight: false,
      bounces: 0,
      placed: false,
      cancelDrag: null,
      lastRenderSig: '',
      lastDomX: Number.NaN,
      lastDomY: Number.NaN,
      lastDomRot: Number.NaN,
      lastDomSmooth: false,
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
        pet.canvas.width = 0;
        pet.canvas.height = 0;
        pet.ctx2d = null;
        pet.actorEl.remove();
        actors.delete(sp);
      }
    }
    for (const rider of actors.values()) {
      if (rider.stackedOn !== null && !actors.has(rider.stackedOn)) {
        rider.stackedOn = null;
        delete rider.actorEl.dataset.stacked;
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
      if (pet.actorEl.parentElement !== root) {
        root.insertBefore(pet.actorEl, fxCanvas);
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
        pet.stackedOn = null;
        delete pet.actorEl.dataset.stacked;
        pet.settleStartAt = 0;
        pet.settleFromX = 0;
        pet.settleFromY = 0;
        pet.nodStartAt = 0;
        pet.nodY = 0;
        pet.balRotDeg = 0;
        pet.noSnapFlight = false;
        pet.cancelDrag?.();
        pet.inFlight = false;
        pet.vx = 0;
        pet.vy = 0;
        pet.rotDeg = 0;
        pet.y = 0;
        clearClip(pet);
        pet.seq = null;
      } else if (!pet.dragging && !pet.inFlight) {
        if (pet.stackedOn === null) pet.y = 0;
        if (next === 'work') {
          clearClip(pet);
          pet.seq = null;
        } else if (next === 'sleep') {
          pet.seq = null;
          if (prev !== 'sleep') {
            const yawnPose: MascotPoseKey = isLateNightHour() ? 'nightSip' : pet.species === 'k' ? 'yawnStretch' : 'yawn';
            const yawnDur = yawnPose === 'yawnStretch' ? 2400 : 1760;
            startClip(pet, yawnPose, now, yawnDur + idx * 240, { facing: 1, mirror: false });
          } else {
            clearClip(pet);
          }
        } else if (prev === 'sleep') {
          const wakePose: MascotPoseKey = pet.species === 'w' ? 'whaleSpout' : 'stretch';
          startClip(pet, wakePose, now, 1280, { facing: 1, mirror: false });
          pet.nextAutoAt = now + randBetween(5000, 11000);
        } else if (prev === 'work' || prev === 'peek') {
          clearClip(pet);
          pet.nextAutoAt = now + randBetween(5000, 11000);
        }
      }
      idx += 1;
    }

    if (next === 'peek') {
      enforceGroundSeparation(null, false);
    } else {
      syncAllStackedFollowers(now, false);
    }
    renderAllActors(now);
    scheduleTick(now);
  };

  const setStageBounds = (width: number, nextMinSafeX = minSafeX): void => {
    const cleanMin = Math.max(0, Math.round(Number.isFinite(nextMinSafeX) ? nextMinSafeX : 0));
    const widthValid = Number.isFinite(width) && width >= MIN_VALID_STAGE_WIDTH;
    if (!widthValid && cleanMin === minSafeX) return;

    const firstValidMeasurement = widthValid && !hasValidLayout;
    if (widthValid) {
      stageWidth = Math.round(width);
      hasValidLayout = true;
    }
    minSafeX = cleanMin;
    syncActorLayout(firstValidMeasurement);
    renderAllActors(performance.now());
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
      pet.cancelDrag?.();
      pet.noSnapFlight = false;
      pet.settleStartAt = 0;
      pet.settleFromX = 0;
      pet.settleFromY = 0;
      pet.nodStartAt = 0;
      pet.nodY = 0;
      pet.balRotDeg = 0;
      if (pet.inFlight) {
        pet.inFlight = false;
        pet.vx = 0;
        pet.vy = 0;
        pet.rotDeg = 0;
      }
      if (pet.stackedOn === null) {
        pet.y = 0;
      }
      if (pet.pose === 'dangle') {
        pet.pose = 'idle';
      }
      if (pet.clipPose === 'dangle' || pet.clipPose === 'walk') {
        clearClip(pet);
      }
      pet.seq = null;
    }
    enforceGroundSeparation(null, false);
    syncDprIfNeeded();
    for (const pet of actors.values()) {
      pet.prevX = pet.x;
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
      if (!pet.dragging && !pet.inFlight) eligible.push(pet);
    }
    if (eligible.length === 0) return;
    const now = performance.now();

    if (kind === 'complete') {
      const list = eligible;
      const first = list[0];
      const second = list[1];
      for (const pet of list) {
        let face: 1 | -1 = 1;
        if (first && second) {
          const partner = pet === first ? second : first;
          face = partner.x >= pet.x ? 1 : -1;
        }
        const celPose: MascotPoseKey = pet.species === 'w' ? 'whaleSpout' : Math.random() < 0.35 ? 'cheerSticks' : 'happy';
        startClip(pet, celPose, now, 2000, {
          facing: face,
          mirror: false,
          sym: pet.species === 'c' ? 'heart' : 'spark',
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
        startClip(picked, 'mail', now, 3400, { facing: 1, mirror: false });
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
    for (const pet of actors.values()) {
      pet.canvas.width = 0;
      pet.canvas.height = 0;
      pet.ctx2d = null;
      pet.actorEl.remove();
    }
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
