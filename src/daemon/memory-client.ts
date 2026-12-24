import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clamp } from '../shared/math';
import type { MemoryProxyPayload } from '../shared/protocol';

const CACHE_TTL_MS = 2500;
const DEFAULT_TIMEOUT_MS = 10000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 120000;
const MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024;
const MAX_RESPONSE_BODY_BYTES = 8 * 1024 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]']);
const TOKEN_HEADER_RE = /(["']?x-memory-token["']?\s*[:=]\s*["']?)([^\s"',}\]]+)/gi;
const BEARER_HEADER_RE = /(["']?authorization["']?\s*[:=]\s*["']?bearer\s+)([^\s"',}\]]+)/gi;
const BARE_BEARER_RE = /(bearer\s+)([A-Za-z0-9._-]{8,})/gi;
const SECRET_HINT_RE = /token|bearer/i;

export const ALLOWED_MEMORY_ROUTES: ReadonlySet<string> = new Set([
  'GET /api/health',
  'GET /api/overview',
  'GET /api/scope',
  'GET /api/search',
  'POST /api/doc/save',
  'POST /api/doc/delete',
  'POST /api/save-fact',
  'POST /api/job/trigger',
  'POST /api/config',
]);

export interface MemoryProxyResult {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
}

export interface MemoryClient {
  request(payload: MemoryProxyPayload): Promise<MemoryProxyResult>;
}

interface CachedApiConfig {
  url: string;
  token: string;
  mtimeMs: number;
  cachedAt: number;
}

export function isAllowedMemoryRoute(method: string, routePath: string): boolean {
  if (typeof method !== 'string' || typeof routePath !== 'string') return false;
  const upperMethod = method.toUpperCase();
  if ((upperMethod !== 'GET' && upperMethod !== 'POST') || !routePath.startsWith('/')) return false;
  const queryIdx = routePath.indexOf('?');
  const pathname = queryIdx >= 0 ? routePath.slice(0, queryIdx) : routePath;
  if (!pathname.startsWith('/') || /\/\/|\.\.|\\|#/.test(pathname)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (/\/\/|\.\.|\\|\0/.test(decoded)) return false;
  return ALLOWED_MEMORY_ROUTES.has(`${upperMethod} ${pathname}`);
}

export function redactSecrets(text: string, knownToken?: string): string {
  let out = text;
  if (knownToken) {
    out = out.split(knownToken).join('[REDACTED]');
    const encoded = encodeURIComponent(knownToken);
    if (encoded !== knownToken) out = out.split(encoded).join('[REDACTED]');
  }
  return out
    .replace(TOKEN_HEADER_RE, '$1[REDACTED]')
    .replace(BEARER_HEADER_RE, '$1[REDACTED]')
    .replace(BARE_BEARER_RE, '$1[REDACTED]');
}

function defaultApiJsonPath(): string {
  return process.env.AGY_MEMORY_API_JSON || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'memory', 'data', 'api.json');
}

function clampTimeout(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_TIMEOUT_MS;
  return clamp(Math.round(value), MIN_TIMEOUT_MS, MAX_TIMEOUT_MS);
}

function normalizeLoopbackUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

async function readBoundedBody(res: Response, maxBytes: number): Promise<{ ok: true; text: string } | { ok: false }> {
  const contentLength = res.headers.get('content-length');
  if (contentLength) {
    const parsedLength = Number.parseInt(contentLength, 10);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      await res.body?.cancel().catch(() => void 0);
      return { ok: false };
    }
  }
  if (!res.body) return { ok: true, text: '' };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => void 0);
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (chunks.length === 0) return { ok: true, text: '' };
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}

function extractErrorMessage(bodyText: string, fallback: string, knownToken?: string): string {
  const safeBody = redactSecrets(bodyText, knownToken);
  if (!safeBody.trim()) return fallback;
  try {
    const parsed = JSON.parse(bodyText) as { error?: unknown; message?: unknown };
    if (typeof parsed.error === 'string' && parsed.error.trim()) return redactSecrets(parsed.error, knownToken).slice(0, 300);
    if (typeof parsed.message === 'string' && parsed.message.trim()) return redactSecrets(parsed.message, knownToken).slice(0, 300);
  } catch {
    void 0;
  }
  return safeBody.slice(0, 300);
}

async function parseResponseBody(res: Response, knownToken: string): Promise<{ ok: true; data: unknown } | { ok: false }> {
  const bodyRead = await readBoundedBody(res, MAX_RESPONSE_BODY_BYTES);
  if (!bodyRead.ok) return { ok: false };
  const raw = bodyRead.text;
  if (!raw) return { ok: true, data: null };
  const needsRedact =
    (Boolean(knownToken) && (raw.includes(knownToken) || raw.includes(encodeURIComponent(knownToken)))) ||
    SECRET_HINT_RE.test(raw);
  const text = needsRedact ? redactSecrets(raw, knownToken) : raw;
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: true, data: text };
  }
}

export function createMemoryClient(apiJsonPath?: string): MemoryClient {
  const resolvedPath = apiJsonPath ?? defaultApiJsonPath();
  let cache: CachedApiConfig | null = null;

  const loadApiConfig = (force = false): CachedApiConfig | null => {
    const now = Date.now();
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolvedPath);
    } catch {
      return (cache = null);
    }
    if (!force && cache && cache.mtimeMs === stat.mtimeMs && now - cache.cachedAt < CACHE_TTL_MS) return cache;
    try {
      const parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8')) as { url?: unknown; token?: unknown };
      const url = normalizeLoopbackUrl(parsed.url);
      const token = typeof parsed.token === 'string' && parsed.token.trim() ? parsed.token.trim() : null;
      if (!url || !token) return (cache = null);
      return (cache = { url, token, mtimeMs: stat.mtimeMs, cachedAt: now });
    } catch {
      return (cache = null);
    }
  };

  const execute = async (
    api: CachedApiConfig,
    method: 'GET' | 'POST',
    routePath: string,
    body: unknown,
    timeoutMs: number,
    retried: boolean,
  ): Promise<MemoryProxyResult> => {
    const targetUrl = new URL(routePath, api.url);
    if (targetUrl.origin !== api.url) return { ok: false, status: 400, error: 'Disallowed memory route' };
    const headers: Record<string, string> = { 'X-Memory-Token': api.token };
    const init: RequestInit = { method, headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) };
    if (method === 'POST') {
      let serialized: string;
      try {
        serialized = JSON.stringify(body ?? {});
      } catch {
        return { ok: false, status: 400, error: 'Invalid JSON request body' };
      }
      if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > MAX_REQUEST_BODY_BYTES) {
        return { ok: false, status: 400, error: 'Request body too large' };
      }
      headers['Content-Type'] = 'application/json';
      init.body = serialized;
    }
    let res: Response;
    try {
      res = await fetch(targetUrl.toString(), init);
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        return { ok: false, status: 504, error: 'Memory request timed out' };
      }
      if (!retried) {
        const refreshed = loadApiConfig(true);
        if (refreshed && (refreshed.url !== api.url || refreshed.token !== api.token)) {
          return execute(refreshed, method, routePath, body, timeoutMs, true);
        }
      }
      return { ok: false, status: 503, error: redactSecrets(err instanceof Error ? err.message : String(err), api.token) };
    }
    if (res.status === 401 && !retried) {
      const refreshed = loadApiConfig(true);
      if (refreshed && (refreshed.url !== api.url || refreshed.token !== api.token)) {
        await res.body?.cancel().catch(() => void 0);
        return execute(refreshed, method, routePath, body, timeoutMs, true);
      }
    }
    if (!res.ok) {
      let text = '';
      try {
        const bodyRead = await readBoundedBody(res, MAX_RESPONSE_BODY_BYTES);
        if (!bodyRead.ok) return { ok: false, status: 502, error: 'Memory response too large' };
        text = bodyRead.text;
      } catch (err) {
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          return { ok: false, status: 504, error: 'Memory request timed out' };
        }
        text = '';
      }
      return { ok: false, status: res.status, error: extractErrorMessage(text, `HTTP ${res.status}`, api.token) };
    }
    let parsed: { ok: true; data: unknown } | { ok: false };
    try {
      parsed = await parseResponseBody(res, api.token);
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        return { ok: false, status: 504, error: 'Memory request timed out' };
      }
      return { ok: false, status: 502, error: 'Failed to read memory response' };
    }
    if (!parsed.ok) return { ok: false, status: 502, error: 'Memory response too large' };
    return { ok: true, status: res.status, data: parsed.data };
  };

  const request = async (payload: MemoryProxyPayload): Promise<MemoryProxyResult> => {
    if (typeof payload !== 'object' || payload === null) return { ok: false, status: 400, error: 'Invalid memory request payload' };
    const method = typeof payload.method === 'string' ? payload.method.toUpperCase() : '';
    const routePath = typeof payload.path === 'string' ? payload.path : '';
    if ((method !== 'GET' && method !== 'POST') || !isAllowedMemoryRoute(method, routePath)) {
      return { ok: false, status: 400, error: 'Disallowed memory route' };
    }
    const api = loadApiConfig(false);
    if (!api) return { ok: false, status: 503, error: 'Memory daemon offline' };
    return execute(api, method, routePath, payload.body, clampTimeout(payload.timeoutMs), false);
  };

  return { request };
}
