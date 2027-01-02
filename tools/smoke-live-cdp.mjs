import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILD_META_PATH = path.join(ROOT_DIR, 'dist', 'build-meta.json');
const EXPECTED_MODULES = [
  'perf-guard',
  'sidebar-overview',
  'icons',
  'pulse',
  'memory',
  'settings',
  'workbench',
  'exec-viz',
  'context-menu',
  'home-studio',
  'md-reader',
  'mascots',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function discoverCdpPort() {
  if (process.env.AG_CDP_PORT && /^\d+$/.test(process.env.AG_CDP_PORT.trim())) {
    return Number.parseInt(process.env.AG_CDP_PORT.trim(), 10);
  }
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const portFile = path.join(appData, 'Antigravity', 'DevToolsActivePort');
  const firstLine = fs.readFileSync(portFile, 'utf8').split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (!/^\d+$/.test(firstLine)) throw new Error(`Invalid DevToolsActivePort: ${firstLine}`);
  return Number.parseInt(firstLine, 10);
}

async function pickLiveTarget(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`CDP /json/list failed: HTTP ${res.status}`);
  const list = await res.json();
  const candidates = list.filter(
    (t) =>
      t &&
      t.type === 'page' &&
      typeof t.webSocketDebuggerUrl === 'string' &&
      typeof t.url === 'string' &&
      !/^(?:file|devtools|data|about|chrome|chrome-extension|edge|blob|plugin):/i.test(t.url) &&
      !/\/launchpad(?:\.html)?(?:[?#]|$)/i.test(t.url) &&
      (/^(?:vscode-file|app):\/\//i.test(t.url) || /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(t.url)),
  );
  if (candidates.length === 0) throw new Error('No eligible live Antigravity CDP page target found');
  return candidates.find((t) => /\bantigravity\b/i.test(t.title || '')) ?? candidates[0];
}

class MiniCdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 0;
    this.pending = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WS timeout')), 5000);
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP WS error')); }, { once: true });
      this.ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
          else p.resolve(msg.result);
        }
      });
    });
  }

  send(method, params = {}, timeoutMs = 10000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
    });
    if (res?.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval exception';
      throw new Error(desc);
    }
    return res?.result?.value;
  }

  async mouseMove(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
  }

  async clickPoint(x, y) {
    await this.mouseMove(x, y);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  async pressEscape() {
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  }

  close() {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('CDP session closed'));
    }
    this.pending.clear();
    try { this.ws?.close(); } catch { /* noop */ }
  }
}

const HELPERS_SRC = `
  const parseRgba = (s) => {
    if (!s || s === 'transparent' || s === 'none') return { r: 0, g: 0, b: 0, a: 0, raw: s || '' };
    const m = String(s).match(/rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+%?))?\\s*\\)/i);
    if (!m) {
      const srgb = String(s).match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?\\)/i);
      if (srgb) return { r: Math.round(+srgb[1]*255), g: Math.round(+srgb[2]*255), b: Math.round(+srgb[3]*255), a: srgb[4] === undefined ? 1 : parseFloat(srgb[4]), raw: String(s) };
      return { r: -1, g: -1, b: -1, a: 1, raw: String(s) };
    }
    let a = m[4] === undefined ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return { r: Math.round(+m[1]), g: Math.round(+m[2]), b: Math.round(+m[3]), a, raw: String(s) };
  };
  const rgbKey = (s) => {
    const c = parseRgba(s);
    return c.r >= 0 ? \`\${c.r},\${c.g},\${c.b}\` : c.raw;
  };
  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const isDisplayed = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const centerOf = (el) => {
    if (!el || !isVisible(el)) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  };
  const isZeroDuration = (s) => {
    if (typeof s !== 'string' || !s.trim()) return false;
    return s.split(',').every((part) => {
      const v = parseFloat(part.trim());
      return Number.isFinite(v) && v === 0;
    });
  };
  const SKIP_BOLD_TAGS = new Set([
    'SVG', 'PATH', 'CIRCLE', 'RECT', 'LINE', 'POLYLINE', 'POLYGON', 'ELLIPSE', 'G', 'DEFS', 'USE', 'CLIPPATH', 'MASK',
    'CANVAS', 'IMG', 'VIDEO', 'AUDIO', 'IFRAME', 'SCRIPT', 'STYLE', 'LINK', 'META', 'BR', 'HR', 'NOSCRIPT', 'TEMPLATE',
  ]);
  const PROSE_ROOT_SEL = '[data-testid="agent-response"], [data-testid="planner-response-text"], [data-testid="artifact-view"], [data-testid="user-message-bubble"]';
  const PROSE_BOLD_SEL = 'strong, b, h1, h2, h3, h4, h5, h6';
  const INLINE_UI_CHIP_SEL = 'code:not(pre code), .inline-pill, [data-testid="entity-pill"], [data-testid="resource-link"], button';
  const collectBoldChromeViolations = (rootNode, isPortal = false) => {
    if (!rootNode) return [];
    const offenders = [];
    const all = rootNode.querySelectorAll('*');
    for (const el of all) {
      if (SKIP_BOLD_TAGS.has(el.tagName)) continue;
      if (!isPortal && el.id === 'slate-v2-portal') continue;
      if (el.closest && el.closest('svg')) continue;
      if (!isVisible(el)) continue;
      if (!isPortal) {
        const proseRoot = el.closest(PROSE_ROOT_SEL);
        if (proseRoot) {
          const pre = el.closest('pre');
          if (pre && proseRoot.contains(pre)) continue;
          const boldAnc = el.closest(PROSE_BOLD_SEL);
          if (boldAnc && proseRoot.contains(boldAnc)) {
            const chipAnc = el.closest(INLINE_UI_CHIP_SEL);
            const isInlineChip = el.matches(INLINE_UI_CHIP_SEL) || Boolean(chipAnc && boldAnc.contains(chipAnc));
            if (!isInlineChip) continue;
          }
        }
      } else {
        const mdProse = el.closest('.sl-md-prose');
        if (mdProse) {
          const pre = el.closest('pre');
          if (pre && mdProse.contains(pre)) continue;
          const boldAnc = el.closest(PROSE_BOLD_SEL);
          if (boldAnc && mdProse.contains(boldAnc) && !el.matches('code:not(pre code)')) continue;
        }
      }
      let hasDirectText = false;
      for (let i = 0; i < el.childNodes.length; i += 1) {
        const n = el.childNodes[i];
        if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length > 0) {
          hasDirectText = true;
          break;
        }
      }
      const isFormField = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
      if (!hasDirectText && !isFormField) continue;
      const fw = Number.parseInt(getComputedStyle(el).fontWeight, 10);
      if (Number.isFinite(fw) && fw >= 500) {
        offenders.push({
          tag: el.tagName.toLowerCase(),
          cls: String(el.getAttribute?.('class') || '').trim().slice(0, 64),
          fw,
          txt: String(el.textContent || el.getAttribute?.('placeholder') || '').trim().replace(/\\s+/g, ' ').slice(0, 44),
        });
      }
    }
    return offenders;
  };
  const countNestedBorders = (rootEl, ignoreOpacity = false) => {
    const visFn = ignoreOpacity ? isDisplayed : isVisible;
    const bordered = [];
    const walk = [rootEl, ...rootEl.querySelectorAll('*')];
    for (const el of walk) {
      if (!visFn(el)) continue;
      const role = el.getAttribute('role') || '';
      if (role === 'separator' || role === 'switch' || role === 'checkbox' || role === 'radio') continue;
      if (el.closest('[role="switch"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 110 || r.height < 48) continue;
      const cs = getComputedStyle(el);
      const bw = Math.max(parseFloat(cs.borderTopWidth) || 0, parseFloat(cs.borderLeftWidth) || 0);
      const bc = parseRgba(cs.borderTopColor);
      const hasBorder = bw >= 0.5 && cs.borderTopStyle !== 'none' && bc.a > 0.01;
      const ringShadow = cs.boxShadow && cs.boxShadow !== 'none' && /0px 0px 0px [1-9]/.test(cs.boxShadow);
      if (hasBorder || ringShadow) {
        bordered.push({
          tag: el.tagName,
          role,
          testId: el.getAttribute('data-testid') || '',
          cls: String(el.className || '').slice(0, 80),
          w: Math.round(r.width),
          h: Math.round(r.height),
          bw,
          bc: cs.borderTopColor,
          radius: cs.borderRadius,
          backdrop: cs.backdropFilter,
          ringShadow: Boolean(ringShadow),
        });
      }
    }
    return bordered;
  };
`;

const BASE_SNAPSHOT_EXPR = `(() => {
  ${HELPERS_SRC}
  const out = {};

  // 1. Runtime & stylesheets
  const api = window.__slateV2;
  const styles = [...document.querySelectorAll('style[id^="slate-v2-"]')].map((s) => ({
    id: s.id,
    len: s.textContent?.length || 0,
    hasHas: /:has\\s*\\(/i.test(s.textContent || ''),
    hasBackdrop: /(?:-webkit-)?backdrop-filter\\s*:\\s*(?!none\\b)/i.test(s.textContent || ''),
  }));
  const allCssText = [...document.querySelectorAll('style[id^="slate-v2-"]')].map((s) => s.textContent || '').join('\\n');
  out.runtime = {
    present: Boolean(api),
    codeHash: api?.codeHash ?? null,
    modules: typeof api?.getActiveModules === 'function' ? api.getActiveModules() : null,
    styles,
    iconsCount: document.querySelectorAll('svg.sv2-icon').length,
    forbiddenFeatures: {
      smoothCaretEls: document.querySelectorAll('[class*="smooth-caret"], [id*="smooth-caret"], [data-slate-caret]').length,
      effortSliderEls: document.querySelectorAll('[class*="effort-slider"], [id*="effort-slider"], [data-slate-effort]').length,
      redundantSlateSidebarBtn: [...document.querySelectorAll('aside button, nav button, [data-testid*="sidebar"] button')].filter((b) => /^slate$/i.test((b.textContent || '').trim())).length,
    },
  };

  // 2. Tokens & concentric radii
  const resolvePx = (expr) => {
    const probe = document.createElement('div');
    probe.style.cssText = \`position:fixed;left:-9999px;top:-9999px;border-radius:\${expr}\`;
    document.body.appendChild(probe);
    const r = parseFloat(getComputedStyle(probe).borderTopLeftRadius);
    probe.remove();
    return r;
  };
  const resolveColor = (expr) => {
    const probe = document.createElement('div');
    probe.style.cssText = \`position:fixed;left:-9999px;top:-9999px;background-color:\${expr}\`;
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return c;
  };
  out.tokens = {
    rXs: resolvePx('var(--sl-r-xs)'),
    rSm: resolvePx('var(--sl-r-sm)'),
    rMd: resolvePx('var(--sl-r-md)'),
    rLg: resolvePx('var(--sl-r-lg)'),
    rSegItem: resolvePx('var(--sl-r-seg-item)'),
    popupHoverColor: resolveColor('var(--sl-popup-hover)'),
    popupHoverAlpha: parseRgba(resolveColor('var(--sl-popup-hover)')).a,
    ctxNormal: [resolveColor('var(--sl-ctx-1)'), resolveColor('var(--sl-ctx-2)'), resolveColor('var(--sl-ctx-3)')],
    ctxWarn: [resolveColor('var(--sl-ctx-warn-1)'), resolveColor('var(--sl-ctx-warn-2)'), resolveColor('var(--sl-ctx-warn-3)')],
    ctxCrit: [resolveColor('var(--sl-ctx-crit-1)'), resolveColor('var(--sl-ctx-crit-2)'), resolveColor('var(--sl-ctx-crit-3)')],
    scrollHoverRuleUsesPopupHover: /agy-scroll-bottom[\\s\\S]{0,450}--sl-popup-hover/.test(allCssText) || (/--_ph:\\s*var\\(--sl-popup-hover\\)/.test(allCssText) && /agy-scroll-bottom[\\s\\S]{0,450}--_ph/.test(allCssText)),
    tablistRuleUnified: /\\[role="?tablist"?\\][\\s\\S]{0,450}--sl-r-md/.test(allCssText),
  };

  // 3. Chat rail & Worked for (NO REGRESSION CHECK)
  const rectObj = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
  };
  const userStep = [...document.querySelectorAll('[data-testid="user-input-step"]')].find(isVisible) || null;
  const agentResp = [...document.querySelectorAll('[data-testid="agent-response"], [data-testid="assistant-message"]')].find(isVisible) || null;
  const plannerText = [...document.querySelectorAll('[data-testid="planner-response-text"]')].find(isVisible) || null;
  const composerCapsule = [...document.querySelectorAll('.surface-composer')].find(isVisible) || null;
  const workedBtns = [...document.querySelectorAll('[data-testid="worked-for-collapsible"]')];
  const workedVisible = workedBtns.filter(isVisible).length;
  const workedBodyPls = workedBtns.slice(0, 5).map((btn) => {
    const body = btn?.closest('div.relative')?.querySelector(':scope > div.bleed-contain') ?? btn?.nextElementSibling;
    return body ? parseFloat(getComputedStyle(body).paddingLeft) : null;
  });
  const viewport = document.querySelector('[data-testid="autoscroll-viewport"]');
  const viewportInner = viewport?.querySelector(':scope > div > div') || null;
  const agentRespPs = [...document.querySelectorAll('[data-testid="agent-response"] p')].filter((p) => isVisible(p) && !p.closest('blockquote,li,pre'));
  const plannerTextPs = [...document.querySelectorAll('[data-testid="planner-response-text"] p')].filter(isVisible);
  const lastAgentRespP = agentRespPs[agentRespPs.length - 1] || null;
  const lastPlannerTextP = plannerTextPs[plannerTextPs.length - 1] || null;
  out.chat = {
    userStep: rectObj(userStep),
    agentResp: rectObj(agentResp),
    plannerText: rectObj(plannerText),
    composerCapsule: rectObj(composerCapsule),
    agentRespPX: lastAgentRespP ? Math.round(lastAgentRespP.getBoundingClientRect().left * 10) / 10 : null,
    plannerTextPX: lastPlannerTextP ? Math.round(lastPlannerTextP.getBoundingClientRect().left * 10) / 10 : null,
    workedTotal: workedBtns.length,
    workedVisible,
    workedBodyPls,
    viewportScrollbarGutter: viewport ? getComputedStyle(viewport).scrollbarGutter : null,
    viewportBottomPad: viewportInner ? parseFloat(getComputedStyle(viewportInner).paddingBottom) : null,
  };

  // 4. Composer typography & model trigger descenders
  const editor = [...document.querySelectorAll('[data-lexical-editor="true"]')].find(isVisible) || null;
  const editorP = editor?.querySelector('p') || null;
  const modelTrigger = [...document.querySelectorAll('[data-testid="model-selector-trigger"]')].find(isVisible) || null;
  const triggerSpans = modelTrigger ? [...modelTrigger.querySelectorAll('span')].filter(isVisible).map((sp) => {
    const cs = getComputedStyle(sp);
    return {
      text: (sp.textContent || '').trim().slice(0, 30),
      lh: cs.lineHeight,
      overflowY: cs.overflowY,
      textBox: cs.textBox || cs.textBoxTrim || '',
      scrollH: sp.scrollHeight,
      clientH: sp.clientHeight,
    };
  }) : [];
  out.composer = {
    editorFontWeight: editor ? getComputedStyle(editor).fontWeight : null,
    editorPFontWeight: editorP ? getComputedStyle(editorP).fontWeight : null,
    modelTriggerLh: modelTrigger ? getComputedStyle(modelTrigger).lineHeight : null,
    modelTriggerH: modelTrigger ? Math.round(modelTrigger.getBoundingClientRect().height * 10) / 10 : null,
    triggerSpans,
  };

  // 5. Inline pill style
  const pills = [...document.querySelectorAll('.inline-pill')].filter(isVisible);
  const fgColor = resolveColor('var(--sl-fg)');
  const accentColor = resolveColor('var(--sl-accent)');
  out.inlinePills = {
    count: pills.length,
    fgColor,
    accentColor,
    sample: pills.slice(0, 3).map((p) => {
      const cs = getComputedStyle(p);
      return {
        text: (p.textContent || '').trim().slice(0, 24),
        color: cs.color,
        bg: cs.backgroundColor,
        radius: parseFloat(cs.borderTopLeftRadius),
        padL: parseFloat(cs.paddingLeft),
        isAccentOrange: rgbKey(cs.color) === rgbKey(accentColor),
      };
    }),
    ruleSetsNeutralFg: /\\.inline-pill[^{]*\\{[^}]*color\\s*:\\s*var\\(--sl-fg\\)/.test(allCssText),
  };

  // 6. Overview Context embed
  const ovCtx = document.querySelector('[data-slate-v2-ov-embed="context"]');
  const ovSwarm = document.querySelector('[data-slate-v2-ov-embed="swarm"]');
  const ovCtxBtn = ovCtx?.querySelector('button') || null;
  const ovCtxBefore = ovCtxBtn ? getComputedStyle(ovCtxBtn, '::before') : null;
  const ovSwarmBtn = ovSwarm?.querySelector('button') || null;
  const ovSwarmBefore = ovSwarmBtn ? getComputedStyle(ovSwarmBtn, '::before') : null;
  const ovSegs = ovCtx ? [...ovCtx.querySelectorAll('.sv2-ov-ctx-seg')].map((s) => ({
    cls: s.className,
    bg: getComputedStyle(s).backgroundColor,
    w: Math.round(s.getBoundingClientRect().width * 10) / 10,
  })) : [];
  const ovDots = ovCtx ? [...ovCtx.querySelectorAll('.sv2-ov-ctx-dot')].map((d) => ({
    cls: d.className,
    bg: getComputedStyle(d).backgroundColor,
    w: Math.round(d.getBoundingClientRect().width * 10) / 10,
    h: Math.round(d.getBoundingClientRect().height * 10) / 10,
    radius: parseFloat(getComputedStyle(d).borderTopLeftRadius),
  })) : [];
  out.overview = {
    hasContextEmbed: Boolean(ovCtx),
    ctxLevel: ovCtx?.getAttribute('data-level') || ovCtx?.querySelector('[data-level]')?.getAttribute('data-level') || null,
    ctxMaskImage: ovCtxBefore ? (ovCtxBefore.maskImage || ovCtxBefore.webkitMaskImage || 'none') : null,
    ctxIconBg: ovCtxBefore ? ovCtxBefore.backgroundColor : null,
    hasSwarmEmbed: Boolean(ovSwarm),
    swarmMaskImage: ovSwarmBefore ? (ovSwarmBefore.maskImage || ovSwarmBefore.webkitMaskImage || 'none') : null,
    segs: ovSegs,
    distinctSegColors: new Set(ovSegs.slice(0, 3).map((s) => rgbKey(s.bg))).size,
    dots: ovDots,
    segDotMatch: ovSegs.length >= 3 && ovDots.length >= 3 &&
      [0, 1, 2].every((i) => rgbKey(ovSegs[i].bg) === rgbKey(ovDots[i].bg)),
  };

  // 7. Sidebar running shimmer + project tree line
  const runningRows = [...document.querySelectorAll('[data-slate-v2-row="running"]')].filter(isVisible);
  const runningInfo = runningRows.slice(0, 3).map((row) => {
    const afterCs = getComputedStyle(row, '::after');
    const statusAfter = row.querySelector('.agy-row-status') ? getComputedStyle(row.querySelector('.agy-row-status'), '::after') : afterCs;
    const grow = row.querySelector(':scope > div.grow, div.grow');
    const growCs = grow ? getComputedStyle(grow) : null;
    const label = row.querySelector('span.truncate');
    const labelAfterCs = label ? getComputedStyle(label, '::after') : null;
    const labelCs = label ? getComputedStyle(label) : null;
    return {
      text: (row.textContent || '').trim().slice(0, 32),
      afterDisplay: statusAfter.display,
      afterContent: statusAfter.content,
      hovered: row.matches(':hover') || row.getAttribute('data-slate-v2-po') === '1',
      growPadRight: growCs ? parseFloat(growCs.paddingRight) : null,
      labelAnim: labelAfterCs ? labelAfterCs.animationName : null,
      labelGpu: labelAfterCs ? labelAfterCs.willChange === 'transform' && labelAfterCs.content !== 'none' : false,
      labelClip: labelCs ? (labelCs.webkitBackgroundClip || labelCs.backgroundClip || '') : '',
    };
  });
  const projChildren = [...document.querySelectorAll('[data-slate-v2-proj-child="1"]')].filter(isVisible);
  const projSample = projChildren.slice(0, 2).map((el) => {
    const before = getComputedStyle(el, '::before');
    return {
      last: el.getAttribute('data-slate-v2-proj-child-last') || '',
      beforeContent: before.content,
      beforeWidth: parseFloat(before.width),
      beforeLeft: parseFloat(before.left),
      beforeBg: before.backgroundColor,
    };
  });
  const sidebarList = document.querySelector('[data-testid="conversation-list-sidebar"]');
  const indentedRowsDetected = sidebarList
    ? [...sidebarList.querySelectorAll('[data-index]')].filter((item) => {
        const first = item.firstElementChild;
        if (!first || !isVisible(item)) return false;
        return first.getBoundingClientRect().left - item.getBoundingClientRect().left >= 12;
      }).length
    : 0;
  out.sidebar = {
    runningCount: runningRows.length,
    runningInfo,
    projChildrenCount: projChildren.length,
    indentedRowsDetected,
    projSample,
  };

  // 8. Mascots 1-to-1 HiDPI canvas
  const stage = document.querySelector('.sv2-mascot-stage');
  const canvases = stage ? [...stage.querySelectorAll('canvas')] : [];
  const visibleCanvases = canvases.filter(isVisible).map((c) => {
    const r = c.getBoundingClientRect();
    let nonZeroAlpha = 0;
    const colors = new Set();
    if (c.width > 0 && c.height > 0) {
      const ctx = c.getContext('2d');
      const imgData = ctx?.getImageData(0, 0, c.width, c.height).data;
      if (imgData) {
        for (let i = 0; i < imgData.length; i += 4) {
          if (imgData[i + 3] > 10) {
            nonZeroAlpha += 1;
            if (colors.size < 12) {
              colors.add((imgData[i] << 16) | (imgData[i + 1] << 8) | imgData[i + 2]);
            }
          }
        }
      }
    }
    return {
      cls: c.className,
      attrW: c.width,
      attrH: c.height,
      cssW: Math.round(r.width * 10) / 10,
      cssH: Math.round(r.height * 10) / 10,
      cx: Math.round((r.left + r.width / 2) * 10) / 10,
      cy: Math.round((r.top + r.height / 2) * 10) / 10,
      nonZeroAlpha,
      uniqueColors: colors.size,
    };
  });
  const hiddenFxCanvases = canvases.filter((c) => !isVisible(c)).map((c) => ({
    cls: c.className,
    attrW: c.width,
    attrH: c.height,
  }));
  const actorCanvases = visibleCanvases.filter((c) => c.cssW >= 60 && c.cssW <= 140);
  const separation = actorCanvases.length >= 2
    ? Math.round(Math.abs(actorCanvases[0].cx - actorCanvases[1].cx) * 10) / 10
    : null;
  out.mascots = {
    stagePresent: Boolean(stage),
    canvasTotal: canvases.length,
    visibleCanvases,
    hiddenFxCanvases,
    actorCount: actorCanvases.length,
    separation,
    legacyImgActors: stage ? stage.querySelectorAll('img').length : 0,
  };

  // Interactive target coordinates
  const plusBtn = document.querySelector('[data-testid="add-context-button"]');
  const ctxRing = [...document.querySelectorAll('.sv2-ctx-ring')].find(isVisible) || null;
  const sidebarRowsVis = [...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')].filter((r) => {
    if (!isVisible(r)) return false;
    const br = r.getBoundingClientRect();
    return br.top >= 0 && br.bottom <= window.innerHeight;
  });
  const targetSidebarRow =
    sidebarRowsVis.find((r) => r.getAttribute('data-selected') === 'true') ||
    sidebarRowsVis.find((r) => r.getAttribute('data-slate-v2-row') === 'running') ||
    sidebarRowsVis[0] ||
    null;
  const targetRowRect = targetSidebarRow ? targetSidebarRow.getBoundingClientRect() : null;
  out.targets = {
    modelTrigger: centerOf(modelTrigger),
    plusBtn: centerOf(plusBtn),
    ctxRing: centerOf(ctxRing),
    sidebarRowHover: targetRowRect
      ? {
          x: Math.round(targetRowRect.left + Math.min(72, targetRowRect.width * 0.35)),
          y: Math.round(targetRowRect.top + targetRowRect.height / 2),
        }
      : null,
  };

  // Visible tablists
  out.tablists = [...document.querySelectorAll('[role="tablist"]')].filter(isVisible).map((tl) => {
    const cs = getComputedStyle(tl);
    const tabs = [...tl.querySelectorAll('[role="tab"]')].filter(isVisible).map((t) => parseFloat(getComputedStyle(t).borderTopLeftRadius));
    return { radius: parseFloat(cs.borderTopLeftRadius), tabRadii: tabs };
  });

  // 9. Zero bold UI chrome scan (host DOM)
  out.boldChrome = collectBoldChromeViolations(document.body, false);

  // 10. Worked-for zero dropdown / staggered list animation
  const workedAnimViolations = [];
  let workedNextChecked = 0;
  let workedLiChecked = 0;
  for (let idx = 0; idx < workedBtns.length; idx += 1) {
    const btn = workedBtns[idx];
    const body = btn?.closest('div.relative')?.querySelector(':scope > div.bleed-contain') ?? btn?.nextElementSibling;
    if (!body) continue;
    workedNextChecked += 1;
    const ncs = getComputedStyle(body);
    const transOk = isZeroDuration(ncs.transitionDuration);
    const transformOk = ncs.transform === 'none';
    const animOk = ncs.animationName === 'none';
    const lis = [...body.querySelectorAll('li')];
    workedLiChecked += lis.length;
    const badLis = lis.filter((li) => getComputedStyle(li).animationName !== 'none');
    if (!transOk || !transformOk || !animOk || badLis.length > 0) {
      workedAnimViolations.push({
        idx,
        transitionDuration: ncs.transitionDuration,
        transform: ncs.transform,
        animationName: ncs.animationName,
        badLiCount: badLis.length,
        badLiAnim: badLis[0] ? getComputedStyle(badLis[0]).animationName : null,
      });
    }
  }
  out.workedAnim = {
    workedTotal: workedBtns.length,
    workedNextChecked,
    workedLiChecked,
    cssKillRulePresent: /worked-for-collapsible[\\s\\S]{0,1200}animation(?:-name)?\\s*:\\s*none/i.test(allCssText),
    violations: workedAnimViolations,
  };

  // 11. Sidebar nav clean, model trigger gauge-free, left scrollbar hidden & row hover fade
  const newConvBtn = document.querySelector('[data-testid="new-conversation-button"]');
  const newConvCs = newConvBtn ? getComputedStyle(newConvBtn) : null;
  const newConvShortcuts = newConvBtn
    ? [...newConvBtn.querySelectorAll('kbd, [data-testid="new-conversation-shortcut"], .agy-sidebar-shortcut-hint, .agy-shortcut-keycap')].filter(isVisible).length
    : -1;
  const navSpecs = [
    ['new-conversation-button', '[data-testid="new-conversation-button"]'],
    ['automations-button', '[data-testid="automations-button"]'],
    ['plugins-button', '[data-testid="plugins-button"]'],
    ['sv2-sb-btn', '.sv2-sb-btn'],
  ];
  const navIcons = navSpecs.map(([id, sel]) => {
    const btn = document.querySelector(sel);
    const svg = btn?.querySelector('svg') || null;
    const sr = btn && isVisible(btn) && svg && isVisible(svg) ? svg.getBoundingClientRect() : null;
    return {
      id,
      present: Boolean(sr),
      w: sr ? Math.round(sr.width * 10) / 10 : null,
      h: sr ? Math.round(sr.height * 10) / 10 : null,
    };
  });
  const extraModelTriggerChildren = modelTrigger
    ? [...modelTrigger.children]
        .filter((ch) => isVisible(ch) && ch.getAttribute('data-testid') !== 'model-selector-trigger-label')
        .map((ch) => ({
          tag: ch.tagName.toLowerCase(),
          testId: ch.getAttribute('data-testid') || '',
          cls: String(ch.className || '').slice(0, 48),
        }))
    : [];
  const rowTruncates = [...document.querySelectorAll('[data-testid="conversation-row-sidebar"] span.truncate')]
    .filter(isVisible)
    .slice(0, 4)
    .map((sp) => {
      const cs = getComputedStyle(sp);
      const mask = cs.maskImage || cs.webkitMaskImage || 'none';
      return {
        textOverflow: cs.textOverflow,
        hasFadeMask: mask.includes('linear-gradient'),
      };
    });
  out.sidebarNav = {
    newConvPresent: Boolean(newConvBtn && isVisible(newConvBtn)),
    newConvBorderTopWidth: newConvCs ? parseFloat(newConvCs.borderTopWidth) || 0 : null,
    newConvBgAlpha: newConvCs ? parseRgba(newConvCs.backgroundColor).a : null,
    newConvVisibleShortcuts: newConvShortcuts,
    navIcons,
    modelTriggerPresent: Boolean(modelTrigger),
    extraModelTriggerChildren,
    sidebarScrollbarWidth: sidebarList ? getComputedStyle(sidebarList).scrollbarWidth : null,
    visibleOverlayScrollbars: [...document.querySelectorAll('[data-testid="overlay-scrollbar"]')].filter(isVisible).length,
    rowTruncates,
  };

  // 12. Addendum #149 checks: main-content margin, message toolbar flush rail, project-child kebab padding, Swarm card dots/short models, Lightbox no-drag
  const mainBody = document.querySelector('[data-main-content-body="true"]');
  const mainBodyCs = mainBody ? getComputedStyle(mainBody) : null;

  const sysToolbars = [...document.querySelectorAll('[data-testid="cascade-system-message-toolbar"]')];
  const activeToolbar =
    [...sysToolbars].reverse().find(isVisible) ||
    [...sysToolbars].reverse().find(isDisplayed) ||
    null;
  const toolbarPaddingLeft = activeToolbar ? getComputedStyle(activeToolbar).paddingLeft : null;
  const toolbarFirstSvg = activeToolbar ? [...activeToolbar.querySelectorAll('svg')].find(isDisplayed) || null : null;
  const toolbarSvgLeft = toolbarFirstSvg ? Math.round(toolbarFirstSvg.getBoundingClientRect().left * 10) / 10 : null;
  const refRailLeft =
    out.chat.agentRespPX ??
    out.chat.plannerTextPX ??
    (out.chat.agentResp ? out.chat.agentResp.x : null);
  const toolbarRailDelta =
    toolbarSvgLeft !== null && refRailLeft !== null
      ? Math.round(Math.abs(toolbarSvgLeft - refRailLeft) * 10) / 10
      : null;

  const projKebabs = [...document.querySelectorAll('[data-slate-v2-proj-child="1"] [data-testid="conversation-kebab"]')];
  const allKebabs = projKebabs.length > 0 ? projKebabs : [...document.querySelectorAll('[data-testid="conversation-kebab"]')];
  const kebabPaddingLefts = allKebabs.slice(0, 8).map((kb) => getComputedStyle(kb).paddingLeft);

  const swarmCardPresent = Boolean(ovSwarm && !ovSwarm.hasAttribute('hidden'));
  const swarmDotCount = swarmCardPresent ? ovSwarm.querySelectorAll('.sv2-ov-swm-dot').length : 0;
  const swarmLiveEl = swarmCardPresent ? ovSwarm.querySelector('.sv2-ov-swm-live[data-live="1"]') : null;
  const swarmLiveBeforeContent = swarmLiveEl ? getComputedStyle(swarmLiveEl, '::before').content : 'none';
  const swarmModels = swarmCardPresent
    ? [...ovSwarm.querySelectorAll('.sv2-ov-swm-model')].map((el) => (el.textContent || '').trim()).filter(Boolean)
    : [];
  const badSwarmModels = swarmModels.filter((m) =>
    /(?:-(?:xhigh|high|medium|med|low)\\b|\\((?:xhigh|high|medium|med|low)\\)|^gemini-|^claude-)/i.test(m),
  );

  const portalSr = document.getElementById('slate-v2-portal')?.shadowRoot || null;
  let lbBarAppRegion = null;
  if (portalSr) {
    const probe = document.createElement('div');
    probe.className = 'sl-lb-bar';
    probe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;pointer-events:none;visibility:hidden';
    portalSr.appendChild(probe);
    const pcs = getComputedStyle(probe);
    lbBarAppRegion = (pcs.webkitAppRegion || pcs.getPropertyValue('-webkit-app-region') || pcs.getPropertyValue('app-region') || '').trim() || null;
    probe.remove();
  }

  out.polishAddendum = {
    mainBodyPresent: Boolean(mainBody),
    mainBodyMarginLeft: mainBodyCs ? mainBodyCs.marginLeft : null,
    toolbarPresent: Boolean(activeToolbar),
    toolbarPaddingLeft,
    toolbarSvgLeft,
    refRailLeft,
    toolbarRailDelta,
    projKebabCount: projKebabs.length,
    checkedKebabCount: kebabPaddingLefts.length,
    kebabPaddingLefts,
    swarmCardPresent,
    swarmDotCount,
    swarmLiveBeforeContent,
    swarmModels,
    badSwarmModels,
    lbBarAppRegion,
  };

  return out;
})()`;

const INSPECT_MODEL_SELECTOR_EXPR = `(() => {
  ${HELPERS_SRC}
  const panel = document.querySelector('[data-testid="model-selector-panel"]')?.closest('.agy-overlay[data-open]')
    || [...document.querySelectorAll('.agy-overlay[data-open]')].find((ov) => ov.querySelector('[data-testid="model-selector-panel"]'));
  if (!panel || !isDisplayed(panel)) return { opened: false };
  const bordered = countNestedBorders(panel, true);
  const visibleGroupHeaders = [...panel.querySelectorAll('[role="group"]:not([data-testid="model-selector-plan-locked-group"]) > div[role="presentation"]:not([data-testid="model-selector-plan-locked-header"])')].filter(isDisplayed).length;
  const visibleSeps = [...panel.querySelectorAll('[role="separator"]')].filter(isDisplayed);
  const danglingLastSep = visibleSeps.length > 0 && visibleSeps.some((s) => !s.nextElementSibling || !isDisplayed(s.nextElementSibling) || Boolean(s.nextElementSibling.querySelector('[data-testid="model-selector-view-usage"]')));
  return {
    opened: true,
    borderedCount: bordered.length,
    bordered,
    visibleGroupHeaders,
    visibleSepCount: visibleSeps.length,
    danglingLastSep: Boolean(danglingLastSep),
  };
})()`;

const INSPECT_ADD_CONTEXT_EXPR = `(() => {
  ${HELPERS_SRC}
  const rootOverlay = [...document.querySelectorAll('.agy-overlay[data-open]')].find((ov) => !ov.querySelector('[data-testid="model-selector-panel"]')) || null;
  if (!rootOverlay || !isDisplayed(rootOverlay)) return { opened: false };
  const bordered = countNestedBorders(rootOverlay, true);
  const visibleGroupHeaders = [...rootOverlay.querySelectorAll('[role="group"] > div[role="presentation"], [data-slot="dropdown-menu-label"]')].filter(isDisplayed).map((el) => (el.textContent || '').trim());
  return {
    opened: true,
    borderedCount: bordered.length,
    bordered,
    visibleGroupHeaders,
  };
})()`;

const INSPECT_PULSE_POPOVER_EXPR = `(() => {
  ${HELPERS_SRC}
  const portal = document.getElementById('slate-v2-portal');
  const sr = portal?.shadowRoot || null;
  const pop = sr?.querySelector('.sl-ctx-popover, .sl-popover') || null;
  if (!pop || !isVisible(pop)) return { opened: false, portalPresent: Boolean(portal), hasShadow: Boolean(sr) };
  const pr = pop.getBoundingClientRect();
  const cmpPill = pop.querySelector('.sl-ctx-cmp-pill');
  const cmpRect = cmpPill ? cmpPill.getBoundingClientRect() : null;
  const segs = [...pop.querySelectorAll('.sl-ctx-seg')].map((s) => getComputedStyle(s).backgroundColor);
  const dots = [...pop.querySelectorAll('.sl-ctx-dot')].map((d) => {
    const dr = d.getBoundingClientRect();
    return {
      bg: getComputedStyle(d).backgroundColor,
      w: Math.round(dr.width * 10) / 10,
      h: Math.round(dr.height * 10) / 10,
      radius: parseFloat(getComputedStyle(d).borderTopLeftRadius),
    };
  });
  const fullWidthBtn = [...pop.querySelectorAll('button')].some((b) => b.getBoundingClientRect().width > 180);
  const pctWeights = [...pop.querySelectorAll('.sl-ctx-pct')]
    .filter(isVisible)
    .map((el) => Number.parseInt(getComputedStyle(el).fontWeight, 10));
  const qNameWeights = [...pop.querySelectorAll('.sl-ctx-q-name')]
    .filter(isVisible)
    .map((el) => Number.parseInt(getComputedStyle(el).fontWeight, 10));
  const metaRows = [...pop.querySelectorAll('.sl-ctx-mrow')]
    .filter(isVisible)
    .map((row) => ({
      label: (row.querySelector('.sl-ctx-mlbl')?.textContent || '').trim(),
      value: (row.querySelector('.sl-ctx-mval')?.textContent || '').trim(),
    }));
  const portalBold = collectBoldChromeViolations(sr, true);
  return {
    opened: true,
    width: Math.round(pr.width * 10) / 10,
    height: Math.round(pr.height * 10) / 10,
    cmpHeight: cmpRect ? Math.round(cmpRect.height * 10) / 10 : null,
    cmpWidth: cmpRect ? Math.round(cmpRect.width * 10) / 10 : null,
    hasGiantFullWidthBtn: fullWidthBtn,
    distinctSegColors: new Set(segs.slice(0, 3).map(rgbKey)).size,
    segDotMatch: segs.length >= 3 && dots.length >= 3 && [0, 1, 2].every((i) => rgbKey(segs[i]) === rgbKey(dots[i].bg)),
    dots,
    pctWeights,
    qNameWeights,
    metaRows,
    portalBold,
    portalHostAppRegion: (getComputedStyle(portal).webkitAppRegion || portal.style.getPropertyValue('-webkit-app-region') || '').trim() || null,
  };
})()`;

const INSPECT_SIDEBAR_KEBAB_OPEN_EXPR = `(() => {
  ${HELPERS_SRC}
  const openMenu = [...document.querySelectorAll('.agy-overlay[data-open], [role="menu"][data-open]')].find(isDisplayed) || null;
  const row =
    document.querySelector('[data-testid="conversation-row-sidebar"][data-slate-v2-po="1"]') ||
    [...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')].find((r) => {
      const kb = r.querySelector('[data-testid="conversation-kebab"]');
      return kb && (kb.hasAttribute('data-popup-open') || kb.getAttribute('aria-expanded') === 'true');
    }) ||
    null;
  if (!openMenu || !row) {
    return { opened: Boolean(openMenu), rowFound: Boolean(row) };
  }
  const poAttr = row.getAttribute('data-slate-v2-po') || '';
  const trunc = row.querySelector('span.truncate');
  const kebab = row.querySelector('[data-testid="conversation-kebab"]');
  const tr = trunc ? trunc.getBoundingClientRect() : null;
  const kr = kebab ? kebab.getBoundingClientRect() : null;
  const truncRight = tr ? Math.round(tr.right * 10) / 10 : null;
  const kebabLeft = kr ? Math.round(kr.left * 10) / 10 : null;
  const kebabPadLeft = kebab ? getComputedStyle(kebab).paddingLeft : null;
  return {
    opened: true,
    rowFound: true,
    poAttr,
    truncRight,
    kebabLeft,
    kebabPadLeft,
    noOverlap: tr !== null && kr !== null && kr.width > 0 && tr.right <= kr.left + 0.5,
  };
})()`;

function assertCheck(results, name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
}

async function main() {
  const port = discoverCdpPort();
  const target = await pickLiveTarget(port);
  let expectedHash = null;
  if (fs.existsSync(BUILD_META_PATH)) {
    try {
      expectedHash = JSON.parse(fs.readFileSync(BUILD_META_PATH, 'utf8')).codeHash ?? null;
    } catch { /* ignore */ }
  }

  const cdp = new MiniCdp(target.webSocketDebuggerUrl);
  let data;
  const overlays = { modelSelector: null, addContext: null, pulsePopover: null, sidebarKebab: null };
  try {
    await cdp.connect();
    const readyExpr = `(() => {
      const api = window.__slateV2;
      const expected = ${JSON.stringify(expectedHash)};
      if (expected !== null && api?.codeHash !== expected) return false;
      if (document.querySelectorAll('svg.sv2-icon').length === 0) return false;
      const ovCtx = document.querySelector('[data-slate-v2-ov-embed="context"]');
      if (ovCtx && !ovCtx.querySelector('.sv2-ov-ctx-seg')) return false;
      return true;
    })()`;
    const deadline = Date.now() + 7000;
    while (true) {
      if (await cdp.eval(readyExpr)) break;
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await sleep(Math.min(250, remaining));
    }

    await cdp.mouseMove(2, 2);
    await sleep(40);
    data = await cdp.eval(BASE_SNAPSHOT_EXPR);

    if (data.targets.modelTrigger) {
      await cdp.eval('(() => { const b = document.querySelector(\'[data-testid="model-selector-trigger"]\'); b?.focus(); b?.click(); })()');
      await sleep(220);
      overlays.modelSelector = await cdp.eval(INSPECT_MODEL_SELECTOR_EXPR);
      await cdp.pressEscape();
      await sleep(160);
    }

    if (data.targets.plusBtn) {
      await cdp.eval('(() => { const b = document.querySelector(\'[data-testid="add-context-button"]\'); b?.focus(); b?.click(); })()');
      await sleep(220);
      overlays.addContext = await cdp.eval(INSPECT_ADD_CONTEXT_EXPR);
      await cdp.pressEscape();
      await sleep(160);
    }

    if (data.targets.ctxRing) {
      await cdp.clickPoint(data.targets.ctxRing.x, data.targets.ctxRing.y);
      await sleep(220);
      overlays.pulsePopover = await cdp.eval(INSPECT_PULSE_POPOVER_EXPR);
      await cdp.pressEscape();
      await sleep(120);
      const stillOpen = await cdp.eval('Boolean(document.getElementById("slate-v2-portal")?.shadowRoot?.querySelector(".sl-ctx-popover"))');
      if (stillOpen) {
        await cdp.clickPoint(data.targets.ctxRing.x, data.targets.ctxRing.y);
        await sleep(100);
      }
    }

    if (data.targets.sidebarRowHover) {
      await cdp.mouseMove(data.targets.sidebarRowHover.x, data.targets.sidebarRowHover.y);
      await sleep(110);
      const kebabPt = await cdp.eval(`(() => {
        ${HELPERS_SRC}
        const rows = [...document.querySelectorAll('[data-testid="conversation-row-sidebar"]')].filter(isVisible);
        const row =
          rows.find((r) => r.getAttribute('data-selected') === 'true') ||
          rows.find((r) => r.getAttribute('data-slate-v2-row') === 'running') ||
          rows[0] ||
          null;
        const kb = row?.querySelector('[data-testid="conversation-kebab"]') || null;
        return centerOf(kb);
      })()`);
      if (kebabPt) {
        await cdp.clickPoint(kebabPt.x, kebabPt.y);
        await sleep(180);
        await cdp.mouseMove(2, 2);
        await sleep(120);
        overlays.sidebarKebab = await cdp.eval(INSPECT_SIDEBAR_KEBAB_OPEN_EXPR);
        await cdp.pressEscape();
        await sleep(140);
      }
    }
  } finally {
    cdp.close();
  }

  const results = [];
  const rt = data.runtime;
  const activeMods = Array.isArray(rt.modules) ? rt.modules : [];
  const missingMods = EXPECTED_MODULES.filter((m) => !activeMods.includes(m));
  assertCheck(
    results,
    'runtime-loaded-and-hash',
    rt.present && (!expectedHash || rt.codeHash === expectedHash) && missingMods.length === 0 && rt.iconsCount > 0,
    `hash=${rt.codeHash} expected=${expectedHash} modules=${activeMods.length}/12 icons=${rt.iconsCount} missing=[${missingMods.join(',')}]`,
  );
  assertCheck(
    results,
    'styles-clean-zero-has-zero-backdrop',
    rt.styles.length >= 4 && rt.styles.every((s) => !s.hasHas && !s.hasBackdrop),
    `styles=${rt.styles.map((s) => `${s.id}(${s.len}B)`).join(', ')}`,
  );
  assertCheck(
    results,
    'no-forbidden-features',
    rt.forbiddenFeatures.smoothCaretEls === 0 &&
      rt.forbiddenFeatures.effortSliderEls === 0 &&
      rt.forbiddenFeatures.redundantSlateSidebarBtn === 0,
    JSON.stringify(rt.forbiddenFeatures),
  );

  // Tokens & radii
  const tk = data.tokens;
  const distinctCtxNormal = new Set(tk.ctxNormal).size;
  const distinctCtxWarn = new Set(tk.ctxWarn).size;
  const distinctCtxCrit = new Set(tk.ctxCrit).size;
  assertCheck(
    results,
    'tokens-concentric-and-opaque-hover',
    tk.rMd >= 8 && Math.abs((tk.rMd - 2) - tk.rSegItem) <= 0.5 && tk.popupHoverAlpha >= 0.95 && tk.scrollHoverRuleUsesPopupHover && tk.tablistRuleUnified,
    `rMd=${tk.rMd} rSegItem=${tk.rSegItem} popupHover=${tk.popupHoverColor}(a=${tk.popupHoverAlpha}) scrollHoverOk=${tk.scrollHoverRuleUsesPopupHover} tablistOk=${tk.tablistRuleUnified}`,
  );
  assertCheck(
    results,
    'tokens-3-shade-context-ramps',
    distinctCtxNormal === 3 && distinctCtxWarn === 3 && distinctCtxCrit === 3,
    `normal=${distinctCtxNormal}/3 warn=${distinctCtxWarn}/3 crit=${distinctCtxCrit}/3`,
  );

  // Chat rail non-regression
  const ch = data.chat;
  const railRects = [ch.userStep, ch.agentResp, ch.plannerText, ch.composerCapsule].filter(Boolean);
  let maxXDiff = 0;
  let maxWDiff = 0;
  if (railRects.length >= 2) {
    const base = railRects[0];
    for (const r of railRects.slice(1)) {
      maxXDiff = Math.max(maxXDiff, Math.abs(r.x - base.x));
      maxWDiff = Math.max(maxWDiff, Math.abs(r.w - base.w));
    }
  }
  const pRailOk =
    ch.agentRespPX === null ||
    ch.plannerTextPX === null ||
    Math.abs(ch.agentRespPX - ch.plannerTextPX) <= 1.0;
  const chatRailOk =
    railRects.length >= 2 &&
    maxXDiff <= 1.5 &&
    maxWDiff <= 1.5 &&
    pRailOk &&
    ch.workedVisible === 0 &&
    ch.workedBodyPls.every((pl) => pl === null || pl <= 0.5) &&
    (ch.viewportBottomPad === null || ch.viewportBottomPad >= 48) &&
    typeof ch.viewportScrollbarGutter === 'string' &&
    ch.viewportScrollbarGutter.includes('stable');
  assertCheck(
    results,
    'chat-rail-no-regression',
    chatRailOk,
    `rails=${railRects.length} maxXDiff=${maxXDiff}px maxWDiff=${maxWDiff}px agentRespPX=${ch.agentRespPX} plannerTextPX=${ch.plannerTextPX} workedVis=${ch.workedVisible}/${ch.workedTotal} bodyPls=[${ch.workedBodyPls.join(',')}] bottomPad=${ch.viewportBottomPad}px gutter=${ch.viewportScrollbarGutter}`,
  );

  // Composer typography & trigger descenders
  const cp = data.composer;
  const clippedSpans = cp.triggerSpans.filter((s) => s.scrollH > s.clientH + 1 || /trim-both/i.test(s.textBox));
  assertCheck(
    results,
    'composer-non-bold-and-no-descender-clip',
    (cp.editorFontWeight === null || Number(cp.editorFontWeight) <= 400) &&
      (cp.editorPFontWeight === null || Number(cp.editorPFontWeight) <= 400) &&
      clippedSpans.length === 0,
    `editorW=${cp.editorFontWeight} pW=${cp.editorPFontWeight} triggerLh=${cp.modelTriggerLh} triggerH=${cp.modelTriggerH} clipped=${clippedSpans.length}`,
  );

  // Inline pill
  const ip = data.inlinePills;
  const pillsOk =
    ip.ruleSetsNeutralFg &&
    ip.sample.every((s) => !s.isAccentOrange && s.radius <= 6 && s.padL >= 5);
  assertCheck(
    results,
    'inline-pill-1to1-neutral-chip',
    pillsOk,
    `count=${ip.count} ruleNeutralFg=${ip.ruleSetsNeutralFg} sample=${JSON.stringify(ip.sample)}`,
  );

  // Overview Context embed
  const ov = data.overview;
  const ovMaskOk =
    typeof ov.ctxMaskImage === 'string' && ov.ctxMaskImage.includes('data:image/svg+xml');
  const ovSwarmMaskOk =
    !ov.hasSwarmEmbed || (typeof ov.swarmMaskImage === 'string' && ov.swarmMaskImage.includes('data:image/svg+xml'));
  const ovDotsSquare = ov.dots.length >= 3 && ov.dots.every((d) => d.w <= 8 && d.h <= 8 && d.radius <= 2.5);
  assertCheck(
    results,
    'overview-context-icon-and-3-colors',
    ov.hasContextEmbed && ovMaskOk && ovSwarmMaskOk && ov.distinctSegColors === 3 && ov.segDotMatch && ovDotsSquare,
    `present=${ov.hasContextEmbed} level=${ov.ctxLevel} ctxMaskOk=${ovMaskOk} swarmMaskOk=${ovSwarmMaskOk} segColors=${ov.distinctSegColors}/3 segDotMatch=${ov.segDotMatch} dotsSquare=${ovDotsSquare}`,
  );

  // Sidebar running shimmer + project tree line
  const sb = data.sidebar;
  const runningOk = sb.runningInfo.every(
    (r) =>
      (r.afterDisplay === 'none' || r.afterContent === 'none') &&
      (r.growPadRight === null || r.growPadRight <= (r.hovered ? 24 : 4)) &&
      r.labelAnim === 'sv2-row-shimmer' &&
      r.labelGpu &&
      !String(r.labelClip).includes('text'),
  );
  const projOk =
    sb.indentedRowsDetected === 0 ||
    (sb.projChildrenCount >= sb.indentedRowsDetected &&
      sb.projSample.every((p) => p.beforeContent !== 'none' && p.beforeWidth >= 0.5 && p.beforeWidth <= 2));
  assertCheck(
    results,
    'sidebar-running-shimmer-and-project-tree',
    runningOk && projOk,
    `running=${sb.runningCount} runningInfo=${JSON.stringify(sb.runningInfo)} projTagged=${sb.projChildrenCount}/${sb.indentedRowsDetected} sample=${JSON.stringify(sb.projSample)}`,
  );

  // Mascots 1-to-1 canvas
  const mc = data.mascots;
  const mascotsOk =
    mc.stagePresent &&
    mc.legacyImgActors === 0 &&
    mc.actorCount >= 2 &&
    mc.separation !== null &&
    mc.separation >= 52 &&
    mc.visibleCanvases.every((c) => c.attrW >= c.cssW && c.nonZeroAlpha >= 100 && c.uniqueColors >= 2);
  assertCheck(
    results,
    'mascots-1to1-hidpi-canvas-no-overlap',
    mascotsOk,
    `stage=${mc.stagePresent} actors=${mc.actorCount} sep=${mc.separation}px imgs=${mc.legacyImgActors} visible=${JSON.stringify(mc.visibleCanvases)} hiddenFx=${JSON.stringify(mc.hiddenFxCanvases)}`,
  );

  // Overlays: Model Selector
  const ms = overlays.modelSelector;
  assertCheck(
    results,
    'overlay-model-selector-single-border-clean',
    Boolean(
      ms &&
        ms.opened &&
        ms.borderedCount === 1 &&
        ms.visibleGroupHeaders === 0 &&
        !ms.danglingLastSep &&
        ms.bordered.every((b) => !b.backdrop || b.backdrop === 'none'),
    ),
    JSON.stringify(ms),
  );

  // Overlays: Add Context menu
  const ac = overlays.addContext;
  assertCheck(
    results,
    'overlay-add-context-single-border-no-header',
    Boolean(ac && ac.opened && ac.borderedCount === 1 && ac.visibleGroupHeaders.length === 0),
    JSON.stringify(ac),
  );

  // Overlays: Pulse Popover
  const pp = overlays.pulsePopover;
  const ppPctNonBold = Array.isArray(pp?.pctWeights) && pp.pctWeights.length > 0 && pp.pctWeights.every((w) => w <= 400);
  const ppQNameNonBold = Array.isArray(pp?.qNameWeights) && pp.qNameWeights.every((w) => w <= 400);
  const ppOk = Boolean(
    pp &&
      pp.opened &&
      pp.width >= 290 &&
      pp.width <= 325 &&
      !pp.hasGiantFullWidthBtn &&
      (pp.cmpHeight === null || pp.cmpHeight <= 24) &&
      pp.distinctSegColors === 3 &&
      pp.segDotMatch &&
      pp.dots.every((d) => d.w <= 8 && d.h <= 8 && d.radius <= 2.5) &&
      ppPctNonBold &&
      ppQNameNonBold,
  );
  const ppSummary = pp
    ? {
        opened: pp.opened,
        width: pp.width,
        height: pp.height,
        cmpHeight: pp.cmpHeight,
        hasGiantFullWidthBtn: pp.hasGiantFullWidthBtn,
        distinctSegColors: pp.distinctSegColors,
        segDotMatch: pp.segDotMatch,
        pctWeights: pp.pctWeights,
        qNameWeights: pp.qNameWeights,
        metaRows: pp.metaRows,
      }
    : null;
  assertCheck(
    results,
    'pulse-popover-1to1-compact-and-3-colors',
    ppOk,
    JSON.stringify(ppSummary),
  );

  // Visible tablists
  const tlOk = data.tablists.every((t) => t.radius <= 12 && t.tabRadii.every((r) => r <= 10));
  assertCheck(
    results,
    'tablists-unified-radii',
    tlOk,
    JSON.stringify(data.tablists),
  );

  // Zero bold UI chrome (host DOM + #slate-v2-portal shadowRoot)
  const hostBold = Array.isArray(data.boldChrome) ? data.boldChrome : [];
  const portalBold = Array.isArray(pp?.portalBold) ? pp.portalBold : [];
  const allBoldOffenders = [...hostBold, ...portalBold];
  assertCheck(
    results,
    'ui-zero-bold-chrome',
    Boolean(pp?.opened) && allBoldOffenders.length === 0,
    `hostBold=${hostBold.length} portalBold=${portalBold.length} pulseChecked=${Boolean(pp?.opened)} offenders=${JSON.stringify(allBoldOffenders.slice(0, 12))}`,
  );

  // Worked-for zero dropdown & staggered li fade-in animation
  const wa = data.workedAnim;
  const workedAnimOk = Boolean(
    wa &&
      wa.violations.length === 0 &&
      (wa.workedTotal > 0 ? wa.workedNextChecked > 0 : wa.cssKillRulePresent),
  );
  assertCheck(
    results,
    'worked-for-zero-dropdown-animation',
    workedAnimOk,
    `worked=${wa?.workedTotal ?? 0} checkedNext=${wa?.workedNextChecked ?? 0} checkedLis=${wa?.workedLiChecked ?? 0} cssRule=${Boolean(wa?.cssKillRulePresent)} violations=${JSON.stringify(wa?.violations ?? [])}`,
  );

  // Sidebar nav clean, 4x 16x16 icons, clean model trigger, hidden left scrollbar & row hover fade
  const sn = data.sidebarNav;
  const newConvClean = Boolean(
    sn &&
      sn.newConvPresent &&
      sn.newConvBorderTopWidth !== null &&
      sn.newConvBorderTopWidth < 0.5 &&
      sn.newConvBgAlpha !== null &&
      sn.newConvBgAlpha < 0.01 &&
      sn.newConvVisibleShortcuts === 0,
  );
  const navIconsEqual16 = Boolean(
    sn &&
      Array.isArray(sn.navIcons) &&
      sn.navIcons.length === 4 &&
      sn.navIcons.every((ic) => ic.present && ic.w !== null && ic.h !== null && Math.abs(ic.w - 16) <= 1 && Math.abs(ic.h - 16) <= 1),
  );
  const modelTriggerClean = Boolean(
    sn &&
      sn.modelTriggerPresent &&
      Array.isArray(sn.extraModelTriggerChildren) &&
      sn.extraModelTriggerChildren.length === 0,
  );
  const leftScrollbarHidden = Boolean(
    sn &&
      sn.sidebarScrollbarWidth === 'none' &&
      sn.visibleOverlayScrollbars === 0,
  );
  const rowFadeOk = Boolean(
    sn &&
      Array.isArray(sn.rowTruncates) &&
      sn.rowTruncates.every((r) => r.hasFadeMask && r.textOverflow === 'clip'),
  );
  assertCheck(
    results,
    'sidebar-nav-clean-and-hover-fade',
    newConvClean && navIconsEqual16 && modelTriggerClean && leftScrollbarHidden && rowFadeOk,
    `newConv(bd=${sn?.newConvBorderTopWidth},bgA=${sn?.newConvBgAlpha},kbd=${sn?.newConvVisibleShortcuts}) icons=${JSON.stringify(sn?.navIcons)} triggerExtra=${JSON.stringify(sn?.extraModelTriggerChildren)} sbScroll=${sn?.sidebarScrollbarWidth} ovScrollbars=${sn?.visibleOverlayScrollbars} rowFade=${JSON.stringify(sn?.rowTruncates)}`,
  );

  // Addendum #149: main-content margin, toolbar flush rail, project-child kebab centering, kebab-open po="1" no-overlap, Swarm card no-dots & short models, Lightbox no-drag
  const pa = data.polishAddendum;
  const mainMarginOk = Boolean(pa && pa.mainBodyPresent && pa.mainBodyMarginLeft === '0px');
  const toolbarFlushOk = Boolean(
    pa &&
      (!pa.toolbarPresent ||
        (pa.toolbarPaddingLeft === '0px' && (pa.toolbarRailDelta === null || pa.toolbarRailDelta <= 2.0))),
  );
  const sk = overlays.sidebarKebab;
  const kebabCleanAndPoOk = Boolean(
    pa &&
      pa.checkedKebabCount > 0 &&
      pa.kebabPaddingLefts.every((pl) => pl === '0px') &&
      (!data.targets.sidebarRowHover ||
        (sk && sk.opened && sk.poAttr === '1' && sk.noOverlap && sk.kebabPadLeft === '0px')),
  );
  const swarmCleanOk = Boolean(
    pa &&
      (!pa.swarmCardPresent ||
        (pa.swarmDotCount === 0 &&
          (pa.swarmLiveBeforeContent === 'none' || pa.swarmLiveBeforeContent === 'normal') &&
          pa.badSwarmModels.length === 0)),
  );
  const lightboxNoDragOk = Boolean(
    pa &&
      pa.lbBarAppRegion === 'no-drag' &&
      (!pp?.opened || pp.portalHostAppRegion === 'no-drag'),
  );
  assertCheck(
    results,
    'shell-rail-kebab-swarm-lightbox-polish',
    mainMarginOk && toolbarFlushOk && kebabCleanAndPoOk && swarmCleanOk && lightboxNoDragOk,
    `mainMl=${pa?.mainBodyMarginLeft} toolbar(present=${pa?.toolbarPresent},pl=${pa?.toolbarPaddingLeft},svgX=${pa?.toolbarSvgLeft},railX=${pa?.refRailLeft},d=${pa?.toolbarRailDelta}) kebabPls=${JSON.stringify(pa?.kebabPaddingLefts)} kebabOpen=${JSON.stringify(sk)} swarm(present=${pa?.swarmCardPresent},dots=${pa?.swarmDotCount},liveBefore=${pa?.swarmLiveBeforeContent},models=${JSON.stringify(pa?.swarmModels)},bad=${JSON.stringify(pa?.badSwarmModels)}) lbAppRegion=${pa?.lbBarAppRegion} portalAppRegion=${pp?.portalHostAppRegion ?? null}`,
  );

  let failed = 0;
  console.log(`=== Slate v2 Live CDP Smoke (${target.title} @ port ${port}) ===`);
  for (const r of results) {
    const tag = r.ok ? 'PASS' : 'FAIL';
    if (!r.ok) failed += 1;
    console.log(`[${tag}] ${r.name}: ${r.detail}`);
  }
  console.log(`Summary: ${results.length - failed}/${results.length} passed, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('[FATAL] smoke-live-cdp failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
