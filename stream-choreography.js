// Obsidian Prism — Route Choreography, Thinking Sparks, Auto-Unfold & Lens Module (stream-choreography.js)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!G) return;

  const SIDEBAR_RUN_HOLD_MS = 450;
  const STOP_TID_RE = /(?:^|[^a-z])(?:stop|cancel|abort)(?:[^a-z]|$)/i;
  const STOP_CAMEL_RE = /(?:^|[^a-zA-Z])(?:stop|cancel|abort)(?=[A-Z])|(?:Stop|Cancel|Abort)(?:[A-Z0-9_-]|$)/;
  const STOP_LABEL_RE = /(?:^|\b)(?:stop|cancel|abort)(?:\b|$)|停止|取消|中止/i;
  const NON_STOP_RE =
    /取消置顶|取消固定|取消收藏|unpin|\b(?:pin|menu|more|options|delete|trash|archive|rename|close|dismiss)\b|置顶|固定|更多|菜单|选项|删除|归档|重命名/i;
  const K_PE = 'parentElement';
  const K_CL = 'classList';
  const K_IC = 'isConnected';

  const tagOf = (n) => String(n?.tagName || '').toUpperCase();
  const peOf = (n) => n?.[K_PE] || null;
  const clHas = (e, c) => Boolean(e?.[K_CL]?.contains?.(c));
  const clRm = (e, c) => e?.[K_CL]?.remove?.(c);
  const isConn = (e) => !!(e && e[K_IC] !== false);
  const ga = (e, k) => e?.getAttribute?.(k);
  const sa = (e, k, v) => e?.setAttribute?.(k, v);
  const ra = (e, k) => e?.removeAttribute?.(k);
  const ha = (e, k) => Boolean(e?.hasAttribute?.(k));
  const qs = (e, s) => e?.querySelector?.(s) || null;
  const qsa = (e, s) => e?.querySelectorAll?.(s) || [];
  const closestOf = (e, s) => e?.closest?.(s) || null;
  const rectOf = (e) => (typeof e?.getBoundingClientRect === 'function' ? e.getBoundingClientRect() : null);
  const setProp = (e, k, v) => e?.style?.setProperty?.(k, v);
  const docOf = () => (typeof document !== 'undefined' ? document : null);
  const nowOf = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
  const rAF = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : 0);
  const cAF = (id) => {
    if (id && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  };
  const ST = (fn, ms) => setTimeout(fn, ms);
  const CT = (id) => clearTimeout(id), isFin = Number.isFinite;

  const createStreamChoreographyController = ({
    isDestroyed,
    isMotionStandardOrUltra,
    isConvRunning,
    setAttrIfChanged,
    runGuardedMut,
    cloneCachedSvgElement,
    buildBrandMarkSvg,
    notifyMascot,
    onAsyncUnfold,
  }) => {
    let hydrateRaf = 0;
    let sparkQueue = [];
    let unfoldQueue = [];
    let queuedSet = new WeakSet();
    let unfoldTimer = 0;
    let unfoldNextRaf = 0;
    let convEntryTimer = 0;
    let convEntryRaf = 0;
    let convEntrySeq = 0;
    const transientTimers = new Set();

    const heroState = {
      routeInitialized: false,
      wasInHome: false,
      wasInFormalConv: false,
      lastModelSig: null,
      pendingModelShiftNotify: false,
      lastTriggerOrigin: null,
      lastGroupPress: null,
    };
    let suppressEntryMotionUntil = 0;
    let runInit = false;
    let wasRunning = false;
    let runStartAt = 0;
    let lastVialHighNotifyAt = -600000;
    let sbInit = false;
    let sbIndex = -1;
    let sbCid = '';
    const runningCidMap = new Map();
    const runningRowMap = new WeakMap();
    let runHoldTimer = 0;

    const seenHeaders = new WeakSet();
    const seenOverlays = new WeakSet();
    const doneSparkCache = new WeakMap();
    let sparkScopeCache = new WeakMap();
    let rowStatusCache = new WeakMap();
    let cachedSidebarEl = null;

    const childCountOf = (e) => (typeof e?.childElementCount === 'number' ? e.childElementCount : e?.children?.length ?? -1);
    const firstChildEl = (e) => e?.firstElementChild ?? e?.children?.[0] ?? null;
    const lastChildEl = (e) => e?.lastElementChild ?? (e?.children?.length ? e.children[e.children.length - 1] : null);
    const getSidebarContainer = () => {
      const d = docOf();
      if (!d) return null;
      if (cachedSidebarEl && isConn(cachedSidebarEl)) return cachedSidebarEl;
      cachedSidebarEl = qs(d, '[data-testid="conversation-list-sidebar"]');
      return cachedSidebarEl;
    };

    const scheduleTransient = (fn, ms) => {
      const id = ST(() => {
        transientTimers.delete(id);
        if (!isDestroyed()) {
          try {
            fn();
          } catch {}
        }
      }, ms);
      transientTimers.add(id);
      return id;
    };

    const clearTransientTimers = () => {
      convEntrySeq++;
      if (convEntryTimer) {
        CT(convEntryTimer);
        convEntryTimer = 0;
      }
      if (convEntryRaf) {
        cAF(convEntryRaf);
        convEntryRaf = 0;
      }
      if (runHoldTimer) {
        CT(runHoldTimer);
        runHoldTimer = 0;
      }
      runningCidMap.clear();
      for (const id of transientTimers) CT(id);
      transientTimers.clear();
    };

    const cancelDeferredHydration = () => {
      convEntrySeq++;
      if (convEntryTimer) {
        CT(convEntryTimer);
        convEntryTimer = 0;
      }
      if (convEntryRaf) {
        cAF(convEntryRaf);
        convEntryRaf = 0;
      }
      cAF(hydrateRaf);
      hydrateRaf = 0;
      if (unfoldTimer) {
        CT(unfoldTimer);
        unfoldTimer = 0;
      }
      if (unfoldNextRaf) {
        cAF(unfoldNextRaf);
        unfoldNextRaf = 0;
      }
      sparkQueue = [];
      unfoldQueue = [];
      queuedSet = new WeakSet();
      sparkScopeCache = new WeakMap();
    };

    const applySingleSpark = (trig, brand, st) => {
      const d = docOf();
      if (!d || !isConn(trig)) return;
      if (st === 'streaming') setAttrIfChanged(trig, 'data-ag-cs-spark-streaming', '1');
      else if (ha(trig, 'data-ag-cs-spark-streaming')) ra(trig, 'data-ag-cs-spark-streaming');
      let spark = clHas(trig.firstElementChild, 'ag-cs-thinking-spark') ? trig.firstElementChild : qs(trig, '.ag-cs-thinking-spark');
      if (!spark) {
        spark = d.createElement('span');
        spark.className = 'ag-cs-thinking-spark';
        sa(spark, 'aria-hidden', 'true');
        sa(spark, 'data-ag-no-i18n', '');
        sa(spark, 'data-ag-owned', '1');
        trig.insertBefore(spark, trig.firstChild);
      }
      const isMono = ga(d.documentElement, 'data-ag-cs-accent') === 'mono';
      const mv = isMono ? '1' : '0';
      if (ga(spark, 'data-brand') !== brand || ga(spark, 'data-state') !== st || ga(spark, 'data-mono') !== mv) {
        sa(spark, 'data-brand', brand);
        sa(spark, 'data-state', st);
        sa(spark, 'data-mono', mv);
        const svgStr = buildBrandMarkSvg(brand, 13, 'auto', isMono);
        const cloned = cloneCachedSvgElement(`spark:${brand}:${mv}`, svgStr);
        if (cloned && typeof spark.replaceChildren === 'function') spark.replaceChildren(cloned);
        else spark.innerHTML = svgStr;
      }
    };

    const stepHydration = () => {
      hydrateRaf = 0;
      if (isDestroyed()) return;
      runGuardedMut(() => {
        let budget = 18;
        while (budget > 0 && sparkQueue.length > 0) {
          const it = sparkQueue.pop();
          applySingleSpark(it.trig, it.brand, it.st);
          budget--;
        }
      });
      if (sparkQueue.length > 0) hydrateRaf = rAF(stepHydration);
    };

    const STREAM_THOUGHT_RE = /(?:\.\.\.|…)\s*$|正在思考|思考中/i;
    const isStreamingThoughtTrigger = (trig, isLast) => {
      if (ga(trig, 'data-op-thought-state') === 'streaming') return true;
      if (!isLast) return false;
      return STREAM_THOUGHT_RE.test(String(trig.textContent || '').trim());
    };

    const resolveScopeBrand = (scope, primaryModelInfo, paneModelMap) => {
      const mapped = paneModelMap && typeof paneModelMap.get === 'function' ? paneModelMap.get(scope)?.brand : '';
      if (mapped) return mapped;
      const paneAttr =
        (scope && scope !== docOf() && ga(scope, 'data-ag-cs-pane-camp')) ||
        (scope && typeof scope.closest === 'function' && ga(scope.closest('[data-tiling-pane]'), 'data-ag-cs-pane-camp')) ||
        '';
      if (paneAttr) return paneAttr;
      const glyphBrand =
        scope && scope !== docOf()
          ? ga(qs(scope, '[data-testid="model-selector-trigger"] .ag-cs-model-glyph'), 'data-brand')
          : '';
      if (glyphBrand) return glyphBrand;
      return primaryModelInfo?.brand || 'gemini';
    };

    const syncThinkingSparks = (primaryModelInfo, paneModelMap = null, force = false, activeConv = null) => {
      if (force && typeof force === 'object') {
        activeConv = force;
        force = false;
      }
      const d = docOf();
      if (isDestroyed() || !d) return;
      const views = findFormalConvViews();
      let scopes = views;
      if (scopes.length === 0) {
        if (activeConv && isConn(activeConv)) {
          scopes = [activeConv];
        } else {
          const subConv = qs(d, '[data-testid="subagent-tab-conversation"]');
          if (subConv) scopes = [subConv];
          else if (qs(d, '.agy-home')) return;
          else scopes = [d];
        }
      }
      const running = Boolean(isConvRunning());
      const mv = ga(d.documentElement, 'data-ag-cs-accent') === 'mono' ? '1' : '0';
      const pending = [];
      for (let s = 0; s < scopes.length; s++) {
        const scope = scopes[s];
        const brand = resolveScopeBrand(scope, primaryModelInfo, paneModelMap);
        const cacheSig = `${brand}:${mv}`;
        const prev = sparkScopeCache.get(scope);
        const vp =
          scope === d
            ? d
            : prev?.vp && isConn(prev.vp) && scope.contains?.(prev.vp)
            ? prev.vp
            : qs(scope, '[data-testid="autoscroll-viewport"]') || scope;
        const vpInner = firstChildEl(vp) || vp;
        const vpLeaf = lastChildEl(vpInner) || vpInner;
        const scCnt = childCountOf(scope);
        const vpCnt = childCountOf(vp);
        const vpInCnt = childCountOf(vpInner);
        const vpInLast = lastChildEl(vpInner);
        const vpLfCnt = childCountOf(vpLeaf);
        const vpLfLast = lastChildEl(vpLeaf);
        if (
          !force &&
          !running &&
          prev &&
          !prev.wasRunning &&
          prev.cacheSig === cacheSig &&
          prev.lastTrigSt !== 'streaming' &&
          prev.scCnt === scCnt &&
          prev.vp === vp &&
          prev.vpCnt === vpCnt &&
          prev.vpInCnt === vpInCnt &&
          prev.vpInLast === vpInLast &&
          prev.vpLfCnt === vpLfCnt &&
          prev.vpLfLast === vpLfLast &&
          (!prev.lastTrig ||
            (isConn(prev.lastTrig) &&
              (ga(prev.lastTrig, 'data-op-thought-state') || '') === prev.lastThoughtState &&
              !STREAM_THOUGHT_RE.test(String(prev.lastTrig.textContent || '').trim())))
        ) {
          continue;
        }
        const triggers = qsa(scope, '[data-testid="thinking-collapsible-trigger"]');
        const len = triggers.length;
        let lastTrigSt = 'none';
        let lastThoughtState = '';
        const lastTrig = len > 0 ? triggers[len - 1] : null;
        for (let i = 0; i < len; i++) {
          const trig = triggers[i];
          const isLast = i === len - 1;
          const explicitStreaming = ga(trig, 'data-op-thought-state') === 'streaming';
          if (!explicitStreaming && !isLast && doneSparkCache.get(trig) === cacheSig) continue;
          const spark = clHas(trig.firstElementChild, 'ag-cs-thinking-spark') ? trig.firstElementChild : qs(trig, '.ag-cs-thinking-spark');
          if (
            !explicitStreaming &&
            !isLast &&
            spark &&
            ga(spark, 'data-state') === 'done' &&
            ga(spark, 'data-brand') === brand &&
            ga(spark, 'data-mono') === mv &&
            !ha(trig, 'data-ag-cs-spark-streaming')
          ) {
            doneSparkCache.set(trig, cacheSig);
            continue;
          }
          const st = explicitStreaming || isStreamingThoughtTrigger(trig, isLast) ? 'streaming' : 'done';
          if (isLast) {
            lastTrigSt = st;
            lastThoughtState = ga(trig, 'data-op-thought-state') || '';
          }
          if (
            spark &&
            ga(spark, 'data-brand') === brand &&
            ga(spark, 'data-state') === st &&
            ga(spark, 'data-mono') === mv &&
            (st === 'streaming') === ha(trig, 'data-ag-cs-spark-streaming')
          ) {
            if (st === 'done' && !isLast) doneSparkCache.set(trig, cacheSig);
            else doneSparkCache.delete(trig);
            continue;
          }
          if (st !== 'done') doneSparkCache.delete(trig);
          pending.push({ trig, brand, st, isLast, cacheSig });
        }
        sparkScopeCache.set(scope, {
          wasRunning: running,
          cacheSig,
          scCnt,
          vp,
          vpCnt,
          vpInCnt,
          vpInLast,
          vpLfCnt,
          vpLfLast,
          lastTrig,
          lastTrigSt,
          lastThoughtState,
        });
      }
      if (!pending.length) return;
      const runApply = (it) => {
        applySingleSpark(it.trig, it.brand, it.st);
        if (it.st === 'done' && !it.isLast) doneSparkCache.set(it.trig, it.cacheSig);
      };
      if (pending.length <= 16 || typeof requestAnimationFrame !== 'function') {
        for (let i = 0; i < pending.length; i++) runApply(pending[i]);
      } else {
        const syncStart = pending.length - 12;
        for (let i = syncStart; i < pending.length; i++) runApply(pending[i]);
        sparkQueue = pending.slice(0, syncStart);
        if (!hydrateRaf) hydrateRaf = rAF(stepHydration);
      }
    };

    const clearWorkedForAutoUnfoldAttrs = () => {
      const d = docOf();
      if (!d) return;
      for (const el of qsa(d, '[data-ag-cs-auto-unfolded]')) ra(el, 'data-ag-cs-auto-unfolded');
      for (const el of qsa(d, '[data-ag-cs-outer-open]')) ra(el, 'data-ag-cs-outer-open');
    };

    const unfoldScopeOf = (cb) => {
      const p = peOf(cb);
      if (!p) return cb;
      if (cb.nextElementSibling && clHas(cb.nextElementSibling, 'bleed-contain')) return p;
      const gp = !clHas(p, 'relative') ? peOf(p) : null;
      return gp && (clHas(gp, 'relative') || (p.nextElementSibling && clHas(p.nextElementSibling, 'bleed-contain'))) ? gp : p;
    };

    const tryClickUnfoldBtn = (cb, unfoldedNodes, seenScopes) => {
      if (!cb || !isConn(cb) || clHas(cb, 'hidden') || ga(cb, 'aria-expanded') !== 'false' || typeof cb.click !== 'function') {
        return false;
      }
      const now = Date.now();
      const st = cb.__agWfSt || (cb.__agWfSt = { n: 0, t: 0 });
      if (now - st.t > 2000) st.n = 0;
      if (st.n >= 3) return false;
      st.n += 1;
      st.t = now;
      if (typeof runGuardedMut === 'function') runGuardedMut(() => sa(cb, 'data-ag-cs-auto-unfolded', '1'));
      else sa(cb, 'data-ag-cs-auto-unfolded', '1');
      let ok = false;
      try {
        cb.click();
        ok = true;
      } catch {}
      if (!ok) return false;
      const scope = unfoldScopeOf(cb);
      if (scope && !seenScopes.has(scope)) {
        seenScopes.add(scope);
        unfoldedNodes.push(scope);
      }
      return true;
    };

    const pumpUnfoldQueue = () => {
      unfoldTimer = 0;
      if (isDestroyed() || unfoldQueue.length === 0) {
        unfoldQueue = [];
        queuedSet = new WeakSet();
        return;
      }
      let budget = 1;
      const t0 = nowOf();
      const clickedParents = [];
      const seenScopes = new Set();
      while (unfoldQueue.length > 0 && budget > 0 && nowOf() - t0 < 4) {
        const cb = unfoldQueue.pop();
        if (cb) queuedSet.delete(cb);
        if (tryClickUnfoldBtn(cb, clickedParents, seenScopes)) {
          budget--;
        }
      }
      if (clickedParents.length > 0 && !isDestroyed() && typeof onAsyncUnfold === 'function') {
        try {
          onAsyncUnfold(clickedParents, t0);
        } catch {}
      }
      if (unfoldQueue.length > 0 && !isDestroyed()) {
        if (typeof requestAnimationFrame === 'function') {
          unfoldNextRaf = rAF(() => {
            unfoldNextRaf = 0;
            if (!isDestroyed() && unfoldQueue.length > 0 && !unfoldTimer) {
              unfoldTimer = ST(pumpUnfoldQueue, 28);
            }
          });
        } else {
          unfoldTimer = ST(pumpUnfoldQueue, 28);
        }
      }
    };

    const processOuterWf = (btn, pendingClicks) => {
      if (!isConn(btn) || clHas(btn, 'hidden')) return;
      const exp = ga(btn, 'aria-expanded');
      if (exp === 'true') {
        queuedSet.delete(btn);
        if (btn.__agWfSt) btn.__agWfSt.n = 0;
        return;
      }
      if (exp === 'false') {
        if (ha(btn, 'data-ag-cs-auto-unfolded')) return;
        if (queuedSet.has(btn)) return;
        const st = btn.__agWfSt;
        if (st && st.n >= 3 && Date.now() - st.t <= 2000) return;
        if (typeof btn.click === 'function') pendingClicks.push(btn);
      }
    };

    const flushPendingUnfoldClicks = (pendingClicks) => {
      if (!pendingClicks.length) return null;
      const hasRaf = typeof requestAnimationFrame === 'function';
      const syncCap = hasRaf ? 3 : pendingClicks.length;
      const t0 = nowOf();
      let clicked = 0;
      const unfoldedNodes = [];
      const seenScopes = new Set();
      while (clicked < syncCap && pendingClicks.length > 0 && (!hasRaf || nowOf() - t0 < 12)) {
        const cb = pendingClicks.pop();
        if (tryClickUnfoldBtn(cb, unfoldedNodes, seenScopes)) {
          clicked++;
        }
      }
      for (let i = 0; i < pendingClicks.length; i++) {
        const b = pendingClicks[i];
        if (b && !queuedSet.has(b)) {
          queuedSet.add(b);
          unfoldQueue.push(b);
        }
      }
      if (!unfoldTimer && !unfoldNextRaf && unfoldQueue.length > 0) {
        if (hasRaf) {
          unfoldNextRaf = rAF(() => {
            unfoldNextRaf = 0;
            if (!isDestroyed() && unfoldQueue.length > 0 && !unfoldTimer) {
              unfoldTimer = ST(pumpUnfoldQueue, 28);
            }
          });
        } else {
          unfoldTimer = ST(pumpUnfoldQueue, 28);
        }
      }
      return unfoldedNodes.length > 0 ? unfoldedNodes : null;
    };

    const tailWfOf = (root) => {
      const raw = qsa(root, '[data-testid="worked-for-collapsible"]'), vis = [];
      for (let i = 0; i < raw.length; i++) if (!clHas(raw[i], 'hidden')) vis.push(raw[i]);
      return vis.slice(-3);
    };

    const syncWorkedForAutoUnfold = (dirtyTargets = null) => {
      const d = docOf();
      if (isDestroyed()) { clearWorkedForAutoUnfoldAttrs(); return null; }
      if (!d) return null;
      const pendingClicks = [];
      if (dirtyTargets && dirtyTargets.size > 0) {
        const outers = new Set();
        for (const node of dirtyTargets) {
          if (!isConn(node)) continue;
          if (ga(node, 'data-testid') === 'worked-for-collapsible') outers.add(node);
          else for (const b of qsa(node, '[data-testid="worked-for-collapsible"]')) outers.add(b);
        }
        let tailByCv = null;
        for (const btn of outers) {
          const cv = closestOf(btn, '[data-testid="conversation-view"]');
          if (cv) {
            if (!tailByCv) tailByCv = new Map();
            let tail = tailByCv.get(cv);
            if (!tail) { tail = new Set(tailWfOf(cv)); tailByCv.set(cv, tail); }
            if (!tail.has(btn)) continue;
          }
          processOuterWf(btn, pendingClicks);
        }
        return flushPendingUnfoldClicks(pendingClicks);
      }
      const views = findFormalConvViews();
      if (views.length > 0) {
        for (let v = 0; v < views.length; v++) for (const b of tailWfOf(views[v])) processOuterWf(b, pendingClicks);
      } else {
        for (const b of tailWfOf(d)) processOuterWf(b, pendingClicks);
      }
      return flushPendingUnfoldClicks(pendingClicks);
    };

    function findFormalConvViews() {
      const d = docOf(), out = [];
      for (const cv of qsa(d, '[data-testid="conversation-view"]')) {
        if (closestOf(cv, '[data-testid="subagent-tab-conversation"]')) continue;
        if (closestOf(cv, '.agy-home') || qs(cv, '.agy-home')) continue;
        if (cv.hidden === true || cv.style?.display === 'none') continue;
        out.push(cv);
      }
      return out;
    }

    function findFormalConvView() {
      const d = docOf(), views = findFormalConvViews();
      if (views.length <= 1) return views[0] || null;
      const actCv = closestOf(d?.activeElement, '[data-testid="conversation-view"]');
      return actCv && views.includes(actCv) ? actCv : views[0];
    }

    const sampleHomeComposerRect = () => null;

    const guardMut = (fn) => (typeof runGuardedMut === 'function' ? runGuardedMut(fn) : fn());
    const setAttrSafe = (el, k, v) =>
      typeof setAttrIfChanged === 'function' ? setAttrIfChanged(el, k, v) : ga(el, k) !== v && sa(el, k, v);

    const getSidebarRowCid = (row) =>
      String(ga(row, 'data-cascade-id') || ga(qs(row, 'a[href]'), 'href') || ga(row, 'data-conversation-id') || '').trim();

    const isSidebarRowRunning = (row) => {
      if (!row) return false;
      if (ga(row, 'data-testid') === 'conversation-row-sidebar') {
        return Boolean(qs(row, '[data-testid="status-loading-spinner"], [data-testid="status-task-running"]'));
      }
      if (qs(row, '[data-testid="status-loading-spinner"]')) return true;
      const btns = qsa(row, 'button, [role="button"]');
      for (let i = 0; i < btns.length; i++) {
        const b = btns[i];
        if (!b || b.hidden === true || ga(b, 'aria-hidden') === 'true') continue;
        if (ga(b, 'aria-haspopup') || ga(b, 'role') === 'checkbox') continue;
        const rawTid = String(ga(b, 'data-testid') || '').trim();
        const label = String(ga(b, 'aria-label') || ga(b, 'title') || '').trim();
        if (NON_STOP_RE.test(rawTid + ' ' + label)) continue;
        if (rawTid && (STOP_TID_RE.test(rawTid) || STOP_CAMEL_RE.test(rawTid))) return true;
        if (label && STOP_LABEL_RE.test(label)) return true;
        if (qs(b, '.lucide-square, .lucide-circle-stop')) return true;
      }
      return false;
    };

    const pruneRunningCidMap = (now) => {
      for (const [k, ts] of runningCidMap) {
        if (now - ts > SIDEBAR_RUN_HOLD_MS) runningCidMap.delete(k);
      }
      if (runningCidMap.size > 256) {
        let drop = runningCidMap.size - 256;
        for (const k of runningCidMap.keys()) {
          runningCidMap.delete(k);
          if (--drop <= 0) break;
        }
      }
    };

    const scheduleRunningHoldExpiry = (delayMs) => {
      if (isDestroyed() || runHoldTimer) return;
      const wait = Math.max(24, Math.min(SIDEBAR_RUN_HOLD_MS + 40, Math.ceil(delayMs) + 16));
      runHoldTimer = ST(() => {
        runHoldTimer = 0;
        if (isDestroyed()) return;
        const d = docOf();
        if (!d || ga(d.documentElement, 'data-ag-cs-sidebar') === 'off') return;
        const now = nowOf();
        pruneRunningCidMap(now);
        let minRem = Infinity;
        guardMut(() => {
          const sbEl = getSidebarContainer();
          const rows = sbEl ? qsa(sbEl, '[data-testid="conversation-row-sidebar"]') : [];
          for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            const cid = getSidebarRowCid(r);
            if (isSidebarRowRunning(r)) {
              runningRowMap.set(r, now);
              if (cid) runningCidMap.set(cid, now);
              setAttrSafe(r, 'data-ag-cs-row-running', '1');
              continue;
            }
            const lastAt = Math.max(cid ? runningCidMap.get(cid) || 0 : 0, runningRowMap.get(r) || 0);
            const rem = lastAt > 0 ? SIDEBAR_RUN_HOLD_MS - (now - lastAt) : -1;
            if (rem > 0) {
              if (rem < minRem) minRem = rem;
              setAttrSafe(r, 'data-ag-cs-row-running', '1');
            } else {
              if (cid && runningCidMap.get(cid) === lastAt) runningCidMap.delete(cid);
              runningRowMap.delete(r);
              if (ha(r, 'data-ag-cs-row-running')) ra(r, 'data-ag-cs-row-running');
            }
          }
        });
        if (isFin(minRem)) scheduleRunningHoldExpiry(minRem);
      }, wait);
    };

    const resolveSidebarRowRunning = (row, domRunning, now) => {
      const cid = domRunning || runningCidMap.size > 0 ? getSidebarRowCid(row) : '';
      if (domRunning) {
        runningRowMap.set(row, now);
        if (cid) runningCidMap.set(cid, now);
        return true;
      }
      const lastAt = Math.max(cid ? runningCidMap.get(cid) || 0 : 0, runningRowMap.get(row) || 0);
      if (lastAt > 0) {
        const elapsed = now - lastAt;
        if (elapsed >= 0 && elapsed <= SIDEBAR_RUN_HOLD_MS) {
          scheduleRunningHoldExpiry(SIDEBAR_RUN_HOLD_MS - elapsed);
          return true;
        }
        if (cid && runningCidMap.get(cid) === lastAt) runningCidMap.delete(cid);
        runningRowMap.delete(row);
      }
      return false;
    };

    const lockSidebarRowRunningOnPointerDown = (row) => {
      const d = docOf();
      if (!row || !d || ga(d.documentElement, 'data-ag-cs-sidebar') === 'off') return false;
      const now = nowOf();
      const cid = getSidebarRowCid(row);
      const heldAt = Math.max(cid ? runningCidMap.get(cid) || 0 : 0, runningRowMap.get(row) || 0);
      const isRun =
        ha(row, 'data-ag-cs-row-running') ||
        isSidebarRowRunning(row) ||
        (heldAt > 0 && now - heldAt <= SIDEBAR_RUN_HOLD_MS);
      if (!isRun) return false;
      runningRowMap.set(row, now);
      if (cid) runningCidMap.set(cid, now);
      guardMut(() => setAttrSafe(row, 'data-ag-cs-row-running', '1'));
      scheduleRunningHoldExpiry(SIDEBAR_RUN_HOLD_MS);
      return true;
    };

    const stampSidebarRowRunningImmediate = (row) => {
      const d = docOf();
      if (!row || !d || ga(d.documentElement, 'data-ag-cs-sidebar') === 'off') return false;
      const now = nowOf();
      const run = resolveSidebarRowRunning(row, isSidebarRowRunning(row), now);
      if (run) guardMut(() => setAttrSafe(row, 'data-ag-cs-row-running', '1'));
      return run;
    };

    const measureSidebarSelectionSnapshot = () => {
      const sbEl = getSidebarContainer();
      if (!sbEl) return { e: true };
      const rows = qsa(sbEl, '[data-testid="conversation-row-sidebar"]');
      if (!rows.length) return { e: true };
      const now = nowOf();
      pruneRunningCidMap(now);
      let selIdx = -1;
      let selRow = null;
      const states = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const isSel = ga(r, 'data-selected') === 'true';
        if (selIdx < 0 && isSel) {
          selIdx = i;
          selRow = r;
        }
        let stEl = rowStatusCache.get(r);
        if (!stEl || stEl[K_IC] === false) {
          stEl = qs(r, '.agy-row-status') || null;
          if (stEl) rowStatusCache.set(r, stEl);
        }
        let domRunning = false;
        let attn = false;
        let unread = false;
        if (stEl) {
          const chs = stEl.children;
          const chLen = chs ? chs.length : 0;
          if (chLen > 0) {
            for (let k = 0; k < chLen; k++) {
              const c = chs[k];
              const tid = ga(c, 'data-testid');
              if (tid === 'status-loading-spinner' || tid === 'status-task-running') {
                domRunning = true;
                break;
              }
              if (tid === 'attention-dot' || clHas(c, 'relative')) attn = true;
              else if (tid === 'status-unread-dot') unread = true;
              else if (childCountOf(c) > 0) {
                if (qs(c, '[data-testid="status-loading-spinner"], [data-testid="status-task-running"]')) {
                  domRunning = true;
                  break;
                }
                if (!attn && qs(c, '[data-testid="attention-dot"], span.relative')) attn = true;
                if (!unread && qs(c, '[data-testid="status-unread-dot"]')) unread = true;
              }
            }
          }
        } else {
          domRunning = isSidebarRowRunning(r);
          if (!domRunning) {
            attn = Boolean(qs(r, '[data-testid="attention-dot"], .agy-row-status > span.relative'));
            unread = !attn && Boolean(qs(r, '[data-testid="status-unread-dot"]'));
          }
        }
        const run = resolveSidebarRowRunning(r, domRunning, now);
        if (run) {
          attn = false;
          unread = false;
        } else if (attn) {
          unread = false;
        }
        states.push([r, run, unread, attn]);
      }
      if (!selRow) return { e: false, i: -1, cid: '', r: null, st: states };
      return { e: false, i: selIdx, cid: getSidebarRowCid(selRow), r: selRow, st: states };
    };

    const syncSidebarSelectionGlide = (snap) => {
      const d = docOf();
      if (!snap || !d) return;
      if (ga(d.documentElement, 'data-ag-cs-sidebar') === 'off') {
        for (const n of qsa(d, '.ag-cs-sidebar-glide-pill')) n.remove();
        if (snap.st) {
          for (const [row] of snap.st) {
            if (ha(row, 'data-ag-cs-row-running')) ra(row, 'data-ag-cs-row-running');
            if (ha(row, 'data-ag-cs-row-unread')) ra(row, 'data-ag-cs-row-unread');
            if (ha(row, 'data-ag-cs-row-attn')) ra(row, 'data-ag-cs-row-attn');
          }
        }
        if (runHoldTimer) {
          CT(runHoldTimer);
          runHoldTimer = 0;
        }
        runningCidMap.clear();
        sbInit = false;
        sbIndex = -1;
        sbCid = '';
        return;
      }
      if (snap.st) {
        for (const [row, run, unread, attn] of snap.st) {
          if (run) setAttrSafe(row, 'data-ag-cs-row-running', '1');
          else if (ha(row, 'data-ag-cs-row-running')) ra(row, 'data-ag-cs-row-running');
          if (unread) setAttrSafe(row, 'data-ag-cs-row-unread', '1');
          else if (ha(row, 'data-ag-cs-row-unread')) ra(row, 'data-ag-cs-row-unread');
          if (attn) setAttrSafe(row, 'data-ag-cs-row-attn', '1');
          else if (ha(row, 'data-ag-cs-row-attn')) ra(row, 'data-ag-cs-row-attn');
        }
      }
      if (snap.e) {
        sbInit = false;
        sbIndex = -1;
        sbCid = '';
        return;
      }
      const { i: selIdx, cid: curCid, r: selRow } = snap;
      if (!selRow) return;
      if (!sbInit) {
        sbInit = true;
        sbIndex = selIdx;
        sbCid = curCid;
        return;
      }
      const sessionChanged = curCid && sbCid ? curCid !== sbCid : selIdx !== sbIndex;
      if (sessionChanged) {
        for (const n of qsa(d, '.ag-cs-sidebar-glide-pill')) n.remove();
      }
      sbIndex = selIdx;
      sbCid = curCid;
    };

    const measureVisibleChangedHeaders = () => {
      const d = docOf();
      const out = [];
      if (!d) return out;
      const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 1080;
      for (const hdr of qsa(d, '[data-testid="changed-files-card-header"]')) {
        if (seenHeaders.has(hdr)) continue;
        const r = rectOf(hdr);
        if (!r || r.height <= 0 || (r.bottom > 0 && r.top < vh)) out.push(hdr);
      }
      return out;
    };

    const syncHeaderOpenStates = (scope = null) => {
      const root = scope || docOf();
      if (!root) return;
      for (const hdr of qsa(root, '[data-testid="changed-files-card-header"]')) {
        const next = hdr.nextElementSibling;
        if (next && tagOf(next) === 'DIV') setAttrIfChanged(hdr, 'data-ag-cs-hdr-open', '1');
        else if (ha(hdr, 'data-ag-cs-hdr-open')) ra(hdr, 'data-ag-cs-hdr-open');
      }
    };

    const syncHeroCCaustics = (measuredHeaders) => {
      const d = docOf();
      const now = nowOf();
      // Batch all rectOf(hdr) reads BEFORE writing data-ag-cs-hdr-open to prevent layout thrashing
      const headersToMark = Array.isArray(measuredHeaders) ? measuredHeaders : measureVisibleChangedHeaders();
      syncHeaderOpenStates(d);
      let sawNew = false;
      for (const hdr of headersToMark) {
        if (seenHeaders.has(hdr)) continue;
        seenHeaders.add(hdr);
        sawNew = true;
      }
      if (sawNew) notifyMascot('files-changed');

      const runningNow = isConvRunning();
      if (!runInit) {
        runInit = true;
        wasRunning = runningNow;
        runStartAt = runningNow ? now : 0;
      } else if (runningNow && !wasRunning) {
        wasRunning = true;
        runStartAt = now;
      } else if (!runningNow && wasRunning) {
        wasRunning = false;
        const elapsed = runStartAt > 0 ? now - runStartAt : 0;
        runStartAt = 0;
        const errDom = qs(
          d,
          '[data-testid="conversation-view"] [data-testid="agent-error-banner"], [data-testid="conversation-view"] [data-testid="error-message"]'
        );
        if (errDom) {
          notifyMascot('streamDone', { error: true, durationMs: elapsed });
        } else {
          if (elapsed >= 15000) {
            notifyMascot('aura-complete', { durationMs: elapsed });
          } else {
            notifyMascot('complete', { durationMs: elapsed });
          }
          const warnBar = qs(d, '[data-ag-prism-pulse-bar][data-pv-warn="1"], #ag-prism-pulse-bar[data-pv-warn="1"]');
          if (warnBar && now - lastVialHighNotifyAt >= 600000) {
            lastVialHighNotifyAt = now;
            notifyMascot('vial-high', { fraction: 0.8 });
          }
        }
      }
    };

    const syncHeroRouteChoreography = (measured) => {
      const d = docOf();
      const inHome = measured ? measured.inHome : Boolean(qs(d, '.agy-home'));
      const formalConv = measured ? measured.formalConv : !inHome ? findFormalConvView() : null;
      const inFormalConv = Boolean(formalConv);

      if (inHome) {
        const sheet = closestOf(qs(d, '.agy-home'), '.agy-sheet');
        if (sheet) setAttrIfChanged(sheet, 'data-ag-cs-home-sheet', '1');
      }
      const formalViews = !inHome ? findFormalConvViews() : [];
      for (let i = 0; i < formalViews.length; i++) {
        const cv = formalViews[i];
        const seat = peOf(cv);
        if (seat && tagOf(seat) === 'DIV') setAttrIfChanged(seat, 'data-ag-cs-conv-seat', '1');
        const vp = qs(cv, '[data-testid="autoscroll-viewport"]');
        const vpP = peOf(vp);
        if (vpP && vpP !== cv) setAttrIfChanged(vpP, 'data-ag-cs-vp-wrap', '1');
      }

      if (!heroState.routeInitialized) {
        heroState.routeInitialized = true;
      }
      heroState.wasInHome = inHome;
      heroState.wasInFormalConv = inFormalConv;

      if (measured?.sidebarSnap) syncSidebarSelectionGlide(measured.sidebarSnap);
      if (!measured || measured.checkCaustics !== false) syncHeroCCaustics(measured?.visibleChangedHeaders);
    };

    const flushAllStreamArtifacts = () => {
      runGuardedMut(() => {
        const d = docOf();
        if (!d) return;
        for (const cls of ['ag-cs-stream-chunk', 'ag-cs-thought-chunk', 'ag-cs-code-scan']) {
          for (const el of qsa(d, '.' + cls)) clRm(el, cls);
        }
        for (const el of qsa(d, '.ag-cs-liftoff-veil,.ag-cs-sidebar-glide-pill')) el.remove();
        for (const attr of [
          'data-ag-cs-thought-streaming',
          'data-ag-cs-liftoff-bubble',
          'data-ag-cs-caustic',
          'data-ag-cs-fiber-camp',
          'data-ag-cs-stage-glide',
          'data-ag-cs-glide-item',
          'data-ag-cs-sonar',
        ]) {
          for (const el of qsa(d, `[${attr}]`)) ra(el, attr);
        }
      });
    };

    const syncDualStreamEngine = () => {};

    const isFreshTriggerOrigin = (trig) => {
      if (!trig || !isFin(trig.at)) return false;
      const age = nowOf() - trig.at;
      return age >= 0 && age <= 900;
    };

    const resolveTriggerOriginCoords = (trig) => {
      if (!isFreshTriggerOrigin(trig)) return null;
      if (trig.el && !trig._measured) {
        trig._measured = true;
        if (trig.el.isConnected !== false) {
          const r = rectOf(trig.el);
          if (r && r.width > 0 && r.height > 0) {
            trig.x = r.left + r.width / 2;
            trig.y = r.top + r.height / 2;
          }
        }
        trig.el = null;
      }
      return isFin(trig.x) && isFin(trig.y) ? trig : null;
    };

    const measureNewLensOverlays = () => {
      const d = docOf();
      if (!isMotionStandardOrUltra() || !d) return [];
      const cands = new Set([
        ...qsa(d, '.agy-overlay, .agy-fastpick, [data-testid="context-menu-popup"], [data-testid="context-menu-submenu-popup"]'),
      ]);
      for (const el of qsa(d, '[data-testid="overview-panel"]')) {
        const p = peOf(el);
        if (p && tagOf(p) === 'DIV') cands.add(p);
      }
      const freshNew = [];
      for (const ov of cands) {
        if (!ha(ov, 'data-hover-card-popup') && !seenOverlays.has(ov)) freshNew.push(ov);
      }
      if (freshNew.length === 0) return [];
      // 仅在真有新浮层弹出时才懒测距点击源，消除普通正文点击时的同步回流
      const trig = resolveTriggerOriginCoords(heroState.lastTriggerOrigin);
      const out = [];
      for (const ov of freshNew) {
        out.push({ ov, rect: trig ? rectOf(ov) : null });
      }
      return out;
    };

    const syncLensOverlayOrigins = (measuredOverlays) => {
      const d = docOf();
      if (!d) return;
      for (const el of qsa(d, '[data-testid="overview-panel"]')) {
        const p = peOf(el);
        if (p && tagOf(p) === 'DIV') {
          setAttrIfChanged(p, 'data-ag-cs-overview-shell', '1');
          setAttrIfChanged(p, 'data-ag-cs-prism-box', '1');
          setAttrIfChanged(p, 'data-ag-cs-prism-mirror', '1');
        }
      }
      if (!isMotionStandardOrUltra()) return;
      const list = measuredOverlays || measureNewLensOverlays();
      if (!list.length) return;
      const trig = resolveTriggerOriginCoords(heroState.lastTriggerOrigin);
      for (const { ov, rect: r } of list) {
        if (seenOverlays.has(ov)) continue;
        if (trig && r && (r.width <= 0 || r.height <= 0)) continue;
        seenOverlays.add(ov);
        if (trig && r && r.width > 0 && r.height > 0) {
          setProp(ov, '--ag-origin-x', `${Math.round(Math.max(-40, Math.min(r.width + 40, trig.x - r.left)))}px`);
          setProp(ov, '--ag-origin-y', `${Math.round(Math.max(-40, Math.min(r.height + 40, trig.y - r.top)))}px`);
        }
      }
    };

    const scheduleDeferredConvEntry = (fn, delayMs = 65, frame2Fn = null) => {
      const seq = ++convEntrySeq;
      if (convEntryTimer) CT(convEntryTimer);
      if (convEntryRaf) {
        cAF(convEntryRaf);
        convEntryRaf = 0;
      }
      convEntryTimer = ST(() => {
        convEntryTimer = 0;
        if (isDestroyed() || seq !== convEntrySeq) return;
        const cont = fn();
        if (cont !== false && seq === convEntrySeq && typeof frame2Fn === 'function') {
          convEntryRaf = rAF(() => {
            convEntryRaf = 0;
            if (!isDestroyed() && seq === convEntrySeq) frame2Fn();
          });
        }
      }, delayMs);
    };

    const disconnectStreamObserver = () => {
      flushAllStreamArtifacts();
    };

    const destroy = () => {
      cancelDeferredHydration();
      clearTransientTimers();
      clearWorkedForAutoUnfoldAttrs();
      flushAllStreamArtifacts();
      sbInit = false;
      sbIndex = -1;
      sbCid = '';
      cachedSidebarEl = null;
      rowStatusCache = new WeakMap();
    };

    return {
      heroState,
      scheduleTransient,
      clearTransientTimers,
      cancelDeferredHydration,
      syncThinkingSparks,
      clearWorkedForAutoUnfoldAttrs,
      syncWorkedForAutoUnfold,
      findFormalConvView,
      findFormalConvViews,
      sampleHomeComposerRect,
      isSidebarRowRunning,
      lockSidebarRowRunningOnPointerDown,
      stampSidebarRowRunningImmediate,
      measureSidebarSelectionSnapshot,
      syncSidebarSelectionGlide,
      measureVisibleChangedHeaders,
      syncHeaderOpenStates,
      syncHeroCCaustics,
      syncHeroRouteChoreography,
      flushAllStreamArtifacts,
      syncDualStreamEngine,
      disconnectStreamObserver,
      measureNewLensOverlays,
      syncLensOverlayOrigins,
      scheduleDeferredConvEntry,
      suppressEntryMotion(ms) {
        suppressEntryMotionUntil = Math.max(suppressEntryMotionUntil, nowOf() + Math.max(120, Number(ms) || 900));
        const d = docOf();
        if (d) for (const n of qsa(d, '.ag-cs-liftoff-veil,.ag-cs-sidebar-glide-pill')) n.remove();
      },
      isEntryMotionSuppressed: () => suppressEntryMotionUntil > nowOf(),
      isStreamMutating: () => false,
      hasStreamObserver: () => false,
      destroy,
    };
  };

  const api = { SIDEBAR_RUN_HOLD_MS, createStreamChoreographyController };
  if (typeof module === 'object' && module.exports) module.exports = api;
  G.__agPrismStreamChoreography = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
