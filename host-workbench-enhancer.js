// Obsidian Prism — Host Workbench Deep-Surface Enhancer (host-workbench-enhancer.js)
// 1. Cross-origin zero-intrusion Sidecar UI (`plugin://*` Swarm / Pulse) 4-theme postMessage bridge (0fps idle).
// 2. Code block glass sticky header companion + manual [Fold (N lines)] / [Expand] toggle (>= 48 lines, scrollTop anchored, zero auto-fold).
// 3. Long-conversation rail (`[data-testid="conversation-navigator"]`) hover outline popover + Alt+Up/Down instant turn jump.
// 4. Native Antigravity chrome polish (Settings dialog rail, Subagent ambient, Sidebar overflow fold, Fast scroll-to-bottom,
//    Permissions menu state, Queued row feedback, OverviewSection GPU fold) + Channel 6 Inline Diff light delegation.

(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const MIN_CODE_FOLD_LINES = 48;
  const SONAR_DURATION_MS = 720;
  const OUTLINE_HIDE_DELAY_MS = 220;

  function markNoTr(e) {
    if (e && e.setAttribute) {
      for (const s of 'translate=no,data-no-translate=true,data-ag-localization-skip=true,data-agy-no-translate=true,data-antigravity-zh-skip=1'.split(',')) {
        const p = s.split('=');
        e.setAttribute(p[0], p[1]);
      }
    }
    return e;
  }

  const SIDECAR_THEME_VARS =
    '--background,--content,--shell,--body-background,--sidebar,--sidebar-muted,--sidebar-secondary,--card,--card-border,--border,--secondary,--secondary-foreground,--muted,--muted-foreground,--foreground,--placeholder,--primary,--primary-foreground,--accent,--link,--error,--warning,--success,--scrim,--ag-cs-tonal-0,--ag-cs-tonal-1,--ag-cs-tonal-2,--ag-cs-tonal-3,--ag-cs-tonal-4,--font-sans'.split(',');
  const S_VP = '[data-testid="autoscroll-viewport"]';
  const S_CV = '[data-testid="conversation-view"]';
  const S_NT = '[data-testid="conversation-navigator-turn"]';
  const S_NG = '[data-testid="conversation-navigator-group"]';
  const S_TRIG = '.ag-cs-nav-outline-trigger';
  const A_OVC = 'data-ag-ov-sec-closing';

  const UI_RAW = {
    'zh-CN': '折叠|展开|行|提问导航| 轮|收起步骤|已收起 | 项|已是最简|过滤本会话提问...|无匹配提问|章节|',
    'zh-TW': '摺疊|展開|行|提問導覽| 輪|收起步驟|已收起 | 項|已是最簡|過濾本會話提問...|無匹配提問|章節|',
    en: 'Fold|Expand|L|Outline| turns|Fold Steps|Folded ||All clean|Filter prompts...|No matching prompts|Chapter|Prompts',
    ja: '折りたたむ|展開|行|プロンプト目次||手順を畳む||件畳みました|完了|質問を絞り込む...|一致なし|章|',
    ko: '접기|펼치기|줄|질문 목차| 턴|단계 접기||개 접힘|완료|질문 검색...|일치 항목 없음|챕터|',
    es: 'Contraer|Expandir|L|Esquema| turnos|Contraer pasos|Contraído ||Todo limpio|Filtrar preguntas...|Sin coincidencias|Capítulo|Preguntas',
    fr: 'Replier|Déplier|L|Plan| tours|Replier étapes|Replié ||Tout est clair|Filtrer les requêtes...|Aucun résultat|Chapitre|Requêtes',
    de: 'Einklappen|Ausklappen|Z|Gliederung| Runden|Schritte einklappen|Eingeklappt ||Bereinigt|Prompts filtern...|Keine Treffer|Kapitel|Prompts',
    ru: 'Свернуть|Развернуть| стр.|Оглавление| сообщ.|Свернуть шаги|Свёрнуто: ||Уже свёрнуто|Фильтр запросов...|Ничего не найдено|Раздел|Запросы',
  };
  const UI_STRINGS = {};
  for (const k in UI_RAW) {
    const a = UI_RAW[k].split('|');
    UI_STRINGS[k] = {
      foldCode: (n) => `${a[0]} (${n}${a[2]})`,
      expandCode: (n) => `${a[1]} (${n}${a[2]})`,
      outlineBtn: a[3],
      outlineTitle: (n) => `${a[12] || a[3]} · ${n}${a[4]}`,
      foldSteps: a[5],
      foldedFeedback: (n) => (n > 0 ? `${a[6]}${n}${a[7]}` : a[8]),
      searchPlaceholder: a[9],
      emptyMatch: a[10],
      chapterBadge: a[11],
    };
  }
  UI_STRINGS.zh = UI_STRINGS['zh-CN'];

  function isElementLike(n) {
    return Boolean(n && (n.nodeType === 1 || (n.nodeType === undefined && typeof n.tagName === 'string')));
  }

  function normEnhLang(langRaw) {
    const l = String(langRaw || '').trim().toLowerCase().replace(/_/g, '-');
    if (!l || l === 'auto') return 'en';
    if (l === 'yue' || l.startsWith('yue-') || l === 'zh-yue' || l.includes('cantonese')) return 'zh-CN';
    if (/^zh-(tw|hant|hk|mo)/.test(l) || l === 'tw' || l === 'hant') return 'zh-TW';
    if (/^zh/.test(l)) return 'zh-CN';
    if (/^(ja|jp)/.test(l) || l === 'japanese') return 'ja';
    if (/^(ko|kr)/.test(l) || l === 'korean') return 'ko';
    if (/^es/.test(l) || l === 'spanish') return 'es';
    if (/^fr/.test(l) || l === 'french') return 'fr';
    if (/^de/.test(l) || l === 'german') return 'de';
    if (/^ru(?:$|-)/.test(l) || l === 'russian' || l === 'русский') return 'ru';
    return 'en';
  }

  function resolveLocalePack(langRaw) {
    return UI_STRINGS[normEnhLang(langRaw)] || UI_STRINGS.en;
  }

  function isEditableElement(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.getAttribute?.('contenteditable') === 'true' || el.isContentEditable === true) return true;
    if (el.closest?.('[contenteditable="true"], input, textarea, select, [role="textbox"]')) return true;
    return false;
  }

  const ga = (e, k) => e?.getAttribute?.(k);
  const sa = (e, k, v) => e?.setAttribute?.(k, String(v));
  const ha = (e, k) => Boolean(e?.hasAttribute?.(k));
  const ra = (e, k) => e?.removeAttribute?.(k);
  const qs = (e, s) => e?.querySelector?.(s) || null;
  const qa = (e, s) => e?.querySelectorAll?.(s) || [];
  const cl = (e, s) => e?.closest?.(s) || null;
  const tagU = (e) => String(e?.tagName || '').toUpperCase();

  const A_DLG = 'data-ag-cs-settings-dlg',
    A_NAV = 'data-ag-cs-settings-nav',
    A_ACT = 'data-ag-cs-nav-active';
  const S_NAV_KW =
    /\b(?:general|appearance|shortcuts?|keybindings?|account|models?|agent|browser|mcp|notifications?|about|theme|editor|privacy|extensions?|plugins?|rules|workflows?|customiz|keyboard|billing|usage|terminal|voice|audio|skills?)\b|通用|常规|常規|一般|外观|外觀|外観|快捷键|快捷鍵|ショートカット|账户|帳戶|模型|智能体|浏览器|瀏覽器|通知|关于|關於|主题|主題|编辑器|編輯器|隐私|隱私|扩展|擴展|插件|规则|規則|工作流|键盘|鍵盤|用量|终端|終端|语音|語音|技能/i;
  const S_ACT_BG = /^(?:(?:dark|light):)?(?:bg-secondary|bg-sidebar-secondary|bg-sidebar-accent|bg-accent|bg-muted)(?:\/\d+)?$/;
  const S_ACT_BG2 = /^(?:(?:dark|light):)?(?:bg-secondary|bg-sidebar-secondary|bg-sidebar-accent)(?:\/\d+)?$/;
  const normLbl = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const isDescOf = (a, n) => {
    for (let p = n; p; p = p.parentElement) if (p === a) return true;
    return false;
  };

  function syncSettingsDialogChrome(d, runMut, setA) {
    if (!d?.querySelectorAll) return;
    const dlgs = qa(d, '[role="dialog"]');
    if (!dlgs.length) return;
    const run = typeof runMut === 'function' ? runMut : (f) => f();
    const put =
      typeof setA === 'function'
        ? setA
        : (e, k, v) => {
            if (e && ga(e, k) !== v) sa(e, k, v);
          };
    const clr = (r, a, keep) =>
      qa(r, `[${a}]`).forEach((e) => {
        if (e !== keep && ha(e, a)) ra(e, a);
      });
    const navBtnsOf = (c) => {
      const out = [];
      for (const b of qa(c, 'button, [role="tab"], [role="menuitem"]')) {
        if (
          !b ||
          b.hidden ||
          ga(b, 'aria-hidden') === 'true' ||
          ga(b, 'role') === 'switch' ||
          b.classList?.contains?.('agy-select-trigger') ||
          cl(b, '[data-slot="toggle-group"], .agy-card, #ag-cs-settings-sec')
        ) {
          continue;
        }
        if (/\b(?:close|dismiss)\b|关闭|關閉|閉じる/i.test(`${ga(b, 'aria-label') || ''} ${ga(b, 'data-testid') || ''}`)) continue;
        const t = normLbl(b.textContent);
        if (t.length >= 1 && t.length <= 48) out.push(b);
      }
      return out;
    };

    const isNodeShown = (el, stopAt) => {
      for (let p = el; p && p !== stopAt; p = p.parentElement) {
        if (p.hidden || p.style?.display === 'none' || p.classList?.contains?.('hidden')) return false;
      }
      return true;
    };

    run(() => {
      for (const dlg of dlgs) {
        if (!dlg || tagU(dlg) !== 'DIV' || dlg.classList?.contains?.('agy-overlay') || ha(dlg, 'data-hover-card-popup')) continue;
        const scroller = qs(dlg, '[data-testid="settings-main-scroller"]');
        const sbNav = qs(dlg, '[data-testid="settings-sidebar"]');
        const contentRoot = scroller || dlg;
        const cards = Array.from(qa(contentRoot, '.agy-card')).filter(
          (c) => c.classList?.contains?.('divide-y') && isNodeShown(c, contentRoot)
        );
        const pSec = qs(dlg, '#ag-cs-settings-sec');
        let panel = null;
        for (const p of qa(contentRoot, 'div.p-6')) {
          if (!isNodeShown(p, contentRoot)) continue;
          if (qs(p, '#ag-cs-settings-sec') || qs(p, '.agy-card') || qs(p, 'h2') || qs(p, 'div.space-y-2')) {
            panel = p;
            if (qs(p, '#ag-cs-settings-sec') || qs(p, '.agy-card')) break;
          }
        }
        if (!panel && cards.length) panel = cl(cards[0], 'div.p-6') || cards[0].parentElement;
        if (!panel && pSec && isNodeShown(pSec, contentRoot)) panel = cl(pSec, 'div.p-6') || pSec.parentElement;
        if (!panel) {
          const hs = qa(contentRoot, 'h2');
          for (let j = hs.length - 1; j >= 0; j--) {
            if (isNodeShown(hs[j], contentRoot) && !cl(hs[j], 'nav, aside, [data-testid="settings-sidebar"], #ag-cs-settings-sec')) {
              panel = hs[j].parentElement;
              break;
            }
          }
        }

        let navCol = null,
          navBtns = [],
          rBranch = scroller || panel;
        const tryNav = (c) => {
          if (!c || c === dlg || c === panel || (panel && isDescOf(c, panel)) || tagU(c) === 'BUTTON') return false;
          if (c.classList?.contains?.('p-6') && qs(c, 'div.space-y-2')) return false;
          const bs = navBtnsOf(c);
          if (bs.length < 2) return false;
          if (!/^(?:NAV|ASIDE)$/.test(tagU(c)) && ga(c, 'data-testid') !== 'settings-sidebar' && bs.length < 3 && !bs.some((b) => S_NAV_KW.test(b.textContent || ''))) return false;
          navCol = c;
          navBtns = bs;
          return true;
        };
        if (sbNav) tryNav(sbNav);
        for (let cur = panel; cur && cur !== dlg && !navCol; cur = cur.parentElement) {
          const ks = cur.parentElement?.children || [];
          for (let k = 0; k < ks.length && ks[k] !== cur; k++) {
            if (tryNav(ks[k])) {
              rBranch = cur;
              break;
            }
          }
        }
        if (!navCol) for (const c of qa(dlg, 'nav, aside')) if (tryNav(c)) break;

        const hs = Array.from(qa(rBranch || panel || dlg, 'h2')).filter(
          (h) => isNodeShown(h, contentRoot) && !cl(h, '#ag-cs-settings-sec') && (!navCol || !isDescOf(navCol, h))
        );
        const hTxt = normLbl(hs[0]?.textContent);
        const isSet = Boolean(
          (sbNav && scroller) ||
            (panel && navCol) ||
            pSec ||
            cards.length ||
            (panel && hs.some((h) => S_NAV_KW.test(h.textContent || '')) && qs(panel, 'div.space-y-2'))
        );
        if (!isSet) {
          if (ha(dlg, A_DLG)) ra(dlg, A_DLG);
          clr(dlg, A_NAV, null);
          clr(dlg, A_ACT, null);
          continue;
        }
        put(dlg, A_DLG, '1');
        if (navCol) put(navCol, A_NAV, '1');
        clr(dlg, A_NAV, navCol);

        let act = null;
        if (navBtns.length) {
          const ah = navBtns.filter((b) => {
            const ac = ga(b, 'aria-current'),
              ds = ga(b, 'data-state'),
              da = ga(b, 'data-active');
            return (
              (ac && ac !== 'false') ||
              ga(b, 'aria-selected') === 'true' ||
              ga(b, 'aria-pressed') === 'true' ||
              ds === 'active' ||
              ds === 'selected' ||
              (da != null && da !== 'false' && da !== '0') ||
              ga(b, 'data-selected') === 'true'
            );
          });
          if (ah.length) act = (ah.length > 1 && hTxt && ah.find((b) => normLbl(b.textContent) === hTxt)) || ah[0];
          if (!act && hTxt) act = navBtns.find((b) => normLbl(b.textContent) === hTxt) || null;
          if (!act) {
            const ch = navBtns.filter((b) => String(b.className || '').split(/\s+/).some((t) => S_ACT_BG.test(t)));
            if (ch.length) {
              act =
                ch.length === 1
                  ? ch[0]
                  : ch.find((b) => String(b.className || '').split(/\s+/).some((t) => S_ACT_BG2.test(t))) || ch[0];
            }
          }
          if (!act && hTxt.length >= 2) {
            act =
              navBtns.find((b) => {
                const bt = normLbl(b.textContent);
                return bt.length >= 2 && (hTxt.includes(bt) || bt.includes(hTxt));
              }) || null;
          }
        }
        if (act) put(act, A_ACT, '1');
        clr(dlg, A_ACT, act);
      }
    });
  }

  function createHostEnhancerController(options = {}) {
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    const win = options.win || (typeof window !== 'undefined' ? window : null);
    const getLang =
      typeof options.getLang === 'function'
        ? options.getLang
        : () => {
            const de = doc?.documentElement;
            const raw = String(de?.getAttribute?.('data-ag-cs-lang') || '').trim();
            const htmlLang = String(de?.getAttribute?.('lang') || '').trim();
            return normEnhLang(
              (raw && raw.toLowerCase() !== 'auto' ? raw : '') ||
              (htmlLang && htmlLang.toLowerCase() !== 'auto' ? htmlLang : '') ||
              win?.navigator?.language ||
              'en'
            );
          };
    const getConfig = typeof options.getConfig === 'function' ? options.getConfig : () => ({});
    const extIsDestroyed = typeof options.isDestroyed === 'function' ? options.isDestroyed : () => false;
    const extIsConvRunning = typeof options.isConvRunning === 'function' ? options.isConvRunning : null;
    const mut = typeof options.runGuardedMut === 'function' ? options.runGuardedMut : (fn) => fn();
    const setA =
      typeof options.setAttrIfChanged === 'function'
        ? options.setAttrIfChanged
        : (el, name, val) => {
            if (el && ga(el, name) !== val) sa(el, name, val);
          };
    const tFn = typeof options.t === 'function' ? options.t : null;

    const mk = (t, c, x, ...ks) => {
      const e = doc.createElement(t);
      if (c) e.className = c;
      if (x != null) e.textContent = x;
      for (const k of ks) if (k) e.appendChild(k);
      return e;
    };

    let localDestroyed = false;
    const isDead = () => localDestroyed || extIsDestroyed();

    // ── Internal State & Cleanups ──────────────────────────────────────────
    let cachedAttrKey = '';
    let cachedThemeSample = null;
    let lastSyncedLang = '';
    let iframePushedSig = new WeakMap();
    let iframeSizeCache = new WeakMap();
    const boundIframes = new WeakSet();
    const iframeUnsubscribers = [];
    let iframeRo = null;

    const pruneUnsubs = (list, all, boundSet) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const rec = list[i];
        if (all || (rec && rec.el && rec.el.isConnected === false)) {
          list.splice(i, 1);
          if (rec?.el && boundSet) boundSet.delete(rec.el);
          try {
            (typeof rec === 'function' ? rec : rec?.unsub)?.();
          } catch {}
        }
      }
    };

    const codeLineCache = new WeakMap();
    const preSyncCache = new WeakMap();
    let sealedCodePres = new WeakSet();
    let cachedConvView = null;
    let lastOutlineStreamSyncAt = 0;

    const boundNavRails = new WeakSet();
    const navRailUnsubscribers = [];
    let activeNavRail = null;
    let outlinePopover = null;
    let outlineSearchInput = null;
    let outlineListEl = null;
    let outlineTitleEl = null;
    let outlineFoldBtn = null;
    let outlineFilterText = '';
    let outlineOpen = false;
    let lastOutlineStructSig = '';
    let lastOutlineActiveIdx = -1;
    let activeOutlineBtn = null;
    const outlineItemBtnByIdx = new Map();
    let lastCascadeId = '';
    let hideOutlineTimer = 0;
    let foldFeedbackTimer = 0;
    const sonarTimers = new Set();

    // Dedicated timer/rAF sets for non-Diff animations (strictly decoupled from Channel 6 Inline Diff)
    const nonDiffAnimTimers = new Set();
    const ovSecAnimRafs = new Set();
    let scrollGlideRaf = 0;
    let scrollGlideCleanup = null;

    const stats = {
      postMessageCount: 0,
      themeSampleCount: 0,
      foldedCodeBlocks: 0,
      jumpCount: 0,
      foldedStepsLastRun: 0,
      scrollGlideCount: 0,
    };

    function getStrings() {
      return resolveLocalePack(getLang());
    }

    function mkSvgIcon(kind, size = 14) {
      const SVG_NS = 'http://www.w3.org/2000/svg';
      if (!doc || typeof doc.createElementNS !== 'function') {
        const sp = doc.createElement('span');
        sp.setAttribute('aria-hidden', 'true');
        if (kind === 'menu') sp.textContent = '☰';
        return sp;
      }
      const svg = doc.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', kind === 'menu' ? '0 0 12 12' : '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', kind === 'menu' ? '1.4' : '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      if (kind !== 'menu') svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const addNode = (tag, attrs) => {
        const n = doc.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
        svg.appendChild(n);
      };
      if (kind === 'menu') {
        addNode('path', { d: 'M1.5 2.5H10.5M1.5 6H10.5M1.5 9.5H10.5' });
      }
      return svg;
    }

    function checkConvRunning(scope = null) {
      if (scope && typeof scope.querySelector === 'function') {
        const hit = scope.querySelector(
          '[data-testid="agent-input-box"] [data-testid="input-cancel-button"], [data-testid="agent-input-box"] [data-testid="stop-button"]'
        );
        if (hit) return true;
        if (findAllConvViews().length > 1) return false;
      }
      if (extIsConvRunning) return Boolean(extIsConvRunning());
      if (!doc || typeof doc.querySelector !== 'function') return false;
      return Boolean(
        doc.querySelector(
          '[data-testid="agent-input-box"] [data-testid="input-cancel-button"], [data-testid="agent-input-box"] [data-testid="stop-button"]'
        )
      );
    }
    const isConvRunning = () => checkConvRunning();

    function isFormalConv(cv) {
      return Boolean(
        cv &&
          cv.isConnected !== false &&
          cv.hidden !== true &&
          cv.style?.display !== 'none' &&
          !cv.closest?.('[data-testid="subagent-tab-conversation"]') &&
          !cv.closest?.('.agy-home') &&
          !cv.querySelector?.('.agy-home')
      );
    }

    function findAllConvViews() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      const views = doc.querySelectorAll(S_CV), out = [];
      for (let i = 0; i < views.length; i++) {
        if (isFormalConv(views[i])) out.push(views[i]);
      }
      return out;
    }

    function findPrimaryConvView(hintEl = null) {
      const hCv = hintEl?.matches?.(S_CV) ? hintEl : cl(hintEl, S_CV);
      if (isFormalConv(hCv)) {
        cachedConvView = hCv;
        return hCv;
      }
      const actCv = cl(doc?.activeElement, S_CV);
      if (isFormalConv(actCv)) {
        cachedConvView = actCv;
        return actCv;
      }
      if (isFormalConv(cachedConvView)) return cachedConvView;
      const formal = findAllConvViews();
      if (formal.length > 0) {
        cachedConvView = formal[0];
        return formal[0];
      }
      const views = qa(doc, S_CV);
      cachedConvView = views.length > 0 ? views[0] : null;
      return cachedConvView;
    }

    function findScrollViewport(startEl) {
      if (startEl?.closest) {
        const vp = startEl.closest(S_VP);
        if (vp) return vp;
        const ownCv = startEl.closest(S_CV);
        if (ownCv?.querySelector) {
          const ownVp = ownCv.querySelector(S_VP);
          if (ownVp) return ownVp;
        }
      }
      const cv = findPrimaryConvView(startEl);
      if (cv?.querySelector) {
        const vp = cv.querySelector(S_VP);
        if (vp) return vp;
      }
      return doc?.querySelector?.(S_VP) || null;
    }

    // ── 1. Sidecar (`plugin://*`) 4-Theme PostMessage Bridge ───────────────
    function readRootAttrKey() {
      const html = doc?.documentElement;
      if (!html) return '';
      const cfg = getConfig() || {};
      return [
        ...'style|theme|palette|light-preset|accent|corners|chat-font|code-font'.split('|').map((s) => ga(html, 'data-ag-cs-' + s) || ''),
        String(ga(html, 'style') || '').slice(0, 180),
        String(doc?.body?.className || ''),
        cfg.palette || '',
        cfg.lightPreset || '',
        cfg.accentTone || '',
      ].join('|');
    }

    function sampleRootTheme(force = false) {
      const html = doc?.documentElement;
      if (!html || !win || typeof win.getComputedStyle !== 'function') return null;
      const nextAttrKey = readRootAttrKey();
      if (!force && cachedThemeSample && cachedAttrKey === nextAttrKey) {
        return cachedThemeSample;
      }

      stats.themeSampleCount += 1;
      const cs = win.getComputedStyle(html);
      const vars = {};
      const sigParts = [];
      for (let i = 0; i < SIDECAR_THEME_VARS.length; i++) {
        const key = SIDECAR_THEME_VARS[i];
        const val = String(cs.getPropertyValue(key) || '').trim();
        if (val) {
          vars[key] = val;
          sigParts.push(`${key}:${val}`);
        }
      }
      if (!vars['--accent'] && vars['--primary']) {
        vars['--accent'] = vars['--primary'];
        sigParts.push(`--accent:${vars['--accent']}`);
      }

      const explicitTheme = ga(html, 'data-ag-cs-theme');
      const bodyCls = String(doc?.body?.className || '');
      const scheme = String(cs.getPropertyValue('color-scheme') || '').toLowerCase();
      const isLight =
        explicitTheme === 'light' ||
        /\b(?:theme-light|light-theme|light)\b/.test(bodyCls) ||
        (explicitTheme !== 'dark' && scheme.includes('light') && !scheme.includes('dark'));
      const themeType = isLight ? 'light' : 'dark';
      const pal = ga(html, 'data-ag-cs-palette') || 'obsidian';
      const lp = ga(html, 'data-ag-cs-light-preset') || 'crystal';
      const effectiveLp = pal === 'warm' || pal === 'claude' ? 'alabaster' : lp;
      const themeLabel = isLight ? (pal === 'host' ? 'prism-host-light' : `prism-${effectiveLp}`) : `prism-${pal}`;
      const sig = `${themeType}|${themeLabel}|${sigParts.join(';')}`;

      cachedAttrKey = nextAttrKey;
      cachedThemeSample = { themeType, themeLabel, vars, sig };
      return cachedThemeSample;
    }

    function resolveIframeTargetOrigin(iframe) {
      const raw = String(iframe?.getAttribute?.('src') ?? iframe?.src ?? '').trim();
      if (!raw) return null;
      const low = raw.toLowerCase();
      if (low.startsWith('plugin://') || low.startsWith('vscode-webview://')) return '*';
      if (/^https?:\/\//i.test(raw)) {
        const m = /^(https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?)(?:[/?#]|$)/i.exec(raw);
        if (!m) return null;
        if (typeof URL === 'function') {
          try {
            const u = new URL(raw);
            const h = u.hostname.toLowerCase();
            return h === '127.0.0.1' || h === 'localhost' ? u.origin : null;
          } catch {
            return null;
          }
        }
        return m[1].toLowerCase();
      }
      if (raw.startsWith('//') || raw.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
      const lo = win?.location?.origin;
      return lo && /^https?:\/\//i.test(lo) ? lo : '*';
    }

    function pushThemeToIframe(iframe, sample, force = false) {
      if (!iframe || !sample) return false;
      if (!force && iframePushedSig.get(iframe) === sample.sig) return false;
      const targetOrigin = resolveIframeTargetOrigin(iframe);
      if (!targetOrigin) return false;
      const cw = iframe.contentWindow;
      if (!cw || typeof cw.postMessage !== 'function') return false;
      try {
        cw.postMessage(
          {
            type: 'theme-change',
            payload: {
              theme: sample.themeLabel,
              themeType: sample.themeType,
              cssVariables: { ...sample.vars },
            },
          },
          targetOrigin
        );
        iframePushedSig.set(iframe, sample.sig);
        stats.postMessageCount += 1;
        return true;
      } catch {
        return false;
      }
    }

    function querySidecarIframes() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      const set = new Set();
      doc.querySelectorAll('iframe[data-testid="sidecar-iframe"]').forEach((f) => set.add(f));
      doc.querySelectorAll('[data-testid="sidecar-iframe-slot"] iframe').forEach((f) => set.add(f));
      doc.querySelectorAll('iframe.ag-ov-embed-frame').forEach((f) => set.add(f));
      return Array.from(set);
    }

    function isIframeHidden(f, rectHint = null) {
      if (!f || f.hidden === true || ga(f, 'aria-hidden') === 'true') return true;
      const cached =
        rectHint && (rectHint.width !== undefined || rectHint.height !== undefined)
          ? rectHint
          : iframeSizeCache.get(f);
      const r = cached || f.getBoundingClientRect?.();
      return Boolean(r && r.width <= 0 && r.height <= 0);
    }

    function pushIfVis(f, force, rectHint = null) {
      if (isDead() || isIframeHidden(f, rectHint)) return;
      const s = sampleRootTheme(false);
      if (s) pushThemeToIframe(f, s, force);
    }

    function syncSidecarThemeBridge(forceSample = false) {
      if (isDead() || !doc) return;
      const iframes = querySidecarIframes();
      if (!iframes.length) {
        if (forceSample) sampleRootTheme(true);
        return;
      }
      pruneUnsubs(iframeUnsubscribers, false, boundIframes);
      if (!iframeRo && win?.ResizeObserver) {
        iframeRo = new win.ResizeObserver((es) => {
          if (isDead()) return;
          for (const e of es || []) {
            const f = e?.target;
            if (!f) continue;
            const cr = e?.contentRect;
            if (cr && (cr.width !== undefined || cr.height !== undefined)) {
              iframeSizeCache.set(f, { width: cr.width, height: cr.height });
              if (cr.width > 0 || cr.height > 0) pushIfVis(f, false, cr);
            } else {
              iframeSizeCache.delete(f);
              pushIfVis(f, false);
            }
          }
        });
      }
      const vis = [];
      for (const frame of iframes) {
        if (!boundIframes.has(frame) && frame.addEventListener) {
          boundIframes.add(frame);
          const onLoad = () => {
            iframePushedSig.delete(frame);
            pushIfVis(frame, true);
          };
          frame.addEventListener('load', onLoad);
          try {
            iframeRo?.observe?.(frame);
          } catch {}
          iframeUnsubscribers.push({
            el: frame,
            unsub: () => {
              iframeSizeCache.delete(frame);
              try {
                frame.removeEventListener('load', onLoad);
              } catch {}
              try {
                iframeRo?.unobserve?.(frame);
              } catch {}
            },
          });
        }
        if (!isIframeHidden(frame)) vis.push(frame);
      }
      if (!vis.length) {
        if (forceSample) sampleRootTheme(true);
        return;
      }
      const need =
        forceSample ||
        !cachedThemeSample ||
        cachedAttrKey !== readRootAttrKey() ||
        vis.some((f) => iframePushedSig.get(f) !== cachedThemeSample.sig);
      const sample = need ? sampleRootTheme(forceSample) : cachedThemeSample;
      if (sample) for (const f of vis) pushThemeToIframe(f, sample, false);
    }

    function refreshOutlineLocaleTexts() {
      const ui = getStrings();
      mut(() => {
        if (outlineSearchInput) outlineSearchInput.placeholder = ui.searchPlaceholder;
        if (outlineFoldBtn && !foldFeedbackTimer) outlineFoldBtn.textContent = ui.foldSteps;
        qa(doc, S_TRIG).forEach((b) => setA(b, 'aria-label', ui.outlineBtn || 'Outline'));
      });
      if (outlineOpen) {
        renderOutlinePopover();
      } else if (outlinePopover && outlineListEl) {
        renderOutlineListOnly();
      }
    }

    function onThemeChange(force = true) {
      if (isDead()) return;
      lastSyncedLang = String(getLang() || '');
      if (force) iframePushedSig = new WeakMap();
      syncSidecarThemeBridge(Boolean(force));
      refreshCodeFoldLabels();
      refreshOutlineLocaleTexts();
      syncSidebarOverflowTools();
      mut(() => {
        for (const p of qa(doc, '[data-testid="overview-panel"]')) paintOverviewNativeSections(p, true);
      });
      try {
        win?.__agPrismInlineDiff?.sync?.(getConfig(), {
          t: tFn,
          getLang,
          runGuardedMut: mut,
          setAttrIfChanged: setA,
        });
      } catch {}
    }

    // ── 2. Code Block Sticky Header & Manual Fold (>= 48 Lines) ────────────
    function resolveCodeCardParts(pre) {
      if (!isElementLike(pre)) return null;
      const card = pre.firstElementChild;
      if (!isElementLike(card) || tagU(card) !== 'DIV') return null;
      const cardCls = String(card.className || '');
      if (/\b(?:carousel|mermaid)\b/i.test(cardCls) || ga(card, 'data-testid') === 'carousel') return null;
      const kids = card.children;
      if (!kids || kids.length < 2) return null;
      const header = kids[0];
      const body = kids[1];
      if (!isElementLike(header) || !isElementLike(body)) return null;
      const hdrCls = String(header.className || '');
      const hasHeaderShape =
        hdrCls.includes('border-b') ||
        hdrCls.includes('justify-between') ||
        Boolean(header.querySelector?.('button'));
      if (!hasHeaderShape) return null;
      return { card, header, body };
    }

    function countCodeLines(bodyEl) {
      if (!bodyEl) return 0;
      if (typeof bodyEl.querySelectorAll === 'function') {
        const lineNodes = bodyEl.querySelectorAll('.code-line');
        if (lineNodes && lineNodes.length > 0) return lineNodes.length;
      }
      const rawText = String(bodyEl.textContent || '');
      const len = rawText.length;
      const cached = codeLineCache.get(bodyEl);
      if (cached && cached.textLen === len) return cached.lineCount;
      let count = 0;
      const end = len > 0 && rawText.charCodeAt(len - 1) === 10 ? len - 1 : len;
      if (end > 0) {
        count = 1;
        let pos = 0;
        while ((pos = rawText.indexOf('\n', pos)) !== -1 && pos < end) {
          count += 1;
          pos += 1;
        }
      }
      codeLineCache.set(bodyEl, { textLen: len, lineCount: count });
      return count;
    }

    function formatFoldBtnLabel(folded, lineCount) {
      const ui = getStrings();
      return folded ? ui.expandCode(lineCount) : ui.foldCode(lineCount);
    }

    function toggleCodeCardFold(card, btn) {
      if (!card || !btn) return;
      const lineCount = parseInt(ga(btn, 'data-lines') || '0', 10) || MIN_CODE_FOLD_LINES;
      const isCurrentlyFolded = ga(card, 'data-ag-cs-code-folded') === '1';

      if (!isCurrentlyFolded) {
        const vp = findScrollViewport(card);
        const cardRect = typeof card.getBoundingClientRect === 'function' ? card.getBoundingClientRect() : null;
        const vpRect = vp && typeof vp.getBoundingClientRect === 'function' ? vp.getBoundingClientRect() : null;

        mut(() => {
          sa(card, 'data-ag-cs-code-folded', '1');
          sa(btn, 'aria-expanded', 'false');
          btn.textContent = formatFoldBtnLabel(true, lineCount);
        });
        stats.foldedCodeBlocks += 1;

        if (vp && cardRect && vpRect && cardRect.top < vpRect.top) {
          const delta = Math.round(cardRect.top - vpRect.top - 12);
          vp.scrollTop = Math.max(0, (vp.scrollTop || 0) + delta);
        }
      } else {
        mut(() => {
          ra(card, 'data-ag-cs-code-folded');
          sa(btn, 'aria-expanded', 'true');
          btn.textContent = formatFoldBtnLabel(false, lineCount);
        });
      }
    }

    function getPreBodyStamp(body) {
      if (!body) return '';
      const ch = body.children;
      const cLen = ch ? ch.length : 0;
      if (cLen > 1) {
        const first = ch[0];
        const firstSub = first?.children;
        const firstSig = firstSub && firstSub.length > 0 ? `n${firstSub.length}` : String(first?.textContent || '').length;
        const last = ch[cLen - 1];
        return `c:${cLen}:${firstSig}:${String(last?.textContent || '').length}`;
      }
      const target = cLen === 1 ? ch[0] : body;
      const sub = target.children;
      if (sub && sub.length > 1) {
        return `s:${sub.length}:${String(sub[sub.length - 1]?.textContent || '').length}`;
      }
      if (target.childNodes?.length === 1 && target.firstChild?.nodeType === 3) {
        return `t:${target.firstChild.length}`;
      }
      return `t:${String(target.textContent || '').length}`;
    }

    function getFastPreCodeLen(pre) {
      const card = pre?.firstElementChild;
      const body = card?.children?.[1];
      if (!body) return -1;
      const ch = body.children;
      const cLen = ch ? ch.length : 0;
      if (cLen > 1) {
        const last = ch[cLen - 1];
        const lastSub = last?.children;
        const lastSig =
          lastSub && lastSub.length > 0
            ? lastSub.length
            : last?.firstChild?.nodeType === 3
            ? last.firstChild.length
            : 0;
        return cLen * 131072 + lastSig;
      }
      const target = cLen === 1 ? ch[0] : body;
      const sub = target?.children;
      if (sub && sub.length > 0) {
        const last = sub[sub.length - 1];
        const lastLen = last?.firstChild?.nodeType === 3 ? last.firstChild.length : last?.children?.length || 0;
        return sub.length * 131072 + lastLen;
      }
      if (target?.childNodes?.length === 1 && target.firstChild?.nodeType === 3) {
        return target.firstChild.length;
      }
      const cnLen = target?.childNodes?.length || 0;
      if (cnLen > 1) {
        const lastCn = target.lastChild;
        return cnLen * 131072 + (lastCn?.nodeType === 3 ? lastCn.length : 0);
      }
      return 0;
    }

    function hasFollowingSiblingInResp(pre, resp) {
      if (!pre || !resp) return false;
      let cur = pre;
      while (cur && cur !== resp) {
        if (cur.nextElementSibling) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function syncCodeBlocks(scope = null) {
      if (isDead() || !doc?.querySelectorAll) return;
      const queryRoot = scope && scope !== doc && typeof scope.querySelectorAll === 'function' ? scope : doc;
      const PRE_SEL = '[data-testid="planner-response-text"] pre, [data-testid="agent-response"] pre, [data-testid="artifact-view"] pre';
      let pres;
      if (queryRoot !== doc) {
        if (tagU(queryRoot) === 'PRE') {
          pres = cl(queryRoot, '[data-testid="planner-response-text"], [data-testid="agent-response"], [data-testid="artifact-view"]')
            ? [queryRoot]
            : [];
        } else if (queryRoot.matches?.('[data-testid="planner-response-text"], [data-testid="agent-response"], [data-testid="artifact-view"]')) {
          pres = qa(queryRoot, 'pre');
        } else {
          pres = qa(queryRoot, PRE_SEL);
        }
      } else {
        pres = qa(doc, PRE_SEL);
      }
      if (!pres.length) return;

      const curLang = lastSyncedLang || String(getLang() || '');
      const AF = 'data-ag-cs-code-folded',
        AS = 'data-ag-cs-code-sticky',
        AR = 'data-ag-cs-rich-pre';

      const pendingPres = [];
      for (let i = 0; i < pres.length; i++) {
        const pre = pres[i];
        if (sealedCodePres.has(pre)) {
          const prevRec = preSyncCache.get(pre);
          const codeLen = prevRec ? getFastPreCodeLen(pre) : -1;
          if (
            prevRec &&
            codeLen >= 0 &&
            pre.__agCodeLen === codeLen &&
            prevRec.lang === curLang &&
            ga(prevRec.header, AS) === '1' &&
            (prevRec.lineCount < MIN_CODE_FOLD_LINES || (prevRec.btn && prevRec.btn.isConnected !== false && prevRec.btn.parentElement))
          ) {
            continue;
          }
          sealedCodePres.delete(pre);
          if (prevRec) prevRec.sealed = false;
        }
        pendingPres.push(pre);
      }
      if (!pendingPres.length) return;

      const views = findAllConvViews();
      const convScopes = views.length > 0 ? views : [findPrimaryConvView()].filter(Boolean);
      const streamingPres = new Set();
      const lastRespByConv = new Map();
      let defaultLastResp = null;
      for (let v = 0; v < convScopes.length; v++) {
        const cv = convScopes[v];
        const responses = qa(cv, '[data-testid="planner-response-text"], [data-testid="agent-response"]');
        const lr = responses.length > 0 ? responses[responses.length - 1] : null;
        if (lr) {
          lastRespByConv.set(cv, lr);
          if (!defaultLastResp) defaultLastResp = lr;
          if (checkConvRunning(cv)) {
            const rPres = qa(lr, 'pre');
            const tailPre = rPres.length > 0 ? rPres[rPres.length - 1] : null;
            if (tailPre && !hasFollowingSiblingInResp(tailPre, lr)) streamingPres.add(tailPre);
          }
        }
      }

      mut(() => {
        for (let i = 0; i < pendingPres.length; i++) {
          const pre = pendingPres[i];
          if (streamingPres.has(pre)) {
            if (ga(pre, AR) !== '1' && tagU(pre.firstElementChild) === 'DIV') {
              setA(pre, AR, '1');
            }
            continue;
          }
          const prevRec = preSyncCache.get(pre);
          const recValid =
            prevRec &&
            prevRec.lang === curLang &&
            ga(prevRec.header, AS) === '1' &&
            (prevRec.lineCount < MIN_CODE_FOLD_LINES || (prevRec.btn && prevRec.btn.isConnected !== false && prevRec.btn.parentElement));
          if (recValid && prevRec.sealed) {
            const codeLen = getFastPreCodeLen(pre);
            if (codeLen >= 0) {
              pre.__agCodeLen = codeLen;
              sealedCodePres.add(pre);
            }
            continue;
          }

          let hasDirectDiv = false;
          for (const c of pre.children || []) {
            if (tagU(c) === 'DIV') {
              hasDirectDiv = true;
              break;
            }
          }
          if (hasDirectDiv) setA(pre, AR, '1');
          else if (ha(pre, AR)) ra(pre, AR);

          const ownCv = cl(pre, S_CV);
          const lastResp = (ownCv && lastRespByConv.get(ownCv)) || defaultLastResp;
          const canSeal = Boolean(
            lastResp &&
              !cl(pre, '[data-testid="artifact-view"]') &&
              (!lastResp.contains?.(pre) || hasFollowingSiblingInResp(pre, lastResp))
          );
          if (recValid && prevRec.stamp === getPreBodyStamp(prevRec.body)) {
            if (canSeal) {
              prevRec.sealed = true;
              const codeLen = getFastPreCodeLen(pre);
              if (codeLen >= 0) {
                pre.__agCodeLen = codeLen;
                sealedCodePres.add(pre);
              }
            }
            continue;
          }

          const parts = resolveCodeCardParts(pre);
          if (!parts) {
            qs(pre, '.ag-cs-code-fold-btn')?.remove();
            const staleHdr = qs(pre, `[${AS}="1"]`);
            if (staleHdr) ra(staleHdr, AS);
            continue;
          }
          const { card, header, body } = parts;
          setA(header, AS, '1');

          const lineCount = countCodeLines(body);
          let btn = prevRec?.btn?.parentElement ? prevRec.btn : qs(header, '.ag-cs-code-fold-btn');
          if (lineCount < MIN_CODE_FOLD_LINES) {
            btn?.remove();
            if (ha(card, AF)) ra(card, AF);
            preSyncCache.set(pre, {
              header,
              body,
              btn: null,
              lineCount,
              lang: curLang,
              stamp: getPreBodyStamp(body),
              sealed: canSeal,
            });
            if (canSeal) {
              const codeLen = getFastPreCodeLen(pre);
              if (codeLen >= 0) {
                pre.__agCodeLen = codeLen;
                sealedCodePres.add(pre);
              }
            }
            continue;
          }

          const folded = ga(card, AF) === '1';
          const lbl = formatFoldBtnLabel(folded, lineCount);
          if (btn) {
            setA(btn, 'data-lines', String(lineCount));
            setA(btn, 'aria-expanded', folded ? 'false' : 'true');
            if (btn.textContent !== lbl) btn.textContent = lbl;
          } else {
            btn = markNoTr(mk('button', 'ag-cs-code-fold-btn', lbl));
            btn.type = 'button';
            sa(btn, 'data-ag-no-i18n', '');
            sa(btn, 'data-ag-owned', '1');
            sa(btn, 'data-no-press-spring', '1');
            sa(btn, 'data-lines', lineCount);
            sa(btn, 'aria-expanded', folded ? 'false' : 'true');
            btn.addEventListener('click', (ev) => {
              ev?.preventDefault?.();
              ev?.stopPropagation?.();
              toggleCodeCardFold(card, btn);
            });
            const lc = header.lastElementChild;
            if (lc && lc !== header.firstElementChild && tagU(lc) === 'DIV') lc.insertBefore(btn, lc.firstChild);
            else header.appendChild(btn);
          }
          preSyncCache.set(pre, {
            header,
            body,
            btn,
            lineCount,
            lang: curLang,
            stamp: getPreBodyStamp(body),
            sealed: canSeal,
          });
          if (canSeal) {
            const codeLen = getFastPreCodeLen(pre);
            if (codeLen >= 0) {
              pre.__agCodeLen = codeLen;
              sealedCodePres.add(pre);
            }
          }
        }
      });
    }

    function refreshCodeFoldLabels() {
      const btns = qa(doc, '.ag-cs-code-fold-btn');
      if (!btns.length) return;
      mut(() => {
        for (const b of btns) {
          const n = parseInt(ga(b, 'data-lines') || '0', 10) || MIN_CODE_FOLD_LINES;
          b.textContent = formatFoldBtnLabel(ga(b, 'aria-expanded') === 'false', n);
        }
      });
    }

    // ── 3. Long-Conversation Navigator Outline, Step Folding & Alt+Up/Down ─
    function pulseSonarOnElement(target) {
      if (!target) return;
      mut(() => sa(target, 'data-ag-cs-sonar', '1'));
      const tid = setTimeout(() => {
        sonarTimers.delete(tid);
        if (!isDead() && target.isConnected !== false) mut(() => ra(target, 'data-ag-cs-sonar'));
      }, SONAR_DURATION_MS);
      sonarTimers.add(tid);
    }

    function scrollElementToTopInViewport(target) {
      if (!target) return;
      const vp = findScrollViewport(target),
        tr = target.getBoundingClientRect?.(),
        vr = vp?.getBoundingClientRect?.();
      if (vp && tr && vr && vr.height > 0) {
        const top = Math.max(0, Math.round((vp.scrollTop || 0) + (tr.top - vr.top) - 16));
        if (typeof vp.scrollTo === 'function') vp.scrollTo({ top, behavior: 'smooth' });
        else vp.scrollTop = top;
        return;
      }
      target.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }

    function getMountedUserTurns(convView) {
      const root = convView || findPrimaryConvView();
      if (!root?.querySelectorAll) return [];
      const steps = Array.from(qa(root, '[data-testid="user-input-step"]'));
      return steps.length ? steps : Array.from(qa(root, '[data-testid="user-message-bubble"]'));
    }

    function jumpUserTurn(delta, targetEl = null) {
      if (isDead() || !delta) return false;
      const conv = findPrimaryConvView(targetEl),
        turns = getMountedUserTurns(conv);
      if (!turns.length) return false;
      const vr = findScrollViewport(conv)?.getBoundingClientRect?.(),
        ay = vr && vr.height > 0 ? vr.top + 36 : 80;
      let idx = -1;
      if (delta < 0) {
        for (let i = turns.length - 1; i >= 0; i--) {
          const r = turns[i].getBoundingClientRect?.();
          if (r && r.top < ay - 8) {
            idx = i;
            break;
          }
        }
        if (idx < 0) idx = 0;
      } else {
        for (let i = 0; i < turns.length; i++) {
          const r = turns[i].getBoundingClientRect?.();
          if (r && r.top > ay + 8) {
            idx = i;
            break;
          }
        }
        if (idx < 0) idx = turns.length - 1;
      }
      const target = turns[idx];
      if (!target) return false;
      scrollElementToTopInViewport(target);
      pulseSonarOnElement(target);
      stats.jumpCount++;
      return true;
    }

    let foldRafId = 0;
    function cancelFoldRaf() {
      if (foldRafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(foldRafId);
      foldRafId = 0;
    }

    function foldHistoricalSteps(convOverride = null) {
      if (isDead() || !doc) return 0;
      cancelFoldRaf();
      const conv = convOverride || cl(activeNavRail, S_CV) || findPrimaryConvView();
      if (!conv?.querySelectorAll) return 0;
      const uSteps = getMountedUserTurns(conv),
        lastU = uSteps[uSteps.length - 1] || null;
      const aResps = Array.from(qa(conv, '[data-testid="agent-response"]')),
        lastA = aResps[aResps.length - 1] || null;
      const multi = aResps.length >= 2 || uSteps.length >= 2;
      const cols = Array.from(
        qa(conv, '[data-testid="tool-group-collapsible"][aria-expanded="true"], [data-testid="thinking-collapsible-trigger"][aria-expanded="true"]')
      );
      const tgts = [];
      for (let i = 0; i < cols.length; i++) {
        const b = cols[i];
        if (multi && (lastA?.contains?.(b) || (lastU?.compareDocumentPosition?.(b) & 4))) continue;
        if (!multi && i === cols.length - 1) continue;
        if (ga(b, 'aria-expanded') === 'true' && typeof b.click === 'function') tgts.push(b);
      }
      const clickPair = (s) => {
        for (let k = s; k < Math.min(tgts.length, s + 2); k++) {
          const b = tgts[k];
          if (b && b.isConnected !== false && ga(b, 'aria-expanded') === 'true') {
            try {
              b.click();
            } catch {}
          }
        }
      };
      const total = tgts.length;
      stats.foldedStepsLastRun = total;
      if (total <= 4 || typeof requestAnimationFrame !== 'function') {
        for (let i = 0; i < total; i += 2) clickPair(i);
        return total;
      }
      clickPair(0);
      let cur = 2;
      const step = () => {
        foldRafId = 0;
        if (isDead()) return;
        clickPair(cur);
        cur += 2;
        if (cur < tgts.length) foldRafId = requestAnimationFrame(step);
      };
      foldRafId = requestAnimationFrame(step);
      return total;
    }

    function extractPromptSnippet(stepEl) {
      if (!stepEl) return '';
      const contentEl =
        qs(stepEl, '[data-testid="user-message-content"]') ||
        qs(stepEl, '[data-testid="user-message-bubble"]') ||
        stepEl;
      const raw = String(contentEl.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      return raw.length > 68 ? `${raw.slice(0, 66)}…` : raw || '(Prompt)';
    }

    function parseTurnDotMeta(dot) {
      const aria = String(ga(dot, 'aria-label') || '');
      const m = aria.match(/(\d+)\s*(?:of|\/)\s*(\d+)/i);
      if (m) return { turn: parseInt(m[1], 10) || 0, total: parseInt(m[2], 10) || 0 };
      const tail = aria.match(/(?:of|\/)\s*(\d+)/i);
      const lead = aria.match(/(\d+)/);
      return {
        turn: lead ? parseInt(lead[1], 10) || 0 : 0,
        total: tail ? parseInt(tail[1], 10) || 0 : 0,
      };
    }

    function isTurnDotActive(dot) {
      if (!dot) return false;
      return (
        ga(dot, 'aria-current') === 'true' ||
        ga(dot, 'data-active') === 'true' ||
        ga(dot, 'data-selected') === 'true' ||
        ga(dot, 'data-state') === 'active' ||
        Boolean(qs(dot, '[data-active="true"], .bg-primary, .bg-foreground'))
      );
    }

    function isHostGroupCardVisible() {
      for (const c of qa(doc, '[data-testid="conversation-navigator-group-card"]')) {
        if (!c || c.hidden || c.isConnected === false) continue;
        const d = c.style?.getPropertyValue ? c.style.getPropertyValue('display') : c.style?.display;
        if (d !== 'none') return true;
      }
      return false;
    }

    function collectOutlineModel(navRail) {
      const conv = cl(navRail, S_CV) || findPrimaryConvView();
      const chapters = navRail
        ? Array.from(qa(navRail, S_NG)).map((btn) => ({
            btn,
            label: String(ga(btn, 'aria-label') || ga(btn, 'data-group-key') || '').trim(),
          }))
        : [];
      const dots = navRail ? Array.from(qa(navRail, S_NT)) : [],
        pd = dots.map(parseTurnDotMeta);
      let total = 0,
        actTurn = 0;
      for (let i = 0; i < dots.length; i++) {
        if (pd[i].total > total) total = pd[i].total;
        if (!actTurn && pd[i].turn > 0 && isTurnDotActive(dots[i])) actTurn = pd[i].turn;
      }
      const steps = getMountedUserTurns(conv);
      if (!total) total = steps.length;
      const vr = findScrollViewport(conv)?.getBoundingClientRect?.(),
        midY = vr && vr.height > 0 ? vr.top + vr.height * 0.35 : 240;
      let actIdx = steps.length - 1;
      for (let i = 0; i < steps.length; i++) {
        const r = steps[i].getBoundingClientRect?.();
        if (r && r.top <= midY) actIdx = i;
      }
      const exact = steps.length > 0 && pd.length === steps.length && pd.every((d) => d.turn > 0);
      let start = Math.max(1, total - steps.length + 1);
      if (!exact && actTurn > 0 && actIdx >= 0 && steps.length > 0) start = Math.max(1, Math.min(start, actTurn - actIdx));
      const items = steps.map((el, i) => ({
        el,
        turnNum: exact ? pd[i].turn : start + i,
        text: extractPromptSnippet(el),
        active: i === actIdx,
      }));
      return { totalTurns: Math.max(total, items.length), chapters, items };
    }

    function cancelHideOutlineTimer() {
      if (hideOutlineTimer) {
        clearTimeout(hideOutlineTimer);
        hideOutlineTimer = 0;
      }
    }

    function scheduleHideOutline() {
      cancelHideOutlineTimer();
      hideOutlineTimer = setTimeout(() => {
        hideOutlineTimer = 0;
        closeNavOutline();
      }, OUTLINE_HIDE_DELAY_MS);
    }

    function ensureOutlinePopover(hostParent) {
      if (outlinePopover && outlinePopover.parentElement === hostParent) return outlinePopover;
      if (outlinePopover) outlinePopover.remove();
      if (!doc || !hostParent) return null;

      const ui = getStrings();
      const title = mk('span', 'ag-cs-nav-outline-title');
      const foldBtn = mk('button', 'ag-cs-nav-fold-steps-btn', ui.foldSteps);
      foldBtn.type = 'button';
      sa(foldBtn, 'data-no-press-spring', '1');
      foldBtn.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        foldBtn.textContent = getStrings().foldedFeedback(foldHistoricalSteps());
        if (foldFeedbackTimer) clearTimeout(foldFeedbackTimer);
        foldFeedbackTimer = setTimeout(() => {
          foldFeedbackTimer = 0;
          if (!isDead() && outlineFoldBtn) outlineFoldBtn.textContent = getStrings().foldSteps;
        }, 1200);
      });
      const search = mk('input', 'ag-cs-nav-outline-search');
      search.type = 'search';
      search.placeholder = ui.searchPlaceholder;
      search.addEventListener('input', () => {
        outlineFilterText = String(search.value || '').trim().toLowerCase();
        renderOutlineListOnly();
      });
      search.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          ev.stopPropagation();
          closeNavOutline();
        } else if (ev.key === 'Enter') {
          qs(outlineListEl, 'button.ag-cs-nav-outline-item, button.ag-cs-nav-outline-chapter')?.click?.();
        }
      });
      const list = mk('div', 'ag-cs-nav-outline-list');
      const pop = markNoTr(
        mk(
          'div',
          'ag-cs-nav-outline-popover',
          null,
          mk('div', 'ag-cs-nav-outline-head', null, title, foldBtn),
          mk('div', 'ag-cs-nav-outline-search-wrap', null, search),
          list
        )
      );
      sa(pop, 'role', 'region');
      sa(pop, 'data-ag-no-i18n', '');
      sa(pop, 'data-ag-owned', '1');
      pop.hidden = true;
      pop.addEventListener('pointerenter', cancelHideOutlineTimer);
      pop.addEventListener('pointerleave', () => {
        if (doc.activeElement !== search) scheduleHideOutline();
      });
      hostParent.appendChild(pop);
      outlinePopover = pop;
      outlineTitleEl = title;
      outlineFoldBtn = foldBtn;
      outlineSearchInput = search;
      outlineListEl = list;
      lastOutlineStructSig = '';
      lastOutlineActiveIdx = -1;
      activeOutlineBtn = null;
      outlineItemBtnByIdx.clear();
      return pop;
    }

    function readCurrentCascadeId(convOverride = null) {
      const cv = convOverride || cl(activeNavRail, S_CV) || findPrimaryConvView();
      const id =
        ga(cv, 'data-cascade-id') ||
        ga(cl(cv, '[data-cascade-id]'), 'data-cascade-id') ||
        ga(qs(cv, '[data-cascade-id]'), 'data-cascade-id') ||
        ga(qs(doc, '[data-cascade-id]'), 'data-cascade-id') ||
        '';
      return String(id).trim();
    }

    function syncCascadeChange(closeIfOpen = true) {
      const nextCid = readCurrentCascadeId();
      if (nextCid === lastCascadeId) return false;
      const hadPrev = Boolean(lastCascadeId);
      lastCascadeId = nextCid;
      if (!hadPrev && !nextCid) return false;
      lastOutlineStructSig = '';
      lastOutlineActiveIdx = -1;
      activeOutlineBtn = null;
      outlineItemBtnByIdx.clear();
      outlineFilterText = '';
      if (outlineSearchInput?.value) outlineSearchInput.value = '';
      if (closeIfOpen && outlineOpen) closeNavOutline();
      return true;
    }

    function renderOutlineListOnly(forceRebuild = false) {
      if (!outlineListEl || !doc) return;
      const cascadeChanged = syncCascadeChange(false);
      const ui = getStrings();
      const model = collectOutlineModel(activeNavRail);
      const q = outlineFilterText;
      const structParts = [lastCascadeId, lastSyncedLang, model.totalTurns, q, model.chapters.length, model.items.length];
      for (let i = 0; i < model.chapters.length; i++) structParts.push(model.chapters[i].label);
      let activeIdx = -1;
      for (let i = 0; i < model.items.length; i++) {
        const it = model.items[i];
        if (it.active) activeIdx = i;
        structParts.push(`${it.turnNum}:${it.text}`);
      }
      const nextStructSig = structParts.join('\x1f');
      if (!forceRebuild && !cascadeChanged && nextStructSig === lastOutlineStructSig && outlineListEl.firstChild) {
        for (let i = 0; i < model.items.length; i++) {
          const btn = outlineItemBtnByIdx.get(i);
          if (btn) btn.__agTurnEl = model.items[i].el;
        }
        if (activeIdx !== lastOutlineActiveIdx) {
          const nextBtn = activeIdx >= 0 ? outlineItemBtnByIdx.get(activeIdx) || null : null;
          mut(() => {
            if (activeOutlineBtn && activeOutlineBtn !== nextBtn) ra(activeOutlineBtn, 'data-active');
            if (nextBtn) setA(nextBtn, 'data-active', '1');
          });
          activeOutlineBtn = nextBtn;
          lastOutlineActiveIdx = activeIdx;
        }
        return;
      }
      lastOutlineStructSig = nextStructSig;
      lastOutlineActiveIdx = activeIdx;
      activeOutlineBtn = null;
      outlineItemBtnByIdx.clear();
      mut(() => {
        if (outlineTitleEl) outlineTitleEl.textContent = ui.outlineTitle(model.totalTurns);
        while (outlineListEl.firstChild) outlineListEl.removeChild(outlineListEl.firstChild);
        let renderedCount = 0;
        for (let i = 0; i < model.chapters.length; i++) {
          const ch = model.chapters[i];
          if (q && !ch.label.toLowerCase().includes(q)) continue;
          const row = mk(
            'button',
            'ag-cs-nav-outline-chapter',
            null,
            mk('span', 'ag-cs-nav-outline-badge', ui.chapterBadge),
            mk('span', 'ag-cs-nav-outline-text', ch.label)
          );
          row.type = 'button';
          sa(row, 'data-no-press-spring', '1');
          row.addEventListener('click', (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            try {
              ch.btn.click?.();
            } catch {}
          });
          outlineListEl.appendChild(row);
          renderedCount++;
        }
        for (let i = 0; i < model.items.length; i++) {
          const it = model.items[i];
          const numStr = `#${it.turnNum}`;
          if (q && !it.text.toLowerCase().includes(q) && !numStr.includes(q)) continue;
          const row = mk(
            'button',
            'ag-cs-nav-outline-item',
            null,
            mk('span', 'ag-cs-nav-outline-num', numStr),
            mk('span', 'ag-cs-nav-outline-text', it.text)
          );
          row.type = 'button';
          sa(row, 'data-no-press-spring', '1');
          sa(row, 'data-turn-num', it.turnNum);
          row.__agTurnEl = it.el;
          if (it.active) {
            sa(row, 'data-active', '1');
            activeOutlineBtn = row;
          }
          outlineItemBtnByIdx.set(i, row);
          row.addEventListener('click', (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            const targetEl = row.__agTurnEl || it.el;
            scrollElementToTopInViewport(targetEl);
            pulseSonarOnElement(targetEl);
            stats.jumpCount++;
          });
          outlineListEl.appendChild(row);
          renderedCount++;
        }
        if (!renderedCount) outlineListEl.appendChild(mk('div', 'ag-cs-nav-outline-empty', ui.emptyMatch));
      });
    }

    function renderOutlinePopover() {
      const navRail = activeNavRail || qs(doc, '[data-testid="conversation-navigator"]');
      if (!navRail) return null;
      activeNavRail = navRail;
      const hp = cl(navRail, '[data-testid="conversation-view"]') || navRail.parentElement || doc?.body;
      if (!hp) return null;
      let pop = null;
      mut(() => {
        pop = ensureOutlinePopover(hp);
        if (!pop) return;
        const ui = getStrings();
        if (outlineSearchInput) outlineSearchInput.placeholder = ui.searchPlaceholder;
        if (outlineFoldBtn && !foldFeedbackTimer) outlineFoldBtn.textContent = ui.foldSteps;
      });
      if (!pop) return null;
      renderOutlineListOnly();
      return pop;
    }

    function openNavOutline(railOverride = null) {
      if (isDead() || !doc || isHostGroupCardVisible()) return false;
      cancelHideOutlineTimer();
      const navRail = railOverride || qs(doc, '[data-testid="conversation-navigator"]');
      if (!navRail) return false;
      activeNavRail = navRail;
      const pop = renderOutlinePopover();
      if (!pop) return false;
      outlineOpen = true;
      mut(() => {
        pop.hidden = false;
        sa(pop, 'data-open', '1');
      });
      return true;
    }

    function closeNavOutline() {
      cancelHideOutlineTimer();
      outlineOpen = false;
      if (!outlinePopover) return;
      mut(() => {
        ra(outlinePopover, 'data-open');
        outlinePopover.hidden = true;
      });
    }

    function syncNavRails() {
      if (isDead() || !doc?.querySelectorAll) return;
      pruneUnsubs(navRailUnsubscribers, false, boundNavRails);
      const rails = qa(doc, '[data-testid="conversation-navigator"]');
      const PASSIVE_OPT = { passive: true };
      for (let i = 0; i < rails.length; i++) {
        const rail = rails[i];
        if (boundNavRails.has(rail) || typeof rail.addEventListener !== 'function') continue;
        boundNavRails.add(rail);
        let trigBtn = qs(rail, S_TRIG) || null;
        if (!trigBtn && doc.createElement && rail.appendChild) {
          trigBtn = markNoTr(mk('button', 'ag-cs-nav-outline-trigger', null, mkSvgIcon('menu', 12)));
          trigBtn.type = 'button';
          sa(trigBtn, 'data-ag-owned', '1');
          sa(trigBtn, 'aria-label', getStrings().outlineBtn || 'Outline');
          sa(trigBtn, 'data-no-press-spring', '1');
          trigBtn.addEventListener('pointerenter', () => openNavOutline(rail), PASSIVE_OPT);
          trigBtn.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            outlineOpen ? closeNavOutline() : openNavOutline(rail);
          });
          mut(() => rail.appendChild(trigBtn));
        }
        let lastHoverTarget = null;
        let lastHoverAt = 0;
        let navHoverTm = 0;
        const cancelNavHover = () => {
          if (navHoverTm) {
            clearTimeout(navHoverTm);
            navHoverTm = 0;
          }
        };
        const onPointerHover = (ev) => {
          const tgt = ev?.target || null;
          const onTrig = Boolean(cl(tgt, S_TRIG));
          const onGrp = !onTrig && Boolean(cl(tgt, S_NG));
          if (
            !onTrig &&
            (onGrp ||
              qs(rail, `${S_NT}[data-base-ui-tooltip-trigger],${S_NT}[data-trigger-disabled],${S_NT}[data-turn-index]`))
          ) {
            cancelNavHover();
            lastHoverTarget = tgt;
            if (outlineOpen && doc.activeElement !== outlineSearchInput) {
              if (onGrp || cl(tgt, S_NT)) closeNavOutline();
              else scheduleHideOutline();
            }
            return;
          }
          if (outlineOpen && activeNavRail === rail && outlinePopover && outlinePopover.isConnected !== false) {
            cancelNavHover();
            cancelHideOutlineTimer();
            lastHoverTarget = tgt;
            return;
          }
          const now = Date.now();
          if (tgt && tgt === lastHoverTarget && now - lastHoverAt < 24) return;
          lastHoverTarget = tgt;
          lastHoverAt = now;
          if (isHostGroupCardVisible()) return;
          if (!navHoverTm) {
            navHoverTm = setTimeout(() => {
              navHoverTm = 0;
              if (!isDead() && !isHostGroupCardVisible()) openNavOutline(rail);
            }, 130);
          }
        };
        const onLeave = () => {
          cancelNavHover();
          lastHoverTarget = null;
          scheduleHideOutline();
        };
        rail.addEventListener('pointerenter', onPointerHover, PASSIVE_OPT);
        rail.addEventListener('pointerover', onPointerHover, PASSIVE_OPT);
        rail.addEventListener('pointerleave', onLeave, PASSIVE_OPT);
        navRailUnsubscribers.push({
          el: rail,
          unsub: () => {
            try {
              cancelNavHover();
              rail.removeEventListener('pointerenter', onPointerHover, PASSIVE_OPT);
              rail.removeEventListener('pointerover', onPointerHover, PASSIVE_OPT);
              rail.removeEventListener('pointerleave', onLeave, PASSIVE_OPT);
              trigBtn?.remove?.();
            } catch {}
          },
        });
      }
      if (outlineOpen && outlinePopover && outlinePopover.isConnected !== false) {
        if (isHostGroupCardVisible() && doc.activeElement !== outlineSearchInput) {
          closeNavOutline();
        } else {
          const now = Date.now();
          if (!checkConvRunning() || now - lastOutlineStreamSyncAt >= 200) {
            lastOutlineStreamSyncAt = now;
            renderOutlineListOnly();
          }
        }
      }
    }

    // ── 4. Permissions Menu, Subagent Ambient, Sidebar Fold, Scroll Glide, Overlay Mirrors & OverviewSection GPU Fold ──
    function isPermOptionSelected(optEl) {
      if (!optEl) return false;
      if (ga(optEl, 'aria-checked') === 'true' || ga(optEl, 'aria-selected') === 'true' || ga(optEl, 'data-selected') === 'true') {
        return true;
      }
      try {
        const fk = Object.keys(optEl).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
        for (let d = 0, f = fk ? optEl[fk] : null; d < 8 && f; d++, f = f.return) {
          if (f.memoizedProps && typeof f.memoizedProps.selected === 'boolean') return f.memoizedProps.selected;
        }
      } catch {}
      return false;
    }

    function syncPermissionsMenuState() {
      if (isDead() || !doc?.querySelectorAll) return;
      const menus = qa(doc, '[data-testid="permissions-menu"]');
      if (!menus.length) return;
      mut(() => {
        for (const menu of menus) {
          const opts = qa(menu, '[data-testid^="permissions-preset-option-"]'),
            hint = qs(menu, '[data-testid="permissions-sandbox-hint"]');
          for (const o of opts) {
            if (isPermOptionSelected(o)) setA(o, 'data-ag-perm-selected', '1');
            else if (ha(o, 'data-ag-perm-selected')) ra(o, 'data-ag-perm-selected');
          }
          const prev = hint?.previousElementSibling;
          if (prev && (ga(prev, 'role') === 'separator' || !ha(prev, 'data-testid'))) setA(prev, 'data-ag-perm-sandbox-sep', '1');
        }
      });
    }

    function hasActiveFiberSubagents(secEl) {
      if (!secEl) return false;
      try {
        const btn = qs(secEl, 'button') || secEl;
        const fk = Object.keys(btn).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
        for (let d = 0, f = fk ? btn[fk] : null; d < 9 && f; d++, f = f.return) {
          for (let s = 0, st = f.memoizedState; s < 8 && st; s++, st = st.next) {
            const v = st.memoizedState;
            if (v && typeof v === 'object' && Array.isArray(v.activeRootIds) && v.activeRootIds.length > 0) return true;
          }
        }
      } catch {}
      return false;
    }

    let ovPadCache = new WeakMap();

    function applyOvPadPlanList(plans) {
      for (const { cv, px } of plans) {
        const prev = ovPadCache.get(cv) ?? cv.style?.getPropertyValue?.('--ag-ov-pad') ?? '';
        if (px) {
          if (prev !== px) {
            cv.style?.setProperty?.('--ag-ov-pad', px);
            ovPadCache.set(cv, px);
          }
          setA(cv, 'data-ag-ov-pad', '1');
        } else {
          if (ha(cv, 'data-ag-ov-pad')) ra(cv, 'data-ag-ov-pad');
          if (ovPadCache.has(cv) || prev) {
            cv.style?.removeProperty?.('--ag-ov-pad');
            ovPadCache.delete(cv);
          }
        }
      }
    }

    function measureOverviewChatCenter() {
      if (isDead() || !doc?.querySelectorAll) return null;
      if (!qs(doc, '[data-testid="overview-panel-host-gutter"]') && !qs(doc, '[data-ag-ov-pad]')) return null;
      const hosts = qa(doc, '[data-testid="overview-panel-host"]');
      if (!hosts.length) return null;
      const plans = [];
      for (const host of hosts) {
        const cv = qs(host, S_CV);
        if (!cv) continue;
        const gutter = qs(host, '[data-testid="overview-panel-host-gutter"]');
        let pad = 0;
        if (gutter && !gutter.hidden && !ha(gutter, 'data-ending-style') && (gutter.offsetWidth || 0) > 40) {
          const hR = host.getBoundingClientRect?.();
          const gR = gutter.getBoundingClientRect?.();
          if (hR && gR && hR.width > 0 && gR.width > 40) {
            const occ = Math.round(hR.right - gR.left);
            if (occ >= 120 && hR.width - occ >= 640) pad = occ;
          }
        }
        const curPad = ovPadCache.get(cv) ?? cv.style?.getPropertyValue?.('--ag-ov-pad') ?? '';
        const hasPadAttr = ha(cv, 'data-ag-ov-pad');
        if (pad > 0) {
          const px = `${pad}px`;
          if (curPad !== px || !hasPadAttr) plans.push({ cv, px });
        } else if (hasPadAttr || curPad) {
          plans.push({ cv, px: '' });
        }
      }
      return plans.length ? plans : null;
    }

    function applyOverviewChatCenter(plans) {
      if (isDead() || !plans || !plans.length) return;
      mut(() => applyOvPadPlanList(plans));
    }

    function syncOverviewChatCenter(prePlans = undefined) {
      const plans = prePlans !== undefined ? prePlans : measureOverviewChatCenter();
      if (plans && plans.length) applyOverviewChatCenter(plans);
    }

    const OV_EMBED_SPECS = [
      { key: 'context', label: 'Context', labelRu: 'Контекст', defaultOpen: true },
      { key: 'swarm', label: 'Swarm', labelRu: 'Рой', defaultOpen: false },
    ];
    const OV_EMBED_BTN_CLS =
      'flex w-full items-center gap-1.5 rounded-lg border-none text-left outline-none bg-transparent py-1 pl-2 pr-1.5 group cursor-pointer';
    const OV_EMBED_LBL_CLS =
      'agy-hover-label text-sm opacity-50 font-medium select-none group-hover:opacity-100 transition-opacity';
    const ovEmbedOpenState = { context: true, swarm: false };
    const ovNativeCache = {
      cid: '',
      ctx: null,
      swm: null,
      ctxEtag: '',
      swmEtag: '',
      lastCtxAt: 0,
      lastSwmAt: 0,
      inflight: false,
    };
    let ovStealthTimer = 0;
    let ovStealthRaf = 0;
    let ovPollTimer = 0;
    let ovPollDelayMs = 0;
    let ovPollResumeTimer = 0;
    let lastSubagentChatSyncAt = 0;
    let subagentChatTrailingTimer = 0;

    function isOvHiddenOrBlurred() {
      return Boolean(doc?.hidden || ha(doc?.documentElement, 'data-ag-cs-win-blur'));
    }

    function isOverviewActiveRunning() {
      if (isConvRunning()) return true;
      if (ovNativeCache.swm?.swarm?.anyWorking) return true;
      const ovPanel = qs(doc, '[data-testid="overview-panel"]');
      if (!ovPanel) return false;
      const ovShell = cl(ovPanel, '[data-ag-cs-overview-shell="1"]') || ovPanel.parentElement;
      if (ovShell && ha(ovShell, 'data-ag-overview-running')) return true;
      return Boolean(qs(ovPanel, '.ag-ov-swm-pill[data-live="1"], [data-testid="status-loading-spinner"], [data-testid="status-task-running"]'));
    }

    function clearOvStealth() {
      if (ovStealthTimer) {
        clearTimeout(ovStealthTimer);
        ovStealthTimer = 0;
      }
      if (ovStealthRaf && win?.cancelAnimationFrame) {
        try {
          win.cancelAnimationFrame(ovStealthRaf);
        } catch {}
      }
      ovStealthRaf = 0;
      if (doc?.documentElement && ha(doc.documentElement, 'data-ag-ov-stealth')) {
        mut(() => ra(doc.documentElement, 'data-ag-ov-stealth'));
      }
    }

    function stopOvPoll() {
      if (ovPollTimer) {
        clearTimeout(ovPollTimer);
        ovPollTimer = 0;
      }
      ovPollDelayMs = 0;
      if (ovPollResumeTimer) {
        clearTimeout(ovPollResumeTimer);
        ovPollResumeTimer = 0;
      }
    }

    function getActiveOverviewCascadeId() {
      try {
        const m = String(win?.location?.pathname || '').match(/\/c\/([^/?#]+)/);
        if (m?.[1]) return decodeURIComponent(m[1]);
      } catch {}
      const sel = qs(doc, '[data-testid="conversation-row-sidebar"][data-selected="true"]');
      return String(ga(sel, 'data-cascade-id') || sel?.dataset?.cascadeId || '').trim();
    }

    function getContextSidecarEndpoint() {
      if (!doc?.querySelectorAll) return null;
      for (const f of qa(doc, 'iframe')) {
        const src = String(f.getAttribute?.('src') || f.src || '');
        if (!src || !src.includes('context--context_meter')) continue;
        try {
          const u = new URL(src);
          return { origin: u.origin, token: u.searchParams.get('token') || '' };
        } catch {}
      }
      return null;
    }

    function triggerNativePluginSidecar(ovPanel, sidecarId) {
      if (isDead() || !doc || !sidecarId) return;
      const sel = `[data-testid="plugins-submenu-item"][data-sidecar-id="${sidecarId}"]`;
      const existing = qs(doc, sel);
      if (existing) {
        existing.click();
        return;
      }
      const pluginsBtn = qs(ovPanel, '[data-testid="overview-panel-row-plugins"]') || qs(doc, '[data-testid="overview-panel-row-plugins"]');
      if (!pluginsBtn) return;
      clearOvStealth();
      if (doc.documentElement) mut(() => setA(doc.documentElement, 'data-ag-ov-stealth', '1'));
      ovStealthTimer = setTimeout(clearOvStealth, 450);
      try {
        pluginsBtn.click();
      } catch {}
      let tries = 0;
      const poll = () => {
        ovStealthRaf = 0;
        if (isDead()) {
          clearOvStealth();
          return;
        }
        const item = qs(doc, sel);
        if (item) {
          try {
            item.click();
          } catch {}
          if (ovStealthTimer) clearTimeout(ovStealthTimer);
          ovStealthTimer = setTimeout(clearOvStealth, 48);
          return;
        }
        tries += 1;
        if (tries === 3 && !qs(doc, '[data-testid="plugins-submenu-item"]')) {
          try {
            if (typeof win?.PointerEvent === 'function') {
              pluginsBtn.dispatchEvent(new win.PointerEvent('pointerenter', { bubbles: true }));
              pluginsBtn.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true }));
            }
            pluginsBtn.click();
          } catch {}
        }
        if (tries < 24 && typeof win?.requestAnimationFrame === 'function') {
          ovStealthRaf = win.requestAnimationFrame(poll);
        } else {
          clearOvStealth();
        }
      };
      if (typeof win?.requestAnimationFrame === 'function') {
        ovStealthRaf = win.requestAnimationFrame(poll);
      } else {
        setTimeout(poll, 16);
      }
    }

    function fmtOvTok(n) {
      const v = Math.max(0, Number(n) || 0);
      if (v >= 1000000) return `${(v / 1000000).toFixed(2)}M`;
      if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
      return `${Math.round(v)}`;
    }

    function fmtOvPct(p) {
      const v = Math.max(0, Number(p) || 0);
      return `${v.toFixed(1)}%`;
    }

    function renderNativeContextBody(secEl, data) {
      const metaEl = qs(secEl, '.ag-ov-embed-meta');
      const bodyEl = qs(secEl, '.ag-ov-embed-body');
      if (!bodyEl) return;
      const isRu = normEnhLang(getLang()) === 'ru';
      if (!data) {
        if (metaEl) metaEl.textContent = '…';
        bodyEl.replaceChildren();
        const emp = doc.createElement('div');
        emp.className = 'ag-ov-embed-empty';
        emp.textContent = isRu ? 'Загрузка контекста…' : 'Loading context…';
        bodyEl.appendChild(emp);
        return;
      }
      const limit = Math.max(1, Number(data.config?.contextWindowTokens) || 550000);
      const active = Math.max(0, Number(data.activeTokens) || 0);
      const usedPct = Math.min(100, Math.round((active / limit) * 100));
      if (metaEl) metaEl.textContent = `${fmtOvTok(active)} / ${fmtOvTok(limit)} (${usedPct}%)`;

      const byId = new Map();
      if (Array.isArray(data.breakdown)) {
        for (const item of data.breakdown) byId.set(item.id, Math.max(0, Number(item.tokens) || 0));
      }
      const msgTok = (byId.get('model') || 0) + (byId.get('user') || 0);
      const toolTok = byId.get('tools') || 0;
      const sysTok = byId.get('system') || Math.max(0, Number(data.systemTokens) || 0);
      const freeTok = Math.max(0, limit - active);

      const msgPct = Math.min(100, (msgTok / limit) * 100);
      const toolPct = Math.min(Math.max(0, 100 - msgPct), (toolTok / limit) * 100);
      const sysPct = Math.min(Math.max(0, 100 - msgPct - toolPct), (sysTok / limit) * 100);
      const freePct = Math.max(0, 100 - msgPct - toolPct - sysPct);

      const rows = [
        { label: isRu ? 'Сообщения' : 'Messages', tok: msgTok, pct: msgPct, color: '#2589ff', inBar: true },
        { label: isRu ? 'Вывод инструментов' : 'Tool output', tok: toolTok, pct: toolPct, color: '#60a5fa', inBar: true },
        { label: isRu ? 'Система и правила' : 'System & rules', tok: sysTok, pct: sysPct, color: '#93c5fd', inBar: true },
        { label: isRu ? 'Свободно' : 'Free space', tok: freeTok, pct: freePct, color: '#52525b', inBar: false },
      ];

      const frag = doc.createDocumentFragment();
      const bar = doc.createElement('div');
      bar.className = 'ag-ov-ctx-bar';
      for (const r of rows) {
        if (!r.inBar || r.pct <= 0.05) continue;
        const seg = doc.createElement('div');
        seg.className = 'ag-ov-ctx-seg';
        seg.style.width = `${r.pct.toFixed(2)}%`;
        seg.style.background = r.color;
        bar.appendChild(seg);
      }
      frag.appendChild(bar);

      const list = doc.createElement('div');
      list.className = 'ag-ov-ctx-list';
      for (const r of rows) {
        const row = doc.createElement('div');
        row.className = 'ag-ov-ctx-row';
        const dot = doc.createElement('span');
        dot.className = 'ag-ov-ctx-dot';
        dot.style.background = r.color;
        const lbl = doc.createElement('span');
        lbl.className = 'ag-ov-ctx-lbl';
        lbl.textContent = r.label;
        const tok = doc.createElement('span');
        tok.className = 'ag-ov-ctx-tok';
        tok.textContent = fmtOvTok(r.tok);
        const pct = doc.createElement('span');
        pct.className = 'ag-ov-ctx-pct';
        pct.textContent = fmtOvPct(r.pct);
        row.appendChild(dot);
        row.appendChild(lbl);
        row.appendChild(tok);
        row.appendChild(pct);
        list.appendChild(row);
      }
      frag.appendChild(list);
      bodyEl.replaceChildren(frag);
    }

    function shortSwarmModel(raw) {
      const s = String(raw || '').trim().toLowerCase();
      if (!s) return '';
      if (s.includes('carbon')) return 'carbon';
      if (s.includes('hydrogen')) return 'hydrogen';
      if (s.includes('neon')) return 'neon';
      if (s.includes('flash')) return 'flash';
      if (s.includes('pro')) return 'pro';
      return s.replace(/^gemini-[\d.]+-/, '').slice(0, 12);
    }

    function cleanSwarmAct(m, isRu) {
      if (m.status === 'waiting_on' && m.waitingOn) return `${isRu ? 'Ожидает' : 'Waiting on'} @${m.waitingOn}`;
      let txt = String(m.live || m.now || '').replace(/\s+/g, ' ').trim();
      if (/^Project root:\s*\S+/i.test(txt)) {
        const rest = txt.replace(/^Project root:\s*\S+\s*/i, '').trim();
        if (rest) txt = rest;
      }
      if (/^ROLE:\s*/i.test(txt)) txt = txt.replace(/^ROLE:\s*/i, '').trim();
      if (!txt) return m.status === 'working' ? (isRu ? 'Работает…' : 'Working…') : (isRu ? 'Ожидает на доске' : 'Waiting on board');
      return txt.length > 76 ? `${txt.slice(0, 75).trimEnd()}…` : txt;
    }

    function renderNativeSwarmBody(ovPanel, secEl, swmData) {
      const metaEl = qs(secEl, '.ag-ov-embed-meta');
      const bodyEl = qs(secEl, '.ag-ov-embed-body');
      if (!bodyEl) return;
      const isRu = normEnhLang(getLang()) === 'ru';
      const sw = swmData?.swarm || null;
      if (!sw) {
        if (metaEl) metaEl.textContent = '';
        bodyEl.replaceChildren();
        const emp = doc.createElement('div');
        emp.className = 'ag-ov-embed-empty';
        emp.textContent = isRu ? 'В этом чате нет активного роя' : 'No active swarm in this chat';
        bodyEl.appendChild(emp);
        return;
      }
      const c = sw.counts || { done: 0, running: 0, blocked: 0, queued: 0, total: 0 };
      if (metaEl) metaEl.textContent = c.total > 0 ? `${c.done}/${c.total}` : sw.anyWorking ? (isRu ? 'Активен' : 'Live') : '';

      const frag = doc.createDocumentFragment();
      const head = doc.createElement('div');
      head.className = 'ag-ov-swm-head';
      const title = doc.createElement('span');
      title.className = 'ag-ov-swm-title';
      title.textContent = sw.title || (isRu ? 'Рой' : 'Swarm');
      const pill = doc.createElement('span');
      pill.className = 'ag-ov-swm-pill';
      if (sw.anyWorking) setA(pill, 'data-live', '1');
      pill.textContent = sw.anyWorking
        ? (isRu ? `${sw.activeWorkers || 1} в работе` : `${sw.activeWorkers || 1} live`)
        : sw.finished
        ? (isRu ? 'Готово' : 'Done')
        : (isRu ? 'Ожидание' : 'Idle');
      head.appendChild(title);
      head.appendChild(pill);
      frag.appendChild(head);

      if (c.total > 0) {
        const bar = doc.createElement('div');
        bar.className = 'ag-ov-swm-bar';
        const doneW = (c.done / c.total) * 100;
        const runW = (c.running / c.total) * 100;
        const blkW = (c.blocked / c.total) * 100;
        for (const [w, segKey] of [
          [doneW, 'done'],
          [runW, 'run'],
          [blkW, 'blk'],
        ]) {
          if (w <= 0) continue;
          const s = doc.createElement('div');
          s.className = 'ag-ov-swm-seg';
          setA(s, 'data-seg', segKey);
          s.style.width = `${w.toFixed(1)}%`;
          bar.appendChild(s);
        }
        frag.appendChild(bar);
      }

      if (Array.isArray(sw.attention) && sw.attention.length) {
        for (const att of sw.attention.slice(0, 2)) {
          const al = doc.createElement('div');
          al.className = 'ag-ov-swm-alert';
          al.textContent = att.title || att.detail || (isRu ? 'Требует внимания' : 'Needs attention');
          frag.appendChild(al);
        }
      }

      const rankMember = (m) => {
        if (m.status === 'error' || m.status === 'stuck') return 0;
        if (m.status === 'working' && m.role !== 'coordinator') return 1;
        if (m.status === 'working') return 2;
        if (m.status === 'waiting_on') return 3;
        if (m.role !== 'coordinator') return 4;
        return 5;
      };
      const alive = (Array.isArray(sw.members) ? sw.members : [])
        .filter((m) => !m.killed)
        .sort((a, b) => rankMember(a) - rankMember(b) || a.name.localeCompare(b.name));

      if (alive.length) {
        const agentsBox = doc.createElement('div');
        agentsBox.className = 'ag-ov-swm-agents';
        for (const m of alive.slice(0, 5)) {
          const card = doc.createElement('div');
          card.className = 'ag-ov-swm-agent';
          setA(card, 'data-st', m.status || 'waiting');
          const top = doc.createElement('div');
          top.className = 'ag-ov-swm-agent-top';
          if (m.status === 'working') {
            const sp = doc.createElement('span');
            sp.className = 'ag-ov-swm-spin';
            top.appendChild(sp);
          } else {
            const st = doc.createElement('span');
            st.className = 'ag-ov-swm-st';
            setA(st, 'data-st', m.status || 'waiting');
            top.appendChild(st);
          }
          const nm = doc.createElement('span');
          nm.className = 'ag-ov-swm-aname';
          nm.textContent = m.name;
          const tag = doc.createElement('span');
          tag.className = 'ag-ov-swm-tag';
          const mod = shortSwarmModel(m.model);
          tag.textContent =
            m.status === 'working'
              ? (mod || (isRu ? 'в работе' : 'working'))
              : m.status === 'waiting'
              ? (isRu ? 'ожидает' : 'waiting')
              : m.status;
          top.appendChild(nm);
          top.appendChild(tag);
          const act = doc.createElement('div');
          act.className = 'ag-ov-swm-act';
          const actText = cleanSwarmAct(m, isRu);
          act.textContent = actText;
          act.title = String(m.live || m.now || '');
          card.appendChild(top);
          card.appendChild(act);
          agentsBox.appendChild(card);
        }
        frag.appendChild(agentsBox);
      } else if (Array.isArray(sw.doneTasks) && sw.doneTasks.length) {
        const list = doc.createElement('div');
        list.className = 'ag-ov-swm-list';
        for (const dt of sw.doneTasks.slice(0, 3)) {
          const item = doc.createElement('div');
          item.className = 'ag-ov-swm-item';
          const st = doc.createElement('span');
          st.className = 'ag-ov-swm-st';
          setA(st, 'data-st', 'done');
          const nm = doc.createElement('span');
          nm.className = 'ag-ov-swm-name';
          nm.textContent = dt.id || dt.title || (isRu ? 'Задача' : 'Task');
          const cnt = doc.createElement('span');
          cnt.className = 'ag-ov-swm-cnt';
          cnt.textContent = isRu ? 'готово' : 'done';
          item.appendChild(st);
          item.appendChild(nm);
          item.appendChild(cnt);
          list.appendChild(item);
        }
        frag.appendChild(list);
      }

      const namedThreads = (Array.isArray(sw.threads) ? sw.threads : []).filter(
        (t) => t.title && !/^(?:остальные|задачи)$/i.test(t.title)
      );
      if (namedThreads.length) {
        const list = doc.createElement('div');
        list.className = 'ag-ov-swm-list';
        for (const th of namedThreads.slice(0, 3)) {
          const item = doc.createElement('div');
          item.className = 'ag-ov-swm-item';
          const st = doc.createElement('span');
          st.className = 'ag-ov-swm-st';
          setA(st, 'data-st', th.state || 'queued');
          const nm = doc.createElement('span');
          nm.className = 'ag-ov-swm-name';
          nm.textContent = th.title;
          const tc = th.counts || {};
          const tot = (tc.done || 0) + (tc.running || 0) + (tc.blocked || 0) + (tc.queued || 0);
          const cnt = doc.createElement('span');
          cnt.className = 'ag-ov-swm-cnt';
          cnt.textContent = tot > 0 ? `${tc.done || 0}/${tot}` : th.state || '';
          item.appendChild(st);
          item.appendChild(nm);
          item.appendChild(cnt);
          list.appendChild(item);
        }
        frag.appendChild(list);
      }

      const openBtn = doc.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'ag-ov-swm-open';
      const oLbl = doc.createElement('span');
      oLbl.textContent = isRu ? 'Открыть доску роя' : 'Open Swarm Board';
      const oArr = doc.createElement('span');
      oArr.textContent = '↗';
      openBtn.appendChild(oLbl);
      openBtn.appendChild(oArr);
      openBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        triggerNativePluginSidecar(ovPanel, 'swarm/swarm_board');
      });
      frag.appendChild(openBtn);
      bodyEl.replaceChildren(frag);
    }

    function paintOverviewNativeSections(ovPanel, force = false) {
      const lang = normEnhLang(getLang());
      const isRu = lang === 'ru';
      for (const spec of OV_EMBED_SPECS) {
        const sec = qs(ovPanel, `[data-ag-ov-embed="${spec.key}"]`);
        const lbl = sec && qs(sec, '.agy-hover-label');
        const txt = isRu ? spec.labelRu : spec.label;
        if (lbl && lbl.textContent !== txt) lbl.textContent = txt;
      }
      const ctxSec = qs(ovPanel, '[data-ag-ov-embed="context"]');
      const swmSec = qs(ovPanel, '[data-ag-ov-embed="swarm"]');
      const ctxKey = `${lang}|${ovNativeCache.cid}|${ovNativeCache.ctxEtag}|${ovNativeCache.ctx ? 1 : 0}`;
      const swmKey = `${lang}|${ovNativeCache.cid}|${ovNativeCache.swmEtag}|${ovNativeCache.swm ? 1 : 0}`;
      if (ctxSec && (force || ctxSec.dataset.agRenderKey !== ctxKey)) {
        ctxSec.dataset.agRenderKey = ctxKey;
        renderNativeContextBody(ctxSec, ovNativeCache.ctx);
      }
      if (swmSec && (force || swmSec.dataset.agRenderKey !== swmKey)) {
        swmSec.dataset.agRenderKey = swmKey;
        renderNativeSwarmBody(ovPanel, swmSec, ovNativeCache.swm);
      }
    }

    async function refreshOverviewNativeData(force = false) {
      if (isDead() || ovNativeCache.inflight) return;
      if (!force && isOvHiddenOrBlurred()) return;
      const ovPanels = qa(doc, '[data-testid="overview-panel"]');
      if (!ovPanels.length) {
        stopOvPoll();
        return;
      }
      const cid = getActiveOverviewCascadeId();
      const now = Date.now();
      const cidChanged = cid !== ovNativeCache.cid;
      if (cidChanged) {
        ovNativeCache.cid = cid;
        ovNativeCache.ctxEtag = '';
        ovNativeCache.swmEtag = '';
        ovNativeCache.ctx = null;
        ovNativeCache.swm = null;
        ovNativeCache.lastCtxAt = 0;
        ovNativeCache.lastSwmAt = 0;
      }
      const activeRun = isOverviewActiveRunning();
      const swmTtl = activeRun ? 2350 : 5800;
      const ctxTtl = activeRun ? 4800 : 5800;
      const wantCtx = force || cidChanged || !ovNativeCache.ctx || (ovEmbedOpenState.context && now - ovNativeCache.lastCtxAt >= ctxTtl);
      const wantSwm = force || cidChanged || !ovNativeCache.swm || (ovEmbedOpenState.swarm && now - ovNativeCache.lastSwmAt >= swmTtl);
      if (!wantCtx && !wantSwm) return;
      const ep = getContextSidecarEndpoint();
      if (!ep || typeof win?.fetch !== 'function') return;
      ovNativeCache.inflight = true;
      if (wantCtx) ovNativeCache.lastCtxAt = now;
      if (wantSwm) ovNativeCache.lastSwmAt = now;
      try {
        const headers = ep.token ? { Authorization: `Bearer ${ep.token}` } : {};
        const mkUrl = (pathPart, etag) => {
          const p = new URLSearchParams();
          if (cid) p.set('conversationId', cid);
          if (ep.token) p.set('token', ep.token);
          if (etag) p.set('etag', etag);
          return `${ep.origin}${pathPart}?${p.toString()}`;
        };
        const [rCtx, rSwm] = await Promise.all([
          wantCtx
            ? win.fetch(mkUrl('/api/context', ovNativeCache.ctxEtag), { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            : null,
          wantSwm
            ? win.fetch(mkUrl('/api/swarm', ovNativeCache.swmEtag), { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            : null,
        ]);
        if (isDead() || ovNativeCache.cid !== cid) return;
        let changed = false;
        if (rCtx && !rCtx.unchanged) {
          ovNativeCache.ctx = {
            config: { contextWindowTokens: Number(rCtx.config?.contextWindowTokens) || 550000 },
            activeTokens: Number(rCtx.activeTokens) || 0,
            systemTokens: Number(rCtx.systemTokens) || 0,
            breakdown: Array.isArray(rCtx.breakdown)
              ? rCtx.breakdown.map((b) => ({ id: b.id, tokens: Number(b.tokens) || 0 }))
              : [],
          };
          ovNativeCache.ctxEtag = rCtx.etag || String(now);
          changed = true;
        }
        if (rSwm && !rSwm.unchanged) {
          ovNativeCache.swm = rSwm;
          ovNativeCache.swmEtag = rSwm.etag || String(now);
          changed = true;
        }
        if (changed) {
          mut(() => {
            for (const p of qa(doc, '[data-testid="overview-panel"]')) paintOverviewNativeSections(p, false);
          });
        }
      } finally {
        ovNativeCache.inflight = false;
      }
    }

    function ensureOvPoll() {
      if (isDead()) return;
      if (isOvHiddenOrBlurred()) {
        stopOvPoll();
        return;
      }
      const nextDelay = isOverviewActiveRunning() ? 2500 : 6000;
      if (ovPollTimer) {
        if (ovPollDelayMs > nextDelay) {
          clearTimeout(ovPollTimer);
          ovPollTimer = 0;
        } else {
          return;
        }
      }
      ovPollDelayMs = nextDelay;
      ovPollTimer = setTimeout(() => {
        ovPollTimer = 0;
        ovPollDelayMs = 0;
        if (isDead() || !qs(doc, '[data-testid="overview-panel"]')) {
          stopOvPoll();
          return;
        }
        if (isOvHiddenOrBlurred()) {
          stopOvPoll();
          return;
        }
        if (ovEmbedOpenState.context || ovEmbedOpenState.swarm || !ovNativeCache.ctx || !ovNativeCache.swm) {
          refreshOverviewNativeData(false);
        }
        if (!isDead() && qs(doc, '[data-testid="overview-panel"]')) {
          ensureOvPoll();
        }
      }, nextDelay);
      if (ovPollTimer && typeof ovPollTimer.unref === 'function') ovPollTimer.unref();
    }

    function resumeOvPollIfOpen() {
      if (isDead() || isOvHiddenOrBlurred() || !qs(doc, '[data-testid="overview-panel"]')) return;
      ensureOvPoll();
      if (ovEmbedOpenState.context || ovEmbedOpenState.swarm || !ovNativeCache.ctx || !ovNativeCache.swm) {
        refreshOverviewNativeData(false);
      }
    }

    function onWinOvFocus() {
      if (isDead() || ovPollResumeTimer) return;
      ovPollResumeTimer = setTimeout(() => {
        ovPollResumeTimer = 0;
        resumeOvPollIfOpen();
      }, 30);
      if (ovPollResumeTimer && typeof ovPollResumeTimer.unref === 'function') ovPollResumeTimer.unref();
    }

    function onDocOvVisibility() {
      if (isDead()) return;
      if (doc?.hidden) {
        stopOvPoll();
        return;
      }
      onWinOvFocus();
    }

    function syncOverviewEmbeddedSections(ovPanel) {
      for (const old of qa(ovPanel, '[data-testid="overview-panel-row-ag-context"], [data-testid="overview-panel-row-ag-swarm"]')) {
        old.remove();
      }
      const divY = qs(ovPanel, '.divide-y');
      if (!divY || !doc?.createElement) return;
      for (const spec of OV_EMBED_SPECS) {
        let sec = qs(divY, `[data-ag-ov-embed="${spec.key}"]`);
        if (!sec) {
          const isOpen = Boolean(ovEmbedOpenState[spec.key]);
          sec = doc.createElement('div');
          sec.className = 'p-1';
          setA(sec, 'data-ag-owned', '1');
          setA(sec, 'data-ag-ov-embed', spec.key);
          markNoTr(sec);
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = OV_EMBED_BTN_CLS;
          setA(btn, 'aria-expanded', isOpen ? 'true' : 'false');
          const lbl = doc.createElement('span');
          lbl.className = OV_EMBED_LBL_CLS;
          lbl.textContent = normEnhLang(getLang()) === 'ru' ? spec.labelRu : spec.label;
          const meta = doc.createElement('span');
          meta.className = 'ag-ov-embed-meta';
          const chev = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
          chev.setAttribute('width', '14');
          chev.setAttribute('height', '14');
          chev.setAttribute('viewBox', '0 0 24 24');
          chev.setAttribute('fill', 'none');
          chev.setAttribute('stroke', 'currentColor');
          chev.setAttribute('stroke-width', '2');
          chev.setAttribute('stroke-linecap', 'round');
          chev.setAttribute('stroke-linejoin', 'round');
          chev.setAttribute('aria-hidden', 'true');
          chev.setAttribute('class', 'ag-ov-embed-chev');
          const cp = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
          cp.setAttribute('d', 'M9 6l6 6-6 6');
          chev.appendChild(cp);
          btn.appendChild(lbl);
          btn.appendChild(meta);
          btn.appendChild(chev);
          const body = doc.createElement('div');
          body.className = 'ag-ov-embed-body';
          body.hidden = !isOpen;
          btn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const next = ga(btn, 'aria-expanded') !== 'true';
            ovEmbedOpenState[spec.key] = next;
            mut(() => {
              setA(btn, 'aria-expanded', next ? 'true' : 'false');
              body.hidden = !next;
            });
            if (next) refreshOverviewNativeData(true);
          });
          sec.appendChild(btn);
          sec.appendChild(body);
          divY.appendChild(sec);
        }
      }
      paintOverviewNativeSections(ovPanel);
      ensureOvPoll();
      refreshOverviewNativeData(false);
    }

    const pendingSpChipClicks = [];
    let spChipClickTimer = 0;

    function pumpSpChipClicks() {
      if (spChipClickTimer) {
        clearTimeout(spChipClickTimer);
        spChipClickTimer = 0;
      }
      if (isDead()) {
        pendingSpChipClicks.length = 0;
        return;
      }
      while (pendingSpChipClicks.length) {
        const ch = pendingSpChipClicks.shift();
        if (!ch || ch.isConnected === false || ga(ch, 'aria-expanded') !== 'false') continue;
        try {
          if (ch.dataset) ch.dataset.agSpAutoExp = String(Date.now());
          ch.click?.();
        } catch {}
        break;
      }
      if (pendingSpChipClicks.length && !isDead()) {
        spChipClickTimer = setTimeout(pumpSpChipClicks, 20);
        spChipClickTimer?.unref?.();
      }
    }

    function syncSubagentRunningAmbient(syncLayout = true) {
      if (isDead() || !doc?.querySelectorAll) return;
      const ovCenterPlans = syncLayout ? measureOverviewChatCenter() : null;
      const SP = '[data-testid="status-loading-spinner"], [data-testid="status-task-running"]';
      const rows = qa(doc, '[data-testid="subagent-node"], [data-testid="running-row"], [data-testid="background-task-row"]');
      const sps = qa(doc, '[data-testid="step-plan"]');
      const collapsedChips = qa(doc, '[data-testid="step-plan-chip"][aria-expanded="false"]');
      if (collapsedChips.length) {
        const nowTs = Date.now();
        for (const ch of collapsedChips) {
          if (!ch || ch.isConnected === false) continue;
          const prevTs = Number(ch.dataset?.agSpAutoExp || 0);
          if (nowTs - prevTs < 1500) continue;
          if (!pendingSpChipClicks.includes(ch)) pendingSpChipClicks.push(ch);
        }
        if (!spChipClickTimer && pendingSpChipClicks.length) {
          spChipClickTimer = setTimeout(pumpSpChipClicks, 0);
          spChipClickTimer?.unref?.();
        }
      }
      const spPlans = [];
      if (sps.length) {
        const lastSpByCv = new Map();
        const spEntries = [];
        for (let spi = 0; spi < sps.length; spi++) {
          const sp = sps[spi];
          const spCv = cl(sp, S_CV);
          lastSpByCv.set(spCv || doc, sp);
          spEntries.push({ sp, spCv });
        }
        const vh = win?.innerHeight || 1080;
        let docLiveCached;
        for (let spi = 0; spi < spEntries.length; spi++) {
          const { sp, spCv } = spEntries[spi];
          let spRunning = false;
          if (qs(sp, '[data-testid="step-plan-item"][data-status="in_progress"]')) {
            const hasDirectSpinner = Boolean(
              qs(sp, '[data-testid="step-plan-item"][data-status="in_progress"] [data-testid="status-loading-spinner"]') ||
                qs(sp, '[data-testid="step-plan-item"][data-status="in_progress"] [data-testid="status-task-running"]') ||
                qs(sp, '[data-testid="step-plan-item"][data-status="in_progress"] svg.animate-spin')
            );
            let eligible = hasDirectSpinner;
            if (!eligible && lastSpByCv.get(spCv || doc) === sp) {
              if (docLiveCached === undefined) {
                docLiveCached = Boolean(
                  qs(doc, '[data-testid="conversation-row-sidebar"][data-selected="true"][data-ag-cs-row-running="1"]') ||
                    qs(doc, '.ag-ov-swm-pill[data-live="1"], .ag-ov-swm-spin')
                );
              }
              eligible = Boolean(
                qs(spCv || doc, '[data-testid="input-cancel-button"], [data-testid="stop-button"], [data-testid="agent-loading"], .animate-shimmer-text') ||
                  docLiveCached
              );
            }
            if (eligible) {
              const r = sp.getBoundingClientRect?.();
              spRunning = !(r && (r.width <= 0 || r.height <= 0 || r.bottom <= 30 || r.top >= vh));
            }
          }
          spPlans.push({ sp, spRunning });
        }
      }
      const ovPanels = qa(doc, '[data-testid="overview-panel"]');
      const ovShells = qa(doc, '[data-ag-cs-overview-shell="1"]');
      const runPanels = qa(doc, '[data-testid="running-items-panel"].grid-rows-\\[1fr\\]');
      let anyInRun = false;
      for (const rp of runPanels) {
        if (qs(rp, SP)) { anyInRun = true; break; }
      }
      mut(() => {
        if (ovCenterPlans && ovCenterPlans.length) {
          applyOvPadPlanList(ovCenterPlans);
        }
        for (const r of rows) {
          if (qs(r, SP)) setA(r, 'data-ag-sub-running', '1');
          else if (ha(r, 'data-ag-sub-running')) ra(r, 'data-ag-sub-running');
        }
        for (let spi = 0; spi < spPlans.length; spi++) {
          const { sp, spRunning } = spPlans[spi];
          if (spRunning) setA(sp, 'data-ag-sp-running', '1');
          else if (ha(sp, 'data-ag-sp-running')) ra(sp, 'data-ag-sp-running');
        }
        if (!ovPanels.length) {
          for (const sh of ovShells) if (ha(sh, 'data-ag-overview-running')) ra(sh, 'data-ag-overview-running');
          return;
        }
        for (const ovPanel of ovPanels) {
          syncOverviewEmbeddedSections(ovPanel);
          const ovCv = cl(ovPanel, S_CV);
          const localRun = ovCv
            ? Boolean(qs(qs(ovCv, '[data-testid="running-items-panel"].grid-rows-\\[1fr\\]'), SP))
            : anyInRun;
          let ovRun = localRun || Boolean(qs(ovPanel, SP));
          for (const sec of qa(ovPanel, '.p-1')) {
            if (ha(sec, 'data-ag-ov-hide')) ra(sec, 'data-ag-ov-hide');
            if (ha(sec, 'data-ag-ov-embed')) continue;
            const hb = qs(sec, 'button');
            if (!hb) continue;
            const sp = Boolean(qs(sec, SP));
            if (sp || hasActiveFiberSubagents(sec)) {
              setA(hb, 'data-ag-sub-sec-running', '1');
              ovRun = true;
            } else if (ha(hb, 'data-ag-sub-sec-running')) {
              ra(hb, 'data-ag-sub-sec-running');
            }
          }
          const ovShell = cl(ovPanel, '[data-ag-cs-overview-shell="1"]') || ovPanel.parentElement || null;
          if (ovShell) {
            if (ovRun) setA(ovShell, 'data-ag-overview-running', '1');
            else if (ha(ovShell, 'data-ag-overview-running')) ra(ovShell, 'data-ag-overview-running');
          }
        }
      });
    }

    function cancelScrollGlide() {
      if (scrollGlideRaf && win?.cancelAnimationFrame) {
        try {
          win.cancelAnimationFrame(scrollGlideRaf);
        } catch {}
      }
      scrollGlideRaf = 0;
      if (typeof scrollGlideCleanup === 'function') {
        try {
          scrollGlideCleanup();
        } catch {}
        scrollGlideCleanup = null;
      }
    }

    function runFastScrollToBottom(btnEl) {
      if (isDead() || !doc || !win) return false;
      const cfg = getConfig() || {};
      if (cfg.scrollBottomMotion === 'instant' || cfg.motionLevel === 'off' || win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
        return false;
      }
      const vp = qs(cl(btnEl, S_CV) || doc, S_VP) || qs(doc, S_VP);
      if (!vp) return false;
      const maxS = Math.max(0, (vp.scrollHeight || 0) - (vp.clientHeight || 0));
      let start = vp.scrollTop || 0;
      const dist = maxS - start;
      if (dist <= 24 || !win.requestAnimationFrame) {
        vp.scrollTop = maxS;
        return true;
      }
      cancelScrollGlide();
      if ((vp.clientHeight || 0) > 0 && dist > vp.clientHeight * 2.2) {
        vp.scrollTop = Math.max(start, maxS - vp.clientHeight * 1.5);
        start = vp.scrollTop;
      }
      const dur = Math.min(175, Math.max(115, Math.round(105 + Math.log10(Math.max(10, dist)) * 22)));
      const nowFn = typeof win.performance?.now === 'function' ? () => win.performance.now() : () => Date.now();
      const t0 = nowFn();
      sa(btnEl, 'data-ag-scrolling', '1');
      const stop = () => cancelScrollGlide();
      for (const ev of ['wheel', 'pointerdown', 'touchstart']) vp.addEventListener?.(ev, stop, { passive: true, once: true });
      win.addEventListener?.('keydown', stop, { passive: true, once: true });
      scrollGlideCleanup = () => {
        ra(btnEl, 'data-ag-scrolling');
        for (const ev of ['wheel', 'pointerdown', 'touchstart']) vp.removeEventListener?.(ev, stop);
        win.removeEventListener?.('keydown', stop);
      };
      stats.scrollGlideCount++;
      const step = () => {
        if (isDead()) return cancelScrollGlide();
        const t = Math.min(1, (nowFn() - t0) / dur),
          tgt = Math.max(0, (vp.scrollHeight || 0) - (vp.clientHeight || 0));
        vp.scrollTop = t < 1 ? start + (tgt - start) * (1 - Math.pow(1 - t, 3.6)) : tgt;
        if (t < 1) scrollGlideRaf = win.requestAnimationFrame(step);
        else cancelScrollGlide();
      };
      scrollGlideRaf = win.requestAnimationFrame(step);
      return true;
    }

    function syncSidebarOverflowTools() {
      if (isDead() || !doc) return;
      const nav = qs(doc, '[data-testid="sidebar-navigation-items"]');
      if (!nav) return;
      const items = Array.from(nav.children || []).filter((ch) => isElementLike(ch) && !ch.classList?.contains('ag-cs-sb-more-wrap'));
      const AH = 'data-ag-sb-more-hidden',
        AI = 'data-ag-sb-more-item';
      const old = qs(nav, '.ag-cs-sb-more-wrap');
      if (old || items.some((x) => ha(x, AH) || ha(x, AI))) {
        mut(() => {
          for (const x of items) {
            if (ha(x, AH)) ra(x, AH);
            if (ha(x, AI)) ra(x, AI);
          }
          old?.remove();
        });
      }
    }

    function shouldAnimateNonDiff() {
      if (!win?.requestAnimationFrame || !doc?.getElementById) return false;
      if (!doc.getElementById('ag-prism-css') && !doc.getElementById('prism-style')) return false;
      if ((getConfig() || {}).motionLevel === 'off' || ga(doc.documentElement, 'data-ag-cs-motion') === 'off') return false;
      return !win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    }

    function findQueuedMessageRow(btn, card) {
      let cur = btn?.parentElement;
      for (let d = 0; d < 6 && cur && cur !== card; d++, cur = cur.parentElement) {
        if (qs(cur, '[data-testid="queued-messages-expand-button"]')) return null;
        const tid = ga(cur, 'data-testid') || '';
        if (tagU(cur) === 'LI' || (tid.includes('queued-message') && tid !== 'queued-messages-card')) return cur;
        if (Array.from(cur.children || []).some((k) => isElementLike(k) && k !== btn && !k.contains?.(btn) && tagU(k) !== 'BUTTON')) {
          return cur;
        }
      }
      const fb = btn?.parentElement;
      return fb && fb !== card && !qs(fb, '[data-testid="queued-messages-expand-button"]') ? fb : null;
    }

    function triggerQueuedRowActionFeedback(btn, card) {
      if (isDead() || !btn || !card || ga(btn, 'data-testid') === 'queued-messages-expand-button') return false;
      const meta = `${ga(btn, 'data-testid') || ''} ${ga(btn, 'aria-label') || ''} ${ga(btn, 'title') || ''}`;
      if (!/send|delete|remove|trash|发送|發送|删除|刪除|送信|削除|전송|삭제/i.test(meta) && /\bedit\b|编辑|編輯|編集|수정/i.test(meta)) {
        return false;
      }
      if (
        (getConfig() || {}).motionLevel === 'off' ||
        ga(doc?.documentElement, 'data-ag-cs-motion') === 'off' ||
        win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
      ) {
        return false;
      }
      const row = findQueuedMessageRow(btn, card);
      if (!row) return false;
      if (row._agQueuedActTimer) {
        clearTimeout(row._agQueuedActTimer);
        nonDiffAnimTimers.delete(row._agQueuedActTimer);
      }
      mut(() => setA(row, 'data-ag-queued-act', '1'));
      const tid = setTimeout(() => {
        nonDiffAnimTimers.delete(tid);
        row._agQueuedActTimer = 0;
        if (!isDead() && row.isConnected !== false && ha(row, 'data-ag-queued-act')) mut(() => ra(row, 'data-ag-queued-act'));
      }, 220);
      row._agQueuedActTimer = tid;
      nonDiffAnimTimers.add(tid);
      return true;
    }

    function clearOvSecTimers(secEl) {
      if (!secEl) return;
      for (const k of ['_agOvCloseTimer', '_agOvOpenTimer']) {
        if (secEl[k]) {
          clearTimeout(secEl[k]);
          nonDiffAnimTimers.delete(secEl[k]);
          secEl[k] = 0;
        }
      }
      if (secEl._agOvOpenRaf) {
        try {
          win?.cancelAnimationFrame?.(secEl._agOvOpenRaf);
        } catch {}
        ovSecAnimRafs.delete(secEl._agOvOpenRaf);
        secEl._agOvOpenRaf = 0;
      }
    }

    function setOvSecSiblingsAnim(secEl, btn, mode) {
      let applied = false;
      mut(() => {
        for (const ch of secEl?.children || []) {
          if (!ch || ch === btn) continue;
          if (mode) {
            sa(ch, 'data-ag-ov-sec-anim', mode);
            applied = true;
          } else if (ha(ch, 'data-ag-ov-sec-anim')) {
            ra(ch, 'data-ag-ov-sec-anim');
          }
        }
      });
      return applied;
    }

    function scheduleOvSecOpenCleanup(secEl, btn) {
      if (secEl._agOvOpenTimer) {
        clearTimeout(secEl._agOvOpenTimer);
        nonDiffAnimTimers.delete(secEl._agOvOpenTimer);
      }
      const tid = setTimeout(() => {
        nonDiffAnimTimers.delete(tid);
        secEl._agOvOpenTimer = 0;
        if (isDead() || secEl.isConnected === false || ga(secEl, A_OVC) === '1') return;
        mut(() => {
          for (const ch of secEl.children || []) {
            if (ch && ch !== btn && ga(ch, 'data-ag-ov-sec-anim') === 'open') ra(ch, 'data-ag-ov-sec-anim');
          }
        });
      }, 165);
      secEl._agOvOpenTimer = tid;
      nonDiffAnimTimers.add(tid);
    }

    function handleOverviewSectionClick(ev) {
      const btn = cl(ev.target, 'button');
      if (!btn || ga(btn, 'data-testid') === 'overview-panel-customize-trigger' || ga(btn, 'aria-haspopup') === 'menu') return false;
      const secEl = btn.parentElement;
      if (!secEl?.classList?.contains?.('p-1') || ha(secEl, 'data-ag-ov-embed') || secEl.firstElementChild !== btn || !cl(secEl, '[data-testid="overview-panel"]')) return false;

      if (secEl._agOvBypassClick) {
        secEl._agOvBypassClick = false;
        return true;
      }
      if (!shouldAnimateNonDiff()) {
        if (ga(secEl, A_OVC) === '1') {
          clearOvSecTimers(secEl);
          mut(() => ra(secEl, A_OVC));
          setOvSecSiblingsAnim(secEl, btn, null);
        }
        return false;
      }

      if ((secEl.children?.length || 0) > 1) {
        clearOvSecTimers(secEl);
        if (ga(secEl, A_OVC) === '1') {
          mut(() => ra(secEl, A_OVC));
          setOvSecSiblingsAnim(secEl, btn, null);
        }
        return false;
      }

      clearOvSecTimers(secEl);
      const tryOpen = (allowRaf) => {
        if (isDead() || secEl.isConnected === false || ga(secEl, A_OVC) === '1') return;
        if ((secEl.children?.length || 0) > 1) {
          if (setOvSecSiblingsAnim(secEl, btn, 'open')) scheduleOvSecOpenCleanup(secEl, btn);
          return;
        }
        if (allowRaf && typeof win?.requestAnimationFrame === 'function') {
          const rid = win.requestAnimationFrame(() => {
            ovSecAnimRafs.delete(rid);
            if (secEl._agOvOpenRaf === rid) secEl._agOvOpenRaf = 0;
            tryOpen(false);
          });
          secEl._agOvOpenRaf = rid;
          ovSecAnimRafs.add(rid);
        }
      };
      Promise.resolve().then(() => tryOpen(true));
      return true;
    }

    function schedNonDiffTimer(fn, ms) {
      const tid = setTimeout(() => {
        nonDiffAnimTimers.delete(tid);
        if (!isDead()) fn();
      }, ms);
      nonDiffAnimTimers.add(tid);
      return tid;
    }

    function onDocClickCapture(ev) {
      try {
        const t = ev?.target;
        if (isDead() || !t?.closest) return;
        const clickedCv = cl(t, S_CV);
        if (isFormalConv(clickedCv)) cachedConvView = clickedCv;
        const pt = cl(t, '[data-testid="permissions-selector-trigger"]');
        if (pt) {
          const dd = ga(pt, 'data-disabled');
          if (pt.disabled || ha(pt, 'disabled') || ga(pt, 'aria-disabled') === 'true' || (dd != null && dd !== 'false')) return;
          win?.requestAnimationFrame?.(() => {
            if (!isDead()) syncPermissionsMenuState();
          });
          schedNonDiffTimer(syncPermissionsMenuState, 20);
          schedNonDiffTimer(syncPermissionsMenuState, 90);
          return;
        }
        const sb = cl(t, '.agy-scroll-bottom');
        if (sb) {
          if (runFastScrollToBottom(sb)) {
            ev.preventDefault?.();
            ev.stopPropagation?.();
          }
          return;
        }
        if (handleOverviewSectionClick(ev)) return;
        const ovTog = cl(t, '[data-testid="toggle-overview-panel"], [data-testid="toggle-aux-sidebar"]');
        if (ovTog) {
          win?.requestAnimationFrame?.(() => {
            if (!isDead()) syncOverviewChatCenter();
          });
          schedNonDiffTimer(syncOverviewChatCenter, 80);
        }
        const qb = cl(t, 'button'),
          qc = cl(qb, '[data-testid="queued-messages-card"]');
        if (qb && qc) return triggerQueuedRowActionFeedback(qb, qc);
        const dh = cl(t, '[data-ag-cs-settings-dlg="1"] button, [role="dialog"] button, [role="dialog"] [role="tab"]');
        if (dh && !cl(dh, '#ag-cs-settings-sec')) {
          win?.requestAnimationFrame?.(() => {
            if (!isDead()) syncSettingsDialogChrome(doc, mut, setA);
          });
          schedNonDiffTimer(() => syncSettingsDialogChrome(doc, mut, setA), 36);
        }
      } catch {}
    }

    function onWinKeyDown(ev) {
      try {
        if (isDead() || !ev) return;
        if (ev.key === 'Escape') {
          if (win?.__agPrismInlineDiff?.closeMenuIfOpen?.()) return;
          if (outlineOpen) return closeNavOutline();
        }
        if (
          ev.altKey &&
          !ev.ctrlKey &&
          !ev.metaKey &&
          !ev.shiftKey &&
          (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') &&
          !isEditableElement(ev.target)
        ) {
          if (jumpUserTurn(ev.key === 'ArrowUp' ? -1 : 1, ev.target)) ev.preventDefault?.();
        }
      } catch {}
    }

    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('click', onDocClickCapture, true);
      win.addEventListener('keydown', onWinKeyDown);
      win.addEventListener('focus', onWinOvFocus, false);
    }
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', onDocOvVisibility, false);
    }

    // ── Public Lifecycle API ───────────────────────────────────────────────
    function sync(flags = null) {
      if (isDead()) return;
      const hasFlags = Boolean(flags && typeof flags === 'object');
      const isFull =
        !hasFlags ||
        Boolean(flags.f) ||
        (!flags.g && !flags.o && !flags.s && !flags.c && !flags.t && !flags.l && !flags.b && !flags.r);
      const curLang = String(getLang() || '');
      const langChanged = Boolean(lastSyncedLang && curLang !== lastSyncedLang);
      lastSyncedLang = curLang;
      const needOvLayout = isFull || flags.l || flags.r || flags.t || langChanged || flags.o;
      if (needOvLayout) {
        if (subagentChatTrailingTimer) {
          clearTimeout(subagentChatTrailingTimer);
          subagentChatTrailingTimer = 0;
        }
        lastSubagentChatSyncAt = Date.now();
        syncSubagentRunningAmbient(true);
      } else if (flags.c) {
        const nowTs = Date.now();
        const elapsed = nowTs - lastSubagentChatSyncAt;
        if (elapsed >= 650) {
          if (subagentChatTrailingTimer) {
            clearTimeout(subagentChatTrailingTimer);
            subagentChatTrailingTimer = 0;
          }
          lastSubagentChatSyncAt = nowTs;
          syncSubagentRunningAmbient(false);
        } else if (!subagentChatTrailingTimer) {
          subagentChatTrailingTimer = setTimeout(() => {
            subagentChatTrailingTimer = 0;
            if (isDead()) return;
            lastSubagentChatSyncAt = Date.now();
            syncSubagentRunningAmbient(false);
          }, Math.max(80, 650 - elapsed));
          if (subagentChatTrailingTimer && typeof subagentChatTrailingTimer.unref === 'function') subagentChatTrailingTimer.unref();
        }
      }
      if (isFull || flags.l || flags.r || flags.s) syncCascadeChange(true);
      if (isFull || flags.t || flags.r || flags.l) syncSidecarThemeBridge(false);
      if (isFull || flags.l || flags.r || flags.t || langChanged || (flags.c && !isConvRunning())) {
        syncCodeBlocks(hasFlags ? flags.scope || null : null);
        syncNavRails();
      }
      if (isFull || flags.s || flags.r || flags.t || langChanged) {
        syncSidebarOverflowTools();
      }
      if (isFull || flags.o || flags.r) {
        syncPermissionsMenuState();
      }
      if (isFull || flags.g || flags.o || flags.r) {
        syncSettingsDialogChrome(doc, mut, setA);
      }
      if (isFull || flags.l || flags.r || flags.t || langChanged || (flags.c && !isConvRunning())) {
        try {
          win?.__agPrismInlineDiff?.sync?.(getConfig(), {
            t: tFn,
            getLang,
            runGuardedMut: mut,
            setAttrIfChanged: setA,
          });
        } catch {}
      }
      if (langChanged) {
        refreshCodeFoldLabels();
        refreshOutlineLocaleTexts();
        mut(() => {
          for (const p of qa(doc, '[data-testid="overview-panel"]')) paintOverviewNativeSections(p, true);
        });
      }
    }

    function destroy() {
      if (localDestroyed) return;
      localDestroyed = true;
      stopOvPoll();
      clearOvStealth();
      if (subagentChatTrailingTimer) {
        clearTimeout(subagentChatTrailingTimer);
        subagentChatTrailingTimer = 0;
      }
      if (spChipClickTimer) {
        clearTimeout(spChipClickTimer);
        spChipClickTimer = 0;
      }
      pendingSpChipClicks.length = 0;
      cancelFoldRaf();
      cancelHideOutlineTimer();
      cancelScrollGlide();
      if (foldFeedbackTimer) {
        clearTimeout(foldFeedbackTimer);
        foldFeedbackTimer = 0;
      }
      for (const tid of sonarTimers) clearTimeout(tid);
      sonarTimers.clear();
      for (const tid of nonDiffAnimTimers) clearTimeout(tid);
      nonDiffAnimTimers.clear();
      if (typeof win?.cancelAnimationFrame === 'function') {
        for (const rid of ovSecAnimRafs) {
          try {
            win.cancelAnimationFrame(rid);
          } catch {}
        }
      }
      ovSecAnimRafs.clear();

      try {
        win?.__agPrismInlineDiff?.unbindHooks?.();
      } catch {}

      if (win && typeof win.removeEventListener === 'function') {
        try {
          win.removeEventListener('click', onDocClickCapture, true);
          win.removeEventListener('keydown', onWinKeyDown);
          win.removeEventListener('focus', onWinOvFocus, false);
        } catch {}
      }
      if (doc && typeof doc.removeEventListener === 'function') {
        try {
          doc.removeEventListener('visibilitychange', onDocOvVisibility, false);
        } catch {}
      }
      sealedCodePres = new WeakSet();
      pruneUnsubs(iframeUnsubscribers, true, boundIframes);
      iframeSizeCache = new WeakMap();
      try {
        iframeRo?.disconnect?.();
      } catch {}
      iframeRo = null;
      pruneUnsubs(navRailUnsubscribers, true, boundNavRails);
      lastOutlineStructSig = '';
      lastOutlineActiveIdx = -1;
      activeOutlineBtn = null;
      outlineItemBtnByIdx.clear();

      if (doc && typeof doc.querySelectorAll === 'function') {
        mut(() => {
          for (const sel of [
            '.ag-cs-code-fold-btn',
            '.ag-cs-nav-outline-popover',
            '.ag-cs-nav-outline-trigger',
            '.ag-cs-sb-more-wrap',
            '[data-testid="overview-panel-row-ag-context"]',
            '[data-testid="overview-panel-row-ag-swarm"]',
            '[data-ag-ov-embed]',
          ]) {
            qa(doc, sel).forEach((n) => n.remove());
          }
          for (const k of 'cs-code-folded|cs-code-sticky|perm-selected|perm-sandbox-sep|sub-running|sub-sec-running|overview-running|sp-running|sb-more-hidden|sb-more-item|scrolling|ov-sec-anim|ov-hide|ov-stealth|cs-settings-dlg|cs-settings-nav|cs-nav-active'.split(
            '|'
          )) {
            const a = 'data-ag-' + k;
            qa(doc, `[${a}]`).forEach((el) => ra(el, a));
          }
          qa(doc, '[data-ag-ov-pad]').forEach((el) => {
            ra(el, 'data-ag-ov-pad');
            el.style?.removeProperty?.('--ag-ov-pad');
            ovPadCache.delete(el);
          });
          qa(doc, '[data-ag-queued-act]').forEach((el) => {
            ra(el, 'data-ag-queued-act');
            delete el._agQueuedActTimer;
          });
          qa(doc, '[data-ag-ov-sec-closing]').forEach((el) => {
            ra(el, 'data-ag-ov-sec-closing');
            delete el._agOvBypassClick;
            delete el._agOvCloseTimer;
            delete el._agOvOpenTimer;
            delete el._agOvOpenRaf;
          });
        });
      }
      outlinePopover = null;
      outlineSearchInput = null;
      outlineListEl = null;
      outlineTitleEl = null;
      outlineFoldBtn = null;
      activeNavRail = null;
      cachedConvView = null;
      outlineOpen = false;
      lastCascadeId = '';
      cachedThemeSample = null;
      cachedAttrKey = '';
      ovPadCache = new WeakMap();
    }

    return {
      sync,
      onThemeChange,
      jumpUserTurn,
      foldHistoricalSteps,
      openNavOutline,
      closeNavOutline,
      toggleInlineDiffPreview: (...a) => win?.__agPrismInlineDiff?.toggleInlineDiffPreview?.(...a) ?? false,
      runFastScrollToBottom,
      measureOverviewChatCenter,
      applyOverviewChatCenter,
      syncOverviewChatCenter,
      syncSidebarOverflowTools,
      getDebugState: () => ({
        ...stats,
        inlineDiffToggleCount: win?.__agPrismInlineDiff?.getDebugState?.()?.inlineDiffToggleCount ?? 0,
        outlineOpen,
        lastCascadeId,
        cachedThemeSig: cachedThemeSample?.sig || null,
      }),
      destroy,
    };
  }

  const api = {
    MIN_CODE_FOLD_LINES,
    SIDECAR_THEME_VARS,
    syncSettingsDialogChrome,
    createHostEnhancerController,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  G.__agPrismHostEnhancer = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
