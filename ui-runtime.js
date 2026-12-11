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
  let prevSbCollapsedOnReload = false;
  try {
    const prevPane = D?.querySelector?.('[data-testid="sidebar-split"] > div.flex');
    const prevSplit = D?.querySelector?.('[data-testid="sidebar-split"]');
    prevSbCollapsedOnReload = Boolean(
      prevPane?.getAttribute?.('data-ag-cs-sidebar-collapsed') === '1' ||
      D?.documentElement?.getAttribute?.('data-ag-cs-sidebar-collapsed') === '1' ||
      prevSplit?.getAttribute?.('data-ag-cs-sidebar-collapsed') === '1'
    );
  } catch {}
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
  const i18nCore = GT.__agCsI18nCore;
  const getLocalesMod = () => GT.__agCsLocales || W.__agCsLocales || null;
  const getDualMascotRig = () => GT.__agDualMascotRig || W.__agDualMascotRig || null;
  const animatedIcons = GT.__agAnimatedIcons;
  const pulseVialBridgeMod = GT.__agCsPulseVialBridge;
  const smoothCaretMod = GT.__agPrismSmoothCaret;
  const getSettingsPanelMod = () => GT.__agPrismSettingsPanel || W.__agPrismSettingsPanel || null;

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
  const LITE_SWARM_FMT = { ru: 'Осн. {0}% · Рой {1}%' };
  const LITE_MORE_FMT = { ru: 'Показать ещё {0}' };
  const ensureLiteLocalesShim = (slicePayload) => {
    mergeRuntimeUiSlice(slicePayload);
    const cur = getLocalesMod();
    if (cur && !cur.__isLiteShim && (cur.__isFullLocales || cur.UI_TABLE || isFn(cur.resolveUiStrings))) {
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
    const getUiStrings = (lang) => {
      const l = typeof lang === 'string' && lang ? lang : runtimeSliceStore.active || 'en';
      const out = { ...(runtimeSliceStore.byLang[l] || runtimeSliceStore.byLang.en || runtimeSliceStore.byLang[runtimeSliceStore.active] || {}) };
      out.swarmSplitSub = (m, s) => (LITE_SWARM_FMT[l] || 'Main {0}% · Swarm {1}%').replace('{0}', m).replace('{1}', s);
      out.showMoreN = (n) => (LITE_MORE_FMT[l] || 'Show {0} more').replace('{0}', n);
      return out;
    };
    const shim = {
      __isLiteShim: true,
      getUiStrings,
      resolveUiStrings: getUiStrings,
    };
    GT.__agCsLocales = shim;
    W.__agCsLocales = shim;
  };
  if (initialConfig && initialConfig.__uiSlice) ensureLiteLocalesShim(initialConfig.__uiSlice);
  const getHomeStudioMod = () => GT.__agPrismHomeStudioPanel || W.__agPrismHomeStudioPanel || GT.__agHomeStudioPanel || W.__agHomeStudioPanel || null;
  const modelGlyphMod = GT.__agPrismModelGlyphCrystal;
  const streamChoreoMod = GT.__agPrismStreamChoreography;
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

  const BOOL_ALIAS_PAIRS = [['composerRestyle', 'composer'], ['sidebarRestyle', 'sidebar']];
  const ONOFF_STR_KEYS = 'telemetryModule|effortSliderModule|effortMemory|omniModule|execVizModule'.split('|');
  const pickOf = (v, s, d) => (s.split('|').includes(v) ? v : d);
  const normLangPref = (v) => {
    if (typeof v !== 'string') return '';
    const low = v.trim().toLowerCase().replace(/_/g, '-');
    if (!low) return '';
    if (low === 'auto') return 'auto';
    if (low === 'ru' || low.startsWith('ru-')) return 'ru';
    if (low === 'en' || low.startsWith('en-')) return 'en';
    return '';
  };

  const normalizeConfigShape = (rawCfg) => {
    const out = { ...(rawCfg || {}) };
    out.palette = pickOf(out.palette, 'host|obsidian|warm|claude', 'host');
    out.lightPreset = out.lightPreset === 'alabaster' ? 'alabaster' : 'crystal';
    out.motionLevel = pickOf(out.motionLevel, 'off|subtle|standard|ultra', 'standard');
    out.targetFps = pickOf(out.targetFps, '60|120|180|native', '180');
    for (const k of ['telemetryModule', 'effortSliderModule']) out[k] = pickOf(out[k], 'on|off', 'auto');
    out.homeLayout = out.homeMode = pickOf(out.homeLayout ?? out.homeMode, 'classic|off', 'studio');
    for (const [bKey, sKey] of BOOL_ALIAS_PAIRS) {
      const v = out[bKey] !== undefined ? out[bKey] : out[sKey];
      const on = v === undefined ? true : v !== false && v !== 'off';
      out[bKey] = on;
      out[sKey] = on ? 'on' : 'off';
    }
    out.placeholderStyle = out.promptStyle = (out.placeholderStyle ?? out.promptStyle) === 'host' ? 'host' : 'studio';
    out.mascot =
      out.mascot === 'off' || out.mascot === false
        ? 'off'
        : /^(?:crab|cat|whale|dual|r:[a-z0-9,+_-]+)$/i.test(String(out.mascot || ''))
        ? String(out.mascot)
        : 'crab';
    for (const k of ['sidebarCompact', 'codeLigatures']) out[k] = out[k] === true || out[k] === 'on';
    for (const k of ['smoothCaret', 'contextMenu']) out[k] = out[k] === undefined ? true : out[k] !== false && out[k] !== 'off';
    out.accentTone = pickOf(out.accentTone, 'follow|cobalt|iris|amber|mono', 'follow');
    out.cornerStyle = pickOf(out.cornerStyle, 'sharp|balanced|soft', 'balanced');
    out.scrollBottomMotion = out.scrollBottomMotion === 'instant' ? 'instant' : 'smooth';
    out.chatFont = pickOf(out.chatFont, 'sans|serif', 'sans');
    out.codeFont = pickOf(out.codeFont, 'default|jetbrains|cascadia|sfmono', 'default');
    out.ambientIntensity = pickOf(String(out.ambientIntensity ?? '0'), '0|35|70|100', '0');
    for (const k of ['omniModule', 'effortMemory', 'execVizModule']) out[k] = out[k] === 'off' || out[k] === false ? 'off' : 'on';
    out.linkTarget = out.linkTarget === 'external' ? 'external' : 'builtin';
    out.language = out.lang = normLangPref(out.language) || normLangPref(out.lang) || 'auto';
    for (const k of ['autoUpdate', 'updateChannel', 'autoArchiveOnExit', 'thoughtView']) delete out[k];
    return out;
  };

  const expandSettingAliases = (rawPatch) => {
    const patch = { ...(rawPatch || {}) };
    for (const [a, b] of [['language', 'lang'], ['homeLayout', 'homeMode'], ['placeholderStyle', 'promptStyle']]) {
      if (a in patch) patch[b] = patch[a];
      else if (b in patch) patch[a] = patch[b];
    }
    for (const [bKey, sKey] of BOOL_ALIAS_PAIRS) {
      if (bKey in patch || sKey in patch) {
        const raw = bKey in patch ? patch[bKey] : patch[sKey];
        const on = raw !== false && raw !== 'off';
        patch[bKey] = on;
        patch[sKey] = on ? 'on' : 'off';
      }
    }
    for (const k of ['sidebarCompact', 'codeLigatures']) {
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
  };

  const markAllDirty = () => setAllDirty(true);

  const resolveWireSettingPair = (key, value) => {
    const base = currentBaseConfig || {};
    for (const [a, b, boolStr] of [
      ['homeLayout', 'homeMode'],
      ['composerRestyle', 'composer', 1],
      ['placeholderStyle', 'promptStyle'],
      ['sidebarRestyle', 'sidebar', 1],
      ['language', 'lang'],
    ]) {
      if (key === a && b in base && !(a in base)) return [b, boolStr ? (value ? 'on' : 'off') : value];
    }
    if ('sidebarCompact|smoothCaret|contextMenu'.split('|').includes(key) && typeof base[key] === 'string') return [key, value ? 'on' : 'off'];
    if (ONOFF_STR_KEYS.includes(key) && typeof value === 'boolean') return [key, value ? 'on' : 'off'];
    return [key, value];
  };

  const routeConfigDirtyFlags = (prevCfg, nextCfg, patch) => {
    dirtyFlags.g = true;
    const any = (s) => s.split('|').some((k) => prevCfg[k] !== nextCfg[k] || O.hasOwn(patch, k));
    if (any('palette|lightPreset|accentTone|ambientIntensity|cornerStyle|chatFont|codeFont|codeLigatures')) dirtyFlags.t = true;
    if (any('accentTone|composerRestyle|placeholderStyle|mascot|smoothCaret|telemetryModule|motionLevel|language')) dirtyFlags.c = true;
    if (any('homeLayout|motionLevel|language')) dirtyFlags.r = true;
    if (any('sidebarRestyle|sidebarCompact|language|palette')) dirtyFlags.s = true;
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
      pickConcreteLang(de()?.getAttribute?.('lang')) ||
      'en';
    if (isFn(i18nCore?.normalizeLanguage)) {
      const norm = i18nCore.normalizeLanguage(raw, 'en');
      if (norm && norm !== 'auto') return norm;
    }
    const low = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    return low === 'ru' || low.startsWith('ru-') ? 'ru' : 'en';
  };

  const uiText = (lang = getLang()) => {
    const mod = getLocalesMod();
    const fn = mod?.resolveUiStrings || mod?.getUiStrings;
    return isFn(fn) ? fn.call(mod, lang) : {};
  };

  const isDarkTheme = () => {
    for (const l of [D.body?.[K_CL], de()?.[K_CL]]) {
      if (l?.contains('theme-light') || l?.contains('light-theme') || l?.contains('light')) return false;
      if (l?.contains('theme-dark') || l?.contains('dark') || l?.contains('dark-theme')) return true;
    }
    return true;
  };

  const getEffectivePalette = () => pickOf(cfg.palette, 'obsidian|warm|claude|host', 'host');
  const getLightPreset = () => (cfg.lightPreset === 'alabaster' ? 'alabaster' : 'crystal');
  const getMotionLevel = () => pickOf(cfg.motionLevel, 'off|subtle|standard|ultra', 'standard');
  const getTargetFps = () => pickOf(String(cfg.targetFps || ''), '60|120|180|native', '180');
  const getMinFrameGapMs = () => ({ native: 0, 60: 15.2, 120: 7.5 })[getTargetFps()] ?? 4.8;
  const getTelemetryMode = () => pickOf(cfg.telemetryModule, 'on|off', 'auto');
  const getEffortSliderMode = () => pickOf(cfg.effortSliderModule, 'on|off', 'auto');
  const onOffMode = (k) => (cfg[k] === 'off' || cfg[k] === false ? 'off' : 'on');
  const getEffortMemoryMode = () => onOffMode('effortMemory');
  const getAccentTone = () => pickOf(cfg.accentTone, 'cobalt|iris|amber|mono', 'follow');
  const getCornerStyle = () => pickOf(cfg.cornerStyle, 'sharp|soft', 'balanced');
  const getChatFont = () => (cfg.chatFont === 'serif' ? 'serif' : 'sans');
  const getCodeFont = () => pickOf(cfg.codeFont, 'jetbrains|cascadia|sfmono', 'default');
  const isCodeLigaturesEnabled = () => cfg.codeLigatures === true || cfg.codeLigatures === 'on';
  const isContextMenuEnabled = () => cfg.contextMenu !== false && cfg.contextMenu !== 'off';
  const getAmbientIntensitySetting = () => pickOf(String(cfg.ambientIntensity ?? '0'), '0|35|70|100', '0');
  const getAmbientFloat = () => Number(getAmbientIntensitySetting()) / 100;
  const getAmbientCssValue = () => String(getAmbientFloat());
  const getOmniMode = () => onOffMode('omniModule');
  const getLinkTarget = () => (cfg.linkTarget === 'external' ? 'external' : 'builtin');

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

  const isMutAll = (m, fn) => {
    if (!m) return false;
    if (fn(m.target)) return true;
    const a = m.addedNodes, r = m.removedNodes, al = a ? a.length : 0, rl = r ? r.length : 0;
    if (!al && !rl) return false;
    for (let i = 0; i < al; i++) if (!fn(a[i])) return false;
    for (let i = 0; i < rl; i++) if (!fn(r[i])) return false;
    return true;
  };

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
  let lastUiConvSlice, lastUiTrajSlice, lastUiCascSlice, lastUiUserSlice;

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
      const initSt = cachedStore.getState?.();
      if (initSt) {
        lastUiConvSlice = initSt.conversation;
        lastUiTrajSlice = initSt.trajectorySummaries;
        lastUiCascSlice = initSt.cascadeTrajectorySummaries;
        lastUiUserSlice = initSt.userStatus;
      }
      storeUnsub = cachedStore.subscribe(() => {
        if (destroyed) return;
        const st = cachedStore?.getState?.();
        if (st && st.conversation === lastUiConvSlice && st.trajectorySummaries === lastUiTrajSlice && st.cascadeTrajectorySummaries === lastUiCascSlice && st.userStatus === lastUiUserSlice) return;
        if (st) {
          lastUiConvSlice = st.conversation;
          lastUiTrajSlice = st.trajectorySummaries;
          lastUiCascSlice = st.cascadeTrajectorySummaries;
          lastUiUserSlice = st.userStatus;
        }
        if (storeDebounce) return;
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
  let msRoot = null, msRig = null, msAnc = null, msOrch = null, msLastTier;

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

  const hasHomeStudioCss = () => Boolean(byId('ag-prism-home-studio-css'));

  const isHomeStudioChannelReady = () => {
    const mod = getHomeStudioMod();
    return Boolean(mod && isFn(mod.createHomeStudioPanelController) && hasHomeStudioCss());
  };

  const requestHomeStudioChannelIfNeeded = () => {
    if (destroyed || cfg.homeLayout !== 'studio' || isHomeStudioChannelReady()) return;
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
    if (!hasHomeStudioCss()) requestHomeStudioChannelIfNeeded();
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

  const RUNNING_SEL =
    '[data-testid="input-cancel-button"], [data-testid="stop-button"], [data-testid="cancel-button"], [data-testid="agent-loading"]';
  let cachedRunVal = false, cachedRunAt = -1, cachedRunEl = null, cachedRunScope = null;
  const isVisRunNode = (el) => {
    if (!el || el.hidden === true || el[K_IC] === false) return false;
    const st = el.style;
    if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
    return !(isFn(el.closest) && el.closest('[hidden], .hidden, [aria-hidden="true"]'));
  };
  const isWithinRunScope = (el, scope) => {
    if (!el) return false;
    if (!scope || scope === D || el === scope || (isFn(scope.contains) && scope.contains(el))) return true;
    const ov = cl(el, '[data-testid="conversation-view"]');
    return ov ? ov === scope : qa(D, '[data-testid="conversation-view"]').length <= 1;
  };
  function isConvRunning(_skipSyncVis = false, scopeEl = null) {
    const scope = scopeEl && isFn(scopeEl.querySelectorAll) ? scopeEl : D;
    const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    if (cachedRunScope === scope && cachedRunAt >= 0 && Math.abs(now - cachedRunAt) < 200) return cachedRunVal;
    if (
      cachedRunScope === scope &&
      cachedRunEl?.[K_IC] === true &&
      isFn(cachedRunEl.matches) &&
      cachedRunEl.matches(RUNNING_SEL) &&
      !cl(cachedRunEl, '[data-testid="subagent-tab-conversation"]') &&
      isWithinRunScope(cachedRunEl, scope) &&
      isVisRunNode(cachedRunEl)
    ) {
      cachedRunVal = true;
      cachedRunAt = now;
      return true;
    }
    let hit = null;
    for (const n of qa(scope, RUNNING_SEL)) {
      if (!cl(n, '[data-testid="subagent-tab-conversation"]') && isVisRunNode(n)) { hit = n; break; }
    }
    if (!hit && scope !== D) {
      const singlePane = qa(D, '[data-testid="conversation-view"]').length <= 1;
      for (const n of qa(D, RUNNING_SEL)) {
        if (cl(n, '[data-testid="subagent-tab-conversation"]')) continue;
        const ov = cl(n, '[data-testid="conversation-view"]');
        if ((ov ? ov === scope : singlePane) && isVisRunNode(n)) { hit = n; break; }
      }
    }
    cachedRunEl = hit;
    cachedRunScope = scope;
    cachedRunVal = Boolean(hit);
    cachedRunAt = now;
    return cachedRunVal;
  }

  const lastPointerPos = { x: -9999, y: -9999 };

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

  const modelGlyphCtl = modelGlyphMod?.createModelGlyphCrystalController
    ? modelGlyphMod.createModelGlyphCrystalController({
        animatedIcons,
        isDestroyed: () => destroyed,
        isComposerRestyleEnabled: () => cfg.composerRestyle !== false,
        isZh: () => false,
        isDarkTheme,
        motionReduced,
        getMinFrameGapMs,
        canMountRealCanvas,
        getLastPointerPos: () => lastPointerPos,
        setAttrIfChanged,
      })
    : noopStub({
        readButtonLabelWithoutGlyph: () => '',
        buildBrandMarkSvg: () => '',
      });

  const smoothCaretCtl = smoothCaretMod?.createSmoothCaretController
    ? smoothCaretMod.createSmoothCaretController({
        isDestroyed: () => destroyed,
        isEnabled: () => cfg.smoothCaret !== false,
        setAttrIfChanged,
        runGuardedMut,
      })
    : noopStub();

  const streamChoreoCtl = streamChoreoMod?.createStreamChoreographyController
    ? streamChoreoMod.createStreamChoreographyController({
        isDestroyed: () => destroyed,
        isComposerRestyleEnabled: () => cfg.composerRestyle !== false,
        isMotionStandardOrUltra,
        isMotionUltra,
        isConvRunning,
        setAttrIfChanged,
        runGuardedMut,
        cloneCachedSvgElement: (k, s) => modelGlyphCtl.cloneCachedSvgElement?.(k, s) || null,
        buildBrandMarkSvg: (b, sz, tr, m) => modelGlyphCtl.buildBrandMarkSvg?.(b, sz, tr, m) || '',
        notifyMascot,
        onAsyncUnfold: (nodes) => {
          if (destroyed || !nodes || !nodes.length) return;
          runGuardedMut(() => {
            stampCollapsibleBodies(nodes);
            streamChoreoCtl.syncThinkingSparks?.(latestPrimaryModelInfo, latestPaneModelMap, true);
          });
        },
      })
    : noopStub({
        heroState: {
          routeInitialized: false,
          wasInHome: false,
          wasInFormalConv: false,
          lastModelSig: null,
          pendingModelShiftNotify: false,
          lastTriggerOrigin: null,
        },
        scheduleTransient: (fn, ms) => ST(fn, ms),
        measureSidebarSelectionSnapshot: () => ({ empty: true }),
        measureVisibleChangedHeaders: () => [],
        measureNewLensOverlays: () => [],
        isEntryMotionSuppressed: () => false,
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
    const key = el.getAttribute?.('data-ag-cs-src-hash') || el.getAttribute?.('data-ag-cs-css-hash') || CODE_HASH || '1';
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
      'chat-font': getChatFont(),
      'code-font': getCodeFont(),
      ambient: getAmbientCssValue(),
      home: cObj.homeLayout === 'classic' ? 'classic' : cObj.homeLayout === 'off' ? 'off' : 'studio',
      composer: cObj.composerRestyle === false ? 'off' : 'on',
      'logo-ink': cObj.logoInk === 'foreground' ? 'foreground' : 'accent',
      sidebar: cObj.sidebarRestyle === false ? 'off' : 'on',
      'sidebar-compact': cObj.sidebarCompact === true ? 'on' : 'off',
      telemetry: getTelemetryMode(),
      ligatures: cObj.codeLigatures === true ? '1' : '0',
      cjk: typeof i18nCore !== 'undefined' && typeof i18nCore?.isCjkLanguage === 'function' && typeof getLang === 'function' && i18nCore.isCjkLanguage(getLang()) ? '1' : '0',
    } : {};
    const redMotion = Boolean(winObj?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const forcedColors = Boolean(winObj?.matchMedia?.('(forced-colors: active)')?.matches);
    const profKey = key + '|' + Object.values(activeAttrs).join('|') + '|' + (+redMotion) + (+forcedColors);
    if (el.getAttribute?.('data-ag-cs-flat') === profKey) return;
    if (!el.__agRawCss.includes('&')) {
      runGuardedMut(() => {
        if (el.textContent !== el.__agRawCss) el.textContent = el.__agRawCss;
        el.setAttribute?.('data-ag-cs-flat', profKey);
      });
      return;
    }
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
    const splitTopComb = (s) => {
      const segs = [];
      for (let i = 0, d = 0, q = '', st = 0; i <= s.length; i++) {
        const c = s[i];
        if (c === '\\') { i++; continue; }
        if (q) { if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '(' || c === '[') d++;
        else if (c === ')' || c === ']') { if (d > 0) d--; }
        else if (!c || (d === 0 && (c === ' ' || c === '\t' || c === '>' || c === '+' || c === '~'))) {
          if (i > st) {
            const seg = s.slice(st, i).trim();
            if (seg) segs.push(seg);
          }
          st = i + 1;
        }
      }
      return segs;
    };
    const evalCompoundAttrs = (seg, hostTag = '') => {
      const rIs = seg.includes(':is(') ? extractPseudo(seg, 'is') : { rest: seg, items: [] };
      const rWhere = rIs.rest.includes(':where(') ? extractPseudo(rIs.rest, 'where') : { rest: rIs.rest, items: [] };
      const rNot = rWhere.rest.includes(':not(') ? extractPseudo(rWhere.rest, 'not') : { rest: rWhere.rest, items: [] };
      const plain = rNot.rest;
      const tm = /^(html|body)(?![a-zA-Z0-9_-])/i.exec(plain.trim());
      const curTag = tm ? tm[1].toLowerCase() : hostTag;
      if (activeAttrs.theme === 'dark') {
        if (/\[data-agy-theme=["']?light["']?\]|\.(?:theme-light|light-theme)(?![a-zA-Z0-9_-])/.test(plain)) return false;
        if ((curTag === 'body' || curTag === 'html') && /\.light(?![a-zA-Z0-9_-])/.test(plain)) return false;
      } else if (activeAttrs.theme === 'light') {
        if (/\[data-agy-theme=["']?dark["']?\]|\.(?:theme-dark|dark-theme)(?![a-zA-Z0-9_-])/.test(plain)) return false;
        if ((curTag === 'body' || curTag === 'html') && /\.dark(?![a-zA-Z0-9_-])/.test(plain)) return false;
      }
      const re = /\[data-ag-(?:cs|prism)-([a-z-]+)="([^"]*)"\]/g;
      let m;
      while ((m = re.exec(plain))) {
        const k = m[1], v = m[2];
        if ((k in activeAttrs) && activeAttrs[k] !== v) return false;
      }
      for (const inner of rNot.items) {
        const parts = splitC(inner);
        for (const p of parts) {
          if (matchAttrToken(p.trim()) === true) return false;
        }
      }
      for (const inner of rIs.items) {
        const parts = splitC(inner);
        let anyAlive = false;
        for (const p of parts) {
          if (checkBranchAlive(p, curTag)) { anyAlive = true; break; }
        }
        if (!anyAlive) return false;
      }
      for (const inner of rWhere.items) {
        const parts = splitC(inner);
        let anyAlive = false;
        for (const p of parts) {
          if (checkBranchAlive(p, curTag)) { anyAlive = true; break; }
        }
        if (!anyAlive) return false;
      }
      return true;
    };
    const checkBranchAlive = (sel, hostTag = '') => {
      const s = sel.trim();
      if (!s) return false;
      const segs = splitTopComb(s);
      if (!segs.length) return false;
      for (let i = 0; i < segs.length; i++) {
        if (!evalCompoundAttrs(segs[i], i === 0 ? hostTag : '')) return false;
      }
      return true;
    };
    const isBranchAlive = (sel) => checkBranchAlive(sel, '');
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
      if (prefix.length > 96 || parts.length < 2 || parts.length > 8) return null;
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
          if (exp && next.length + exp.length <= 10) {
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
        for (const e of exp) if (isBranchAlive(e)) out.push(e);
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

  const syncDeferredSheetState = (id, shouldEnable) => {
    const el = byId(id);
    if (!el) return;
    const off = !shouldEnable;
    if (el.disabled !== off) el.disabled = off;
    try { if (el.sheet && el.sheet.disabled !== off) el.sheet.disabled = off; } catch {}
  };

  const refreshOpenUiForLanguage = () => {
    const inHero = !!(qs(D, '.agy-home [data-testid="home-greeting"]'));
    const homeOn = inHero && cfg.homeLayout === 'studio';
    syncDeferredSheetState('ag-prism-home-studio-css', homeOn);
    syncDeferredSheetState('ag-prism-studio-v101-css', homeOn);
    if (homeOn && !isHomeStudioChannelReady()) requestHomeStudioChannelIfNeeded();
    homeStudioCtl.syncGreeting(inHero);
    if (homeOn) homeStudioCtl.renderHomePanel(true);
    syncComposers(null);
    ensureSettingsSection();
    try { hostEnhancerCtl.onThemeChange?.(false); hostEnhancerCtl.sync?.(); } catch {}
    syncAbsorbedModules();
    try { modelGlyphCtl.syncModelSelectorPanel?.(latestPrimaryModelInfo); } catch {}
    ensurePulseBridge(true);
  };

  function syncAbsorbedModules(force = false) {
    const tel = W.__agPrismTelemetry, eff = W.__agPrismEffortSlider;
    const omni = W.__agPrismOmni, meta = W.__agPrismOmniServerMeta || null;
    const ctxMenu = W.__agPrismContextMenu || GT.__agPrismContextMenu;
    if (ctxMenu && !ownedCtxMenu) ownedCtxMenu = ctxMenu;
    const motionLv = getMotionLevel(), ctxEnabled = isContextMenuEnabled() && !destroyed, curLang = getLang();
    const key = [
      VERSION, curLang, motionLv, getTelemetryMode(), getEffortSliderMode(), getEffortMemoryMode(),
      getOmniMode(), getLinkTarget(), +ctxEnabled, meta?.baseUrl || '',
      +!!tel, +!!eff, +!!omni, +!!ctxMenu,
    ].join('|');
    if (!force && key === lastAbsorbedSyncKey) return;
    lastAbsorbedSyncKey = key;
    const run = (fn) => { try { fn(); } catch {} };
    run(() => tel?.sync?.(cfg));
    run(() => eff?.sync?.(cfg));
    run(() => (getOmniMode() === 'off' ? omni?.destroy?.() : omni?.sync?.(cfg, meta)));
    run(() => ctxMenu?.sync?.({ enabled: ctxEnabled, lang: curLang, motionLevel: motionLv }));
  }

  const SB_COLLAPSED_ATTR = 'data-ag-cs-sidebar-collapsed';
  let cachedSidebarPaneEl = null;
  const resolveSidebarPaneEl = () => {
    if (
      cachedSidebarPaneEl &&
      cachedSidebarPaneEl[K_IC] !== false &&
      cachedSidebarPaneEl.parentElement &&
      tidOf(cachedSidebarPaneEl.parentElement) === 'sidebar-split'
    ) {
      return cachedSidebarPaneEl;
    }
    cachedSidebarPaneEl = qs(D, '[data-testid="sidebar-split"] > div.flex');
    return cachedSidebarPaneEl;
  };
  let sidebarCollapsedState = Boolean(
    prevSbCollapsedOnReload ||
    ga(resolveSidebarPaneEl(), SB_COLLAPSED_ATTR) === '1' ||
    ga(de(), SB_COLLAPSED_ATTR) === '1' ||
    ga(qs(D, '[data-testid="sidebar-split"]'), SB_COLLAPSED_ATTR) === '1'
  );
  let cachedSbRectEl = null, cachedSbRectVal = null;
  const invalidateSbRectCache = () => { cachedSbRectEl = null; cachedSbRectVal = null; };
  const syncSidebarCollapsedAttr = (collapsed) => {
    invalidateSbRectCache();
    sidebarCollapsedState = Boolean(collapsed);
    const html = de();
    if (html && ha(html, SB_COLLAPSED_ATTR)) ra(html, SB_COLLAPSED_ATTR);
    const sbPane = resolveSidebarPaneEl();
    const sbSplit =
      sbPane?.parentElement && tidOf(sbPane.parentElement) === 'sidebar-split'
        ? sbPane.parentElement
        : qs(D, '[data-testid="sidebar-split"]');
    if (sbSplit && ha(sbSplit, SB_COLLAPSED_ATTR)) ra(sbSplit, SB_COLLAPSED_ATTR);
    if (sbPane) {
      if (sidebarCollapsedState) setAttrIfChanged(sbPane, SB_COLLAPSED_ATTR, '1');
      else if (ha(sbPane, SB_COLLAPSED_ATTR)) ra(sbPane, SB_COLLAPSED_ATTR);
    }
  };

  function applyRootAttrs(forceAbsorbed = false) {
    const html = D.documentElement;
    if (!html) return;
    if (lifecycleStarted && !destroyed && !bodyDragGuardInstalled) installBodyDragStyleGuard();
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
        accent: getAccentTone(), corners: getCornerStyle(),
        'scroll-bottom': cfg.scrollBottomMotion === 'instant' ? 'instant' : 'smooth', 'chat-font': getChatFont(), 'code-font': getCodeFont(),
        ligatures: isCodeLigaturesEnabled() ? '1' : '0', ambient: getAmbientCssValue(),
        home: cfg.homeLayout === 'classic' ? 'classic' : cfg.homeLayout === 'off' ? 'off' : 'studio',
        composer: cfg.composerRestyle === false ? 'off' : 'on', 'logo-ink': cfg.logoInk === 'foreground' ? 'foreground' : 'accent',
        sidebar: cfg.sidebarRestyle === false ? 'off' : 'on', 'sidebar-compact': cfg.sidebarCompact === true ? 'on' : 'off',
        lang,
      };
      for (const [k, v] of O.entries(csA)) setAttrIfChanged(html, 'data-ag-cs-' + k, v);
      for (const [k, v] of [['', VERSION], ['-omni', getOmniMode()], ['-link-target', getLinkTarget()]]) {
        setAttrIfChanged(html, 'data-ag-prism' + k, v);
      }
      if (cfg.sidebarRestyle === false) {
        syncSidebarCollapsedAttr(false);
        clearSidebarDateGroups();
      } else {
        syncSidebarCollapsedAttr(sidebarCollapsedState);
      }
      if (isFn(i18nCore?.isCjkLanguage) && i18nCore.isCjkLanguage(lang)) setAttrIfChanged(html, 'data-ag-cs-cjk', '1');
      else if (ha(html, 'data-ag-cs-cjk')) ra(html, 'data-ag-cs-cjk');

      syncMotionOffStyle(motionLv === 'off');
      flattenMainStyleSheet();
      syncAbsorbedModules(forceAbsorbed);
      syncCaretListeners(cfg.smoothCaret !== false);

      if (telemetryMod !== lastAppliedTelemetry) {
        const prevTel = lastAppliedTelemetry;
        lastAppliedTelemetry = telemetryMod;
        if (prevTel) ensurePulseBridge(telemetryMod !== 'off');
      }

      if (motionLv !== lastAppliedMotion) {
        const prevMotion = lastAppliedMotion;
        lastAppliedMotion = motionLv;
        if (prevMotion) {
          dirtyFlags.c = true;
          streamChoreoCtl.syncDualStreamEngine?.();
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
        try { hostEnhancerCtl.onThemeChange?.(); } catch {}
      }
      const metricsKey = `${lang}|${getCodeFont()}|${isCodeLigaturesEnabled() ? 1 : 0}|${getCornerStyle()}|${cfg.composerRestyle === false ? 0 : 1}`;
      if (metricsKey !== lastMetricsKey) {
        const hadPrev = lastMetricsKey !== '';
        lastMetricsKey = metricsKey;
        if (hadPrev) { smoothCaretCtl.bumpMetricsEpoch(); smoothCaretCtl.queue(false, true, true); }
      }
    });
  }

  // ── Composer Placeholder, Glyph & Mascot Clearance ─────────────────────
  const T_TK = 'interaction-takeover-card', T_RP = 'running-items-panel', T_QM = 'queued-messages-card', T_SQ = 'side-question-panel', S_RP = '[data-testid="running-items-panel"]', S_IB = '[data-testid="agent-input-box"]', S_SUB = '[data-testid="subagent-tab-conversation"]';
  const TK_SEL = '[data-testid="interaction-takeover-card"], [data-testid="side-question-panel"]', A_Q = 'data-ag-cs-queued', A_QA = 'data-ag-queued-act', A_TK = 'data-ag-cs-takeover', A_TKO = A_TK + '-open';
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

  const syncModelMenuRootAttrs = (panel, posMetric) => {
    const h = de();
    if (h && ha(h, 'data-ag-cs-model-menu')) ra(h, 'data-ag-cs-model-menu');
    if (panel) {
      const ov = cl(panel, '.agy-overlay');
      if (ov) {
        setAttrIfChanged(ov, 'data-ag-cs-model-overlay', '1');
        const pos = ov.parentElement;
        if (pos && pos.getAttribute('role') === 'presentation') {
          const isResizingNow = isResizingActive;
          const needSlider = getEffortSliderMode() !== 'off';
          const sliderReady = !needSlider || Boolean(qs(panel, '.ces-ag-section'));
          const hasLock = pos.hasAttribute('data-ag-cs-model-pos');
          if (!isResizingNow && sliderReady) {
            const posRect = posMetric && typeof posMetric === 'object' ? posMetric.posRect : rc(pos);
            const trigRect = posMetric && typeof posMetric === 'object'
              ? posMetric.trigRect
              : rc(qs(D, '[data-testid="model-selector-trigger"][aria-expanded="true"], [data-testid="model-selector-trigger"][data-popup-open]') || qs(D, '[data-testid="model-selector-trigger"]'));
            const topNow = posMetric && typeof posMetric === 'number' ? posMetric : (posRect?.top || 0);
            const vh = W.innerHeight || de()?.clientHeight || 0;
            const isTopSide = ga(pos, 'data-side') === 'top';
            const targetBottom = vh > 0 ? (isTopSide && trigRect && trigRect.top > 120 ? Math.min(vh - 8, trigRect.top - 6) : vh - 8) : 0;
            const overflowsBottom = Boolean(posRect && targetBottom > 0 && posRect.bottom > targetBottom + 2);
            const baseTf = pos.style.getPropertyValue('--ag-model-lock-tf') || pos.style.transform || '';
            if (overflowsBottom && baseTf) {
              const m = /translate(?:3d)?\(\s*([^,\s)]+)\s*,\s*([-+]?\d*\.?\d+)px(?:\s*,\s*([^)]+))?\s*\)/i.exec(baseTf);
              if (m) {
                const curY = parseFloat(m[2]);
                const nextY = Math.max(8, Math.round((curY - (posRect.bottom - targetBottom)) * 10) / 10);
                const nextTf = m[3] !== undefined ? `translate3d(${m[1]}, ${nextY}px, ${m[3]})` : `translate(${m[1]}, ${nextY}px)`;
                pos.style.setProperty('--ag-model-lock-tf', nextTf);
                pos.setAttribute('data-ag-cs-model-pos', '1');
              }
            } else if (!hasLock && baseTf && !/translate(?:3d)?\(\s*0(?:px)?\s*,\s*0(?:px)?(?:\s*,\s*0(?:px)?)?\s*\)/.test(baseTf) && topNow > 10) {
              pos.style.setProperty('--ag-model-lock-tf', baseTf);
              pos.setAttribute('data-ag-cs-model-pos', '1');
            }
          } else if (!hasLock && !isResizingNow && !sliderReady && !modelLockRetryTm && !destroyed) {
            modelLockRetryTm = ST(() => {
              modelLockRetryTm = 0;
              if (!destroyed && qs(D, MODEL_PANEL_SEL)) { dirtyFlags.o = true; scheduleSync(); }
            }, 64);
          }
        }
      }
      const chs = panel.children;
      for (let i = 0, len = chs ? chs.length : 0; i < len; i++) {
        const child = chs[i];
        if (!child) continue;
        const role = ga(child, 'role');
        const tag = tagU(child);
        if (role === 'separator') {
          const next = child.nextElementSibling;
          if (next && tagU(next) === 'DIV' && next.children?.length === 1 && ga(next.firstElementChild, 'data-testid') === 'model-selector-view-usage') {
            setAttrIfChanged(child, 'data-ag-ms-hide', '1');
          } else if (ha(child, 'data-ag-ms-hide')) {
            ra(child, 'data-ag-ms-hide');
          }
        } else if (i > 0 && tag === 'DIV' && !clHas(child, 'ces-ag-section') && ga(child, 'data-testid') !== 'orchestrator-effort-bar') {
          if (!qs(child, '[data-testid="model-selector-plan-footer"]') && !qs(child, 'a')) {
            setAttrIfChanged(child, 'data-ag-ms-hide', '1');
          } else if (ha(child, 'data-ag-ms-hide')) {
            ra(child, 'data-ag-ms-hide');
          }
        } else if (ha(child, 'data-ag-ms-hide')) {
          ra(child, 'data-ag-ms-hide');
        }
      }
    } else {
      qa(D, '[data-ag-cs-model-overlay]').forEach((el) => ra(el, 'data-ag-cs-model-overlay'));
      clearModelPosLock();
    }
    const quotaPanel = qs(D, '[data-testid="model-quota-panel"]');
    if (quotaPanel) {
      const qOv = cl(quotaPanel, '.agy-overlay');
      if (qOv) setAttrIfChanged(qOv, 'data-ag-quota-overlay', '1');
      const qPos = (ga(qOv?.[K_PE], 'role') === 'presentation' ? qOv[K_PE] : null) || cl(quotaPanel, 'div[role="presentation"]');
      if (qPos) setAttrIfChanged(qPos, 'data-ag-quota-pos', '1');
    } else {
      qa(D, '[data-ag-quota-overlay]').forEach((el) => ra(el, 'data-ag-quota-overlay'));
      qa(D, '[data-ag-quota-pos]').forEach((el) => ra(el, 'data-ag-quota-pos'));
    }
  };

  const measureCardClr = (card, ib, act, isPri = true, m = null, pTk = null) => {
    if (!ib) return null;
    const inSub = !!(cl(ib, S_SUB)), ea = !!(act && !inSub), og = !inSub && !!isPri;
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
    if (anc) {
      let bar = null;
      try { const tel = W.__agPrismTelemetry; bar = tel?.setActiveBar?.(anc) || tel?.getBarForView?.(anc) || null; } catch {}
      try { (pulseBridgeInst || W.__agCsPulseBridgeInst)?.setActiveHost?.(bar || anc); } catch {}
    }
  };
  const trackActivePaneFromTarget = (t, sched = true) => {
    if (destroyed || !t?.closest || cl(t, '#' + SETTINGS_SEC_ID + ',[role="dialog"]')) return false;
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

  let latestPrimaryModelInfo = null, latestPaneModelMap = new Map();
  const POPUP_MENU_SEL = '[data-testid="permissions-menu"], [data-testid="slash-command-menu"], [data-testid="fastpick"], .agy-fastpick';
  const trackedPopupEls = new Set();
  const isPopupMenuEl = (el) => {
    if (!isElementLike(el)) return false;
    const tid = tidOf(el);
    return tid === 'permissions-menu' || tid === 'slash-command-menu' || tid === 'fastpick' || clHas(el, 'agy-fastpick');
  };
  const isPopupOpenNow = (el) => {
    if (!el || el[K_IC] === false || ga(el, 'data-state') === 'closed' || isHidEl(el, false)) return false;
    for (let p = el[K_PE], d = 0; p && p !== D.body && d < 6; p = p[K_PE], d++) {
      if (p.hidden || ha(p, 'hidden') || ga(p, 'aria-hidden') === 'true' || ga(p, 'data-state') === 'closed' || clHas(p, 'hidden')) return false;
      const sd = gp(p, 'display'), sv = gp(p, 'visibility');
      if (sd === 'none' || sv === 'hidden') return false;
    }
    return true;
  };
  const seedTrackedPopups = (root = D) => {
    if (!root) return;
    if (isPopupMenuEl(root)) trackedPopupEls.add(root);
    if (typeof root.querySelectorAll === 'function') {
      for (const pm of qa(root, POPUP_MENU_SEL)) trackedPopupEls.add(pm);
    }
  };
  const hasBodyPortalRoot = () => {
    const kids = D.body?.children;
    if (!kids) return false;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (ha(k, 'data-base-ui-portal') || ha(k, 'data-radix-portal') || ha(k, 'data-floating-ui-portal')) return true;
    }
    return false;
  };
  const hasOpenComposerPopup = () => {
    if (trackedPopupEls.size > 0) {
      for (const el of trackedPopupEls) {
        if (!el || el[K_IC] === false) { trackedPopupEls.delete(el); continue; }
        if (isPopupOpenNow(el)) return true;
      }
    }
    const taItem0 = byId('typeahead-item-0');
    if (taItem0 && isPopupOpenNow(taItem0)) return true;
    const ta = byId('typeahead-menu');
    if (ta && !isHidEl(ta, false)) {
      if (tidOf(ta) === 'slash-command-menu') {
        trackedPopupEls.add(ta);
        if (isPopupOpenNow(ta)) return true;
      } else {
        for (const hit of qa(ta, POPUP_MENU_SEL)) {
          trackedPopupEls.add(hit);
          if (isPopupOpenNow(hit)) return true;
        }
      }
    }
    const kids = D.body?.children;
    if (!kids || kids.length === 0) return false;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (!k) continue;
      const tg = tagU(k);
      if (tg === 'SCRIPT' || tg === 'STYLE' || tg === 'LINK' || tg === 'NOSCRIPT') continue;
      if (isPopupMenuEl(k)) {
        trackedPopupEls.add(k);
        if (isPopupOpenNow(k)) return true;
        continue;
      }
      if (
        ha(k, 'data-base-ui-portal') ||
        ha(k, 'data-radix-portal') ||
        ha(k, 'data-floating-ui-portal') ||
        (k.id !== 'root' && k.id !== 'app' && !clHas(k, 'monaco-workbench') && !ha(k, 'data-ag-owned'))
      ) {
        const hits = qa(k, POPUP_MENU_SEL);
        for (let j = 0; j < hits.length; j++) {
          trackedPopupEls.add(hits[j]);
          if (isPopupOpenNow(hits[j])) return true;
        }
      }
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
    return { cards, primaryCard: pri, primaryConv: priCv, byCard };
  };

  function syncComposers(measured, skipSparks = false, forceSparks = false) {
    const cPlan = measured?.cPlan || measureCrabClearanceAll(), { cards, primaryCard, primaryConv } = cPlan, ui = uiText(getLang()), mascotOn = isMascotEnabled(), hs = streamChoreoCtl.heroState;
    if (!measured) syncModelMenuRootAttrs(qs(D, MODEL_PANEL_SEL));
    if (!primaryCard || cl(primaryCard, S_SUB)) { const h = de(); if (ha(h, A_TKO)) ra(h, A_TKO); }
    const inHomeCtx = measured && 'inHome' in measured ? Boolean(measured.inHome) : Boolean(qs(D, '.agy-home')), basePathCtx = (inHomeCtx ? 'H:' : 'C:') + (W.location?.pathname || ''), paneModelMap = new Map();
    let primaryModelInfo = null;
    for (const card of cards) {
      const inputBox = cl(card, S_IB), zLayer = cl(inputBox, '.z-10'), isPrimary = card === primaryCard, inSubCard = Boolean(cl(card, S_SUB));
      if (zLayer) setAttrIfChanged(zLayer, 'data-ag-cs-input-layer', '1');
      syncCrabClearance(card, inputBox, mascotOn && isPrimary, isPrimary, cPlan.byCard.get(card) || null);
      const p = qs(card, 'div.relative.w-full p.pointer-events-none');
      if (p) {
        if (cfg.composerRestyle !== false && cfg.placeholderStyle === 'studio') setAttrIfChanged(p, 'data-ag-cs-placeholder', ui.studioPlaceholder || 'Describe a task or ask a question');
        else if (ha(p, 'data-ag-cs-placeholder')) ra(p, 'data-ag-cs-placeholder');
      }
      const modelBtn = qs(card, '[data-testid="model-selector-trigger"]'), mInfo = modelGlyphCtl.syncModelGlyphOnButton?.(modelBtn) || null;
      if (mInfo && !inSubCard) {
        if (isPrimary) primaryModelInfo = mInfo;
        const cardCv = cl(card, S_CV), cardPane = cl(card, '[data-tiling-pane]'), paneBrand = mInfo.brand || 'gemini';
        if (cardCv) { setAttrIfChanged(cardCv, 'data-ag-cs-pane-camp', paneBrand); paneModelMap.set(cardCv, mInfo); }
        if (cardPane) setAttrIfChanged(cardPane, 'data-ag-cs-pane-camp', paneBrand);
        const cleanLbl = modelGlyphCtl.readButtonLabelWithoutGlyph?.(modelBtn) || '';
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
    const composerPopupOpen = !priPlan?.mo && mascotOn && primaryCard
      ? (measured && 'composerPopupOpen' in measured ? measured.composerPopupOpen : hasOpenComposerPopup())
      : false;
    const mascotShouldPeek = Boolean(
      priPlan?.mo ||
      composerPopupOpen ||
      (measured && 'modelPanelNow' in measured ? measured.modelPanelNow : qs(D, MODEL_PANEL_SEL))
    );
    const activeInfoForCrab = getLightweightActiveInfo(primaryCard);
    queuedCrabAnchor = priPlan?.queuedAnchor || null;
    syncCrab(primaryCard, activeInfoForCrab, primaryModelInfo, mascotShouldPeek ? 'peek' : 'none');
    if (hs.pendingModelShiftNotify) {
      hs.pendingModelShiftNotify = false;
      notifyMascot('model-shift');
    }
    modelGlyphCtl.syncModelSelectorPanel?.(primaryModelInfo);
    if (!skipSparks) streamChoreoCtl.syncThinkingSparks?.(primaryModelInfo, paneModelMap, forceSparks);
    if (measured && 'caretList' in measured) {
      smoothCaretCtl.applyMutations(measured.caretList, false);
    } else {
      smoothCaretCtl.sync(false, false);
    }
  }

  // ── Settings Panel Integration ─────────────────────────────────────────
  const handledGroupClicks = new WeakSet();

  const formatSettingsSummary = (_lang, ui) => {
    const pal = getEffectivePalette();
    const palLabel =
      pal === 'host'
        ? ui.optHost || 'Host'
        : pal === 'warm'
        ? ui.optWarm || 'Alabaster'
        : pal === 'claude'
        ? ui.optClaude || 'Claude'
        : ui.optObsidian || 'Obsidian';
    const lp =
      getLightPreset() === 'alabaster'
        ? ui.optLightAlabaster || 'Warm Alabaster'
        : ui.optLightCrystal || 'Daylight Crystal';
    return `${palLabel} · ${lp}`;
  };

  const resolveSettingRowActiveValue = (key) => normalizeConfigShape(cfg)[key];

  const isSettingButtonMatch = (_key, btnValJson, curVal) => JSON.stringify(curVal) === btnValJson;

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
    const secEl = byId(SETTINGS_SEC_ID);
    const settingsOpen = Boolean((secEl && secEl[K_IC] !== false) || qs(D, '[role="dialog"]'));
    syncDeferredSheetState('ag-prism-settings-v101-css', settingsOpen);
    const settingsPanelMod = getSettingsPanelMod();
    const locMod = getLocalesMod();
    const hasFullLocales = Boolean(
      locMod && !locMod.__isLiteShim && (locMod.__isFullLocales || locMod.UI_TABLE || isFn(locMod.resolveUiStrings))
    );
    const hasFullSettingsCss = Boolean(qs(D, '#ag-prism-settings-v101-css:not([data-ag-fallback])'));
    if (!settingsPanelMod || typeof settingsPanelMod.mountOrSyncSettingsSection !== 'function' || !hasFullLocales || !hasFullSettingsCss) {
      if (settingsOpen) requestSettingsChannelIfDialogOpen();
      if (!settingsPanelMod || typeof settingsPanelMod.mountOrSyncSettingsSection !== 'function' || !hasFullLocales) return;
    }
    if (settingsOpen) syncDeferredSheetState('ag-prism-settings-v101-css', true);
    settingsPanelMod.mountOrSyncSettingsSection({
      version: VERSION,
      getLang,
      uiText,
      i18nCore,
      formatSettingsSummary,
      resolveSettingRowActiveValue,
      isSettingButtonMatch,
      saveSetting,
      saveSettingsBatch,
      getConfig: () => ({ ...cfg }),
      handledGroupClicks,
      runGuardedMut,
    });
    const secAfter = byId(SETTINGS_SEC_ID);
    syncDeferredSheetState('ag-prism-settings-v101-css', Boolean((secAfter && secAfter[K_IC] !== false) || settingsOpen));
  }

  // ── Pulse Context Bar Bridge ───────────────────────────────────────────
  let pulseBridgeInst = null;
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
    const list = [...qa(D, '#ag-pulse-status-bar[data-layout="blocked"],[data-ag-pulse-bar="true"][data-layout="blocked"]')], p0 = byId('ag-pulse-status-bar');
    if (p0 && ga(p0, 'data-layout') === 'blocked' && !list.includes(p0)) list.unshift(p0);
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
    const pvb = GT.__agCsPulseVialBridge || W.__agCsPulseVialBridge || pulseVialBridgeMod;
    const mountFn = pvb?.mountPulseVialBridge || pvb?.mount;
    if (destroyed || !isFn(mountFn)) return;
    if (getTelemetryMode() === 'off') {
      if (pulseBridgeInst) { try { pulseBridgeInst.destroy?.(); } catch {} try { pvb?.destroy?.(); } catch {} pulseBridgeInst = null; }
      return;
    }
    if (!pulseBridgeInst) {
      try { pulseBridgeInst = mountFn.call(pvb, { win: W, doc: D, defaultMode: 'bar', mode: 'bar' }); } catch { pulseBridgeInst = null; }
    } else if (forceSync) {
      const syncFn = pulseBridgeInst.sync || pulseBridgeInst.update || pvb?.update;
      if (isFn(syncFn)) {
        try { void syncFn.call(pulseBridgeInst === pvb ? pvb : pulseBridgeInst); } catch {}
      }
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

  const EXT_ZH_UI_SEL = '[data-agy-hans-ui], #agy-theme-switcher, #agy-theme-menu, #antigravity-quota-widget, #antigravity-translation-audit';
  const OWN_PLUGIN_SELECTOR =
    '.ag-solar-ic, .ag-cs-home-panel-seat, .ag-cs-crab, .ag-cs-model-glyph, [data-testid="orchestrator-effort-bar"], .ag-cs-thinking-spark, .ag-cs-smooth-caret, .ag-prism-omni-menu, .ag-prism-omni-pane, .ag-cs-ctx-menu, .ag-cs-ctx-toast, [data-ag-prism-omni-owned="1"], .ces-ag-section, .ces-set, #ag-codex-effort-slider-styles, #ag-pulse-status-bar, [data-ag-prism-pulse-bar], [data-ag-prism-fallback="1"], #context-card, #' +
    SETTINGS_SEC_ID +
    ', #ag-prism-css, #ag-prism-omni-css, #ag-prism-settings-v101-css, #ag-prism-md-reader-css, #ag-prism-home-studio-css, #ag-claude-style-css, #ag-prism-motion-off-css, #ag-prism-host-alert-css, #ag-prism-hoisted-host-md-css, #ag-prism-hoisted-host-md-rtl-css, #ag-prism-chat-veil, ' +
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
  const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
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
    const isRu = getLang() === 'ru';
    if (!(ms > 0)) return curBucket || (isRu ? 'Сегодня' : 'Today');
    if (ms >= startToday) return isRu ? 'Сегодня' : 'Today';
    if (ms >= startYest) return isRu ? 'Вчера' : 'Yesterday';
    if (ms >= start2d) {
      const d = new Date(ms);
      return isRu ? `${d.getDate()} ${MONTHS_GEN[d.getMonth()] || ''}` : `${MONTHS_EN[d.getMonth()] || ''} ${d.getDate()}`;
    }
    if (ms >= startWeek) return isRu ? 'На этой неделе' : 'This week';
    if (ms >= startMonth) return isRu ? 'В этом месяце' : 'This month';
    return isRu ? 'Давнешние' : 'Older';
  };
  const MEM_WORKER_RE = /^\s*\[memory-worker\]/i;
  const isMemoryWorkerSummary = (s) =>
    Boolean(
      s &&
        (MEM_WORKER_RE.test(String(s.summary || s.title || s.annotations?.customTitle || '')) ||
          (Array.isArray(s.annotations?.tags) && s.annotations.tags.includes('memory-worker')) ||
          (Array.isArray(s.trajectoryMetadata?.tags) && s.trajectoryMetadata.tags.includes('memory-worker')) ||
          (Array.isArray(s.tags) && s.tags.includes('memory-worker')))
    );
  const syncMemoryWorkerRowHidden = (row, sumsHint = null, slotHint = null) => {
    if (!row) return false;
    const cid = ga(row, 'data-cascade-id') || '';
    const sums = sumsHint || cachedStore?.getState?.()?.trajectorySummaries?.summaries || null;
    const hide = MEM_WORKER_RE.test(String(row.textContent || '')) || (cid && sums ? isMemoryWorkerSummary(sums[cid]) : false);
    const p = row.parentElement;
    const slot =
      slotHint && slotHint !== row
        ? slotHint
        : p && (ha(p, 'data-index') || (dgWrapEl && p.parentElement === dgWrapEl))
        ? p
        : null;
    if (hide) {
      setAttrIfChanged(row, 'data-ag-cs-mem-hidden', '1');
      if (slot && !ha(slot, 'data-testid')) setAttrIfChanged(slot, 'data-ag-cs-mem-hidden', '1');
    } else {
      if (ha(row, 'data-ag-cs-mem-hidden')) ra(row, 'data-ag-cs-mem-hidden');
      if (slot && ha(slot, 'data-ag-cs-mem-hidden')) ra(slot, 'data-ag-cs-mem-hidden');
    }
    return hide;
  };
  const stampSidebarRowQuick = (row) => {
    if (!row) return;
    if (syncMemoryWorkerRowHidden(row) || cfg.sidebarRestyle === false) return;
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
    qa(D, '[data-ag-date-grp],[data-ag-date-first],[data-ag-date-sep],[data-ag-dg-slot],[data-ag-proj-chat],[data-ag-proj-end],[data-ag-sb-sticky],[data-ag-sb-scrollbar],[data-ag-cs-mem-hidden]').forEach((e) => {
      ra(e, 'data-ag-date-grp');
      ra(e, 'data-ag-date-first');
      ra(e, 'data-ag-date-sep');
      ra(e, 'data-ag-dg-slot');
      ra(e, 'data-ag-date-indent');
      ra(e, 'data-ag-proj-chat');
      ra(e, 'data-ag-proj-end');
      ra(e, 'data-ag-sb-sticky');
      ra(e, 'data-ag-sb-scrollbar');
      ra(e, 'data-ag-cs-mem-hidden');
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
  const applyDgSlotMuts = (muts) => {
    if (!muts) return;
    runGuardedMut(() => {
      for (let i = 0; i < muts.length; i++) {
        const [c, wantGrp, wantFirst, wantProj, wantEnd, wantSticky] = muts[i];
        if (wantGrp !== null) setAttrIfChanged(c, 'data-ag-date-grp', wantGrp);
        else ra(c, 'data-ag-date-grp');
        if (wantFirst) setAttrIfChanged(c, 'data-ag-date-first', '1');
        else ra(c, 'data-ag-date-first');
        if (wantProj) setAttrIfChanged(c, 'data-ag-proj-chat', '1');
        else ra(c, 'data-ag-proj-chat');
        if (wantEnd) setAttrIfChanged(c, 'data-ag-proj-end', '1');
        else ra(c, 'data-ag-proj-end');
        if (wantSticky) setAttrIfChanged(c, 'data-ag-sb-sticky', '1');
        else ra(c, 'data-ag-sb-sticky');
      }
    });
  };
  let boostedSbVirt = null;
  const restoreSidebarVirtualizer = () => {
    const prev = boostedSbVirt;
    boostedSbVirt = null;
    if (!prev || !prev.inst) return;
    const { inst, origSetOptions, origOverscan, origRafRO } = prev;
    try {
      if (isFn(origSetOptions)) inst.setOptions = origSetOptions;
      delete inst.__agPrismVirtPatched;
      if (inst.options && typeof inst.options === 'object' && isFn(inst.setOptions)) {
        inst.setOptions({ ...inst.options, overscan: origOverscan, useAnimationFrameWithResizeObserver: origRafRO });
        inst._willUpdate?.();
        inst.options?.onChange?.(inst, false);
      }
    } catch {}
  };
  const boostSidebarVirtualizer = (sb) => {
    if (!sb || destroyed) return;
    if (boostedSbVirt && boostedSbVirt.inst?.scrollElement === sb && boostedSbVirt.inst.__agPrismVirtPatched) return;
    let found = null;
    for (let f = findFiber(sb), d = 0; f && d <= 10 && !found; f = f.return, d++) {
      for (let st = f.memoizedState, s = 0; st && s < 40; st = st.next, s++) {
        const v = typeof st === 'object' && 'memoizedState' in st ? st.memoizedState : st;
        if (!v || typeof v !== 'object') continue;
        const a0 = Array.isArray(v) ? v[0] : null;
        for (const c of [v, a0, v.current, v.value, a0?.current]) {
          if (c && typeof c === 'object' && (c.scrollElement === sb || c.itemSizeCache instanceof Map) && c.options && typeof c.setOptions === 'function') {
            found = c;
            break;
          }
        }
        if (found) break;
      }
    }
    if (found && !found.__agPrismVirtPatched) {
      restoreSidebarVirtualizer();
      const origSetOptions = found.setOptions;
      const origOverscan = found.options.overscan;
      const origRafRO = found.options.useAnimationFrameWithResizeObserver;
      found.setOptions = function (opts) {
        if (opts && typeof opts === 'object') {
          const boosted = Math.min(64, Math.max(Number(opts.overscan) || 0, 48));
          opts = { ...opts, overscan: boosted, useAnimationFrameWithResizeObserver: true };
        }
        return origSetOptions.call(this, opts);
      };
      found.__agPrismVirtPatched = true;
      boostedSbVirt = { inst: found, origSetOptions, origOverscan, origRafRO };
      try {
        found.setOptions(found.options);
        found._willUpdate?.();
        found.options?.onChange?.(found, false);
      } catch {}
    }
  };
  const measureSidebarOverlayScrollbar = (sbHint) => {
    if (destroyed || cfg.sidebarRestyle === false) return null;
    const sbEl = sbHint !== undefined ? sbHint : qs(D, '[data-testid="conversation-list-sidebar"]');
    const bars = D.body ? qa(D.body, ':scope > [data-testid="overlay-scrollbar"][data-orientation="vertical"]') : [];
    if (!bars.length) return { sbEl, ops: null };
    if (sbEl && cachedSbRectEl === sbEl && cachedSbRectVal) {
      let anyChanged = false;
      for (let i = 0; i < bars.length; i++) {
        const b = bars[i], rl = b.style?.left || '';
        if (!rl || b.__agSbL !== rl || b.__agSbE !== sbEl) { anyChanged = true; break; }
      }
      if (!anyChanged) return { sbEl, ops: null };
    }
    const sbR = sbEl ? (cachedSbRectEl === sbEl && cachedSbRectVal ? cachedSbRectVal : (cachedSbRectEl = sbEl, cachedSbRectVal = rc(sbEl))) : null;
    const sbValid = !!(sbR && sbR.width >= 20 && sbR.height >= 40);
    const ops = [];
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      let match = false;
      if (sbValid && clHas(bar, 'fixed')) {
        const rawLeft = bar.style?.left;
        const rawTop = bar.style?.top;
        let leftVal = rawLeft ? parseFloat(rawLeft) : NaN;
        let topVal = rawTop ? parseFloat(rawTop) : NaN;
        if (!Number.isFinite(leftVal)) {
          if (ga(bar, 'data-ag-sb-scrollbar') === '1') continue;
          const br = rc(bar);
          if (br && br.width > 0 && br.height > 0) {
            leftVal = br.left;
            topVal = br.top;
          }
        } else {
          bar.__agSbL = rawLeft;
          bar.__agSbE = sbEl;
        }
        if (Number.isFinite(leftVal) && leftVal >= sbR.right - 36 && leftVal <= sbR.right + 8) {
          match = !Number.isFinite(topVal) || (topVal >= sbR.top - 24 && topVal <= sbR.bottom);
        }
      }
      ops.push([bar, match]);
    }
    return { sbEl, ops };
  };
  let sbOverlayRaf = 0;
  const cancelSidebarOverlayScrollbarSync = () => {
    if (sbOverlayRaf && typeof W.cancelAnimationFrame === 'function') {
      try { W.cancelAnimationFrame(sbOverlayRaf); } catch {}
    }
    sbOverlayRaf = 0;
  };
  const syncSidebarOverlayScrollbar = (sb, sbOverlayPlan = null) => {
    if (destroyed || cfg.sidebarRestyle === false) return;
    const plan = sbOverlayPlan || measureSidebarOverlayScrollbar(sb);
    if (!plan || !plan.ops || !plan.ops.length) return;
    runGuardedMut(() => {
      for (let i = 0; i < plan.ops.length; i++) {
        const [bar, match] = plan.ops[i];
        if (match) setAttrIfChanged(bar, 'data-ag-sb-scrollbar', '1');
        else if (ha(bar, 'data-ag-sb-scrollbar')) ra(bar, 'data-ag-sb-scrollbar');
      }
    });
  };
  const queueSidebarOverlayScrollbarSync = () => {
    if (destroyed || cfg.sidebarRestyle === false || sbOverlayRaf) return;
    if (typeof W.requestAnimationFrame === 'function') {
      sbOverlayRaf = W.requestAnimationFrame(() => {
        sbOverlayRaf = 0;
        if (!destroyed && cfg.sidebarRestyle !== false) syncSidebarOverlayScrollbar();
      });
    } else {
      syncSidebarOverlayScrollbar();
    }
  };
  const syncSidebarDateGroups = (force = false, sbArg = undefined, sbOverlayPlan = null) => {
    if (destroyed || cfg.sidebarRestyle === false) return;
    const sb = sbArg !== undefined ? sbArg : qs(D, '[data-testid="conversation-list-sidebar"]');
    if (!sb) { detachDgWrapMo(); dgWrapEl = null; if (sbOverlayPlan) syncSidebarOverlayScrollbar(null, sbOverlayPlan); else queueSidebarOverlayScrollbarSync(); return; }
    boostSidebarVirtualizer(sb);
    if (sbOverlayPlan) syncSidebarOverlayScrollbar(sb, sbOverlayPlan);
    else queueSidebarOverlayScrollbarSync();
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
              dgCachedBucketKey.startsWith(`${curStartToday}|${getLang()}|`) &&
              dgWrapEl &&
              dgWrapEl.isConnected
            ) {
              const wrapPinned = Boolean(cl(dgWrapEl, '[data-sidebar-section-id="pinned"]'));
              let fastMuts = null;
              const checkSlot = (c) => {
                if (!isElementLike(c) || c.parentElement !== dgWrapEl) return;
                const cRow = tidOf(c) === 'conversation-row-sidebar' ? c : qs(c, '[data-testid="conversation-row-sidebar"]');
                if (cRow) runGuardedMut(() => syncMemoryWorkerRowHidden(cRow, curSums, c));
                else if (ha(c, 'data-ag-cs-mem-hidden')) runGuardedMut(() => ra(c, 'data-ag-cs-mem-hidden'));
                const isSticky = c.style?.position === 'sticky';
                const slotIdx = isSticky ? -1 : readSlotIdx(c, -1);
                const pinned = isSticky || wrapPinned || ga(c, 'data-sidebar-section-id') === 'pinned';
                const entry = !pinned ? dgCachedBuckets.get(slotIdx) : null;
                const wantGrp = entry ? entry.label : null;
                const wantFirst = Boolean(entry && entry.first);
                const wantProj = !pinned && dgCachedIndent.has(slotIdx);
                const wantEnd = wantProj && dgCachedProjEnd.has(slotIdx);
                if (
                  ga(c, 'data-ag-date-grp') !== wantGrp ||
                  ha(c, 'data-ag-date-first') !== wantFirst ||
                  ha(c, 'data-ag-proj-chat') !== wantProj ||
                  ha(c, 'data-ag-proj-end') !== wantEnd ||
                  ha(c, 'data-ag-sb-sticky') !== isSticky
                ) {
                  (fastMuts || (fastMuts = [])).push([c, wantGrp, wantFirst, wantProj, wantEnd, isSticky]);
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
              applyDgSlotMuts(fastMuts);
              return;
            }
            syncSidebarDateGroups(false);
          });
          dgWrapMo.observe(wrap, { childList: true, attributes: true, attributeFilter: ['data-index'], subtree: false });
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
      const cacheKey = `${startToday}|${getLang()}|${dgCachedSumsSig}`;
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
      const cRow = tidOf(c) === 'conversation-row-sidebar' ? c : qs(c, '[data-testid="conversation-row-sidebar"]');
      if (cRow) syncMemoryWorkerRowHidden(cRow, sums, c);
      else if (ha(c, 'data-ag-cs-mem-hidden')) ra(c, 'data-ag-cs-mem-hidden');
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
        ha(c, 'data-ag-proj-end') !== wantEnd ||
        ha(c, 'data-ag-sb-sticky') !== isSticky
      ) {
        (muts || (muts = [])).push([c, wantGrp, wantFirst, wantProj, wantEnd, isSticky]);
      }
    }
    applyDgSlotMuts(muts);
  };

  const AH_ID = 'ag-prism-host-alert-css', TS_A = 'data-ag-turbo-dedup', TI_A = 'data-ag-turbo-img';
  const HOISTED_HOST_MD_CSS_ID = 'ag-prism-hoisted-host-md-css';
  const HOISTED_HOST_MD_RTL_CSS_ID = 'ag-prism-hoisted-host-md-rtl-css';
  const DEDUP_STYLE_ATTR = 'data-ag-md-style-dedup';
  const CHAT_VEIL_ID = 'ag-prism-chat-veil';
  const CHAT_VEIL_ATTR = 'data-ag-chat-veil';
  const RTL_CHAR_RE = /[\u0590-\u08FF]/;
  let hoistedHostMdDone = false, hoistedHostMdRtlCss = '', hoistedRtlCheckTm = 0;
  let origNodeAppend = null, origNodeInsert = null, wrappedNodeAppend = null, wrappedNodeInsert = null;
  let veilRaf = 0, veilIsRaf = false, veilOpenRaf = 0, veilMaxTm = 0, veilShowTimer = null, veilSeq = 0, veilHostCv = null;

  const isNativeMdDupStyle = (el) => {
    if (!el || (el.nodeType !== 1 && el.nodeType !== undefined) || (el.tagName !== 'STYLE' && el.tagName !== 'style') || el.id) return false;
    const fc = el.firstChild;
    if (fc && fc.nodeType === 3 && fc.nodeValue && fc.nodeValue.includes('remark-github-blockquote-alert')) return true;
    const t = el[K_TC] || '';
    return t.includes('remark-github-blockquote-alert') || (t.includes('table.md-table-el') && t.includes('markdown-alert'));
  };

  const ensureHostMdRtlCssIfNeeded = (root) => {
    if (!hoistedHostMdRtlCss || byId(HOISTED_HOST_MD_RTL_CSS_ID)) return;
    if (!RTL_CHAR_RE.test((root && root[K_TC]) || '')) return;
    const h = D.head || de();
    if (!h || !isFn(D.createElement)) return;
    const st = D.createElement('style');
    st.id = HOISTED_HOST_MD_RTL_CSS_ID;
    sa(st, 'data-ag-owned', '1');
    st[K_TC] = hoistedHostMdRtlCss;
    h.appendChild(st);
  };

  const hoistNativeMdCssFrom = (el) => {
    if (hoistedHostMdDone && byId(HOISTED_HOST_MD_CSS_ID)) {
      if (hoistedHostMdRtlCss && !byId(HOISTED_HOST_MD_RTL_CSS_ID) && !hoistedRtlCheckTm) {
        hoistedRtlCheckTm = ST(() => {
          hoistedRtlCheckTm = 0;
          if (!destroyed) ensureHostMdRtlCssIfNeeded(el?.parentElement || qs(D, '[data-testid="conversation-view"]'));
        }, 80);
      }
      return true;
    }
    const raw = el[K_TC] || '';
    if (!raw) return false;
    const rtlBlocks = [];
    const clean = raw
      .replace(/table\.md-table-el:not\(:has\(\s*>\s*thead\s*\)\)\s*>\s*tbody:first-of-type/g, 'table.md-table-el > tbody:first-child')
      .replace(/\[data-markdown-root\][^{]*:dir\(rtl\)[^{]*\{[^}]*\}/g, (m) => {
        rtlBlocks.push(m);
        return '';
      });
    if (rtlBlocks.length) hoistedHostMdRtlCss = rtlBlocks.join('\n');
    const h = D.head || de();
    if (!h || !isFn(D.createElement)) return false;
    let st = byId(HOISTED_HOST_MD_CSS_ID);
    if (!st) {
      st = D.createElement('style');
      st.id = HOISTED_HOST_MD_CSS_ID;
      sa(st, 'data-ag-owned', '1');
      h.appendChild(st);
    }
    if (st[K_TC] !== clean) st[K_TC] = clean;
    const wasDone = hoistedHostMdDone;
    hoistedHostMdDone = true;
    if (!wasDone && hoistedHostMdRtlCss && !hoistedRtlCheckTm) {
      hoistedRtlCheckTm = ST(() => {
        hoistedRtlCheckTm = 0;
        if (!destroyed) ensureHostMdRtlCssIfNeeded(qs(D, '[data-testid="conversation-view"]'));
      }, 60);
    }
    return true;
  };

  const neutralizeDupMdStyle = (el) => {
    if (!isNativeMdDupStyle(el)) return;
    if (ga(el, DEDUP_STYLE_ATTR) === '1' && ga(el, 'type') === 'text/plain') return;
    if (!hoistNativeMdCssFrom(el)) return;
    sa(el, 'type', 'text/plain');
    sa(el, DEDUP_STYLE_ATTR, '1');
  };

  const installNativeMdStyleDedup = () => {
    const np = W?.Node?.prototype;
    if (np && !wrappedNodeAppend && isFn(np.appendChild) && isFn(np.insertBefore)) {
      let curApp = np.appendChild;
      while (isFn(curApp?.__agPrismOrig)) curApp = curApp.__agPrismOrig;
      let curIns = np.insertBefore;
      while (isFn(curIns?.__agPrismOrig)) curIns = curIns.__agPrismOrig;
      origNodeAppend = curApp;
      origNodeInsert = curIns;
      wrappedNodeAppend = function (child) {
        if (child && child.nodeType === 1 && child.tagName === 'STYLE' && !child.id && !destroyed) {
          try { neutralizeDupMdStyle(child); } catch {}
        }
        return origNodeAppend.call(this, child);
      };
      wrappedNodeAppend.__agPrismOrig = origNodeAppend;
      wrappedNodeInsert = function (child, ref) {
        if (child && child.nodeType === 1 && child.tagName === 'STYLE' && !child.id && !destroyed) {
          try { neutralizeDupMdStyle(child); } catch {}
        }
        return origNodeInsert.call(this, child, ref);
      };
      wrappedNodeInsert.__agPrismOrig = origNodeInsert;
      np.appendChild = wrappedNodeAppend;
      np.insertBefore = wrappedNodeInsert;
    }
    const styles = isFn(D.getElementsByTagName) ? D.getElementsByTagName('style') : qa(D, 'style');
    for (let i = 0; i < styles.length; i++) {
      try { neutralizeDupMdStyle(styles[i]); } catch {}
    }
    ensureHostMdRtlCssIfNeeded(qs(D, '[data-testid="conversation-view"]'));
  };

  const restoreNativeMdStyleDedup = () => {
    if (hoistedRtlCheckTm) { CT(hoistedRtlCheckTm); hoistedRtlCheckTm = 0; }
    const np = W?.Node?.prototype;
    if (np) {
      if (wrappedNodeAppend && np.appendChild === wrappedNodeAppend && origNodeAppend) np.appendChild = origNodeAppend;
      if (wrappedNodeInsert && np.insertBefore === wrappedNodeInsert && origNodeInsert) np.insertBefore = origNodeInsert;
    }
    wrappedNodeAppend = wrappedNodeInsert = origNodeAppend = origNodeInsert = null;
    hoistedHostMdDone = false;
    hoistedHostMdRtlCss = '';
    byId(HOISTED_HOST_MD_CSS_ID)?.remove?.();
    byId(HOISTED_HOST_MD_RTL_CSS_ID)?.remove?.();
    for (const el of qa(D, `[${DEDUP_STYLE_ATTR}="1"]`)) {
      ra(el, 'type');
      ra(el, DEDUP_STYLE_ATTR);
    }
  };

  const DRAG_CURSORS = new Set(['grabbing', 'col-resize', 'row-resize', 'ew-resize', 'ns-resize']);
  let bodyDragGuardInstalled = false;
  let bodyDragGuardTarget = null;
  let origCursorDesc = null;
  let origUsDesc = null;
  let virtualCursor = '';
  let virtualUs = '';
  let realCursorSet = false;
  let realUsSet = false;

  const findStylePropDesc = (st, prop) => {
    const cssProto = W.CSSStyleDeclaration?.prototype || (typeof CSSStyleDeclaration !== 'undefined' ? CSSStyleDeclaration.prototype : null);
    if (cssProto) {
      const d = O.getOwnPropertyDescriptor(cssProto, prop);
      if (d) return d;
    }
    let cur = O.getPrototypeOf(st);
    while (cur) {
      const d = O.getOwnPropertyDescriptor(cur, prop);
      if (d) return d;
      cur = O.getPrototypeOf(cur);
    }
    return null;
  };

  const restoreBodyDragStyleGuard = () => {
    const st = bodyDragGuardTarget;
    const vc = virtualCursor;
    const vu = virtualUs;
    const hadRealCursor = realCursorSet;
    const hadRealUs = realUsSet;
    const cDesc = origCursorDesc;
    const uDesc = origUsDesc;
    bodyDragGuardInstalled = false;
    bodyDragGuardTarget = null;
    origCursorDesc = origUsDesc = null;
    virtualCursor = virtualUs = '';
    realCursorSet = realUsSet = false;
    if (!st) return;
    try { delete st.cursor; } catch {}
    try { delete st.userSelect; } catch {}
    try {
      if (vc && !DRAG_CURSORS.has(vc)) {
        if (cDesc?.set) cDesc.set.call(st, vc);
        else st.cursor = vc;
      } else if (hadRealCursor) {
        if (cDesc?.set) cDesc.set.call(st, '');
        else st.cursor = '';
      }
    } catch {}
    try {
      if (vu && vu !== 'none') {
        if (uDesc?.set) uDesc.set.call(st, vu);
        else st.userSelect = vu;
      } else if (hadRealUs) {
        if (uDesc?.set) uDesc.set.call(st, '');
        else st.userSelect = '';
      }
    } catch {}
  };

  const installBodyDragStyleGuard = () => {
    if (destroyed) return;
    const st = D.body?.style;
    if (!st) return;
    if (bodyDragGuardInstalled) {
      if (bodyDragGuardTarget === st) return;
      restoreBodyDragStyleGuard();
    }
    if (typeof O.defineProperty !== 'function' || typeof O.isExtensible !== 'function' || !O.isExtensible(st)) return;
    const cDesc = findStylePropDesc(st, 'cursor');
    const uDesc = findStylePropDesc(st, 'userSelect');
    const initCursor = String(st.cursor || '');
    const initUs = String(st.userSelect || '');
    origCursorDesc = cDesc;
    origUsDesc = uDesc;
    virtualCursor = initCursor;
    virtualUs = initUs;
    realCursorSet = Boolean(initCursor);
    realUsSet = Boolean(initUs);
    bodyDragGuardTarget = st;
    try {
      O.defineProperty(st, 'cursor', {
        configurable: true,
        enumerable: true,
        get() {
          return virtualCursor;
        },
        set(v) {
          const s = v == null ? '' : String(v);
          virtualCursor = s;
          if (!s || DRAG_CURSORS.has(s)) {
            if (realCursorSet) {
              origCursorDesc?.set?.call(st, '');
              realCursorSet = false;
            }
          } else {
            origCursorDesc?.set?.call(st, s);
            realCursorSet = true;
          }
        },
      });
      O.defineProperty(st, 'userSelect', {
        configurable: true,
        enumerable: true,
        get() {
          return virtualUs;
        },
        set(v) {
          const s = v == null ? '' : String(v);
          virtualUs = s;
          if (s === '' || s === 'none') {
            if (realUsSet) {
              origUsDesc?.set?.call(st, '');
              realUsSet = false;
            }
          } else {
            origUsDesc?.set?.call(st, s);
            realUsSet = true;
          }
        },
      });
      bodyDragGuardInstalled = true;
    } catch {
      restoreBodyDragStyleGuard();
    }
  };

  const isSidebarRowActive = (row) => !!(
    row && (
      ga(row, 'data-selected') === 'true' ||
      ga(row, 'aria-current') === 'true' ||
      ga(row, 'aria-selected') === 'true' ||
      ga(row, 'data-active') === 'true' ||
      /(?:^|\s)bg-(?:sidebar-accent|accent)(?:\s|$)/.test(String(row.className || '')) ||
      qs(row, '[data-active="true"], [aria-current="true"]')
    )
  );

  const isInnerSidebarRowAction = (t, row) => {
    const act = cl(t, '.agy-row-actions, [data-testid="conversation-kebab"], [data-testid="section-hover-reveal"], button, input, [role="menuitem"]');
    return !!(act && act !== row && row.contains?.(act));
  };

  const cancelVeilTimers = () => {
    if (veilShowTimer) {
      CT(veilShowTimer);
      veilShowTimer = null;
    }
    if (veilOpenRaf) {
      try { W.cancelAnimationFrame?.(veilOpenRaf); } catch {}
      veilOpenRaf = 0;
    }
    if (veilRaf) {
      try { veilIsRaf ? W.cancelAnimationFrame(veilRaf) : CT(veilRaf); } catch {}
      veilRaf = 0;
    }
    if (veilMaxTm) { CT(veilMaxTm); veilMaxTm = 0; }
  };

  const hideChatSwitchVeil = () => {
    veilSeq++;
    cancelVeilTimers();
    const cv = veilHostCv || qs(D, `[${CHAT_VEIL_ATTR}]`);
    veilHostCv = null;
    const veil = byId(CHAT_VEIL_ID);
    runGuardedMut(() => {
      if (veil && ha(veil, 'data-open')) ra(veil, 'data-open');
      if (cv && ha(cv, CHAT_VEIL_ATTR)) ra(cv, CHAT_VEIL_ATTR);
      for (const el of qa(D, `[${CHAT_VEIL_ATTR}]`)) ra(el, CHAT_VEIL_ATTR);
    });
    if (cv && !destroyed) ensureHostMdRtlCssIfNeeded(cv);
  };

  const destroyChatSwitchVeil = () => {
    hideChatSwitchVeil();
    runGuardedMut(() => {
      byId(CHAT_VEIL_ID)?.remove?.();
      for (const el of qa(D, `[${CHAT_VEIL_ATTR}]`)) ra(el, CHAT_VEIL_ATTR);
    });
  };

  const countClosedWorkedFor = (rootCv) => {
    if (!rootCv) return 0;
    const wfs = AF(qa(rootCv, '[data-testid="worked-for-collapsible"]:not(.hidden)'));
    const tail = wfs.length > 3 ? wfs.slice(-3) : wfs;
    let n = 0;
    for (let i = 0; i < tail.length; i++) {
      if (ga(tail[i], 'aria-expanded') === 'false') n++;
    }
    return n;
  };

  const armChatSwitchVeil = () => {
    if (destroyed || D.hidden) return;
    let cv = (isLiveMainConv(activeConvView) ? activeConvView : null) || qs(D, '[data-testid="conversation-view"]');
    if (!cv) return;
    cancelVeilTimers();
    const seq = ++veilSeq;
    let veilShown = false;
    veilHostCv = cv;
    const childCnt = (el) => (!el ? 0 : el.childElementCount !== undefined ? el.childElementCount : (el.children ? el.children.length : 0));
    const firstEl = (el) => (!el ? null : el.firstElementChild !== undefined ? el.firstElementChild : (el.children && el.children[0]) || null);
    const lastEl = (el) => (!el ? null : el.lastElementChild !== undefined ? el.lastElementChild : (el.children && el.children[el.children.length - 1]) || null);
    const snapVp = (vp) => {
      const f0 = firstEl(vp), l0 = lastEl(vp), c0 = childCnt(vp);
      const f1 = firstEl(f0), l1 = lastEl(f0), c1 = childCnt(f0);
      const c2 = childCnt(l1 || f1);
      return { c: c0 + c1 + c2, f0, l0, f1, l1 };
    };
    const nowMs = () => (typeof performance === 'object' && isFn(performance.now) ? performance.now() : Date.now());
    const av = qs(cv, '[data-testid="autoscroll-viewport"]');
    const prevSnap = snapVp(av);
    const prevCid = ga(cv, 'data-cascade-id') || '';
    let lastCount = prevSnap.c, lastLeaf = prevSnap.l1 || prevSnap.l0, lastFirst = prevSnap.f1 || prevSnap.f0, lastOvPad = ga(cv, 'data-ag-ov-pad') || '';
    const startAt = nowMs();
    let lastChangeAt = startAt, lastStepAt = startAt, sawChange = false;

    const mountOnCv = (targetCv, staleCv = null) => {
      veilHostCv = targetCv;
      const bottomPx = 116;
      runGuardedMut(() => {
        if (staleCv && staleCv !== targetCv && ha(staleCv, CHAT_VEIL_ATTR)) ra(staleCv, CHAT_VEIL_ATTR);
        let veil = byId(CHAT_VEIL_ID), created = false;
        if (!veil && isFn(D.createElement)) {
          created = true;
          const mk = (cls, p) => {
            const d = D.createElement('div');
            if (cls) d.className = cls;
            if (p) p.appendChild(d);
            return d;
          };
          veil = mk('');
          veil.id = CHAT_VEIL_ID;
          sa(veil, 'data-ag-owned', '1');
          sa(veil, 'data-ag-no-i18n', '');
          sa(veil, 'aria-hidden', 'true');
          const inner = mk('ag-prism-veil-inner', veil);
          const mkTurn = (uCls, extraCls, status, preLines, cardLines, postLines) => {
            const turn = mk('ag-prism-veil-turn' + (extraCls ? ' ' + extraCls : ''), inner);
            mk('ag-prism-veil-user ' + uCls, turn);
            const lines = mk('ag-prism-veil-lines', turn);
            if (status) mk('ag-prism-veil-status', lines);
            for (const w of preLines) mk('ag-prism-veil-line ag-prism-veil-' + w, lines);
            if (cardLines) {
              const card = mk('ag-prism-veil-card', lines);
              for (const w of cardLines) mk('ag-prism-veil-line ag-prism-veil-' + w, card);
            }
            for (const w of postLines) mk('ag-prism-veil-line ag-prism-veil-' + w, lines);
          };
          mkTurn('ag-prism-veil-u1', 'ag-prism-veil-turn-top', true, ['w96', 'w86', 'w64'], null, []);
          mkTurn('ag-prism-veil-u2', '', false, ['w92', 'w76'], ['w76', 'w92', 'w52'], ['w86', 'w52']);
          mkTurn('ag-prism-veil-u3', '', true, ['w96', 'w92', 'w86', 'w52'], null, []);
        }
        if (veil) {
          if (veil[K_PE] !== targetCv) targetCv.appendChild(veil);
          if (veil.style) veil.style.bottom = bottomPx + 'px';
          if (created && isFn(W.requestAnimationFrame)) {
            if (veilOpenRaf) { try { W.cancelAnimationFrame?.(veilOpenRaf); } catch {} }
            veilOpenRaf = W.requestAnimationFrame(() => {
              veilOpenRaf = 0;
              if (!destroyed && veilHostCv && seq === veilSeq && veil[K_IC] !== false) {
                runGuardedMut(() => setAttrIfChanged(veil, 'data-open', '1'));
              }
            });
          } else {
            setAttrIfChanged(veil, 'data-open', '1');
          }
        }
        setAttrIfChanged(targetCv, CHAT_VEIL_ATTR, '1');
      });
    };

    veilShowTimer = ST(() => {
      veilShowTimer = null;
      if (destroyed || D.hidden || seq !== veilSeq) return;
      veilShown = true;
      const curCv = cv && cv[K_IC] !== false ? cv : qs(D, '[data-testid="conversation-view"]');
      if (!curCv) return;
      cv = curCv;
      mountOnCv(cv);
    }, 42);

    const queueNext = (fn, delayMs = 16) => {
      veilIsRaf = false;
      veilRaf = ST(fn, delayMs);
    };

    const step = () => {
      veilRaf = 0;
      if (destroyed || D.hidden || seq !== veilSeq) { hideChatSwitchVeil(); return; }
      const now = nowMs();
      if (now - lastStepAt < 14) {
        queueNext(step, Math.max(4, Math.ceil(16 - (now - lastStepAt))));
        return;
      }
      lastStepAt = now;
      if (!cv || cv[K_IC] === false) {
        const nextCv = qs(D, '[data-testid="conversation-view"]');
        if (!nextCv) { hideChatSwitchVeil(); return; }
        const prevCv = cv;
        cv = nextCv;
        sawChange = true;
        if (veilShown) mountOnCv(cv, prevCv);
        else veilHostCv = cv;
      }
      const elapsed = now - startAt;
      if (veilShown) {
        const veilEl = byId(CHAT_VEIL_ID);
        if (!veilEl || veilEl[K_IC] === false) mountOnCv(cv);
      }
      const curAv = qs(cv, '[data-testid="autoscroll-viewport"]');
      const curSnap = snapVp(curAv);
      const curCount = curSnap.c;
      const curLeaf = curSnap.l1 || curSnap.l0;
      const curFirst = curSnap.f1 || curSnap.f0;
      const curCid = ga(cv, 'data-cascade-id') || '';
      const curOvPad = ga(cv, 'data-ag-ov-pad') || '';
      if (
        !sawChange &&
        (curCid !== prevCid ||
          curSnap.f0 !== prevSnap.f0 ||
          curSnap.f1 !== prevSnap.f1 ||
          curSnap.l1 !== prevSnap.l1 ||
          curCount !== prevSnap.c)
      ) {
        sawChange = true;
      }
      if (!sawChange && elapsed >= 260) { hideChatSwitchVeil(); return; }
      const hasClosedWf = countClosedWorkedFor(cv) > 0;
      if (hasClosedWf) {
        try { streamChoreoCtl.syncWorkedForAutoUnfold?.(); } catch {}
        lastChangeAt = now;
      }
      if (curCount !== lastCount || curLeaf !== lastLeaf || curFirst !== lastFirst || curOvPad !== lastOvPad) {
        lastCount = curCount;
        lastLeaf = curLeaf;
        lastFirst = curFirst;
        lastOvPad = curOvPad;
        lastChangeAt = now;
      }
      const quietMs = now - lastChangeAt;
      if (sawChange && !hasClosedWf) {
        const hasLoader = !!(
          (curAv && qs(curAv, '[data-testid="agent-loading"], [data-testid="status-loading-spinner"]')) ||
          (cv && qs(cv, '[data-testid="agent-loading"], [data-testid="status-loading-spinner"]'))
        );
        const hasPending = hasClosedWf || hasLoader;
        if (curCount > 0) {
          if (!hasPending && elapsed >= 45 && quietMs >= 36) {
            hideChatSwitchVeil();
            return;
          }
          if (elapsed >= 140 && quietMs >= 65) {
            hideChatSwitchVeil();
            return;
          }
        } else if (!hasLoader && quietMs >= 45) {
          hideChatSwitchVeil();
          return;
        }
      }
      if (elapsed >= 620) { hideChatSwitchVeil(); return; }
      queueNext(step, 16);
    };

    veilMaxTm = ST(hideChatSwitchVeil, 620);
    queueNext(step, 16);
  };
  const twHasPatches = [];
  let patchedHostSheets = new WeakSet();
  const cleanAlertCss = (raw) => String(raw || '')
    .replace(/table\.md-table-el:not\(:has\(>\s*thead\)\)\s*>\s*tbody:first-of-type/g, 'table.md-table-el > tbody:first-child')
    .replace(/\[data-markdown-root\][^{]*:has\([^{]*\{[^}]*\}/g, '');
  const hasBalancedNoTopComma = (s, allowComb = true) => {
    if (!s) return false;
    let pDepth = 0;
    let bDepth = 0;
    let quote = '';
    for (let idx = 0; idx < s.length; idx++) {
      const ch = s[idx];
      if (ch === '\\') {
        idx++;
        continue;
      }
      if (quote) {
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '(') pDepth++;
      else if (ch === ')') {
        pDepth--;
        if (pDepth < 0) return false;
      } else if (ch === '[') bDepth++;
      else if (ch === ']') {
        bDepth--;
        if (bDepth < 0) return false;
      } else if (pDepth === 0 && bDepth === 0) {
        if (ch === ',') return false;
        if (!allowComb && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '>' || ch === '+' || ch === '~')) {
          return false;
        }
      }
    }
    return !quote && pDepth === 0 && bDepth === 0;
  };
  const atRuleHeaderOf = (node) => {
    if (!node) return '';
    if (node.type === 4) {
      const cond = String(node.conditionText || node.media?.mediaText || '').trim();
      return cond ? `@media ${cond}` : '';
    }
    if (node.type === 12) {
      const cond = String(node.conditionText || '').trim();
      return cond ? `@supports ${cond}` : '';
    }
    const raw = String(node.cssText || '').trim();
    if (raw.startsWith('@media ') || raw.startsWith('@supports ')) {
      const b = raw.indexOf('{');
      if (b > 0) return raw.slice(0, b).trim();
    }
    return '';
  };
  const extractTwRuleBody = (node) => {
    if (!node) return null;
    const parts = [];
    const ownStyle = String(node.style?.cssText || '').trim();
    if (ownStyle) parts.push(ownStyle);
    const kids = node.cssRules;
    if (kids && kids.length) {
      for (let idx = 0; idx < kids.length; idx++) {
        const ch = kids[idx];
        if (!ch) continue;
        const hdr = atRuleHeaderOf(ch);
        if (hdr) {
          const sub = extractTwRuleBody(ch);
          if (sub === null) return null;
          if (sub) parts.push(`${hdr} { ${sub} }`);
          continue;
        }
        if (ch.type === 1 || typeof ch.selectorText === 'string') {
          if (String(ch.cssText || '').includes(' *)')) return null;
          const cSel = String(ch.selectorText || '').trim();
          if (cSel === '&') {
            const sub = extractTwRuleBody(ch);
            if (sub === null) return null;
            if (sub) parts.push(sub);
            continue;
          }
          if (!cSel.startsWith('&')) return null;
          const sub = extractTwRuleBody(ch);
          if (sub === null) return null;
          if (sub) parts.push(`${cSel} { ${sub} }`);
          continue;
        }
        if (!ch.cssRules) {
          let decl = String(ch.style?.cssText || ch.cssText || '').trim();
          if (decl.startsWith('&')) {
            const m = /^&\s*\{([\s\S]*)\}$/.exec(decl);
            if (!m) return null;
            decl = m[1].trim();
          }
          if (decl.startsWith('@')) return null;
          if (decl) parts.push(decl);
          continue;
        }
        return null;
      }
    }
    return parts.join(' ').trim();
  };
  const flattenTwStarRule = (r, parent) => {
    if (!r || r.type !== 1 || !r.cssRules || r.cssRules.length !== 1) return null;
    if (String(r.style?.cssText || '').trim()) return null;
    const outerSel = String(r.selectorText || '').trim();
    if (!hasBalancedNoTopComma(outerSel, false)) return null;
    if (parent?.type === 1 && !outerSel.startsWith('&')) return null;
    const wrappers = [];
    const addWrap = (h) => {
      const norm = h.replace(/\s+/g, ' ').trim();
      if (norm && !wrappers.includes(norm)) wrappers.push(norm);
    };
    let cur = r.cssRules[0];
    while (cur && cur.type !== 1 && typeof cur.selectorText !== 'string') {
      const hdr = atRuleHeaderOf(cur);
      if (!hdr || !cur.cssRules || cur.cssRules.length !== 1) return null;
      addWrap(hdr);
      cur = cur.cssRules[0];
    }
    if (!cur || (cur.type !== 1 && typeof cur.selectorText !== 'string')) return null;
    const innerSel = String(cur.selectorText || '').trim();
    const m = /^&?:is\((.+?)\s+\*\)$/.exec(innerSel);
    if (!m) return null;
    const prefix = m[1].trim();
    if (!hasBalancedNoTopComma(prefix) || prefix.includes('*)')) return null;
    while (
      cur &&
      !String(cur.style?.cssText || '').trim() &&
      cur.cssRules &&
      cur.cssRules.length === 1
    ) {
      const nextHdr = atRuleHeaderOf(cur.cssRules[0]);
      if (!nextHdr) break;
      addWrap(nextHdr);
      cur = cur.cssRules[0];
    }
    const body = extractTwRuleBody(cur);
    if (!body) return null;
    let out = `${prefix} ${outerSel} { ${body} }`;
    for (let w = wrappers.length - 1; w >= 0; w--) {
      out = `${wrappers[w]} { ${out} }`;
    }
    return out;
  };
  const patchHostTailwindHas = () => {
    try {
      const sheets = D.styleSheets;
      if (!sheets || !sheets.length) return;
      const swapTwRule = (parent, i, origCss, nextCss) => {
        if (!nextCss || nextCss === origCss) return false;
        let del = false;
        try {
          parent.deleteRule(i);
          del = true;
          parent.insertRule(nextCss, i);
          twHasPatches.push({ parent, i, origCss, replaced: 1 });
          return true;
        } catch {
          if (del) try { parent.insertRule(origCss, i); } catch {}
          return false;
        }
      };
      const TW_DROP_HAS = '.agy-sheet:has(.agy-home)|[data-split-sash]:has(|.md-divider-spacing|.agy-hover-row:has(|.agy-aux-tab:has(|:has(> .google-symbols:first-child)|:has(> .material-symbols-outlined:first-child)|:has(> span:first-child|:has(> svg:first-child)|:has(+ div:empty)|ul:has(li.task-list-item)|.artifact-card:hover:not(:has(|:has(:is(.row-title:focus-visible))|:has(:is(.image-strip-host))|:has(:is(.md-table-host))|:has(> .agy-user-bubble-frame > :empty)|[data-main-content-body]:has(|label:has([data-testid="ask-question-writein"])|div:has(> [data-testid="permission-target-editor"])|.agy-live-dock-slot:has(+ .surface-composer)'.split('|');
      const walkJetbox = (parent) => {
        const list = parent?.cssRules;
        if (!list) return;
        for (let i = list.length - 1; i >= 0; i--) {
          const r = list[i];
          if (r.cssRules && r.cssRules.length) walkJetbox(r);
          const sel = r.selectorText || '';
          if (!sel.includes('react-tooltip__place-') || !sel.includes('reactTooltipComponentarrow')) continue;
          const origCss = r.cssText;
          swapTwRule(parent, i, origCss, origCss.replace(/\[class\*=["']?react-tooltip__place-(top|right|bottom|left)["']?\]/g, '.react-tooltip__place-$1'));
        }
      };
      const patchFocusVisibleHas = (css) => (!css || !css.includes(':focus-visible'))
        ? css
        : css.replaceAll(':has(:is(:focus-visible))', ':focus-within').replaceAll(':has(> :focus-visible)', ':focus-within').replaceAll(':has(:focus-visible)', ':focus-within');
      const walkTw = (parent) => {
        const list = parent?.cssRules;
        if (!list) return;
        for (let i = list.length - 1; i >= 0; i--) {
          const r = list[i];
          const origCss = r.cssText;
          const sel = r.selectorText || '';
          if (sel.includes('peer-open') && origCss.includes('~ *') && r.cssRules && r.cssRules.length === 1) {
            const inner = r.cssRules[0];
            const innerCss = inner?.style?.cssText || '';
            const peerMatch = (inner?.selectorText || '').match(/^&?:is\((.+?)\s*~\s*\*\)$/);
            if (peerMatch && innerCss && swapTwRule(parent, i, origCss, patchFocusVisibleHas(`${peerMatch[1].replace(/:where\(([^()]+)\)/g, '$1').trim()} ~ ${sel} { ${innerCss} }`))) continue;
          }
          if (r.type === 1 && origCss.includes(' *)') && r.cssRules && r.cssRules.length === 1) {
            const flatCss = flattenTwStarRule(r, parent);
            if (flatCss && swapTwRule(parent, i, origCss, patchFocusVisibleHas(flatCss))) continue;
          }
          if (!sel.includes(':has(') && sel.includes('[data-split-sash]:hover ~ *')) {
            if (swapTwRule(parent, i, origCss, origCss.replace(/\[data-split-sash\]:hover\s*~\s*\*/g, '[data-split-sash]:hover ~ [data-split-fill-edge]'))) continue;
          }
          if (!sel.includes(':has(') && sel.includes('.agy-hover-row:is(:hover, :focus-visible, :focus-within)')) {
            let rulesToInsert = null;
            if (sel.includes('.ml-auto.shrink-0')) {
              rulesToInsert = [
                'body[data-agy-theme] .agy-hover-row { --ag-hr-trail-o: 1; }',
                'body[data-agy-theme] .agy-hover-row:is(:hover, :focus-visible, :focus-within) { --ag-hr-trail-o: 0; }',
                'body[data-agy-theme] .agy-hover-row .agy-hover-label ~ .ml-auto.shrink-0 { opacity: var(--ag-hr-trail-o, 1); }',
              ];
            } else if (sel.includes('span.basis-0')) {
              let maskVal = String(r.style?.getPropertyValue?.('mask-image') || r.style?.getPropertyValue?.('-webkit-mask-image') || '').trim();
              if (!maskVal) {
                const mm = /(?:^|[;{]\s*)(?:-webkit-)?mask-image\s*:\s*([^;!{}]+)/i.exec(origCss);
                if (mm) maskVal = mm[1].trim();
              }
              if (maskVal) {
                rulesToInsert = [
                  'body[data-agy-theme] .agy-hover-row { --ag-hr-mask: none; }',
                  `body[data-agy-theme] .agy-hover-row:is(:hover, :focus-visible, :focus-within) { --ag-hr-mask: ${maskVal}; }`,
                  'body[data-agy-theme] .agy-hover-row :is(.agy-hover-label.flex-1, .agy-hover-label ~ span.basis-0) { mask-image: var(--ag-hr-mask, none); -webkit-mask-image: var(--ag-hr-mask, none); }',
                ];
              }
            }
            if (rulesToInsert) {
              let del = false, insCnt = 0;
              try {
                parent.deleteRule(i);
                del = true;
                for (let rIdx = 0; rIdx < rulesToInsert.length; rIdx++) { parent.insertRule(rulesToInsert[rIdx], i + rIdx); insCnt++; }
                twHasPatches.push({ parent, i, origCss, replaced: rulesToInsert.length });
                continue;
              } catch {
                while (insCnt-- > 0) try { parent.deleteRule(i); } catch {}
                if (del) try { parent.insertRule(origCss, i); } catch {}
              }
            }
          }
          if (!sel.includes(':has(') && sel.includes('data-has-browser-hole') && sel.includes('[data-pane-id] > :first-child')) {
            const b = origCss.indexOf('{');
            if (b > 0 && swapTwRule(parent, i, origCss, origCss.slice(0, b).split('[data-pane-id] > :first-child').join('[data-pane-id] > .\\@container\\/titlebar') + origCss.slice(b))) continue;
          }
          if (!sel.includes(':has(') && sel.includes('.browser-hole-ancestor[data-has-browser-hole="true"] > :not(')) {
            const b = origCss.indexOf('{');
            if (b > 0 && swapTwRule(parent, i, origCss, origCss.slice(0, b).split('.browser-hole-ancestor[data-has-browser-hole="true"] > :not(').join('.browser-hole-ancestor[data-has-browser-hole="true"] > :is([data-split-root], [data-pane-id], [data-tiling-pane], [data-main-content-header], [data-main-content-body], [data-side-panel-strip], [data-side-panel-body], .agy-sheet, .agy-inset-shell, .browser-hole-ancestor, .browser-hole-opaque):not(') + origCss.slice(b))) continue;
          }
          if (!sel.includes(':has(') && sel.includes('[data-split-root="true"][data-has-browser-hole="true"]') && sel.includes('> *')) {
            const b = origCss.indexOf('{');
            if (b > 0 && swapTwRule(parent, i, origCss, origCss.slice(0, b).split('> *').join('> :is([data-split-sash], [data-split-fill-edge], [data-split-overlaid], [data-tiling-pane], [data-pane-id], .agy-sheet, .agy-inset-shell)') + origCss.slice(b))) continue;
          }
          if (sel.includes('hr + *') || sel.includes('hr+*')) {
            if (r.cssRules && r.cssRules.length) walkTw(r);
            swapTwRule(parent, i, origCss, origCss.replace(/\.md-divider-spacing\s+hr\s*\+\s*\*/g, '.md-divider-spacing hr + p'));
            continue;
          }
          const hasFocusHas = r.type === 1 && origCss.includes(':has(:is(:focus-visible))');
          if (!sel.includes(':has(') && !hasFocusHas) {
            if (r.cssRules && r.cssRules.length) walkTw(r);
            continue;
          }
          let nextCss = patchFocusVisibleHas(origCss);
          if (nextCss.includes(':has(> .agy-hover-actions)') && !nextCss.includes('nth-of-type')) {
            nextCss = nextCss.replaceAll(':has(> .agy-hover-actions)', '');
          }
          if (TW_DROP_HAS.some((k) => sel.includes(k))) {
            try { parent.deleteRule(i); twHasPatches.push({ parent, i, origCss, replaced: 0 }); } catch {}
            continue;
          }
          if (swapTwRule(parent, i, origCss, nextCss)) {
            const ins = parent.cssRules?.[i];
            if (ins?.cssRules && ins.cssRules.length) walkTw(ins);
            continue;
          }
          if (r.cssRules && r.cssRules.length) walkTw(r);
        }
      };
      for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
        const sh = sheets[sIdx];
        if (!sh || sh.disabled || patchedHostSheets.has(sh)) continue;
        const href = sh.ownerNode?.getAttribute?.('href') || sh.href || '';
        const isTw = href.includes('compiled_tailwind');
        const isJetbox = !isTw && href.includes('jetbox.css');
        if (!isTw && !isJetbox) continue;
        let rules;
        try { rules = sh.cssRules; } catch { continue; }
        if (!rules || !rules.length) continue;
        patchedHostSheets.add(sh);
        if (isJetbox) walkJetbox(sh);
        else walkTw(sh);
      }
    } catch {}
  };
  const restoreHostTailwindHas = () => {
    patchedHostSheets = new WeakSet();
    if (!twHasPatches.length) return;
    for (let k = twHasPatches.length - 1; k >= 0; k--) {
      const p = twHasPatches[k];
      try {
        const count = Number(p.replaced) || (p.replaced ? 1 : 0);
        for (let c = 0; c < count; c++) {
          if (p.parent?.cssRules && p.i < p.parent.cssRules.length) {
            p.parent.deleteRule(p.i);
          }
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
      if (!s || s.id || ga(s, TS_A) === '1' || ga(s, DEDUP_STYLE_ATTR) === '1') return;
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
      if (tg === 'LINK') continue;
      if (tg === 'STYLE') ds(el);
      else if (tg === 'IMG') oi(el);
      else if (el.querySelectorAll) {
        for (const s of qa(el, `style:not([id]):not([${TS_A}]):not([${DEDUP_STYLE_ATTR}])`)) ds(s);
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
  const RESIZE_DEBOUNCE_MS = 120;
  let resizeEndTm = 0;
  let splitDragActive = false;
  let isResizingActive = false;
  const finishResizing = (triggerSync = true) => {
    if (resizeEndTm) {
      CT(resizeEndTm);
      resizeEndTm = 0;
    }
    invalidateSbRectCache();
    splitDragActive = false;
    const had = isResizingActive;
    isResizingActive = false;
    const h = de();
    if (h && ha(h, RESIZE_ATTR)) runGuardedMut(() => ra(h, RESIZE_ATTR));
    if (had && triggerSync && !destroyed) {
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
    isResizingActive = true;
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
            dirtyFlags.o = true;
            scheduleSync();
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
    const ancSide = parentCtx ? parentCtx.inSide : !!(cl(el, 'aside, [data-testid="conversation-list-sidebar"], [data-testid="sidebar-split"]'));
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
        tid === 'sidebar-split' ||
        tid === 'conversation-list-sidebar' ||
        tid === 'conversation-row-sidebar' ||
        tid === 'breadcrumb-segment' ||
        tid === 'conversation-row-history' ||
        cls.includes('agy-row-status') ||
        (el.parentElement && tidOf(el.parentElement) === 'sidebar-split' && clHas(el, 'flex')) ||
        (ancSide && (tid === 'status-loading-spinner' || tid === 'status-task-running' || tid === 'status-unread-dot' || tid === 'attention-dot' || q('[data-testid="conversation-list-sidebar"],[data-testid="status-loading-spinner"],[data-testid="status-task-running"],[data-testid="status-unread-dot"],[data-testid="attention-dot"]'))) ||
        (!ancSide && q('[data-testid="sidebar-split"],[data-testid="conversation-list-sidebar"],[data-testid="conversation-row-sidebar"],[data-testid="breadcrumb-segment"],[data-testid="conversation-row-history"]'))
      ) {
        dirtyFlags.s = true;
      }

      if (COMP_TIDS.has(tid) || cls.includes('surface-composer-card') || cls.includes('agy-fastpick') || ancComp || q(`${S_IB}, [data-testid="input-cancel-button"], ${TK_SEL}, [data-testid="queued-messages-card"], .surface-composer-card, ${POPUP_MENU_SEL}`)) {
        dirtyFlags.c = true;
        if (isAdded) {
          if (isPopupMenuEl(el)) trackedPopupEls.add(el);
          else if (hasChildEl) seedTrackedPopups(el);
        }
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
      const directPopup = isPopupMenuEl(el);
      if (
        directPopup ||
        tid === T_TK ||
        tid === 'queued-messages-card' ||
        tid === 'side-question-panel' ||
        tid === T_RP ||
        tid === 'agent-loading' ||
        q(`${TK_SEL}, [data-testid="queued-messages-card"], ${S_RP}, ${S_IB}, ${POPUP_MENU_SEL}`)
      ) {
        dirtyFlags.c = true;
        if (isAdded) {
          if (directPopup) trackedPopupEls.add(el);
          else if (hasChildEl) seedTrackedPopups(el);
        }
      }
      if (role === 'dialog' || ancDlg) chkDlg(role === 'dialog');
      else if (tid === 'overview-panel' || cls.includes('agy-overlay')) dirtyFlags.o = true;
    }

    if (tid === 'model-quota-panel' || q('[data-testid="model-quota-panel"]')) dirtyFlags.o = true;

    if (isAdded && q('[data-testid="background-task-command"]')) {
      dirtyFlags.m = true;
      dirtyBgCmds.add(el);
    }

    if (isAdded) {
      if (tg === 'LINK' && String(ga(el, 'rel') || '').toLowerCase() === 'stylesheet') {
        dirtyTurboRoots.add(el);
        try { el.addEventListener?.('load', patchHostTailwindHas, { once: true }); } catch {}
      } else if ((tg === 'STYLE' && ga(el, DEDUP_STYLE_ATTR) !== '1') || tg === 'IMG') {
        dirtyTurboRoots.add(el);
      } else if (hasChildEl) {
        if (inConvStream && typeof el.getElementsByTagName === 'function') {
          if (el.getElementsByTagName('img').length > 0 || AF(el.getElementsByTagName('style')).some((s) => ga(s, DEDUP_STYLE_ATTR) !== '1')) {
            dirtyTurboRoots.add(el);
          }
        } else if (q(`style:not([id]):not([${TS_A}]):not([${DEDUP_STYLE_ATTR}]),img:not([${TI_A}])`)) {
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
    }
  };

  const measureSyncPhase = (flags, isFullSync = false) => {
    const inHome = !!(qs(D, '.agy-home')), inHero = inHome && !!(qs(D, '.agy-home [data-testid="home-greeting"]'));
    const formalConv = !inHome ? (isLiveMainConv(activeConvView) ? activeConvView : streamChoreoCtl.findFormalConvView?.() || null) : null;
    const curCascadeId = formalConv ? ga(formalConv, 'data-cascade-id') || resolveCascadeId(null) || '' : '';
    const prevDetached = Boolean(lastFormalConvEl && lastFormalConvEl[K_IC] === false);
    const isConvSwap = !!(
      formalConv &&
      ((lastFormalConvEl && formalConv !== lastFormalConvEl && prevDetached) ||
        (curCascadeId && lastFormalCascadeId && curCascadeId !== lastFormalCascadeId && (!lastFormalConvEl || formalConv === lastFormalConvEl || prevDetached)))
    );
    const isAsyncConvEntry = !isFullSync && !inHome && !!formalConv && (!streamChoreoCtl.heroState.wasInFormalConv || isConvSwap);
    const homeComposerSampled = inHome && (flags.f || flags.r || flags.c) ? (streamChoreoCtl.sampleHomeComposerRect?.(), true) : false;
    const sidebarSnap = flags.f || flags.s || flags.r ? streamChoreoCtl.measureSidebarSelectionSnapshot?.() || null : null;
    const visibleChangedHeaders = !isAsyncConvEntry && (flags.f || flags.cf || flags.r) ? streamChoreoCtl.measureVisibleChangedHeaders?.() || [] : [];
    const lensOverlays = (flags.f || flags.o) && isMotionStandardOrUltra() ? streamChoreoCtl.measureNewLensOverlays?.() || [] : [];
    const caretList = !isAsyncConvEntry && (flags.f || flags.c) && cfg.smoothCaret !== false ? smoothCaretCtl.measureSnapshot(false, false) : null;
    const modelPanelNow = isFullSync || flags.c || flags.o ? qs(D, MODEL_PANEL_SEL) : null;
    let modelPosMetric = null;
    if (modelPanelNow) {
      const ov = cl(modelPanelNow, '.agy-overlay');
      const pos = ov?.parentElement;
      if (pos && pos.getAttribute('role') === 'presentation') {
        const trigEl = qs(D, '[data-testid="model-selector-trigger"][aria-expanded="true"], [data-testid="model-selector-trigger"][data-popup-open]') || qs(D, '[data-testid="model-selector-trigger"]');
        modelPosMetric = { posRect: rc(pos), trigRect: rc(trigEl) };
      }
    }
    const modelOverlayChanged = !!(flags.o) && (!!modelPanelNow || hadModelPanelOpen);
    const cPlan = isFullSync || flags.c || modelOverlayChanged ? measureCrabClearanceAll() : null;
    const priPlanM = cPlan?.primaryCard ? cPlan.byCard.get(cPlan.primaryCard) : null;
    const composerPopupOpen = cPlan && !priPlanM?.mo && isMascotEnabled() && cPlan.primaryCard ? hasOpenComposerPopup() : false;
    const needSbSync = !!(isFullSync || flags.f || flags.s || flags.r);
    const sbElMeasured = needSbSync ? qs(D, '[data-testid="conversation-list-sidebar"]') : null;
    const sbOverlayPlan = needSbSync && cfg.sidebarRestyle !== false ? measureSidebarOverlayScrollbar(sbElMeasured) : null;
    const ovCenterPlans = (isFullSync || flags.f || flags.r || flags.o) ? hostEnhancerCtl.measureOverviewChatCenter?.() || null : null;
    return { inHome, inHero, formalConv, curCascadeId, isConvSwap, isAsyncConvEntry, homeComposerSampled, sidebarSnap, visibleChangedHeaders, lensOverlays, caretList, modelPanelNow, modelPosMetric, modelOverlayChanged, cPlan, composerPopupOpen, sbElMeasured, sbOverlayPlan, ovCenterPlans };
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
    const t0 = freezeNowMs();
    lastEnhancerSyncAt = Date.now();
    const mask = { ...enhancerDirty };
    resetEnhancerDirty();
    try { hostEnhancerCtl.sync?.(mask.f ? undefined : mask); } catch {}
    markPrismTask('hostEnhancer', t0);
  };
  let lastSyncMutAt = 0;
  const queueHostEnhancerAsync = () => {
    if (destroyed || enhancerSyncRaf) return;
    if (!D.hidden && typeof requestAnimationFrame === 'function') {
      enhancerSyncRaf = requestAnimationFrame(() => {
        enhancerSyncRaf = 0;
        if (!destroyed && freezeNowMs() - lastSyncMutAt < 2.2) {
          enhancerSyncRaf = requestAnimationFrame(() => { enhancerSyncRaf = 0; flushHostEnhancerSync(); });
          return;
        }
        flushHostEnhancerSync();
      });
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
  let mdReaderCtl = null;
  const isVisDeferredModal = (el) => !!(el && el[K_IC] !== false && !el.hidden && el.style?.display !== 'none' && ga(el, 'data-open') !== '0');
  const isMdReaderDomOpen = () => !!(
    mdReaderCtl?.isOpen?.() ||
    isVisDeferredModal(byId('ag-prism-md-modal')) ||
    isVisDeferredModal(byId('ag-prism-img-lightbox'))
  );
  const syncDeferredStyleSheets = (measured, effectiveFull = false, flags = null) => {
    const stCss = byId('ag-prism-settings-v101-css');
    if (stCss && (!stCss.disabled || effectiveFull || !flags || flags.g || flags.o || flags.r)) {
      const secEl = byId(SETTINGS_SEC_ID);
      syncDeferredSheetState('ag-prism-settings-v101-css', !!((secEl && secEl[K_IC] !== false) || qs(D, '[role="dialog"]')));
    }
    const inHeroNow = measured ? !!(measured.inHero) : !!(homeStudioCtl.wasHero() || qs(D, '.agy-home [data-testid="home-greeting"]'));
    const homeEnable = !!(inHeroNow && cfg.homeLayout === 'studio');
    syncDeferredSheetState('ag-prism-home-studio-css', homeEnable);
    syncDeferredSheetState('ag-prism-studio-v101-css', homeEnable);
    syncDeferredSheetState('ag-prism-md-reader-css', isMdReaderDomOpen());
  };

  const runSync = (forceFull = false) => {
    if (destroyed) return;
    const t0 = freezeNowMs();
    if (forceFull) markAllDirty();

    const flags = { ...dirtyFlags };
    const collapsibleScope = dirtyCollapsibleTargets.size > 0 ? new Set(dirtyCollapsibleTargets) : null;
    const bgCmdNodes = dirtyBgCmds.size > 0 ? AF(dirtyBgCmds) : null;
    const turboRoots = dirtyTurboRoots.size > 0 ? AF(dirtyTurboRoots) : null;
    dirtyCollapsibleTargets.clear();
    dirtyBgCmds.clear();
    dirtyTurboRoots.clear();
    setAllDirty(false);

    const prevWasInHome = streamChoreoCtl.heroState.wasInHome;
    const prevWasInConv = streamChoreoCtl.heroState.wasInFormalConv;
    const effectiveFull = !!(forceFull || flags.f);
    if (effectiveFull) {
      trackedPopupEls.clear();
      seedTrackedPopups(D);
    }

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
      streamChoreoCtl.cancelDeferredHydration?.();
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
      if (effectiveFull || routeJumped || flags.r || flags.l) {
        stampCollapsibleBodies(effectiveFull || routeJumped || flags.r ? D : collapsibleScope);
      }
      if (effectiveFull || turboRoots) {
        syncHostTurbo(effectiveFull ? D : turboRoots);
      }
      if (effectiveFull || flags.r || flags.s || flags.a || !axE || axE[K_IC] === false) {
        syncAuxSplit();
      }

      const wantHomeSheets = Boolean(measured.inHero && cfg.homeLayout === 'studio');
      syncDeferredSheetState('ag-prism-home-studio-css', wantHomeSheets);
      syncDeferredSheetState('ag-prism-studio-v101-css', wantHomeSheets);
      if (cfg.homeLayout === 'studio' && (measured.inHero || measured.inHome) && !isHomeStudioChannelReady()) {
        requestHomeStudioChannelIfNeeded();
      }
      if (flags.f || flags.r || measured.inHero !== homeStudioCtl.wasHero()) {
        const prevHero = homeStudioCtl.wasHero();
        homeStudioCtl.syncGreeting(measured.inHero);
        if (cfg.homeLayout !== 'studio') {
          homeStudioCtl.unmountPanelSeat();
        } else if (measured.inHero) {
          homeStudioCtl.renderHomePanel();
        } else {
          homeStudioCtl.parkPanelSeat();
        }
        if (lifecycleStarted && !destroyed && prevHero !== homeStudioCtl.wasHero()) restartPollTimer();
      }

      const modelPanelNow = measured.modelPanelNow;
      const modelOverlayChanged = measured.modelOverlayChanged;
      if (effectiveFull || flags.c || flags.o) {
        hadModelPanelOpen = !!(modelPanelNow);
        syncModelMenuRootAttrs(modelPanelNow, measured.modelPosMetric);
      }
      const forceSparks = !!(effectiveFull || flags.tk || flags.r);
      if (flags.f || flags.c || modelOverlayChanged) {
        syncComposers(measured, deferHeavyConvWork, forceSparks);
      } else if (!deferHeavyConvWork && (flags.tk || flags.r)) {
        streamChoreoCtl.syncThinkingSparks?.(latestPrimaryModelInfo, latestPaneModelMap, true);
      }
      if (flags.f || flags.r || flags.s || flags.c) {
        streamChoreoCtl.syncHeroRouteChoreography?.(measured);
      } else if (flags.cf) {
        streamChoreoCtl.syncHeroCCaustics?.(measured.visibleChangedHeaders);
      }
      if (effectiveFull || flags.s || flags.r) {
        if (sidebarCollapsedState && cfg.sidebarRestyle !== false) {
          cachedSidebarPaneEl = null;
          syncSidebarCollapsedAttr(true);
        }
        const sbNow = measured.sbElMeasured || qs(D, '[data-testid="conversation-list-sidebar"]');
        boostSidebarVirtualizer(sbNow);
        syncSidebarDateGroups(effectiveFull, sbNow, measured.sbOverlayPlan);
      }
      if (!deferHeavyConvWork && (flags.f || flags.r || flags.c || flags.l)) {
        streamChoreoCtl.syncDualStreamEngine?.();
      }
      if (flags.f || flags.o) {
        streamChoreoCtl.syncLensOverlayOrigins?.(measured.lensOverlays);
      }

      if (deferHeavyConvWork) {
        const expectedConv = measured.formalConv;
        const expectedCid = measured.curCascadeId || '';
        const verifyTargetConv = () => {
          if (destroyed) return null;
          const convNow = streamChoreoCtl.findFormalConvView?.() || null;
          if (!convNow) return null;
          const nowCid = ga(convNow, 'data-cascade-id') || resolveCascadeId(null) || '';
          if (convNow !== expectedConv || (expectedCid && nowCid && nowCid !== expectedCid)) {
            dirtyFlags.r = true;
            scheduleSync();
            return null;
          }
          return convNow;
        };
        streamChoreoCtl.scheduleDeferredConvEntry?.(
          () => {
            const t0 = freezeNowMs();
            const convNow = verifyTargetConv();
            if (!convNow) return false;
            const hdrs = streamChoreoCtl.measureVisibleChangedHeaders?.() || [];
            runGuardedMut(() => {
              stampBgCmdWrap(convNow);
              stampCollapsibleBodies(convNow);
              streamChoreoCtl.syncThinkingSparks?.(latestPrimaryModelInfo, latestPaneModelMap, true);
              streamChoreoCtl.syncDualStreamEngine?.();
              streamChoreoCtl.syncHeroCCaustics?.(hdrs);
            });
            scheduleHostEnhancerSync(false, { f: true });
            smoothCaretCtl.queue(false, false, false);
            markPrismTask('deferredConv', t0);
            return true;
          },
          16,
          () => {
            const t0 = freezeNowMs();
            if (!verifyTargetConv()) return;
            const unfolded = streamChoreoCtl.syncWorkedForAutoUnfold?.();
            if (unfolded) {
              runGuardedMut(() => {
                stampCollapsibleBodies(Array.isArray(unfolded) ? unfolded : D);
                streamChoreoCtl.syncThinkingSparks?.(latestPrimaryModelInfo, latestPaneModelMap, true);
              });
            }
            markPrismTask('autoUnfold', t0);
          }
        );
      }
      if (flags.f || flags.g) {
        ensureSettingsSection();
      }
      syncDeferredStyleSheets(measured, effectiveFull, flags);
      let pbH;
      if (flags.f || flags.r || flags.t || (flags.c && (!(pbH = pulseBridgeInst?.getActiveHost?.()) || pbH[K_IC] === false))) {
        ensurePulseBridge(!!(flags.f || flags.t));
      }
      if (measured.ovCenterPlans) {
        try { hostEnhancerCtl.applyOverviewChatCenter?.(measured.ovCenterPlans); } catch {}
      }
      lastSyncMutAt = freezeNowMs();
    });
    if (!deferHeavyConvWork && (flags.f || flags.r || flags.l || flags.b || flags.t || flags.s || flags.g || flags.o)) {
      const enhFlags = routeJumped ? { ...flags, f: true } : flags;
      scheduleHostEnhancerSync(!!(flags.f || routeJumped || flags.g || flags.o || (flags.t && !isConvRunning())), enhFlags);
    }
    if (!deferHeavyConvWork) {
      const unfolded = flags.f || routeJumped
        ? streamChoreoCtl.syncWorkedForAutoUnfold?.()
        : flags.l
        ? streamChoreoCtl.syncWorkedForAutoUnfold?.(collapsibleScope)
        : null;
      if (unfolded) {
        runGuardedMut(() => {
          stampCollapsibleBodies(Array.isArray(unfolded) ? unfolded : D);
          streamChoreoCtl.syncThinkingSparks?.(latestPrimaryModelInfo, latestPaneModelMap, true);
        });
      }
    }

    perfStats.lastSyncMs = +(freezeNowMs() - t0).toFixed(3);
    perfStats.syncCount += 1;
    markPrismTask('runSync', t0);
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

  let lastStorePath = '', lastStoreCid = '';
  function onStoreChanged() {
    if (D.hidden) {
      pendingHiddenFullSync = true;
      return;
    }
    const curPath = W.location?.pathname || '';
    const pathChanged = curPath !== lastStorePath;
    lastStorePath = curPath;
    if (cfg.homeLayout === 'studio' && (homeStudioCtl.wasHero() || (pathChanged && qs(D, '.agy-home')))) {
      homeStudioCtl.scheduleUsageRollupRefresh(1800);
    }
    let cidChanged = false;
    const st = cachedStore?.getState?.();
    if (st) {
      const cs = st.conversation?.convoState;
      const cid = cs?.type === 'active' ? cs.cascadeId || '' : cs?.type === 'subagent' ? cs.childConversationId || '' : '';
      const entry = cid
        ? st.trajectorySummaries?.summaries?.[cid] ?? st.cascadeTrajectorySummaries?.[cid] ?? null
        : null;
      const sum = entry?.summary || entry || {};
      const snapKey = [
        curPath,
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
      cidChanged = cid !== lastStoreCid;
      lastStoreCid = cid;
    }
    if (pathChanged || cidChanged || !st) dirtyFlags.c = dirtyFlags.r = true;
    else dirtyFlags.s = dirtyFlags.tk = true;
    scheduleSync();
  }

  const freezeNowMs = () => (typeof performance === 'object' && isFn(performance.now) ? performance.now() : Date.now());
  let lastPrismTag = '', lastPrismEnd = 0, lastPrismMs = 0;
  const markPrismTask = (tag, t0) => { const t1 = freezeNowMs(), d = t1 - t0; if (d >= 1.5 || t1 - lastPrismEnd > 48) { lastPrismTag = tag; lastPrismEnd = t1; lastPrismMs = d; } };
  const freezeRing = [], freezeQueue = [], freezeObservers = [];
  const FREEZE_INPUT_EVS = new Set(['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'click', 'contextmenu', 'wheel', 'input', 'paste']);
  let freezeIdleId = null, freezeFlushTm = null, probeRaf = 0, probePrev = 0, probeUntil = 0, minFrameDt = 16.7, burstDrops = 0, lastFreezeAct = '', lastFreezeTgt = '';
  const isFreezePaused = () => destroyed || D.hidden || ga(de(), BLUR_ATTR) === '1';
  const describeFreezeTarget = (el) => {
    if (!el) return '';
    const tag = el.tagName ? String(el.tagName).toLowerCase() : '';
    const id = el.id ? '#' + el.id : '';
    const tid = tidOf(el) || tidOf(el[K_PE]);
    if (!id && !tid && isElementLike(el)) {
      const c0 = (ga(el, 'class') || '').trim().split(/\s+/)[0] || '', aTid = tidOf(cl(el, '[data-testid]'));
      return (tag + (c0 ? '.' + c0.slice(0, 24) : '') + (aTid ? '[@' + aTid + ']' : '')).slice(0, 64);
    }
    return (tag + id + (tid ? '[' + tid + ']' : '')).slice(0, 56);
  };
  const cancelFreezeFlush = () => {
    if (freezeIdleId !== null) { try { W.cancelIdleCallback?.(freezeIdleId); } catch {} freezeIdleId = null; }
    if (freezeFlushTm !== null) { CT(freezeFlushTm); freezeFlushTm = null; }
  };
  const scheduleFreezeFlush = () => {
    if (destroyed || freezeIdleId !== null || freezeFlushTm !== null || !freezeQueue.length || !isFn(W.__agPrismReportFreeze)) return;
    if (typeof W.requestIdleCallback === 'function') freezeIdleId = W.requestIdleCallback(() => { freezeIdleId = null; flushFreezeQueue(); }, { timeout: 2500 });
    else freezeFlushTm = ST(() => { freezeFlushTm = null; flushFreezeQueue(); }, 1500);
  };
  function flushFreezeQueue() {
    cancelFreezeFlush();
    if (destroyed || !freezeQueue.length) return;
    if (isFn(W.__agPrismReportFreeze)) {
      const batch = freezeQueue.splice(0, 24);
      try { W.__agPrismReportFreeze(SJ({ v: 1, url: String(W.location?.pathname || '').slice(0, 96), events: batch })); } catch {}
    }
    if (freezeQueue.length > 0) scheduleFreezeFlush();
  }
  const pushFreezeEvent = (ev) => {
    if (destroyed) return;
    freezeRing.push(ev); if (freezeRing.length > 60) freezeRing.shift();
    freezeQueue.push(ev); if (freezeQueue.length > 48) freezeQueue.shift();
    if (isFn(W.__agPrismReportFreeze) && freezeIdleId === null && freezeFlushTm === null) scheduleFreezeFlush();
  };
  const cancelFreezeProbe = () => {
    if (probeRaf) { try { W.cancelAnimationFrame?.(probeRaf); } catch {} probeRaf = 0; }
    probePrev = 0;
  };
  const stepFreezeProbe = (ts) => {
    probeRaf = 0;
    if (isFreezePaused()) { probePrev = 0; return; }
    const t = Number(ts) || freezeNowMs();
    if (probePrev > 0) {
      const dt = t - probePrev;
      if (dt >= 2.2 && dt < minFrameDt) minFrameDt = dt;
      if (dt >= 18 && dt < 50 && dt >= minFrameDt * 2.4 && burstDrops < 5) {
        burstDrops += 1;
        const base = Math.max(3.2, minFrameDt);
        pushFreezeEvent({ k: 'frame-drop', ts: Date.now(), dur: Math.round(dt * 10) / 10, dropped: Math.max(1, Math.round(dt / base) - 1), hzEst: Math.round(1000 / base), act: lastFreezeAct, tgt: lastFreezeTgt });
      }
    }
    probePrev = t;
    if (t < probeUntil) probeRaf = W.requestAnimationFrame(stepFreezeProbe);
    else probePrev = 0;
  };
  const armFreezeProbe = (act, tgtEl) => {
    if (isFreezePaused()) return;
    probeUntil = freezeNowMs() + 550; lastFreezeAct = act; lastFreezeTgt = describeFreezeTarget(tgtEl); burstDrops = 0;
    if (!probeRaf && typeof W.requestAnimationFrame === 'function') { probePrev = 0; probeRaf = W.requestAnimationFrame(stepFreezeProbe); }
  };
  let wheelGuardUntil = 0, wheelGuardX = -9999, wheelGuardY = -9999;
  const onWinWheelFreeze = (ev) => {
    try {
      if (destroyed) return;
      wheelGuardUntil = freezeNowMs() + 135;
      if (ev) { wheelGuardX = Number(ev.clientX); wheelGuardY = Number(ev.clientY); }
      armFreezeProbe('wheel', ev?.target);
    } catch {}
  };
  const onWinPointerOver = (ev) => {
    try {
      if (destroyed || !(wheelGuardUntil > 0)) return;
      if (freezeNowMs() >= wheelGuardUntil) { wheelGuardUntil = 0; return; }
      if (ev && Number.isFinite(wheelGuardX) && (Math.abs(Number(ev.clientX) - wheelGuardX) >= 2 || Math.abs(Number(ev.clientY) - wheelGuardY) >= 2)) {
        wheelGuardUntil = 0;
        return;
      }
      const t = ev?.target;
      if (t && isElementLike(t) && cl(t, '[data-testid="overlay-scrollbar"], [data-overlay-scrollbar-track]')) return;
      ev?.stopImmediatePropagation?.();
      ev?.stopPropagation?.();
    } catch {}
  };
  const addFreezePo = (opts, fn) => {
    try {
      const po = new W.PerformanceObserver((list) => { if (!isFreezePaused()) try { fn(list.getEntries()); } catch {} });
      po.observe(opts); freezeObservers.push(po);
    } catch {}
  };
  const startFreezeFlight = () => {
    W.__agPrismFreezeFlight = { getRecent: () => freezeRing.slice(), clear: () => { freezeRing.length = 0; freezeQueue.length = 0; cancelFreezeFlush(); }, flush: flushFreezeQueue };
    if (!isFn(W.PerformanceObserver)) return;
    addFreezePo({ type: 'long-animation-frame', buffered: false }, (entries) => {
      for (const e of entries) {
        if (!e || !(e.duration >= 50)) continue;
        const raw = e.scripts && e.scripts.length ? AF(e.scripts) : [];
        raw.sort((a, b) => (Number(b?.duration) || 0) - (Number(a?.duration) || 0));
        const scripts = raw.slice(0, 2).map((s) => ({
          fn: String(s.sourceFunctionName || '').slice(0, 48), inv: String(s.invoker || '').slice(0, 56), invType: String(s.invokerType || '').slice(0, 24),
          src: String(s.sourceURL || '').split(/[\\/]/).pop().slice(0, 48), pos: s.sourceCharPosition != null && s.sourceCharPosition !== '' && Number(s.sourceCharPosition) >= 0 ? Number(s.sourceCharPosition) : -1,
          ms: Math.round(s.duration || 0), fsl: Math.round(s.forcedStyleAndLayoutDuration || 0),
        }));
        const ev = { k: 'loaf', ts: Date.now(), dur: Math.round(e.duration), block: Math.round(e.blockingDuration || 0), styleMs: e.styleAndLayoutStart > 0 ? Math.max(0, Math.round(e.startTime + e.duration - e.styleAndLayoutStart)) : 0, uiWaitMs: e.firstUIEventTimestamp > 0 ? Math.max(0, Math.round(e.startTime - e.firstUIEventTimestamp)) : 0, scripts };
        if (lastPrismEnd >= e.startTime && lastPrismMs >= 1.5) ev.prism = lastPrismTag + ':' + Math.round(lastPrismMs) + 'ms';
        pushFreezeEvent(ev);
      }
    });
    addFreezePo({ type: 'event', durationThreshold: 16, buffered: false }, (entries) => {
      for (const e of entries) {
        if (!e || !FREEZE_INPUT_EVS.has(e.name)) continue;
        const delayMs = Math.max(0, Math.round((e.processingStart || e.startTime) - e.startTime));
        const procMs = Math.max(0, Math.round((e.processingEnd || e.startTime) - (e.processingStart || e.startTime)));
        const dur = Math.round(e.duration || 0);
        if (dur >= 24 || delayMs >= 14) pushFreezeEvent({ k: 'input', ts: Date.now(), ev: e.name, dur, delayMs, procMs, paintMs: Math.max(0, dur - delayMs - procMs), tgt: describeFreezeTarget(e.target) });
      }
    });
    addFreezePo({ type: 'layout-shift', buffered: false }, (entries) => {
      for (const e of entries) {
        if (e && !e.hadRecentInput && e.value >= 0.015) pushFreezeEvent({ k: 'cls', ts: Date.now(), dur: 0, score: Math.round(e.value * 10000) / 10000, tgt: describeFreezeTarget(e.sources?.[0]?.node) });
      }
    });
  };
  const teardownFreezeFlight = () => {
    cancelFreezeProbe(); cancelFreezeFlush();
    while (freezeObservers.length) { try { freezeObservers.pop()?.disconnect?.(); } catch {} }
    freezeRing.length = 0; freezeQueue.length = 0;
    try { if (W.__agPrismFreezeFlight) delete W.__agPrismFreezeFlight; } catch { W.__agPrismFreezeFlight = undefined; }
  };

  // ── Event Handlers ─────────────────────────────────────────────────────
  let blurTm = 0;
  let blurWakeTm = 0;
  let paceBootRaf = 0;
  const clearWinBlur = () => {
    try {
      if (blurTm) { CT(blurTm); blurTm = 0; }
      const h = de();
      if (ha(h, BLUR_ATTR)) {
        runGuardedMut(() => ra(h, BLUR_ATTR));
        if (!destroyed && !blurWakeTm) {
          blurWakeTm = ST(() => {
            blurWakeTm = 0;
            if (destroyed || D.hidden || ha(de(), BLUR_ATTR)) return;
            try { msRig?.syncPowerState?.(); } catch {}
            try { W.__agPrismTelemetry?.refresh?.(); } catch {}
            runPollCheck();
          }, 80);
        }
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
      cancelFreezeProbe();
      if (blurWakeTm) { CT(blurWakeTm); blurWakeTm = 0; }
      if (splitDragActive) {
        invalidateSbRectCache();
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
      if (wheelGuardUntil > 0 && ev && (Math.abs(Number(ev.clientX) - wheelGuardX) >= 2 || Math.abs(Number(ev.clientY) - wheelGuardY) >= 2)) {
        wheelGuardUntil = 0;
      }
      if (destroyed || ha(de(), BLUR_ATTR)) return;
      if (ev) {
        lastPointerPos.x = Number(ev.clientX);
        lastPointerPos.y = Number(ev.clientY);
      }
    } catch {}
  };
  const onWinPointerUp = () => {
    try {
      if (destroyed || !splitDragActive) return;
      invalidateSbRectCache();
    splitDragActive = false;
      scheduleResizingEnd();
    } catch {}
  };

  const onWinResize = () => {
    try {
      if (destroyed) return;
      invalidateSbRectCache();
      const ovPlan = hostEnhancerCtl.measureOverviewChatCenter?.() || null;
      bumpResizingPulse();
      clearModelPosLock();
      if (ovPlan) try { hostEnhancerCtl.applyOverviewChatCenter?.(ovPlan); } catch {}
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
      if (D.hidden) cancelFreezeProbe();
      if (destroyed || D.hidden) return;
      if (typeof D.hasFocus !== 'function' || D.hasFocus()) clearWinBlur();
      if (pendingHiddenFullSync) {
        pendingHiddenFullSync = false;
        markAllDirty();
        scheduleSync();
      } else {
        runPollCheck();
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
    const m = SLASH_CMD_RE.exec(String(ed?.[K_TC] ?? ed?.value ?? '').trim());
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
      armFreezeProbe('keydown', ev.target);
      const k = ev.key;
      const isCtrlDigit = (ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && !ev.repeat && k && k.length === 1 && k >= '1' && k <= '9';
      if (k !== 'Enter' && k !== '[' && !isCtrlDigit) return;
      if (byId('ag-prism-img-lightbox') || byId('ag-prism-md-modal')) return;
      if (isCtrlDigit && !cl(ev.target, '[role="dialog"], .monaco-editor, .xterm')) {
        const sb = qs(D, '[data-testid="conversation-list-sidebar"]');
        if (sb) {
          const idx = Number(ev.key) - 1;
          const idxNode = qs(sb, `[data-index="${idx}"]`);
          const rows = qa(sb, '[data-testid="conversation-row-sidebar"]');
          const row = idxNode ? (tidOf(idxNode) === 'conversation-row-sidebar' ? idxNode : qs(idxNode, '[data-testid="conversation-row-sidebar"]')) : (!(sb.scrollTop > 16) ? rows[idx] : null);
          if (!(sb.scrollTop <= 0 && rows.length && idx >= rows.length) && (!row || !isSidebarRowActive(row))) {
            armChatSwitchVeil();
          }
        }
      }
      const ibEnter = ev.key === 'Enter' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.isComposing && ev.keyCode !== 229
        ? cl(ev.target, `${S_IB} [contenteditable="true"]`)
        : null;
      if (ibEnter) {
        let hasLayoutRects;
        const isVisSlash = (el) => {
          if (!isPopupOpenNow(el)) return false;
          if (hasLayoutRects === undefined) hasLayoutRects = Boolean(de()?.getClientRects?.().length);
          return !hasLayoutRects || !el.getClientRects || el.getClientRects().length > 0;
        };
        let slashOpen = false;
        const taItem0 = byId('typeahead-item-0');
        if (taItem0 && isVisSlash(taItem0)) slashOpen = true;
        for (const el of trackedPopupEls) {
          if (slashOpen) break;
          if (!el || el[K_IC] === false) { trackedPopupEls.delete(el); continue; }
          const smEl = tidOf(el) === 'slash-command-menu' ? el : qs(el, '[data-testid="slash-command-menu"]');
          if (smEl && isVisSlash(smEl)) { slashOpen = true; break; }
        }
        if (!slashOpen) {
          const taMenu = byId('typeahead-menu');
          if (taMenu) {
            const smTa = tidOf(taMenu) === 'slash-command-menu' ? taMenu : qs(taMenu, '[data-testid="slash-command-menu"]');
            if (smTa) { trackedPopupEls.add(smTa); if (isVisSlash(smTa)) slashOpen = true; }
          }
        }
        if (!slashOpen) {
          const ibBox = cl(ibEnter, S_IB);
          if (ibBox) {
            for (const smIb of qa(ibBox, '[data-testid="slash-command-menu"]')) {
              trackedPopupEls.add(smIb);
              if (isVisSlash(smIb)) { slashOpen = true; break; }
            }
          }
        }
        if (!slashOpen && (ibEnter[K_TC] || '').includes('/')) {
          const allSlash = qa(D, '[data-testid="slash-command-menu"]');
          for (let i = 0; i < allSlash.length; i++) {
            const sm = allSlash[i];
            trackedPopupEls.add(sm);
            if (isVisSlash(sm)) { slashOpen = true; break; }
          }
        }
        if (slashOpen) return;
        trackActivePaneFromTarget(ev.target, false);
        dispatchComposerSubmit(ev.target);
        return;
      }
      if (ev.key === '[' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !isEditableTarget(ev.target) && !cl(ev.target, '[role="dialog"], .monaco-editor')) {
        const html = de();
        if (!html || cfg.sidebarRestyle === false) return;
        const nextCollapsed = !sidebarCollapsedState;
        runGuardedMut(() => syncSidebarCollapsedAttr(nextCollapsed));
      }
    } catch {}
  };

  const isPulseHostNode = (n) => !!(n && (n.id === 'ag-prism-pulse-bar' || n.id === 'ag-pulse-status-bar' || ha(n, 'data-ag-prism-pulse-bar') || ga(n, 'data-ag-prism-fallback') === '1' || ga(n, 'data-ag-pulse-bar') === 'true'));

  const onWinClick = (ev) => {
    try {
      if (destroyed) return;
      if (ev?.isTrusted !== false) armFreezeProbe('click', ev?.target);
      if (!ev?.target?.closest) return;
      const t = ev.target;
      const hitPulse = isPulseHostNode(t) ? t : cl(t, PULSE_HOST_SEL) || (isFn(ev.composedPath) ? ev.composedPath().find(isPulseHostNode) : null);
      if (hitPulse) {
        try { W.__agPrismTelemetry?.setActiveBar?.(hitPulse); } catch {}
        try { (pulseBridgeInst || W.__agCsPulseBridgeInst)?.setActiveHost?.(hitPulse); } catch {}
        ST(() => { if (!destroyed) syncContextCardOpenNotify(); }, 28);
      } else if (wasContextCardOpen) {
        ST(() => { if (!destroyed) syncContextCardOpenNotify(); }, 28);
      }
      const sendBtn = cl(t, '[data-testid="input-send-button"], [data-testid="send-button"]');
      if (sendBtn && !sendBtn.disabled) {
        trackActivePaneFromTarget(sendBtn, false);
        dispatchComposerSubmit(sendBtn);
      }
      const copyBtn = cl(t, 'pre button, button[aria-label*="Copy" i], button[aria-label*="Копир" i]');
      if (copyBtn && !copyBtn.disabled) {
        notifyMascot('code-copied');
      }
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
      wheelGuardUntil = 0;
      wakeWinBlur();
      if (!destroyed) armFreezeProbe('pointerdown', ev?.target);
      const t = ev?.target;
      if (t?.closest) {
        trackActivePaneFromTarget(t, true);
        const sbRow = cl(t, '[data-testid="conversation-row-sidebar"]');
        if (sbRow) streamChoreoCtl.lockSidebarRowRunningOnPointerDown?.(sbRow);
        const veilRow = sbRow || cl(t, '[data-testid="conversation-list-sidebar"] .agy-sidebar-row, [data-testid="conversation-row-history"]');
        if (veilRow && (ev.button == null || ev.button === 0) && !isInnerSidebarRowAction(t, veilRow) && !isSidebarRowActive(veilRow)) {
          armChatSwitchVeil();
        }
        if (isSplitResizeHandle(t)) {
          splitDragActive = true;
          isResizingActive = true;
          if (resizeEndTm) CT(resizeEndTm);
          resizeEndTm = ST(() => finishResizing(true), 10000);
        }
        if (isMotionStandardOrUltra() && !cl(t, '[role="dialog"]')) {
          const triggerEl = cl(t, 'button, [role="button"], [data-testid]'), hasXY = Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY);
          if (triggerEl || hasXY) streamChoreoCtl.heroState.lastTriggerOrigin = { el: triggerEl || null, x: hasXY ? ev.clientX : NaN, y: hasXY ? ev.clientY : NaN, at: performance.now() };
        }
      }
      notifyMascot('activity', {});
      if (cfg.smoothCaret !== false) smoothCaretCtl.queue(false);
    } catch {}
  };

  const MODIFIER_ONLY_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);

  const CARET_NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Backspace', 'Delete', 'Enter']);
  const LAYOUT_TRANS_PROPS = new Set(['height', 'max-height', 'min-height', 'width', 'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right', 'margin', 'margin-top', 'margin-bottom', 'flex-basis', 'grid-template-rows']);

  const onDocCaretEvent = (ev) => {
    try {
      const type = ev?.type || '';
      if (type === 'scroll' && ev?.target !== D && !ev?.target?.contains?.(D.activeElement)) return;
      if (type === 'focusin') trackActivePaneFromTarget(ev?.target, true);
      if (type === 'keyup' && (!ev?.key || !CARET_NAV_KEYS.has(ev.key))) return;
      if (type === 'keydown' && ev?.key && MODIFIER_ONLY_KEYS.has(ev.key)) return;
      if (type === 'scroll' || type === 'selectionchange' || type === 'keydown' || type === 'keyup' || type === 'mouseup') {
        const ae = D.activeElement;
        if (!ae || (ae.contentEditable !== 'true' && ga(ae, 'contenteditable') !== 'true' && ae.tagName !== 'TEXTAREA' && ae.tagName !== 'INPUT')) return;
        if (!cl(ae, S_IB)) return;
        if (type === 'scroll') {
          const st = ev?.target;
          if (st && st !== ae && !ae.contains?.(st) && (st === D || st === de() || st === D.body || tidOf(st) === 'autoscroll-viewport' || !st.contains?.(ae))) return;
        }
      }
      const isTyping = type === 'input' || type === 'compositionupdate' || type === 'compositionend';
      smoothCaretCtl.queue(isTyping, false, type === 'focusin', type === 'scroll');
      if (type === 'input' && cl(ev?.target, S_IB)) {
        try { msRig?.onUserType?.(typeof ev?.data === 'string' ? ev.data : ''); } catch {}
      }
    } catch {}
  };

  const onDocTransitionEnd = (ev) => {
    try {
      if (cfg.smoothCaret === false) return;
      const t = ev?.target;
      if (!t || clHas(t, 'ag-cs-smooth-caret')) return;
      if (ev?.propertyName && !LAYOUT_TRANS_PROPS.has(ev.propertyName)) return;
      const ae = D.activeElement;
      if (!ae || (ae.contentEditable !== 'true' && ga(ae, 'contenteditable') !== 'true' && ae.tagName !== 'TEXTAREA' && ae.tagName !== 'INPUT')) return;
      if (cl(t, S_IB)) smoothCaretCtl.queue(false, false, false);
    } catch {}
  };

  const ATTR_OBSERVED_TIDS = new Set([
    'conversation-view', 'conversation-row-sidebar', 'worked-for-collapsible', 'thinking-collapsible-trigger',
    'changed-files-card-header', T_RP, T_TK, T_SQ, T_QM, 'step-plan', 'step-plan-item', 'step-plan-chip', 'toggle-aux-sidebar', 'toggle-maximize-pane',
    'permissions-menu', 'slash-command-menu', 'fastpick',
  ]);

  const observer = new MutationObserver((mutations) => {
    try {
      if (destroyed || internalDomMutating || streamChoreoCtl.isStreamMutating?.() || !mutations || mutations.length === 0) return;

      if (D.hidden) {
        for (let i = 0; i < mutations.length; i++) {
          if (!isOwnPluginMutation(mutations[i])) {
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
          const tgt = m.target;
          if (tgt === D.body || tgt === de()) {
            if (/^data-has-(?:drawer-)?browser-hole$/.test(m.attributeName)) { dirtyFlags.r = anyRelevant = true; continue; }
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
            if (!isOwnPluginNode(tgt) && !isHoverCardNode(tgt)) dirtyFlags.c = anyRelevant = true;
            continue;
          }
          const tid = tidOf(tgt);
          if (tid && tid.startsWith('settings-nav-item-') && m.attributeName === 'class') {
            dirtyFlags.g = anyRelevant = true;
            continue;
          }
          const isPopupAttr = m.attributeName === 'class' || m.attributeName === 'hidden' || m.attributeName === 'data-state' || m.attributeName === 'aria-hidden' || m.attributeName === 'aria-expanded';
          if (isPopupAttr && !isOwnPluginNode(tgt) && !isHoverCardNode(tgt)) {
            if (isPopupMenuEl(tgt)) {
              trackedPopupEls.add(tgt);
              dirtyFlags.c = anyRelevant = true;
              continue;
            }
            if (tgt.id === 'typeahead-menu' || ha(tgt, 'data-base-ui-portal') || ha(tgt, 'data-radix-portal') || ha(tgt, 'data-floating-ui-portal')) {
              seedTrackedPopups(tgt);
              dirtyFlags.c = anyRelevant = true;
              continue;
            }
            const isSmallWrap = tgt.id !== 'root' && tgt.id !== 'app' && tid !== 'conversation-view' && !clHas(tgt, 'monaco-workbench');
            if (isSmallWrap) {
              let hitPopup = false;
              if (trackedPopupEls.size > 0) {
                for (const pm of trackedPopupEls) {
                  if (!pm || pm[K_IC] === false) { trackedPopupEls.delete(pm); continue; }
                  if (tgt.contains?.(pm)) { hitPopup = true; break; }
                }
              }
              if (!hitPopup && (m.attributeName === 'hidden' || m.attributeName === 'data-state' || m.attributeName === 'aria-hidden') && tgt.firstElementChild && qs(tgt, POPUP_MENU_SEL)) {
                seedTrackedPopups(tgt);
                hitPopup = true;
              }
              if (hitPopup) {
                dirtyFlags.c = anyRelevant = true;
                if (!ATTR_OBSERVED_TIDS.has(tid)) continue;
              }
            }
          }
          const isClrWrap = (m.attributeName === 'class' || m.attributeName === 'hidden') && (ha(tgt, A_TK) || ha(tgt, A_Q) || seenClrWraps.has(tgt));
          if (!ATTR_OBSERVED_TIDS.has(tid) && !isClrWrap) continue;
          if (isOwnPluginNode(tgt) || isHoverCardNode(tgt)) continue;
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
          if (tagU(tgt) === 'STYLE' && !tgt.id && ga(tgt, TS_A) !== '1' && ga(tgt, DEDUP_STYLE_ATTR) !== '1') {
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
                isOwnPluginNode(tgt) || isHoverCardNode(tgt) || cl(tgt, '[contenteditable="true"], [data-lexical-editor="true"]')
                  ? { skip: true }
                  : {
                      skip: false,
                      inConv: !!(cl(tgt, '[data-testid="conversation-view"]')),
                      inComp: !!(cl(tgt, S_IB)),
                      inSide: !!(cl(tgt, 'aside, [data-testid="conversation-list-sidebar"], [data-testid="sidebar-split"]')),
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
              if (!isElementLike(node) || isOwnPluginNode(node) || isHoverCardNode(node)) continue;
              if (isAdd && tgt === D.body && tidOf(node) === 'overlay-scrollbar') {
                queueSidebarOverlayScrollbarSync();
                continue;
              }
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
        scheduleSync();
      }
    } catch {}
  });
  mainObserver = observer;

  const STEPPED_ANIM_PACER = {
    'ag-cs-row-text-shimmer': { duration: 1500, easing: 'steps(45)', syncPhase: true },
    'ag-shimmer-mask': { duration: 1700, easing: 'steps(51)', syncPhase: true },
    'ag-shimmer-track': { duration: 1700, easing: 'steps(51)', syncPhase: true },
    'ag-cs-orbit-spin': { duration: 900, easing: 'steps(27)', syncPhase: true },
    'ag-cs-unread-spark': { duration: 2600, easing: 'steps(26)', syncPhase: true },
    'ag-cs-pulse': { duration: 1500, easing: 'steps(15)', syncPhase: true },
    'ag-viz-dot-pulse': { duration: 1500, easing: 'steps(15)', syncPhase: true },
    'ag-viz-bar-live': { duration: 1500, easing: 'steps(15)', syncPhase: true },
    spin: { easing: 'steps(30)', syncPhase: true, infiniteOnly: true },
    pulse: { easing: 'steps(30)', syncPhase: true, infiniteOnly: true },
    'pulse-strong': { easing: 'steps(30)', syncPhase: true, infiniteOnly: true },
    'skeleton-shimmer': { easing: 'steps(30)', syncPhase: true, infiniteOnly: true },
    'unread-ping': { easing: 'steps(20)', syncPhase: true, infiniteOnly: true },
    agentStateDot: { easing: 'steps(20)', syncPhase: true, infiniteOnly: true },
    agentStateCaret: { easing: 'steps(2)', syncPhase: false, infiniteOnly: true },
  };
  const pacedAnimOriginals = new WeakMap();
  const paceAnimationEffect = (anim) => {
    if (destroyed || !anim || !anim.effect || typeof anim.effect.updateTiming !== 'function') return;
    const name = anim.animationName;
    if (!name) {
      if (typeof anim.effect.getTiming !== 'function') return;
      try {
        const cur = anim.effect.getTiming();
        if (!cur || (cur.iterations !== Infinity && cur.iterations !== 'Infinity')) return;
        if (cur.easing && cur.easing !== 'linear') return;
        if (!pacedAnimOriginals.has(anim)) {
          pacedAnimOriginals.set(anim, { duration: cur.duration, easing: cur.easing });
        }
        anim.effect.updateTiming({ easing: 'steps(20)' });
      } catch {}
      return;
    }
    const spec = STEPPED_ANIM_PACER[name];
    if (!spec) return;
    try {
      const cur = typeof anim.effect.getTiming === 'function' ? anim.effect.getTiming() : null;
      if (spec.infiniteOnly && cur && cur.iterations !== Infinity && cur.iterations !== 'Infinity') return;
      if (!pacedAnimOriginals.has(anim)) {
        pacedAnimOriginals.set(anim, {
          easing: cur?.easing || 'linear',
          duration: cur?.duration,
        });
      }
      const patch = {};
      if (!cur || cur.easing !== spec.easing) patch.easing = spec.easing;
      if (spec.duration && (!cur || cur.duration !== spec.duration)) patch.duration = spec.duration;
      if (patch.easing !== undefined || patch.duration !== undefined) {
        anim.effect.updateTiming(patch);
      }
      if (spec.syncPhase && anim.playState === 'running' && anim.startTime !== 0) {
        anim.startTime = 0;
      }
    } catch {}
  };
  const paceExistingAnimations = () => {
    if (destroyed || typeof D.getAnimations !== 'function') return;
    try {
      const anims = D.getAnimations({ subtree: true });
      for (let i = 0; i < anims.length; i++) paceAnimationEffect(anims[i]);
    } catch {}
  };
  const restoreSteppedAnimations = () => {
    if (typeof D.getAnimations !== 'function') return;
    try {
      const anims = D.getAnimations({ subtree: true });
      for (let i = 0; i < anims.length; i++) {
        const anim = anims[i];
        const orig = pacedAnimOriginals.get(anim);
        if (!orig || !anim.effect || typeof anim.effect.updateTiming !== 'function') continue;
        const patch = { easing: orig.easing || 'linear' };
        if (orig.duration !== undefined) patch.duration = orig.duration;
        anim.effect.updateTiming(patch);
        pacedAnimOriginals.delete(anim);
      }
    } catch {}
  };
  let animStartRaf = 0;
  const pendingAnimEls = new Set();
  const flushAnimStartPace = () => {
    animStartRaf = 0;
    if (destroyed || !pendingAnimEls.size) { pendingAnimEls.clear(); return; }
    const t0 = freezeNowMs();
    const batch = AF(pendingAnimEls);
    pendingAnimEls.clear();
    for (let b = 0; b < batch.length; b++) {
      const el = batch[b];
      if (!el || el.isConnected === false || !isFn(el.getAnimations)) continue;
      try {
        let anims = el.getAnimations();
        if (!anims || !anims.length) anims = el.getAnimations({ subtree: true });
        for (let i = 0; i < anims.length; i++) paceAnimationEffect(anims[i]);
      } catch {}
    }
    markPrismTask('animPace', t0);
  };
  const onDocAnimStart = (ev) => {
    if (destroyed || !ev || !ev.animationName || !STEPPED_ANIM_PACER[ev.animationName]) return;
    const tgt = ev.target;
    if (!tgt || typeof tgt.getAnimations !== 'function') return;
    pendingAnimEls.add(tgt);
    if (!animStartRaf) {
      if (typeof W.requestAnimationFrame === 'function') animStartRaf = W.requestAnimationFrame(flushAnimStartPace);
      else flushAnimStartPace();
    }
  };

  // Strict test contract: NEVER register 'click' or 'mousedown' on D!
  const CAP_PASSIVE = { capture: true, passive: true };
  const CARET_LISTENERS = 'keyup:1|mouseup:0|input:1|selectionchange:1|focusin:0|focusout:0|scroll:0|compositionupdate:1|compositionend:1'.split('|');
  const DOC_LISTENERS = [
    ['pointerdown', onDocPointerDown, CAP_PASSIVE],
    ['transitionend', onDocTransitionEnd, CAP_PASSIVE],
    ['animationstart', onDocAnimStart, CAP_PASSIVE],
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
    ['pointerover', onWinPointerOver, true],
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
    ['wheel', onWinWheelFreeze, CAP_PASSIVE],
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
    streamChoreoCtl.clearTransientTimers?.();
    for (const s of [dirtyCollapsibleTargets, dirtyBgCmds, dirtyTurboRoots, trackedPopupEls]) s.clear();
    if (modelLockRetryTm) { CT(modelLockRetryTm); modelLockRetryTm = 0; }
    if (blurWakeTm) { CT(blurWakeTm); blurWakeTm = 0; }
    if (paceBootRaf) { safe(() => W.cancelAnimationFrame?.(paceBootRaf)); paceBootRaf = 0; }
    if (animStartRaf) { safe(() => W.cancelAnimationFrame?.(animStartRaf)); animStartRaf = 0; }
    invalidateSbRectCache();
    pendingAnimEls.clear();
    clearWinBlur();
    safe(() => {
      cachedSidebarPaneEl = null;
      sidebarCollapsedState = false;
      const htmlEl = de();
      if (htmlEl && ha(htmlEl, SB_COLLAPSED_ATTR)) ra(htmlEl, SB_COLLAPSED_ATTR);
      qa(D, `[${SB_COLLAPSED_ATTR}]`).forEach((e) => ra(e, SB_COLLAPSED_ATTR));
    });
    finishResizing(false);
    unmountCrab();
    if (crabRemoveAttrTimer) { CT(crabRemoveAttrTimer); crabRemoveAttrTimer = 0; }
    for (const t of pulseHealTimers) CT(t);
    pulseHealTimers.clear();
    syncMotionOffStyle(false);
    streamChoreoCtl.disconnectStreamObserver?.();
    streamChoreoCtl.destroy?.();
    if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
    cancelHostEnhancerSync();
    resetEnhancerDirty();
    if (storeDebounce) { CT(storeDebounce); storeDebounce = null; }
    safe(restoreHostTurbo);
    safe(restoreBodyDragStyleGuard);
    safe(restoreSteppedAnimations);
    safe(cancelSidebarOverlayScrollbarSync);
    safe(restoreNativeMdStyleDedup);
    safe(destroyChatSwitchVeil);
    safe(restoreSidebarVirtualizer);
    safe(clearSidebarDateGroups);
    safe(() => smoothCaretCtl.teardown());
    safe(teardownFreezeFlight);
    safe(() => imageLightboxCtl.destroy());
    safe(storeUnsub); storeUnsub = null;
    lastUiConvSlice = lastUiTrajSlice = lastUiCascSlice = lastUiUserSlice = undefined;
    safe(() => observer.disconnect());
    safe(() => { axO?.disconnect?.(); axE?.removeAttribute?.(AX_A); });
    axO = axE = null;
    syncCaretListeners(false);
    for (const [ev, fn, opt] of DOC_LISTENERS) safe(() => D.removeEventListener(ev, fn, opt));
    if (isFn(W.removeEventListener)) for (const [ev, fn, opt] of WIN_LISTENERS) safe(() => W.removeEventListener(ev, fn, opt));
    safe(() => pulseBridgeInst?.destroy?.()); pulseBridgeInst = null;
    safe(() => hostEnhancerCtl.destroy?.());
    safe(() => modelGlyphCtl.teardownCrystalMount?.());
    safe(() => modelGlyphCtl.destroy?.());
    if (Array.isArray(GT.__agCsCleanups)) {
      const idx = GT.__agCsCleanups.indexOf(teardownCore);
      if (idx >= 0) GT.__agCsCleanups.splice(idx, 1);
    }
  };

  GT.__agCsCleanups = Array.isArray(GT.__agCsCleanups) ? GT.__agCsCleanups : [];
  GT.__agCsCleanups.push(teardownCore);

  let activePollMs = 0;
  function runPollCheck() {
    if (destroyed || D.hidden || ha(de(), BLUR_ATTR)) return;
    const expectedThemeKey = `${getEffectivePalette()}|${getLightPreset()}|${isDarkTheme() ? 'd' : 'l'}|${getAccentTone()}|${getAmbientIntensitySetting()}|${getCornerStyle()}`;
    if (expectedThemeKey !== lastThemeKey || !ha(de(), 'data-ag-prism')) applyRootAttrs();
    if (cfg.sidebarRestyle !== false && dgLastStartToday > 0) {
      const now = new Date();
      const curStartToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      if (curStartToday !== dgLastStartToday) syncSidebarDateGroups(true);
    }
    if (cfg.homeLayout === 'studio' && homeStudioCtl.wasHero()) {
      if (!isHomeStudioChannelReady()) requestHomeStudioChannelIfNeeded();
      homeStudioCtl.scheduleUsageRollupRefresh(1800);
    }
  }
  function restartPollTimer() {
    const onHomeStudio = cfg.homeLayout === 'studio' && Boolean(homeStudioCtl.wasHero());
    const floorMs = onHomeStudio ? 10000 : 30000;
    const nextMs = Math.max(floorMs, Number(cfg.pollIntervalMs || currentBaseConfig.pollIntervalMs) || floorMs);
    if (pollTimer !== null && activePollMs === nextMs) return;
    if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
    activePollMs = nextMs;
    pollTimer = setInterval(runPollCheck, nextMs);
  }

  const MD_EXT_RE = /\.(?:md|markdown|mdx|txt)(?:[?#:]|$)/i;
  const IMG_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|avif|ico|svg)(?:[?#]|$)/i;
  let mdReaderRequestedAt = 0;
  let pendingMdClickTarget = null;
  let pendingMdFallbackTm = null;
  let pendingMdCalls = [];
  let lazyMdClickBound = false;

  const matchesMdOrImgHint = (v) => {
    const s = String(v || '').trim();
    return Boolean(s && (MD_EXT_RE.test(s) || IMG_EXT_RE.test(s)));
  };

  const hasArtifactCardMediaHint = (artCard) => {
    if (!artCard) return false;
    if (matchesMdOrImgHint(ga(artCard, 'title'))) return true;
    const hdr = qs(artCard, '[data-testid="artifact-card-header"] > :first-child') || qs(artCard, '[data-testid="artifact-card-header"]');
    if (hdr && matchesMdOrImgHint(hdr[K_TC])) return true;
    if (matchesMdOrImgHint(artCard[K_TC])) return true;
    try {
      const fk = O.keys(artCard).find((k) => k.startsWith('__reactFiber'));
      let f = fk ? artCard[fk] : null;
      if (f) {
        const q = [f];
        for (let n = 0; n < 30 && q.length; n++) {
          const c = q.shift();
          const mp = c?.memoizedProps;
          const u = mp && (mp.fileUri || mp.uri || mp.path);
          if (u && matchesMdOrImgHint(u)) return true;
          if (c?.child) q.push(c.child);
          if (c?.sibling) q.push(c.sibling);
        }
        for (let i = 0; i < 120 && f; i++) {
          const mp = f.memoizedProps;
          const u = mp && (mp.fileUri || mp.uri || mp.path);
          if (u && matchesMdOrImgHint(u)) return true;
          f = f.return;
        }
      }
    } catch {}
    return false;
  };

  const getSettingBindingFn = () => {
    const bindingName = currentBaseConfig?.binding || cfg?.binding || '__agPrismSetting';
    return W[bindingName];
  };

  const clearPendingMdFallback = () => {
    if (pendingMdFallbackTm !== null) {
      CT(pendingMdFallbackTm);
      pendingMdFallbackTm = null;
    }
  };

  const queuePendingMdClick = (targetEl) => {
    pendingMdClickTarget = targetEl;
    clearPendingMdFallback();
    pendingMdFallbackTm = ST(() => {
      pendingMdFallbackTm = null;
      if (destroyed || (mdReaderCtl && hasMdReaderCss())) return;
      const target = pendingMdClickTarget;
      pendingMdClickTarget = null;
      const clickEl = target ? (cl(target, 'a, button, [data-testid="artifact-card"], img') || target) : null;
      if (clickEl && clickEl.isConnected && isFn(clickEl.click)) {
        clickEl.__agLbBypass = true;
        try { clickEl.click(); } catch {}
        ST(() => {
          try { delete clickEl.__agLbBypass; } catch {}
        }, 50);
      }
    }, 1200);
  };

  const requestMdReaderChannel = () => {
    if (destroyed) return;
    const now = Date.now();
    if (now - mdReaderRequestedAt < 1500) return;
    const fn = getSettingBindingFn();
    if (!isFn(fn)) return;
    mdReaderRequestedAt = now;
    try {
      fn(SJ({ action: 'request-md-reader' }));
    } catch {}
  };

  const hasMdReaderCss = () => Boolean(byId('ag-prism-md-reader-css'));

  const onLazyMdClick = (ev) => {
    if (destroyed || (mdReaderCtl && hasMdReaderCss()) || !ev || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    const tgt = ev.target?.closest ? ev.target : ev.target?.[K_PE] || null;
    if (!tgt?.closest || tgt.__agLbBypass) return;
    if (tgt.closest('#ag-prism-img-lightbox, #ag-prism-md-modal, [data-ag-diff-chip="1"]')) return;
    const pill = tgt.closest('button.inline-pill, a[href^="file://"]');
    if (pill && !pill.__agLbBypass) {
      const title = ga(pill, 'title') || ga(pill, 'href') || '';
      const name = (pill[K_TC] || '').trim();
      if (matchesMdOrImgHint(title) || matchesMdOrImgHint(name)) {
        const bindFn = getSettingBindingFn();
        if (!isFn(bindFn)) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        queuePendingMdClick(pill);
        requestMdReaderChannel();
        return;
      }
    }
    const artCard = tgt.closest('[data-testid="artifact-card"]');
    if (artCard && !artCard.__agLbBypass && !tgt.closest('button, a') && hasArtifactCardMediaHint(artCard)) {
      const bindFn = getSettingBindingFn();
      if (!isFn(bindFn)) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation?.();
      queuePendingMdClick(tgt);
      requestMdReaderChannel();
    }
  };

  const bindLazyMdClick = () => {
    if (destroyed || (mdReaderCtl && hasMdReaderCss()) || lazyMdClickBound || !isFn(W.addEventListener)) return;
    W.addEventListener('click', onLazyMdClick, true);
    lazyMdClickBound = true;
  };

  const unbindLazyMdClick = () => {
    if (!lazyMdClickBound) return;
    lazyMdClickBound = false;
    if (isFn(W.removeEventListener)) W.removeEventListener('click', onLazyMdClick, true);
  };

  const hydrateMdReader = () => {
    if (destroyed) return false;
    const mod = GT.__agPrismMdReader || W.__agPrismMdReader;
    if (!mod || !isFn(mod.createMdReaderController) || !hasMdReaderCss()) return false;
    clearPendingMdFallback();
    unbindLazyMdClick();
    if (mdReaderCtl) {
      try { mdReaderCtl.destroy?.(); } catch {}
      mdReaderCtl = null;
    }
    mdReaderCtl = mod.createMdReaderController({ W, D, de, qs, qa, sa, ra, ha, isFn, AF, getLang, isDestroyed: () => destroyed });
    mdReaderCtl.install?.();
    const queued = pendingMdCalls.splice(0, pendingMdCalls.length);
    const target = pendingMdClickTarget;
    pendingMdClickTarget = null;
    if (queued.length > 0 || (target && target.isConnected)) {
      syncDeferredSheetState('ag-prism-md-reader-css', true);
    }
    for (const [method, args] of queued) {
      try { mdReaderCtl[method]?.(...args); } catch {}
    }
    if (target && target.isConnected) {
      const Evt = W.MouseEvent || (typeof MouseEvent === 'function' ? MouseEvent : null);
      if (Evt) {
        try {
          target.dispatchEvent(new Evt('click', { bubbles: true, cancelable: true, view: W, button: 0 }));
        } catch {
          try {
            target.dispatchEvent(new Evt('click', { bubbles: true, cancelable: true, button: 0 }));
          } catch {}
        }
      }
    }
    syncDeferredSheetState('ag-prism-md-reader-css', isMdReaderDomOpen());
    return true;
  };

  const detachMdReader = () => {
    clearPendingMdFallback();
    unbindLazyMdClick();
    if (mdReaderCtl) {
      try { mdReaderCtl.destroy?.(); } catch {}
      mdReaderCtl = null;
    }
    syncDeferredSheetState('ag-prism-md-reader-css', false);
    pendingMdClickTarget = null;
    pendingMdCalls = [];
    if (!destroyed) bindLazyMdClick();
  };

  const imageLightboxCtl = {
    install() {
      if (destroyed || (mdReaderCtl && hasMdReaderCss())) return;
      if (!hydrateMdReader()) {
        if (mdReaderCtl) {
          try { mdReaderCtl.destroy?.(); } catch {}
          mdReaderCtl = null;
        }
        syncDeferredSheetState('ag-prism-md-reader-css', false);
        bindLazyMdClick();
      }
    },
    destroy() {
      clearPendingMdFallback();
      unbindLazyMdClick();
      if (mdReaderCtl) {
        try { mdReaderCtl.destroy?.(); } catch {}
        mdReaderCtl = null;
      }
      syncDeferredSheetState('ag-prism-md-reader-css', false);
      pendingMdClickTarget = null;
      pendingMdCalls = [];
    },
    openMarkdown(...args) {
      if (destroyed) return Promise.resolve();
      syncDeferredSheetState('ag-prism-md-reader-css', true);
      if (mdReaderCtl && hasMdReaderCss()) return mdReaderCtl.openMarkdown?.(...args);
      pendingMdCalls.push(['openMarkdown', args]);
      requestMdReaderChannel();
      return Promise.resolve();
    },
    openLightbox(...args) {
      if (destroyed) return Promise.resolve();
      syncDeferredSheetState('ag-prism-md-reader-css', true);
      if (mdReaderCtl && hasMdReaderCss()) return mdReaderCtl.openLightbox?.(...args);
      pendingMdCalls.push(['openLightbox', args]);
      requestMdReaderChannel();
      return Promise.resolve();
    },
    closeMarkdown(...args) {
      const res = mdReaderCtl ? mdReaderCtl.closeMarkdown?.(...args) : undefined;
      syncDeferredSheetState('ag-prism-md-reader-css', isMdReaderDomOpen());
      return res;
    },
    closeLightbox(...args) {
      const res = mdReaderCtl ? mdReaderCtl.closeLightbox?.(...args) : undefined;
      syncDeferredSheetState('ag-prism-md-reader-css', isMdReaderDomOpen());
      return res;
    },
    isOpen(kind) {
      return mdReaderCtl ? Boolean(mdReaderCtl.isOpen?.(kind)) : false;
    },
  };

  let lifecycleStarted = false;
  const startLifecycle = () => {
    const root = de();
    if (destroyed || lifecycleStarted || !root) return;
    lifecycleStarted = true;
    installNativeMdStyleDedup();
    installBodyDragStyleGuard();
    flattenMainStyleSheet();
    try { (W.__agSolarIcons || GT.__agSolarIcons)?.install?.(); } catch {}
    imageLightboxCtl.install();
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', 'aria-hidden', 'aria-expanded', 'data-state', 'data-status', 'data-ag-queued-act', 'data-selected', 'data-cascade-id', 'data-has-browser-hole', 'data-has-drawer-browser-hole'],
    });
    for (const [evName, handler, opts] of DOC_LISTENERS) D.addEventListener(evName, handler, opts);
    syncCaretListeners(cfg.smoothCaret !== false);
    if (isFn(W.addEventListener)) {
      for (const [evName, handler, opts] of WIN_LISTENERS) W.addEventListener(evName, handler, opts);
    }
    startFreezeFlight();

    restartPollTimer();
    if (isFn(D.hasFocus) && !D.hasFocus()) onWinBlur();
    paceExistingAnimations();
    if (!paceBootRaf && typeof W.requestAnimationFrame === 'function') {
      paceBootRaf = W.requestAnimationFrame(() => {
        paceBootRaf = 0;
        if (!destroyed) paceExistingAnimations();
      });
    }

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
    hydrateMdReader() {
      return hydrateMdReader();
    },
    detachMdReader() {
      detachMdReader();
    },
    syncAbsorbed: () => syncAbsorbedModules(true),
    getState() {
      return {
        brand: 'Obsidian Prism',
        version: VERSION,
        cfg: normalizeConfigShape(cfg),
        motionLevel: getMotionLevel(),
        lightPreset: getLightPreset(),
        hasOmniModule: !!W.__agPrismOmni,
        hasContextMenu: !!(W.__agPrismContextMenu || GT.__agPrismContextMenu),
        hasHostEnhancer: isFn(hostEnhancerCtl?.getDebugState),
        usageRecordsCount: homeStudioCtl.getUsageRecordsCount(),
        hasPanel: homeStudioCtl.hasConnectedPanel(),
        hasCrab: !!(msRoot && msRoot[K_IC]),
        hasDualRig: !!msRig,
        hasSmoothCaret: !!qs(D, '.ag-cs-smooth-caret'),
        hasPulseBridge: !!pulseBridgeInst?.getDebugState?.()?.attached,
        hasStreamObserver: Boolean(streamChoreoCtl.hasStreamObserver?.()),
        modelInfo: latestPrimaryModelInfo ? { ...latestPrimaryModelInfo } : null,
        perf: { ...perfStats },
      };
    },
    suppressEntryMotion(ms) {
      streamChoreoCtl.suppressEntryMotion?.(ms);
    },
    openMarkdown(...args) {
      return imageLightboxCtl.openMarkdown?.(...args);
    },
    openLightbox(...args) {
      return imageLightboxCtl.openLightbox?.(...args);
    },
    unmountMascot: unmountCrab,
    destroy(opts = {}) {
      const keepStandalone = Boolean(opts && opts.keepStandaloneChannels === true);
      teardownCore();
      try { (W.__agSolarIcons || GT.__agSolarIcons)?.destroy?.(); } catch {}
      try { imageLightboxCtl.destroy(); } catch {}
      const ch1Mods = ['__agPrismTelemetry', '__agPrismEffortSlider'];
      const standaloneMods = ['__agPrismOmni'];
      for (const k of keepStandalone ? ch1Mods : [...ch1Mods, ...standaloneMods]) {
        try { (W[k] || GT[k])?.destroy?.(); } catch {}
      }
      try { W.__agPrismInlineDiff?.unbindHooks?.(); } catch {}
      try { (ownedCtxMenu || W.__agPrismContextMenu || GT.__agPrismContextMenu)?.destroy?.(); } catch {}
      const sc = streamChoreoCtl;
      for (const [o, k] of [[sc, 'destroy'], [sc, 'cancelDeferredHydration'], [0, disposeActiveHomeStudio], [sc, 'flushAllStreamArtifacts'], [smoothCaretCtl, 'teardown'], [sc, 'clearWorkedForAutoUnfoldAttrs'], [0, unmountCrab], [0, restoreHostTurbo], [0, restoreBodyDragStyleGuard], [0, restoreNativeMdStyleDedup], [0, destroyChatSwitchVeil], [0, restoreSidebarVirtualizer], [0, clearSidebarDateGroups]]) try { o ? o[k]?.() : k(); } catch {}
      qa(D, '[data-ag-cs-prism-box]').forEach((e) => { ra(e, 'data-ag-cs-prism-box'); rp(e, '--ag-px'); rp(e, '--ag-py'); });
      qa(D, '[data-ag-cs-effort]').forEach((e) => { ra(e, 'data-ag-cs-effort'); e[K_CL].remove('ag-cs-effort-badge'); });
      qa(D, `[${A_Q}],[${A_TK}]`).forEach((e) => { ra(e, A_Q); ra(e, A_TK); rp(e, 'margin-bottom'); });
      qa(D, '[data-ag-row-stagger]').forEach((e) => { ra(e, 'data-ag-row-stagger'); rp(e, '--ag-row-i'); });
      qa(D, '.agy-overlay,.agy-fastpick,[data-testid="context-menu-popup"],[data-testid="context-menu-submenu-popup"],[data-ag-cs-overview-shell]').forEach((e) => { rp(e, '--ag-origin-x'); rp(e, '--ag-origin-y'); });
      clearModelPosLock();
      for (const s of 'placeholder|orch-active|model-overlay|model-pos|aux-dual|overview-shell|prism-mirror|prism-reflect|settings-dlg|settings-nav|nav-active|conv-seat|vp-wrap|home-sheet|row-running|row-unread|row-attn|menu-open|auto-unfolded|outer-open|caustic|fiber-camp|pane-camp|sonar|stage-glide|liftoff-bubble|thought-streaming|spark-streaming|prism-cv|code-folded|bg-cmd-wrap|input-layer|hdr-open|rich-pre|glide-item|crab-anchor|bleed|sidebar-collapsed'.split('|')) {
        const a = 'data-ag-cs-' + s;
        qa(D, `[${a}]`).forEach((e) => ra(e, a));
      }
      for (const a of ['data-has-sep', 'data-pv-warn', 'data-ag-sp-running', 'data-ag-quota-overlay', 'data-ag-quota-pos', 'data-ag-ms-hide']) qa(D, `[${a}]`).forEach((e) => ra(e, a));
      const coreOwnedSel = '#ag-codex-effort-slider-styles,#ag-prism-motion-off-css,#ag-prism-hoisted-host-md-css,#ag-prism-hoisted-host-md-rtl-css,#ag-prism-chat-veil,#ag-prism-img-lightbox,#ag-prism-md-modal,.ag-cs-ctx-menu,.ag-cs-ctx-toast,.ag-cs-home-panel,.ag-cs-home-panel-seat,.ag-cs-liftoff-veil,.ag-cs-sidebar-glide-pill,.ag-cs-pill-glide,.ag-cs-code-fold-btn,.ag-cs-nav-outline-popover,.ag-cs-model-glyph,.ag-cs-panel-row-glyph,[data-testid="orchestrator-effort-bar"],.ag-cs-thinking-spark,.ag-cs-orbital-backdrop,.ag-cs-perf-backdrop,#' + SETTINGS_SEC_ID;
      const standaloneOwnedSel = '#ag-prism-omni-css,#ag-prism-settings-v101-css,#ag-prism-home-studio-css,#ag-prism-md-reader-css,.ag-omni-dock,.ag-omni-menu,.ag-prism-omni-menu,.ag-prism-omni-pane,.ag-cs-sb-more-wrap,[data-ag-prism-omni-owned="1"]';
      qa(D, keepStandalone ? coreOwnedSel : coreOwnedSel + ',' + standaloneOwnedSel).forEach((e) => e.remove());
      const mainCssEl = byId(STYLE_ID);
      if (mainCssEl && mainCssEl.__agRawCss) {
        mainCssEl.textContent = mainCssEl.__agRawCss;
        ra(mainCssEl, 'data-ag-cs-flat');
      }
      const html = de();
      if (html) {
        for (const s of 'style|theme|palette|light-preset|motion|target-fps|telemetry|effort-slider|home|composer|logo-ink|sidebar|sidebar-compact|sidebar-collapsed|has-crab|model-menu|takeover-open|lang|cjk|accent|corners|chat-font|code-font|ligatures|ambient|win-blur|scroll-bottom|resizing|mascot-drag'.split('|')) ra(html, 'data-ag-cs-' + s);
        for (const s of '|omni|link-target'.split('|')) ra(html, s ? 'data-ag-prism-' + s : 'data-ag-prism');
        ra(html, 'data-ces-slider-ready');
        ra(html, 'data-ag-lb-open');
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
