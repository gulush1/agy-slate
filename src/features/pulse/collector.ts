import { HOST_SEL, getActiveConversationId, getActiveModelLabel } from '../../core/host-dom';
import { clamp } from '../../shared/math';
import type {
  PulseBreakdownItem,
  PulseContextSnapshot,
  PulseContextSource,
  PulseQuotaPool,
  PulseQuotaPoolKind,
  PulseQuotaWindow,
  PulseSnapshot,
} from '../../shared/protocol';

const MAX_FIBER_NODES = 450;
const MAX_BFS_FIBER_NODES = 4000;
const MAX_CTX_FALLBACK = 512000;
const FLASH_1M_CTX = 1048576;
const CLAUDE_CTX = 200000;
const GPT_OSS_CTX = 131072;
const RPC_THROTTLE_MS = 20000;
const RPC_ROUTE_MIN_MS = 2000;
const RPC_MISSING_MIN_MS = 800;
const QUOTA_CACHE_MS = 60000;
const MAX_CONTEXT_CACHE = 16;
const MAX_TELEMETRY_CACHE = 32;
const GM_TAIL_WINDOW = 6;
const COLD_SKIP_STEP_THRESHOLD = 80;
const MAX_REASONABLE_TPS = 2000;
const MAX_REASONABLE_TTFT_SEC = 600;

const WINDOW_5H_RE = /^(?:5h|5hr|5[_-]?hours?|five[_-]?hours?)$/;
const WINDOW_WEEKLY_RE = /^(?:weekly|week|1w|7d|7[_-]?days?)$/;
const WINDOW_SUFFIX_RE = /[-_](5h|5hr|5[_-]?hours?|five[_-]?hours?|weekly|week|1w|7d|7[_-]?days?)$/i;
const DECIMAL_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const DURATION_MS_RE = /^(\d+(?:\.\d+)?)ms$/i;
const DURATION_SEC_RE = /^(\d+(?:\.\d+)?)s?$/i;
const SUBAGENT_LABEL_RE = /\bsubagents?\b|субагент|子代理/i;

const POOL_ORDER: Record<PulseQuotaPoolKind, number> = {
  gemini: 0,
  claude: 1,
  orchestrator: 2,
  argon: 3,
  other: 4,
};

interface RefBox<T extends object> {
  deref(): T | undefined;
}

interface FiberNode {
  child?: FiberNode | null;
  sibling?: FiberNode | null;
  return?: FiberNode | null;
  memoizedProps?: Record<string, unknown> | null;
  memoizedState?: FiberStateNode | null;
  dependencies?: { firstContext?: FiberContextDep | null } | null;
  stateNode?: unknown;
}

interface FiberStateNode {
  memoizedState?: unknown;
  next?: FiberStateNode | null;
}

interface FiberContextDep {
  memoizedValue?: unknown;
  next?: FiberContextDep | null;
}

interface AgentProviderLike {
  getState?: () => Record<string, unknown> | null | undefined;
}

interface AgentManagerLike {
  peek(id: string): AgentProviderLike | null | undefined;
  getAgentStates(): unknown;
}

interface RawLsLike {
  getCascadeTrajectoryGeneratorMetadata(args: {
    cascadeId: string;
    generatorMetadataOffset: number;
    includeMessages?: boolean;
  }): Promise<Record<string, unknown> | null | undefined>;
  getUserStatus?: () => unknown;
  retrieveUserQuotaSummary?: (arg: boolean | { forceRefresh: boolean }) => Promise<unknown>;
}

interface QuotaServiceLike {
  retrieveUserQuotaSummary(arg: boolean | { forceRefresh: boolean }): Promise<unknown>;
}

interface ReduxStoreLike {
  getState(): Record<string, unknown> | null | undefined;
}

interface QuotaCaller {
  svc: QuotaServiceLike;
  mode: 'bool' | 'obj';
  fromCache: boolean;
}

interface GmTelemetry {
  model: string | null;
  tps: number | null;
  ttftSeconds: number | null;
  cacheHitRate: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeRef<T extends object>(value: T): RefBox<T> {
  if (typeof WeakRef === 'function') {
    return new WeakRef(value);
  }
  return { deref: () => value };
}

function lruSet<V>(map: Map<string, V>, id: string, value: V, max: number): void {
  const key = id.toLowerCase();
  map.delete(key);
  map.set(key, value);
  if (map.size > max) {
    const oldest = map.keys().next().value;
    if (typeof oldest === 'string') map.delete(oldest);
  }
}

function nonNegNum(value: unknown): number | null {
  if (typeof value === 'bigint') {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
}

function positiveNum(value: unknown): number | null {
  const n = nonNegNum(value);
  return n !== null && n > 0 ? n : null;
}

function tokenInt(value: unknown): number | null {
  if (typeof value === 'bigint') {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  return null;
}

function parseDurationSeconds(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const msMatch = DURATION_MS_RE.exec(trimmed);
    if (msMatch?.[1]) {
      const n = Number(msMatch[1]) / 1000;
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    const secMatch = DURATION_SEC_RE.exec(trimmed);
    if (secMatch?.[1]) {
      const n = Number(secMatch[1]);
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    return null;
  }
  if (isRecord(value)) {
    if (value.seconds === undefined && value.nanos === undefined) return null;
    const rawSec = value.seconds ?? 0;
    const rawNanos = value.nanos ?? 0;
    if (
      typeof rawSec !== 'number' &&
      typeof rawSec !== 'bigint' &&
      typeof rawSec !== 'string'
    ) {
      return null;
    }
    if (
      typeof rawNanos !== 'number' &&
      typeof rawNanos !== 'bigint' &&
      typeof rawNanos !== 'string'
    ) {
      return null;
    }
    const sec = Number(rawSec);
    const nanos = Number(rawNanos);
    if (!Number.isFinite(sec) || sec < 0 || !Number.isFinite(nanos) || nanos < 0 || nanos >= 1e9) {
      return null;
    }
    const total = sec + nanos / 1e9;
    return Number.isFinite(total) && total >= 0 ? total : null;
  }
  return null;
}

function fractionNum(value: unknown): number | null {
  if (typeof value !== 'number' && !(typeof value === 'string' && DECIMAL_RE.test(value))) {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

function parseTimestampMs(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num > 1e11 ? num : num * 1000;
  }
  if (isRecord(value)) {
    const sec = Number(value.seconds ?? 0);
    const nanos = Number(value.nanos ?? 0);
    if (!Number.isFinite(sec) || sec <= 0) return null;
    const extra = Number.isFinite(nanos) && nanos >= 0 ? Math.floor(nanos / 1e6) : 0;
    const ms = sec * 1000 + extra;
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function isAgentManager(value: unknown): value is AgentManagerLike {
  return isRecord(value) && typeof value.peek === 'function' && typeof value.getAgentStates === 'function';
}

function isRawLs(value: unknown): value is RawLsLike {
  return isRecord(value) && typeof value.getCascadeTrajectoryGeneratorMetadata === 'function';
}

function isQuotaService(value: unknown): value is QuotaServiceLike {
  return isRecord(value) && typeof value.retrieveUserQuotaSummary === 'function';
}

function isReduxStore(value: unknown): value is ReduxStoreLike {
  return isRecord(value) && typeof value.getState === 'function';
}

function extractRawLs(candidate: unknown): RawLsLike | null {
  if (!isRecord(candidate)) return null;
  if (isRawLs(candidate)) return candidate;
  const authService = isRecord(candidate.authService) ? candidate.authService : null;
  const directCandidates: unknown[] = [
    candidate._lsClient,
    candidate.lsClient,
    candidate.client,
    candidate._client,
    authService?._lsClient,
  ];
  for (const item of directCandidates) {
    if (isRawLs(item)) return item;
  }
  const services = isRecord(candidate.services) ? candidate.services : null;
  const core = isRecord(candidate.core) ? candidate.core : isRecord(services?.core) ? services.core : null;
  if (core) {
    if (isRawLs(core)) return core;
    const coreAuth = isRecord(core.authService) ? core.authService : null;
    const authLs = coreAuth?._lsClient;
    if (isRawLs(authLs)) return authLs;
    if (isRawLs(core._lsClient)) return core._lsClient;
  }
  return null;
}

function getRootFiber(): FiberNode | null {
  if (typeof document === 'undefined') return null;
  const root = document.getElementById('root') ?? document.body;
  if (!root) return null;
  const rec = root as unknown as Record<string, unknown>;
  const key = Object.keys(rec).find(
    (k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'),
  );
  if (!key) return null;
  const fiber = rec[key];
  if (!isRecord(fiber)) return null;
  const current = fiber.current;
  return isRecord(current) ? (current as FiberNode) : (fiber as FiberNode);
}

function getAnchorFibers(): FiberNode[] {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
    return [];
  }
  const nodes = document.querySelectorAll(`${HOST_SEL.conversationView}, ${HOST_SEL.agentInputBox}`);
  const out: FiberNode[] = [];
  for (let i = 0; i < nodes.length && i < 4; i += 1) {
    const el = nodes[i];
    if (!el) continue;
    const rec = el as unknown as Record<string, unknown>;
    const key = Object.keys(rec).find((k) => k.startsWith('__reactFiber$'));
    if (!key) continue;
    const fiber = rec[key];
    if (isRecord(fiber)) out.push(fiber as FiberNode);
  }
  return out;
}

function resolveFallbackMaxTokens(model: string | null): number {
  const name = model ?? '';
  if (/flash/i.test(name)) return FLASH_1M_CTX;
  if (/claude|sonnet|opus|haiku|anthropic/i.test(name)) return CLAUDE_CTX;
  if (/gpt[-_\s]?oss/i.test(name)) return GPT_OSS_CTX;
  return MAX_CTX_FALLBACK;
}

function estimateBreakdown(
  usedTokens: number,
  maxTokens: number,
  fraction: number,
): PulseBreakdownItem[] {
  if (usedTokens <= 0 || maxTokens <= 0) return [];
  const t = clamp(fraction, 0, 1);
  if (t <= 0) return [];
  const sysFrac = Math.min(t * 0.34, clamp(14000 / maxTokens, 0.02, 0.12));
  const restFrac = Math.max(0, t - sysFrac);
  const toolsFrac = restFrac * 0.24;
  const msgFrac = Math.max(0, restFrac - toolsFrac);
  const sysTokens = Math.round(usedTokens * (sysFrac / t));
  const toolTokens = Math.round(usedTokens * (toolsFrac / t));
  const msgTokens = Math.max(0, usedTokens - sysTokens - toolTokens);
  return [
    { id: 'system', label: 'System', tokens: sysTokens, fraction: sysFrac },
    { id: 'messages', label: 'Messages', tokens: msgTokens, fraction: msgFrac },
    { id: 'tools', label: 'Tools', tokens: toolTokens, fraction: toolsFrac },
  ];
}

function normalizeWindowKind(raw: unknown): '5h' | 'weekly' | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase().replace(/^quota[_-]?window[_-]?/, '');
  if (WINDOW_5H_RE.test(normalized)) return '5h';
  if (WINDOW_WEEKLY_RE.test(normalized)) return 'weekly';
  return null;
}

function bucketFamily(bucket: Record<string, unknown>): string {
  const id = typeof bucket.bucketId === 'string' ? bucket.bucketId : '';
  return id.replace(WINDOW_SUFFIX_RE, '');
}

function bucketCadence(bucket: Record<string, unknown>): '5h' | 'weekly' | null {
  const fromWindow = normalizeWindowKind(bucket.window);
  if (fromWindow) return fromWindow;
  const id = typeof bucket.bucketId === 'string' ? bucket.bucketId : '';
  const match = WINDOW_SUFFIX_RE.exec(id);
  if (match?.[1]) {
    const fromId = normalizeWindowKind(match[1]);
    if (fromId) return fromId;
  }
  const desc = typeof bucket.description === 'string' ? bucket.description : '';
  if (desc) {
    if (/\b(?:5\s*h|5\s*hr|5\s*hours?|five\s*hours?)\b/i.test(desc)) return '5h';
    if (/\b(?:weekly|week|1\s*w|7\s*d|7\s*days?)\b/i.test(desc)) return 'weekly';
  }
  return null;
}

function readBucketRemaining(bucket: Record<string, unknown>): number | null {
  if (Object.prototype.hasOwnProperty.call(bucket, 'remainingFraction')) {
    const direct = fractionNum(bucket.remainingFraction);
    if (direct !== null) return direct;
  }
  if (isRecord(bucket.remaining)) {
    const nested = fractionNum(bucket.remaining.remainingFraction);
    if (nested !== null) return nested;
    if (bucket.remaining.case === 'remainingFraction' || typeof bucket.remaining.value === 'number') {
      return fractionNum(bucket.remaining.value);
    }
  }
  return null;
}

function normalizeQuotaWindow(bucket: Record<string, unknown> | undefined, now: number): PulseQuotaWindow | null {
  if (!bucket) return null;
  const remaining = readBucketRemaining(bucket);
  const resetMs = parseTimestampMs(bucket.resetTime);
  const resetAt = resetMs !== null ? new Date(resetMs).toISOString() : null;
  return {
    available: true,
    remaining,
    resetAt,
    expired: resetMs !== null && resetMs <= now,
    disabled: bucket.disabled === true,
    description: typeof bucket.description === 'string' ? bucket.description : '',
  };
}

function classifyPool(
  id: string,
  displayName: string,
  fiveHourId: string,
  weeklyId: string,
): { kind: PulseQuotaPoolKind; name: string } {
  const haystack = `${id} ${displayName} ${fiveHourId} ${weeklyId}`;
  if (/argon|wtu/i.test(haystack)) return { kind: 'argon', name: 'Argon' };
  if (/orchestrat/i.test(haystack)) return { kind: 'orchestrator', name: 'Orchestrator' };
  if (/claude|anthropic|gpt|openai/i.test(haystack)) return { kind: 'claude', name: 'Claude' };
  if (/gemini|google/i.test(haystack)) return { kind: 'gemini', name: 'Gemini' };
  return { kind: 'other', name: displayName || id || 'Quota' };
}

function normalizeQuotaPools(payload: unknown, now: number): PulseQuotaPool[] {
  const root = isRecord(payload) && isRecord(payload.response)
    ? payload.response
    : isRecord(payload)
      ? payload
      : {};

  let rawGroups: Record<string, unknown>[] = Array.isArray(root.groups)
    ? root.groups.filter(isRecord)
    : [];

  if (rawGroups.length === 0 && Array.isArray(root.buckets)) {
    const families = new Map<string, { displayName: string; buckets: Record<string, unknown>[] }>();
    root.buckets.forEach((item, index) => {
      if (!isRecord(item)) return;
      const key = bucketFamily(item) || `group-${index}`;
      const existing = families.get(key);
      if (existing) {
        existing.buckets.push(item);
      } else {
        families.set(key, {
          displayName: typeof item.displayName === 'string' && item.displayName ? item.displayName : key,
          buckets: [item],
        });
      }
    });
    rawGroups = [...families.values()];
  }

  const pools = rawGroups.map((group, index): PulseQuotaPool => {
    const buckets = Array.isArray(group.buckets) ? group.buckets.filter(isRecord) : [];
    const family = buckets.map(bucketFamily).find((v) => v.length > 0) ?? `group-${index}`;
    const displayName = typeof group.displayName === 'string' ? group.displayName.trim() : '';
    const fiveBucket = buckets.find((b) => bucketCadence(b) === '5h');
    const weekBucket = buckets.find((b) => bucketCadence(b) === 'weekly');
    const fiveId = typeof fiveBucket?.bucketId === 'string' ? fiveBucket.bucketId : '';
    const weekId = typeof weekBucket?.bucketId === 'string' ? weekBucket.bucketId : '';
    const { kind, name } = classifyPool(family, displayName, fiveId, weekId);
    return {
      id: family,
      name,
      kind,
      fiveHour: normalizeQuotaWindow(fiveBucket, now),
      weekly: normalizeQuotaWindow(weekBucket, now),
    };
  });

  pools.sort((a, b) => POOL_ORDER[a.kind] - POOL_ORDER[b.kind]);
  return pools;
}

function extractChatModel(entry: unknown): Record<string, unknown> | null {
  if (!isRecord(entry)) return null;
  if (isRecord(entry.chatModel)) return entry.chatModel;
  if (isRecord(entry.metadata) && entry.metadata.case === 'chatModel' && isRecord(entry.metadata.value)) {
    return entry.metadata.value;
  }
  return null;
}

function extractGmList(res: Record<string, unknown>): unknown[] {
  if (Array.isArray(res.generatorMetadata)) return res.generatorMetadata;
  if (Array.isArray(res.generatorMetadatas)) return res.generatorMetadatas;
  if (isRecord(res.trajectory)) {
    if (Array.isArray(res.trajectory.generatorMetadata)) return res.trajectory.generatorMetadata;
    if (Array.isArray(res.trajectory.generatorMetadatas)) return res.trajectory.generatorMetadatas;
  }
  return [];
}

function extractCwuFromGmList(gms: ReadonlyArray<unknown>): Record<string, unknown> | null {
  for (let i = gms.length - 1; i >= 0; i -= 1) {
    const chat = extractChatModel(gms[i]);
    if (!chat) continue;
    const csm = isRecord(chat.chatStartMetadata) ? chat.chatStartMetadata : null;
    const cw = csm && isRecord(csm.contextWindowMetadata) ? csm.contextWindowMetadata : null;
    if (!cw) continue;
    const tb = isRecord(cw.tokenBreakdown) ? cw.tokenBreakdown : null;
    const est = nonNegNum(cw.estimatedTokensUsed ?? tb?.totalTokens);
    const max = positiveNum(cw.maxContextTokens);
    if (est !== null || max !== null) {
      return {
        estimatedTokensUsed: est,
        maxContextTokens: max,
      };
    }
  }
  return null;
}

function parseGmTelemetry(gms: ReadonlyArray<unknown>): GmTelemetry {
  const seenIds = new Set<string>();
  let totalStreamTokens = 0;
  let totalStreamSeconds = 0;
  let latestValidTps: number | null = null;
  let latestFallbackTps: number | null = null;
  let ttftSum = 0;
  let ttftCount = 0;
  let totalCacheRead = 0;
  let totalCacheInput = 0;
  let model: string | null = null;

  for (let i = 0; i < gms.length; i += 1) {
    const chat = extractChatModel(gms[i]);
    if (!chat) continue;

    const rawLabel = chat.modelDisplayName ?? chat.responseModel;
    if (typeof rawLabel === 'string' && rawLabel.trim()) {
      model = rawLabel.trim();
    }

    const usage = isRecord(chat.usage) ? chat.usage : null;
    const provider = usage && usage.apiProvider !== undefined && usage.apiProvider !== null
      ? String(usage.apiProvider)
      : '';
    const responseId = usage && typeof usage.responseId === 'string' && usage.responseId ? usage.responseId : '';
    const messageId = usage && typeof usage.messageId === 'string' && usage.messageId ? usage.messageId : '';
    const dedupKey = responseId
      ? `response:${provider}:${responseId}`
      : messageId
        ? `message:${messageId}`
        : `index:${i}`;
    if (seenIds.has(dedupKey)) continue;
    seenIds.add(dedupKey);

    const ttft = parseDurationSeconds(chat.timeToFirstToken);
    if (ttft !== null && ttft > 0 && ttft < MAX_REASONABLE_TTFT_SEC) {
      ttftSum += ttft;
      ttftCount += 1;
    }

    if (!usage) continue;

    const duration = parseDurationSeconds(chat.streamingDuration);
    const visible = tokenInt(usage.responseOutputTokens);
    const output = tokenInt(usage.outputTokens);
    const thinking = tokenInt(usage.thinkingOutputTokens);
    const streamTokens =
      visible ?? (output !== null && thinking !== null ? Math.max(0, output - thinking) : output);

    if (duration !== null && duration > 0) {
      if (streamTokens !== null && streamTokens > 0) {
        const roundTps = streamTokens / duration;
        if (Number.isFinite(roundTps) && roundTps > 0 && roundTps <= MAX_REASONABLE_TPS) {
          totalStreamTokens += streamTokens;
          totalStreamSeconds += duration;
          latestValidTps = roundTps;
        }
      }
      if (output !== null && output > 0) {
        const fbTps = output / duration;
        if (Number.isFinite(fbTps) && fbTps > 0 && fbTps <= MAX_REASONABLE_TPS) {
          latestFallbackTps = fbTps;
        }
      }
    }

    const input = tokenInt(usage.inputTokens);
    const rawRead = usage.cacheReadTokens;
    const rawWrite = usage.cacheWriteTokens ?? usage.cacheCreationTokens;
    const readValid = rawRead === undefined || rawRead === null || tokenInt(rawRead) !== null;
    const writeValid = rawWrite === undefined || rawWrite === null || tokenInt(rawWrite) !== null;
    if (input !== null && readValid && writeValid) {
      const read = tokenInt(rawRead) ?? 0;
      const write = tokenInt(rawWrite) ?? 0;
      const roundTotalInput = input + read + write;
      if (Number.isSafeInteger(roundTotalInput) && roundTotalInput >= 0) {
        totalCacheInput += roundTotalInput;
        totalCacheRead += read;
      }
    }
  }

  let tps: number | null = null;
  if (totalStreamSeconds > 0 && totalStreamTokens > 0) {
    const avg = totalStreamTokens / totalStreamSeconds;
    if (Number.isFinite(avg) && avg > 0 && avg <= MAX_REASONABLE_TPS) {
      tps = avg;
    }
  }
  if (tps === null) {
    tps = latestValidTps ?? latestFallbackTps;
  }

  const ttftSeconds = ttftCount > 0 ? ttftSum / ttftCount : null;
  const cacheHitRate = totalCacheInput > 0 ? clamp(totalCacheRead / totalCacheInput, 0, 1) : null;

  return { model, tps, ttftSeconds, cacheHitRate };
}

function parseBadgeCount(container: Element): number | null {
  if (typeof container.querySelectorAll === 'function') {
    const badges = container.querySelectorAll('span.rounded-full, .rounded-full, span');
    for (let i = badges.length - 1; i >= 0; i -= 1) {
      const el = badges[i];
      if (!el) continue;
      const raw = (el.textContent ?? '').trim();
      if (/^\d+$/.test(raw)) {
        const n = Number(raw);
        if (Number.isSafeInteger(n) && n >= 0) return n;
      }
      const ratio = /^(\d+)\s*\/\s*(\d+)$/.exec(raw);
      if (ratio?.[2]) {
        const total = Number(ratio[2]);
        if (Number.isSafeInteger(total) && total >= 0) return total;
      }
    }
  }
  const tail = /\((\d+)\)\s*$|\b(\d+)\s*$/.exec((container.textContent ?? '').trim());
  const digits = tail?.[1] ?? tail?.[2];
  if (digits) {
    const n = Number(digits);
    if (Number.isSafeInteger(n) && n >= 0) return n;
  }
  return null;
}

function readSubagentCountFromDom(): number {
  if (typeof document === 'undefined') return 0;
  if (typeof document.querySelector === 'function') {
    const directRow = document.querySelector('[data-testid="overview-panel-row-subagents"]');
    if (directRow) {
      const count = parseBadgeCount(directRow);
      if (count !== null) return count;
    }
  }
  if (typeof document.querySelectorAll !== 'function') return 0;
  const panels = document.querySelectorAll(HOST_SEL.overviewPanel);
  for (let i = 0; i < panels.length; i += 1) {
    const panel = panels[i];
    if (!panel || typeof panel.querySelectorAll !== 'function') continue;
    const buttons = panel.querySelectorAll('button');
    for (let j = 0; j < buttons.length; j += 1) {
      const btn = buttons[j];
      if (!btn) continue;
      const ico = typeof btn.getAttribute === 'function' ? btn.getAttribute('data-slate-v2-ov-ico') : null;
      const hoverLabel = typeof btn.querySelector === 'function' ? btn.querySelector('.agy-hover-label') : null;
      const label = (hoverLabel?.textContent ?? btn.textContent ?? '').trim();
      if (ico === 'subagents' || SUBAGENT_LABEL_RE.test(label)) {
        const count = parseBadgeCount(btn);
        if (count !== null) return count;
      }
    }
  }
  return document.querySelectorAll('[data-testid="subagent-node"]').length;
}

function buildContextSnapshot(
  cwu: unknown,
  conversationId: string | null,
  model: string | null,
  source: PulseContextSource,
  now: number,
): PulseContextSnapshot | null {
  if (!isRecord(cwu)) return null;
  const est = nonNegNum(cwu.estimatedTokensUsed);
  const prop = nonNegNum(cwu.modelUsageProportion);
  const rawMax = positiveNum(cwu.maxContextTokens);
  if (est === null && prop === null) return null;
  const maxTokens = Math.round(rawMax ?? resolveFallbackMaxTokens(model));
  const usedTokens = Math.round(
    est !== null ? est : prop !== null ? prop * maxTokens : 0,
  );
  const fraction = clamp(
    prop !== null && prop <= 1.5 ? prop : maxTokens > 0 ? usedTokens / maxTokens : 0,
    0,
    1,
  );
  return {
    conversationId,
    model,
    usedTokens,
    maxTokens,
    fraction,
    breakdown: estimateBreakdown(usedTokens, maxTokens, fraction),
    source,
    updatedAt: now,
  };
}

export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (n >= 100_000) {
    return `${Math.round(n / 1_000)}K`;
  }
  if (n >= 1_000) {
    return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(n));
}

export function formatResetRelative(iso: string | null): string {
  if (!iso) return '';
  const targetMs = Date.parse(iso);
  if (!Number.isFinite(targetMs)) return '';
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return 'now';
  const totalMin = Math.ceil(diffMs / 60000);
  if (totalMin < 60) return `${totalMin}m`;
  const totalHrs = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHrs < 24) return remMin > 0 ? `${totalHrs}h ${remMin}m` : `${totalHrs}h`;
  const days = Math.floor(totalHrs / 24);
  const remHrs = totalHrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

export class PulseCollector {
  private agentMgrRef: RefBox<AgentManagerLike> | null = null;
  private rawLsRef: RefBox<RawLsLike> | null = null;
  private quotaCallerRef: RefBox<QuotaServiceLike> | null = null;
  private quotaCallerMode: 'bool' | 'obj' = 'bool';
  private storeRef: RefBox<ReduxStoreLike> | null = null;
  private cachedContext: PulseContextSnapshot | null = null;
  private contextByCid = new Map<string, PulseContextSnapshot>();
  private cachedQuotas: PulseQuotaPool[] = [];
  private telemetryByCid = new Map<string, GmTelemetry>();
  private gmCountByCid = new Map<string, number>();
  private fetchedGmCountByCid = new Map<string, number>();
  private lastQuotaAt = 0;
  private lastRpcAt = 0;
  private lastRpcGlobalAt = 0;
  private lastRpcCid: string | null = null;
  private lastMissingRpcAt = 0;
  private lastMissingRpcCid: string | null = null;
  private inflight: Promise<PulseSnapshot> | null = null;
  private inflightCid: string | null = null;
  private inflightForce = false;

  formatTokens(n: number): string {
    return formatTokens(n);
  }

  formatResetRelative(iso: string | null): string {
    return formatResetRelative(iso);
  }

  resetCache(): void {
    this.agentMgrRef = null;
    this.rawLsRef = null;
    this.quotaCallerRef = null;
    this.quotaCallerMode = 'bool';
    this.storeRef = null;
    this.cachedContext = null;
    this.contextByCid.clear();
    this.cachedQuotas = [];
    this.telemetryByCid.clear();
    this.gmCountByCid.clear();
    this.fetchedGmCountByCid.clear();
    this.lastQuotaAt = 0;
    this.lastRpcAt = 0;
    this.lastRpcGlobalAt = 0;
    this.lastRpcCid = null;
    this.lastMissingRpcAt = 0;
    this.lastMissingRpcCid = null;
    this.inflight = null;
    this.inflightCid = null;
    this.inflightForce = false;
  }

  collect(forceQuota = false): Promise<PulseSnapshot> {
    const cid = getActiveConversationId();
    const cidKey = cid ? cid.toLowerCase() : null;
    if (this.inflight && this.inflightCid === cidKey && (!forceQuota || this.inflightForce)) {
      return this.inflight;
    }
    this.inflightCid = cidKey;
    this.inflightForce = forceQuota;
    const task = this.runCollect(forceQuota).finally(() => {
      if (this.inflight === task) {
        this.inflight = null;
        this.inflightCid = null;
        this.inflightForce = false;
      }
    });
    this.inflight = task;
    return task;
  }

  private getTelemetry(cid: string | null): GmTelemetry | null {
    if (!cid) return null;
    return this.telemetryByCid.get(cid.toLowerCase()) ?? null;
  }

  private attachTelemetry(
    snap: PulseContextSnapshot,
    cid: string | null,
    subagentCount: number,
  ): PulseContextSnapshot {
    const cached = this.getTelemetry(cid);
    return {
      ...snap,
      model: snap.model ?? cached?.model ?? null,
      tps: snap.tps !== undefined ? snap.tps : (cached?.tps ?? null),
      ttftSeconds: snap.ttftSeconds !== undefined ? snap.ttftSeconds : (cached?.ttftSeconds ?? null),
      cacheHitRate: snap.cacheHitRate !== undefined ? snap.cacheHitRate : (cached?.cacheHitRate ?? null),
      subagentCount,
    };
  }

  private async runCollect(forceQuota: boolean): Promise<PulseSnapshot> {
    const now = Date.now();
    const cid = getActiveConversationId();
    const cidKey = cid ? cid.toLowerCase() : null;
    const domModel = getActiveModelLabel() || null;
    const subagentCount = readSubagentCountFromDom();

    let context = this.readContextFromPeek(cid, domModel, now, subagentCount);
    if (cid && cidKey) {
      const knownCount = this.gmCountByCid.get(cidKey) ?? null;
      const fetchedCount = this.fetchedGmCountByCid.get(cidKey) ?? null;
      const hasTel = this.telemetryByCid.has(cidKey);
      const telemetryFresh =
        hasTel && knownCount !== null && fetchedCount !== null && knownCount <= fetchedCount;
      if (!context || !telemetryFresh) {
        const rpcContext = await this.readContextFromRpc(
          cid,
          domModel,
          now,
          !context && forceQuota,
          subagentCount,
          !context,
          knownCount,
        );
        if (!context && rpcContext) {
          context = rpcContext;
        } else if (context) {
          const latest = this.getTelemetry(cid);
          context = {
            ...context,
            model: context.model ?? rpcContext?.model ?? latest?.model ?? null,
            tps: latest?.tps ?? context.tps ?? null,
            ttftSeconds: latest?.ttftSeconds ?? context.ttftSeconds ?? null,
            cacheHitRate: latest?.cacheHitRate ?? context.cacheHitRate ?? null,
            subagentCount,
          };
        }
      }
    }
    if (!context && cidKey) {
      const fallback =
        this.cachedContext?.conversationId?.toLowerCase() === cidKey
          ? this.cachedContext
          : (this.contextByCid.get(cidKey) ?? null);
      if (fallback) {
        context = this.attachTelemetry(
          {
            ...fallback,
            tps: undefined,
            ttftSeconds: undefined,
            cacheHitRate: undefined,
          },
          cid,
          subagentCount,
        );
      }
    }
    if (context) {
      this.cachedContext = context;
      if (cidKey) {
        lruSet(this.contextByCid, cidKey, context, MAX_CONTEXT_CACHE);
      }
    } else if (this.cachedContext && this.cachedContext.conversationId?.toLowerCase() !== cidKey) {
      this.cachedContext = null;
    }

    let quotas = this.cachedQuotas;
    if (forceQuota || this.lastQuotaAt === 0 || now - this.lastQuotaAt >= QUOTA_CACHE_MS) {
      const nextQuotas = await this.fetchQuotas(forceQuota, now);
      if (nextQuotas !== null) {
        if (nextQuotas.length > 0 || this.cachedQuotas.length === 0) {
          quotas = nextQuotas;
          this.cachedQuotas = nextQuotas;
          this.lastQuotaAt = now;
        }
      }
    }

    return {
      context,
      quotas,
      updatedAt: now,
    };
  }

  private captureStore(candidate: unknown): void {
    if (isRecord(candidate) && isReduxStore(candidate.store)) {
      this.storeRef = makeRef(candidate.store);
    }
  }

  private captureStoreFromFiber(f: FiberNode): void {
    this.captureStore(f.memoizedProps);
    this.captureStore(f.memoizedProps?.value);
    for (let dep = f.dependencies?.firstContext ?? null; dep; dep = dep.next ?? null) {
      this.captureStore(dep.memoizedValue);
    }
  }

  private captureRawLs(candidate: unknown): void {
    const found = extractRawLs(candidate);
    if (found) this.rawLsRef = makeRef(found);
  }

  private findAgentManager(): AgentManagerLike | null {
    try {
      const cached = this.agentMgrRef?.deref();
      if (cached && isAgentManager(cached)) return cached;
      this.agentMgrRef = null;
    } catch {
      this.agentMgrRef = null;
    }

    try {
      const seen = new Set<FiberNode>();
      let anchorVisited = 0;
      let visited = 0;

      const checkFiber = (f: FiberNode): AgentManagerLike | null => {
        this.captureStoreFromFiber(f);
        const propsVal = f.memoizedProps?.value;
        if (isAgentManager(propsVal)) {
          this.agentMgrRef = makeRef(propsVal);
          return propsVal;
        }
        for (let dep = f.dependencies?.firstContext ?? null; dep; dep = dep.next ?? null) {
          if (isAgentManager(dep.memoizedValue)) {
            this.agentMgrRef = makeRef(dep.memoizedValue);
            return dep.memoizedValue;
          }
        }
        for (let ms = f.memoizedState ?? null; ms; ms = ms.next ?? null) {
          const val = isRecord(ms.memoizedState) && 'current' in ms.memoizedState
            ? ms.memoizedState.current
            : ms.memoizedState;
          this.captureStore(val);
          this.captureRawLs(val);
        }
        return null;
      };

      const anchors = getAnchorFibers();
      for (const anchor of anchors) {
        let cur: FiberNode | null = anchor;
        let depth = 0;
        while (cur && depth < 60 && anchorVisited < MAX_FIBER_NODES) {
          if (!seen.has(cur)) {
            seen.add(cur);
            anchorVisited += 1;
            const hit = checkFiber(cur);
            if (hit) return hit;
          }
          cur = cur.return ?? null;
          depth += 1;
        }
      }

      const start = getRootFiber();
      if (!start) return null;
      const queue: FiberNode[] = [start];
      let head = 0;
      while (head < queue.length && visited < MAX_BFS_FIBER_NODES) {
        const f = queue[head];
        head += 1;
        if (!f || seen.has(f)) continue;
        seen.add(f);
        visited += 1;
        const hit = checkFiber(f);
        if (hit) return hit;
        if (f.child) queue.push(f.child);
        if (f.sibling) queue.push(f.sibling);
      }
    } catch {
      return null;
    }
    return null;
  }

  private findRawLs(forceRescan = false): RawLsLike | null {
    if (!forceRescan) {
      try {
        const cached = this.rawLsRef?.deref();
        if (cached && isRawLs(cached)) return cached;
        this.rawLsRef = null;
      } catch {
        this.rawLsRef = null;
      }
    }

    try {
      const start = getRootFiber();
      if (!start) return null;
      const queue: FiberNode[] = [start];
      const seen = new Set<FiberNode>();
      let head = 0;
      let visited = 0;
      let found: RawLsLike | null = null;
      const recordFound = (hit: RawLsLike): RawLsLike | null => {
        if (!found) {
          found = hit;
          this.rawLsRef = makeRef(hit);
        }
        return this.storeRef?.deref() ? found : null;
      };
      while (head < queue.length && visited < MAX_BFS_FIBER_NODES) {
        const f = queue[head];
        head += 1;
        if (!f || seen.has(f)) continue;
        seen.add(f);
        visited += 1;
        this.captureStoreFromFiber(f);
        if (found && this.storeRef?.deref()) return found;
        const direct =
          extractRawLs(f.memoizedProps?.value) ??
          extractRawLs(f.memoizedProps) ??
          extractRawLs(f.stateNode);
        if (direct) {
          const done = recordFound(direct);
          if (done) return done;
        }
        for (let dep = f.dependencies?.firstContext ?? null; dep; dep = dep.next ?? null) {
          const hit = extractRawLs(dep.memoizedValue);
          if (hit) {
            const done = recordFound(hit);
            if (done) return done;
          }
        }
        for (let ms = f.memoizedState ?? null; ms; ms = ms.next ?? null) {
          const cur = isRecord(ms.memoizedState) && 'current' in ms.memoizedState
            ? ms.memoizedState.current
            : ms.memoizedState;
          this.captureStore(cur);
          if (found && this.storeRef?.deref()) return found;
          const hit = extractRawLs(cur);
          if (hit) {
            const done = recordFound(hit);
            if (done) return done;
          }
        }
        if (f.child) queue.push(f.child);
        if (f.sibling) queue.push(f.sibling);
      }
      if (found) return found;
    } catch {
      return null;
    }
    return null;
  }

  private findQuotaCaller(forceRescan = false): QuotaCaller | null {
    if (!forceRescan) {
      try {
        const cached = this.quotaCallerRef?.deref();
        if (cached && isQuotaService(cached)) {
          return { svc: cached, mode: this.quotaCallerMode, fromCache: true };
        }
        this.quotaCallerRef = null;
      } catch {
        this.quotaCallerRef = null;
      }
    }

    try {
      const start = getRootFiber();
      if (!start) return null;
      const queue: FiberNode[] = [start];
      const seen = new Set<FiberNode>();
      let head = 0;
      let visited = 0;
      let fallbackSvc: QuotaServiceLike | null = null;
      let fallbackMode: 'bool' | 'obj' = 'bool';

      while (head < queue.length && visited < MAX_FIBER_NODES) {
        const f = queue[head];
        head += 1;
        if (!f || seen.has(f)) continue;
        seen.add(f);
        visited += 1;
        this.captureStoreFromFiber(f);

        for (let ms = f.memoizedState ?? null; ms; ms = ms.next ?? null) {
          const stateVal = isRecord(ms.memoizedState) ? ms.memoizedState.current : null;
          if (!isRecord(stateVal)) continue;
          this.captureStore(stateVal);
          const services = isRecord(stateVal.services) ? stateVal.services : null;
          const core = isRecord(services?.core) ? services.core : null;
          if (!core) continue;
          const cloudCode = core.cloudCodeService;
          if (isQuotaService(cloudCode)) {
            this.quotaCallerRef = makeRef(cloudCode);
            this.quotaCallerMode = 'bool';
            return { svc: cloudCode, mode: 'bool', fromCache: false };
          }
          const authService = isRecord(core.authService) ? core.authService : null;
          const rawLs = authService?._lsClient;
          if (isRawLs(rawLs)) this.rawLsRef = makeRef(rawLs);
          if (!fallbackSvc && isQuotaService(rawLs)) {
            fallbackSvc = rawLs;
            fallbackMode = isRecord(rawLs) && typeof rawLs.getUserStatus === 'function' ? 'obj' : 'bool';
          }
        }

        const ctxVal = f.memoizedProps?.value;
        if (!fallbackSvc && isQuotaService(ctxVal)) {
          fallbackSvc = ctxVal;
          fallbackMode = isRecord(ctxVal) && typeof ctxVal.getUserStatus === 'function' ? 'obj' : 'bool';
        }

        if (f.child) queue.push(f.child);
        if (f.sibling) queue.push(f.sibling);
      }

      if (fallbackSvc) {
        this.quotaCallerRef = makeRef(fallbackSvc);
        this.quotaCallerMode = fallbackMode;
        return { svc: fallbackSvc, mode: fallbackMode, fromCache: false };
      }
    } catch {
      return null;
    }
    return null;
  }

  private readReduxQuotaFallback(): unknown {
    try {
      const store = this.storeRef?.deref();
      if (!store || !isReduxStore(store)) return null;
      const state = store.getState();
      const api = isRecord(state?.modelQuotaApi) ? state.modelQuotaApi : null;
      const queries = isRecord(api?.queries) ? api.queries : null;
      if (!queries) return null;
      const allEntry = isRecord(queries.all) ? queries.all : null;
      if (allEntry && isRecord(allEntry.data) && Array.isArray(allEntry.data.groups)) {
        return allEntry.data;
      }
      for (const value of Object.values(queries)) {
        if (isRecord(value) && isRecord(value.data) && Array.isArray(value.data.groups)) {
          return value.data;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  private getSummaryStepCount(cid: string): number | null {
    try {
      let store = this.storeRef?.deref();
      if (!store || !isReduxStore(store)) {
        this.findRawLs(true);
        store = this.storeRef?.deref();
      }
      if (!store || !isReduxStore(store)) return null;
      const state = store.getState();
      const traj = isRecord(state?.trajectorySummaries) ? state.trajectorySummaries : null;
      const summaries = traj && isRecord(traj.summaries) ? traj.summaries : null;
      if (!summaries) return null;
      const entry = summaries[cid] ?? summaries[cid.toLowerCase()];
      return isRecord(entry) ? nonNegNum(entry.stepCount) : null;
    } catch {
      return null;
    }
  }

  private readContextFromPeek(
    cid: string | null,
    domModel: string | null,
    now: number,
    subagentCount = readSubagentCountFromDom(),
  ): PulseContextSnapshot | null {
    if (!cid) return null;
    try {
      const mgr = this.findAgentManager();
      if (!mgr) return null;
      const cidKey = cid.toLowerCase();
      const provider = mgr.peek(cid) ?? mgr.peek(cidKey);
      const state = provider?.getState?.();
      if (!isRecord(state)) return null;
      const ts = isRecord(state.trajectorySlice) ? state.trajectorySlice : null;
      const cwu = isRecord(state.contextWindowUsage) ? state.contextWindowUsage : null;
      const totalGm = ts ? nonNegNum(ts.totalGeneratorMetadataLength) : null;
      const cwuIdx = cwu ? nonNegNum(cwu.generatorMetadataIndex) : null;
      const cwuCount = cwuIdx !== null ? Math.floor(cwuIdx) + 1 : null;
      const knownCount =
        totalGm !== null && totalGm > 0
          ? Math.max(Math.floor(totalGm), cwuCount ?? 0)
          : (cwuCount ?? (totalGm !== null ? 0 : null));
      if (knownCount !== null) {
        lruSet(this.gmCountByCid, cidKey, knownCount, MAX_TELEMETRY_CACHE);
      }
      const slice = ts?.generatorMetadatasInSlice;
      if (Array.isArray(slice) && slice.length > 0 && !this.telemetryByCid.has(cidKey)) {
        const parsed = parseGmTelemetry(slice);
        if (parsed.tps !== null || parsed.ttftSeconds !== null || parsed.cacheHitRate !== null) {
          lruSet(this.telemetryByCid, cidKey, parsed, MAX_TELEMETRY_CACHE);
        }
      }
      const cached = this.getTelemetry(cid);
      const base = buildContextSnapshot(
        cwu,
        cid,
        domModel ?? cached?.model ?? null,
        'peek',
        now,
      );
      if (!base) return null;
      return this.attachTelemetry(base, cid, subagentCount);
    } catch {
      this.agentMgrRef = null;
      return null;
    }
  }

  private async readContextFromRpc(
    cid: string,
    domModel: string | null,
    now: number,
    force = false,
    subagentCount = readSubagentCountFromDom(),
    needContext = false,
    knownCount: number | null = null,
  ): Promise<PulseContextSnapshot | null> {
    const cidKey = cid.toLowerCase();
    const cachedCount = knownCount ?? this.gmCountByCid.get(cidKey) ?? null;
    const sameCid = cidKey === this.lastRpcCid;
    const sameMissing = cidKey === this.lastMissingRpcCid;
    const allowed = force
      ? true
      : needContext
        ? !sameMissing || now - this.lastMissingRpcAt >= RPC_MISSING_MIN_MS
        : sameCid
          ? now - this.lastRpcAt >= RPC_THROTTLE_MS
          : now - this.lastRpcGlobalAt >= RPC_ROUTE_MIN_MS;
    if (!allowed) return null;

    const hadCachedRef = Boolean(this.rawLsRef?.deref());
    let rawLs = this.findRawLs(false) ?? this.findRawLs(true);
    if (!rawLs) return null;

    if (cachedCount === null) {
      const stepCount = this.getSummaryStepCount(cid);
      if (stepCount !== null && stepCount > COLD_SKIP_STEP_THRESHOLD) {
        return null;
      }
    }

    const baseCount = cachedCount ?? 0;
    const offset = baseCount > GM_TAIL_WINDOW ? Math.max(0, Math.floor(baseCount - GM_TAIL_WINDOW)) : 0;

    const invoke = (client: RawLsLike) =>
      client.getCascadeTrajectoryGeneratorMetadata({
        cascadeId: cid,
        generatorMetadataOffset: offset,
      });

    let res: Record<string, unknown> | null | undefined;
    try {
      res = await invoke(rawLs);
    } catch {
      this.rawLsRef = null;
      if (!hadCachedRef) return null;
      rawLs = this.findRawLs(true);
      if (!rawLs) return null;
      try {
        res = await invoke(rawLs);
      } catch {
        this.rawLsRef = null;
        return null;
      }
    }

    if (isRecord(res)) {
      const gms = extractGmList(res);
      const nextCount = Math.max(baseCount, offset + gms.length);
      if (nextCount > 0) {
        lruSet(this.gmCountByCid, cidKey, nextCount, MAX_TELEMETRY_CACHE);
        lruSet(this.fetchedGmCountByCid, cidKey, nextCount, MAX_TELEMETRY_CACHE);
      }
      const parsed = parseGmTelemetry(gms);
      let telemetry = this.getTelemetry(cid);
      if (gms.length > 0 || !telemetry) {
        lruSet(this.telemetryByCid, cidKey, parsed, MAX_TELEMETRY_CACHE);
        telemetry = parsed;
      }
      const model = domModel ?? telemetry.model;
      const rawCwu = isRecord(res.contextWindowUsage)
        ? res.contextWindowUsage
        : extractCwuFromGmList(gms);
      const base = buildContextSnapshot(rawCwu, cid, model, 'rpc', now);
      if (base) {
        this.lastRpcCid = cidKey;
        this.lastRpcAt = now;
        this.lastRpcGlobalAt = now;
        this.lastMissingRpcCid = null;
        this.lastMissingRpcAt = 0;
        return {
          ...base,
          tps: telemetry.tps,
          ttftSeconds: telemetry.ttftSeconds,
          cacheHitRate: telemetry.cacheHitRate,
          subagentCount,
        };
      }
      this.lastRpcCid = cidKey;
      this.lastRpcAt = now;
      this.lastRpcGlobalAt = now;
    }
    this.lastMissingRpcCid = cidKey;
    this.lastMissingRpcAt = now;
    return null;
  }

  private async fetchQuotas(force: boolean, now: number): Promise<PulseQuotaPool[] | null> {
    let raw: unknown = null;
    const invoke = (caller: QuotaCaller): Promise<unknown> =>
      caller.mode === 'bool'
        ? caller.svc.retrieveUserQuotaSummary(Boolean(force))
        : caller.svc.retrieveUserQuotaSummary({ forceRefresh: Boolean(force) });

    let caller = this.findQuotaCaller(false);
    if (caller) {
      try {
        raw = await invoke(caller);
      } catch {
        if (caller.fromCache) {
          this.quotaCallerRef = null;
          caller = this.findQuotaCaller(true);
          if (caller) {
            try {
              raw = await invoke(caller);
            } catch {
              raw = null;
            }
          }
        }
      }
    }

    const root = isRecord(raw) && isRecord(raw.response) ? raw.response : isRecord(raw) ? raw : null;
    const groups = root?.groups;
    const buckets = root?.buckets;
    const hasGroups = Array.isArray(groups) && groups.length > 0;
    const hasBuckets = Array.isArray(buckets) && buckets.length > 0;
    if (!hasGroups && !hasBuckets) {
      const reduxFallback = this.readReduxQuotaFallback();
      if (reduxFallback) raw = reduxFallback;
    }

    if (!raw) return null;
    const pools = normalizeQuotaPools(raw, now);
    return pools;
  }
}

export function createPulseCollector(): PulseCollector {
  return new PulseCollector();
}
