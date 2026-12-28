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
  | 'rickroll'
  | 'duel'
  | 'parachute'
  | 'vibeCode';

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

const F = Object.freeze;
const M = Math;
const rd = M.round;
const mx = M.max;
const mn = M.min;
const ab = M.abs;
const fl = M.floor;
const isA = Array.isArray;
const sp = (s: string, d = ' '): string[] => s.split(d);
const io = (s: string, c: string): number => s.indexOf(c);
const EM = '';
const DT = '.';
const ST = 'stand';
const SQ = 'squash';
const HA = 'happy';
const CR = 'crouch';
const HF = 'half';
const LF = 'loaf';
const SW = 'sway';
const OP = 'open';
const PO = 'peekOpen';
const OL = 'openL';
const OR = 'openR';
const TL = 'turnL';
const TR = 'turnR';
const PK = 'peek';
const TK = 'tuck';
const SB = 'stub';
const LT = 'left';
const ND = 'nod';
const UP = 'up';
const PF = 'puff';
const PG = 'peekGrip';
const SH = 'shut';
const EY = 'eyes';
const BD = 'body';
const LG = 'legs';
const ER = 'ears';
const TLK = 'tail';
const ES = 'extraSym';

export const MASCOT_SPECIES_LABELS: Readonly<Record<MascotSpecies, string>> = F({
  c: 'Clawd',
  k: 'Cat',
  w: 'Whale',
});

function decodePal(spec: string, base?: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = base ? { ...base } : {};
  for (const pt of sp(spec, ';')) {
    const k = pt[0];
    if (k) out[k] = pt[1] === '~' ? `rgba(${pt.slice(2).replace(/,/g, ', ')})` : `#${pt.slice(1)}`;
  }
  return out;
}

export const SHARED_PROP_PALETTE: Readonly<Record<string, string>> = F(
  decodePal(
    'k9c958c;wfbf8f1;cecdfc6;ga8a194;B5b8fb9;bcfe3ee;rcc4f45;ye8b64a;h~20,20,19,0.20;d9a8e80;D6f8ca6;pef9aa6;n8b5e3c;l6a6158;e78716a;F9e3324;fc9642a;Ye0a23c;Vfff1dc;m~120,112,104,0.55;G7dff9b;t~125,255,155,0.38;Nff6bd6;u~255,107,214,0.38;Weffff3;Z232120;z756f69;A3d8bff;Ed6e8ff;C2753a8;i~80,150,255,0.78;I~80,150,255,0.32;Lff3b30;Hffd6d2;xb3312a;j~255,80,60,0.78;J~255,80,60,0.32;Pd87e64;Mded6cc;Rff3b4f;ac6d9f7;v788eac',
  ),
);

export const PALETTES: Readonly<Record<MascotSpecies, Readonly<Record<string, string>>>> = F({
  c: F(decodePal('#d97757;sbf684c;o141413;Od97757;qe8a88e;Qf1cbbb', SHARED_PROP_PALETTE)),
  k: F(decodePal('#947fd6;s735eb5;o141413;ka89fc4;B6a8fd6;O947fd6;qb6a7e6;Qd9cff6', SHARED_PROP_PALETTE)),
  w: F(decodePal('#4e6fff;s3450cf;o141413;O4e6fff;q86a2ff;Qc7d6ff;Ue5f0ff;Ta8cbff;X38bdf8', SHARED_PROP_PALETTE)),
});

export const FX_PALETTE = F({
  hearts: F(['#ff5978', '#ef9aa6', '#cc4f45']),
  sparks: F(['#e8b64a', '#fff1dc', '#5cc6fc', '#7dff9b', '#ff6bd6', '#b6a7e6']),
  steam: F(['rgba(176, 168, 158, 0.50)', 'rgba(176, 168, 158, 0.28)']),
  bfWings: F(['#5b8fb9', '#947fd6', '#e8b64a']),
  bfBody: '#9c958c',
});

export function getPalette(species: MascotSpecies): Readonly<Record<string, string>> {
  return PALETTES[species];
}

export const SPRITE_ATLAS_RAW =
  'c.body!stand=2,0:12#*8;tall=2,-1:12#*9;squash=1,2:.12s./14#*6;squash2=1,4:.12s./14#*4;flat=2,7:12s/12#*2;turnL=2,0:12#*8;turnR=~turnL;leanR=2,0:.12#*4/12#.*4;leanL=~leanR;peek=2,2:12#*6|c.eyes!open=4,2:o6.o*2;openL=@open,3,2;openR=@open,5,2;half=4,3:o6.o;shut=3,3:oo6.oo;happy=3,2:.o6.o./o.o4.o.o;squint=4,2:o6.o/.o4.o./o6.o;wide=3,2:oo6.oo*2;peekOpen=@open,4,4;peekHalf=@half,4,5;flatEyes=4,8:oo4.oo;blink=3,3:ss6.ss;upL=@open,3,1;up=@open,4,1;upR=@open,5,1|c.mouth!small=6,5:.ss.;yawn=6,5:4s/.ss.|c.legs!stand=2,8:.#.#4.#.#.*2;crouch=2,9:.#.#4.#.#.;tuck=2,8:..#.#..#.#..*2;walkA=2,8:.#.s4.#.s./.#6.#3.;walkB=~walkA;dangle=2,8:.#.#4.#.#./.#.#8.*2;dangle2=~dangle;flailA=2,8:#3.#..#3.#/#10.#;flailB=2,8:..#.#..#.#../4.#..#4.;flailC=2,8:#..#4.#..#/3.#4.#..#|c.clawL!stub=0,5:##*2;front=0,5:ss*2;up=0,-2:##*2/#.;chute=0,-2:2#/#.*2/2#;peekGrip=1,7:ss;flatLeft=@peekGrip,0,8;open=0,4:##/.#/##|c.clawR!stub=14,5:##*2;front=14,5:ss*2;sword=14,3:ss*2;hold=14,4:ss*2;type=14,5:2s/3s;raise=13,0:3#*2;up=14,-2:##*2/.#;chute=14,-2:2#/.#*2/2#;low=14,8:3#*2;reach1=14,4:3.##/5#;write1=@front,13,6;write2=@front;peekGrip=13,7:ss;flatRight=@peekGrip,14,8;open=14,4:##/#./##;waveOut=14,-1:.##*2/#..|k.ears!stand=2,-1:#10.#/##8.##;nod=@stand,2,0;loaf=@stand,2,2;airplane=0,0:##12.##/3#10.3#;peek=@stand,2,1;flat=1,6:#12.#;twitchL=2,-1:11.#/##8.##;twitchR=~twitchL|k.body!stand=2,1:12#*7;loaf=1,4:.12s./14#*5;stretch=2,0:s11#/12#*2/.11#*2/..10#/12#*2;turnL=2,1:11#s*7;turnR=~turnL;leanR=2,1:.12#*4/12#.*3;leanL=~leanR|k.eyes!loafShut=3,6:oo6.oo;loafHalf=4,6:o6.o|k.paws!none=0,0:;hold=14,4:##*2;slash=14,3:##*2;type=14,5:2#/3#;raise=13,1:3#*2;groom1=12,4:ss*2;groom2=@groom1,12,3;cheer=0,2:#14.#*2;up=0,-1:##12.##*2;chute=0,-1:#14.#*2/2#12.2#;peekGrip=1,7:ss10.ss;write1=@groom1,13,5;write2=@groom1,14,6;upR=14,0:##*2|' +
  'k.tail!up=14,3:.s/.#*2/##;sway=14,3:.#*2/s#/#.;curl=14,4:##/.#/s#;loaf=14,6:.#*2/s#;puff=14,2:.#/##*2/s#/#.;duel=~up,0,3;duelPuff=~puff,0,2;duelLean=-1,3:s/#/#/3#;duelPuffLean=-1,2:#/2#/2#/#s#/.2#|' +
  'w.body!stand=2,1:.10#./12#*4/##8U##/#10U#/.#8U#./..8T..;squash=1,3:..10s../.12#./14#*2/##10U##/.#10U#./..10T..;loaf=2,4:.10s./12#*2/##8U##/#10U#/.10T.;stretch=2,0:.s9#./12#*4/##8U##/#10U#/.#8U#./..8T..;flat=2,7:.10s./12#/#10U#;turnL=2,1:.9#s./11#s*4/#8U##s/10U#s/.8U#s./..8T..;turnR=~turnL;leanR=2,1:..10#/.12#*4/.##8U##/#10U#./.#8U#../..8T..;leanL=1,1:.10#../12#.*4/##8U##./.#10U#/..#8U#./..8T..;peek=2,2:.10#./12#*4/##8T##|' +
  'w.paws!none=0,6:.s/ss;flap=0,5:ss/.s;cheer=0,4:ss12.ss/.s12.s.;up=@cheer,0,2;upR=14,4:ss/.s;groom1=0,5:.s11.ss/ss11.ss;groom2=@groom1,0,4;write1=@groom1,0,5;write2=0,6:.s12.ss/ss12.ss;vibe0=0,6:.s12.2s/2s;vibe1=0,6:.s12.2s/2s12.3s;peekGrip=1,7:ss10.ss;tuck=1,7:s|' +
  'w.tail!up=13,1:..#..#/..4#/3.##./..3#./.3#../##s3.;sway=13,2:3.#..#/..4#./..3#../.3#3./##s4.;curl=13,3:..#.#./..3#./.3#../##s3.;loaf=13,5:..#.#./.3#../##s3.;puff=13,0:..#..#/..4#/..3#./.3#../3#3./##s3.;vibe=~up,-3,1|' +
  'p!whaleSpout0=5,-3:.B..B./..AA../..BA../..AA..;whaleSpout1=4,-5:.B4.B./B.A..A.B/..AB.BA./3.AA3./3.BA3./3.AA3.;whaleSpout2=3,-5:..B4.B../.A6.A./B3.BB3.B/4.AA4./.B..BA..B./4.AA4.;quill1=15,3:..B/.B./k..;quill2=@quill1,16,4;sheet=12,8:6c/ckk3c/6g;mug=13,4:..4D/3DbwD/D.DbbD/3DbbD/..4D;cloth1=13,2:cw../w3c/.cwc/..c.;cloth2=14,3:..cw/3cw/.cwc/..c.;bowl=12,7:5w/DBwBD/.3D.;bowlEmpty=12,8:D3gD/.3D.;chop1=12,4:3.n/..n./.n../n3.;chop2=12,3:3.n/..n./.n../w3.;fishDish=11,7:.PPsPP./7D/.5D.;fishBone=11,7:.M.M.M./7D/.5D.;envS=12,5:6d/ddwwdd/dwddwd/d4wd/6d;envSOpen=12,4:..dd../.dwwd./6d/d4wd*2/6d;letter=14,1:7d/d5cd/d3gccd/d5cd/d4gcd/d5cd/dggccrd/7d;seed=15,8,g:On/nO;p1=16,7,g:O/l*2;p2=16,6,g:O/l*3;p3=14,5,g:..O../..l../O.l.O/.3l./..l..;p4=14,3,g:..O../O.l.O/.3l./O.l.O/.3l./..l..*2;d1=13,0,g:3.O3./O5.O/.O3.O./7./O5.O/7.*2/3.O3.;d2=13,-2,g:.q3.q./3.q3./q5.q/7./.q3.q./7./3.q3.;wilt1=14,3,g:..q../q.l.q/.3l./q.l.q/.3l./..l..*2;wilt2=14,4,g:q4./.q.q./..ll./.q.l./..ll./..l..;wilt3=15,6,g:Q.Q/.l./Ql./.l.;bfUp=13,-4:B3.B/BB.BB/.BkB./..k..;bfDn=13,-4:5.*2/BBkBB/.BkB.;bfLeftUp=@bfUp,1,-5;bfLeftDn=@bfDn,1,-5;bfRest=7,-3:..B../.BB../..k..;stickUp=14,-9:WW/GG*6;stickLT=9,-9:5.tt/WG3.tt/.GG..tt/..GG.tt/3.GGtt/4.GGt/5.GG;stickRT=~stickLT,14,-9;sirenDim=5,-4:..LL../.4x.*2/6l;sirenL=5,-4:..Lx../.HLxx./.LLxx./6l;sirenF=5,-4:..HH../.LHHL./.4L./6l;sirenR=~sirenL;beamL=-1,-7:J5./.j4./..j3./6./J3j../6./.Jjj..;beamF=4,-7:J..JJ..J/.j.jj.j.;micStand=1,4,g:6.ZZ6./6.Zz6./6.ZZ6./6.Z7.*2/5.4Z5.;micSink1=1,6,g:6.ZZ6./6.Zz6./6.ZZ6./5.4Z5.;micSink2=1,8,g:6.ZZ6./5.4Z5.;smoke=6,-4:.m./mm./.mm/.m.;iceCrystal=5,-6:..av../.aavv./3a3v/.aavv./..av..;iceCrystalHi=@iceCrystal,5,-7;laser0=16,7,g:.p./pRp/.p.;laser1=18,8,g:.R./RpR;laser2=15,8,g:pRp/.R.;hotCup0=12,3:.m..m./m..m../5D./D3nDD/D3nD./.3D..;hotCup1=12,3:m..m../.m..m./5D./D3nDD/D3nD./.3D..;donut0=12,4:.3p./pywpp/pp.pn/5n/.3n.;donut1=12,4:.pp../pyw../pp.pn/5n/.3n.;swordReady=14,-2:7.w/6.wa/5.wav/4.wav/3.wav/2.yav/2.yy/.2ny/yn;swordWindup=12,-6:w/wa/vwa/.vwa/2.vway/2.3y/3.2n/4.y;swordSlash=15,1:2.y/2.y4w/ynyw3aw/2.y4v/2.y;swordUpSlash=14,-4:6.w/5.wa/4.wav/4.wa/3.wav/2.yav/2.yy/.2ny/.y;swordBlock=15,-4:.w/.wa*4/.wv*2/3y/.n/.y;swordVictory=14,-8:.w/.wa*4/.wv*2/3y/.n/.y;chutePop=0,-14:5.2w2r2w5./3.2r2w2r2w2r3./2.3r2w2r2w3r2.*2/2.3F2c2F2c3F2./2.g2.e4.e2.g2./.g2.e6.e2.g./.g.e8.e.g./g.e10.e.g/ge12.eg/g14.g*4;chute0=-1,-15:5.2w4r2w5./3.4w4r4w3./.2r4w4r4w2r./3r4w4r4w3r*2/F2r4c4r4c2rF/2F.3c.4F.3c.2F/.g3.e6.e3.g./.g2.e8.e2.g./.g.e10.e.g./.ge12.eg./.g14.g.*4;laptop0=14,3,g:5.5g/5.eo2Gg/4.e3og./4.e2Aog./4.eoVg2./.oeoeo2g2./M7g2./8l2.;laptop1=14,3,g:5.5g/5.e3og/4.e2Aog./4.eo2Gg./4.eVog2./.eoeoe2g2./M7g2./8l2.|' +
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

const mk = (rows: readonly string[], ox = 0, oy = 0, g?: boolean): SpriteLayer =>
  g ? { rows, ox, oy, grounded: true } : { rows, ox, oy };
const maxW = (f: SpriteLayer, m = 0): number => f.rows.reduce((w, r) => (r.length > w ? r.length : w), m);
const mirror = (f: SpriteLayer): SpriteLayer => {
  const w = maxW(f);
  return mk(
    f.rows.map((r) => sp(r.padEnd(w, '.'), '').reverse().join('')),
    16 - f.ox - w,
    f.oy,
    f.grounded,
  );
};
const recolor = (f: SpriteLayer, m: Readonly<Record<string, string>>): SpriteLayer =>
  mk(f.rows.map((r) => r.replace(/./g, (c) => m[c] ?? c)), f.ox, f.oy, f.grounded);

export function decodeSpriteAtlas(raw: string): DecodedAtlas {
  const out: DecodedAtlas = { c: {}, k: {}, w: {}, p: {}, s: {} };
  for (const sec of sp(raw, '|')) {
    const [hdr, secBody] = sp(sec, '!');
    if (!hdr || secBody === undefined) continue;
    const [r, sub] = sp(hdr, '.');
    const grp: PartGroup = {};
    for (const item of sp(secBody, ';')) {
      const [name, rhs] = sp(item, '=');
      if (!name || rhs === undefined) continue;
      const c0 = rhs[0];
      if (c0 === '@' || c0 === '~') {
        const [ref, ox, oy] = sp(rhs.slice(1), ',');
        const tgt = ref ? grp[ref] : undefined;
        if (!tgt) continue;
        const src = c0 === '~' ? mirror(tgt) : tgt;
        grp[name] = oy !== undefined ? { ...src, ox: +ox!, oy: +oy } : c0 === '~' ? src : { ...src };
        continue;
      }
      const [meta, body] = sp(rhs, ':');
      if (meta === undefined || body === undefined) continue;
      const [ox = '0', oy = '0', fl] = sp(meta, ',');
      const rows: string[] = [];
      if (body) {
        for (const seg of sp(body, '/')) {
          const [rRaw, nStr] = sp(seg, '*');
          const row = rRaw!.replace(/(\d+)(.)/g, (_, n: string, ch: string) => ch.repeat(+n));
          for (let i = nStr ? +nStr : 1; i--; ) rows.push(row);
        }
      }
      grp[name] = mk(rows, +ox, +oy, fl === 'g');
    }
    if (sub && (r === 'c' || r === 'k' || r === 'w')) out[r][sub] = grp;
    else if (r === 'p' || r === 's') out[r] = grp;
  }
  return out;
}

const ATLAS = decodeSpriteAtlas(SPRITE_ATLAS_RAW);
export const CLAWD_PARTS: PartMap = ATLAS.c;
const kEyes: PartGroup = { ...ATLAS.k.eyes };
for (const [k, f] of Object.entries(CLAWD_PARTS.eyes!)) {
  if (k !== 'peekHalf') kEyes[k] = k === PO || k === 'flatEyes' ? f : { ...f, oy: f.oy + 1 };
}
export const CAT_PARTS: PartMap = { ...ATLAS.k, mouth: CLAWD_PARTS.mouth!, legs: CLAWD_PARTS.legs!, eyes: kEyes };
for (const k of [SQ, 'flat', PK]) CAT_PARTS.body![k] = CLAWD_PARTS.body![k]!;
export const WHALE_PARTS: PartMap = {
  ...ATLAS.w,
  ears: {},
  legs: {},
  mouth: CLAWD_PARTS.mouth!,
  eyes: { ...kEyes, loafShut: { ...kEyes.loafShut!, oy: 5 }, loafHalf: { ...kEyes.loafHalf!, oy: 5 } },
};
export const PROPS: PartGroup = ATLAS.p;
export const SYMS: PartGroup = ATLAS.s;
const CHUTE1: SpriteLayer = { ...PROPS.chute0!, oy: -14, rows: PROPS.chute0!.rows.slice(0, -1) };

for (const k of sp('stickUp stickLT stickRT')) PROPS[`${k}M`] = recolor(mirror(PROPS[k]!), { G: 'N', t: 'u' });
PROPS.beamR = mirror(PROPS.beamL!);
for (const k of sp('sirenDim sirenL sirenF sirenR beamL beamR beamF')) {
  PROPS[`${k}B`] = recolor(PROPS[k]!, { L: 'A', H: 'E', x: 'C', j: 'i', J: 'I' });
}

{
  const sil = (x: number, y: number): boolean =>
    y >= 0 && y < 10 && (y < 8 ? (x > 1 && x < 14) || (y > 4 && y < 7 && x >= 0 && x < 16) : [3, 5, 10, 12].includes(x));
  const glow = (x: number, y: number): boolean => {
    if (y > 9 || sil(x, y)) return false;
    for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) if (sil(x + dx, y + dy)) return true;
    return false;
  };
  const scales = [0.35, 0.7, 1.05];
  for (let lv = 1; lv < 4; lv++) {
    const k = scales[lv - 1]!;
    for (let f = 0; f < 4; f++) {
      const f2 = f % 2;
      const hf = f2 / 2;
      const tips = [-1, 3, 7, 11, 16].map((cx, i) => {
        const by = i % 4 ? 0 : 8;
        const h = [15 - f2, 2 + f2, 10 + f2, 4 - f2, 14 + f2][i]!;
        const ty = by - rd(h * k);
        const lean = [1 + hf, 0, -1.5 - hf, 0, -0.5 - hf][i]!;
        const sw = lean + 2.4 * M.sin((f * M.PI) / 2 + i * 1.3);
        const em = i % 3 === f % 3 && h * k >= 4;
        return [cx, by, ty, i === 2 ? 2 + f2 : 3, i === 2 ? 3 - f2 : 3, sw, em ? rd(cx + sw + (i % 2 ? 1 : -1)) : 99, em ? ty - 2 : 99] as const;
      });
      const cells: string[] = [];
      let y0 = 0;
      for (let y = -16; y < 10; y++) {
        let row = EM;
        for (let x = -3; x < 19; x++) {
          let e = -1;
          let em = false;
          for (const [cx, by, ty, sl, sr, sw, ex, ey] of tips) {
            const rel = mx(0, mn(1, (by - y) / mx(1, by - ty)));
            const c = cx + sw * rel * rel;
            e = mx(e, y - ty - (x < c ? sl : sr) * ab(x - c));
            if (ex === x && ey === y) em = true;
          }
          if (y < y0 && (e >= 0 || em)) y0 = y;
          row += sil(x, y) ? DT : glow(x, y) ? 'V' : em ? 'f' : e < 0 ? DT : e < 1 ? 'F' : e < 4 ? 'f' : 'Y';
        }
        cells.push(row);
      }
      PROPS[`fire${lv}${f}`] = mk(cells.slice(y0 + 15), -3, y0 - 1, true);
    }
  }
}

const RIGID_LAYERS = new WeakSet<SpriteLayer>([...Object.values(PROPS), ...Object.values(SYMS)]);
const SYM_LAYERS = new WeakSet<SpriteLayer>(Object.values(SYMS));
const SHIFT_CACHE = new WeakMap<SpriteLayer, Map<string, SpriteLayer>>();

export function shiftFrame(fr: SpriteLayer | null | undefined, dx: number, dy: number): SpriteLayer | null {
  if (!fr || (!dx && !dy)) return fr ?? null;
  let b = SHIFT_CACHE.get(fr);
  if (!b) SHIFT_CACHE.set(fr, (b = new Map()));
  const k = `${dx},${dy}`;
  let out = b.get(k);
  if (!out) {
    out = { ...fr, ox: fr.ox + dx, oy: fr.oy + dy };
    b.set(k, out);
    if (RIGID_LAYERS.has(fr)) RIGID_LAYERS.add(out);
    if (SYM_LAYERS.has(fr)) SYM_LAYERS.add(out);
  }
  return out;
}

interface MutablePoseState {
  backProp: string | SpriteLayer | null;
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

const S_TAIL = 'idle lookNod readAlong gaze';
const BLINKABLE = new Set(sp(`walk vibeCode ${S_TAIL}`));
const SLOW_TAIL = new Set(sp(S_TAIL));
const CRYSTAL_HIDE = new Set(sp('siren onFire cheerSticks peek flat rickroll whaleSpout parachute'));
const CRYSTAL_OK_SYMS = new Set<SpriteLayer>(
  sp('sweat z1 z2 dozeZ0 dozeZ1 dozeZ2 sleepBubble0 sleepBubble1')
    .map((k) => SYMS[k])
    .filter((v): v is SpriteLayer => !!v),
);

const DSL_PROPS = sp('backProp body eyes legs clawL clawR ears paws tail mouth prop1 prop2 extraSym forceSym sink') as ReadonlyArray<MutablePoseProp>;

export const POSE_DSL: Record<string, ReadonlyArray<DslRule>> = {};

{
  const esc = '!#%&()*+.57;<>?@IJPQVXZ[]^_x{}';
  const enc =
    "flat:b=&&,e*&Eyes,l=~,C:L*0Left!,R*,Right,K:a&-&(w=~!%t=curl|dangle:e=wide!d5//!JilA/5-25.B~4,C#:turnL/&%R~f+4up(.!&+'airplane+%puff|write:l=crouch,z=1,1=sheet,2=quill1/*&2~f+#standI#*{*b1/*&!E()<Enod*/w^FA+@sway/)K~f|happy%L*'7(quash/*h()Id<2x8M#0*=I6c%)r(,!@/)P#*jiggl)SXi*Z,q5&C~3,>D^$,V5[6;angry_.Gl=walkA/&%B+fe&Bint^'3ZQ<Ppgroom:?)*?shut.**:1/*&2%&tiltZQR+rlfJb[9$wow>$Xk@all}KCw&0QLsulkQ!J\"/(P~c,l!7ck,y=vein*rfront&u&)^HIQQpolish<vR!vopen/*$XFf**~4,1=mug,2=cloth1/*&2~c[VnQy|chaseDot:S[yqS[|yretch!^S;o&=ZPg*c&:?Y!(1=l!qr0/*&15&2~l!:y=spark|<rZ-s%itil]c&l7^}*.!J<e[YepinHopZOA/[<1L/;.~4ZOV^&J~4Z-g/tP$XKE&RQ!XK&Sticks_3{^O%ZTOX*x&RLT/*'Up5'RP/##2=<3M@4<(L[V !Gy=note]b7^.Hc[9pQwatGreetZXHJocId!wheart/&}~c7 (hub~cZT_]G@c|balance[;HLXFL(U*(]Cx[>W[cuorry:Xo%/XK8]Dqsweat^NB}QPsalute:J3Z0!{IOR?/|#%:C^Hx23-!?^F21-[9~XkB<I]_R<IJ;)m%9CIZ/5SP.&D<Q1=bowlEmpty/&)*6K_,s19-X*Ghop2/&%1+ 2=~/5Q**!E&sYXj]>6@.*HZQ<)eFish_to}KG,K^%R?35{1=f!rBone/&(D!#+R[z ]f^&1[EHup~c|catSXp/XO:loaf*I18-X,N*0ZXk<4e*4H#WXQK<5l%r<*t*@# 5/%sz1/XN{&0|w%3eSpout^-Z%BN[#eP2W&z[`CwP^0/wP+1[Uy2~l^7-c[;D.XZTi^7c|letter^3<Z;^%?0-19IJXH2#OenvS/5W~0-6<1O!W/~6-11ZPQ&O[8Srickroll#+leanR/?i&,L>u4I+Z.q!zmicS&;/&(ink1#331!8</2/~34-Z6?^uOVe]kG.^&*.||readAlong:])6)c*$~l,<7#<2P+1#7z=0/0/1/1~l&+*@&(5=NZy<]!U<&!QP?5WP.*]#d;6|yawnZTeXU?X'o-9,m=small+5!,&F*8Z_-/~4-9Z-R+#9ZtX*GZYR!a9-[#J*:Z,`@+R@+|wavZ|j<zZ|Y/&#none*$~l*7&*%12-,K?1@o!r&mOut@'~lZsK*RVd/XI%%#12|nX?=Sip?s/+KXH_hotCup0/*'X,kJj[Bt_FFfeedCoffeV8x|V(C[fO^c5]|K*vDon_|w^PV[`Ad&Q0/*&1)P0I9_YtQ/]3<";
  let r = '';
  for (let i = 0; i < enc.length; i++) {
    const e = io(esc, enc[i]!);
    if (e < 0) r += enc[i];
    else {
      const b = e < 21;
      const x = (b ? e : (e - 21) * 95 + enc.charCodeAt(++i) - 32) * 95 + enc.charCodeAt(++i) - 32;
      const md = b ? 285 : 3309;
      const d = (x % md) + 1;
      for (let l = ((x / md) | 0) + (b ? 3 : 4); l--; ) r += r[r.length - d];
    }
  }
  for (const seg of sp(r, '|')) {
    const idx = io(seg, ':');
    const name = seg.slice(0, idx);
    const rules: DslRule[] = [];
    for (let kv of sp(seg.slice(idx + 1), ',')) {
      let sc = '';
      if (kv[1] === ':') {
        sc = kv[0]!;
        kv = kv.slice(2);
      }
      const [lhs, v] = sp(kv, '=');
      const prop = DSL_PROPS[io('0belLRawtm12yYz', lhs!)];
      if (!prop || v === undefined) continue;
      if (v === '~') rules.push([sc, prop, 0, null]);
      else {
        const ti = v.lastIndexOf('~');
        if (ti >= 0) {
          const m = v.slice(ti + 1);
          const pts = sp(v.slice(0, ti), '/').map((x) => (x === '~' ? null : x));
          const [lo, hi] = sp(m, '-');
          if (hi !== undefined) rules.push([sc, prop, [+lo!, hi ? +hi : 1e9], pts]);
          else if ('fc43l'.includes(m)) rules.push([sc, prop, m as DslMode, pts]);
        } else rules.push([sc, prop, 0, prop === 'sink' ? +v : v]);
      }
    }
    POSE_DSL[name] = rules;
    if (name === HA) POSE_DSL.pet = rules;
  }
  for (const pair of sp('write:work jiggle:poke spinHop:hop happy:cheer salute:highFive letter:mail feedCoffee:sip feedDonut:snack flat:land')) {
    const [src, dst] = sp(pair, ':');
    POSE_DSL[dst!] = POSE_DSL[src!]!;
  }
}

function applyDslPose(
  s: MutablePoseState,
  rules: ReadonlyArray<DslRule>,
  k: boolean,
  w: boolean,
  lt: number,
  fm: number,
  cm: number,
  p4: number,
  tk: number,
  sym: SpriteLayer | null,
): void {
  const f = k || w;
  for (const [sc, prop, mode, val] of rules) {
    if (sc && (sc === 'C' ? f : sc === 'K' ? !f : sc === 'S' ? !k : sc === 'W' ? !w : w)) continue;
    let res: string | number | null | undefined;
    if (mode !== 0 && isA(val)) {
      const i = isA(mode)
        ? lt >= mode[0] && lt < mode[1]
          ? 0
          : 1
        : mode === 'f'
          ? fm
            ? 0
            : 1
          : mode === 'c'
            ? cm
              ? 0
              : 1
            : mode === '4'
              ? p4
              : mode === '3'
                ? tk % 3
                : lt % val.length;
      res = val.length ? val[i] : null;
      if (!res && res !== null) continue;
    } else if (!isA(val)) res = val as string | number | null;
    if (prop === 'sink') s.sink = res != null ? +res : 0;
    else if ((prop !== ES || !sym) && typeof res !== 'number' && res !== undefined) {
      s[prop === 'forceSym' ? ES : prop] = res;
    }
  }
}

const rec =
  (
    fn: (
      s: MutablePoseState,
      k: boolean,
      w: boolean,
      f: boolean,
      p: PartMap,
      pk: string,
      t: number,
      lt: number,
      m: number,
      q: number,
      o: ComposePoseOptions,
      sym: SpriteLayer | null,
    ) => void,
  ): PoseRecipeFn =>
  (s, c) =>
    fn(s, c.isCat, c.isWhale, c.isFelineRig, c.p, c.poseKey, c.tickIdx, c.lt, c.clipMod, c.phase4, c.opts, c.sym);

const loafRecipe = rec((s, k, w, _f, _p, pk, t, _lt, _m, q) => {
  const a = pk === 'sleep' || pk === 'doze';
  if (!k && !w) {
    s[BD] = SQ;
    s[LG] = TK;
    s[EY] = a || q === 3 ? SH : HF;
    return;
  }
  s[ER] = s[BD] = LF;
  s[LG] = null;
  if (w) s.paws = TK;
  s[EY] = a || q === 3 ? 'loafShut' : 'loafHalf';
  s[TLK] = a || w || fl(t / 4) % 2 ? LF : 'curl';
});

const butterflyRecipe = rec((s, _k, _w, f, _p, _pk, _t, lt, m, _q, _o, sym) => {
  const lp = lt % 16 > 7;
  const rest = lt > 23 && lt < 31;
  s[EY] = rest ? HA : lp ? OL : OR;
  s.prop1 = rest ? 'bfRest' : lp ? (m ? 'bfLeftUp' : 'bfLeftDn') : m ? 'bfUp' : 'bfDn';
  s[ES] = rest ? (SYMS.spark ?? null) : sym;
  if (f) {
    s[ER] = rest ? ND : ST;
    s[TLK] = m ? SW : PF;
  } else s.clawR = lt % 10 < 5 ? 'reach1' : SB;
});

export const POSE_RECIPES: Record<string, PoseRecipeFn | null> = {
  idle: null,
  squash: rec((s, _k, w, f, p) => {
    s[BD] = SQ;
    s[LG] = w ? null : CR;
    if (f) {
      s[ER] = ND;
      s[EY] = HF;
      if (w) s.paws = TK;
    } else s[EY] = shiftFrame(p[EY]?.squint, 0, 1);
  }),
  loaf: loafRecipe,
  sleep: loafRecipe,
  doze: loafRecipe,
  peek: rec((s, k, w, _f, _p, _pk, _t, _lt, _m, q) => {
    s[LG] = null;
    s[BD] = PK;
    s.sink = 2;
    const h = q === 3;
    if (k || w) {
      if (k) s[ER] = PK;
      s[EY] = h ? (w ? 'loafHalf' : HF) : PO;
      s.paws = PG;
      s[TLK] = null;
    } else {
      s[EY] = h ? 'peekHalf' : PO;
      s.clawL = s.clawR = PG;
    }
  }),
  walk: rec((s, k, w, _f, _p, _pk, t, _lt, _m, _q, o) => {
    const b = fl(t / 2) % 4;
    if (w) {
      s[LG] = null;
      if (!(b % 2)) s.sink = -1;
      s[BD] = o.dir === LT ? TL : TR;
      s.paws = b < 2 ? 'flap' : 'none';
      s[TLK] = b < 2 ? PF : SW;
      return;
    }
    s[LG] = ['walkA', ST, 'walkB', ST][b]!;
    if (!(b % 2)) s.sink = 1;
    if (k) s[TLK] = b < 2 ? UP : SW;
    else s[BD] = o.dir === LT ? TL : TR;
  }),
  plant: rec((s, _k, _w, f, p, _pk, _t, lt, _m, _q, _o, sym) => {
    s[LG] = lt < 8 ? CR : ST;
    s.prop2 = lt > 16 && lt < 21 ? 'd1' : !f && lt > 20 && lt < 23 ? 'd2' : null;
    const base = lt < 5 ? 'seed' : lt < 9 ? 'p1' : lt < 13 ? 'p2' : lt < 17 ? 'p3' : lt < 23 ? 'p4' : '';
    if (f) {
      s[ER] = ND;
      s[BD] = lt < 8 ? SQ : ST;
      s[EY] = lt > 15 && lt < 25 ? HA : OP;
      s.prop1 = base || 'wilt2';
    } else {
      s[BD] = lt < 8 ? 'squash2' : ST;
      s.clawR = lt < 8 ? 'low' : SB;
      s[EY] = lt < 8 ? shiftFrame(p[EY]?.[OP], 0, 3) : lt > 15 && lt < 25 ? HA : lt > 24 ? HF : OP;
      s.prop1 = base || (lt < 27 ? 'wilt1' : lt < 31 ? 'wilt2' : 'wilt3');
      s[ES] = lt > 28 ? (SYMS.sweat ?? null) : sym;
    }
  }),
  butterfly: butterflyRecipe,
  butterflies: butterflyRecipe,
  onFire: rec((s, _k, _w, _f, _p, _pk, _t, lt) => {
    const c = lt > 29;
    s.backProp = c ? null : `fire${lt < 5 ? 1 : lt < 10 ? 2 : 3}${lt % 4}`;
    s.prop1 = 'mug';
    s[EY] = OP;
    s[ES] = (c ? PROPS.smoke : SYMS[`fireSpark${lt % 3}`]) ?? null;
  }),
  siren: rec((s, _k, _w, f, _p, _pk, _t, lt, m) => {
    const x = fl(lt / 6) % 2 ? 'B' : EM;
    const i = lt % 4;
    s[BD] = m ? SQ : ST;
    s[EY] = 'wide';
    s.prop1 = sp('sirenL sirenF sirenR sirenDim')[i]! + x;
    s.prop2 = i < 3 ? sp('beamL beamF beamR')[i]! + x : null;
    s[ES] = (m ? SYMS.bang : SYMS.sweat) ?? null;
    if (f) s[ER] = 'airplane';
  }),
  lookNod: rec((s, _k, _w, f, _p, _pk, _t, lt, _m, _q, o, sym) => {
    const fL = o.dir === LT;
    const at = Number(o.clipParam ?? (f ? 5 : 3));
    const n = lt >= at && lt < at + 2;
    s[BD] = fL ? TL : TR;
    s[EY] = n ? HA : fL ? OL : OR;
    if (n) {
      s.sink = 1;
      s[LG] = CR;
    }
    s[ES] = sym ?? (lt >= at + 2 && lt < at + 8 ? ((f ? SYMS.heart : SYMS.note) ?? null) : null);
  }),
  gaze: rec((s, k, _w, _f, _p, _pk, _t, _lt, _m, _q, o) => {
    const fL = o.dir === LT;
    const u = o.clipParam === 1;
    const et = o.earTwitch;
    s[BD] = fL ? TL : TR;
    s[EY] = fL ? (u ? 'upL' : OL) : u ? 'upR' : OR;
    if (k && (et === 'L' || et === 'R')) s[ER] = `twitch${et}`;
  }),
  duel: rec((s, _k, w, f, p, _pk, _t, lt, m, _q, o) => {
    const i = o.clipParam ?? 0;
    const bd = i === 4 ? (f ? ST : m ? ST : 'tall') : [ST, 'leanR', 'leanL', 'leanL', ST, 'leanR', 'leanR'][i] ?? ST;
    s[EY] = i === 4 ? HA : i === 1 || i === 5 ? OR : 'squint';
    s[BD] = bd;
    if ((i === 1 || i === 5) && !w) s[LG] = 'walkA';
    s.prop1 = `sword${sp('Ready Slash Block Windup Victory UpSlash Ready')[i] ?? 'Ready'}`;
    s[ES] = i === 1 || i === 5 ? 'bang' : i === 2 || i === 4 ? 'spark' : i === 6 ? (m ? 'spark' : 'vein') : i === 0 && lt % 4 < 2 ? 'vein' : null;
    if (f) {
      s[ER] = i === 4 ? ST : shiftFrame(p[ER]?.[ND], bd === 'leanL' ? -1 : bd === 'leanR' ? 1 : 0, 0);
      s[TLK] = bd === 'leanL' ? (i === 2 ? 'duelLean' : 'duelPuffLean') : i === 2 || i === 4 ? 'duel' : 'duelPuff';
      s.paws = i === 3 || i === 4 ? 'raise' : i === 1 || i === 5 ? 'slash' : 'hold';
    } else if (i === 4) {
      s.clawL = UP;
      s.clawR = 'raise';
    } else if (i === 3) {
      s.clawR = 'raise';
    } else if (i === 1 || i === 5) {
      s.clawR = 'sword';
    } else {
      s.clawR = i === 2 ? 'hold' : 'front';
    }
  }),
  parachute: rec((s, _k, w, f, _p, _pk, _t, _lt, m, _q, o) => {
    const i = o.clipParam ?? 1;
    const ch = i === 0 ? PROPS.chutePop : i === 2 ? CHUTE1 : PROPS.chute0;
    s.backProp = w ? shiftFrame(ch, 0, 3) : (ch ?? null);
    s[EY] = i === 0 ? 'wide' : HA;
    if (!w) s[LG] = m ? 'dangle' : 'dangle2';
    if (w) {
      s.paws = UP;
      s[TLK] = LF;
    } else if (f) {
      s[ER] = ST;
      s.paws = 'chute';
      s[TLK] = m ? SW : UP;
    } else {
      s.clawL = 'chute';
      s.clawR = 'chute';
    }
  }),
  vibeCode: rec((s, _k, w, f, _p, _pk, _t, _lt, m) => {
    if (!w) {
      s.sink = 1;
      s[LG] = CR;
    }
    s[EY] = OR;
    s.prop1 = m ? 'laptop1' : 'laptop0';
    if (w) {
      s[TLK] = 'vibe';
      s.paws = m ? 'vibe1' : 'vibe0';
    } else if (f) {
      s[ER] = ND;
      s[TLK] = 'duel';
      s.paws = m ? 'type' : 'hold';
    } else {
      s.clawL = 'front';
      s.clawR = m ? 'type' : 'hold';
    }
  }),
};

const rp = (d: PartGroup | undefined, v: string | SpriteLayer | null | undefined): SpriteLayer | null =>
  !v ? null : typeof v === 'string' ? (d?.[v] ?? null) : v;

export function composePoseLayers(
  species: MascotSpecies,
  poseKey: string,
  tickIdx: number,
  opts: ComposePoseOptions = {},
): SpriteLayer[] {
  if (poseKey === 'yawnStretch') {
    const lt = Number(opts.clipTick ?? tickIdx);
    const f = lt < 10;
    return composePoseLayers(species, f ? 'yawn' : 'stretch', tickIdx, { ...opts, clipTick: f ? lt : lt - 10 });
  }
  const isCat = species === 'k';
  const isWhale = species === 'w';
  const isFelineRig = isCat || isWhale;
  const p = isCat ? CAT_PARTS : isWhale ? WHALE_PARTS : CLAWD_PARTS;
  const frameMod = tickIdx % 2;
  const phase4 = ((tickIdx % 4) + 4) % 4;
  const sym = opts.sym ? (SYMS[opts.sym] ?? null) : null;
  const lt = mx(0, Number(opts.clipTick ?? tickIdx));
  const cm = lt % 2;
  const { earTwitch: et, clawSnap: cs, eyeScan: es } = opts;
  const blink = opts.blinkStage ?? (opts.blink ? 'closed' : null);

  const s: MutablePoseState = {
    backProp: null,
    body: ST,
    eyes: es === -1 ? OL : es === 1 ? OR : OP,
    legs: isWhale ? null : ST,
    mouth: null,
    prop1: null,
    prop2: null,
    extraSym: sym,
    sink: 0,
    clawL: isFelineRig ? null : SB,
    clawR: isFelineRig ? null : SB,
    ears: isFelineRig ? ST : null,
    paws: isFelineRig ? 'none' : null,
    tail: isFelineRig ? [UP, SW, 'curl', UP][phase4]! : null,
  };

  if (({}).hasOwnProperty.call(POSE_RECIPES, poseKey)) {
    POSE_RECIPES[poseKey]?.(s, { isCat, isWhale, isFelineRig, p, poseKey, tickIdx, lt, frameMod, clipMod: cm, phase4, opts, sym });
  } else if (POSE_DSL[poseKey]) {
    applyDslPose(s, POSE_DSL[poseKey]!, isCat, isWhale, lt, frameMod, cm, phase4, tickIdx, sym);
  }

  if (isFelineRig && s[BD] === SQ && s[ER] === ST) s[ER] = ND;
  if (isWhale && (poseKey === HA || poseKey === 'pet') && !s.prop1) s.prop1 = `whaleSpout${frameMod}`;
  if (isWhale && (poseKey === 'flat' || poseKey === 'land')) s[TLK] = LF;
  if (isFelineRig && SLOW_TAIL.has(poseKey) && s[TLK] !== null) {
    s[TLK] = opts.reduced ? UP : fl(tickIdx / 3) % 2 ? SW : UP;
  }
  if (poseKey === 'idle') {
    if (isCat && et) s[ER] = `twitch${et}`;
    else if (isWhale) {
      if (et) s[TLK] = PF;
      if (cs) s.paws = 'flap';
    } else if (!isFelineRig && cs) s[cs === 'L' ? 'clawL' : 'clawR'] = OP;
    if (opts.breath) {
      s.sink = 1;
      if (!isWhale) s[LG] = CR;
    }
  }
  if (isWhale && s.sink > 0 && poseKey !== PK) {
    if (s[BD] === ST) s[BD] = SQ;
    s.sink = 0;
  }

  const pEY = p[EY];
  const body = rp(p[BD], s[BD]);
  const mouth = rp(p.mouth, s.mouth);
  let eyes = rp(pEY, s[EY]);
  const backProp = rp(PROPS, s.backProp);
  const legs = rp(p[LG], s[LG]);
  const prop1 = rp(PROPS, s.prop1);
  const prop2 = rp(PROPS, s.prop2);
  const extraSym = rp(SYMS, s[ES]);

  if (blink && BLINKABLE.has(poseKey) && eyes) {
    const dx = eyes === pEY?.[OP] ? 0 : eyes === pEY?.[OL] ? -1 : eyes === pEY?.[OR] ? 1 : null;
    if (dx !== null) eyes = shiftFrame(blink === HF ? pEY?.[HF] : pEY?.blink, dx, 0) ?? eyes;
  }
  const sk = (f: SpriteLayer | null) => (s.sink ? shiftFrame(f, 0, s.sink) : f);
  let out: Array<SpriteLayer | null>;
  if (!isFelineRig) {
    let clawL = rp(p.clawL, s.clawL);
    let clawR = rp(p.clawR, s.clawR);
    if (s[BD] === SQ) {
      if (clawL && clawL === p.clawL?.up) clawL = shiftFrame(clawL, 0, 2);
      if (clawR && clawR === p.clawR?.up) clawR = shiftFrame(clawR, 0, 2);
    }
    const crys =
      opts.crystal && !CRYSTAL_HIDE.has(poseKey) && !(extraSym && !CRYSTAL_OK_SYMS.has(extraSym))
        ? ((opts.crystalBob ? PROPS.iceCrystalHi : PROPS.iceCrystal) ?? null)
        : null;
    out = [backProp, legs, sk(body), sk(mouth), sk(eyes), sk(clawL), sk(clawR), prop1, prop2, crys, extraSym];
  } else {
    if (isWhale && s[BD] === SQ && eyes && !String(s[EY] ?? '').startsWith(LF)) eyes = shiftFrame(eyes, 0, 1);
    out = [backProp, sk(rp(p[TLK], s[TLK])), legs, sk(body), sk(mouth), sk(rp(p[ER], s[ER])), sk(eyes), sk(rp(p.paws, s.paws)), prop1, prop2, extraSym];
  }
  return out.filter((l): l is SpriteLayer => l !== null);
}

function pickAndMap(lines: readonly string[], delta: number, protect: number): number[] {
  const n = lines.length;
  const count = ab(delta);
  const rem = delta < 0;
  const chosen = new Set<number>();
  if (count && n >= 3) {
    const mid = (n - 1) / 2;
    const cand = lines.map((line, i) => {
      const blank = !/[^.]/.test(line);
      const pure = !blank && /^[#.]+$/.test(line);
      const same = (i > 0 && lines[i - 1] === line) || (i < n - 1 && lines[i + 1] === line);
      return [
        ab(i - mid) +
          (pure ? 0 : same ? 2 : 20) +
          (blank ? 40 : 0) +
          (protect && i >= n - protect ? 30 : 0) +
          (i === 0 || i === n - 1 ? 8 : 0),
        i,
        pure ? 1 : 0,
      ] as const;
    });
    cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const lim = mn(count, n - 2);
    for (const [, i, pure] of cand) {
      if (chosen.size >= lim) break;
      if (rem && !pure) {
        const ok = (j: number) => !chosen.has(j) && lines[j] === lines[i];
        if (!ok(i - 1) && !ok(i + 1)) continue;
      }
      chosen.add(i);
    }
    for (const [, i] of cand) {
      if (chosen.size >= lim) break;
      chosen.add(i);
    }
  }
  const m: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!rem || !chosen.has(i)) {
      m.push(i);
      if (delta > 0 && chosen.has(i)) m.push(i);
    }
  }
  return m;
}

export function squashLayersToGrid(layers: readonly SpriteLayer[], sqW: number, sqH: number): SquashedGridResult | null {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const walk = (fn: (ch: string, x: number, y: number) => void) => {
    for (const pt of layers) {
      pt.rows.forEach((row, ry) => {
        for (let rx = 0; rx < row.length; rx++) {
          const ch = row[rx];
          if (ch && ch !== DT && ch !== ' ') fn(ch, pt.ox + rx, pt.oy + ry);
        }
      });
    }
  };
  walk((_, x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  });
  if (minX === Infinity) return null;
  const W = maxX - minX + 1;
  const H = maxY - minY + 1;
  const g: string[][] = Array.from({ length: H }, () => Array<string>(W).fill(DT));
  walk((ch, x, y) => {
    g[y - minY]![x - minX] = ch;
  });
  const cm = pickAndMap(Array.from({ length: W }, (_, x) => g.map((r) => r[x]!).join(EM)), mx(2 - W, rd(sqW || 0)), 0);
  const rm = pickAndMap(g.map((r) => r.join(EM)), mx(2 - H, rd(sqH || 0)), 2);
  const left = minX + rd((W - cm.length) / 2);
  const top = minY + (H - rm.length);
  const tgt = (m: readonly number[], s: number, n: number) => {
    for (; s < n; s++) {
      const t = m.indexOf(s);
      if (t >= 0) return t;
    }
    return m.length;
  };
  return {
    layer: { rows: rm.map((ry) => cm.map((cx) => g[ry]![cx]!).join(EM)), ox: left, oy: top },
    shiftX(x) {
      const s = mx(0, mn(W - 1, x - minX));
      return left + tgt(cm, s, W) - (minX + s);
    },
    shiftY(y) {
      if (y > maxY) return 0;
      const s = mx(0, y - minY);
      return top + tgt(rm, s, H) - (minY + s);
    },
  };
}

const LAYER_SIG_CACHE = new WeakMap<SpriteLayer, string>();

export function computeLayersSignature(layers: readonly SpriteLayer[]): string {
  let k = '';
  for (const l of layers) {
    if (!l) continue;
    let s = LAYER_SIG_CACHE.get(l);
    if (s === undefined) LAYER_SIG_CACHE.set(l, (s = `${l.ox},${l.oy},${l.grounded ? 1 : 0}:${l.rows.join('/')}`));
    k += (k ? '|' : '') + s;
  }
  return k;
}

function drawLayerSet(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  px: number,
  pal: Readonly<Record<string, string>>,
  layers: readonly SpriteLayer[],
): void {
  let last = '';
  const at = (r: string, i: number) => {
    const c = r[i];
    return c && c !== '.' && c !== ' ' ? pal[c] : '';
  };
  for (const pt of layers) {
    pt.rows.forEach((row, ry) => {
      const py = (oy + pt.oy + ry) * px;
      for (let rx = 0; rx < row.length; rx++) {
        const col = at(row, rx);
        if (!col) continue;
        let run = 1;
        while (rx + run < row.length && at(row, rx + run) === col) run++;
        if (col !== last) ctx.fillStyle = last = col;
        ctx.fillRect((ox + pt.ox + rx) * px, py, px * run, px);
        rx += run - 1;
      }
    });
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

  const mir = !!options.mirror;
  const ty = rd((options.tyPx ?? 0) / pxSize) * pxSize;
  const sqW = rd(options.sqW ?? 0);
  const sqH = rd(options.sqH ?? 0);
  const ax = (oxGrid + 8) * pxSize;
  const sv = () => ctx.save();
  const rs = () => ctx.restore();
  const flip = () => {
    ctx.translate(ax, 0);
    ctx.scale(-1, 1);
    ctx.translate(-ax, 0);
  };
  const draw = (ls: readonly SpriteLayer[]) => drawLayerSet(ctx, oxGrid, oyGrid, pxSize, palette, ls);

  const gnd: SpriteLayer[] = [];
  const body: SpriteLayer[] = [];
  const rig: SpriteLayer[] = [];
  for (const l of layers) (l.grounded ? gnd : RIGID_LAYERS.has(l) ? rig : body).push(l);

  let el: SpriteLayer[] = [...body, ...rig];
  if ((sqW || sqH) && body.length) {
    const sq = squashLayersToGrid(body, sqW, sqH);
    if (sq) {
      el = [sq.layer];
      for (const r of rig) {
        const sh = shiftFrame(r, rd((sq.shiftX(r.ox) + sq.shiftX(r.ox + maxW(r, 1) - 1)) / 2), sq.shiftY(r.oy + r.rows.length - 1));
        if (sh) el.push(sh);
      }
    }
  }

  sv();
  if (typeof options.clipBottomY === 'number') {
    ctx.beginPath();
    ctx.rect(0, 0, cssW, options.clipBottomY);
    ctx.clip();
  }
  if (gnd.length) {
    sv();
    if (mir) flip();
    draw(gnd);
    rs();
  }
  sv();
  if (ty) ctx.translate(0, ty);
  if (mir) {
    const flp: SpriteLayer[] = [];
    const sm: SpriteLayer[] = [];
    for (const l of el) (SYM_LAYERS.has(l) ? sm : flp).push(l);
    sv();
    flip();
    draw(flp);
    rs();
    if (sm.length) draw(sm.map((s) => ({ ...s, ox: 16 - (s.ox + maxW(s, 1)) })));
  } else draw(el);
  rs();
  rs();
}

const FX_ROWS: Readonly<Record<FxParticleKind, string>> = {
  heart: '.1.1./11111/.111./..1..',
  miniHeart: '1.1/111/.1.',
  sparkPlus: '.1./111/.1.',
  sparkDot: '1',
  bfUp: '1...1/11.11/.121./..2..',
  bfDn: '...../11211/.121.',
  steam0: '.1./1../.1.',
  steam1: '1../.1./..1',
};

export function drawFxParticle(
  ctx: CanvasRenderingContext2D,
  kind: FxParticleKind,
  xCss: number,
  yCss: number,
  colorIdx: number,
  pxSize = PX,
): void {
  const pal =
    kind[0] === 'h' || kind[0] === 'm'
      ? FX_PALETTE.hearts
      : kind[0] === 'b'
        ? FX_PALETTE.bfWings
        : kind[1] === 't'
          ? FX_PALETTE.steam
          : FX_PALETTE.sparks;
  const primary = pal[ab(colorIdx) % pal.length]!;
  const sx = rd(xCss / pxSize) * pxSize;
  const sy = rd(yCss / pxSize) * pxSize;
  let last = EM;
  sp(FX_ROWS[kind], '/').forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const ch = row[rx];
      if (!ch || ch === DT) continue;
      const fill = ch === '2' ? FX_PALETTE.bfBody : primary;
      if (fill !== last) ctx.fillStyle = last = fill;
      ctx.fillRect(sx + rx * pxSize, sy + ry * pxSize, pxSize, pxSize);
    }
  });
}
