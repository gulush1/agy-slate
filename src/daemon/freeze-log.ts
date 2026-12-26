import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FreezeEvent, FreezeEventKind, FreezeScriptFrame, FreezeViewKind } from '../shared/protocol';
import { redactSecrets } from './memory-client';

export interface FreezeLogWriterOptions {
  logPath?: string;
  maxBytes?: number;
}

export interface FreezeLogMeta {
  targetId: string;
  pageUrl?: string;
}

export interface FreezeLogWriter {
  enqueue(payload: unknown, meta: FreezeLogMeta): Promise<void>;
  getLogPath(): string;
}

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const MAX_BATCH_EVENTS = 32;
const MAX_SCAN_EVENTS = 128;
const MAX_SCRIPTS_PER_EVENT = 4;

const ALLOWED_KINDS: ReadonlySet<FreezeEventKind> = new Set<FreezeEventKind>([
  'loaf',
  'longtask',
  'frame-drop',
  'input',
  'cls',
]);

const ALLOWED_VIEWS: ReadonlySet<FreezeViewKind> = new Set<FreezeViewKind>([
  'home',
  'chat',
  'other',
]);

const HOST_VER_ALLOW_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const URL_USERINFO_RE = /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi;
const URL_SECRET_QUERY_RE = /([?&](?:token|access_token|api_key|apikey|auth|signature|key|secret|password)=)[^&\s#"']+/gi;
const API_KEY_RE = /\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|xai-[A-Za-z0-9_-]{8,})\b/g;
const CTRL_CHARS_RE = /[\x00-\x1f\x7f]+/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string' || !raw) return '';
  const cleaned = redactSecrets(raw)
    .replace(URL_USERINFO_RE, '$1[REDACTED]@')
    .replace(URL_SECRET_QUERY_RE, '$1[REDACTED]')
    .replace(API_KEY_RE, '[REDACTED]')
    .replace(CTRL_CHARS_RE, ' ')
    .trim();
  return cleaned.slice(0, maxLen);
}

function sanitizeHostVer(raw: unknown): string {
  if (typeof raw !== 'string' || !raw || raw.includes('..') || !HOST_VER_ALLOW_RE.test(raw)) {
    return '';
  }
  const cleaned = sanitizeText(raw, 32);
  return cleaned === raw ? cleaned : '';
}

function nonNegNumber(raw: unknown, scale = 100): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.round(raw * scale) / scale;
}

function sanitizeScripts(raw: unknown): FreezeScriptFrame[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: FreezeScriptFrame[] = [];
  const limit = Math.min(raw.length, MAX_SCRIPTS_PER_EVENT);
  for (let i = 0; i < limit; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const rawPos = item.pos;
    const pos =
      typeof rawPos === 'number' && Number.isFinite(rawPos) && rawPos >= 0
        ? Math.round(rawPos)
        : -1;
    out.push({
      fn: sanitizeText(item.fn, 48),
      inv: sanitizeText(item.inv, 64),
      invType: sanitizeText(item.invType, 24),
      src: sanitizeText(item.src, 48),
      pos,
      ms: nonNegNumber(item.ms, 1) ?? 0,
      fsl: nonNegNumber(item.fsl, 1) ?? 0,
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeEvent(raw: unknown): FreezeEvent | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.k !== 'string' || !ALLOWED_KINDS.has(raw.k as FreezeEventKind)) return null;
  if (typeof raw.ts !== 'number' || !Number.isFinite(raw.ts) || raw.ts <= 0) return null;
  if (typeof raw.dur !== 'number' || !Number.isFinite(raw.dur) || raw.dur < 0) return null;

  const ev: FreezeEvent = {
    k: raw.k as FreezeEventKind,
    ts: Math.round(raw.ts),
    dur: Math.round(raw.dur * 100) / 100,
  };

  const block = nonNegNumber(raw.block);
  if (block !== undefined) ev.block = block;
  const styleMs = nonNegNumber(raw.styleMs);
  if (styleMs !== undefined) ev.styleMs = styleMs;
  const uiWaitMs = nonNegNumber(raw.uiWaitMs);
  if (uiWaitMs !== undefined) ev.uiWaitMs = uiWaitMs;
  const dropped = nonNegNumber(raw.dropped, 1);
  if (dropped !== undefined) ev.dropped = dropped;
  const hzEst = nonNegNumber(raw.hzEst, 1);
  if (hzEst !== undefined) ev.hzEst = hzEst;
  const delayMs = nonNegNumber(raw.delayMs);
  if (delayMs !== undefined) ev.delayMs = delayMs;
  const procMs = nonNegNumber(raw.procMs);
  if (procMs !== undefined) ev.procMs = procMs;
  const paintMs = nonNegNumber(raw.paintMs);
  if (paintMs !== undefined) ev.paintMs = paintMs;
  const score = nonNegNumber(raw.score, 10000);
  if (score !== undefined) ev.score = score;

  const evName = sanitizeText(raw.ev, 32);
  if (evName) ev.ev = evName;
  const act = sanitizeText(raw.act, 32);
  if (act) ev.act = act;
  const tgt = sanitizeText(raw.tgt, 80);
  if (tgt) ev.tgt = tgt;
  const slate = sanitizeText(raw.slate, 160);
  if (slate) ev.slate = slate;

  if (typeof raw.view === 'string' && ALLOWED_VIEWS.has(raw.view as FreezeViewKind)) {
    ev.view = raw.view as FreezeViewKind;
  }

  if (typeof raw.streaming === 'boolean') {
    ev.streaming = raw.streaming;
  }

  const scripts = sanitizeScripts(raw.scripts);
  if (scripts) {
    ev.scripts = scripts;
  }

  return ev;
}

export function createFreezeLogWriter(
  pluginRoot: string,
  opts?: FreezeLogWriterOptions,
): FreezeLogWriter {
  const resolvedLogPath = path.resolve(
    opts?.logPath ?? path.join(pluginRoot, 'telemetry', 'freezes.jsonl'),
  );
  const logDir = path.dirname(resolvedLogPath);
  const maxBytes =
    typeof opts?.maxBytes === 'number' && Number.isFinite(opts.maxBytes) && opts.maxBytes > 0
      ? Math.floor(opts.maxBytes)
      : DEFAULT_MAX_BYTES;

  let writeChain: Promise<void> = Promise.resolve();

  const appendSerialized = async (line: string): Promise<void> => {
    await fsp.mkdir(logDir, { recursive: true });
    const lineBytes = Buffer.byteLength(line, 'utf8');
    let currentSize = 0;
    try {
      const st = await fsp.stat(resolvedLogPath);
      currentSize = st.size;
    } catch {
      currentSize = 0;
    }
    if (currentSize >= maxBytes || (currentSize > 0 && currentSize + lineBytes > maxBytes)) {
      const rotatedPath = `${resolvedLogPath}.1`;
      await fsp.rm(rotatedPath, { force: true }).catch(() => void 0);
      await fsp.rename(resolvedLogPath, rotatedPath).catch(() => void 0);
    }
    await fsp.appendFile(resolvedLogPath, line, { encoding: 'utf8', mode: 0o600 });
  };

  const enqueue = (payload: unknown, meta: FreezeLogMeta): Promise<void> => {
    if (!isRecord(payload) || !Array.isArray(payload.events) || payload.events.length === 0) {
      return writeChain;
    }
    const events: FreezeEvent[] = [];
    const scanLimit = Math.min(payload.events.length, MAX_SCAN_EVENTS);
    for (let i = 0; i < scanLimit && events.length < MAX_BATCH_EVENTS; i += 1) {
      const clean = sanitizeEvent(payload.events[i]);
      if (clean) events.push(clean);
    }
    if (events.length === 0) {
      return writeChain;
    }
    const rawUrl =
      typeof payload.url === 'string' && payload.url ? payload.url : (meta?.pageUrl ?? '');
    const hostVer = sanitizeHostVer(payload.hostVer);
    const envelope = {
      v: 2 as const,
      receivedAt: Date.now(),
      targetId: sanitizeText(meta?.targetId, 64),
      url: sanitizeText(rawUrl, 128),
      ...(hostVer ? { hostVer } : {}),
      events,
    };
    const line = `${JSON.stringify(envelope)}\n`;
    const next = writeChain.then(() => appendSerialized(line));
    writeChain = next.catch(() => void 0);
    return writeChain;
  };

  return {
    enqueue,
    getLogPath: () => resolvedLogPath,
  };
}
