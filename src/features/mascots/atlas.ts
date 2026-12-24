import type { MascotSpecies } from '../../shared/config';

export type MascotState = 'idle' | 'work' | 'sleep' | 'peek';
export type MascotAction =
  | 'idle'
  | 'walk'
  | 'hop'
  | 'work'
  | 'sleep'
  | 'yawn'
  | 'peek'
  | 'pet'
  | 'dangle'
  | 'land'
  | 'sip'
  | 'butterfly'
  | 'snack'
  | 'mail'
  | 'wave';

export interface SpriteLayer {
  readonly ox: number;
  readonly oy: number;
  readonly rows: readonly string[];
  readonly grounded?: boolean;
}

export interface MascotActionMeta {
  readonly frames: number;
  readonly frameMs: number;
}

export const MASCOT_PIXEL_SCALE = 3;
export const MASCOT_GRID_W = 32;
export const MASCOT_GRID_H = 28;
export const MASCOT_FRAME_W = MASCOT_GRID_W * MASCOT_PIXEL_SCALE;
export const MASCOT_FRAME_H = MASCOT_GRID_H * MASCOT_PIXEL_SCALE;
export const MASCOT_ORIGIN_X = 8;
export const MASCOT_ORIGIN_Y = 17;

export const MASCOT_SPECIES_LABELS: Readonly<Record<MascotSpecies, string>> = Object.freeze({
  c: 'Clawd',
  k: 'Cat',
  w: 'Whale',
});

export const MASCOT_ACTION_META: Readonly<Record<MascotAction, MascotActionMeta>> = Object.freeze({
  idle: { frames: 6, frameMs: 520 },
  walk: { frames: 4, frameMs: 160 },
  hop: { frames: 4, frameMs: 160 },
  work: { frames: 4, frameMs: 160 },
  sleep: { frames: 4, frameMs: 650 },
  yawn: { frames: 3, frameMs: 320 },
  peek: { frames: 2, frameMs: 650 },
  pet: { frames: 4, frameMs: 160 },
  dangle: { frames: 4, frameMs: 160 },
  land: { frames: 1, frameMs: 140 },
  sip: { frames: 4, frameMs: 320 },
  butterfly: { frames: 4, frameMs: 320 },
  snack: { frames: 4, frameMs: 360 },
  mail: { frames: 4, frameMs: 480 },
  wave: { frames: 4, frameMs: 280 },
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

const SHARED_PROP_PALETTE = decodePal(
  'k9c958c;wfbf8f1;cecdfc6;ga8a194;B5b8fb9;bcfe3ee;rcc4f45;ye8b64a;hrgba(20, 20, 19, 0.20);d9a8e80;D6f8ca6;pef9aa6;n8b5e3c;l6a6158;e78716a;F9e3324;fc9642a;Ye0a23c;Vfff1dc;mrgba(120, 112, 104, 0.55);G7dff9b;trgba(125, 255, 155, 0.38);Nff6bd6;urgba(255, 107, 214, 0.38);Weffff3;Z232120;z756f69;A3d8bff;Ed6e8ff;C2753a8;irgba(80, 150, 255, 0.78);Irgba(80, 150, 255, 0.32);Lff3b30;Hffd6d2;xb3312a;jrgba(255, 80, 60, 0.78);Jrgba(255, 80, 60, 0.32);Pd87e64;Mded6cc;Rff3b4f;ac6d9f7;v788eac',
);

const PALETTES: Record<MascotSpecies, Readonly<Record<string, string>>> = {
  c: decodePal('#d97757;sbf684c;o141413;Od97757;qe8a88e;Qf1cbbb', SHARED_PROP_PALETTE),
  k: decodePal('#947fd6;s735eb5;o141413;ka89fc4;B6a8fd6;O947fd6;qb6a7e6;Qd9cff6', SHARED_PROP_PALETTE),
  w: decodePal('#4e6fff;s3450cf;o141413;O4e6fff;q86a2ff;Qc7d6ff;Ue5f0ff;Ta8cbff;X38bdf8', SHARED_PROP_PALETTE),
};

const SPRITE_ATLAS_RAW =
  'c.shadow!w12=2,10,g:12h;w14=1,10,g:14h;w10=3,10,g:10h|c.body!stand=2,0:12#*8;tall=2,-1:12#*9;squash=1,2:.12s./14#*6;squash2=1,4:.12s./14#*4;flat=2,7:12s/12#*2;turnL=2,0:11#s*8;turnR=~turnL;leanR=2,0:.12#*4/12#.*4;leanL=~leanR;peek=2,2:12#*6|c.eyes!open=4,2:o6.o*2;openL=@open,3,2;openR=@open,5,2;half=4,3:o6.o;shut=3,3:oo6.oo;happy=3,2:.o6.o./o.o4.o.o;squint=4,2:o6.o/.o4.o./o6.o;wide=3,2:oo6.oo*2;peekOpen=@open,4,4;peekHalf=@half,4,5;flatEyes=4,8:oo4.oo;blink=3,3:ss6.ss;upL=@open,3,1;up=@open,4,1;upR=@open,5,1|c.mouth!small=6,5:.ss.;yawn=6,5:4s/.ss.|c.legs!stand=2,8:.#.#4.#.#.*2;crouch=2,9:.#.#4.#.#.;tuck=2,8:..#.#..#.#..*2;walkA=2,8:.#.s4.#.s./.#6.#3.;walkB=~walkA;dangle=2,8:.#.#4.#.#./.#.#8.*2;dangle2=~dangle;flailA=2,8:#3.#..#3.#/#10.#;flailB=2,8:..#.#..#.#../4.#..#4.;flailC=2,8:#..#4.#..#/3.#4.#..#|c.clawL!stub=0,5:##*2;front=0,5:ss*2;up=0,-2:##*2/#.;peekGrip=1,7:ss;flatLeft=@peekGrip,0,8;open=0,4:##/.#/##|c.clawR!stub=14,5:##*2;front=14,5:ss*2;up=14,-2:##*2/.#;low=14,8:3#*2;reach1=14,4:3.##/5#;write1=@front,13,6;write2=@front;peekGrip=13,7:ss;flatRight=@peekGrip,14,8;open=14,4:##/#./##;waveOut=14,-1:.##*2/#..|k.ears!stand=2,-1:#10.#/##8.##;nod=@stand,2,0;loaf=@stand,2,2;airplane=0,0:##12.##/3#10.3#;peek=@stand,2,1;flat=1,6:#12.#;twitchL=2,-1:11.#/##8.##;twitchR=~twitchL|k.body!stand=2,1:12#*7;loaf=1,4:.12s./14#*5;stretch=2,0:s11#/12#*2/.11#*2/..10#/12#*2;turnL=2,1:11#s*7;turnR=~turnL;leanR=2,1:.12#*4/12#.*3;leanL=~leanR|k.eyes!loafShut=3,6:oo6.oo;loafHalf=4,6:o6.o|k.paws!none=0,0:;groom1=12,4:ss*2;groom2=@groom1,12,3;cheer=0,2:#14.#*2;up=0,-1:##12.##*2;peekGrip=1,7:ss10.ss;write1=@groom1,13,5;write2=@groom1,14,6;upR=14,0:##*2|' +
  'k.tail!up=14,3:.s/.#*2/##;sway=14,3:.#*2/s#/#.;curl=14,4:##/.#/s#;loaf=14,6:.#*2/s#;puff=14,2:.#/##*2/s#/#.|' +
  'w.body!stand=2,1:.10#./12#*4/##8U##/#10U#/.#8U#./..8T..;squash=1,3:..10s../.12#./14#*2/##10U##/.#10U#./..10T..;loaf=2,4:.10s./12#*2/##8U##/#10U#/.10T.;stretch=2,0:.s9#./12#*4/##8U##/#10U#/.#8U#./..8T..;flat=2,7:.10s./12#/#10U#;turnL=2,1:.9#s./11#s*4/#8U##s/10U#s/.8U#s./..8T..;turnR=~turnL;leanR=2,1:..10#/.12#*4/.##8U##/#10U#./.#8U#../..8T..;leanL=1,1:.10#../12#.*4/##8U##./.#10U#/..#8U#./..8T..;peek=2,2:.10#./12#*4/##8T##|' +
  'w.paws!none=0,6:.s/ss;flap=0,5:ss/.s;cheer=0,4:ss12.ss/.s12.s.;up=@cheer,0,2;upR=14,4:ss/.s;groom1=0,5:.s11.ss/ss11.ss;groom2=@groom1,0,4;write1=@groom1,0,5;write2=0,6:.s12.ss/ss12.ss;peekGrip=1,7:ss10.ss;tuck=1,7:s|' +
  'w.tail!up=13,1:..#..#/..4#/3.##./..3#./.3#../##s3.;sway=13,2:3.#..#/..4#./..3#../.3#3./##s4.;curl=13,3:..#.#./..3#./.3#../##s3.;loaf=13,5:..#.#./.3#../##s3.;puff=13,0:..#..#/..4#/..3#./.3#../3#3./##s3.|' +
  'p!whaleSpout0=5,-3:.B..B./..AA../..BA../..AA..;whaleSpout1=4,-5:.B4.B./B.A..A.B/..AB.BA./3.AA3./3.BA3./3.AA3.;whaleSpout2=3,-5:..B4.B../.A6.A./B3.BB3.B/4.AA4./.B..BA..B./4.AA4.;quill1=15,3:..B/.B./k..;quill2=@quill1,16,4;sheet=12,8:6c/ckk3c/6g;mug=13,4:..4D/3DbwD/D.DbbD/3DbbD/..4D;cloth1=13,2:cw../w3c/.cwc/..c.;cloth2=14,3:..cw/3cw/.cwc/..c.;bowl=12,7:5w/DBwBD/.3D.;bowlEmpty=12,8:D3gD/.3D.;chop1=12,4:3.n/..n./.n../n3.;chop2=12,3:3.n/..n./.n../w3.;fishDish=11,7:.PPsPP./7D/.5D.;fishBone=11,7:.M.M.M./7D/.5D.;envS=12,5:6d/ddwwdd/dwddwd/d4wd/6d;envSOpen=12,4:..dd../.dwwd./6d/d4wd*2/6d;letter=14,1:7d/d5cd/d3gccd/d5cd/d4gcd/d5cd/dggccrd/7d;seed=15,8,g:On/nO;p1=16,7,g:O/l*2;p2=16,6,g:O/l*3;p3=14,5,g:..O../..l../O.l.O/.3l./..l..;p4=14,3,g:..O../O.l.O/.3l./O.l.O/.3l./..l..*2;d1=13,0,g:3.O3./O5.O/.O3.O./7./O5.O/7.*2/3.O3.;d2=13,-2,g:.q3.q./3.q3./q5.q/7./.q3.q./7./3.q3.;wilt1=14,3,g:..q../q.l.q/.3l./q.l.q/.3l./..l..*2;wilt2=14,4,g:q4./.q.q./..ll./.q.l./..ll./..l..;wilt3=15,6,g:Q.Q/.l./Ql./.l.;bfUp=13,-4:B3.B/BB.BB/.BkB./..k..;bfDn=13,-4:5.*2/BBkBB/.BkB.;bfLeftUp=@bfUp,1,-5;bfLeftDn=@bfDn,1,-5;bfRest=7,-3:..B../.BB../..k..;stickUp=14,-9:WW/GG*6;stickLT=9,-9:5.tt/WG3.tt/.GG..tt/..GG.tt/3.GGtt/4.GGt/5.GG;stickRT=~stickLT,14,-9;sirenDim=5,-4:..LL../.4x.*2/6l;sirenL=5,-4:..Lx../.HLxx./.LLxx./6l;sirenF=5,-4:..HH../.LHHL./.4L./6l;sirenR=~sirenL;beamL=-1,-7:J5./.j4./..j3./6./J3j../6./.Jjj..;beamF=4,-7:J..JJ..J/.j.jj.j.;micStand=1,4,g:6.ZZ6./6.Zz6./6.ZZ6./6.Z7.*2/5.4Z5.;micSink1=1,6,g:6.ZZ6./6.Zz6./6.ZZ6./5.4Z5.;micSink2=1,8,g:6.ZZ6./5.4Z5.;smoke=6,-4:.m./mm./.mm/.m.;iceCrystal=5,-6:..av../.aavv./3a3v/.aavv./..av..;iceCrystalHi=@iceCrystal,5,-7;laser0=16,7,g:.p./pRp/.p.;laser1=18,8,g:.R./RpR;laser2=15,8,g:pRp/.R.;hotCup0=12,3:.m..m./m..m../5D./D3nDD/D3nD./.3D..;hotCup1=12,3:m..m../.m..m./5D./D3nDD/D3nD./.3D..;donut0=12,4:.3p./pywpp/pp.pn/5n/.3n.;donut1=12,4:.pp../pyw../pp.pn/5n/.3n.|' +
  's!heart=5,-7:.r.r./5r/.3r./..r..;spark=5,-8:..y..*2/5y/..y..*2;z1=10,-6:4k/..k./.k../4k;z2=12,-9:3k/.k./3k;vein=5,-7:.r.r./rr.rr/5./rr.rr/.r.r.;bang=6,-8:.r.*3/3./.r.;q=5,-9:.3k./k3.k/3.k./..k../5./..k..;note=5,-8:..kk./..k.k/..k../3k../kk3.;sweat=13,-4:.B./BbB*2/.B.;tilde=5,-7:.k3./k.k.k/3.k.;dozeZ0=@z2,12,-3;dozeZ1=@z1,13,-7;dozeZ2=14,-12:5k/3.k./..k../.k3./5k;fireSpark0=5,-8:..Y../f3.V/..f..;fireSpark1=5,-9:.V..f/..Y../f4.;fireSpark2=5,-8:f..Y./4.V/.f3.;sleepBubble0=12,4:.b./bEb/.b.;sleepBubble1=12,3:.bb./bEwb/bEEb/.bb.';

type PartGroup = Record<string, SpriteLayer>;
type PartMap = Record<string, PartGroup>;

interface DecodedAtlas {
  c: PartMap;
  k: PartMap;
  w: PartMap;
  p: PartGroup;
  s: PartGroup;
}

function mirrorFrame(fr: SpriteLayer, partW: number): SpriteLayer {
  let w = 0;
  for (const row of fr.rows) {
    if (row.length > w) w = row.length;
  }
  const rows = fr.rows.map((row) => row.padEnd(w, '.').split('').reverse().join(''));
  return fr.grounded
    ? { rows, ox: partW - (fr.ox + w), oy: fr.oy, grounded: true }
    : { rows, ox: partW - (fr.ox + w), oy: fr.oy };
}

function decodeSpriteAtlas(raw: string): DecodedAtlas {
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
      grp[name] = fl === 'g' ? { ox: +ox, oy: +oy, grounded: true, rows } : { ox: +ox, oy: +oy, rows };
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
const CLAWD_PARTS: PartMap = ATLAS.c;
const CAT_PARTS: PartMap = {
  shadow: CLAWD_PARTS.shadow ?? {},
  ...ATLAS.k,
  mouth: CLAWD_PARTS.mouth ?? {},
  legs: CLAWD_PARTS.legs ?? {},
  eyes: {},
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
if (ATLAS.k.eyes?.loafShut && CAT_PARTS.eyes) CAT_PARTS.eyes.loafShut = ATLAS.k.eyes.loafShut;
if (ATLAS.k.eyes?.loafHalf && CAT_PARTS.eyes) CAT_PARTS.eyes.loafHalf = ATLAS.k.eyes.loafHalf;

const WHALE_PARTS: PartMap = {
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

const PROPS: PartGroup = ATLAS.p;
const SYMS: PartGroup = ATLAS.s;

function shiftLayer(layer: SpriteLayer | undefined, dx: number, dy: number): SpriteLayer | undefined {
  if (!layer || (!dx && !dy)) return layer;
  return { ...layer, ox: layer.ox + dx, oy: layer.oy + dy };
}

function getPart(parts: PartMap, group: string, key: string | null | undefined): SpriteLayer | undefined {
  if (!key) return undefined;
  return parts[group]?.[key];
}

interface PoseSpec {
  shadow?: string | null;
  legs?: string | null;
  body: string;
  mouth?: string | null;
  eyes: string;
  ears?: string | null;
  paws?: string | null;
  tail?: string | null;
  clawL?: string | null;
  clawR?: string | null;
  prop1?: string | null;
  prop2?: string | null;
  sym?: string | null;
  sink?: number;
}

function buildLayers(species: MascotSpecies, spec: PoseSpec): SpriteLayer[] {
  const parts = species === 'c' ? CLAWD_PARTS : species === 'k' ? CAT_PARTS : WHALE_PARTS;
  const sink = species === 'w' ? (spec.body === 'peek' ? (spec.sink ?? 0) : 0) : (spec.sink ?? 0);
  const eyeDy = species === 'w' && spec.body === 'squash' && !spec.eyes.startsWith('loaf') ? sink + 1 : sink;
  const shadow = getPart(parts, 'shadow', spec.shadow);
  const legs = getPart(parts, 'legs', spec.legs);
  const body = shiftLayer(getPart(parts, 'body', spec.body), 0, sink);
  const mouth = shiftLayer(getPart(parts, 'mouth', spec.mouth), 0, sink);
  const eyes = shiftLayer(getPart(parts, 'eyes', spec.eyes), 0, eyeDy);
  const prop1 = spec.prop1 ? PROPS[spec.prop1] : undefined;
  const prop2 = spec.prop2 ? PROPS[spec.prop2] : undefined;
  const sym = spec.sym ? SYMS[spec.sym] : undefined;

  if (species === 'c') {
    const clawL = shiftLayer(getPart(parts, 'clawL', spec.clawL), 0, sink);
    const clawR = shiftLayer(getPart(parts, 'clawR', spec.clawR), 0, sink);
    return [shadow, legs, body, mouth, eyes, clawL, clawR, prop1, prop2, sym].filter(
      (layer): layer is SpriteLayer => layer !== undefined,
    );
  }
  const ears = shiftLayer(getPart(parts, 'ears', spec.ears), 0, sink);
  const paws = shiftLayer(getPart(parts, 'paws', spec.paws), 0, sink);
  const tail = shiftLayer(getPart(parts, 'tail', spec.tail), 0, sink);
  return [shadow, tail, legs, body, mouth, ears, eyes, paws, prop1, prop2, sym].filter(
    (layer): layer is SpriteLayer => layer !== undefined,
  );
}

function makeBase(species: MascotSpecies, over: Partial<PoseSpec> & Pick<PoseSpec, 'eyes'>): PoseSpec {
  if (species === 'c') {
    return { shadow: 'w12', legs: 'stand', body: 'stand', clawL: 'stub', clawR: 'stub', ...over };
  }
  if (species === 'k') {
    return { shadow: 'w12', legs: 'stand', body: 'stand', ears: 'stand', paws: 'none', tail: 'up', ...over };
  }
  return { shadow: 'w12', body: 'stand', paws: 'none', tail: 'up', ...over };
}

function buildActionSpecs(sp: MascotSpecies, action: MascotAction): PoseSpec[] {
  const b = (over: Partial<PoseSpec> & Pick<PoseSpec, 'eyes'>): PoseSpec => makeBase(sp, over);
  const isC = sp === 'c';
  const isK = sp === 'k';

  switch (action) {
    case 'idle':
      return isC
        ? [
            b({ eyes: 'open' }),
            b({ shadow: 'w14', legs: 'crouch', eyes: 'open', sink: 1 }),
            b({ eyes: 'openL', clawR: 'open' }),
            b({ eyes: 'openR' }),
            b({ shadow: 'w14', legs: 'crouch', eyes: 'open', sink: 1 }),
            b({ eyes: 'blink' }),
          ]
        : isK
          ? [
              b({ eyes: 'open' }),
              b({ shadow: 'w14', legs: 'crouch', eyes: 'open', tail: 'sway', sink: 1 }),
              b({ eyes: 'openL', ears: 'twitchL', tail: 'curl' }),
              b({ eyes: 'openR', ears: 'twitchR', tail: 'sway' }),
              b({ shadow: 'w14', legs: 'crouch', eyes: 'open', tail: 'up', sink: 1 }),
              b({ eyes: 'blink', tail: 'curl' }),
            ]
          : [
              b({ eyes: 'open' }),
              b({ shadow: 'w14', body: 'squash', eyes: 'open', tail: 'sway' }),
              b({ eyes: 'openL', paws: 'flap', tail: 'puff' }),
              b({ eyes: 'openR', tail: 'curl' }),
              b({ shadow: 'w14', body: 'squash', eyes: 'open', paws: 'flap', tail: 'sway' }),
              b({ eyes: 'blink' }),
            ];

    case 'walk':
      return isC
        ? [
            b({ body: 'turnR', legs: 'walkA', eyes: 'openR', clawL: 'front', clawR: 'stub' }),
            b({ body: 'leanR', legs: 'stand', eyes: 'openR' }),
            b({ body: 'turnL', legs: 'walkB', eyes: 'openR', clawL: 'stub', clawR: 'front' }),
            b({ body: 'leanL', legs: 'stand', eyes: 'openR' }),
          ]
        : isK
          ? [
              b({ body: 'turnR', legs: 'walkA', ears: 'stand', eyes: 'openR', tail: 'sway' }),
              b({ body: 'leanR', legs: 'stand', ears: 'twitchR', eyes: 'openR', tail: 'up' }),
              b({ body: 'turnL', legs: 'walkB', ears: 'stand', eyes: 'openR', tail: 'curl' }),
              b({ body: 'leanL', legs: 'stand', ears: 'twitchL', eyes: 'openR', tail: 'puff' }),
            ]
          : [
              b({ body: 'leanR', eyes: 'openR', paws: 'flap', tail: 'puff' }),
              b({ body: 'stand', eyes: 'openR', paws: 'none', tail: 'sway' }),
              b({ body: 'leanR', eyes: 'openR', paws: 'flap', tail: 'up' }),
              b({ body: 'stretch', eyes: 'openR', paws: 'none', tail: 'puff' }),
            ];

    case 'hop':
      return isC
        ? [
            b({ shadow: 'w14', legs: 'crouch', eyes: 'half', sink: 1 }),
            b({ shadow: 'w10', body: 'tall', legs: 'tuck', eyes: 'wide', clawL: 'up', clawR: 'up' }),
            b({ shadow: 'w10', body: 'stand', legs: 'tuck', eyes: 'happy', clawL: 'up', clawR: 'up' }),
            b({ shadow: 'w14', body: 'squash', legs: 'crouch', eyes: 'half' }),
          ]
        : isK
          ? [
              b({ shadow: 'w14', legs: 'crouch', ears: 'airplane', eyes: 'half', tail: 'curl', sink: 1 }),
              b({ shadow: 'w10', body: 'stretch', legs: 'tuck', ears: 'stand', eyes: 'wide', paws: 'up', tail: 'puff' }),
              b({ shadow: 'w10', body: 'stand', legs: 'tuck', ears: 'stand', eyes: 'happy', paws: 'cheer', tail: 'up' }),
              b({ shadow: 'w14', body: 'squash', legs: 'crouch', ears: 'nod', eyes: 'half', tail: 'curl' }),
            ]
          : [
              b({ shadow: 'w14', body: 'squash', eyes: 'half', paws: 'tuck', tail: 'curl' }),
              b({ shadow: 'w10', body: 'stretch', eyes: 'wide', paws: 'up', tail: 'puff' }),
              b({ shadow: 'w10', body: 'stand', eyes: 'happy', paws: 'cheer', tail: 'up' }),
              b({ shadow: 'w14', body: 'squash', eyes: 'half', paws: 'tuck', tail: 'curl' }),
            ];

    case 'work':
      return isC
        ? [
            b({ legs: 'crouch', body: 'turnR', eyes: 'open', clawR: 'write1', prop1: 'sheet', prop2: 'quill1', sink: 1 }),
            b({ legs: 'crouch', eyes: 'openR', clawR: 'write2', prop1: 'sheet', prop2: 'quill2', sink: 1 }),
            b({ legs: 'crouch', body: 'turnR', eyes: 'open', clawR: 'write1', prop1: 'sheet', prop2: 'quill1', sink: 1 }),
            b({ legs: 'crouch', eyes: 'half', clawR: 'write2', prop1: 'sheet', prop2: 'quill2', sink: 1 }),
          ]
        : isK
          ? [
              b({ legs: 'crouch', ears: 'nod', eyes: 'open', paws: 'write1', tail: 'sway', prop1: 'sheet', prop2: 'quill1', sink: 1 }),
              b({ legs: 'crouch', eyes: 'openR', paws: 'write2', tail: 'curl', prop1: 'sheet', prop2: 'quill2', sink: 1 }),
              b({ legs: 'crouch', ears: 'nod', eyes: 'open', paws: 'write1', tail: 'sway', prop1: 'sheet', prop2: 'quill1', sink: 1 }),
              b({ legs: 'crouch', eyes: 'half', paws: 'write2', tail: 'curl', prop1: 'sheet', prop2: 'quill2', sink: 1 }),
            ]
          : [
              b({ body: 'squash', eyes: 'open', paws: 'write1', tail: 'sway', prop1: 'sheet', prop2: 'quill1' }),
              b({ body: 'squash', eyes: 'openR', paws: 'write2', tail: 'curl', prop1: 'sheet', prop2: 'quill2' }),
              b({ body: 'squash', eyes: 'open', paws: 'write1', tail: 'sway', prop1: 'sheet', prop2: 'quill1' }),
              b({ body: 'squash', eyes: 'half', paws: 'write2', tail: 'curl', prop1: 'sheet', prop2: 'quill2' }),
            ];

    case 'sleep':
      return isC
        ? [
            b({ shadow: 'w14', legs: 'tuck', body: 'squash', eyes: 'shut', sym: 'dozeZ0' }),
            b({ shadow: 'w14', legs: 'tuck', body: 'squash', eyes: 'shut', sym: 'dozeZ1' }),
            b({ shadow: 'w14', legs: 'tuck', body: 'squash', eyes: 'shut', sym: 'dozeZ2' }),
            b({ shadow: 'w14', legs: 'tuck', body: 'squash', eyes: 'shut', sym: 'dozeZ1' }),
          ]
        : isK
          ? [
              b({ shadow: 'w14', legs: null, body: 'loaf', ears: 'loaf', eyes: 'loafShut', tail: 'loaf', sym: 'dozeZ0' }),
              b({ shadow: 'w14', legs: null, body: 'loaf', ears: 'loaf', eyes: 'loafShut', tail: 'loaf', sym: 'dozeZ1' }),
              b({ shadow: 'w14', legs: null, body: 'loaf', ears: 'loaf', eyes: 'loafShut', tail: 'loaf', sym: 'dozeZ2' }),
              b({ shadow: 'w14', legs: null, body: 'loaf', ears: 'loaf', eyes: 'loafShut', tail: 'loaf', sym: 'dozeZ1' }),
            ]
          : [
              b({ shadow: 'w14', body: 'loaf', eyes: 'loafShut', paws: 'tuck', tail: 'loaf', sym: 'sleepBubble0' }),
              b({ shadow: 'w14', body: 'loaf', eyes: 'loafShut', paws: 'tuck', tail: 'loaf', sym: 'sleepBubble1' }),
              b({ shadow: 'w14', body: 'loaf', eyes: 'loafShut', paws: 'tuck', tail: 'loaf', sym: 'dozeZ0' }),
              b({ shadow: 'w14', body: 'loaf', eyes: 'loafShut', paws: 'tuck', tail: 'loaf', sym: 'dozeZ1' }),
            ];

    case 'yawn':
      return [
        b({ legs: isC || isK ? 'crouch' : null, eyes: 'half', mouth: 'small', ears: isK ? 'airplane' : null, sink: 1 }),
        b({ legs: isC || isK ? 'crouch' : null, eyes: 'shut', mouth: 'yawn', ears: isK ? 'nod' : null, sink: 1 }),
        b({ legs: isC || isK ? 'crouch' : null, eyes: 'half', mouth: 'small', ears: isK ? 'stand' : null, sink: 1 }),
      ];

    case 'peek':
      return isC
        ? [
            { legs: 'crouch', body: 'peek', eyes: 'peekOpen', clawL: 'peekGrip', clawR: 'peekGrip', sink: 1 },
            { legs: 'crouch', body: 'peek', eyes: 'peekHalf', clawL: 'peekGrip', clawR: 'peekGrip', sink: 1 },
          ]
        : isK
          ? [
              { legs: 'crouch', body: 'peek', ears: 'peek', eyes: 'peekOpen', paws: 'peekGrip', tail: 'curl', sink: 1 },
              { legs: 'crouch', body: 'peek', ears: 'peek', eyes: 'half', paws: 'peekGrip', tail: 'curl', sink: 1 },
            ]
          : [
              { body: 'peek', eyes: 'peekOpen', paws: 'peekGrip', tail: 'loaf', sink: 1 },
              { body: 'peek', eyes: 'loafHalf', paws: 'peekGrip', tail: 'loaf', sink: 1 },
            ];

    case 'pet':
      return isC
        ? [
            b({ eyes: 'happy', clawL: 'up', clawR: 'up', sym: 'heart' }),
            b({ shadow: 'w14', body: 'tall', eyes: 'happy', clawL: 'open', clawR: 'open', sym: 'spark' }),
            b({ eyes: 'happy', clawL: 'up', clawR: 'up', sym: 'heart' }),
            b({ shadow: 'w14', legs: 'crouch', eyes: 'happy', clawL: 'open', clawR: 'open', sym: 'spark', sink: 1 }),
          ]
        : isK
          ? [
              b({ eyes: 'happy', paws: 'cheer', tail: 'puff', sym: 'heart' }),
              b({ shadow: 'w14', body: 'stretch', eyes: 'happy', paws: 'up', tail: 'up', sym: 'spark' }),
              b({ eyes: 'happy', paws: 'cheer', tail: 'puff', sym: 'heart' }),
              b({ shadow: 'w14', legs: 'crouch', ears: 'airplane', eyes: 'happy', paws: 'up', tail: 'sway', sym: 'spark', sink: 1 }),
            ]
          : [
              b({ eyes: 'happy', paws: 'cheer', tail: 'puff', sym: 'heart' }),
              b({ shadow: 'w14', body: 'stretch', eyes: 'happy', paws: 'up', tail: 'up', sym: 'spark' }),
              b({ eyes: 'happy', paws: 'cheer', tail: 'puff', sym: 'heart' }),
              b({ shadow: 'w14', body: 'squash', eyes: 'happy', paws: 'flap', tail: 'sway', sym: 'spark' }),
            ];

    case 'dangle':
      return isC
        ? [
            { body: 'stand', legs: 'dangle', eyes: 'wide', clawL: 'up', clawR: 'up' },
            { body: 'leanL', legs: 'flailA', eyes: 'wide', clawL: 'open', clawR: 'up' },
            { body: 'stand', legs: 'dangle2', eyes: 'wide', clawL: 'up', clawR: 'open' },
            { body: 'leanR', legs: 'flailB', eyes: 'wide', clawL: 'up', clawR: 'up' },
          ]
        : isK
          ? [
              { body: 'stand', legs: 'dangle', ears: 'airplane', eyes: 'wide', paws: 'up', tail: 'puff' },
              { body: 'leanL', legs: 'flailA', ears: 'airplane', eyes: 'wide', paws: 'cheer', tail: 'sway' },
              { body: 'stand', legs: 'dangle2', ears: 'airplane', eyes: 'wide', paws: 'up', tail: 'puff' },
              { body: 'leanR', legs: 'flailB', ears: 'airplane', eyes: 'wide', paws: 'cheer', tail: 'curl' },
            ]
          : [
              { body: 'stand', eyes: 'wide', paws: 'up', tail: 'puff' },
              { body: 'leanL', eyes: 'wide', paws: 'flap', tail: 'sway' },
              { body: 'stand', eyes: 'wide', paws: 'up', tail: 'puff' },
              { body: 'leanR', eyes: 'wide', paws: 'cheer', tail: 'curl' },
            ];

    case 'land':
      return isC
        ? [b({ shadow: 'w14', legs: 'crouch', body: 'squash', eyes: 'half', clawL: 'stub', clawR: 'low' })]
        : isK
          ? [b({ shadow: 'w14', legs: 'crouch', body: 'squash', ears: 'airplane', eyes: 'half', tail: 'curl' })]
          : [b({ shadow: 'w14', body: 'squash', eyes: 'loafHalf', paws: 'tuck', tail: 'curl' })];

    case 'sip':
      return [
        b({ eyes: 'openR', clawR: isC ? 'front' : null, paws: isK ? 'groom1' : isC ? null : 'flap', prop1: 'hotCup0' }),
        b({ eyes: 'half', clawR: isC ? 'front' : null, paws: isK ? 'groom2' : isC ? null : 'none', prop1: 'hotCup1' }),
        b({ eyes: 'happy', clawR: isC ? 'front' : null, paws: isK ? 'groom1' : isC ? null : 'flap', prop1: 'hotCup0' }),
        b({ eyes: 'open', clawR: isC ? 'stub' : null, prop1: 'hotCup1' }),
      ];

    case 'butterfly':
      return [
        b({ eyes: 'upL', ears: isK ? 'twitchL' : null, tail: isC ? null : 'up', prop1: 'bfUp' }),
        b({ eyes: 'up', ears: isK ? 'stand' : null, tail: isC ? null : 'sway', prop1: 'bfDn' }),
        b({ eyes: 'upR', ears: isK ? 'twitchR' : null, tail: isC ? null : 'puff', prop1: 'bfUp' }),
        b({ eyes: 'up', ears: isK ? 'stand' : null, tail: isC ? null : 'curl', prop1: 'bfDn' }),
      ];

    case 'snack':
      return isC
        ? [
            b({ eyes: 'openR', clawR: 'front', prop1: 'donut0' }),
            b({ eyes: 'happy', clawR: 'front', prop1: 'donut0' }),
            b({ eyes: 'openR', clawR: 'front', prop1: 'donut1' }),
            b({ eyes: 'happy', clawR: 'stub', prop1: 'donut1', sym: 'spark' }),
          ]
        : isK
          ? [
              b({ eyes: 'openR', paws: 'groom1', tail: 'sway', prop1: 'fishDish' }),
              b({ eyes: 'happy', paws: 'groom2', tail: 'puff', prop1: 'fishDish' }),
              b({ eyes: 'openR', paws: 'groom1', tail: 'curl', prop1: 'fishBone' }),
              b({ eyes: 'happy', paws: 'none', tail: 'up', prop1: 'fishBone', sym: 'spark' }),
            ]
          : [
              b({ eyes: 'open', paws: 'flap', tail: 'sway', prop1: 'whaleSpout0' }),
              b({ eyes: 'happy', paws: 'cheer', tail: 'puff', prop1: 'whaleSpout1' }),
              b({ eyes: 'up', paws: 'up', tail: 'up', prop1: 'whaleSpout2' }),
              b({ eyes: 'open', paws: 'flap', tail: 'curl', prop1: 'whaleSpout1' }),
            ];

    case 'mail':
      return [
        b({ eyes: 'openR', clawR: isC ? 'front' : null, prop1: 'envS' }),
        b({ eyes: 'wide', clawR: isC ? 'open' : null, paws: isK ? 'groom1' : isC ? null : 'flap', prop1: 'envSOpen' }),
        b({ eyes: 'openR', clawR: isC ? 'reach1' : null, paws: isK ? 'groom2' : isC ? null : 'upR', prop1: 'letter' }),
        b({ eyes: 'happy', clawR: isC ? 'open' : null, prop1: 'letter', sym: 'spark' }),
      ];

    case 'wave':
      return [
        b({ eyes: 'happy', clawR: isC ? 'waveOut' : null, paws: isC ? null : 'upR', tail: isC ? null : 'puff' }),
        b({ eyes: 'happy', clawR: isC ? 'open' : null, paws: isC ? null : 'cheer', tail: isC ? null : 'sway' }),
        b({ eyes: 'happy', clawR: isC ? 'waveOut' : null, paws: isC ? null : 'upR', tail: isC ? null : 'puff' }),
        b({ eyes: 'open', tail: isC ? null : 'up' }),
      ];
  }
}

const FRAME_CACHE = new Map<string, ReadonlyArray<ReadonlyArray<SpriteLayer>>>();

export function getPalette(species: MascotSpecies): Readonly<Record<string, string>> {
  return PALETTES[species];
}

export function composeActionFrames(
  species: MascotSpecies,
  action: MascotAction,
): ReadonlyArray<ReadonlyArray<SpriteLayer>> {
  const key = `${species}:${action}`;
  const cached = FRAME_CACHE.get(key);
  if (cached) return cached;
  const frames = buildActionSpecs(species, action).map((spec) => buildLayers(species, spec));
  FRAME_CACHE.set(key, frames);
  return frames;
}
