// Slate (agy-slate) — Clean Accordion Settings Panel & Config Backup Module
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!G) return;

  const O = Object, isArr = Array.isArray, hasOwn = (o, k) => O.prototype.hasOwnProperty.call(o, k);
  const isFn = (v) => typeof v === 'function', isObj = (v) => Boolean(v && typeof v === 'object');
  const getWin = () => (typeof window !== 'undefined' ? window : G);

  const SETTINGS_SEC_ID = 'ag-cs-settings-sec';
  const STORAGE_SETTINGS_OPEN_KEY = 'ag-prism:settings-open';
  const STORAGE_SETTINGS_SUBTAB_KEY = 'ag-prism:settings-subtab';
  const SETTINGS_STYLE_ID = 'ag-prism-settings-v101-css';
  const SETTINGS_FALLBACK_CSS = '.ag-cs-settings-fold-body:not(.is-open),.ag-cs-settings-group[hidden]{display:none!important}';
  const FALLBACK_BRAND_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 3 21 8 12 13 3 8 12 3"/><polyline points="3 12.5 12 17.5 21 12.5"/><polyline points="3 17 12 22 21 17"/></svg>';
  const CHEVRON_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>';
  const PRISM_STORAGE_KEYS = [
    'ag-prism:config', 'ag-prism:lastFileConfig', 'agClaudeStyle.settings.v3', 'ag-claude-style:config',
    'ag-prism:trajRollup.v1', STORAGE_SETTINGS_OPEN_KEY, STORAGE_SETTINGS_SUBTAB_KEY,
    'agCs.pulseVialMode.v1', 'ag.prism.effortMemory.v1',
  ];

  const mkSp = (allowed, d, aliases) => (aliases ? { allowed, default: d ?? allowed[0], aliases } : { allowed, default: d ?? allowed[0] });
  const S_ON = O.freeze(mkSp(['on', 'off']));
  const S_AUTO = O.freeze(mkSp(['auto', 'on', 'off']));
  const S_T = O.freeze(mkSp([true, false]));
  const S_F = O.freeze(mkSp([true, false], false));

  const PRISM_SETTINGS_SCHEMA = O.freeze({
    palette: mkSp(['host', 'obsidian', 'warm', 'claude'], 'host'),
    lightPreset: mkSp(['crystal', 'alabaster']),
    accentTone: mkSp(['follow', 'cobalt', 'iris', 'amber', 'mono']),
    cornerStyle: mkSp(['sharp', 'balanced', 'soft'], 'balanced'),
    chatFont: mkSp(['sans', 'serif']),
    codeFont: mkSp(['default', 'jetbrains', 'cascadia', 'sfmono']),
    codeLigatures: S_F,
    homeLayout: mkSp(['studio', 'classic', 'off']),
    language: mkSp(['auto', 'en', 'ru', 'zh'], 'auto'),
    composerRestyle: S_T,
    placeholderStyle: mkSp(['studio', 'host']),
    smoothCaret: S_T,
    scrollBottomMotion: mkSp(['smooth', 'instant']),
    contextMenu: S_T,
    sidebarRestyle: S_T,
    sidebarCompact: S_F,
    mascot: mkSp(['r:c1,k1,w1', 'r:c1,k1', 'r:c1', 'r:k1', 'off'], 'crab', {
      crab: 'r:c1,k1', dual: 'r:c1,k1', minis: 'r:c1,k1', cat: 'r:k1', whale: 'r:w1', quad: 'r:c1,k1,w1', 'quad-minis': 'r:c1,k1,w1',
    }),
    telemetryModule: S_AUTO,
    effortSliderModule: S_AUTO,
    effortMemory: S_ON,
    omniModule: S_ON,
    execVizModule: S_ON,
    linkTarget: mkSp(['builtin', 'external']),
    autoUpdate: S_T,
  });

  const MASCOT_SPECIES = O.freeze(['c', 'k', 'w']);
  const MASCOT_PRESETS = O.freeze({
    off: O.freeze({ c: 0, k: 0, w: 0 }), crab: O.freeze({ c: 1, k: 1, w: 0 }), dual: O.freeze({ c: 1, k: 1, w: 0 }),
    minis: O.freeze({ c: 1, k: 1, w: 0 }), cat: O.freeze({ c: 0, k: 1, w: 0 }), whale: O.freeze({ c: 0, k: 0, w: 1 }),
    quad: O.freeze({ c: 1, k: 1, w: 1 }), 'quad-minis': O.freeze({ c: 1, k: 1, w: 1 }),
  });

  function parseMascotSpec(raw) {
    if (raw === false) return { c: 0, k: 0, w: 0 };
    if (typeof raw !== 'string') return null;
    if (hasOwn(MASCOT_PRESETS, raw)) return { ...MASCOT_PRESETS[raw] };
    if (!raw.startsWith('r:') || raw.length <= 2) return null;
    const m = /^r:(?:([ckdw][0-4](?:,[ckdw][0-4])*)?(\+m)?)$/.exec(raw);
    if (!m) return null;
    const out = { c: 0, k: 0, w: 0 }, seen = new Set();
    if (m[1]) {
      for (const tok of m[1].split(',')) {
        const sp = tok[0], cnt = Number(tok.slice(1));
        if (seen.has(sp) || !Number.isInteger(cnt) || cnt < 0 || cnt > 4) return null;
        seen.add(sp);
        if (sp !== 'd') out[sp] = cnt > 0 ? 1 : 0;
      }
    }
    return out;
  }

  function encodeMascotSpec(spec) {
    const src = isObj(spec) ? spec : {}, parts = [];
    for (const sp of MASCOT_SPECIES) if (Number(src[sp]) > 0) parts.push(`${sp}1`);
    return parts.length ? `r:${parts.join(',')}` : 'off';
  }

  function canonicalMascotButtonValue(raw) {
    const p = parseMascotSpec(raw);
    if (!p) return 'r:c1,k1';
    if (p.c && p.k && p.w) return 'r:c1,k1,w1';
    if (p.c && p.k) return 'r:c1,k1';
    return p.c ? 'r:c1' : p.k ? 'r:k1' : 'off';
  }

  const HIDDEN_LEGACY_DEFAULTS = O.freeze({ motionLevel: 'standard', targetFps: 'native', ambientIntensity: '0', logoInk: 'accent' });

  function getDefaultSettingsPatch(includeHidden = false) {
    const out = {};
    for (const [k, spec] of O.entries(PRISM_SETTINGS_SCHEMA)) out[k] = spec.default;
    if (includeHidden) O.assign(out, HIDDEN_LEGACY_DEFAULTS);
    return out;
  }

  function clearPrismLocalStorage(store) {
    const st = store || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st || !isFn(st.removeItem)) return 0;
    let n = 0;
    for (const k of PRISM_STORAGE_KEYS) { try { st.removeItem(k); n += 1; } catch {} }
    return n;
  }

  function sanitizeKeyVal(key, rawVal) {
    if (!hasOwn(PRISM_SETTINGS_SCHEMA, key)) return { valid: false };
    const spec = PRISM_SETTINGS_SCHEMA[key];
    if (key === 'mascot') {
      if (typeof rawVal !== 'string' && rawVal !== false) return { valid: false };
      const parsed = parseMascotSpec(rawVal);
      if (!parsed) return { valid: false };
      const enc = encodeMascotSpec(parsed);
      return { valid: true, value: enc === 'r:c1,k1' ? 'crab' : enc };
    }
    let val = typeof rawVal === 'string' && spec.aliases && hasOwn(spec.aliases, rawVal) ? spec.aliases[rawVal] : rawVal;
    if (key === 'language') {
      const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
      if (!s) return { valid: false };
      if (s === 'auto') return { valid: true, value: 'auto' };
      const normFn = G.__agCsI18nCore?.normalizeLanguage;
      return { valid: true, value: isFn(normFn) ? normFn(val, 'en') : /^ru(?:$|[-_])/i.test(s) ? 'ru' : /^(?:zh(?:$|[-_.@])|chinese$|中文$|简体中文$)/i.test(s) ? 'zh' : 'en' };
    }
    if ((key === 'omniModule' || key === 'execVizModule') && typeof val === 'boolean') val = val ? 'on' : 'off';
    if (typeof spec.default === 'boolean' && typeof val === 'string') {
      if (val === 'on' || val === 'true') val = true;
      else if (val === 'off' || val === 'false') val = false;
    }
    return spec.allowed.includes(val) ? { valid: true, value: val } : { valid: false };
  }

  function buildSanitizedConfigExport(currentSettings = {}, _unused = null, version = '1.1.3') {
    const settings = {};
    for (const [k, spec] of O.entries(PRISM_SETTINGS_SCHEMA)) {
      const c = sanitizeKeyVal(k, currentSettings[k]);
      settings[k] = c.valid ? c.value : spec.default;
    }
    return { schema: 'obsidian-prism-config-v1', version: String(version || '1.1.3'), exportedAt: new Date().toISOString(), settings };
  }

  function validateImportedConfigJson(rawInput) {
    let parsed = rawInput;
    if (typeof rawInput === 'string') {
      if (rawInput.length > 131072) return { ok: false, error: 'payload-too-large' };
      try { parsed = JSON.parse(rawInput); } catch { return { ok: false, error: 'invalid-json' }; }
    }
    if (!isObj(parsed) || isArr(parsed)) return { ok: false, error: 'invalid-root' };
    const src = isObj(parsed.settings) && !isArr(parsed.settings) ? parsed.settings : parsed;
    const cleanPatch = {};
    for (const k of O.keys(src)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype' || /apikey|secret|token|password/i.test(k)) continue;
      const c = sanitizeKeyVal(k, src[k]);
      if (c.valid) cleanPatch[k] = c.value;
    }
    return O.keys(cleanPatch).length === 0 ? { ok: false, error: 'no-valid-keys' } : { ok: true, settings: cleanPatch };
  }

  const readStore = (k) => { try { return typeof localStorage !== 'undefined' && localStorage ? localStorage.getItem(k) || '' : ''; } catch { return ''; } };
  const writeStore = (k, v) => { try { if (typeof localStorage !== 'undefined' && localStorage) localStorage.setItem(k, v); } catch {} };
  const sa = (e, k, v = '') => e.setAttribute(k, String(v));
  const ga = (e, k) => e.getAttribute(k);
  const ra = (e, k) => e.removeAttribute(k);
  const qs = (e, s) => e.querySelector(s);
  const qa = (e, s) => e.querySelectorAll(s);
  const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };
  const on = (e, ev, fn) => e.addEventListener(ev, fn);
  const onClk = (e, fn) => on(e, 'click', (ev) => { ev?.stopPropagation?.(); fn(ev); });
  const setVis = (el, vis) => { el.hidden = !vis; if (vis) ra(el, 'hidden'); else sa(el, 'hidden'); };
  const isSwitchValOn = (v) => v === true || v === 'on';

  function renderObsidianPrismBrandSvg() {
    try {
      const ext = G.__agPrismBrandLogoSvg || getWin()?.__agPrismBrandLogoSvg;
      const out = isFn(ext) ? ext(20) : ext;
      if (typeof out === 'string' && out.includes('<svg')) return out;
    } catch {}
    return FALLBACK_BRAND_SVG;
  }

  function isPersistedAutoLang(ctx) {
    const liveCfg = isFn(ctx?.getConfig) ? ctx.getConfig() : null;
    if (isObj(liveCfg)) {
      const raw = String(liveCfg.language ?? liveCfg.lang ?? '').trim().toLowerCase();
      if (raw) return raw === 'auto';
    }
    for (const sk of ['ag-prism:config', 'ag-prism:lastFileConfig']) {
      try {
        const rawStr = readStore(sk);
        if (!rawStr) continue;
        const obj = JSON.parse(rawStr);
        const raw = String(obj?.language ?? obj?.lang ?? '').trim().toLowerCase();
        if (raw) return raw === 'auto';
      } catch {}
    }
    return false;
  }

  function findAppearanceHostPanel(doc) {
    const titles = ['Appearance', 'Внешний вид', 'Оформление', '外观', '外觀', '外観', '외관', 'Apariencia', 'Apparence', 'Darstellung'];
    const roots = [doc.querySelector('[data-testid="settings-main-scroller"]'), doc];
    for (const root of roots) {
      if (!root) continue;
      const sel = root === doc ? '[role="dialog"] h2, [role="dialog"] h1' : 'h2, h1';
      for (const h of root.querySelectorAll(sel)) {
        if (titles.includes((h.textContent || '').trim())) {
          const p = h.closest('div.p-6') || h.parentElement?.parentElement;
          if (p) return p;
        }
      }
    }
    return null;
  }

  function buildRowDefinitions(ui, i18nCore) {
    const U = (k, d = '') => ui[k] || d;
    const onOff = [[true, U('onLabel', 'On')], [false, U('offLabel', 'Off')]];
    const autoOnOff = [['auto', U('optAutoCoexist', 'Auto')], ['on', U('onLabel', 'On')], ['off', U('offLabel', 'Off')]];
    const onOffStr = autoOnOff.slice(1);
    const langOpts = (i18nCore?.LANG_OPTIONS || [{ id: 'auto', label: 'Auto' }, { id: 'en', label: 'English' }, { id: 'ru', label: 'Русский' }, { id: 'zh', label: '简体中文' }])
      .map((o) => [o.id, o.id === 'auto' ? U('optAutoCoexist', o.label) : o.label]);
    const RS = (key, opts, s = key[0].toUpperCase() + key.slice(1)) => ({ key, title: U(`set${s}Title`, key), desc: U(`set${s}Desc`), opts });
    const R = (key, tk, dk, opts) => ({ key, title: U(tk, key), desc: U(dk), opts });
    const defs = {};
    for (const r of [
      RS('palette', [['host', U('optHost', 'Follow Host')], ['obsidian', U('optObsidian', 'Obsidian')], ['warm', U('optWarm', 'Alabaster Warm')], ['claude', U('optClaude', 'Claude')]]),
      RS('lightPreset', [['crystal', U('optLightCrystal', 'Daylight Crystal')], ['alabaster', U('optLightAlabaster', 'Warm Alabaster')]]),
      RS('accentTone', [['follow', U('optToneFollow', 'Follow Model')], ['cobalt', U('optToneCobalt', 'Cobalt')], ['iris', U('optToneIris', 'Iris')], ['amber', U('optToneAmber', 'Amber')], ['mono', U('optToneMono', 'Monochrome')]]),
      RS('cornerStyle', [['sharp', U('optCornerSharp', 'Sharp')], ['balanced', U('optCornerBalanced', 'Balanced')], ['soft', U('optCornerSoft', 'Soft')]]),
      RS('chatFont', [['sans', U('optChatFontSans', 'Sans')], ['serif', U('optChatFontSerif', 'Serif')]]),
      RS('codeFont', [['default', U('optFontDefault', 'Default')], ['jetbrains', 'JetBrains Mono'], ['cascadia', 'Cascadia Code'], ['sfmono', U('optFontSfmono', 'SF Mono')]]),
      RS('codeLigatures', onOff),
      RS('homeLayout', [['studio', U('optStudio', 'Studio')], ['classic', U('optClassic', 'Classic')], ['off', U('optNativeOff', 'Off')]]),
      RS('language', langOpts),
      RS('composerRestyle', onOff, 'Composer'),
      RS('placeholderStyle', [['studio', U('optPlaceholderStudio', 'Studio')], ['host', U('optPlaceholderHost', 'Host')]], 'Placeholder'),
      RS('smoothCaret', onOff),
      RS('scrollBottomMotion', [['smooth', U('optScrollBottomSmooth', 'Smooth')], ['instant', U('optScrollBottomInstant', 'Instant')]], 'ScrollBottom'),
      R('contextMenu', 'rowContextMenuTitle', 'rowContextMenuDesc', onOff),
      RS('sidebarRestyle', onOff, 'Sidebar'),
      RS('sidebarCompact', onOff),
      RS('mascot', [['r:c1,k1,w1', U('optMascotAll3', 'All 3')], ['r:c1,k1', U('optMascotCrabCat', 'Crab + Cat')], ['r:c1', U('optMascotCrab', 'Crab')], ['r:k1', U('optMascotCat', 'Cat')], ['off', U('optMascotOff', 'Off')]]),
      RS('telemetryModule', autoOnOff, 'Telemetry'),
      RS('effortSliderModule', autoOnOff, 'EffortSlider'),
      RS('effortMemory', onOffStr, 'EffortMemory'),
      RS('omniModule', onOffStr, 'Omni'),
      RS('linkTarget', [['builtin', U('optLinkBuiltin', 'Side Pane')], ['external', U('optLinkExternal', 'System Browser')]]),
      RS('execVizModule', onOffStr, 'ExecViz'),
    ]) defs[r.key] = r;
    const groups = [
      { id: 'appearance', title: U('grpAppearance', 'Appearance & Layout'), keys: ['palette', 'lightPreset', 'accentTone', 'cornerStyle', 'chatFont', 'codeFont', 'codeLigatures', 'homeLayout', 'language'] },
      { id: 'workspace', title: U('grpWorkspace', 'Composer, Sidebar & Mascots'), keys: ['composerRestyle', 'placeholderStyle', 'smoothCaret', 'scrollBottomMotion', 'contextMenu', 'sidebarRestyle', 'sidebarCompact', 'mascot'] },
      { id: 'modules', title: U('groupModules', 'Utility Modules'), keys: ['telemetryModule', 'effortSliderModule', 'effortMemory', 'omniModule', 'linkTarget', 'execVizModule'] },
    ];
    return { defs, groups };
  }

  let pendingCfgToast = null;

  function setSettingsCssEnabled(doc, on) {
    const el = doc?.getElementById?.(SETTINGS_STYLE_ID);
    if (!el) return;
    const off = !on;
    if (el.disabled !== off) el.disabled = off;
    if (el.sheet && el.sheet.disabled !== off) el.sheet.disabled = off;
  }

  function mountOrSyncSettingsSection(ctx) {
    const {
      version = '1.1.3', getLang, uiText, i18nCore, formatSettingsSummary,
      resolveSettingRowActiveValue, isSettingButtonMatch, saveSetting, saveSettingsBatch,
      handledGroupClicks, runGuardedMut,
    } = ctx || {};

    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc || !isFn(getLang) || !isFn(uiText)) return;
    const mutate = isFn(runGuardedMut) ? runGuardedMut : (fn) => fn();
    const syncChrome = G.__agPrismHostEnhancer?.syncSettingsDialogChrome;
    if (isFn(syncChrome)) syncChrome(doc, mutate);

    const panel = findAppearanceHostPanel(doc);
    if (!panel) {
      if (!doc.getElementById?.(SETTINGS_SEC_ID)?.isConnected) setSettingsCssEnabled(doc, false);
      return;
    }
    setSettingsCssEnabled(doc, true);
    if (!isFn(syncChrome)) {
      const dlg = panel.closest?.('[role="dialog"]');
      if (dlg && ga(dlg, 'data-ag-cs-settings-dlg') !== '1') mutate(() => sa(dlg, 'data-ag-cs-settings-dlg', '1'));
    }

    const lang = getLang(), ui = uiText(lang) || {};
    const mkEl = (tag, cls, txt) => { const el = doc.createElement(tag); if (cls) el.className = cls; if (txt !== undefined) el.textContent = txt; return el; };
    const mkB = (cls, txt, attr, v = '1') => { const b = mkEl('button', cls, txt); b.type = 'button'; if (attr) sa(b, attr, v); return b; };
    const effVal = (k, l) => {
      if (k === 'language' && isPersistedAutoLang(ctx)) return 'auto';
      const v = isFn(resolveSettingRowActiveValue) ? resolveSettingRowActiveValue(k, l) : ctx.getConfig?.()?.[k];
      if (k === 'mascot' && v !== undefined && v !== null && v !== '') return canonicalMascotButtonValue(v);
      return v !== undefined && v !== null && v !== '' ? v : PRISM_SETTINGS_SCHEMA[k]?.default;
    };
    const matchBtn = (k, valJson, cur) => {
      if (k === 'mascot') { try { return JSON.parse(valJson) === canonicalMascotButtonValue(cur); } catch { return false; } }
      if (isFn(isSettingButtonMatch)) {
        const r = isSettingButtonMatch(k, valJson, cur);
        if (r === true) return true;
        if (cur !== undefined && cur !== null) return false;
      }
      try { return JSON.parse(valJson) === cur; } catch { return String(valJson) === String(cur); }
    };
    const applyBatch = (patch) => {
      if (!isObj(patch)) return;
      if (isFn(saveSettingsBatch)) saveSettingsBatch(patch);
      else if (isFn(saveSetting)) for (const [k, v] of O.entries(patch)) saveSetting(k, v);
    };
    const resolveSummary = (l, u) => {
      if (isFn(formatSettingsSummary)) return formatSettingsSummary(l, u);
      const pal = effVal('palette', l), lp = effVal('lightPreset', l);
      return `${pal === 'host' ? u.optHost || 'Follow Host' : pal === 'warm' ? u.optWarm || 'Alabaster Warm' : pal === 'claude' ? u.optClaude || 'Claude' : u.optObsidian || 'Obsidian'} · ${lp === 'alabaster' ? u.optLightAlabaster || 'Warm Alabaster' : u.optLightCrystal || 'Daylight Crystal'}`;
    };

    const SCHEMA_KEYS = O.keys(PRISM_SETTINGS_SCHEMA);
    const syncRootState = (rootEl, l, u) => {
      const sumEl = qs(rootEl, '[data-ag-cs-fold-summary]'), ns = resolveSummary(l, u);
      if (sumEl && sumEl.textContent !== ns) sumEl.textContent = ns;
      if (ga(rootEl, 'data-body-built') !== '1') return;
      const de = doc.documentElement, themeAttr = de?.getAttribute?.('data-ag-cs-theme') || '';
      const isLightTheme = themeAttr === 'light' || (!themeAttr && (Boolean(de?.classList?.contains?.('light')) || Boolean(doc.body?.classList?.contains?.('light'))));
      const sigParts = [l, isLightTheme ? 1 : 0, ns];
      for (const k of SCHEMA_KEYS) sigParts.push(effVal(k, l));
      const nextSig = sigParts.join('\x1f');
      if (rootEl.__lastSyncSig === nextSig) return;
      rootEl.__lastSyncSig = nextSig;

      qa(rootEl, 'button[data-ag-cs-key]').forEach((btn) => {
        const k = ga(btn, 'data-ag-cs-key'), cur = effVal(k, l), act = Boolean(matchBtn(k, ga(btn, 'data-ag-cs-val'), cur));
        if (btn.__agOn === act && ga(btn, 'aria-pressed') === String(act)) return;
        btn.__agOn = act; sa(btn, 'aria-pressed', act);
        if (act) sa(btn, 'data-pressed'); else ra(btn, 'data-pressed');
        const grp = btn.parentElement;
        if (grp && ga(grp, 'data-ui-kind') === 'switch') {
          btn.tabIndex = act ? -1 : 0; sa(btn, 'tabindex', act ? '-1' : '0');
          const swOn = isSwitchValOn(cur) ? '1' : '0';
          if (ga(grp, 'data-switch-on') !== swOn) sa(grp, 'data-switch-on', swOn);
        }
      });
      for (const [dk, dim] of [
        ['placeholderStyle', effVal('composerRestyle', l) === false],
        ['sidebarCompact', effVal('sidebarRestyle', l) === false],
        ['linkTarget', effVal('omniModule', l) === 'off'],
      ]) {
        const dr = qs(rootEl, `[data-ag-cs-row="${dk}"]`);
        if (!dr) continue;
        if (dr.style) dr.style.opacity = dim ? '0.55' : '';
        if (dim) sa(dr, 'data-ag-cs-dimmed', '1'); else ra(dr, 'data-ag-cs-dimmed');
      }
      const lpDescEl = qs(rootEl, '[data-ag-cs-row="lightPreset"] [data-k="d"]');
      if (lpDescEl) {
        const curPal = effVal('palette', l);
        const lpText = !isLightTheme && u.lightPresetHintDark ? u.lightPresetHintDark
          : isLightTheme && curPal === 'warm' && u.lightPresetHintWarm ? u.lightPresetHintWarm
          : isLightTheme && curPal === 'claude' && (u.lightPresetHintClaude || u.lightPresetHintWarm) ? (u.lightPresetHintClaude || u.lightPresetHintWarm)
          : isLightTheme && curPal === 'host' && u.lightPresetHintHost ? u.lightPresetHintHost
          : u.setLightPresetDesc || '';
        if (lpDescEl.textContent !== lpText) lpDescEl.textContent = lpText;
      }
      const autoBtn = qs(rootEl, '[data-ag-cs-upd-action="auto"]');
      if (autoBtn) {
        const onAuto = isSwitchValOn(effVal('autoUpdate', l));
        const lbl = onAuto ? (u.updAutoOn || 'Auto: On') : (u.updAutoOff || 'Auto: Off');
        if (autoBtn.textContent !== lbl) autoBtn.textContent = lbl;
        sa(autoBtn, 'aria-pressed', onAuto);
        if (onAuto) sa(autoBtn, 'data-primary', '1'); else ra(autoBtn, 'data-primary');
      }
    };

    const installDetachObserver = (targetSec) => {
      if (!targetSec || targetSec.__prismDetachMo) return;
      const MO = (doc.defaultView || G)?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (!MO) return;
      const watchTargets = new Set();
      for (let cur = targetSec.parentNode; cur && cur !== doc; cur = cur.parentNode) {
        watchTargets.add(cur);
        if (cur === doc.body) break;
      }
      if (!watchTargets.size) return;
      try {
        const detachMo = new MO(() => {
          if (targetSec.isConnected === false) {
            try { detachMo.disconnect(); } catch {}
            targetSec.__prismDetachMo = null;
            setSettingsCssEnabled(doc, false);
          }
        });
        for (const wt of watchTargets) detachMo.observe(wt, { childList: true, subtree: false });
        targetSec.__prismDetachMo = detachMo;
      } catch {}
    };

    mutate(() => {
      const hasMainCss = Boolean(doc.getElementById?.('ag-prism-css'));
      try {
        if (doc.head && !doc.getElementById?.(SETTINGS_STYLE_ID)) {
          const stEl = doc.createElement('style'); stEl.id = SETTINGS_STYLE_ID; stEl.setAttribute('data-ag-fallback', '1'); stEl.textContent = SETTINGS_FALLBACK_CSS; stEl.disabled = false; ap(doc.head, stEl);
        }
      } catch {}

      const existing = doc.getElementById(SETTINGS_SEC_ID);
      if (existing) {
        if (qs(panel, '#' + SETTINGS_SEC_ID) === existing && ga(existing, 'data-ag-cs-lang') === lang) {
          installDetachObserver(existing);
          syncRootState(existing, lang, ui);
          return;
        }
        try { existing.__prismDetachMo?.disconnect?.(); existing.__prismDetachMo = null; } catch {}
        existing.remove();
      }

      const sections = Array.from(qa(panel, 'div.space-y-2')).filter((s) => !s.id.startsWith('ag-cs-') && !s.parentElement?.closest('div.space-y-2'));
      const fallbackCards = !sections.length ? Array.from(qa(panel, '.agy-card')).filter((c) => !c.closest('#ag-cs-settings-sec')) : [];
      const anchor = sections[sections.length - 1] || fallbackCards[fallbackCards.length - 1]?.parentElement || fallbackCards[fallbackCards.length - 1];
      if (!anchor?.parentElement) {
        setSettingsCssEnabled(doc, false);
        return;
      }

      const BTN = 'ag-cs-seg-btn data-[pressed]:bg-secondary data-[pressed]:text-foreground';
      const initOpen = ['1', 'true'].includes(readStore(STORAGE_SETTINGS_OPEN_KEY));
      const mappedTab = readStore(STORAGE_SETTINGS_SUBTAB_KEY) === 'interaction' ? 'workspace' : readStore(STORAGE_SETTINGS_SUBTAB_KEY);
      let activeSubTab = ['appearance', 'workspace', 'modules', 'config'].includes(mappedTab) ? mappedTab : 'appearance';

      const sec = mkEl('div', initOpen ? 'space-y-2 is-open' : 'space-y-2');
      sec.id = SETTINGS_SEC_ID;
      for (const [k, v] of [
        ['data-ag-no-i18n', ''], ['translate', 'no'], ['data-no-translate', 'true'], ['data-ag-localization-skip', 'true'],
        ['data-agy-no-translate', 'true'], ['data-antigravity-zh-skip', '1'], ['data-ag-cs-lang', lang],
        ['data-open', initOpen ? '1' : '0'], ['data-ag-cs-open', initOpen ? '1' : '0'],
      ]) sa(sec, k, v);

      const foldSummaryEl = mkEl('span', 'ag-cs-settings-fold-summary', resolveSummary(lang, ui));
      sa(foldSummaryEl, 'data-ag-cs-fold-summary');
      const foldHead = mkB('ag-cs-settings-fold-head', undefined, 'data-ag-cs-fold-toggle');
      sa(foldHead, 'aria-expanded', initOpen);
      sa(foldHead, 'aria-label', initOpen ? ui.foldCollapseHint || 'Collapse' : ui.foldExpandHint || 'Expand');
      const brandMark = mkEl('span', 'ag-cs-settings-brand-mark'); sa(brandMark, 'aria-hidden', 'true'); brandMark.innerHTML = renderObsidianPrismBrandSvg();
      const foldLeft = ap(mkEl('span', 'ag-cs-settings-fold-left'), brandMark, mkEl('h3', '', ui.sectionTitle || 'Slate'), mkEl('span', 'ag-cs-settings-ver', `v${version}`));
      const chevron = mkEl('span', 'ag-cs-settings-fold-chevron'); sa(chevron, 'data-ag-cs-chevron'); sa(chevron, 'aria-hidden', 'true'); chevron.innerHTML = CHEVRON_SVG;
      ap(foldHead, foldLeft, ap(mkEl('span', 'ag-cs-settings-fold-right'), foldSummaryEl, chevron));
      const foldBody = mkEl('div', initOpen ? 'ag-cs-settings-fold-body is-open' : 'ag-cs-settings-fold-body');
      sa(foldBody, 'data-open', initOpen ? '1' : '0'); sa(foldBody, 'aria-hidden', !initOpen);
      ap(sec, foldHead, foldBody);

      let foldBodyBuilt = false;
      const ensureFoldBodyBuilt = () => {
        if (foldBodyBuilt) return;
        foldBodyBuilt = true;
        sa(sec, 'data-body-built', '1');

        mutate(() => {
          const U = (k, d = '') => ui[k] || d;
          const { defs: rowDefs, groups } = buildRowDefinitions(ui, i18nCore);

          const buildRow = (r) => {
            const row = mkEl('div'); sa(row, 'data-ag-cs-row', r.key);
            const tSpan = mkEl('span', '', r.title); sa(tSpan, 'data-k', 't');
            const dSpan = mkEl('span', 'whitespace-pre-wrap', r.desc); sa(dSpan, 'data-k', 'd');
            const textCol = ap(mkEl('div', 'flex-1'), ap(mkEl('div', 'ag-cs-settings-title-line'), tSpan), dSpan);
            const group = mkEl('div', 'ag-cs-seg-group'); sa(group, 'role', 'group');
            const curVal = effVal(r.key, lang);
            const isSwitch = r.opts.length === 2 && ((r.opts[0][0] === true && r.opts[1][0] === false) || (r.opts[0][0] === 'on' && r.opts[1][0] === 'off'));
            if (isSwitch) {
              sa(group, 'data-ui-kind', 'switch'); sa(group, 'data-switch-on', isSwitchValOn(curVal) ? '1' : '0');
              const thumb = mkEl('span', 'ag-cs-switch-thumb'); sa(thumb, 'aria-hidden', 'true'); ap(group, thumb);
            }
            for (const [val, lbl] of r.opts) {
              const valJson = JSON.stringify(val), isTone = r.key === 'accentTone';
              const b = mkB(BTN, isTone ? undefined : lbl, 'data-ag-cs-key', r.key);
              if (isTone) {
                const dot = mkEl('span', 'ag-cs-tone-dot'); sa(dot, 'data-tone', val); sa(dot, 'aria-hidden', 'true');
                ap(b, dot, mkEl('span', '', lbl));
              }
              sa(b, 'data-ag-cs-val', valJson);
              const act = Boolean(matchBtn(r.key, valJson, curVal));
              b.__agOn = act; sa(b, 'aria-pressed', act);
              if (act) sa(b, 'data-pressed');
              if (isSwitch) { b.tabIndex = act ? -1 : 0; sa(b, 'tabindex', act ? '-1' : '0'); }
              on(b, 'click', (ev) => {
                if (ev && typeof ev === 'object' && handledGroupClicks) handledGroupClicks.add(ev);
                const prevBtn = Array.from(group.children).find((s) => s.tagName === 'BUTTON' && (ga(s, 'aria-pressed') === 'true' || s.hasAttribute('data-pressed')));
                if (prevBtn === b && matchBtn(r.key, valJson, effVal(r.key, getLang()))) return;
                let nextFocusBtn = null;
                for (const sib of group.children) {
                  if (sib.tagName !== 'BUTTON') continue;
                  const isCur = sib === b;
                  sib.__agOn = isCur; sa(sib, 'aria-pressed', isCur);
                  if (isCur) sa(sib, 'data-pressed'); else ra(sib, 'data-pressed');
                  if (isSwitch) {
                    sib.tabIndex = isCur ? -1 : 0; sa(sib, 'tabindex', isCur ? '-1' : '0');
                    if (!isCur) nextFocusBtn = sib;
                  }
                }
                if (isSwitch) {
                  sa(group, 'data-switch-on', isSwitchValOn(val) ? '1' : '0');
                  if (nextFocusBtn && (doc.activeElement === b || ev?.detail === 0)) try { nextFocusBtn.focus?.(); } catch {}
                }
                if (isFn(saveSetting)) saveSetting(r.key, val);
                if (sec.isConnected) {
                  const lNow = getLang();
                  syncRootState(sec, lNow, uiText(lNow));
                }
              });
              ap(group, b);
            }
            return ap(row, ap(mkEl('div', 'py-2'), textCol, ap(mkEl('div', 'shrink-0'), group)));
          };

          const topDeck = mkEl('div', 'ag-cs-settings-topdeck'); sa(topDeck, 'data-ag-cs-topdeck', '1');
          const subTabBar = mkEl('div', 'ag-cs-subtabs'); sa(subTabBar, 'role', 'tablist');
          const subTabBtns = [], groupElsById = new Map();
          const applySubTab = (sid) => {
            activeSubTab = sid; writeStore(STORAGE_SETTINGS_SUBTAB_KEY, sid);
            for (const sb of subTabBtns) sa(sb, 'aria-selected', ga(sb, 'data-ag-cs-subtab') === sid);
            for (const [gid, gel] of groupElsById.entries()) setVis(gel, sid === gid);
          };
          for (const [sid, slbl] of [
            ['appearance', U('subTabAppearance', 'Appearance')], ['workspace', U('subTabWorkspace', 'Workspace')],
            ['modules', U('subTabModules', 'Modules')], ['config', U('subTabConfig', 'Config')],
          ]) {
            const sb = mkB('ag-cs-subtab-btn', slbl, 'data-ag-cs-subtab', sid);
            sa(sb, 'role', 'tab'); sa(sb, 'aria-selected', activeSubTab === sid);
            onClk(sb, () => mutate(() => applySubTab(sid)));
            subTabBtns.push(sb); ap(subTabBar, sb);
          }
          const fileInput = mkEl('input'); fileInput.type = 'file'; sa(fileInput, 'accept', '.json,application/json'); setVis(fileInput, false);
          ap(foldBody, ap(topDeck, subTabBar, fileInput));

          const groupsWrap = mkEl('div', 'ag-cs-settings-groups');
          for (const grp of groups) {
            const grpEl = mkEl('div', 'ag-cs-settings-group'); sa(grpEl, 'data-ag-cs-group', grp.id);
            groupElsById.set(grp.id, grpEl);
            const list = mkEl('div', 'ag-cs-settings-card divide-y');
            for (const k of grp.keys) if (rowDefs[k]) ap(list, buildRow(rowDefs[k]));
            ap(groupsWrap, ap(grpEl, mkEl('div', 'ag-cs-settings-subhead', grp.title), list));
          }

          const cfgGrp = mkEl('div', 'ag-cs-settings-group'); sa(cfgGrp, 'data-ag-cs-group', 'config');
          groupElsById.set('config', cfgGrp);

          const updBox = mkEl('div', 'ag-cs-about-box'); sa(updBox, 'data-ag-cs-updates', '1');
          const updHint = mkEl('span', 'ag-cs-cfg-hint', 'gulush1/agy-slate'); sa(updHint, 'data-ag-cs-upd-status');
          const setUpdStatus = (msg, tone = '') => mutate(() => { updHint.textContent = msg; if (tone) sa(updHint, 'data-tone', tone); else ra(updHint, 'data-tone'); });
          const autoBtn = mkB('ag-cs-thought-btn', U('updAutoOn', 'Auto: On'), 'data-ag-cs-upd-action', 'auto');
          const checkBtn = mkB('ag-cs-thought-btn', U('updCheckBtn', 'Check'), 'data-ag-cs-upd-action', 'check');
          const installBtn = mkB('ag-cs-thought-btn', U('updInstallBtn', 'Update'), 'data-ag-cs-upd-action', 'apply');
          sa(installBtn, 'data-primary', '1'); setVis(installBtn, false);
          const applyUpdRes = (r, isCheck = false) => {
            if (!sec.isConnected) return;
            const uNow = uiText(getLang()) || {}, repo = r?.repo || 'gulush1/agy-slate';
            if (r?.applying) {
              installBtn.disabled = true; checkBtn.disabled = true;
              setUpdStatus(uNow.updInstalling || 'Downloading & installing…');
              return;
            }
            if (r?.updateAvailable) {
              mutate(() => setVis(installBtn, true));
              setUpdStatus(`${uNow.updAvailable || 'Update available'}: v${r.latestVersion || ''}`, 'ok');
              return;
            }
            mutate(() => setVis(installBtn, false));
            if (r?.offline) setUpdStatus(isCheck ? (uNow.updOffline || 'Updater offline') : repo, isCheck ? 'err' : '');
            else if (r?.ok) setUpdStatus(`${uNow.updUpToDate || 'Up to date'} (${repo})`);
            else if (r?.error && isCheck) setUpdStatus(`${uNow.updErr || 'Update check failed'}: ${r.error}`, 'err');
            else setUpdStatus(repo);
          };
          onClk(autoBtn, () => {
            const cur = isSwitchValOn(effVal('autoUpdate', getLang()));
            applyBatch({ autoUpdate: !cur });
            if (sec.isConnected) {
              const lNow = getLang();
              syncRootState(sec, lNow, uiText(lNow) || ui);
            }
          });
          onClk(checkBtn, () => {
            const br = getWin()?.__agPrismUsageBridge, uNow = uiText(getLang()) || {};
            if (!isFn(br?.updater)) { setUpdStatus(uNow.updOffline || 'Updater offline', 'err'); return; }
            checkBtn.disabled = true;
            setUpdStatus(uNow.updChecking || 'Checking GitHub…');
            Promise.resolve(br.updater({ op: 'check' })).then((r) => applyUpdRes(r, true)).catch(() => {
              if (sec.isConnected) setUpdStatus((uiText(getLang()) || {}).updErr || 'Update check failed', 'err');
            }).finally(() => { checkBtn.disabled = false; });
          });
          onClk(installBtn, () => {
            const br = getWin()?.__agPrismUsageBridge, uNow = uiText(getLang()) || {};
            if (!isFn(br?.updater)) { setUpdStatus(uNow.updOffline || 'Updater offline', 'err'); return; }
            installBtn.disabled = true; checkBtn.disabled = true;
            setUpdStatus(uNow.updInstalling || 'Downloading & installing…');
            Promise.resolve(br.updater({ op: 'apply' }, 120000)).then((r) => {
              if (!sec.isConnected) return;
              const u2 = uiText(getLang()) || {};
              if (r?.ok || r?.disposed) {
                mutate(() => setVis(installBtn, false));
                setUpdStatus(r?.alreadyLatest ? `${u2.updUpToDate || 'Up to date'} (${r.repo || 'gulush1/agy-slate'})` : (u2.updApplied || 'Updated — hot-reloading…'), 'ok');
              } else setUpdStatus(r?.offline ? (u2.updOffline || 'Updater offline') : `${u2.updErr || 'Update check failed'}: ${r?.error || 'error'}`, 'err');
            }).catch(() => {
              if (sec.isConnected) setUpdStatus((uiText(getLang()) || {}).updErr || 'Update check failed', 'err');
            }).finally(() => { installBtn.disabled = false; checkBtn.disabled = false; });
          });
          ap(updBox, ap(mkEl('div', 'ag-cs-about-repo-row'), ap(mkEl('div', 'ag-cs-cfg-meta'), mkEl('span', 'ag-cs-cfg-title', `${U('updTitle', 'Updates')} · v${version}`), updHint), ap(mkEl('div', 'ag-cs-thought-btn-group'), autoBtn, checkBtn, installBtn)));
          const brInit = getWin()?.__agPrismUsageBridge;
          if (isFn(brInit?.updater)) Promise.resolve(brInit.updater({ op: 'status' }, 4000)).then((r) => applyUpdRes(r, false)).catch(() => {});

          const cfgBox = mkEl('div', 'ag-cs-about-box'); sa(cfgBox, 'data-ag-cs-config', '1');
          const cfgHint = mkEl('span', 'ag-cs-cfg-hint', U('cfgToolbarHint', 'Export settings to JSON, import a backup, or reset defaults.'));
          sa(cfgHint, 'data-ag-cs-cfg-status');
          const setCfgStatus = (msg, tone = '') => mutate(() => { cfgHint.textContent = msg; if (tone) sa(cfgHint, 'data-tone', tone); else ra(cfgHint, 'data-tone'); });
          if (pendingCfgToast && pendingCfgToast.exp > Date.now()) {
            const msg = (pendingCfgToast.key && ui[pendingCfgToast.key]) || pendingCfgToast.fallback || '';
            const tone = pendingCfgToast.tone || 'ok';
            pendingCfgToast = null;
            if (msg) setCfgStatus(msg, tone);
          } else pendingCfgToast = null;

          const exportBtn = mkB('ag-cs-thought-btn', U('cfgExportBtn', 'Export JSON'), 'data-ag-cs-cfg-action', 'export');
          onClk(exportBtn, () => {
            const lNow = getLang(), uNow = uiText(lNow) || {}, cur = {};
            for (const k of SCHEMA_KEYS) cur[k] = effVal(k, lNow);
            if (isPersistedAutoLang(ctx)) cur.language = 'auto';
            const jsonStr = JSON.stringify(buildSanitizedConfigExport(cur, null, version), null, 2), win = getWin();
            try {
              if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && isFn(URL.createObjectURL)) {
                const url = URL.createObjectURL(new Blob([jsonStr], { type: 'application/json;charset=utf-8' }));
                const dl = mkEl('a'); dl.href = url; dl.download = `agy-slate-settings-v${version}.json`;
                dl.click?.(); setTimeout(() => URL.revokeObjectURL(url), 1500);
              } else win?.navigator?.clipboard?.writeText?.(jsonStr);
            } catch { try { win?.navigator?.clipboard?.writeText?.(jsonStr); } catch {} }
            setCfgStatus(uNow.cfgExportOk || 'Exported', 'ok');
          });

          const applyRestoredPatch = (patch, toastKey, fallback) => {
            pendingCfgToast = { key: toastKey, fallback, tone: 'ok', exp: Date.now() + 2500 };
            applyBatch(patch);
            const rl = getLang(), ru = uiText(rl) || {};
            if (sec.isConnected) {
              pendingCfgToast = null;
              mutate(() => syncRootState(sec, rl, ru));
              setCfgStatus(ru[toastKey] || fallback, 'ok');
            }
          };
          const handleImportRaw = (rawText) => {
            const lNow = getLang(), uNow = uiText(lNow) || {}, res = validateImportedConfigJson(rawText);
            if (!res.ok) { setCfgStatus(uNow.cfgImportErr || 'Invalid JSON', 'err'); return false; }
            applyRestoredPatch(res.settings, 'cfgImportOk', 'Restored');
            return true;
          };
          on(fileInput, 'change', () => {
            const f = fileInput.files?.[0];
            if (!f) return;
            if (isFn(f.text)) void f.text().then(handleImportRaw).catch(() => handleImportRaw(''));
            else if (typeof FileReader === 'function') { const rd = new FileReader(); rd.onload = () => handleImportRaw(String(rd.result || '')); rd.readAsText(f); }
            fileInput.value = '';
          });

          const importBtn = mkB('ag-cs-thought-btn', U('cfgImportBtn', 'Import JSON'), 'data-ag-cs-cfg-action', 'import');
          onClk(importBtn, () => fileInput.click?.());
          const resetBtn = mkB('ag-cs-thought-btn', U('cfgResetBtn', 'Reset Defaults'), 'data-ag-cs-cfg-action', 'reset');
          sa(resetBtn, 'data-danger', '1');
          onClk(resetBtn, () => applyRestoredPatch(getDefaultSettingsPatch(true), 'cfgResetOk', 'Reset'));

          ap(cfgBox, ap(mkEl('div', 'ag-cs-about-repo-row'), ap(mkEl('div', 'ag-cs-cfg-meta'), mkEl('span', 'ag-cs-cfg-title', U('cfgToolbarTitle', 'Config')), cfgHint), ap(mkEl('div', 'ag-cs-thought-btn-group'), exportBtn, importBtn, resetBtn)));
          ap(groupsWrap, ap(cfgGrp, mkEl('div', 'ag-cs-settings-subhead', U('grpConfig', 'Configuration Backup & Reset')), updBox, cfgBox));
          ap(foldBody, groupsWrap);

          applySubTab(activeSubTab);
          sec.__lastSyncSig = '';
          const lNow = getLang();
          syncRootState(sec, lNow, uiText(lNow) || ui);
        });
      };

      sec.__ensureFoldBody = ensureFoldBodyBuilt;
      on(foldHead, 'click', (ev) => {
        ev?.preventDefault?.();
        const nextOpen = ga(sec, 'data-open') !== '1', openStr = nextOpen ? '1' : '0';
        writeStore(STORAGE_SETTINGS_OPEN_KEY, openStr);
        if (nextOpen) ensureFoldBodyBuilt();
        mutate(() => {
          sa(sec, 'data-open', openStr); sa(sec, 'data-ag-cs-open', openStr);
          const clOp = nextOpen ? 'add' : 'remove';
          sec.classList?.[clOp]?.('is-open'); sa(foldHead, 'aria-expanded', nextOpen);
          sa(foldHead, 'aria-label', nextOpen ? ui.foldCollapseHint || 'Collapse' : ui.foldExpandHint || 'Expand');
          sa(foldBody, 'data-open', openStr); sa(foldBody, 'aria-hidden', !nextOpen); foldBody.classList?.[clOp]?.('is-open');
        });
      });

      ap(anchor.parentElement, sec);
      installDetachObserver(sec);
      if (initOpen || ctx.lazyFold === false || !hasMainCss) ensureFoldBodyBuilt();
      else syncRootState(sec, lang, ui);
    });
  }

  const exportedApi = {
    SETTINGS_SEC_ID, PRISM_SETTINGS_SCHEMA, PRISM_STORAGE_KEYS, parseMascotSpec, encodeMascotSpec,
    getDefaultSettingsPatch, buildSanitizedConfigExport, validateImportedConfigJson, clearPrismLocalStorage, mountOrSyncSettingsSection,
  };
  if (typeof module === 'object' && module.exports) module.exports = exportedApi;
  G.__agPrismSettingsPanel = exportedApi;
  if (typeof window !== 'undefined' && window !== G) window.__agPrismSettingsPanel = exportedApi;
})(typeof globalThis !== 'undefined' ? globalThis : window);
