// Obsidian Prism — Pulse Status Bar & Context Card Bridge (pulse-vial-bridge.js)
// Bar-mode only (vial-core.js removed): injects #context-card shadow CSS, 3-layer context minibar,
// /compact action, quota UI, and agPulseHost / __agPrismMetricsBridge polling with data-pv-warn hysteresis.
(function (root, factory) {
  if (typeof exports === 'object') module.exports = factory(root);
  else root.__agCsPulseVialBridge = factory(root);
})(globalThis, function (G) {
  'use strict';

  const BAR_MODE = 'bar';
  const EM = '—';
  const STORAGE_KEY = 'agCs.pulseVialMode.v1';
  const BRIDGE_KEY = '__agCsPulseBridgeInst';
  const EXT_BRIDGE_KEY = '__agPulseExternalBridge';
  const METRICS_KEY = '__agPrismMetrics';
  const HOST_ID = 'ag-pulse-status-bar';
  const COMPACT_CMD = '/compact';
  const W5 = '5h';
  const WW = 'weekly';
  const MAX_CTX_FALLBACK = 512000;

  const D_PREFIX = 'data-';
  const K_PREFIX = 'data-ag-cs-';
  const P_PREFIX = 'data-ag-pulse-';
  const STYLE_ATTR = K_PREFIX + 'pulse-style';
  const INJ_ATTR = K_PREFIX + 'pulse-injected';
  const WIN_BLUR_ATTR = K_PREFIX + 'win-blur';
  const CASCADE_ATTR = D_PREFIX + 'cascade-id';
  const WARN_ATTR = D_PREFIX + 'pv-warn';
  const CARD_MODE_ATTR = P_PREFIX + 'vial-mode';

  const PV_ATTRS = ['mode', 'motion', 'light', 'preset', 'crit', 'pal', 'accent', 'corners', 'blur'].map(
    (x) => D_PREFIX + 'pv-' + x
  );
  const [A_MODE, A_MOTION, A_LIGHT, A_PRESET, A_CRIT, A_PAL, A_ACCENT, A_CORNERS, A_BLUR] = PV_ATTRS;

  const ROOT_ATTRS = [
    'motion',
    'light-preset',
    'telemetry',
    'palette',
    'accent',
    'corners',
    'chat-font',
    'code-font',
    'target-fps',
    'lang',
    'theme',
  ].map((x) => K_PREFIX + x);
  const [R_MOTION, R_LIGHT_PRESET, R_TELEMETRY, R_PALETTE, R_ACCENT, R_CORNERS, , , , R_LANG, R_THEME] = ROOT_ATTRS;

  const PACE_RANKS = ['low', 'tight', 'ok', 'idle'];
  const QUOTA_SLOTS = ['five', 'week'];
  const UUID_RE = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
  const LIGHT_CLASS_RE = /(?:^|\s)(?:theme-light|light-theme|light)(?:\s|$)/;
  const CLAUDE_RE = /claude|anthropic/i;
  const OBS_IDS = [
    'context-percent',
    'tps',
    'context-tokens',
    'context-model',
    'context-summary',
    'five-balance',
    'week-balance',
  ];

  const PALETTES = {
    m: ['#475569', '#94a3b8', '#cbd5e1'],
    M: ['#334155', '#475569', '#64748b'],
    i: ['#5b21b6', '#8b5cf6', '#c084fc'],
    I: ['#5b21b6', '#7c3aed', '#a855f7'],
    a: ['#92400e', '#f59e0b', '#fcd34d'],
    A: ['#92400e', '#d97706', '#ea580c'],
    d: ['#1b49b2', '#3186ff', '#5cc6fc'],
    D: ['#1d4ed8', '#2563eb', '#0284c7'],
    c: ['#c75714', '#f59e0b', '#ffdb47'],
    C: ['#7c3aed', '#ea580c', '#f59e0b'],
  };
  const HOST_VARS = ['--g0', '--ac', '--em', '--sl', '--pv-tint', '--pv-pct'];

  // Decoded & maintained Shadow DOM CSS for the Pulse bar & #context-card popover
  const SHADOW_CSS = [
    ':host{--scm:dark;--ez:cubic-bezier(.22,1,.36,1);--ls:cubic-bezier(.22,1.22,.36,1);--ui:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;--mo:var(--ag-cs-mono-stack,"JetBrains Mono","Cascadia Code",ui-monospace,SFMono-Regular,monospace);--cr:10px;--dr:14px;--bf:blur(22px) saturate(145%);--pg:#0a0c12;--bg:#0e1118;--cd:#131722;--ce:#171c28;--c:linear-gradient(160deg,#12151ff5,#0b0d13fa);--b:#ffffff14;--sp:#ffffff1a;--s:0 18px 46px #000a;--sh:#0009;--f:#eef1f7;--t:#ffffff11;--d:rgba(255,255,255,.06);--ch:#dae2f0db;--mu:#94a0b6b8;--lb:#b8c2d4d9;--hv:#ffffff12;--ct:#ffffff0c;--ac:#3186ff;--em:#5cc6fc;--g0:#1b49b2;--dt:#64748b;--ok:#34d399;--wn:#f59e0b;--er:#f87171;--mn:#0f121af8;--sl:#3186ff29;--rt:#94a3b836;--pulse-scheme:var(--scm)!important;--pulse-page:var(--pg)!important;--pulse-background:var(--bg)!important;--pulse-card:var(--cd)!important;--pulse-card-end:var(--ce)!important;--pulse-foreground:var(--f)!important;--pulse-chip:var(--ch)!important;--pulse-muted:var(--mu)!important;--pulse-subtle:var(--mu)!important;--pulse-label:var(--lb)!important;--pulse-hover:var(--hv)!important;--pulse-hover-text:var(--f)!important;--pulse-accent:var(--ac)!important;--pulse-emphasis:var(--em)!important;--pulse-border:var(--b)!important;--pulse-separator:var(--d)!important;--pulse-track:var(--t)!important;--pulse-control:var(--ct)!important;--pulse-control-text:var(--ch)!important;--pulse-menu:var(--mn)!important;--pulse-selected:var(--sl)!important;--pulse-ring:var(--ac)!important;--pulse-ring-track:var(--rt)!important;--pulse-dot:var(--dt)!important;--pulse-success:var(--ok)!important;--pulse-warning:var(--wn)!important;--pulse-danger:var(--er)!important;--pulse-shadow:var(--sh)!important;--pulse-font:var(--ui)!important;--pulse-font-mono:var(--mo)!important}',
    '@supports(animation-timing-function:linear(0,1)){:host{--ls:linear(0,.38,.82,1.01,1.028,1.008,1)}}',
    ':host([data-pv-light="1"]){--scm:light;--bf:none;--pg:#f4f7fb;--bg:#ffffff;--cd:#FFFFFF;--ce:#f6f9fc;--c:#FFFFFF;--b:rgba(15,23,42,.135);--sp:#fff;--s:0 2px 6px rgba(15,23,42,.07),0 14px 34px -6px rgba(30,58,138,.14),0 0 0 1px rgba(15,23,42,.06);--sh:rgba(15,23,42,.14);--f:#0f172a;--t:rgba(15,23,42,.085);--d:rgba(15,23,42,.1);--ch:#1e293b;--mu:#475569;--lb:#334155;--hv:rgba(37,99,235,.08);--ct:#f4f7fb;--ac:#2563eb;--em:#0284c7;--g0:#1d4ed8;--ok:#059669;--wn:#ea580c;--er:#dc2626;--mn:#FFFFFF;--sl:rgba(37,99,235,.12);--rt:rgba(30,41,59,.22)}',
    ':host([data-pv-light="1"][data-pv-preset="alabaster"]){--pg:#f5f2eb;--bg:#faf8f3;--cd:#FFFFFF;--ce:#f6f3ec;--c:#FFFFFF;--b:rgba(42,32,20,.14);--s:0 2px 6px rgba(42,32,20,.07),0 14px 32px -6px rgba(68,52,32,.14),0 0 0 1px rgba(42,32,20,.06);--sh:rgba(42,32,20,.14);--f:#1c1917;--t:rgba(42,32,20,.085);--d:rgba(42,32,20,.1);--ch:#292524;--mu:#57534e;--lb:#44403c;--ct:#f6f4ee;--rt:rgba(42,32,20,.22)}',
    ':host(:not([data-pv-light="1"])[data-pv-pal="warm"]){--pg:#110f0d;--bg:#161412;--cd:#1c1916;--ce:#211d19;--c:linear-gradient(160deg,#1c1916f5,#12100efa);--b:#f5efe616;--d:#f5efe610;--f:#f2ede4;--ch:#e5ddd0db;--mu:#a89f91b8;--lb:#cbbba8;--mn:#171412f8}',
    ':host(:not([data-pv-light="1"])[data-pv-pal="claude"]){--bf:none;--pg:#191919;--bg:#1F1F1F;--cd:#262626;--ce:#262626;--c:#303030;--b:#ffffff14;--sp:transparent;--d:#ffffff14;--f:#EDEDED;--ch:#edededdb;--mu:#a0a0a0;--lb:#d4d4d4;--mn:#303030}',
    ':host([data-pv-motion="off"]),:host([data-pv-blur="1"]){--bf:none}',
    ':host([data-pv-corners="sharp"]){--cr:6px;--dr:9px}',
    ':host([data-pv-corners="soft"]){--cr:14px;--dr:18px}',
    ':host([data-layout="blocked"]){position:fixed!important;left:-9999px!important;top:-9999px!important;width:0!important;height:0!important;min-width:0!important;max-width:0!important;margin:0!important;padding:0!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important}',
    ':host([data-layout="blocked"])>.bar{display:none!important}',
    ':host,.bar,.card,.pv-tl{font-family:var(--ui);font-variant-numeric:tabular-nums}',
    '.quota-row-top strong,.quota-usage-val,#cache-coverage,#latest-rate{font-variant-numeric:tabular-nums}',
    '.pv-cb,.pv-cb>i,.track,.track>i,.pv-trk,.pv-seg,.pace-badge,.pv-pace,.pv-qbar,.pv-qs,.pv-qtask,.rate-pill,.quota-section .quota-track{border-radius:999px}',
    '.language-options,.pv-qtabs{border-radius:7px}',
    '.language-options .language-button,.pv-cmp,.pv-qtab,#open-usage,.update-trigger,#plugin-update-dialog footer button{border-radius:6px}',
    ':host(:not(.icons-only):not([data-layout="blocked"])){flex-shrink:0!important}',
    '.bar{gap:2px;align-items:center;flex:none}',
    '.bar .chip{flex:none;white-space:nowrap;background:transparent!important;border:0!important;box-shadow:none!important;height:24px;padding:0 5px;border-radius:5px;line-height:16px;font-size:11px;color:var(--ch);gap:3.5px;overflow:visible!important;font-variant-numeric:tabular-nums;transition:background 50ms cubic-bezier(.2,0,0,1),color 50ms cubic-bezier(.2,0,0,1)}',
    '.bar .chip:is(:hover,[aria-expanded="true"]){background:rgba(255,255,255,.05)!important;color:var(--f)}',
    ':host([data-pv-light="1"]) .bar .chip:is(:hover,[aria-expanded="true"]){background:rgba(15,23,42,.05)!important}',
    '.bar .chip strong{font-weight:600}',
    '.bar .chip .dim{color:var(--mu);opacity:.66;font-size:9.5px}',
    '.bar .chip [data-i18n="cache"]{opacity:.62}',
    '.bar .chip[data-card="speed"]>span:last-child{opacity:.66;font-size:10px}',
    ':host(:not(.icons-only)) :is(.chip[data-card="speed"]>:is(svg,.rounds),.chip[data-card="cache"]>:is(svg:first-child,.cache-total,.dim),.chip[data-card="context"]>.context-label),:host([data-pv-mode="bar"]) #context-ring,#context-card[data-ag-pulse-vial-mode] :is(#context-track,#context-note),.quota-track .track-forecast,#context-card[data-ag-pulse-vial-mode="bar"]>.pv-rail,:is(.pv-bw,.pv-cmp,.pv-qt,.pv-qtask)[hidden]{display:none!important}',
    ':host(:not(.icons-only)) .bar .chip:not([hidden])~.chip:not([hidden]){position:relative;margin-left:6px}',
    ':host(:not(.icons-only)) .bar .chip:not([hidden])~.chip:not([hidden])::before{content:"·";position:absolute;left:-4px;top:50%;transform:translate(-50%,-50%);color:var(--mu);opacity:.32;pointer-events:none}',
    ':host(.narrow) .bar{gap:1px}',
    ':host(.narrow) .bar .chip{padding:0 4px;font-size:10px}',
    ':host(.icons-only) .bar{gap:3px}',
    ':host(.icons-only) .bar .chip{width:22px;min-width:22px;height:22px;padding:0;justify-content:center;overflow:hidden!important}',
    ':host([data-pv-mode]) #context-ring{background:conic-gradient(var(--pv-tint,#3186ff) var(--used-angle,0deg),var(--rt) 0)}',
    '.pv-cb{display:none;width:18px;height:5px;overflow:hidden;background:var(--t);box-shadow:inset 0 1px 1.5px #0006;pointer-events:none;flex:none}',
    ':host([data-pv-mode="bar"]) .pv-cb,:host([data-pv-mode="bar"].icons-only) .chip>.pv-cb{display:inline-flex!important}',
    '.pv-cb>i{display:block;height:100%;width:var(--pv-pct,0%);min-width:1.5px;background:linear-gradient(90deg,var(--g0),var(--pv-tint,#3186ff))}',
    ':host([data-pv-crit="1"]) #context-percent{color:var(--wn)}',
    '.card,#context-card[data-ag-pulse-vial-mode],.group-menu,.language-guide{background:var(--c)!important;backdrop-filter:var(--bf);border:1px solid var(--b)!important;box-shadow:inset 0 1px 0 var(--sp),var(--s)!important;color:var(--f)}',
    '.card,#context-card[data-ag-pulse-vial-mode]{box-sizing:border-box!important;border-radius:var(--cr,10px)!important}',
    '.card::-webkit-scrollbar{width:5px;height:5px}',
    '.card::-webkit-scrollbar-thumb{background:#94a3b83d;border-radius:999px}',
    '#speed-card,#cache-card{width:min(328px,calc(100vw - 24px))}',
    '@keyframes pv-in{0%{opacity:0;transform:translateX(var(--pv-cx,0px)) scale(0.95)}100%{opacity:1;transform:translateX(var(--pv-cx,0px)) scale(1)}}',
    '@keyframes pv-sub{0%{opacity:0}100%{opacity:1}}',
    '#context-card[data-ag-pulse-vial-mode]{transform-origin:calc(100% - 28px) 0%;transform:translateX(var(--pv-cx,0px));transition:opacity 95ms cubic-bezier(.23,1,.32,1),transform 95ms cubic-bezier(.23,1,.32,1),display 95ms allow-discrete}',
    '#context-card[data-ag-pulse-vial-mode]:not([hidden]){animation:pv-in 105ms cubic-bezier(.23,1,.32,1) backwards}',
    '#context-card[data-ag-pulse-vial-mode][hidden]{opacity:0;transform:translateX(var(--pv-cx,0px)) scale(0.95)}',
    ':host([data-pv-motion="subtle"]) #context-card[data-ag-pulse-vial-mode]{transform:translateX(var(--pv-cx,0px));transition:opacity 85ms cubic-bezier(.23,1,.32,1),display 85ms allow-discrete}',
    ':host([data-pv-motion="subtle"]) #context-card[data-ag-pulse-vial-mode]:not([hidden]){animation:pv-sub 85ms cubic-bezier(.23,1,.32,1) backwards}',
    ':host([data-pv-motion="subtle"]) #context-card[data-ag-pulse-vial-mode][hidden]{opacity:0;transform:translateX(var(--pv-cx,0px))}',
    ':host([data-pv-motion="off"]) #context-card[data-ag-pulse-vial-mode],:host([data-pv-motion="off"]) .pv-seg,:host([data-pv-motion="off"]) .bar .chip{animation:none!important;transition-duration:0ms!important;filter:none!important}',
    ':host([data-pv-motion="off"]) :is(.card,#context-card[data-ag-pulse-vial-mode],.group-menu,.language-guide,#plugin-update-dialog),:host([data-pv-blur="1"]) :is(.card,#context-card[data-ag-pulse-vial-mode],.group-menu,.language-guide,#plugin-update-dialog){backdrop-filter:none!important}',
    '#context-card[data-ag-pulse-vial-mode="bar"]{width:min(304px,calc(100vw - 24px))!important;padding:12px 13px!important}',
    '#context-card[data-ag-pulse-vial-mode]>.heading:first-of-type{gap:6px}',
    '#context-card>.heading.context-hero{display:grid!important;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:5px 8px;padding:0 0 8px;margin-bottom:7px;border-bottom:1px solid var(--d)}',
    '#context-card>.heading.context-hero>.hero-label{grid-area:1/1;min-width:0;color:var(--lb);font-weight:600}',
    '#context-card>.heading.context-hero>.pv-acts{grid-area:1/2;justify-self:end;margin:0}',
    '#context-card>.heading.context-hero>#context-model{grid-column:1/-1;grid-row:2;max-width:100%!important;width:fit-content;padding:2px 7px;border-radius:5px;background:var(--ct);border:1px solid var(--b);color:var(--lb);font:500 10.5px/1.35 var(--ui);overflow:hidden;text-overflow:ellipsis}',
    '#context-card>.heading.context-hero>#context-model:empty{display:none}',
    '.pv-acts{display:inline-flex;align-items:center;gap:4px;margin-left:auto}',
    '.pv-cmp{height:20px;padding:0 7px;border:1px solid #f59e0b6b;background:#f59e0b1f;color:var(--wn);font:600 9.5px/1 var(--ui);cursor:pointer}',
    '.pv-cmp:hover{background:#f59e0b38}',
    '.track{height:4.5px;background:var(--t);box-shadow:inset 0 1px 1.5px #0005,inset 0 0 0 .5px var(--b)}',
    '.track>i{background:linear-gradient(90deg,var(--g0),var(--ac) 58%,var(--em))!important}',
    '.group-trigger,select{border-radius:6px;border:1px solid var(--b);background:var(--ct);box-shadow:inset 0 1px 0 var(--sp);padding:3px 7px}',
    '.group-trigger:hover,select:hover{border-color:#5cc6fc47;background:var(--hv)}',
    '.group-menu,.language-guide{border-radius:8px!important}',
    '.group-menu button{border-radius:5px;font-size:11px}',
    '.card-language{border-top:1px solid var(--d);padding:8px 0 0;margin-top:10px}',
    ':is(.language-options,.style-toggle,.pv-qtabs){padding:2px;background:var(--t);border:1px solid var(--b)}',
    '.style-toggle{border-radius:7px}',
    '.language-options .language-button,.pv-qtab{padding:2px 7px;font-size:10px}',
    ':is(.language-options .language-button,.style-toggle-button,.pv-qtab)[aria-pressed="true"],.language-options .language-button[aria-pressed=true]{background:var(--sl);color:var(--f);box-shadow:inset 0 1px 0 var(--sp)}',
    '.pv-bw{display:flex;flex-direction:column;gap:5px;margin:6px 0 10px}',
    '.pv-trk{position:relative;height:6.5px;padding:1px;display:flex;gap:1.5px;overflow:hidden;background:var(--t);box-shadow:inset 0 1px 2px #0006,inset 0 0 0 .5px var(--b)}',
    '.pv-bw[data-warn="1"] .pv-trk{box-shadow:inset 0 0 0 .85px #f59e0b8f}',
    '.pv-seg{height:100%;background:linear-gradient(#fff4,transparent 78%) var(--sc,#3186ff);transition:width 105ms cubic-bezier(.23,1,.32,1),filter 50ms cubic-bezier(.2,0,0,1);cursor:pointer}',
    '.pv-seg:hover,.pv-seg[data-hover="1"]{filter:brightness(1.22)}',
    '.pv-seg[data-active="1"]{min-width:2.5px}',
    '.pv-th{position:absolute;left:85%;top:1px;bottom:1px;width:1px;background:#f59e0b8c;pointer-events:none}',
    '.pv-tl{width:100%;display:flex;align-items:baseline;justify-content:space-between;font-size:10px;font-weight:500;line-height:1.2;opacity:.78;gap:6px}',
    ':host([data-pv-light="1"]) .pv-tl{opacity:.92}',
    '.context-hero-row{margin:2px 0 4px}',
    '#context-card .context-hero-row #context-summary{font-size:16.5px;font-weight:600;letter-spacing:-.02em}',
    '#context-card .context-hero-row #context-tokens{font:500 10.5px/1.3 var(--mo);color:var(--mu)}',
    ':is(.quota-bar-head,#quota-siblings,.pv-qt){margin-top:8px;padding:8px 0 0;border-top:1px solid var(--d)}',
    '.spot-dot{box-shadow:0 0 7px var(--ac)}',
    ':is(.pace-badge,.pv-pace){border:1px solid var(--b);background:var(--ct);padding:1.5px 6.5px;font-size:9.5px;font-weight:600;color:var(--lb)}',
    ':is(.pace-badge,.pv-pace)[data-pace="ok"]{border-color:#34d39945;background:#34d39914;color:var(--ok)}',
    ':is(.pace-badge,.pv-pace)[data-pace="tight"]{color:var(--wn);border-color:#f59e0b57;background:#f59e0b1f}',
    ':is(.pace-badge,.pv-pace)[data-pace="low"],:is(.pace-badge,.pv-pace)[data-pace="exhaust"],.pace-badge[data-critical="true"]{color:var(--er);border-color:#f8717161;background:#f8717120}',
    '.quota-details{margin-top:7px}',
    ':is(.quota-section .quota-track,.pv-qbar,.cache-meter,#plugin-update-dialog .update-progress-track){height:6px;background:var(--t);box-shadow:inset 0 1px 1.5px #0004;overflow:hidden}',
    ':is(.quota-track .track-actual:not([style*="danger"]):not([style*="warning"]),.pv-qs){background:linear-gradient(90deg,var(--g0),var(--ac) 62%,var(--em))!important}',
    '#quota-siblings{gap:5px}',
    ':is(.quota-sibling,dl.stats-grid>div:not(.span-row),#usage-entry,.collection-notice,#plugin-update-dialog .update-versions>div){border-radius:calc(var(--cr) - 3px);border:1px solid var(--b);background:var(--ct)}',
    '.quota-sibling,#usage-entry{padding:6px 9px;box-shadow:inset 0 1px 0 var(--sp)}',
    '.quota-sibling:hover{background:var(--hv);border-color:color-mix(in srgb,var(--ac) 42%,var(--b))}',
    '.sibling-bar{height:3.5px;background:var(--t)}',
    'dl.stats-grid{gap:6px}',
    'dl.stats-grid>div:not(.span-row),#plugin-update-dialog .update-versions>div{padding:6px 8px;border:1px solid var(--d)}',
    'dl.stats-grid>.span-row{padding:5px 0 0;border-top:1px dashed var(--d)}',
    '#task-subagents{color:var(--em);font-weight:600}',
    '.rate-pill{padding:2px 7px;border:1px solid color-mix(in srgb,var(--ac) 34%,transparent)}',
    '#usage-entry{margin-top:10px}',
    '#open-usage{padding:4px 9px;border:1px solid color-mix(in srgb,var(--ac) 36%,var(--b));background:color-mix(in srgb,var(--ac) 13%,transparent);color:var(--f);font-weight:600}',
    '#open-usage:hover{background:color-mix(in srgb,var(--ac) 22%,transparent);border-color:var(--ac)}',
    '.scope-note{font-size:10.5px;opacity:.85}',
    '.collection-notice{margin-top:8px;padding:7px 9px}',
    '.update-trigger{padding:3px 8px;border:1px solid transparent}',
    '.update-trigger:hover{border-color:var(--b);background:var(--hv)}',
    ':is(#usage-dashboard,#plugin-update-dialog){visibility:visible!important;pointer-events:auto!important;border-radius:var(--dr,14px)!important;border:1px solid var(--b)!important;background:var(--bg)!important;color:var(--f)!important;box-shadow:inset 0 1px 0 var(--sp),0 28px 80px #000a,0 0 0 1px #0004!important}',
    ':is(#usage-dashboard,#plugin-update-dialog)::backdrop{background:rgba(5,8,15,.62)!important;backdrop-filter:blur(8px) saturate(125%)}',
    ':host([data-pv-light="1"]) :is(#usage-dashboard,#plugin-update-dialog)::backdrop{background:rgba(15,23,42,.3)!important;backdrop-filter:blur(6px)}',
    ':host([data-pv-motion="off"]) :is(#usage-dashboard,#plugin-update-dialog)::backdrop,:host([data-pv-blur="1"]) :is(#usage-dashboard,#plugin-update-dialog)::backdrop{backdrop-filter:none!important}',
    '#plugin-update-dialog{background:var(--c)!important;backdrop-filter:var(--bf)}',
    '#plugin-update-dialog #update-icon{border:1px solid var(--b);background:var(--ct);border-radius:9px}',
    '#plugin-update-dialog #update-progress-fill{background:linear-gradient(90deg,var(--g0),var(--ac),var(--em))}',
    '#plugin-update-dialog footer button{padding:5px 13px}',
    '.pv-qt{display:flex;flex-direction:column;gap:7px;font-size:10px}',
    '.pv-qh{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}',
    '.pv-qtitle,.pv-qtabs{display:inline-flex;align-items:center;gap:5px}',
    '.pv-qtitle{font-weight:600;font-size:11px;color:var(--f)}',
    '.pv-qtab{border:0;background:0 0;color:var(--mu);font:500 9.5px/1.2 var(--ui);cursor:pointer}',
    '.pv-qrows{display:flex;flex-direction:column;gap:6.5px}',
    '.pv-qrow{display:grid;grid-template-columns:42px 1fr auto;align-items:center;gap:8px}',
    '.pv-qlbl{color:var(--mu);font-size:10px;white-space:nowrap}',
    '.pv-qbar{position:relative}',
    '.pv-qs{position:absolute;inset:0 auto 0 0;transition:width 105ms cubic-bezier(.23,1,.32,1)}',
    '.pv-qrow[data-warn="1"] .pv-qs{background:linear-gradient(90deg,#d97706,var(--wn))!important}',
    '.pv-qrow[data-warn="2"] .pv-qs{background:linear-gradient(90deg,#dc2626,var(--er))!important}',
    '.pv-qval{font-size:10px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--ch);white-space:nowrap;text-align:right;min-width:76px}',
    '.pv-qtask{align-self:flex-start;display:inline-flex;align-items:center;gap:5px;margin-top:1px;padding:2px 8px;background:var(--ct);border:1px solid var(--d);color:var(--mu);font-size:9.5px;line-height:1.35;font-variant-numeric:tabular-nums}',
    ':is(.bar .chip,.pv-qtab,button):focus-visible{outline:none!important;box-shadow:none!important}',
    ':host([data-t~="5"]) .bar .chip[data-card="context"]{width:24px!important;min-width:24px!important;height:24px!important;padding:0!important;gap:0!important;border-radius:6px!important;justify-content:center!important}',
    ':host([data-ag-prism-fallback="1"]) .bar .chip:is([data-card="speed"],[data-card="cache"]),:host([data-ag-prism-fallback="1"]) #context-ring::after,:host([data-ag-prism-fallback="1"][data-pv-mode="bar"]) :is(#context-fill,#context-summary,#context-tokens,.pv-bw,.pv-pace,.pv-qtask){display:none!important}',
    ':host([data-ag-prism-fallback="1"]) #context-ring{display:inline-flex!important;align-items:center!important;justify-content:center!important;width:15px!important;height:15px!important;background:none!important}',
    '.ring-svg{width:15px!important;height:15px!important;display:block!important;overflow:visible!important}',
    '.ring-bg{stroke:var(--rt)!important}',
    '.ring-fg{stroke:#3b82f6;transition:stroke-dashoffset .52s var(--ez),stroke .32s ease!important}',
    ':host([data-pv-light="0"]) .card{box-shadow:0 16px 38px -10px #0000008c!important}',
    ':host([data-pv-light="1"]) .card{box-shadow:0 12px 32px -8px rgba(15,23,42,.16),0 2px 6px rgba(15,23,42,.06)!important}',
    ':host([data-ag-prism-fallback="1"][data-pv-mode="bar"]) #context-card{width:min(308px,calc(100vw - 24px))!important;padding:12px 14px!important;border-radius:14px!important;background:var(--c)!important;background-image:none!important;backdrop-filter:none!important;border:0!important;box-shadow:inset 0 0 0 1px rgba(255,255,255,.05),0 8px 24px rgba(0,0,0,.34),0 2px 6px rgba(0,0,0,.20)!important}',
    ':host([data-ag-prism-fallback="1"][data-pv-light="1"][data-pv-mode="bar"]) #context-card{border:1px solid rgba(15,23,42,.10)!important;box-shadow:0 8px 24px rgba(15,23,42,.12),0 2px 6px rgba(15,23,42,.06)!important}',
    ':host([data-ag-prism-fallback="1"][data-pv-mode="bar"]) #context-card>.heading:first-of-type{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;padding:0!important;margin:0 0 8px!important;border:0!important}',
    ':host([data-ag-prism-fallback="1"][data-pv-mode="bar"]) #context-card #context-track{display:flex!important;align-items:stretch!important;gap:1.5px!important;height:4px!important;border-radius:99px!important;background:var(--t)!important;margin:0 0 11px!important;overflow:hidden!important;box-shadow:none!important}',
    ':host(:not([data-ag-prism-fallback="1"])[data-pv-mode="bar"]) #context-card[data-ag-pulse-vial-mode="bar"] #context-track{display:block!important}',
    '#context-card .ctx-seg:not([hidden]){display:block!important;flex:0 1 auto!important;min-width:2px!important}',
    '#context-card .ctx-seg.is-first{border-top-left-radius:99px!important;border-bottom-left-radius:99px!important}',
    '#context-card .ctx-seg.is-last{border-top-right-radius:99px!important;border-bottom-right-radius:99px!important}',
    '#context-card :is(.ctx-seg-msg,.ctx-sq-msg){background:var(--ctx-c1,#2589ff)!important}',
    '#context-card :is(.ctx-seg-tool,.ctx-sq-tool){background:var(--ctx-c2,#60a5fa)!important}',
    '#context-card :is(.ctx-seg-sys,.ctx-sq-sys){background:var(--ctx-c3,#93c5fd)!important}',
    ':host([data-pv-light="1"]) #context-card{--ctx-c3:#60a5fa}',
    '#context-card[data-ctx-level="warn"]{--ctx-c1:#f59e0b;--ctx-c2:#fbbf24;--ctx-c3:#fde68a}',
    '#context-card[data-ctx-level="crit"]{--ctx-c1:#ef4444;--ctx-c2:#f87171;--ctx-c3:#fca5a5}',
    ':host([data-pv-light="1"]) #context-card[data-ctx-level="warn"]{--ctx-c1:#d97706;--ctx-c2:#f59e0b;--ctx-c3:#fbbf24}',
    ':host([data-pv-light="1"]) #context-card[data-ctx-level="crit"]{--ctx-c1:#dc2626;--ctx-c2:#ef4444;--ctx-c3:#f87171}',
  ].join('');

  const USAGE_DASHBOARD_CSS = [
    '.page{background:radial-gradient(62% 200px at 50% 0%,color-mix(in srgb,var(--pulse-accent) 7%,transparent),transparent),var(--pulse-background)!important}',
    '.page-head{background:transparent!important;padding:18px 24px 0!important}',
    '.live-dot{box-shadow:0 0 7px var(--pulse-success)}',
    '.actions button,.year-trigger{border:1px solid var(--pulse-border)!important;border-radius:8px!important}',
    '.tabs button[aria-selected=true]:after{height:2px;border-radius:2px;box-shadow:0 0 8px color-mix(in srgb,var(--pulse-accent) 55%,transparent)}',
    '.totals{gap:10px!important;border-bottom:0!important;padding:14px 0 4px!important;margin-bottom:14px!important}',
    '.metric{padding:11px 14px!important;border:1px solid var(--pulse-border)!important;border-radius:10px;background:linear-gradient(180deg,color-mix(in srgb,var(--pulse-foreground) 3%,var(--pulse-card)),var(--pulse-card));box-shadow:inset 0 1px 0 #ffffff0d}',
    '.metric+.metric{border-left:1px solid var(--pulse-border)!important}',
    '.value{font-family:var(--pulse-font-mono,var(--pulse-font));font-size:20px;letter-spacing:-.03em}',
    '.seg{border:1px solid var(--pulse-border);background:var(--pulse-track)!important;border-radius:8px;padding:2.5px}',
    '.seg button[aria-pressed=true]{background:var(--pulse-selected)!important;box-shadow:inset 0 1px 0 #ffffff14}',
    '.year-menu,.tip{backdrop-filter:blur(16px) saturate(140%);border:1px solid var(--pulse-border)!important;box-shadow:inset 0 1px 0 #ffffff12,0 16px 40px var(--pulse-shadow)!important}',
    ':host-context(html[data-ag-cs-win-blur="1"]) :is(.year-menu,.tip),:host-context(html[data-ag-cs-motion="off"]) :is(.year-menu,.tip){backdrop-filter:none!important}',
    '.heat-wrap,.chart-wrap{padding:11px 12px!important;border-radius:10px;border:1px solid var(--pulse-separator)!important;background:color-mix(in srgb,var(--pulse-card) 58%,transparent)}',
    '.selected{margin-top:4px;padding:10px 12px!important;border:1px solid var(--pulse-separator)!important;border-radius:9px}',
    '.table td:not(:first-child){font-family:var(--pulse-font-mono,var(--pulse-font))}',
    '#usage-intro-done,.selected button{border-radius:8px!important}',
  ].join('');

  const L0 = {
    en: [
      'System & Rules',
      'Messages',
      'Tool Output',
      'Quota',
      'Model Quota',
      'Resetting soon',
      'Inserted',
      'Copied',
      'Insert /compact',
      'Low Quota',
      'Running Low',
      'Healthy',
      'Idle',
      'Weekly',
      '5h Win',
      'Main',
      'Swarm/Sub',
    ],
    ru: [
      'Система и правила',
      'Сообщения',
      'Вывод инструментов',
      'Квота',
      'Квота модели',
      'Скоро сброс',
      'Вставлено',
      'Скопировано',
      'Вставить /compact',
      'Мало квоты',
      'Заканчивается',
      'В норме',
      'Ожидание',
      'Неделя',
      'Окно 5ч',
      'Основной',
      'Swarm/Агенты',
    ],
  };

  const resolveLangCode = (raw, win, doc) => {
    let lang = String(raw || '').trim();
    if (!lang || lang.toLowerCase() === 'auto') {
      const htmlLang = String((doc || (win || G).document)?.documentElement?.getAttribute?.('lang') || '').trim();
      lang =
        htmlLang && htmlLang.toLowerCase() !== 'auto'
          ? htmlLang
          : (win || G).navigator?.language || '';
    }
    return /^ru(?:$|[-_])/i.test(String(lang).trim()) ? 'ru' : 'en';
  };

  const safe = (fn) => {
    try {
      return fn();
    } catch {}
  };
  const clp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const okNum = (n, lo = 0) => Number.isFinite(n) && n >= lo;
  const okOrNull = (v) => (okNum(v) ? v : null);
  const f1 = (x) => x.toFixed(1).replace(/\.0$/, '');
  const fmtTok = (n) => (!okNum(n) ? EM : n >= 1e6 ? f1(n / 1e6) + 'M' : n >= 1e3 ? f1(n / 1e3) + 'k' : '' + Math.round(n));
  const fmtSec = (s) => (okNum(s) ? `${s.toFixed(s < 10 ? 2 : 1)}s` : EM);
  const fmtRate = (r) => (okNum(r, 1e-6) ? `${r.toFixed(1)} tok/s` : EM);
  const detectCamp = (m) => (CLAUDE_RE.test(m || '') ? 'claude' : 'gemini');

  const computeLayerRatios = (usedFrac, maxTok, speed) => {
    const t = clp(+usedFrac || 0, 0, 1);
    if (!t) return [0, 0, 0];
    const sys = Math.min(t * 0.34, clp(14e3 / (maxTok > 0 ? maxTok : MAX_CTX_FALLBACK), 0.02, 0.12));
    const rest = Math.max(0, t - sys);
    const mSec = +speed?.modelSeconds || 0;
    const tSec = +speed?.toolSeconds || 0;
    const toolShare = mSec + tSec > 0.05 ? clp(tSec / (mSec + tSec), 0.16, 0.42) : 0.24;
    const tools = rest * toolShare;
    return [sys, Math.max(0, rest - tools), tools];
  };

  const setAttrs = (el, map) => {
    if (!el) return;
    for (const k in map) {
      const v = '' + map[k];
      if (el.getAttribute?.(k) !== v) el.setAttribute(k, v);
    }
  };
  const rmAttrs = (el, ...keys) => {
    if (!el) return;
    for (const k of keys) el.removeAttribute(k);
  };
  const ga = (el, k) => el?.getAttribute?.(k);
  const sp = (el, k, v) => {
    if (el && el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v);
  };
  const rp = (el, ...keys) => {
    if (!el) return;
    for (const k of keys) el.style.removeProperty(k);
  };
  const tx = (el, v) => (v === undefined ? el?.textContent : el && el.textContent !== v ? (el.textContent = v) : undefined);
  const qs = (el, s) => el?.querySelector?.(s);
  const qa = (el, s) => el?.querySelectorAll?.(s) || [];
  const cl = (el, s) => el?.closest?.(s);
  const gR = (el) => el?.getBoundingClientRect?.();
  const gi = (el, id) => (el?.getElementById ? el.getElementById(id) : qs(el, '#' + id));
  const ap = (p, c) => p.appendChild(c);
  const ib = (p, c, r) => p.insertBefore(c, r);
  const clr = (el) => {
    while (el?.firstChild) el.firstChild.remove();
  };
  const stp = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const sh = (n) => n?.shadowRoot;
  const ic = (n) => n?.isConnected !== false;
  const getUsageDashShadow = (r) => {
    const d = gi(r, 'usage-dashboard');
    return sh(d?.firstElementChild || d?.firstChild);
  };
  const cleanupInjected = (r) => {
    if (!r) return;
    const u = getUsageDashShadow(r);
    if (u) for (const n of qa(u, `[${STYLE_ATTR}="1"]`)) n.remove();
    for (const n of qa(r, `[${STYLE_ATTR}="1"],[${INJ_ATTR}="1"],.pv-btn,.pv-acts,.pv-cmp,.pv-rail,.pv-bw,.pv-cb,.pv-qt`)) n.remove();
  };

  const quotaGroupInfo = (g, fb) => {
    const w = g?.windows;
    const gn = g?.name || g?.id;
    const s = `${g?.id || ''} ${gn || ''} ${w?.[W5]?.id || ''} ${w?.[WW]?.id || ''}`;
    if (/argon|wtu/i.test(s)) return ['argon', 'Argon', 'Gemini (Argon)'];
    if (/orchestrat/i.test(s)) return ['orchestrator', 'Orchestrator', 'Orchestrator'];
    if (/claude|anthropic|gpt|openai/i.test(s)) return ['claude', 'Claude', 'Claude / GPT'];
    if (/gemini|google/i.test(s)) return ['gemini', 'Gemini', 'Gemini'];
    return ['other', (gn || fb?.[0] || 'Quota').slice(0, 14), gn || fb?.[1] || 'Model Quota'];
  };
  const quotaRem = (b) => {
    const v = +(b?.remaining ?? b?.remainingFraction);
    if (!b || b.available === false || b.disabled) return null;
    if (b.expired) return 1;
    return okNum(v) && v <= 1 ? v : null;
  };
  const quotaWins = (g) => [
    [W5, g?.windows?.[W5] || g?.fiveHour],
    [WW, g?.windows?.[WW] || g?.[WW]],
  ].filter((x) => quotaRem(x[1]) !== null);
  const pickQuotaGroup = (gs, ml, sel) => {
    const k = /orchestrat/i.test(ml) ? 'orchestrator' : /argon/i.test(ml) ? 'argon' : /claude|anthropic|sonnet|opus|haiku|gpt/i.test(ml) ? 'claude' : 'gemini';
    return (
      G.__agCsUsageCore?.chooseQuotaGroup?.(gs, ml, sel) ||
      gs.find((g) => sel && (g.id === sel || g.name === sel)) ||
      gs.find((g) => quotaGroupInfo(g)[0] === k) ||
      gs.find((g) => quotaGroupInfo(g)[0] === 'gemini') ||
      gs[0] ||
      null
    );
  };
  const fmtEta = (ms, fb) => {
    if (!(ms > 0) || !Number.isFinite(ms)) return fb || 'Resetting soon';
    const s = Math.max(1, Math.round(ms / 1e3));
    const d = (s / 86400) | 0;
    const h = ((s % 86400) / 3600) | 0;
    const m = ((s % 3600) / 60) | 0;
    return d ? `${d}d${h}h` : h ? `${h}h${m}m` : `${Math.max(1, m)}m`;
  };
  const quotaForecastSimple = (b) => {
    const r = quotaRem(b);
    return r === null ? null : { remaining: r, resetInMs: Math.max(0, (Date.parse(b?.resetAt) || 0) - Date.now()) };
  };

  let activeInst = null;

  const mountPulseVialBridge = (opts = {}) => {
    const W = opts.win || G;
    if (!opts.allowMultiple) {
      if (activeInst) {
        activeInst.sync();
        return activeInst;
      }
      for (const scope of [W, G]) safe(() => scope?.[BRIDGE_KEY]?.destroy?.());
    }

    const dc = opts.doc || W.document;
    const de = () => dc?.documentElement;
    const pollMs = Math.max(250, +opts.pollIntervalMs || 3000);
    const idlePollMs = Math.max(pollMs, 20000);
    const ti = (t) => `[${D_PREFIX}testid="${t}"]`;

    const H = (tag, attrs, kids) => {
      const e = dc.createElement(tag);
      if (attrs) {
        for (const p in attrs) {
          if (attrs[p] == null) continue;
          if (p === '_') e.textContent = '' + attrs[p];
          else if (p === 'c') e.className = '' + attrs[p];
          else if (p === 'hidden') e.hidden = !!attrs[p];
          else e.setAttribute(p, '' + attrs[p]);
        }
      }
      if (kids) for (const c of kids) if (c) ap(e, c);
      return e;
    };
    const V = (c, kids, attrs) => H('div', { c: 'pv-' + c, ...attrs }, kids);
    const HS = (c, txt, kids) => H('span', { c: 'pv-' + c, _: txt }, kids);
    const HB = (attrs, kids) => H('button', { type: 'button', ...attrs }, kids);
    const gD = (k) => ga(de(), k);
    const isWinBlur = () => !!(winBlurred || gD(WIN_BLUR_ATTR) === '1');
    const isHidden = () => !!(dc?.hidden || isWinBlur());
    const PI = (c, k, attrs) => ({ c: 'pv-' + c, [P_PREFIX + k]: 1, [INJ_ATTR]: 1, ...attrs });
    const HP = (t, k, txt, attrs) => H(t, { [P_PREFIX + k]: 1, _: txt, ...attrs });
    const gE = (k, choices, fb, v = gD(k)) => (choices.includes(v) ? v : fb);
    const T = (idx) => L0[resolveLangCode(gD(R_LANG), W, dc)][idx];
    const getMotionTier = () =>
      safe(() => W.matchMedia?.('(prefers-reduced-motion:reduce)')?.matches)
        ? 'off'
        : gE(R_MOTION, ['off', 'subtle', 'standard'], 'ultra');
    const getPalette = () => gE(R_PALETTE, ['warm', 'claude'], 'obsidian');
    const getLightPreset = () => (!st.d && (getPalette() === 'warm' || getPalette() === 'claude') ? 'alabaster' : gE(R_LIGHT_PRESET, ['alabaster'], 'crystal'));
    const getAccentTone = () => gE(R_ACCENT, ['cobalt', 'iris', 'amber', 'mono'], 'follow');
    const getCorners = () => gE(R_CORNERS, ['sharp', 'soft'], 'balanced');
    const isTelemetryOff = () => gD(R_TELEMETRY) === 'off';
    const isInactive = () => destroyed || isTelemetryOff();

    let destroyed = false;
    let winBlurred = false;
    let pendingPoll = null;
    let pollTimer = null;
    let compactResetTimer = null;
    let interactSwitchTimer = 0;
    let curPollIntervalMs = 0;

    let ho = null;
    let pf = null;
    let sr = null;
    let cd = null;
    let hd = null;
    let cB = null;
    let bw = null;
    let tL = null;
    let tR = null;
    let qE = null;
    let qT = null;
    let qP = null;
    let qB = null;
    let qR = null;
    let qK = null;
    let segs = [];
    let ob = null;
    let textObs = null;
    const hostCleanups = [];
    const globalCleanups = [];

    let selectedQuotaGroup = '';
    let lastPayload = null;
    let lastDomSig = '';
    let hydrated = false;
    let reqSeq = 0;

    const st = {
      d: true,
      p: 'crystal',
      c: 'gemini',
      cr: false,
      wn: false,
      sr: false,
      f: 0,
      u: null,
      mx: MAX_CTX_FALLBACK,
      m: '',
      t: null,
      l: null,
      tf: null,
      at: null,
      rt: [0, 0, 0],
      hs: -1,
      gs: [],
      tu: null,
      g: '',
    };

    const PR = 'ag-prism-';
    const PID = PR + 'pulse-bar';
    const CV = ti('conversation-view');
    const BS = `[${D_PREFIX}${PID}],[${D_PREFIX}${PR}fallback="1"]`;
    const EX = `[${P_PREFIX}bar="true"]`;
    const ALL_HOST_SEL = `#${PID},${BS},#${HOST_ID},${EX}`;
    const ED_SEL = `[${D_PREFIX}lexical-editor="true"],[contenteditable="true"],textarea`;

    const convOf = (n) => cl(n, CV) || cl(n, `[${CASCADE_ATTR}]`);
    const bodyScope = () => convOf(ho) || dc;
    const isCardOpen = (h, c) =>
      !!(
        c &&
        !c.hidden &&
        ga(h, D_PREFIX + 'layout') !== 'blocked' &&
        (ga(c, 'popover') == null || safe(() => c.matches?.(':popover-open')) !== false)
      );
    const op = () => isCardOpen(ho, cd);
    const B = (id) => gi(sr, id);
    const readDomSig = () => OBS_IDS.map((k) => tx(B(k)) || '').join('|');
    const on = (el, ev, fn, cap, list = hostCleanups) => {
      if (el?.addEventListener) {
        el.addEventListener(ev, fn, cap);
        list.push(() => el.removeEventListener(ev, fn, cap));
      }
    };
    const onGlobal = (el, ev, fn, cap) => on(el, ev, fn, cap, globalCleanups);
    const runCleanups = (list) => {
      while (list.length) safe(list.pop());
    };
    const stopPoll = () => {
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
      curPollIntervalMs = 0;
    };
    const stopCompactReset = () => {
      if (compactResetTimer !== null) {
        clearTimeout(compactResetTimer);
        compactResetTimer = null;
      }
    };
    const cancelInteractSwitch = () => {
      if (interactSwitchTimer) {
        clearTimeout(interactSwitchTimer);
        interactSwitchTimer = 0;
      }
    };

    const syncUsageDashStyle = () => {
      const u = getUsageDashShadow(sr);
      if (u && !qs(u, `[${STYLE_ATTR}="1"]`)) ap(u, H('style', { [STYLE_ATTR]: 1, _: USAGE_DASHBOARD_CSS }));
    };

    const syncHostAttrs = () => {
      if (ho) {
        setAttrs(ho, {
          [A_MODE]: BAR_MODE,
          [A_MOTION]: getMotionTier(),
          [A_LIGHT]: st.d ? 0 : 1,
          [A_PRESET]: getLightPreset(),
          [A_CRIT]: st.cr ? 1 : 0,
          [A_PAL]: getPalette(),
          [A_ACCENT]: getAccentTone(),
          [A_CORNERS]: getCorners(),
          [A_BLUR]: isWinBlur() ? 1 : 0,
        });
        if (st.wn) setAttrs(ho, { [WARN_ATTR]: 1 });
        else rmAttrs(ho, WARN_ATTR);
        if (ga(ho, D_PREFIX + 'layout') === 'blocked' || ho.classList?.contains?.('icons-only')) rp(ho, 'flex-shrink');
        else sp(ho, 'flex-shrink', '0');
      }
      syncUsageDashStyle();
    };

    const schedulePoll = () => {
      stopPoll();
      if (isInactive() || opts.autoPoll === false || isHidden()) return;
      curPollIntervalMs = op() ? pollMs : idlePollMs;
      pollTimer = setTimeout(async () => {
        pollTimer = null;
        if (!isInactive() && !isHidden()) await sync({ passive: true });
        schedulePoll();
      }, curPollIntervalMs);
      pollTimer?.unref?.();
    };

    const resetCardPos = () => cd && rp(cd, '--pv-cx', 'max-width');
    const measureClampCardX = () => {
      if (!op()) return null;
      return safe(() => {
        const w = +W.innerWidth || de()?.clientWidth || 0;
        const p = gR(convOf(ho));
        const hasPane = Number.isFinite(p?.right) && p.width > 120;
        const maxW = hasPane ? Math.max(140, p.width - 16) : w > 24 ? w - 16 : 0;
        const canMeasure = w > 0 || hasPane;
        const cardRect = canMeasure ? gR(cl(ho, '.surface-composer-card,' + ti('agent-input-box'))) : null;
        const s = cd.style;
        const x = parseFloat(s.left);
        const r = Number.isFinite(x) ? NaN : parseFloat(s.right);
        const q = !canMeasure || Number.isFinite(x) || Number.isFinite(r) ? null : gR(cd);
        const pvCx = q?.width > 0 ? parseFloat(s.getPropertyValue('--pv-cx')) || 0 : 0;
        return { w, p, hasPane, maxW, canMeasure, cardRect, x, r, q, pvCx };
      });
    };
    const applyClampCardX = (m) => {
      if (!m) return resetCardPos();
      safe(() => {
        const { w, p, hasPane, maxW, canMeasure, cardRect, r, q, pvCx } = m;
        let { x } = m;
        if (maxW) sp(cd, 'max-width', `${Math.round(maxW)}px`);
        if (!canMeasure) return;
        const t = Math.min(308, maxW || w - 24);
        const a = hasPane ? Math.max(8, p.left + 8) : 12;
        const b = hasPane
          ? Math.min(w > 0 ? w - 8 : p.right - 8, p.right - 8)
          : cardRect?.right > 0
          ? Math.min(w - 12, cardRect.right)
          : w - 12;
        if (!Number.isFinite(x)) {
          if (Number.isFinite(r)) {
            x = (w || b + 12) - r - t;
          } else if (q?.width > 0) {
            x = q.left - pvCx;
          }
        }
        if (Number.isFinite(x)) {
          const dx = x + t > b ? b - x - t : x < a ? a - x : 0;
          sp(cd, '--pv-cx', `${Math.round(dx)}px`);
        }
      });
    };
    const clampCardX = () => applyClampCardX(measureClampCardX());

    const insertCompactCommand = () => {
      const ed = qs(bodyScope(), ED_SEL) || qs(dc, ED_SEL);
      let ok0 = false;
      const emit = () => {
        ed.dispatchEvent?.(new (W.Event || Event)('input', { bubbles: true }));
        ok0 = true;
      };
      if (ed) {
        safe(() => {
          ed.focus?.();
          if (/TEXT|INP/.test(ed.tagName)) {
            ed.value = COMPACT_CMD;
            emit();
          } else {
            safe(() => dc.execCommand?.('selectAll', false, null));
            if (dc.execCommand?.('insertText', false, COMPACT_CMD)) ok0 = true;
            else if (ga(ed, D_PREFIX + 'lexical-editor') !== 'true') {
              ed.textContent = COMPACT_CMD;
              emit();
            }
          }
        });
      }
      safe(() => W.navigator?.clipboard?.writeText?.(COMPACT_CMD));
      if (cB) {
        stopCompactReset();
        tx(cB, '✓ ' + T(ok0 ? 6 : 7));
        compactResetTimer = setTimeout(() => {
          compactResetTimer = null;
          if (cB && !destroyed) tx(cB, COMPACT_CMD);
        }, 1400);
        compactResetTimer?.unref?.();
      }
      if (cd && op()) {
        safe(() => cd.hidePopover?.());
        cd.hidden = true;
        setAttrs(qs(sr, `[${D_PREFIX}card=context]`), { 'aria-expanded': false });
        syncHostAttrs();
        resetCardPos();
        schedulePoll();
      }
    };

    const renderQuotaSection = () => {
      if (!qE || !sr) return;
      const [fb5, fbW] = QUOTA_SLOTS.map((k) => B(k + '-balance'));
      const emptyDash = !!(fb5 && tx(fb5) === EM && (!fbW || tx(fbW) === EM));
      const hasExtQuota =
        !emptyDash &&
        !!(
          QUOTA_SLOTS.some((k) => B(k + '-quota-section')) ||
          qs(sr, `.quota-details,.quota-bar-head,[${D_PREFIX}quota-section="1"]`) ||
          B('quota-siblings')
        );
      const groups = st.gs?.length ? st.gs.filter((g) => quotaWins(g).length > 0) : [];
      const tu = st.tu;
      const subCount = +(tu?.subagents || 0);
      const fbLabels = [T(3), T(4)];
      if (hasExtQuota || (!groups.length && subCount <= 0)) {
        qE.hidden = true;
        return;
      }
      qE.hidden = false;

      const chosen = pickQuotaGroup(groups, st.m, selectedQuotaGroup);
      const isFallback = ho.id !== HOST_ID;
      clr(qB);
      clr(qR);

      if (chosen) {
        qT.hidden = qP.hidden = false;
        tx(qT, isFallback ? 'Plan usage' : quotaGroupInfo(chosen, fbLabels)[2]);
        const forecasts = quotaWins(chosen)
          .map(([w, b]) => [w, quotaForecastSimple(b)])
          .filter((x) => x[1]);
        const minRem = Math.min(2, ...forecasts.map((x) => x[1].remaining));
        const tierIdx = minRem > 1 ? 3 : minRem <= 0.15 ? 0 : minRem <= 0.35 ? 1 : 2;
        setAttrs(qP, { [D_PREFIX + 'pace']: PACE_RANKS[tierIdx] });
        tx(qP, T(9 + tierIdx));

        if (!(qB.hidden = groups.length <= 1)) {
          for (const g of groups) {
            const id = g.id || g.name || '';
            const btn = HB({ c: 'pv-qtab', [P_PREFIX + 'qgroup']: id, 'aria-pressed': g === chosen, _: quotaGroupInfo(g, fbLabels)[1] });
            btn.addEventListener?.('click', (e) => {
              stp(e);
              selectedQuotaGroup = id;
              renderQuotaSection();
            });
            ap(qB, btn);
          }
        }
        for (const [wk, fc] of forecasts) {
          const rem = fc.remaining;
          const pct = clp(rem * 100, 0, 100);
          const fill = H('i', { c: 'pv-qs', [P_PREFIX + 'quota-fill']: wk });
          fill.style.width = `${pct.toFixed(1)}%`;
          ap(
            qR,
            V(
              'qrow',
              [
                HS('qlbl', isFallback ? (wk === WW ? 'Weekly · all models' : '5-hour limit') : T(wk === WW ? 13 : 14)),
                V('qbar', [fill]),
                HS('qval', `${Math.round(pct)}%${fc.resetInMs > 0 ? ` · ${fmtEta(fc.resetInMs, T(5))}` : ''}`),
              ],
              { [D_PREFIX + 'window']: wk, [D_PREFIX + 'warn']: rem <= 0.15 ? 2 : rem <= 0.35 ? 1 : 0 }
            )
          );
        }
      } else {
        qT.hidden = qP.hidden = qB.hidden = true;
      }

      if (!(qK.hidden = subCount <= 0)) {
        const totOf = (x) => x?.totalTokens ?? 0;
        const own = totOf(tu?.own);
        const sub = tu?.delegated ? totOf(tu.delegated) : Math.max(0, totOf(tu?.total) - own);
        tx(qK, own + sub > 0 ? `${T(15)} ${fmtTok(own)} · ${T(16)}(${subCount}) ${fmtTok(sub)}` : `${T(16)} · ${subCount}`);
      }
    };

    const renderMinibarLegend = () => {
      const rate = st.l ?? st.t;
      const pct = Math.round(clp(st.f, 0, 9.99) * 100);
      const r = st.rt[st.hs] || 0;
      tx(
        tL,
        st.hs >= 0 && st.hs <= 2
          ? `${T(st.hs)} · ~${fmtTok(Math.round(r * (st.mx || MAX_CTX_FALLBACK)))} (${(r * 100).toFixed(1)}%)`
          : `TTFT ${fmtSec(st.tf)} · TPS ${fmtRate(rate)}`
      );
      tx(tR, `${st.u !== null ? fmtTok(st.u) : `${pct}%`} / ${fmtTok(st.mx || MAX_CTX_FALLBACK)}`);
    };

    const paintAll = () => {
      if (destroyed || !ho || !sr || !cd) return;
      const cardMeasure = op() ? measureClampCardX() : null;
      const isDark = (st.d =
        safe(() => {
          const rt = gD(R_THEME);
          const a = ga(ho, D_PREFIX + 'pulse-theme') || (ho.style?.getPropertyValue?.('--pulse-scheme') || '').trim();
          if (rt === 'light' || a === 'light') return false;
          if (rt === 'dark' || a === 'dark') return true;
          return !LIGHT_CLASS_RE.test((ga(dc?.body, 'class') || '') + ' ' + (ga(de(), 'class') || ''));
        }) ?? true);

      st.p = getLightPreset();
      const pal = getPalette();
      const acT = getAccentTone();
      const { f, cr } = st;
      const w = cr ? 1 : 0;

      syncHostAttrs();
      const toneKey = { mono: 'm', iris: 'i', amber: 'a' }[acT] || ((pal === 'warm' || pal === 'claude') && acT === 'follow' ? 'a' : 'd');
      const baseColors = PALETTES[isDark ? toneKey : toneKey.toUpperCase()];
      const critColors = cr ? PALETTES[isDark ? 'c' : 'C'] : baseColors;
      [baseColors[0], baseColors[1], baseColors[2], baseColors[1] + (isDark ? '29' : '1f'), critColors[1], `${clp(f * 100, 0, 100).toFixed(1)}%`].map(
        (v, i) => sp(ho, HOST_VARS[i], v)
      );

      setAttrs(cd, { [CARD_MODE_ATTR]: BAR_MODE, [P_PREFIX + 'card-width']: 304 });
      if (ho.id !== HOST_ID) sp(cd, '--c', isDark ? '#303030' : '#fff');

      if (!op()) {
        renderQuotaSection();
        return resetCardPos();
      }
      if (cB) {
        cB.hidden = f < 0.8;
        setAttrs(cB, { title: T(8) });
      }
      if (bw) {
        bw.hidden = false;
        setAttrs(bw, { [D_PREFIX + 'warn']: w, [D_PREFIX + 'camp']: st.c });
      }
      segs.forEach((s, i) => {
        const r = st.rt[i] || 0;
        s.style.width = `${(r * 100).toFixed(2)}%`;
        sp(s, '--sc', critColors[i]);
        setAttrs(s, { [D_PREFIX + 'active']: r > 0.002 ? 1 : 0, [D_PREFIX + 'hover']: st.hs === i ? 1 : 0 });
      });
      renderMinibarLegend();
      renderQuotaSection();
      applyClampCardX(cardMeasure);
    };

    const ingestMetrics = (payload) => {
      if (payload) lastPayload = payload;
      const src = payload || lastPayload;
      const speed = src?.speed || null;
      const cx = speed?.context || null;
      const sc = bodyScope();
      const mtSel = ti('model-selector-trigger');
      const pctRe = /(\d+(?:\.\d+)?)\s*%/;
      const pctMatch = (tx(B('context-percent')) || '').match(pctRe) || (B('context-fill')?.style?.width || '').match(pctRe);
      const okStr = (s) => (s && s !== EM ? s : '');
      const mb = qs(sc, mtSel) || qs(dc, mtSel);
      const readDomNum = (id) => {
        const m = (tx(B(id)) || '').match(/(\d+(?:\.\d+)?)/);
        return m ? +m[1] : null;
      };
      const pick = (a, b) => (payload ? a ?? b : b ?? a);
      const domPct = pctMatch ? +pctMatch[1] / 100 : null;
      const f0 = okOrNull(cx?.usedFraction);
      const uf = pick(f0, domPct) ?? st.f;
      const ml =
        okStr(cx?.model) ||
        speed?.model ||
        okStr(tx(B('context-model'))?.trim()) ||
        ga(mb, 'aria-label') ||
        tx(mb)?.trim() ||
        st.m ||
        '';
      const mx = Number.isFinite(cx?.maxTokens) && cx.maxTokens > 0 ? cx.maxTokens : MAX_CTX_FALLBACK;
      const u0 = okOrNull(cx?.usedTokens);
      const u = payload && u0 !== null ? u0 : (payload ? f0 : domPct) !== null ? Math.round(uf * mx) : u0;
      const pickNum = (v, id) => pick(okOrNull(v), readDomNum(id));
      const t = pickNum(speed?.tps, 'tps');
      const l = pickNum(speed?.latestTps, 'latest-rate') ?? t;
      const tf = pickNum(speed?.ttftSeconds, 'ttft');
      const gs = src?.groups ?? st.gs;
      const tu = speed ? speed.taskUsage || null : payload ? null : st.tu;
      const at = cx?.sampledAt || speed?.savedAt || null;
      st.g = `${at || ''}|${u ?? ''}|${speed?.rounds ?? ''}|${uf.toFixed(4)}|${t ?? ''}`;

      if (ml && st.m && detectCamp(ml) !== detectCamp(st.m)) selectedQuotaGroup = '';
      Object.assign(st, {
        f: uf,
        u,
        mx,
        m: ml,
        c: detectCamp(ml),
        cr: uf >= 0.85,
        wn: st.wn ? uf > 0.78 : uf >= 0.8,
        t,
        l,
        tf,
        at,
        gs,
        tu,
        sr: false,
        rt: computeLayerRatios(uf, mx, speed),
      });
      paintAll();
    };

    const isHomePage = () => {
      const p = W.location?.pathname;
      return !!(qs(dc, '.agy-home,' + ti('home-greeting')) || (p && !/\/c\/[\da-f-]{8,}/i.test(p) && !qs(dc, `${CV},[${CASCADE_ATTR}]`)));
    };
    const isOkHost = (n) =>
      sh(n) && ic(n) && ga(n, D_PREFIX + PR + 'hidden') !== '1' && ga(n, D_PREFIX + 'layout') !== 'blocked' && n.style?.display !== 'none';
    const allHostsBy = (id, sel) => {
      const list = [...qa(dc, `#${id},${sel}`)];
      const byId = gi(dc, id);
      return byId && !list.includes(byId) ? [byId, ...list] : list;
    };
    const allHostNodes = () => [...allHostsBy(PID, BS), ...allHostsBy(HOST_ID, EX)];
    const resolveTargetHost = (t) => {
      const h = t && (t.matches?.(ALL_HOST_SEL) ? t : cl(t, ALL_HOST_SEL));
      if (isOkHost(h)) return h;
      const v = convOf(t);
      return v ? allHostNodes().find((n) => isOkHost(n) && v.contains?.(n)) || null : null;
    };
    const findHost = () => {
      if (isHomePage()) return null;
      const pr = allHostsBy(PID, BS);
      const ex = allHostsBy(HOST_ID, EX);
      const all = [...pr, ...ex];
      const valid = (n) => isOkHost(n) && all.includes(n);
      return (
        all.find((n) => isOkHost(n) && isCardOpen(n, gi(sh(n), 'context-card'))) ||
        (valid(pf) ? pf : null) ||
        resolveTargetHost(dc.activeElement) ||
        (valid(ho) ? ho : null) ||
        pr.find(isOkHost) ||
        ex.find((n) => isOkHost(n) && ga(n, D_PREFIX + 'scope') === 'main') ||
        ex.find(isOkHost) ||
        ex.find(sh) ||
        null
      );
    };

    const detachHost = () => {
      cancelInteractSwitch();
      stopCompactReset();
      ob?.disconnect();
      textObs?.disconnect();
      ob = textObs = null;
      runCleanups(hostCleanups);
      cleanupInjected(sr);
      rmAttrs(cd, CARD_MODE_ATTR, P_PREFIX + 'card-width');
      resetCardPos();
      rmAttrs(ho, ...PV_ATTRS, WARN_ATTR);
      rp(ho, ...HOST_VARS, 'flex-shrink');
      ho = sr = cd = hd = cB = bw = tL = tR = qE = qT = qP = qB = qR = qK = null;
      segs = [];
      st.hs = -1;
      lastPayload = null;
      hydrated = false;
      st.g = '';
    };

    const attachHost = (target) => {
      if (destroyed || !dc) return false;
      const host = isOkHost(target) ? target : findHost();
      const rt = sh(host);
      if (!rt) {
        if (ho) detachHost();
        return false;
      }
      if (host === ho && sr === rt && ic(cd)) {
        syncUsageDashStyle();
        return true;
      }
      detachHost();
      const c = gi(rt, 'context-card');
      if (!c) return false;
      const ariaHid = { 'aria-hidden': 'true' };
      const ins = (n, ref, after) => (ref?.parentNode === c ? ib(c, n, after ? ref.nextSibling : ref) : ap(c, n));

      cleanupInjected(rt);
      ho = host;
      sr = rt;
      cd = c;
      hd = qs(c, '.heading');
      ap(rt, H('style', { [STYLE_ATTR]: 1, _: SHADOW_CSS }));
      syncUsageDashStyle();

      on(c, 'toggle', () => {
        if (op()) {
          paintAll();
          sync();
        } else {
          syncHostAttrs();
          resetCardPos();
        }
        schedulePoll();
      });

      const chip = qs(rt, `[${D_PREFIX}card="context"]`);
      if (chip) {
        ib(chip, H('span', PI('cb', 'chip-minibar', ariaHid), [H('i')]), B('context-ring')?.nextSibling || chip.firstChild);
        for (const ev of ['pointerenter', 'click']) on(chip, ev, () => sync());
      }
      if (hd) {
        cB = HB(PI('cmp', 'compact', { hidden: true, title: T(8), _: COMPACT_CMD }));
        on(cB, 'click', (e) => {
          stp(e);
          insertCompactCommand();
        });
        ap(hd, H('span', { c: 'pv-acts', [INJ_ATTR]: 1 }, [cB]));
      }

      const onHoverSlice = (val) => {
        if (st.hs !== val) {
          st.hs = val;
          segs.forEach((x, k) => setAttrs(x, { [D_PREFIX + 'hover']: k === val ? 1 : 0 }));
          renderMinibarLegend();
        }
      };
      segs = [0, 1, 2].map((i) => {
        const s = H('span', { c: 'pv-seg', [D_PREFIX + 'layer-slice']: i });
        on(s, 'pointerenter', () => onHoverSlice(i));
        on(s, 'pointerleave', () => st.hs === i && onHoverSlice(-1));
        return s;
      });
      tL = HP('span', 'telemetry', `TTFT ${EM} · TPS ${EM}`);
      tR = HP('span', 'capacity', `${EM} / 512k`);
      bw = H('div', PI('bw', 'minibar'), [
        V('trk', [...segs, H('i', { c: 'pv-th', [P_PREFIX + 'threshold']: 85, ...ariaHid })]),
        V('tl', [tL, tR]),
      ]);
      ins(bw, B('context-track'), 1);

      const HQ = (k, hid) => HP('div', k, null, { c: 'pv-' + k, hidden: hid });
      qT = HP('span', 'quota-title', 'Gemini');
      qP = HP('span', 'pace', T(12), { c: 'pv-pace' });
      qB = HQ('qtabs', 1);
      qR = HQ('qrows');
      qK = HQ('qtask', 1);
      qE = H('section', PI('qt', 'quotas', { hidden: true }), [V('qh', [HS('qtitle', null, [qT, qP]), qB]), qR, qK]);
      ins(qE, qs(c, '.card-language') || B('context-note'));

      const MO = W.MutationObserver;
      if (MO) {
        let wasOpen = op();
        let wasOff = isTelemetryOff();
        ob = new MO(() => {
          syncUsageDashStyle();
          if (gD(WIN_BLUR_ATTR) !== '1') winBlurred = false;
          if (isTelemetryOff() || isHidden()) {
            syncHostAttrs();
            stopPoll();
            wasOff = true;
            return;
          }
          paintAll();
          const nowOpen = op();
          if ((nowOpen && !wasOpen) || wasOff) sync();
          wasOpen = nowOpen;
          wasOff = false;
          schedulePoll();
        });
        const obsAttr = (t, filter) => t && safe(() => ob.observe(t, { attributes: true, attributeFilter: filter }));
        obsAttr(c, ['hidden', 'style']);
        obsAttr(host, [D_PREFIX + 'pulse-theme', D_PREFIX + 'layout', D_PREFIX + 'collection', 'class']);
        safe(() => ob.observe(rt, { childList: true }));
        obsAttr(de(), [...ROOT_ATTRS, 'class', WIN_BLUR_ATTR]);
        obsAttr(dc.body, ['class']);

        lastDomSig = readDomSig();
        textObs = new MO(() => {
          if (isInactive() || !ho) return;
          const nextSig = readDomSig();
          if (nextSig !== lastDomSig) {
            lastDomSig = nextSig;
            ingestMetrics(null);
          }
        });
        for (const k of OBS_IDS) {
          const el = B(k);
          if (el) safe(() => textObs.observe(el, { childList: true, characterData: true, subtree: true }));
        }
      }

      paintAll();
      lastDomSig = readDomSig();
      return true;
    };

    const withTimeout = (p, ms) =>
      new Promise((resolve) => {
        const tid = setTimeout(() => resolve(0), ms);
        const done = (v) => {
          clearTimeout(tid);
          resolve(v || 0);
        };
        Promise.resolve(p).then(done, () => done(0));
      });

    const fetchMetricsBridge = (cid) => {
      const m = W[METRICS_KEY + 'Bridge'];
      const input = { conversationId: cid, force: false };
      const fn = W[METRICS_KEY + 'Call'];
      const rk = METRICS_KEY + 'Resolve';
      if (m?.getMetrics) return withTimeout(safe(() => m.getMetrics(input)), 2000);
      if (fn?.call) {
        return withTimeout(
          new Promise((resolve) => {
            const id = 9e8 + (++reqSeq);
            const prev = W[rk];
            const cb = (x, d) => (x === id ? (W[rk] === cb && (W[rk] = prev), resolve(d)) : prev?.(x, d));
            W[rk] = cb;
            safe(() => fn(JSON.stringify({ id, input })));
          }),
          2000
        );
      }
      return 0;
    };

    const getDebugState = () => ({
      attached: !!(ho && sr && ic(ho)),
      mode: BAR_MODE,
      motionTier: getMotionTier(),
      targetFps: 'native',
      lightPreset: getLightPreset(),
      vialMounted: false,
      vialSettled: true,
      rafActive: false,
      pollSuspended: !!(isHidden() || isTelemetryOff() || opts.autoPoll === false),
      pollIntervalMs: curPollIntervalMs,
      cardOpen: op(),
      camp: st.c,
      critical: st.cr,
      streaming: false,
      usedFraction: st.f,
      usedTokens: st.u,
      maxTokens: st.mx,
      model: st.m,
      tps: st.t,
      latestTps: st.l,
      ttftSeconds: st.tf,
      hoveredSlice: st.hs,
      ratios: st.rt.slice(),
      quotaGroups: st.gs.length,
      vialDebug: null,
    });

    const isFallbackHost = (h) =>
      Boolean(h && (h.id === PID || ga(h, D_PREFIX + PR + 'fallback') === '1' || ga(h, D_PREFIX + PID) != null));
    const isExternalHost = (h) => Boolean(h && !isFallbackHost(h));

    const sync = async (syncOpts) => {
      if (isInactive()) {
        stopPoll();
        return getDebugState();
      }
      if (!attachHost()) return getDebugState();
      if (pendingPoll) return pendingPoll;
      const ah = W.agPulseHost;
      const cid =
        safe(() => {
          const id = ga(cl(ho, `[${CASCADE_ATTR}]`), CASCADE_ATTR) || ga(qs(cl(ho, CV), `[${CASCADE_ATTR}]`), CASCADE_ATTR);
          return id && UUID_RE.test(id) ? id : W.location?.pathname?.match?.(/\/c\/([\da-f-]{36})/i)?.[1] || null;
        }) || null;

      const passive = !!syncOpts?.passive;
      const force = !!syncOpts?.force;
      const cardOpen = op();
      const skipDaemonRpc = passive && !force && !cardOpen && hydrated && isExternalHost(ho);

      return (pendingPoll = (async () => {
        let r = 0;
        let er = 0;
        if (ah?.getMetrics && !(skipDaemonRpc && ah.__prismFallback)) {
          r = await withTimeout(
            (async () => ah.getMetrics({ conversationId: cid, force: false }))().catch(() => {
              er = 1;
              return 0;
            }),
            1800
          );
          if (!r && er) r = await withTimeout(safe(() => ah.getMetrics()), 600);
        }
        if ((!r || !r.groups?.length) && !ah?.__prismFallback && !skipDaemonRpc) {
          const b = await fetchMetricsBridge(cid);
          if (b) {
            const rs = r?.speed;
            const bs = b.speed;
            r = r
              ? {
                  ...b,
                  ...r,
                  groups: r.groups?.length ? r.groups : b.groups,
                  speed: { ...bs, ...rs, taskUsage: rs?.taskUsage || bs?.taskUsage },
                }
              : b;
          }
        }
        if (skipDaemonRpc && r && !r.groups?.length && lastPayload?.groups?.length) {
          r = { ...r, groups: lastPayload.groups };
        }
        if (!isInactive() && ho) {
          if (!skipDaemonRpc) hydrated = true;
          ingestMetrics(r || null);
        }
        pendingPoll = null;
        return getDebugState();
      })());
    };

    const setActiveHost = (t) => {
      const h = !destroyed && resolveTargetHost(t);
      if (!h) return ho || null;
      cancelInteractSwitch();
      pf = h;
      if (h !== ho) {
        attachHost(h);
        sync();
      }
      return ho;
    };

    const onVisibility = () => {
      if (destroyed) return;
      if (isHidden()) {
        syncHostAttrs();
        stopPoll();
      } else if (!isTelemetryOff()) {
        sync({ passive: !op() });
        schedulePoll();
      }
    };
    const onInteract = (e) => {
      const t = e?.target;
      const h = !isInactive() && resolveTargetHost(t);
      if (h && h !== ho) {
        pf = h;
        const directHit = h === t || Boolean(h.contains?.(t));
        if (directHit) {
          cancelInteractSwitch();
          attachHost(h);
          sync();
        } else if (!op()) {
          cancelInteractSwitch();
          interactSwitchTimer = setTimeout(() => {
            interactSwitchTimer = 0;
            if (isInactive() || pf !== h || h === ho || op() || !isOkHost(h)) return;
            attachHost(h);
            sync({ passive: true });
          }, 0);
          interactSwitchTimer?.unref?.();
        }
      }
    };

    onGlobal(dc, 'visibilitychange', onVisibility);
    for (const ev of ['pointerdown', 'focusin']) onGlobal(dc, ev, onInteract, true);
    for (const b of [1, 0]) {
      onGlobal(W, b ? 'blur' : 'focus', () => {
        winBlurred = !!b;
        onVisibility();
      });
    }
    onGlobal(dc, 'keydown', () => {
      winBlurred = false;
    }, true);
    onGlobal(W, 'resize', () => {
      if (!isInactive() && op()) clampCardX();
    }, { passive: true });

    const prevExtBridge = W[EXT_BRIDGE_KEY];
    const extBridgeHandler = (e) => {
      safe(() => prevExtBridge?.(e));
      if (isInactive() || !e) return;
      const eh = isOkHost(e.host) ? e.host : null;
      const ev = e.event;
      const d0 = e.data || lastPayload;
      if (ev === 'dispose') {
        if (eh && eh !== ho) {
          if (pf === eh) pf = null;
          return;
        }
        detachHost();
        if (findHost()) attachHost();
        return;
      }
      if (ev === 'focus') {
        if (eh) {
          pf = eh;
          if (eh !== ho && !op()) {
            attachHost(eh);
            ingestMetrics(d0);
          }
        }
        return;
      }
      if (ev === 'card') {
        if (eh) {
          pf = eh;
          if (eh !== ho) attachHost(eh);
        }
        if (op()) {
          if (d0) ingestMetrics(d0);
          else paintAll();
        } else {
          syncHostAttrs();
          resetCardPos();
        }
        schedulePoll();
        return;
      }
      if (/mount|render/.test(ev) && (!eh || !ho || eh === ho || (!op() && !pf && ((pf = eh), attachHost(eh))))) {
        attachHost();
        ingestMetrics(d0);
      }
    };
    safe(() => {
      W[EXT_BRIDGE_KEY] = extBridgeHandler;
    });

    const destroy = () => {
      if (destroyed) return;
      destroyed = true;
      stopPoll();
      cancelInteractSwitch();
      runCleanups(globalCleanups);
      safe(() => {
        if (W[EXT_BRIDGE_KEY] === extBridgeHandler) {
          if (prevExtBridge) W[EXT_BRIDGE_KEY] = prevExtBridge;
          else delete W[EXT_BRIDGE_KEY];
        }
        for (const scope of [W, G]) {
          if (scope?.[BRIDGE_KEY] === inst) delete scope[BRIDGE_KEY];
        }
      });
      detachHost();
      pf = null;
      if (activeInst === inst) activeInst = null;
    };

    const inst = {
      sync,
      setVialEnabled: () => {},
      setActiveHost,
      getActiveHost: () => ho || null,
      getDebugState,
      destroy,
    };

    if (!opts.allowMultiple) {
      activeInst = inst;
      safe(() => {
        W[BRIDGE_KEY] = G[BRIDGE_KEY] = inst;
      });
    }
    if (!isTelemetryOff()) sync();
    schedulePoll();
    return inst;
  };

  return {
    STORAGE_KEY,
    HOST_ID,
    computeLayerRatios,
    detectCamp,
    mountPulseVialBridge,
  };
});
