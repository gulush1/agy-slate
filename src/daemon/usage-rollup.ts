import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  HomeDailyBucket,
  HomeModelUsage,
  HomeUsageRollup,
  UsageRollupPayload,
} from '../shared/protocol';

const MAX_CONVERSATION_DIRS = 10_000;
const MAX_READDIR_ENTRIES = 20_000;
const MAX_TRANSCRIPT_CACHE = 10_000;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_DISK_CACHE_BYTES = 16 * 1024 * 1024;
const DISK_CACHE_VERSION = 1;
const READ_CHUNK_BYTES = 64 * 1024;
const MAX_INLINE_LINE_BYTES = 64 * 1024;
const HEAD_SLICE_BYTES = 96 * 1024;
const TAIL_SLICE_BYTES = 2048;
const HEATMAP_DAYS = 182;
const ROLLUP_CACHE_TTL_MS = 30_000;
const FAST_STAT_CHECK_LIMIT = 16;
const MAX_IO_CONCURRENCY = 8;
const YIELD_EVERY_CHUNKS = 8;
const YIELD_EVERY_STAT_BATCHES = 8;
const DAY_MS = 86_400_000;

const SOURCE_RE = /"source"\s*:\s*"([A-Z_]+)"/;
const TYPE_RE = /"type"\s*:\s*"([A-Z_]+)"/;
const ROLE_RE = /"role"\s*:\s*"([a-zA-Z_]+)"/;
const CREATED_AT_STR_RE = /"created_at"\s*:\s*"([^"]{10,40})"/;
const CREATED_AT_NUM_RE = /"created_at"\s*:\s*(\d{10,13})/;
const MODEL_RE = /"model"\s*:\s*"([a-zA-Z0-9][^"\\]{0,119})"/;
const INPUT_TOKENS_RE = /"input_tokens"\s*:\s*(\d+)/;
const OUTPUT_TOKENS_RE = /"output_tokens"\s*:\s*(\d+)/;
const CACHE_TOKENS_RE = /"cache_read_tokens"\s*:\s*(\d+)/;
const HAS_TOOL_CALLS_RE = /"tool_calls"\s*:\s*\[(?!\s*\])/;
const HAS_CONTENT_KEY_RE = /"content"\s*:/;
const HAS_CONTENT_RE = /"content"\s*:\s*"(?:[ \t\r\n]|\\[nrt])*(?:[^"\\\s]|\\[^nrt\s])/;

const CLAUDE_BRAND_RE = /\b(?:claude|anthropic|sonnet|opus|haiku)\b/i;
const OPENAI_BRAND_RE = /\b(?:gpt|openai|o[134]|codex|deepseek)\b|^gpt-/i;
const ORCHESTRATOR_RE = /\borchestrator\b/i;
const GEMINI_HINT_RE = /\b(?:gemini|neon|argon|carbon|hydrogen|helium|flash|pro)\b/i;

const PAREN_EFFORT_SUFFIX_RE =
  /\s*[（(]\s*(?:extra\s+high|xhigh|high|medium|med|low|auto|minimal|超高|极高|超深|高思考|中思考|低思考|极低|最低|深度思考|思考中?|中等|高|中|低|自动)\s*[)）]\s*$/i;
const WORD_EFFORT_SUFFIX_RE =
  /(?:[-\s]+(?:tiered|thinking))?[-\s]+(?:extra[-\s]+high|xhigh|high|medium|med|low|minimal)\s*$/i;
const DATE_STAMP_SUFFIX_RE = /[-_\s]+20\d{6}\b/g;

export interface UsageRollupReaderOptions {
  cachePath?: string;
}

export interface UsageRollupReader {
  read(payload?: UsageRollupPayload): Promise<HomeUsageRollup>;
  warmup(payload?: UsageRollupPayload): Promise<HomeUsageRollup>;
}

const ALLOWED_MODEL_BRANDS: ReadonlySet<HomeModelUsage['brand']> = new Set<HomeModelUsage['brand']>([
  'gemini',
  'claude',
  'openai',
  'antigravity',
]);

const RENAME_RETRY_DELAY_MS = 15;

type SerializedDayStats = [
  string,
  number,
  number,
  number,
  Array<[number, number]>,
  Array<[string, number]>,
];

type SerializedDirEntry = [number, number, 0 | 1, 0 | 1, SerializedDayStats[]];

interface DayConversationStats {
  messages: number;
  tokens: number;
  turns: number;
  hours: Map<number, number>;
  models: Map<string, number>;
}

interface TranscriptSummary {
  days: Map<string, DayConversationStats>;
  hasActivity: boolean;
  hasUserInput: boolean;
}

interface CachedTranscript {
  mtimeMs: number;
  size: number;
  summary: TranscriptSummary;
}

interface TrackedTranscriptDir {
  id: string;
  transcriptPath: string;
  transcriptMtimeMs: number;
  transcriptSize: number;
}

interface CachedRollupEntry {
  cachedAt: number;
  signature: string;
  rollup: HomeUsageRollup;
}

interface WorkerBuffers {
  readBuf: Buffer;
  headBuf: Buffer;
  tailBuf: Buffer;
}

function defaultBrainRoot(): string {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
}

function getErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null || !('code' in err)) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function isRetryableRenameCode(code: string | undefined): boolean {
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
}

function isNonNegFinite(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function normalizeRangeDays(payload?: UsageRollupPayload): number {
  const rawRange = typeof payload === 'object' && payload !== null ? payload.rangeDays : undefined;
  return typeof rawRange === 'number' && Number.isFinite(rawRange) && rawRange > 0
    ? Math.min(3650, Math.floor(rawRange))
    : 0;
}

function stripWinExtendedPrefix(p: string): string {
  return /^\\\\\?\\[a-zA-Z]:\\/.test(p) ? p.slice(4) : p;
}

function isSubpathRelative(rel: string): boolean {
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function collectTrustedRoots(): string[] {
  const roots: string[] = [];
  const addRoot = (candidate: string | undefined, allowSelfSymlink: boolean): void => {
    if (typeof candidate !== 'string' || candidate.trim().length === 0) return;
    const resolved = path.resolve(candidate);
    try {
      const lst = fs.lstatSync(resolved);
      if (lst.isSymbolicLink()) {
        if (!allowSelfSymlink) return;
        const st = fs.statSync(resolved);
        if (!st.isDirectory()) return;
      } else if (!lst.isDirectory()) {
        return;
      }
      if (!roots.includes(resolved)) roots.push(resolved);
    } catch {
      return;
    }
    try {
      const real = path.resolve(stripWinExtendedPrefix(fs.realpathSync(resolved)));
      if (!roots.includes(real)) roots.push(real);
    } catch {
      void 0;
    }
  };

  addRoot(os.tmpdir(), true);
  addRoot(os.homedir(), true);
  addRoot(process.env.LOCALAPPDATA, false);
  addRoot(process.env.XDG_STATE_HOME, false);
  return roots;
}

function assertSafeDirAncestors(targetDir: string, createMissing: boolean): boolean {
  try {
    const resolvedTarget = path.resolve(targetDir);
    const parsedTarget = path.parse(resolvedTarget);
    if (!parsedTarget.root) return false;

    const trustedRoots = collectTrustedRoots();
    let baseDir = parsedTarget.root;
    let bestRel = path.relative(parsedTarget.root, resolvedTarget);
    if (!isSubpathRelative(bestRel)) return false;

    for (const root of trustedRoots) {
      const rel = path.relative(root, resolvedTarget);
      if (isSubpathRelative(rel) && rel.length < bestRel.length) {
        baseDir = root;
        bestRel = rel;
      }
    }

    const segments = bestRel.length > 0 ? bestRel.split(path.sep).filter((s) => s.length > 0) : [];
    if (segments.length === 0) {
      return fs.statSync(resolvedTarget).isDirectory();
    }

    let cur = baseDir;
    for (const seg of segments) {
      if (seg === '.' || seg === '..') return false;
      cur = path.join(cur, seg);
      try {
        const st = fs.lstatSync(cur);
        if (st.isSymbolicLink() || !st.isDirectory()) return false;
      } catch (err) {
        if (getErrorCode(err) !== 'ENOENT' || !createMissing) return false;
        try {
          fs.mkdirSync(cur, { mode: 0o700 });
        } catch (mkErr) {
          if (getErrorCode(mkErr) !== 'EEXIST') return false;
        }
        const createdStat = fs.lstatSync(cur);
        if (createdStat.isSymbolicLink() || !createdStat.isDirectory()) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function parseCachedDailyBuckets(raw: unknown): HomeDailyBucket[] | null {
  if (!Array.isArray(raw) || raw.length > 3650) return null;
  const out: HomeDailyBucket[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const d = item as Record<string, unknown>;
    if (
      typeof d.date !== 'string' ||
      d.date.length === 0 ||
      !isNonNegFinite(d.messages) ||
      !isNonNegFinite(d.tokens) ||
      !isNonNegFinite(d.sessions)
    ) {
      return null;
    }
    out.push({
      date: d.date,
      messages: d.messages,
      tokens: d.tokens,
      sessions: d.sessions,
    });
  }
  return out;
}

function parseCachedModelUsages(raw: unknown): HomeModelUsage[] | null {
  if (!Array.isArray(raw) || raw.length > 1000) return null;
  const out: HomeModelUsage[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const m = item as Record<string, unknown>;
    if (
      typeof m.name !== 'string' ||
      m.name.length === 0 ||
      typeof m.brand !== 'string' ||
      !ALLOWED_MODEL_BRANDS.has(m.brand as HomeModelUsage['brand']) ||
      !isNonNegFinite(m.tokens) ||
      !isNonNegFinite(m.sessions) ||
      typeof m.share !== 'number' ||
      !Number.isFinite(m.share) ||
      m.share < 0 ||
      m.share > 1
    ) {
      return null;
    }
    out.push({
      name: m.name,
      brand: m.brand as HomeModelUsage['brand'],
      tokens: m.tokens,
      sessions: m.sessions,
      share: m.share,
    });
  }
  return out;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function formatLocalDay(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function dayStringToEpochDay(dayStr: string): number | null {
  if (dayStr.length !== 10 || dayStr.charCodeAt(4) !== 45 || dayStr.charCodeAt(7) !== 45) return null;
  const y = Number.parseInt(dayStr.slice(0, 4), 10);
  const m = Number.parseInt(dayStr.slice(5, 7), 10);
  const d = Number.parseInt(dayStr.slice(8, 10), 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

function epochDayToDayString(epochDay: number): string {
  const dt = new Date(epochDay * DAY_MS);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function normalizeModelName(raw: string): string {
  let cleaned = raw.replace(/^[\s"'\\]+|[\s"'\\]+$/g, '').replace(/\s+/g, ' ');
  if (!cleaned || !/[a-zA-Z0-9]/.test(cleaned)) return '';

  if (ORCHESTRATOR_RE.test(cleaned)) return 'Orchestrator';

  cleaned = cleaned.replace(DATE_STAMP_SUFFIX_RE, '').trim();
  for (let i = 0; i < 2; i += 1) {
    const next = cleaned.replace(PAREN_EFFORT_SUFFIX_RE, '').replace(WORD_EFFORT_SUFFIX_RE, '').trim();
    if (next === cleaned || !next) break;
    cleaned = next;
  }

  if (/\bcarbon\b/i.test(cleaned)) return 'Carbon';
  if (/\bneon\b/i.test(cleaned)) return 'Neon';
  if (/\bhydrogen\b/i.test(cleaned)) return 'Hydrogen';
  if (/\bhelium\b/i.test(cleaned)) return 'Helium';
  if (/\bargon\b/i.test(cleaned)) return 'Argon';

  if (/\bflash[-\s]?lite\b/i.test(cleaned)) {
    const ver = /\b(\d+(?:\.\d+)?)\b/.exec(cleaned)?.[1];
    return ver ? `Flash Lite ${ver}` : 'Flash Lite';
  }
  if (/\bflash\b/i.test(cleaned)) {
    const ver = /\b(\d+(?:\.\d+)?)\b/.exec(cleaned)?.[1];
    return ver ? `Flash ${ver}` : 'Flash';
  }
  if (/\bgemini\b/i.test(cleaned) && /\bpro\b/i.test(cleaned)) {
    const ver = /\b(\d+(?:\.\d+)?)\b/.exec(cleaned)?.[1];
    return ver ? `Gemini ${ver} Pro` : 'Gemini Pro';
  }

  const claudeTierMatch = /\b(opus|sonnet|haiku)\b/i.exec(cleaned);
  if (claudeTierMatch?.[1]) {
    const tierLower = claudeTierMatch[1].toLowerCase();
    const tier = `${tierLower.charAt(0).toUpperCase()}${tierLower.slice(1)}`;
    const verPair = /\b(\d+)[.-](\d)\b/.exec(cleaned);
    if (verPair) return `${tier} ${verPair[1]}.${verPair[2]}`;
    const verSingle = /\b(\d+)\b/.exec(cleaned);
    if (verSingle) return `${tier} ${verSingle[1]}`;
    return tier;
  }

  const gptMatch = /^gpt[-\s]?(\d+(?:\.\d+)?o?)(?:[-\s]+(codex|mini|nano|pro|turbo))?$/i.exec(cleaned);
  if (gptMatch?.[1]) {
    const ver = gptMatch[1].toLowerCase();
    const suffix = gptMatch[2];
    if (!suffix) return `GPT-${ver}`;
    const lowerSuffix = suffix.toLowerCase();
    const fmtSuffix =
      lowerSuffix === 'codex' ? ' Codex' : lowerSuffix === 'pro' ? ' Pro' : ` ${lowerSuffix}`;
    return `GPT-${ver}${fmtSuffix}`;
  }

  const oSeriesMatch = /^(o[134])(?:[-\s]+(mini|pro))?$/i.exec(cleaned);
  if (oSeriesMatch?.[1]) {
    const base = oSeriesMatch[1].toLowerCase();
    const suffix = oSeriesMatch[2]?.toLowerCase();
    return suffix ? `${base}-${suffix}` : base;
  }

  return cleaned;
}

export function classifyModelBrand(modelName: string): HomeModelUsage['brand'] {
  const trimmed = modelName.trim();
  if (CLAUDE_BRAND_RE.test(trimmed)) return 'claude';
  if (OPENAI_BRAND_RE.test(trimmed)) return 'openai';
  if (ORCHESTRATOR_RE.test(trimmed) || (/\bantigravity\b/i.test(trimmed) && !GEMINI_HINT_RE.test(trimmed))) {
    return 'antigravity';
  }
  return 'gemini';
}

function parseTimestamp(line: string, fallbackMs: number): { day: string; hour: number } {
  let ms = Number.NaN;
  const strMatch = CREATED_AT_STR_RE.exec(line);
  if (strMatch?.[1]) {
    ms = Date.parse(strMatch[1]);
  } else {
    const numMatch = CREATED_AT_NUM_RE.exec(line);
    if (numMatch?.[1]) {
      const rawNum = Number.parseInt(numMatch[1], 10);
      ms = rawNum < 10_000_000_000 ? rawNum * 1000 : rawNum;
    }
  }
  const dt = new Date(Number.isFinite(ms) ? ms : fallbackMs);
  return { day: formatLocalDay(dt), hour: dt.getHours() };
}

function processTranscriptLine(line: string, fallbackMs: number, summary: TranscriptSummary): void {
  if (!line || line.length < 10) return;
  const source = SOURCE_RE.exec(line)?.[1] ?? '';
  const type = TYPE_RE.exec(line)?.[1] ?? '';
  if (source === 'SYSTEM' || type === 'SYSTEM_MESSAGE' || type === 'GENERIC') return;

  const role = (ROLE_RE.exec(line)?.[1] ?? '').toLowerCase();
  const isUser =
    source === 'USER' ||
    source === 'USER_EXPLICIT' ||
    type === 'USER_INPUT' ||
    type === 'USER_MESSAGE' ||
    role === 'user';

  const inMatch = INPUT_TOKENS_RE.exec(line);
  const outMatch = OUTPUT_TOKENS_RE.exec(line);
  const cacheMatch = inMatch === null && outMatch === null ? CACHE_TOKENS_RE.exec(line) : null;
  const hasTokens = inMatch !== null || outMatch !== null || cacheMatch !== null;
  const tokens =
    (inMatch?.[1] ? Number.parseInt(inMatch[1], 10) : 0) +
    (outMatch?.[1] ? Number.parseInt(outMatch[1], 10) : 0);

  const isExplicitModelTurn =
    !isUser &&
    (source === 'MODEL' ||
      type === 'PLANNER_RESPONSE' ||
      type === 'MODEL_RESPONSE' ||
      role === 'model' ||
      role === 'assistant');
  const isModel = isExplicitModelTurn || (!isUser && hasTokens);

  if (!isUser && !isModel && !hasTokens) return;

  let isConversationalMessage = false;
  if (isUser) {
    summary.hasUserInput = true;
    isConversationalMessage = true;
  } else if (isExplicitModelTurn && !HAS_TOOL_CALLS_RE.test(line)) {
    if (type === 'PLANNER_RESPONSE' || HAS_CONTENT_KEY_RE.test(line)) {
      isConversationalMessage = HAS_CONTENT_RE.test(line);
    } else {
      isConversationalMessage = true;
    }
  }

  const { day, hour } = parseTimestamp(line, fallbackMs);
  let bucket = summary.days.get(day);
  if (!bucket) {
    bucket = {
      messages: 0,
      tokens: 0,
      turns: 0,
      hours: new Map<number, number>(),
      models: new Map<string, number>(),
    };
    summary.days.set(day, bucket);
  }

  summary.hasActivity = true;
  bucket.turns += 1;
  if (isConversationalMessage) {
    bucket.messages += 1;
  }
  if (isUser || isModel) {
    bucket.hours.set(hour, (bucket.hours.get(hour) ?? 0) + 1);
  }
  if (tokens > 0 && Number.isFinite(tokens)) {
    bucket.tokens += tokens;
  }
  const rawModel = MODEL_RE.exec(line)?.[1] ?? '';
  const modelName = rawModel ? normalizeModelName(rawModel) : '';
  if (modelName) {
    const addTokens = tokens > 0 && Number.isFinite(tokens) ? tokens : 0;
    bucket.models.set(modelName, (bucket.models.get(modelName) ?? 0) + addTokens);
  }
}

async function parseTranscriptBounded(
  filePath: string,
  fileSize: number,
  fallbackMs: number,
  bufs: WorkerBuffers,
): Promise<TranscriptSummary> {
  const summary: TranscriptSummary = {
    days: new Map<string, DayConversationStats>(),
    hasActivity: false,
    hasUserInput: false,
  };
  if (fileSize <= 0) return summary;
  const maxRead = Math.min(fileSize, MAX_FILE_BYTES);
  let fh: fs.promises.FileHandle | null = null;

  const { readBuf, headBuf, tailBuf } = bufs;
  let headLen = 0;
  let tailLen = 0;
  let totalLineBytes = 0;

  const appendSpan = (src: Buffer, start: number, end: number): void => {
    const spanLen = end - start;
    if (spanLen <= 0) return;
    totalLineBytes += spanLen;
    if (headLen < HEAD_SLICE_BYTES) {
      const toHead = Math.min(HEAD_SLICE_BYTES - headLen, spanLen);
      src.copy(headBuf, headLen, start, start + toHead);
      headLen += toHead;
    }
    if (spanLen >= TAIL_SLICE_BYTES) {
      src.copy(tailBuf, 0, end - TAIL_SLICE_BYTES, end);
      tailLen = TAIL_SLICE_BYTES;
    } else if (tailLen + spanLen <= TAIL_SLICE_BYTES) {
      src.copy(tailBuf, tailLen, start, end);
      tailLen += spanLen;
    } else {
      const keep = TAIL_SLICE_BYTES - spanLen;
      tailBuf.copy(tailBuf, 0, tailLen - keep, tailLen);
      src.copy(tailBuf, keep, start, end);
      tailLen = TAIL_SLICE_BYTES;
    }
  };

  const flushPartialLine = (): void => {
    if (totalLineBytes === 0) return;
    let lineStr: string;
    if (totalLineBytes <= HEAD_SLICE_BYTES) {
      const trimmedHeadLen = headLen > 0 && headBuf[headLen - 1] === 13 ? headLen - 1 : headLen;
      lineStr = headBuf.toString('utf8', 0, trimmedHeadLen);
    } else {
      const overlap = Math.max(0, HEAD_SLICE_BYTES + tailLen - totalLineBytes);
      const trimmedTailLen = tailLen > overlap && tailBuf[tailLen - 1] === 13 ? tailLen - 1 : tailLen;
      lineStr = `${headBuf.toString('utf8', 0, headLen)} ${tailBuf.toString('utf8', overlap, trimmedTailLen)}`;
    }
    headLen = 0;
    tailLen = 0;
    totalLineBytes = 0;
    processTranscriptLine(lineStr, fallbackMs, summary);
  };

  try {
    fh = await fs.promises.open(filePath, 'r');
    let offset = 0;
    let chunksRead = 0;
    while (offset < maxRead) {
      const toRead = Math.min(readBuf.byteLength, maxRead - offset);
      const { bytesRead } = await fh.read(readBuf, 0, toRead, offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
      chunksRead += 1;
      let cursor = 0;
      while (cursor < bytesRead) {
        const nl = readBuf.indexOf(10, cursor);
        if (nl === -1 || nl >= bytesRead) {
          appendSpan(readBuf, cursor, bytesRead);
          break;
        }
        if (totalLineBytes === 0 && nl - cursor <= MAX_INLINE_LINE_BYTES) {
          const end = nl > cursor && readBuf[nl - 1] === 13 ? nl - 1 : nl;
          if (end > cursor) {
            const lineStr = readBuf.toString('utf8', cursor, end);
            processTranscriptLine(lineStr, fallbackMs, summary);
          }
        } else {
          appendSpan(readBuf, cursor, nl);
          flushPartialLine();
        }
        cursor = nl + 1;
      }
      if (chunksRead % YIELD_EVERY_CHUNKS === 0 && offset < maxRead) {
        await new Promise<void>((r) => setImmediate(r));
      }
    }
    if (offset >= fileSize && totalLineBytes > 0) {
      flushPartialLine();
    }
  } catch {
    void 0;
  } finally {
    if (fh !== null) {
      try { await fh.close(); } catch { void 0; }
    }
  }

  return summary;
}

function buildHeatmapDaily(
  todayEpoch: number,
  dailyMap: Map<string, { messages: number; tokens: number; sessions: number }>,
): HomeDailyBucket[] {
  const out: HomeDailyBucket[] = [];
  const startEpoch = todayEpoch - (HEATMAP_DAYS - 1);
  for (let ep = startEpoch; ep <= todayEpoch; ep += 1) {
    const date = epochDayToDayString(ep);
    const hit = dailyMap.get(date);
    out.push({
      date,
      messages: hit?.messages ?? 0,
      tokens: hit?.tokens ?? 0,
      sessions: hit?.sessions ?? 0,
    });
  }
  return out;
}

function computeStreaks(sortedEpochDays: number[], todayEpoch: number): { currentStreak: number; longestStreak: number } {
  if (sortedEpochDays.length === 0) return { currentStreak: 0, longestStreak: 0 };
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sortedEpochDays.length; i += 1) {
    const prev = sortedEpochDays[i - 1] ?? 0;
    const curr = sortedEpochDays[i] ?? 0;
    if (curr === prev + 1) {
      run += 1;
      if (run > longest) longest = run;
    } else if (curr > prev + 1) {
      run = 1;
    }
  }
  const lastDay = sortedEpochDays[sortedEpochDays.length - 1] ?? 0;
  if (lastDay < todayEpoch - 1) return { currentStreak: 0, longestStreak: longest };
  let current = 1;
  for (let i = sortedEpochDays.length - 1; i > 0; i -= 1) {
    const curr = sortedEpochDays[i] ?? 0;
    const prev = sortedEpochDays[i - 1] ?? 0;
    if (curr - prev === 1) current += 1;
    else break;
  }
  return { currentStreak: current, longestStreak: longest };
}

export function createUsageRollupReader(
  brainRoot?: string,
  options?: UsageRollupReaderOptions,
): UsageRollupReader {
  const resolvedRoot = path.resolve(brainRoot ?? defaultBrainRoot());
  const resolvedCachePath =
    typeof options?.cachePath === 'string' && options.cachePath.trim().length > 0
      ? path.resolve(options.cachePath)
      : null;
  const workerBufs: WorkerBuffers[] = Array.from({ length: MAX_IO_CONCURRENCY }, () => ({
    readBuf: Buffer.allocUnsafe(READ_CHUNK_BYTES),
    headBuf: Buffer.allocUnsafe(HEAD_SLICE_BYTES),
    tailBuf: Buffer.allocUnsafe(TAIL_SLICE_BYTES),
  }));
  const perDirCache = new Map<string, CachedTranscript>();
  const rollupCache = new Map<number, CachedRollupEntry>();
  const diskRollups = new Map<number, HomeUsageRollup>();
  const coldServedRanges = new Set<number>();
  const inFlight = new Map<number, Promise<HomeUsageRollup>>();
  let diskCacheLoaded = false;
  let diskCacheExisted = false;
  let initialSyncDone = false;
  let writeSeq = 0;
  let persistChain: Promise<void> = Promise.resolve();
  let syncInFlight: Promise<{ available: boolean; sig: string; dirty: boolean }> | null = null;
  let trackedDirs: TrackedTranscriptDir[] = [];
  let lastBrainMtimeMs = -1;
  let lastFullScanAt = 0;

  const loadDiskCacheOnce = (): void => {
    if (diskCacheLoaded) return;
    diskCacheLoaded = true;
    if (!resolvedCachePath) return;
    try {
      if (!assertSafeDirAncestors(path.dirname(resolvedCachePath), false)) return;
      const preStat = fs.lstatSync(resolvedCachePath);
      if (preStat.isSymbolicLink() || !preStat.isFile()) return;
      let rawText = '';
      let fd = -1;
      try {
        fd = fs.openSync(
          resolvedCachePath,
          fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
        );
        const fileStat = fs.fstatSync(fd);
        if (
          fileStat.isSymbolicLink() ||
          !fileStat.isFile() ||
          fileStat.size <= 0 ||
          fileStat.size > MAX_DISK_CACHE_BYTES
        ) {
          return;
        }
        rawText = fs.readFileSync(fd, 'utf8');
      } finally {
        if (fd >= 0) {
          try { fs.closeSync(fd); } catch { void 0; }
        }
      }
      if (!rawText || Buffer.byteLength(rawText, 'utf8') > MAX_DISK_CACHE_BYTES) return;
      const raw = JSON.parse(rawText) as unknown;
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return;
      const parsed = raw as Record<string, unknown>;
      if (parsed.v !== DISK_CACHE_VERSION) return;
      if (typeof parsed.dirs !== 'object' || parsed.dirs === null || Array.isArray(parsed.dirs)) return;
      if (typeof parsed.rollups !== 'object' || parsed.rollups === null || Array.isArray(parsed.rollups)) return;

      const rawDirs = parsed.dirs as Record<string, unknown>;
      for (const [dirId, entry] of Object.entries(rawDirs)) {
        if (perDirCache.size >= MAX_TRANSCRIPT_CACHE) break;
        if (!dirId || dirId === '__proto__' || dirId === 'constructor' || dirId === 'prototype') continue;
        if (!Array.isArray(entry) || entry.length < 5) continue;
        const tuple = entry as unknown[];
        const mtimeMs = tuple[0];
        const size = tuple[1];
        const hasAct = tuple[2];
        const hasUsr = tuple[3];
        const rawDays = tuple[4];
        if (
          typeof mtimeMs !== 'number' ||
          !Number.isFinite(mtimeMs) ||
          typeof size !== 'number' ||
          !Number.isFinite(size) ||
          size < 0 ||
          typeof hasAct !== 'number' ||
          !Number.isFinite(hasAct) ||
          typeof hasUsr !== 'number' ||
          !Number.isFinite(hasUsr) ||
          !Array.isArray(rawDays)
        ) {
          continue;
        }
        const days = new Map<string, DayConversationStats>();
        for (const dayTuple of rawDays) {
          if (!Array.isArray(dayTuple) || dayTuple.length < 6) continue;
          const dt = dayTuple as unknown[];
          const dayStr = dt[0];
          const messages = dt[1];
          const tokens = dt[2];
          const turns = dt[3];
          const rawHours = dt[4];
          const rawModels = dt[5];
          if (
            typeof dayStr !== 'string' ||
            dayStringToEpochDay(dayStr) === null ||
            typeof messages !== 'number' ||
            !Number.isFinite(messages) ||
            messages < 0 ||
            typeof tokens !== 'number' ||
            !Number.isFinite(tokens) ||
            tokens < 0 ||
            typeof turns !== 'number' ||
            !Number.isFinite(turns) ||
            turns < 0 ||
            !Array.isArray(rawHours) ||
            !Array.isArray(rawModels)
          ) {
            continue;
          }
          const hours = new Map<number, number>();
          for (const hp of rawHours) {
            if (!Array.isArray(hp) || hp.length < 2) continue;
            const hTuple = hp as unknown[];
            const hr = hTuple[0];
            const cnt = hTuple[1];
            if (typeof hr === 'number' && Number.isFinite(hr) && typeof cnt === 'number' && Number.isFinite(cnt)) {
              hours.set(hr, cnt);
            }
          }
          const models = new Map<string, number>();
          for (const mp of rawModels) {
            if (!Array.isArray(mp) || mp.length < 2) continue;
            const mTuple = mp as unknown[];
            const mName = mTuple[0];
            const mTok = mTuple[1];
            if (typeof mName === 'string' && mName.length > 0 && typeof mTok === 'number' && Number.isFinite(mTok)) {
              models.set(mName, mTok);
            }
          }
          days.set(dayStr, { messages, tokens, turns, hours, models });
        }
        perDirCache.set(dirId, {
          mtimeMs: Math.trunc(mtimeMs),
          size,
          summary: {
            days,
            hasActivity: hasAct !== 0,
            hasUserInput: hasUsr !== 0,
          },
        });
      }

      const rawRollups = parsed.rollups as Record<string, unknown>;
      for (const [key, val] of Object.entries(rawRollups)) {
        if (!/^\d+$/.test(key)) continue;
        const rangeKey = Number.parseInt(key, 10);
        if (!Number.isFinite(rangeKey) || rangeKey < 0 || rangeKey > 3650) continue;
        if (typeof val !== 'object' || val === null || Array.isArray(val)) continue;
        const r = val as Record<string, unknown>;
        if (
          !isNonNegFinite(r.sessions) ||
          !isNonNegFinite(r.messages) ||
          !isNonNegFinite(r.totalTokens) ||
          !isNonNegFinite(r.activeDays) ||
          !isNonNegFinite(r.currentStreak) ||
          !isNonNegFinite(r.longestStreak) ||
          !isNonNegFinite(r.updatedAt)
        ) {
          continue;
        }
        let peakHour: number | null = null;
        if (r.peakHour !== null && r.peakHour !== undefined) {
          if (typeof r.peakHour !== 'number' || !Number.isFinite(r.peakHour) || r.peakHour < 0 || r.peakHour >= 24) {
            continue;
          }
          peakHour = r.peakHour;
        }
        let favoriteModel: string | null = null;
        if (r.favoriteModel !== null && r.favoriteModel !== undefined) {
          if (typeof r.favoriteModel !== 'string') continue;
          favoriteModel = r.favoriteModel;
        }
        const daily = parseCachedDailyBuckets(r.daily);
        const models = parseCachedModelUsages(r.models);
        if (daily === null || models === null) continue;
        diskRollups.set(rangeKey, {
          sessions: r.sessions,
          messages: r.messages,
          totalTokens: r.totalTokens,
          activeDays: r.activeDays,
          currentStreak: r.currentStreak,
          longestStreak: r.longestStreak,
          peakHour,
          favoriteModel,
          daily,
          models,
          updatedAt: r.updatedAt,
        });
      }

      diskCacheExisted = true;
    } catch {
      return;
    }
  };

  const saveDiskCache = (): void => {
    if (!resolvedCachePath) return;
    const cacheFilePath = resolvedCachePath;
    persistChain = persistChain
      .then(async () => {
        const dirPath = path.dirname(cacheFilePath);
        if (!assertSafeDirAncestors(dirPath, true)) return;
        try {
          const existingStat = fs.lstatSync(cacheFilePath);
          if (existingStat.isSymbolicLink() || !existingStat.isFile()) return;
        } catch (err) {
          if (getErrorCode(err) !== 'ENOENT') return;
        }

        const dirs = Object.create(null) as Record<string, SerializedDirEntry>;
        for (const [dirId, cached] of perDirCache) {
          const daysArr: SerializedDayStats[] = [];
          for (const [dayStr, stats] of cached.summary.days) {
            const hoursArr: Array<[number, number]> = [];
            for (const [hr, cnt] of stats.hours) {
              hoursArr.push([hr, cnt]);
            }
            const modelsArr: Array<[string, number]> = [];
            for (const [mName, mTokens] of stats.models) {
              modelsArr.push([mName, mTokens]);
            }
            daysArr.push([dayStr, stats.messages, stats.tokens, stats.turns, hoursArr, modelsArr]);
          }
          dirs[dirId] = [
            cached.mtimeMs,
            cached.size,
            cached.summary.hasActivity ? 1 : 0,
            cached.summary.hasUserInput ? 1 : 0,
            daysArr,
          ];
        }

        const rollups = Object.create(null) as Record<string, HomeUsageRollup>;
        for (const [rangeKey, r] of diskRollups) {
          rollups[String(rangeKey)] = r;
        }

        const payloadJson = JSON.stringify({ v: DISK_CACHE_VERSION, dirs, rollups });
        if (Buffer.byteLength(payloadJson, 'utf8') > MAX_DISK_CACHE_BYTES) return;
        const tmpPath = `${cacheFilePath}.${process.pid}.${Date.now()}.${++writeSeq}.tmp`;
        let cleanupTmp = false;
        try {
          try {
            await fs.promises.writeFile(tmpPath, payloadJson, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
            cleanupTmp = true;
          } catch (writeErr) {
            if (getErrorCode(writeErr) !== 'EEXIST') cleanupTmp = true;
            throw writeErr;
          }
          try {
            await fs.promises.rename(tmpPath, cacheFilePath);
            cleanupTmp = false;
          } catch (renameErr) {
            if (isRetryableRenameCode(getErrorCode(renameErr))) {
              await new Promise<void>((r) => setTimeout(r, RENAME_RETRY_DELAY_MS));
              try {
                await fs.promises.rename(tmpPath, cacheFilePath);
                cleanupTmp = false;
              } catch (retryErr) {
                if (!isRetryableRenameCode(getErrorCode(retryErr))) throw retryErr;
                if (!assertSafeDirAncestors(dirPath, false)) throw retryErr;
                try {
                  const targetStat = fs.lstatSync(cacheFilePath);
                  if (targetStat.isSymbolicLink() || !targetStat.isFile()) throw retryErr;
                  await fs.promises.unlink(cacheFilePath);
                } catch (unlinkErr) {
                  if (getErrorCode(unlinkErr) !== 'ENOENT') throw unlinkErr;
                }
                await fs.promises.rename(tmpPath, cacheFilePath);
                cleanupTmp = false;
              }
            } else {
              throw renameErr;
            }
          }
          diskCacheExisted = true;
        } finally {
          if (cleanupTmp) {
            try { await fs.promises.unlink(tmpPath); } catch { void 0; }
          }
        }
      })
      .catch(() => void 0);
  };

  const scanConversationDirs = async (brainMtimeMs: number, now: number): Promise<boolean> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(resolvedRoot, { withFileTypes: true });
    } catch {
      trackedDirs = [];
      lastBrainMtimeMs = brainMtimeMs;
      lastFullScanAt = now;
      return false;
    }
    const dirNames: string[] = [];
    const limit = Math.min(entries.length, MAX_READDIR_ENTRIES);
    for (let i = 0; i < limit; i += 1) {
      const entry = entries[i];
      if (entry && entry.isDirectory()) dirNames.push(entry.name);
    }
    const candidates: TrackedTranscriptDir[] = [];
    let batchIdx = 0;
    for (let i = 0; i < dirNames.length; i += MAX_IO_CONCURRENCY) {
      const batch = dirNames.slice(i, i + MAX_IO_CONCURRENCY);
      const batchCandidates = await Promise.all(
        batch.map(async (name) => {
          const transcriptPath = path.join(resolvedRoot, name, '.system_generated', 'logs', 'transcript.jsonl');
          try {
            const tStat = await fs.promises.stat(transcriptPath);
            if (tStat.isFile()) {
              return {
                id: name,
                transcriptPath,
                transcriptMtimeMs: Math.trunc(tStat.mtimeMs),
                transcriptSize: tStat.size,
              };
            }
          } catch {
            void 0;
          }
          return null;
        }),
      );
      for (const item of batchCandidates) {
        if (item !== null) candidates.push(item);
      }
      batchIdx += 1;
      if (batchIdx % YIELD_EVERY_STAT_BATCHES === 0 && i + MAX_IO_CONCURRENCY < dirNames.length) {
        await new Promise<void>((r) => setImmediate(r));
      }
    }
    candidates.sort((a, b) => b.transcriptMtimeMs - a.transcriptMtimeMs);
    trackedDirs = candidates.length > MAX_CONVERSATION_DIRS ? candidates.slice(0, MAX_CONVERSATION_DIRS) : candidates;

    let pruned = false;
    if (perDirCache.size > 0) {
      const keepIds = new Set<string>();
      for (const item of trackedDirs) keepIds.add(item.id);
      for (const key of perDirCache.keys()) {
        if (!keepIds.has(key)) {
          perDirCache.delete(key);
          pruned = true;
        }
      }
    }

    lastBrainMtimeMs = brainMtimeMs;
    lastFullScanAt = now;
    return pruned;
  };

  const computeWatchSignature = async (brainMtimeMs: number): Promise<{ changed: boolean; missing: boolean; sig: string }> => {
    const parts: string[] = [`b:${Math.trunc(brainMtimeMs)}:${trackedDirs.length}`];
    let changed = Math.trunc(brainMtimeMs) !== Math.trunc(lastBrainMtimeMs);
    let missing = false;
    const checkCount = Math.min(trackedDirs.length, FAST_STAT_CHECK_LIMIT);
    const subset = trackedDirs.slice(0, checkCount);
    for (let i = 0; i < subset.length; i += MAX_IO_CONCURRENCY) {
      const batch = subset.slice(i, i + MAX_IO_CONCURRENCY);
      const batchParts = await Promise.all(
        batch.map(async (item) => {
          try {
            const tStat = await fs.promises.stat(item.transcriptPath);
            const tMtime = Math.trunc(tStat.mtimeMs);
            if (tMtime !== item.transcriptMtimeMs || tStat.size !== item.transcriptSize) {
              item.transcriptMtimeMs = tMtime;
              item.transcriptSize = tStat.size;
              changed = true;
            }
            return `${item.id}:${tMtime}:${tStat.size}`;
          } catch {
            changed = true;
            missing = true;
            return `${item.id}:missing`;
          }
        }),
      );
      parts.push(...batchParts);
      if (i + MAX_IO_CONCURRENCY < subset.length) {
        await new Promise<void>((r) => setImmediate(r));
      }
    }
    return { changed, missing, sig: parts.join('|') };
  };

  const syncTranscriptState = (): Promise<{ available: boolean; sig: string; dirty: boolean }> => {
    if (syncInFlight) return syncInFlight;
    const task = (async (): Promise<{ available: boolean; sig: string; dirty: boolean }> => {
      const scanNow = Date.now();
      let brainStat: fs.Stats;
      try {
        brainStat = await fs.promises.stat(resolvedRoot);
        if (!brainStat.isDirectory()) throw new Error('Not a directory');
      } catch {
        initialSyncDone = true;
        return { available: false, sig: '', dirty: false };
      }

      const brainMtimeMs = Math.trunc(brainStat.mtimeMs);
      const prevBrainMtimeMs = lastBrainMtimeMs;
      const needFullScan =
        lastFullScanAt === 0 ||
        brainMtimeMs !== lastBrainMtimeMs ||
        scanNow - lastFullScanAt >= ROLLUP_CACHE_TTL_MS;

      let pruned = false;
      if (needFullScan) {
        pruned = (await scanConversationDirs(brainMtimeMs, scanNow)) || pruned;
      }

      let watch = await computeWatchSignature(brainMtimeMs);
      if (!needFullScan && (watch.missing || (watch.changed && brainMtimeMs !== lastBrainMtimeMs))) {
        pruned = (await scanConversationDirs(brainMtimeMs, scanNow)) || pruned;
        watch = await computeWatchSignature(brainMtimeMs);
        watch.changed = true;
      }
      if (
        pruned ||
        watch.changed ||
        (needFullScan && prevBrainMtimeMs !== -1 && brainMtimeMs !== prevBrainMtimeMs)
      ) {
        rollupCache.clear();
      }

      const staleDirs: TrackedTranscriptDir[] = [];
      for (const dir of trackedDirs) {
        const cached = perDirCache.get(dir.id);
        if (!cached || cached.mtimeMs !== dir.transcriptMtimeMs || cached.size !== dir.transcriptSize) {
          staleDirs.push(dir);
        }
      }

      if (staleDirs.length > 0) {
        rollupCache.clear();
      }

      for (let i = 0; i < staleDirs.length; i += MAX_IO_CONCURRENCY) {
        const batch = staleDirs.slice(i, i + MAX_IO_CONCURRENCY);
        const parsedBatch = await Promise.all(
          batch.map(async (dir, idx) => {
            const bufs = workerBufs[idx] ?? {
              readBuf: Buffer.allocUnsafe(READ_CHUNK_BYTES),
              headBuf: Buffer.allocUnsafe(HEAD_SLICE_BYTES),
              tailBuf: Buffer.allocUnsafe(TAIL_SLICE_BYTES),
            };
            const summary = await parseTranscriptBounded(
              dir.transcriptPath,
              dir.transcriptSize,
              dir.transcriptMtimeMs,
              bufs,
            );
            return { dir, summary };
          }),
        );
        for (const { dir, summary } of parsedBatch) {
          const cached: CachedTranscript = {
            mtimeMs: dir.transcriptMtimeMs,
            size: dir.transcriptSize,
            summary,
          };
          if (perDirCache.size >= MAX_TRANSCRIPT_CACHE && !perDirCache.has(dir.id)) {
            const oldest = perDirCache.keys().next().value;
            if (typeof oldest === 'string') perDirCache.delete(oldest);
          }
          perDirCache.set(dir.id, cached);
        }
        if (i + MAX_IO_CONCURRENCY < staleDirs.length) {
          await new Promise<void>((r) => setImmediate(r));
        }
      }

      const dirty = staleDirs.length > 0 || pruned;
      if (dirty) {
        diskRollups.clear();
      }
      initialSyncDone = true;
      return { available: true, sig: watch.sig, dirty };
    })().finally(() => {
      if (syncInFlight === task) syncInFlight = null;
    });
    syncInFlight = task;
    return task;
  };

  const computeRangeRollup = async (rangeDays: number): Promise<HomeUsageRollup> => {
    const sync = await syncTranscriptState();
    const now = Date.now();
    const todayStr = formatLocalDay(new Date(now));
    const todayEpoch = dayStringToEpochDay(todayStr) ?? Math.floor(now / DAY_MS);

    if (!sync.available) {
      return {
        sessions: 0,
        messages: 0,
        totalTokens: 0,
        activeDays: 0,
        currentStreak: 0,
        longestStreak: 0,
        peakHour: null,
        favoriteModel: null,
        daily: buildHeatmapDaily(todayEpoch, new Map()),
        models: [],
        updatedAt: now,
      };
    }

    const hit = rollupCache.get(rangeDays);
    if (hit && hit.signature === sync.sig && now - hit.cachedAt < ROLLUP_CACHE_TTL_MS) {
      return hit.rollup;
    }

    const cutoffEpoch = rangeDays > 0 ? todayEpoch - (rangeDays - 1) : Number.NEGATIVE_INFINITY;
    const heatmapCutoffEpoch = todayEpoch - (HEATMAP_DAYS - 1);

    let sessions = 0;
    let messages = 0;
    let totalTokens = 0;
    const activeEpochSet = new Set<number>();
    const hourCounts = new Float64Array(24);
    const modelTotals = new Map<string, { tokens: number; sessions: number }>();
    const heatmapMap = new Map<string, { messages: number; tokens: number; sessions: number }>();

    for (const dir of trackedDirs) {
      const cached = perDirCache.get(dir.id);
      if (!cached || !cached.summary.hasActivity) continue;

      const isUserSession = cached.summary.hasUserInput;
      let activeInRange = false;
      const modelsUsedInSession = new Set<string>();

      for (const [dayStr, stats] of cached.summary.days) {
        const ep = dayStringToEpochDay(dayStr);
        if (ep === null) continue;
        if (stats.turns === 0 && stats.messages === 0 && stats.tokens === 0 && stats.models.size === 0) continue;

        if (ep >= heatmapCutoffEpoch && ep <= todayEpoch) {
          let hm = heatmapMap.get(dayStr);
          if (!hm) {
            hm = { messages: 0, tokens: 0, sessions: 0 };
            heatmapMap.set(dayStr, hm);
          }
          if (isUserSession) {
            hm.messages += stats.messages;
            hm.sessions += 1;
          }
          hm.tokens += stats.tokens;
        }

        if (ep < cutoffEpoch || ep > todayEpoch + 1) continue;

        activeInRange = true;
        activeEpochSet.add(ep);
        if (isUserSession) {
          messages += stats.messages;
        }
        totalTokens += stats.tokens;

        for (const [hr, cnt] of stats.hours) {
          if (hr >= 0 && hr < 24) hourCounts[hr] = (hourCounts[hr] ?? 0) + cnt;
        }
        for (const [mName, mTokens] of stats.models) {
          modelsUsedInSession.add(mName);
          let entry = modelTotals.get(mName);
          if (!entry) {
            entry = { tokens: 0, sessions: 0 };
            modelTotals.set(mName, entry);
          }
          entry.tokens += mTokens;
        }
      }

      if (activeInRange && isUserSession) {
        sessions += 1;
        for (const mName of modelsUsedInSession) {
          const entry = modelTotals.get(mName);
          if (entry) entry.sessions += 1;
        }
      }
    }

    const sortedActiveEpochs = Array.from(activeEpochSet).sort((a, b) => a - b);
    const { currentStreak, longestStreak } = computeStreaks(sortedActiveEpochs, todayEpoch);

    let peakHour: number | null = null;
    let maxHourCount = 0;
    for (let h = 0; h < 24; h += 1) {
      const cnt = hourCounts[h] ?? 0;
      if (cnt > maxHourCount) {
        maxHourCount = cnt;
        peakHour = h;
      }
    }

    let sumModelTokens = 0;
    for (const m of modelTotals.values()) sumModelTokens += m.tokens;
    const denom = sumModelTokens > 0 ? sumModelTokens : 0;

    const models: HomeModelUsage[] = Array.from(modelTotals.entries())
      .map(([name, m]) => ({
        name,
        brand: classifyModelBrand(name),
        tokens: m.tokens,
        sessions: m.sessions,
        share: denom > 0 ? Math.min(1, Math.max(0, m.tokens / denom)) : 0,
      }))
      .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions || a.name.localeCompare(b.name));

    const rollup: HomeUsageRollup = {
      sessions,
      messages,
      totalTokens,
      activeDays: sortedActiveEpochs.length,
      currentStreak,
      longestStreak,
      peakHour,
      favoriteModel: models[0]?.name ?? null,
      daily: buildHeatmapDaily(todayEpoch, heatmapMap),
      models,
      updatedAt: now,
    };

    rollupCache.set(rangeDays, { cachedAt: now, signature: sync.sig, rollup });
    if (resolvedCachePath) {
      const prevRollup = diskRollups.get(rangeDays);
      const dayChanged =
        prevRollup?.daily[prevRollup.daily.length - 1]?.date !==
        rollup.daily[rollup.daily.length - 1]?.date;
      diskRollups.set(rangeDays, rollup);
      if (sync.dirty || !diskCacheExisted || !prevRollup || dayChanged) {
        saveDiskCache();
      }
    }
    return rollup;
  };

  const startOrJoinInFlight = (rangeDays: number): Promise<HomeUsageRollup> => {
    const existing = inFlight.get(rangeDays);
    if (existing) return existing;
    const task = computeRangeRollup(rangeDays).finally(() => {
      if (inFlight.get(rangeDays) === task) inFlight.delete(rangeDays);
    });
    inFlight.set(rangeDays, task);
    return task;
  };

  const warmup = (payload?: UsageRollupPayload): Promise<HomeUsageRollup> => {
    loadDiskCacheOnce();
    const rangeDays = normalizeRangeDays(payload);
    return startOrJoinInFlight(rangeDays);
  };

  const read = (payload?: UsageRollupPayload): Promise<HomeUsageRollup> => {
    loadDiskCacheOnce();
    const rangeDays = normalizeRangeDays(payload);
    if (!initialSyncDone && !coldServedRanges.has(rangeDays) && diskRollups.has(rangeDays)) {
      const snapshot = diskRollups.get(rangeDays)!;
      coldServedRanges.add(rangeDays);
      startOrJoinInFlight(rangeDays).catch(() => void 0);
      return Promise.resolve(snapshot);
    }
    return startOrJoinInFlight(rangeDays);
  };

  return { read, warmup };
}
