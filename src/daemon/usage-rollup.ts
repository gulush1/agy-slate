import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  HomeDailyBucket,
  HomeModelUsage,
  HomeUsageRollup,
  UsageRollupPayload,
} from '../shared/protocol';

const MAX_CONVERSATION_DIRS = 300;
const MAX_READDIR_ENTRIES = 4000;
const MAX_TRANSCRIPT_CACHE = 600;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const READ_CHUNK_BYTES = 64 * 1024;
const MAX_INLINE_LINE_BYTES = 8192;
const HEAD_SLICE_BYTES = 4096;
const TAIL_SLICE_BYTES = 1024;
const HEATMAP_DAYS = 182;
const ROLLUP_CACHE_TTL_MS = 30_000;
const FAST_STAT_CHECK_LIMIT = 8;
const MAX_IO_CONCURRENCY = 6;
const YIELD_EVERY_CHUNKS = 8;
const DAY_MS = 86_400_000;

const SOURCE_RE = /"source"\s*:\s*"([A-Z_]+)"/;
const TYPE_RE = /"type"\s*:\s*"([A-Z_]+)"/;
const ROLE_RE = /"role"\s*:\s*"([a-zA-Z_]+)"/;
const CREATED_AT_STR_RE = /"created_at"\s*:\s*"([^"]{10,40})"/;
const CREATED_AT_NUM_RE = /"created_at"\s*:\s*(\d{10,13})/;
const MODEL_RE = /"model"\s*:\s*"([^"]{1,120})"/;
const INPUT_TOKENS_RE = /"input_tokens"\s*:\s*(\d+)/;
const OUTPUT_TOKENS_RE = /"output_tokens"\s*:\s*(\d+)/;
const CACHE_TOKENS_RE = /"cache_read_tokens"\s*:\s*(\d+)/;

const CLAUDE_BRAND_RE = /\b(?:claude|anthropic|sonnet|opus|haiku)\b/i;
const OPENAI_BRAND_RE = /\b(?:gpt|openai|o[134]|codex|deepseek)\b|^gpt-/i;
const ORCHESTRATOR_RE = /\borchestrator\b/i;
const GEMINI_HINT_RE = /\b(?:gemini|neon|argon|carbon|hydrogen|helium|flash|pro)\b/i;

export interface UsageRollupReader {
  read(payload?: UsageRollupPayload): Promise<HomeUsageRollup>;
}

interface DayConversationStats {
  messages: number;
  tokens: number;
  hours: Map<number, number>;
  models: Map<string, number>;
}

interface TranscriptSummary {
  days: Map<string, DayConversationStats>;
  hasActivity: boolean;
}

interface CachedTranscript {
  mtimeMs: number;
  size: number;
  summary: TranscriptSummary;
}

interface TrackedTranscriptDir {
  id: string;
  dirPath: string;
  transcriptPath: string;
  dirMtimeMs: number;
  transcriptMtimeMs: number;
  transcriptSize: number;
  sortMtimeMs: number;
}

interface CachedRollupEntry {
  cachedAt: number;
  signature: string;
  rollup: HomeUsageRollup;
}

function defaultBrainRoot(): string {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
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

function processTranscriptLine(line: string, fallbackMs: number, days: Map<string, DayConversationStats>): boolean {
  if (!line || line.length < 10) return false;
  const source = SOURCE_RE.exec(line)?.[1] ?? '';
  const type = TYPE_RE.exec(line)?.[1] ?? '';
  const role = (ROLE_RE.exec(line)?.[1] ?? '').toLowerCase();

  const inMatch = INPUT_TOKENS_RE.exec(line);
  const outMatch = OUTPUT_TOKENS_RE.exec(line);
  const cacheMatch = CACHE_TOKENS_RE.exec(line);
  const hasTokens = inMatch !== null || outMatch !== null || cacheMatch !== null;
  const tokens =
    (inMatch?.[1] ? Number.parseInt(inMatch[1], 10) : 0) +
    (outMatch?.[1] ? Number.parseInt(outMatch[1], 10) : 0) +
    (cacheMatch?.[1] ? Number.parseInt(cacheMatch[1], 10) : 0);

  const isUser =
    source === 'USER' ||
    source === 'USER_EXPLICIT' ||
    type === 'USER_INPUT' ||
    type === 'USER_MESSAGE' ||
    role === 'user';
  const isModel =
    !isUser &&
    ((source === 'MODEL' && type !== 'GENERIC') ||
      type === 'PLANNER_RESPONSE' ||
      type === 'MODEL_RESPONSE' ||
      role === 'model' ||
      role === 'assistant' ||
      hasTokens);

  if (!isUser && !isModel && !hasTokens) return false;

  const { day, hour } = parseTimestamp(line, fallbackMs);
  let bucket = days.get(day);
  if (!bucket) {
    bucket = { messages: 0, tokens: 0, hours: new Map<number, number>(), models: new Map<string, number>() };
    days.set(day, bucket);
  }
  if (isUser || isModel) {
    bucket.messages += 1;
    bucket.hours.set(hour, (bucket.hours.get(hour) ?? 0) + 1);
  }
  if (tokens > 0 && Number.isFinite(tokens)) {
    bucket.tokens += tokens;
  }
  const modelName = MODEL_RE.exec(line)?.[1]?.trim() ?? '';
  if (modelName) {
    bucket.models.set(modelName, (bucket.models.get(modelName) ?? 0) + (tokens > 0 ? tokens : 0));
  }
  return true;
}

async function parseTranscriptBounded(
  filePath: string,
  fileSize: number,
  fallbackMs: number,
  readBuf: Buffer,
): Promise<TranscriptSummary> {
  const days = new Map<string, DayConversationStats>();
  if (fileSize <= 0) return { days, hasActivity: false };
  const maxRead = Math.min(fileSize, MAX_FILE_BYTES);
  let fh: fs.promises.FileHandle | null = null;
  let hasActivity = false;

  const headBuf = Buffer.allocUnsafe(HEAD_SLICE_BYTES);
  const tailBuf = Buffer.allocUnsafe(TAIL_SLICE_BYTES);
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
      lineStr = headBuf.toString('utf8', 0, headLen);
    } else {
      const overlap = Math.max(0, HEAD_SLICE_BYTES + tailLen - totalLineBytes);
      lineStr = `${headBuf.toString('utf8', 0, headLen)} ${tailBuf.toString('utf8', overlap, tailLen)}`;
    }
    headLen = 0;
    tailLen = 0;
    totalLineBytes = 0;
    if (processTranscriptLine(lineStr, fallbackMs, days)) hasActivity = true;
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
            if (processTranscriptLine(lineStr, fallbackMs, days)) hasActivity = true;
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

  return { days, hasActivity };
}

function buildHeatmapDaily(todayEpoch: number, dailyMap: Map<string, { messages: number; tokens: number; sessions: number }>): HomeDailyBucket[] {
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

export function createUsageRollupReader(brainRoot?: string): UsageRollupReader {
  const resolvedRoot = path.resolve(brainRoot ?? defaultBrainRoot());
  const workerBufs = Array.from({ length: MAX_IO_CONCURRENCY }, () => Buffer.allocUnsafe(READ_CHUNK_BYTES));
  const perDirCache = new Map<string, CachedTranscript>();
  const rollupCache = new Map<number, CachedRollupEntry>();
  const inFlight = new Map<number, Promise<HomeUsageRollup>>();
  let syncInFlight: Promise<{ available: boolean; sig: string }> | null = null;
  let trackedDirs: TrackedTranscriptDir[] = [];
  let lastBrainMtimeMs = -1;
  let lastFullScanAt = 0;

  const scanConversationDirs = async (brainMtimeMs: number, now: number): Promise<void> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(resolvedRoot, { withFileTypes: true });
    } catch {
      trackedDirs = [];
      lastBrainMtimeMs = brainMtimeMs;
      lastFullScanAt = now;
      return;
    }
    const dirNames: string[] = [];
    const limit = Math.min(entries.length, MAX_READDIR_ENTRIES);
    for (let i = 0; i < limit; i += 1) {
      const entry = entries[i];
      if (entry && entry.isDirectory()) dirNames.push(entry.name);
    }
    const candidates: Array<{ id: string; dirPath: string; transcriptPath: string; transcriptMtimeMs: number; transcriptSize: number }> = [];
    for (let i = 0; i < dirNames.length; i += MAX_IO_CONCURRENCY) {
      const batch = dirNames.slice(i, i + MAX_IO_CONCURRENCY);
      const batchCandidates = await Promise.all(
        batch.map(async (name) => {
          const dirPath = path.join(resolvedRoot, name);
          const transcriptPath = path.join(dirPath, '.system_generated', 'logs', 'transcript.jsonl');
          try {
            const tStat = await fs.promises.stat(transcriptPath);
            if (tStat.isFile()) {
              return {
                id: name,
                dirPath,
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
      if (i + MAX_IO_CONCURRENCY < dirNames.length) {
        await new Promise<void>((r) => setImmediate(r));
      }
    }
    candidates.sort((a, b) => b.transcriptMtimeMs - a.transcriptMtimeMs);
    const selected = candidates.slice(0, MAX_CONVERSATION_DIRS);
    const nextTracked: TrackedTranscriptDir[] = [];
    for (let i = 0; i < selected.length; i += MAX_IO_CONCURRENCY) {
      const batch = selected.slice(i, i + MAX_IO_CONCURRENCY);
      const batchTracked = await Promise.all(
        batch.map(async (item) => {
          let dirMtimeMs = item.transcriptMtimeMs;
          try {
            const dStat = await fs.promises.stat(item.dirPath);
            dirMtimeMs = Math.trunc(dStat.mtimeMs);
          } catch {
            void 0;
          }
          return {
            ...item,
            dirMtimeMs,
            sortMtimeMs: Math.max(item.transcriptMtimeMs, dirMtimeMs),
          };
        }),
      );
      nextTracked.push(...batchTracked);
      if (i + MAX_IO_CONCURRENCY < selected.length) {
        await new Promise<void>((r) => setImmediate(r));
      }
    }
    nextTracked.sort((a, b) => b.sortMtimeMs - a.sortMtimeMs);
    trackedDirs = nextTracked;
    lastBrainMtimeMs = brainMtimeMs;
    lastFullScanAt = now;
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
            const dStat = await fs.promises.stat(item.dirPath);
            const tMtime = Math.trunc(tStat.mtimeMs);
            const dMtime = Math.trunc(dStat.mtimeMs);
            if (tMtime !== item.transcriptMtimeMs || tStat.size !== item.transcriptSize || dMtime !== item.dirMtimeMs) {
              item.transcriptMtimeMs = tMtime;
              item.transcriptSize = tStat.size;
              item.dirMtimeMs = dMtime;
              item.sortMtimeMs = Math.max(tMtime, dMtime);
              changed = true;
            }
            return `${item.id}:${tMtime}:${tStat.size}:${dMtime}`;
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

  const syncTranscriptState = (): Promise<{ available: boolean; sig: string }> => {
    if (syncInFlight) return syncInFlight;
    const task = (async (): Promise<{ available: boolean; sig: string }> => {
      const scanNow = Date.now();
      let brainStat: fs.Stats;
      try {
        brainStat = await fs.promises.stat(resolvedRoot);
        if (!brainStat.isDirectory()) throw new Error('Not a directory');
      } catch {
        return { available: false, sig: '' };
      }

      const brainMtimeMs = Math.trunc(brainStat.mtimeMs);
      const prevBrainMtimeMs = lastBrainMtimeMs;
      const needFullScan =
        lastFullScanAt === 0 ||
        brainMtimeMs !== lastBrainMtimeMs ||
        scanNow - lastFullScanAt >= ROLLUP_CACHE_TTL_MS;

      if (needFullScan) {
        await scanConversationDirs(brainMtimeMs, scanNow);
      }

      let watch = await computeWatchSignature(brainMtimeMs);
      if (!needFullScan && (watch.missing || (watch.changed && brainMtimeMs !== lastBrainMtimeMs))) {
        await scanConversationDirs(brainMtimeMs, scanNow);
        watch = await computeWatchSignature(brainMtimeMs);
        watch.changed = true;
      }
      if (watch.changed || (needFullScan && prevBrainMtimeMs !== -1 && brainMtimeMs !== prevBrainMtimeMs)) {
        rollupCache.clear();
      }

      const staleDirs: TrackedTranscriptDir[] = [];
      for (const dir of trackedDirs) {
        const cached = perDirCache.get(dir.id);
        if (!cached || cached.mtimeMs !== dir.transcriptMtimeMs || cached.size !== dir.transcriptSize) {
          staleDirs.push(dir);
        }
      }

      for (let i = 0; i < staleDirs.length; i += MAX_IO_CONCURRENCY) {
        const batch = staleDirs.slice(i, i + MAX_IO_CONCURRENCY);
        const parsedBatch = await Promise.all(
          batch.map(async (dir, idx) => {
            const buf = workerBufs[idx] ?? Buffer.allocUnsafe(READ_CHUNK_BYTES);
            const summary = await parseTranscriptBounded(
              dir.transcriptPath,
              dir.transcriptSize,
              dir.transcriptMtimeMs,
              buf,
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

      return { available: true, sig: watch.sig };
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

      let activeInRange = false;
      const modelsUsedInSession = new Set<string>();

      for (const [dayStr, stats] of cached.summary.days) {
        const ep = dayStringToEpochDay(dayStr);
        if (ep === null) continue;

        if (ep >= heatmapCutoffEpoch && ep <= todayEpoch) {
          let hm = heatmapMap.get(dayStr);
          if (!hm) {
            hm = { messages: 0, tokens: 0, sessions: 0 };
            heatmapMap.set(dayStr, hm);
          }
          hm.messages += stats.messages;
          hm.tokens += stats.tokens;
          if (stats.messages > 0 || stats.tokens > 0) hm.sessions += 1;
        }

        if (ep < cutoffEpoch || ep > todayEpoch + 1) continue;
        if (stats.messages === 0 && stats.tokens === 0 && stats.models.size === 0) continue;

        activeInRange = true;
        activeEpochSet.add(ep);
        messages += stats.messages;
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

      if (activeInRange) {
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
    return rollup;
  };

  const read = (payload?: UsageRollupPayload): Promise<HomeUsageRollup> => {
    const rawRange = typeof payload === 'object' && payload !== null ? payload.rangeDays : undefined;
    const rangeDays =
      typeof rawRange === 'number' && Number.isFinite(rawRange) && rawRange > 0
        ? Math.min(3650, Math.floor(rawRange))
        : 0;
    const existing = inFlight.get(rangeDays);
    if (existing) return existing;
    const task = computeRangeRollup(rangeDays).finally(() => {
      if (inFlight.get(rangeDays) === task) inFlight.delete(rangeDays);
    });
    inFlight.set(rangeDays, task);
    return task;
  };

  return { read };
}
