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
  return clamp(Math.round(window.devicePixelRatio || 1), 1, 2);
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
    const poseKey = resolvePose(pet, now);
    const st = activeSeqStep(pet);
    const fx = computeIdleFx(pet, poseKey, now);

    const activeSym =
      pet.sym && now < pet.symEndsAt
        ? pet.sym
        : poseKey === 'sleep'
          ? resolveDozeSym(pet)
          : poseKey === 'loaf' && tickIdx % 10 < 4
            ? 'z1'
            : null;

    const sqW = st ? st.sqW : 0;
    const sqH = st ? st.sqH : 0;
    const sulkLift = poseKey === 'sulk' && tickIdx % 4 >= 2 ? -PX : 0;
    const tyPx = (st ? st.liftPx : 0) + sulkLift;
    const dir: 'left' | 'right' = pet.facing < 0 ? 'left' : 'right';
    const eyeScan: -1 | 0 | 1 =
      poseKey === 'walk' ? (pet.facing < 0 ? -1 : 1) : fx.glance;
    const mirror =
      poseKey === 'sulk'
        ? true
        : pet.mirror || (pet.facing < 0 && MIRROR_WHEN_LEFT_POSES.has(poseKey));

    const layers = composePoseLayers(pet.species, poseKey, tickIdx, {
      clipTick: Math.max(0, tickIdx - pet.clipStartTick),
      sym: activeSym,
      blinkStage: fx.blinkStage,
      breath: fx.breath,
      earTwitch: fx.earTwitch,
      clawSnap: fx.clawSnap,
      clipParam: pet.clipParam,
      eyeScan,
      noShadow: pet.dragging || pet.y < -2 || poseKey === 'peek',
      dir,
    });

    const layersSig = computeLayersSignature(layers);
    const cw = pet.canvas.width;
    const ch = pet.canvas.height;
    const sig = `${pet.species}|${poseKey}|${layersSig}|${pet.facing}|${mirror ? 1 : 0}|${sqW}|${sqH}|${tyPx}|${fx.blinkStage ?? ''}|${cw}x${ch}`;
    if (pet.lastRenderSig === sig) return;

    pet.lastRenderSig = sig;
    pet.actorEl.dataset.action = poseKey;
    renderPixelLayers(pet.ctx2d, CANVAS_W, CANVAS_H, dpr, OX, OY, PX, getPalette(pet.species), layers, {
      mirror,
      tyPx,
      sqW,
      sqH,
      clipBottomY: poseKey === 'peek' ? ACTOR_ANCHOR_Y : undefined,
    });
  };

  const applyActorDomTransform = (pet: PetActor, smoothWalk: boolean, now: number): void => {
    const direct = pet.dragging || pet.inFlight || !smoothWalk;
    const nextSmooth = !direct;
    if (pet.lastDomSmooth !== nextSmooth) {
      pet.lastDomSmooth = nextSmooth;
      pet.actorEl.style.transition = nextSmooth ? `transform ${TICK_AWAKE_MS}ms linear` : 'none';
    }
    const yBase = mode === 'peek' && !pet.dragging ? PEEK_Y_PX : pet.y;
    const tx = direct ? Math.round(pet.x * 100) / 100 : Math.round(pet.x);
    const ty = direct ? Math.round(yBase * 100) / 100 : Math.round(yBase);
    if (pet.lastDomX !== tx || pet.lastDomY !== ty) {
      pet.lastDomX = tx;
      pet.lastDomY = ty;
      pet.actorEl.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    }
    const rawRot = pet.dragging || pet.inFlight ? pet.rotDeg : now < pet.clipEndsAt ? pet.clipRotDeg : 0;
    const rot = Math.abs(rawRot) < 0.1 ? 0 : Math.round(rawRot * 10) / 10;
    if (pet.lastDomRot !== rot) {
      pet.lastDomRot = rot;
      pet.canvas.style.transform = rot !== 0 ? `rotate(${rot}deg)` : '';
    }
  };

  const enforceGroundSeparation = (lockedPet: PetActor | null = null, smooth = false): void => {
    const { minX, maxX } = getBoundsX();
    const minCx = minX + ACTOR_CENTER_OFFSET_X;
    const maxCx = maxX + ACTOR_CENTER_OFFSET_X;
    const bodies: SeparationBody[] = [];
    for (const pet of actors.values()) {
      if (pet.dragging || pet.inFlight || pet.y < -2) continue;
      bodies.push({
        pet,
        cx: getActorCx(pet),
        halfW: ACTOR_SEP_HALF_W,
        locked: pet === lockedPet,
      });
    }
    if (bodies.length >= 2) {
      resolveGroundSeparation(bodies, minCx, maxCx, ACTOR_SEP_GAP);
      const now = performance.now();
      for (const b of bodies) {
        if (b.locked) continue;
        const nextX = clampActorX(Math.round(b.cx - ACTOR_CENTER_OFFSET_X));
        if (Math.abs(nextX - b.pet.x) >= 0.5) {
          b.pet.x = nextX;
          applyActorDomTransform(b.pet, smooth, now);
        }
      }
    }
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
    for (const pet of actors.values()) {
      if (inactive && pet.lastRenderSig !== '') continue;
      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, !pet.dragging && !pet.inFlight && pet.clipPose === 'walk', now);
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

      for (const other of actors.values()) {
        if (other === pet || other.dragging || other.inFlight) continue;
        const dx = other.x - pet.x;
        if (Math.abs(dx) < 44 && Math.abs(other.y - pet.y) < 26 && Math.abs(pet.vx) > 95) {
          if ((dx > 0 && pet.vx > 0) || (dx < 0 && pet.vx < 0)) {
            const pushSign: 1 | -1 = dx >= 0 ? 1 : -1;
            pet.vx = -pet.vx * 0.45;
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

    const anyFx = stepAndPaintFx(dt);
    if (anyFlight || anyFx || dragRenderDirty) {
      activeRafId = window.requestAnimationFrame(stepActiveRaf);
    } else {
      lastRafTs = 0;
    }
  };

  const ensureActiveRaf = (): void => {
    if (paused || isDocHidden() || activeRafId !== null) return;
    lastRafTs = performance.now();
    activeRafId = window.requestAnimationFrame(stepActiveRaf);
  };

  const pickWalkTarget = (pet: PetActor): number => {
    const { minX, maxX } = getBoundsX();
    if (maxX - minX < 36) return pet.x;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = Math.round(randBetween(minX, maxX));
      if (Math.abs(candidate - pet.x) < 32) continue;
      let clear = true;
      for (const other of actors.values()) {
        if (other !== pet && Math.abs(other.x - candidate) < MIN_SIBLING_DIST_PX + 6) {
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
    const { minX, maxX } = getBoundsX();
    const span = maxX - minX;
    let nearest: PetActor | null = null;
    let nearestDist = Infinity;
    for (const other of actors.values()) {
      if (other === pet || other.dragging || other.inFlight || other.clipPose !== null) continue;
      const d = Math.abs(other.x - pet.x);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = other;
      }
    }

    const r = Math.random();
    if (nearest && now - lastSocialAt > 7500 && r < 0.16) {
      triggerSiblingDuet(pet, nearest, now);
      return;
    }
    if (r < 0.36 && span >= 44) {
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
        ? Math.random() < 0.5
          ? 'chaseDot'
          : 'groom'
        : pet.species === 'c'
          ? Math.random() < 0.5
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

  const runTick = (): void => {
    tickTimer = null;
    if (paused || isDocHidden() || actors.size === 0) return;

    const now = performance.now();
    tickIdx += 1;

    for (const pet of actors.values()) {
      if (pet.dragging || pet.inFlight) {
        renderActorCanvas(pet, now);
        continue;
      }

      if (mode === 'peek') {
        clearClip(pet);
        pet.seq = null;
        pet.y = 0;
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
        continue;
      }

      if (pet.y !== 0) {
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
        continue;
      }

      if (mode === 'sleep') {
        if (pet.clipPose && pet.clipEndsAt > 0 && now >= pet.clipEndsAt) {
          clearClip(pet);
        }
        renderActorCanvas(pet, now);
        applyActorDomTransform(pet, false, now);
        continue;
      }

      if (pet.clipPose === 'walk') {
        const target = pet.walkTargetX ?? pet.x;
        const delta = target - pet.x;
        const stepDir: 1 | -1 = delta >= 0 ? 1 : -1;
        let blockedBySibling: PetActor | null = null;
        const proposedX = pet.x + stepDir * WALK_STEP_PX;

        for (const other of actors.values()) {
          if (other === pet || other.dragging || other.inFlight) continue;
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
          continue;
        }

        if (Math.abs(delta) <= WALK_STEP_PX) {
          pet.x = clampActorX(target);
          clearClip(pet);
          pet.nextAutoAt = now + randBetween(5000, 11000);
          enforceGroundSeparation(pet, true);
          renderActorCanvas(pet, now);
          applyActorDomTransform(pet, true, now);
        } else {
          pet.facing = stepDir;
          pet.x = clampActorX(proposedX);
          renderActorCanvas(pet, now);
          applyActorDomTransform(pet, true, now);
        }
        continue;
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
        applyActorDomTransform(pet, false, now);
        continue;
      }

      if (pet.seq === null && now >= pet.nextAutoAt) {
        pickAutonomousAction(pet, now);
      }

      renderActorCanvas(pet, now);
      applyActorDomTransform(pet, false, now);
    }

    enforceGroundSeparation(null, false);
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
        pet.y = 0;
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

    const abortActiveDrag = (): void => {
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
      if (pet.y < 0) {
        pet.inFlight = true;
        ensureActiveRaf();
      } else {
        pet.y = 0;
        applyActorDomTransform(pet, false, performance.now());
      }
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
      pet.walkTargetX = null;
      pet.seq = null;

      root.insertBefore(el, fxCanvas);
      try {
        el.setPointerCapture(pointerId);
      } catch {
        void 0;
      }
      onWake();
      scheduleTick();
    };

    const onPointerMove = (ev: PointerEvent): void => {
      if (pointerId === null || ev.pointerId !== pointerId) return;
      const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
      if (!moved && dist >= DRAG_THRESHOLD_PX) {
        moved = true;
        pet.dragging = true;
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
          pet.vy = -330;
          pet.vx = 0;
          pet.bounces = 0;
          pet.inFlight = true;
          ensureActiveRaf();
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
      pet.pokeCount = 0;
      pet.vy = -560;
      pet.vx = randBetween(-85, 85);
      pet.bounces = 0;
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
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerEnd);
    el.addEventListener('pointercancel', onPointerEnd);
    el.addEventListener('dblclick', onDblClick);
    el.addEventListener('contextmenu', onContextMenu);

    return () => {
      abortActiveDrag();
      pet.cancelDrag = null;
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerEnd);
      el.removeEventListener('pointercancel', onPointerEnd);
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
        pet.cancelDrag?.();
        pet.inFlight = false;
        pet.vx = 0;
        pet.vy = 0;
        pet.rotDeg = 0;
        pet.y = 0;
        clearClip(pet);
        pet.seq = null;
      } else if (!pet.dragging && !pet.inFlight) {
        pet.y = 0;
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

  const setPaused = (nextPaused: boolean): void => {
    if (paused === nextPaused) return;
    paused = nextPaused;
    if (paused) {
      root.dataset.slateV2Paused = '1';
      stopTicker();
      stopActiveRaf();
      particles.length = 0;
      releaseFxCanvas();
      const now = performance.now();
      for (const pet of actors.values()) {
        pet.cancelDrag?.();
        if (pet.inFlight) {
          pet.inFlight = false;
          pet.vx = 0;
          pet.vy = 0;
          pet.rotDeg = 0;
          pet.y = 0;
          applyActorDomTransform(pet, false, now);
        }
      }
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
      stopTicker();
      stopActiveRaf();
      particles.length = 0;
      releaseFxCanvas();
      for (const pet of actors.values()) pet.cancelDrag?.();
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
