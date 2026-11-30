(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.__agCsUiMain = factory;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (initialConfig) {
  const VERSION = '1.0.8-beta.2';
  const D = document, W = window, GT = globalThis, ST = setTimeout, CT = clearTimeout, O = Object, AF = Array.from, SJ = JSON.stringify, LS = typeof localStorage !== 'undefined' ? localStorage : null;
  const LEGACY_API_VERSION = 3;
  const CODE_HASH = initialConfig?.codeHash || '';

  for (const k of ['__agTokenHud']) { try { W[k]?.destroy?.(); } catch {} delete W[k]; }
  const existingRuntime = W.__agPrism || W.__agClaudeStyle;
  if (existingRuntime && existingRuntime.version === VERSION && (!CODE_HASH || existingRuntime.codeHash === CODE_HASH)) {
    existingRuntime.refreshConfig(initialConfig);
    return;
  }
  if (Array.isArray(GT.__agCsCleanups)) {
    while (GT.__agCsCleanups.length) {
      const fn = GT.__agCsCleanups.pop();
      try { typeof fn === 'function' && fn(); } catch {}
    }
  }
  if (W.__agClaudeStyle === W.__agPrism) delete W.__agClaudeStyle;
  for (const k of ['__agPrism', '__agClaudeStyle', '__agCsI18n']) {
    try { W[k]?.destroy?.({ keepStandaloneChannels: true }); } catch {}
    delete W[k];
  }

  const usageCore = GT.__agCsUsageCore;
  const rippleCore = GT.__agCsRippleCore;
  const i18nCore = GT.__agCsI18nCore;
  const getLocalesMod = () => GT.__agCsLocales || W.__agCsLocales || null;
  const getDualMascotRig = () => GT.__agDualMascotRig || W.__agDualMascotRig || null;
  const crystalPrismCore = GT.__agCrystalPrismCore;
  const motionEngine = GT.__agMotionEngine;
  const animatedIcons = GT.__agAnimatedIcons;
  const pulseVialBridgeMod = GT.__agCsPulseVialBridge;
  const convAuraMod = GT.__agPrismConvAura;
  const smoothCaretMod = GT.__agPrismSmoothCaret;
  const getSettingsPanelMod = () => GT.__agPrismSettingsPanel || W.__agPrismSettingsPanel || null;

  // Channel 1 活跃语言迷你词典垫片：未加载按需 Settings 通道前由 bootCfg.__uiSlice 供电；全量 i18n-locales.js 就位后自动退让
  const runtimeSliceStore = { active: 'en', byLang: O.create(null) };
  const mergeRuntimeUiSlice = (payload) => {
    if (!payload || typeof payload !== 'object') return;
    if (typeof payload.active === 'string' && payload.active) runtimeSliceStore.active = payload.active;
    if (Array.isArray(payload.keys) && payload.vals && typeof payload.vals === 'object') {
      for (const [lang, arr] of O.entries(payload.vals)) {
        if (!Array.isArray(arr)) continue;
        const dst = { ...(runtimeSliceStore.byLang[lang] || {}) };
        for (let i = 0; i < payload.keys.length; i++) if (typeof arr[i] === 'string' && arr[i]) dst[payload.keys[i]] = arr[i];
        runtimeSliceStore.byLang[lang] = dst;
      }
    }
    if (payload.byLang && typeof payload.byLang === 'object') {
      for (const [k, v] of O.entries(payload.byLang)) {
        if (v && typeof v === 'object') runtimeSliceStore.byLang[k] = { ...(runtimeSliceStore.byLang[k] || {}), ...v };
      }
    }
  };
  const LITE_SWARM_FMT = { 'zh-CN': '主会话 {0}% · 子代理 {1}%', 'zh-TW': '主工作階段 {0}% · 子代理 {1}%', ja: 'メイン {0}% · サブ {1}%', ko: '메인 {0}% · 서브 {1}%', es: 'Principal {0}% · Sub {1}%', fr: 'Principal {0}% · Sous {1}%', de: 'Haupt {0}% · Sub {1}%' };
  const LITE_MORE_FMT = { 'zh-CN': '再显示 {0} 个', 'zh-TW': '再顯示 {0} 個', ja: 'さらに {0} 件表示', ko: '{0}개 더 보기', es: 'Mostrar {0} más', fr: 'Afficher {0} de plus', de: '{0} weitere anzeigen' };
  const ensureLiteLocalesShim = (slicePayload) => {
    mergeRuntimeUiSlice(slicePayload);
    const cur = getLocalesMod();
    if (cur && (cur.__isFullLocales || cur.UI_TABLE)) {
      if (cur.UI_TABLE && cur.LANG_INDEX) {
        for (const [lang, dict] of O.entries(runtimeSliceStore.byLang)) {
          const li = cur.LANG_INDEX[lang];
          if (typeof li !== 'number' || !dict) continue;
          for (const [k, v] of O.entries(dict)) if (Array.isArray(cur.UI_TABLE[k])) cur.UI_TABLE[k][li] = v;
        }
      }
      return;
    }
    if (cur && cur.__isLiteShim) return;
    const shim = {
      __isLiteShim: true,
      getUiStrings(lang) {
        const l = typeof lang === 'string' && lang ? lang : runtimeSliceStore.active || 'en';
        const out = { ...(runtimeSliceStore.byLang[l] || runtimeSliceStore.byLang.en || runtimeSliceStore.byLang[runtimeSliceStore.active] || {}) };
        if (out.optThoughtImmersive && !out.optViewImmersive) out.optViewImmersive = out.optThoughtImmersive;
        if (out.optThoughtBilingual && !out.optViewBilingual) out.optViewBilingual = out.optThoughtBilingual;
        out.swarmSplitSub = (m, s) => (LITE_SWARM_FMT[l] || 'Main {0}% · Swarm {1}%').replace('{0}', m).replace('{1}', s);
        out.showMoreN = (n) => (LITE_MORE_FMT[l] || 'Show {0} more').replace('{0}', n);
        return out;
      },
    };
    GT.__agCsLocales = shim;
    W.__agCsLocales = shim;
  };
  if (initialConfig && initialConfig.__uiSlice) ensureLiteLocalesShim(initialConfig.__uiSlice);
  const getHomeStudioMod = () => GT.__agPrismHomeStudioPanel || W.__agPrismHomeStudioPanel || GT.__agHomeStudioPanel || W.__agHomeStudioPanel || null;
  const homeRippleMod = GT.__agPrismHomeRippleHost;
  const modelGlyphMod = GT.__agPrismModelGlyphCrystal;
  const streamChoreoMod = GT.__agPrismStreamChoreography;
  const prismRimMod = GT.__agPrismRimCanvas;
  const hostEnhancerMod = GT.__agPrismHostEnhancer;
  let ownedCtxMenu = W.__agPrismContextMenu || GT.__agPrismContextMenu || null;

  // 新品牌 Obsidian Prism 主存储键 + 旧版历史键平滑迁移兼容
  const STORAGE_PRISM_KEY = 'ag-prism:config';
  const STORAGE_LEGACY_COLON_KEY = 'ag-claude-style:config';
  const STORAGE_LEGACY_V3_KEY = 'agClaudeStyle.settings.v3';
  const STORAGE_FILE_CFG_KEY = 'ag-prism:lastFileConfig';
  const STORAGE_USAGE_CACHE_KEY = 'ag-prism:trajRollup.v1';
  const SETTINGS_SEC_ID = 'ag-cs-settings-sec';
  const MODEL_PANEL_SEL = '[data-testid="model-selector-panel"]';
  const BLUR_ATTR = 'data-ag-cs-win-blur';
  const K_IC = 'isConnected', K_PE = 'parentElement', K_TC = 'textContent', K_CL = 'classList';
  const isFn = (v) => typeof v === 'function';
  const de = () => D.documentElement;
  const byId = (id) => D.getElementById?.(id) || null;
  const ga = (e, k) => e?.getAttribute?.(k);
  const sa = (e, k, v = '') => e?.setAttribute?.(k, String(v));
  const ha = (e, k) => !!(e?.hasAttribute?.(k));
  const ra = (e, k) => e?.removeAttribute?.(k);
  const qs = (e, s) => e?.querySelector?.(s) || null;
  const qa = (e, s) => e?.querySelectorAll?.(s) || [];
  const cl = (e, s) => e?.closest?.(s) || null;
  const sp = (e, k, v) => e?.style?.setProperty?.(k, v);
  const rp = (e, k) => e?.style?.removeProperty?.(k);
  const clHas = (e, c) => !!(e?.[K_CL]?.contains?.(c));
  const rc = (e) => (isFn(e?.getBoundingClientRect) ? e.getBoundingClientRect() : null);
  const tidOf = (e) => String(ga(e, 'data-testid') || '');
  const tagU = (e) => String(e?.tagName || '').toUpperCase();
  const isElementLike = (n) => !!(n && (n.nodeType === 1 || (n.nodeType === undefined && typeof n.tagName === 'string')));

  const safeParseJsonObj = (raw) => {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const BOOL_ALIAS_PAIRS = [['homeRipple', 'ripple'], ['composerRestyle', 'composer'], ['sidebarRestyle', 'sidebar']];
  const ONOFF_STR_KEYS = 'telemetryModule|effortSliderModule|effortMemory|periodicModelPicker|omniModule|sidebarStudio|autoUpdate|sidebarNavFold'.split('|');
  const pickOf = (v, s, d) => (s.split('|').includes(v) ? v : d);
  const normConvRipple = (v) => (v === true || v === 'true' || v === 'on' ? 'medium' : pickOf(v, 'subtle|medium|full', 'off'));

  const normalizeConfigShape = (rawCfg) => {
    const out = { ...(rawCfg || {}) };
    out.palette = pickOf(out.palette === 'claude' ? 'warm' : out.palette, 'host|obsidian|warm', 'host');
    out.lightPreset = out.lightPreset === 'alabaster' ? 'alabaster' : 'crystal';
    out.motionLevel = pickOf(out.motionLevel, 'off|subtle|standard|ultra', 'ultra');
    out.targetFps = pickOf(out.targetFps, '60|120|180|native', '180');
    for (const k of ['telemetryModule', 'effortSliderModule', 'hostLocalization']) out[k] = pickOf(out[k], 'on|off', 'auto');
    out.thoughtTranslate = pickOf(out.thoughtTranslate, 'machine|ai', 'off');
    out.thoughtTrigger = out.thoughtTrigger === 'expand' ? 'expand' : 'preload';
    out.homeLayout = out.homeMode = pickOf(out.homeLayout ?? out.homeMode, 'classic|off', 'studio');
    for (const [bKey, sKey] of BOOL_ALIAS_PAIRS) {
      const v = out[bKey] !== undefined ? out[bKey] : out[sKey];
      const defOn = bKey !== 'homeRipple';
      const on = v === undefined ? defOn : defOn ? v !== false && v !== 'off' : v === true || v === 'on';
      out[bKey] = on;
      out[sKey] = on ? 'on' : 'off';
    }
    out.placeholderStyle = out.promptStyle = (out.placeholderStyle ?? out.promptStyle) === 'host' ? 'host' : 'studio';
    out.mascot = out.mascot === 'off' || out.mascot === false ? 'off' : /^(minis|quad(-minis)?|r:[ckdw0-4,+m]+)$/.test(out.mascot) ? out.mascot : 'crab';
    out.convRipple = normConvRipple(out.convRipple);
    for (const k of ['sidebarCompact', 'codeLigatures', 'autoArchiveOnExit']) out[k] = out[k] === true || out[k] === 'on';
    for (const k of ['sidebarNavFold', 'sidebarStudio', 'autoUpdate', 'periodicModelPicker']) out[k] = out[k] === 'on' || out[k] === true ? 'on' : 'off';
    for (const k of ['smoothCaret', 'contextMenu']) out[k] = out[k] === undefined ? true : out[k] !== false && out[k] !== 'off';
    out.accentTone = pickOf(out.accentTone, 'follow|cobalt|iris|amber|mono', 'follow');
    out.cornerStyle = pickOf(out.cornerStyle, 'sharp|balanced|soft', 'balanced');
    out.scrollBottomMotion = out.scrollBottomMotion === 'instant' ? 'instant' : 'smooth';
    out.codeFont = pickOf(out.codeFont, 'default|jetbrains|cascadia|sfmono', 'default');
    out.ambientIntensity = pickOf(String(out.ambientIntensity ?? '100'), '0|35|70|100', '100');
    out.thoughtView = out.thoughtView === 'bilingual' ? 'bilingual' : 'immersive';
    for (const k of ['omniModule', 'effortMemory']) out[k] = out[k] === 'off' || out[k] === false ? 'off' : 'on';
    out.linkTarget = out.linkTarget === 'external' ? 'external' : 'builtin';
    out.updateChannel = out.updateChannel === 'beta' ? 'beta' : 'stable';
    const migrateLegacyLang = (v) => {
      if (typeof v !== 'string') return '';
      const t = v.trim();
      if (!t) return '';
      const low = t.toLowerCase().replace(/_/g, '-');
      if (low === 'yue' || low.startsWith('yue-') || low === 'zh-yue' || low.includes('cantonese')) return 'zh-CN';
      return t;
    };
    const rawLang =
      (out.language && out.language !== 'auto' ? migrateLegacyLang(out.language) : '') ||
      (out.lang && out.lang !== 'auto' ? migrateLegacyLang(out.lang) : '');
    out.language = out.lang = rawLang || 'en';
    return out;
  };

  const expandSettingAliases = (rawPatch) => {
    const patch = { ...(rawPatch || {}) };
    if (patch.palette === 'claude') patch.palette = 'warm';
    if (patch.mascot === 'dual') patch.mascot = 'crab';
    for (const [a, b] of [['language', 'lang'], ['homeLayout', 'homeMode'], ['placeholderStyle', 'promptStyle']]) {
      if (a in patch) patch[b] = patch[a];
      else if (b in patch) patch[a] = patch[b];
    };
    for (const [bKey, sKey] of BOOL_ALIAS_PAIRS) {
      if (bKey in patch || sKey in patch) {
        const raw = bKey in patch ? patch[bKey] : patch[sKey];
        const on = raw !== false && raw !== 'off';
        patch[bKey] = on;
        patch[sKey] = on ? 'on' : 'off';
      }
    }
    if ('convRipple' in patch) patch.convRipple = normConvRipple(patch.convRipple);
    for (const k of ['sidebarCompact', 'codeLigatures', 'autoArchiveOnExit']) {
      if (k in patch && typeof patch[k] === 'string') patch[k] = patch[k] === 'on' || patch[k] === 'true';
    }
    for (const k of ['smoothCaret', 'contextMenu']) {
      if (k in patch && typeof patch[k] === 'string') patch[k] = patch[k] !== 'off' && patch[k] !== 'false';
    }
    for (const k of ONOFF_STR_KEYS) {
      if (k in patch && typeof patch[k] === 'boolean') patch[k] = patch[k] ? 'on' : 'off';
    }
    return patch;
  };

  const stripRuntimeMetaKeys = (obj) => {
    const { binding, pollIntervalMs, codeHash, __fromFile, __ackEpoch, __uiSlice, ...clean } = obj || {};
    return clean;
  };

  const loadSettings = (base, explicitOverride = null) => {
    try {
      const cleanBase = expandSettingAliases(stripRuntimeMetaKeys(base)), baseJson = SJ(cleanBase), g = (k) => LS.getItem(k), s = (k, v) => LS.setItem(k, v);
      const prevBaseRaw = g(STORAGE_FILE_CFG_KEY), prevBaseObj = safeParseJsonObj(prevBaseRaw);
      const savedV3 = safeParseJsonObj(g(STORAGE_LEGACY_V3_KEY)), savedLegacyColon = safeParseJsonObj(g(STORAGE_LEGACY_COLON_KEY)), savedPrism = safeParseJsonObj(g(STORAGE_PRISM_KEY));
      const mergedSaved = { ...(savedV3 || {}), ...(savedLegacyColon || {}), ...(savedPrism || {}) };
      let savedMutated = false;
      if (prevBaseObj) {
        for (const [k, v] of O.entries(cleanBase)) if (SJ(prevBaseObj[k]) !== SJ(v)) { O.assign(mergedSaved, expandSettingAliases({ [k]: v })); savedMutated = true; }
      }
      if (explicitOverride && typeof explicitOverride === 'object') {
        const cleanOverride = stripRuntimeMetaKeys(explicitOverride);
        if (O.keys(cleanOverride).length) { O.assign(mergedSaved, expandSettingAliases(cleanOverride)); savedMutated = true; }
      }
      if (!prevBaseRaw || prevBaseRaw !== baseJson) s(STORAGE_FILE_CFG_KEY, baseJson);
      if (savedMutated || (!savedPrism && (savedLegacyColon || savedV3))) { const ser = SJ(mergedSaved); s(STORAGE_PRISM_KEY, ser); s(STORAGE_LEGACY_V3_KEY, ser); }
      if (savedLegacyColon && isFn(LS.removeItem)) LS.removeItem(STORAGE_LEGACY_COLON_KEY);
      return normalizeConfigShape({ ...cleanBase, ...mergedSaved });
    } catch {
      return normalizeConfigShape({ ...stripRuntimeMetaKeys(base), ...stripRuntimeMetaKeys(explicitOverride) });
    }
  };

  let currentBaseConfig = { ...(initialConfig || {}) };
  delete currentBaseConfig.__fromFile;
  delete currentBaseConfig.__ackEpoch;
  let localWriteEpoch = 0;
  let cfg = loadSettings(currentBaseConfig);
  let destroyed = false;
  let internalDomMutating = false;
  let pendingHiddenFullSync = false;

  // 细粒度增量同步标记与脏节点队列
  const dirtyAddedRoots = new Set();
  const dirtyCollapsibleTargets = new Set();
  const dirtyBgCmds = new Set();
  const dirtyTurboRoots = new Set();
  let mainObserver = null;
  let lastFormalConvEl = null;
  let lastFormalCascadeId = '';
  let lastStoreSnapKey = '';
  const DIRTY_KEYS = 'f|t|r|s|a|c|b|o|l|tk|cf|g|m'.split('|');
  const dirtyFlags = {};
  const setAllDirty = (v) => { for (const k of DIRTY_KEYS) dirtyFlags[k] = v; };
  setAllDirty(true);
  const perfStats = {
    lastSyncMs: 0,
    syncCount: 0,
    iconIncrementalRuns: 0,
    iconFullRuns: 0,
  };

  const markAllDirty = () => setAllDirty(true);

  const resolveWireSettingPair = (key, value) => {
    const base = currentBaseConfig || {};
    for (const [a, b, boolStr] of [
      ['homeLayout', 'homeMode'],
      ['homeRipple', 'ripple', 1],
      ['composerRestyle', 'composer', 1],
      ['placeholderStyle', 'promptStyle'],
      ['sidebarRestyle', 'sidebar', 1],
      ['language', 'lang'],
    ]) {
      if (key === a && b in base && !(a in base)) return [b, boolStr ? (value ? 'on' : 'off') : value];
    }
    if ('sidebarCompact|smoothCaret|contextMenu'.split('|').includes(key) && typeof base[key] === 'string') return [key, value ? 'on' : 'off'];
    if (ONOFF_STR_KEYS.includes(key) && typeof value === 'boolean') return [key, value ? 'on' : 'off'];
    if (key === 'palette' && value === 'claude') return ['palette', 'warm'];
    if (key === 'mascot') return ['mascot', value === 'dual' ? 'crab' : value];
    return [key, value];
  };

  const routeConfigDirtyFlags = (prevCfg, nextCfg, patch) => {
    dirtyFlags.g = true;
    const any = (s) => s.split('|').some((k) => prevCfg[k] !== nextCfg[k] || O.hasOwn(patch, k));
    if (any('palette|lightPreset|accentTone|ambientIntensity|cornerStyle|codeFont|codeLigatures')) dirtyFlags.t = true;
    if (any('accentTone|composerRestyle|placeholderStyle|mascot|smoothCaret|telemetryModule|motionLevel|language')) dirtyFlags.c = true;
    if (any('homeLayout|homeRipple|convRipple|motionLevel|language')) dirtyFlags.r = true;
    if (any('sidebarRestyle|sidebarCompact|sidebarNavFold')) dirtyFlags.s = true;
    if (any('thoughtTranslate|thoughtTrigger|thoughtView')) dirtyFlags.l = dirtyFlags.tk = true;
  };

  const persistAndApplyConfigPatch = (rawPatch, emitSingleKey = null) => {
    const prevCfg = { ...cfg }, patch = expandSettingAliases(rawPatch);
    O.assign(currentBaseConfig, stripRuntimeMetaKeys(patch));
    cfg = normalizeConfigShape({ ...cfg, ...patch });
    try {
      const saved = safeParseJsonObj(LS.getItem(STORAGE_PRISM_KEY)) || {};
      O.assign(saved, patch);
      const ser = SJ(saved);
      LS.setItem(STORAGE_PRISM_KEY, ser); LS.setItem(STORAGE_LEGACY_V3_KEY, ser); LS.removeItem?.(STORAGE_LEGACY_COLON_KEY);
      const lf = safeParseJsonObj(LS.getItem(STORAGE_FILE_CFG_KEY));
      if (lf) { O.assign(lf, patch); LS.setItem(STORAGE_FILE_CFG_KEY, SJ(lf)); }
    } catch {}
    const writeEp = ++localWriteEpoch;
    try {
      const send = W[cfg.binding] || W.__agPrismSetting || W.__agClaudeStyleSetting;
      if (isFn(send)) {
        if (emitSingleKey !== null) {
          const [wk, wv] = resolveWireSettingPair(emitSingleKey, rawPatch[emitSingleKey]);
          send(SJ({ key: wk, value: wv, clientEpoch: writeEp }));
        } else {
          const entries = {};
          for (const [k, v] of O.entries(rawPatch || {})) { const [wk, wv] = resolveWireSettingPair(k, v); entries[wk] = wv; }
          if (O.keys(entries).length) send(SJ({ action: 'patch-batch', entries, clientEpoch: writeEp }));
        }
      }
    } catch {}
    routeConfigDirtyFlags(prevCfg, cfg, patch);
    applyRootAttrs();
    scheduleSync();
  };

  const saveSetting = (key, value) => persistAndApplyConfigPatch({ [key]: value }, key);
  const saveSettingsBatch = (patchObj) => { if (patchObj && typeof patchObj === 'object') persistAndApplyConfigPatch(patchObj, null); };

  const pickConcreteLang = (v) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'auto' ? v.trim() : '');

  const getLang = () => {
    const raw =
      pickConcreteLang(cfg.language) ||
      pickConcreteLang(cfg.lang) ||
      pickConcreteLang(currentBaseConfig?.language) ||
      pickConcreteLang(currentBaseConfig?.lang) ||
      (typeof navigator !== 'undefined' && (navigator.language || navigator.languages?.[0])) ||
      'en';
    if (isFn(i18nCore?.normalizeLanguage)) return i18nCore.normalizeLanguage(raw, 'en');
    const low = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    if (/^(?:zh|yue)|cantonese/.test(low)) return /tw|hk|mo|hant/.test(low) ? 'zh-TW' : 'zh-CN';
    return low.match(/^(en|ja|ko|es|fr|de)(?:-|$)/)?.[1] || 'en';
  };

  const uiText = (lang = getLang()) => {
    const mod = getLocalesMod();
    return isFn(mod?.getUiStrings) ? mod.getUiStrings(lang) : {};
  };
  const isZh = () => { const l = getLang(); return l === 'zh-CN' || l === 'zh-TW'; };

  const isDarkTheme = () => {
    for (const l of [D.body?.[K_CL], de()?.[K_CL]]) {
      if (l?.contains('theme-light') || l?.contains('light-theme') || l?.contains('light')) return false;
      if (l?.contains('theme-dark') || l?.contains('dark') || l?.contains('dark-theme')) return true;
    }
    return true;
  };

  const getEffectivePalette = () => pickOf(cfg.palette === 'claude' ? 'warm' : cfg.palette, 'obsidian|warm|host', 'host');
  const getLightPreset = () => (cfg.lightPreset === 'alabaster' ? 'alabaster' : 'crystal');
  const getMotionLevel = () => pickOf(cfg.motionLevel, 'off|subtle|standard|ultra', 'ultra');
  const getTargetFps = () => pickOf(String(cfg.targetFps || ''), '60|120|180|native', '180');
  const getMinFrameGapMs = () => ({ native: 0, 60: 15.2, 120: 7.5 })[getTargetFps()] ?? 4.8;
  const getTelemetryMode = () => pickOf(cfg.telemetryModule, 'on|off', 'auto');
  const getEffortSliderMode = () => pickOf(cfg.effortSliderModule, 'on|off', 'auto');
  const onOffMode = (k) => (cfg[k] === 'off' || cfg[k] === false ? 'off' : 'on');
  const getEffortMemoryMode = () => onOffMode('effortMemory');
  const getPeriodicPickerMode = () => (cfg.periodicModelPicker === 'on' || cfg.periodicModelPicker === true ? 'on' : 'off');
  const getHostLocalizationMode = () => pickOf(cfg.hostLocalization, 'on|off', 'auto');
  const getThoughtTranslateMode = () => pickOf(cfg.thoughtTranslate, 'machine|ai', 'off');
  const getThoughtTriggerTiming = () => (cfg.thoughtTrigger === 'expand' ? 'expand' : 'preload');
  const getAccentTone = () => pickOf(cfg.accentTone, 'cobalt|iris|amber|mono', 'follow');
  const getCornerStyle = () => pickOf(cfg.cornerStyle, 'sharp|soft', 'balanced');
  const getCodeFont = () => pickOf(cfg.codeFont, 'jetbrains|cascadia|sfmono', 'default');
  const isCodeLigaturesEnabled = () => cfg.codeLigatures === true || cfg.codeLigatures === 'on';
  const isContextMenuEnabled = () => cfg.contextMenu !== false && cfg.contextMenu !== 'off';
  const getAmbientIntensitySetting = () => pickOf(String(cfg.ambientIntensity ?? '100'), '0|35|70|100', '100');
  const getAmbientFloat = () => Number(getAmbientIntensitySetting()) / 100;
  const getAmbientCssValue = () => String(getAmbientFloat());
  const getThoughtView = () => (cfg.thoughtView === 'bilingual' ? 'bilingual' : 'immersive');
  const getOmniMode = () => onOffMode('omniModule');
  const getLinkTarget = () => (cfg.linkTarget === 'external' ? 'external' : 'builtin');

  const resolveAuraSpectrumMode = () => {
    const acc = getAccentTone();
    if (acc !== 'follow') return acc;
    const pal = getEffectivePalette();
    if (pal === 'warm') return 'warm';
    if (pal === 'obsidian' && !isDarkTheme() && getLightPreset() === 'alabaster') return 'warm';
    return 'default';
  };

  const isMascotEnabled = () => cfg.mascot !== 'off';

  let _rmFn = null;
  let _rmMql = null;
  const motionReduced = () => {
    if (cfg.motionLevel === 'off') return true;
    if (typeof matchMedia !== 'function') return false;
    if (_rmFn !== matchMedia || !_rmMql) {
      _rmFn = matchMedia;
      _rmMql = matchMedia('(prefers-reduced-motion: reduce)');
    }
    return Boolean(_rmMql?.matches);
  };

  const isMotionStandardOrUltra = () => {
    if (motionReduced()) return false;
    const lv = getMotionLevel();
    return lv === 'standard' || lv === 'ultra';
  };

  const isMotionUltra = () => {
    return !motionReduced() && getMotionLevel() === 'ultra';
  };

  const canMountRealCanvas = (node) => {
    try {
      const cv = node?.ownerDocument?.createElement?.('canvas');
      return !!(cv?.dataset && isFn(cv.getContext) && cv.getContext('2d'));
    } catch { return false; }
  };

  // ── Built-in Thought Translator Overlay Isolation Helpers (Zero-Flicker Guard) ──
  const THOUGHT_ISOLATED_SELECTOR = '.ag-prism-thought-overlay, .ag-prism-thought-raw-toggle, [data-prism-ignore]';

  const isThoughtIsolatedNode = (node) => {
    const el = node ? (isElementLike(node) ? node : node[K_PE]) : null;
    return !!(el && (clHas(el, 'ag-prism-thought-overlay') || clHas(el, 'ag-prism-thought-raw-toggle') || clHas(el, 'ag-prism-thought-body') || ha(el, 'data-prism-ignore') || cl(el, THOUGHT_ISOLATED_SELECTOR)));
  };

  const isMutAll = (m, fn) => {
    if (!m) return false;
    if (fn(m.target)) return true;
    const a = m.addedNodes, r = m.removedNodes, al = a ? a.length : 0, rl = r ? r.length : 0;
    if (!al && !rl) return false;
    for (let i = 0; i < al; i++) if (!fn(a[i])) return false;
    for (let i = 0; i < rl; i++) if (!fn(r[i])) return false;
    return true;
  };
  const isThoughtMutationRecord = (m) => isMutAll(m, isThoughtIsolatedNode);

  const isManagedThoughtPanel = (panel) => !!(isElementLike(panel) && (ha(panel, 'data-op-zh-ready') || ha(panel, 'data-op-zh-pending') || qs(panel, '.ag-prism-thought-overlay')));

  const runGuardedMut = (fn) => {
    const prev = internalDomMutating;
    internalDomMutating = true;
    try { return fn(); } finally {
      if (!prev && isFn(mainObserver?.takeRecords)) try { mainObserver.takeRecords(); } catch {}
      internalDomMutating = prev;
    }
  };

  const setAttrIfChanged = (el, name, val) => { if (el && ga(el, name) !== val) sa(el, name, val); };

  // ── Antigravity React Fiber & Store Bridge ─────────────────────────────
  let cachedSvc = null, cachedStore = null, storeUnsub = null, storeDebounce = null;

  const findFiber = (el) => {
    const k = el && O.keys(el).find((s) => s.startsWith('__reactFiber'));
    return k ? el[k] : null;
  };

  const ensureHooks = (allowPartial = false) => {
    if (cachedSvc && cachedStore) return { svc: cachedSvc, store: cachedStore };
    const anchors = qa(
      D,
      '[data-testid="conversation-view"], [data-testid="agent-input-box"], [data-testid="conversation-list-sidebar"], [data-testid="conversation-row-sidebar"], [data-testid="new-conversation-button"], [data-testid="home-greeting"]'
    );
    for (const el of anchors) {
      for (let f = findFiber(el); f && !(cachedSvc && cachedStore); f = f.return) {
        const p = f.memoizedProps;
        if (!cachedStore && isFn(p?.store?.getState)) cachedStore = p.store;
        for (let d = f.dependencies?.firstContext; d; d = d.next) {
          const v = d.memoizedValue;
          if (!v || typeof v !== 'object') continue;
          if (!cachedSvc && isFn(v.getCascadeTrajectory)) cachedSvc = v;
          if (!cachedStore && isFn(v.store?.getState)) cachedStore = v.store;
        }
      }
      if (cachedSvc && cachedStore) break;
    }
    if (cachedStore && !storeUnsub) {
      storeUnsub = cachedStore.subscribe(() => {
        if (destroyed || storeDebounce) return;
        storeDebounce = ST(() => { storeDebounce = null; if (!destroyed) onStoreChanged(); }, 400);
      });
    }
    return cachedSvc && cachedStore || (allowPartial && (cachedSvc || cachedStore)) ? { svc: cachedSvc, store: cachedStore } : null;
  };

  const getDisplayName = () => {
    const h = ensureHooks(true);
    const raw = String(h?.store?.getState()?.userStatus?.name || '').trim();
    if (!raw) return '';
    return raw.split(/\s+/)[0] || raw;
  };

  const resolveCascadeId = (inputBox) => {
    const cv = inputBox ? cl(inputBox, '[data-testid="conversation-view"]') : qs(D, '[data-testid="conversation-view"]');
    if (inputBox && !cv && cl(inputBox, '.agy-home')) return '';
    if (cv) {
      const attrId = ga(cv, 'data-cascade-id');
      if (attrId && attrId !== 'conversation') return attrId;
    }
    const m = location.pathname.match(/\/c\/([0-9a-f-]{36})/i);
    if (m) return m[1];
    const readCascadeFromFiber = (el, maxDepth) => {
      for (let f = findFiber(el), d = 0; f && d < maxDepth; f = f.return, d++) {
        const p = f.memoizedProps || f.pendingProps;
        if (p && typeof p.cascadeId === 'string' && p.cascadeId) return p.cascadeId;
      }
      return '';
    };
    const fromInputFiber = readCascadeFromFiber(inputBox, 60);
    if (fromInputFiber) return fromInputFiber;
    const fromCvFiber = readCascadeFromFiber(cv, 35);
    if (fromCvFiber) return fromCvFiber;
    if (cv && !cl(inputBox, '[data-testid="subagent-tab-conversation"]')) {
      const h = ensureHooks(true);
      const convoState = h?.store?.getState?.()?.conversation?.convoState;
      if (convoState?.type === 'active' && typeof convoState.cascadeId === 'string' && convoState.cascadeId) {
        return convoState.cascadeId;
      }
      if (convoState?.type === 'subagent' && typeof convoState.childConversationId === 'string' && convoState.childConversationId) {
        return convoState.childConversationId;
      }
    }
    return '';
  };

  // ── Official Dual Mascot Stage ─────────────────────────────────────────
  let msRoot = null, msRig = null, msAnc = null, msOrch = null, msLastTier, msLastHostSleep = false, msActAt = 0;

  const notifyMascot = (eventName, payload) => {
    try { msRig?.notify?.(eventName, payload || {}); } catch {}
  };

  const getLightweightActiveInfo = (card) => {
    if (!card) return null;
    const inputBox = cl(card, '[data-testid="agent-input-box"]');
    const cv = cl(card, '[data-testid="conversation-view"]');
    const cascadeId = cv ? resolveCascadeId(inputBox) : '';
    let isRunning = Boolean(qs(card, '[data-testid="input-cancel-button"]'));
    let isThinking = false;
    let hasError = false;
    if (cascadeId) {
      const st = ensureHooks(true)?.store?.getState?.();
      const sums = st?.trajectorySummaries?.summaries || st?.cascadeTrajectorySummaries || {};
      const entry = sums[cascadeId];
      const sum = entry?.summary || entry || {};
      if (sum.notFullyIdle || sum.hasActivity || sum.status === 2 || sum.hasRunningSubagents) isRunning = true;
      if (sum.status === 3 || sum.hasError) hasError = true;
    }
    if (cv && isRunning) {
      const thinkingEl = qs(cv, '[data-testid="thinking-collapsible-trigger"], [data-testid="worked-for-collapsible"]');
      if (thinkingEl && String(thinkingEl[K_TC] || '').includes('...')) isThinking = true;
    }
    return { cascadeId, isRunning, isThinking, hasError };
  };

  let crabRemoveAttrTimer = 0, queuedCrabAnchor = null;
  const A_CA = 'data-ag-cs-crab-anchor';

  const unmountCrab = () => {
    if (crabRemoveAttrTimer) {
      CT(crabRemoveAttrTimer);
      crabRemoveAttrTimer = 0;
    }
    try { msRig?.dispose?.(); } catch {}
    msRoot?.[K_PE]?.removeChild(msRoot);
    ra(msAnc, A_CA);
    if (ha(de(), 'data-ag-cs-has-crab')) ra(de(), 'data-ag-cs-has-crab');
    msRoot = msRig = msAnc = msOrch = queuedCrabAnchor = null;
    msLastTier = undefined;
    msLastHostSleep = false;
  };

  const syncCrab = (activeCard, activeInfo, modelInfo, yieldMode = 'none') => {
    if (!isMascotEnabled()) return unmountCrab();
    const html = de();
    if (!activeCard) {
      msRoot?.[K_PE]?.removeChild(msRoot);
      try { msRig?.syncPowerState?.(); } catch {}
      if (msAnc) { ra(msAnc, A_CA); msAnc = null; }
      if (ha(html, 'data-ag-cs-has-crab')) {
        if (typeof ST === 'function' && !destroyed) {
          if (!crabRemoveAttrTimer) crabRemoveAttrTimer = ST(() => { crabRemoveAttrTimer = 0; if (!destroyed && !msAnc) runGuardedMut(() => ra(html, 'data-ag-cs-has-crab')); }, 220);
        } else ra(html, 'data-ag-cs-has-crab');
      }
      return;
    }
    if (crabRemoveAttrTimer) { CT(crabRemoveAttrTimer); crabRemoveAttrTimer = 0; }
    if (!msRoot) {
      const stage = D.createElement('div');
      stage.className = 'ag-cs-crab ag-cs-dual-stage';
      sa(stage, 'data-mascot-stage', 'true'); sa(stage, 'aria-hidden', 'true'); sa(stage, 'data-ag-no-i18n'); sa(stage, 'data-ag-owned', '1');
      msRoot = stage;
    }
    const barAnchor = !queuedCrabAnchor ? qs(activeCard, ':scope > div.relative.w-full > div.w-full.rounded-lg') : null;
    const hc = queuedCrabAnchor || barAnchor || activeCard, ak = queuedCrabAnchor ? 'queued' : 'composer';
    let reattached = false;
    if (msRoot[K_PE] !== hc) { ra(msAnc, A_CA); sa(hc, A_CA, ak); hc.appendChild(msRoot); msAnc = hc; reattached = true; }
    else if (ga(hc, A_CA) !== ak) sa(hc, A_CA, ak);
    if (html) setAttrIfChanged(html, 'data-ag-cs-has-crab', '1');

    const nextYield = yieldMode === 'peek' || yieldMode === 'leap' ? yieldMode : 'none';
    if (nextYield === 'peek') setAttrIfChanged(msRoot, 'data-ag-mascot-peek', '1');
    else if (ha(msRoot, 'data-ag-mascot-peek')) ra(msRoot, 'data-ag-mascot-peek');

    const isOrch = !!(modelInfo?.isOrchestrator);
    const curTier = String(modelInfo?.tier || '').toLowerCase();
    const nextState = {
      camp: modelInfo?.mascotCamp || modelInfo?.camp || 'gemini',
      mascot: cfg.mascot,
      streaming: !!(activeInfo?.isRunning),
      streamTier: curTier === 'high' || curTier === 'xhigh' || isOrch ? 3 : 2,
      hasError: !!(activeInfo?.hasError),
      yieldMode: nextYield,
      leapOffsetY: 0,
      popoverRightWidth: 0,
      miniPileEnabled: /minis$|\+m$/.test(cfg.mascot),
      orchestrator: isOrch,
      reducedMotion: motionReduced(),
    };

    const rigMod = getDualMascotRig();
    const mountFn = rigMod && (rigMod.mountDualMascotStage || rigMod.createDualMascotRig);
    const rigHash = rigMod?.__prismCodeHash || '';
    if (msRig && rigMod && (msRig.__r !== rigMod || (rigHash && msRig.__h !== rigHash))) {
      try { (msRig.dispose || msRig.destroy)?.call(msRig); } catch {}
      msRig = null;
      if (msRoot) msRoot.textContent = '';
    }
    if (!msRig && mountFn && canMountRealCanvas(msRoot)) {
      try {
        msRig = mountFn(msRoot, nextState);
        if (msRig) { msRig.__r = rigMod; msRig.__h = rigHash; }
      } catch {
        msRig = null;
      }
    } else {
      try { msRig?.setState?.(nextState); } catch {}
      if (reattached) {
        try { msRig?.reattach?.(); } catch {}
        try { msRig?.syncPowerState?.(); } catch {}
      }
    }

    if (reattached) {
      msOrch = isOrch;
      msLastTier = curTier;
    } else {
      if (msOrch !== null && msOrch !== isOrch) {
        notifyMascot('orchestrator', { on: isOrch });
      }
      msOrch = isOrch;
      if (msLastTier !== undefined && msLastTier !== curTier && (curTier === 'high' || curTier === 'xhigh')) {
        notifyMascot('effort-tier', { tier: curTier });
      }
      msLastTier = curTier;
    }
    const chatSleep = ga(html, 'data-ag-prism-mode') === 'chat';
    if (msLastHostSleep !== chatSleep) {
      msLastHostSleep = chatSleep;
      notifyMascot('host-sleep', { sleep: chatSleep });
    }
  };

  // ── Extracted Domain Controllers Initialization ────────────────────────
  const noopFn = () => null;
  const noopStub = (ov = {}) => new Proxy(ov, { get: (t, k) => (k in t ? t[k] : noopFn) });

  const homeStudioFallback = noopStub({
    wasHero: () => false,
    getScopeKey: () => 'local',
    getUsageRecordsCount: () => 0,
    hasConnectedPanel: () => false,
  });
  let activeHomeStudioMod = null;
  let activeHomeStudioInst = null;
  let lastHomeStudioChannelReqAt = 0;

  const disposeActiveHomeStudio = () => {
    const prev = activeHomeStudioInst;
    activeHomeStudioInst = null;
    activeHomeStudioMod = null;
    if (!prev) return;
    if (isFn(prev.dispose)) { try { prev.dispose(); } catch {} return; }
    for (const k of ['flushUsageCacheNow', 'unmountPanelSeat', 'restoreGreetings']) {
      try { prev[k]?.(); } catch {}
    }
  };

  const requestHomeStudioChannelIfNeeded = () => {
    if (destroyed || cfg.homeLayout !== 'studio') return;
    const now = Date.now();
    if (now - lastHomeStudioChannelReqAt < 1000) return;
    if (!qs(D, '.agy-home')) return;
    const bindingName = currentBaseConfig?.binding || cfg?.binding || '__agPrismSetting';
    const fn = W[bindingName];
    if (!isFn(fn)) return;
    lastHomeStudioChannelReqAt = now;
    try { fn(JSON.stringify({ action: 'request-home-studio-panel' })); } catch {}
  };

  const resolveHomeStudioCtl = () => {
    const mod = getHomeStudioMod();
    if (!mod || !isFn(mod.createHomeStudioPanelController)) {
      if (activeHomeStudioInst) disposeActiveHomeStudio();
      return homeStudioFallback;
    }
    if (activeHomeStudioInst && activeHomeStudioMod === mod) return activeHomeStudioInst;
    if (activeHomeStudioInst) disposeActiveHomeStudio();
    if (destroyed) return homeStudioFallback;
    activeHomeStudioMod = mod;
    activeHomeStudioInst = mod.createHomeStudioPanelController({
      usageCore,
      storageUsageCacheKey: STORAGE_USAGE_CACHE_KEY,
      isDestroyed: () => destroyed,
      getHomeLayout: () => cfg.homeLayout,
      getLang,
      uiText,
      getDisplayName,
      ensureHooks,
      canMountRealCanvas,
      setAttrIfChanged,
      runGuardedMut,
    });
    return activeHomeStudioInst;
  };

  const homeStudioCtl = new Proxy({}, {
    get: (_, k) => (...args) => {
      const ctl = resolveHomeStudioCtl();
      const fn = ctl[k];
      return isFn(fn) ? fn.apply(ctl, args) : null;
    },
  });

  const rippleCtl = homeRippleMod?.createHomeRippleController
    ? homeRippleMod.createHomeRippleController({
        rippleCore,
        isDestroyed: () => destroyed,
        isAllowed: () => cfg.homeRipple !== false && cfg.homeLayout !== 'off',
        isConvAllowed: () => cfg.convRipple !== 'off',
        getConvLevel: () => cfg.convRipple,
        isConvRunning,
        isDarkTheme,
        motionReduced,
        getMinFrameGapMs,
        getAmbientIntensity: getAmbientFloat,
        getAccentTone,
        getEffectivePalette,
        setAttrIfChanged,
        onPointerPressMascot: (clientX) => {
          if (msRig && msRoot) {
            try {
              const mr = rc(msRoot);
              if (mr) notifyMascot('ripple', { x: clientX - mr.left });
            } catch {}
          }
        },
      })
    : noopStub();

  const convAuraCtl = convAuraMod?.createConvAuraController
    ? convAuraMod.createConvAuraController({
        isDestroyed: () => destroyed,
        isHomeRippleEnabled: () => getAmbientFloat() > 0,
        isMotionStandardOrUltra,
        isDarkTheme,
        getMinFrameGapMs,
        getAmbientIntensity: getAmbientFloat,
        getSpectrumMode: resolveAuraSpectrumMode,
        isWindowFocused: () => (typeof D.hasFocus === 'function' ? D.hasFocus() : !D.hidden),
        rippleCore,
        setAttrIfChanged,
        runGuardedMut,
      })
    : noopStub({ advancePhase: () => 'off' });

  const hostEnhancerCtl = hostEnhancerMod?.createHostEnhancerController
    ? hostEnhancerMod.createHostEnhancerController({
        doc: D,
        win: W,
        getLang,
        t: (k) => (k ? uiText()[k] : uiText()),
        isDestroyed: () => destroyed,
        isConvRunning,
        runGuardedMut,
        setAttrIfChanged,
        getConfig: () => normalizeConfigShape(cfg),
      })
    : noopStub();

  function isConvRunning() {
    return Boolean(convAuraMod && typeof convAuraMod.isConvRunning === 'function' && convAuraMod.isConvRunning());
  };

  let prismRimCtl = null;

  const modelGlyphCtl = modelGlyphMod?.createModelGlyphCrystalController
    ? modelGlyphMod.createModelGlyphCrystalController({
        animatedIcons,
        crystalPrismCore,
        isDestroyed: () => destroyed,
        isComposerRestyleEnabled: () => cfg.composerRestyle !== false,
        isZh,
        isDarkTheme,
        motionReduced,
        getMinFrameGapMs,
        canMountRealCanvas,
        getLastPointerPos: () => (prismRimCtl ? prismRimCtl.getLastPointerPos() : { x: -9999, y: -9999 }),
        setAttrIfChanged,
      })
    : noopStub({
        readButtonLabelWithoutGlyph: () => '',
        buildBrandMarkSvg: () => '',
      });

  prismRimCtl = prismRimMod?.createPrismRimCanvasController
    ? prismRimMod.createPrismRimCanvasController({
        isDestroyed: () => destroyed,
        isDarkTheme,
        motionReduced,
        getMinFrameGapMs,
        canMountRealCanvas,
        setAttrIfChanged,
        runGuardedMut,
        getActiveCrystalTrack: () => modelGlyphCtl.getActiveCrystalTrack(),
        setCrystalPointerClient: (x, y) => modelGlyphCtl.setCrystalPointerClient(x, y),
        onPointerActivity: (now) => {
          if (now - msActAt >= 2500) {
            msActAt = now;
            notifyMascot('activity', {});
          }
        },
        onComposerRimUpdate: (info) => {
          try { msRig?.setRimLight?.(info); } catch {}
        },
      })
    : noopStub({ getLastPointerPos: () => ({ x: -9999, y: -9999 }) });

  const smoothCaretCtl = smoothCaretMod?.createSmoothCaretController
    ? smoothCaretMod.createSmoothCaretController({
        isDestroyed: () => destroyed,
        isEnabled: () => cfg.smoothCaret !== false,
        setAttrIfChanged,
        runGuardedMut,
      })
    : noopStub();

  const iconPendSig = new WeakMap();
  const A_IC = 'data-ag-cs-icon-injected', A_OS = 'data-ag-cs-orig-svg', A_OD = 'data-ag-cs-orig-disp';
  const applySingleHostIcon = (btn, iconName, origSvg, size, eqSig) => {
    if (!btn || btn[K_IC] === false || !origSvg || !origSvg.parentNode || !animatedIcons) return;
    if (ga(btn, A_IC) || qs(btn, '.ag-anim-icon')) return;
    const htmlStr = animatedIcons.renderIcon(iconName, { size });
    if (!htmlStr) return;

    const prevDisp = origSvg.style?.getPropertyValue?.('display') || '';
    if (prevDisp) sa(origSvg, A_OD, prevDisp);
    sa(origSvg, 'hidden'); sa(origSvg, A_OS, '1'); origSvg.hidden = true;
    origSvg.style?.setProperty?.('display', 'none', 'important');

    let animSvg = modelGlyphCtl.cloneCachedSvgElement(`icon:${iconName}:${size}`, htmlStr);
    if (!animSvg) {
      animSvg = D.createElement('svg');
      animSvg.className = `ag-anim-icon ag-icon-${iconName}`;
      for (const [k, v] of [['data-anim-icon', iconName], ['width', size], ['height', size], ['viewBox', '0 0 24 24'], ['aria-hidden', 'true']]) sa(animSvg, k, v);
      if (iconName === 'copy-check') sa(animSvg, 'data-icon-state', 'copy');
      animSvg.innerHTML = htmlStr;
    }
    sa(animSvg, 'data-ag-owned', '1');
    origSvg.parentNode.insertBefore(animSvg, origSvg);
    sa(btn, A_IC, iconName);
    const sig = eqSig || iconPendSig.get(btn);
    iconPendSig.delete(btn);
    if (sig) iconSigMap.set(btn, { s: sig, p: btn[K_PE], v: origSvg });
  };

  const streamChoreoCtl = streamChoreoMod?.createStreamChoreographyController
    ? streamChoreoMod.createStreamChoreographyController({
        motionEngine,
        isDestroyed: () => destroyed,
        isComposerRestyleEnabled: () => cfg.composerRestyle !== false,
        isMotionStandardOrUltra,
        isMotionUltra,
        isConvRunning,
        isThoughtIsolatedNode,
        isThoughtMutationRecord,
        isManagedThoughtPanel,
        setAttrIfChanged,
        runGuardedMut,
        cloneCachedSvgElement: (k, s) => modelGlyphCtl.cloneCachedSvgElement(k, s),
        buildBrandMarkSvg: (b, sz, tr, m) => modelGlyphCtl.buildBrandMarkSvg(b, sz, tr, m),
        applySingleHostIcon,
        rippleCtl,
        convAuraCtl,
        notifyMascot,
      })
    : noopStub({
        heroState: {
          wasInHome: false,
          wasInFormalConv: false,
          lastModelSig: null,
          pendingModelShiftNotify: false,
          lastTriggerOrigin: null,
          lastGroupPress: null,
        },
        scheduleTransient: (fn, ms) => ST(fn, ms),
        measureSidebarSelectionSnapshot: () => ({ empty: true }),
        measureVisibleChangedHeaders: () => [],
        measureNewLensOverlays: () => [],
        isStreamMutating: () => false,
        hasStreamObserver: () => false,
      });

  // ── Root Attrs, Spring Tokens & Language Sync ──────────────────────────
  let lastThemeKey = '';
  let lastAppliedLang = '';
  let lastAppliedMotion = '';
  let lastAppliedTelemetry = '';
  let lastMetricsKey = '';
  let lastAbsorbedSyncKey = '';
  const STYLE_ID = 'ag-prism-css';
  const MOTION_OFF_STYLE_ID = 'ag-prism-motion-off-css';

  function flattenMainStyleSheet() {
    const el = document.getElementById?.('ag-prism-css');
    if (!el) return;
    const key = el.getAttribute?.('data-ag-cs-css-hash') || CODE_HASH || '1';
    if (!el.__agRawCss || el.__agRawHash !== key) {
      el.__agRawCss = el.textContent || '';
      el.__agRawHash = key;
    }
    const winObj = typeof W !== 'undefined' ? W : typeof window !== 'undefined' ? window : null;
    const cObj = typeof cfg === 'object' && cfg ? cfg : null;
    const activeAttrs = typeof isDarkTheme === 'function' && cObj ? {
      theme: isDarkTheme() ? 'dark' : 'light',
      palette: getEffectivePalette(),
      'light-preset': getLightPreset(),
      motion: getMotionLevel(),
      accent: getAccentTone(),
      corners: getCornerStyle(),
      'code-font': getCodeFont(),
      ambient: getAmbientCssValue(),
      home: cObj.homeLayout === 'classic' ? 'classic' : cObj.homeLayout === 'off' ? 'off' : 'studio',
      composer: cObj.composerRestyle === false ? 'off' : 'on',
      'logo-ink': cObj.logoInk === 'foreground' ? 'foreground' : 'accent',
      sidebar: cObj.sidebarRestyle === false ? 'off' : 'on',
      'sidebar-compact': cObj.sidebarCompact === true ? 'on' : 'off',
      telemetry: getTelemetryMode(),
      'conv-ripple': cObj.convRipple === 'off' ? '0' : '1',
      'thought-translate': getThoughtTranslateMode(),
      'thought-view': getThoughtTranslateMode() === 'off' ? 'off' : getThoughtView(),
      ligatures: cObj.codeLigatures === true ? '1' : '0',
    } : {};
    const redMotion = Boolean(winObj?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const forcedColors = Boolean(winObj?.matchMedia?.('(forced-colors: active)')?.matches);
    const profKey = key + '|' + Object.values(activeAttrs).join('|') + '|' + (+redMotion) + (+forcedColors);
    if (el.getAttribute?.('data-ag-cs-flat') === profKey) return;
    if (el.textContent !== el.__agRawCss) runGuardedMut(() => { el.textContent = el.__agRawCss; });
    const rules = el.sheet?.cssRules;
    if (!rules?.length) return;
    const splitC = (s) => {
      const out = [];
      for (let i = 0, d = 0, q = '', st = 0; i <= s.length; i++) {
        const c = s[i];
        if (c === '\\') { i++; continue; }
        if (q) { if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '(' || c === '[') d++;
        else if (c === ')' || c === ']') d--;
        else if ((!c || (c === ',' && !d)) && i >= st) { const t = s.slice(st, i).trim(); if (t) out.push(t); st = i + 1; }
      }
      return out;
    };
    const matchAttrToken = (tok) => {
      const m = /^\[data-ag-(?:cs|prism)-([a-z-]+)="([^"]*)"\]$/.exec(tok);
      if (!m) return null;
      const k = m[1], v = m[2];
      if (!(k in activeAttrs)) return null;
      return activeAttrs[k] === v;
    };
    const extractPseudo = (str, name) => {
      const items = [];
      let rest = '', i = 0;
      const tag = ':' + name + '(';
      while (i < str.length) {
        if (str.startsWith(tag, i)) {
          let d = 1, q = '', j = i + tag.length;
          for (; j < str.length && d > 0; j++) {
            const c = str[j];
            if (c === '\\') { j++; continue; }
            if (q) { if (c === q) q = ''; continue; }
            if (c === '"' || c === "'") q = c;
            else if (c === '(') d++;
            else if (c === ')') d--;
          }
          if (d === 0) { items.push(str.slice(i + tag.length, j - 1)); i = j; continue; }
        }
        rest += str[i++];
      }
      return { rest, items };
    };
    const evalCompoundAttrs = (seg) => {
      const rIs = extractPseudo(seg, 'is');
      for (const inner of rIs.items) {
        const parts = splitC(inner);
        let anyAlive = false;
        for (const p of parts) {
          if (evalCompoundAttrs(p.trim())) { anyAlive = true; break; }
        }
        if (!anyAlive) return false;
      }
      const rNot = extractPseudo(rIs.rest, 'not');
      for (const inner of rNot.items) {
        const parts = splitC(inner);
        for (const p of parts) {
          if (matchAttrToken(p.trim()) === true) return false;
        }
      }
      const re = /\[data-ag-(?:cs|prism)-([a-z-]+)="([^"]*)"\]/g;
      let m;
      while ((m = re.exec(rNot.rest))) {
        const k = m[1], v = m[2];
        if ((k in activeAttrs) && activeAttrs[k] !== v) return false;
      }
      return true;
    };
    const isBranchAlive = (sel) => {
      const s = sel.trim();
      if (!s) return false;
      if (activeAttrs.theme === 'dark' && /(?<!:not\([^)]*)\.(?:theme-light|light-theme)\b/.test(s)) return false;
      if (!s.startsWith('html')) return true;
      let d = 0, q = '', sep = s.length;
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '\\') { i++; continue; }
        if (q) { if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '(' || c === '[') d++;
        else if (c === ')' || c === ']') d--;
        else if (d === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) { sep = i; break; }
      }
      return evalCompoundAttrs(s.slice(0, sep));
    };
    const hasTopComb = (p) => {
      let pd = 0, pq = '';
      for (let i = 0; i < p.length; i++) {
        const c = p[i];
        if (c === '\\') { i++; continue; }
        if (pq) { if (c === pq) pq = ''; continue; }
        if (c === '"' || c === "'") pq = c;
        else if (c === '(' || c === '[') pd++;
        else if (c === ')' || c === ']') pd--;
        else if (pd === 0 && (c === ' ' || c === '\t' || c === '>' || c === '+' || c === '~')) return true;
      }
      return false;
    };
    const expOneIs = (s) => {
      let d = 0, q = '', lastSep = -1;
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c === '\\') { i++; continue; }
        if (q) { if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '(' || c === '[') d++;
        else if (c === ')' || c === ']') d--;
        else if (d === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) lastSep = i;
      }
      const prefix = s.slice(0, lastSep + 1), tail = s.slice(lastSep + 1);
      let d2 = 0, q2 = '', idx = -1, end = -1;
      for (let i = 0; i < tail.length; i++) {
        const c = tail[i];
        if (c === '\\') { i++; continue; }
        if (q2) { if (c === q2) q2 = ''; continue; }
        if (c === '"' || c === "'") { q2 = c; continue; }
        if (idx < 0) {
          if (c === '(' || c === '[') {
            if (d2 === 0 && c === '(' && i >= 3 && tail.slice(i - 3, i + 1) === ':is(') {
              idx = i - 3;
              d2 = 1;
            } else {
              d2++;
            }
          } else if (c === ')' || c === ']') {
            if (d2 > 0) d2--;
          }
        } else {
          if (c === '(') d2++;
          else if (c === ')' && !--d2) { end = i; break; }
        }
      }
      if (idx < 0 || end < 0) return null;
      const inner = tail.slice(idx + 4, end);
      if (inner.includes(':is(') || inner.includes('#')) return null;
      const parts = splitC(inner);
      if (parts.length < 2 || parts.length > 24) return null;
      const pre = tail.slice(0, idx), post = tail.slice(end + 1);
      if (pre && parts.some((p) => /^[a-zA-Z*]/.test(p))) return null;
      if ((post || /[>+~]\s*$/.test(prefix)) && parts.some(hasTopComb)) return null;
      return parts.map((p) => prefix + pre + p + post);
    };
    const expRightmostIs = (s) => {
      let cur = [s];
      for (let iter = 0; iter < 6; iter++) {
        let changed = false;
        const next = [];
        for (const item of cur) {
          const exp = expOneIs(item);
          if (exp && next.length + exp.length <= 32) {
            for (const e of exp) next.push(e);
            changed = true;
          } else {
            next.push(item);
          }
        }
        cur = next;
        if (!changed) break;
      }
      return cur;
    };
    const filterAndExpandSel = (sel) => {
      const alive = splitC(sel).filter(isBranchAlive);
      if (!alive.length) return '';
      const out = [];
      for (const a of alive) {
        const exp = expRightmostIs(a);
        for (const e of exp) out.push(e);
      }
      return out.join(',');
    };
    const walk = (rs, ps) => {
      const out = [];
      for (const r of rs) {
        if (r.type === 1) {
          let sel = r.selectorText;
          if (ps) sel = splitC(ps).flatMap((p) => splitC(sel).map((c) => {
            const fi = c.indexOf('&');
            return fi < 0 ? p + ' ' + c : fi === 0 && c.indexOf('&', 1) < 0 ? p + c.slice(1) : c.replace(/&/g, ':is(' + p + ')');
          })).join(',');
          const aliveSel = splitC(sel).filter(isBranchAlive).join(',');
          if (!aliveSel) continue;
          if (r.style?.cssText) {
            const finalSel = filterAndExpandSel(aliveSel);
            if (finalSel) out.push(finalSel + '{' + r.style.cssText + '}');
          }
          if (r.cssRules?.length) out.push(...walk(r.cssRules, aliveSel));
        } else if (r.type === 4 || r.type === 12) {
          const cond = String(r.conditionText || '');
          if (r.type === 4 && !redMotion && /prefers-reduced-motion\s*:\s*reduce/i.test(cond)) continue;
          if (r.type === 4 && !forcedColors && /forced-colors\s*:\s*active/i.test(cond)) continue;
          const inner = walk(r.cssRules || [], ps);
          if (inner.length) out.push((r.type === 4 ? '@media ' : '@supports ') + cond + '{' + inner.join('\n') + '}');
        } else if (!r.selectorText && r.style?.cssText && ps) {
          const finalSel = filterAndExpandSel(ps);
          if (finalSel) out.push(finalSel + '{' + r.style.cssText + '}');
        } else if (r.cssText) out.push(r.cssText);
      }
      return out;
    };
    try {
      const flat = walk(rules, '').join('\n');
      if (flat) runGuardedMut(() => { el.textContent = flat; el.setAttribute?.('data-ag-cs-flat', profKey); });
    } catch {}
  }

  const syncMotionOffStyle = (isOff) => {
    const el = byId(MOTION_OFF_STYLE_ID);
    if (!isOff) return el?.remove?.();
    if (!el && isFn(D.createElement)) {
      const s = D.createElement('style');
      s.id = MOTION_OFF_STYLE_ID;
      sa(s, 'data-ag-owned', '1');
      s.textContent = 'html[data-ag-cs-style][data-ag-cs-motion="off"]{&,& *,& *::before,& *::after{animation:none!important;transition:none!important}}';
      (D.head || de())?.appendChild?.(s);
    }
  };

  const refreshOpenUiForLanguage = () => {
    const inHero = !!(qs(D, '.agy-home [data-testid="home-greeting"]'));
    if (inHero && cfg.homeLayout === 'studio' && !getHomeStudioMod()) requestHomeStudioChannelIfNeeded();
    homeStudioCtl.syncGreeting(inHero);
    if (inHero && cfg.homeLayout === 'studio') { homeStudioCtl.renderHomePanel(true); const hp = qs(D, '.ag-cs-home-panel'); if (hp) { setAttrIfChanged(hp, A_PB, '1'); setAttrIfChanged(hp, A_PM, '1'); } }
    syncComposers(null);
    ensureSettingsSection();
    try { hostEnhancerCtl.onThemeChange?.(false); hostEnhancerCtl.sync?.(); } catch {}
    syncAbsorbedModules();
    try { modelGlyphCtl.syncModelSelectorPanel?.(latestPrimaryModelInfo); } catch {}
    ensurePulseBridge(true);
  };

  function syncAbsorbedModules(force = false) {
    const tel = W.__agPrismTelemetry, eff = W.__agPrismEffortSlider, th = W.__agPrismThought, thUi = W.__agPrismThoughtSettingsUi;
    const omni = W.__agPrismOmni, meta = W.__agPrismOmniServerMeta || null, sb = W.__agPrismSidebar, sbMeta = W.__agPrismSidebarMeta || null;
    const ctxMenu = W.__agPrismContextMenu || GT.__agPrismContextMenu, hiInst = W.__agPrismHostI18n;
    if (ctxMenu && !ownedCtxMenu) ownedCtxMenu = ctxMenu;
    const motionLv = getMotionLevel(), ctxEnabled = isContextMenuEnabled() && !destroyed, hiMode = getHostLocalizationMode(), curLang = getLang();
    const key = [
      VERSION, curLang, motionLv, getTelemetryMode(), getEffortSliderMode(), getEffortMemoryMode(), hiMode,
      getThoughtTranslateMode(), getThoughtTriggerTiming(), getThoughtView(), getOmniMode(), getLinkTarget(),
      +(cfg.sidebarStudio === 'on'), +ctxEnabled, meta?.baseUrl || '', sbMeta?.version || '', +!!sbMeta?.serviceReady,
      +!!tel, +!!eff, +!!hiInst, +!!th, +!!thUi, +!!omni, +!!sb, +!!ctxMenu,
    ].join('|');
    if (!force && key === lastAbsorbedSyncKey) return;
    lastAbsorbedSyncKey = key;
    const run = (fn) => { try { fn(); } catch {} };
    run(() => tel?.sync?.(cfg));
    run(() => eff?.sync?.(cfg));
    run(() => {
      if (hiMode === 'auto' && curLang !== 'zh-CN') { hiInst?.destroy?.(); ra(de(), 'data-ag-prism-host-i18n'); }
      else if (isFn(hiInst?.setMode)) hiInst.setMode(hiMode === 'on' ? 'on' : hiMode === 'off' ? 'off' : 'auto');
    });
    run(() => th?.sync?.(cfg));
    run(() => (getOmniMode() === 'off' ? omni?.destroy?.() : omni?.sync?.(cfg, meta)));
    run(() => sb?.sync?.(cfg, sbMeta));
    run(() => ctxMenu?.sync?.({ enabled: ctxEnabled, lang: curLang, motionLevel: motionLv }));
    run(() => byId(SETTINGS_SEC_ID)?.__prismMountThoughtUi?.());
  }

  const invRim = () => { prismRimCtl.invalidateMetrics?.(); prismRimCtl.markDirty(); };
  function applyRootAttrs(forceAbsorbed = false) {
    const html = D.documentElement;
    if (!html) return;
    const palette = getEffectivePalette();
    const lightPreset = getLightPreset();
    const lang = getLang();
    const motionLv = getMotionLevel();
    const targetFps = getTargetFps();
    const telemetryMod = getTelemetryMode();
    const effortSliderMod = getEffortSliderMode();
    const dark = isDarkTheme();

    runGuardedMut(() => {
      const csA = {
        style: '1', theme: dark ? 'dark' : 'light', palette, 'light-preset': lightPreset, motion: motionLv,
        'target-fps': targetFps, telemetry: telemetryMod, 'effort-slider': effortSliderMod,
        'thought-translate': getThoughtTranslateMode(), accent: getAccentTone(), corners: getCornerStyle(),
        'scroll-bottom': cfg.scrollBottomMotion === 'instant' ? 'instant' : 'smooth', 'code-font': getCodeFont(),
        ligatures: isCodeLigaturesEnabled() ? '1' : '0', ambient: getAmbientCssValue(),
        home: cfg.homeLayout === 'classic' ? 'classic' : cfg.homeLayout === 'off' ? 'off' : 'studio',
        composer: cfg.composerRestyle === false ? 'off' : 'on', 'logo-ink': cfg.logoInk === 'foreground' ? 'foreground' : 'accent',
        sidebar: cfg.sidebarRestyle === false ? 'off' : 'on', 'sidebar-compact': cfg.sidebarCompact === true ? 'on' : 'off',
        'sb-fold': cfg.sidebarNavFold === 'on' ? 'on' : 'off', lang,
      };
      for (const [k, v] of O.entries(csA)) setAttrIfChanged(html, 'data-ag-cs-' + k, v);
      for (const [k, v] of [['', VERSION], ['-omni', getOmniMode()], ['-link-target', getLinkTarget()], ['-sidebar-studio', cfg.sidebarStudio === 'on' ? 'on' : 'off']]) {
        setAttrIfChanged(html, 'data-ag-prism' + k, v);
      }
      if (cfg.sidebarRestyle === false) {
        if (ha(html, 'data-ag-cs-sidebar-collapsed')) ra(html, 'data-ag-cs-sidebar-collapsed');
        qa(D, '.ag-cs-sidebar-glide-pill').forEach((n) => n.remove());
        clearSidebarDateGroups();
      }
      if (isFn(i18nCore?.isCjkLanguage) ? i18nCore.isCjkLanguage(lang) : isZh()) setAttrIfChanged(html, 'data-ag-cs-cjk', '1');
      else if (ha(html, 'data-ag-cs-cjk')) ra(html, 'data-ag-cs-cjk');

      syncMotionOffStyle(motionLv === 'off');
      flattenMainStyleSheet();
      syncAbsorbedModules(forceAbsorbed);
      const tv = 'data-ag-prism-thought-view';
      if (getThoughtTranslateMode() === 'off') { if (ha(html, tv)) ra(html, tv); }
      else setAttrIfChanged(html, tv, getThoughtView());
      syncCaretListeners(cfg.smoothCaret !== false);

      if (telemetryMod !== lastAppliedTelemetry) {
        const prevTel = lastAppliedTelemetry;
        lastAppliedTelemetry = telemetryMod;
        if (prevTel) ensurePulseBridge(telemetryMod !== 'off');
      }

      const refreshOptics = () => { rippleCtl.refreshTheme(); convAuraCtl.sync(); convAuraCtl.refreshTheme(); invRim(); };
      if (motionLv !== lastAppliedMotion) {
        const prevMotion = lastAppliedMotion;
        lastAppliedMotion = motionLv;
        if (prevMotion) try { rippleCtl.sync?.(); } catch {}
        refreshOptics();
        if (prevMotion) {
          dirtyFlags.c = true; syncHostAnimatedIcons(null); streamChoreoCtl.syncDualStreamEngine();
          modelGlyphCtl.syncModelSelectorPanel?.(latestPrimaryModelInfo);
        }
      }
      if (lang !== lastAppliedLang) {
        const prevLang = lastAppliedLang;
        lastAppliedLang = lang;
        if (prevLang) refreshOpenUiForLanguage();
      }
      const themeKey = `${palette}|${lightPreset}|${dark ? 'd' : 'l'}|${getAccentTone()}|${getAmbientIntensitySetting()}|${getCornerStyle()}`;
      if (themeKey !== lastThemeKey) {
        lastThemeKey = themeKey;
        refreshOptics();
        try { hostEnhancerCtl.onThemeChange?.(); } catch {}
      }
      const metricsKey = `${lang}|${getCodeFont()}|${isCodeLigaturesEnabled() ? 1 : 0}|${getCornerStyle()}|${cfg.composerRestyle === false ? 0 : 1}`;
      if (metricsKey !== lastMetricsKey) {
        const hadPrev = lastMetricsKey !== '';
        lastMetricsKey = metricsKey;
        if (hadPrev) { invRim(); smoothCaretCtl.bumpMetricsEpoch(); smoothCaretCtl.queue(false, true, true); }
      }
    });
  }

  // ── Composer Prism Box, Placeholder, Glyph & Mascot Clearance ──────────
  const T_TK = 'interaction-takeover-card', T_RP = 'running-items-panel', T_QM = 'queued-messages-card', T_SQ = 'side-question-panel', S_RP = '[data-testid="running-items-panel"]', S_IB = '[data-testid="agent-input-box"]', S_SUB = '[data-testid="subagent-tab-conversation"]';
  const TK_SEL = '[data-testid="interaction-takeover-card"], [data-testid="side-question-panel"]', A_Q = 'data-ag-cs-queued', A_QA = 'data-ag-queued-act', A_TK = 'data-ag-cs-takeover', A_TKO = A_TK + '-open', A_PB = 'data-ag-cs-prism-box', A_PM = 'data-ag-cs-prism-mirror';
  const seenClrWraps = new WeakSet();
  const setClr = (el, a, on, gap = '46px') => {
    if (!el) return;
    if (on) { seenClrWraps.add(el); setAttrIfChanged(el, a, '1'); if (el.style.getPropertyValue('margin-bottom') !== gap) el.style.setProperty('margin-bottom', gap, 'important'); }
    else if (ha(el, a)) { ra(el, a); rp(el, 'margin-bottom'); }
  };
  const isRunOpen = (el) => tidOf(el) === T_RP && String(el.className || '').includes('grid-rows-[1fr]');
  const gp = (el, p) => el?.style?.getPropertyValue?.(p) || el?.style?.[p] || '';
  const csOf = (el, m) => { if (!el) return null; if (m?.has(el)) return m.get(el); let c = null; try { c = W.getComputedStyle?.(el) || null; } catch {} m?.set(el, c); return c; };
  const styV = (el, p, m) => gp(el, p) || csOf(el, m)?.[p] || '';
  const isCt = (el, m) => { const d = styV(el, 'display', m); return d === 'contents' || (!d && clHas(el, 'contents')); };
  const isHidEl = (el, lay, m) => {
    if (!isElementLike(el) || el.hidden || ha(el, 'hidden') || ga(el, 'aria-hidden') === 'true' || /(?:^|\s)(?:hidden|sr-only|grid-rows-\[0fr\]|h-0|max-h-0)(?:\s|$)/.test(el.className || '')) return true;
    const sd = gp(el, 'display'), sv = gp(el, 'visibility');
    if (sd === 'none' || sv === 'hidden') return true;
    const cs = !sd || !sv ? csOf(el, m) : null, dp = sd || cs?.display || '', vs = sv || cs?.visibility || '';
    if (dp === 'none' || vs === 'hidden') return true;
    if (dp === 'contents' || (!dp && clHas(el, 'contents')) || !lay || isRunOpen(el)) return false;
    if (cl(el, '[hidden], .hidden')) return true;
    const r = rc(el);
    return !!(r && (r.height <= 1 || r.width <= 1));
  };
  const hasVisQ = (el, lay, d = 0, m = null) => {
    if (!el || d > 4 || /(?:^|\s)ag-(?:cs|v2|prism|omni|pulse)-/.test((el.className || '') + ' ' + (el.id || ''))) return false;
    if (isHidEl(el, lay, m)) {
      const p = lay && !isHidEl(el, false, m) && qs(el, S_RP);
      if (!p || !isRunOpen(p)) return false;
      for (let c = p; c && c !== el; c = c[K_PE]) if (isHidEl(c, false, m)) return false;
      return true;
    }
    const t = tidOf(el);
    if (t === T_RP) return String(el.className || '').includes('grid-rows-[1fr]');
    if (t === T_QM) return true;
    const ks = AF(el.children || []);
    if (!ks.length) return !!(el[K_TC] || '').trim() || /^(?:IMG|SVG|CANVAS|INPUT|TEXTAREA|BUTTON)$/.test(tagU(el));
    return AF(el.childNodes || []).some((n) => n?.nodeType === 3 && String(n.nodeValue || '').trim()) || ks.some((k) => hasVisQ(k, lay, d + 1, m));
  };

  const findVisQueuedCard = (el, lay, m) => {
    if (!el || isHidEl(el, lay, m)) return null;
    const q = tidOf(el) === T_QM ? el : qs(el, `[data-testid="${T_QM}"]`);
    if (!q || isHidEl(q, lay, m)) return null;
    for (let c = q[K_PE]; c && c !== el; c = c[K_PE]) if (isHidEl(c, lay, m)) return null;
    return q;
  };

  let modelLockRetryTm = 0;
  const clearModelPosLock = () => {
    if (modelLockRetryTm) { CT(modelLockRetryTm); modelLockRetryTm = 0; }
    qa(D, '[data-ag-cs-model-pos]').forEach((el) => { ra(el, 'data-ag-cs-model-pos'); rp(el, '--ag-model-lock-tf'); });
  };

  const syncModelMenuRootAttrs = (panel, posTop) => {
    const h = de();
    if (h && ha(h, 'data-ag-cs-model-menu')) ra(h, 'data-ag-cs-model-menu');
    if (panel) {
      const ov = cl(panel, '.agy-overlay');
      if (ov) {
        setAttrIfChanged(ov, 'data-ag-cs-model-overlay', '1');
        const pos = ov.parentElement;
        if (pos && pos.getAttribute('role') === 'presentation' && !pos.hasAttribute('data-ag-cs-model-pos')) {
          const isResizingNow = ga(h, 'data-ag-cs-resizing') === '1';
          const needSlider = getEffortSliderMode() !== 'off';
          const sliderReady = !needSlider || Boolean(qs(panel, '.ces-ag-section'));
          if (!isResizingNow && sliderReady) {
            const tf = pos.style.transform || '';
            const topNow = posTop !== undefined ? posTop : (rc(pos)?.top || 0);
            if (tf && !/translate(?:3d)?\(\s*0(?:px)?\s*,\s*0(?:px)?(?:\s*,\s*0(?:px)?)?\s*\)/.test(tf) && topNow > 10) {
              pos.style.setProperty('--ag-model-lock-tf', tf);
              pos.setAttribute('data-ag-cs-model-pos', '1');
            }
          } else if (!isResizingNow && !sliderReady && !modelLockRetryTm && !destroyed) {
            modelLockRetryTm = ST(() => {
              modelLockRetryTm = 0;
              if (!destroyed && qs(D, MODEL_PANEL_SEL)) { dirtyFlags.o = true; scheduleSync(); }
            }, 64);
          }
        }
      }
    } else {
      qa(D, '[data-ag-cs-model-overlay]').forEach((el) => ra(el, 'data-ag-cs-model-overlay'));
      clearModelPosLock();
    }
  };

  const measureCardClr = (card, ib, act, isPri = true, m = null, pTk = null) => {
    if (!ib) return null;
    const inSub = !!(cl(ib, S_SUB)), ea = !!(act && !inSub && ga(de(), 'data-ag-prism-mode') !== 'chat'), og = !inSub && !!isPri;
    const mo = !!(ea && qs(ib, '[role="listbox"], [role="option"], [data-testid="slash-command-menu"]'));
    let _lay, low = false, visTk = false, queuedAnchor = null;
    const getLay = () => (_lay ??= (card?.offsetHeight || rc(card)?.height || 0) > 0), sh = cl(card, '#antigravity\\.agentSidePanelInputBox') || card[K_PE], ops = [];
    const pq = (el, ok) => { const on = ea && ok && !low; ops.push([el, A_Q, on, '46px']); if (on) low = true; };
    if (sh && sh !== ib) for (const ch of sh.children || []) {
      if (ch === card) break;
      const p = tidOf(ch) === T_RP ? ch : qs(ch, S_RP);
      pq(ch, !!(p && isRunOpen(p) && !isHidEl(ch, false, m) && !isHidEl(p, false, m)));
    }
    let stop = sh && sh !== ib ? sh : card;
    while (stop?.[K_PE] && stop[K_PE] !== ib) stop = stop[K_PE];
    const ibC = AF(ib.children || []);
    for (let i = ibC.indexOf(stop) - 1; i >= 0; i--) {
      const ch = ibC[i], qCard = ea && !low && !queuedAnchor ? findVisQueuedCard(ch, getLay(), m) : null;
      if (qCard) {
        queuedAnchor = qCard;
        ops.push([ch, A_Q, false, '46px']);
        continue;
      }
      pq(ch, hasVisQ(ch, getLay(), 0, m));
    }
    const slot = clHas(ib[K_PE], 'contents') ? ib[K_PE] : ib, wrap = slot[K_PE], scope = og ? (cl(ib, '[data-testid="conversation-view"]') || D) : wrap;
    if (scope) {
      const seen = new Set(), all = qa(scope, TK_SEL);
      for (let i = all.length - 1; i >= 0; i--) {
        const c = all[i];
        if (!inSub && cl(c, S_SUB)) continue;
        let tgt = c, hid = false, lay = getLay();
        for (let cur = c, d = 0; cur && cur !== scope && cur !== D.body && d < 5; cur = cur[K_PE], d++) {
          if (isHidEl(cur, lay, m)) hid = true;
          if (wrap && cur[K_PE] === wrap && cur !== slot && !isCt(cur, m) && !qs(cur, S_IB)) tgt = cur;
        }
        if (tgt === c) {
          const p = c[K_PE];
          if (p && p !== scope && p !== wrap && p !== D.body && p !== ib && !tidOf(p) && p.children?.length === 1 && !isCt(p, m) && !qs(p, S_IB)) {
            const pos = styV(p, 'position', m);
            if (!(pos ? pos === 'absolute' || pos === 'fixed' : /(?:^|\s)(?:absolute|fixed)(?:\s|$)/.test(p.className || ''))) tgt = p;
          }
        }
        if (!hid) visTk = true;
        if (seen.has(tgt)) continue;
        const on = ea && !hid && !low;
        if (og && on) pTk?.add(tgt);
        if (og || !pTk?.has(tgt)) ops.push([tgt, A_TK, on, tgt === c && tidOf(c) === T_TK ? '52px' : '46px']);
        if (on) low = true;
        seen.add(tgt);
      }
      for (const s of qa(scope, '[' + A_TK + ']')) if (!seen.has(s) && (inSub || !cl(s, S_SUB)) && (og || !pTk?.has(s))) ops.push([s, A_TK, false, '46px']);
    }
    return { ib, mo, ops, og, tko: og && ea && visTk, queuedAnchor };
  };

  const syncCrabClearance = (card, ib, act, isPri = true, pl = null) => {
    const p = pl || measureCardClr(card, ib, act, isPri);
    if (!p) return;
    if (p.mo) setAttrIfChanged(p.ib, 'data-ag-cs-menu-open', '1'); else if (ha(p.ib, 'data-ag-cs-menu-open')) ra(p.ib, 'data-ag-cs-menu-open');
    for (const [el, a, on, g] of p.ops) setClr(el, a, on, g);
    if (p.og) { const h = de(); if (p.tko) setAttrIfChanged(h, A_TKO, '1'); else if (ha(h, A_TKO)) ra(h, A_TKO); }
  };

  const S_CV = '[data-testid="conversation-view"]', S_CC = '.surface-composer-card';
  let activePaneCard = null, activeConvView = null, lastNotifiedPaneCard = null, lastNotifiedConvView = null;
  const lastModelByCard = new WeakMap();
  const isLiveMainCard = (c) => !!(c && c[K_IC] !== false && !cl(c, S_SUB) && !c.hidden && c.style?.display !== 'none');
  const isLiveMainConv = (v) => !!(v && v[K_IC] !== false && !cl(v, S_SUB) && !v.hidden && v.style?.display !== 'none' && !cl(v, '.agy-home') && !qs(v, '.agy-home'));
  const findCardForTarget = (t) => {
    if (!t?.closest) return null;
    for (const [sel, q] of [[S_CC, 0], [S_IB, S_CC], [S_CV, `${S_IB} ${S_CC},${S_CC}`], ['[data-tiling-pane]', `${S_IB} ${S_CC}`]]) {
      const h = cl(t, sel);
      if (!h || (sel === S_CV && cl(h, S_SUB))) continue;
      const c = q ? qs(h, q) : h;
      if (isLiveMainCard(c)) return c;
    }
    return null;
  };
  const findConvForTarget = (t, fb = null) => {
    const cv = (t?.closest && cl(t, S_CV)) || (fb?.closest && cl(fb, S_CV)) || (t?.closest && qs(cl(t, '[data-tiling-pane]'), S_CV)) || null;
    return isLiveMainConv(cv) ? cv : null;
  };
  const notifyActivePaneModules = (card, cv, force = false) => {
    const nc = isLiveMainCard(card) ? card : null, nv = isLiveMainConv(cv) ? cv : findConvForTarget(nc, nc);
    if (!force && nc === lastNotifiedPaneCard && nv === lastNotifiedConvView) return;
    lastNotifiedPaneCard = nc; lastNotifiedConvView = nv;
    const anc = nv || nc;
    if (nv) try { convAuraCtl.setActiveView?.(nv); } catch {}
    if (anc) {
      let bar = null;
      try { const tel = W.__agPrismTelemetry; bar = tel?.setActiveBar?.(anc) || tel?.getBarForView?.(anc) || null; } catch {}
      try { (pulseBridgeInst || W.__agCsPulseBridgeInst)?.setActiveHost?.(bar || anc); } catch {}
    }
  };
  const trackActivePaneFromTarget = (t, sched = true) => {
    if (destroyed || !t?.closest || cl(t, '#' + SETTINGS_SEC_ID + ',#ag-prism-periodic-picker-root,[role="dialog"]')) return false;
    const nc = findCardForTarget(t), nv = findConvForTarget(t, nc);
    if (!nc && !nv) return false;
    const chg = (nc && nc !== activePaneCard) || (nv && nv !== activeConvView);
    if (nc) activePaneCard = nc;
    if (nv) activeConvView = nv;
    if (chg) {
      notifyActivePaneModules(activePaneCard, activeConvView);
      if (sched) { dirtyFlags.c = true; scheduleSync(); }
      return true;
    }
    return false;
  };
  const resolveActivePrimaryCard = (cards) => {
    if (!cards?.length) { activePaneCard = null; if (activeConvView && !isLiveMainConv(activeConvView)) activeConvView = null; return null; }
    if (activePaneCard && cards.includes(activePaneCard) && isLiveMainCard(activePaneCard)) return activePaneCard;
    const ac = findCardForTarget(D.activeElement);
    const pick = (ac && cards.includes(ac) ? ac : null) || cards.find((c) => !cl(c, S_SUB)) || cards[0] || null;
    activePaneCard = pick && !cl(pick, S_SUB) ? pick : null;
    const cv = findConvForTarget(activePaneCard, activePaneCard);
    if (cv) activeConvView = cv; else if (activeConvView && !isLiveMainConv(activeConvView)) activeConvView = null;
    return pick;
  };

  let latestPrimaryModelInfo = null, latestPaneModelMap = new Map(), lastSyncedAwaitingDecision = null, lastSyncedHasError = false;
  const detectVisibleDecisionTakeover = (m = null, sc = null) => {
    if (sc && isLiveMainConv(sc)) {
      for (const el of qa(sc, TK_SEL)) if (!cl(el, S_SUB) && !isHidEl(el, false, m)) return true;
      if (qa(D, S_CV).length > 1) return false;
    }
    for (const el of qa(D, TK_SEL)) {
      if (cl(el, S_SUB) || (sc && cl(el, S_CV) && cl(el, S_CV) !== sc)) continue;
      if (!isHidEl(el, false, m)) return true;
    }
    return false;
  };
  const measureCrabClearanceAll = () => {
    const cards = AF(qa(D, `${S_IB} ${S_CC}`)), pri = resolveActivePrimaryCard(cards), priCv = findConvForTarget(pri, pri);
    const mOn = isMascotEnabled(), m = new Map(), pTk = new Set(), byCard = new Map();
    for (const c of pri ? [pri, ...cards.filter((x) => x !== pri)] : cards) {
      const ip = c === pri;
      byCard.set(c, measureCardClr(c, cl(c, S_IB), ip && mOn, ip, m, pTk));
    }
    return { cards, primaryCard: pri, primaryConv: priCv, byCard, awaitingDecision: detectVisibleDecisionTakeover(m, priCv) };
  };
  const syncConvAuraSemantics = (activeInfo, preAwaiting) => {
    if (!isFn(convAuraCtl.setSemanticState)) return;
    const awaitingNow = typeof preAwaiting === 'boolean' ? preAwaiting : detectVisibleDecisionTakeover(), errNow = !!(activeInfo?.hasError), freshErrorEdge = errNow && !lastSyncedHasError;
    lastSyncedHasError = errNow;
    if (awaitingNow !== lastSyncedAwaitingDecision || freshErrorEdge) { lastSyncedAwaitingDecision = awaitingNow; convAuraCtl.setSemanticState({ awaitingDecision: awaitingNow ? true : null, hasError: freshErrorEdge }); }
  };
  const syncQueuedPrismBoxes = () => {
    const qCards = qa(D, '[data-testid="queued-messages-card"], [data-testid="interaction-takeover-card"]');
    if (!qCards?.length) return;
    const allow = cfg.composerRestyle !== false && ga(de(), 'data-ag-prism-mode') !== 'chat', AR = 'data-ag-cs-prism-reflect';
    for (const q of qCards) {
      if (allow && !cl(q, S_SUB)) {
        const isNew = ga(q, A_PB) !== '1' || ga(q, AR) !== 'bottom';
        setAttrIfChanged(q, A_PB, '1'); setAttrIfChanged(q, AR, 'bottom');
        if (isNew) invRim();
      } else if (ha(q, A_PB) || ha(q, AR)) {
        ra(q, A_PB); ra(q, AR); rp(q, '--ag-px'); rp(q, '--ag-py'); invRim();
      }
    }
  };
  const syncPopupOverlayMirrors = () => {
    const ovs = qa(D, '.agy-overlay[' + A_PB + '="1"]');
    if (!ovs?.length) return;
    let touched = false;
    for (const ov of ovs) {
      ra(ov, A_PB); ra(ov, A_PM); rp(ov, '--ag-px'); rp(ov, '--ag-py');
      touched = true;
    }
    if (touched) prismRimCtl.markDirty();
  };

  function syncComposers(measured, skipSparks = false) {
    const cPlan = measured?.cPlan || measureCrabClearanceAll(), { cards, primaryCard, primaryConv } = cPlan, ui = uiText(getLang()), mascotOn = isMascotEnabled(), hs = streamChoreoCtl.heroState;
    if (!measured) syncModelMenuRootAttrs(qs(D, MODEL_PANEL_SEL));
    if (!primaryCard || cl(primaryCard, S_SUB)) { const h = de(); if (ha(h, A_TKO)) ra(h, A_TKO); }
    const inHomeCtx = Boolean(qs(D, '.agy-home')), basePathCtx = (inHomeCtx ? 'H:' : 'C:') + (W.location?.pathname || ''), paneModelMap = new Map();
    let primaryModelInfo = null;
    for (const card of cards) {
      const inputBox = cl(card, S_IB), zLayer = cl(inputBox, '.z-10'), isPrimary = card === primaryCard, inSubCard = Boolean(cl(card, S_SUB));
      if (zLayer) setAttrIfChanged(zLayer, 'data-ag-cs-input-layer', '1');
      const wantPrismBox = false;
      if (wantPrismBox) {
        if (ga(card, A_PB) !== '1') prismRimCtl.markDirty();
        setAttrIfChanged(card, A_PB, '1');
      } else if (ha(card, A_PB)) {
        ra(card, A_PB); rp(card, '--ag-px'); rp(card, '--ag-py'); invRim();
      }
      syncCrabClearance(card, inputBox, mascotOn && isPrimary, isPrimary, cPlan.byCard.get(card) || null);
      const p = qs(card, 'div.relative.w-full p.pointer-events-none');
      if (p) {
        if (cfg.composerRestyle !== false && cfg.placeholderStyle === 'studio') setAttrIfChanged(p, 'data-ag-cs-placeholder', ui.studioPlaceholder || 'Describe a task or ask a question');
        else if (ha(p, 'data-ag-cs-placeholder')) ra(p, 'data-ag-cs-placeholder');
      }
      const modelBtn = qs(card, '[data-testid="model-selector-trigger"]'), mInfo = modelGlyphCtl.syncModelGlyphOnButton(modelBtn);
      if (mInfo && !inSubCard) {
        if (isPrimary) primaryModelInfo = mInfo;
        const cardCv = cl(card, S_CV), cardPane = cl(card, '[data-tiling-pane]'), paneBrand = mInfo.brand || 'gemini';
        if (cardCv) { setAttrIfChanged(cardCv, 'data-ag-cs-pane-camp', paneBrand); paneModelMap.set(cardCv, mInfo); }
        if (cardPane) setAttrIfChanged(cardPane, 'data-ag-cs-pane-camp', paneBrand);
        const cleanLbl = modelGlyphCtl.readButtonLabelWithoutGlyph(modelBtn);
        if (cleanLbl) {
          const normLbl = modelGlyphCtl.normalizeModelEffortLabel ? modelGlyphCtl.normalizeModelEffortLabel(cleanLbl) : cleanLbl, modelSig = `${mInfo.brand}:${normLbl.toLowerCase()}`;
          const cardCid = ga(cardCv, 'data-cascade-id') || ga(cl(card, '[data-cascade-id]'), 'data-cascade-id') || '';
          const cardCtx = basePathCtx + (cardCid ? '#' + cardCid : '');
          const dd = ga(modelBtn, 'data-disabled');
          const prev = lastModelByCard.get(card);
          if (!prev || prev.ctx !== cardCtx) {
            lastModelByCard.set(card, { sig: modelSig, ctx: cardCtx });
          } else if (modelSig !== prev.sig) {
            lastModelByCard.set(card, { sig: modelSig, ctx: cardCtx });
            if (!(modelBtn.disabled || ha(modelBtn, 'disabled') || ga(modelBtn, 'aria-disabled') === 'true' || (dd != null && dd !== 'false'))) {
              if (isPrimary) hs.pendingModelShiftNotify = true;
              if (isMotionUltra()) streamChoreoCtl.triggerHeroDFiberPulse(card, modelBtn, mInfo.brand);
            }
          }
          if (isPrimary) {
            hs.lastModelSig = modelSig;
            hs.lastModelCtx = cardCtx;
            hs.lastModelCard = card;
          }
        }
      }
    }
    latestPrimaryModelInfo = primaryModelInfo;
    latestPaneModelMap = paneModelMap;
    if (primaryCard || primaryConv) notifyActivePaneModules(primaryCard, primaryConv);
    const priPlan = primaryCard ? cPlan.byCard.get(primaryCard) : null;
    const pulseOpen = readOpenPulseCardState();
    const pulseCoversPri = Boolean(pulseOpen.openNow && (!pulseOpen.openHost || !primaryConv || primaryConv.contains?.(pulseOpen.openHost) || primaryCard?.contains?.(pulseOpen.openHost)));
    const popupMenus = qa(D, '[data-testid="permissions-menu"], [data-testid="slash-command-menu"], [data-testid="fastpick"], .agy-fastpick');
    let composerPopupOpen = false;
    for (let i = 0; i < popupMenus.length; i++) {
      if (!isHidEl(popupMenus[i], false)) { composerPopupOpen = true; break; }
    }
    const mascotShouldPeek = Boolean(
      priPlan?.mo ||
      composerPopupOpen ||
      pulseCoversPri ||
      ga(de(), 'data-ag-pp-open') === '1' ||
      (measured && 'modelPanelNow' in measured ? measured.modelPanelNow : qs(D, MODEL_PANEL_SEL))
    );
    const activeInfoForCrab = getLightweightActiveInfo(primaryCard);
    queuedCrabAnchor = priPlan?.queuedAnchor || null;
    syncCrab(primaryCard, activeInfoForCrab, primaryModelInfo, mascotShouldPeek ? 'peek' : 'none');
    syncConvAuraSemantics(activeInfoForCrab, cPlan.awaitingDecision);
    if (hs.pendingModelShiftNotify) {
      hs.pendingModelShiftNotify = false;
      notifyMascot('model-shift');
    }
    modelGlyphCtl.syncModelSelectorPanel(primaryModelInfo);
    if (!skipSparks) streamChoreoCtl.syncThinkingSparks(primaryModelInfo, paneModelMap);
    if (measured && 'caretList' in measured) {
      smoothCaretCtl.applyMutations(measured.caretList, false);
    } else {
      smoothCaretCtl.sync(false, false);
    }
  }

  // ── Incremental 21 Host Animated Icons ─────────────────────────────────
  const findOriginalHostSvg = (btn) => {
    if (!btn || !btn.querySelectorAll) return null;
    for (const svg of qa(btn, 'svg')) {
      if (svg.classList?.contains?.('ag-anim-icon')) continue;
      return svg;
    }
    return null;
  };

  const EXT_ZH_UI_SEL = '[data-agy-hans-ui], #agy-theme-switcher, #agy-theme-menu, #antigravity-quota-widget, #antigravity-translation-audit';

  const detectHostIconTarget = (btn) => {
    if (!btn || clHas(btn, 'ag-prism-thought-raw-toggle') || cl(btn, '.ag-prism-thought-overlay')) return '';
    const tid = tidOf(btn).toLowerCase();
    if (/^(?:model-selector-trigger|app-icon-new-conversation-button|input-cancel-button|stop-button|sidebar-add-project-button|toggle-overview-panel)$/.test(tid)) return '';
    if (cl(btn, '#' + SETTINGS_SEC_ID + ', #ag-prism-periodic-picker-root, [role="dialog"], .ag-cs-home-panel, [data-testid="orchestrator-effort-bar"], .ag-cs-crab, ' + EXT_ZH_UI_SEL)) return '';
    if (qs(btn, '.ag-cs-model-glyph, .ag-spark-orbit-svg, .ag-cs-thinking-spark')) return '';
    if (ha(btn, 'data-ag-cs-filter-btn') || tid === 'sidebar-search-button' || tid === 'conversation-filter-button') return 'search';
    if (tid === 'new-conversation-button') return 'sparkles-pen';
    if (/^(?:(?:sidebar-toggle|toggle-sidebar)(?:-button)?|toggle-aux-sidebar)$/.test(tid)) return 'panel-left';
    if (tid === 'automations-button') return 'zap-bolt';
    if (tid === 'input-send-button') return 'arrow-up-launch';

    const lc = (k) => String(ga(btn, k) || '').toLowerCase().trim(), aria = lc('aria-label'), title = lc('title'), tip = lc('data-tooltip-id');
    const origSvg = findOriginalHostSvg(btn), svgCls = String(ga(origSvg, 'class') || origSvg?.className || '').toLowerCase();
    const rawLbl = aria || title, okTxt = !/\blucide-/.test(svgCls) && rawLbl.length <= 32 && !/[:：\r\n]/.test(rawLbl) && !/[:：\r\n]/.test(tip);
    const shortMeta = `${tid} ${rawLbl} ${tip}`, labelMeta = `${rawLbl} ${tip}`;

    if (/\blucide-copy\b/.test(svgCls) || (okTxt && /\bcopy\b|复制|複製|コピー/.test(shortMeta))) return 'copy-check';
    if (/\blucide-panel-left\b/.test(svgCls) || (okTxt && /(?:toggle|open|close|show|hide)\s+(?:the\s+)?(?:side\s*panel|sidebar)|切换侧边栏|切換側邊欄|折叠侧边栏|展开侧边栏|サイドバー/.test(labelMeta))) return 'panel-left';
    const role = ga(btn, 'role');
    if (tid === 'settings-button' || tid === 'open-settings-button' || /\blucide-settings\b/.test(svgCls) || (okTxt && (/^(?:open\s+)?settings$|^(?:打开)?设置$|^設定$/.test(rawLbl) || (!rawLbl && /^(?:open[-_\s]?)?settings(?:\b|[-_])/.test(tip))) && role !== 'menuitem' && role !== 'tab')) return 'settings-gear';
    if (!cl(btn, '.agy-composer-footer') && cl(btn, '[data-testid="agent-input-box"], .surface-composer-card') && (/^(?:attachment|add-context|composer-plus|input-add)-button$/.test(tid) || /\blucide-plus\b/.test(svgCls) || (okTxt && /\battach|\badd\b|upload|context|附件|添加/.test(shortMeta)))) return 'plus-spin';
    return '';
  };

  const restoreHostButtonIcon = (btn) => {
    if (!btn) return;
    qa(btn, '.ag-anim-icon').forEach((n) => n.remove());
    qa(btn, `[${A_OS}]`).forEach((orig) => {
      ra(orig, 'hidden'); orig.hidden = false;
      const d = ga(orig, A_OD);
      if (d) { sp(orig, 'display', d); ra(orig, A_OD); } else rp(orig, 'display');
      ra(orig, A_OS);
    });
    ra(btn, A_IC);
    iconPendSig.delete(btn);
  };

  const restoreAllHostAnimatedIcons = () => { qa(D, `[${A_IC}]`).forEach(restoreHostButtonIcon); };

  const isHostButtonCandidate = (el) => {
    if (!isElementLike(el)) return false;
    const tag = tagU(el);
    return tag === 'BUTTON' || ga(el, 'role') === 'button' || (tag === 'A' && tidOf(el) === 'new-conversation-button');
  };

  const HOST_BTN_QUERY = 'button, [role="button"], a[data-testid="new-conversation-button"]';

  const hasAncestorInSet = (el, rootSet) => {
    for (let c = el?.[K_PE]; c; c = c[K_PE]) if (rootSet.has(c)) return true;
    return false;
  };

  const iconSigMap = new WeakMap();
  function syncHostAnimatedIcons() {}

  // ── Settings Panel & Group Glide Integration ───────────────────────────
  const handledGroupClicks = new WeakSet();

  const runSettingsGroupGlide = () => {};

  const formatSettingsSummary = (lang, ui) => {
    const pal = getEffectivePalette();
    const palLabel =
      pal === 'host'
        ? ui.optHost || 'Host'
        : pal === 'warm'
        ? ui.optWarm || 'Alabaster'
        : ui.optObsidian || 'Obsidian';
    const lp =
      getLightPreset() === 'alabaster'
        ? ui.optLightAlabaster || 'Warm Alabaster'
        : ui.optLightCrystal || 'Daylight Crystal';
    const ml = getMotionLevel();
    const mlLabel =
      ml === 'off'
        ? ui.optMotionOff || 'Off'
        : ml === 'subtle'
        ? ui.optMotionSubtle || 'Subtle'
        : ml === 'standard'
        ? ui.optMotionStandard || 'Standard'
        : ui.optMotionUltra || 'Ultra';
    return `${palLabel} · ${lp} · ${mlLabel}`;
  };

  const resolveSettingRowActiveValue = (key, lang) =>
    key === 'language' ? lang : key === 'mascot' && cfg.mascot === 'dual' ? 'crab' : normalizeConfigShape(cfg)[key];

  const isSettingButtonMatch = (key, btnValJson, curVal) => {
    if (JSON.stringify(curVal) === btnValJson) return true;
    if (key === 'palette' && (curVal === 'warm' || curVal === 'claude')) {
      return btnValJson === '"warm"' || btnValJson === '"claude"';
    }
    return false;
  };

  let lastSettingsChannelReqAt = 0;

  function requestSettingsChannelIfDialogOpen() {
    if (destroyed) return;
    const now = Date.now();
    if (now - lastSettingsChannelReqAt < 1000) return;
    if (!qs(D, '[role="dialog"]') && !byId(SETTINGS_SEC_ID)) return;
    const bindingName = currentBaseConfig?.binding || cfg?.binding || '__agPrismSetting';
    const fn = W[bindingName];
    if (!isFn(fn)) return;
    lastSettingsChannelReqAt = now;
    try {
      fn(JSON.stringify({ action: 'request-settings-panel' }));
    } catch {}
  }

  function ensureSettingsSection() {
    const settingsPanelMod = getSettingsPanelMod();
    const locMod = getLocalesMod();
    const hasFullLocales = Boolean(locMod && (locMod.__isFullLocales || locMod.UI_TABLE));
    if (!settingsPanelMod || typeof settingsPanelMod.mountOrSyncSettingsSection !== 'function' || !hasFullLocales) {
      requestSettingsChannelIfDialogOpen();
      return;
    }
    settingsPanelMod.mountOrSyncSettingsSection({
      version: VERSION,
      getLang,
      uiText,
      isZh,
      i18nCore,
      formatSettingsSummary,
      resolveSettingRowActiveValue,
      isSettingButtonMatch,
      saveSetting,
      saveSettingsBatch,
      getConfig: () => ({ ...cfg }),
      getThoughtTranslateMode,
      handledGroupClicks,
      runSettingsGroupGlide,
      runGuardedMut,
    });
  }

  // ── Pulse Physical Water Vial Bridge & Micro-Interactions ──────────────
  let pulseBridgeInst = null;
  let motionBinding = null;
  let wasContextCardOpen = false;
  const calibratedPulseFooters = new WeakSet();
  const pulseHealTimers = new Set();

  const PULSE_HOST_SEL = '#ag-prism-pulse-bar,#ag-pulse-status-bar,[data-ag-prism-pulse-bar],[data-ag-prism-fallback="1"],[data-ag-pulse-bar="true"]';
  const collectPulseHosts = () => {
    const out = [], seen = new Set(), add = (n) => { if (n && !seen.has(n)) { seen.add(n); out.push(n); } };
    try { for (const b of W.__agPrismTelemetry?.getBars?.() || []) add(b); } catch {}
    for (const n of qa(D, PULSE_HOST_SEL)) add(n);
    add(byId('ag-prism-pulse-bar')); add(byId('ag-pulse-status-bar'));
    return out;
  };
  const healBlockedExternalPulseBar = () => {
    if (destroyed) return;
    const list = [...qa(D, '#ag-pulse-status-bar,[data-ag-pulse-bar="true"]')], p0 = byId('ag-pulse-status-bar');
    if (p0 && !list.includes(p0)) list.unshift(p0);
    for (const bar of list) {
      if (!bar || ga(bar, 'data-ag-prism-fallback') === '1' || ga(bar, 'data-layout') !== 'blocked') continue;
      const ft = bar[K_PE];
      if (!ft || !clHas(ft, 'agy-composer-footer') || calibratedPulseFooters.has(ft) || (rc(ft)?.width || 0) < 420) continue;
      calibratedPulseFooters.add(ft);
      const pr = ga(ft, 'role'); sa(ft, 'role', 'banner'); W.dispatchEvent?.(new Event('resize'));
      const t = ST(() => { pulseHealTimers.delete(t); if (destroyed) return; pr ? sa(ft, 'role', pr) : ra(ft, 'role'); W.dispatchEvent?.(new Event('resize')); }, 220);
      pulseHealTimers.add(t);
    }
  };
  const readOpenPulseCardState = () => {
    const vis = (c, host) => !!(c && (c[K_IC] !== false || host?.[K_IC] === true) && !c.hidden && ga(c, 'aria-hidden') !== 'true' && c.style?.display !== 'none');
    let openNow = vis(byId('context-card'), null), openHost = null;
    for (const h of collectPulseHosts()) if (vis(h?.shadowRoot?.getElementById?.('context-card'), h)) { openNow = true; openHost = h; break; }
    return { openNow, openHost };
  };
  const syncContextCardOpenNotify = () => {
    const { openNow, openHost } = readOpenPulseCardState();
    if (openHost) {
      try { W.__agPrismTelemetry?.setActiveBar?.(openHost); } catch {}
      try { (pulseBridgeInst || W.__agCsPulseBridgeInst)?.setActiveHost?.(openHost); } catch {}
    }
    const changed = openNow !== wasContextCardOpen;
    if (openNow && !wasContextCardOpen) notifyMascot('vial-opened');
    wasContextCardOpen = openNow;
    if (changed && !destroyed) { dirtyFlags.c = true; scheduleSync(); }
  };

  function ensurePulseBridge(forceSync = false) {
    healBlockedExternalPulseBar();
    syncContextCardOpenNotify();
    if (destroyed || !isFn(pulseVialBridgeMod?.mountPulseVialBridge)) return;
    if (getTelemetryMode() === 'off') {
      if (pulseBridgeInst) { try { pulseBridgeInst.destroy?.(); } catch {} pulseBridgeInst = null; }
      return;
    }
    if (!pulseBridgeInst) {
      try { pulseBridgeInst = pulseVialBridgeMod.mountPulseVialBridge({ win: W, doc: D, defaultMode: 'bar' }); } catch { pulseBridgeInst = null; }
    } else if (forceSync && isFn(pulseBridgeInst.sync)) {
      try {
        void pulseBridgeInst.sync();
      } catch {}
    }
  }

  // ── FastDOM Two-Phase Incremental Synchronization Loop ─────────────────
  let syncQueued = false;
  let syncTimer = null;
  let syncIsRaf = false;

  const cancelScheduledSync = () => {
    if (syncTimer === null) return;
    try {
      if (syncIsRaf && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(syncTimer);
      } else {
        CT(syncTimer);
      }
    } catch {}
    syncTimer = null;
    syncQueued = false;
  };

  const OWN_PLUGIN_SELECTOR =
    '.ag-cs-home-panel-seat, .ag-cs-ripple-host, .ag-cs-conv-aura-host, .ag-cs-crab, .ag-cs-prism-rim-cv, .ag-cs-model-glyph, [data-testid="orchestrator-effort-bar"], .ag-cs-thinking-spark, .ag-cs-smooth-caret, .ag-cs-liftoff-veil, .ag-cs-sidebar-glide-pill, .ag-cs-pill-glide, .ag-cs-stream-chunk, .ag-cs-thought-chunk, .ag-anim-icon, .ag-prism-omni-menu, .ag-prism-omni-pane, .ag-cs-ctx-menu, .ag-cs-ctx-toast, [data-ag-prism-omni-owned="1"], [data-ag-prism-sidebar-owned="1"], .ces-ag-section, .ces-set, #ag-codex-effort-slider-styles, #ag-pulse-status-bar, [data-ag-prism-pulse-bar], [data-ag-prism-fallback="1"], #context-card, #' +
    SETTINGS_SEC_ID +
    ', #ag-prism-css, #ag-prism-omni-css, #ag-prism-sidebar-studio-css, #ag-prism-periodic-picker-root, #ag-prism-periodic-picker-css, .ag-pp-hold-ring, .ag-pp-mini-keycap, #ag-claude-style-css, #ag-prism-motion-off-css, #ag-prism-host-alert-css, ' +
    EXT_ZH_UI_SEL;

  const isOwnPluginNode = (t) => {
    const el = t ? (t.closest ? t : t[K_PE]) : null;
    return !!(el?.closest && (el.closest('[data-ag-owned],[data-prism-ignore]') || el.closest(OWN_PLUGIN_SELECTOR)));
  };
  const isOwnPluginMutation = (m) => isMutAll(m, isOwnPluginNode);

  const FAST_PRUNE_LEAF_TAGS = new Set([
    'SPAN', 'P', 'CODE', 'STRONG', 'EM', 'B', 'I', 'LI', 'TD', 'TH', 'TR', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  ]);

  const syncBgCmdWrapParent = (p) => {
    if (!p || p[K_IC] === false || tagU(p) !== 'DIV') return;
    if (AF(p.children || []).some((c) => tidOf(c) === 'background-task-command')) setAttrIfChanged(p, 'data-ag-cs-bg-cmd-wrap', '1');
    else if (ha(p, 'data-ag-cs-bg-cmd-wrap')) ra(p, 'data-ag-cs-bg-cmd-wrap');
  };

  const stampBgCmdWrap = (scopeOrList) => {
    const isArr = Array.isArray(scopeOrList);
    for (const el of isArr ? scopeOrList : [scopeOrList || D]) {
      if (!el || el[K_IC] === false) continue;
      if (tidOf(el) === 'background-task-command') { syncBgCmdWrapParent(el[K_PE]); continue; }
      if (ha(el, 'data-ag-cs-bg-cmd-wrap')) syncBgCmdWrapParent(el);
      if (!isFn(el.querySelectorAll)) continue;
      if (!isArr) for (const w of qa(el, '[data-ag-cs-bg-cmd-wrap="1"]')) syncBgCmdWrapParent(w);
      for (const c of qa(el, '[data-testid="background-task-command"]')) syncBgCmdWrapParent(c[K_PE]);
    }
  };

  let dgWrapEl = null, dgWrapMo = null, dgLastStartToday = 0;
  let dgCachedItemsRef = null, dgCachedSumsRef = null, dgCachedSumsSig = '', dgCachedBucketKey = '', dgCachedBuckets = new Map();
  let dgCachedIndent = new Set(), dgCachedProjEnd = new Set();
  const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const extractRowTsMs = (sums, cid) => {
    const ent = sums && cid ? sums[cid] : null;
    if (!ent) return 0;
    const sum = ent.summary || ent;
    const ts = ent.lastModifiedTime || sum.lastModifiedTime || ent.lastUserInputTime || sum.lastUserInputTime || ent.createdTime || sum.createdTime;
    if (!ts) return 0;
    if (typeof ts === 'number' && Number.isFinite(ts)) return ts > 1e12 ? ts : ts * 1000;
    if (typeof ts === 'string') { const p = Date.parse(ts); return Number.isFinite(p) ? p : 0; }
    if (ts.seconds != null) return Number(ts.seconds) * 1000;
    return 0;
  };
  const dateBucketForMs = (ms, startToday, startYest, start2d, startWeek, startMonth, curBucket) => {
    if (!(ms > 0)) return curBucket || 'Сегодня';
    if (ms >= startToday) return 'Сегодня';
    if (ms >= startYest) return 'Вчера';
    if (ms >= start2d) {
      const d = new Date(ms);
      return `${d.getDate()} ${MONTHS_GEN[d.getMonth()] || ''}`;
    }
    if (ms >= startWeek) return 'На этой неделе';
    if (ms >= startMonth) return 'В этом месяце';
    return 'Давнешние';
  };
  const stampSidebarRowQuick = (row) => {
    if (!row || cfg.sidebarRestyle === false) return;
    const run = Boolean(streamChoreoCtl.stampSidebarRowRunningImmediate?.(row));
    const attn = !run && Boolean(qs(row, '[data-testid="attention-dot"], .agy-row-status > span.relative'));
    const unread = !run && !attn && Boolean(qs(row, '[data-testid="status-unread-dot"]'));
    if (run) setAttrIfChanged(row, 'data-ag-cs-row-running', '1');
    else if (ha(row, 'data-ag-cs-row-running')) ra(row, 'data-ag-cs-row-running');
    if (unread) setAttrIfChanged(row, 'data-ag-cs-row-unread', '1');
    else if (ha(row, 'data-ag-cs-row-unread')) ra(row, 'data-ag-cs-row-unread');
    if (attn) setAttrIfChanged(row, 'data-ag-cs-row-attn', '1');
    else if (ha(row, 'data-ag-cs-row-attn')) ra(row, 'data-ag-cs-row-attn');
  };
  const detachDgWrapMo = () => {
    if (dgWrapMo) { try { dgWrapMo.disconnect(); } catch {} dgWrapMo = null; }
  };
  const clearSidebarDateGroups = () => {
    detachDgWrapMo();
    dgWrapEl = null;
    dgLastStartToday = 0;
    dgCachedItemsRef = dgCachedSumsRef = null;
    dgCachedSumsSig = dgCachedBucketKey = '';
    dgCachedBuckets.clear();
    dgCachedIndent.clear();
    dgCachedProjEnd.clear();
    qa(D, '[data-ag-date-grp],[data-ag-date-first],[data-ag-date-sep],[data-ag-dg-slot],[data-ag-proj-chat],[data-ag-proj-end]').forEach((e) => {
      ra(e, 'data-ag-date-grp');
      ra(e, 'data-ag-date-first');
      ra(e, 'data-ag-date-sep');
      ra(e, 'data-ag-dg-slot');
      ra(e, 'data-ag-date-indent');
      ra(e, 'data-ag-proj-chat');
      ra(e, 'data-ag-proj-end');
      rp(e, '--ag-dg-off');
      if (e?.style?.translate) e.style.translate = '';
    });
    qa(D, '[data-ag-dg-wrap]').forEach((e) => {
      ra(e, 'data-ag-dg-wrap');
      rp(e, '--ag-dg-pad');
      if (e?.style?.paddingBottom) e.style.paddingBottom = '';
    });
  };
  const readSidebarFiberItems = (sb, wrap) => {
    for (const rootEl of [sb, wrap]) {
      for (let f = findFiber(rootEl), d = 0; f && d <= 10; f = f.return, d++) {
        const items = f.memoizedProps?.items || f.pendingProps?.items;
        if (Array.isArray(items)) return items;
      }
    }
    return null;
  };
  const isDomPinnedSlot = (c) =>
    Boolean(c && (ga(c, 'data-sidebar-section-id') === 'pinned' || qs(c, '[data-sidebar-section-id="pinned"]') || cl(c, '[data-sidebar-section-id="pinned"]')));
  const readSlotIdx = (c, fallback) => {
    const raw = ga(c, 'data-index');
    if (raw !== null && raw !== '') {
      const n = Number(raw);
      if (Number.isFinite(n)) return n;
    }
    return fallback;
  };
  const syncSidebarDateGroups = (force = false) => {
    if (destroyed || cfg.sidebarRestyle === false) return;
    const sb = qs(D, '[data-testid="conversation-list-sidebar"]');
    if (!sb) { detachDgWrapMo(); dgWrapEl = null; return; }
    const firstRow = qs(sb, '[data-testid="conversation-row-sidebar"]');
    if (!firstRow) {
      const stale = qa(D, '[data-ag-date-grp],[data-ag-date-first]');
      if (stale.length) {
        runGuardedMut(() => {
          stale.forEach((e) => { ra(e, 'data-ag-date-grp'); ra(e, 'data-ag-date-first'); });
        });
      }
      return;
    }
    let slot = firstRow;
    while (slot && slot.parentElement && slot.parentElement !== sb && !ha(slot, 'data-index') && slot.style?.position !== 'absolute') {
      slot = slot.parentElement;
    }
    let wrap = slot && slot.parentElement && slot.parentElement !== sb && (ha(slot, 'data-index') || slot.style?.position === 'absolute') ? slot.parentElement : null;
    if (!wrap) {
      wrap = firstRow.parentElement;
      while (wrap && wrap !== sb) {
        if (wrap.parentElement === sb || (clHas(wrap, 'relative') && wrap.children.length >= 1 && (wrap.children[0]?.style?.position === 'absolute' || wrap.children[1]?.style?.position === 'absolute'))) break;
        wrap = wrap.parentElement;
      }
    }
    if (!wrap || wrap === sb) return;
    if (!cachedStore) ensureHooks(true);
    const st = cachedStore?.getState?.();
    const sums = st?.trajectorySummaries?.summaries || st?.cascadeTrajectorySummaries || null;
    if (!sums) return;

    if (wrap !== dgWrapEl) {
      detachDgWrapMo();
      dgWrapEl = wrap;
      if (typeof W.MutationObserver === 'function') {
        try {
          dgWrapMo = new W.MutationObserver((recs) => {
            if (destroyed || cfg.sidebarRestyle === false) return;
            const curSums = cachedStore?.getState?.()?.trajectorySummaries?.summaries || cachedStore?.getState?.()?.cascadeTrajectorySummaries || null;
            const sbEl = dgWrapEl && dgWrapEl.isConnected
              ? (cl(dgWrapEl, '[data-testid="conversation-list-sidebar"]') || qs(D, '[data-testid="conversation-list-sidebar"]'))
              : null;
            const curItems = sbEl ? readSidebarFiberItems(sbEl, dgWrapEl) : null;
            const nowDay = new Date();
            const curStartToday = new Date(nowDay.getFullYear(), nowDay.getMonth(), nowDay.getDate()).getTime();
            if (
              dgCachedBuckets.size > 0 &&
              curSums &&
              curSums === dgCachedSumsRef &&
              curItems &&
              curItems === dgCachedItemsRef &&
              curStartToday === dgLastStartToday &&
              dgWrapEl &&
              dgWrapEl.isConnected
            ) {
              const wrapPinned = Boolean(cl(dgWrapEl, '[data-sidebar-section-id="pinned"]'));
              let fastMuts = null;
              const checkSlot = (c) => {
                if (!isElementLike(c) || c.parentElement !== dgWrapEl || c.style?.position === 'sticky') return;
                const slotIdx = readSlotIdx(c, -1);
                const pinned = wrapPinned || ga(c, 'data-sidebar-section-id') === 'pinned';
                const entry = !pinned ? dgCachedBuckets.get(slotIdx) : null;
                const wantGrp = entry ? entry.label : null;
                const wantFirst = Boolean(entry && entry.first);
                const wantProj = !pinned && dgCachedIndent.has(slotIdx);
                const wantEnd = wantProj && dgCachedProjEnd.has(slotIdx);
                if (
                  ga(c, 'data-ag-date-grp') !== wantGrp ||
                  ha(c, 'data-ag-date-first') !== wantFirst ||
                  ha(c, 'data-ag-proj-chat') !== wantProj ||
                  ha(c, 'data-ag-proj-end') !== wantEnd
                ) {
                  (fastMuts || (fastMuts = [])).push([c, wantGrp, wantFirst, wantProj, wantEnd]);
                }
              };
              for (let r = 0; r < recs.length; r++) {
                const rec = recs[r];
                if (rec.type === 'attributes') {
                  checkSlot(rec.target);
                  continue;
                }
                const added = rec.addedNodes;
                if (!added || !added.length) continue;
                for (let j = 0; j < added.length; j++) checkSlot(added[j]);
              }
              if (fastMuts) {
                runGuardedMut(() => {
                  for (let i = 0; i < fastMuts.length; i++) {
                    const [c, wantGrp, wantFirst, wantProj, wantEnd] = fastMuts[i];
                    if (wantGrp !== null) setAttrIfChanged(c, 'data-ag-date-grp', wantGrp);
                    else ra(c, 'data-ag-date-grp');
                    if (wantFirst) setAttrIfChanged(c, 'data-ag-date-first', '1');
                    else ra(c, 'data-ag-date-first');
                    if (wantProj) setAttrIfChanged(c, 'data-ag-proj-chat', '1');
                    else ra(c, 'data-ag-proj-chat');
                    if (wantEnd) setAttrIfChanged(c, 'data-ag-proj-end', '1');
                    else ra(c, 'data-ag-proj-end');
                  }
                });
              }
              return;
            }
            syncSidebarDateGroups(false);
          });
          dgWrapMo.observe(wrap, { childList: true, attributes: true, attributeFilter: ['data-index'], subtree: true });
        } catch {}
      }
    }

    const now = new Date();
    const y0 = now.getFullYear(), m0 = now.getMonth(), d0 = now.getDate();
    const startToday = new Date(y0, m0, d0).getTime();
    dgLastStartToday = startToday;

    if (force || sums !== dgCachedSumsRef) {
      dgCachedSumsRef = sums;
      const keys = O.keys(sums);
      let lastSumMaxTs = 0;
      for (let i = 0; i < keys.length; i++) {
        const t = extractRowTsMs(sums, keys[i]);
        if (t > lastSumMaxTs) lastSumMaxTs = t;
      }
      dgCachedSumsSig = `${keys.length}|${lastSumMaxTs}`;
    }

    const fiberItems = readSidebarFiberItems(sb, wrap);
    const kids = AF(wrap.children);
    let bucketByIdx;
    let indentByIdx = dgCachedIndent;
    let projEndByIdx = dgCachedProjEnd;
    if (fiberItems) {
      const cacheKey = `${startToday}|${dgCachedSumsSig}`;
      if (!force && fiberItems === dgCachedItemsRef && cacheKey === dgCachedBucketKey) {
        bucketByIdx = dgCachedBuckets;
      } else {
        const startYest = new Date(y0, m0, d0 - 1).getTime();
        const start2d = new Date(y0, m0, d0 - 2).getTime();
        const startWeek = new Date(y0, m0, d0 - 6).getTime();
        const startMonth = Math.min(startWeek, new Date(y0, m0, 1).getTime());
        const nextMap = new Map();
        const nextIndent = new Set();
        const nextProjEnd = new Set();
        let curBucket = '', inPinnedHeader = false;
        for (let i = 0; i < fiberItems.length; i++) {
          const item = fiberItems[i];
          const cid = String(item?.cascadeId || item?.conversationId || item?.id || '');
          const rawType = String(item?.type ?? item?.kind ?? '').toLowerCase();
          const isPinnedSec = Boolean(item?.groupId === 'pinned' || item?.sectionId === 'pinned' || item?.section === 'pinned');
          if (item?.isIndented === true && !isPinnedSec) {
            nextIndent.add(i);
            const nxt = fiberItems[i + 1];
            if (!nxt || nxt.isIndented !== true || nxt.groupId !== item.groupId) nextProjEnd.add(i);
          }
          const isRow = rawType
            ? Boolean(cid && (rawType === 'conversation' || rawType === 'row' || rawType === 'chat' || !['header', 'section', 'project', 'spacer', 'divider', 'show-more', 'see-all'].some((k) => rawType.includes(k))))
            : Boolean(item?.cascadeId || item?.conversationId || (cid && cid in sums));
          if (!isRow) {
            curBucket = '';
            inPinnedHeader = isPinnedSec || item?.id === 'pinned';
            continue;
          }
          if (isPinnedSec || inPinnedHeader) {
            curBucket = '';
            continue;
          }
          const ts = extractRowTsMs(sums, cid);
          const bucket = dateBucketForMs(ts, startToday, startYest, start2d, startWeek, startMonth, curBucket);
          if (bucket && bucket !== curBucket) {
            nextMap.set(i, { label: bucket, first: !curBucket });
            curBucket = bucket;
          }
        }
        dgCachedItemsRef = fiberItems;
        dgCachedBucketKey = cacheKey;
        dgCachedBuckets = nextMap;
        dgCachedIndent = nextIndent;
        dgCachedProjEnd = nextProjEnd;
        bucketByIdx = nextMap;
        indentByIdx = nextIndent;
        projEndByIdx = nextProjEnd;
      }
    } else {
      dgCachedItemsRef = null;
      dgCachedBucketKey = '';
      indentByIdx = new Set();
      projEndByIdx = new Set();
      const startYest = new Date(y0, m0, d0 - 1).getTime();
      const start2d = new Date(y0, m0, d0 - 2).getTime();
      const startWeek = new Date(y0, m0, d0 - 6).getTime();
      const startMonth = Math.min(startWeek, new Date(y0, m0, 1).getTime());
      const ordered = [];
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i];
        if (!isElementLike(c) || c.style?.position === 'sticky') continue;
        ordered.push({ c, idx: readSlotIdx(c, i) });
      }
      ordered.sort((a, b) => a.idx - b.idx);
      bucketByIdx = new Map();
      let curBucket = '';
      for (let i = 0; i < ordered.length; i++) {
        const { c, idx } = ordered[i];
        const secId = ga(c, 'data-sidebar-section-id') || '';
        if (secId && secId !== 'standalone' && secId !== 'pinned' && secId !== 'outside-of-project') {
          indentByIdx.add(idx);
          const nxtSec = ordered[i + 1] ? (ga(ordered[i + 1].c, 'data-sidebar-section-id') || '') : '';
          if (nxtSec !== secId) projEndByIdx.add(idx);
        }
        const row = tidOf(c) === 'conversation-row-sidebar' ? c : qs(c, '[data-testid="conversation-row-sidebar"]');
        if (!row || isDomPinnedSlot(c)) {
          curBucket = '';
          continue;
        }
        const cid = ga(row, 'data-cascade-id') || '';
        const ts = cid ? extractRowTsMs(sums, cid) : 0;
        const bucket = dateBucketForMs(ts, startToday, startYest, start2d, startWeek, startMonth, curBucket);
        if (bucket && bucket !== curBucket) {
          bucketByIdx.set(idx, { label: bucket, first: !curBucket });
          curBucket = bucket;
        }
      }
    }

    let muts = null;
    const wrapInPinned = Boolean(cl(wrap, '[data-sidebar-section-id="pinned"]'));
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i];
      if (!isElementLike(c)) continue;
      const isSticky = c.style?.position === 'sticky';
      const isPinned = wrapInPinned || ga(c, 'data-sidebar-section-id') === 'pinned';
      const slotIdx = readSlotIdx(c, i);
      const entry = !isSticky && !isPinned ? bucketByIdx.get(slotIdx) : null;
      const wantGrp = entry ? entry.label : null;
      const wantFirst = Boolean(entry && entry.first);
      const wantProj = !isSticky && !isPinned && indentByIdx.has(slotIdx);
      const wantEnd = wantProj && projEndByIdx.has(slotIdx);
      if (
        ga(c, 'data-ag-date-grp') !== wantGrp ||
        ha(c, 'data-ag-date-first') !== wantFirst ||
        ha(c, 'data-ag-proj-chat') !== wantProj ||
        ha(c, 'data-ag-proj-end') !== wantEnd
      ) {
        (muts || (muts = [])).push([c, wantGrp, wantFirst, wantProj, wantEnd]);
      }
    }
    if (muts) {
      runGuardedMut(() => {
        for (let i = 0; i < muts.length; i++) {
          const [c, wantGrp, wantFirst, wantProj, wantEnd] = muts[i];
          if (wantGrp !== null) setAttrIfChanged(c, 'data-ag-date-grp', wantGrp);
          else ra(c, 'data-ag-date-grp');
          if (wantFirst) setAttrIfChanged(c, 'data-ag-date-first', '1');
          else ra(c, 'data-ag-date-first');
          if (wantProj) setAttrIfChanged(c, 'data-ag-proj-chat', '1');
          else ra(c, 'data-ag-proj-chat');
          if (wantEnd) setAttrIfChanged(c, 'data-ag-proj-end', '1');
          else ra(c, 'data-ag-proj-end');
        }
      });
    }
  };

  const AH_ID = 'ag-prism-host-alert-css', TS_A = 'data-ag-turbo-dedup', TI_A = 'data-ag-turbo-img';
  const twHasPatches = [];
  let twHasPatched = false;
  const cleanAlertCss = (raw) => String(raw || '')
    .replace(/table\.md-table-el:not\(:has\(>\s*thead\)\)\s*>\s*tbody:first-of-type/g, 'table.md-table-el > tbody:first-child')
    .replace(/\[data-markdown-root\][^{]*:has\([^{]*\{[^}]*\}/g, '');
  const patchHostTailwindHas = () => {
    if (twHasPatched) return;
    try {
      const tw = AF(D.styleSheets || []).find((s) => !s.disabled && (s.ownerNode?.getAttribute?.('href') || '').includes('compiled_tailwind'));
      if (!tw || !tw.cssRules) return;
      twHasPatched = true;
      const walk = (parent) => {
        const list = parent?.cssRules;
        if (!list) return;
        for (let i = list.length - 1; i >= 0; i--) {
          const r = list[i];
          const origCss = r.cssText;
          if (r.cssRules && r.cssRules.length) walk(r);
          const sel = r.selectorText || '';
          if (sel.includes('hr + *') || sel.includes('hr+*')) {
            const nextCss = origCss.replace(/\.md-divider-spacing\s+hr\s*\+\s*\*/g, '.md-divider-spacing hr + p');
            if (nextCss !== origCss) {
              try {
                parent.deleteRule(i);
                parent.insertRule(nextCss, i);
                twHasPatches.push({ parent, i, origCss, replaced: true });
              } catch {}
            }
            continue;
          }
          if (!sel.includes(':has(')) continue;
          let nextCss = origCss;
          if (sel.includes(':focus-visible')) {
            nextCss = nextCss
              .split(':has(:is(:focus-visible))').join(':focus-within')
              .split(':has(> :focus-visible)').join(':focus-within')
              .split(':has(:focus-visible)').join(':focus-within');
          }
          if (nextCss.includes(':has(> .agy-hover-actions)') && !nextCss.includes('nth-of-type')) {
            nextCss = nextCss.split(':has(> .agy-hover-actions)').join('');
          }
          if (!nextCss.includes(':has(')) {
            if (nextCss !== origCss) {
              try {
                parent.deleteRule(i);
                parent.insertRule(nextCss, i);
                twHasPatches.push({ parent, i, origCss, replaced: true });
              } catch {}
            }
            continue;
          }
          if (
            sel.includes('.agy-sheet:has(.agy-home)') ||
            sel.includes('[data-split-sash]:has(') ||
            sel.includes('.md-divider-spacing') ||
            sel.includes('.agy-hover-row:has(') ||
            sel.includes('.agy-aux-tab:has(') ||
            sel.includes(':has(> .google-symbols:first-child)') ||
            sel.includes(':has(> .material-symbols-outlined:first-child)') ||
            sel.includes(':has(> span:first-child') ||
            sel.includes(':has(> svg:first-child)') ||
            sel.includes(':has(+ div:empty)') ||
            sel.includes('ul:has(li.task-list-item)') ||
            sel.includes('.artifact-card:hover:not(:has(') ||
            sel.includes(':has(:is(.row-title:focus-visible))') ||
            sel.includes(':has(:is(.image-strip-host))') ||
            sel.includes(':has(:is(.md-table-host))') ||
            sel.includes(':has(> .agy-user-bubble-frame > :empty)') ||
            sel.includes('[data-main-content-body]:has(') ||
            sel.includes('label:has([data-testid="ask-question-writein"])') ||
            sel.includes('div:has(> [data-testid="permission-target-editor"])') ||
            sel.includes('.agy-live-dock-slot:has(+ .surface-composer)')
          ) {
            try {
              parent.deleteRule(i);
              twHasPatches.push({ parent, i, origCss, replaced: false });
            } catch {}
          }
        }
      };
      walk(tw);
    } catch {}
  };
  const restoreHostTailwindHas = () => {
    if (!twHasPatched) return;
    twHasPatched = false;
    for (let k = twHasPatches.length - 1; k >= 0; k--) {
      const p = twHasPatches[k];
      try {
        if (p.replaced && p.parent?.cssRules && p.i < p.parent.cssRules.length) {
          p.parent.deleteRule(p.i);
        }
        if (p.parent?.cssRules && p.i <= p.parent.cssRules.length) {
          p.parent.insertRule(p.origCss, p.i);
        }
      } catch {}
    }
    twHasPatches.length = 0;
  };
  const syncHostTurbo = (roots) => {
    patchHostTailwindHas();
    const existingAh = byId(AH_ID);
    if (existingAh && (existingAh[K_TC] || '').includes(':has(')) {
      existingAh[K_TC] = cleanAlertCss(existingAh[K_TC]);
    }
    const ds = (s) => {
      if (!s || s.id || ga(s, TS_A) === '1') return;
      const t = s[K_TC] || '';
      if (!t.includes('remark-github-blockquote-alert/alert.css')) return;
      if (!byId(AH_ID)) {
        const h = D.head || de();
        if (!h || !D.createElement) return;
        const g = D.createElement('style');
        g.id = AH_ID; sa(g, 'data-ag-prism-turbo', '1'); sa(g, 'data-ag-owned', '1'); g[K_TC] = cleanAlertCss(t); h.appendChild(g);
      }
      sa(s, TS_A, '1'); s.disabled = true; try { if (s.sheet) s.sheet.disabled = true; } catch {}
    };
    const oi = (m) => {
      if (!m || ga(m, TI_A) === '1' || ha(m, 'data-prism-ignore') || cl(m, '[data-prism-ignore]')) return;
      m.decoding = 'async'; sa(m, 'decoding', 'async');
      const ld = ga(m, 'loading');
      if (!ld || ld === 'auto') { m.loading = 'lazy'; sa(m, 'loading', 'lazy'); }
      sa(m, TI_A, '1');
    };
    for (const el of Array.isArray(roots) ? roots : [roots || D]) {
      if (!el || el.isConnected === false) continue;
      const tg = tagU(el);
      if (tg === 'STYLE') ds(el);
      else if (tg === 'IMG') oi(el);
      else if (el.querySelectorAll) {
        for (const s of qa(el, `style:not([id]):not([${TS_A}])`)) ds(s);
        for (const m of qa(el, `img:not([${TI_A}])`)) oi(m);
      }
    }
  };
  const restoreHostTurbo = () => {
    restoreHostTailwindHas();
    D.getElementById?.(AH_ID)?.remove?.();
    for (const s of qa(D, `style[${TS_A}]`)) {
      s.disabled = false;
      try { if (s.sheet) s.sheet.disabled = false; } catch {}
      ra(s, TS_A);
    }
    for (const m of qa(D, `img[${TI_A}]`)) ra(m, TI_A);
    for (const b of qa(D, '[data-ag-coll-body]')) { ra(b, 'data-ag-coll-body'); ra(b, 'data-ag-coll-open'); }
  };

  let axE = null;
  let axO = null;
  const AX_A = 'data-ag-cs-aux-dual';
  const RESIZE_ATTR = 'data-ag-cs-resizing';
  const MASCOT_DRAG_ATTR = 'data-ag-cs-mascot-drag';
  const RESIZE_DEBOUNCE_MS = 120;
  let resizeEndTm = 0;
  let splitDragActive = false;
  const isDragSuspendedRoot = () => {
    const h = de();
    return ga(h, RESIZE_ATTR) === '1' || ga(h, MASCOT_DRAG_ATTR) === '1';
  };
  const finishResizing = (triggerSync = true) => {
    if (resizeEndTm) {
      CT(resizeEndTm);
      resizeEndTm = 0;
    }
    splitDragActive = false;
    const h = de();
    const had = ha(h, RESIZE_ATTR);
    if (had) runGuardedMut(() => ra(h, RESIZE_ATTR));
    if (had && triggerSync && !destroyed) {
      prismRimCtl.markDirty();
      dirtyFlags.a = true;
      if (hadModelPanelOpen) dirtyFlags.o = true;
      scheduleSync();
    }
  };
  const scheduleResizingEnd = () => {
    if (resizeEndTm) CT(resizeEndTm);
    resizeEndTm = ST(() => finishResizing(true), RESIZE_DEBOUNCE_MS);
  };
  const bumpResizingPulse = () => {
    if (destroyed) return;
    const h = de();
    if (h && ga(h, RESIZE_ATTR) !== '1') runGuardedMut(() => sa(h, RESIZE_ATTR, '1'));
    if (!splitDragActive) scheduleResizingEnd();
  };
  const isSplitResizeHandle = (el) => {
    if (!el) return false;
    const split = cl(el, '[data-testid="aux-pane-split"], [data-testid="sidebar-split"]');
    if (split) {
      const sep = split.children?.[1] || null;
      if (sep && (el === sep || sep.contains?.(el))) return true;
      const roleHit = cl(
        el,
        '[role="separator"], [data-testid*="resize"], [data-testid*="sash"], [data-resize-handle], [class*="resiz"], [class*="sash"]'
      );
      if (roleHit && split.contains?.(roleHit)) return true;
    }
    return !!(cl(el, '[data-testid="bottom-terminal-panel-resize-handle"], [data-testid="tiling-splitter"]'));
  };
  const AX_H = /(?:^|[;\s])(?:width\s*:\s*0(?:\s|;|px|%|!|$)|display\s*:\s*none|visibility\s*:\s*hidden|position\s*:\s*absolute|flex\s*:\s*0\s+\d+\s+0(?:px|%)?(?:\s|;|!|$))/i;
  const AX_FB0 = /(?:^|[;\s])flex-basis\s*:\s*0(?:px|%)?(?:\s|;|!|$)/i;
  const axV = (e) => {
    if (!e || tagU(e) !== 'DIV' || e.hidden || ha(e, 'hidden') || ga(e, 'aria-hidden') === 'true' || ga(e, 'data-split-overlaid') === 'true') return false;
    const st = e.style, raw = ga(e, 'style') || '';
    if (st?.display === 'none' || st?.visibility === 'hidden' || st?.position === 'absolute') return false;
    if (st?.width === '0' || st?.width === '0px' || st?.width === '0%') return false;
    const noGrow = !st?.flexGrow || Number(st.flexGrow) === 0;
    if (noGrow && (st?.flexBasis === '0' || st?.flexBasis === '0px' || st?.flexBasis === '0%' || AX_FB0.test(raw))) return false;
    return !AX_H.test(raw);
  };
  const axCh = (s) => [s.firstElementChild !== undefined ? s.firstElementChild : s.children?.[0] || null, s.lastElementChild !== undefined ? s.lastElementChild : s.children?.[s.children.length - 1] || null];
  const axU = (s) => {
    if (!s || s[K_IC] === false) return false;
    const prev = ha(s, AX_A), [f, l] = axCh(s), tr = ga(s, 'data-split-transition');
    const next = !!(tr !== 'maximizing' && tr !== 'restoring' && tr !== 'closing' && f && l && f !== l && axV(f) && axV(l));
    if (next) setAttrIfChanged(s, AX_A, '1'); else if (prev) ra(s, AX_A);
    return next !== prev;
  };
  const syncAuxSplit = () => {
    const s = qs(D, '[data-testid="aux-pane-split"]');
    if (s !== axE) {
      try { axO?.disconnect?.(); } catch {}
      axO = null;
      if (axE?.[K_IC] !== false) ra(axE, AX_A);
      axE = s;
      if (s && typeof MutationObserver === 'function') {
        const o = { attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'style', 'class', 'data-split-overlaid'] };
        const rb = () => {
          if (!destroyed && axO && axE) {
            axO.disconnect();
            try {
              axO.observe(axE, { childList: true, attributes: true, attributeFilter: ['data-split-transition'] });
              const [f, l] = axCh(axE);
              if (f) axO.observe(f, o);
              if (l && l !== f) axO.observe(l, o);
            } catch {}
          }
        };
        axO = new MutationObserver((rs) => {
          if (!destroyed && axE) {
            if (rs?.some?.((r) => r.type === 'childList')) rb();
            let dualChanged = false;
            runGuardedMut(() => { dualChanged = axU(axE); });
            if (splitDragActive && (dualChanged || rs?.some?.((r) => r.type === 'attributes' && r.attributeName === 'style'))) bumpResizingPulse();
            try { hostEnhancerCtl.syncOverviewChatCenter?.(); } catch {}
          }
        });
        rb();
      }
    }
    if (s) axU(s);
  };

  const HC_ATTR = 'data-hover-card-popup';
  const isHoverCardNode = (node) => {
    const el = node ? (isElementLike(node) ? node : node[K_PE]) : null;
    return !!(el && (ha(el, HC_ATTR) || (ga(el, 'role') === 'presentation' && ha(el.firstElementChild, HC_ATTR)) || cl(el, '[' + HC_ATTR + ']')));
  };

  const COMP_TIDS = new Set([
    'agent-input-box',
    'input-cancel-button',
    'stop-button',
    'cancel-button',
    'agent-loading',
    'send-button',
    'input-send-button',
    'model-selector-trigger',
    'permissions-menu',
    'slash-command-menu',
    'fastpick',
    'interaction-takeover-card',
    'side-question-panel',
    'running-items-panel',
    'queued-messages-card',
  ]);
  const COLL_TIDS = new Set([
    'worked-for-collapsible',
    'thinking-collapsible-trigger',
    'tool-group-collapsible',
    'progress-updates-collapsible',
    'subagent-group-collapsible',
    'changed-files-card-header',
    'sidecar-iframe',
    'sidecar-iframe-slot',
    'artifact-view',
  ]);
  const COLL_BODY_MAP = {
    'thinking-collapsible-trigger': 'thought',
    'worked-for-collapsible': 'worked',
    'tool-group-collapsible': 'tool',
    'progress-updates-collapsible': 'tool',
    'subagent-group-collapsible': 'tool',
    'changed-files-card-header': 'changed',
  };
  const COLL_BODY_SEL = '[data-testid="thinking-collapsible-trigger"],[data-testid="worked-for-collapsible"],[data-testid="tool-group-collapsible"],[data-testid="progress-updates-collapsible"],[data-testid="subagent-group-collapsible"],[data-testid="changed-files-card-header"]';
  const findCollBodyForTrigger = (h, kind) => {
    if (!h || !kind) return null;
    const sib = h.nextElementSibling;
    if (kind === 'changed') return sib && tagU(sib) === 'DIV' ? sib : null;
    if (sib && tagU(sib) === 'DIV' && sib.classList?.contains('bleed-contain')) return sib;
    const p = h.parentElement;
    if (p) {
      const root = !p.classList?.contains('relative') && p.parentElement ? p.parentElement : p;
      for (let c = root.firstElementChild; c; c = c.nextElementSibling) {
        if (tagU(c) === 'DIV' && c.classList?.contains('bleed-contain')) return c;
      }
    }
    return sib && tagU(sib) === 'DIV' && tidOf(sib) !== 'step-plan' ? sib : null;
  };
  const findCollTriggerForBody = (el, cls) => {
    const prevEl = el?.previousElementSibling;
    if (prevEl && COLL_BODY_MAP[tidOf(prevEl)]) return prevEl;
    if (!cls || !cls.includes('bleed-contain')) return null;
    const p = el.parentElement;
    const first = p?.firstElementChild;
    if (!first) return null;
    if (COLL_BODY_MAP[tidOf(first)]) return first;
    const nested = first.firstElementChild;
    return nested && COLL_BODY_MAP[tidOf(nested)] ? nested : null;
  };
  const stampCollapsibleBodies = (roots) => {
    const stampOne = (h) => {
      const kind = COLL_BODY_MAP[tidOf(h)];
      const sib = findCollBodyForTrigger(h, kind);
      if (sib && kind) {
        setAttrIfChanged(sib, 'data-ag-coll-body', kind);
        if (kind === 'thought') {
          if (ga(h, 'aria-expanded') === 'true') setAttrIfChanged(sib, 'data-ag-coll-open', '1');
          else if (ha(sib, 'data-ag-coll-open')) ra(sib, 'data-ag-coll-open');
        }
      }
    };
    if (roots === D || !roots) {
      qa(D, COLL_BODY_SEL).forEach(stampOne);
      return;
    }
    const iter = roots instanceof Set || Array.isArray(roots) ? roots : [roots];
    for (const el of iter) {
      if (!el || el[K_IC] === false) continue;
      if (COLL_BODY_MAP[tidOf(el)]) stampOne(el);
      else if (typeof el.querySelectorAll === 'function') qa(el, COLL_BODY_SEL).forEach(stampOne);
    }
  };

  const classifyDirtySubtree = (el, isAdded, parentCtx = null) => {
    if (!isElementLike(el)) return;
    const tid = tidOf(el);
    const role = String(ga(el, 'role') || '');
    const cls = String(el.className || '');
    const tg = tagU(el);
    const hasChildEl =
      el.firstElementChild !== undefined ? !!(el.firstElementChild) : !!(el.children && el.children.length > 0);
    const q = (s) => hasChildEl && Boolean(qs(el, s));

    if (!tid && !role && !el.id && !cls.includes('agy-') && !cls.includes('surface-') && FAST_PRUNE_LEAF_TAGS.has(tg) && !hasChildEl) {
      return;
    };

    if (ha(el, HC_ATTR) || (role === 'presentation' && ha(el.firstElementChild, HC_ATTR)) || (!parentCtx && cl(el, '[' + HC_ATTR + ']'))) {
      return;
    }

    if (tid === 'aux-pane-split' || q('[data-testid="aux-pane-split"]')) dirtyFlags.a = true;

    if (tid === 'background-task-command') {
      if (isAdded) {
        dirtyFlags.m = true;
        dirtyBgCmds.add(el);
      }
      return;
    }

    const ancConv = parentCtx ? parentCtx.inConv : !!(cl(el, '[data-testid="conversation-view"]'));
    const ancComp = parentCtx ? parentCtx.inComp : !!(cl(el, S_IB));
    const ancSide = parentCtx ? parentCtx.inSide : !!(cl(el, 'aside'));
    const ancDlg = parentCtx ? parentCtx.inDlg : !!(cl(el, '[role="dialog"]'));
    const ancMdl = parentCtx ? parentCtx.inMdl : !!(cl(el, MODEL_PANEL_SEL));

    let touchedButtons = false, inPlainDialog = false;
    const inConvStream = tid !== 'conversation-view' && tid !== 'agent-input-box' && !cls.includes('agy-home') && ancConv && !ancComp;
    const chkDlg = (rootHit) => {
      inPlainDialog = true;
      if (rootHit || (isAdded && (tg === 'H2' || cls.includes('space-y-2') || q('h2, div.space-y-2')))) dirtyFlags.g = true;
      if (isAdded && (rootHit || cls.includes('agy-overlay'))) dirtyFlags.o = true;
    };

    if (!inConvStream) {
      if (
        cls.includes('agy-home') ||
        tid === 'conversation-view' ||
        tid === 'home-greeting' ||
        q(isAdded ? '.agy-home, [data-testid="conversation-view"], [data-testid="home-greeting"]' : '.agy-home, [data-testid="conversation-view"]')
      ) {
        dirtyFlags.r = dirtyFlags.c = dirtyFlags.l = dirtyFlags.tk = dirtyFlags.cf = touchedButtons = true;
      }

      if (
        tid === 'conversation-row-sidebar' ||
        tid === 'breadcrumb-segment' ||
        tid === 'conversation-row-history' ||
        cls.includes('agy-row-status') ||
        (ancSide && (tid === 'status-loading-spinner' || tid === 'status-task-running' || tid === 'status-unread-dot' || tid === 'attention-dot' || q('[data-testid="status-loading-spinner"],[data-testid="status-task-running"],[data-testid="status-unread-dot"],[data-testid="attention-dot"]'))) ||
        (!ancSide && q('[data-testid="conversation-row-sidebar"],[data-testid="breadcrumb-segment"],[data-testid="conversation-row-history"]'))
      ) {
        dirtyFlags.s = true;
      }

      if (COMP_TIDS.has(tid) || cls.includes('surface-composer-card') || cls.includes('agy-fastpick') || ancComp || q(`${S_IB}, [data-testid="input-cancel-button"], ${TK_SEL}, [data-testid="queued-messages-card"], .surface-composer-card, .agy-fastpick, [data-testid="permissions-menu"], [data-testid="slash-command-menu"], [data-testid="fastpick"]`)) {
        dirtyFlags.c = true;
      }

      const isModelOrPulse =
        tid === 'model-selector-panel' ||
        el.id === 'ag-pulse-status-bar' ||
        el.id === 'ag-prism-pulse-bar' ||
        ha(el, 'data-ag-prism-pulse-bar') ||
        ga(el, 'data-ag-prism-fallback') === '1' ||
        ga(el, 'data-ag-pulse-bar') === 'true' ||
        el.id === 'context-card' ||
        ancMdl ||
        q(MODEL_PANEL_SEL + ', #context-card');

      const isDialogRoot = role === 'dialog' || q('[role="dialog"]');

      if (isModelOrPulse) {
        dirtyFlags.c = true;
        if (!ancMdl) {
          dirtyFlags.o = true;
          if (isAdded) touchedButtons = true;
        }
      } else if (isDialogRoot || ancDlg) {
        chkDlg(isDialogRoot);
      } else if (tid === 'overview-panel' || cls.includes('agy-overlay') || q('[data-testid="overview-panel"]') || (q('.agy-overlay') && !q('[' + HC_ATTR + ']'))) {
        dirtyFlags.o = true;
      }
    } else {
      if (tid === T_TK || tid === 'queued-messages-card' || tid === 'side-question-panel' || tid === T_RP || tid === 'agent-loading' || q(`${TK_SEL}, [data-testid="queued-messages-card"], ${S_RP}`)) {
        dirtyFlags.c = true;
      }
      if (role === 'dialog' || ancDlg) chkDlg(role === 'dialog');
      else if (tid === 'overview-panel' || cls.includes('agy-overlay')) dirtyFlags.o = true;
    }

    if (isAdded && q('[data-testid="background-task-command"]')) {
      dirtyFlags.m = true;
      dirtyBgCmds.add(el);
    }

    if (isAdded) {
      if (tg === 'STYLE' || tg === 'IMG') {
        dirtyTurboRoots.add(el);
      } else if (hasChildEl) {
        if (inConvStream && typeof el.getElementsByTagName === 'function') {
          if (el.getElementsByTagName('img').length > 0 || el.getElementsByTagName('style').length > 0) {
            dirtyTurboRoots.add(el);
          }
        } else if (q(`style:not([id]):not([${TS_A}]),img:not([${TI_A}])`)) {
          dirtyTurboRoots.add(el);
        }
      }
    }

    if (
      tid === 'step-plan' ||
      tid === 'step-plan-item' ||
      tid === 'step-plan-chip' ||
      tid === 'status-loading-spinner' ||
      tid === 'input-cancel-button' ||
      tid === 'stop-button' ||
      q('[data-testid="step-plan"],[data-testid="step-plan-item"]')
    ) dirtyFlags.o = true;
    if (cls.includes('md-table-host') || q('.md-table-host')) dirtyFlags.l = true;

    if (isAdded && tagU(el) === 'DIV') {
      const prevEl = findCollTriggerForBody(el, cls);
      const prevKind = prevEl ? COLL_BODY_MAP[tidOf(prevEl)] : '';
      if (prevKind && !(prevKind !== 'changed' && tidOf(el) === 'step-plan')) {
        runGuardedMut(() => {
          setAttrIfChanged(el, 'data-ag-coll-body', prevKind);
          if (prevKind === 'thought' && ga(prevEl, 'aria-expanded') === 'true') setAttrIfChanged(el, 'data-ag-coll-open', '1');
        });
      }
    }
    if (tid === 'thinking-collapsible-trigger') {
      dirtyFlags.l = dirtyFlags.tk = true;
      if (isAdded) dirtyCollapsibleTargets.add(el);
    } else if (tid === 'changed-files-card-header') {
      dirtyFlags.l = dirtyFlags.cf = true;
      if (isAdded) dirtyCollapsibleTargets.add(el);
    } else if (tg === 'PRE' || COLL_TIDS.has(tid)) {
      dirtyFlags.l = true;
      if (isAdded) dirtyCollapsibleTargets.add(el);
    } else if (hasChildEl) {
      const collHit = qs(
        el,
        '[data-testid="worked-for-collapsible"], [data-testid="thinking-collapsible-trigger"], [data-testid="tool-group-collapsible"], [data-testid="progress-updates-collapsible"], [data-testid="subagent-group-collapsible"], [data-testid="changed-files-card-header"], [data-testid="sidecar-iframe"], [data-testid="sidecar-iframe-slot"], [data-testid="artifact-view"], pre'
      );
      if (collHit) {
        dirtyFlags.l = true;
        if (isAdded) dirtyCollapsibleTargets.add(el);
        const hitTid = tidOf(collHit);
        if (hitTid === 'thinking-collapsible-trigger' || qs(el, '[data-testid="thinking-collapsible-trigger"]')) {
          dirtyFlags.tk = true;
        }
        if (hitTid === 'changed-files-card-header' || qs(el, '[data-testid="changed-files-card-header"]')) {
          dirtyFlags.cf = true;
        }
      }
    }

    if (!inPlainDialog && touchedButtons) {
      dirtyFlags.b = true;
      if (isAdded) dirtyAddedRoots.add(el);
    }
  };

  const measureSyncPhase = (flags, isFullSync = false) => {
    const inHome = !!(qs(D, '.agy-home')), inHero = inHome && !!(qs(D, '.agy-home [data-testid="home-greeting"]'));
    const formalConv = !inHome ? (isLiveMainConv(activeConvView) ? activeConvView : streamChoreoCtl.findFormalConvView()) : null;
    const curCascadeId = formalConv ? ga(formalConv, 'data-cascade-id') || resolveCascadeId(null) || '' : '';
    const prevDetached = Boolean(lastFormalConvEl && lastFormalConvEl[K_IC] === false);
    const isConvSwap = !!(
      formalConv &&
      ((lastFormalConvEl && formalConv !== lastFormalConvEl && prevDetached) ||
        (curCascadeId && lastFormalCascadeId && curCascadeId !== lastFormalCascadeId && (!lastFormalConvEl || formalConv === lastFormalConvEl || prevDetached)))
    );
    const isAsyncConvEntry = !isFullSync && !inHome && !!formalConv && (!streamChoreoCtl.heroState.wasInFormalConv || isConvSwap);
    const homeComposerSampled = inHome && (flags.f || flags.r || flags.c) ? (streamChoreoCtl.sampleHomeComposerRect(), true) : false;
    const hs = streamChoreoCtl.heroState;
    const convInputRect = hs.routeInitialized && hs.wasInHome && !inHome && formalConv && isMotionUltra() && !streamChoreoCtl.isEntryMotionSuppressed?.() ? rc(qs(formalConv, S_IB) || qs(D, S_IB)) : null;
    const sidebarSnap = flags.f || flags.s || flags.r ? streamChoreoCtl.measureSidebarSelectionSnapshot() : null;
    const visibleChangedHeaders = !isAsyncConvEntry && (flags.f || flags.cf || flags.r) ? streamChoreoCtl.measureVisibleChangedHeaders() : [];
    const lensOverlays = (flags.f || flags.o) && isMotionStandardOrUltra() ? streamChoreoCtl.measureNewLensOverlays() : [];
    const caretList = !isAsyncConvEntry && (flags.f || flags.c) && cfg.smoothCaret !== false ? smoothCaretCtl.measureSnapshot(false, false) : null;
    const modelPanelNow = isFullSync || flags.c || flags.o ? qs(D, MODEL_PANEL_SEL) : null;
    let modelPosTop = 0;
    if (modelPanelNow) {
      const ov = cl(modelPanelNow, '.agy-overlay');
      const pos = ov?.parentElement;
      if (pos && pos.getAttribute('role') === 'presentation' && !pos.hasAttribute('data-ag-cs-model-pos')) {
        modelPosTop = rc(pos)?.top || 0;
      }
    }
    const modelOverlayChanged = !!(flags.o) && (!!modelPanelNow || hadModelPanelOpen);
    const cPlan = isFullSync || flags.c || modelOverlayChanged ? measureCrabClearanceAll() : null;
    if (flags.f || flags.r || flags.c || flags.t) convAuraCtl.prime?.();
    return { inHome, inHero, formalConv, curCascadeId, isConvSwap, isAsyncConvEntry, homeComposerSampled, convInputRect, sidebarSnap, visibleChangedHeaders, lensOverlays, caretList, modelPanelNow, modelPosTop, modelOverlayChanged, cPlan };
  };

  let enhancerSyncTimer = 0;
  let enhancerSyncRaf = 0;
  let lastEnhancerSyncAt = 0;
  const ENH_KEYS = 'frlcbtsgo'.split('');
  const enhancerDirty = {};
  const resetEnhancerDirty = () => { for (const k of ENH_KEYS) enhancerDirty[k] = false; };
  resetEnhancerDirty();
  const mergeEnhancerDirty = (src) => {
    if (!src) { enhancerDirty.f = true; return; }
    for (const k of ENH_KEYS) if (src[k]) enhancerDirty[k] = true;
  };
  const cancelHostEnhancerSync = () => {
    if (enhancerSyncTimer) { CT(enhancerSyncTimer); enhancerSyncTimer = 0; }
    if (enhancerSyncRaf) { try { typeof cancelAnimationFrame === 'function' && cancelAnimationFrame(enhancerSyncRaf); } catch {} enhancerSyncRaf = 0; }
  };
  const flushHostEnhancerSync = () => {
    cancelHostEnhancerSync();
    if (destroyed) return;
    lastEnhancerSyncAt = Date.now();
    const mask = { ...enhancerDirty };
    resetEnhancerDirty();
    try { hostEnhancerCtl.sync?.(mask.f ? undefined : mask); } catch {}
  };
  const queueHostEnhancerAsync = () => {
    if (destroyed || enhancerSyncRaf) return;
    if (!D.hidden && typeof requestAnimationFrame === 'function') {
      enhancerSyncRaf = requestAnimationFrame(() => { enhancerSyncRaf = 0; flushHostEnhancerSync(); });
    } else if (!enhancerSyncTimer) enhancerSyncTimer = ST(flushHostEnhancerSync, 0);
  };
  const scheduleHostEnhancerSync = (immediate, srcFlags) => {
    if (destroyed) return;
    mergeEnhancerDirty(srcFlags);
    const elapsed = Date.now() - lastEnhancerSyncAt;
    if (immediate || !isConvRunning() || elapsed >= 200) {
      if (enhancerSyncTimer) { CT(enhancerSyncTimer); enhancerSyncTimer = 0; }
      return queueHostEnhancerAsync();
    }
    if (!enhancerSyncTimer && !enhancerSyncRaf) {
      enhancerSyncTimer = ST(() => { enhancerSyncTimer = 0; queueHostEnhancerAsync(); }, Math.max(32, 200 - elapsed));
    }
  };

  let hadModelPanelOpen = false;

  const runSync = (forceFull = false) => {
    if (destroyed) return;
    const t0 = performance.now();
    if (forceFull) markAllDirty();

    const flags = { ...dirtyFlags };
    const addedRoots = AF(dirtyAddedRoots);
    const collapsibleScope = dirtyCollapsibleTargets.size > 0 ? new Set(dirtyCollapsibleTargets) : null;
    const bgCmdNodes = dirtyBgCmds.size > 0 ? AF(dirtyBgCmds) : null;
    const turboRoots = dirtyTurboRoots.size > 0 ? AF(dirtyTurboRoots) : null;
    dirtyAddedRoots.clear();
    dirtyCollapsibleTargets.clear();
    dirtyBgCmds.clear();
    dirtyTurboRoots.clear();
    setAllDirty(false);

    const prevWasInHome = streamChoreoCtl.heroState.wasInHome;
    const prevWasInConv = streamChoreoCtl.heroState.wasInFormalConv;
    const effectiveFull = !!(forceFull || flags.f);

    // ── Phase 1: Pure Measure ──
    const measured = measureSyncPhase(flags, effectiveFull);
    const deferHeavyConvWork = !!(measured.isAsyncConvEntry);
    if (measured.inHome) {
      lastFormalConvEl = null;
      lastFormalCascadeId = '';
    } else if (measured.formalConv) {
      lastFormalConvEl = measured.formalConv;
      if (measured.curCascadeId) lastFormalCascadeId = measured.curCascadeId;
    }
    if (measured.isConvSwap || (measured.inHome && prevWasInConv)) {
      streamChoreoCtl.cancelDeferredHydration();
    }

    const actualRouteJump =
      measured.isConvSwap ||
      measured.inHome !== prevWasInHome ||
      !!(measured.formalConv) !== prevWasInConv;
    const routeJumped = effectiveFull || actualRouteJump;

    // ── Phase 2: Pure Mutate ──
    runGuardedMut(() => {
      applyRootAttrs(effectiveFull);
      if (actualRouteJump) {
        for (const a of ['data-ag-cs-stage-glide', 'data-ag-cs-sonar', 'data-ag-cs-caustic']) {
          qa(D, `[${a}]`).forEach((el) => ra(el, a));
        }
        clearModelPosLock();
      }
      if (effectiveFull || flags.m) {
        stampBgCmdWrap(effectiveFull ? D : bgCmdNodes);
      }
      if (effectiveFull || routeJumped || flags.l) {
        stampCollapsibleBodies(effectiveFull || routeJumped ? D : collapsibleScope);
      }
      if (effectiveFull || turboRoots) {
        syncHostTurbo(effectiveFull ? D : turboRoots);
      }
      if (effectiveFull || flags.r || flags.s || flags.a || !axE || axE[K_IC] === false) {
        syncAuxSplit();
      }

      if (cfg.homeLayout === 'studio' && (measured.inHero || measured.inHome) && !getHomeStudioMod()) {
        requestHomeStudioChannelIfNeeded();
      }
      if (flags.f || flags.r || measured.inHero !== homeStudioCtl.wasHero()) {
        homeStudioCtl.syncGreeting(measured.inHero);
        if (cfg.homeLayout !== 'studio') {
          homeStudioCtl.unmountPanelSeat();
          prismRimCtl.markDirty();
        } else if (measured.inHero) {
          homeStudioCtl.renderHomePanel();
          const hp = qs(D, '.ag-cs-home-panel');
          if (hp && (ga(hp, A_PB) !== '1' || ga(hp, A_PM) !== '1')) { setAttrIfChanged(hp, A_PB, '1'); setAttrIfChanged(hp, A_PM, '1'); prismRimCtl.markDirty(); }
        } else {
          homeStudioCtl.parkPanelSeat();
          prismRimCtl.markDirty();
        }
      }

      if (flags.f || flags.r || flags.t) {
        try { rippleCtl.sync(); } catch {}
      }
      if (flags.f || flags.r || flags.c || flags.t) {
        try { convAuraCtl.sync(true); } catch {}
      }
      const modelPanelNow = measured.modelPanelNow;
      const modelOverlayChanged = measured.modelOverlayChanged;
      if (effectiveFull || flags.c || flags.o) {
        hadModelPanelOpen = !!(modelPanelNow);
        syncModelMenuRootAttrs(modelPanelNow, measured.modelPosTop);
      }
      if (flags.f || flags.c || modelOverlayChanged) {
        syncComposers(measured, deferHeavyConvWork);
      } else if (!deferHeavyConvWork && flags.tk) {
        streamChoreoCtl.syncThinkingSparks(latestPrimaryModelInfo, latestPaneModelMap);
      }
      if (flags.f || flags.r || flags.s || flags.c) {
        streamChoreoCtl.syncHeroRouteChoreography(measured);
      } else if (flags.cf) {
        streamChoreoCtl.syncHeroCCaustics(measured.visibleChangedHeaders);
      }
      if (effectiveFull || flags.s || flags.r) {
        syncSidebarDateGroups(effectiveFull);
      }
      if (!deferHeavyConvWork && (flags.f || flags.r || flags.c || flags.l)) {
        streamChoreoCtl.syncDualStreamEngine();
      }
      if (flags.f || flags.o) {
        streamChoreoCtl.syncLensOverlayOrigins(measured.lensOverlays);
        syncPopupOverlayMirrors();
      }

      if (routeJumped || flags.r || flags.c || flags.o) {
        prismRimCtl.markDirty();
      }

      if (deferHeavyConvWork) {
        const outerAddedRoots = addedRoots.filter(
          (r) => r && r[K_IC] !== false && (!measured.formalConv || !measured.formalConv.contains?.(r))
        );
        if (outerAddedRoots.length > 0) syncHostAnimatedIcons(outerAddedRoots);
        const expectedConv = measured.formalConv;
        const expectedCid = measured.curCascadeId || '';
        const verifyTargetConv = () => {
          if (destroyed) return null;
          const convNow = streamChoreoCtl.findFormalConvView();
          if (!convNow) return null;
          const nowCid = ga(convNow, 'data-cascade-id') || resolveCascadeId(null) || '';
          if (convNow !== expectedConv || (expectedCid && nowCid && nowCid !== expectedCid)) {
            dirtyFlags.r = true;
            scheduleSync();
            return null;
          }
          return convNow;
        };
        streamChoreoCtl.scheduleDeferredConvEntry(
          () => {
            const convNow = verifyTargetConv();
            if (!convNow) return false;
            runGuardedMut(() => {
              stampBgCmdWrap(convNow);
              stampCollapsibleBodies(convNow);
              streamChoreoCtl.syncThinkingSparks(latestPrimaryModelInfo, latestPaneModelMap);
              streamChoreoCtl.syncDualStreamEngine();
              streamChoreoCtl.syncHeroCCaustics();
            });
            scheduleHostEnhancerSync(false, { f: true });
            smoothCaretCtl.queue(false, false, false);
            return true;
          },
          140,
          () => {
            const convNow = verifyTargetConv();
            if (!convNow) return;
            runGuardedMut(() => {
              syncHostAnimatedIcons([convNow]);
            });
            streamChoreoCtl.syncWorkedForAutoUnfold();
            if (getThoughtTranslateMode() !== 'off') {
              try {
                W.__agPrismThought?.scan?.();
              } catch {}
            }
          }
        );
      } else {
        if (flags.f) {
          syncHostAnimatedIcons(null);
        } else if (routeJumped) {
          const jumpRoots = [qs(D, '.agy-home'), measured.formalConv, ...addedRoots].filter(Boolean);
          syncHostAnimatedIcons(jumpRoots.length > 0 ? jumpRoots : null);
        } else if (flags.b && addedRoots.length > 0) {
          syncHostAnimatedIcons(addedRoots);
        }

        if (
          (flags.f || flags.l || routeJumped || ((flags.s || flags.g || flags.o) && W.__agPrismThought?.getTranslateTitles?.())) &&
          getThoughtTranslateMode() !== 'off'
        ) {
          try {
            W.__agPrismThought?.scan?.();
          } catch {}
        }
      }
      if (flags.f || flags.g) {
        ensureSettingsSection();
      }
      if (flags.f || flags.r || flags.c || flags.t) {
        ensurePulseBridge(!!(flags.f || flags.t));
      }
    });
    if (effectiveFull || flags.c || flags.r || routeJumped) {
      try { W.__agPrismPeriodicPicker?.onHostTriggerChanged?.(); } catch {}
    }
    if (!deferHeavyConvWork && (flags.f || flags.r || flags.l || flags.c || flags.b || flags.t || flags.s || flags.g || flags.o)) {
      const enhFlags = routeJumped ? { ...flags, f: true } : flags;
      scheduleHostEnhancerSync(!!(flags.f || routeJumped || flags.g || flags.o || (flags.t && !isConvRunning())), enhFlags);
    }
    if (!deferHeavyConvWork) {
      if (flags.f || routeJumped) {
        streamChoreoCtl.syncWorkedForAutoUnfold();
      } else if (flags.l) {
        streamChoreoCtl.syncWorkedForAutoUnfold(collapsibleScope);
      }
    }

    perfStats.lastSyncMs = +(performance.now() - t0).toFixed(3);
    perfStats.syncCount += 1;
  };

  function scheduleSync() {
    if (destroyed) return;
    const highPri = !!(dirtyFlags.f || dirtyFlags.r || dirtyFlags.t || dirtyFlags.c || dirtyFlags.o || dirtyFlags.g);
    if (syncQueued) {
      if (highPri && !syncIsRaf && !D.hidden && syncTimer) { CT(syncTimer); syncTimer = null; syncQueued = false; }
      else return;
    }
    syncQueued = true;
    const run = () => { syncTimer = null; syncQueued = false; runSync(false); };
    if (!D.hidden && (highPri || !isConvRunning()) && typeof requestAnimationFrame === 'function') { syncIsRaf = true; syncTimer = requestAnimationFrame(run); }
    else { syncIsRaf = false; syncTimer = ST(run, D.hidden ? 50 : 96); }
  }

  function onStoreChanged() {
    if (qs(D, '.agy-home') && cfg.homeLayout === 'studio') homeStudioCtl.scheduleUsageRollupRefresh(1800);
    if (D.hidden) {
      pendingHiddenFullSync = true;
      return;
    }
    const st = cachedStore?.getState?.();
    if (st) {
      const cs = st.conversation?.convoState;
      const cid = cs?.type === 'active' ? cs.cascadeId || '' : cs?.type === 'subagent' ? cs.childConversationId || '' : '';
      const entry = cid
        ? st.trajectorySummaries?.summaries?.[cid] ?? st.cascadeTrajectorySummaries?.[cid] ?? null
        : null;
      const sum = entry?.summary || entry || {};
      const snapKey = [
        location.pathname || '',
        cs?.type || '',
        cid,
        sum.status ?? '',
        sum.notFullyIdle ? 1 : 0,
        sum.hasError ? 1 : 0,
        sum.hasRunningSubagents ? 1 : 0,
        st.userStatus?.name || '',
      ].join('|');
      if (snapKey === lastStoreSnapKey) return;
      lastStoreSnapKey = snapKey;
    }
    dirtyFlags.c = dirtyFlags.r = true;
    scheduleSync();
  }

  // ── Event Handlers ─────────────────────────────────────────────────────
  let blurTm = 0;
  const clearWinBlur = () => {
    try {
      if (blurTm) { CT(blurTm); blurTm = 0; }
      const h = de();
      if (ha(h, BLUR_ATTR)) {
        runGuardedMut(() => ra(h, BLUR_ATTR));
        try { msRig?.syncPowerState?.(); } catch {}
        try { convAuraCtl.wake?.(false); } catch {}
        try { convAuraCtl.sync(true); } catch {}
        try { W.__agPrismTelemetry?.refresh?.(); } catch {}
      }
    } catch {}
  };
  const wakeWinBlur = () => {
    try {
      if (typeof D.hasFocus === 'function' && !D.hasFocus()) return;
      if (blurTm || ha(de(), BLUR_ATTR)) clearWinBlur();
    } catch {}
  };
  function onWinBlur() {
    try {
      if (splitDragActive) {
        splitDragActive = false;
        scheduleResizingEnd();
      }
      if (destroyed || blurTm) return;
      blurTm = ST(() => {
        try {
          blurTm = 0;
          const h = de();
          if (!destroyed && (!D.hasFocus || !D.hasFocus()) && ga(h, BLUR_ATTR) !== '1') {
            runGuardedMut(() => sa(h, BLUR_ATTR, '1'));
            try { msRig?.syncPowerState?.(); } catch {}
          }
        } catch {}
      }, 1200);
    } catch {}
  }
  const onWinPointerMove = (ev) => {
    try {
      wakeWinBlur();
      if (isDragSuspendedRoot()) return;
      prismRimCtl.onPointerMove(ev);
    } catch {}
  };
  const onWinPointerUp = () => {
    try {
      if (destroyed || !splitDragActive) return;
      splitDragActive = false;
      scheduleResizingEnd();
    } catch {}
  };

  const onWinResize = () => {
    try {
      if (destroyed) return;
      bumpResizingPulse();
      clearModelPosLock();
      prismRimCtl.markDirty();
      try { hostEnhancerCtl.syncOverviewChatCenter?.(); } catch {}
      smoothCaretCtl.bumpMetricsEpoch();
      smoothCaretCtl.queue(false, false, true);
    } catch {}
  };

  const onWinStorage = (ev) => {
    try {
      if (destroyed || !ev) return;
      if (ev.key === STORAGE_PRISM_KEY || ev.key === STORAGE_FILE_CFG_KEY) {
        cfg = loadSettings(currentBaseConfig);
        markAllDirty();
        applyRootAttrs();
        scheduleSync();
      }
    } catch {}
  };

  const onDocVisibilityChange = () => {
    try {
      if (destroyed || D.hidden) return;
      if (typeof D.hasFocus !== 'function' || D.hasFocus()) clearWinBlur();
      if (pendingHiddenFullSync) {
        pendingHiddenFullSync = false;
        markAllDirty();
        scheduleSync();
      }
    } catch {}
  };

  const isEditableTarget = (el) => {
    if (!el) return false;
    const tag = tagU(el);
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      ga(el, 'contenteditable') === 'true' ||
      Boolean(el.isContentEditable || cl(el, '[contenteditable="true"], input, textarea, select, [role="textbox"]'))
    );
  };

  const SLASH_CMD_RE = /^\/(plan|goal|boost|teamwork|swarm|browser|compact|schedule|grill-me|learn)(?:\s|$)/i;
  let lastSlashNotifyAt = 0;
  let lastSlashNotifyCmd = '';
  const dispatchComposerSubmit = (scopeEl) => {
    const box = cl(scopeEl, `${S_IB}, .surface-composer-card, [data-testid="${T_SQ}"], [data-side-panel-focus-scope="true"]`);
    const ed = (box && qs(box, '[contenteditable="true"], textarea, input')) || scopeEl;
    const m = SLASH_CMD_RE.exec(String(ed?.innerText ?? ed?.[K_TC] ?? ed?.value ?? '').trim());
    if (m) {
      const cmd = m[1].toLowerCase(), now = Date.now();
      if (cmd !== lastSlashNotifyCmd || now - lastSlashNotifyAt >= 800) { lastSlashNotifyCmd = cmd; lastSlashNotifyAt = now; notifyMascot('slash-cmd', { cmd }); }
      return;
    }
    notifyMascot('send', {});
  };

  const onWinKeyDown = (ev) => {
    try {
      if (destroyed || !ev) return;
      wakeWinBlur();
      if (qs(D, '#ag-prism-img-lightbox, #ag-prism-md-modal')) return;
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.isComposing && ev.keyCode !== 229 && cl(ev.target, `${S_IB} [contenteditable="true"]`)) {
        const sm = qs(D, '[data-testid="slash-command-menu"]');
        if (sm && (!sm.getClientRects || sm.getClientRects().length > 0)) return;
        trackActivePaneFromTarget(ev.target, false);
        if (cl(ev.target, '.agy-home')) streamChoreoCtl.triggerHomeLiftoffRippleBurst();
        convAuraCtl.triggerStart(findConvForTarget(ev.target));
        dispatchComposerSubmit(ev.target);
        return;
      }
      if (ev.key === '[' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !isEditableTarget(ev.target) && !cl(ev.target, '[role="dialog"], .monaco-editor')) {
        const html = de(), k = 'data-ag-cs-sidebar-collapsed';
        if (!html || cfg.sidebarRestyle === false) return;
        ga(html, k) === '1' ? ra(html, k) : sa(html, k, '1');
      }
    } catch {}
  };

  const isPulseHostNode = (n) => !!(n && (n.id === 'ag-prism-pulse-bar' || n.id === 'ag-pulse-status-bar' || ha(n, 'data-ag-prism-pulse-bar') || ga(n, 'data-ag-prism-fallback') === '1' || ga(n, 'data-ag-pulse-bar') === 'true'));

  const onWinClick = (ev) => {
    try {
      if (destroyed || !ev?.target?.closest || isThoughtIsolatedNode(ev.target)) return;
      const t = ev.target;
      const hitPulse = isPulseHostNode(t) ? t : cl(t, PULSE_HOST_SEL) || (isFn(ev.composedPath) ? ev.composedPath().find(isPulseHostNode) : null);
      if (hitPulse) {
        try { W.__agPrismTelemetry?.setActiveBar?.(hitPulse); } catch {}
        try { (pulseBridgeInst || W.__agCsPulseBridgeInst)?.setActiveHost?.(hitPulse); } catch {}
        ST(() => { if (!destroyed) syncContextCardOpenNotify(); }, 28);
      } else if (wasContextCardOpen) {
        ST(() => { if (!destroyed) syncContextCardOpenNotify(); }, 28);
      }
      if (cl(t, '[data-testid="thinking-collapsible-trigger"]') && getThoughtTranslateMode() !== 'off') {
        ST(() => { if (!destroyed) try { W.__agPrismThought?.scan?.(); } catch {} }, 25);
      }
      const sendBtn = cl(t, '[data-testid="input-send-button"], [data-testid="send-button"]');
      if (sendBtn && !sendBtn.disabled) {
        trackActivePaneFromTarget(sendBtn, false);
        if (cl(sendBtn, '.agy-home')) streamChoreoCtl.triggerHomeLiftoffRippleBurst();
        if (ga(sendBtn, A_IC) === 'arrow-up-launch' && isMotionStandardOrUltra()) { try { motionEngine?.triggerIcon?.(sendBtn, 'launch'); } catch {} }
        convAuraCtl.triggerStart(findConvForTarget(sendBtn));
        dispatchComposerSubmit(sendBtn);
      }
      const copyBtn = cl(t, `[${A_IC}="copy-check"]`) || cl(t, 'pre button, button[aria-label*="Copy" i], button[aria-label*="复制"]');
      if (copyBtn && !copyBtn.disabled && !isThoughtIsolatedNode(copyBtn)) {
        if (ga(copyBtn, A_IC) === 'copy-check' && !motionReduced() && isFn(motionEngine?.triggerIcon)) {
          try { motionEngine.triggerIcon(copyBtn, 'check', { revertAfterMs: 1600 }); } catch {}
        }
        notifyMascot('code-copied');
      }
      const navTurn = cl(t, '[data-testid="conversation-navigator-turn"], [data-testid="conversation-navigator-group"]');
      if (navTurn) streamChoreoCtl.triggerHeroESonar(navTurn);
      const grpBtn = cl(t, '[role="dialog"] [role="group"] button');
      if (grpBtn && !ha(grpBtn, 'data-ag-cs-key') && !handledGroupClicks.has(ev)) {
        handledGroupClicks.add(ev);
        const grp = cl(grpBtn, '[role="group"]'), gp = streamChoreoCtl.heroState.lastGroupPress;
        if (gp && gp.group === grp && gp.prevBtn && gp.prevBtn !== grpBtn) runSettingsGroupGlide(grp, gp.prevBtn, grpBtn, gp.prevRect);
      }
      if (cl(t, '[data-testid="worked-for-collapsible"]') && cfg.composerRestyle !== false) streamChoreoCtl.scheduleWorkedForClickSync();
    } catch {}
  };

  const onWinFocusIn = (ev) => {
    try {
      if (destroyed) return;
      trackActivePaneFromTarget(ev?.target, true);
    } catch {}
  };

  const onDocPointerDown = (ev) => {
    try {
      wakeWinBlur();
      const t = ev?.target;
      if (t?.closest) {
        trackActivePaneFromTarget(t, true);
        const sbRow = cl(t, '[data-testid="conversation-row-sidebar"]');
        if (sbRow) streamChoreoCtl.lockSidebarRowRunningOnPointerDown?.(sbRow);
        if (isSplitResizeHandle(t)) {
          splitDragActive = true;
          const h = de();
          if (h && ga(h, RESIZE_ATTR) !== '1') runGuardedMut(() => sa(h, RESIZE_ATTR, '1'));
          if (resizeEndTm) CT(resizeEndTm);
          resizeEndTm = ST(() => finishResizing(true), 10000);
        }
        if (isMotionStandardOrUltra()) {
          if (!cl(t, '[role="dialog"]')) {
            const triggerEl = cl(t, 'button, [role="button"], [data-testid]'), hasXY = Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY);
            if (triggerEl || hasXY) streamChoreoCtl.heroState.lastTriggerOrigin = { el: triggerEl || null, x: hasXY ? ev.clientX : NaN, y: hasXY ? ev.clientY : NaN, at: performance.now() };
          } else if (!cl(t, '#' + SETTINGS_SEC_ID)) {
            const grp = cl(t, '[role="dialog"] [role="group"]');
            if (grp?.children) {
              const prevBtn = AF(grp.children).find((s) => ga(s, 'aria-pressed') === 'true' || ha(s, 'data-pressed') || ga(s, 'aria-checked') === 'true' || ga(s, 'data-state') === 'on');
              streamChoreoCtl.heroState.lastGroupPress = { group: grp, prevBtn: prevBtn || null, prevRect: rc(prevBtn) };
            }
          }
        }
      }
      notifyMascot('activity', {});
      if (cfg.smoothCaret !== false) smoothCaretCtl.queue(false);
    } catch {}
  };

  const MODIFIER_ONLY_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);

  const onDocCaretEvent = (ev) => {
    try {
      const type = ev?.type || '';
      if (type === 'scroll' && ev?.target !== D && !ev?.target?.contains?.(D.activeElement)) return;
      if (type === 'focusin') trackActivePaneFromTarget(ev?.target, true);
      if ((type === 'keydown' || type === 'keyup') && ev?.key && MODIFIER_ONLY_KEYS.has(ev.key)) return;
      if (type === 'scroll' || type === 'selectionchange' || type === 'keydown' || type === 'keyup') {
        const ae = D.activeElement;
        if (!cl(ae, S_IB)) return;
        if (type === 'scroll') {
          const st = ev?.target;
          if (st && st !== ae && !ae.contains?.(st) && (st === D || st === de() || st === D.body || tidOf(st) === 'autoscroll-viewport' || !st.contains?.(ae))) return;
        }
      }
      const isTyping = type === 'input' || type === 'keyup' || type === 'compositionupdate' || type === 'compositionend';
      const immediate = type === 'focusin' || type === 'mouseup' || type === 'transitionend';
      smoothCaretCtl.queue(isTyping, immediate, type === 'focusin', type === 'scroll');
      if (type === 'input' && cl(ev?.target, S_IB)) {
        try { msRig?.onUserType?.((cl(ev.target, '[contenteditable="true"]') || ev.target)?.[K_TC] || ''); } catch {}
      }
    } catch {}
  };

  const onDocTransitionEnd = (ev) => {
    try {
      if (ev?.target?.id === 'ag-prism-periodic-picker-root' && ev.propertyName === 'height') prismRimCtl.markDirty();
      if (cfg.smoothCaret !== false && cl(ev?.target, S_IB)) smoothCaretCtl.queue(false, true, false);
    } catch {}
  };

  const ATTR_OBSERVED_TIDS = new Set([
    'conversation-view', 'conversation-row-sidebar', 'worked-for-collapsible', 'thinking-collapsible-trigger',
    'changed-files-card-header', T_RP, T_TK, T_SQ, T_QM, 'step-plan', 'step-plan-item', 'step-plan-chip', 'toggle-aux-sidebar', 'toggle-maximize-pane',
  ]);

  const observer = new MutationObserver((mutations) => {
    try {
      if (destroyed || internalDomMutating || streamChoreoCtl.isStreamMutating() || !mutations || mutations.length === 0) return;

      // 后台隐藏窗口挂起深扫：避免 Swarm 多窗口后台刷屏触发海量 querySelector，切回前台时由 visibilitychange 合并一次同步！
      if (D.hidden) {
        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          if (!isThoughtMutationRecord(m) && !isOwnPluginMutation(m)) {
            pendingHiddenFullSync = true;
            break;
          }
        }
        return;
      }

      let anyRelevant = false;
      let ctxCache = null;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];

        if (m.type === 'attributes') {
          if (m.attributeName === 'data-ag-prism-host-i18n') {
            dirtyFlags.g = anyRelevant = true;
            continue;
          }
          const tgt = m.target;
          if (tgt === D.body || tgt === de()) {
            if (m.attributeName === 'data-ag-pp-open') {
              prismRimCtl.markDirty();
              dirtyFlags.c = anyRelevant = true;
              continue;
            }
            if (/^data-(?:ag-prism-wallpaper|has-(?:drawer-)?browser-hole)$/.test(m.attributeName)) { dirtyFlags.r = anyRelevant = true; continue; }
            if (m.attributeName === 'data-ag-prism-mode') dirtyFlags.c = true;
            dirtyFlags.t = anyRelevant = true;
            continue;
          }
          if (/^data-has-(?:drawer-)?browser-hole$/.test(m.attributeName)) { dirtyFlags.r = anyRelevant = true; continue; }
          if (tidOf(tgt?.[K_PE]) === 'aux-pane-split') {
            let dualChanged = false;
            runGuardedMut(() => { dualChanged = axU(tgt[K_PE]); });
            if (dualChanged) dirtyFlags.a = anyRelevant = true;
            else if (splitDragActive && m.attributeName === 'style') bumpResizingPulse();
            continue;
          }
          if (m.attributeName === A_QA) {
            if (!isThoughtIsolatedNode(tgt) && !isHoverCardNode(tgt)) dirtyFlags.c = anyRelevant = true;
            continue;
          }
          const tid = tidOf(tgt);
          const isClrWrap = (m.attributeName === 'class' || m.attributeName === 'hidden') && (ha(tgt, A_TK) || ha(tgt, A_Q) || seenClrWraps.has(tgt));
          if (!ATTR_OBSERVED_TIDS.has(tid) && !isClrWrap) continue;
          if (isThoughtIsolatedNode(tgt) || isOwnPluginNode(tgt) || isHoverCardNode(tgt)) continue;
          if (isClrWrap && !ATTR_OBSERVED_TIDS.has(tid)) {
            dirtyFlags.c = anyRelevant = true;
            continue;
          }
          if (tid === 'conversation-view') {
            if (m.attributeName === 'data-cascade-id') dirtyFlags.r = dirtyFlags.c = anyRelevant = true;
          } else if (tid === 'conversation-row-sidebar') {
            if (m.attributeName === 'data-selected' && ga(tgt, 'data-selected') === 'true') {
              streamChoreoCtl.stampSidebarRowRunningImmediate?.(tgt);
            }
            dirtyFlags.s = anyRelevant = true;
          } else if (
            tid === 'worked-for-collapsible' ||
            tid === 'thinking-collapsible-trigger' ||
            tid === 'tool-group-collapsible' ||
            tid === 'progress-updates-collapsible' ||
            tid === 'subagent-group-collapsible' ||
            tid === 'changed-files-card-header'
          ) {
            if (m.attributeName === 'aria-expanded') {
              const kind = COLL_BODY_MAP[tid];
              const sib = findCollBodyForTrigger(tgt, kind);
              if (sib && kind) {
                runGuardedMut(() => {
                  setAttrIfChanged(sib, 'data-ag-coll-body', kind);
                  if (kind === 'thought') {
                    if (ga(tgt, 'aria-expanded') === 'true') setAttrIfChanged(sib, 'data-ag-coll-open', '1');
                    else if (ha(sib, 'data-ag-coll-open')) ra(sib, 'data-ag-coll-open');
                  }
                });
              }
            }
            dirtyFlags.l = anyRelevant = true;
            if (tid === 'thinking-collapsible-trigger') dirtyFlags.tk = true;
            else if (tid === 'changed-files-card-header') dirtyFlags.cf = true;
            dirtyCollapsibleTargets.add(tgt);
          } else if (tid === T_RP || tid === T_TK || tid === T_SQ || tid === T_QM) {
            dirtyFlags.c = anyRelevant = true;
          } else if (tid === 'step-plan' || tid === 'step-plan-item' || tid === 'step-plan-chip') {
            dirtyFlags.o = anyRelevant = true;
          } else if (tid === 'toggle-aux-sidebar' || tid === 'toggle-maximize-pane') {
            dirtyFlags.a = anyRelevant = true;
          }
          continue;
        }

        if (m.type === 'childList') {
          const tgt = m.target;
          if (tagU(tgt) === 'STYLE' && !tgt.id && ga(tgt, TS_A) !== '1') {
            dirtyTurboRoots.add(tgt);
            anyRelevant = true;
            continue;
          }
          if (dgWrapEl && tgt === dgWrapEl) {
            if (m.addedNodes && m.addedNodes.length > 0) {
              runGuardedMut(() => {
                for (let j = 0; j < m.addedNodes.length; j++) {
                  const n = m.addedNodes[j];
                  if (!isElementLike(n)) continue;
                  const row = tidOf(n) === 'conversation-row-sidebar' ? n : qs(n, '[data-testid="conversation-row-sidebar"]');
                  if (row) stampSidebarRowQuick(row);
                }
              });
            }
            continue;
          }
          let pCtx = null;
          if (isElementLike(tgt)) {
            if (!ctxCache) ctxCache = new Map();
            pCtx = ctxCache.get(tgt);
            if (!pCtx) {
              pCtx =
                isThoughtIsolatedNode(tgt) || isOwnPluginNode(tgt) || isHoverCardNode(tgt) || cl(tgt, '[contenteditable="true"], [data-lexical-editor="true"]')
                  ? { skip: true }
                  : {
                      skip: false,
                      inConv: !!(cl(tgt, '[data-testid="conversation-view"]')),
                      inComp: !!(cl(tgt, S_IB)),
                      inSide: !!(cl(tgt, 'aside')),
                      inDlg: !!(cl(tgt, '[role="dialog"]')),
                      inMdl: !!(cl(tgt, MODEL_PANEL_SEL)),
                    };
              ctxCache.set(tgt, pCtx);
            }
            if (pCtx.skip) continue;
            if (tidOf(tgt) === 'aux-pane-split') dirtyFlags.a = anyRelevant = true;
          }
          const inComposerBox = !!(pCtx && pCtx.inComp);
          const scanList = (list, isAdd) => {
            if (!list || !list.length) return;
            for (let j = 0; j < list.length; j++) {
              const node = list[j];
              if (!isElementLike(node) || isThoughtIsolatedNode(node) || isOwnPluginNode(node) || isHoverCardNode(node)) continue;
              if (isAdd && tidOf(node) === 'conversation-row-sidebar' && ga(node, 'data-selected') === 'true') {
                streamChoreoCtl.stampSidebarRowRunningImmediate?.(node);
              }
              classifyDirtySubtree(node, isAdd, pCtx);
              if (inComposerBox) dirtyFlags.c = true;
              anyRelevant = true;
            }
          };
          scanList(m.addedNodes, true);
          if (m.removedNodes && m.removedNodes.length > 0) {
            if (isElementLike(tgt) && ha(tgt, 'data-ag-cs-bg-cmd-wrap')) {
              dirtyFlags.m = anyRelevant = true;
              dirtyBgCmds.add(tgt);
            }
            scanList(m.removedNodes, false);
          }
        }
      }

      if (anyRelevant && (O.values(dirtyFlags).some(Boolean) || dirtyTurboRoots.size > 0)) {
        if (dirtyFlags.r || dirtyFlags.o) {
          try { hostEnhancerCtl.syncOverviewChatCenter?.(); } catch {}
        }
        if (dirtyFlags.r) {
          runGuardedMut(() => stampCollapsibleBodies(D));
        }
        scheduleSync();
      }
    } catch {}
  });
  mainObserver = observer;

  // Strict test contract: NEVER register 'click' or 'mousedown' on D!
  const CAP_PASSIVE = { capture: true, passive: true };
  const CARET_LISTENERS = 'keyup:1|mouseup:0|input:1|selectionchange:1|focusin:0|focusout:0|scroll:0|compositionupdate:1|compositionend:1'.split('|');
  const DOC_LISTENERS = [
    ['pointerdown', onDocPointerDown, CAP_PASSIVE],
    ['transitionend', onDocTransitionEnd, CAP_PASSIVE],
    ['visibilitychange', onDocVisibilityChange, true],
  ];
  let caretListenersBound = false;
  const syncCaretListeners = (enabled) => {
    const want = !!(enabled && !destroyed && lifecycleStarted);
    if (want === caretListenersBound) return;
    caretListenersBound = want;
    const fn = want ? 'addEventListener' : 'removeEventListener';
    for (const s of CARET_LISTENERS) { const [ev, cap] = s.split(':'); try { D[fn](ev, onDocCaretEvent, cap === '1' ? true : CAP_PASSIVE); } catch {} }
    if (!want && !destroyed) smoothCaretCtl.teardown();
  };

  const WIN_LISTENERS = [
    ['pointermove', onWinPointerMove, CAP_PASSIVE],
    ['pointerup', onWinPointerUp, { passive: true }],
    ['pointercancel', onWinPointerUp, { passive: true }],
    ['focusin', onWinFocusIn, CAP_PASSIVE],
    ['resize', onWinResize, { passive: true }],
    ['keydown', onWinKeyDown, true],
    ['click', onWinClick, true],
    ['storage', onWinStorage, false],
    ['blur', onWinBlur, false],
    ['focus', clearWinBlur, false],
  ];

  let pollTimer = null;
  let coreTornDown = false;
  const teardownCore = () => {
    if (coreTornDown) return;
    coreTornDown = destroyed = true;
    activePaneCard = activeConvView = lastNotifiedPaneCard = lastNotifiedConvView = null;
    latestPaneModelMap.clear();
    const safe = (fn) => { try { fn?.(); } catch {} };
    cancelScheduledSync();
    streamChoreoCtl.clearTransientTimers();
    for (const s of [dirtyAddedRoots, dirtyCollapsibleTargets, dirtyBgCmds, dirtyTurboRoots]) s.clear();
    if (modelLockRetryTm) { CT(modelLockRetryTm); modelLockRetryTm = 0; }
    clearWinBlur();
    finishResizing(false);
    unmountCrab();
    msLastHostSleep = false;
    if (crabRemoveAttrTimer) { CT(crabRemoveAttrTimer); crabRemoveAttrTimer = 0; }
    for (const t of pulseHealTimers) CT(t);
    pulseHealTimers.clear();
    syncMotionOffStyle(false);
    streamChoreoCtl.disconnectStreamObserver();
    if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
    cancelHostEnhancerSync();
    resetEnhancerDirty();
    if (storeDebounce) { CT(storeDebounce); storeDebounce = null; }
    safe(clearSidebarDateGroups);
    safe(() => smoothCaretCtl.teardown());
    safe(() => prismRimCtl.teardown());
    safe(() => imageLightboxCtl.destroy());
    safe(() => rippleCtl.unmount());
    safe(() => convAuraCtl.unmount());
    safe(storeUnsub); storeUnsub = null;
    safe(() => observer.disconnect());
    safe(() => { axO?.disconnect?.(); axE?.removeAttribute?.(AX_A); });
    axO = axE = null;
    syncCaretListeners(false);
    for (const [ev, fn, opt] of DOC_LISTENERS) safe(() => D.removeEventListener(ev, fn, opt));
    if (isFn(W.removeEventListener)) for (const [ev, fn, opt] of WIN_LISTENERS) safe(() => W.removeEventListener(ev, fn, opt));
    safe(() => motionBinding?.unbind?.()); motionBinding = null;
    safe(() => pulseBridgeInst?.destroy?.()); pulseBridgeInst = null;
    safe(() => hostEnhancerCtl.destroy?.());
    modelGlyphCtl.teardownCrystalMount();
    if (Array.isArray(GT.__agCsCleanups)) {
      const idx = GT.__agCsCleanups.indexOf(teardownCore);
      if (idx >= 0) GT.__agCsCleanups.splice(idx, 1);
    }
  };

  GT.__agCsCleanups = Array.isArray(GT.__agCsCleanups) ? GT.__agCsCleanups : [];
  GT.__agCsCleanups.push(teardownCore);

  let activePollMs = 0;
  const restartPollTimer = () => {
    const nextMs = Math.max(5000, Number(cfg.pollIntervalMs || currentBaseConfig.pollIntervalMs) || 5000);
    if (pollTimer !== null && activePollMs === nextMs) return;
    if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
    activePollMs = nextMs;
    pollTimer = setInterval(() => {
      if (destroyed || D.hidden) return;
      const expectedThemeKey = `${getEffectivePalette()}|${getLightPreset()}|${isDarkTheme() ? 'd' : 'l'}|${getAccentTone()}|${getAmbientIntensitySetting()}|${getCornerStyle()}`;
      if (expectedThemeKey !== lastThemeKey || !ha(de(), 'data-ag-prism')) applyRootAttrs();
      if (cfg.sidebarRestyle !== false && dgLastStartToday > 0) {
        const now = new Date();
        const curStartToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        if (curStartToday !== dgLastStartToday) syncSidebarDateGroups(true);
      }
      if (cfg.homeLayout === 'studio') {
        if (homeStudioCtl.wasHero()) homeStudioCtl.scheduleUsageRollupRefresh(1800);
        else if (!getHomeStudioMod() && qs(D, '.agy-home')) requestHomeStudioChannelIfNeeded();
      }
    }, nextMs);
  };

  const imageLightboxCtl = (() => {
    const IMG_RE = /\.(png|jpe?g|webp|gif|bmp|svg)(?:$|[#?])/i;
    const MD_RE = /\.(md|markdown|txt)(?:$|[#?])/i;
    const MIME_MAP = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml' };
    const urlCache = new Map();
    let lbEl = null, mdEl = null, lbPrevFocus = null, mdPrevFocus = null, curItems = [], curIdx = 0, zoom = 1, panX = 0, panY = 0, pixelMode = false, dragging = false, dSX = 0, dSY = 0, dPX = 0, dPY = 0, installed = false;

    const getMime = (s) => {
      const m = String(s || '').match(IMG_RE);
      return m ? (MIME_MAP[m[1].toLowerCase()] || 'image/png') : 'image/png';
    };
    const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
    const pushUniq = (arr, v) => { if (v && !arr.includes(v)) arr.push(v); };
    const pathToUris = (rawTitle, fiberUri) => {
      const out = [];
      if (fiberUri) pushUniq(out, String(fiberUri));
      if (rawTitle) {
        const rawStr = String(rawTitle);
        if (/^file:\/\//i.test(rawStr)) {
          const noFrag = rawStr.split(/[?#]/)[0];
          pushUniq(out, noFrag);
          const authM = /^file:\/\/([^/]+)(\/.*)?$/i.exec(noFrag);
          if (authM && !/^[a-zA-Z]:$/.test(authM[1])) {
            const host = authM[1];
            const rest = safeDecode(authM[2] || '').replace(/\\/g, '/').replace(/^\/+/, '');
            pushUniq(out, 'file://' + host + (rest ? '/' + encodeURI(rest).replace(/#/g, '%23') : ''));
            pushUniq(out, 'file://' + host + (rest ? '/' + rest : ''));
          } else {
            const clean = safeDecode(noFrag.replace(/^file:\/\//i, '')).replace(/\\/g, '/').replace(/^\/+/, '');
            pushUniq(out, 'file:///' + encodeURI(clean).replace(/:/g, '%3A').replace(/#/g, '%23'));
            pushUniq(out, 'file:///' + clean);
          }
        } else if (/^\\\\/.test(rawStr)) {
          const unc = rawStr.replace(/^\\+/, '').replace(/\\/g, '/');
          const sl = unc.indexOf('/');
          const host = sl >= 0 ? unc.slice(0, sl) : unc;
          const rest = sl >= 0 ? unc.slice(sl + 1).replace(/^\/+/, '') : '';
          pushUniq(out, 'file://' + host + (rest ? '/' + encodeURI(rest).replace(/#/g, '%23') : ''));
          pushUniq(out, 'file://' + host + (rest ? '/' + rest.replace(/#/g, '%23') : ''));
        } else {
          const clean = rawStr.replace(/\\/g, '/').replace(/^\/+/, '');
          pushUniq(out, 'file:///' + encodeURI(clean).replace(/:/g, '%3A').replace(/#/g, '%23'));
          pushUniq(out, 'file:///' + clean.replace(/#/g, '%23'));
        }
      }
      return out;
    };
    const resolveRelFile = (rawSrc, baseUri) => {
      const s = String(rawSrc || '').trim();
      if (!s) return { path: '', uri: '' };
      if (/^file:\/\//i.test(s)) {
        const noFrag = s.split(/[?#]/)[0];
        const clean = /^file:\/\/\/[a-zA-Z]:/i.test(noFrag)
          ? safeDecode(noFrag.replace(/^file:\/\/\//i, ''))
          : /^file:\/\/[^/]/i.test(noFrag)
          ? '\\\\' + safeDecode(noFrag.replace(/^file:\/\//i, '')).replace(/\//g, '\\')
          : safeDecode(noFrag.replace(/^file:\/\//i, ''));
        return { path: clean, uri: noFrag };
      }
      if (/^(?:[a-zA-Z]:[\\/]|\/|\\\\)/.test(s)) {
        return { path: s, uri: '' };
      }
      if (baseUri && /^file:\/\//i.test(baseUri)) {
        try {
          const normBase = baseUri.replace(/%3A/gi, ':');
          const relPart = s.split(/[?#]/)[0].replace(/\\/g, '/');
          const resolved = new URL(relPart, normBase).href;
          const clean = /^file:\/\/\/[a-zA-Z]:/i.test(resolved)
            ? safeDecode(resolved.replace(/^file:\/\/\//i, ''))
            : /^file:\/\/[^/]/i.test(resolved)
            ? '\\\\' + safeDecode(resolved.replace(/^file:\/\//i, '')).replace(/\//g, '\\')
            : safeDecode(resolved.replace(/^file:\/\//i, ''));
          return { path: clean, uri: resolved };
        } catch {}
      }
      return { path: safeDecode(s), uri: '' };
    };
    const inspectPillFiber = (btn) => {
      let fileUri = '', readProv = null;
      const walk = (node, checkChildren) => {
        if (!node) return;
        try {
          const fk = Object.keys(node).find((k) => k.startsWith('__reactFiber'));
          let f = fk ? node[fk] : null;
          if (checkChildren && f) {
            const q = [f];
            for (let n = 0; n < 30 && q.length && !fileUri; n++) {
              const c = q.shift();
              const mp = c?.memoizedProps;
              if (mp && (mp.fileUri || mp.uri)) { fileUri = String(mp.fileUri || mp.uri); break; }
              if (c?.child) q.push(c.child);
              if (c?.sibling) q.push(c.sibling);
            }
          }
          for (let i = 0; i < 420 && f; i++) {
            const mp = f.memoizedProps;
            if (mp && !fileUri && (mp.fileUri || mp.uri)) fileUri = String(mp.fileUri || mp.uri);
            if (mp && mp.value && typeof mp.value === 'object' && typeof mp.value.readFile === 'function' && !readProv) {
              readProv = mp.value;
            }
            if (fileUri && readProv) break;
            f = f.return;
          }
        } catch {}
      };
      walk(btn, true);
      if (!readProv) walk(qs(D, '[data-testid="conversation-view"]') || D.body?.firstElementChild, false);
      return { fileUri, readProv };
    };
    const readFileBytes = async (el, rawPath, fiberUri, ignoreElUri = false) => {
      const { fileUri, readProv } = inspectPillFiber(el);
      if (!readProv) throw new Error('File reader unavailable');
      const uris = pathToUris(rawPath, fiberUri || (ignoreElUri ? '' : fileUri));
      let bytes = null, resolvedUri = '', lastErr = null;
      for (const uri of uris) {
        try {
          const res = await readProv.readFile({ uri });
          const raw = res && res.content !== undefined ? res.content : res;
          if (typeof raw === 'string') return { bytes: new TextEncoder().encode(raw), uri };
          if (raw && (raw.byteLength || raw.length)) { bytes = raw; resolvedUri = uri; break; }
        } catch (err) { lastErr = err; }
      }
      if (!bytes) throw (lastErr || new Error('Could not read file'));
      return { bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), uri: resolvedUri };
    };
    const isBlobActiveInUi = (u) => {
      if (!u) return false;
      if (lbEl && qs(lbEl, '.ag-prism-lb-img')?.src === u) return true;
      if (mdEl) {
        for (const im of qa(mdEl, 'img[data-ag-md-img]')) if (im.src === u) return true;
      }
      return false;
    };
    const loadImageFromPath = async (el, rawPath, fiberUri, ignoreElUri = false) => {
      const cacheKey = fiberUri || rawPath;
      if (urlCache.has(cacheKey)) return urlCache.get(cacheKey);
      const { bytes: u8 } = await readFileBytes(el, rawPath, fiberUri, ignoreElUri);
      const blobUrl = URL.createObjectURL(new Blob([u8], { type: getMime(rawPath || fiberUri) }));
      if (urlCache.size >= 32) {
        for (const [k, u] of urlCache.entries()) {
          if (isBlobActiveInUi(u)) continue;
          try { URL.revokeObjectURL(u); } catch {}
          urlCache.delete(k);
          break;
        }
      }
      urlCache.set(cacheKey, blobUrl);
      return blobUrl;
    };
    const loadItemUrl = async (item) => {
      if (item.directSrc) return item.directSrc;
      return loadImageFromPath(item.el, item.title || item.name, item.fileUri, !!item.ignoreElUri);
    };
    const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const isSafeMdHref = (cleanHref) =>
      Boolean(cleanHref) &&
      !/[\x00-\x1f]/.test(cleanHref) &&
      (!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(cleanHref) || /^(?:https?:|mailto:|file:|[a-zA-Z]:[\\/])/i.test(cleanHref));
    const SAFE_IMG_DATA_RE = /^data:image\/(?:png|jpe?g|webp|gif|bmp);base64,[A-Za-z0-9+/=\s]+$/i;
    const renderInlineMd = (raw) => {
      let s = escHtml(String(raw || '').replace(/\x00/g, ''));
      const codes = [];
      const stash = (html) => { codes.push(html); return `\x00C${codes.length - 1}\x00`; };
      s = s.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${c}</code>`));
      s = s.replace(/!\[([^\]]*)\]\(((?:[^()\s]+|\([^()\s]*\))+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, src) => stash(`<img data-ag-md-img="${src.trim()}" alt="${alt}" />`));
      s = s.replace(/\[([^\]]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, txt, href) => {
        const cleanHref = href.trim();
        if (!isSafeMdHref(cleanHref)) return txt;
        return stash(`<a href="#" data-ag-md-link="${cleanHref}" rel="noopener noreferrer">${txt}</a>`);
      });
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
      s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
      s = s.replace(/(^|[^\*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
      for (let pass = 0; pass < 3 && s.includes('\x00C'); pass++) {
        s = s.replace(/\x00C(\d+)\x00/g, (_, i) => codes[Number(i)] || '');
      }
      return s;
    };
    const renderMarkdownHtml = (md) => {
      const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
      const out = [];
      let i = 0;
      while (i < lines.length) {
        const ln = lines[i];
        if (/^\s*```/.test(ln)) {
          const buf = [];
          i++;
          while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
          i++;
          out.push(`<pre><code>${escHtml(buf.join('\n'))}</code></pre>`);
          continue;
        }
        if (/^\s*<!--.*-->\s*$/.test(ln)) { i++; continue; }
        const hm = ln.match(/^(#{1,4})\s+(.+)$/);
        if (hm) { const lv = hm[1].length; out.push(`<h${lv}>${renderInlineMd(hm[2].trim())}</h${lv}>`); i++; continue; }
        if (/^\s*(?:---|\*\*\*|___)\s*$/.test(ln)) { out.push('<hr/>'); i++; continue; }
        if (/^\s*>\s?/.test(ln)) {
          const bq = [];
          while (i < lines.length && /^\s*>\s?/.test(lines[i])) { bq.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
          let alert = '';
          const am = bq[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
          if (am) { alert = am[1].toUpperCase(); bq[0] = am[2] ? `**${alert}:** ${am[2]}` : `**${alert}**`; }
          out.push(`<blockquote${alert ? ` data-alert="${alert}"` : ''}>${bq.map((x) => `<p>${renderInlineMd(x)}</p>`).join('')}</blockquote>`);
          continue;
        }
        if (/^\s*\|/.test(ln) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|/.test(lines[i + 1])) {
          const splitRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
          const hdr = splitRow(ln);
          i += 2;
          const rows = [];
          while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(splitRow(lines[i])); i++; }
          out.push(`<table><thead><tr>${hdr.map((c) => `<th>${renderInlineMd(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${renderInlineMd(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
          continue;
        }
        if (/^\s*[-*+]\s+/.test(ln)) {
          const lis = [];
          while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
            let item = lines[i].replace(/^\s*[-*+]\s+/, '');
            item = item.replace(/^\[([ xX])\]\s+/, (_, c) => (c === ' ' ? '☐ ' : '☑ '));
            lis.push(`<li>${renderInlineMd(item)}</li>`);
            i++;
          }
          out.push(`<ul>${lis.join('')}</ul>`);
          continue;
        }
        if (/^\s*\d+\.\s+/.test(ln)) {
          const lis = [];
          while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
            lis.push(`<li>${renderInlineMd(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
            i++;
          }
          out.push(`<ol>${lis.join('')}</ol>`);
          continue;
        }
        if (!ln.trim()) { i++; continue; }
        const pBuf = [];
        while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*```|\s*>|\s*[-*+]\s|\s*\d+\.\s|\s*(?:---|\*\*\*|___)\s*$|\s*\|)/.test(lines[i])) {
          pBuf.push(lines[i]);
          i++;
        }
        out.push(`<p>${renderInlineMd(pBuf.join(' '))}</p>`);
      }
      return out.join('');
    };
    const mkLbSvg = (size, viewBox, strokeW, d, lineJoin) => {
      if (typeof D.createElementNS !== 'function') return null;
      const svg = D.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', viewBox);
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', String(strokeW));
      svg.setAttribute('stroke-linecap', 'round');
      if (lineJoin) svg.setAttribute('stroke-linejoin', lineJoin);
      svg.setAttribute('aria-hidden', 'true');
      const p = D.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
      return svg;
    };
    const mkCloseIcon = () => mkLbSvg(12, '0 0 12 12', '1.7', 'M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5');
    const mkChevronIcon = (dir) => mkLbSvg(16, '0 0 16 16', '1.8', dir === 'prev' ? 'M10 3.5 5.5 8 10 12.5' : 'M6 3.5 10.5 8 6 12.5', 'round');
    const restoreModalFocus = (el) => {
      if (el && el.isConnected && isFn(el.focus)) {
        try { el.focus({ preventScroll: true }); } catch {}
      }
    };
    const syncLbRootAttr = () => {
      const root = de();
      if (!root) return;
      if (lbEl || mdEl) sa(root, 'data-ag-lb-open', '1');
      else if (ha(root, 'data-ag-lb-open')) ra(root, 'data-ag-lb-open');
    };
    const closeMd = (restoreFocus = true) => {
      if (!mdEl) return;
      const prev = mdPrevFocus;
      mdPrevFocus = null;
      mdEl.remove();
      mdEl = null;
      syncLbRootAttr();
      if (restoreFocus) restoreModalFocus(prev);
    };
    const replaceImgWithErr = (im, rawSrc) => {
      if (!im || !im.isConnected) return;
      const errEl = D.createElement('span');
      errEl.className = 'ag-prism-md-img-err';
      errEl.textContent = im.alt || rawSrc || 'Image';
      im.replaceWith(errEl);
    };
    const openMarkdown = async (el, title, rawPath, fiberUri, hideSide = false) => {
      const existingPrev = mdPrevFocus;
      closeMd(false);
      mdPrevFocus = existingPrev || (D.activeElement && D.activeElement !== D.body ? D.activeElement : null);
      const wrap = D.createElement('div');
      wrap.id = 'ag-prism-md-modal';
      wrap.className = 'ag-prism-lightbox';
      wrap.tabIndex = -1;
      wrap.setAttribute('data-ag-owned', '1');
      wrap.setAttribute('data-ag-no-i18n', '');
      const scrim = D.createElement('div');
      scrim.className = 'ag-prism-lb-scrim';
      const card = D.createElement('div');
      card.className = 'ag-prism-md-card';
      const head = D.createElement('div');
      head.className = 'ag-prism-md-head';
      const titleEl = D.createElement('span');
      titleEl.className = 'ag-prism-md-title';
      titleEl.textContent = title || 'Document';
      const mkBtn = (txt, act, tip) => {
        const b = D.createElement('button');
        b.type = 'button';
        b.className = 'ag-prism-lb-btn';
        if (txt) b.textContent = txt;
        b.setAttribute('data-md-act', act);
        if (tip) b.title = tip;
        return b;
      };
      const copyBtn = mkBtn('Copy', 'copy', 'Copy markdown');
      const sideBtn = mkBtn('Side', 'side', 'Open in side panel');
      if (hideSide) sideBtn.style.display = 'none';
      const closeIcon = mkCloseIcon();
      const closeBtn = mkBtn(closeIcon ? '' : '✕', 'close', 'Close (Esc)');
      closeBtn.setAttribute('aria-label', 'Close');
      if (closeIcon) closeBtn.appendChild(closeIcon);
      head.append(titleEl, copyBtn, sideBtn, closeBtn);
      const body = D.createElement('div');
      body.className = 'ag-prism-md-body';
      body.textContent = 'Loading…';
      card.append(head, body);
      wrap.append(scrim, card);
      let rawText = '', resolvedMdUri = fiberUri || '';
      scrim.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
      }, { passive: false });
      wrap.addEventListener('click', (ev) => {
        const actBtn = ev.target?.closest?.('[data-md-act]');
        if (actBtn) {
          ev.stopPropagation();
          const act = actBtn.getAttribute('data-md-act');
          if (act === 'close') closeMd();
          else if (act === 'copy' && rawText) {
            try { W.navigator?.clipboard?.writeText?.(rawText); actBtn.textContent = 'Copied'; setTimeout(() => { if (!destroyed && actBtn.isConnected) actBtn.textContent = 'Copy'; }, 1200); } catch {}
          } else if (act === 'side') {
            closeMd(false);
            if (el && el.isConnected) {
              el.__agLbBypass = true;
              try { el.click(); } finally { el.__agLbBypass = false; }
            }
          }
          return;
        }
        const imgEl = ev.target?.closest?.('img[data-ag-md-img]');
        if (imgEl && imgEl.src) {
          ev.stopPropagation();
          const allImgs = AF(qa(body, 'img[data-ag-md-img]')).filter((x) => x.src);
          const list = allImgs.map((x) => ({ directSrc: x.src, hideSide: true, name: x.alt || (x.getAttribute('data-ag-md-img') || '').split(/[\\/]/).pop() || 'Image' }));
          const idx = Math.max(0, allImgs.indexOf(imgEl));
          open(list, idx);
          return;
        }
        const link = ev.target?.closest?.('a[data-ag-md-link]');
        if (link) {
          ev.preventDefault();
          ev.stopPropagation();
          const href = link.getAttribute('data-ag-md-link') || '';
          if (/^(?:https?:|mailto:)/i.test(href)) {
            try { W.open(href, '_blank', 'noopener,noreferrer'); } catch {}
            return;
          }
          const rel = resolveRelFile(href, resolvedMdUri);
          if (IMG_RE.test(href)) {
            open([{ el, title: rel.path, fileUri: rel.uri, ignoreElUri: true, hideSide: true, name: link.textContent || href.split(/[\\/]/).pop() || 'Image' }], 0);
            return;
          }
          if (MD_RE.test(href)) {
            openMarkdown(el, link.textContent || href.split(/[\\/]/).pop(), rel.path, rel.uri, true);
            return;
          }
          return;
        }
        if (ev.target === wrap || ev.target === scrim) closeMd();
      });
      D.body.appendChild(wrap);
      mdEl = wrap;
      syncLbRootAttr();
      try { wrap.focus({ preventScroll: true }); } catch {}
      requestAnimationFrame(() => wrap.classList.add('is-open'));
      try {
        const res = await readFileBytes(el, rawPath, fiberUri, hideSide);
        if (mdEl !== wrap) return;
        if (res.uri) resolvedMdUri = res.uri;
        rawText = new TextDecoder('utf-8').decode(res.bytes);
        body.innerHTML = renderMarkdownHtml(rawText);
        // Hydrate local & remote embedded images
        for (const im of AF(qa(body, 'img[data-ag-md-img]'))) {
          im.decoding = 'async';
          im.loading = 'lazy';
          const rawSrc = im.getAttribute('data-ag-md-img') || '';
          if (/^data:/i.test(rawSrc)) {
            if (SAFE_IMG_DATA_RE.test(rawSrc)) {
              im.onerror = () => replaceImgWithErr(im, rawSrc);
              im.src = rawSrc;
            } else {
              replaceImgWithErr(im, rawSrc);
            }
            continue;
          }
          if (/^https?:\/\//i.test(rawSrc)) {
            im.referrerPolicy = 'no-referrer';
            im.onload = () => { if (im.naturalWidth <= 256 && im.naturalHeight <= 256) im.setAttribute('data-pixel', '1'); };
            im.onerror = () => replaceImgWithErr(im, rawSrc);
            im.src = rawSrc;
            continue;
          }
          if (/^[a-z][a-z0-9+.-]*:/i.test(rawSrc) && !/^file:/i.test(rawSrc) && !/^[a-zA-Z]:[\\/]/.test(rawSrc)) {
            replaceImgWithErr(im, rawSrc);
            continue;
          }
          const rel = resolveRelFile(rawSrc, resolvedMdUri);
          loadImageFromPath(el, rel.path, rel.uri, true).then((blobUrl) => {
            if (!im.isConnected) return;
            im.onload = () => { if (im.naturalWidth <= 256 && im.naturalHeight <= 256) im.setAttribute('data-pixel', '1'); };
            im.onerror = () => replaceImgWithErr(im, rawSrc);
            im.src = blobUrl;
          }).catch(() => replaceImgWithErr(im, rawSrc));
        }
      } catch (err) {
        if (mdEl === wrap) body.textContent = String(err?.message || 'Failed to load markdown');
      }
    };
    let lbDragRaf = 0;
    const applyTransform = () => {
      if (!lbEl) return;
      const refs = lbEl.__refs || {};
      const img = refs.img || qs(lbEl, '.ag-prism-lb-img');
      const stage = refs.stage || qs(lbEl, '.ag-prism-lb-stage');
      const meta = refs.meta || qs(lbEl, '.ag-prism-lb-meta');
      const pxBtn = refs.pxBtn || qs(lbEl, '[data-lb-act="px"]');
      if (img) {
        img.style.transform = `translate3d(${panX.toFixed(1)}px,${panY.toFixed(1)}px,0) scale(${zoom.toFixed(3)})`;
        img.setAttribute('data-pixel', pixelMode ? '1' : '0');
        img.setAttribute('data-dragging', dragging ? '1' : '0');
      }
      if (stage) {
        stage.setAttribute('data-zoomed', zoom > 1.05 ? '1' : '0');
        stage.setAttribute('data-dragging', dragging ? '1' : '0');
      }
      if (pxBtn) pxBtn.setAttribute('data-active', pixelMode ? '1' : '0');
      if (meta) {
        if (img && img.naturalWidth) {
          const idxTxt = curItems.length > 1 ? ` · ${curIdx + 1}/${curItems.length}` : '';
          meta.textContent = `${img.naturalWidth}×${img.naturalHeight} · ${Math.round(zoom * 100)}%${idxTxt}`;
        }
        meta.style.display = meta.textContent ? '' : 'none';
      }
    };
    const resetView = () => { zoom = 1; panX = 0; panY = 0; applyTransform(); };
    const close = (restoreFocus = true) => {
      if (!lbEl) return;
      if (lbDragRaf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(lbDragRaf); lbDragRaf = 0; }
      const prev = lbPrevFocus;
      lbPrevFocus = null;
      lbEl.remove();
      lbEl = null;
      curItems = [];
      dragging = false;
      syncLbRootAttr();
      if (restoreFocus) restoreModalFocus(prev);
    };
    const showIndex = async (nextIdx) => {
      if (!lbEl || !curItems.length) return;
      curIdx = (nextIdx + curItems.length) % curItems.length;
      const item = curItems[curIdx];
      const nameEl = qs(lbEl, '.ag-prism-lb-name');
      const metaEl = qs(lbEl, '.ag-prism-lb-meta');
      const img = qs(lbEl, '.ag-prism-lb-img');
      const statusEl = qs(lbEl, '.ag-prism-lb-status');
      const sideBtn = qs(lbEl, '[data-lb-act="side"]');
      if (nameEl) nameEl.textContent = item.name || 'Image';
      if (metaEl) {
        metaEl.textContent = curItems.length > 1 ? `${curIdx + 1}/${curItems.length}` : '';
        metaEl.style.display = metaEl.textContent ? '' : 'none';
      }
      if (sideBtn) sideBtn.style.display = item.el && !item.directSrc && !item.hideSide ? '' : 'none';
      if (img) { img.onload = null; img.onerror = null; img.style.display = 'none'; img.src = ''; }
      if (statusEl) { statusEl.style.display = ''; statusEl.textContent = 'Loading…'; }
      zoom = 1; panX = 0; panY = 0;
      const loadGen = (lbEl.__gen = (lbEl.__gen || 0) + 1);
      try {
        const url = await loadItemUrl(item);
        if (!lbEl || lbEl.__gen !== loadGen) return;
        if (img) {
          img.onload = () => {
            if (!lbEl || lbEl.__gen !== loadGen) return;
            pixelMode = img.naturalWidth <= 256 && img.naturalHeight <= 256;
            if (statusEl) statusEl.style.display = 'none';
            img.style.display = '';
            applyTransform();
          };
          img.onerror = () => {
            if (!lbEl || lbEl.__gen !== loadGen) return;
            if (statusEl) { statusEl.style.display = ''; statusEl.textContent = 'Failed to render image'; }
          };
          img.src = url;
        }
      } catch (err) {
        if (!lbEl || lbEl.__gen !== loadGen) return;
        if (statusEl) { statusEl.style.display = ''; statusEl.textContent = String(err?.message || 'Failed to load image'); }
      }
    };
    const open = (items, startIdx) => {
      const existingPrev = lbPrevFocus;
      close(false);
      lbPrevFocus = existingPrev || (D.activeElement && D.activeElement !== D.body ? D.activeElement : null);
      curItems = items;
      curIdx = startIdx;
      const wrap = D.createElement('div');
      wrap.id = 'ag-prism-img-lightbox';
      wrap.className = 'ag-prism-lightbox';
      wrap.tabIndex = -1;
      wrap.setAttribute('data-ag-owned', '1');
      wrap.setAttribute('data-ag-no-i18n', '');
      const bar = D.createElement('div');
      bar.className = 'ag-prism-lb-bar';
      const mkBtn = (txt, act, title) => {
        const b = D.createElement('button');
        b.type = 'button';
        b.className = 'ag-prism-lb-btn';
        if (txt) b.textContent = txt;
        b.setAttribute('data-lb-act', act);
        if (title) b.title = title;
        return b;
      };
      const nameEl = D.createElement('span'); nameEl.className = 'ag-prism-lb-name';
      const metaEl = D.createElement('span'); metaEl.className = 'ag-prism-lb-meta';
      const pxBtnEl = mkBtn('Px', 'px', 'Pixelated rendering');
      const closeIcon = mkCloseIcon();
      const closeBtn = mkBtn(closeIcon ? '' : '✕', 'close', 'Close (Esc)');
      closeBtn.setAttribute('aria-label', 'Close');
      if (closeIcon) closeBtn.appendChild(closeIcon);
      bar.append(nameEl, metaEl, pxBtnEl, mkBtn('Fit', 'fit', 'Reset zoom'), mkBtn('Side', 'side', 'Open in side panel'), closeBtn);
      const stage = D.createElement('div');
      stage.className = 'ag-prism-lb-stage';
      const statusEl = D.createElement('div'); statusEl.className = 'ag-prism-lb-status';
      const img = D.createElement('img'); img.className = 'ag-prism-lb-img'; img.draggable = false; img.decoding = 'async';
      stage.append(statusEl, img);
      wrap.__refs = { img, stage, meta: metaEl, pxBtn: pxBtnEl };
      wrap.append(bar, stage);
      if (items.length > 1) {
        const mkNav = (dir, label, title, fb) => {
          const b = D.createElement('button');
          b.type = 'button';
          b.className = `ag-prism-lb-nav is-${dir}`;
          b.setAttribute('data-lb-act', dir);
          b.setAttribute('aria-label', label);
          b.title = title;
          const ic = mkChevronIcon(dir);
          if (ic) b.appendChild(ic);
          else b.textContent = fb;
          return b;
        };
        wrap.append(mkNav('prev', 'Previous image', 'Previous (←)', '‹'), mkNav('next', 'Next image', 'Next (→)', '›'));
      }
      wrap.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
      }, { passive: false });
      wrap.addEventListener('click', (ev) => {
        const btn = ev.target?.closest?.('[data-lb-act]');
        if (btn) {
          ev.stopPropagation();
          const act = btn.getAttribute('data-lb-act');
          if (act === 'close') close();
          else if (act === 'fit') resetView();
          else if (act === 'px') { pixelMode = !pixelMode; applyTransform(); }
          else if (act === 'prev') showIndex(curIdx - 1);
          else if (act === 'next') showIndex(curIdx + 1);
          else if (act === 'side') {
            const orig = curItems[curIdx]?.el;
            close(false);
            if (orig && orig.isConnected) {
              orig.__agLbBypass = true;
              try { orig.click(); } finally { orig.__agLbBypass = false; }
            }
          }
          return;
        }
        if (ev.target === wrap || ev.target === stage) close();
      });
      stage.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
        zoom = Math.max(0.25, Math.min(12, zoom * factor));
        if (zoom <= 1.05) { panX = 0; panY = 0; }
        applyTransform();
      }, { passive: false });
      img.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        if (zoom > 1.05) { resetView(); }
        else { zoom = pixelMode ? 4 : 2.25; panX = 0; panY = 0; applyTransform(); }
      });
      img.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || zoom <= 1.05) return;
        ev.preventDefault();
        dragging = true; dSX = ev.clientX; dSY = ev.clientY; dPX = panX; dPY = panY;
        try { img.setPointerCapture(ev.pointerId); } catch {}
        applyTransform();
      });
      img.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        panX = dPX + (ev.clientX - dSX);
        panY = dPY + (ev.clientY - dSY);
        if (!lbDragRaf && typeof requestAnimationFrame === 'function') {
          lbDragRaf = requestAnimationFrame(() => { lbDragRaf = 0; applyTransform(); });
        } else if (typeof requestAnimationFrame !== 'function') {
          applyTransform();
        }
      });
      const endDrag = () => { if (!dragging) return; dragging = false; applyTransform(); };
      img.addEventListener('pointerup', endDrag);
      img.addEventListener('pointercancel', endDrag);
      D.body.appendChild(wrap);
      lbEl = wrap;
      syncLbRootAttr();
      try { wrap.focus({ preventScroll: true }); } catch {}
      requestAnimationFrame(() => wrap.classList.add('is-open'));
      showIndex(startIdx);
    };
    const onDocClick = (ev) => {
      if (destroyed || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      if (ev.target?.closest?.('#ag-prism-img-lightbox, #ag-prism-md-modal, [data-ag-diff-chip="1"]')) return;
      const artCard = ev.target?.closest?.('[data-testid="artifact-card"]');
      if (artCard && !artCard.__agLbBypass && !ev.target?.closest?.('button, a')) {
        const { fileUri } = inspectPillFiber(artCard);
        if (fileUri && (MD_RE.test(fileUri) || IMG_RE.test(fileUri))) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation?.();
          const hdr = qs(artCard, '[data-testid="artifact-card-header"] > :first-child');
          const lbl = (hdr?.textContent || '').trim() || fileUri.split(/[\\/]/).pop() || 'Artifact';
          if (IMG_RE.test(fileUri)) open([{ el: artCard, title: fileUri, fileUri, name: lbl }], 0);
          else openMarkdown(artCard, lbl, fileUri, fileUri);
          return;
        }
      }
      const pill = ev.target?.closest?.('button.inline-pill, a[href^="file://"]');
      if (!pill || pill.__agLbBypass) return;
      const title = pill.getAttribute('title') || pill.getAttribute('href') || '';
      const name = (pill.textContent || '').trim();
      if (MD_RE.test(title) || MD_RE.test(name)) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        openMarkdown(pill, name || title.split(/[\\/]/).pop() || 'Markdown', title, title.startsWith('file://') ? title : '');
        return;
      }
      if (!IMG_RE.test(title) && !IMG_RE.test(name)) return;
      const scope = pill.closest('[data-testid="planner-response-text"], [data-testid="agent-response"], [data-testid="autoscroll-viewport"]') || D;
      const siblings = AF(qa(scope, 'button.inline-pill, a[href^="file://"]')).filter((b) => {
        if (b.closest?.('[data-ag-diff-chip="1"]')) return false;
        const t = b.getAttribute('title') || b.getAttribute('href') || '';
        const n = (b.textContent || '').trim();
        return IMG_RE.test(t) || IMG_RE.test(n);
      });
      const items = (siblings.length ? siblings : [pill]).map((el) => {
        const rawT = el.getAttribute('title') || '';
        const rawH = el.getAttribute('href') || '';
        return {
          el,
          title: rawT,
          fileUri: rawH.startsWith('file://') ? rawH : '',
          name: (el.textContent || '').trim() || (rawT || rawH).split(/[\\/]/).pop() || 'Image',
        };
      });
      const idx = Math.max(0, items.findIndex((it) => it.el === pill));
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      open(items, idx);
    };
    const onKeyDown = (ev) => {
      if (lbEl) {
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation?.(); close(); }
        else if (ev.key === 'ArrowLeft' && curItems.length > 1) { ev.preventDefault(); ev.stopPropagation(); showIndex(curIdx - 1); }
        else if (ev.key === 'ArrowRight' && curItems.length > 1) { ev.preventDefault(); ev.stopPropagation(); showIndex(curIdx + 1); }
        else if (ev.key === '0') { ev.preventDefault(); ev.stopPropagation(); resetView(); }
        return;
      }
      if (mdEl && ev.key === 'Escape') {
        ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation?.(); closeMd();
      }
    };
    return {
      install() {
        if (installed) return;
        installed = true;
        if (isFn(W.addEventListener)) {
          W.addEventListener('click', onDocClick, true);
          W.addEventListener('keydown', onKeyDown, true);
        }
      },
      destroy() {
        if (installed) {
          installed = false;
          if (isFn(W.removeEventListener)) {
            W.removeEventListener('click', onDocClick, true);
            W.removeEventListener('keydown', onKeyDown, true);
          }
        }
        close(false);
        closeMd(false);
        for (const u of urlCache.values()) { try { URL.revokeObjectURL(u); } catch {} }
        urlCache.clear();
      },
    };
  })();

  let lifecycleStarted = false;
  const startLifecycle = () => {
    const root = de();
    if (destroyed || lifecycleStarted || !root) return;
    lifecycleStarted = true;
    flattenMainStyleSheet();
    restoreAllHostAnimatedIcons();
    try { (W.__agSolarIcons || GT.__agSolarIcons)?.install?.(); } catch {}
    imageLightboxCtl.install();
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', 'aria-expanded', 'data-state', 'data-status', 'data-ag-queued-act', 'data-selected', 'data-cascade-id', 'data-ag-prism-host-i18n', 'data-ag-prism-mode', 'data-ag-pp-open', 'data-ag-prism-wallpaper', 'data-has-browser-hole', 'data-has-drawer-browser-hole'],
    });
    for (const [evName, handler, opts] of DOC_LISTENERS) D.addEventListener(evName, handler, opts);
    syncCaretListeners(cfg.smoothCaret !== false);
    if (isFn(W.addEventListener)) {
      for (const [evName, handler, opts] of WIN_LISTENERS) W.addEventListener(evName, handler, opts);
      if (isFn(motionEngine?.bindMicroInteractions)) try { motionBinding = motionEngine.bindMicroInteractions(W); } catch {}
    }

    restartPollTimer();
    if (isFn(D.hasFocus) && !D.hasFocus()) onWinBlur();

    ensureHooks(true);
    markAllDirty();
    runSync(true);
    if (homeStudioCtl.wasHero() && cfg.homeLayout === 'studio') homeStudioCtl.scheduleUsageRollupRefresh(1800);
  };

  const prismRuntimeApi = {
    brand: 'Obsidian Prism',
    version: VERSION,
    legacyApiVersion: LEGACY_API_VERSION,
    codeHash: CODE_HASH,
    flattenCss: flattenMainStyleSheet,
    saveSettingsBatch,
    refreshConfig(next) {
      if (next && typeof next === 'object') {
        if (next.__uiSlice) ensureLiteLocalesShim(next.__uiSlice);
        const fromFile = !!(next.__fromFile);
        const ackEpoch = Number(next.__ackEpoch) || 0;
        if (fromFile && ackEpoch > 0 && ackEpoch < localWriteEpoch) {
          return false;
        }
        const cleanNext = expandSettingAliases(stripRuntimeMetaKeys(next));
        currentBaseConfig = { ...currentBaseConfig, ...cleanNext };
        if (next.pollIntervalMs !== undefined) currentBaseConfig.pollIntervalMs = next.pollIntervalMs;
        if (next.binding !== undefined) currentBaseConfig.binding = next.binding;
        cfg = loadSettings(currentBaseConfig, fromFile ? null : cleanNext);
      } else {
        cfg = loadSettings(currentBaseConfig);
      }
      if (lifecycleStarted && !destroyed) restartPollTimer();
      markAllDirty();
      lastAbsorbedSyncKey = '';
      applyRootAttrs(true);
      runSync(true);
      return true;
    },
    sync() {
      if (!destroyed) {
        lastAbsorbedSyncKey = '';
        runSync(true);
      }
    },
    syncHomeStudio() {
      if (destroyed) return;
      resolveHomeStudioCtl();
      if (!lifecycleStarted) return;
      markAllDirty();
      runSync(true);
    },
    detachHomeStudio() {
      disposeActiveHomeStudio();
    },
    syncAbsorbed: () => syncAbsorbedModules(true),
    getState() {
      const convAura = convAuraCtl.getInstance();
      const auraConnected = !!(convAura && convAura.host && convAura.host.isConnected);
      const convAuraPhase = auraConnected ? convAuraCtl.advancePhase(performance.now()) : 'off';
      const rippleMount = rippleCtl.getMount();
      return {
        brand: 'Obsidian Prism',
        version: VERSION,
        cfg: normalizeConfigShape(cfg),
        motionLevel: getMotionLevel(), lightPreset: getLightPreset(),
        hasThoughtModule: !!W.__agPrismThought, hasOmniModule: !!W.__agPrismOmni, hasSidebarStudio: !!W.__agPrismSidebar,
        hasContextMenu: !!(W.__agPrismContextMenu || GT.__agPrismContextMenu), hasHostEnhancer: isFn(hostEnhancerCtl?.getDebugState),
        usageRecordsCount: homeStudioCtl.getUsageRecordsCount(), hasPanel: homeStudioCtl.hasConnectedPanel(),
        hasRipple: !!rippleMount?.canvas?.isConnected, rippleMode: rippleMount?.canvas?.isConnected ? (rippleMount.mode || 'home') : 'off', rippleSleeping: !rippleMount || !!rippleMount.sleeping,
        rippleAura: rippleMount ? { ...rippleMount.aura } : null, hasConvAura: auraConnected, convAuraPhase,
        convAuraSleeping: !convAura || !!convAura.sleeping, convAuraDrawCount: convAura ? convAura.drawCount : 0,
        convAuraCanvasSize: convAura ? { width: convAura.width, height: convAura.height } : null,
        convAuraOptics: convAura?.lastOptics ? { ...convAura.lastOptics } : null,
        hasCrab: !!(msRoot && msRoot[K_IC]), hasDualRig: !!msRig, hasSmoothCaret: !!qs(D, '.ag-cs-smooth-caret'),
        hasPulseBridge: !!pulseBridgeInst?.getDebugState?.()?.attached, hasStreamObserver: streamChoreoCtl.hasStreamObserver(),
        modelInfo: latestPrimaryModelInfo ? { ...latestPrimaryModelInfo } : null, perf: { ...perfStats },
      };
    },
    suppressEntryMotion(ms) {
      streamChoreoCtl.suppressEntryMotion?.(ms);
    },
    unmountMascot: unmountCrab,
    destroy(opts = {}) {
      const keepStandalone = Boolean(opts && opts.keepStandaloneChannels === true);
      teardownCore();
      try { (W.__agSolarIcons || GT.__agSolarIcons)?.destroy?.(); } catch {}
      try { imageLightboxCtl.destroy(); } catch {}
      const ch1Mods = ['__agPrismTelemetry', '__agPrismEffortSlider'];
      const standaloneMods = ['__agPrismWallpaper', '__agPrismSuggester', '__agPrismPeriodicPicker', '__agPrismSidebar', '__agPrismHostI18n', '__agPrismOmni', '__agPrismThought'];
      for (const k of keepStandalone ? ch1Mods : [...ch1Mods, ...standaloneMods]) {
        try { (W[k] || GT[k])?.destroy?.(); } catch {}
      }
      try { W.__agPrismInlineDiff?.unbindHooks?.(); } catch {}
      try { (ownedCtxMenu || W.__agPrismContextMenu || GT.__agPrismContextMenu)?.destroy?.(); } catch {}
      const sc = streamChoreoCtl;
      for (const [o, k] of [[sc, 'cancelDeferredHydration'], [0, disposeActiveHomeStudio], [sc, 'flushAllStreamArtifacts'], [0, restoreAllHostAnimatedIcons], [smoothCaretCtl, 'teardown'], [prismRimCtl, 'teardown'], [rippleCtl, 'unmount'], [convAuraCtl, 'unmount'], [sc, 'clearWorkedForAutoUnfoldAttrs'], [0, unmountCrab], [0, restoreHostTurbo], [0, clearSidebarDateGroups]]) try { o ? o[k]() : k(); } catch {}
      qa(D, `[${A_PB}]`).forEach((e) => { ra(e, A_PB); rp(e, '--ag-px'); rp(e, '--ag-py'); });
      qa(D, '[data-ag-cs-effort]').forEach((e) => { ra(e, 'data-ag-cs-effort'); e[K_CL].remove('ag-cs-effort-badge'); });
      qa(D, `[${A_Q}],[${A_TK}]`).forEach((e) => { ra(e, A_Q); ra(e, A_TK); rp(e, 'margin-bottom'); });
      qa(D, '[data-ag-row-stagger]').forEach((e) => { ra(e, 'data-ag-row-stagger'); rp(e, '--ag-row-i'); });
      qa(D, '.agy-overlay,.agy-fastpick,[data-testid="context-menu-popup"],[data-testid="context-menu-submenu-popup"],[data-ag-cs-overview-shell]').forEach((e) => { rp(e, '--ag-origin-x'); rp(e, '--ag-origin-y'); });
      clearModelPosLock();
      for (const s of 'placeholder|orch-active|model-overlay|model-pos|aux-dual|overview-shell|prism-mirror|prism-reflect|settings-dlg|settings-nav|nav-active|conv-seat|conv-ripple-host|vp-wrap|home-sheet|row-running|row-unread|row-attn|menu-open|auto-unfolded|outer-open|caustic|fiber-camp|pane-camp|sonar|stage-glide|liftoff-bubble|thought-streaming|spark-streaming|prism-cv|code-folded|bg-cmd-wrap|input-layer|hdr-open|rich-pre|glide-item|crab-anchor|bleed'.split('|')) {
        const a = 'data-ag-cs-' + s;
        qa(D, `[${a}]`).forEach((e) => ra(e, a));
      }
      for (const a of ['data-has-sep', 'data-pv-warn', 'data-ag-sp-running']) qa(D, `[${a}]`).forEach((e) => ra(e, a));
      const coreOwnedSel = '#ag-codex-effort-slider-styles,#ag-prism-settings-v101-css,#ag-prism-motion-off-css,.ag-cs-ctx-menu,.ag-cs-ctx-toast,.ag-cs-home-panel,.ag-cs-home-panel-seat,.ag-cs-liftoff-veil,.ag-cs-sidebar-glide-pill,.ag-cs-pill-glide,.ag-cs-conv-aura-host,.ag-cs-conv-glow,.ag-cs-prism-rim-cv,.ag-cs-code-fold-btn,.ag-cs-nav-outline-popover,.ag-cs-model-glyph,.ag-cs-panel-row-glyph,[data-testid="orchestrator-effort-bar"],.ag-cs-thinking-spark,.ag-cs-orbital-backdrop,.ag-cs-perf-backdrop,.ag-v2-habitat-prop,#' + SETTINGS_SEC_ID;
      const standaloneOwnedSel = '#ag-prism-studio-v101-css,#ag-prism-omni-css,#ag-prism-periodic-picker-css,#ag-prism-periodic-picker-root,.ag-pp-hold-ring,.ag-pp-mini-keycap,#ag-prism-wallpaper-root,#ag-prism-wallpaper-css,#ag-prism-suggester-css,.ag-omni-dock,.ag-omni-menu,.ag-prism-omni-menu,.ag-prism-omni-pane,.ag-cs-sb-more-wrap,[data-ag-prism-omni-owned="1"]';
      qa(D, keepStandalone ? coreOwnedSel : coreOwnedSel + ',' + standaloneOwnedSel).forEach((e) => e.remove());
      const mainCssEl = byId(STYLE_ID);
      if (mainCssEl && mainCssEl.__agRawCss) {
        mainCssEl.textContent = mainCssEl.__agRawCss;
        ra(mainCssEl, 'data-ag-cs-flat');
      }
      const html = de();
      if (html) {
        for (const s of 'style|theme|palette|light-preset|motion|target-fps|telemetry|effort-slider|thought-translate|home|composer|logo-ink|sidebar|sidebar-compact|sidebar-collapsed|sb-fold|has-crab|model-menu|takeover-open|lang|cjk|accent|corners|code-font|ligatures|ambient|win-blur|scroll-bottom|resizing|mascot-drag|conv-ripple'.split('|')) ra(html, 'data-ag-cs-' + s);
        for (const s of (keepStandalone ? '|thought-view|omni|link-target|sidebar-studio' : '|thought-view|omni|link-target|sidebar-studio|sidebar-host-sync').split('|')) ra(html, s ? 'data-ag-prism-' + s : 'data-ag-prism');
        ra(html, 'data-ces-slider-ready');
        rp(html, '--ag-spring-sidebar-ease'); rp(html, '--ag-spring-sidebar-dur');
      }
    },
  };

  W.__agPrism = prismRuntimeApi;
  W.__agClaudeStyle = prismRuntimeApi;

  if (de()) {
    startLifecycle();
  } else if (isFn(D.addEventListener)) {
    const onReady = () => {
      try {
        if (de()) {
          D.removeEventListener('readystatechange', onReady);
          D.removeEventListener('DOMContentLoaded', onReady);
          startLifecycle();
        }
      } catch {}
    };
    D.addEventListener('readystatechange', onReady);
    D.addEventListener('DOMContentLoaded', onReady);
  }
});
