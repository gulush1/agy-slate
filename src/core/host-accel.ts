export interface HostAccelStats {
  enabled: boolean;
  socketsWrapped: number;
  wsFramesSeen: number;
  wsFramesDeferred: number;
  wsFramesCoalesced: number;
  wsFramesBypassed: number;
  focusDeferred: number;
  focusCancelledOnBlur: number;
}

export interface HostAccelHandle {
  setEnabled(enabled: boolean): void;
  flushNow(conversationId?: string): void;
  getStats(): HostAccelStats;
  destroy(): void;
}

type PlainObj = Record<string, unknown>;
type AnyFn = (this: unknown, ...a: never[]) => unknown;
type SubMap = Map<EventListenerOrEventListenerObject, boolean>;
type AnyListenerFn = (
  this: EventTarget,
  type: string,
  fn: EventListenerOrEventListenerObject | null,
  opts?: boolean | EventListenerOptions | AddEventListenerOptions,
) => void;

const HG = '__slateV2HostAccel',
  ACCEL_VER = 4,
  sym = (s: string): symbol => Symbol.for('slate.v2.' + s),
  FE = sym('focusExempt'),
  WS_S = sym('ws'),
  DICT = 'Update Status Metadata trajectory wsFrames executor EventListener pointer State lastStep'.split(' '),
  sp = (s: string): string[] => s.replace(/\d/g, (i) => DICT[+i]!).split(' '),
  [UPD, MTU, LST, SASU, ADD, REM, MSG, OM, PAY, CL, SID, CID, TID, CI, TL, IX, PB, SI, EIE, FOC, BLR, PREF, BMI, WS, RS, SE] = sp(
    '0 mainTrajectory0 9Type StreamAgent80s add6 remove6 message onmessage payload close streamId conversationId 3Id compactionInfo totalLength indices pageBounds startIndex endIndexExclusive focus blur parentReferences battleModeInfos0 WebSocket ready8 setEnabled',
  ) as [
    string,
    string,
    string,
    string,
    'addEventListener',
    'removeEventListener',
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    'focus',
    'blur',
    string,
    string,
    'WebSocket',
    'readyState',
    'setEnabled',
  ],
  UNCOND = sp('status executable1 5Loop1 fullyIdle activeHook execution1 openElsewhere stepHooks'),
  GUARDED = sp('creditUsageSummary contextWindowUsage 52 costSummary accumulatedSections0'),
  TOP_K = sp('turns artifactSnapshots 3FileDiffs backgroundTasks pendingAgentMessages'),
  TRAJ_K = sp('steps generator2s 52s'),
  TRAJ_G = sp('3Type metadata 9Error'),
  mkSet = (a: string[], u: string[]): Set<string> => new Set([...a, ...u.map((k) => k + UPD)]),
  ALLOW_U = mkSet([CID, TID, CI, MTU, ...UNCOND, ...GUARDED], TOP_K),
  ALLOW_M = mkSet([LST, PREF, BMI, ...TRAJ_G], TRAJ_K),
  AGT_K = [MTU, UNCOND[1]!, UNCOND[2]!, TOP_K[0] + UPD],
  mkRe = (k: string, v = '\\s*"([^"\\\\]+)"'): RegExp => new RegExp(`[,{]\\s*"(?:${k})"\\s*:${v}`),
  [RE_SID, RE_TYP, RE_CID] = [SID, 'type', CID].map((k) => mkRe(k)) as [RegExp, RegExp, RegExp],
  RE_UPD = /^"payload"\s*:\s*\{\s*"update"\s*:\s*\{/,
  RE_AGT = mkRe(AGT_K.join('|'), ''),
  rx1 = (r: RegExp, s: string): string => r.exec(s)?.[1] ?? '',
  jParse = JSON.parse,
  isArr = Array.isArray,
  isDef = <T>(v: T | undefined): v is T => v !== undefined,
  def = <T>(v: unknown, d: T): unknown => (isDef(v) ? v : d),
  isStr = (v: unknown): v is string => typeof v === 'string',
  isFn = (v: unknown): v is AnyFn => typeof v === 'function',
  isObj = (v: unknown): v is PlainObj => !!v && typeof v === 'object' && !isArr(v),
  isUint = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0,
  updOf = (o: unknown): unknown => isObj(o) && o.update,
  keysOk = (o: PlainObj, s: Set<string>): boolean => Object.keys(o).every((k) => s.has(k)),
  copyKeys = (dst: PlainObj, src: PlainObj, ks: string[], del?: boolean): void =>
    ks.forEach((k) => (isDef(src[k]) ? (dst[k] = src[k]) : del && delete dst[k])),
  stepIdx = (dst: PlainObj, p: PlainObj | undefined, n: PlainObj, ks: string[]): boolean =>
    ks.every((ik) => {
      const uk = ik + UPD,
        ps = p?.[uk],
        ns = n[uk];
      if (!isDef(ns)) return true;
      if (!isObj(ns)) return false;
      if (!isDef(ps) || !isObj(ps)) return !isDef(ps) && ((dst[uk] = ns), true);
      const m = new Map<number, unknown>(),
        turns = ik === TOP_K[0],
        nTl = def(ns[TL], 0) as number;
      if (
        ![ps, ns].every((s) => {
          const arr = def(s[ik], []),
            ix = def(s[IX], []);
          return (
            isArr(arr) &&
            isUint(def(s[TL], 0)) &&
            (turns || (isArr(ix) && ix.length === arr.length)) &&
            arr.every((it, i) => {
              const idx = turns ? isObj(it) && def(it.index, 0) : (ix as unknown[])[i];
              return isUint(idx) && (idx < nTl && m.set(idx, it), true);
            })
          );
        })
      )
        return false;
      const pa = ps[PB],
        pb = ns[PB];
      if (pa !== pb) {
        const a = def(pa, {}),
          b = def(pb, {});
        if (!isObj(a) || !isObj(b) || def(a[SI], 0) !== def(b[SI], 0) || a[EIE] !== b[EIE]) return false;
      }
      const indices = [...m.keys()].sort((x, y) => x - y);
      return (dst[uk] = { ...ns, [TL]: nTl, ...(turns ? null : { [IX]: indices }), [ik]: indices.map((k) => m.get(k)) }), true;
    }),
  coalesce = (prevPayload: Record<string, unknown>, nextPayload: Record<string, unknown>): boolean => {
    const pU = updOf(prevPayload),
      nU = updOf(nextPayload),
      realLst = (v: unknown): unknown => v && v !== 'CORTEX_STEP_TYPE_UNSPECIFIED';
    if (!isObj(pU) || !isObj(nU) || !keysOk(nU, ALLOW_U) || !isStr(pU[CID]) || pU[CID] !== nU[CID] || pU[TID] !== nU[TID])
      return false;

    const patch: PlainObj = {},
      pM = pU[MTU],
      nM = nU[MTU];
    if ((isDef(pM) && !isObj(pM)) || !stepIdx(patch, pU, nU, TOP_K)) return false;
    if (isDef(nM)) {
      if (!isObj(nM)) return false;
      const pr = def(nM[PREF], []),
        m: PlainObj = { ...((pM || nM) as PlainObj) };
      if (!isArr(pr) || pr.length || !keysOk(nM, ALLOW_M) || isDef(nM[BMI]) || !stepIdx(m, pM, nM, TRAJ_K)) return false;
      if (pM) {
        copyKeys(m, nM, TRAJ_G);
        const lst = nM[LST];
        if (realLst(lst)) m[LST] = lst;
        else if (isDef(nM[TRAJ_K[0] + UPD]) && realLst(m[LST])) return false;
      }
      patch[MTU] = pM ? m : nM;
    }

    Object.assign(pU, patch);
    copyKeys(pU, nU, UNCOND, true);
    copyKeys(pU, nU, GUARDED);
    const ci = nU[CI],
      cIdx = isObj(ci) && ci.compactedAtStepIndices;
    if (isArr(cIdx) && cIdx.length) pU[CI] = ci;
    return true;
  },
  hasSid = (d: unknown): d is string => isStr(d) && d[0] === '{' && d.includes(`"${SID}"`),
  parseMsg = (d: unknown): PlainObj | null => {
    try {
      const m = hasSid(d) && (jParse(d) as PlainObj);
      return m && isStr(m[SID]) ? m : null;
    } catch {
      return null;
    }
  },
  peekFb = (d: string): Peek | null => {
    const m = parseMsg(d),
      u = m && updOf(m[PAY]),
      cid = isObj(u) && isStr(u[CID]) ? u[CID] : '';
    return m ? [m[SID] as string, isStr(m.type) ? m.type : '', cid, !!cid && AGT_K.some((k) => isDef((u as PlainObj)[k])), m] : null;
  },
  scanTop = (s: string, from: number, lim: number): string => {
    let out = '',
      dp = 0,
      str = false,
      esc = false;
    for (let i = from, n = Math.min(s.length, from + lim); i < n; i++) {
      const c = s[i]!;
      if (str) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') str = false;
        if (!dp) out += c;
      } else if (c === '"') ((str = true), !dp && (out += c));
      else if (c === '{' || c === '[') dp++;
      else if (c === '}' || c === ']') {
        if (!dp) break;
        dp--;
      } else if (!dp) out += c;
    }
    return out;
  },
  peekMsg = (d: unknown, ag?: Map<string, GVal>): Peek | null => {
    if (!hasSid(d)) return null;
    const h = d.slice(0, 1024),
      pi = h.indexOf(`"${PAY}"`),
      hdr = pi < 0 ? h : h.slice(0, pi);
    let sid = rx1(RE_SID, hdr),
      tp = rx1(RE_TYP, hdr);
    if (!sid || !tp || hdr.includes('{', 1)) {
      const end = d.lastIndexOf('}'),
        li = end > 0 ? d.lastIndexOf('}', end - 1) : -1,
        root = '{' + scanTop(d, 1, 2048) + (li > 0 ? ',' + d.slice(li + 1, end) : '');
      sid = rx1(RE_SID, root);
      tp = rx1(RE_TYP, root);
      if (!sid || !tp) return peekFb(d);
    }
    if (pi < 0) return [sid, tp, '', false, null];
    const pay = h.slice(pi),
      um = RE_UPD.exec(pay);
    if (!um) return [sid, tp, '', false, null];
    let cid = rx1(RE_CID, '{' + pay.slice(um[0].length).split('{')[0]);
    if (!cid) cid = rx1(RE_CID, '{' + scanTop(d, pi + um[0].length, 4096));
    if (!cid) return d.length <= 65536 ? peekFb(d) : [sid, tp, '', false, null];
    const agt = !!ag && !isDef(ag.get(sid)) && (RE_AGT.test(pay) || (h !== d && d.length <= 65536 && RE_AGT.test(d)));
    return [sid, tp, cid, agt, null];
  },
  setM = <V>(g: Map<string, V>, id: string, v: V): V => (
    !g.delete(id) && g.size > 511 && g.delete(g.keys().next().value!),
    g.set(id, v),
    v
  );

export { HG as HOST_ACCEL_GLOBAL, FE as SLATE_FOCUS_EXEMPT, coalesce as tryCoalesceAgentStatePayload };

type GVal = 0 | 1 | 2;
type Peek = [string, string, string, boolean, PlainObj | null];
interface AccelSocket extends WebSocket {
  [WS_S]?: SubMap;
  _a?: boolean;
  _m: EventListener | null;
  _g: Map<string, GVal>;
  _c?: Map<string, string>;
}
interface InternalHandle extends HostAccelHandle {
  _v: number;
  _msg(sock: AccelSocket, ev: MessageEvent): void;
  _drop(sock: AccelSocket, sid?: string): void;
}
type QEntry = [AccelSocket, string, string, MessageEvent, PlainObj | null, boolean, number, number];

export function installHostAccel(enabled = true): HostAccelHandle {
  const win = window as unknown as Window & typeof globalThis & PlainObj,
    doc = document,
    prev = win[HG] as Partial<InternalHandle> | undefined;
  if (prev?.[SE] && prev._v === ACCEL_VER) return (prev[SE](enabled), prev as HostAccelHandle);
  try {
    prev?.destroy?.();
  } catch {}

  const now = (): number => performance.now(),
    path = (): string => location.pathname,
    rAF = requestAnimationFrame,
    sTm = setTimeout as typeof win.setTimeout,
    clrRaf = (id: number): number => (cancelAnimationFrame(id), 0),
    clrTm = (id: number): number => (clearTimeout(id), 0),
    docFoc = (): boolean => !doc.hidden && (doc.hasFocus?.() ?? true),
    rs = doc[RS],
    lateAttach = isStr(rs) && rs !== 'loading',
    synth = (t: string): void => {
      inSynth = true;
      try {
        win.dispatchEvent(new (win.FocusEvent || Event)(t));
      } finally {
        inSynth = false;
      }
    };

  let active = !!enabled,
    dead = false,
    inSynth = false,
    curPath = path(),
    routeCid = '',
    lastIn = -1e9,
    lastUp = -1e9,
    lastOver = -1e9,
    yieldRaf = false,
    ptrDown = false,
    focused = docFoc(),
    frameSpent = 0,
    bRaf = 0,
    sRaf = 0,
    bgTm = 0,
    lateFocRaf = 0,
    lateBlurTm = 0;

  const st: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0],
    ONCE: AddEventListenerOptions = { once: true },
    restores: Array<() => void> = [],
    patch = <T extends object, K extends keyof T>(o: T, k: K, v: T[K]): T[K] => {
      const orig = o[k];
      o[k] = v;
      restores.push(() => {
        if (o[k] === v) o[k] = orig;
      });
      return orig;
    },
    q: QEntry[] = [],
    hQ = [new Map<EventListener, Event>(), new Map<EventListener, Event>()] as const,
    hLive = [new Map<EventListener, EventListener>(), new Map<EventListener, EventListener>()] as const,
    hId: [number, number] = [0, 0],
    clrH = (f: 0 | 1): number => (hQ[f].clear(), (hId[f] = (f ? clrRaf : clrTm)(hId[f]))),
    armH = (f: 0 | 1, ms = 24): void => {
      hId[f] ||= f ? rAF(() => drainH(1)) : sTm(() => drainH(0), ms);
    },
    fire = (ctx: unknown, fn: EventListenerOrEventListenerObject, ev: Event): void => {
      try {
        if (isFn(fn)) fn.call(ctx, ev);
        else fn.handleEvent(ev);
      } catch {}
    },
    disp = (s: AccelSocket, ev: MessageEvent): void => {
      if (s._m) fire(s, s._m, ev);
      const sm = s[WS_S]!;
      for (const [f, o] of [...sm]) if (sm.has(f)) (o && sm.delete(f), fire(s, f, ev));
    },
    chatId = (): string => rx1(/^\/c\/([^/?#]+)/, path()),
    isAct = (c: string, a = chatId()): boolean => !c || (a ? c === a : path() !== '/'),
    qAct = (r: QEntry): boolean => isAct(r[2]),
    bgMode = (): boolean => doc.hidden || !focused,
    busy = (t = now()): boolean => t - lastIn < 48 || (ptrDown && t - lastIn < 1500),
    addB = (dt: number, fromMsg?: boolean): void => {
      if (dt > 0) {
        frameSpent += dt;
        if (fromMsg && frameSpent >= 6) ((lastOver = now()), (yieldRaf = true));
        bRaf ||= rAF(() => (bRaf = frameSpent = 0));
      }
    },
    arm = (): void => {
      if (routeCid && !q.some((r) => r[2] === routeCid)) routeCid = '';
      const bg = bgMode(),
        old = !dead && !bg && q.find(qAct);
      if (!old) sRaf = clrRaf(sRaf);
      else
        sRaf ||= rAF(() => {
          sRaf = 0;
          const cur = !dead && !bgMode() && q.find(qAct);
          if (!cur) return arm();
          const t = now(),
            over = yieldRaf && t - lastOver < 3,
            hit = !!routeCid && q.some((r) => r[2] === routeCid),
            holdBusy = busy(t) && !hit;
          if ((holdBusy || over) && t - cur[6] < 48) {
            if (over) yieldRaf = false;
            arm();
          } else {
            yieldRaf = false;
            routeCid = '';
            drain(qAct, 6, true);
          }
        });
      if (!dead && q.length && (bg || !q.every(qAct)))
        bgTm ||= sTm(() => {
          bgTm = 0;
          const t = now();
          if (!bgMode() && (busy(t) || t - lastUp < 160 || frameSpent >= 6 || (yieldRaf && t - lastOver < 3)) && t - q[0]![6] < 3000) arm();
          else drain(() => true, 6, !bgMode());
        }, 180);
      else bgTm = clrTm(bgTm);
    },
    drain = (ok: (it: QEntry) => boolean, ms: number, trk?: boolean, drop?: boolean): void => {
      let spent = 0;
      for (let i = 0; i < q.length; ) {
        const it = q[i]!;
        if (!ok(it)) i++;
        else {
          q.splice(i, 1);
          if (!drop) {
            const t0 = now();
            let ev = it[3];
            if (it[5]) {
              const data = JSON.stringify(it[4]),
                ME = win.MessageEvent;
              ev = isFn(ME) ? new ME(MSG, { data, origin: ev.origin, lastEventId: ev.lastEventId }) : ({ ...ev, data } as MessageEvent);
            }
            disp(it[0], ev);
            const dt = now() - t0;
            spent += dt;
            if (trk) addB(dt);
            if ((trk ? frameSpent : spent) >= ms) break;
          }
        }
      }
      arm();
    },
    flushNow = (cid?: string, ms = 1e9, trk?: boolean): void => drain((it) => !isDef(cid) || it[2] === cid, ms, trk),
    drainH = (f: 0 | 1): void => {
      hId[f] = 0;
      const lq = hQ[f],
        t0 = now();
      for (const [fn, ev] of lq) {
        lq.delete(fn);
        fire(win, fn, ev);
        if (now() - t0 >= 6) break;
      }
      if (lq.size) armH(f, 16);
    },
    [origAdd, origRem] = ([ADD, REM] as const).map((k, rem) => {
      const base = patch(
        EventTarget.prototype,
        k,
        function (
          this: EventTarget,
          type: string,
          fn: (EventListener & EventListenerObject) | null,
          opts?: boolean & AddEventListenerOptions,
        ) {
          const sm = type === MSG && (this as unknown as Record<symbol, SubMap | undefined>)[WS_S];
          if (sm) {
            if (fn) {
              if (rem) (sm.delete(fn), base.call(this, type, fn, opts));
              else {
                const sig = opts?.signal;
                if (!sig?.aborted && !sm.has(fn)) (sm.set(fn, !!opts?.once), sig && base.call(sig, 'abort', () => sm.delete(fn), ONCE));
              }
            }
            return;
          }
          let w: EventListener | undefined;
          if (this === (win as unknown) && (type === FOC || type === BLR) && isFn(fn) && opts !== true && !opts?.capture) {
            const f: 0 | 1 = type === FOC ? 1 : 0,
              live = hLive[f],
              lq = hQ[f];
            if (rem) {
              w = live.get(fn);
              live.delete(fn);
              lq.delete(fn);
              if (!lq.size) clrH(f);
            } else if (!(fn as unknown as Record<symbol, unknown>)[FE] && !opts?.once && !opts?.signal) {
              w = live.get(fn);
              if (!w)
                live.set(
                  fn,
                  (w = (ev) => {
                    if (!active || inSynth) (lq.delete(fn), fn.call(win, ev));
                    else (lq.set(fn, ev), f && st[5]++, armH(f));
                  }),
                );
            }
          }
          base.call(this, type, w ?? fn, opts);
        } as EventTarget['addEventListener'],
      ) as unknown as AnyListenerFn;
      return base;
    }) as [AnyListenerFn, AnyListenerFn],
    OrigWS = win[WS],
    checkRoute = (): void => {
      const p = path();
      if (p !== curPath) {
        curPath = p;
        const id = chatId();
        routeCid = id && q.some((r) => r[2] === id) ? id : '';
        arm();
      }
    },
    lateGate = (ev: Event): boolean => {
      const sip = ev.stopImmediatePropagation;
      return lateAttach && active && ev.target === (win as unknown) && ev.isTrusted && isFn(sip) && (sip.call(ev), true);
    },
    onEv = (ev: Event): void => {
      const t = ev.type,
        c = t[0];
      if (t[2] === 'p') checkRoute();
      else if (c === 'p') {
        ptrDown = t[7] === 'd';
        if (ptrDown) lastIn = now();
        else if (t[7] === 'u') lastUp = now();
      } else if (c === 'v') {
        focused = docFoc();
        if (focused) arm();
        else ptrDown = false;
      } else if (c === 'f' || c === 'b') {
        if (ev.target && ev.target !== (win as unknown)) return;
        const f = c === 'f';
        if ((focused = f)) (clrH(0), arm());
        else ((ptrDown = false), (st[6] += hQ[1].size), clrH(1));
        if (lateGate(ev)) {
          if (f) {
            if (lateBlurTm) lateBlurTm = clrTm(lateBlurTm);
            else (st[5]++, (lateFocRaf ||= rAF(() => ((lateFocRaf = 0), !dead && docFoc() && synth(FOC)))));
          } else if (lateFocRaf) (lateFocRaf = clrRaf(lateFocRaf), st[6]++);
          else lateBlurTm ||= sTm(() => ((lateBlurTm = 0), !dead && synth(BLR)), 24);
        }
      } else lastIn = now();
    },
    bind = (fn: AnyListenerFn): void => {
      const opt = { capture: true, passive: true };
      for (const k of sp('keydown wheel scroll 7down 7up 7cancel focus blur popstate')) fn.call(win, k, onEv, opt);
      fn.call(doc, 'visibilitychange', onEv, opt);
    },
    handle: InternalHandle = {
      _v: ACCEL_VER,
      [SE]: (next) => {
        if (!dead) {
          if (active && !next) flushNow();
          active = !!next;
        }
      },
      flushNow,
      _drop: (sock, sid) => drain((it) => it[0] === sock && (!isDef(sid) || it[1] === sid), 1e9, false, true),
      _msg: (sock, ev) => {
        st[1]++;
        const g = sock._g,
          cMap = (sock._c ??= new Map<string, string>()),
          raw = ev.data,
          rawLen = isStr(raw) ? raw.length : 0,
          m = active ? peekMsg(raw, sock._a ? g : undefined) : null,
          sid = m?.[0] ?? '',
          tp = m?.[1] ?? '',
          ts = now(),
          same = (it: QEntry): boolean => it[0] === sock && it[1] === sid,
          enq = (c: string): void => (q.push([sock, sid, c, ev, m![4], false, ts, rawLen]), arm()),
          pass = (byp?: boolean): void => {
            if (byp) st[4]++;
            disp(sock, ev);
            if (active) addB(now() - ts, true);
          };
        let kind = sid ? g.get(sid) : undefined;
        if (sock._a && !isDef(kind) && tp === 'data' && m?.[3]) kind = setM(g, sid, 2);
        if (!m || !kind || tp !== 'data') {
          if (tp === 'end') (g.delete(sid), cMap.delete(sid));
          if (!kind && active && m && (tp === 'data' || tp === 'end') && (q.some(same) || (!bgMode() && (busy(ts) || frameSpent >= 6))))
            return (st[2]++, enq(''));
          if (sid) drain(same, 1e9);
          return pass(true);
        }
        const cid = m[2] || cMap.get(sid) || '';
        if (cid) {
          setM(cMap, sid, cid);
          for (let i = 0; i < q.length; i++) if (same(q[i]!) && !q[i]![2]) q[i]![2] = cid;
        }
        if (isAct(cid) && !bgMode() && !busy(ts) && !q.length && frameSpent < 6) return pass();
        st[2]++;
        if (kind > 1 && isStr(raw) && rawLen <= 65536) {
          for (let i = q.length; i--; ) {
            const last = q[i]!;
            if (same(last)) {
              if (last[7] + rawLen <= 131072 && isStr(last[3].data) && last[3].data.length <= 65536) {
                try {
                  const lo = (last[4] ??= jParse(last[3].data) as PlainObj),
                    no = (m[4] ??= jParse(raw) as PlainObj);
                  if (isObj(lo[PAY]) && isObj(no[PAY]) && coalesce(lo[PAY], no[PAY])) {
                    last[5] = true;
                    last[2] ||= cid;
                    last[7] += rawLen;
                    st[3]++;
                    return arm();
                  }
                } catch {}
              }
              break;
            }
          }
        }
        enq(cid);
      },
      getStats: () => {
        const r: PlainObj = { enabled: active };
        sp('socketsWrapped 4Seen 4Deferred 4Coalesced 4Bypassed focusDeferred focusCancelledOnBlur').forEach((k, i) => (r[k] = st[i]));
        return r as unknown as HostAccelStats;
      },
      destroy() {
        if (dead) return;
        dead = true;
        active = false;
        drain((it) => it[0][RS] === 1, 1e9);
        q.length = 0;
        clrRaf(bRaf);
        clrRaf(lateFocRaf);
        clrTm(lateBlurTm);
        ([BLR, FOC] as const).forEach((t, f) => (clrH(f as 0 | 1), hLive[f]!.forEach((w, l) => (origRem.call(win, t, w), origAdd.call(win, t, l))), hLive[f]!.clear()));
        bind(origRem);
        restores.forEach((fn) => fn());
        if (win[HG] === handle) delete win[HG];
      },
    };

  if (isFn(OrigWS)) {
    const wsP = OrigWS.prototype,
      defP = Object.defineProperty,
      omD = Object.getOwnPropertyDescriptor(wsP, OM),
      omGet = omD?.get,
      omSet = omD?.set,
      initSock = (s: AccelSocket, adopt?: boolean): AccelSocket => {
        if (WS_S in s) return s;
        const ex = adopt ? omGet?.call(s) : null,
          sm: SubMap = new Map(),
          g = new Map<string, GVal>(),
          onMsg = ((ev: MessageEvent): void => ((win[HG] as InternalHandle | undefined)?._msg ?? disp)(s, ev)) as EventListener,
          unadopt = (): void => {
            if (s._a) {
              s._a = false;
              subEnd(origRem);
              omSet?.call(s, s._m as WebSocket['onmessage']);
              sm.forEach((o, f) => origAdd.call(s, MSG, f, o ? ONCE : undefined));
              delete s[WS_S];
            }
          },
          onEnd = (ev: Event): void => {
            g.clear();
            s._c?.clear();
            (win[HG] as InternalHandle | undefined)?._drop?.(s);
            if (ev.type === CL) unadopt();
          },
          subEnd = (fn: AnyListenerFn): void => (fn.call(s, CL, onEnd), fn.call(s, 'error', onEnd));
        s[WS_S] = sm;
        s._a = !!adopt;
        s._g = g;
        s._m = isFn(ex) ? (ex as unknown as EventListener) : null;
        st[0]++;
        if (s._a) {
          restores.push(unadopt);
          omSet?.call(s, onMsg as unknown as WebSocket['onmessage']);
        } else origAdd.call(s, MSG, onMsg);
        subEnd(origAdd);
        return s;
      },
      origSend = patch(wsP, 'send', function (this: WebSocket, data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
        const s = WS_S in this ? (this as AccelSocket) : initSock(this as AccelSocket, true),
          m = parseMsg(data),
          g = s._g;
        if (m) {
          const sid = m[SID] as string,
            pr = m.procedure;
          if (m.type === 'start') (s._c?.delete(sid), setM(g, sid, m.stream === true && isStr(pr) ? (pr.includes(SASU) ? 2 : 1) : 0));
          else if (m.type === 'cancel') {
            g.delete(sid);
            s._c?.delete(sid);
            (win[HG] as InternalHandle | undefined)?._drop?.(s, sid);
          }
        }
        origSend.call(this, data);
      }),
      omP: PropertyDescriptor = {
        ...omD,
        configurable: true,
        get(this: WebSocket): WebSocket['onmessage'] {
          return WS_S in this ? ((this as AccelSocket)._m as WebSocket['onmessage']) : (omGet?.call(this) ?? null);
        },
        set(this: WebSocket, v: WebSocket['onmessage']) {
          if (WS_S in this) (this as AccelSocket)._m = isFn(v) ? (v as unknown as EventListener) : null;
          else omSet?.call(this, v);
        },
      };

    if (omD?.configurable) {
      defP(wsP, OM, omP);
      restores.push(() => defP(wsP, OM, omD));
    }

    class StreamWS extends OrigWS {
      constructor(...args: ConstructorParameters<typeof WebSocket>) {
        super(...args);
        initSock(this as unknown as AccelSocket);
      }
    }
    defP(StreamWS.prototype, OM, omP);
    patch(win, WS, StreamWS);
  }

  bind(origAdd);
  for (const k of sp('push8 replace8') as Array<'pushState' | 'replaceState'>) {
    const base = patch(history, k, function (this: History, ...args) {
      base.apply(this, args);
      checkRoute();
    });
  }

  return (win[HG] = handle);
}
