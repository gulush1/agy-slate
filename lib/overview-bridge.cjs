'use strict';

/**
 * Obsidian Prism Overview Native Bridge (lib/overview-bridge.cjs)
 * Zero-dependency in-process bridge to context_meter modules (analyzer, locator, swarm).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const DEFAULT_CONTEXT_WINDOW_TOKENS = 512000;
const DEFAULT_CONTEXT_METER_DIR = path.join(
  os.homedir(),
  '.gemini',
  'config',
  'plugins',
  'context',
  'sidecars',
  'context_meter'
);

const DEFAULT_METER_CONFIG = Object.freeze({
  maxFullTranscriptBytes: 4194304,
  bytesPerTokenEstimate: 3.6,
  mediaTokenEstimate: 258,
  compactionMinDropTokens: 10000,
  compactionMinDropRatio: 0.22,
  contextWindowTokens: DEFAULT_CONTEXT_WINDOW_TOKENS,
});

const CONVERSATION_ID_RE = /^[0-9a-f-]{8,64}$/i;
const MAX_ANALYSIS_CACHE_ENTRIES = 64;
const MAX_AUX_CACHE_ENTRIES = 64;

const moduleCache = new Map();
const modulePending = new Map();
const configCache = new Map();
const analysisCache = new Map();

function resolveMeterDir(meterDir) {
  if (typeof meterDir === 'string' && meterDir.trim()) {
    return path.resolve(meterDir.trim());
  }
  return DEFAULT_CONTEXT_METER_DIR;
}

async function loadMeterModules(meterDir) {
  const cached = moduleCache.get(meterDir);
  if (cached) return cached;
  const analyzerPath = path.join(meterDir, 'analyzer.mjs');
  const locatorPath = path.join(meterDir, 'locator.mjs');
  const swarmPath = path.join(meterDir, 'swarm.mjs');
  if (!fs.existsSync(analyzerPath) || !fs.existsSync(locatorPath) || !fs.existsSync(swarmPath)) {
    return null;
  }
  const pending = modulePending.get(meterDir);
  if (pending) return pending;
  const promise = Promise.all([
    import(pathToFileURL(analyzerPath).href),
    import(pathToFileURL(locatorPath).href),
    import(pathToFileURL(swarmPath).href),
  ]).then(
    ([analyzer, locator, swarm]) => {
      const mods = { analyzer, locator, swarm };
      if (moduleCache.size >= MAX_AUX_CACHE_ENTRIES) moduleCache.clear();
      moduleCache.set(meterDir, mods);
      modulePending.delete(meterDir);
      return mods;
    },
    (err) => {
      modulePending.delete(meterDir);
      if (err && (err.code === 'ERR_MODULE_NOT_FOUND' || err.code === 'ENOENT')) {
        return null;
      }
      throw err;
    }
  );
  modulePending.set(meterDir, promise);
  return promise;
}

function readMeterConfig(meterDir) {
  const configPath = path.join(meterDir, 'config.json');
  let st = null;
  try {
    const s = fs.statSync(configPath);
    st = { mtime: s.mtimeMs, size: s.size };
  } catch {
    st = null;
  }
  const key = st ? `${st.mtime}:${st.size}` : 'default';
  const hit = configCache.get(meterDir);
  if (hit && hit.key === key) return hit;
  let parsed = null;
  if (st) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) parsed = obj;
    } catch {}
  }
  const data = { ...DEFAULT_METER_CONFIG, ...(parsed || {}) };
  data.contextWindowTokens = Number(data.contextWindowTokens) || DEFAULT_CONTEXT_WINDOW_TOKENS;
  if (!configCache.has(meterDir) && configCache.size >= MAX_AUX_CACHE_ENTRIES) {
    configCache.clear();
  }
  const entry = { key, data };
  configCache.set(meterDir, entry);
  return entry;
}

async function getCachedAnalysis(meterDir, conv, located, cfg, cfgKey, analyzer) {
  if (!located?.path) return null;
  const mtime = located.stat?.mtime ?? 0;
  const size = located.stat?.size ?? -1;
  const cacheKey = `${located.path}|${mtime}:${size}|${cfgKey}`;
  const mapKey = `${meterDir}|${conv}`;
  const hit = analysisCache.get(mapKey);
  if (hit && hit.cacheKey === cacheKey) {
    return { result: hit.data, cacheKey };
  }
  let rawText = '';
  try {
    rawText = fs.readFileSync(located.path, 'utf8');
  } catch {
    return null;
  }
  const data = await analyzer.analyzeTranscript(rawText, located.appData, cfg);
  if (!analysisCache.has(mapKey) && analysisCache.size >= MAX_ANALYSIS_CACHE_ENTRIES) {
    analysisCache.clear();
  }
  analysisCache.set(mapKey, { cacheKey, data });
  return { result: data, cacheKey };
}

async function buildContextPayload(req, meterDir, conv, cfg, cfgKey, locator, analyzer) {
  const located = conv ? await locator.locateTranscript(conv, cfg.maxFullTranscriptBytes) : null;
  const analysis = located ? await getCachedAnalysis(meterDir, conv, located, cfg, cfgKey, analyzer) : null;
  if (!conv || !analysis || !analysis.result || analysis.result.empty) {
    const etag = `v2|${conv}|empty|${cfgKey}`;
    if (req.ctxEtag && req.ctxEtag === etag) {
      return { conversationId: conv || null, unchanged: true, etag };
    }
    return {
      conversationId: conv || null,
      empty: true,
      etag,
      config: { contextWindowTokens: cfg.contextWindowTokens },
    };
  }
  const { result, cacheKey } = analysis;
  const subKey = (result.subagents || [])
    .map((s) => `${s.conversationId}:${s.promptTokens}:${s.steps}`)
    .join(',');
  const etag = `v2|${conv}|${cacheKey}|${subKey}`;
  if (req.ctxEtag && req.ctxEtag === etag) {
    return { conversationId: conv, unchanged: true, etag };
  }
  return {
    conversationId: conv,
    etag,
    config: { contextWindowTokens: cfg.contextWindowTokens },
    activeTokens: Number(result.activeTokens) || 0,
    systemTokens: Number(result.systemTokens) || 0,
    breakdown: Array.isArray(result.breakdown)
      ? result.breakdown.filter(Boolean).map((b) => ({ id: b.id, tokens: Number(b.tokens) || 0 }))
      : [],
  };
}

async function handleOverviewNativeCall(req, opts = {}) {
  try {
    const r = req && typeof req === 'object' && !Array.isArray(req) ? req : {};
    let conv = '';
    if (r.conversationId !== undefined && r.conversationId !== null) {
      if (typeof r.conversationId !== 'string') {
        return { ok: false, error: 'invalid_conversation_id', ctx: null, swm: null };
      }
      conv = r.conversationId.trim();
      if (conv && !CONVERSATION_ID_RE.test(conv)) {
        return { ok: false, error: 'invalid_conversation_id', ctx: null, swm: null };
      }
    }
    const meterDir = resolveMeterDir(opts?.meterDir);
    const modules = await loadMeterModules(meterDir);
    if (!modules) {
      return { ok: false, missing: true, ctx: null, swm: null };
    }
    const { analyzer, locator, swarm } = modules;
    if (
      typeof analyzer?.analyzeTranscript !== 'function' ||
      typeof locator?.locateTranscript !== 'function' ||
      typeof locator?.findLatestConversation !== 'function' ||
      typeof swarm?.getSwarmSummary !== 'function'
    ) {
      return { ok: false, error: 'invalid_meter_modules', ctx: null, swm: null };
    }
    if (!conv) {
      const latest = String((await locator.findLatestConversation()) || '').trim();
      conv = latest && CONVERSATION_ID_RE.test(latest) ? latest : '';
    }
    const { key: cfgKey, data: cfg } = readMeterConfig(meterDir);
    const ctx = r.wantCtx !== false
      ? await buildContextPayload(r, meterDir, conv, cfg, cfgKey, locator, analyzer)
      : null;
    const swm = r.wantSwm !== false
      ? (conv
          ? ((await swarm.getSwarmSummary(conv, typeof r.swmEtag === 'string' ? r.swmEtag : '')) ?? { swarm: null })
          : { swarm: null })
      : null;
    return { ok: true, ctx, swm };
  } catch (err) {
    return {
      ok: false,
      error: err?.message ? String(err.message) : String(err || 'unknown_error'),
      ctx: null,
      swm: null,
    };
  }
}

module.exports = Object.freeze({
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  DEFAULT_CONTEXT_METER_DIR,
  handleOverviewNativeCall,
});
