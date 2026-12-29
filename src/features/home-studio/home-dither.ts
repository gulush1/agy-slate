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

const VERT_SRC = `#version 300 es
void main(){gl_Position=vec4(gl_VertexID==1?3:-1,gl_VertexID==2?3:-1,0,1);}`;

const FRAG_SRC = `#version 300 es
precision highp float;uniform sampler2D A;uniform vec4 U[18];out vec4 O;float H(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}float D2(vec2 v){return dot(v,v);}vec2 G(vec2 p){float a=H(p)*6.283185;return vec2(cos(a),sin(a));}float N(vec2 p){vec2 i=floor(p+(p.x+p.y)*.3660254),a=p-i+(i.x+i.y)*.2113249,o=a.x>a.y?vec2(1,0):vec2(0,1),b=a-o+.2113249,c=a-1.+.4226497;vec3 h=max(.5-vec3(D2(a),D2(b),D2(c)),0.),n=h*h*h*h*vec3(dot(a,G(i)),dot(b,G(i+o)),dot(c,G(i+1.)));return dot(n,vec3(70.));}float F(vec2 p,int m){float v=0.,a=.55;for(int i=0;i<3;i++){if(i>=m)break;v+=a*N(p);p=mat2(1.6,-1.2,1.2,1.6)*p+vec2(7.3,4.1);a*=.48;}return v;}void main(){vec2 R=U[0].xy,D=vec2(R.x/R.y,1),px=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);float s=floor(8.5*U[0].z+.5),T=U[0].w,I=U[1].x,t=0.,r=0.,g,l;vec2 c=floor(px/s),v=clamp(fract(px/s),.04,.96),u=(c+.5)*s/R,dp=vec2(0);for(int i=14;i<18;i++){g=T-U[i].z;float sd=U[i].w;if(sd>0.&&g>=0.){float h1=H(vec2(sd,1.7)),h2=H(vec2(sd,3.1)),h3=H(vec2(sd,5.3)),h4=H(vec2(sd,7.9)),h5=H(vec2(sd,11.3)),h6=H(vec2(sd,13.7)),dur=.75+h1*.42;if(g<dur){vec2 d=(u-U[i].xy)*D;float q0=length(d),rd=g*(.19+h2*.12-g*.045),bw=.00024+h3*.00034,ph;if(sd>100.){float ta=(h6-.5)*.36,ca=cos(ta),sa=sin(ta),sc=max(rd*2.15,1e-4);vec2 hp=mat2(ca,-sa,sa,ca)*d,q=vec2(abs(hp.x)*.86,-hp.y)/sc+vec2(0.,.55);q.y+=smoothstep(.45,1.,q.y)*exp(-q.x*q.x*16.)*.22;bw=.00028;ph=(q.y+q.x>1.?sqrt(D2(q-vec2(.25,.75)))-.35355:sqrt(min(D2(q-vec2(0,1)),D2(q-.5*max(q.x+q.y,0.))))*sign(q.x-q.y))*sc;}else{float ag=atan(d.y,d.x+1e-6),n1=floor(4.+h4*5.),n2=floor(2.+h5*4.);ph=q0-rd*(1.+sin(ag*n1+sd*6.283+g*(h6-.5)*6.5)*(.11+fract(h5*5.7)*.14)+cos(ag*n2-h4*6.283+g*(fract(h6*4.3)-.5)*5.)*(.04+fract(h4*7.3)*.08));}float wv=exp(-ph*ph/bw)*(1.-smoothstep(.12,dur,g))*smoothstep(0.,.018,q0);r+=wv*1.25;dp+=d/(q0+.001)*wv;}}}r=min(r,1.);vec2 p=mat2(.8,-.6,.6,.8)*((u-.5)*D*1.2-dp*.06),w=vec2(F(p+T*.035,2),F(p+vec2(5.2,1.3)-T*.028,2));l=clamp(smoothstep(-.16,.56,F(p+w*1.35+vec2(1.7,9.2)+T*.018,3)),0.,1.);float bn=fract(52.9829189*fract(dot(c,vec2(.06711056,.00583715))));if(int(clamp(l*16.+(bn-.5)*2.2-1.1,0.,15.9))>0){for(int i=4;i<14;i++){g=T-U[i].z;if(g>=0.&&g<.4){vec2 d=(u-U[i].xy)*D;float a=1.-g/.4;t+=a*a*exp(-D2(d)/.0055)*.7;}}}t=min(t,1.);float lw=clamp(l+r*1.12,0.,1.);int k=int(clamp(lw*16.+(bn-.5)*2.2-1.1,0.,15.9));if(k<1){O=vec4(0);return;}if(k>6&&k<14)k=clamp(k+int(H(c)*4.)-1,7,13);float sw=.32+.68*(float(k)/15.);if(r>.06){g=floor(T*30.);if(H(c*1.37+g)<smoothstep(.06,.42,r))k=clamp(k+int(H(c+g)*5.)-2,1,15);}vec2 e=clamp(min(u,1.-u)*11.,0.,1.);l=mix(mix((U[1].y>.5?.18:.26)*(.55+.5*lw),.54*sw,t),(U[1].y>.5?.68:.78)*sw,r)*texture(A,vec2((float(k)+v.x)/16.,v.y)).a*(1.-smoothstep(I*1.3-.35,I*1.3,length(u-.5)))*min(I*5.,1.)*sqrt(e.x*e.y);O=vec4(mix(U[2].xyz,U[3].xyz,min(max(t*.65,smoothstep(.04,.35,r)),1.))*l,l);}`;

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
  if (!c2) return NOOP;

  let gl: WebGL2RenderingContext | null = null;
  let prog: WebGLProgram | null = null;
  let tex: WebGLTexture | null = null;
  let buf: WebGLBuffer | null = null;
  let uU: WebGLUniformLocation | null = null;
  let glState: 0 | 1 | -1 = 0;
  let dead = false;
  let isLight = initLight;
  const rcs = (): CSSStyleDeclaration => getComputedStyle(doc.documentElement);

  const dropGl = (): void => {
    if (gl && !gl.isContextLost()) {
      if (buf) gl.deleteBuffer(buf);
      if (tex) gl.deleteTexture(tex);
      if (prog) gl.deleteProgram(prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    gl = prog = tex = buf = uU = null;
  };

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
  let rectLeft = 0;
  let rectTop = 0;
  let rectW = 0;
  let rectH = 0;
  let rectDirty = true;

  const syncRect = (): void => {
    const r = home.getBoundingClientRect();
    rectLeft = r.left;
    rectTop = r.top;
    rectW = r.width;
    rectH = r.height;
    rectDirty = false;
  };

  const mql = window.matchMedia?.('(prefers-reduced-motion:reduce)');
  let reduced = Boolean(mql?.matches);
  const ctl = new AbortController();

  const readTheme = (light: boolean): void => {
    isLight = light;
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

  const ensureGl = (): boolean => {
    if (glState) return glState > 0;
    gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) {
      glState = -1;
      return false;
    }
    prog = gl.createProgram();
    tex = gl.createTexture();
    buf = gl.createBuffer();
    const sh = (t: number, src: string): number => {
      const o = gl && prog && gl.createShader(t);
      if (!o || !gl || !prog) return 0;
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
      glState = -1;
      return false;
    }
    const ac = c2.canvas;
    ac.width = 384;
    ac.height = 24;
    c2.font = `600 21px ${rcs().getPropertyValue('--sl-font-mono').trim() || 'monospace'}`;
    c2.textAlign = 'center';
    c2.textBaseline = 'middle';
    c2.fillStyle = '#fff';
    for (let i = 1; i < 16; i++) c2.fillText(GLYPHS[i] ?? '', i * 24 + 12, 13);
    gl.useProgram(prog);
    gl.clearColor(0, 0, 0, 0);
    gl.bindBuffer(34962, buf);
    gl.bindTexture(3553, tex);
    const tp = (p: number, v: number): void => gl?.texParameteri(3553, p, v);
    tp(10241, 9729);
    tp(10242, 33071);
    tp(10243, 33071);
    gl.texImage2D(3553, 0, 6408, 6408, 5121, ac);
    ac.width = ac.height = 1;
    uU = gl.getUniformLocation(prog, 'U');
    readTheme(isLight);
    glState = 1;
    return true;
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
    dead || !active || doc.hidden || !canvas.isConnected || glState < 0 || Boolean(gl?.isContextLost());

  const drawAt = (ts: number, force = false): void => {
    if (!ensureGl() || !gl) return;
    step(ts);
    const fast = sim < 1.2 || sim - lastTrail < 0.45 || sim - lastRip < 1.25;
    if (!force && !fast && lastDraw && ts - lastDraw < 32) return;
    if (rectDirty || rectW <= 0 || rectH <= 0) syncRect();
    const dpr = min(devicePixelRatio || 1, 1.5);
    const nw = round(rectW * dpr);
    const nh = round(rectH * dpr);
    if (nw <= 0 || nh <= 0) return;
    if (canvas.width !== nw || canvas.height !== nh) {
      canvas.width = nw;
      canvas.height = nh;
      gl.viewport(0, 0, nw, nh);
    }
    if (ts > 0) lastDraw = ts;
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
    if (imm) lastDraw = 0;
    if (!raf) raf = requestAnimationFrame(tick);
  };

  const wakeNow = (): void => wake(true);
  const markDirty = (): void => {
    rectDirty = true;
    wake(true);
  };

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
      if (rectW <= 0 || rectH <= 0) return;
      const ts = performance.now();
      if (!down && ts - lastStep >= 20) {
        tHead = (tHead + 1) % 10;
        lastStep = ts;
      }
      const i = down ? 56 + rHead * 4 : 16 + tHead * 4;
      U[i] = min(max((ev.clientX - rectLeft) / rectW, 0), 1);
      U[i + 1] = min(max((ev.clientY - rectTop) / rectH, 0), 1);
      U[i + 2] = sim;
      if (down) {
        const s = 1 + Math.random() * 98;
        U[i + 3] = Math.random() < 0.09 ? 100 + s : s;
        rHead = (rHead + 1) & 3;
        lastRip = sim;
      } else {
        lastTrail = sim;
      }
      wake(down);
    };

  home.querySelector(`.${CLS}`)?.remove();
  home.prepend(canvas);

  const ro = window.ResizeObserver ? new ResizeObserver(markDirty) : null;
  ro?.observe(home);

  on(home, 'pointermove', onPtr(false));
  on(home, 'pointerdown', onPtr(true));
  on(window, 'resize', markDirty);
  on(doc, 'visibilitychange', wakeNow);
  on(canvas, 'webglcontextlost', (ev) => {
    ev.preventDefault();
    stop();
  });
  on(canvas, 'webglcontextrestored', () => {
    gl = prog = tex = buf = uU = null;
    glState = 0;
    wakeNow();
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
      const ch = active !== next;
      active = next;
      if (next) rectDirty = true;
      wake(ch);
    },
    syncTheme(light: boolean): void {
      if (!dead) {
        if (glState > 0) {
          readTheme(light);
          wakeNow();
        } else {
          isLight = light;
        }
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
