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
const QUOTA_CACHE_MS = 60000;

const WINDOW_5H_RE = /^(?:5h|5hr|5[_-]?hours?|five[_-]?hours?)$/;
const WINDOW_WEEKLY_RE = /^(?:weekly|week|1w|7d|7[_-]?days?)$/;
const WINDOW_SUFFIX_RE = /[-_](5h|5hr|5[_-]?hours?|five[_-]?hours?|weekly|week|1w|7d|7[_-]?days?)$/i;
const DECIMAL_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const ISO_PREFIX_RE = /^\d{4}-\d{2}-\d{2}T/;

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
    includeMessages: boolean;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeRef<T extends object>(value: T): RefBox<T> {
  if (typeof WeakRef === 'function') {
    return new WeakRef(value);
  }
  return { deref: () => value };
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
    if (!ISO_PREFIX_RE.test(value)) {
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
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

function extractModelFromGmList(raw: unknown): string | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  for (let i = raw.length - 1; i >= 0; i -= 1) {
    const entry = raw[i];
    if (!isRecord(entry)) continue;
    const chatModel = isRecord(entry.chatModel) ? entry.chatModel : null;
    if (!chatModel) continue;
    const label = chatModel.modelDisplayName ?? chatModel.responseModel;
    if (typeof label === 'string' && label.trim()) return label.trim();
  }
  return null;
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
  private cachedQuotas: PulseQuotaPool[] = [];
  private lastQuotaAt = 0;
  private lastRpcAt = 0;
  private lastRpcGlobalAt = 0;
  private lastRpcCid: string | null = null;
  private inflight: Promise<PulseSnapshot> | null = null;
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
    this.cachedQuotas = [];
    this.lastQuotaAt = 0;
    this.lastRpcAt = 0;
    this.lastRpcGlobalAt = 0;
    this.lastRpcCid = null;
    this.inflight = null;
    this.inflightForce = false;
  }

  collect(forceQuota = false): Promise<PulseSnapshot> {
    if (this.inflight && (!forceQuota || this.inflightForce)) {
      return this.inflight;
    }
    this.inflightForce = forceQuota;
    const task = this.runCollect(forceQuota).finally(() => {
      if (this.inflight === task) {
        this.inflight = null;
        this.inflightForce = false;
      }
    });
    this.inflight = task;
    return task;
  }

  private async runCollect(forceQuota: boolean): Promise<PulseSnapshot> {
    const now = Date.now();
    const cid = getActiveConversationId();
    const domModel = getActiveModelLabel() || null;

    let context = this.readContextFromPeek(cid, domModel, now);
    if (!context && cid) {
      context = await this.readContextFromRpc(cid, domModel, now);
    }
    if (!context && this.cachedContext && this.cachedContext.conversationId === cid) {
      context = this.cachedContext;
    }
    if (context) {
      this.cachedContext = context;
    } else if (this.cachedContext && this.cachedContext.conversationId !== cid) {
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
      while (head < queue.length && visited < MAX_BFS_FIBER_NODES) {
        const f = queue[head];
        head += 1;
        if (!f || seen.has(f)) continue;
        seen.add(f);
        visited += 1;
        this.captureStoreFromFiber(f);
        const direct =
          extractRawLs(f.memoizedProps?.value) ??
          extractRawLs(f.memoizedProps) ??
          extractRawLs(f.stateNode);
        if (direct) {
          this.rawLsRef = makeRef(direct);
          return direct;
        }
        for (let dep = f.dependencies?.firstContext ?? null; dep; dep = dep.next ?? null) {
          const hit = extractRawLs(dep.memoizedValue);
          if (hit) {
            this.rawLsRef = makeRef(hit);
            return hit;
          }
        }
        for (let ms = f.memoizedState ?? null; ms; ms = ms.next ?? null) {
          const cur = isRecord(ms.memoizedState) && 'current' in ms.memoizedState
            ? ms.memoizedState.current
            : ms.memoizedState;
          this.captureStore(cur);
          const hit = extractRawLs(cur);
          if (hit) {
            this.rawLsRef = makeRef(hit);
            return hit;
          }
        }
        if (f.child) queue.push(f.child);
        if (f.sibling) queue.push(f.sibling);
      }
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

  private readContextFromPeek(
    cid: string | null,
    domModel: string | null,
    now: number,
  ): PulseContextSnapshot | null {
    if (!cid) return null;
    try {
      const mgr = this.findAgentManager();
      if (!mgr) return null;
      const provider = mgr.peek(cid) ?? mgr.peek(cid.toLowerCase());
      const state = provider?.getState?.();
      if (!isRecord(state)) return null;
      return buildContextSnapshot(state.contextWindowUsage, cid, domModel, 'peek', now);
    } catch {
      this.agentMgrRef = null;
      return null;
    }
  }

  private async readContextFromRpc(
    cid: string,
    domModel: string | null,
    now: number,
  ): Promise<PulseContextSnapshot | null> {
    const sameCid = cid === this.lastRpcCid;
    const allowed = sameCid
      ? now - this.lastRpcAt >= RPC_THROTTLE_MS
      : now - this.lastRpcGlobalAt >= RPC_ROUTE_MIN_MS;
    if (!allowed) return null;

    const hadCachedRef = Boolean(this.rawLsRef?.deref());
    let rawLs = this.findRawLs(false) ?? this.findRawLs(true);
    if (!rawLs) return null;

    const invoke = (client: RawLsLike) =>
      client.getCascadeTrajectoryGeneratorMetadata({
        cascadeId: cid,
        generatorMetadataOffset: 0,
        includeMessages: false,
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

    this.lastRpcAt = now;
    this.lastRpcGlobalAt = now;
    this.lastRpcCid = cid;

    if (!isRecord(res)) return null;
    const gms = res.generatorMetadata ?? res.generatorMetadatas;
    const model = domModel ?? extractModelFromGmList(gms);
    return buildContextSnapshot(res.contextWindowUsage, cid, model, 'rpc', now);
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
