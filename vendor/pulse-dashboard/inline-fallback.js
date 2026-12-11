(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    try { root.__agPrismTelemetry?.destroy?.(); } catch {}
    if (typeof window !== 'undefined' && window !== root) {
      try { window.__agPrismTelemetry?.destroy?.(); } catch {}
    }
    const api = factory(root);
    root.__agPrismTelemetry = api;
    if (typeof window !== 'undefined') window.__agPrismTelemetry = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (globalRoot) {
  'use strict';

  const BAR_ID = 'ag-pulse-status-bar';
  const PRISM_BAR_ID = 'ag-prism-pulse-bar';
  const PRISM_BAR_ATTR = 'data-ag-prism-pulse-bar';
  const FALLBACK_ATTR = 'data-ag-prism-fallback';
  const HID_ATTR = 'data-ag-prism-hidden';
  const METRICS_BINDING = '__agPrismMetricsCall';
  const WAIT_MS = 1500;
  const GRACE_MS = 3500;
  const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const TIER_ATTR = 'data-t';
  const TIER_STYLE_ATTR = 'data-pt';
  const TIER_VALS = ['0', '1', '1 2', '1 2 3', '1 2 3 4', '1 2 3 4 5'];
  const expCss = (s) => {
    const t = ['var(--e)', ':host([data-t~="', '[data-card="', 'color-mix(in srgb,var(--c) ', 'overflow:hidden;white-space:nowrap;', 'transform:scale(.9) translateX(4px);pointer-events:none!important', 'border-radius:', 'background:'];
    for (let i = 0; i < t.length; i++) s = s.split('$' + i).join(t[i]);
    return s.replace(/!(?!important)/g, '!important');
  };
  const TIER_CSS = expCss('[hidden]{display:none!}:host{--e:cubic-bezier(.22,1,.36,1);--c:var(--pv-tint,var(--ag-cs-accent,var(--primary,#669DF6)))}.bar>:is(.chip,.dot){$4max-width:132px;opacity:1}.bar>[data-card="cache"]{max-width:240px}.bar>$2context"]{max-width:136px}.bar>.dot{max-width:16px}:where(.bar>.chip>*:not(.context-ring):not(svg)){$4max-width:108px;flex-shrink:0;opacity:1}$12"]) :is(.cache-total,.sub-badge,$2cache"] .dim,.countdown),$14"]) $2context"] .context-label,$15"]) $2context"]>:not(.context-ring){max-width:0!important;flex-shrink:1!important;opacity:0!;margin:0!;padding:0!;pointer-events:none!}$13"]) .bar>:is($2cache"],$2week"]),$14"]) .bar>:is($2speed"],$2five"],.dot){max-width:0!;min-width:0!;flex-shrink:1!;opacity:0!;padding:0!;margin:0!;gap:0!;border:0!;pointer-events:none!}$13"]) .bar>$2cache"]::before,$14"]) .bar>$2context"]::before{opacity:0!;content:none!}$14"]) .bar>$2context"]{margin-left:0!}$14"]) .bar{gap:0}$15"]) $2context"]{width:24px!;min-width:24px!;height:24px!;padding:0!;gap:0!;$6999px!;justify-content:center!;$7$39%,transparent);border:1px solid $328%,rgba(148,163,184,.24))}$15"]) $2context"]:is(:hover,[aria-expanded="true"]){$7$317%,transparent);border-color:$348%,rgba(148,163,184,.36))}$15"]) .context-ring{transform:scale(1.2)}:host([data-pv-motion="off"]) :is(.bar,.bar *),:host-context(html[data-ag-cs-resizing="1"]) :is(.bar,.bar *){transition:none!}');

  const SHADOW_CSS = expCss(':host,*,::before,::after{box-sizing:border-box}:host,.bar,.chip{display:inline-flex;align-items:center}:host{--ch:var(--secondary-foreground,color-mix(in srgb,var(--foreground,#eef1f7) 80%,transparent));--mu:var(--muted-foreground,#8a8a98);--f:var(--foreground,#eef1f7);--pv-tint:#2589ff;flex:0 0 auto;position:relative;font:450 12px/16px var(--font-sans,Inter,system-ui,-apple-system,"Segoe UI",sans-serif);font-variant-numeric:tabular-nums;color:var(--mu);user-select:none;z-index:20}:host-context(html[data-ag-cs-theme="light"]),:host([data-pv-light="1"]){--ch:#334155;--mu:#64748b;--f:#0f172a;--pv-tint:#2563eb}:host([hidden]),.sub-badge[hidden],.card[hidden],.footnote[hidden],.footnote:empty,:host([data-layout="blocked"])>.bar,.bar .chip[data-card="speed"],.bar .chip[data-card="cache"],#context-percent,:host([data-ag-prism-fallback="1"]) .bar .chip .pv-cb{display:none!}:host([data-layout="blocked"]){position:fixed!;left:-9999px!;top:-9999px!;width:0!;height:0!;margin:0!;padding:0!;overflow:hidden!;visibility:hidden!;pointer-events:none!}.bar{gap:0;flex:none;height:26px;padding:0;border:0;$7transparent}.bar .chip{flex:none;white-space:nowrap;gap:0;width:26px;height:26px;padding:0;justify-content:center;border:0;$66px;$7transparent;color:var(--mu);font:inherit;line-height:16px;font-size:12px;cursor:pointer;overflow:visible;font-variant-numeric:tabular-nums;transition:background-color .12s ease,color .12s ease}:is(.bar .chip,.pv-qtab,button):focus-visible{outline:none!important;box-shadow:none!important}.bar .chip:is(:hover,[aria-expanded="true"]){$7color-mix(in srgb,var(--foreground,#eef1f7) 6%,transparent);color:var(--f)}:host-context(html[data-ag-cs-theme="light"]) .bar .chip:is(:hover,[aria-expanded="true"]),:host([data-pv-light="1"]) .bar .chip:is(:hover,[aria-expanded="true"]){$7rgba(15,23,42,.06)}.bar .chip strong{font-weight:500;color:var(--mu);transition:color .12s ease}.bar .chip:is(:hover,[aria-expanded="true"]) strong{color:var(--f)}:host(:not(.icons-only)) :is(.chip[data-card="context"]>.context-label){display:none!}:host(:not(.icons-only)) .bar .chip[data-card="context"]{margin-left:0!}:host(:not(.icons-only)) .bar .chip[data-card="context"]::before{content:none!;display:none!}.context-ring{width:15px;height:15px;display:inline-flex;align-items:center;justify-content:center;position:relative;flex:none;background:none!}.context-ring::after{display:none!;content:none!}.context-ring .ring-svg{width:15px;height:15px;display:block;overflow:visible}.context-ring .ring-bg{stroke:color-mix(in srgb,var(--foreground,#eef1f7) 18%,transparent)}.context-ring .ring-fg{stroke:#2589ff;transition:stroke-dashoffset 520ms cubic-bezier(.22,1,.36,1),stroke 320ms ease!}.card{position:absolute;right:0;left:auto;bottom:calc(100% + 10px);width:min(304px,calc(100vw - 24px));padding:12px 14px;$612px;border:1px solid color-mix(in srgb,var(--foreground,#eef1f7) 10%,transparent);$7var(--ag-cs-popover-bg,var(--card,var(--background,#303030)));color:var(--foreground,#eef1f7);box-shadow:0 16px 38px -10px rgba(0,0,0,.55);z-index:9999}:host-context(html[data-ag-cs-theme="light"]) .card,:host([data-pv-light="1"]) .card{box-shadow:0 12px 32px -8px rgba(15,23,42,.16),0 2px 6px rgba(15,23,42,.06)}$14"]) .card{right:0;width:min(298px,calc(100vw - 24px))}.heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}.ctx-title{font-size:12px;font-weight:450;color:var(--mu);white-space:nowrap}.ctx-head-tok{margin-left:auto;font-size:11.5px;font-weight:450;color:var(--mu);font-variant-numeric:tabular-nums;white-space:nowrap}#context-summary,#context-tokens,#context-fill{display:none!}.track{display:flex;align-items:stretch;gap:1.5px;height:4px;$6999px;$7color-mix(in srgb,var(--foreground,#eef1f7) 10%,transparent);overflow:hidden;margin:0 0 11px}.ctx-seg:not([hidden]){display:block;height:100%;width:0%;flex:0 1 auto;min-width:2px;transition:none!}.ctx-seg.is-first{border-top-left-radius:999px;border-bottom-left-radius:999px}.ctx-seg.is-last{border-top-right-radius:999px;border-bottom-right-radius:999px}.ctx-seg-msg{$7var(--ctx-c1,#2589ff)}.ctx-seg-tool{$7var(--ctx-c2,#60a5fa)}.ctx-seg-sys{$7var(--ctx-c3,#93c5fd)}:host-context(html[data-ag-cs-theme="light"]) #context-card,:host([data-pv-light="1"]) #context-card{--ctx-c3:#60a5fa}#context-card[data-ctx-level="warn"]{--ctx-c1:#f59e0b;--ctx-c2:#fbbf24;--ctx-c3:#fde68a}#context-card[data-ctx-level="crit"]{--ctx-c1:#ef4444;--ctx-c2:#f87171;--ctx-c3:#fca5a5}:host-context(html[data-ag-cs-theme="light"]) #context-card[data-ctx-level="warn"],:host([data-pv-light="1"]) #context-card[data-ctx-level="warn"]{--ctx-c1:#d97706;--ctx-c2:#f59e0b;--ctx-c3:#fbbf24}:host-context(html[data-ag-cs-theme="light"]) #context-card[data-ctx-level="crit"],:host([data-pv-light="1"]) #context-card[data-ctx-level="crit"]{--ctx-c1:#dc2626;--ctx-c2:#ef4444;--ctx-c3:#f87171}:host([data-ag-prism-fallback="1"]) #context-card{--mu:var(--muted-foreground,#9a9a9a)!;--ch:var(--secondary-foreground,#d4d4d4)!;--f:var(--foreground,#f2f2f2)!;border-radius:14px!;$7var(--ag-cs-popover-bg,#303030)!;background-image:none!;backdrop-filter:none!;border:0!;box-shadow:inset 0 0 0 1px rgba(255,255,255,.05),0 8px 24px rgba(0,0,0,.34),0 2px 6px rgba(0,0,0,.20)!;animation:none!;transition:none!}:host([data-ag-prism-fallback="1"]) #context-card :is(.pv-qt,.pv-qrow,.pv-qtab,.pv-qbar,.pv-qs,.ctx-seg){animation:none!;transition:none!}:host([data-ag-prism-fallback="1"]) #context-card :is(.pv-cmp,.pv-acts){display:none!}:host([data-ag-prism-fallback="1"][data-pv-light="1"]) #context-card,:host-context(html[data-ag-cs-theme="light"]):host([data-ag-prism-fallback="1"]) #context-card{--mu:#64748b!;--ch:#334155!;--f:#0f172a!;$7#ffffff!;border-color:rgba(15,23,42,.10)!;box-shadow:0 8px 24px rgba(15,23,42,.12),0 2px 6px rgba(15,23,42,.06)!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qt{margin-top:11px!;padding-top:10px!;border-top:1px solid color-mix(in srgb,var(--foreground,#eef1f7) 7%,transparent)!;gap:9px!;display:flex!;flex-direction:column!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qh{margin:0!;display:flex!;align-items:center!;justify-content:space-between!;gap:8px!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qtitle{font-size:12px!;font-weight:450!;letter-spacing:0!;text-transform:none!;color:var(--mu)!;display:inline-flex!;align-items:center!;gap:6px!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qtitle::before{display:none!;content:none!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qtabs{padding:0!;border-radius:0!;$7transparent!;border:0!;gap:4px!;display:inline-flex!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qtab{padding:2px 7px!;$65px!;font-size:11px!;font-weight:450!;color:var(--mu)!;border:0!;$7transparent!;cursor:pointer!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qtab:hover{color:var(--ch)!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qtab[aria-pressed="true"]{$7color-mix(in srgb,var(--foreground,#eef1f7) 9%,transparent)!;color:var(--f)!;box-shadow:none!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qrows{display:flex!;flex-direction:column!;gap:10px!;padding:0!;border-radius:0!;$7transparent!;border:0!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qrow{display:grid!;grid-template-columns:1fr auto!;row-gap:6px!;column-gap:8px!;align-items:baseline!;font-size:12px!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qlbl{grid-column:1!;grid-row:1!;color:var(--f)!;font-weight:400!;font-size:12px!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qval{grid-column:2!;grid-row:1!;font-size:11.5px!;color:var(--mu)!;min-width:0!;font-weight:400!;text-align:right!;white-space:nowrap!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qval strong{font-weight:450!;color:var(--mu)!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qbar{grid-column:1 / -1!;grid-row:2!;height:3.5px!;width:100%!;$6999px!;$7color-mix(in srgb,var(--foreground,#eef1f7) 10%,transparent)!;overflow:hidden!;position:relative!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qbar .pv-qs{$7#2589ff!;background-image:none!;$6999px!;transition:none!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qrow[data-warn="1"] .pv-qbar .pv-qs{$7#f59e0b!}:host([data-ag-prism-fallback="1"]) #context-card .pv-qrow[data-warn="2"] .pv-qbar .pv-qs{$7#ef4444!}.ctx-rows{display:flex;flex-direction:column;gap:6px;margin:0}.ctx-row{display:grid;grid-template-columns:1fr auto 44px;align-items:center;gap:8px;font-size:12px;line-height:1.25}.ctx-row-l{display:inline-flex;align-items:center;gap:8px;min-width:0;color:var(--ch);font-weight:400}.ctx-row-l>span{$4text-overflow:ellipsis}.ctx-sq{width:7px;height:7px;$62px;flex:none}.ctx-sq-msg{$7var(--ctx-c1,#2589ff)}.ctx-sq-tool{$7var(--ctx-c2,#60a5fa)}.ctx-sq-sys{$7var(--ctx-c3,#93c5fd)}.ctx-sq-free{$7color-mix(in srgb,var(--foreground,#eef1f7) 22%,transparent)}.ctx-row-tok{font-size:11.5px;color:var(--mu);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.ctx-row-pct{font-size:11.5px;color:var(--f);text-align:right;font-weight:450;font-variant-numeric:tabular-nums;white-space:nowrap}.ctx-meta{display:flex;flex-direction:column;gap:5px;margin:10px 0 0;padding:10px 0 0;border-top:1px solid color-mix(in srgb,var(--foreground,#eef1f7) 7%,transparent)}.ctx-mrow{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:11.5px;line-height:1.3}.ctx-mlbl{color:var(--mu);font-weight:400;flex:none}.ctx-mval{color:var(--ch);font-weight:450;text-align:right;font-variant-numeric:tabular-nums;$4text-overflow:ellipsis;min-width:0}.footnote{margin:6px 0 0;font-size:10px;opacity:.58}') + TIER_CSS;

  const isFin = (v) => typeof v === 'number' && Number.isFinite(v);
  const FB_ROWS = {
    'zh-CN': '缓存|吞吐速率|首字延迟|最近速率|上下文窗口|当前模型|已用|剩余|代理',
    'zh-TW': '快取|吞吐速率|首字延遲|最近速率|上下文視窗|目前模型|已用|剩餘|代理',
    en: 'Cache|Throughput|TTFT|Latest Rate|Context|Active Model|used|free| sub',
    ja: 'キャッシュ|スループット|初回応答|最新速度|コンテキスト|現在のモデル|使用|残り| サブ',
    ko: '캐시|처리 속도|첫 토큰 지연|최근 속도|컨텍스트 창|현재 모델|사용|여유| 서브',
    es: 'Caché|Rendimiento|TTFT|Velocidad rec.|Ventana de ctx|Modelo activo|usado|libre| sub',
    fr: 'Cache|Débit|TTFT|Dernier débit|Fenêtre ctx|Modèle actif|utilisé|libre| sous',
    de: 'Cache|Durchsatz|TTFT|Akt. Rate|Kontextfenster|Aktives Modell|belegt|frei| Sub',
    ru: 'Кэш|Скорость|Первый токен|Текущая скорость|Контекст|Текущая модель|занято|свободно| субаг.',
  };
  const FB_CTX_EN = {
    ctxMsg: 'Messages',
    ctxTool: 'Tool output',
    ctxSys: 'System & rules',
    ctxFree: 'Free space',
    ctxModel: 'Model',
    ctxSpeed: 'Speed',
    ctxCache: 'Cache',
  };
  const FB_CTX_RU = {
    ctxMsg: 'Сообщения',
    ctxTool: 'Вывод инструментов',
    ctxSys: 'Система и правила',
    ctxFree: 'Свободно',
    ctxModel: 'Модель',
    ctxSpeed: 'Скорость',
    ctxCache: 'Кэш',
  };
  function normFbLang(raw, win, doc) {
    let v = String(raw || '').trim();
    if (!v || v.toLowerCase() === 'auto') {
      const w = win || (typeof window !== 'undefined' ? window : null);
      const d = doc || w?.document || (typeof document !== 'undefined' ? document : null);
      const htmlLang = String(d?.documentElement?.getAttribute?.('lang') || '').trim();
      if (htmlLang && htmlLang.toLowerCase() !== 'auto') {
        v = htmlLang;
      } else {
        const navObj = w && 'navigator' in w ? w.navigator : (typeof navigator !== 'undefined' ? navigator : null);
        v = String(navObj?.languages?.[0] || navObj?.language || '').trim();
      }
    }
    const s = v.toLowerCase().replace(/_/g, '-');
    if (!s || s === 'auto') return 'en';
    if (s === 'yue' || s.startsWith('yue-') || s === 'zh-yue' || s.includes('cantonese')) return 'zh-CN';
    if (/^zh-(tw|hant|hk|mo)/.test(s) || s === 'tw' || s === 'hant') return 'zh-TW';
    if (/^zh/.test(s)) return 'zh-CN';
    if (/^(ja|jp)/.test(s) || s === 'japanese') return 'ja';
    if (/^(ko|kr)/.test(s) || s === 'korean') return 'ko';
    if (/^es/.test(s) || s === 'spanish') return 'es';
    if (/^fr/.test(s) || s === 'french') return 'fr';
    if (/^de/.test(s) || s === 'german') return 'de';
    if (/^ru(?:$|-)/.test(s) || s === 'russian' || s === 'русский') return 'ru';
    return 'en';
  }
  const FB_I18N = Object.fromEntries(
    Object.entries(FB_ROWS).map(([lk, s]) => {
      const r = s.split('|');
      return [
        lk,
        {
          cache: r[0], speedHeading: r[1], ttft: r[2], latestRate: r[3],
          ctxHeading: r[4], curModel: r[5],
          ...(lk === 'ru' ? FB_CTX_RU : FB_CTX_EN),
          summary: (p, rem) => `${p}% ${r[6]} · ${rem}% ${r[7]}`,
          agents: (n) => `${n}${r[8]}`,
        },
      ];
    })
  );

  function fmtTok(n) {
    if (!isFin(n) || n < 0) return '—';
    if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
    return String(Math.round(n));
  }

  function mk(doc, tag, attrs, kids) {
    const el = doc.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null) continue;
        if (k === 'text') el.textContent = String(v);
        else if (k === 'cls') el.className = String(v);
        else if (k === 'hidden') el.hidden = Boolean(v);
        else el.setAttribute(k, String(v));
      }
    }
    if (kids) for (const c of kids) if (c) el.appendChild(c);
    return el;
  }

  let reqSeq = 0;

  function createTelemetryController(envOpts) {
    const gW = () => (envOpts && envOpts.window) || (typeof window !== 'undefined' ? window : globalRoot);
    const gD = () => (envOpts && envOpts.document) || gW()?.document || null;

    let mode = 'auto', waitTm = null, rescTm = null, pollTm = null;
    let hasHost = false, yielded = false, lastSig = '', detAt = 0;
    let docOff = null, popOff = null, winResOff = null, lastSnap = null, mApi = null, mRes = null, seatObs = null, healTm = null, extBarRef = null;
    let cachedSidebarEl = null, cachedChatScrollEl = null, cachedComposerEl = null, lastSeatCacheAt = 0;
    let expLang = '', activeHost = null, winBlur = false, pollSusp = false, blurOff = null, blurObs = null, extGuardHeld = false;
    const pend = new Map(), insts = new Map(), instByHost = new WeakMap(), extTiers = new Map(), snapByCid = new Map(), locSnaps = new WeakMap();

    const TIER_CUTS = [640, 515, 450, 395, 345], FT_SEL = '.agy-composer-footer,[data-testid="input-box-bottom-toolbar"]';
    const isConn = (doc, el) => {
      if (!el || el.isConnected === false) return false;
      if (el.isConnected === true) return true;
      if (!el.parentNode && !el.parentElement) return false;
      if (doc && typeof doc.getElementById === 'function' && el.id && typeof doc.querySelectorAll !== 'function') {
        const b = doc.getElementById(el.id);
        if (b && b !== el) return false;
      }
      return true;
    };

    const getPrimaryInst = () => {
      const doc = gD();
      let first = null;
      for (const it of insts.values()) {
        if (!isConn(doc, it.host)) continue;
        if (!first) first = it;
        if (it.host.id === PRISM_BAR_ID) return it;
      }
      return first;
    };

    const isCardOpen = (it) => Boolean(it && ((it.xCard && !it.xCard.hidden) || (it.sCard && !it.sCard.hidden)));

    const resolveActiveInst = () => {
      const doc = gD();
      for (const it of insts.values()) {
        if (isConn(doc, it.host) && isCardOpen(it)) return it;
      }
      if (activeHost && isConn(doc, activeHost)) {
        const hit = instByHost.get(activeHost);
        if (hit) return hit;
      }
      const actEl = doc?.activeElement;
      if (actEl) {
        const actCv = actEl.closest?.('[data-testid="conversation-view"],[data-testid="agent-input-box"]');
        if (actCv) {
          for (const it of insts.values()) {
            if (isConn(doc, it.host) && (actCv === it.anc || actCv.contains?.(it.anc))) return it;
          }
        }
      }
      return getPrimaryInst();
    };

    const syncPrimaryId = () => {
      const doc = gD();
      let primary = null;
      for (const it of insts.values()) {
        if (!isConn(doc, it.host)) continue;
        if (!primary) primary = it;
        if (it.host.id === PRISM_BAR_ID) { primary = it; break; }
      }
      for (const it of insts.values()) {
        if (it === primary) {
          if (it.host.id !== PRISM_BAR_ID) it.host.setAttribute('id', PRISM_BAR_ID);
        } else if (it.host.id) {
          it.host.removeAttribute?.('id');
          if (it.host.id) it.host.id = '';
        }
      }
    };

    const applyTierRec = (rec, force = false) => {
      rec.raf = 0;
      const doc = gD(), ft = mode !== 'off' && rec.anc && isConn(doc, rec.anc) ? rec.anc : null;
      const w = rec.hasPendW ? rec.pendW : ft?.getBoundingClientRect?.().width;
      rec.pendW = 0;
      rec.hasPendW = false;
      if (!ft || !isFin(w) || w <= 0) return;
      let t = rec.curTier;
      while (t < 5 && w < TIER_CUTS[t]) t++;
      while (t > 0 && w >= TIER_CUTS[t - 1] + 12) t--;
      const tv = TIER_VALS[(rec.curTier = t)] || '0';
      if (!force && tv === rec.lastTv && ft.getAttribute?.(TIER_ATTR) === tv) return;
      rec.lastTv = tv;
      if (ft.getAttribute?.(TIER_ATTR) !== tv) ft.setAttribute?.(TIER_ATTR, tv);
      if (rec.host) {
        if (rec.host.getAttribute?.(HID_ATTR) !== '1' && rec.host.getAttribute?.(TIER_ATTR) !== tv) rec.host.setAttribute?.(TIER_ATTR, tv);
        return;
      }
      const exts = findExtBars(doc);
      const localExts = exts.filter((b) => b && (ft.contains?.(b) || b.parentElement === ft));
      const targets = localExts.length ? localExts : extTiers.size <= 1 ? exts : [];
      for (const b of targets) {
        if (!b || b.getAttribute?.(HID_ATTR) === '1') continue;
        if (b.getAttribute?.(TIER_ATTR) !== tv) b.setAttribute?.(TIER_ATTR, tv);
        if (b.shadowRoot && !b.shadowRoot.querySelector?.(`style[${TIER_STYLE_ATTR}="1"]`)) {
          try { const st = doc.createElement('style'); st.setAttribute(TIER_STYLE_ATTR, '1'); st.textContent = TIER_CSS; b.shadowRoot.appendChild(st); } catch {}
        }
      }
    };

    const schedTierRec = (rec, entries) => {
      if (entries && typeof entries.length === 'number') {
        let rw = NaN;
        for (let i = entries.length - 1; i >= 0; i--) {
          const w0 = entries[i]?.contentRect?.width;
          if (isFin(w0) && w0 >= 0) { rw = w0; break; }
        }
        if (isFin(rw)) { rec.pendW = rw; rec.hasPendW = true; }
      } else {
        rec.hasPendW = false;
      }
      if (!rec.raf && mode !== 'off') {
        const w = gW();
        rec.raf = typeof w?.requestAnimationFrame === 'function' ? w.requestAnimationFrame(() => applyTierRec(rec, false)) : (applyTierRec(rec, false), 0);
      }
    };

    const ensWinResize = () => {
      const w = gW();
      if (!winResOff && w && typeof w.addEventListener === 'function') {
        const onR = () => {
          for (const it of insts.values()) {
            schedTierRec(it, null);
            if (it.xCard && !it.xCard.hidden) it.clampCardX?.(it.xCard);
          }
          for (const et of extTiers.values()) schedTierRec(et, null);
        };
        w.addEventListener('resize', onR, { passive: true });
        winResOff = () => w.removeEventListener?.('resize', onR);
      }
    };

    const attachTierRec = (rec) => {
      const w = gW();
      if (!w || !rec?.anc || mode === 'off') return;
      if (!rec.ro && typeof w.ResizeObserver === 'function') {
        try {
          rec.ro = new w.ResizeObserver((entries) => schedTierRec(rec, entries));
          rec.ro.observe(rec.anc);
        } catch {}
      }
      ensWinResize();
      if (!rec.lastTv || !rec.ro) applyTierRec(rec, true);
    };

    const detachTierRec = (rec) => {
      if (!rec) return;
      try { if (rec.raf) gW()?.cancelAnimationFrame?.(rec.raf); rec.ro?.disconnect?.(); rec.anc?.removeAttribute?.(TIER_ATTR); } catch {}
      rec.raf = 0; rec.ro = null; rec.curTier = 0; rec.pendW = 0; rec.hasPendW = false; rec.lastTv = '';
    };

    const clrExtTiers = () => {
      for (const et of extTiers.values()) detachTierRec(et);
      extTiers.clear();
    };

    const clrTier = () => {
      for (const it of insts.values()) detachTierRec(it);
      clrExtTiers();
      try { winResOff?.(); } catch {}
      winResOff = null;
      for (const b of gD()?.querySelectorAll?.(`#${PRISM_BAR_ID},[${PRISM_BAR_ATTR}],#${BAR_ID},[id^="${BAR_ID}"],[data-ag-pulse-bar]`) || []) {
        try { b.removeAttribute?.(TIER_ATTR); b.shadowRoot?.querySelector?.(`style[${TIER_STYLE_ATTR}="1"]`)?.remove?.(); } catch {}
      }
    };

    const ensTierObs = () => {
      const doc = gD();
      if (!doc || mode === 'off') return;
      if (insts.size > 0) {
        clrExtTiers();
        for (const it of insts.values()) attachTierRec(it);
        return;
      }
      const fts = findAnchors(doc, true);
      const ftSet = new Set(fts);
      for (const [anc, et] of extTiers) {
        if (!ftSet.has(anc) || !isConn(doc, anc)) { detachTierRec(et); extTiers.delete(anc); }
      }
      for (const ft of fts) {
        let et = extTiers.get(ft);
        if (!et) {
          et = { anc: ft, host: null, ro: null, raf: 0, curTier: 0, pendW: 0, hasPendW: false, lastTv: '' };
          extTiers.set(ft, et);
        }
        attachTierRec(et);
      }
    };

    const bindHook = () => {
      const w = gW();
      if (!w) return;
      if (!mRes) {
        mRes = (id, pl) => {
          const it = pend.get(id);
          if (!it) return;
          clearTimeout(it.timer);
          pend.delete(id);
          if (pl && pl.connection !== 'local-estimate' && pl.groups?.length > 0) {
            const prev = it.cid ? snapByCid.get(it.cid) : null;
            const keepSpeed = !pl.speed && prev?.speed;
            const keepConvs = !pl.conversations?.length && prev?.conversations?.length;
            const merged = keepSpeed || keepConvs
              ? { ...pl, ...(keepSpeed ? { speed: prev.speed } : {}), ...(keepConvs ? { conversations: prev.conversations } : {}) }
              : pl;
            if (it.cid) {
              snapByCid.set(it.cid, merged);
              if (snapByCid.size > 32) snapByCid.delete(snapByCid.keys().next().value);
            }
            if (it.cid && (!lastSnap || resolveActiveInst()?.cid === it.cid)) lastSnap = merged;
          }
          it.resolve(pl);
        };
      }
      if (w.__agPrismMetricsResolve !== mRes) w.__agPrismMetricsResolve = mRes;
    };

    const clrWait = () => {
      if (waitTm !== null) { clearTimeout(waitTm); waitTm = null; }
      if (rescTm !== null) { clearTimeout(rescTm); rescTm = null; }
    };
    const clrPoll = () => {
      if (pollTm !== null) { clearInterval(pollTm); pollTm = null; }
    };
    const hasBlurAttr = (d) => {
      const r = d?.documentElement;
      if (!r?.hasAttribute?.('data-ag-cs-win-blur')) return false;
      return r.getAttribute?.('data-ag-cs-win-blur') !== '0';
    };
    const isBlur = () => { const d = gD(); return Boolean(d?.hidden || hasBlurAttr(d) || winBlur); };
    const clrBlur = () => { try { blurOff?.(); blurObs?.disconnect?.(); } catch {} blurOff = blurObs = null; winBlur = pollSusp = false; };
    const startPoll = () => {
      clrPoll();
      if (insts.size === 0 || mode === 'off') return;
      if (mode !== 'on' && (yielded || hasExt(null, true))) {
        yielded = true;
        unmountFb(true);
        return;
      }
      if (isBlur()) { pollSusp = true; return; }
      pollSusp = false;
      pollTm = setInterval(() => {
        if (isBlur()) {
          if (blurOff || blurObs) { pollSusp = true; clrPoll(); }
          return;
        }
        if (mode !== 'on' && (yielded || hasExt(null, true))) {
          yielded = true;
          unmountFb(true);
          ensTierObs();
          return;
        }
        void refresh();
      }, 4000);
      pollTm?.unref?.();
    };
    const syncBlur = (res) => {
      if (insts.size === 0 || mode === 'off') { clrPoll(); pollSusp = false; return; }
      if (mode !== 'on' && (yielded || hasExt(null, true))) {
        yielded = true;
        pollSusp = false;
        unmountFb(true);
        ensTierObs();
        return;
      }
      if (isBlur()) { pollSusp = true; clrPoll(); return; }
      const was = pollSusp; pollSusp = false;
      if (pollTm === null) startPoll();
      if (was && res) void refresh();
    };
    const ensBlur = () => {
      const w = gW(), d = gD();
      if (!w || !d) return;
      if (!blurOff && typeof w.addEventListener === 'function') {
        const onB = () => { winBlur = true; syncBlur(false); }, onF = () => { winBlur = false; syncBlur(true); }, onV = () => { if (!gD()?.hidden) winBlur = false; syncBlur(!gD()?.hidden); };
        w.addEventListener('blur', onB); w.addEventListener('focus', onF); d.addEventListener?.('visibilitychange', onV);
        blurOff = () => { w.removeEventListener?.('blur', onB); w.removeEventListener?.('focus', onF); d.removeEventListener?.('visibilitychange', onV); };
      }
      if (!blurObs && typeof w.MutationObserver === 'function' && d.documentElement) {
        try { blurObs = new w.MutationObserver(() => { const b = hasBlurAttr(gD()); if (!b) winBlur = false; syncBlur(!b); }); blurObs.observe(d.documentElement, { attributes: true, attributeFilter: ['data-ag-cs-win-blur'] }); } catch {}
      }
    };
    const clrSeat = () => {
      if (healTm !== null) { clearTimeout(healTm); healTm = null; }
      if (seatObs) { try { seatObs.disconnect(); } catch {} seatObs = null; }
      if (popOff) { try { popOff(); } catch {} popOff = null; }
      cachedSidebarEl = cachedChatScrollEl = cachedComposerEl = null;
      lastSeatCacheAt = 0;
      clrTier();
    };

    const isConv = (doc, w, anc) => {
      if (!doc || anc?.closest?.('.agy-home') || doc.querySelector?.('.agy-home, [data-testid="home-greeting"]')) return false;
      const pn = w?.location?.pathname;
      if (typeof pn === 'string' && pn && !/\/c\/[0-9a-f-]{8,}/i.test(pn)) {
        if (!doc.querySelector?.('[data-testid="conversation-view"]') && !anc?.closest?.('[data-cascade-id]') && !doc.querySelector?.('[data-cascade-id]')) {
          return false;
        }
      }
      return true;
    };

    const HIDE_PROPS = 'position:fixed|left:-9999px|top:-9999px|width:1px|height:1px|opacity:0|pointer-events:none|visibility:hidden|overflow:hidden'.split('|').map((s) => s.split(':'));

    const findExtBars = (doc) => {
      if (!doc) return [];
      const seen = new Set(), out = [], add = (el) => { if (el && !seen.has(el)) { seen.add(el); out.push(el); } };
      if (typeof doc.querySelectorAll === 'function') {
        try {
          const s = doc.querySelectorAll('#' + BAR_ID + ',[id^="' + BAR_ID + '"],[data-ag-pulse-bar="true"]');
          for (let i = 0; i < s.length; i++) add(s[i]);
        } catch {}
      }
      if (typeof doc.getElementById === 'function') add(doc.getElementById(BAR_ID));
      return out;
    };

    const purgeOrphans = (doc) => {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      const live = new Set();
      for (const it of insts.values()) live.add(it.host);
      const list = doc.querySelectorAll('[' + FALLBACK_ATTR + '="1"], #' + PRISM_BAR_ID + ', [' + PRISM_BAR_ATTR + ']');
      for (let i = 0; i < list.length; i++) {
        if (!live.has(list[i])) try { list[i].remove(); } catch {}
      }
    };

    const usableExt = (doc, b) => {
      if (!b || b.getAttribute?.(FALLBACK_ATTR) === '1' || !isConn(doc, b)) return false;
      if (b.getAttribute?.(HID_ATTR) === '1' || b.getAttribute?.('data-layout') === 'blocked' || b.hidden === true) return false;
      if (b.style && b.style.display === 'none') return false;
      if (doc && doc.body && (b.parentElement === doc.body || b.parentNode === doc.body)) return false;
      if (b.closest?.('.agy-home')) return false;
      return true;
    };

    const hasExt = (barsArg, knownConv = false) => {
      const w = gW(), doc = gD();
      if (!w || !doc || (!knownConv && !isConv(doc, w))) { extBarRef = null; return false; }
      const bars = barsArg || findExtBars(doc);
      let sawDead = false;
      for (let i = 0; i < bars.length; i++) {
        const b = bars[i];
        if (!b || b.getAttribute?.(FALLBACK_ATTR) === '1' || !isConn(doc, b) || b.getAttribute?.(HID_ATTR) === '1') continue;
        if (usableExt(doc, b)) { detAt = 0; extBarRef = b; return true; }
        sawDead = true;
      }
      extBarRef = null;
      if (sawDead) return false;
      const sig = [
        w.__agPulseRuntimeOwner ? String(w.__agPulseRuntimeOwner) : '',
        w.__agPulseRuntimeBridge ? 'b' : '',
        w.__agPulseInlineInstalled && !extGuardHeld ? '1' : '',
        w.agPulseHost && !w.agPulseHost.__prismFallback ? 'h' : '',
      ].join('|');
      if (sig !== '|||') {
        const now = Date.now();
        if (sig !== lastSig) { lastSig = sig; detAt = now; return true; }
        if (!detAt) detAt = now;
        return now - detAt < GRACE_MS;
      }
      lastSig = '';
      detAt = 0;
      return false;
    };

    const showExt = () => {
      if (extGuardHeld) {
        extGuardHeld = false;
        const w = gW();
        if (w && !w.__agPulseDispose) w.__agPulseInlineInstalled = false;
      }
      const bars = findExtBars(gD());
      for (let i = 0; i < bars.length; i++) {
        const b = bars[i];
        if (b && b.getAttribute?.(HID_ATTR) === '1') {
          b.removeAttribute(HID_ATTR);
          if (b.style) {
            if (typeof b.style.removeProperty === 'function') {
              b.style.removeProperty('display');
              for (let j = 0; j < HIDE_PROPS.length; j++) b.style.removeProperty(HIDE_PROPS[j][0]);
            } else {
              b.style.opacity = '';
              b.style.position = '';
              b.style.pointerEvents = '';
            }
          }
        }
      }
    };

    const hideExt = (disposeExt = false) => {
      extBarRef = null;
      if (disposeExt) {
        const w = gW();
        if (w) {
          try { w.__agPulseDispose?.(); } catch {}
          w.__agPulseInlineInstalled = true;
          extGuardHeld = true;
        }
      }
      const bars = findExtBars(gD());
      for (let i = 0; i < bars.length; i++) {
        const b = bars[i];
        if (b && b.getAttribute?.(FALLBACK_ATTR) !== '1') {
          b.setAttribute(HID_ATTR, '1');
          if (b.style) {
            b.style.removeProperty?.('display');
            if (typeof b.style.setProperty === 'function') {
              for (let j = 0; j < HIDE_PROPS.length; j++) b.style.setProperty(HIDE_PROPS[j][0], HIDE_PROPS[j][1], 'important');
            } else {
              b.style.position = 'fixed';
              b.style.left = '-9999px';
              b.style.opacity = '0';
              b.style.pointerEvents = 'none';
            }
          }
        }
      }
    };

    const ensBridge = () => {
      const w = gW();
      if (!w) return;
      bindHook();
      if (!mApi) {
        mApi = { __prismOwned: true, getMetrics: (inp) => reqSnap(inp), getLatestSnapshot: () => lastSnap };
      }
      w.__agPrismMetricsBridge = mApi;
    };

    const rmHost = () => {
      const w = gW();
      if (hasHost && w?.agPulseHost?.__prismFallback) delete w.agPulseHost;
      hasHost = false;
    };

    const ensHost = () => {
      const w = gW();
      if (!w) return;
      ensBridge();
      if (!w.agPulseHost || typeof w.agPulseHost.getMetrics !== 'function') {
        w.agPulseHost = {
          __prismFallback: true,
          getMetrics: (inp) => reqSnap(inp),
          getLatestSnapshot: () => lastSnap,
          getPreferences: () => Promise.resolve({ language: resolveCurLang() }),
          setPreferences: (v) => Promise.resolve(v || {}),
          report: () => {},
        };
        hasHost = true;
      }
    };

    const disposeInst = (it, notifyBridge = true) => {
      if (!it) return;
      detachTierRec(it);
      try {
        if (it.xCard) it.xCard.hidden = true;
        if (it.sCard) it.sCard.hidden = true;
        if (notifyBridge) gW()?.__agPulseExternalBridge?.({ event: 'dispose', host: it.host });
      } catch {}
      try { it.host.remove(); } catch {}
      if (activeHost === it.host) activeHost = null;
      instByHost.delete(it.host);
      insts.delete(it.anc);
    };

    const unmountFb = (keepBridge = false) => {
      clrWait();
      clrPoll();
      clrBlur();
      if (docOff) { try { docOff(); } catch {} docOff = null; }
      if (!keepBridge) {
        clrSeat();
        for (const it of pend.values()) { clearTimeout(it.timer); it.resolve(null); }
        pend.clear();
        rmHost();
      }
      const list = Array.from(insts.values());
      for (let i = 0; i < list.length; i++) disposeInst(list[i], false);
      if (list.length > 0) {
        try { gW()?.__agPulseExternalBridge?.({ event: 'dispose' }); } catch {}
      }
      purgeOrphans(gD());
      activeHost = null;
    };

    const detCid = (node, multiPane = false) => {
      try {
        const cid = node?.closest?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id');
        if (cid && GUID_RE.test(cid)) return cid;
        const cv = node?.closest?.('[data-testid="conversation-view"]');
        const cvCid = cv?.getAttribute?.('data-cascade-id') || cv?.querySelector?.('[data-cascade-id]')?.getAttribute?.('data-cascade-id');
        if (cvCid && GUID_RE.test(cvCid)) return cvCid;
        if (!multiPane) {
          const m = gW()?.location?.pathname?.match?.(/\/c\/([0-9a-f-]{36})/i);
          if (m) return m[1];
        }
        return null;
      } catch { return null; }
    };

    const estSnap = (node = null) => {
      const doc = gD();
      const scope = node?.closest?.('[data-testid="conversation-view"]') || doc;
      const now = Date.now();
      const cached = scope ? locSnaps.get(scope) : null;
      if (cached && now - cached.at < 5000) return cached.snap;
      let model = 'Gemini 4', chars = 0;
      try {
        const tr = scope?.querySelector?.('[data-testid="model-selector-trigger"]') || doc?.querySelector?.('[data-testid="model-selector-trigger"]');
        const lb = tr?.getAttribute?.('aria-label') || tr?.textContent?.trim();
        if (lb) model = lb;
        const vw = scope && scope !== doc ? scope : doc?.querySelector?.('[data-testid="conversation-view"]');
        if (vw && typeof vw.querySelectorAll === 'function') {
          const ts = vw.querySelectorAll('[data-testid="planner-response-text"],[data-testid="agent-response"],[data-testid="user-message-bubble"]');
          if (ts?.length > 0) {
            const n = Math.min(4, ts.length);
            let s = 0;
            for (let i = ts.length - n; i < ts.length; i++) s += (ts[i].textContent || '').length;
            chars = Math.round((s / n) * ts.length);
          }
        } else if (typeof vw?.textContent === 'string') chars = vw.textContent.length;
      } catch {}
      const maxTokens = 512000, usedTokens = Math.max(4200, Math.min(maxTokens, Math.round(chars / 3.2) + 8400));
      const usedFraction = Math.min(0.98, usedTokens / maxTokens);
      const snap = {
        connection: 'local-estimate',
        speed: { model, tps: null, latestTps: null, ttftSeconds: null, rounds: 0, cacheHitRate: null, totalTokens: usedTokens, context: { model, usedTokens, maxTokens, usedFraction, sampledAt: now } },
        groups: [],
      };
      if (scope) locSnaps.set(scope, { at: now, snap });
      return snap;
    };

    const reqSnap = (inp, scopeNode = null) => {
      const w = gW();
      bindHook();
      const si = inp && typeof inp === 'object' ? { ...inp } : {};
      if (si.usageSync) delete si.usageSync;
      const cid = typeof si.conversationId === 'string' ? si.conversationId : null;
      const fallbackSnap = () => (cid && snapByCid.get(cid)) || estSnap(scopeNode);
      if (w && typeof w[METRICS_BINDING] === 'function') {
        return new Promise((resolve) => {
          const cap = Math.max(8, insts.size * 3);
          if (pend.size >= cap) { resolve(fallbackSnap()); return; }
          const id = ++reqSeq;
          const timeoutMs = si.force || si.quotaRefresh ? 10000 : 4500;
          const timer = setTimeout(() => { pend.delete(id); resolve(fallbackSnap()); }, timeoutMs);
          pend.set(id, { resolve, timer, cid });
          try {
            w[METRICS_BINDING](JSON.stringify({ id, input: si }));
          } catch {
            clearTimeout(timer);
            pend.delete(id);
            resolve(fallbackSnap());
          }
        });
      }
      return Promise.resolve(estSnap(scopeNode));
    };

    const resolveCurLang = () => {
      const doc = gD();
      const docEl = doc?.documentElement;
      const attr = String(docEl?.getAttribute?.('data-ag-cs-lang') || '').trim();
      const htmlLang = String(docEl?.getAttribute?.('lang') || '').trim();
      const cand =
        (attr && attr.toLowerCase() !== 'auto' ? attr : '') ||
        (expLang && expLang.toLowerCase() !== 'auto' ? expLang : '') ||
        (htmlLang && htmlLang.toLowerCase() !== 'auto' ? htmlLang : '');
      return normFbLang(cand, gW(), doc);
    };
    const gStr = () => FB_I18N[resolveCurLang()] || FB_I18N.en;
    const syncLblsFor = (sr) => {
      if (!sr) return;
      const t = gStr(), ns = sr.querySelectorAll?.('[data-fb-i18n]') || [];
      for (let i = 0; i < ns.length; i++) {
        const k = ns[i].getAttribute('data-fb-i18n');
        if (k && typeof t[k] === 'string' && ns[i].textContent !== t[k]) ns[i].textContent = t[k];
      }
    };

    const applySnapToInst = (it, snap) => {
      if (!it || !it.sr || !it.host) return;
      if (snap && typeof snap === 'object') {
        it.snap = snap;
        if (it.cid) {
          snapByCid.set(it.cid, snap);
          if (snapByCid.size > 32) snapByCid.delete(snapByCid.keys().next().value);
        }
        const act = resolveActiveInst();
        if (!lastSnap || !act || act === it) lastSnap = snap;
      }
      const sr = it.sr, fbEl = it.host;
      const sp = snap?.speed || {}, ctx = sp.context || {};
      const maxTok = isFin(ctx.maxTokens) && ctx.maxTokens > 0 ? ctx.maxTokens : 512000;
      const rawUsed = isFin(ctx.usedTokens) && ctx.usedTokens >= 0 ? ctx.usedTokens : null;
      const uf = isFin(ctx.usedFraction)
        ? Math.max(0, Math.min(1, ctx.usedFraction))
        : (rawUsed !== null && maxTok > 0 ? Math.max(0, Math.min(1, rawUsed / maxTok)) : 0);
      const uTok = rawUsed !== null ? rawUsed : Math.round(uf * maxTok);
      const pct = Math.round(uf * 100), rem = Math.max(0, 100 - pct);
      const model = ctx.model || sp.model || 'Antigravity Model';
      const tot = sp.taskUsage?.total?.totalTokens ?? sp.tokens?.totalTokens ?? sp.cache?.totalTokens ?? sp.totalTokens ?? 0;
      const hit = isFin(sp.cache?.hitRate) ? sp.cache.hitRate : sp.cacheHitRate;
      const subs = Number(sp.taskUsage?.subagents || 0);
      const proc = snap?.collection?.state === 'processing';

      if (proc) fbEl.setAttribute('data-collection', 'processing');
      else fbEl.removeAttribute('data-collection');

      const t = gStr();
      syncLblsFor(sr);
      const sT = (id, v) => { const e = sr.getElementById(id), s = String(v); if (e && e.textContent !== s) e.textContent = s; };
      sT('rounds', sp.rounds > 0 ? `${sp.rounds}r` : '—');
      sT('tps', isFin(sp.tps) && sp.tps > 0 ? sp.tps.toFixed(1) : '—');
      sT('cache-total', `${fmtTok(tot > 0 ? tot : uTok)} tok`);
      sT('cache-rate', isFin(hit) ? `${(hit * 100).toFixed(1)}%` : '—');

      const sb = sr.getElementById('subagent-badge');
      if (sb) {
        if (subs > 0) {
          sb.hidden = false;
          const bt = t.agents(subs);
          if (sb.textContent !== bt) sb.textContent = bt;
        } else sb.hidden = true;
      }

      const fmtK1 = (n) => {
        if (!isFin(n) || n < 0) return '0';
        if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
        if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
        return String(Math.round(n));
      };
      sT('context-percent', `${pct}%`);
      sT('ctx-head-tok', `${fmtK1(uTok)} / ${fmtK1(maxTok)} (${pct}%)`);
      sT('ttft', typeof sp.ttftSeconds === 'number' ? `${sp.ttftSeconds.toFixed(2)}s` : '—');
      sT('latest-rate', typeof sp.latestTps === 'number' ? `${sp.latestTps.toFixed(1)} tok/s` : '—');
      const rateVal = isFin(sp.tps) && sp.tps > 0 ? sp.tps : (isFin(sp.latestTps) && sp.latestTps > 0 ? sp.latestTps : null);
      const ttftVal = isFin(sp.ttftSeconds) && sp.ttftSeconds > 0 ? sp.ttftSeconds : null;
      const spdStr = rateVal && ttftVal ? `${rateVal.toFixed(1)} tok/s · ${ttftVal.toFixed(1)}s` : rateVal ? `${rateVal.toFixed(1)} tok/s` : ttftVal ? `${ttftVal.toFixed(1)}s` : '—';
      sT('ctx-speed', spdStr);
      sT('ctx-cache', isFin(hit) ? `${(hit * 100).toFixed(1)}%` : '—');
      const sysF = uf > 0 ? Math.min(uf * 0.34, Math.max(0.02, Math.min(0.12, 14000 / maxTok))) : 0;
      const remF = Math.max(0, uf - sysF);
      const mSec = isFin(sp.modelSeconds) && sp.modelSeconds > 0 ? sp.modelSeconds : 0;
      const tSec = isFin(sp.toolSeconds) && sp.toolSeconds > 0 ? sp.toolSeconds : 0;
      const toolShare = mSec + tSec > 0.05 ? (tSec > 0 ? Math.max(0.04, Math.min(0.42, tSec / (mSec + tSec))) : 0) : (sp.toolSeconds === 0 ? 0 : 0.24);
      const toolF = remF * toolShare;
      const msgF = Math.max(0, remF - toolF);
      const freeF = Math.max(0, 1 - uf);
      sT('ctx-msg-tok', fmtK1(msgF * maxTok));
      sT('ctx-msg-pct', `${(msgF * 100).toFixed(1)}%`);
      sT('ctx-tool-tok', fmtK1(toolF * maxTok));
      sT('ctx-tool-pct', `${(toolF * 100).toFixed(1)}%`);
      sT('ctx-sys-tok', fmtK1(sysF * maxTok));
      sT('ctx-sys-pct', `${(sysF * 100).toFixed(1)}%`);
      sT('ctx-free-tok', fmtK1(freeF * maxTok));
      sT('ctx-free-pct', `${(freeF * 100).toFixed(1)}%`);
      const segDefs = [['ctx-seg-msg', 'ctx-seg ctx-seg-msg', msgF], ['ctx-seg-tool', 'ctx-seg ctx-seg-tool', toolF], ['ctx-seg-sys', 'ctx-seg ctx-seg-sys', sysF]];
      const visSegs = [];
      for (let i = 0; i < segDefs.length; i++) {
        const [id, baseCls, frac] = segDefs[i];
        const el = sr.getElementById(id);
        if (!el) continue;
        const f = isFin(frac) && frac > 0 ? Math.min(1, frac) : 0;
        el.hidden = f <= 0;
        if (el.style) el.style.width = f > 0 ? `${(f * 100).toFixed(2)}%` : '0%';
        if (f > 0) visSegs.push([el, baseCls]);
        else if (el.className !== baseCls) el.className = baseCls;
      }
      for (let i = 0; i < visSegs.length; i++) {
        const [el, baseCls] = visSegs[i];
        const cls = baseCls + (i === 0 ? ' is-first' : '') + (i === visSegs.length - 1 ? ' is-last' : '');
        if (el.className !== cls) el.className = cls;
      }
      sT('context-summary', t.summary(pct, rem));
      sT('context-tokens', `${fmtTok(uTok)} / ${fmtTok(maxTok)} tok`);
      sT('context-model', subs > 0 ? `${model} · ${t.agents(subs)}` : model);
      const noteEl = sr.getElementById('context-note');
      if (noteEl) {
        noteEl.hidden = true;
        if (noteEl.textContent) noteEl.textContent = '';
      }

      const pctNum = uf * 100;
      const ctxLvl = pctNum >= 88 ? 'crit' : pctNum >= 75 ? 'warn' : '';
      if (it.xCard) {
        if (ctxLvl) {
          if (it.xCard.getAttribute?.('data-ctx-level') !== ctxLvl) it.xCard.setAttribute?.('data-ctx-level', ctxLvl);
        } else {
          it.xCard.removeAttribute?.('data-ctx-level');
        }
      }
      if (it.xChip) {
        const xLbl = `${t.ctxHeading} ${pct}%`;
        if (it.xChip.getAttribute?.('aria-label') !== xLbl) it.xChip.setAttribute?.('aria-label', xLbl);
      }
      const ringCol = pctNum >= 88 ? '#ef4444' : pctNum >= 75 ? '#f59e0b' : '#2589ff';
      const fl = sr.getElementById('context-fill');
      if (fl?.style) {
        fl.style.width = `${pct}%`;
        fl.style.setProperty('background', ringCol, 'important');
      }
      const rg = sr.getElementById('context-ring');
      rg?.style?.setProperty?.('--used-angle', `${Math.round(uf * 360)}deg`);
      const arc = sr.getElementById('context-ring-arc');
      if (arc?.style) {
        const clampedUf = Math.max(0, Math.min(1, uf));
        arc.style.strokeDashoffset = (100 * (1 - clampedUf)).toFixed(2);
        arc.style.strokeOpacity = clampedUf > 0 ? '1' : '0';
        arc.style.setProperty('stroke', ringCol, 'important');
      }
      try { gW()?.__agPulseExternalBridge?.({ event: 'render', data: snap, host: fbEl, conversationId: it.cid }); } catch {}
    };

    const isHidAnc = (el) => {
      if (!el || el.hidden === true || el.style?.display === 'none') return true;
      if (el.closest?.('.agy-home, aside, [data-testid="conversation-list-sidebar"], [data-testid="conversation-row-sidebar"], [data-testid="subagent-tab-conversation"], [hidden], [inert], [aria-hidden="true"], .hidden')) return true;
      try {
        if (typeof el.checkVisibility === 'function') {
          return !el.checkVisibility({ checkVisibilityCSS: true });
        }
        const w = gW();
        if (w?.getComputedStyle) {
          const cs0 = w.getComputedStyle(el);
          if (cs0 && (cs0.display === 'none' || cs0.visibility === 'hidden')) return true;
          for (let cur = el.parentElement, d = 1; cur && cur.nodeType === 1 && d < 12; cur = cur.parentElement, d++) {
            if (cur.hidden === true || cur.style?.display === 'none') return true;
            const cs = w.getComputedStyle(cur);
            if (cs && cs.display === 'none') return true;
          }
        }
        if (typeof el.getBoundingClientRect === 'function') {
          const r = el.getBoundingClientRect();
          if (r && r.width === 0 && r.height === 0 && el.offsetParent === null) return true;
        }
      } catch {}
      return false;
    };
    const isTopWrap = (p) => {
      if (!p) return true;
      const c = String(p.className || '').trim();
      return Boolean(c && /\bmin-w-0\b/.test(c) && !/\b(?:flex|inline-flex|agy-composer-footer)\b/.test(c));
    };

    const findAnchors = (doc, knownConv = false) => {
      if (!doc) return [];
      const w = gW();
      if (!knownConv && !isConv(doc, w)) return [];
      const out = [], seen = new Set();
      let rawFts = typeof doc.querySelectorAll === 'function' ? Array.from(doc.querySelectorAll(FT_SEL)) : [];
      if (rawFts.length === 0 && typeof doc.querySelector === 'function') {
        const oneFt = doc.querySelector(FT_SEL);
        if (oneFt) rawFts = [oneFt];
      }
      const boxMap = new Map();
      for (let i = 0; i < rawFts.length; i++) {
        const ft = rawFts[i];
        if (!ft || seen.has(ft) || isHidAnc(ft) || (!knownConv && !isConv(doc, w, ft))) continue;
        const box = ft.closest?.('[data-testid="agent-input-box"]') || null;
        if (box) {
          const prev = boxMap.get(box);
          if (prev) {
            if (/\bagy-composer-footer\b/.test(String(ft.className || '')) && !/\bagy-composer-footer\b/.test(String(prev.className || ''))) {
              const idx = out.indexOf(prev);
              if (idx >= 0) out[idx] = ft;
              seen.delete(prev);
              seen.add(ft);
              boxMap.set(box, ft);
            }
            continue;
          }
          boxMap.set(box, ft);
        }
        seen.add(ft);
        out.push(ft);
      }
      if (out.length > 0) return out;
      let mbs = typeof doc.querySelectorAll === 'function' ? Array.from(doc.querySelectorAll('[data-testid="model-selector-trigger"]')) : [];
      if (mbs.length === 0 && typeof doc.querySelector === 'function') {
        const oneMb = doc.querySelector('[data-testid="model-selector-trigger"]');
        if (oneMb) mbs = [oneMb];
      }
      for (let i = 0; i < mbs.length; i++) {
        const mb = mbs[i], anc = mb?.parentElement;
        if (anc && !seen.has(anc) && !isHidAnc(mb) && !isTopWrap(anc) && (knownConv || isConv(doc, w, mb))) {
          seen.add(anc);
          out.push(anc);
        }
      }
      return out;
    };

    const hasAnyAnchor = (doc, knownConv = false) => {
      if (!doc) return false;
      const w = gW();
      if (!knownConv && !isConv(doc, w)) return false;
      const ft = doc.querySelector?.(FT_SEL);
      if (ft && !isHidAnc(ft) && (knownConv || isConv(doc, w, ft))) return true;
      const mb = doc.querySelector?.('[data-testid="model-selector-trigger"]');
      const anc = mb?.parentElement;
      return Boolean(anc && !isHidAnc(mb) && !isTopWrap(anc) && (knownConv || isConv(doc, w, mb)));
    };

    const seatIn = (anc, el) => {
      if (!anc || !el) return false;
      const kids = anc.children || [];
      if (/\bagy-composer-footer\b/.test(String(anc.className || '')) && kids.length >= 2 && typeof anc.insertBefore === 'function') {
        const last = kids[kids.length - 1];
        if (last && last !== el) { anc.insertBefore(el, last); return true; }
      }
      anc.appendChild(el);
      return true;
    };

    const closeCards = (it, notify = false) => {
      if (!it || (!it.xCard || it.xCard.hidden) && (!it.sCard || it.sCard.hidden)) return false;
      if (it.xCard) {
        it.xCard.hidden = true;
        if (it.xCard.style) { it.xCard.style.right = ''; it.xCard.style.left = ''; }
      }
      if (it.sCard) {
        it.sCard.hidden = true;
        if (it.sCard.style) { it.sCard.style.right = ''; it.sCard.style.left = ''; }
      }
      it.xChip?.setAttribute('aria-expanded', 'false');
      it.sChip?.setAttribute('aria-expanded', 'false');
      if (notify) {
        try { gW()?.__agPulseExternalBridge?.({ event: 'card', host: it.host, open: false }); } catch {}
      }
      return true;
    };

    const ensDocClick = (doc) => {
      if (docOff || !doc || typeof doc.addEventListener !== 'function') return;
      const onDoc = (ev) => {
        const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : null;
        for (const it of insts.values()) {
          if (path ? path.includes(it.host) : (ev?.target === it.host || it.host.contains?.(ev?.target))) continue;
          closeCards(it, true);
        }
      };
      const onKey = (ev) => {
        if (ev?.key !== 'Escape') return;
        for (const it of insts.values()) closeCards(it, true);
      };
      doc.addEventListener('pointerdown', onDoc, true);
      doc.addEventListener('click', onDoc);
      doc.addEventListener('keydown', onKey, true);
      docOff = () => {
        doc.removeEventListener('pointerdown', onDoc, true);
        doc.removeEventListener('click', onDoc);
        doc.removeEventListener('keydown', onKey, true);
      };
    };

    const refreshInst = async (it) => {
      const doc = gD();
      if (!it || !doc || !isConn(doc, it.host) || mode === 'off') return null;
      const cid = detCid(it.host, insts.size > 1);
      it.cid = cid;
      const snap = await reqSnap({ conversationId: cid, force: false }, it.host);
      if (insts.get(it.anc) === it && isConn(gD(), it.host)) applySnapToInst(it, snap);
      return snap;
    };

    const createBarInst = (doc, anc) => {
      const w = gW();
      const E = (t, a, k) => mk(doc, t, a, k);
      const host = E('div', {
        [FALLBACK_ATTR]: '1',
        [PRISM_BAR_ATTR]: 'true',
        'data-ag-owned': '1',
        'data-ag-no-i18n': '',
        translate: 'no',
        'data-no-translate': 'true',
        'data-ag-localization-skip': 'true',
        'data-agy-no-translate': 'true',
        'data-antigravity-zh-skip': '1',
      });
      if (typeof host.attachShadow !== 'function') return null;
      const sr = host.attachShadow({ mode: 'open' });
      sr.appendChild(E('style', { text: SHADOW_CSS }));

      const t0 = gStr();
      const sChip = E('button', { type: 'button', cls: 'chip', 'data-card': 'speed' }, [
        E('span', { cls: 'rounds dim', id: 'rounds', text: '—' }),
        E('strong', { id: 'tps', text: '—' }),
        E('span', { cls: 'dim', text: 'tok/s' }),
      ]);
      const cChip = E('button', { type: 'button', cls: 'chip', 'data-card': 'cache' }, [
        E('span', { cls: 'cache-total', id: 'cache-total', text: '—' }),
        E('span', { cls: 'sub-badge', id: 'subagent-badge', hidden: true, text: '' }),
        E('span', { cls: 'dim', text: '·' }),
        E('span', { 'data-i18n': 'cache', 'data-fb-i18n': 'cache', text: t0.cache }),
        E('strong', { id: 'cache-rate', text: '—' }),
      ]);
      const svgNS = 'http://www.w3.org/2000/svg';
      const mkSvgEl = (tag, attrs) => {
        const el = doc.createElementNS ? doc.createElementNS(svgNS, tag) : doc.createElement(tag);
        if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
        return el;
      };
      const ringSvg = mkSvgEl('svg', { viewBox: '0 0 18 18', class: 'ring-svg', 'aria-hidden': 'true' });
      ringSvg.appendChild(mkSvgEl('circle', { class: 'ring-bg', cx: '9', cy: '9', r: '6.5', pathLength: '100', fill: 'none', 'stroke-width': '2.3' }));
      ringSvg.appendChild(mkSvgEl('circle', { class: 'ring-fg', id: 'context-ring-arc', cx: '9', cy: '9', r: '6.5', pathLength: '100', fill: 'none', 'stroke-width': '2.3', 'stroke-linecap': 'round', transform: 'rotate(-90 9 9)', 'stroke-dasharray': '100', 'stroke-dashoffset': '100', style: 'stroke-opacity:0' }));
      const xChip = E('button', { type: 'button', cls: 'chip', 'data-card': 'context', 'aria-expanded': 'false', 'aria-label': `${t0.ctxHeading} 0%` }, [
        E('span', { cls: 'context-ring', id: 'context-ring' }, [ringSvg]),
        E('span', { cls: 'context-label dim', 'data-i18n': 'contextShort', text: 'Ctx' }),
        E('strong', { id: 'context-percent', text: '0%' }),
      ]);
      const sCard = E('section', { cls: 'card', id: 'speed-card', hidden: true }, [
        E('div', { cls: 'heading' }, [E('span', { 'data-fb-i18n': 'speedHeading', text: t0.speedHeading })]),
        E('dl', null, [
          E('dt', { 'data-fb-i18n': 'ttft', text: t0.ttft }),
          E('dd', { id: 'ttft', text: '—' }),
          E('dt', { 'data-fb-i18n': 'latestRate', text: t0.latestRate }),
          E('dd', { id: 'latest-rate', text: '—' }),
        ]),
      ]);
      const mkCtxRow = (sqCls, i18nKey, label, tokId, pctId) => E('div', { cls: 'ctx-row' }, [
        E('span', { cls: 'ctx-row-l' }, [E('i', { cls: `ctx-sq ${sqCls}` }), E('span', { 'data-fb-i18n': i18nKey, text: label })]),
        E('span', { cls: 'ctx-row-tok', id: tokId, text: '—' }),
        E('span', { cls: 'ctx-row-pct', id: pctId, text: '0.0%' }),
      ]);
      const xCard = E('section', { cls: 'card context-card', id: 'context-card', hidden: true }, [
        E('div', { cls: 'heading' }, [
          E('span', { cls: 'ctx-title', 'data-fb-i18n': 'ctxHeading', text: t0.ctxHeading }),
          E('span', { cls: 'ctx-head-tok', id: 'ctx-head-tok', text: '0.0k / 512.0k (0%)' }),
        ]),
        E('strong', { id: 'context-summary', hidden: true, text: t0.summary(0, 100) }),
        E('p', { id: 'context-tokens', hidden: true, text: '— / 512K tok' }),
        E('div', { cls: 'track', id: 'context-track' }, [
          E('i', { id: 'context-fill' }),
          E('span', { cls: 'ctx-seg ctx-seg-msg', id: 'ctx-seg-msg', hidden: true }),
          E('span', { cls: 'ctx-seg ctx-seg-tool', id: 'ctx-seg-tool', hidden: true }),
          E('span', { cls: 'ctx-seg ctx-seg-sys', id: 'ctx-seg-sys', hidden: true }),
        ]),
        E('div', { cls: 'ctx-rows' }, [
          mkCtxRow('ctx-sq-msg', 'ctxMsg', t0.ctxMsg, 'ctx-msg-tok', 'ctx-msg-pct'),
          mkCtxRow('ctx-sq-tool', 'ctxTool', t0.ctxTool, 'ctx-tool-tok', 'ctx-tool-pct'),
          mkCtxRow('ctx-sq-sys', 'ctxSys', t0.ctxSys, 'ctx-sys-tok', 'ctx-sys-pct'),
          mkCtxRow('ctx-sq-free', 'ctxFree', t0.ctxFree, 'ctx-free-tok', 'ctx-free-pct'),
        ]),
        E('div', { cls: 'ctx-meta' }, [
          E('div', { cls: 'ctx-mrow' }, [E('span', { cls: 'ctx-mlbl', 'data-fb-i18n': 'ctxModel', text: t0.ctxModel }), E('span', { cls: 'ctx-mval', id: 'context-model', text: '—' })]),
          E('div', { cls: 'ctx-mrow' }, [E('span', { cls: 'ctx-mlbl', 'data-fb-i18n': 'ctxSpeed', text: t0.ctxSpeed }), E('span', { cls: 'ctx-mval', id: 'ctx-speed', text: '—' })]),
          E('div', { cls: 'ctx-mrow' }, [E('span', { cls: 'ctx-mlbl', 'data-fb-i18n': 'ctxCache', text: t0.ctxCache }), E('span', { cls: 'ctx-mval', id: 'ctx-cache', text: '—' })]),
        ]),
        E('p', { cls: 'footnote', id: 'context-note', hidden: true, text: '' }),
      ]);

      sr.appendChild(E('div', { cls: 'bar' }, [sChip, cChip, xChip]));
      sr.appendChild(sCard);
      sr.appendChild(xCard);

      const clampCardX = (card) => {
        if (!card?.style) return;
        card.style.right = '';
        card.style.left = '';
        if (card.hidden || typeof card.getBoundingClientRect !== 'function') return;
        const w = gW();
        const vw = Number(w?.innerWidth || doc?.documentElement?.clientWidth) || 0;
        if (vw <= 0) return;
        const r = card.getBoundingClientRect();
        if (!r || !isFin(r.left) || !isFin(r.right) || (r.width === 0 && r.left === 0 && r.right === 0)) return;
        const margin = 12;
        if (r.left < margin) {
          const shift = Math.min(Math.ceil(margin - r.left), Math.max(0, Math.floor(vw - margin - r.right)));
          if (shift > 0) card.style.right = `${-shift}px`;
        } else if (r.right > vw - margin) {
          const shift = Math.min(Math.ceil(r.right - (vw - margin)), Math.max(0, Math.floor(r.left - margin)));
          if (shift > 0) card.style.right = `${shift}px`;
        }
      };

      const it = {
        anc, host, sr, sChip, cChip, xChip, sCard, xCard, clampCardX,
        ro: null, raf: 0, curTier: 0, pendW: 0, hasPendW: false, lastTv: '', cid: null, snap: null,
      };

      const markAct = () => { activeHost = host; };
      host.addEventListener?.('pointerdown', markAct);
      host.addEventListener?.('focusin', markAct);

      const tog = (card, btn) => {
        const nx = Boolean(card.hidden);
        activeHost = host;
        for (const other of insts.values()) {
          if (other !== it) closeCards(other, false);
        }
        sCard.hidden = xCard.hidden = true;
        if (sCard.style) { sCard.style.right = ''; sCard.style.left = ''; }
        if (xCard.style) { xCard.style.right = ''; xCard.style.left = ''; }
        sChip.setAttribute('aria-expanded', 'false');
        xChip.setAttribute('aria-expanded', 'false');
        card.hidden = !nx;
        btn.setAttribute('aria-expanded', String(nx));
        if (nx) {
          clampCardX(card);
          void refreshInst(it);
        }
        try { w.__agPulseExternalBridge?.({ event: 'card', host, open: nx, data: it.snap || (it.cid && snapByCid.get(it.cid)) || null }); } catch {}
      };
      xChip.addEventListener('click', (e) => { e?.stopPropagation?.(); tog(xCard, xChip); });
      sChip.addEventListener('click', (e) => { e?.stopPropagation?.(); tog(sCard, sChip); });

      seatIn(anc, host);
      insts.set(anc, it);
      instByHost.set(host, it);
      attachTierRec(it);
      it.cid = detCid(host, insts.size > 1);
      const initSnap = it.cid ? snapByCid.get(it.cid) : null;
      if (initSnap) { try { applySnapToInst(it, initSnap); } catch {} }
      return it;
    };

    const reconcileBars = (doc) => {
      const w = gW();
      if (!doc || !w) return { mounted: false, added: [], reseated: [] };
      const anchors = findAnchors(doc, true);
      const ancSet = new Set(anchors);
      for (const [anc, it] of Array.from(insts.entries())) {
        if (!ancSet.has(anc) || !isConn(doc, anc)) disposeInst(it, true);
      }
      const added = [], reseated = [];
      for (let i = 0; i < anchors.length; i++) {
        const anc = anchors[i];
        const existing = insts.get(anc);
        if (existing) {
          if (!isConn(doc, existing.host) || existing.host.parentElement !== anc) {
            try {
              seatIn(anc, existing.host);
              reseated.push(existing);
            } catch {}
          }
          attachTierRec(existing);
        } else {
          const created = createBarInst(doc, anc);
          if (created) added.push(created);
        }
      }
      syncPrimaryId();
      purgeOrphans(doc);
      if (insts.size > 0) {
        clrExtTiers();
        ensDocClick(doc);
        yielded = false;
      } else {
        if (docOff) { try { docOff(); } catch {} docOff = null; }
        clrPoll();
      }
      for (let i = 0; i < added.length; i++) {
        try { w.__agPulseExternalBridge?.({ event: 'mount', host: added[i].host }); } catch {}
      }
      for (let i = 0; i < reseated.length; i++) {
        try { w.__agPulseExternalBridge?.({ event: 'mount', host: reseated[i].host }); } catch {}
      }
      return { mounted: insts.size > 0, added, reseated };
    };

    let lastHealAt = 0;
    const IGN_STREAM_SEL =
      '[data-testid="autoscroll-viewport"],[data-testid="planner-response-text"],[data-testid="agent-response"],[data-markdown-root],[data-testid="background-task-command"],[data-testid="running-items-card"],aside,[data-op-thought="1"],.ag-prism-thought-overlay,.ag-cs-conv-aura-host,.ag-cs-crab,.ag-cs-prism-rim-cv,.ag-anim-icon,.ag-cs-thinking-spark,[data-agy-hans-ui],#agy-theme-switcher,#agy-theme-menu,#antigravity-quota-widget,#antigravity-translation-audit';
    const isIgnoredStreamNode = (t) => {
      const el = t?.nodeType === 1 ? t : t?.parentElement;
      return Boolean(
        el?.closest &&
        !el.closest('.agy-composer-footer,[data-testid="input-box-bottom-toolbar"]') &&
        el.closest(IGN_STREAM_SEL)
      );
    };

    const anchorsChanged = (doc) => {
      const ancs = findAnchors(doc, true);
      if (ancs.length !== insts.size) return true;
      for (let i = 0; i < ancs.length; i++) {
        const it = insts.get(ancs[i]);
        if (!it || !isConn(doc, it.host) || it.host.parentElement !== ancs[i]) return true;
      }
      return false;
    };

    const ensSeatObs = () => {
      const w = gW(), doc = gD();
      if (!w || !doc || mode === 'off') return;
      let lastPath = String(w.location?.pathname || '');
      let forceRouteRefresh = false;
      const checkRouteOrCidChanged = () => {
        const wn = gW(), curPath = String(wn?.location?.pathname || '');
        let changed = curPath !== lastPath;
        if (changed) lastPath = curPath;
        if (insts.size > 0) {
          const multi = insts.size > 1;
          for (const it of insts.values()) {
            const nextCid = detCid(it.host, multi);
            if (nextCid !== it.cid) {
              it.cid = nextCid;
              it.snap = (nextCid && snapByCid.get(nextCid)) || null;
              changed = true;
            }
          }
        }
        return changed;
      };
      const runHeal = () => {
        healTm = null;
        lastHealAt = Date.now();
        const routeRef = forceRouteRefresh || checkRouteOrCidChanged();
        forceRouteRefresh = false;
        if (mode === 'off') return;
        const d = gD(), wn = gW();
        if (!d || !wn) return;
        if (!isConv(d, wn)) {
          yielded = false;
          if (insts.size > 0) unmountFb(true);
          hideExt(false);
          return;
        }
        if (mode === 'on') {
          hideExt(true);
          if (insts.size > 0) {
            const res = reconcileBars(d);
            if (res.added.length > 0 || routeRef) void refresh();
            else if (insts.size > 0) ensTierObs();
          } else if (findAnchors(d, true).length > 0) {
            mountFb();
          }
          return;
        }
        showExt();
        if (hasExt(null, true)) {
          yielded = true;
          unmountFb(true);
          ensTierObs();
          return;
        }
        if (insts.size > 0) {
          const res = reconcileBars(d);
          if (res.added.length > 0 || routeRef) void refresh();
          else if (insts.size > 0) ensTierObs();
        } else if (waitTm === null && findAnchors(d, true).length > 0) {
          mountFb();
        }
      };
      const schedHeal = (fast = false, forceRef = false) => {
        if (forceRef) forceRouteRefresh = true;
        if (mode === 'off' || healTm !== null) return;
        const wait = fast || Date.now() - lastHealAt >= 180 ? 45 : 180;
        healTm = setTimeout(runHeal, wait);
        healTm?.unref?.();
      };
      const refreshSeatScrollCache = (d) => {
        if (cachedSidebarEl && !isConn(d, cachedSidebarEl)) cachedSidebarEl = null;
        if (cachedChatScrollEl && !isConn(d, cachedChatScrollEl)) cachedChatScrollEl = null;
        if (cachedComposerEl && !isConn(d, cachedComposerEl)) cachedComposerEl = null;
        if ((!cachedSidebarEl || !cachedChatScrollEl || !cachedComposerEl) && d?.querySelector) {
          const now = Date.now();
          if (now - lastSeatCacheAt >= 250) {
            lastSeatCacheAt = now;
            if (!cachedSidebarEl) cachedSidebarEl = d.querySelector('[data-testid="conversation-list-sidebar"]') || null;
            if (!cachedChatScrollEl) cachedChatScrollEl = d.querySelector('[data-testid="autoscroll-viewport"]') || null;
            if (!cachedComposerEl) cachedComposerEl = d.querySelector('[data-testid="agent-input-box"]') || null;
          }
        }
      };
      if (!seatObs && typeof w.MutationObserver === 'function' && (doc.body || doc.documentElement)) {
        seatObs = new w.MutationObserver((recs) => {
          const d = gD() || doc;
          if (mode === 'off' || d.hidden) return;
          const wn = gW();
          if (yielded && mode !== 'on') {
            if (pollTm !== null) clrPoll();
            if (healTm !== null) return;
            const curPath = String(wn?.location?.pathname || '');
            if (curPath !== lastPath) {
              schedHeal(true, true);
              return;
            }
            const extHealthy = Boolean(extBarRef && usableExt(d, extBarRef));
            let tiersOk = extHealthy;
            if (tiersOk) {
              for (const anc of extTiers.keys()) {
                if (!isConn(d, anc)) {
                  tiersOk = false;
                  break;
                }
              }
            }
            if (tiersOk) {
              if (Array.isArray(recs)) {
                for (let i = 0; i < recs.length; i++) {
                  if (recs[i]?.type === 'attributes' && recs[i]?.attributeName === 'data-cascade-id') {
                    schedHeal(true, true);
                    return;
                  }
                }
              }
              return;
            }
          }
          let routeMut = false;
          if (Array.isArray(recs) && recs.length > 0) {
            let rel = false, cacheRefreshed = false;
            for (let i = 0; i < recs.length; i++) {
              if (recs[i]?.type === 'attributes' && recs[i]?.attributeName === 'data-cascade-id') {
                rel = routeMut = true;
                break;
              }
              const tgt = recs[i]?.target;
              const el = tgt && (tgt.nodeType === 1 ? tgt : tgt.parentElement);
              if (el) {
                if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true' || el.classList?.contains?.('ag-cs-smooth-caret')) continue;
                if (cachedComposerEl && isConn(d, cachedComposerEl) && cachedComposerEl.contains?.(el)) continue;
                if (cachedChatScrollEl && isConn(d, cachedChatScrollEl) && cachedChatScrollEl.contains?.(el)) continue;
                if (cachedSidebarEl && isConn(d, cachedSidebarEl) && cachedSidebarEl.contains?.(el)) continue;
              }
              if (isIgnoredStreamNode(tgt)) continue;
              if (!cacheRefreshed) {
                cacheRefreshed = true;
                refreshSeatScrollCache(d);
                if (el && ((cachedComposerEl && cachedComposerEl.contains?.(el)) || (cachedChatScrollEl && cachedChatScrollEl.contains?.(el)) || (cachedSidebarEl && cachedSidebarEl.contains?.(el)))) continue;
              }
              if (tgt === d.body || tgt === d.documentElement) {
                if (recs[i].addedNodes || recs[i].removedNodes) {
                  const nodes = [...(recs[i].addedNodes || []), ...(recs[i].removedNodes || [])];
                  const hasAppRoot = nodes.some((n) => n && n.nodeType === 1 && (n.id === 'root' || n.querySelector?.('.agy-composer-footer,[data-testid="conversation-view"]')));
                  if (!hasAppRoot) continue;
                }
                rel = true; break;
              }
              if (!el) { rel = true; break; }
              const ignEl = el.closest?.('[data-testid="conversation-list-sidebar"], [data-testid="autoscroll-viewport"], [data-testid="agent-input-box"], [contenteditable="true"], [data-lexical-editor="true"], [role="presentation"], [role="tooltip"], [data-hover-card-popup], [data-overlay-scrollbar-track]');
              if (ignEl) {
                const itid = ignEl.getAttribute?.('data-testid');
                if (itid === 'autoscroll-viewport') cachedChatScrollEl = ignEl;
                else if (itid === 'conversation-list-sidebar') cachedSidebarEl = ignEl;
                else if (itid === 'agent-input-box') cachedComposerEl = ignEl;
                continue;
              }
              rel = true; break;
            }
            if (!rel) return;
          }
          if (routeMut || checkRouteOrCidChanged()) {
            schedHeal(true, true);
            return;
          }
          if (healTm !== null) return;
          const inC = isConv(d, wn);
          let bars = null;
          const gB = () => bars || (bars = findExtBars(d));
          if (!inC) {
            if (insts.size > 0 || gB().some((b) => b && b.getAttribute?.(HID_ATTR) !== '1')) schedHeal(true);
            return;
          }
          if (insts.size > 0) {
            let broken = false;
            for (const [anc, it] of insts.entries()) {
              if (!isConn(d, anc) || !isConn(d, it.host) || it.host.parentElement !== anc) { broken = true; break; }
            }
            if (broken) {
              schedHeal(false);
              return;
            }
          } else if (waitTm === null && !hasExt(gB(), true) && hasAnyAnchor(d, true)) {
            schedHeal(true);
            return;
          }
          const extMissingTier = gB().some((b) => b && b.getAttribute?.(HID_ATTR) !== '1' && b.shadowRoot && !b.shadowRoot.querySelector?.(`style[${TIER_STYLE_ATTR}="1"]`));
          let deadExtTier = false;
          for (const anc of extTiers.keys()) { if (!isConn(d, anc)) { deadExtTier = true; break; } }
          if (deadExtTier || extMissingTier) {
            schedHeal(false);
            return;
          }
          if (mode === 'on' && gB().some((b) => b && b.getAttribute?.(FALLBACK_ATTR) !== '1' && b.getAttribute?.(HID_ATTR) !== '1')) {
            schedHeal(false);
          }
        });
        try { seatObs.observe(doc.body || doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-cascade-id'] }); } catch {}
      }
      if (!popOff && typeof w.addEventListener === 'function') {
        const onPop = () => schedHeal(true, true);
        w.addEventListener('popstate', onPop);
        popOff = () => w.removeEventListener?.('popstate', onPop);
      }
    };

    async function refresh() {
      const w = gW(), doc = gD();
      if (!envOpts && w?.__agPrismTelemetry && w.__agPrismTelemetry !== api) { unmountFb(); return null; }
      if (!isConv(doc, w)) {
        yielded = false;
        unmountFb(true);
        if (mode !== 'off') hideExt();
        return null;
      }
      if (mode === 'on') hideExt(true);
      else {
        showExt();
        if (hasExt(null, true)) { yielded = true; unmountFb(true); ensTierObs(); return null; }
      }
      if (mode !== 'off') {
        let needReconcile = insts.size === 0;
        if (!needReconcile) {
          for (const [anc, it] of insts.entries()) {
            if (!isConn(doc, anc) || !isConn(doc, it.host) || it.host.parentElement !== anc) {
              needReconcile = true;
              break;
            }
          }
          if (!needReconcile && typeof doc.querySelectorAll === 'function') {
            const ftCnt = doc.querySelectorAll('.agy-composer-footer').length;
            if (ftCnt > 0 && ftCnt !== insts.size) needReconcile = true;
          }
        }
        if (needReconcile && (insts.size > 0 || ((mode === 'on' || !hasExt(null, true)) && waitTm === null && findAnchors(doc, true).length > 0))) {
          reconcileBars(doc);
        }
      }
      if (insts.size === 0) return null;
      ensTierObs();
      const live = Array.from(insts.values()).filter((it) => isConn(doc, it.host));
      if (live.length === 0) return null;
      const multi = live.length > 1;
      const reqByKey = new Map();
      for (let i = 0; i < live.length; i++) {
        const it = live[i];
        it.cid = detCid(it.host, multi);
        const key = it.cid || `__pane_${i}`;
        if (!reqByKey.has(key)) reqByKey.set(key, reqSnap({ conversationId: it.cid, force: false }, it.host));
      }
      const snaps = new Map();
      await Promise.all(Array.from(reqByKey.entries()).map(async ([k, p]) => { snaps.set(k, await p); }));
      let actSnap = null;
      const act = resolveActiveInst();
      for (let i = 0; i < live.length; i++) {
        const it = live[i];
        const key = it.cid || `__pane_${i}`;
        const snap = snaps.get(key) || null;
        if (insts.get(it.anc) === it && isConn(gD(), it.host)) applySnapToInst(it, snap);
        if (it === act || (!act && i === 0)) actSnap = snap;
      }
      return actSnap ?? lastSnap;
    }

    function mountFb() {
      const w = gW(), doc = gD();
      if (!w || !doc || (typeof doc.attachShadow === 'undefined' && typeof doc.createElement !== 'function')) return false;
      if (!envOpts && w.__agPrismTelemetry && w.__agPrismTelemetry !== api) { unmountFb(); return false; }
      if (mode === 'off') return false;
      if (!isConv(doc, w)) {
        yielded = false;
        unmountFb(true);
        hideExt();
        ensSeatObs();
        return false;
      }
      if (mode === 'on') hideExt(true);
      else if (hasExt(null, true)) { yielded = true; unmountFb(true); ensSeatObs(); return false; }

      const res = reconcileBars(doc);
      ensSeatObs();
      if (!res.mounted) return false;
      ensHost();
      ensTierObs();
      ensBlur();
      if (res.added.length > 0 || pollTm === null) {
        void refresh();
        startPoll();
      }
      return true;
    }

    const getBars = () => {
      const doc = gD(), out = [];
      for (const it of insts.values()) if (isConn(doc, it.host)) out.push(it.host);
      return out;
    };

    const getBarForView = (node) => {
      const doc = gD();
      if (!node || !doc) return null;
      const direct = instByHost.get(node);
      if (direct && isConn(doc, direct.host)) return direct.host;
      const cv = node.matches?.('[data-testid="conversation-view"],[data-testid="agent-input-box"],.agy-composer-footer')
        ? node
        : node.closest?.('[data-testid="conversation-view"],[data-testid="agent-input-box"],.agy-composer-footer');
      if (cv) {
        for (const it of insts.values()) {
          if (isConn(doc, it.host) && (cv === it.anc || cv.contains?.(it.anc) || it.anc.contains?.(cv))) return it.host;
        }
        const ext = cv.querySelector?.('#' + BAR_ID + ',[data-ag-pulse-bar="true"]');
        if (ext && usableExt(doc, ext)) return ext;
      }
      return null;
    };

    const setActiveBar = (target) => {
      const doc = gD();
      if (!target) { activeHost = null; return null; }
      const h = instByHost.has(target) ? target : getBarForView(target);
      if (!h || !isConn(doc, h)) return null;
      activeHost = h;
      const it = instByHost.get(h);
      try { gW()?.__agPulseExternalBridge?.({ event: 'focus', host: h, data: it?.snap || lastSnap }); } catch {}
      return h;
    };

    const getSnapshotForBar = (hostOrCid) => {
      if (!hostOrCid) return resolveActiveInst()?.snap || lastSnap;
      if (typeof hostOrCid === 'string') return snapByCid.get(hostOrCid) || lastSnap;
      const it = instByHost.get(hostOrCid);
      if (it) return it.snap || (it.cid && snapByCid.get(it.cid)) || lastSnap;
      const bar = getBarForView(hostOrCid);
      const it2 = bar && instByHost.get(bar);
      return it2?.snap || (it2?.cid && snapByCid.get(it2.cid)) || lastSnap;
    };

    const getState = () => {
      const doc = gD();
      let mountedCount = 0;
      for (const it of insts.values()) if (isConn(doc, it.host)) mountedCount++;
      const mounted = mountedCount > 0;
      const blurred = isBlur();
      if (mounted && blurred && pollTm !== null) { pollSusp = true; clrPoll(); }
      return {
        mode,
        mountedFallback: mounted,
        mountedCount,
        waitingForExternal: waitTm !== null,
        yieldedToExternal: Boolean(mode === 'auto' && (yielded || hasExt())),
        hasExternal: hasExt(),
        pollSuspended: Boolean(mounted && (pollSusp || blurred)),
      };
    };

    function sync(cfg) {
      if (cfg && typeof cfg.language === 'string' && cfg.language) {
        expLang = cfg.language.trim().toLowerCase() === 'auto' ? '' : normFbLang(cfg.language, gW(), gD());
      }
      const raw = cfg && cfg.telemetryModule;
      mode = raw === 'on' || raw === 'off' ? raw : 'auto';
      if (insts.size > 0 && mode !== 'off') {
        const multi = insts.size > 1;
        const t = gStr();
        for (const it of insts.values()) {
          syncLblsFor(it.sr);
          const curCid = detCid(it.host, multi);
          if (curCid !== it.cid) {
            it.cid = curCid;
            it.snap = (curCid && snapByCid.get(curCid)) || null;
          }
          const snap = it.snap || (it.cid && snapByCid.get(it.cid)) || null;
          if (snap) applySnapToInst(it, snap);
          else {
            const cs = it.sr?.getElementById?.('context-summary');
            const s0 = t.summary(0, 100);
            if (cs && cs.textContent !== s0) cs.textContent = s0;
            const xl = `${t.ctxHeading} 0%`;
            if (it.xChip?.getAttribute?.('aria-label') !== xl) it.xChip?.setAttribute?.('aria-label', xl);
          }
        }
      }
      if (mode === 'off') {
        yielded = false;
        unmountFb();
        hideExt();
        return getState();
      }
      ensBridge();
      ensSeatObs();
      const doc = gD(), w = gW();
      if (!isConv(doc, w)) {
        yielded = false;
        unmountFb(true);
        hideExt();
        ensHost();
        return getState();
      }
      if (mode === 'on') {
        yielded = false;
        clrWait();
        hideExt(true);
        ensHost();
        mountFb();
        return getState();
      }
      showExt();
      if (hasExt()) {
        yielded = true;
        unmountFb(true);
        ensHost();
        ensTierObs();
        if (detAt > 0 && rescTm === null) {
          rescTm = setTimeout(() => {
            rescTm = null;
            if (mode !== 'off' && !hasExt()) mountFb();
          }, GRACE_MS + 60);
          rescTm?.unref?.();
        }
        return getState();
      }
      if (insts.size > 0) {
        reconcileBars(doc);
        if (insts.size > 0) return getState();
      }
      if (findExtBars(doc).some((b) => b && b.getAttribute?.(FALLBACK_ATTR) !== '1' && isConn(doc, b) && !usableExt(doc, b))) {
        clrWait();
        mountFb();
        return getState();
      }
      if (waitTm === null) {
        const ms = isFin(cfg?.__fallbackDelayMs) && cfg.__fallbackDelayMs >= 0 ? cfg.__fallbackDelayMs : WAIT_MS;
        waitTm = setTimeout(() => {
          waitTimerDone();
        }, ms);
        waitTm?.unref?.();
      }
      return getState();
    }

    function waitTimerDone() {
      waitTm = null;
      if (mode !== 'auto') return;
      if (!isConv(gD(), gW())) { unmountFb(true); hideExt(); return; }
      if (hasExt()) { yielded = true; unmountFb(true); ensHost(); ensTierObs(); return; }
      mountFb();
    }

    function destroy() {
      clrWait();
      clrSeat();
      unmountFb();
      showExt();
      snapByCid.clear();
      const w = gW();
      if (w) {
        if (mApi && w.__agPrismMetricsBridge === mApi) delete w.__agPrismMetricsBridge;
        if (mRes && w.__agPrismMetricsResolve === mRes) delete w.__agPrismMetricsResolve;
      }
      yielded = false;
      extBarRef = null;
      lastSig = '';
      detAt = 0;
    }

    const api = {
      BAR_ID,
      PRISM_BAR_ID,
      PRISM_BAR_ATTR,
      FALLBACK_ATTR,
      METRICS_BINDING,
      sync,
      destroy,
      refresh,
      getLatestSnapshot: () => resolveActiveInst()?.snap || lastSnap,
      getSnapshotForBar,
      getBars,
      getPrimaryBar: () => getPrimaryInst()?.host || null,
      getActiveBar: () => resolveActiveInst()?.host || null,
      setActiveBar,
      getBarForView,
      getState,
      createTelemetryController,
    };
    return api;
  }

  return createTelemetryController();
});
