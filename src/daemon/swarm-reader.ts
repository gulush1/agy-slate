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
      const firstLine = (body.split('\n')[0] ?? '').trim();
      if (target && firstLine) briefs.set(target, cleanOneLine(firstLine, 120));
    }
    if (kind === 'brief') continue;
    const hasDonePost = /(?:^|\s)\[done\](?:\s|$|:)/i.test(text);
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

function resolveMemberState(rec: Record<string, unknown>, board: BoardAgentInfo | undefined): SwarmWorkerSummary['state'] {
  const directState = (asString(rec.state) || asString(rec.status)).toLowerCase();
  const phase = asString(rec.phase).toUpperCase();
  const desired = asString(rec.desired_state).toUpperCase();
  const wake = asString(rec.wake_mode).toLowerCase();
  const killed = rec.killed === true || phase === 'KILLED' || desired === 'KILLED';

  if (ERROR_STATUSES.has(directState) || phase === 'ERROR' || phase === 'FAILED' || desired === 'ERROR') return 'error';
  if (killed || DONE_STATUSES.has(directState)) return board?.hasErrorPost ? 'error' : 'done';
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
  const cache = new Map<string, { etag: string; snapshot: SwarmOverviewSnapshot }>();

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

    const etag = crypto.createHash('sha256').update(sigParts.join('|')).digest('hex').slice(0, 16);
    if (typeof payload.etag === 'string' && payload.etag.length > 0 && payload.etag === etag) {
      return { swarm: null, etag, unchanged: true };
    }
    const hit = cache.get(conversationId);
    if (hit && hit.etag === etag) {
      return { swarm: hit.snapshot, etag };
    }

    const readJsonIfPresent = (name: string): Record<string, unknown> | null => {
      const meta = fileStats.get(name);
      if (!meta) return null;
      const parsed = readBoundedJson(meta.fullPath, meta.size);
      return isRecord(parsed) ? parsed : null;
    };

    const plan = readJsonIfPresent('plan.json');
    const membersDoc = readJsonIfPresent('members.json');
    const rosterDoc = readJsonIfPresent('roster.json');
    const stateDoc = readJsonIfPresent('state.json');
    const boardMeta = fileStats.get('board.jsonl');
    const board = boardMeta ? readBoardTail(boardMeta.fullPath, boardMeta.size) : { agents: new Map<string, BoardAgentInfo>(), briefs: new Map<string, string>() };

    const rawMembers = collectRawMembers([stateDoc, rosterDoc, membersDoc]);
    const memberStates = new Map<string, SwarmWorkerSummary['state']>();
    for (const [name, rec] of rawMembers) {
      memberStates.set(name, resolveMemberState(rec, board.agents.get(name)));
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
      const state = memberStates.get(name) ?? 'stopped';
      if (state === 'working' || state === 'waiting') liveCount += 1;
      const model = asString(rec.applied_model) || asString(rec.model) || asString(rec.desired_model);
      const bInfo = board.agents.get(name);
      const summary =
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
        if (state === 'waiting') liveCount += 1;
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
      workers: ranked.slice(0, MAX_WORKERS).map((entry) => entry.worker),
      groups: allGroups.slice(0, MAX_GROUPS),
      updatedAt: Math.round(latestMtimeMs),
    };

    if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(conversationId)) {
      const oldestKey = cache.keys().next().value;
      if (typeof oldestKey === 'string') cache.delete(oldestKey);
    }
    cache.set(conversationId, { etag, snapshot });

    return { swarm: snapshot, etag };
  };

  return { read };
}
