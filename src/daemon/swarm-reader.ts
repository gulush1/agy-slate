import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  SwarmGroupSummary,
  SwarmOverviewPayload,
  SwarmOverviewResponse,
  SwarmOverviewSnapshot,
  SwarmWorkerSummary,
} from '../shared/protocol';

const CONVERSATION_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_BOARD_TAIL_BYTES = 256 * 1024;
const MAX_BOARD_LINES = 400;
const MAX_TRANSCRIPT_TAIL_BYTES = 16 * 1024;
const MAX_TRANSCRIPT_FALLBACK_BYTES = 48 * 1024;
const MAX_WORKING_TRANSCRIPTS = 24;
const MAX_WORKERS = 6;
const MAX_GROUPS = 6;
const MAX_CACHE_ENTRIES = 32;
const SWARM_FILES = ['plan.json', 'members.json', 'roster.json', 'state.json', 'swarm.json', 'board.jsonl'] as const;
const DONE_STATUSES = new Set(['done', 'completed', 'complete', 'finished', 'killed']);
const ERROR_STATUSES = new Set(['error', 'failed', 'stuck', 'blocked']);
const STOPPED_STATUSES = new Set(['stopped', 'paused']);
const WORKING_STATUSES = new Set(['working', 'running', 'in_progress', 'active']);
const WAITING_STATUSES = new Set(['waiting', 'idle', 'parked', 'sleeping', 'mentions', 'anything']);

export interface SwarmReader {
  read(payload: SwarmOverviewPayload): SwarmOverviewResponse;
}

interface BoardAgentInfo {
  lastSummary: string;
  hasDonePost: boolean;
  hasErrorPost: boolean;
  lastSeq: number;
}

interface ParsedBoard {
  agents: Map<string, BoardAgentInfo>;
  briefs: Map<string, string>;
}

interface RankedWorker {
  worker: SwarmWorkerSummary;
  rank: number;
  seq: number;
}

interface WorkingWorkerTranscriptRef {
  name: string;
  transcriptPath: string;
}

interface SwarmCacheEntry {
  etag: string;
  baseSig: string;
  workingWorkers: WorkingWorkerTranscriptRef[];
  snapshot: SwarmOverviewSnapshot;
}

const EFFORT_PAREN_SUFFIX_RE =
  /\s*(?:\(\s*(?:x-?high|extra[\s_-]+high|high|medium|med|low)\s*\)|[（(]\s*(?:超高|极高|超深|高思考|中思考|低思考|极低|最低|深度思考|思考中?|中等|高|中|低|自动)\s*[)）])\s*$/iu;
const EFFORT_WORD_SUFFIX_RE = /(?:[-_\s]+)(?:x-?high|extra[-_\s]+high|high|medium|med|low)\s*$/i;
const PROJECT_ROOT_PREFIX_RE =
  /^(?:\*\*)?(?:project\s+root|workspace|repo(?:sitory)?|working\s+dir(?:ectory)?)(?:\*\*)?\s*:[^.\n]*(?:\.\s*|$)/i;
const BOILERPLATE_BRIEF_LINE_RE =
  /^(?:(?:your\s+)?owned\s+files\b|files\s+you\s+own\b|(?:do\s+not|must\s+not)\s+touch\b|forbidden\s+files\b|speed\s*:|domain\s+rules\b|strict\s+rules\b|hard\s+rules\b|contract\s*:|constraints\s*:|exact\s+fixes(?:\s+required)?\s*:?\s*$)/i;
const SECTION_LABEL_ONLY_RE = /^[A-Z0-9 _/()-]{3,}:\s*$/;
const BULLET_PATH_LINE_RE =
  /^(?:[-*•]|\d+[.)])\s+`?(?:[a-zA-Z]:[\\/]|(?:\.\.?[\\/])?(?:src|test|tests|tools|dist|themes|docs|packages|lib|app|scripts)[\\/]|[\w./\\-]+\.(?:ts|tsx|js|mjs|cjs|css|json|md|html|java|py|go|rs)\b)/i;

function hasModelToken(lower: string, token: string): boolean {
  return new RegExp(`(?:^|[^a-z0-9])${token}(?:$|[^a-z0-9])`).test(lower);
}

export function formatShortModelName(raw: string): string {
  let stripped = raw.trim();
  if (!stripped) return '';

  let prev = '';
  while (stripped && stripped !== prev) {
    prev = stripped;
    stripped = stripped.replace(EFFORT_PAREN_SUFFIX_RE, '').trim();
  }
  prev = '';
  while (stripped && stripped !== prev) {
    prev = stripped;
    stripped = stripped.replace(EFFORT_WORD_SUFFIX_RE, '').trim();
  }
  if (!stripped) stripped = raw.trim();

  const lower = stripped.toLowerCase();

  if (hasModelToken(lower, 'orchestrator')) return 'Orchestrator';
  if (hasModelToken(lower, 'carbon')) return 'Carbon';
  if (hasModelToken(lower, 'helium')) return 'Helium';
  if (hasModelToken(lower, 'neon')) return 'Neon';
  if (hasModelToken(lower, 'hydrogen')) return 'Hydrogen';
  if (hasModelToken(lower, 'argon')) return 'Argon';

  if (hasModelToken(lower, 'opus')) return 'Opus';
  if (hasModelToken(lower, 'sonnet')) return 'Sonnet';
  if (hasModelToken(lower, 'haiku')) return 'Haiku';

  if (/(?:^|[^a-z0-9])flash[-_\s]+lite(?:$|[^a-z0-9])/.test(lower)) return 'Flash Lite';
  if (hasModelToken(lower, 'flash')) return 'Flash';
  if (hasModelToken(lower, 'gemini') && hasModelToken(lower, 'pro')) return 'Pro';

  if (/^(?:openai[-/\s]*)?gpt[-_\s]*5\.4(?:$|[^0-9])/i.test(stripped)) return 'GPT-5.4';
  if (/^(?:openai[-/\s]*)?gpt[-_\s]*4o(?:$|[^a-z0-9])/i.test(stripped)) return 'GPT-4o';

  const oExact = /^(?:openai[-/\s]*)?(o[134])$/i.exec(stripped);
  if (oExact?.[1]) return oExact[1].toUpperCase();
  if (/^o[134][-_\s]/i.test(stripped)) {
    return stripped.replace(/^o([134])/i, (_, digit: string) => `O${digit}`);
  }
  if (/^gpt[-_\s]/i.test(stripped)) {
    return stripped.replace(/^gpt[-_\s]*/i, 'GPT-');
  }

  return stripped;
}

function defaultBrainRoot(): string {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function asNumber(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function cleanOneLine(raw: string, maxLen = 120): string {
  const cleaned = raw
    .replace(/^@[a-zA-Z0-9_-]+\s+/, '')
    .replace(/^\[(?:done|error|blocked|failed)\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trimEnd()}…` : cleaned;
}

function readBoundedJson(filePath: string, size: number): unknown {
  if (size <= 0 || size > MAX_JSON_BYTES) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

function cleanBriefCandidate(line: string): string {
  const cleaned = line
    .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/\*\*/g, '')
    .replace(/:\s*$/, '')
    .trim();
  return cleanOneLine(cleaned, 120);
}

export function extractBriefSummary(body: string): string {
  const lines = body.split(/\r?\n/);
  let headingFallback = '';

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    if (/^[-*_]{3,}$/.test(line) || line.startsWith('```')) continue;

    if (PROJECT_ROOT_PREFIX_RE.test(line)) {
      line = line.replace(PROJECT_ROOT_PREFIX_RE, '').trim();
      if (!line) continue;
    }

    const headingMatch = /^#{1,6}\s+(.+)$/.exec(line);
    if (headingMatch) {
      if (!headingFallback && headingMatch[1]) {
        const headingText = headingMatch[1]
          .replace(/^part\s+\d+\s*:\s*/i, '')
          .replace(/\*\*/g, '')
          .trim();
        if (headingText && !BOILERPLATE_BRIEF_LINE_RE.test(headingText) && !SECTION_LABEL_ONLY_RE.test(`${headingText}:`)) {
          headingFallback = cleanOneLine(headingText, 120);
        }
      }
      continue;
    }

    if (BULLET_PATH_LINE_RE.test(line)) continue;

    const unbulleted = line
      .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
      .replace(/^\*\*|\*\*$/g, '')
      .trim();
    if (!unbulleted) continue;
    if (PROJECT_ROOT_PREFIX_RE.test(unbulleted)) {
      const rest = unbulleted.replace(PROJECT_ROOT_PREFIX_RE, '').trim();
      if (!rest) continue;
      const candidate = cleanBriefCandidate(rest);
      if (candidate) return candidate;
      continue;
    }
    if (BOILERPLATE_BRIEF_LINE_RE.test(unbulleted) || SECTION_LABEL_ONLY_RE.test(unbulleted)) continue;

    const candidate = cleanBriefCandidate(line);
    if (candidate) return candidate;
  }

  return headingFallback;
}

function unwrapToolArg(val: unknown): string {
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (typeof parsed === 'string') return parsed.trim();
    } catch {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (isRecord(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (isRecord(parsed)) return parsed;
      } catch {
        return {};
      }
    }
  }
  return {};
}

function extractPathBasename(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/\/+$/, '').trim();
  if (!cleaned) return '';
  const idx = cleaned.lastIndexOf('/');
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
}

function formatToolCallEntry(tc: Record<string, unknown>): { isFocus: boolean; text: string } | null {
  const name = asString(tc.name);
  if (!name) return null;
  const args = parseToolArgs(tc.args ?? tc.arguments);

  if (name === 'update_focus') {
    const focus = cleanOneLine(unwrapToolArg(args.focus ?? args.summary ?? args.status), 120);
    return focus ? { isFocus: true, text: focus } : null;
  }
  if (name === 'edit_file' || name === 'write_file') {
    const base = extractPathBasename(unwrapToolArg(args.Path ?? args.path ?? args.TargetFile ?? args.file_path));
    return { isFocus: false, text: base ? `Editing ${base}` : 'Editing file' };
  }
  if (name === 'read_file') {
    const base = extractPathBasename(unwrapToolArg(args.Path ?? args.path ?? args.AbsolutePath ?? args.file_path));
    return { isFocus: false, text: base ? `Reading ${base}` : 'Reading file' };
  }
  if (name === 'mcp_fastsh_run' || name === 'mcp_fastsh_run_batch' || name === 'run_command') {
    const summary = cleanOneLine(unwrapToolArg(args.toolSummary ?? args.summary ?? args.description), 120);
    return { isFocus: false, text: summary || 'Running shell command' };
  }
  if (name === 'post_message') {
    return { isFocus: false, text: 'Posting update' };
  }
  if (name === 'search_web') {
    return { isFocus: false, text: 'Searching web' };
  }

  const humanized = name.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return humanized ? { isFocus: false, text: `Running ${humanized}` } : null;
}

function extractFirstSentenceSnippet(raw: string, maxLen = 90): string {
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('```')) continue;
    const stripped = trimmed
      .replace(/^(?:#{1,6}\s+|[-*•]\s+)/, '')
      .replace(/\*\*/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!stripped) continue;
    const sentenceMatch = /^(.+?[.!?])(?:\s|$)/.exec(stripped);
    const sentence = sentenceMatch?.[1] ? sentenceMatch[1].trim() : stripped;
    return sentence.length > maxLen ? `${sentence.slice(0, maxLen - 1).trimEnd()}…` : sentence;
  }
  return '';
}

function parseTranscriptActivityChunk(raw: string): string {
  if (!raw) return '';
  const lines = raw.split('\n');
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i]?.trim();
    if (!line || line.charCodeAt(0) !== 123) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line) as unknown;
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;

    if (Array.isArray(parsed.tool_calls) && parsed.tool_calls.length > 0) {
      let fallbackTool = '';
      let waitFallback = '';
      for (let j = parsed.tool_calls.length - 1; j >= 0; j -= 1) {
        const tc = parsed.tool_calls[j];
        if (!isRecord(tc)) continue;
        const formatted = formatToolCallEntry(tc);
        if (!formatted) continue;
        if (formatted.isFocus) return formatted.text;
        const tcName = asString(tc.name);
        if (tcName === 'swarm_wait') {
          if (!waitFallback) waitFallback = formatted.text;
          continue;
        }
        if (!fallbackTool) fallbackTool = formatted.text;
      }
      if (fallbackTool) return fallbackTool;
      if (waitFallback) return waitFallback;
    }

    if (asString(parsed.type).toUpperCase() === 'PLANNER_RESPONSE') {
      const content = asString(parsed.content);
      if (content) {
        const snippet = extractFirstSentenceSnippet(content, 90);
        if (snippet) return snippet;
      }
    }
  }
  return '';
}

export function readTranscriptActivityTail(filePath: string, size: number): string {
  if (size <= 0) return '';
  let fd = -1;
  try {
    fd = fs.openSync(filePath, 'r');
    const readLen = Math.min(size, MAX_TRANSCRIPT_TAIL_BYTES);
    const offset = size - readLen;
    const buf = Buffer.allocUnsafe(readLen);
    const bytesRead = fs.readSync(fd, buf, 0, readLen, offset);
    const tailRaw = buf.toString('utf8', 0, bytesRead);
    let candidate = tailRaw;
    let firstNl = -1;
    if (offset > 0) {
      firstNl = tailRaw.indexOf('\n');
      candidate = firstNl >= 0 ? tailRaw.slice(firstNl + 1) : '';
    }
    const found = parseTranscriptActivityChunk(candidate);
    if (found || offset <= 0) return found;

    const prevLen = Math.min(offset, MAX_TRANSCRIPT_FALLBACK_BYTES);
    const prevOffset = offset - prevLen;
    const prevBuf = Buffer.allocUnsafe(prevLen);
    const prevRead = fs.readSync(fd, prevBuf, 0, prevLen, prevOffset);
    const prevHead = firstNl >= 0 ? tailRaw.slice(0, firstNl) : tailRaw;
    let combined = prevBuf.toString('utf8', 0, prevRead) + prevHead;
    if (prevOffset > 0) {
      const nl = combined.indexOf('\n');
      combined = nl >= 0 ? combined.slice(nl + 1) : '';
    }
    return parseTranscriptActivityChunk(combined);
  } catch {
    return '';
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch { void 0; }
    }
  }
}

function readBoardTail(filePath: string, size: number): ParsedBoard {
  const agents = new Map<string, BoardAgentInfo>();
  const briefs = new Map<string, string>();
  if (size <= 0) return { agents, briefs };
  let raw = '';
  let fd = -1;
  try {
    fd = fs.openSync(filePath, 'r');
    const readLen = Math.min(size, MAX_BOARD_TAIL_BYTES);
    const offset = size - readLen;
    const buf = Buffer.allocUnsafe(readLen);
    const bytesRead = fs.readSync(fd, buf, 0, readLen, offset);
    raw = buf.toString('utf8', 0, bytesRead);
    if (offset > 0) {
      const nl = raw.indexOf('\n');
      raw = nl >= 0 ? raw.slice(nl + 1) : '';
    }
  } catch {
    return { agents, briefs };
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch { void 0; }
    }
  }
  if (!raw) return { agents, briefs };
  const lines = raw.split('\n');
  const startIdx = Math.max(0, lines.length - MAX_BOARD_LINES);
  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i]?.trim();
    if (!line || line.charCodeAt(0) !== 123) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line) as unknown;
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    const agent = asString(parsed.agent);
    const text = asString(parsed.text);
    const kind = asString(parsed.kind).toLowerCase();
    const seq = asNumber(parsed.seq);
    if (!agent || !text) continue;
    const mentionMatch = /^@([a-zA-Z0-9_-]+)\s+([\s\S]+)$/.exec(text);
    if (mentionMatch && (kind === 'brief' || agent === 'coordinator')) {
      const target = mentionMatch[1] ?? '';
      const body = mentionMatch[2] ?? '';
      const briefSummary = extractBriefSummary(body);
      if (target && briefSummary) briefs.set(target, briefSummary);
    }
    if (kind === 'brief') continue;
    const stripped = text.replace(/^@[A-Za-z0-9_-]+\s+/, '').replace(/\*\*/g, '').trim();
    const hasDonePost =
      /(?:^|\s)\[done\](?:\s|$|:)/i.test(text) ||
      /^(?:done|completed|finished|готово)(?:\s*[:—–-]|$)/i.test(stripped);
    const hasErrorPost = /(?:^|\s)\[(?:error|blocked|failed)\](?:\s|$|:)/i.test(text);
    const prev = agents.get(agent);
    agents.set(agent, {
      lastSummary: cleanOneLine(text, 120) || prev?.lastSummary || '',
      hasDonePost: Boolean(prev?.hasDonePost) || hasDonePost,
      hasErrorPost: hasErrorPost || (Boolean(prev?.hasErrorPost) && !hasDonePost),
      lastSeq: Math.max(prev?.lastSeq ?? 0, seq),
    });
  }
  return { agents, briefs };
}

function isKilledMember(rec: Record<string, unknown>): boolean {
  if (rec.killed === true) return true;
  const directState = (asString(rec.state) || asString(rec.status)).toLowerCase();
  const phase = asString(rec.phase).toUpperCase();
  const desired = asString(rec.desired_state).toUpperCase();
  return directState === 'killed' || phase === 'KILLED' || desired === 'KILLED';
}

function resolveMemberState(rec: Record<string, unknown>, board: BoardAgentInfo | undefined): SwarmWorkerSummary['state'] {
  if (isKilledMember(rec)) return 'done';
  const directState = (asString(rec.state) || asString(rec.status)).toLowerCase();
  const phase = asString(rec.phase).toUpperCase();
  const desired = asString(rec.desired_state).toUpperCase();
  const wake = asString(rec.wake_mode).toLowerCase();

  if (ERROR_STATUSES.has(directState) || phase === 'ERROR' || phase === 'FAILED' || desired === 'ERROR') return 'error';
  if (DONE_STATUSES.has(directState)) return board?.hasErrorPost ? 'error' : 'done';
  if (STOPPED_STATUSES.has(directState) || phase === 'STOPPED' || desired === 'STOPPED') return 'stopped';
  if (WORKING_STATUSES.has(directState) || wake === 'working') return 'working';
  if (board?.hasDonePost) return 'done';
  if (board?.hasErrorPost) return 'error';
  if (WAITING_STATUSES.has(directState) || phase === 'RUNNING' || desired === 'RUNNING') return 'waiting';
  return 'stopped';
}

function stateRank(state: SwarmWorkerSummary['state']): number {
  if (state === 'error') return 0;
  if (state === 'working') return 1;
  if (state === 'waiting') return 2;
  if (state === 'stopped') return 3;
  return 4;
}

function isDoneStatus(raw: unknown): boolean {
  return DONE_STATUSES.has(asString(raw).toLowerCase());
}

function extractPlanTitle(plan: Record<string, unknown> | null): string {
  if (!plan) return '';
  const directTitle = asString(plan.title);
  if (directTitle) return cleanOneLine(directTitle, 100);
  if (typeof plan.goal === 'string' && plan.goal.trim()) return cleanOneLine(plan.goal, 100);
  if (isRecord(plan.goal)) {
    const goalTitle = asString(plan.goal.title) || asString(plan.goal.line);
    if (goalTitle) return cleanOneLine(goalTitle, 100);
  }
  return '';
}

function collectRawMembers(sources: Array<Record<string, unknown> | null>): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>();
  for (const src of sources) {
    if (!src) continue;
    const container = src.members ?? src.workers ?? src.roster;
    if (isRecord(container)) {
      for (const [name, val] of Object.entries(container)) {
        if (name && isRecord(val)) out.set(name, val);
      }
    } else if (Array.isArray(container)) {
      for (const item of container) {
        if (!isRecord(item)) continue;
        const name = asString(item.name) || asString(item.id);
        if (name) out.set(name, item);
      }
    }
  }
  return out;
}

export function createSwarmReader(brainRoot?: string): SwarmReader {
  const resolvedRoot = path.resolve(brainRoot ?? defaultBrainRoot());
  const cache = new Map<string, SwarmCacheEntry>();

  const resolveWorkerTranscriptPath = (rec: Record<string, unknown>): string | null => {
    const workerCid = asString(rec.conversation_id) || asString(rec.conversationId);
    if (!workerCid || !CONVERSATION_ID_RE.test(workerCid)) return null;
    const txPath = path.resolve(resolvedRoot, workerCid, '.system_generated', 'logs', 'transcript.jsonl');
    const relTx = path.relative(resolvedRoot, txPath);
    if (!relTx || relTx.startsWith('..') || path.isAbsolute(relTx)) return null;
    return txPath;
  };

  const read = (payload: SwarmOverviewPayload): SwarmOverviewResponse => {
    if (typeof payload !== 'object' || payload === null || typeof payload.conversationId !== 'string') {
      return { swarm: null, etag: '' };
    }
    const conversationId = payload.conversationId;
    if (!CONVERSATION_ID_RE.test(conversationId)) {
      return { swarm: null, etag: '' };
    }
    const swarmDir = path.resolve(resolvedRoot, conversationId, '.system_generated', 'swarm');
    const rel = path.relative(resolvedRoot, swarmDir);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return { swarm: null, etag: '' };
    }

    let dirStat: fs.Stats;
    try {
      dirStat = fs.statSync(swarmDir);
    } catch {
      return { swarm: null, etag: 'none' };
    }
    if (!dirStat.isDirectory()) return { swarm: null, etag: 'none' };

    const fileStats = new Map<string, { fullPath: string; size: number; mtimeMs: number }>();
    const sigParts: string[] = [];
    let latestMtimeMs = dirStat.mtimeMs;

    for (const name of SWARM_FILES) {
      const fullPath = path.join(swarmDir, name);
      try {
        const st = fs.statSync(fullPath);
        if (!st.isFile()) continue;
        const mtimeMs = Math.trunc(st.mtimeMs);
        fileStats.set(name, { fullPath, size: st.size, mtimeMs });
        sigParts.push(`${name}:${mtimeMs}:${st.size}`);
        if (st.mtimeMs > latestMtimeMs) latestMtimeMs = st.mtimeMs;
      } catch {
        void 0;
      }
    }

    if (fileStats.size === 0) return { swarm: null, etag: 'none' };

    const readJsonIfPresent = (name: string): Record<string, unknown> | null => {
      const meta = fileStats.get(name);
      if (!meta) return null;
      const parsed = readBoundedJson(meta.fullPath, meta.size);
      return isRecord(parsed) ? parsed : null;
    };

    const baseSig = sigParts.join('|');
    const hit = cache.get(conversationId);

    let preloaded: {
      membersDoc: Record<string, unknown> | null;
      rosterDoc: Record<string, unknown> | null;
      stateDoc: Record<string, unknown> | null;
      board: ParsedBoard;
      rawMembers: Map<string, Record<string, unknown>>;
      memberStates: Map<string, SwarmWorkerSummary['state']>;
    } | null = null;

    const loadMemberContext = () => {
      if (preloaded) return preloaded;
      const membersDoc = readJsonIfPresent('members.json');
      const rosterDoc = readJsonIfPresent('roster.json');
      const stateDoc = readJsonIfPresent('state.json');
      const boardMeta = fileStats.get('board.jsonl');
      const board = boardMeta
        ? readBoardTail(boardMeta.fullPath, boardMeta.size)
        : { agents: new Map<string, BoardAgentInfo>(), briefs: new Map<string, string>() };
      const rawMembers = collectRawMembers([stateDoc, rosterDoc, membersDoc]);
      const memberStates = new Map<string, SwarmWorkerSummary['state']>();
      for (const [name, rec] of rawMembers) {
        memberStates.set(name, resolveMemberState(rec, board.agents.get(name)));
      }
      preloaded = { membersDoc, rosterDoc, stateDoc, board, rawMembers, memberStates };
      return preloaded;
    };

    let workingWorkers: WorkingWorkerTranscriptRef[];
    if (hit && hit.baseSig === baseSig) {
      workingWorkers = hit.workingWorkers;
    } else {
      const ctx = loadMemberContext();
      workingWorkers = [];
      for (const [name, rec] of ctx.rawMembers) {
        const role = asString(rec.role).toLowerCase();
        if (role === 'coordinator' || name === 'coordinator') continue;
        if (isKilledMember(rec)) continue;
        if (ctx.memberStates.get(name) !== 'working') continue;
        const transcriptPath = resolveWorkerTranscriptPath(rec);
        if (transcriptPath) workingWorkers.push({ name, transcriptPath });
      }
      workingWorkers.sort((a, b) => a.name.localeCompare(b.name));
      if (workingWorkers.length > MAX_WORKING_TRANSCRIPTS) {
        workingWorkers = workingWorkers.slice(0, MAX_WORKING_TRANSCRIPTS);
      }
    }

    const txStats = new Map<string, { fullPath: string; size: number; mtimeMs: number }>();
    for (const item of workingWorkers) {
      try {
        const st = fs.statSync(item.transcriptPath);
        if (!st.isFile()) continue;
        const mtimeMs = Math.trunc(st.mtimeMs);
        txStats.set(item.name, { fullPath: item.transcriptPath, size: st.size, mtimeMs });
        sigParts.push(`tx:${item.name}:${mtimeMs}:${st.size}`);
        if (st.mtimeMs > latestMtimeMs) latestMtimeMs = st.mtimeMs;
      } catch {
        void 0;
      }
    }

    const etag = crypto.createHash('sha256').update(sigParts.join('|')).digest('hex').slice(0, 16);
    if (typeof payload.etag === 'string' && payload.etag.length > 0 && payload.etag === etag) {
      return { swarm: null, etag, unchanged: true };
    }
    if (hit && hit.etag === etag) {
      return { swarm: hit.snapshot, etag };
    }

    const plan = readJsonIfPresent('plan.json');
    const { membersDoc, rosterDoc, stateDoc, board, rawMembers, memberStates } = loadMemberContext();

    const liveActivities = new Map<string, string>();
    for (const [name, txMeta] of txStats) {
      const activity = readTranscriptActivityTail(txMeta.fullPath, txMeta.size);
      if (activity) liveActivities.set(name, activity);
    }

    const ownerTasks = new Map<string, string>();
    const allGroups: SwarmGroupSummary[] = [];
    let doneTasks = 0;
    let totalTasks = 0;

    if (plan && Array.isArray(plan.groups)) {
      for (let i = 0; i < plan.groups.length; i += 1) {
        const g = plan.groups[i];
        if (!isRecord(g)) continue;
        const id = asString(g.id) || `group-${i + 1}`;
        const gTitle = asString(g.title) || asString(g.name) || id;
        const gDone = isDoneStatus(g.status);
        const items = Array.isArray(g.items) ? g.items : Array.isArray(g.tasks) ? g.tasks : null;
        let gTotalCount = 0;
        let gDoneCount = 0;
        if (items && items.length > 0) {
          for (const item of items) {
            gTotalCount += 1;
            if (isRecord(item)) {
              const owner = asString(item.owner);
              const itemTitle = asString(item.title);
              const itemStatus = asString(item.status).toLowerCase();
              if (owner && itemTitle && !ownerTasks.has(owner)) ownerTasks.set(owner, itemTitle);
              if (
                gDone ||
                isDoneStatus(item.status) ||
                (Boolean(owner) && itemStatus !== 'pending' && memberStates.get(owner) === 'done')
              ) {
                gDoneCount += 1;
              }
            } else if (typeof item === 'string') {
              if (gDone || memberStates.get(item) === 'done') gDoneCount += 1;
            } else if (gDone) {
              gDoneCount += 1;
            }
          }
        } else if (Array.isArray(g.members) && g.members.length > 0) {
          for (const m of g.members) {
            const mName = asString(m);
            if (!mName) continue;
            gTotalCount += 1;
            if (gDone || memberStates.get(mName) === 'done') gDoneCount += 1;
          }
        } else {
          gTotalCount = 1;
          gDoneCount = gDone ? 1 : 0;
        }
        totalTasks += gTotalCount;
        doneTasks += gDoneCount;
        allGroups.push({ id, title: gTitle, done: gDoneCount, total: gTotalCount });
      }
    } else if (plan && (Array.isArray(plan.threads) || isRecord(plan.tasks))) {
      const taskDoneMap = new Map<string, boolean>();
      if (isRecord(plan.tasks)) {
        for (const [key, val] of Object.entries(plan.tasks)) {
          const title = typeof val === 'string' ? val.trim() : isRecord(val) ? asString(val.title) : '';
          if (title) ownerTasks.set(key, title);
          const done = (isRecord(val) && isDoneStatus(val.status)) || memberStates.get(key) === 'done';
          taskDoneMap.set(key, done);
        }
      }
      if (Array.isArray(plan.threads) && plan.threads.length > 0) {
        for (let i = 0; i < plan.threads.length; i += 1) {
          const th = plan.threads[i];
          if (!isRecord(th)) continue;
          const id = asString(th.id) || `thread-${i + 1}`;
          const thTitle = asString(th.title) || id;
          const thDone = isDoneStatus(th.status);
          const tList = Array.isArray(th.tasks) ? th.tasks : [];
          let gTotalCount = 0;
          let gDoneCount = 0;
          for (const tk of tList) {
            const tKey = asString(tk);
            if (!tKey) continue;
            gTotalCount += 1;
            if (thDone || taskDoneMap.get(tKey) === true || memberStates.get(tKey) === 'done') gDoneCount += 1;
          }
          if (gTotalCount === 0) {
            gTotalCount = 1;
            gDoneCount = thDone ? 1 : 0;
          }
          totalTasks += gTotalCount;
          doneTasks += gDoneCount;
          allGroups.push({ id, title: thTitle, done: gDoneCount, total: gTotalCount });
        }
      } else if (taskDoneMap.size > 0) {
        let gDoneCount = 0;
        for (const done of taskDoneMap.values()) if (done) gDoneCount += 1;
        totalTasks = taskDoneMap.size;
        doneTasks = gDoneCount;
        allGroups.push({ id: 'tasks', title: 'Tasks', done: gDoneCount, total: taskDoneMap.size });
      }
    }

    const ranked: RankedWorker[] = [];
    let liveCount = 0;

    for (const [name, rec] of rawMembers) {
      const role = asString(rec.role).toLowerCase();
      if (role === 'coordinator' || name === 'coordinator') continue;
      if (isKilledMember(rec)) continue;
      const state = memberStates.get(name) ?? 'stopped';
      if (state === 'working') liveCount += 1;
      const model = formatShortModelName(
        asString(rec.applied_model) || asString(rec.model) || asString(rec.desired_model),
      );
      const bInfo = board.agents.get(name);
      const liveActivity = state === 'working' ? (liveActivities.get(name) ?? '') : '';
      const summary =
        liveActivity ||
        cleanOneLine(asString(rec.summary), 120) ||
        bInfo?.lastSummary ||
        cleanOneLine(ownerTasks.get(name) ?? '', 120) ||
        board.briefs.get(name) ||
        '';
      const seq = Math.max(bInfo?.lastSeq ?? 0, asNumber(rec.last_read_seq), asNumber(rec.wait_since));
      ranked.push({
        worker: { name, model, state, summary },
        rank: stateRank(state),
        seq,
      });
    }

    if (ranked.length === 0 && ownerTasks.size > 0) {
      for (const [owner, taskTitle] of ownerTasks) {
        const bInfo = board.agents.get(owner);
        const state: SwarmWorkerSummary['state'] = bInfo?.hasErrorPost ? 'error' : bInfo?.hasDonePost ? 'done' : 'waiting';
        ranked.push({
          worker: { name: owner, model: '', state, summary: bInfo?.lastSummary || cleanOneLine(taskTitle, 120) },
          rank: stateRank(state),
          seq: bInfo?.lastSeq ?? 0,
        });
      }
    }

    ranked.sort((a, b) => a.rank - b.rank || b.seq - a.seq || a.worker.name.localeCompare(b.worker.name));

    const title =
      cleanOneLine(asString(membersDoc?.title) || asString(rosterDoc?.title) || asString(stateDoc?.title), 100) ||
      extractPlanTitle(plan) ||
      'Swarm';

    const snapshot: SwarmOverviewSnapshot = {
      conversationId,
      title,
      liveCount,
      doneTasks,
      totalTasks,
      workers: ranked
        .filter((entry) => entry.worker.state === 'working' || entry.worker.state === 'error')
        .slice(0, MAX_WORKERS)
        .map((entry) => entry.worker),
      groups: allGroups.slice(0, MAX_GROUPS),
      updatedAt: Math.round(latestMtimeMs),
    };

    if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(conversationId)) {
      const oldestKey = cache.keys().next().value;
      if (typeof oldestKey === 'string') cache.delete(oldestKey);
    }
    cache.set(conversationId, { etag, baseSig, workingWorkers, snapshot });

    return { swarm: snapshot, etag };
  };

  return { read };
}
