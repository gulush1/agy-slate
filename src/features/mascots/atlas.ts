import type { MascotSpecies } from '../../shared/config';

export type MascotState = 'idle' | 'work' | 'sleep' | 'peek';
export type MascotBlinkStage = 'half' | 'closed' | null;
export type FxParticleKind = 'heart' | 'miniHeart' | 'sparkPlus' | 'sparkDot' | 'bfUp' | 'bfDn' | 'steam0' | 'steam1';

export type MascotPoseKey =
  | 'idle'
  | 'walk'
  | 'write'
  | 'work'
  | 'loaf'
  | 'sleep'
  | 'doze'
  | 'yawn'
  | 'yawnStretch'
  | 'stretch'
  | 'catStretch'
  | 'peek'
  | 'pet'
  | 'happy'
  | 'poke'
  | 'jiggle'
  | 'highFive'
  | 'cheer'
  | 'cheerSticks'
  | 'chatGreet'
  | 'salute'
  | 'dangle'
  | 'flat'
  | 'land'
  | 'squash'
  | 'sip'
  | 'feedCoffee'
  | 'nightSip'
  | 'polish'
  | 'butterfly'
  | 'butterflies'
  | 'snack'
  | 'feedDonut'
  | 'eat'
  | 'eatFish'
  | 'whaleSpout'
  | 'mail'
  | 'letter'
  | 'wave'
  | 'spinHop'
  | 'hop'
  | 'sulk'
  | 'angry'
  | 'worry'
  | 'wow'
  | 'tilt'
  | 'groom'
  | 'chaseDot'
  | 'plant'
  | 'lookNod'
  | 'gaze'
  | 'readAlong'
  | 'balance'
  | 'onFire'
  | 'siren'
  | 'rickroll';

export interface SpriteLayer {
  readonly ox: number;
  readonly oy: number;
  readonly rows: readonly string[];
  readonly grounded?: boolean;
}

export interface ComposePoseOptions {
  readonly clipTick?: number;
  readonly sym?: string | null;
  readonly blinkStage?: MascotBlinkStage;
  readonly blink?: boolean;
  readonly breath?: boolean;
  readonly earTwitch?: 'L' | 'R' | null;
  readonly clawSnap?: 'L' | 'R' | null;
  readonly clipParam?: number | null;
  readonly reduced?: boolean;
  readonly crystal?: boolean;
  readonly crystalBob?: boolean;
  readonly eyeScan?: -1 | 0 | 1;
  readonly noShadow?: boolean;
  readonly dir?: 'left' | 'right';
}

export interface SquashedGridResult {
  readonly layer: SpriteLayer;
  readonly shiftX: (x: number) => number;
  readonly shiftY: (y: number) => number;
}

export interface RenderPixelOptions {
  readonly mirror?: boolean;
  readonly tyPx?: number;
  readonly sqW?: number;
  readonly sqH?: number;
  readonly clipBottomY?: number;
}

export const PX = 3;
export const CANVAS_W = 96;
export const CANVAS_H = 84;
export const OX = 8;
export const OY = 17;

export const MASCOT_PIXEL_SCALE = PX;
export const MASCOT_FRAME_W = CANVAS_W;
export const MASCOT_FRAME_H = CANVAS_H;
export const MASCOT_ORIGIN_X = OX;
export const MASCOT_ORIGIN_Y = OY;

export const MASCOT_SPECIES_LABELS: Readonly<Record<MascotSpecies, string>> = Object.freeze({
  c: 'Clawd',
  k: 'Cat',
  w: 'Whale',
});

function decodePal(spec: string, base?: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = base ? { ...base } : {};
  for (const part of spec.split(';')) {
    const key = part[0];
    if (!key) continue;
    out[key] = part[1] === 'r' ? part.slice(1) : `#${part.slice(1)}`;
  }
  return out;
}

export const SHARED_PROP_PALETTE: Readonly<Record<string, string>> = Object.freeze(
  decodePal(
    'k9c958c;wfbf8f1;cecdfc6;ga8a194;B5b8fb9;bcfe3ee;rcc4f45;ye8b64a;hrgba(20, 20, 19, 0.20);d9a8e80;D6f8ca6;pef9aa6;n8b5e3c;l6a6158;e78716a;F9e3324;fc9642a;Ye0a23c;Vfff1dc;mrgba(120, 112, 104, 0.55);G7dff9b;trgba(125, 255, 155, 0.38);Nff6bd6;urgba(255, 107, 214, 0.38);Weffff3;Z232120;z756f69;A3d8bff;Ed6e8ff;C2753a8;irgba(80, 150, 255, 0.78);Irgba(80, 150, 255, 0.32);Lff3b30;Hffd6d2;xb3312a;jrgba(255, 80, 60, 0.78);Jrgba(255, 80, 60, 0.32);Pd87e64;Mded6cc;Rff3b4f;ac6d9f7;v788eac',
  ),
);

export const PALETTES: Readonly<Record<MascotSpecies, Readonly<Record<string, string>>>> = Object.freeze({
  c: Object.freeze(decodePal('#d97757;sbf684c;o141413;Od97757;qe8a88e;Qf1cbbb', SHARED_PROP_PALETTE)),
  k: Object.freeze(decodePal('#947fd6;s735eb5;o141413;ka89fc4;B6a8fd6;O947fd6;qb6a7e6;Qd9cff6', SHARED_PROP_PALETTE)),
  w: Object.freeze(decodePal('#4e6fff;s3450cf;o141413;O4e6fff;q86a2ff;Qc7d6ff;Ue5f0ff;Ta8cbff;X38bdf8', SHARED_PROP_PALETTE)),
});

export const FX_PALETTE = Object.freeze({
  hearts: Object.freeze(['#ff5978', '#ef9aa6', '#cc4f45']),
  sparks: Object.freeze(['#e8b64a', '#fff1dc', '#5cc6fc', '#7dff9b', '#ff6bd6', '#b6a7e6']),
  steam: Object.freeze(['rgba(176, 168, 158, 0.50)', 'rgba(176, 168, 158, 0.28)']),
  bfWings: Object.freeze(['#5b8fb9', '#947fd6', '#e8b64a']),
  bfBody: '#9c958c',
});

export function getPalette(species: MascotSpecies): Readonly<Record<string, string>> {
  return PALETTES[species];
}

export const SPRITE_ATLAS_RAW =
  'c.shadow!w12=2,10,g:12h;w14=1,10,g:14h;w10=3,10,g:10h|c.body!stand=2,0:12#*8;tall=2,-1:12#*9;squash=1,2:.12s./14#*6;squash2=1,4:.12s./14#*4;flat=2,7:12s/12#*2;turnL=2,0:11#s*8;turnR=~turnL;leanR=2,0:.12#*4/12#.*4;leanL=~leanR;peek=2,2:12#*6|c.eyes!open=4,2:o6.o*2;openL=@open,3,2;openR=@open,5,2;half=4,3:o6.o;shut=3,3:oo6.oo;happy=3,2:.o6.o./o.o4.o.o;squint=4,2:o6.o/.o4.o./o6.o;wide=3,2:oo6.oo*2;peekOpen=@open,4,4;peekHalf=@half,4,5;flatEyes=4,8:oo4.oo;blink=3,3:ss6.ss;upL=@open,3,1;up=@open,4,1;upR=@open,5,1|c.mouth!small=6,5:.ss.;yawn=6,5:4s/.ss.|c.legs!stand=2,8:.#.#4.#.#.*2;crouch=2,9:.#.#4.#.#.;tuck=2,8:..#.#..#.#..*2;walkA=2,8:.#.s4.#.s./.#6.#3.;walkB=~walkA;dangle=2,8:.#.#4.#.#./.#.#8.*2;dangle2=~dangle;flailA=2,8:#3.#..#3.#/#10.#;flailB=2,8:..#.#..#.#../4.#..#4.;flailC=2,8:#..#4.#..#/3.#4.#..#|c.clawL!stub=0,5:##*2;front=0,5:ss*2;up=0,-2:##*2/#.;peekGrip=1,7:ss;flatLeft=@peekGrip,0,8;open=0,4:##/.#/##|c.clawR!stub=14,5:##*2;front=14,5:ss*2;up=14,-2:##*2/.#;low=14,8:3#*2;reach1=14,4:3.##/5#;write1=@front,13,6;write2=@front;peekGrip=13,7:ss;flatRight=@peekGrip,14,8;open=14,4:##/#./##;waveOut=14,-1:.##*2/#..|k.ears!stand=2,-1:#10.#/##8.##;nod=@stand,2,0;loaf=@stand,2,2;airplane=0,0:##12.##/3#10.3#;peek=@stand,2,1;flat=1,6:#12.#;twitchL=2,-1:11.#/##8.##;twitchR=~twitchL|k.body!stand=2,1:12#*7;loaf=1,4:.12s./14#*5;stretch=2,0:s11#/12#*2/.11#*2/..10#/12#*2;turnL=2,1:11#s*7;turnR=~turnL;leanR=2,1:.12#*4/12#.*3;leanL=~leanR|k.eyes!loafShut=3,6:oo6.oo;loafHalf=4,6:o6.o|k.paws!none=0,0:;groom1=12,4:ss*2;groom2=@groom1,12,3;cheer=0,2:#14.#*2;up=0,-1:##12.##*2;peekGrip=1,7:ss10.ss;write1=@groom1,13,5;write2=@groom1,14,6;upR=14,0:##*2|' +
  'k.tail!up=14,3:.s/.#*2/##;sway=14,3:.#*2/s#/#.;curl=14,4:##/.#/s#;loaf=14,6:.#*2/s#;puff=14,2:.#/##*2/s#/#.|' +
  'w.body!stand=2,1:.10#./12#*4/##8U##/#10U#/.#8U#./..8T..;squash=1,3:..10s../.12#./14#*2/##10U##/.#10U#./..10T..;loaf=2,4:.10s./12#*2/##8U##/#10U#/.10T.;stretch=2,0:.s9#./12#*4/##8U##/#10U#/.#8U#./..8T..;flat=2,7:.10s./12#/#10U#;turnL=2,1:.9#s./11#s*4/#8U##s/10U#s/.8U#s./..8T..;turnR=~turnL;leanR=2,1:..10#/.12#*4/.##8U##/#10U#./.#8U#../..8T..;leanL=1,1:.10#../12#.*4/##8U##./.#10U#/..#8U#./..8T..;peek=2,2:.10#./12#*4/##8T##|' +
  'w.paws!none=0,6:.s/ss;flap=0,5:ss/.s;cheer=0,4:ss12.ss/.s12.s.;up=@cheer,0,2;upR=14,4:ss/.s;groom1=0,5:.s11.ss/ss11.ss;groom2=@groom1,0,4;write1=@groom1,0,5;write2=0,6:.s12.ss/ss12.ss;peekGrip=1,7:ss10.ss;tuck=1,7:s|' +
  'w.tail!up=13,1:..#..#/..4#/3.##./..3#./.3#../##s3.;sway=13,2:3.#..#/..4#./..3#../.3#3./##s4.;curl=13,3:..#.#./..3#./.3#../##s3.;loaf=13,5:..#.#./.3#../##s3.;puff=13,0:..#..#/..4#/..3#./.3#../3#3./##s3.|' +
  'p!whaleSpout0=5,-3:.B..B./..AA../..BA../..AA..;whaleSpout1=4,-5:.B4.B./B.A..A.B/..AB.BA./3.AA3./3.BA3./3.AA3.;whaleSpout2=3,-5:..B4.B../.A6.A./B3.BB3.B/4.AA4./.B..BA..B./4.AA4.;quill1=15,3:..B/.B./k..;quill2=@quill1,16,4;sheet=12,8:6c/ckk3c/6g;mug=13,4:..4D/3DbwD/D.DbbD/3DbbD/..4D;cloth1=13,2:cw../w3c/.cwc/..c.;cloth2=14,3:..cw/3cw/.cwc/..c.;bowl=12,7:5w/DBwBD/.3D.;bowlEmpty=12,8:D3gD/.3D.;chop1=12,4:3.n/..n./.n../n3.;chop2=12,3:3.n/..n./.n../w3.;fishDish=11,7:.PPsPP./7D/.5D.;fishBone=11,7:.M.M.M./7D/.5D.;envS=12,5:6d/ddwwdd/dwddwd/d4wd/6d;envSOpen=12,4:..dd../.dwwd./6d/d4wd*2/6d;letter=14,1:7d/d5cd/d3gccd/d5cd/d4gcd/d5cd/dggccrd/7d;seed=15,8,g:On/nO;p1=16,7,g:O/l*2;p2=16,6,g:O/l*3;p3=14,5,g:..O../..l../O.l.O/.3l./..l..;p4=14,3,g:..O../O.l.O/.3l./O.l.O/.3l./..l..*2;d1=13,0,g:3.O3./O5.O/.O3.O./7./O5.O/7.*2/3.O3.;d2=13,-2,g:.q3.q./3.q3./q5.q/7./.q3.q./7./3.q3.;wilt1=14,3,g:..q../q.l.q/.3l./q.l.q/.3l./..l..*2;wilt2=14,4,g:q4./.q.q./..ll./.q.l./..ll./..l..;wilt3=15,6,g:Q.Q/.l./Ql./.l.;bfUp=13,-4:B3.B/BB.BB/.BkB./..k..;bfDn=13,-4:5.*2/BBkBB/.BkB.;bfLeftUp=@bfUp,1,-5;bfLeftDn=@bfDn,1,-5;bfRest=7,-3:..B../.BB../..k..;stickUp=14,-9:WW/GG*6;stickLT=9,-9:5.tt/WG3.tt/.GG..tt/..GG.tt/3.GGtt/4.GGt/5.GG;stickRT=~stickLT,14,-9;sirenDim=5,-4:..LL../.4x.*2/6l;sirenL=5,-4:..Lx../.HLxx./.LLxx./6l;sirenF=5,-4:..HH../.LHHL./.4L./6l;sirenR=~sirenL;beamL=-1,-7:J5./.j4./..j3./6./J3j../6./.Jjj..;beamF=4,-7:J..JJ..J/.j.jj.j.;micStand=1,4,g:6.ZZ6./6.Zz6./6.ZZ6./6.Z7.*2/5.4Z5.;micSink1=1,6,g:6.ZZ6./6.Zz6./6.ZZ6./5.4Z5.;micSink2=1,8,g:6.ZZ6./5.4Z5.;smoke=6,-4:.m./mm./.mm/.m.;iceCrystal=5,-6:..av../.aavv./3a3v/.aavv./..av..;iceCrystalHi=@iceCrystal,5,-7;laser0=16,7,g:.p./pRp/.p.;laser1=18,8,g:.R./RpR;laser2=15,8,g:pRp/.R.;hotCup0=12,3:.m..m./m..m../5D./D3nDD/D3nD./.3D..;hotCup1=12,3:m..m../.m..m./5D./D3nDD/D3nD./.3D..;donut0=12,4:.3p./pywpp/pp.pn/5n/.3n.;donut1=12,4:.pp../pyw../pp.pn/5n/.3n.|' +
  's!heart=5,-7:.r.r./5r/.3r./..r..;spark=5,-8:..y..*2/5y/..y..*2;z1=10,-6:4k/..k./.k../4k;z2=12,-9:3k/.k./3k;vein=5,-7:.r.r./rr.rr/5./rr.rr/.r.r.;bang=6,-8:.r.*3/3./.r.;q=5,-9:.3k./k3.k/3.k./..k../5./..k..;note=5,-8:..kk./..k.k/..k../3k../kk3.;sweat=13,-4:.B./BbB*2/.B.;tilde=5,-7:.k3./k.k.k/3.k.;dozeZ0=@z2,12,-3;dozeZ1=@z1,13,-7;dozeZ2=14,-12:5k/3.k./..k../.k3./5k;fireSpark0=5,-8:..Y../f3.V/..f..;fireSpark1=5,-9:.V..f/..Y../f4.;fireSpark2=5,-8:f..Y./4.V/.f3.;sleepBubble0=12,4:.b./bEb/.b.;sleepBubble1=12,3:.bb./bEwb/bEEb/.bb.';

export type PartGroup = Record<string, SpriteLayer>;
export type PartMap = Record<string, PartGroup>;

export interface DecodedAtlas {
  c: PartMap;
  k: PartMap;
  w: PartMap;
  p: PartGroup;
  s: PartGroup;
}

function makeLayer(rows: readonly string[], ox = 0, oy = 0, grounded = false): SpriteLayer {
  return grounded ? { rows, ox, oy, grounded: true } : { rows, ox, oy };
}

function mirrorFrame(fr: SpriteLayer, partW: number): SpriteLayer {
  let w = 0;
  for (const row of fr.rows) {
    if (row.length > w) w = row.length;
  }
  const rows = fr.rows.map((row) => row.padEnd(w, '.').split('').reverse().join(''));
  return makeLayer(rows, partW - (fr.ox + w), fr.oy, Boolean(fr.grounded));
}

function recolorFrame(fr: SpriteLayer, map: Readonly<Record<string, string>>): SpriteLayer {
  const rows = fr.rows.map((r) => r.replace(/./g, (ch) => map[ch] ?? ch));
  return makeLayer(rows, fr.ox, fr.oy, Boolean(fr.grounded));
}

export function decodeSpriteAtlas(raw: string): DecodedAtlas {
  const out: DecodedAtlas = { c: {}, k: {}, w: {}, p: {}, s: {} };
  for (const sec of raw.split('|')) {
    const bi = sec.indexOf('!');
    if (bi < 0) continue;
    const pk = sec.slice(0, bi).split('.');
    const grp: PartGroup = {};
    for (const item of sec.slice(bi + 1).split(';')) {
      const eq = item.indexOf('=');
      if (eq < 0) continue;
      const name = item.slice(0, eq);
      const rhs = item.slice(eq + 1);
      const c0 = rhs[0];
      if (c0 === '@' || c0 === '~') {
        const [ref, ox, oy] = rhs.slice(1).split(',');
        const target = ref ? grp[ref] : undefined;
        if (!target) continue;
        const src = c0 === '~' ? mirrorFrame(target, 16) : target;
        grp[name] = ox !== undefined && oy !== undefined ? { ...src, ox: +ox, oy: +oy } : c0 === '~' ? src : { ...src };
        continue;
      }
      const co = rhs.indexOf(':');
      if (co < 0) continue;
      const [ox = '0', oy = '0', fl] = rhs.slice(0, co).split(',');
      const body = rhs.slice(co + 1);
      const rows: string[] = [];
      if (body) {
        for (const seg of body.split('/')) {
          const st = seg.indexOf('*');
          const rRaw = st >= 0 ? seg.slice(0, st) : seg;
          const n = st >= 0 ? +seg.slice(st + 1) : 1;
          const row = rRaw.replace(/(\d+)(.)/g, (_, cnt: string, ch: string) => ch.repeat(+cnt));
          for (let i = 0; i < n; i += 1) rows.push(row);
        }
      }
      grp[name] = makeLayer(rows, +ox, +oy, fl === 'g');
    }
    const rootKey = pk[0];
    const subKey = pk[1];
    if (rootKey === 'p') out.p = grp;
    else if (rootKey === 's') out.s = grp;
    else if ((rootKey === 'c' || rootKey === 'k' || rootKey === 'w') && subKey) out[rootKey][subKey] = grp;
  }
  return out;
}

const ATLAS = decodeSpriteAtlas(SPRITE_ATLAS_RAW);
export const CLAWD_PARTS: PartMap = ATLAS.c;
export const CAT_PARTS: PartMap = {
  shadow: CLAWD_PARTS.shadow ?? {},
  ...ATLAS.k,
  mouth: CLAWD_PARTS.mouth ?? {},
  legs: CLAWD_PARTS.legs ?? {},
  eyes: { ...(ATLAS.k.eyes ?? {}) },
};

if (CAT_PARTS.body && CLAWD_PARTS.body) {
  if (CLAWD_PARTS.body.squash) CAT_PARTS.body.squash = CLAWD_PARTS.body.squash;
  if (CLAWD_PARTS.body.flat) CAT_PARTS.body.flat = CLAWD_PARTS.body.flat;
  if (CLAWD_PARTS.body.peek) CAT_PARTS.body.peek = CLAWD_PARTS.body.peek;
}
if (CLAWD_PARTS.eyes && CAT_PARTS.eyes) {
  for (const [ek, ef] of Object.entries(CLAWD_PARTS.eyes)) {
    if (ek === 'peekHalf') continue;
    CAT_PARTS.eyes[ek] = ek === 'peekOpen' || ek === 'flatEyes' ? ef : { ...ef, oy: ef.oy + 1 };
  }
}

export const WHALE_PARTS: PartMap = {
  shadow: CLAWD_PARTS.shadow ?? {},
  ...ATLAS.w,
  ears: {},
  legs: {},
  mouth: CLAWD_PARTS.mouth ?? {},
  eyes: { ...(CAT_PARTS.eyes ?? {}) },
};
if (CAT_PARTS.eyes?.loafShut && WHALE_PARTS.eyes) {
  WHALE_PARTS.eyes.loafShut = { ...CAT_PARTS.eyes.loafShut, oy: 5 };
}
if (CAT_PARTS.eyes?.loafHalf && WHALE_PARTS.eyes) {
  WHALE_PARTS.eyes.loafHalf = { ...CAT_PARTS.eyes.loafHalf, oy: 5 };
}

export const PROPS: PartGroup = ATLAS.p;
export const SYMS: PartGroup = ATLAS.s;

for (const key of ['stickUp', 'stickLT', 'stickRT'] as const) {
  const base = PROPS[key];
  if (base) PROPS[`${key}M`] = recolorFrame(mirrorFrame(base, 16), { G: 'N', t: 'u' });
}
if (PROPS.beamL) {
  PROPS.beamR = mirrorFrame(PROPS.beamL, 16);
}
for (const key of ['sirenDim', 'sirenL', 'sirenF', 'sirenR', 'beamL', 'beamR', 'beamF'] as const) {
  const base = PROPS[key];
  if (base) PROPS[`${key}B`] = recolorFrame(base, { L: 'A', H: 'E', x: 'C', j: 'i', J: 'I' });
}

function initFireBackdropProps(): void {
  const sil = new Set<string>();
  for (let y = 0; y <= 7; y += 1) {
    for (let x = 2; x <= 13; x += 1) sil.add(`${x},${y}`);
  }
  for (let y = 5; y <= 6; y += 1) {
    for (const x of [0, 1, 14, 15]) sil.add(`${x},${y}`);
  }
  for (let y = 8; y <= 9; y += 1) {
    for (const x of [3, 5, 10, 12]) sil.add(`${x},${y}`);
  }
  const glow = (x: number, y: number): boolean =>
    y <= 9 &&
    !sil.has(`${x},${y}`) &&
    [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => sil.has(`${x + dx},${y + dy}`)));

  const x0 = -3;
  const width = 22;
  const tongues: ReadonlyArray<ReadonlyArray<readonly [number, number, number, number, number]>> = [
    [
      [-1, 15, 3, 3, 1],
      [3, 2, 3, 3, 0],
      [7, 10, 2, 3, -1.5],
      [11, 4, 3, 3, 0],
      [16, 14, 3, 3, -0.5],
    ],
    [
      [-1, 14, 3, 3, 1.5],
      [3, 3, 3, 3, 0],
      [7, 11, 3, 2, -2],
      [11, 3, 3, 3, 0],
      [16, 15, 3, 3, -1],
    ],
  ];
  const baseFor = (x: number): number => (x >= 2 && x <= 13 ? 0 : x >= 0 && x <= 15 ? 5 : 8);

  const buildFlame = (scale: number, frame: number): SpriteLayer => {
    const template = tongues[frame % 2] ?? tongues[0]!;
    const tips = template.map(([cx, h, sl, sr, lean], idx) => {
      const by = baseFor(cx);
      return {
        cx,
        by,
        ty: by - Math.round(h * scale),
        sl,
        sr,
        h,
        sw: lean + 2.4 * Math.sin((frame * Math.PI) / 2 + idx * 1.3),
      };
    });
    const heat = (x: number, y: number): number => {
      let best = -1;
      for (const tip of tips) {
        const rel = Math.max(0, Math.min(1, (tip.by - y) / Math.max(1, tip.by - tip.ty)));
        const center = tip.cx + tip.sw * rel * rel;
        const slope = x < center ? tip.sl : tip.sr;
        const val = y - tip.ty - slope * Math.abs(x - center);
        if (val > best) best = val;
      }
      return best;
    };
    const embers = new Set<string>();
    tips.forEach(({ cx, ty, h, sw }, idx) => {
      if (idx % 3 === frame % 3 && h * scale >= 4) {
        embers.add(`${Math.round(cx + sw + (idx % 2 ? 1 : -1))},${ty - 2}`);
      }
    });
    let y0 = 0;
    for (let y = -16; y <= 9; y += 1) {
      for (let i = 0; i < width; i += 1) {
        if (heat(x0 + i, y) >= 0 || embers.has(`${x0 + i},${y}`)) y0 = Math.min(y0, y);
      }
    }
    const cells: string[] = [];
    for (let y = y0 - 1; y <= 9; y += 1) {
      let row = '';
      for (let i = 0; i < width; i += 1) {
        const x = x0 + i;
        if (sil.has(`${x},${y}`)) row += '.';
        else if (glow(x, y)) row += 'V';
        else if (embers.has(`${x},${y}`)) row += 'f';
        else {
          const e = heat(x, y);
          row += e < 0 ? '.' : e < 1 ? 'F' : e < 4 ? 'f' : 'Y';
        }
      }
      cells.push(row);
    }
    return makeLayer(cells, x0, y0 - 1, true);
  };

  for (const [lv, k] of [
    [1, 0.35],
    [2, 0.7],
    [3, 1.05],
  ] as const) {
    for (let f = 0; f < 4; f += 1) {
      PROPS[`fire${lv}${f}`] = buildFlame(k, f);
    }
  }
}

initFireBackdropProps();

const RIGID_LAYERS = new WeakSet<SpriteLayer>();
const SYM_LAYERS = new WeakSet<SpriteLayer>();

for (const layer of Object.values(PROPS)) {
  RIGID_LAYERS.add(layer);
}
for (const layer of Object.values(SYMS)) {
  RIGID_LAYERS.add(layer);
  SYM_LAYERS.add(layer);
}

const SHIFT_CACHE = new WeakMap<SpriteLayer, Map<string, SpriteLayer>>();

export function shiftFrame(fr: SpriteLayer | null | undefined, dx: number, dy: number): SpriteLayer | null {
  if (!fr) return null;
  if (!dx && !dy) return fr;
  let bucket = SHIFT_CACHE.get(fr);
  if (!bucket) {
    bucket = new Map<string, SpriteLayer>();
    SHIFT_CACHE.set(fr, bucket);
  }
  const key = `${dx},${dy}`;
  let out = bucket.get(key);
  if (!out) {
    out = { ...fr, ox: fr.ox + dx, oy: fr.oy + dy };
    bucket.set(key, out);
    if (RIGID_LAYERS.has(fr)) RIGID_LAYERS.add(out);
    if (SYM_LAYERS.has(fr)) SYM_LAYERS.add(out);
  }
  return out;
}

interface MutablePoseState {
  backProp: string | SpriteLayer | null;
  shadow: string | SpriteLayer | null;
  body: string | SpriteLayer | null;
  eyes: string | SpriteLayer | null;
  legs: string | SpriteLayer | null;
  mouth: string | SpriteLayer | null;
  prop1: string | SpriteLayer | null;
  prop2: string | SpriteLayer | null;
  extraSym: string | SpriteLayer | null;
  sink: number;
  clawL: string | SpriteLayer | null;
  clawR: string | SpriteLayer | null;
  ears: string | SpriteLayer | null;
  paws: string | SpriteLayer | null;
  tail: string | SpriteLayer | null;
}

type MutablePoseProp = keyof MutablePoseState | 'forceSym';
type DslMode = 0 | 'f' | 'c' | '4' | '3' | 'l' | readonly [number, number];
type DslVal = string | number | null | ReadonlyArray<string | null>;
export type DslRule = readonly [string, MutablePoseProp, DslMode, DslVal];

export interface PoseEvalContext {
  readonly isCat: boolean;
  readonly isWhale: boolean;
  readonly isFelineRig: boolean;
  readonly p: PartMap;
  readonly poseKey: string;
  readonly tickIdx: number;
  readonly lt: number;
  readonly frameMod: number;
  readonly clipMod: number;
  readonly phase4: number;
  readonly opts: ComposePoseOptions;
  readonly sym: SpriteLayer | null;
}

export type PoseRecipeFn = (s: MutablePoseState, c: PoseEvalContext) => void;

const BLINKABLE_POSES = new Set<string>(['idle', 'walk', 'lookNod', 'readAlong', 'gaze']);
const SLOW_TAIL_POSES = new Set<string>(['idle', 'lookNod', 'readAlong', 'gaze']);
const CRYSTAL_HIDE_POSES = new Set<string>(['siren', 'onFire', 'cheerSticks', 'peek', 'flat', 'rickroll', 'whaleSpout']);
const CRYSTAL_OK_SYMS = new Set<SpriteLayer>(
  [
    SYMS.sweat,
    SYMS.z1,
    SYMS.z2,
    SYMS.dozeZ0,
    SYMS.dozeZ1,
    SYMS.dozeZ2,
    SYMS.sleepBubble0,
    SYMS.sleepBubble1,
  ].filter((item): item is SpriteLayer => item !== undefined),
);
const YAWN_STRETCH_SPLIT = 10;

const PLANT_STAGES_C: ReadonlyArray<readonly [number, string]> = [
  [5, 'seed'],
  [9, 'p1'],
  [13, 'p2'],
  [17, 'p3'],
  [23, 'p4'],
  [27, 'wilt1'],
  [31, 'wilt2'],
];
const PLANT_STAGES_K: ReadonlyArray<readonly [number, string]> = [
  [5, 'seed'],
  [9, 'p1'],
  [13, 'p2'],
  [17, 'p3'],
  [23, 'p4'],
];

function pickStage(table: ReadonlyArray<readonly [number, string]>, value: number, fallback: string): string {
  for (const [limit, key] of table) {
    if (value < limit) return key;
  }
  return fallback;
}

const POSE_DSL_RAW =
  'flat:sh=w14,b=flat,e=flatEyes,l=~,C:L=flatLeft,C:R=flatRight,K:a=flat,K:w=~,K:t=curl|' +
  'dangle:sh=~,e=wide,l=dangle/flailA/dangle2/flailB~4,C:b=turnL/turnR~f,C:L=up,C:R=up,K:a=airplane,K:t=puff|' +
  'write:l=crouch,z=1,1=sheet,2=quill1/quill2~f,C:b=stand/turnR~f,C:R=write1/write2~f,K:a=stand/nod~f,K:w=write1/write2~f,K:t=sway/curl~f|' +
  'happy:e=happy,C:b=squash/stand~f,C:l=crouch/stand~f,C:L=up,C:R=up,K:a=nod/stand~f,K:w=cheer,K:t=up/puff~f|' +
  'pet:e=happy,C:b=squash/stand~f,C:l=crouch/stand~f,C:L=up,C:R=up,K:a=nod/stand~f,K:w=cheer,K:t=up/puff~f|' +
  'jiggle:l=flailA/flailB/flailC~3,e=happy,C:L=up,C:R=up,K:a=stand,K:t=puff|' +
  'angry:b=squash/stand~f,l=walkA/walkB~f,C:e=squint,K:a=airplane,K:e=wide,K:t=puff|' +
  'groom:K:a=nod,K:e=shut,K:w=groom1/groom2~f|' +
  'tilt:b=turnL,e=half,K:a=nod,K:t=curl|' +
  'wow:e=wide,C:b=tall,C:L=up,C:R=up,K:a=stand,K:w=up,K:t=puff|' +
  'sulk:b=turnL,e=squint/shut~c,l=tuck,y=vein,C:L=front,C:R=front,K:a=airplane,K:t=curl|' +
  'polish:b=turnR,e=open/open/happy/open~4,1=mug,2=cloth1/cloth2~c,C:R=front,K:a=stand|' +
  'chaseDot:S:a=airplane,S:b=squash/stretch~c,S:e=wide,S:l=walkA/stand~c,S:t=puff,S:1=laser0/laser1/laser2~l,S:y=spark|' +
  'stretch:e=shut,y=tilde,C:b=tall,C:l=stand,C:L=up,C:R=up,K:a=stand,K:b=stretch,K:t=puff|' +
  'spinHop:b=turnR/stand/turnL/squash~4,e=open/open/open/happy~4,l=tuck/tuck/tuck/crouch~4,K:t=puff|' +
  'cheerSticks:b=squash/stand~f,l=crouch/stand~f,e=happy,1=stickLT/stickUp/stickRT/stickUp~4,2=stickRTM/stickUpM/stickLTM/stickUpM~4,y=note,C:L=up,C:R=up,K:a=stand/nod~c,K:w=up,K:t=puff|' +
  'chatGreet:b=stand/squash~c,e=happy,y=heart/note~c,C:L=up/stub~c,K:a=nod,K:t=up/puff~c|' +
  'balance:e=wide,C:L=open,C:R=open,K:a=airplane,K:w=cheer,K:t=puff|' +
  'worry:e=half/squint~c,l=tuck,y=sweat,C:L=front,C:R=front,K:a=airplane,K:t=curl|' +
  'salute:e=happy,y=spark,C:R=up,K:a=stand,K:w=upR,K:t=up|' +
  'eat:C:b=stand/squash~23-,K:b=stand/squash~21-,C:l=stand/crouch~23-,K:l=stand/crouch~21-,C:e=half/open~c,C:e=happy/~23-,K:e=happy/half~21-,C:1=bowlEmpty/bowl~21-,K:1=bowlEmpty/bowl~19-,2=chop2/chop1~c,C:2=~/~21-,K:2=~/~19-,C:Y=heart/~23-,K:Y=heart/~21-,K:a=nod|' +
  'eatFish:b=stand/squash~21-,l=stand/crouch~21-,C:e=half,K:e=half/open~c,e=happy/~21-,1=fishBone/fishDish~19-,Y=heart/~21-,K:a=stand/nod~21-,K:t=sway/up~c|' +
  'catStretch:S:a=loaf/nod~18-,S:b=loaf/stretch~18-,S:e=loafHalf/shut~18-,S:l=~/~18-,S:t=loaf/up~18-,S:Y=z1/tilde~18-|' +
  'whaleSpout:b=squash/stand~c,N:l=crouch/stand~c,W:l=~,e=happy,1=whaleSpout0/whaleSpout1/whaleSpout2~l,K:a=nod/stand~c,K:w=cheer/up~c,K:t=puff,C:L=up,C:R=up|' +
  'letter:b=turnR,e=open,e=half/~10-19,e=happy/~19-,1=envS/letter~0-6,1=envSOpen/~6-11,Y=heart/~19-,K:a=nod|' +
  'rickroll:b=leanR/squash/leanL/stand~4,e=happy/open~c,1=micStand/micSink1~0-31,1=micSink2/~34-,y=note,K:a=stand/nod~c,K:w=cheer,C:L=up/stub~c,C:R=stub/up~c|' +
  'readAlong:e=open/open/half/half~l,e=open/~0-2,e=open/~14-,z=0/0/1/1~l,z=0/~0-2,z=0/~14-,N:l=stand/stand/crouch/crouch~l,N:l=stand/~0-2,N:l=stand/~14-,C:y=note|' +
  'yawn:e=half,e=shut/~2-9,m=small/~0-2,m=yawn/~2-9,y=tilde/~4-9,K:a=nod/~0-9,K:t=puff/~2-9,K:t=curl/~9-,C:b=tall/~2-9,C:L=up/~2-9,C:R=up/~2-9|' +
  'wave:e=happy,K:a=nod,K:w=upR/upR/none/none~l,K:w=none/~12-,K:y=note,C:R=up/up/waveOut/waveOut~l,C:R=stub/~12-,C:y=note/heart~0-12|' +
  'nightSip:e=half/happy~c,1=hotCup0/hotCup1~c,y=tilde,C:R=front,K:a=nod,K:t=curl|' +
  'feedCoffee:e=happy,1=hotCup0/hotCup1~c,y=heart,C:R=front,K:a=nod/stand~f,K:t=up/puff~f|' +
  'feedDonut:b=squash/stand~c,l=crouch/stand~c,e=happy,1=donut0/donut1~0-10,y=heart,K:a=nod/stand~c,K:t=up/puff~c,C:R=front';

const DSL_KEY_MAP: Readonly<Record<string, MutablePoseProp>> = {
  '0': 'backProp',
  sh: 'shadow',
  b: 'body',
  e: 'eyes',
  l: 'legs',
  L: 'clawL',
  R: 'clawR',
  a: 'ears',
  w: 'paws',
  t: 'tail',
  m: 'mouth',
  '1': 'prop1',
  '2': 'prop2',
  y: 'extraSym',
  Y: 'forceSym',
  z: 'sink',
};

export const POSE_DSL: Record<string, ReadonlyArray<DslRule>> = {};

for (const seg of POSE_DSL_RAW.split('|')) {
  const idx = seg.indexOf(':');
  if (idx < 0) continue;
  const poseName = seg.slice(0, idx);
  const rules: DslRule[] = [];
  for (const kv of seg.slice(idx + 1).split(',')) {
    let scope = '';
    let rest = kv;
    if (rest[1] === ':') {
      scope = rest[0] ?? '';
      rest = rest.slice(2);
    }
    const eq = rest.indexOf('=');
    if (eq < 0) continue;
    const prop = DSL_KEY_MAP[rest.slice(0, eq)];
    if (!prop) continue;
    const rawV = rest.slice(eq + 1);
    if (rawV === '~') {
      rules.push([scope, prop, 0, null]);
      continue;
    }
    const tIdx = rawV.lastIndexOf('~');
    if (tIdx >= 0) {
      const m = rawV.slice(tIdx + 1);
      const parts = rawV.slice(0, tIdx).split('/').map((x) => (x === '~' ? null : x));
      const di = m.indexOf('-');
      if (di >= 0) {
        const lo = +m.slice(0, di);
        const hiStr = m.slice(di + 1);
        const hi = hiStr ? +hiStr : 1e9;
        rules.push([scope, prop, [lo, hi], parts]);
      } else if (m === 'f' || m === 'c' || m === '4' || m === '3' || m === 'l') {
        rules.push([scope, prop, m, parts]);
      }
      continue;
    }
    rules.push([scope, prop, 0, prop === 'sink' ? +rawV : rawV]);
  }
  POSE_DSL[poseName] = rules;
}

if (POSE_DSL.write) POSE_DSL.work = POSE_DSL.write;
if (POSE_DSL.jiggle) POSE_DSL.poke = POSE_DSL.jiggle;
if (POSE_DSL.spinHop) POSE_DSL.hop = POSE_DSL.spinHop;
if (POSE_DSL.happy) POSE_DSL.cheer = POSE_DSL.happy;
if (POSE_DSL.salute) POSE_DSL.highFive = POSE_DSL.salute;
if (POSE_DSL.letter) POSE_DSL.mail = POSE_DSL.letter;
if (POSE_DSL.feedCoffee) POSE_DSL.sip = POSE_DSL.feedCoffee;
if (POSE_DSL.feedDonut) POSE_DSL.snack = POSE_DSL.feedDonut;
if (POSE_DSL.flat) POSE_DSL.land = POSE_DSL.flat;

function applyDslPose(s: MutablePoseState, rules: ReadonlyArray<DslRule>, c: PoseEvalContext): void {
  for (const [sc, prop, mode, val] of rules) {
    if (sc) {
      const skip =
        sc === 'C'
          ? c.isFelineRig
          : sc === 'K'
            ? !c.isFelineRig
            : sc === 'S'
              ? !c.isCat
              : sc === 'W'
                ? !c.isWhale
                : c.isWhale;
      if (skip) continue;
    }
    let resolved: string | number | null | undefined;
    if (mode !== 0 && Array.isArray(val)) {
      const list = val as ReadonlyArray<string | null>;
      if (Array.isArray(mode)) {
        const range = mode as readonly [number, number];
        resolved = list[c.lt >= range[0] && c.lt < range[1] ? 0 : 1];
      } else if (mode === 'f') {
        resolved = list[c.frameMod ? 0 : 1];
      } else if (mode === 'c') {
        resolved = list[c.clipMod ? 0 : 1];
      } else if (mode === '4') {
        resolved = list[c.phase4];
      } else if (mode === '3') {
        resolved = list[c.tickIdx % 3];
      } else if (mode === 'l') {
        resolved = list.length > 0 ? list[c.lt % list.length] : null;
      }
      if (resolved === '' || resolved === undefined) continue;
    } else if (!Array.isArray(val)) {
      resolved = val as string | number | null;
    }
    if (prop === 'extraSym') {
      if (!c.sym && (typeof resolved === 'string' || resolved === null)) s.extraSym = resolved;
    } else if (prop === 'forceSym') {
      if (typeof resolved === 'string' || resolved === null) s.extraSym = resolved;
    } else if (prop === 'sink') {
      s.sink = resolved !== null && resolved !== undefined ? +resolved : 0;
    } else if (typeof resolved === 'string' || resolved === null) {
      s[prop] = resolved;
    }
  }
}

const loafRecipe: PoseRecipeFn = (s, { isCat, isWhale, poseKey, phase4, tickIdx }) => {
  const asleep = poseKey === 'sleep' || poseKey === 'doze';
  s.shadow = 'w14';
  if (!isCat && !isWhale) {
    s.body = 'squash';
    s.legs = 'tuck';
    s.eyes = asleep || phase4 === 3 ? 'shut' : 'half';
    return;
  }
  s.ears = 'loaf';
  s.body = 'loaf';
  s.legs = null;
  if (isWhale) s.paws = 'tuck';
  s.eyes = asleep || phase4 === 3 ? 'loafShut' : 'loafHalf';
  s.tail = asleep || isWhale ? 'loaf' : Math.floor(tickIdx / 4) % 2 ? 'loaf' : 'curl';
};

const sleepRecipe: PoseRecipeFn = (s, c) => {
  if (c.isCat || c.isWhale) {
    loafRecipe(s, c);
  } else {
    s.shadow = 'w14';
    s.body = 'squash';
    s.eyes = 'shut';
    s.legs = 'tuck';
  }
};

const butterflyRecipe: PoseRecipeFn = (s, { isFelineRig, lt, clipMod, sym }) => {
  const lp = lt % 16 >= 8;
  const rest = lt >= 24 && lt <= 30;
  s.eyes = rest ? 'happy' : lp ? 'openL' : 'openR';
  s.prop1 = rest ? 'bfRest' : lp ? (clipMod ? 'bfLeftUp' : 'bfLeftDn') : clipMod ? 'bfUp' : 'bfDn';
  s.extraSym = rest ? (SYMS.spark ?? null) : sym;
  if (isFelineRig) {
    s.ears = rest ? 'nod' : 'stand';
    s.tail = clipMod ? 'sway' : 'puff';
  } else {
    s.clawR = lt % 10 < 5 ? 'reach1' : 'stub';
  }
};

export const POSE_RECIPES: Record<string, PoseRecipeFn | null> = {
  idle: null,
  squash(s, { isFelineRig, isWhale, p }) {
    s.shadow = 'w14';
    s.body = 'squash';
    s.legs = isWhale ? null : 'crouch';
    if (isFelineRig) {
      s.ears = 'nod';
      s.eyes = 'half';
      if (isWhale) s.paws = 'tuck';
    } else {
      s.eyes = shiftFrame(p.eyes?.squint, 0, 1);
    }
  },
  loaf: loafRecipe,
  sleep: sleepRecipe,
  doze: sleepRecipe,
  peek(s, { isCat, isWhale, phase4 }) {
    s.shadow = null;
    s.legs = null;
    s.body = 'peek';
    s.sink = 2;
    const halfBlink = phase4 === 3;
    if (isWhale) {
      s.eyes = halfBlink ? 'loafHalf' : 'peekOpen';
      s.paws = 'peekGrip';
      s.tail = null;
    } else if (isCat) {
      s.ears = 'peek';
      s.eyes = halfBlink ? 'half' : 'peekOpen';
      s.paws = 'peekGrip';
      s.tail = null;
    } else {
      s.eyes = halfBlink ? 'peekHalf' : 'peekOpen';
      s.clawL = 'peekGrip';
      s.clawR = 'peekGrip';
    }
  },
  walk(s, { isCat, isWhale, tickIdx, opts }) {
    const b = Math.floor(tickIdx / 2) % 4;
    if (isWhale) {
      s.legs = null;
      if (b % 2 === 0) s.sink = -1;
      s.body = opts.dir === 'left' ? 'turnL' : 'turnR';
      s.paws = b < 2 ? 'flap' : 'none';
      s.tail = b < 2 ? 'puff' : 'sway';
      return;
    }
    const walkCycle = ['walkA', 'stand', 'walkB', 'stand'] as const;
    s.legs = walkCycle[b] ?? 'stand';
    if (b % 2 === 0) s.sink = 1;
    if (isCat) s.tail = b < 2 ? 'up' : 'sway';
    else s.body = opts.dir === 'left' ? 'turnL' : 'turnR';
  },
  plant(s, { isFelineRig, lt, sym, p }) {
    s.legs = lt < 8 ? 'crouch' : 'stand';
    if (isFelineRig) {
      s.ears = 'nod';
      s.body = lt < 8 ? 'squash' : 'stand';
      s.eyes = lt >= 16 && lt <= 24 ? 'happy' : 'open';
      s.prop1 = pickStage(PLANT_STAGES_K, lt, 'wilt2');
      s.prop2 = lt >= 17 && lt < 21 ? 'd1' : null;
    } else {
      s.body = lt < 8 ? 'squash2' : 'stand';
      s.clawR = lt < 8 ? 'low' : 'stub';
      s.eyes =
        lt < 8 ? shiftFrame(p.eyes?.open, 0, 3) : lt >= 16 && lt <= 24 ? 'happy' : lt > 24 ? 'half' : 'open';
      s.prop1 = pickStage(PLANT_STAGES_C, lt, 'wilt3');
      s.prop2 = lt >= 17 && lt < 21 ? 'd1' : lt >= 21 && lt < 23 ? 'd2' : null;
      s.extraSym = lt > 28 ? (SYMS.sweat ?? null) : sym;
    }
  },
  butterfly: butterflyRecipe,
  butterflies: butterflyRecipe,
  onFire(s, { lt }) {
    const cool = lt >= 30;
    const lv = lt < 5 ? 1 : lt < 10 ? 2 : 3;
    s.backProp = cool ? null : `fire${lv}${lt % 4}`;
    s.prop1 = 'mug';
    s.eyes = 'open';
    s.extraSym = cool ? (PROPS.smoke ?? null) : (SYMS[`fireSpark${lt % 3}`] ?? null);
  },
  siren(s, { isFelineRig, lt, clipMod }) {
    const suffix = Math.floor(lt / 6) % 2 ? 'B' : '';
    const idx = lt % 4;
    const beams = ['beamL', 'beamF', 'beamR', null] as const;
    const sirens = ['sirenL', 'sirenF', 'sirenR', 'sirenDim'] as const;
    const beam = beams[idx] ?? null;
    const siren = sirens[idx] ?? 'sirenDim';
    s.body = clipMod ? 'squash' : 'stand';
    s.eyes = 'wide';
    s.prop1 = `${siren}${suffix}`;
    s.prop2 = beam ? `${beam}${suffix}` : null;
    s.extraSym = clipMod ? (SYMS.bang ?? null) : (SYMS.sweat ?? null);
    if (isFelineRig) s.ears = 'airplane';
  },
  lookNod(s, { isFelineRig, lt, opts, sym }) {
    const fL = opts.dir === 'left';
    const at = Number(opts.clipParam ?? (isFelineRig ? 5 : 3));
    const nod = lt >= at && lt < at + 2;
    s.body = fL ? 'turnL' : 'turnR';
    s.eyes = nod ? 'happy' : fL ? 'openL' : 'openR';
    if (nod) {
      s.sink = 1;
      s.legs = 'crouch';
    }
    s.extraSym = sym ?? (lt >= at + 2 && lt < at + 8 ? ((isFelineRig ? SYMS.heart : SYMS.note) ?? null) : null);
  },
  gaze(s, { isCat, opts }) {
    const fL = opts.dir === 'left';
    const up = opts.clipParam === 1;
    s.body = fL ? 'turnL' : 'turnR';
    s.eyes = up ? (fL ? 'upL' : 'upR') : fL ? 'openL' : 'openR';
    if (isCat && (opts.earTwitch === 'L' || opts.earTwitch === 'R')) {
      s.ears = opts.earTwitch === 'L' ? 'twitchL' : 'twitchR';
    }
  },
};

function resolvePart(dict: PartGroup | undefined, val: string | SpriteLayer | null | undefined): SpriteLayer | null {
  if (!val) return null;
  if (typeof val === 'string') return dict?.[val] ?? null;
  return val;
}

export function composePoseLayers(
  species: MascotSpecies,
  poseKey: string,
  tickIdx: number,
  opts: ComposePoseOptions = {},
): SpriteLayer[] {
  if (poseKey === 'yawnStretch') {
    const lt = Number(opts.clipTick ?? tickIdx);
    const first = lt < YAWN_STRETCH_SPLIT;
    return composePoseLayers(species, first ? 'yawn' : 'stretch', tickIdx, {
      ...opts,
      clipTick: first ? lt : lt - YAWN_STRETCH_SPLIT,
    });
  }

  const isCat = species === 'k';
  const isWhale = species === 'w';
  const isFelineRig = isCat || isWhale;
  const p = isCat ? CAT_PARTS : isWhale ? WHALE_PARTS : CLAWD_PARTS;
  const frameMod = tickIdx % 2;
  const phase4 = ((tickIdx % 4) + 4) % 4;
  const sym = opts.sym ? (SYMS[opts.sym] ?? null) : null;
  const lt = Math.max(0, Number(opts.clipTick ?? tickIdx));
  const clipMod = lt % 2;
  const blinkStage: MascotBlinkStage = opts.blinkStage ?? (opts.blink ? 'closed' : null);
  const tailCycle = ['up', 'sway', 'curl', 'up'] as const;

  const s: MutablePoseState = {
    backProp: null,
    shadow: opts.noShadow ? null : 'w12',
    body: 'stand',
    eyes: opts.eyeScan === -1 ? 'openL' : opts.eyeScan === 1 ? 'openR' : 'open',
    legs: isWhale ? null : 'stand',
    mouth: null,
    prop1: null,
    prop2: null,
    extraSym: sym,
    sink: 0,
    clawL: isFelineRig ? null : 'stub',
    clawR: isFelineRig ? null : 'stub',
    ears: isFelineRig ? 'stand' : null,
    paws: isFelineRig ? 'none' : null,
    tail: isFelineRig ? (tailCycle[phase4] ?? 'up') : null,
  };

  const evalCtx: PoseEvalContext = {
    isCat,
    isWhale,
    isFelineRig,
    p,
    poseKey,
    tickIdx,
    lt,
    frameMod,
    clipMod,
    phase4,
    opts,
    sym,
  };

  if (Object.prototype.hasOwnProperty.call(POSE_RECIPES, poseKey)) {
    const fn = POSE_RECIPES[poseKey];
    if (fn) fn(s, evalCtx);
  } else {
    const dsl = POSE_DSL[poseKey];
    if (dsl) applyDslPose(s, dsl, evalCtx);
  }

  if (isFelineRig && s.body === 'squash' && s.ears === 'stand') s.ears = 'nod';
  if (isWhale && (poseKey === 'happy' || poseKey === 'pet') && !s.prop1) {
    s.prop1 = frameMod ? 'whaleSpout1' : 'whaleSpout0';
  }
  if (isWhale && (poseKey === 'flat' || poseKey === 'land')) s.tail = 'loaf';
  if (isFelineRig && SLOW_TAIL_POSES.has(poseKey) && s.tail !== null) {
    s.tail = opts.reduced ? 'up' : Math.floor(tickIdx / 3) % 2 ? 'sway' : 'up';
  }

  if (poseKey === 'idle') {
    if (isCat) {
      if (opts.earTwitch === 'L') s.ears = 'twitchL';
      else if (opts.earTwitch === 'R') s.ears = 'twitchR';
    } else if (isWhale) {
      if (opts.earTwitch) s.tail = 'puff';
      if (opts.clawSnap) s.paws = 'flap';
    } else {
      if (opts.clawSnap === 'L') s.clawL = 'open';
      else if (opts.clawSnap === 'R') s.clawR = 'open';
    }
    if (opts.breath) {
      s.sink = 1;
      if (!isWhale) s.legs = 'crouch';
      if (s.shadow) s.shadow = 'w14';
    }
  }

  if (isWhale && s.sink > 0 && poseKey !== 'peek') {
    if (s.body === 'stand') s.body = 'squash';
    s.sink = 0;
  }

  const backProp = resolvePart(PROPS, s.backProp);
  const shadow = resolvePart(p.shadow, s.shadow);
  const legs = resolvePart(p.legs, s.legs);
  let body = resolvePart(p.body, s.body);
  let mouth = resolvePart(p.mouth, s.mouth);
  let eyes = resolvePart(p.eyes, s.eyes);
  const prop1 = resolvePart(PROPS, s.prop1);
  const prop2 = resolvePart(PROPS, s.prop2);
  const extraSym = resolvePart(SYMS, s.extraSym) ?? (typeof s.extraSym === 'object' ? s.extraSym : null);

  if (blinkStage && BLINKABLE_POSES.has(poseKey) && eyes) {
    const eyeDx =
      eyes === p.eyes?.open ? 0 : eyes === p.eyes?.openL ? -1 : eyes === p.eyes?.openR ? 1 : null;
    if (eyeDx !== null) {
      const blinkBase = blinkStage === 'half' ? p.eyes?.half : p.eyes?.blink;
      if (blinkBase) eyes = shiftFrame(blinkBase, eyeDx, 0);
    }
  }

  if (!isFelineRig) {
    let clawL = resolvePart(p.clawL, s.clawL);
    let clawR = resolvePart(p.clawR, s.clawR);
    if (s.body === 'squash') {
      if (clawL && clawL === p.clawL?.up) clawL = shiftFrame(clawL, 0, 2);
      if (clawR && clawR === p.clawR?.up) clawR = shiftFrame(clawR, 0, 2);
    }
    if (s.sink) {
      body = shiftFrame(body, 0, s.sink);
      eyes = shiftFrame(eyes, 0, s.sink);
      clawL = shiftFrame(clawL, 0, s.sink);
      clawR = shiftFrame(clawR, 0, s.sink);
      mouth = shiftFrame(mouth, 0, s.sink);
    }
    let crystal: SpriteLayer | null = null;
    if (opts.crystal && !CRYSTAL_HIDE_POSES.has(poseKey) && !(extraSym && !CRYSTAL_OK_SYMS.has(extraSym))) {
      crystal = (opts.crystalBob ? PROPS.iceCrystalHi : PROPS.iceCrystal) ?? null;
    }
    return [backProp, shadow, legs, body, mouth, eyes, clawL, clawR, prop1, prop2, crystal, extraSym].filter(
      (layer): layer is SpriteLayer => layer !== null,
    );
  }

  let ears = resolvePart(p.ears, s.ears);
  let paws = resolvePart(p.paws, s.paws);
  let tail = resolvePart(p.tail, s.tail);
  if (isWhale && s.body === 'squash' && eyes && !String(s.eyes ?? '').startsWith('loaf')) {
    eyes = shiftFrame(eyes, 0, 1);
  }
  if (s.sink) {
    body = shiftFrame(body, 0, s.sink);
    ears = shiftFrame(ears, 0, s.sink);
    eyes = shiftFrame(eyes, 0, s.sink);
    paws = shiftFrame(paws, 0, s.sink);
    tail = shiftFrame(tail, 0, s.sink);
    mouth = shiftFrame(mouth, 0, s.sink);
  }
  return [backProp, shadow, tail, legs, body, mouth, ears, eyes, paws, prop1, prop2, extraSym].filter(
    (layer): layer is SpriteLayer => layer !== null,
  );
}

interface CompositeGrid {
  readonly g: string[][];
  readonly minX: number;
  readonly minY: number;
  readonly W: number;
  readonly H: number;
}

function compositeGrid(layers: readonly SpriteLayer[]): CompositeGrid | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const part of layers) {
    for (let ry = 0; ry < part.rows.length; ry += 1) {
      const row = part.rows[ry];
      if (!row) continue;
      for (let rx = 0; rx < row.length; rx += 1) {
        const ch = row[rx];
        if (!ch || ch === '.' || ch === ' ') continue;
        const x = part.ox + rx;
        const y = part.oy + ry;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (minX === Infinity) return null;
  const W = maxX - minX + 1;
  const H = maxY - minY + 1;
  const g: string[][] = Array.from({ length: H }, () => Array.from({ length: W }, () => '.'));
  for (const part of layers) {
    for (let ry = 0; ry < part.rows.length; ry += 1) {
      const row = part.rows[ry];
      if (!row) continue;
      const targetRow = g[part.oy + ry - minY];
      if (!targetRow) continue;
      for (let rx = 0; rx < row.length; rx += 1) {
        const ch = row[rx];
        if (!ch || ch === '.' || ch === ' ') continue;
        targetRow[part.ox + rx - minX] = ch;
      }
    }
  }
  return { g, minX, minY, W, H };
}

function pickSeams(lines: readonly string[], count: number, remove: boolean, protectTail: number): Set<number> {
  const n = lines.length;
  if (!count || n < 3) return new Set<number>();
  const center = (n - 1) / 2;
  const cand: Array<{ i: number; score: number; pure: boolean }> = [];
  for (let i = 0; i < n; i += 1) {
    const line = lines[i] ?? '';
    const blank = !/[^.]/.test(line);
    const pure = !blank && /^[#.]+$/.test(line);
    const same = (i > 0 && lines[i - 1] === line) || (i < n - 1 && lines[i + 1] === line);
    let score = Math.abs(i - center) + (pure ? 0 : same ? 2 : 20);
    if (blank) score += 40;
    if (protectTail && i >= n - protectTail) score += 30;
    if (i === 0 || i === n - 1) score += 8;
    cand.push({ i, score, pure });
  }
  cand.sort((a, b) => a.score - b.score || a.i - b.i);
  const chosen = new Set<number>();
  const limit = Math.min(count, n - 2);
  for (const c of cand) {
    if (chosen.size >= limit) break;
    if (remove && !c.pure) {
      const ok = (j: number): boolean => j >= 0 && j < n && !chosen.has(j) && lines[j] === lines[c.i];
      if (!ok(c.i - 1) && !ok(c.i + 1)) continue;
    }
    chosen.add(c.i);
  }
  for (const c of cand) {
    if (chosen.size >= limit) break;
    chosen.add(c.i);
  }
  return chosen;
}

function buildSeamMap(n: number, removeSet: ReadonlySet<number>, dupSet: ReadonlySet<number>): number[] {
  const map: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (removeSet.has(i)) continue;
    map.push(i);
    if (dupSet.has(i)) map.push(i);
  }
  return map;
}

export function squashLayersToGrid(
  layers: readonly SpriteLayer[],
  sqW: number,
  sqH: number,
): SquashedGridResult | null {
  const comp = compositeGrid(layers);
  if (!comp) return null;
  const { g, minX, minY, W, H } = comp;
  const rowsStr = g.map((r) => r.join(''));
  const colsStr = Array.from({ length: W }, (_, x) => g.map((r) => r[x] ?? '.').join(''));
  const dw = Math.max(-(W - 2), Math.round(sqW || 0));
  const dh = Math.max(-(H - 2), Math.round(sqH || 0));
  const emptySet = new Set<number>();
  const colPick = pickSeams(colsStr, Math.abs(dw), dw < 0, 0);
  const rowPick = pickSeams(rowsStr, Math.abs(dh), dh < 0, 2);
  const colMap = buildSeamMap(W, dw < 0 ? colPick : emptySet, dw > 0 ? colPick : emptySet);
  const rowMap = buildSeamMap(H, dh < 0 ? rowPick : emptySet, dh > 0 ? rowPick : emptySet);
  const newW = colMap.length;
  const newH = rowMap.length;
  const left = minX + Math.round((W - newW) / 2);
  const top = minY + (H - newH);
  const rows = rowMap.map((ry) => colMap.map((cx) => g[ry]?.[cx] ?? '.').join(''));
  const targetOf = (map: readonly number[], src: number, n: number): number => {
    for (let s = src; s < n; s += 1) {
      const t = map.indexOf(s);
      if (t >= 0) return t;
    }
    return map.length;
  };
  const shiftY = (y: number): number => {
    if (y > minY + H - 1) return 0;
    const src = Math.max(0, y - minY);
    return top + targetOf(rowMap, src, H) - (minY + src);
  };
  const shiftX = (x: number): number => {
    const src = Math.max(0, Math.min(W - 1, x - minX));
    return left + targetOf(colMap, src, W) - (minX + src);
  };
  return { layer: { rows, ox: left, oy: top }, shiftX, shiftY };
}

const LAYER_SIG_CACHE = new WeakMap<SpriteLayer, string>();

export function computeLayersSignature(layers: readonly SpriteLayer[]): string {
  let key = '';
  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i];
    if (!layer) continue;
    let sig = LAYER_SIG_CACHE.get(layer);
    if (sig === undefined) {
      sig = `${layer.ox},${layer.oy},${layer.grounded ? 1 : 0}:${layer.rows.join('/')}`;
      LAYER_SIG_CACHE.set(layer, sig);
    }
    key += (key ? '|' : '') + sig;
  }
  return key;
}

function maxRowWidth(layer: SpriteLayer): number {
  let w = 1;
  for (const row of layer.rows) {
    if (row.length > w) w = row.length;
  }
  return w;
}

function drawLayerSet(
  ctx: CanvasRenderingContext2D,
  oxGrid: number,
  oyGrid: number,
  pxSize: number,
  palette: Readonly<Record<string, string>>,
  layers: readonly SpriteLayer[],
): void {
  let lastFill = '';
  for (const part of layers) {
    if (!part.rows.length) continue;
    for (let ry = 0; ry < part.rows.length; ry += 1) {
      const row = part.rows[ry];
      if (!row) continue;
      const py = (oyGrid + part.oy + ry) * pxSize;
      for (let rx = 0; rx < row.length; rx += 1) {
        const ch = row[rx];
        if (!ch || ch === '.' || ch === ' ') continue;
        const color = palette[ch];
        if (!color) continue;
        let run = 1;
        while (rx + run < row.length) {
          const nextCh = row[rx + run];
          if (!nextCh || nextCh === '.' || nextCh === ' ' || palette[nextCh] !== color) break;
          run += 1;
        }
        if (color !== lastFill) {
          ctx.fillStyle = color;
          lastFill = color;
        }
        ctx.fillRect((oxGrid + part.ox + rx) * pxSize, py, pxSize * run, pxSize);
        rx += run - 1;
      }
    }
  }
}

export function renderPixelLayers(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  dpr: number,
  oxGrid: number,
  oyGrid: number,
  pxSize: number,
  palette: Readonly<Record<string, string>>,
  layers: readonly SpriteLayer[],
  options: RenderPixelOptions = {},
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.imageSmoothingEnabled = false;

  const mirror = Boolean(options.mirror);
  const tyPx = Math.round((options.tyPx ?? 0) / pxSize) * pxSize;
  const sqW = Math.round(options.sqW ?? 0);
  const sqH = Math.round(options.sqH ?? 0);
  const anchorX = (oxGrid + 8) * pxSize;

  const contactShadows: SpriteLayer[] = [];
  const groundedProps: SpriteLayer[] = [];
  const bodyLayers: SpriteLayer[] = [];
  const rigidLayers: SpriteLayer[] = [];

  for (const layer of layers) {
    if (layer.grounded) {
      if (RIGID_LAYERS.has(layer)) groundedProps.push(layer);
      else contactShadows.push(layer);
    } else if (RIGID_LAYERS.has(layer)) {
      rigidLayers.push(layer);
    } else {
      bodyLayers.push(layer);
    }
  }

  let elasticLayers: SpriteLayer[] | null = null;
  if ((sqW !== 0 || sqH !== 0) && bodyLayers.length > 0) {
    const sq = squashLayersToGrid(bodyLayers, sqW, sqH);
    if (sq) {
      elasticLayers = [sq.layer];
      for (const r of rigidLayers) {
        const w = maxRowWidth(r);
        const dx = Math.round((sq.shiftX(r.ox) + sq.shiftX(r.ox + w - 1)) / 2);
        const dy = sq.shiftY(r.oy + r.rows.length - 1);
        const shifted = shiftFrame(r, dx, dy);
        if (shifted) elasticLayers.push(shifted);
      }
    }
  }
  if (!elasticLayers) {
    elasticLayers = [...bodyLayers, ...rigidLayers];
  }

  ctx.save();
  if (typeof options.clipBottomY === 'number') {
    ctx.beginPath();
    ctx.rect(0, 0, cssW, options.clipBottomY);
    ctx.clip();
  }

  if (contactShadows.length > 0) {
    drawLayerSet(ctx, oxGrid, oyGrid, pxSize, palette, contactShadows);
  }
  if (groundedProps.length > 0) {
    ctx.save();
    if (mirror) {
      ctx.translate(anchorX, 0);
      ctx.scale(-1, 1);
      ctx.translate(-anchorX, 0);
    }
    drawLayerSet(ctx, oxGrid, oyGrid, pxSize, palette, groundedProps);
    ctx.restore();
  }

  ctx.save();
  if (tyPx !== 0) ctx.translate(0, tyPx);
  if (mirror) {
    const flipSet: SpriteLayer[] = [];
    const symSet: SpriteLayer[] = [];
    for (const layer of elasticLayers) {
      if (SYM_LAYERS.has(layer)) symSet.push(layer);
      else flipSet.push(layer);
    }
    ctx.save();
    ctx.translate(anchorX, 0);
    ctx.scale(-1, 1);
    ctx.translate(-anchorX, 0);
    drawLayerSet(ctx, oxGrid, oyGrid, pxSize, palette, flipSet);
    ctx.restore();
    if (symSet.length > 0) {
      const placed = symSet.map((s) => ({
        ...s,
        ox: 16 - (s.ox + maxRowWidth(s)),
      }));
      drawLayerSet(ctx, oxGrid, oyGrid, pxSize, palette, placed);
    }
  } else {
    drawLayerSet(ctx, oxGrid, oyGrid, pxSize, palette, elasticLayers);
  }
  ctx.restore();
  ctx.restore();
}

const FX_STAMP_ROWS: Readonly<Record<FxParticleKind, readonly string[]>> = Object.freeze({
  heart: ['.1.1.', '11111', '.111.', '..1..'],
  miniHeart: ['1.1', '111', '.1.'],
  sparkPlus: ['.1.', '111', '.1.'],
  sparkDot: ['1'],
  bfUp: ['1...1', '11.11', '.121.', '..2..'],
  bfDn: ['.....', '11211', '.121.'],
  steam0: ['.1.', '1..', '.1.'],
  steam1: ['1..', '.1.', '..1'],
});

export function drawFxParticle(
  ctx: CanvasRenderingContext2D,
  kind: FxParticleKind,
  xCss: number,
  yCss: number,
  colorIdx: number,
  pxSize = PX,
): void {
  const rows = FX_STAMP_ROWS[kind];
  const snapX = Math.round(xCss / pxSize) * pxSize;
  const snapY = Math.round(yCss / pxSize) * pxSize;

  let primary = FX_PALETTE.sparks[0]!;
  const secondary = FX_PALETTE.bfBody;

  if (kind === 'heart' || kind === 'miniHeart') {
    primary = FX_PALETTE.hearts[Math.abs(colorIdx) % FX_PALETTE.hearts.length]!;
  } else if (kind === 'bfUp' || kind === 'bfDn') {
    primary = FX_PALETTE.bfWings[Math.abs(colorIdx) % FX_PALETTE.bfWings.length]!;
  } else if (kind === 'steam0' || kind === 'steam1') {
    primary = FX_PALETTE.steam[Math.abs(colorIdx) % FX_PALETTE.steam.length]!;
  } else {
    primary = FX_PALETTE.sparks[Math.abs(colorIdx) % FX_PALETTE.sparks.length]!;
  }

  let lastFill = '';
  for (let ry = 0; ry < rows.length; ry += 1) {
    const row = rows[ry];
    if (!row) continue;
    for (let rx = 0; rx < row.length; rx += 1) {
      const ch = row[rx];
      if (!ch || ch === '.') continue;
      const fill = ch === '2' ? secondary : primary;
      if (fill !== lastFill) {
        ctx.fillStyle = fill;
        lastFill = fill;
      }
      ctx.fillRect(snapX + rx * pxSize, snapY + ry * pxSize, pxSize, pxSize);
    }
  }
}
