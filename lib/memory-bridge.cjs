'use strict';

/**
 * Obsidian Prism Memory Bridge (lib/memory-bridge.cjs)
 * Zero-dependency loopback bridge between Prism CDP runtime and the Memory plugin HTTP daemon.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MEMORY_BINDING = '__agPrismMemoryCall';

const DEFAULT_API_INFO_PATH = path.join(
  os.homedir(),
  '.gemini',
  'config',
  'plugins',
  'memory',
  'data',
  'api.json'
);

function createFrozenRouteSet(paths) {
  const set = new Set(paths);
  const rejectMutation = () => {
    throw new TypeError('ALLOWED_ROUTES is frozen');
  };
  set.add = rejectMutation;
  set.delete = rejectMutation;
  set.clear = rejectMutation;
  return Object.freeze(set);
}

const ALLOWED_ROUTES = Object.freeze({
  GET: createFrozenRouteSet([
    '/api/health',
    '/api/overview',
    '/api/scope',
    '/api/search',
  ]),
  POST: createFrozenRouteSet([
    '/api/doc/save',
    '/api/doc/delete',
    '/api/save-fact',
    '/api/job/trigger',
    '/api/config',
  ]),
});

const API_INFO_CACHE_TTL_MS = 2500;
let apiInfoCache = null;

function resolveApiInfoPath(apiInfoPath) {
  if (typeof apiInfoPath === 'string' && apiInfoPath.trim()) {
    return path.resolve(apiInfoPath.trim());
  }
  const envPath =
    typeof process.env.AGY_MEMORY_API_JSON === 'string'
      ? process.env.AGY_MEMORY_API_JSON.trim()
      : '';
  if (envPath) {
    return path.resolve(envPath);
  }
  return DEFAULT_API_INFO_PATH;
}

function clearCacheIfMatching(targetPath) {
  if (apiInfoCache && apiInfoCache.path === targetPath) {
    apiInfoCache = null;
  }
}

function parseLoopbackApiInfo(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const rawUrl = typeof parsed.url === 'string' ? parsed.url.trim() : '';
  if (!rawUrl.startsWith('http://127.0.0.1:')) {
    return null;
  }
  const match = rawUrl.match(/^http:\/\/127\.0\.0\.1:(\d{1,5})\/?$/);
  if (!match) {
    return null;
  }
  const port = Number(match[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return null;
  }
  if (
    parsedUrl.protocol !== 'http:' ||
    parsedUrl.hostname !== '127.0.0.1' ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.pathname !== '/' ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    return null;
  }
  if (parsed.port !== undefined && parsed.port !== null && parsed.port !== '') {
    const declaredPort = Number(parsed.port);
    if (!Number.isInteger(declaredPort) || declaredPort !== port) {
      return null;
    }
  }
  const rawToken = typeof parsed.token === 'string' ? parsed.token.trim() : '';
  if (!rawToken || /[\r\n\0]/.test(rawToken)) {
    return null;
  }
  const pid =
    Number.isSafeInteger(parsed.pid) && parsed.pid > 0 ? parsed.pid : null;
  const startedAt =
    typeof parsed.startedAt === 'string' && parsed.startedAt.trim()
      ? parsed.startedAt.trim()
      : null;

  return Object.freeze({
    url: `http://127.0.0.1:${port}`,
    port,
    token: rawToken,
    pid,
    startedAt,
  });
}

function readApiInfo(apiInfoPath, forceReload = false) {
  const targetPath = resolveApiInfoPath(apiInfoPath);
  let stat;
  try {
    stat = fs.statSync(targetPath);
  } catch {
    clearCacheIfMatching(targetPath);
    return null;
  }
  if (!stat.isFile()) {
    clearCacheIfMatching(targetPath);
    return null;
  }

  const now = Date.now();
  if (
    !forceReload &&
    apiInfoCache &&
    apiInfoCache.path === targetPath &&
    apiInfoCache.mtimeMs === stat.mtimeMs &&
    now - apiInfoCache.cachedAt < API_INFO_CACHE_TTL_MS
  ) {
    return apiInfoCache.info;
  }

  let raw;
  try {
    raw = fs.readFileSync(targetPath, 'utf8');
  } catch {
    clearCacheIfMatching(targetPath);
    return null;
  }

  if (raw.charCodeAt(0) === 0xfeff) {
    raw = raw.slice(1);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearCacheIfMatching(targetPath);
    return null;
  }

  const info = parseLoopbackApiInfo(parsed);
  if (!info) {
    clearCacheIfMatching(targetPath);
    return null;
  }

  apiInfoCache = {
    path: targetPath,
    mtimeMs: stat.mtimeMs,
    cachedAt: now,
    info,
  };
  return info;
}

function buildQueryParams(query) {
  const params = new URLSearchParams();
  if (!query || typeof query !== 'object' || Array.isArray(query)) {
    return params;
  }
  for (const [key, value] of Object.entries(query)) {
    if (!key) continue;
    if (typeof value === 'string') {
      params.set(key, value);
    } else if (typeof value === 'number') {
      if (Number.isFinite(value)) {
        params.set(key, String(value));
      }
    } else if (typeof value === 'boolean') {
      params.set(key, value ? 'true' : 'false');
    }
  }
  return params;
}

function buildTargetUrl(info, routePath, query) {
  const base = `${info.url}${routePath}`;
  const params = buildQueryParams(query);
  const qs = params.toString();
  const full = qs ? `${base}?${qs}` : base;
  const check = new URL(full);
  const expectedPort = info.port === 80 ? '' : String(info.port);
  if (
    check.protocol !== 'http:' ||
    check.hostname !== '127.0.0.1' ||
    check.port !== expectedPort
  ) {
    throw new Error('Non-loopback URL blocked');
  }
  return full;
}

function collectTokenVariants(tokens, minLen = 1) {
  const variants = [];
  const seen = new Set();
  for (const tok of tokens) {
    if (typeof tok !== 'string' || !tok) continue;
    const candidates = [tok];
    try {
      const enc = encodeURIComponent(tok);
      if (enc && enc !== tok) candidates.push(enc);
    } catch {}
    for (const c of candidates) {
      if (c.length < minLen) continue;
      if (c.length < 4 && /^\d+$/.test(c)) continue;
      if (!seen.has(c)) {
        seen.add(c);
        variants.push(c);
      }
    }
  }
  variants.sort((a, b) => b.length - a.length);
  return variants;
}

function redactTokenString(str, tokens, minLen = 1) {
  let out = String(str);
  const variants = collectTokenVariants(tokens, minLen);
  for (const v of variants) {
    if (out.includes(v)) {
      out = out.split(v).join('[REDACTED]');
    }
  }
  return out;
}

function redactTokenInValue(val, tokens, depth = 0, inErrorField = false) {
  if (depth > 8 || val === null || val === undefined) return val;
  if (typeof val === 'string') {
    return redactTokenString(val, tokens, inErrorField ? 1 : 6);
  }
  if (Array.isArray(val)) {
    let changed = false;
    const next = val.map((item) => {
      const r = redactTokenInValue(item, tokens, depth + 1, inErrorField);
      if (r !== item) changed = true;
      return r;
    });
    return changed ? next : val;
  }
  if (typeof val === 'object') {
    let changed = false;
    const next = {};
    for (const [k, v] of Object.entries(val)) {
      const r = redactTokenInValue(v, tokens, depth + 1, inErrorField || k === 'error');
      if (r !== v) changed = true;
      Object.defineProperty(next, k, {
        value: r,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return changed ? next : val;
  }
  return val;
}

function extractErrorMessage(err) {
  if (!err) return 'Network error';
  const msg = err instanceof Error ? err.message : String(err);
  const causeMsg =
    err?.cause instanceof Error
      ? err.cause.message
      : typeof err?.cause?.code === 'string'
        ? err.cause.code
        : '';
  if (causeMsg && !msg.includes(causeMsg)) {
    return `${msg}: ${causeMsg}`;
  }
  return msg || 'Network error';
}

async function safeParseResponseJson(res) {
  if (!res) return null;
  if (typeof res.text === 'function') {
    try {
      const raw = await res.text();
      const trimmed = typeof raw === 'string' ? raw.trim() : '';
      if (!trimmed) return null;
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (typeof res.json === 'function') {
    try {
      return await res.json();
    } catch {
      return null;
    }
  }
  return null;
}

async function executeAttempt({ info, method, routePath, query, body, fetchImpl, timeoutMs }) {
  const url = buildTargetUrl(info, routePath, query);
  const headers = {
    'X-Memory-Token': info.token,
  };
  const init = {
    method,
    headers,
  };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    if (typeof body === 'string') {
      init.body = body;
    } else {
      init.body = JSON.stringify(body === undefined || body === null ? {} : body);
    }
  }

  let timedOut = false;
  const controller = new AbortController();
  init.signal = controller.signal;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Memory daemon request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    const res = await fetchImpl(url, init);
    return { kind: 'response', res };
  } catch (err) {
    return { kind: 'error', err, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

async function handleMemoryBridgeCall(reqObj, opts = {}) {
  const method =
    reqObj && typeof reqObj.method === 'string'
      ? reqObj.method.trim().toUpperCase()
      : '';
  const routePath =
    reqObj && typeof reqObj.path === 'string' ? reqObj.path.trim() : '';

  const allowedSet = Object.hasOwn(ALLOWED_ROUTES, method)
    ? ALLOWED_ROUTES[method]
    : null;
  if (!allowedSet || !allowedSet.has(routePath)) {
    return {
      ok: false,
      status: 400,
      data: null,
      error: 'Route not allowed',
    };
  }

  const options = opts && typeof opts === 'object' ? opts : {};
  const apiInfoPath = options.apiInfoPath;
  const fetchImpl =
    typeof options.fetchImpl === 'function' ? options.fetchImpl : globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Fetch implementation unavailable',
    };
  }

  const parsedTimeout =
    options.timeoutMs !== undefined ? Number(options.timeoutMs) : 12000;
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0
      ? Math.min(parsedTimeout, 120000)
      : 12000;

  const firstInfo = readApiInfo(apiInfoPath, false);
  if (!firstInfo) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Memory daemon offline',
    };
  }

  const tokens = [firstInfo.token];
  let attempt = await executeAttempt({
    info: firstInfo,
    method,
    routePath,
    query: reqObj.query,
    body: reqObj.body,
    fetchImpl,
    timeoutMs,
  });

  const shouldTryReload =
    (attempt.kind === 'error' && !attempt.timedOut) ||
    (attempt.kind === 'response' && attempt.res && attempt.res.status === 401);

  if (shouldTryReload) {
    const refreshedInfo = readApiInfo(apiInfoPath, true);
    if (refreshedInfo) {
      tokens.push(refreshedInfo.token);
      if (
        refreshedInfo.url !== firstInfo.url ||
        refreshedInfo.token !== firstInfo.token
      ) {
        attempt = await executeAttempt({
          info: refreshedInfo,
          method,
          routePath,
          query: reqObj.query,
          body: reqObj.body,
          fetchImpl,
          timeoutMs,
        });
      }
    } else if (attempt.kind === 'error') {
      return {
        ok: false,
        status: 503,
        data: null,
        error: 'Memory daemon offline',
      };
    }
  }

  if (attempt.kind === 'error') {
    if (attempt.timedOut) {
      return {
        ok: false,
        status: 504,
        data: null,
        error: redactTokenString(
          `Memory daemon request timed out after ${timeoutMs}ms`,
          tokens
        ),
      };
    }
    return {
      ok: false,
      status: 503,
      data: null,
      error: redactTokenString(extractErrorMessage(attempt.err), tokens),
    };
  }

  const res = attempt.res;
  if (!res || typeof res.status !== 'number') {
    return {
      ok: false,
      status: 502,
      data: null,
      error: 'Invalid response from memory daemon',
    };
  }

  const resOk =
    typeof res.ok === 'boolean' ? res.ok : res.status >= 200 && res.status < 300;
  const rawData = await safeParseResponseJson(res);
  const data = redactTokenInValue(rawData, tokens);
  const ok = resOk && data?.ok !== false;
  let error = null;
  if (!resOk) {
    error = String(data?.error || `HTTP ${res.status}`);
  } else if (data?.ok === false) {
    error = String(data.error || 'Request failed');
  }
  if (error !== null) {
    error = redactTokenString(error, tokens);
  }

  return {
    ok,
    status: res.status,
    data,
    error,
  };
}

let pluginInstallCache = null;
const PLUGIN_INSTALL_CACHE_TTL_MS = 5000;

function isMemoryPluginInstalled(apiInfoPath, opts = {}) {
  const targetApiPath = resolveApiInfoPath(apiInfoPath);
  const now = Date.now();
  if (
    !opts.forceReload &&
    pluginInstallCache &&
    pluginInstallCache.path === targetApiPath &&
    now - pluginInstallCache.checkedAt < PLUGIN_INSTALL_CACHE_TTL_MS
  ) {
    return pluginInstallCache.installed;
  }
  let installed = false;
  try {
    if (fs.existsSync(targetApiPath)) {
      installed = true;
    } else {
      const parentDir = path.dirname(targetApiPath);
      const pluginDir = path.basename(parentDir).toLowerCase() === 'data' ? path.dirname(parentDir) : parentDir;
      installed = fs.existsSync(path.join(pluginDir, 'plugin.json'));
    }
  } catch {
    installed = false;
  }
  pluginInstallCache = { path: targetApiPath, checkedAt: now, installed };
  return installed;
}

module.exports = Object.freeze({
  MEMORY_BINDING,
  DEFAULT_API_INFO_PATH,
  ALLOWED_ROUTES,
  readApiInfo,
  isMemoryPluginInstalled,
  handleMemoryBridgeCall,
});
