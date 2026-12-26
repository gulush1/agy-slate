export const BRIDGE_BINDING = '__slateV2Bridge' as const;
export const BRIDGE_RESOLVE_FN = '__slateV2Resolve' as const;
export const RUNTIME_GLOBAL = '__slateV2' as const;
export const PORTAL_ID = 'slate-v2-portal' as const;

export type BridgeMethod =
  | 'config:get'
  | 'config:set'
  | 'memory:request'
  | 'daemon:ping'
  | 'overview:swarm'
  | 'usage:rollup'
  | 'file:read'
  | 'telemetry:freeze'
  | 'updater:status'
  | 'updater:check'
  | 'updater:apply';

export interface BridgeRequest {
  id: string;
  method: BridgeMethod;
  payload?: unknown;
}

export interface BridgeResponse<T = unknown> {
  id: string;
  ok: boolean;
  data?: T;
  error?: string;
  status?: number;
}

export interface MemoryProxyPayload {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  timeoutMs?: number;
}

export type MemoryType = 'user' | 'feedback' | 'project' | 'reference';
export type MemoryDocTier = 'core' | 'topic' | 'learned' | 'rollout' | 'archive';

export interface MemoryScopeSummary {
  scopeId: string;
  cwd: string;
  title: string;
  docCount: number;
  totalBytes: number;
  rolloutCount: number;
  learnedBytes: number;
  latestMtimeMs: number | null;
  rolloutCountSinceDream: number;
  lastDreamAt: string | null;
  updatedAt: string | null;
  hasMemoryMd: boolean;
  hasSummary: boolean;
}

export interface MemoryDoc {
  docId: string;
  relPath: string;
  absPath?: string;
  tier: MemoryDocTier;
  docType: MemoryType | null;
  title: string;
  description: string;
  size: number;
  mtimeMs: number;
  body: string;
  raw: string;
  meta?: Record<string, unknown>;
  truncated?: boolean;
}

export interface MemoryJobSummary {
  kind: string;
  jobKey: string;
  status: string;
  priority: number;
  workerId?: string | null;
  leaseUntil?: string | number | null;
  notBefore?: string | number | null;
  retryRemaining?: number;
  lastError?: string | null;
  payload?: unknown;
  payloadJson?: string | null;
  createdAt: number | string | null;
  updatedAt: number | string | null;
}

export interface MemoryThreadSummary {
  conversationId: string;
  scopeId: string;
  sourceUpdatedAt?: number | string | null;
  stepCount?: number;
  userMessageCount?: number;
  rolloutPath?: string | null;
  rolloutSlug?: string | null;
  rolloutSummary?: string | null;
  rawMemory?: string | null;
  status?: string;
  processedAt?: number | string | null;
}

export interface MemoryOverview {
  config: Record<string, unknown>;
  daemonState: Record<string, unknown>;
  scopes: MemoryScopeSummary[];
  jobs: MemoryJobSummary[];
  recentThreads: MemoryThreadSummary[];
  scopesRoot: string;
}

export interface MemoryScopeDetail {
  scopeId: string;
  meta: {
    scopeId: string;
    cwd: string;
    title: string;
  };
  state: Record<string, unknown> | null;
  docs: MemoryDoc[];
  threads: MemoryThreadSummary[];
}

export interface MemorySearchHit {
  docId: string;
  scopeId: string;
  relPath: string;
  docType: MemoryType | null;
  tier: MemoryDocTier;
  title: string;
  description: string;
  score: number;
  snippet: string;
  mtimeMs: number;
}

export interface MemoryChatHit {
  conversationId: string;
  title: string;
  workspace: string;
  lastModifiedTime: string | null;
  snippet: string;
  score: number;
}

export interface MemorySearchResult {
  query: string;
  memoryHits: MemorySearchHit[];
  chatHits: MemoryChatHit[];
}

export type PulseBreakdownId = 'system' | 'user' | 'model' | 'tools' | 'messages';
export type PulseContextSource = 'sidecar' | 'peek' | 'rpc' | 'estimated';
export type PulseQuotaPoolKind = 'gemini' | 'claude' | 'orchestrator' | 'argon' | 'other';

export interface PulseBreakdownItem {
  id: PulseBreakdownId | (string & {});
  label: string;
  tokens: number;
  fraction: number;
}

export interface PulseContextSnapshot {
  conversationId: string | null;
  model: string | null;
  usedTokens: number;
  maxTokens: number;
  fraction: number;
  breakdown: PulseBreakdownItem[];
  source: PulseContextSource;
  updatedAt: number;
  tps?: number | null;
  ttftSeconds?: number | null;
  cacheHitRate?: number | null;
  subagentCount?: number;
}

export interface PulseQuotaWindow {
  available: boolean;
  remaining: number | null;
  resetAt: string | null;
  expired: boolean;
  disabled: boolean;
  description: string;
}

export interface PulseQuotaPool {
  id: string;
  name: string;
  kind: PulseQuotaPoolKind;
  fiveHour: PulseQuotaWindow | null;
  weekly: PulseQuotaWindow | null;
}

export interface PulseSnapshot {
  context: PulseContextSnapshot | null;
  quotas: PulseQuotaPool[];
  updatedAt: number;
}

export interface SwarmWorkerSummary {
  name: string;
  model: string;
  state: 'working' | 'waiting' | 'stopped' | 'error' | 'done';
  summary: string;
}

export interface SwarmGroupSummary {
  id: string;
  title: string;
  done: number;
  total: number;
}

export interface SwarmOverviewSnapshot {
  conversationId: string;
  title: string;
  liveCount: number;
  doneTasks: number;
  totalTasks: number;
  workers: SwarmWorkerSummary[];
  groups: SwarmGroupSummary[];
  updatedAt: number;
}

export interface SwarmOverviewPayload {
  conversationId: string;
  etag?: string;
}

export interface SwarmOverviewResponse {
  swarm: SwarmOverviewSnapshot | null;
  etag: string;
  unchanged?: boolean;
}

export interface HomeModelUsage {
  name: string;
  brand: 'gemini' | 'claude' | 'openai' | 'antigravity';
  tokens: number;
  sessions: number;
  share: number;
}

export interface HomeDailyBucket {
  date: string;
  messages: number;
  tokens: number;
  sessions: number;
}

export interface HomeUsageRollup {
  sessions: number;
  messages: number;
  totalTokens: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  peakHour: number | null;
  favoriteModel: string | null;
  daily: HomeDailyBucket[];
  models: HomeModelUsage[];
  updatedAt: number;
}

export interface UsageRollupPayload {
  rangeDays?: number;
}

export interface FileReadPayload {
  path: string;
  encoding?: 'utf8' | 'base64';
}

export interface FileReadResult {
  path: string;
  name: string;
  ext: string;
  mime: string;
  size: number;
  encoding: 'utf8' | 'base64';
  content: string;
}

export interface FreezeScriptFrame {
  fn: string;
  inv: string;
  invType: string;
  src: string;
  pos: number;
  ms: number;
  fsl: number;
}

export type FreezeEventKind = 'loaf' | 'longtask' | 'frame-drop' | 'input' | 'cls';
export type FreezeViewKind = 'home' | 'chat' | 'other';

export interface FreezeEvent {
  k: FreezeEventKind;
  ts: number;
  dur: number;
  block?: number;
  styleMs?: number;
  uiWaitMs?: number;
  dropped?: number;
  hzEst?: number;
  delayMs?: number;
  procMs?: number;
  paintMs?: number;
  score?: number;
  ev?: string;
  act?: string;
  tgt?: string;
  view?: FreezeViewKind;
  streaming?: boolean;
  slate?: string;
  scripts?: FreezeScriptFrame[];
}

export interface FreezeReportPayload {
  v: 2;
  url: string;
  hostVer?: string;
  events: FreezeEvent[];
}

export interface UpdaterStatusSnapshot {
  ok: boolean;
  repo: string;
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  autoUpdate: boolean;
  checking: boolean;
  applying: boolean;
  releaseUrl: string | null;
  publishedAt: string | null;
  lastCheckedAt: string | null;
  lastAppliedVersion: string | null;
  error: string | null;
}

export interface UpdaterApplyResult {
  ok: boolean;
  applying?: boolean;
  currentVersion?: string;
  latestVersion?: string;
  releaseUrl?: string | null;
  error?: string;
}
