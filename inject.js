// Inject Obsidian Prism into every open Antigravity window over CDP.
//
//   node inject.js           one-shot: inject now and exit
//   node inject.js --watch   daemon mode: auto-inject into new/reloaded windows
//                            and hot-reload style.css / *.js / config.json
const fs = require('fs');
const path = require('path');
const {
  PORT_FILE,
  PID_FILE,
  SETTING_BINDING,
  LEGACY_SETTING_BINDING,
  OMNI_BINDING,
  INLINE_DIFF_BINDING,
  MEMORY_BINDING,
  validateConfigEntry,
  reconcileConfigAliases,
  isEligibleTarget,
  readConfig,
  writeConfig,
  readPidFromLockFile,
  isExpectedDaemonProcess,
  readPort,
  listPages,
  CdpSession,
  buildInjectExpression,
  buildConfigRefreshExpression,
  buildOmniClientExpression,
  buildInlineDiffInjectExpression,
  INLINE_DIFF_REMOVE_EXPRESSION,
  buildSettingsChannelExpression,
  shouldEnableMascot,
  buildMascotChannelExpression,
  MASCOT_REMOVE_EXPRESSION,
  shouldEnableHomeStudio,
  buildHomeStudioChannelExpression,
  HOME_STUDIO_REMOVE_EXPRESSION,
  buildMdReaderChannelExpression,
  buildChatExecVizChannelExpression,
  CHAT_EXEC_VIZ_REMOVE_EXPRESSION,
  buildMemoryPanelChannelExpression,
  MEMORY_PANEL_REMOVE_EXPRESSION,
  getExpressionCodeHash,
} = require('./cdp');
const { handleMemoryBridgeCall } = require('./lib/memory-bridge.cjs');

const FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION =
  "(() => { try { window.__agPrismInlineDiff?.destroy?.(); } catch {} try { document.getElementById('ag-prism-inline-diff-css')?.remove(); } catch {} try { document.querySelectorAll('.ag-cs-inline-diff-box, .ag-cs-diff-ctx-menu').forEach((n) => n.remove()); } catch {} try { delete window.__agPrismInlineDiff; } catch {} try { delete globalThis.__agPrismInlineDiff; } catch {} try { delete window.__agPrismInlineDiffFactory; } catch {} try { delete globalThis.__agPrismInlineDiffFactory; } catch {} try { delete window.__agPrismInlineDiffResolve; } catch {} return { ok: true, status: 'off' }; })()";
const INLINE_DIFF_MAX_PAYLOAD_BYTES = 16384;
const INLINE_DIFF_MAX_URI_LENGTH = 2048;
const MEMORY_BRIDGE_MAX_PAYLOAD_BYTES = 256 * 1024;

const WATCH = process.argv.includes('--watch');
const LOG_FILE = path.join(__dirname, 'watch.log');
const BUNDLE_CACHE_PATH = path.join(__dirname, '.bundle-cache.json');
const CHANNEL_CACHE_OPTS = Object.freeze({ cachePath: BUNDLE_CACHE_PATH });

const SECRET_TOKEN_RE =
  /(sk-[A-Za-z0-9_\-]{6,}|AIza[A-Za-z0-9_\-]{12,}|xai-[A-Za-z0-9_\-]{8,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._\-]{8,})/gi;
const URL_SECRET_QUERY_RE = /([?&](?:token|auth|signature|key|secret)=)[^&\s#"']+/gi;

function sanitizeSecretText(text) {
  return String(text || '')
    .replace(/https?:\/\/[^/\s:@]+:[^/\s@]+@/gi, 'https://***@')
    .replace(URL_SECRET_QUERY_RE, '$1<REDACTED>')
    .replace(SECRET_TOKEN_RE, '***REDACTED***');
}

function log(...args) {
  const line = sanitizeSecretText(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  console.log(line);
  if (WATCH) {
    try {
      fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${line}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch {}
  }
}

function shortTitle(page) {
  const id = String(page?.id || page?.pageId || 'unknown').slice(0, 16);
  const rawUrl = String(page?.url || '');
  let route = 'home';
  if (/\/c\/[0-9a-f-]+/i.test(rawUrl) || /[?&#]c=/i.test(rawUrl) || /\/c(?:\/|$)/i.test(rawUrl)) {
    route = '/c/';
  } else if (/^(?:devtools|chrome-extension|chrome):/i.test(rawUrl)) {
    route = rawUrl.split(':')[0].toLowerCase();
  }
  return `page:${id} (${route})`;
}

function serializeJsonForEval(val) {
  const raw = JSON.stringify(val === undefined ? null : val);
  return String(raw).replace(/[<>/\u2028\u2029]/g, (ch) =>
    `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

function updateConfigBatch(entriesObj) {
  if (!entriesObj || typeof entriesObj !== 'object' || Array.isArray(entriesObj)) return false;
  const patch = {};
  let count = 0;
  for (const [k, v] of Object.entries(entriesObj)) {
    if (validateConfigEntry(k, v)) {
      patch[k] = v;
      count += 1;
    }
  }
  if (count === 0) return false;
  const reconciledPatch = typeof reconcileConfigAliases === 'function' ? reconcileConfigAliases(patch) : patch;
  const next = { ...readConfig(), ...reconciledPatch };
  writeConfig(next);
  return true;
}

function updateConfigSetting(key, value) {
  return updateConfigBatch({ [key]: value });
}

function resolveExprHash(expr) {
  if (!expr) return '';
  if (typeof getExpressionCodeHash === 'function') return getExpressionCodeHash(expr);
  return expr;
}

function createFastConfigRefreshBroadcaster({
  attached,
  readConfig: readCfg = readConfig,
  buildInjectExpression: buildInj = buildInjectExpression,
  buildConfigRefreshExpression: buildRefresh = buildConfigRefreshExpression,
  buildOmniClientExpression: buildOmni = buildOmniClientExpression,
  getInlineDiffHooks = () => ({
    buildExpression: buildInlineDiffInjectExpression,
    removeExpression: INLINE_DIFF_REMOVE_EXPRESSION || FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION,
  }),
  shouldEnableMascot: shouldMascot = undefined,
  buildMascotChannelExpression: buildMascot = undefined,
  mascotRemoveExpression = MASCOT_REMOVE_EXPRESSION,
  shouldEnableHomeStudio: shouldHomeStudio = undefined,
  buildHomeStudioChannelExpression: buildHomeStudio = undefined,
  homeStudioRemoveExpression = HOME_STUDIO_REMOVE_EXPRESSION,
  buildChatExecVizChannelExpression: buildChatExecViz = undefined,
  chatExecVizRemoveExpression = CHAT_EXEC_VIZ_REMOVE_EXPRESSION,
  buildMemoryPanelChannelExpression: buildMemoryPanel = undefined,
  memoryPanelRemoveExpression = MEMORY_PANEL_REMOVE_EXPRESSION,
  getOmniServerInfo = () => null,
  onExpressionsUpdated = null,
} = {}) {
  const useDefaultMascot = buildInj === buildInjectExpression && shouldMascot === undefined && buildMascot === undefined;
  const resolveShouldMascot =
    typeof shouldMascot === 'function'
      ? shouldMascot
      : useDefaultMascot || typeof buildMascot === 'function'
        ? shouldEnableMascot
        : null;
  const resolveBuildMascot =
    typeof buildMascot === 'function'
      ? buildMascot
      : useDefaultMascot || typeof shouldMascot === 'function'
        ? (cfg) => buildMascotChannelExpression(cfg, CHANNEL_CACHE_OPTS)
        : null;

  const useDefaultHomeStudio =
    buildInj === buildInjectExpression && shouldHomeStudio === undefined && buildHomeStudio === undefined;
  const resolveShouldHomeStudio =
    typeof shouldHomeStudio === 'function'
      ? shouldHomeStudio
      : useDefaultHomeStudio || typeof buildHomeStudio === 'function'
        ? shouldEnableHomeStudio
        : null;
  const resolveBuildHomeStudio =
    typeof buildHomeStudio === 'function'
      ? buildHomeStudio
      : useDefaultHomeStudio || typeof shouldHomeStudio === 'function'
        ? (cfg) => buildHomeStudioChannelExpression(cfg, CHANNEL_CACHE_OPTS)
        : null;

  const useDefaultChatExecViz = buildInj === buildInjectExpression && buildChatExecViz === undefined;
  const resolveBuildChatExecViz =
    typeof buildChatExecViz === 'function'
      ? buildChatExecViz
      : useDefaultChatExecViz
        ? (cfg) => buildChatExecVizChannelExpression(cfg, CHANNEL_CACHE_OPTS)
        : null;
  const resolveChatExecVizRemoveExpr = () =>
    typeof chatExecVizRemoveExpression === 'function'
      ? chatExecVizRemoveExpression()
      : chatExecVizRemoveExpression;

  const useDefaultMemoryPanel = buildInj === buildInjectExpression && buildMemoryPanel === undefined;
  const resolveBuildMemoryPanel =
    typeof buildMemoryPanel === 'function'
      ? buildMemoryPanel
      : useDefaultMemoryPanel
        ? (cfg) => buildMemoryPanelChannelExpression(cfg, CHANNEL_CACHE_OPTS)
        : null;
  const resolveMemoryPanelRemoveExpr = () =>
    typeof memoryPanelRemoveExpression === 'function'
      ? memoryPanelRemoveExpression()
      : memoryPanelRemoveExpression;

  return async function broadcastFastConfigRefresh() {
    const perEntryAck = new Map();
    for (const entry of attached.values()) {
      if (!entry || entry.session.closed) continue;
      const ack = Number.isSafeInteger(entry.pendingAckEpoch) && entry.pendingAckEpoch > 0 ? entry.pendingAckEpoch : 0;
      entry.pendingAckEpoch = 0;
      perEntryAck.set(entry, ack);
    }
    const cfgNow = typeof readCfg === 'function' ? readCfg() : {};
    const omniEnabled = cfgNow?.omniModule !== 'off';
    const expr = buildInj();
    const omniExpr =
      omniEnabled && typeof buildOmni === 'function'
        ? buildOmni(getOmniServerInfo())
        : '';
    const inlineDiffHooks = getInlineDiffHooks() || {};
    const inlineDiffExpr =
      typeof inlineDiffHooks.buildExpression === 'function'
        ? inlineDiffHooks.buildExpression(cfgNow)
        : '';
    const inlineDiffHash = resolveExprHash(inlineDiffExpr);
    const inlineDiffRemoveExpr = inlineDiffHooks.removeExpression || FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION;
    const mascotEnabled = typeof resolveShouldMascot === 'function' ? Boolean(resolveShouldMascot(cfgNow)) : false;
    const mascotExpr =
      mascotEnabled && typeof resolveBuildMascot === 'function'
        ? resolveBuildMascot(cfgNow)
        : '';
    const homeStudioEnabled =
      typeof resolveShouldHomeStudio === 'function' ? Boolean(resolveShouldHomeStudio(cfgNow)) : false;
    const homeStudioExpr =
      homeStudioEnabled && typeof resolveBuildHomeStudio === 'function'
        ? resolveBuildHomeStudio(cfgNow)
        : '';
    const chatExecVizEnabled = cfgNow?.execVizModule !== 'off' && cfgNow?.execVizModule !== false;
    const chatExecVizExpr =
      chatExecVizEnabled && typeof resolveBuildChatExecViz === 'function'
        ? resolveBuildChatExecViz(cfgNow)
        : '';
    const chatExecVizHash = resolveExprHash(chatExecVizExpr);
    const memoryPanelEnabled = cfgNow?.memoryPanel !== 'off' && cfgNow?.memoryPanel !== false;
    const memoryPanelExpr =
      memoryPanelEnabled && typeof resolveBuildMemoryPanel === 'function'
        ? resolveBuildMemoryPanel(cfgNow)
        : '';
    const memoryPanelHash = resolveExprHash(memoryPanelExpr);

    if (typeof onExpressionsUpdated === 'function') {
      onExpressionsUpdated({ expr, omniExpr, inlineDiffExpr, mascotExpr, homeStudioExpr, chatExecVizExpr, memoryPanelExpr });
    }

    const canFastRefresh = typeof buildRefresh === 'function';
    const baseRefreshExpr = canFastRefresh ? buildRefresh() : null;
    for (const entry of attached.values()) {
      if (!entry || entry.session.closed) continue;
      try {
        const entryAck = perEntryAck.get(entry) || 0;
        const refreshExpr =
          canFastRefresh && entryAck > 0
            ? buildRefresh(null, { __ackEpoch: entryAck })
            : baseRefreshExpr;
        if (refreshExpr) {
          const fast = await entry.session.evaluate(refreshExpr).catch(() => null);
          if (fast && fast.refreshed) {
            if (!fast.skippedStale) {
              if (omniEnabled && omniExpr) await entry.session.evaluate(omniExpr).catch(() => {});
              if (inlineDiffExpr) {
                if (!entry.inlineDiffSkipped && (!entry.inlineDiffMounted || !entry.inlineDiffScriptId || entry.lastInlineDiffHash !== inlineDiffHash)) {
                  const idRes = await entry.session.evaluate(inlineDiffExpr).catch(() => null);
                  const idSkipped = Boolean(idRes && typeof idRes.status === 'string' && idRes.status.startsWith('skipped-'));
                  if (idRes && idRes.ok) {
                    entry.inlineDiffMounted = true;
                    entry.inlineDiffSkipped = false;
                    entry.lastInlineDiffHash = inlineDiffHash;
                  } else if (idSkipped) {
                    entry.inlineDiffMounted = false;
                    entry.inlineDiffSkipped = true;
                    entry.lastInlineDiffHash = inlineDiffHash;
                    if (idRes.status === 'skipped-non-host' && INLINE_DIFF_BINDING) {
                      await entry.session.send('Runtime.removeBinding', { name: INLINE_DIFF_BINDING }).catch(() => {});
                      entry.inlineDiffBindingAdded = false;
                    }
                  }
                }
              } else if (entry.inlineDiffScriptId || entry.inlineDiffMounted) {
                if (inlineDiffRemoveExpr) await entry.session.evaluate(inlineDiffRemoveExpr).catch(() => {});
                entry.inlineDiffMounted = false;
                entry.inlineDiffSkipped = false;
                entry.lastInlineDiffHash = '';
              }
              if (mascotExpr && mascotEnabled) {
                const mRes = await entry.session.evaluate(mascotExpr).catch(() => null);
                if (mRes && mRes.ok) entry.mascotMounted = true;
              } else if (!mascotEnabled && (entry.mascotScriptId || entry.mascotMounted)) {
                if (mascotRemoveExpression) await entry.session.evaluate(mascotRemoveExpression).catch(() => {});
                entry.mascotMounted = false;
              }
              if (homeStudioExpr && homeStudioEnabled) {
                const hsRes = await entry.session.evaluate(homeStudioExpr).catch(() => null);
                if (hsRes && hsRes.ok) entry.homeStudioMounted = true;
              } else if (!homeStudioEnabled && (entry.homeStudioScriptId || entry.homeStudioMounted)) {
                if (homeStudioRemoveExpression) await entry.session.evaluate(homeStudioRemoveExpression).catch(() => {});
                entry.homeStudioMounted = false;
              }
              if (chatExecVizExpr && chatExecVizEnabled) {
                if (!entry.chatExecVizMounted || !entry.chatExecVizScriptId || entry.lastChatExecVizHash !== chatExecVizHash) {
                  const evRes = await entry.session.evaluate(chatExecVizExpr).catch(() => null);
                  if (evRes && evRes.ok) {
                    entry.chatExecVizMounted = true;
                    entry.lastChatExecVizHash = evRes.codeHash || chatExecVizHash;
                  }
                }
              } else if (!chatExecVizEnabled && (entry.chatExecVizScriptId || entry.chatExecVizMounted || entry.lastChatExecVizHash)) {
                const removeVizExpr = resolveChatExecVizRemoveExpr();
                if (removeVizExpr) await entry.session.evaluate(removeVizExpr).catch(() => {});
                entry.chatExecVizMounted = false;
                entry.lastChatExecVizHash = '';
              }
              if (memoryPanelExpr && memoryPanelEnabled) {
                if (!entry.memoryPanelMounted || !entry.memoryPanelScriptId || entry.lastMemoryPanelHash !== memoryPanelHash) {
                  if (MEMORY_BINDING) {
                    await entry.session.send('Runtime.addBinding', { name: MEMORY_BINDING }).catch(() => {});
                  }
                  const mpRes = await entry.session.evaluate(memoryPanelExpr).catch(() => null);
                  if (mpRes && mpRes.ok) {
                    entry.memoryPanelMounted = true;
                    entry.lastMemoryPanelHash = mpRes.codeHash || memoryPanelHash;
                  }
                }
              } else if (!memoryPanelEnabled && (entry.memoryPanelScriptId || entry.memoryPanelMounted || entry.lastMemoryPanelHash)) {
                const removeMemExpr = resolveMemoryPanelRemoveExpr();
                if (removeMemExpr) await entry.session.evaluate(removeMemExpr).catch(() => {});
                if (MEMORY_BINDING) {
                  await entry.session.send('Runtime.removeBinding', { name: MEMORY_BINDING }).catch(() => {});
                }
                entry.memoryPanelMounted = false;
                entry.lastMemoryPanelHash = '';
              }
            }
          } else {
            const reRes = await entry.session.evaluate(expr).catch(() => null);
            entry.hostVerified = Boolean(reRes && reRes.status === 'ok');
            if (reRes && reRes.status === 'skipped-non-host') {
              if (INLINE_DIFF_BINDING) {
                await entry.session.send('Runtime.removeBinding', { name: INLINE_DIFF_BINDING }).catch(() => {});
                entry.inlineDiffBindingAdded = false;
              }
              if (MEMORY_BINDING) {
                await entry.session.send('Runtime.removeBinding', { name: MEMORY_BINDING }).catch(() => {});
              }
              entry.inlineDiffMounted = false;
              entry.inlineDiffSkipped = true;
              continue;
            }
            if (omniEnabled && omniExpr) await entry.session.evaluate(omniExpr).catch(() => {});
            if (inlineDiffExpr) {
              const idRes = await entry.session.evaluate(inlineDiffExpr).catch(() => null);
              const idSkipped = Boolean(idRes && typeof idRes.status === 'string' && idRes.status.startsWith('skipped-'));
              if (idRes && idRes.ok) {
                entry.inlineDiffMounted = true;
                entry.inlineDiffSkipped = false;
                entry.lastInlineDiffHash = inlineDiffHash;
              } else if (idSkipped) {
                entry.inlineDiffMounted = false;
                entry.inlineDiffSkipped = true;
                entry.lastInlineDiffHash = inlineDiffHash;
                if (idRes.status === 'skipped-non-host' && INLINE_DIFF_BINDING) {
                  await entry.session.send('Runtime.removeBinding', { name: INLINE_DIFF_BINDING }).catch(() => {});
                  entry.inlineDiffBindingAdded = false;
                }
              }
            } else if (entry.inlineDiffScriptId || entry.inlineDiffMounted) {
              if (inlineDiffRemoveExpr) await entry.session.evaluate(inlineDiffRemoveExpr).catch(() => {});
              entry.inlineDiffMounted = false;
              entry.inlineDiffSkipped = false;
              entry.lastInlineDiffHash = '';
            }
            if (mascotExpr && mascotEnabled) {
              const mRes = await entry.session.evaluate(mascotExpr).catch(() => null);
              if (mRes && mRes.ok) entry.mascotMounted = true;
            } else if (!mascotEnabled && (entry.mascotScriptId || entry.mascotMounted)) {
              if (mascotRemoveExpression) await entry.session.evaluate(mascotRemoveExpression).catch(() => {});
              entry.mascotMounted = false;
            }
            if (homeStudioExpr && homeStudioEnabled) {
              const hsRes = await entry.session.evaluate(homeStudioExpr).catch(() => null);
              if (hsRes && hsRes.ok) entry.homeStudioMounted = true;
            } else if (!homeStudioEnabled && (entry.homeStudioScriptId || entry.homeStudioMounted)) {
              if (homeStudioRemoveExpression) await entry.session.evaluate(homeStudioRemoveExpression).catch(() => {});
              entry.homeStudioMounted = false;
            }
            if (chatExecVizExpr && chatExecVizEnabled) {
              const evRes = await entry.session.evaluate(chatExecVizExpr).catch(() => null);
              if (evRes && evRes.ok) {
                entry.chatExecVizMounted = true;
                entry.lastChatExecVizHash = evRes.codeHash || chatExecVizHash;
              }
            } else if (!chatExecVizEnabled && (entry.chatExecVizScriptId || entry.chatExecVizMounted || entry.lastChatExecVizHash)) {
              const removeVizExpr = resolveChatExecVizRemoveExpr();
              if (removeVizExpr) await entry.session.evaluate(removeVizExpr).catch(() => {});
              entry.chatExecVizMounted = false;
              entry.lastChatExecVizHash = '';
            }
            if (memoryPanelExpr && memoryPanelEnabled) {
              if (MEMORY_BINDING) {
                await entry.session.send('Runtime.addBinding', { name: MEMORY_BINDING }).catch(() => {});
              }
              const mpRes = await entry.session.evaluate(memoryPanelExpr).catch(() => null);
              if (mpRes && mpRes.ok) {
                entry.memoryPanelMounted = true;
                entry.lastMemoryPanelHash = mpRes.codeHash || memoryPanelHash;
              }
            } else if (!memoryPanelEnabled && (entry.memoryPanelScriptId || entry.memoryPanelMounted || entry.lastMemoryPanelHash)) {
              const removeMemExpr = resolveMemoryPanelRemoveExpr();
              if (removeMemExpr) await entry.session.evaluate(removeMemExpr).catch(() => {});
              entry.memoryPanelMounted = false;
              entry.lastMemoryPanelHash = '';
            }
          }
        }
        if (entry.scriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }).catch(() => {});
        }
        const addRes = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: expr }).catch(() => null);
        entry.scriptId = addRes && addRes.identifier ? addRes.identifier : null;
        if (entry.omniScriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId }).catch(() => {});
          entry.omniScriptId = null;
        }
        if (omniEnabled && omniExpr) {
          const omniAdd = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: omniExpr }).catch(() => null);
          entry.omniScriptId = omniAdd && omniAdd.identifier ? omniAdd.identifier : null;
        }
        if (entry.inlineDiffScriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId }).catch(() => {});
          entry.inlineDiffScriptId = null;
        }
        if (inlineDiffExpr) {
          const idAdd = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: inlineDiffExpr }).catch(() => null);
          entry.inlineDiffScriptId = idAdd && idAdd.identifier ? idAdd.identifier : null;
          if (entry.inlineDiffScriptId) entry.lastInlineDiffHash = inlineDiffHash;
        }
        if (entry.mascotScriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.mascotScriptId }).catch(() => {});
          entry.mascotScriptId = null;
        }
        if (mascotExpr && mascotEnabled) {
          const mAdd = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: mascotExpr }).catch(() => null);
          entry.mascotScriptId = mAdd && mAdd.identifier ? mAdd.identifier : null;
        }
        if (entry.homeStudioScriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId }).catch(() => {});
          entry.homeStudioScriptId = null;
        }
        if (homeStudioExpr && homeStudioEnabled) {
          const hsAdd = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: homeStudioExpr }).catch(() => null);
          entry.homeStudioScriptId = hsAdd && hsAdd.identifier ? hsAdd.identifier : null;
        }
        if (entry.chatExecVizScriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.chatExecVizScriptId }).catch(() => {});
          entry.chatExecVizScriptId = null;
        }
        if (chatExecVizExpr && chatExecVizEnabled) {
          const evAdd = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: chatExecVizExpr }).catch(() => null);
          entry.chatExecVizScriptId = evAdd && evAdd.identifier ? evAdd.identifier : null;
          if (entry.chatExecVizScriptId) entry.lastChatExecVizScriptHash = chatExecVizHash;
        } else {
          entry.lastChatExecVizScriptHash = '';
        }
        if (entry.memoryPanelScriptId) {
          await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.memoryPanelScriptId }).catch(() => {});
          entry.memoryPanelScriptId = null;
        }
        if (memoryPanelExpr && memoryPanelEnabled) {
          const mpAdd = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source: memoryPanelExpr }).catch(() => null);
          entry.memoryPanelScriptId = mpAdd && mpAdd.identifier ? mpAdd.identifier : null;
          if (entry.memoryPanelScriptId) entry.lastMemoryPanelScriptHash = memoryPanelHash;
        } else {
          entry.lastMemoryPanelScriptHash = '';
        }
      } catch {}
    }
  };
}

async function injectOnce() {
  const port = readPort();
  if (!port) {
    throw new Error(`DevToolsActivePort not found (Antigravity may not be running): ${PORT_FILE}`);
  }
  let pages;
  try {
    pages = await listPages(port);
  } catch {
    throw new Error(`Port ${port} did not respond: confirm Antigravity is running`);
  }
  const targets = pages.filter(isEligibleTarget);
  if (targets.length === 0) throw new Error('No eligible Antigravity window found');

  log(`[+] CDP port ${port}, found ${targets.length} window(s)`);
  const cfgNow = typeof readConfig === 'function' ? readConfig() : {};
  const omniEnabled = cfgNow?.omniModule !== 'off';
  const expr = buildInjectExpression();
  const omniExpr = omniEnabled && typeof buildOmniClientExpression === 'function' ? buildOmniClientExpression(null) : '';
  const inlineDiffExpr =
    typeof buildInlineDiffInjectExpression === 'function'
      ? buildInlineDiffInjectExpression(cfgNow)
      : '';
  const settingsExpr =
    typeof buildSettingsChannelExpression === 'function'
      ? buildSettingsChannelExpression(cfgNow, CHANNEL_CACHE_OPTS)
      : '';
  const mascotEnabled =
    typeof shouldEnableMascot === 'function' ? shouldEnableMascot(cfgNow) : cfgNow?.mascot !== 'off';
  const mascotExpr =
    mascotEnabled && typeof buildMascotChannelExpression === 'function'
      ? buildMascotChannelExpression(cfgNow, CHANNEL_CACHE_OPTS)
      : '';
  const homeStudioEnabled =
    typeof shouldEnableHomeStudio === 'function' ? shouldEnableHomeStudio(cfgNow) : cfgNow?.homeLayout === 'studio';
  const homeStudioExpr =
    homeStudioEnabled && typeof buildHomeStudioChannelExpression === 'function'
      ? buildHomeStudioChannelExpression(cfgNow, CHANNEL_CACHE_OPTS)
      : '';
  const mdReaderExpr =
    typeof buildMdReaderChannelExpression === 'function'
      ? buildMdReaderChannelExpression(null, CHANNEL_CACHE_OPTS)
      : '';
  const chatExecVizEnabled = cfgNow?.execVizModule !== 'off' && cfgNow?.execVizModule !== false;
  const chatExecVizExpr =
    chatExecVizEnabled && typeof buildChatExecVizChannelExpression === 'function'
      ? buildChatExecVizChannelExpression(cfgNow, CHANNEL_CACHE_OPTS)
      : '';
  const memoryPanelEnabled = cfgNow?.memoryPanel !== 'off' && cfgNow?.memoryPanel !== false;
  const memoryPanelExpr =
    memoryPanelEnabled && typeof buildMemoryPanelChannelExpression === 'function'
      ? buildMemoryPanelChannelExpression(cfgNow, CHANNEL_CACHE_OPTS)
      : '';

  for (const page of targets) {
    let session = null;
    try {
      session = await CdpSession.connect(page.webSocketDebuggerUrl);
      const res = await session.evaluate(expr);
      if (settingsExpr) {
        await session.evaluate(settingsExpr).catch(() => {});
      }
      if (mdReaderExpr) {
        await session.evaluate(mdReaderExpr).catch(() => {});
      }
      if (mascotExpr) {
        await session.evaluate(mascotExpr).catch(() => {});
      } else if (!mascotEnabled && MASCOT_REMOVE_EXPRESSION) {
        await session.evaluate(MASCOT_REMOVE_EXPRESSION).catch(() => {});
      }
      if (homeStudioExpr) {
        await session.evaluate(homeStudioExpr).catch(() => {});
      } else if (!homeStudioEnabled && HOME_STUDIO_REMOVE_EXPRESSION) {
        await session.evaluate(HOME_STUDIO_REMOVE_EXPRESSION).catch(() => {});
      }
      if (omniExpr) {
        await session.evaluate(omniExpr).catch(() => {});
      }
      if (inlineDiffExpr) {
        await session.evaluate(inlineDiffExpr).catch(() => {});
      }
      if (chatExecVizExpr && chatExecVizEnabled) {
        await session.evaluate(chatExecVizExpr).catch(() => {});
      } else if (!chatExecVizEnabled && CHAT_EXEC_VIZ_REMOVE_EXPRESSION) {
        await session.evaluate(CHAT_EXEC_VIZ_REMOVE_EXPRESSION).catch(() => {});
      }
      if (memoryPanelExpr && memoryPanelEnabled) {
        await session.evaluate(memoryPanelExpr).catch(() => {});
      } else if (!memoryPanelEnabled && MEMORY_PANEL_REMOVE_EXPRESSION) {
        await session.evaluate(MEMORY_PANEL_REMOVE_EXPRESSION).catch(() => {});
      }
      log(`[✓] ${shortTitle(page)} (obsidian-prism ${res.version} · status: ${res.status})`);
    } catch (err) {
      log(`[!] Skipped window ${shortTitle(page)}: ${err.message}`);
    } finally {
      if (session) session.close();
    }
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  try {
    const pid =
      typeof readPidFromLockFile === 'function'
        ? readPidFromLockFile(PID_FILE)
        : parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
    if (pid && pid !== process.pid && isAlive(pid)) {
      const isDaemon = typeof isExpectedDaemonProcess === 'function' ? isExpectedDaemonProcess(pid) : true;
      if (isDaemon) {
        console.error(`[!] Watcher already running (PID ${pid}). Run remove.js before restarting.`);
        process.exit(1);
      }
    }
  } catch {}
  fs.writeFileSync(PID_FILE, String(process.pid));
  const release = () => {
    try {
      if (readPidFromLockFile(PID_FILE) === process.pid) {
        fs.unlinkSync(PID_FILE);
      }
    } catch {}
  };
  process.on('exit', release);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
    process.on(sig, () => process.exit(0));
  }
}

async function watch() {
  acquireLock();
  try {
    fs.writeFileSync(LOG_FILE, '', { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(LOG_FILE, 0o600); } catch {}
  } catch {}
  log(`[*] Obsidian Prism watch mode started (PID ${process.pid})`);

  const attached = new Map();
  let omniServer = null;
  try {
    const omniMod = await import('./vendor/omni-viewer/omni-server.mjs');
    if (omniMod && typeof omniMod.OmniServer === 'function') {
      omniServer = new omniMod.OmniServer({ rootDir: __dirname });
      await omniServer.start();
      process.on('exit', () => {
        try {
          void omniServer.stop();
        } catch {}
      });
    }
  } catch (err) {
    log(`[!] OmniServer skipped: ${err.message}`);
  }

  const initCfg = readConfig();
  let expr = buildInjectExpression();
  let omniExpr =
    initCfg?.omniModule !== 'off' && typeof buildOmniClientExpression === 'function'
      ? buildOmniClientExpression(omniServer ? omniServer.getServerInfo() : null)
      : '';
  let activeBuildInlineDiffExpression = buildInlineDiffInjectExpression;
  let activeInlineDiffRemoveExpression = INLINE_DIFF_REMOVE_EXPRESSION || FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION;
  let activeBuildChatExecVizExpression = buildChatExecVizChannelExpression;
  let activeChatExecVizRemoveExpression = CHAT_EXEC_VIZ_REMOVE_EXPRESSION;
  let activeBuildMemoryPanelExpression = buildMemoryPanelChannelExpression;
  let activeMemoryPanelRemoveExpression = MEMORY_PANEL_REMOVE_EXPRESSION;
  let inlineDiffExpr =
    typeof activeBuildInlineDiffExpression === 'function'
      ? activeBuildInlineDiffExpression(initCfg)
      : '';

  let _lazyReadSafeInlineDiff = null;
  async function loadReadSafeInlineDiff() {
    if (typeof _lazyReadSafeInlineDiff === 'function') return _lazyReadSafeInlineDiff;
    try {
      const daemonMod = await import('./sidecars/daemon/main.mjs');
      if (typeof daemonMod?.readSafeInlineDiff === 'function') {
        _lazyReadSafeInlineDiff = daemonMod.readSafeInlineDiff;
        return _lazyReadSafeInlineDiff;
      }
    } catch {}
    return null;
  }

  let selfConfigWriteUntil = 0;

  function isTrustedMainFrameContext(entry, executionContextId) {
    if (!entry || typeof executionContextId !== 'number') return false;
    if (!entry.hasFrameTree || !entry.mainFrameId || !entry.contextFrames || !entry.contextFrames.has(executionContextId)) {
      return false;
    }
    const meta = entry.contextFrames.get(executionContextId);
    if (!meta || !meta.isDefault || (meta.type && meta.type !== 'default')) return false;
    if (!meta.frameId || meta.frameId !== entry.mainFrameId) return false;
    return true;
  }

  const broadcastFastConfigRefresh = createFastConfigRefreshBroadcaster({
    attached,
    readConfig,
    buildInjectExpression,
    buildConfigRefreshExpression,
    buildOmniClientExpression,
    getInlineDiffHooks: () => ({
      buildExpression: activeBuildInlineDiffExpression,
      removeExpression: activeInlineDiffRemoveExpression,
    }),
    shouldEnableMascot,
    buildMascotChannelExpression: (cfg) => buildMascotChannelExpression(cfg, CHANNEL_CACHE_OPTS),
    mascotRemoveExpression: MASCOT_REMOVE_EXPRESSION,
    shouldEnableHomeStudio,
    buildHomeStudioChannelExpression: (cfg) => buildHomeStudioChannelExpression(cfg, CHANNEL_CACHE_OPTS),
    homeStudioRemoveExpression: HOME_STUDIO_REMOVE_EXPRESSION,
    buildChatExecVizChannelExpression: (cfg) =>
      typeof activeBuildChatExecVizExpression === 'function'
        ? activeBuildChatExecVizExpression(cfg, CHANNEL_CACHE_OPTS)
        : '',
    chatExecVizRemoveExpression: () => activeChatExecVizRemoveExpression,
    buildMemoryPanelChannelExpression: (cfg) =>
      typeof activeBuildMemoryPanelExpression === 'function'
        ? activeBuildMemoryPanelExpression(cfg, CHANNEL_CACHE_OPTS)
        : '',
    memoryPanelRemoveExpression: () => activeMemoryPanelRemoveExpression,
    getOmniServerInfo: () => (omniServer ? omniServer.getServerInfo() : null),
    onExpressionsUpdated: (next) => {
      expr = next.expr;
      omniExpr = next.omniExpr;
      inlineDiffExpr = next.inlineDiffExpr;
    },
  });

  async function apply(entry) {
    if (entry.scriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId })
        .catch(() => {});
      entry.scriptId = null;
    }
    const { identifier } = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', {
      source: expr,
    });
    entry.scriptId = identifier;
    const res = await entry.session.evaluate(expr);
    entry.hostVerified = Boolean(res && res.status === 'ok');
    if (res && res.status === 'skipped-non-host') {
      for (const key of ['scriptId', 'omniScriptId', 'inlineDiffScriptId', 'mascotScriptId', 'homeStudioScriptId', 'chatExecVizScriptId', 'memoryPanelScriptId']) {
        if (entry[key]) {
          await entry.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry[key] })
            .catch(() => {});
          entry[key] = null;
        }
      }
      if (INLINE_DIFF_BINDING) {
        await entry.session.send('Runtime.removeBinding', { name: INLINE_DIFF_BINDING }).catch(() => {});
        entry.inlineDiffBindingAdded = false;
      }
      if (MEMORY_BINDING) {
        await entry.session.send('Runtime.removeBinding', { name: MEMORY_BINDING }).catch(() => {});
      }
      entry.inlineDiffMounted = false;
      entry.inlineDiffSkipped = true;
      entry.lastInlineDiffHash = '';
      entry.chatExecVizMounted = false;
      entry.lastChatExecVizHash = '';
      entry.lastChatExecVizScriptHash = '';
      entry.memoryPanelMounted = false;
      entry.lastMemoryPanelHash = '';
      entry.lastMemoryPanelScriptHash = '';
      return res;
    }

    const cfgNow = readConfig();
    const omniEnabled = cfgNow?.omniModule !== 'off';
    if (entry.omniScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.omniScriptId })
        .catch(() => {});
      entry.omniScriptId = null;
    }
    if (omniEnabled && omniExpr) {
      const omniAdd = await entry.session
        .send('Page.addScriptToEvaluateOnNewDocument', { source: omniExpr })
        .catch(() => null);
      if (omniAdd && omniAdd.identifier) entry.omniScriptId = omniAdd.identifier;
      await entry.session.evaluate(omniExpr).catch(() => {});
    }

    const hadInlineDiff = Boolean(entry.inlineDiffScriptId || entry.inlineDiffMounted);
    if (entry.inlineDiffScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.inlineDiffScriptId })
        .catch(() => {});
      entry.inlineDiffScriptId = null;
    }
    if (inlineDiffExpr) {
      if (INLINE_DIFF_BINDING) {
        await entry.session.send('Runtime.addBinding', { name: INLINE_DIFF_BINDING }).catch(() => {});
        entry.inlineDiffBindingAdded = true;
      }
      const idAdd = await entry.session
        .send('Page.addScriptToEvaluateOnNewDocument', { source: inlineDiffExpr })
        .catch(() => null);
      if (idAdd && idAdd.identifier) entry.inlineDiffScriptId = idAdd.identifier;
      const idRes = await entry.session.evaluate(inlineDiffExpr).catch(() => null);
      const idHash = resolveExprHash(inlineDiffExpr);
      const idSkipped = Boolean(idRes && typeof idRes.status === 'string' && idRes.status.startsWith('skipped-'));
      if (idRes && idRes.ok) {
        entry.inlineDiffMounted = true;
        entry.inlineDiffSkipped = false;
        entry.lastInlineDiffHash = idHash;
      } else if (idSkipped) {
        entry.inlineDiffMounted = false;
        entry.inlineDiffSkipped = true;
        entry.lastInlineDiffHash = idHash;
        if (idRes.status === 'skipped-non-host' && INLINE_DIFF_BINDING) {
          await entry.session.send('Runtime.removeBinding', { name: INLINE_DIFF_BINDING }).catch(() => {});
          entry.inlineDiffBindingAdded = false;
        }
      } else {
        entry.inlineDiffMounted = false;
        entry.inlineDiffSkipped = false;
        entry.lastInlineDiffHash = '';
      }
    } else {
      if (hadInlineDiff && activeInlineDiffRemoveExpression) {
        await entry.session.evaluate(activeInlineDiffRemoveExpression).catch(() => {});
      }
      entry.inlineDiffMounted = false;
      entry.inlineDiffSkipped = false;
      entry.lastInlineDiffHash = '';
    }

    const hadMascot = Boolean(entry.mascotScriptId || entry.mascotMounted);
    const mascotEnabledNow = typeof shouldEnableMascot === 'function' ? shouldEnableMascot(cfgNow) : cfgNow?.mascot !== 'off';
    const mascotExprNow =
      mascotEnabledNow && typeof buildMascotChannelExpression === 'function'
        ? buildMascotChannelExpression(cfgNow, CHANNEL_CACHE_OPTS)
        : '';
    if (entry.mascotScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.mascotScriptId })
        .catch(() => {});
      entry.mascotScriptId = null;
    }
    if (mascotExprNow) {
      const mAdd = await entry.session
        .send('Page.addScriptToEvaluateOnNewDocument', { source: mascotExprNow })
        .catch(() => null);
      if (mAdd && mAdd.identifier) entry.mascotScriptId = mAdd.identifier;
      const mEval = await entry.session.evaluate(mascotExprNow).catch(() => null);
      if (mEval && mEval.ok) entry.mascotMounted = true;
    } else if (!mascotEnabledNow && hadMascot && MASCOT_REMOVE_EXPRESSION) {
      await entry.session.evaluate(MASCOT_REMOVE_EXPRESSION).catch(() => {});
      entry.mascotMounted = false;
    }

    const hadHomeStudio = Boolean(entry.homeStudioScriptId || entry.homeStudioMounted);
    const homeStudioEnabledNow =
      typeof shouldEnableHomeStudio === 'function' ? shouldEnableHomeStudio(cfgNow) : cfgNow?.homeLayout === 'studio';
    const homeStudioExprNow =
      homeStudioEnabledNow && typeof buildHomeStudioChannelExpression === 'function'
        ? buildHomeStudioChannelExpression(cfgNow, CHANNEL_CACHE_OPTS)
        : '';
    if (entry.homeStudioScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.homeStudioScriptId })
        .catch(() => {});
      entry.homeStudioScriptId = null;
    }
    if (homeStudioExprNow) {
      const hsAdd = await entry.session
        .send('Page.addScriptToEvaluateOnNewDocument', { source: homeStudioExprNow })
        .catch(() => null);
      if (hsAdd && hsAdd.identifier) entry.homeStudioScriptId = hsAdd.identifier;
      const hsEval = await entry.session.evaluate(homeStudioExprNow).catch(() => null);
      if (hsEval && hsEval.ok) entry.homeStudioMounted = true;
    } else if (!homeStudioEnabledNow && hadHomeStudio && HOME_STUDIO_REMOVE_EXPRESSION) {
      await entry.session.evaluate(HOME_STUDIO_REMOVE_EXPRESSION).catch(() => {});
      entry.homeStudioMounted = false;
    }

    const hadChatExecViz = Boolean(entry.chatExecVizScriptId || entry.chatExecVizMounted || entry.lastChatExecVizHash);
    const chatExecVizEnabledNow = cfgNow?.execVizModule !== 'off' && cfgNow?.execVizModule !== false;
    const chatExecVizExprNow =
      chatExecVizEnabledNow && typeof activeBuildChatExecVizExpression === 'function'
        ? activeBuildChatExecVizExpression(cfgNow, CHANNEL_CACHE_OPTS)
        : '';
    const chatExecVizHashNow = resolveExprHash(chatExecVizExprNow);
    if (entry.chatExecVizScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.chatExecVizScriptId })
        .catch(() => {});
      entry.chatExecVizScriptId = null;
    }
    if (chatExecVizExprNow) {
      const evAdd = await entry.session
        .send('Page.addScriptToEvaluateOnNewDocument', { source: chatExecVizExprNow })
        .catch(() => null);
      if (evAdd && evAdd.identifier) {
        entry.chatExecVizScriptId = evAdd.identifier;
        entry.lastChatExecVizScriptHash = chatExecVizHashNow;
      }
      const evEval = await entry.session.evaluate(chatExecVizExprNow).catch(() => null);
      if (evEval && evEval.ok) {
        entry.chatExecVizMounted = true;
        entry.lastChatExecVizHash = evEval.codeHash || chatExecVizHashNow;
      }
    } else if (!chatExecVizEnabledNow && hadChatExecViz && activeChatExecVizRemoveExpression) {
      await entry.session.evaluate(activeChatExecVizRemoveExpression).catch(() => {});
      entry.chatExecVizMounted = false;
      entry.lastChatExecVizHash = '';
      entry.lastChatExecVizScriptHash = '';
    }

    const hadMemoryPanel = Boolean(entry.memoryPanelScriptId || entry.memoryPanelMounted || entry.lastMemoryPanelHash);
    const memoryPanelEnabledNow = cfgNow?.memoryPanel !== 'off' && cfgNow?.memoryPanel !== false;
    const memoryPanelExprNow =
      memoryPanelEnabledNow && typeof activeBuildMemoryPanelExpression === 'function'
        ? activeBuildMemoryPanelExpression(cfgNow, CHANNEL_CACHE_OPTS)
        : '';
    const memoryPanelHashNow = resolveExprHash(memoryPanelExprNow);
    if (entry.memoryPanelScriptId) {
      await entry.session
        .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.memoryPanelScriptId })
        .catch(() => {});
      entry.memoryPanelScriptId = null;
    }
    if (memoryPanelExprNow) {
      if (MEMORY_BINDING) {
        await entry.session.send('Runtime.addBinding', { name: MEMORY_BINDING }).catch(() => {});
      }
      const mpAdd = await entry.session
        .send('Page.addScriptToEvaluateOnNewDocument', { source: memoryPanelExprNow })
        .catch(() => null);
      if (mpAdd && mpAdd.identifier) {
        entry.memoryPanelScriptId = mpAdd.identifier;
        entry.lastMemoryPanelScriptHash = memoryPanelHashNow;
      }
      const mpEval = await entry.session.evaluate(memoryPanelExprNow).catch(() => null);
      if (mpEval && mpEval.ok) {
        entry.memoryPanelMounted = true;
        entry.lastMemoryPanelHash = mpEval.codeHash || memoryPanelHashNow;
      }
    } else if (!memoryPanelEnabledNow && hadMemoryPanel && activeMemoryPanelRemoveExpression) {
      await entry.session.evaluate(activeMemoryPanelRemoveExpression).catch(() => {});
      if (MEMORY_BINDING) {
        await entry.session.send('Runtime.removeBinding', { name: MEMORY_BINDING }).catch(() => {});
      }
      entry.memoryPanelMounted = false;
      entry.lastMemoryPanelHash = '';
      entry.lastMemoryPanelScriptHash = '';
    }

    return res;
  }

  async function attach(page) {
    if (!isEligibleTarget(page)) return;
    attached.set(page.id, null);
    try {
      const session = await CdpSession.connect(page.webSocketDebuggerUrl);
      const entry = {
        session,
        scriptId: null,
        omniScriptId: null,
        inlineDiffScriptId: null,
        inlineDiffBindingAdded: false,
        inlineDiffMounted: false,
        inlineDiffSkipped: false,
        lastInlineDiffHash: '',
        mascotScriptId: null,
        mascotMounted: false,
        homeStudioScriptId: null,
        homeStudioMounted: false,
        chatExecVizScriptId: null,
        chatExecVizMounted: false,
        lastChatExecVizHash: '',
        lastChatExecVizScriptHash: '',
        memoryPanelScriptId: null,
        memoryPanelMounted: false,
        lastMemoryPanelHash: '',
        lastMemoryPanelScriptHash: '',
        docGen: 0,
        mainFrameId: null,
        hasFrameTree: false,
        hostVerified: false,
        contextFrames: new Map(),
        pendingAckEpoch: 0,
      };
      attached.set(page.id, entry);
      session.onClose = () => {
        attached.delete(page.id);
        log(`[-] Window closed: ${shortTitle(page)}`);
      };
      session.on('Runtime.executionContextCreated', (params) => {
        const ctx = params?.context;
        if (!ctx || typeof ctx.id !== 'number') return;
        const aux = ctx.auxData && typeof ctx.auxData === 'object' ? ctx.auxData : {};
        entry.contextFrames.set(ctx.id, {
          frameId: typeof aux.frameId === 'string' ? aux.frameId : '',
          isDefault: aux.isDefault === true,
          type: typeof aux.type === 'string' ? aux.type : 'default',
          docGen: entry.docGen,
        });
      });
      session.on('Runtime.executionContextDestroyed', (params) => {
        if (typeof params?.executionContextId === 'number') entry.contextFrames.delete(params.executionContextId);
      });
      session.on('Runtime.executionContextsCleared', () => {
        entry.contextFrames.clear();
        entry.docGen += 1;
        entry.pendingAckEpoch = 0;
        entry.hostVerified = false;
        entry.inlineDiffSkipped = false;
      });
      session.on('Page.frameNavigated', (params) => {
        const frame = params?.frame;
        if (frame && !frame.parentId && typeof frame.id === 'string' && frame.id) {
          entry.mainFrameId = frame.id;
          entry.hasFrameTree = true;
          entry.docGen += 1;
          entry.pendingAckEpoch = 0;
          entry.hostVerified = false;
          entry.inlineDiffSkipped = false;
        }
      });
      await session.send('Page.enable');
      const ft = await session.send('Page.getFrameTree', {}, 2000).catch(() => null);
      const topFrameId = ft?.frameTree?.frame?.id;
      if (typeof topFrameId === 'string' && topFrameId) {
        entry.mainFrameId = topFrameId;
        entry.hasFrameTree = true;
      }
      session.on('Runtime.bindingCalled', async ({ name, payload, executionContextId }) => {
        if (!isTrustedMainFrameContext(entry, executionContextId)) return;
        if (name === OMNI_BINDING && omniServer) {
          if (typeof payload !== 'string' || payload.length > 65536) return;
          let parsed;
          try {
            parsed = JSON.parse(payload);
          } catch {
            return;
          }
          const reqId = parsed && Number.isSafeInteger(parsed.id) ? parsed.id : null;
          if (reqId === null) return;
          const action = typeof parsed.action === 'string' ? parsed.action : '';
          const mergedParams = {
            ...parsed,
            ...(parsed.params && typeof parsed.params === 'object' ? parsed.params : {}),
            ...(parsed.input && typeof parsed.input === 'object' ? parsed.input : {}),
            ...(parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : {}),
          };
          let result;
          try {
            result = await omniServer.handleRpcAction(action, mergedParams);
          } catch (err) {
            result = { ok: false, error: sanitizeSecretText(err && err.message ? err.message : err) };
          }
          if (!session.closed) {
            const safeId = Number(reqId) | 0;
            const jsonRes = serializeJsonForEval(result);
            const resolveExpr = `(() => { const r = ${jsonRes}; const b = window.__agPrismOmniBridge; if (b && typeof b.resolve === 'function') b.resolve(${safeId}, r); if (typeof window.__agPrismOmniResolve === 'function' && (!b || window.__agPrismOmniResolve !== b.resolve)) window.__agPrismOmniResolve(${safeId}, r); })()`;
            const evalParams = { expression: resolveExpr, returnByValue: true };
            if (executionContextId) evalParams.contextId = executionContextId;
            await session.send('Runtime.evaluate', evalParams).catch(() => {});
          }
          return;
        }
        if (name === INLINE_DIFF_BINDING) {
          const context = typeof executionContextId === 'number' ? entry.contextFrames?.get(executionContextId) : undefined;
          const expectedDocGen = entry.docGen;
          const isCurrentContext = () =>
            !session.closed &&
            entry.hostVerified === true &&
            isTrustedMainFrameContext(entry, executionContextId) &&
            Boolean(context) &&
            entry.contextFrames.get(executionContextId) === context &&
            entry.docGen === expectedDocGen &&
            context.docGen === entry.docGen;
          if (!isCurrentContext()) return;
          if (typeof payload !== 'string') return;
          if (payload.length > INLINE_DIFF_MAX_PAYLOAD_BYTES) return;
          if (Buffer.byteLength(payload, 'utf8') > INLINE_DIFF_MAX_PAYLOAD_BYTES) return;
          let parsed;
          try {
            parsed = JSON.parse(payload);
          } catch {
            return;
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
          if (!Number.isSafeInteger(parsed.id) || parsed.id < 0) return;
          if (parsed.action !== 'readInlineDiff') return;
          if (typeof parsed.uri !== 'string' || parsed.uri.length > INLINE_DIFF_MAX_URI_LENGTH) return;
          const reqId = serializeJsonForEval(Math.trunc(Number(parsed.id)));
          const hints =
            parsed.hints && typeof parsed.hints === 'object' && !Array.isArray(parsed.hints)
              ? {
                  additions: Number.isSafeInteger(parsed.hints.additions) && parsed.hints.additions >= 0 ? parsed.hints.additions : 0,
                  deletions: Number.isSafeInteger(parsed.hints.deletions) && parsed.hints.deletions >= 0 ? parsed.hints.deletions : 0,
                }
              : undefined;
          let resp;
          try {
            const reader = await loadReadSafeInlineDiff();
            resp = reader ? await reader(parsed.uri, hints ? { hints } : {}) : { ok: false, error: 'unavailable' };
          } catch {
            resp = { ok: false, error: 'internal_error' };
          }
          if (isCurrentContext()) {
            const resolveExpr = `window.__agPrismInlineDiffResolve?.(${reqId}, ${serializeJsonForEval(resp)})`;
            await session
              .send('Runtime.evaluate', {
                expression: resolveExpr,
                contextId: executionContextId,
                returnByValue: true,
              })
              .catch(() => {});
          }
          return;
        }
        if (name === MEMORY_BINDING) {
          const context = typeof executionContextId === 'number' ? entry.contextFrames?.get(executionContextId) : undefined;
          const expectedDocGen = entry.docGen;
          const isCurrentMemoryContext = () =>
            !session.closed &&
            entry.hostVerified === true &&
            readConfig().memoryPanel !== 'off' &&
            isTrustedMainFrameContext(entry, executionContextId) &&
            typeof executionContextId === 'number' &&
            executionContextId > 0 &&
            Boolean(context) &&
            entry.contextFrames.get(executionContextId) === context &&
            entry.docGen === expectedDocGen &&
            context.docGen === entry.docGen;
          if (!isCurrentMemoryContext()) return;
          if (typeof payload !== 'string') return;
          if (payload.length > MEMORY_BRIDGE_MAX_PAYLOAD_BYTES || Buffer.byteLength(payload, 'utf8') > MEMORY_BRIDGE_MAX_PAYLOAD_BYTES) {
            return;
          }
          let parsed;
          try {
            parsed = JSON.parse(payload);
          } catch {
            return;
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
          if (!Number.isSafeInteger(parsed.id) || parsed.id < 0) return;
          const safeId = Math.trunc(Number(parsed.id));
          let res;
          try {
            res = await handleMemoryBridgeCall(parsed);
          } catch (err) {
            res = {
              ok: false,
              status: 500,
              data: null,
              error: 'Memory bridge internal error',
            };
          }
          if (isCurrentMemoryContext()) {
            const resolveExpr = `window.__agPrismMemoryResolve?.(${safeId}, ${serializeJsonForEval(res)})`;
            await session
              .send('Runtime.evaluate', {
                expression: resolveExpr,
                contextId: executionContextId,
                returnByValue: true,
              })
              .catch(() => {});
          }
          return;
        }
        if (name !== SETTING_BINDING && name !== LEGACY_SETTING_BINDING) return;
        try {
          const parsed = JSON.parse(payload);
          if (parsed && parsed.action === 'request-settings-panel') {
            if (typeof buildSettingsChannelExpression === 'function') {
              const sExpr = buildSettingsChannelExpression(null, CHANNEL_CACHE_OPTS);
              if (sExpr) {
                const evalParams = { expression: sExpr, returnByValue: true };
                if (typeof executionContextId === 'number' && executionContextId > 0) evalParams.contextId = executionContextId;
                await entry.session.send('Runtime.evaluate', evalParams).catch(() => {});
              }
            }
            return;
          }
          if (parsed && (parsed.action === 'request-home-studio-panel' || parsed.action === 'request-home-studio')) {
            if (typeof buildHomeStudioChannelExpression === 'function') {
              const hsExpr = buildHomeStudioChannelExpression(readConfig(), CHANNEL_CACHE_OPTS);
              if (hsExpr) {
                const evalParams = { expression: hsExpr, returnByValue: true };
                if (typeof executionContextId === 'number' && executionContextId > 0) evalParams.contextId = executionContextId;
                await entry.session.send('Runtime.evaluate', evalParams).catch(() => {});
              }
            }
            return;
          }
          if (parsed && parsed.action === 'request-md-reader') {
            if (typeof buildMdReaderChannelExpression === 'function') {
              const mrExpr = buildMdReaderChannelExpression(null, CHANNEL_CACHE_OPTS);
              if (mrExpr) {
                const evalParams = { expression: mrExpr, returnByValue: true };
                if (typeof executionContextId === 'number' && executionContextId > 0) evalParams.contextId = executionContextId;
                await entry.session.send('Runtime.evaluate', evalParams).catch(() => {});
              }
            }
            return;
          }
          let changed = false;
          if (parsed && parsed.action === 'patch-batch' && parsed.entries && typeof parsed.entries === 'object') {
            selfConfigWriteUntil = Date.now() + 650;
            if (updateConfigBatch(parsed.entries)) {
              changed = true;
              log(`[⚙] Batch settings saved: ${Object.keys(parsed.entries).join(', ')}`);
            }
          } else if (parsed) {
            selfConfigWriteUntil = Date.now() + 650;
            if (updateConfigSetting(parsed.key, parsed.value)) {
              changed = true;
              log(`[⚙] Setting saved: ${parsed.key} = ${JSON.stringify(parsed.value)}`);
            }
          }
          if (changed) {
            if (parsed && Number.isSafeInteger(parsed.clientEpoch) && parsed.clientEpoch > 0) {
              entry.pendingAckEpoch = parsed.clientEpoch;
            }
            await broadcastFastConfigRefresh();
          }
        } catch {}
      });
      await session.send('Runtime.enable');
      await session.send('Runtime.addBinding', { name: SETTING_BINDING });
      await session.send('Runtime.addBinding', { name: LEGACY_SETTING_BINDING }).catch(() => {});
      if (OMNI_BINDING) {
        await session.send('Runtime.addBinding', { name: OMNI_BINDING }).catch(() => {});
      }
      if (INLINE_DIFF_BINDING) {
        await session.send('Runtime.addBinding', { name: INLINE_DIFF_BINDING }).catch(() => {});
        entry.inlineDiffBindingAdded = true;
      }
      if (MEMORY_BINDING) {
        await session.send('Runtime.addBinding', { name: MEMORY_BINDING }).catch(() => {});
      }
      const res = await apply(entry);
      log(`[✓] Injected obsidian-prism: ${shortTitle(page)} (${res.status})`);
    } catch (err) {
      const entry = attached.get(page.id);
      if (entry) {
        try {
          for (const key of ['scriptId', 'omniScriptId', 'inlineDiffScriptId', 'mascotScriptId', 'homeStudioScriptId', 'chatExecVizScriptId', 'memoryPanelScriptId']) {
            if (entry[key]) await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry[key] });
          }
        } catch {}
        entry.session.close();
      }
      attached.delete(page.id);
      log(`[!] Attach failed, will retry: ${shortTitle(page)} — ${err.message}`);
    }
  }

  let busy = false;
  let lastPort = null;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const port = readPort();
      if (!port) return;
      let pages;
      try {
        pages = await listPages(port);
      } catch {
        return;
      }
      if (port !== lastPort) {
        log(`[+] Connected to CDP port ${port}`);
        lastPort = port;
      }
      await Promise.all(pages.filter((p) => !attached.has(p.id)).map(attach));
    } finally {
      busy = false;
    }
  }

  let reloadTimer = null;
  fs.watch(__dirname, { recursive: true }, (_, filename) => {
    const base = filename ? path.basename(filename) : '';
    if (!base || !/\.(css|c?js|mjs|json)$/i.test(base) || base.startsWith('.')) return;
    if (base === 'watch.log' || base === 'daemon.log') return;
    if (base === 'config.json' && Date.now() < selfConfigWriteUntil) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async () => {
      try {
        try { delete require.cache[require.resolve('./lib/manifest.cjs')]; } catch {}
        delete require.cache[require.resolve('./cdp')];
        const freshCdp = require('./cdp');
        const freshCfg = typeof freshCdp.readConfig === 'function' ? freshCdp.readConfig() : readConfig();
        expr = freshCdp.buildInjectExpression();
        omniExpr =
          freshCfg?.omniModule !== 'off' && typeof freshCdp.buildOmniClientExpression === 'function'
            ? freshCdp.buildOmniClientExpression(omniServer ? omniServer.getServerInfo() : null)
            : '';
        activeBuildInlineDiffExpression = freshCdp.buildInlineDiffInjectExpression;
        activeInlineDiffRemoveExpression = freshCdp.INLINE_DIFF_REMOVE_EXPRESSION || FALLBACK_INLINE_DIFF_REMOVE_EXPRESSION;
        activeBuildChatExecVizExpression = freshCdp.buildChatExecVizChannelExpression;
        activeChatExecVizRemoveExpression = freshCdp.CHAT_EXEC_VIZ_REMOVE_EXPRESSION || CHAT_EXEC_VIZ_REMOVE_EXPRESSION;
        activeBuildMemoryPanelExpression = freshCdp.buildMemoryPanelChannelExpression;
        activeMemoryPanelRemoveExpression = freshCdp.MEMORY_PANEL_REMOVE_EXPRESSION || MEMORY_PANEL_REMOVE_EXPRESSION;
        inlineDiffExpr =
          typeof activeBuildInlineDiffExpression === 'function'
            ? activeBuildInlineDiffExpression(freshCfg)
            : '';
      } catch (err) {
        log(`[!] Hot-reload compile failed: ${err.message}`);
        return;
      }
      let n = 0;
      for (const entry of attached.values()) {
        if (!entry) continue;
        try {
          await apply(entry);
          n++;
        } catch {}
      }
      log(`[↻] ${filename} changed, hot-reloaded ${n} window(s)`);
    }, 180);
  });

  if (WATCH) {
    process.on('uncaughtException', (err) => {
      log(`[!] Uncaught exception: ${err && err.stack ? err.stack : err}`);
    });
    process.on('unhandledRejection', (err) => {
      log(`[!] Unhandled rejection: ${err && err.stack ? err.stack : err}`);
    });
  }

  await tick();
  setInterval(tick, 2000);
}

module.exports = {
  injectOnce,
  watch,
  updateConfigBatch,
  updateConfigSetting,
  _createFastConfigRefreshBroadcaster: createFastConfigRefreshBroadcaster,
};

if (require.main === module) {
  (WATCH ? watch() : injectOnce()).catch((err) => {
    console.error(`[✗] ${err.message}`);
    process.exit(1);
  });
}
