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

export const HOST_ACCEL_GLOBAL = '__slateV2HostAccel';
export const SLATE_FOCUS_EXEMPT = Symbol.for('slate.v2.focusExempt');

type PlainObj = Record<string, unknown>;
type AnyFn = (this: unknown, ...a: never[]) => unknown;
type SubMap = Map<EventListenerOrEventListenerObject, boolean>;
type AnyListenerFn = (
  this: EventTarget,
  type: string,
  fn: EventListenerOrEventListenerObject | null,
  opts?: boolean | EventListenerOptions | AddEventListenerOptions,
) => void;

const HG = HOST_ACCEL_GLOBAL,
  WS_S = Symbol.for('slate.v2.ws'),
  DICT = 'Update Status Metadata trajectory Summary executor EventListener pointer State lastStep'.split(' '),
  sp = (s: string): string[] => s.replace(/\d/g, (i) => DICT[+i]!).split(' '),
  [UPD, MTU, LST, SASU, ADD, REM] = sp('0 mainTrajectory0 9Type StreamAgent80s add6 remove6') as [
    string,
    string,
    string,
    string,
    'addEventListener',
    'removeEventListener',
  ],
  MSG = 'message',
  SID = 'streamId',
  CID = 'conversationId',
  CI = 'compactionInfo',
  TL = 'totalLength',
  IX = 'indices',
  PB = 'pageBounds',
  FOC = 'focus',
  UNSPEC = 'CORTEX_STEP_TYPE_UNSPECIFIED',
  UNCOND = sp('status executable1 5Loop1 fullyIdle activeHook execution1 openElsewhere stepHooks'),
  GUARDED = sp('creditUsage4 contextWindowUsage 52 cost4 accumulatedSections0'),
  TOP_K = sp('turns artifactSnapshots 3FileDiffs backgroundTasks pendingAgentMessages'),
  TRAJ_K = sp('steps generator2s 52s'),
  TRAJ_G = sp('3Type metadata 9Error'),
  uMap = (a: string[]): string[] => a.map((k) => k + UPD),
  ALLOW_U = new Set([CID, 'trajectoryId', CI, MTU, ...UNCOND, ...GUARDED, ...uMap(TOP_K)]),
  ALLOW_M = new Set([LST, ...sp('parentReferences battleModeInfos0'), ...TRAJ_G, ...uMap(TRAJ_K)]),
  isArr = Array.isArray,
  isDef = <T>(v: T | undefined): v is T => v !== undefined,
  isStr = (v: unknown): v is string => typeof v === 'string',
  isFn = (v: unknown): v is AnyFn => typeof v === 'function',
  isObj = (v: unknown): v is PlainObj => !!v && typeof v === 'object' && !isArr(v),
  isUint = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0,
  keysOk = (o: PlainObj, s: Set<string>): boolean => Object.keys(o).every((k) => s.has(k)),
  copyKeys = (dst: PlainObj, src: PlainObj, ks: string[], del?: boolean): void => {
    for (const k of ks) {
      if (isDef(src[k])) dst[k] = src[k];
      else if (del) delete dst[k];
    }
  },
  stepIdx = (dst: PlainObj, p: PlainObj | undefined, n: PlainObj, ks: string[]): boolean =>
    ks.every((ik) => {
      const uk = ik + UPD,
        ps = p?.[uk],
        ns = n[uk];
      if (!isDef(ns)) return true;
      if (!isDef(ps)) return isObj(ns) && ((dst[uk] = ns), true);
      if (!isObj(ps) || !isObj(ns)) return false;
      const m = new Map<number, unknown>(),
        turns = ik === 'turns',
        nTl = isDef(ns[TL]) ? ns[TL] : 0;
      if (
        !isUint(nTl) ||
        ![ps, ns].every((s) => {
          const arr = isDef(s[ik]) ? s[ik] : [],
            ix = isDef(s[IX]) ? s[IX] : [],
            tl = isDef(s[TL]) ? s[TL] : 0;
          return (
            isArr(arr) &&
            isUint(tl) &&
            (turns || (isArr(ix) && ix.length === arr.length)) &&
            arr.every((it, i) => {
              const idx = turns ? isObj(it) && (it.index ?? 0) : (ix as unknown[])[i];
              return isUint(idx) && (idx < (nTl as number) && m.set(idx, it), true);
            })
          );
        })
      )
        return false;
      const a = ps[PB],
        b = ns[PB];
      if (a !== b) {
        if ((isDef(a) && !isObj(a)) || (isDef(b) && !isObj(b))) return false;
        const sa = (a || {}) as PlainObj,
          sb = (b || {}) as PlainObj;
        if ((sa.startIndex ?? 0) !== (sb.startIndex ?? 0) || sa.endIndexExclusive !== sb.endIndexExclusive) return false;
      }
      const indices = [...m.keys()].sort((x, y) => x - y);
      return (dst[uk] = { ...ns, [TL]: nTl, ...(turns ? null : { [IX]: indices }), [ik]: indices.map((k) => m.get(k)) }), true;
    }),
  coalesce = (prevPayload: Record<string, unknown>, nextPayload: Record<string, unknown>): boolean => {
    const pU = isObj(prevPayload) && prevPayload.update,
      nU = isObj(nextPayload) && nextPayload.update;
    if (
      !isObj(pU) ||
      !isObj(nU) ||
      !keysOk(nU, ALLOW_U) ||
      !isStr(pU[CID]) ||
      pU[CID] !== nU[CID] ||
      pU.trajectoryId !== nU.trajectoryId
    )
      return false;

    const patch: PlainObj = {},
      pM = pU[MTU],
      nM = nU[MTU];
    if ((isDef(pM) && !isObj(pM)) || !stepIdx(patch, pU, nU, TOP_K)) return false;
    if (isDef(nM)) {
      if (!isObj(nM)) return false;
      const pr = nM.parentReferences ?? [],
        m: PlainObj = { ...((pM || nM) as PlainObj) };
      if (!isArr(pr) || pr.length || !keysOk(nM, ALLOW_M) || isDef(nM.battleModeInfosUpdate) || !stepIdx(m, pM, nM, TRAJ_K))
        return false;
      if (pM) {
        copyKeys(m, nM, TRAJ_G);
        const lst = nM[LST];
        if (lst && lst !== UNSPEC) m[LST] = lst;
        else if (isDef(nM.stepsUpdate) && m[LST] && m[LST] !== UNSPEC) return false;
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
  parseMsg = (d: unknown): (PlainObj & { streamId: string }) | null => {
    try {
      const m = isStr(d) && d[0] === '{' && d.includes(`"${SID}"`) && (JSON.parse(d) as PlainObj);
      return m && isStr(m[SID]) ? (m as PlainObj & { streamId: string }) : null;
    } catch {
      return null;
    }
  };

export { coalesce as tryCoalesceAgentStatePayload };

interface AccelSocket extends WebSocket {
  _e(ev: MessageEvent): void;
  _g: Map<string, 1 | 2>;
}
interface InternalHandle extends HostAccelHandle {
  _msg(sock: AccelSocket, ev: MessageEvent): void;
  _drop(sock: AccelSocket, sid?: string): void;
  _flushSock(sock: AccelSocket, sid: string): void;
}
type QEntry = [AccelSocket, string, string, MessageEvent, PlainObj, boolean, number];

export function installHostAccel(enabled = true): HostAccelHandle {
  const win = window as unknown as Window & typeof globalThis & PlainObj,
    doc = document,
    hist = history,
    prev = win[HG] as Partial<HostAccelHandle> | undefined;
  if (prev?.setEnabled) return (prev.setEnabled(enabled), prev as HostAccelHandle);
  try {
    prev?.destroy?.();
  } catch {}

  const now = (): number => performance.now(),
    rAF = (cb: FrameRequestCallback): number => requestAnimationFrame(cb),
    clrRaf = (id: number): number => (id && cancelAnimationFrame(id), 0),
    docFoc = (): boolean => !doc.hidden && (doc.hasFocus?.() ?? true);

  let active = !!enabled,
    dead = false,
    curPath = location.pathname,
    lastIn = -1e9,
    ptrDown = false,
    focused = docFoc(),
    frameSpent = 0,
    bRaf = 0,
    fRaf = 0,
    sRaf = 0,
    bgTm = 0,
    nSock = 0,
    nSeen = 0,
    nDef = 0,
    nCoal = 0,
    nByp = 0,
    nFoc = 0,
    nFocC = 0;

  const restores: Array<() => void> = [],
    patch = <T extends object, K extends keyof T>(o: T, k: K, v: T[K]): T[K] => {
      const orig = o[k];
      o[k] = v;
      restores.push(() => {
        if (o[k] === v) o[k] = orig;
      });
      return orig;
    },
    q: QEntry[] = [],
    focusQ = new Map<EventListener, Event>(),
    focusLive = new Map<EventListener, EventListener>(),
    chatId = (): string => /^\/c\/([^/?#]+)/.exec(location.pathname)?.[1] ?? '',
    isAct = (c: string, a = chatId()): boolean => !c || (a ? c === a : location.pathname !== '/'),
    qAct = (r: QEntry): boolean => isAct(r[2]),
    bgMode = (): boolean => doc.hidden || !focused,
    busy = (t = now()): boolean => t - lastIn < 48 || (ptrDown && t - lastIn < 1500),
    addB = (dt: number): void => {
      if (dt > 0) {
        frameSpent += dt;
        bRaf ||= rAF(() => (bRaf = frameSpent = 0));
      }
    },
    arm = (): void => {
      const bg = bgMode(),
        old = !dead && !bg && q.find(qAct);
      if (!old) sRaf = clrRaf(sRaf);
      else
        sRaf ||= rAF(() => {
          sRaf = 0;
          const t = now();
          if (busy(t) && t - old[6] < 48) arm();
          else drain(qAct, 6, true);
        });
      if (!dead && q.length && (bg || !q.every(qAct)))
        bgTm ||= win.setTimeout(() => ((bgTm = 0), drain(() => true, 8, !bgMode())), 180);
      else if (bgTm) bgTm = (clearTimeout(bgTm), 0);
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
              const data = JSON.stringify(it[4]);
              ev = isFn(win.MessageEvent)
                ? new win.MessageEvent(MSG, { data, origin: ev.origin, lastEventId: ev.lastEventId })
                : ({ ...ev, data } as MessageEvent);
            }
            it[0]._e(ev);
            const dt = now() - t0;
            spent += dt;
            if (trk) addB(dt);
            if ((trk ? frameSpent : spent) >= ms) break;
          }
        }
      }
      arm();
    },
    flushNow = (cid?: string): void => drain((it) => !isDef(cid) || it[2] === cid, 1e9),
    drainFocus = (): void => {
      fRaf = 0;
      const t0 = now();
      for (const [fn, ev] of focusQ) {
        focusQ.delete(fn);
        try {
          fn.call(win, ev);
        } catch {}
        if (now() - t0 >= 6) break;
      }
      if (focusQ.size) fRaf = rAF(drainFocus);
    },
    etP = EventTarget.prototype,
    [origAdd, origRem] = ([ADD, REM] as const).map((k, rem) => {
      const base = patch(etP, k, function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
        const ao = opts as AddEventListenerOptions | undefined,
          sm = type === MSG && (this as unknown as Record<symbol, SubMap | undefined>)[WS_S];
        if (sm) {
          if (!fn) return;
          if (rem) return void sm.delete(fn);
          const sig = ao?.signal;
          if (!sig?.aborted && !sm.has(fn)) {
            sm.set(fn, !!ao?.once);
            if (sig) base.call(sig, 'abort', () => sm.delete(fn), { once: true } as AddEventListenerOptions);
          }
          return;
        }
        let w: EventListener | undefined;
        if (this === (win as unknown) && type === FOC && isFn(fn) && opts !== true && !ao?.capture) {
          const l = fn as EventListener;
          if (rem) {
            w = focusLive.get(l);
            focusLive.delete(l);
            focusQ.delete(l);
            if (!focusQ.size) fRaf = clrRaf(fRaf);
          } else if (!(l as unknown as Record<symbol, unknown>)[SLATE_FOCUS_EXEMPT] && !ao?.once && !ao?.signal) {
            w = focusLive.get(l);
            if (!w) {
              focusLive.set(
                l,
                (w = (ev) => {
                  if (!active) l.call(win, ev);
                  else {
                    focusQ.set(l, ev);
                    nFoc++;
                    fRaf ||= rAF(drainFocus);
                  }
                }),
              );
            }
          }
        }
        base.call(this, type, w ?? fn, opts);
      }) as unknown as AnyListenerFn;
      return base;
    }) as [AnyListenerFn, AnyListenerFn],
    OrigWS = win.WebSocket,
    checkRoute = (): void => {
      if (location.pathname !== curPath) {
        curPath = location.pathname;
        const id = chatId();
        if (id) drain((it) => it[2] === id, 8, true);
        else arm();
      }
    },
    onEv = (ev: Event): void => {
      const t = ev.type;
      if (t[2] === 'p') checkRoute();
      else if (t[0] === 'p') {
        ptrDown = t[7] === 'd';
        if (ptrDown) lastIn = now();
      } else if (t[0] === 'f' || t[0] === 'v') {
        focused = t[0] === 'f' || docFoc();
        if (focused) arm();
        else ptrDown = false;
      } else if (t[0] === 'b') {
        focused = ptrDown = false;
        nFocC += focusQ.size;
        focusQ.clear();
        fRaf = clrRaf(fRaf);
      } else lastIn = now();
    },
    bind = (fn: AnyListenerFn): void => {
      const opt = { capture: true, passive: true };
      for (const k of sp('keydown wheel scroll 7down 7up 7cancel focus blur popstate')) fn.call(win, k, onEv, opt);
      fn.call(doc, 'visibilitychange', onEv, opt);
    },
    handle: InternalHandle = {
      setEnabled: (next) => {
        if (!dead) {
          if (active && !next) flushNow();
          active = !!next;
        }
      },
      flushNow,
      _drop(sock, sid) {
        drain((it) => it[0] === sock && (!isDef(sid) || it[1] === sid), 1e9, false, true);
      },
      _flushSock(sock, sid) {
        drain((it) => it[0] === sock && it[1] === sid, 1e9);
      },
      _msg(sock, ev) {
        nSeen++;
        const g = sock._g,
          m = active ? parseMsg(ev.data) : null,
          sid = m?.[SID] ?? '',
          kind = sid && g.get(sid),
          ts = now();
        if (!m || !kind || m.type !== 'data') {
          if (kind) {
            handle._flushSock(sock, sid);
            if (m?.type === 'end') g.delete(sid);
          } else if (
            active &&
            m &&
            (m.type === 'data' || m.type === 'end') &&
            !bgMode() &&
            (frameSpent >= 6 || q.some((it) => it[0] === sock && it[1] === sid))
          ) {
            nDef++;
            q.push([sock, sid, '', ev, m, false, ts]);
            return arm();
          }
          nByp++;
          sock._e(ev);
          if (active) addB(now() - ts);
          return;
        }
        const pay = m.payload as PlainObj,
          cidRaw = (pay as { update?: PlainObj })?.update?.[CID],
          cid = isStr(cidRaw) ? cidRaw : '';
        if (isAct(cid) && !bgMode() && !busy(ts) && !q.length && frameSpent < 6) {
          sock._e(ev);
          return addB(now() - ts);
        }
        nDef++;
        if (kind > 1) {
          for (let i = q.length; i--; ) {
            const last = q[i]!;
            if (last[0] === sock && last[1] === sid) {
              if (coalesce(last[4].payload as PlainObj, pay)) {
                last[5] = true;
                last[2] ||= cid;
                nCoal++;
                return arm();
              }
              break;
            }
          }
        }
        q.push([sock, sid, cid, ev, m, false, ts]);
        arm();
      },
      getStats: () => ({
        enabled: active,
        socketsWrapped: nSock,
        wsFramesSeen: nSeen,
        wsFramesDeferred: nDef,
        wsFramesCoalesced: nCoal,
        wsFramesBypassed: nByp,
        focusDeferred: nFoc,
        focusCancelledOnBlur: nFocC,
      }),
      destroy() {
        if (dead) return;
        dead = true;
        active = false;
        drain((it) => it[0].readyState === 1, 1e9);
        q.length = 0;
        arm();
        focusQ.clear();
        fRaf = clrRaf(fRaf);
        bRaf = clrRaf(bRaf);
        frameSpent = 0;
        for (const [l, w] of focusLive) {
          origRem.call(win, FOC, w);
          origAdd.call(win, FOC, l);
        }
        focusLive.clear();
        bind(origRem);
        restores.forEach((fn) => fn());
        if (win[HG] === handle) delete win[HG];
      },
    };

  if (isFn(OrigWS)) {
    const fire = (sock: WebSocket, fn: EventListenerOrEventListenerObject, ev: MessageEvent): void => {
        try {
          if (isFn(fn)) fn.call(sock, ev);
          else fn.handleEvent(ev);
        } catch {}
      },
      rt = (): InternalHandle | undefined => win[HG] as InternalHandle | undefined;
    class StreamWS extends OrigWS implements AccelSocket {
      [WS_S]: SubMap = new Map();
      _m: EventListener | null = null;
      _g = new Map<string, 1 | 2>();

      override get onmessage(): WebSocket['onmessage'] {
        return this._m as WebSocket['onmessage'];
      }
      override set onmessage(v: WebSocket['onmessage']) {
        this._m = isFn(v) ? (v as unknown as EventListener) : null;
      }

      _e(ev: MessageEvent): void {
        if (this._m) fire(this, this._m, ev);
        const sm = this[WS_S];
        for (const [f, o] of [...sm]) {
          if (!sm.has(f)) continue;
          if (o) sm.delete(f);
          fire(this, f, ev);
        }
      }

      override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
        const m = parseMsg(data),
          g = this._g;
        if (m) {
          const sid = m[SID];
          if (m.type === 'start' && m.stream === true && isStr(m.procedure)) {
            if (!g.delete(sid) && g.size > 511) g.delete(g.keys().next().value!);
            g.set(sid, m.procedure.includes(SASU) ? 2 : 1);
          } else if (m.type === 'cancel') {
            g.delete(sid);
            rt()?._drop?.(this, sid);
          }
        }
        super.send(data);
      }

      constructor(...args: ConstructorParameters<typeof WebSocket>) {
        super(...args);
        nSock++;
        const g = this._g,
          onClose = (): void => {
            g.clear();
            rt()?._drop?.(this);
          };
        origAdd.call(this, MSG, ((ev: MessageEvent): void => {
          const h = rt();
          if (h?._msg) h._msg(this, ev);
          else this._e(ev);
        }) as EventListener);
        origAdd.call(this, 'close', onClose);
        origAdd.call(this, 'error', onClose);
      }
    }
    patch(win, 'WebSocket', StreamWS);
  }

  bind(origAdd);
  for (const k of sp('push8 replace8') as Array<'pushState' | 'replaceState'>) {
    const base = patch(hist, k, function (this: History, ...args) {
      base.apply(this, args);
      checkRoute();
    });
  }

  return (win[HG] = handle);
}
