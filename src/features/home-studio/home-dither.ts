const CLS = 'sv2-home-dither';
export { CLS as DITHER_CLASS };

export interface HomeDitherHandle {
  readonly canvas: HTMLCanvasElement | null;
  setActive(active: boolean): void;
  syncTheme(isLight: boolean): void;
  destroy(): void;
}

type Rgb = [number, number, number];

const GLYPHS = ' .·:-+/1703468%#';
const SKIP_SEL =
  '.sv2-home-mount,.agy-composer-box,[data-testid="agent-input-box"],button,a,input,textarea,[contenteditable],[role="menu"],[role="dialog"]';

const SH_WORDS =
  'vec|float|smoothstep(|1.|)*|in(|clamp(|.x|=floor(|);|~2 |#version 300 es\n|mix(|return|fract(|int|),|.5|gl_VertexID==|*31Y7X43758%|gl_FragCoord|void maW){|l*=l*exp(-|;uniform |;for(B i=|g>=0.&&g<'.split(
    '|',
  );
let SH_RAW =
  'K!3gl_Position=~4(!01?3:-1,!02?3:-1,0,1M}$Kprecision highp j!5sampler2D A!5~4 U[18];out ~4 O;j H(Lp){G EsWpQ*127.1+p.y!1M}j C(Lq){~4 b=~4(0,0,1,1@iNqQyxy)+b,f=EqQyxy)-b,h=EsWiQzxz*127.1+i.yyww!1X6.28,g=cos(hXfQzxz+sWhXf.yyww;Lu=Z0.,Y,fQyMG Y5*JJgQ,g.z,uQ@Jg.y,g.w,uQ@u.yM}j F(Lp){j v=0.,a=%!60;i<3;i++)v+=a*C(p@p=mat2(Y6,-Y2,Y2,Y6Xp+9.,a*=%;G v;}!3LR=U[0]Qy,D=~2(RQ/R.y,1@w=~2(0@px=~2(!2Q,R.y-!2.yMj sN13.*U[0].z+%@T=U[0].w,I=U[1]Q,t=0.,r=0.,g,l;LcNpx/s@v=SEpx/s@.06,.94@u=(c+%Xs/R!64;i<18;i++){g=T-U[i].z;Ld=(u-U[i]QyXD;if(i<14){if(!7.75)l=Y-g/.75,!4dot(d,d)/.009@t+=l*%6,w-=d*l*.26;}else if(U[i].w>0.&&!7Y55){l=Y-g/Y55;j e=length(d@b=(e-g*.95)/.075;!4b*bMr+=l;w-=d/(e+1e-3Xl*.16;}}t=mWt,YMr=mWr,YMLp=(u-%XD*2.6+w;g=F(p-T*.055Ml=SZ-%,.62,F(p+g*Y4+T*.024)+.14*sWg*6.-T*.2+pQ*Y3))+t*.34+r*.72,0.,YMB y=B(c.y)&3,z=(B(cQ)&3)^y,k=B(Sl*16.+j((z&1X8+(y&1X4+(z&2)+y/2X.24-Y8,0.,15.9)Mif(k>6&&k<14)k=Sk+B(H(cX4.)-1,7,13Mif(r>.14){gNT*22.Mif(H(c*Y37+g)<Z.14,.48,r))k=5+B(H(c+gX1YM}if(k<1){O=~4(0MG;}Le=SmWu,Y-uX1Y,0.,YMl=JJ(U[1].y>%?.14:.18X(.6+%*l@.38,t@.72,rXtexture(A,~2((j(k)+vQ)/16.,v.y)).a*(Y-ZI*Y3-.35,I*Y3,length(u-%))XmWI*5.,YXsqrt(eQ*e.yMO=~4(JU[2]Qyz,U[3]Qyz,mWt*%8+r*.95,Y)Xl,lM}';
for (let i = 25; i >= 0; i--) {
  const tok = i < 18 ? ('~jZYXWSQNMLKJGEB@%'[i] ?? '') : `!${i - 18}`;
  SH_RAW = SH_RAW.split(tok).join(SH_WORDS[i]!);
}
const [VERT_SRC = '', FRAG_SRC = ''] = SH_RAW.split('$');

const noopFn = (): void => {};
const NOOP: HomeDitherHandle = {
  canvas: null,
  setActive: noopFn,
  syncTheme: noopFn,
  destroy: noopFn,
};

export function mountHomeDither(
  home: HTMLElement,
  initActive: boolean,
  initLight: boolean,
): HomeDitherHandle {
  if (typeof document > 'u') return NOOP;
  const doc = document;
  const { min, max, round } = Math;
  const mk = (): HTMLCanvasElement => doc.createElement('canvas');
  const canvas = mk();
  canvas.className = CLS;
  canvas.ariaHidden = 'true';

  const c2 = mk().getContext('2d');
  const gl =
    c2 &&
    canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
  if (!gl || !c2) return NOOP;

  const prog = gl.createProgram();
  const tex = gl.createTexture();
  const buf = gl.createBuffer();
  let dead = false;

  const dropGl = (): void => {
    if (!gl.isContextLost()) {
      gl.deleteBuffer(buf);
      gl.deleteTexture(tex);
      gl.deleteProgram(prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };

  const sh = (t: number, src: string): number => {
    const o = prog && gl.createShader(t);
    if (!o) return 0;
    gl.shaderSource(o, src);
    gl.compileShader(o);
    const ok = +Boolean(gl.getShaderParameter(o, 35713));
    if (ok) gl.attachShader(prog, o);
    gl.deleteShader(o);
    return ok;
  };

  if (
    !prog ||
    !tex ||
    !buf ||
    !sh(35633, VERT_SRC) ||
    !sh(35632, FRAG_SRC) ||
    (gl.linkProgram(prog), !gl.getProgramParameter(prog, 35714))
  ) {
    dropGl();
    return NOOP;
  }

  const ac = c2.canvas;
  ac.width = 384;
  ac.height = 24;
  const rcs = (): CSSStyleDeclaration => getComputedStyle(doc.documentElement);
  c2.font = `500 16px ${rcs().getPropertyValue('--sl-font-mono').trim() || 'monospace'}`;
  c2.textAlign = 'center';
  c2.textBaseline = 'middle';
  c2.fillStyle = '#fff';
  for (let i = 1; i < 16; i++) c2.fillText(GLYPHS[i] ?? '', i * 24 + 12, 12.5);

  gl.useProgram(prog);
  gl.clearColor(0, 0, 0, 0);
  gl.bindBuffer(34962, buf);
  gl.bindTexture(3553, tex);
  const tp = (p: number, v: number): void => gl.texParameteri(3553, p, v);
  tp(10241, 9729);
  tp(10242, 33071);
  tp(10243, 33071);
  gl.texImage2D(3553, 0, 6408, 6408, 5121, ac);
  ac.width = ac.height = 1;

  const uU = gl.getUniformLocation(prog, 'U');
  const U = new Float32Array(72).fill(-99);
  let active = initActive;
  let raf = 0;
  let sim = 0;
  let clk = 0;
  let lastDraw = 0;
  let tHead = 0;
  let rHead = 0;
  let lastTrail = -99;
  let lastStep = 0;
  let lastRip = -99;

  const mql = window.matchMedia?.('(prefers-reduced-motion:reduce)');
  let reduced = Boolean(mql?.matches);
  const ctl = new AbortController();

  const readTheme = (light: boolean): void => {
    U[5] = +light;
    const cs = rcs();
    const gv = (k: string): Rgb | null => {
      const s = cs.getPropertyValue(k).trim();
      if (!s) return null;
      c2.clearRect(0, 0, 1, 1);
      c2.fillStyle = '#0000';
      c2.fillStyle = s;
      c2.fillRect(0, 0, 1, 1);
      const d = c2.getImageData?.(0, 0, 1, 1)?.data;
      return d?.[3] ? (Array.from(d.subarray(0, 3), (v) => v / 255) as Rgb) : null;
    };
    const g = light ? 0.35 : 0.65;
    U.set(gv('--sl-fg-muted') ?? gv('--sl-fg') ?? [g, g, g], 8);
    U.set(gv('--sl-accent') ?? gv('--primary') ?? [0.85, 0.47, 0.34], 12);
  };

  const step = (ts: number): void => {
    if (clk > 0 && !reduced) sim += min(max((ts - clk) * 0.001, 0), 0.1);
    clk = ts;
  };

  const stop = (): void => {
    cancelAnimationFrame(raf);
    raf = clk = 0;
  };

  const blocked = (): unknown =>
    dead ||
    !active ||
    doc.hidden ||
    !canvas.isConnected ||
    gl.isContextLost() ||
    doc.getElementById('slate-v2-portal')?.shadowRoot?.querySelector('.sl-portal-mount')
      ?.firstChild;

  const drawAt = (ts: number, force = false): void => {
    step(ts);
    if (
      !force &&
      lastDraw &&
      ts - lastDraw < (sim < 1.2 || sim - lastTrail < 0.8 || sim - lastRip < 1.6 ? 14 : 50)
    )
      return;
    const dpr = min(devicePixelRatio || 1, 1.5);
    const nw = round(home.clientWidth * dpr);
    const nh = round(home.clientHeight * dpr);
    if (nw <= 0 || nh <= 0) return;
    if (canvas.width !== nw || canvas.height !== nh) {
      canvas.width = nw;
      canvas.height = nh;
      gl.viewport(0, 0, nw, nh);
    }
    lastDraw = ts;
    U[0] = nw;
    U[1] = nh;
    U[2] = dpr;
    U[3] = reduced ? 4.2 : sim;
    U[4] = reduced ? 1 : min(1, sim / 1.2);
    gl.uniform4fv(uU, U);
    gl.drawArrays(4, 0, 3);
  };

  const tick = (ts: number): void => {
    raf = 0;
    if (blocked() || reduced) clk = 0;
    else {
      drawAt(ts);
      raf = requestAnimationFrame(tick);
    }
  };

  const wake = (imm = false): void => {
    if (blocked()) return stop();
    if (reduced) {
      stop();
      return drawAt(0, true);
    }
    if (imm) drawAt(performance.now(), true);
    if (!raf) raf = requestAnimationFrame(tick);
  };

  const wakeNow = (): void => wake(true);

  const on = <E extends Event>(
    t: EventTarget | null | undefined,
    k: string,
    fn: (e: E) => void,
  ): void => t?.addEventListener(k, fn as EventListener, { passive: k < 'q', signal: ctl.signal });

  const onPtr =
    (down: boolean) =>
    (ev: PointerEvent): void => {
      if (
        reduced ||
        blocked() ||
        (down && (ev.button > 0 || (ev.target as Element | null)?.closest?.(SKIP_SEL)))
      )
        return;
      const r = home.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const ts = performance.now();
      step(ts);
      if (!down && ts - lastStep >= 26) {
        tHead = (tHead + 1) % 10;
        lastStep = ts;
      }
      const i = down ? 56 + rHead * 4 : 16 + tHead * 4;
      U[i] = min(max((ev.clientX - r.left) / r.width, 0), 1);
      U[i + 1] = min(max((ev.clientY - r.top) / r.height, 0), 1);
      U[i + 2] = sim;
      if (down) {
        U[i + 3] = 1;
        rHead = (rHead + 1) & 3;
        lastRip = sim;
      } else {
        lastTrail = sim;
      }
      wake(down);
    };

  home.querySelector(`.${CLS}`)?.remove();
  home.prepend(canvas);
  readTheme(initLight);

  const ro = window.ResizeObserver ? new ResizeObserver(wakeNow) : null;
  ro?.observe(home);

  on(home, 'pointermove', onPtr(false));
  on(home, 'pointerdown', onPtr(true));
  on(doc, 'visibilitychange', wakeNow);
  on(canvas, 'webglcontextlost', (ev) => {
    ev.preventDefault();
    stop();
  });
  on(mql, 'change', () => {
    reduced = Boolean(mql?.matches);
    if (reduced) U.fill(-99, 16);
    wakeNow();
  });

  wakeNow();

  return {
    canvas,
    setActive(next: boolean): void {
      if (active !== next) {
        active = next;
        wakeNow();
      }
    },
    syncTheme(light: boolean): void {
      if (!dead) {
        readTheme(light);
        wakeNow();
      }
    },
    destroy(): void {
      if (!dead) {
        dead = true;
        stop();
        ro?.disconnect();
        ctl.abort();
        dropGl();
        canvas.remove();
      }
    },
  };
}
