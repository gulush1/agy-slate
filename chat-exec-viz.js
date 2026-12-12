// Obsidian Prism — Chat Execution Visualizer (Timeline Waterfall & Subagent Swarm Mini-Graph)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!G) return;

  try {
    if (typeof document !== 'undefined' && G.__agPrismExecViz && typeof G.__agPrismExecViz.destroy === 'function') {
      G.__agPrismExecViz.destroy();
    }
  } catch {}

  const SKIP_STEP_CASES = new Set([
    'plannerResponse',
    'userInput',
    'ephemeralMessage',
    'checkpoint',
    'update_focus',
    'update_steps',
    'updateFocus',
    'updateSteps',
  ]);

  const READ_TOOLS = new Set([
    'read_file',
    'viewFile',
    'view_file',
    'listDirectory',
    'list_directory',
    'list_dir',
    'read_board',
    'readBoard',
    'readNotebook',
    'read_notebook',
    'readUrlContent',
    'read_url_content',
    'read_resource',
    'readResource',
  ]);

  const SEARCH_TOOLS = new Set([
    'grep_search',
    'grepSearch',
    'code_search',
    'codeSearch',
    'find_by_name',
    'findByName',
    'find',
    'search_web',
    'searchWeb',
    'search_marketplace',
    'searchMarketplace',
    'rg',
  ]);

  const EDIT_TOOLS = new Set([
    'edit_file',
    'editFile',
    'write_file',
    'writeFile',
    'writeToFile',
    'write_to_file',
    'codeAction',
    'code_action',
    'editNotebook',
    'edit_notebook',
    'replace_file_content',
    'multi_replace_file_content',
  ]);

  const CMD_TOOLS = new Set([
    'run_command',
    'runCommand',
    'executeNotebook',
    'execute_notebook',
    'commandStatus',
    'command_status',
  ]);

  const AGENT_TOOLS = new Set([
    'invoke_subagent',
    'invokeSubagent',
    'swarm',
    'send_message',
    'sendMessage',
    'post_message',
    'postMessage',
    'manage_subagents',
    'manageSubagents',
    'define_subagent',
    'defineSubagent',
    'run_workflow',
    'runWorkflow',
  ]);

  const MCP_TOOLS = new Set([
    'call_mcp_tool',
    'callMcpTool',
    'mcpTool',
    'mcp_tool',
  ]);

  const UI_COPY = {
    en: {
      timeline: 'Timeline',
      calls: 'calls',
      parallel: 'parallel',
      coordinator: 'Coordinator',
      swarm: 'Swarm',
      subagents: 'Subagents',
      workers: 'workers',
      steps: 'steps',
      running: 'running',
      waiting: 'waiting',
      done: 'done',
      stopped: 'stopped',
      error: 'error',
      live: 'live',
      collapse: 'Collapse',
      showTimeline: 'Show execution timeline',
      hideTimeline: 'Hide execution timeline',
      openWorker: 'Open worker conversation',
      moreWorkers: (n) => `+${n} more`,
      memRemembered: 'Remembered',
      memSaving: 'Saving to memory…',
      memForgot: (n) => `Forgot · ${n} ${n === 1 ? 'entry' : 'entries'}`,
      memNotFound: 'Not found in memory',
      memSearching: 'Searching memory…',
      memWhy: 'Why: ',
      memOpenTitle: 'Open Memory panel',
    },
    ru: {
      timeline: 'Таймлайн',
      calls: 'выз.',
      parallel: 'паралл.',
      coordinator: 'Координатор',
      swarm: 'Рой',
      subagents: 'Субагенты',
      workers: 'ворк.',
      steps: 'шаг.',
      running: 'в работе',
      waiting: 'ждёт',
      done: 'готово',
      stopped: 'остан.',
      error: 'ошибка',
      live: 'акт.',
      collapse: 'Свернуть',
      showTimeline: 'Показать таймлайн вызовов',
      hideTimeline: 'Скрыть таймлайн вызовов',
      openWorker: 'Открыть диалог воркера',
      moreWorkers: (n) => `+${n} ещё`,
      memRemembered: 'Запомнил',
      memSaving: 'Запоминаю…',
      memForgot: (n) => `Забыл · ${n} зап.`,
      memNotFound: 'Не найдено в памяти',
      memSearching: 'Ищу в памяти…',
      memWhy: 'Причина: ',
      memOpenTitle: 'Открыть память',
    },
  };

  function toTimestampMs(ts) {
    if (ts == null || ts === '' || ts === false || ts === true) return 0;
    if (typeof ts === 'number') {
      return Number.isFinite(ts) && ts > 0 ? Math.round(ts) : 0;
    }
    if (typeof ts === 'bigint') {
      const n = Number(ts);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
    }
    if (typeof ts === 'string') {
      const s = ts.trim();
      if (!s) return 0;
      if (/^-?\d+(?:\.\d+)?$/.test(s)) {
        const n = Number(s);
        return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
      }
      const parsed = Date.parse(s);
      return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
    }
    if (ts instanceof Date) {
      const ms = ts.getTime();
      return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
    }
    if (typeof ts === 'object') {
      if ('seconds' in ts || 'nanos' in ts) {
        const rawSec = ts.seconds;
        const rawNano = ts.nanos;
        if (typeof rawSec === 'string' && rawSec.trim() === '' && (rawNano == null || rawNano === 0 || rawNano === '0')) {
          return 0;
        }
        const sec = typeof rawSec === 'bigint' ? Number(rawSec) : Number(rawSec ?? 0);
        const nano = typeof rawNano === 'bigint' ? Number(rawNano) : Number(rawNano ?? 0);
        if (!Number.isFinite(sec) || !Number.isFinite(nano)) return 0;
        const ms = Math.round(sec * 1000 + nano / 1e6);
        return Number.isFinite(ms) && ms > 0 ? ms : 0;
      }
      if (typeof ts.toNumber === 'function') {
        const n = Number(ts.toNumber());
        return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
      }
    }
    return 0;
  }

  function classifySingleTool(name) {
    if (!name) return '';
    if (READ_TOOLS.has(name)) return 'read';
    if (SEARCH_TOOLS.has(name)) return 'search';
    if (EDIT_TOOLS.has(name)) return 'edit';
    if (CMD_TOOLS.has(name)) return 'cmd';
    if (AGENT_TOOLS.has(name)) return 'agent';
    if (MCP_TOOLS.has(name) || /^mcp_/i.test(name)) return 'mcp';
    return '';
  }

  function classifyToolKind(toolName, stepCase, status, hasError) {
    if (hasError || status === 7 || status === 'ERROR' || status === 'CORTEX_STEP_STATUS_ERROR') {
      return 'error';
    }
    const n = String(toolName || '').trim();
    const c = String(stepCase || '').trim();
    return classifySingleTool(n) || classifySingleTool(c) || 'other';
  }

  function truncateLabel(str, maxLen = 44) {
    const clean = String(str ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    if (clean.length <= maxLen) return clean;
    return clean.slice(0, maxLen - 1).trimEnd() + '…';
  }

  function pathBasename(rawPath) {
    let s = String(rawPath || '').trim();
    if (!s) return '';
    s = s.replace(/[?#].*$/, '');
    const parts = s.split(/[/\\]+/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : s;
  }

  function formatToolToken(raw) {
    let s = String(raw || '').trim();
    if (!s) return 'tool';
    if (/^mcp_/i.test(s)) {
      s = s.replace(/^mcp_(?:migrated-settings_)?/i, '');
    }
    const words = s
      .replace(/([a-z0-9])([A-Z])/g, (_, a, b) => a + ' ' + b.toLowerCase())
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ');
    const dedup = [];
    for (let i = 0; i < words.length; i++) {
      if (i === 0 || words[i].toLowerCase() !== words[i - 1].toLowerCase()) dedup.push(words[i]);
    }
    return dedup.join(' ') || 'tool';
  }

  function extractRenderInfoLabel(val) {
    const ri = val?.result?.stepRenderInfo || val?.renderInfo || null;
    if (!ri || typeof ri !== 'object') return '';
    if (Array.isArray(ri.titleParts) && ri.titleParts.length) {
      const bits = [];
      for (let i = 0; i < ri.titleParts.length; i++) {
        const part = ri.titleParts[i]?.part;
        if (!part) continue;
        if (part.case === 'file' && part.value?.uri) {
          bits.push(pathBasename(part.value.uri));
        } else if (part.case === 'text' && typeof part.value === 'string' && part.value.trim()) {
          bits.push(part.value.trim());
        } else if (part.case === 'agent' && (part.value?.title || part.value?.subtitle)) {
          bits.push(String(part.value.title || part.value.subtitle).trim());
        }
      }
      if (bits.length) return truncateLabel(bits.join(' '), 44);
    }
    if (typeof ri.title === 'string' && ri.title.trim()) return truncateLabel(ri.title, 44);
    return '';
  }

  function extractStepLabel(step) {
    const meta = step?.metadata;
    const sum = typeof meta?.toolSummary === 'string' ? meta.toolSummary.trim() : '';
    if (sum) return truncateLabel(sum, 44);
    const act = typeof meta?.toolAction === 'string' ? meta.toolAction.trim() : '';
    if (act) return truncateLabel(act, 44);

    const val = step?.step?.value && typeof step.step.value === 'object' ? step.step.value : null;
    const args = val?.args && typeof val.args === 'object' ? val.args : null;
    if (args) {
      const p = args.Path ?? args.path ?? args.absolutePathUri ?? args.TargetFile ?? args.targetFile ?? args.file ?? args.DirectoryPath ?? args.SearchPath;
      if (typeof p === 'string' && p.trim()) return truncateLabel(pathBasename(p), 44);
      const cmd = args.CommandLine ?? args.commandLine ?? args.command;
      if (typeof cmd === 'string' && cmd.trim()) return truncateLabel(cmd, 44);
      const q = args.Query ?? args.query ?? args.Pattern ?? args.pattern;
      if (typeof q === 'string' && q.trim()) return truncateLabel(`"${q.trim()}"`, 44);
      const role = args.Role ?? args.role ?? args.name;
      if (typeof role === 'string' && role.trim()) return truncateLabel(role, 44);
      const tn = args.ToolName ?? args.toolName;
      if (typeof tn === 'string' && tn.trim()) return truncateLabel(tn, 44);
    }

    if (val) {
      const vp = val.absolutePathUri ?? val.path ?? val.targetFile;
      if (typeof vp === 'string' && vp.trim()) return truncateLabel(pathBasename(vp), 44);
      if (typeof val.commandLine === 'string' && val.commandLine.trim()) return truncateLabel(val.commandLine, 44);
      const vq = val.query ?? val.pattern;
      if (typeof vq === 'string' && vq.trim()) return truncateLabel(`"${vq.trim()}"`, 44);
      const subRole = Array.isArray(val.subagents) ? val.subagents[0]?.role : '';
      if (typeof subRole === 'string' && subRole.trim()) return truncateLabel(subRole, 44);
      const riLabel = extractRenderInfoLabel(val);
      if (riLabel) return riLabel;
    }

    const fallback = meta?.toolCall?.name || step?.step?.case || 'tool';
    return truncateLabel(formatToolToken(fallback), 44) || 'tool';
  }

  function formatDurationMs(ms) {
    const v = Number.isFinite(Number(ms)) ? Math.max(0, Number(ms)) : 0;
    if (v < 1000) return `${Math.max(1, Math.round(v))}ms`;
    if (v < 60000) return `${(v / 1000).toFixed(v < 10000 ? 2 : 1)}s`;
    let mins = Math.floor(v / 60000);
    let secs = Math.round((v % 60000) / 1000);
    if (secs >= 60) {
      mins += 1;
      secs = 0;
    }
    return `${mins}m ${secs}s`;
  }

  function resolveStepStatus(step, isRunning, hasCompleted) {
    const raw = step?.status ?? step?.metadata?.status ?? 3;
    const hasErr = Boolean(
      step?.error ||
      step?.metadata?.error ||
      raw === 7 ||
      raw === 'ERROR' ||
      raw === 'CORTEX_STEP_STATUS_ERROR'
    );
    if (hasErr) return 'error';
    if (raw === 9 || raw === 'WAITING' || raw === 'CORTEX_STEP_STATUS_WAITING') return 'waiting';
    if (
      raw === 6 ||
      raw === 12 ||
      raw === 'CANCELED' ||
      raw === 'INTERRUPTED' ||
      raw === 'CORTEX_STEP_STATUS_CANCELED' ||
      raw === 'CORTEX_STEP_STATUS_INTERRUPTED'
    ) {
      return 'canceled';
    }
    if (
      raw === 2 ||
      raw === 8 ||
      raw === 1 ||
      raw === 11 ||
      raw === 'RUNNING' ||
      raw === 'GENERATING' ||
      raw === 'PENDING' ||
      raw === 'QUEUED' ||
      raw === 'CORTEX_STEP_STATUS_RUNNING' ||
      raw === 'CORTEX_STEP_STATUS_GENERATING' ||
      raw === 'CORTEX_STEP_STATUS_PENDING' ||
      raw === 'CORTEX_STEP_STATUS_QUEUED'
    ) {
      return isRunning || !hasCompleted ? 'running' : 'done';
    }
    return 'done';
  }

  function extractWaterfallData(steps, isRunning = false, nowMs = Date.now()) {
    const list = Array.isArray(steps) ? steps : [];
    const nowVal = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const rawItems = [];
    let validMinStart = 0;

    for (let i = 0; i < list.length; i++) {
      const step = list[i];
      if (!step || typeof step !== 'object') continue;
      const stepCase = String(step?.step?.case || '').trim();
      const toolName = String(step?.metadata?.toolCall?.name || step?.step?.value?.toolName || '').trim();
      if (SKIP_STEP_CASES.has(stepCase) || SKIP_STEP_CASES.has(toolName)) continue;

      const m = step.metadata || {};
      const completedMs = toTimestampMs(m.completedAt ?? m.finishedAt);
      const st = resolveStepStatus(step, Boolean(isRunning), completedMs > 0);
      let startMs = toTimestampMs(m.startedAt) || toTimestampMs(m.createdAt);
      if (startMs === 0 && completedMs > 0) startMs = completedMs;
      if (startMs > 0 && (validMinStart === 0 || startMs < validMinStart)) {
        validMinStart = startMs;
      }

      const rawStatus = step?.status ?? m.status ?? 3;
      const kind = classifyToolKind(toolName, stepCase, rawStatus, st === 'error');
      const id = String(m.stepId || m.toolCall?.id || step.id || `step-${i}`);
      rawItems.push({
        id,
        idx: rawItems.length,
        origIdx: i,
        name: toolName || stepCase || 'tool',
        label: extractStepLabel(step),
        kind,
        status: st,
        startMs,
        completedMs,
      });
    }

    if (!rawItems.length) {
      return {
        items: [],
        totalMs: 0,
        workMs: 0,
        maxConcurrency: 0,
        hasParallel: false,
        speedup: 1,
        hasRunning: false,
        sig: '0',
      };
    }

    let prevAnchor = validMinStart;
    let minStart = 0;
    let maxEnd = 0;
    let workMs = 0;
    let hasRunning = false;

    for (let i = 0; i < rawItems.length; i++) {
      const it = rawItems[i];
      if (it.startMs <= 0) {
        it.startMs = prevAnchor > 0 ? prevAnchor : i;
      }
      let endMs = it.completedMs || (it.status === 'running' ? Math.max(it.startMs + 1, nowVal) : it.startMs + 1);
      if (endMs <= it.startMs) endMs = it.startMs + 1;
      it.endMs = endMs;
      it.durationMs = Math.max(1, endMs - it.startMs);
      prevAnchor = endMs;
      workMs += it.durationMs;
      if (it.status === 'running') hasRunning = true;
      if (i === 0 || it.startMs < minStart) minStart = it.startMs;
      if (endMs > maxEnd) maxEnd = endMs;
    }

    const totalMs = Math.max(1, maxEnd - minStart);
    const events = [];
    for (let i = 0; i < rawItems.length; i++) {
      const it = rawItems[i];
      const effEnd = it.endMs - 15;
      if (effEnd > it.startMs) {
        events.push({ t: it.startMs, d: 1 });
        events.push({ t: effEnd, d: -1 });
      }
    }
    events.sort((a, b) => a.t - b.t || a.d - b.d);
    let curConc = 0;
    let maxConcurrency = rawItems.length > 0 ? 1 : 0;
    for (let i = 0; i < events.length; i++) {
      curConc += events[i].d;
      if (curConc > maxConcurrency) maxConcurrency = curConc;
    }

    const hasParallel = maxConcurrency >= 2;
    const speedup = hasParallel && totalMs > 0 ? Number((workMs / totalMs).toFixed(1)) : 1;

    const items = [];
    const sigParts = [];
    for (let i = 0; i < rawItems.length; i++) {
      const it = rawItems[i];
      const rawLeft = Math.max(0, Math.min(100, ((it.startMs - minStart) / totalMs) * 100));
      const leftPct = Number(rawLeft.toFixed(2));
      const rawWidth = Math.max(0, Math.min(100 - leftPct, (it.durationMs / totalMs) * 100));
      const widthPct = Number(rawWidth.toFixed(2));
      items.push({
        id: it.id,
        idx: it.idx,
        origIdx: it.origIdx,
        name: it.name,
        label: it.label,
        kind: it.kind,
        status: it.status,
        startMs: it.startMs,
        endMs: it.endMs,
        durationMs: it.durationMs,
        leftPct,
        widthPct,
      });
      const sigDur = hasRunning && it.status === 'running' ? Math.floor(it.durationMs / 1000) : it.durationMs;
      sigParts.push(`${it.id}@${it.kind}:${it.status}:${it.startMs}:${sigDur}`);
    }

    const sigTotal = hasRunning ? Math.floor(totalMs / 1000) : totalMs;
    const sigWork = hasRunning ? Math.floor(workMs / 1000) : workMs;
    const sig = `${items.length}:${hasRunning ? 1 : 0}:${sigTotal}:${sigWork}:${maxConcurrency}:${sigParts.join(',')}`;
    return {
      items,
      totalMs,
      workMs,
      maxConcurrency,
      hasParallel,
      speedup,
      hasRunning,
      sig,
    };
  }

  function cleanWorkerLabel(rawRole, typeName, fallbackSummary) {
    const role = String(rawRole || '').trim();
    const tName = String(typeName || '').trim();
    const fb = String(fallbackSummary || '').trim();
    const m = /^swarm\s*(?:worker|agent|member)\s*(?:\(([^)]+)\)|:\s*(.+))$/i.exec(role);
    const fbM = !role ? /^swarm\s*(?:worker|agent|member)\s*(?:\(([^)]+)\)|:\s*(.+))$/i.exec(fb) : null;
    const isSwarm = Boolean(m || fbM || /\bswarm\b/i.test(role) || /\bswarm\b/i.test(tName) || /\bswarm\b/i.test(fb));
    if (m) {
      const inner = (m[1] || m[2] || '').trim();
      return { label: inner || tName || fb || 'Subagent', isSwarm: true };
    }
    if (fbM && !tName) {
      const inner = (fbM[1] || fbM[2] || '').trim();
      return { label: inner || 'Subagent', isSwarm: true };
    }
    return { label: role || tName || fb || 'Subagent', isSwarm };
  }

  function mapReduxWorkerStatus(s) {
    if (!s || typeof s !== 'object') return 'done';
    if (s.killed === true) return 'killed';
    if (Array.isArray(s.waitingSteps) && s.waitingSteps.length > 0) return 'waiting';
    if (s.status === 2 || s.notFullyIdle === true || s.hasActivity === true) return 'running';
    if (s.latestExecutorTerminationReason === 3 || s.status === 7 || s.hasError === true || Boolean(s.error)) return 'error';
    return 'done';
  }

  function mapInlineWorkerStatus(rawStatus) {
    if (typeof rawStatus === 'string') {
      const low = rawStatus.trim().toLowerCase();
      if (low === 'killed' || low === 'canceled' || low === 'cancelled' || low === 'stopped') return 'killed';
      if (low === 'waiting' || low === 'waiting_on') return 'waiting';
      if (low === 'running' || low === 'working' || low === 'active' || low === 'pending' || low === 'queued') return 'running';
      if (low === 'error' || low === 'failed') return 'error';
      if (low === 'done' || low === 'completed' || low === 'finished') return 'done';
    }
    if (typeof rawStatus === 'number') {
      if (rawStatus === 9) return 'waiting';
      if (rawStatus === 2 || rawStatus === 8 || rawStatus === 1 || rawStatus === 11) return 'running';
      if (rawStatus === 7) return 'error';
      if (rawStatus === 6 || rawStatus === 12) return 'killed';
    }
    return 'done';
  }

  function classifyWorkerKind(isSwarm, typeName, rawRole, fallbackSummary) {
    const joined = `${typeName || ''} ${rawRole || ''} ${fallbackSummary || ''}`;
    if (isSwarm || /\bswarm\b/i.test(joined)) return 'swarm';
    if (/\bbrowser\b/i.test(joined)) return 'browser';
    if (/\b(?:computer|desktop|gui)\b/i.test(joined)) return 'computer';
    return 'subagent';
  }

  function unwrapSummaryEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    if (entry.summary && typeof entry.summary === 'object' && !Array.isArray(entry.summary)) {
      return { ...entry, ...entry.summary };
    }
    return entry;
  }

  function collectChildIds(parentCascadeId, trajectorySummaries) {
    if (!parentCascadeId || !trajectorySummaries || typeof trajectorySummaries !== 'object') return [];
    const byParent = trajectorySummaries.indexes?.byParent;
    if (byParent && typeof byParent === 'object') {
      const raw = byParent[parentCascadeId];
      if (Array.isArray(raw)) return raw.filter((x) => typeof x === 'string' && x);
      if (raw instanceof Set) return Array.from(raw).filter((x) => typeof x === 'string' && x);
      if (raw && typeof raw === 'object') return Object.keys(raw).filter(Boolean);
      return [];
    }
    const sums = trajectorySummaries.summaries;
    if (sums && typeof sums === 'object') {
      const out = [];
      for (const [cid, raw] of Object.entries(sums)) {
        const s = unwrapSummaryEntry(raw);
        const pId = s?.parentId || s?.parentConversationId || s?.trajectoryMetadata?.parentConversationId || '';
        if (pId === parentCascadeId) out.push(cid);
      }
      return out;
    }
    return [];
  }

  function extractSubagentGraphData(parentCascadeId, trajectorySummaries, inlineAgents = null, nowMs = Date.now()) {
    const parentId = String(parentCascadeId || '').trim();
    const nowVal = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const summaries = trajectorySummaries?.summaries && typeof trajectorySummaries.summaries === 'object' ? trajectorySummaries.summaries : {};
    const byId = new Map();

    const childIds = collectChildIds(parentId, trajectorySummaries);
    for (let i = 0; i < childIds.length; i++) {
      const cid = childIds[i];
      if (!cid || byId.has(cid)) continue;
      const s = unwrapSummaryEntry(summaries[cid]);
      const spec = s?.trajectoryMetadata?.subagentSpec || s?.subagentSpec || null;
      const rawRole = spec?.role || s?.role || s?.title || s?.name || '';
      const typeName = String(spec?.typeName || s?.typeName || s?.subagentType || s?.agentType || s?.kind || '').trim();
      const fallbackSummary = typeof s?.summary === 'string' ? s.summary : '';
      if (/^\s*\[memory-worker\]/i.test(rawRole) || /^\s*\[memory-worker\]/i.test(fallbackSummary)) continue;
      const cleaned = cleanWorkerLabel(rawRole, typeName, fallbackSummary);
      const status = s ? mapReduxWorkerStatus(s) : 'done';
      const createdMs = toTimestampMs(s?.createdTime) || toTimestampMs(s?.createdAt) || toTimestampMs(s?.startedAt);
      const updatedMs = toTimestampMs(s?.lastModifiedTime) || toTimestampMs(s?.updatedAt) || toTimestampMs(s?.completedAt) || createdMs;
      const elapsedMs = createdMs > 0 ? Math.max(0, (status === 'running' ? nowVal : updatedMs) - createdMs) : 0;
      const stepCount = Math.max(0, Number(s?.stepCount || s?.numSteps || 0) || 0);
      const kind = classifyWorkerKind(cleaned.isSwarm, typeName, rawRole, fallbackSummary);
      byId.set(cid, {
        id: cid,
        label: truncateLabel(cleaned.label, 38),
        kind,
        typeName,
        status,
        stepCount,
        createdMs,
        updatedMs,
        elapsedMs,
        isSwarm: kind === 'swarm',
        hasRedux: Boolean(s),
      });
    }

    if (Array.isArray(inlineAgents)) {
      for (let i = 0; i < inlineAgents.length; i++) {
        const ag = inlineAgents[i];
        if (!ag || typeof ag !== 'object') continue;
        const cid = String(ag.conversationId || ag.cascadeId || ag.id || `inline-${i}`).trim();
        if (!cid) continue;
        const existing = byId.get(cid);
        const s = !existing ? unwrapSummaryEntry(summaries[cid]) : null;
        const spec = s?.trajectoryMetadata?.subagentSpec || s?.subagentSpec || null;
        const rawRole = ag.role || ag.title || spec?.role || s?.role || s?.title || '';
        const typeName = String(ag.typeName || existing?.typeName || spec?.typeName || s?.typeName || s?.subagentType || '').trim();
        const fallbackSummary = String(ag.subtitle || (typeof s?.summary === 'string' ? s.summary : '') || '').trim();
        const cleaned = cleanWorkerLabel(rawRole, typeName, fallbackSummary);
        const inlineSt = mapInlineWorkerStatus(ag.status);
        const status = existing ? existing.status : s ? mapReduxWorkerStatus(s) : inlineSt;
        const createdMs = existing?.createdMs || toTimestampMs(s?.createdTime) || toTimestampMs(ag.createdAt) || 0;
        const updatedMs = existing?.updatedMs || toTimestampMs(s?.lastModifiedTime) || toTimestampMs(ag.updatedAt) || createdMs;
        const elapsedMs = createdMs > 0
          ? Math.max(0, (status === 'running' ? nowVal : updatedMs) - createdMs)
          : Math.max(0, Number(ag.elapsedMs || 0) || 0);
        const stepCount = existing?.stepCount || Math.max(0, Number(s?.stepCount || ag.stepCount || 0) || 0);
        const kind = classifyWorkerKind(cleaned.isSwarm || existing?.isSwarm, typeName, rawRole, fallbackSummary);
        const nextLabel = existing?.label && existing.label !== 'Subagent' && !ag.role && (!ag.title || ag.title === 'Subagent')
          ? existing.label
          : cleaned.label && cleaned.label !== 'Subagent'
          ? truncateLabel(cleaned.label, 38)
          : (existing?.label || 'Subagent');

        byId.set(cid, {
          id: cid,
          label: nextLabel,
          kind,
          typeName,
          status,
          stepCount,
          createdMs,
          updatedMs,
          elapsedMs,
          isSwarm: kind === 'swarm',
          hasRedux: Boolean(existing?.hasRedux || s),
        });
      }
    }

    const rankStatus = (st) => {
      if (st === 'running') return 0;
      if (st === 'waiting') return 1;
      if (st === 'error') return 2;
      if (st === 'done') return 3;
      return 4;
    };

    const allNodes = Array.from(byId.values()).sort(
      (a, b) => rankStatus(a.status) - rankStatus(b.status) || b.updatedMs - a.updatedMs || a.label.localeCompare(b.label)
    );

    let activeCount = 0;
    let waitingCount = 0;
    let doneCount = 0;
    let isSwarm = false;
    for (let i = 0; i < allNodes.length; i++) {
      const n = allNodes[i];
      if (n.status === 'running') activeCount++;
      else if (n.status === 'waiting') waitingCount++;
      else if (n.status === 'done') doneCount++;
      if (n.isSwarm) isSwarm = true;
    }

    const maxVisible = 8;
    const nodes = allNodes.slice(0, maxVisible).map(({ isSwarm: _drop, hasRedux: _drop2, ...rest }) => rest);
    const totalCount = allNodes.length;
    const hiddenCount = Math.max(0, totalCount - nodes.length);
    const sig = `${parentId}|${totalCount}|${activeCount}|${waitingCount}|${doneCount}|${isSwarm ? 1 : 0}|` +
      nodes.map((n) => `${n.id}:${n.status}:${n.stepCount}:${n.label}:${n.status === 'running' ? Math.round(n.elapsedMs / 1000) : n.updatedMs}`).join(',');

    return {
      parentId,
      nodes,
      hiddenCount,
      activeCount,
      waitingCount,
      doneCount,
      totalCount,
      isSwarm,
      sig,
    };
  }

  let mounted = false;
  let destroyed = false;
  let activeDoc = null;
  let activeWin = null;
  let cachedStore = null;
  let storeUnsub = null;
  let observer = null;
  let scanRaf = 0;
  let scanTimer = 0;
  let liveTimer = 0;
  let lastScanAt = 0;
  let isSelfMutating = false;
  let hasAnyLiveRunning = false;
  let explicitLang = '';
  let explicitEnabled = null;
  let lastTrajSlice = undefined;
  let lastConvSlice = undefined;
  let didPurgeLegacyWf = false;

  const wfOpenMap = new WeakMap();
  const subInlineOpenMap = new WeakMap();
  const dockPrefByParent = new Map();
  const jumpTimers = new Set();

  function getDoc() {
    return activeDoc || (typeof document !== 'undefined' ? document : null);
  }

  function getWin() {
    return activeWin || (typeof window !== 'undefined' ? window : G);
  }

  function isRuLang(doc) {
    const langAttr = explicitLang || doc?.documentElement?.getAttribute?.('data-ag-cs-lang') || '';
    if (langAttr) return /^ru\b/i.test(langAttr.trim());
    const docLang = doc?.documentElement?.lang || '';
    if (docLang) return /^ru\b/i.test(docLang.trim());
    const navLang = getWin()?.navigator?.language || '';
    return /^ru\b/i.test(navLang.trim());
  }

  function getUi(doc) {
    return isRuLang(doc) ? UI_COPY.ru : UI_COPY.en;
  }

  function isFeatureDisabled(doc) {
    if (explicitEnabled === false) return true;
    const attr = doc?.documentElement?.getAttribute?.('data-ag-cs-exec-viz');
    return attr === 'off' || attr === '0' || attr === 'false';
  }

  function isDocInactive(doc) {
    return Boolean(!doc || doc.hidden || doc.documentElement?.getAttribute?.('data-ag-cs-win-blur') === '1');
  }

  function markNoTranslate(el) {
    if (!el || typeof el.setAttribute !== 'function') return el;
    el.setAttribute('translate', 'no');
    el.setAttribute('data-no-translate', 'true');
    el.setAttribute('data-ag-localization-skip', 'true');
    el.setAttribute('data-agy-no-translate', 'true');
    el.setAttribute('data-ag-no-i18n', '');
    return el;
  }

  function setAttrIfChanged(el, name, val) {
    if (el && el.getAttribute?.(name) !== val) el.setAttribute?.(name, val);
  }

  function removeAttrIfPresent(el, name) {
    if (el && el.hasAttribute?.(name)) el.removeAttribute?.(name);
  }

  function runSelfMut(fn) {
    const prev = isSelfMutating;
    isSelfMutating = true;
    try {
      return fn();
    } catch {
      return undefined;
    } finally {
      if (!prev && observer && typeof observer.takeRecords === 'function') {
        try {
          observer.takeRecords();
        } catch {}
      }
      isSelfMutating = prev;
    }
  }

  function findFiber(el) {
    if (!el || typeof el !== 'object') return null;
    try {
      const keys = Object.keys(el);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$') || k.startsWith('__reactContainer$')) {
          return el[k];
        }
      }
    } catch {}
    return null;
  }

  function findStepsFromFiber(el) {
    try {
      let f = findFiber(el);
      for (let d = 0; f && d < 12; d++, f = f.return) {
        const p = f.memoizedProps;
        if (p && Array.isArray(p.steps)) return p.steps;
      }
    } catch {}
    return null;
  }

  function readStoreFromFiberNode(f) {
    if (!f || typeof f !== 'object') return null;
    const p = f.memoizedProps;
    if (p?.value?.store && typeof p.value.store.getState === 'function') return p.value.store;
    if (p?.store && typeof p.store.getState === 'function') return p.store;
    for (let d = f.dependencies?.firstContext; d; d = d.next) {
      const v = d.memoizedValue;
      if (v?.store && typeof v.store.getState === 'function') return v.store;
    }
    return null;
  }

  function getStore(doc) {
    if (cachedStore && typeof cachedStore.getState === 'function') return cachedStore;
    cachedStore = null;
    if (!doc) return null;
    try {
      const rootEl = doc.getElementById?.('root') || doc.body?.firstElementChild || null;
      if (rootEl) {
        const keys = Object.keys(rootEl);
        const rKey = keys.find((k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
        const rootFiber = rKey ? rootEl[rKey] : null;
        if (rootFiber) {
          const queue = [rootFiber];
          let visited = 0;
          while (queue.length > 0 && visited < 600) {
            const f = queue.shift();
            visited++;
            const st = readStoreFromFiberNode(f);
            if (st) {
              cachedStore = st;
              break;
            }
            if (f.child) queue.push(f.child);
            if (f.sibling) queue.push(f.sibling);
          }
        }
      }
      if (!cachedStore) {
        const anchor = doc.querySelector?.('[data-testid="conversation-view"]') || doc.querySelector?.('[data-testid="agent-input-box"]');
        let f = findFiber(anchor);
        for (let d = 0; f && d < 60; d++, f = f.return) {
          const st = readStoreFromFiberNode(f);
          if (st) {
            cachedStore = st;
            break;
          }
        }
      }
      if (cachedStore && !storeUnsub && typeof cachedStore.subscribe === 'function') {
        const initSt = cachedStore.getState?.();
        if (initSt) {
          lastTrajSlice = initSt.trajectorySummaries;
          lastConvSlice = initSt.conversation;
        }
        storeUnsub = cachedStore.subscribe(() => {
          if (destroyed || !mounted) return;
          const st = cachedStore?.getState?.();
          if (!st) return;
          if (st.trajectorySummaries === lastTrajSlice && st.conversation === lastConvSlice) return;
          lastTrajSlice = st.trajectorySummaries;
          lastConvSlice = st.conversation;
          if (isDocInactive(getDoc())) return;
          scheduleScan(90);
        });
      }
    } catch {}
    return cachedStore;
  }

  function resolveActiveCascadeId(cv, storeState, doc) {
    if (cv) {
      const attrId = String(cv.getAttribute?.('data-cascade-id') || '').trim();
      if (attrId && attrId !== 'conversation') return attrId;
      try {
        let f = findFiber(cv);
        for (let d = 0; f && d < 35; d++, f = f.return) {
          const cid = f.memoizedProps?.cascadeId;
          if (typeof cid === 'string' && cid.trim()) return cid.trim();
        }
      } catch {}
    }
    try {
      const loc = getWin()?.location;
      const pathname = String(loc?.pathname || '');
      const m = /\/c\/([^/?#]+)/.exec(pathname);
      if (m && m[1]) {
        const decoded = decodeURIComponent(m[1]);
        const parts = decoded.split('+').map((s) => s.trim()).filter(Boolean);
        if (parts.length > 1) {
          const params = typeof URLSearchParams === 'function' ? new URLSearchParams(loc?.search || '') : null;
          const focused = params?.get('focused') || params?.get('active') || params?.get('pane') || '';
          if (focused) {
            if (parts.includes(focused)) return focused;
            const idx = Number(focused);
            if (Number.isInteger(idx) && idx >= 0 && idx < parts.length) return parts[idx];
          }
        }
        if (parts[0]) return parts[0];
      }
    } catch {}
    const cs = storeState?.conversation?.convoState;
    if (cs?.type === 'active' && typeof cs.cascadeId === 'string' && cs.cascadeId) return cs.cascadeId;
    if (cs?.type === 'subagent' && typeof cs.childConversationId === 'string' && cs.childConversationId) return cs.childConversationId;
    const sel = doc?.querySelector?.('[data-testid="conversation-row-sidebar"][data-selected="true"]');
    return String(sel?.getAttribute?.('data-cascade-id') || '').trim();
  }

  function isCvRunning(cv, doc) {
    const scope = cv || doc;
    if (!scope || typeof scope.querySelector !== 'function') return false;
    return Boolean(
      scope.querySelector('[data-testid="input-cancel-button"]') ||
      scope.querySelector('[data-testid="stop-button"]') ||
      scope.querySelector('[data-testid="agent-loading"]') ||
      scope.querySelector('.animate-shimmer-text')
    );
  }

  function extractInlineAgentsFromSteps(steps) {
    if (!Array.isArray(steps)) return [];
    const out = [];
    const seen = new Set();
    const pushAgent = (raw) => {
      if (!raw || typeof raw !== 'object') return;
      const cid = String(raw.conversationId || raw.cascadeId || raw.id || '').trim();
      const key = cid || `${raw.role || raw.title || ''}:${out.length}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        conversationId: cid,
        role: raw.role || '',
        title: raw.title || raw.name || '',
        subtitle: raw.subtitle || raw.summary || raw.task || '',
        typeName: raw.typeName || raw.subagentType || '',
        status: raw.status,
        stepCount: raw.stepCount || 0,
        createdAt: raw.createdAt || raw.startedAt,
        updatedAt: raw.updatedAt || raw.completedAt,
      });
    };

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (!s || typeof s !== 'object') continue;
      const val = s.step?.value;
      const m = s.metadata;
      if (Array.isArray(val?.subagents)) {
        for (let j = 0; j < val.subagents.length; j++) pushAgent(val.subagents[j]);
      }
      if (Array.isArray(val?.results)) {
        for (let j = 0; j < val.results.length; j++) pushAgent(val.results[j]);
      } else if (val?.results && typeof val.results === 'object') {
        for (const [k, v] of Object.entries(val.results)) {
          if (v && typeof v === 'object') pushAgent({ conversationId: v.conversationId || k, ...v });
        }
      }
      if (val?.conversationId && !Array.isArray(val?.subagents)) {
        pushAgent({
          conversationId: val.conversationId,
          role: val.args?.Role ?? val.args?.role ?? val.role ?? '',
          title: val.args?.name ?? val.title ?? '',
          subtitle: m?.toolSummary || val.args?.Prompt || val.args?.Task || '',
          status: s.status,
          createdAt: m?.startedAt || m?.createdAt,
          updatedAt: m?.completedAt,
        });
      }
      if (Array.isArray(m?.toolCall?.subagents)) {
        for (let j = 0; j < m.toolCall.subagents.length; j++) pushAgent(m.toolCall.subagents[j]);
      }
      if (typeof m?.subagentConversationId === 'string' && m.subagentConversationId) {
        pushAgent({
          conversationId: m.subagentConversationId,
          title: m.toolSummary || '',
          status: s.status,
          createdAt: m.startedAt || m.createdAt,
          updatedAt: m.completedAt,
        });
      }
    }
    return out;
  }

  function createSvgEl(doc, tag, attrs) {
    const NS = 'http://www.w3.org/2000/svg';
    const el = typeof doc.createElementNS === 'function' ? doc.createElementNS(NS, tag) : doc.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    }
    return el;
  }

  const KIND_CSS_VAR = {
    read: 'var(--ag-viz-read, #6B94C8)',
    search: 'var(--ag-viz-search, #58A6A6)',
    edit: 'var(--ag-viz-edit, #C9965B)',
    cmd: 'var(--ag-viz-cmd, #D97757)',
    agent: 'var(--ag-viz-agent, #9B72CB)',
    mcp: 'var(--ag-viz-mcp, #5EA67F)',
    error: 'var(--ag-viz-error, #E5534B)',
    other: 'var(--ag-viz-other, #8A8F9E)',
  };

  function createGanttGlyphSvg(doc, items) {
    const list = Array.isArray(items) && items.length ? items.slice(0, 4) : null;
    const svg = createSvgEl(doc, 'svg', {
      width: list ? 20 : 12,
      height: 12,
      viewBox: list ? '0 0 22 12' : '0 0 16 16',
      fill: 'none',
      'aria-hidden': 'true',
      class: 'ag-viz-ico ag-viz-spark-svg',
    });
    if (!list) {
      svg.appendChild(createSvgEl(doc, 'rect', { x: 2, y: 2.5, width: 6, height: 2.2, rx: 1, fill: 'currentColor' }));
      svg.appendChild(createSvgEl(doc, 'rect', { x: 5, y: 6.9, width: 8, height: 2.2, rx: 1, fill: 'currentColor' }));
      svg.appendChild(createSvgEl(doc, 'rect', { x: 8, y: 11.3, width: 6, height: 2.2, rx: 1, fill: 'currentColor' }));
      return svg;
    }
    const count = list.length;
    const barH = count <= 2 ? 3 : count === 3 ? 2.4 : 1.9;
    const gap = count <= 2 ? 2.2 : count === 3 ? 1.4 : 1.05;
    const totalH = count * barH + (count - 1) * gap;
    const y0 = (12 - totalH) / 2;
    for (let i = 0; i < count; i++) {
      const it = list[i];
      const lx = Math.max(0, Math.min(18, (it.leftPct / 100) * 20));
      const w = Math.max(3.5, Math.min(22 - lx, (it.widthPct / 100) * 20));
      svg.appendChild(createSvgEl(doc, 'rect', {
        x: lx.toFixed(1),
        y: (y0 + i * (barH + gap)).toFixed(1),
        width: w.toFixed(1),
        height: barH.toFixed(1),
        rx: 1,
        fill: KIND_CSS_VAR[it.kind] || KIND_CSS_VAR.other,
      }));
    }
    return svg;
  }

  function createBranchGlyphSvg(doc) {
    const svg = createSvgEl(doc, 'svg', {
      width: 12,
      height: 12,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      class: 'ag-viz-ico',
    });
    svg.appendChild(createSvgEl(doc, 'circle', { cx: 4, cy: 3.5, r: 1.5 }));
    svg.appendChild(createSvgEl(doc, 'circle', { cx: 4, cy: 12.5, r: 1.5 }));
    svg.appendChild(createSvgEl(doc, 'circle', { cx: 12, cy: 6.5, r: 1.5 }));
    svg.appendChild(createSvgEl(doc, 'path', { d: 'M4 5v6M4 8.5c0-1.5 1.5-2 3-2h3.5' }));
    return svg;
  }

  function syncLiveSpinAndQCards(doc) {
    if (!doc?.querySelectorAll) return false;
    let foundLiveSpin = false;
    const desiredSpin = new Set();

    const shimmers = doc.querySelectorAll('.animate-shimmer-text');
    for (let i = 0; i < shimmers.length; i++) {
      const sh = shimmers[i];
      if (!sh || sh.closest?.('aside, [data-testid="conversation-list-sidebar"], [data-testid="overview-panel"], [data-testid="thinking-collapsible-trigger"], [data-testid="worked-for-collapsible"]')) {
        continue;
      }
      const cv = sh.closest?.('[data-testid="conversation-view"]');
      if (!cv && sh.closest?.('[data-testid="sidebar-split"]')) continue;
      const host =
        sh.closest?.('[data-testid="tool-group-collapsible"]') ||
        sh.closest?.('[data-testid="subagent-group-collapsible"]') ||
        sh.closest?.('[data-testid="agent-loading"]') ||
        sh.closest?.('[data-testid="ephemeral-tool-status"]') ||
        sh.closest?.('div.min-h-8.rounded-lg.tabular-nums.select-none') ||
        sh.closest?.('div.min-h-8');
      if (host) {
        desiredSpin.add(host);
        foundLiveSpin = true;
      }
    }

    const elapsedNodes = doc.querySelectorAll('[data-testid="tool-group-elapsed"]');
    for (let i = 0; i < elapsedNodes.length; i++) {
      const elNode = elapsedNodes[i];
      const tg =
        elNode.closest?.('[data-testid="tool-group-collapsible"]') ||
        elNode.closest?.('[data-testid="subagent-group-collapsible"]');
      if (!tg || desiredSpin.has(tg)) continue;
      if (tg.getAttribute?.('aria-expanded') !== 'true') continue;
      const groupWrap = tg.parentElement;
      if (groupWrap?.querySelector?.('[data-testid="interaction-takeover-card"], [data-testid="ask-question-option"]')) continue;
      desiredSpin.add(tg);
      foundLiveSpin = true;
    }

    const existingSpins = doc.querySelectorAll('[data-ag-cs-live-spin="1"]');
    for (let i = 0; i < existingSpins.length; i++) {
      const el = existingSpins[i];
      if (!desiredSpin.has(el)) removeAttrIfPresent(el, 'data-ag-cs-live-spin');
    }
    for (const el of desiredSpin) {
      setAttrIfChanged(el, 'data-ag-cs-live-spin', '1');
    }

    const desiredQcards = new Set();
    const qEntries = doc.querySelectorAll('[data-testid="ask-question-entry-readonly"]');
    for (let i = 0; i < qEntries.length; i++) {
      const entry = qEntries[i];
      let card =
        entry.closest?.('div.rounded-xl.border.border-border') ||
        entry.closest?.('div.rounded-xl.border') ||
        entry.closest?.('div.rounded-xl') ||
        null;
      if (!card) {
        let cur = entry.parentElement;
        for (let d = 0; cur && d < 4; d++, cur = cur.parentElement) {
          const tid = cur.getAttribute?.('data-testid');
          if (tid === 'autoscroll-viewport' || tid === 'conversation-view') break;
          if (cur.classList?.contains('rounded-xl') || (cur.classList?.contains('border') && cur.querySelector?.('.divide-y'))) {
            card = cur;
            break;
          }
        }
      }
      if (card) desiredQcards.add(card);
    }
    const existingQcards = doc.querySelectorAll('[data-ag-cs-qcard="1"]');
    for (let i = 0; i < existingQcards.length; i++) {
      if (!desiredQcards.has(existingQcards[i])) removeAttrIfPresent(existingQcards[i], 'data-ag-cs-qcard');
    }
    for (const card of desiredQcards) {
      setAttrIfChanged(card, 'data-ag-cs-qcard', '1');
    }

    return foundLiveSpin;
  }

  function renderWaterfallHost(doc, host, data, isOpen, ui) {
    const langKey = isRuLang(doc) ? 'ru' : 'en';
    setAttrIfChanged(host, 'data-open', isOpen ? '1' : '0');
    if (data.hasRunning) setAttrIfChanged(host, 'data-live', '1');
    else removeAttrIfPresent(host, 'data-live');

    let pill = host.querySelector?.('.ag-viz-wf-pill');
    let panel = host.querySelector?.('.ag-viz-wf-panel');

    const pillFresh = host.__agVizPillSig === data.sig && host.__agVizLang === langKey && Boolean(pill);
    const panelFresh = !isOpen || (host.__agVizPanelSig === data.sig && host.__agVizLang === langKey && Boolean(panel));
    if (pillFresh && panelFresh) {
      setAttrIfChanged(pill, 'aria-expanded', isOpen ? 'true' : 'false');
      setAttrIfChanged(pill, 'aria-label', isOpen ? ui.hideTimeline : ui.showTimeline);
      pill.title = isOpen ? ui.hideTimeline : ui.showTimeline;
      if (panel) panel.hidden = !isOpen;
      return;
    }

    host.__agVizLang = langKey;

    if (!pillFresh) {
      host.__agVizPillSig = data.sig;
      if (!pill) {
        pill = markNoTranslate(doc.createElement('button'));
        pill.type = 'button';
        pill.className = 'ag-viz-wf-pill';
        pill.setAttribute('data-testid', 'ag-viz-wf-pill');
        pill.setAttribute('data-no-press-spring', '1');
        host.appendChild(pill);
      }
      pill.textContent = '';
      setAttrIfChanged(pill, 'aria-expanded', isOpen ? 'true' : 'false');
      setAttrIfChanged(pill, 'aria-label', isOpen ? ui.hideTimeline : ui.showTimeline);
      pill.title = isOpen ? ui.hideTimeline : ui.showTimeline;
      if (data.hasRunning) {
        const dot = doc.createElement('span');
        dot.className = 'ag-viz-dot';
        dot.setAttribute('data-status', 'running');
        pill.appendChild(dot);
      } else {
        pill.appendChild(createGanttGlyphSvg(doc, data.items));
      }
      const pillTxt = doc.createElement('span');
      pillTxt.className = 'ag-viz-wf-pill-txt';
      const spdStr = data.hasParallel && data.speedup > 1 ? ` · ${data.speedup}×` : '';
      pillTxt.textContent = `${data.items.length} · ${formatDurationMs(data.totalMs)}${spdStr}`;
      pill.appendChild(pillTxt);
    } else if (pill) {
      setAttrIfChanged(pill, 'aria-expanded', isOpen ? 'true' : 'false');
      setAttrIfChanged(pill, 'aria-label', isOpen ? ui.hideTimeline : ui.showTimeline);
      pill.title = isOpen ? ui.hideTimeline : ui.showTimeline;
    }

    if (!isOpen) {
      if (panel) panel.hidden = true;
      return;
    }

    host.__agVizPanelSig = data.sig;

    if (!panel) {
      panel = markNoTranslate(doc.createElement('div'));
      panel.className = 'ag-viz-wf-panel';
      host.appendChild(panel);
    }
    panel.hidden = !isOpen;
    panel.textContent = '';

    const head = doc.createElement('div');
    head.className = 'ag-viz-wf-head';
    const headL = doc.createElement('div');
    headL.className = 'ag-viz-wf-head-l';
    const titleEl = doc.createElement('span');
    titleEl.className = 'ag-viz-wf-title';
    titleEl.textContent = ui.timeline;
    headL.appendChild(titleEl);

    const metaEl = doc.createElement('span');
    metaEl.className = 'ag-viz-wf-meta';
    metaEl.textContent = `${data.items.length} ${ui.calls} · ${formatDurationMs(data.totalMs)}`;
    headL.appendChild(metaEl);

    if (data.hasParallel) {
      const parBadge = doc.createElement('span');
      parBadge.className = 'ag-viz-wf-par';
      parBadge.textContent = `${data.speedup > 1 ? `${data.speedup}×` : `${data.maxConcurrency}×`} ${ui.parallel}`;
      headL.appendChild(parBadge);
    }
    head.appendChild(headL);
    panel.appendChild(head);

    const ruler = doc.createElement('div');
    ruler.className = 'ag-viz-wf-ruler';
    const rLeft = doc.createElement('span');
    rLeft.textContent = '0ms';
    const rMid = doc.createElement('span');
    rMid.textContent = formatDurationMs(Math.round(data.totalMs / 2));
    const rRight = doc.createElement('span');
    rRight.textContent = formatDurationMs(data.totalMs);
    ruler.appendChild(rLeft);
    ruler.appendChild(rMid);
    ruler.appendChild(rRight);
    panel.appendChild(ruler);

    const rowsBox = doc.createElement('div');
    rowsBox.className = 'ag-viz-wf-rows';
    for (let i = 0; i < data.items.length; i++) {
      const it = data.items[i];
      const row = doc.createElement('button');
      row.type = 'button';
      row.className = 'ag-viz-wf-row';
      row.setAttribute('data-viz-idx', String(it.idx));
      row.setAttribute('data-viz-step-id', it.id);
      row.setAttribute('data-viz-kind', it.kind);
      row.setAttribute('data-viz-status', it.status);
      row.title = `${it.name}: ${it.label} (${formatDurationMs(it.durationMs)})`;

      const lblWrap = doc.createElement('span');
      lblWrap.className = 'ag-viz-wf-lbl';
      const swatch = doc.createElement('span');
      swatch.className = 'ag-viz-wf-swatch';
      swatch.setAttribute('data-kind', it.kind);
      const lblTxt = doc.createElement('span');
      lblTxt.className = 'ag-viz-wf-lbl-txt';
      lblTxt.textContent = it.label;
      lblWrap.appendChild(swatch);
      lblWrap.appendChild(lblTxt);

      const track = doc.createElement('span');
      track.className = 'ag-viz-wf-track';
      const bar = doc.createElement('span');
      bar.className = 'ag-viz-wf-bar';
      bar.setAttribute('data-kind', it.kind);
      bar.setAttribute('data-status', it.status);
      bar.style.left = `${it.leftPct}%`;
      bar.style.width = `${it.widthPct}%`;
      track.appendChild(bar);

      const dur = doc.createElement('span');
      dur.className = 'ag-viz-wf-dur';
      dur.textContent = formatDurationMs(it.durationMs);

      row.appendChild(lblWrap);
      row.appendChild(track);
      row.appendChild(dur);
      rowsBox.appendChild(row);
    }
    panel.appendChild(rowsBox);
  }

  function statusLabelText(st, ui) {
    if (st === 'running') return ui.running;
    if (st === 'waiting') return ui.waiting;
    if (st === 'error') return ui.error;
    if (st === 'killed') return ui.stopped;
    return ui.done;
  }

  function populateGraphCardContent(doc, card, data, ui, showCollapseBtn) {
    const head = doc.createElement('div');
    head.className = 'ag-viz-graph-head';

    const headL = doc.createElement('div');
    headL.className = 'ag-viz-graph-head-l';
    const coord = doc.createElement('span');
    coord.className = 'ag-viz-coord-chip';
    coord.appendChild(createBranchGlyphSvg(doc));
    const coordTxt = doc.createElement('span');
    coordTxt.textContent = ui.coordinator;
    coord.appendChild(coordTxt);
    headL.appendChild(coord);

    const summary = doc.createElement('span');
    summary.className = 'ag-viz-graph-summary';
    const roleTitle = data.isSwarm ? ui.swarm : ui.subagents;
    const parts = [`${roleTitle} · ${data.totalCount}`];
    if (data.activeCount > 0) parts.push(`${data.activeCount} ${ui.live}`);
    else if (data.waitingCount > 0) parts.push(`${data.waitingCount} ${ui.waiting}`);
    summary.textContent = parts.join(' · ');
    headL.appendChild(summary);
    head.appendChild(headL);

    if (showCollapseBtn) {
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-viz-graph-close';
      closeBtn.setAttribute('aria-label', ui.collapse);
      closeBtn.title = ui.collapse;
      closeBtn.textContent = '×';
      head.appendChild(closeBtn);
    }
    card.appendChild(head);

    const tree = doc.createElement('div');
    tree.className = 'ag-viz-tree';
    for (let i = 0; i < data.nodes.length; i++) {
      const n = data.nodes[i];
      const row = doc.createElement('div');
      row.className = 'ag-viz-worker-row';
      row.setAttribute('data-status', n.status);

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-viz-worker';
      btn.setAttribute('data-cid', n.id);
      btn.setAttribute('data-status', n.status);
      btn.setAttribute('data-kind', n.kind);
      btn.title = `${n.label} — ${statusLabelText(n.status, ui)} (${ui.openWorker})`;

      const left = doc.createElement('span');
      left.className = 'ag-viz-w-left';
      const dot = doc.createElement('span');
      dot.className = 'ag-viz-dot ag-viz-w-dot';
      dot.setAttribute('data-status', n.status);
      const name = doc.createElement('span');
      name.className = 'ag-viz-w-name';
      name.textContent = n.label;
      left.appendChild(dot);
      left.appendChild(name);
      if (n.kind === 'browser' || n.kind === 'computer') {
        const kTag = doc.createElement('span');
        kTag.className = 'ag-viz-w-kind';
        kTag.textContent = n.kind;
        left.appendChild(kTag);
      }

      const meta = doc.createElement('span');
      meta.className = 'ag-viz-w-meta';
      const metaBits = [];
      if (n.stepCount > 0) metaBits.push(`${n.stepCount} ${ui.steps}`);
      if (n.elapsedMs > 0) metaBits.push(formatDurationMs(n.elapsedMs));
      metaBits.push(statusLabelText(n.status, ui));
      meta.textContent = metaBits.join(' · ');

      btn.appendChild(left);
      btn.appendChild(meta);
      row.appendChild(btn);
      tree.appendChild(row);
    }
    card.appendChild(tree);

    if (data.hiddenCount > 0) {
      const more = doc.createElement('div');
      more.className = 'ag-viz-more';
      more.textContent = ui.moreWorkers(data.hiddenCount);
      card.appendChild(more);
    }
  }

  function renderGraphHost(doc, host, data, isOpen, ui, isDock) {
    const langKey = isRuLang(doc) ? 'ru' : 'en';
    const hasLive = data.activeCount > 0 || data.waitingCount > 0;
    setAttrIfChanged(host, 'data-open', isOpen ? '1' : '0');
    if (hasLive) setAttrIfChanged(host, 'data-live', '1');
    else removeAttrIfPresent(host, 'data-live');

    let pill = host.querySelector?.('.ag-viz-graph-pill');
    let card = host.querySelector?.('.ag-viz-graph-card');

    const pillFresh = host.__agVizPillSig === data.sig && host.__agVizLang === langKey && Boolean(pill);
    const cardFresh = !isOpen || (host.__agVizPanelSig === data.sig && host.__agVizLang === langKey && Boolean(card));
    if (pillFresh && cardFresh) {
      setAttrIfChanged(pill, 'aria-expanded', isOpen ? 'true' : 'false');
      if (card) card.hidden = !isOpen;
      return;
    }

    host.__agVizLang = langKey;

    if (!pillFresh) {
      host.__agVizPillSig = data.sig;
      if (!pill) {
        pill = markNoTranslate(doc.createElement('button'));
        pill.type = 'button';
        pill.className = 'ag-viz-graph-pill';
        pill.setAttribute('data-testid', 'ag-viz-graph-pill');
        pill.setAttribute('data-no-press-spring', '1');
        host.appendChild(pill);
      }
      pill.textContent = '';
      setAttrIfChanged(pill, 'aria-expanded', isOpen ? 'true' : 'false');
      if (data.activeCount > 0) {
        const dot = doc.createElement('span');
        dot.className = 'ag-viz-dot';
        dot.setAttribute('data-status', 'running');
        pill.appendChild(dot);
      } else {
        pill.appendChild(createBranchGlyphSvg(doc));
      }
      const pillTxt = doc.createElement('span');
      const titleLabel = data.isSwarm ? ui.swarm : ui.subagents;
      pillTxt.textContent = isDock
        ? data.activeCount > 0
          ? `${titleLabel} · ${data.activeCount} ${ui.live}`
          : `${titleLabel} · ${data.totalCount}`
        : `${data.totalCount}${data.activeCount > 0 ? ` · ${data.activeCount} ${ui.live}` : ''}`;
      pill.appendChild(pillTxt);
    } else if (pill) {
      setAttrIfChanged(pill, 'aria-expanded', isOpen ? 'true' : 'false');
    }

    if (!isOpen) {
      if (card) card.hidden = true;
      return;
    }

    host.__agVizPanelSig = data.sig;
    if (!card) {
      card = markNoTranslate(doc.createElement('div'));
      card.className = 'ag-viz-graph-card';
      host.appendChild(card);
    }
    if (hasLive) setAttrIfChanged(card, 'data-live', '1');
    else removeAttrIfPresent(card, 'data-live');
    card.hidden = false;
    card.textContent = '';
    populateGraphCardContent(doc, card, data, ui, false);
  }

  const wfDataMemo = new WeakMap();
  const inlineAgentsMemo = new WeakMap();
  const memEventsMemo = new WeakMap();
  const EMPTY_MEM_EVENTS = Object.freeze([]);

  const MEM_TOOL_NAME_RE = /(?:^|_)memory_(save|forget)$/i;
  const MEM_INNER_TOOL_RE = /^memory_(save|forget)$/i;
  const CALL_MCP_TOOL_RE = /^(?:call_mcp_tool|callMcpTool|mcp_tool|mcpTool)$/i;
  const MD_ARGS_FENCE_STRICT_RE = /\*\*Arguments\*\*[: \t]*\r?\n+```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```(?=[ \t]*(?:\r?\n|$))/i;
  const MD_ARGS_FENCE_RE = /\*\*Arguments\*\*[: \t]*\r?\n+```(?:json)?[ \t]*\r?\n([\s\S]*?)```/i;
  const MD_RESULT_FENCE_STRICT_RE = /\*\*Result\*\*[: \t]*\r?\n+```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```(?=[ \t]*(?:\r?\n|$))/i;
  const MD_RESULT_FENCE_RE = /\*\*Result\*\*[: \t]*\r?\n+```(?:json)?[ \t]*\r?\n([\s\S]*?)```/i;
  const MD_RESULT_PLAIN_RE = /\*\*Result\*\*[: \t]*\r?\n+([\s\S]+?)(?=\r?\n+\*\*|$)/i;
  const HOOK_CARD_TEXT_RE = /^(Память|Вспомнил)\s*[·•]\s*([^\n]+)/;
  const HOOK_CARD_STRONG_RE = /^(Память|Вспомнил)\s*[·•]\s*([^\n]*)/;
  const HOOK_CARD_SKIP_SEL =
    '[data-testid="planner-response-text"], [data-testid="user-message-bubble"], [data-testid="agent-response"] .leading-relaxed, .ag-viz-root, pre, code, aside, [data-testid="conversation-list-sidebar"], [data-testid="overview-panel"]';

  function safeJsonParse(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!s || (s[0] !== '{' && s[0] !== '[')) return null;
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  }

  function collectRenderBlocksText(raw) {
    if (!raw) return '';
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw)) {
      const parts = [];
      for (let i = 0; i < raw.length; i++) {
        const s = collectRenderBlocksText(raw[i]);
        if (s) parts.push(s);
      }
      return parts.join('\n');
    }
    if (typeof raw === 'object') {
      if (typeof raw.text === 'string') return raw.text;
      if (typeof raw.markdown === 'string') return raw.markdown;
      if (typeof raw.content === 'string') return raw.content;
      if (typeof raw.value === 'string') return raw.value;
      if (raw.value && typeof raw.value === 'object') return collectRenderBlocksText(raw.value);
      if (raw.part && typeof raw.part === 'object') return collectRenderBlocksText(raw.part);
      if (raw.block && typeof raw.block === 'object') return collectRenderBlocksText(raw.block);
    }
    return '';
  }

  function unwrapToolArgs(raw) {
    const obj = typeof raw === 'string' ? safeJsonParse(raw) : raw;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { serverName: '', toolName: '', args: null };
    }
    const serverName = String(obj.ServerName ?? obj.serverName ?? '').trim();
    const toolName = String(obj.ToolName ?? obj.toolName ?? '').trim();
    const rawInner = obj.Arguments !== undefined ? obj.Arguments : obj.arguments;
    if (rawInner !== undefined) {
      const inner = typeof rawInner === 'string' ? safeJsonParse(rawInner) : rawInner;
      if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
        return { serverName, toolName, args: inner };
      }
    }
    return { serverName, toolName, args: obj };
  }

  function pickStr(...vals) {
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (typeof v === 'string') {
        const s = v.trim();
        if (s) return s;
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        return String(v);
      }
    }
    return '';
  }

  function mergeNonEmptyArgs(...objs) {
    const out = {};
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i];
      if (!o || typeof o !== 'object') continue;
      for (const [k, v] of Object.entries(o)) {
        if (v !== undefined && v !== null && v !== '') out[k] = v;
      }
    }
    return out;
  }

  function extractMemoryEventsFromSteps(steps) {
    if (!Array.isArray(steps) || !steps.length) return EMPTY_MEM_EVENTS;
    const cached = memEventsMemo.get(steps);
    if (cached && cached.len === steps.length) return cached.events;

    const events = [];
    let anyRunning = false;
    let anyUnsettled = false;

    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      if (!st || typeof st !== 'object') continue;

      const rawStatus = st.status ?? st.metadata?.status;
      const statusStr = typeof rawStatus === 'string' ? rawStatus.trim() : '';
      const isStepRunning =
        rawStatus === 2 ||
        rawStatus === 1 ||
        /^(?:CORTEX_STEP_STATUS_)?(?:RUNNING|PENDING|GENERATING|QUEUED)$/i.test(statusStr);
      if (isStepRunning) anyRunning = true;

      const meta = st.metadata && typeof st.metadata === 'object' ? st.metadata : null;
      const val = st.step?.value && typeof st.step.value === 'object' ? st.step.value : null;

      const nameCandidates = [
        meta?.toolCall?.name,
        val?.toolName,
        val?.name,
        st.step?.case,
      ];
      let kind = '';
      let isCallMcpTool = false;
      for (let c = 0; c < nameCandidates.length; c++) {
        const cand = typeof nameCandidates[c] === 'string' ? nameCandidates[c].trim() : '';
        if (!cand) continue;
        const dm = MEM_TOOL_NAME_RE.exec(cand);
        if (dm) {
          kind = dm[1].toLowerCase();
          break;
        }
        if (CALL_MCP_TOOL_RE.test(cand)) {
          isCallMcpTool = true;
        }
      }

      if (!kind && !isCallMcpTool) continue;

      const resObj = val?.result && typeof val.result === 'object' ? val.result : null;
      const callArgsWrapped = unwrapToolArgs(meta?.toolCall?.argumentsJson ?? meta?.toolCall?.arguments);
      const valArgsWrapped = unwrapToolArgs(val?.args);
      let mdText = '';
      let mdArgsWrapped = { args: {}, serverName: '', toolName: '' };

      if (!kind) {
        let serverName = valArgsWrapped.serverName || callArgsWrapped.serverName;
        let innerTool = valArgsWrapped.toolName || callArgsWrapped.toolName;
        if (!serverName || !innerTool) {
          mdText = collectRenderBlocksText(
            resObj?.stepRenderInfo?.contentBlocks ?? val?.renderInfo?.contentBlocks
          );
          const mdArgsMatch = mdText ? (MD_ARGS_FENCE_STRICT_RE.exec(mdText) || MD_ARGS_FENCE_RE.exec(mdText)) : null;
          mdArgsWrapped = unwrapToolArgs(mdArgsMatch ? mdArgsMatch[1] : '');
          serverName = mdArgsWrapped.serverName || serverName;
          innerTool = mdArgsWrapped.toolName || innerTool;
        }
        const im = /memory/i.test(serverName) ? MEM_INNER_TOOL_RE.exec(innerTool) : null;
        if (!im) continue;
        kind = im[1].toLowerCase();
      }

      if (
        (typeof rawStatus === 'number' && rawStatus >= 4) ||
        (statusStr && /(?:ERROR|FAIL|CANCEL|INTERRUPT|REJECT|SKIP|WAITING)/i.test(statusStr)) ||
        st.error ||
        meta?.error ||
        resObj?.isError ||
        resObj?.error
      ) {
        continue;
      }

      if (!mdText) {
        mdText = collectRenderBlocksText(
          resObj?.stepRenderInfo?.contentBlocks ?? val?.renderInfo?.contentBlocks
        );
        const mdArgsMatch = mdText ? (MD_ARGS_FENCE_STRICT_RE.exec(mdText) || MD_ARGS_FENCE_RE.exec(mdText)) : null;
        if (mdArgsMatch) mdArgsWrapped = unwrapToolArgs(mdArgsMatch[1]);
      }

      const args = mergeNonEmptyArgs(callArgsWrapped.args, valArgsWrapped.args, mdArgsWrapped.args);

      let structured = null;
      if (resObj?.data?.structuredContent && typeof resObj.data.structuredContent === 'object') {
        structured = resObj.data.structuredContent;
      } else if (resObj?.structuredContent && typeof resObj.structuredContent === 'object') {
        structured = resObj.structuredContent;
      } else if (
        resObj?.data &&
        typeof resObj.data === 'object' &&
        ('action' in resObj.data || 'ok' in resObj.data)
      ) {
        structured = resObj.data;
      }

      let isError = Boolean(structured && structured.ok === false);
      let parsedType = '';
      let parsedScopeId = '';
      let parsedRelPath = '';
      let parsedRemovedCount = null;
      let parsedQuery = '';
      let hasParsedResult = Boolean(structured);

      if (!structured) {
        const mdResFence = mdText
          ? (MD_RESULT_FENCE_STRICT_RE.exec(mdText) || MD_RESULT_FENCE_RE.exec(mdText))
          : null;
        const mdResPlain = !mdResFence && mdText ? MD_RESULT_PLAIN_RE.exec(mdText) : null;
        const rawResText = mdResFence
          ? mdResFence[1]
          : mdResPlain
            ? mdResPlain[1]
            : collectRenderBlocksText(resObj?.data?.content ?? resObj?.content);

        if (rawResText && rawResText.trim()) {
          hasParsedResult = true;
          let plainRes = rawResText;
          const jsonRes = safeJsonParse(rawResText);
          if (jsonRes && typeof jsonRes === 'object' && !Array.isArray(jsonRes)) {
            if (jsonRes.isError === true || jsonRes.ok === false || jsonRes.structuredContent?.ok === false) {
              isError = true;
            }
            const sc =
              jsonRes.structuredContent && typeof jsonRes.structuredContent === 'object'
                ? jsonRes.structuredContent
                : ('action' in jsonRes || 'ok' in jsonRes || 'relPath' in jsonRes || 'removedCount' in jsonRes || 'scopeId' in jsonRes)
                  ? jsonRes
                  : null;
            if (sc) {
              structured = sc;
            } else if (Array.isArray(jsonRes.content)) {
              plainRes = collectRenderBlocksText(jsonRes.content) || rawResText;
            }
          }

          if (!structured && !isError) {
            if (/\bEncountered error\b|(?:^|\r?\n)\s*Error:/i.test(plainRes)) {
              isError = true;
            } else {
              const mSave = /Saved\s+\[(\w+)\]\s+memory\s+to\s+`([^/`]+)\/([^`]+)`/i.exec(plainRes);
              if (mSave) {
                parsedType = mSave[1];
                parsedScopeId = mSave[2];
                parsedRelPath = mSave[3];
              }
              const mRem = /Removed\s+(\d+)\s+matching\s+entr(?:y|ies)\s+from\s+`([^`]+)`/i.exec(plainRes);
              if (mRem) {
                parsedRemovedCount = Number(mRem[1]);
                parsedScopeId = parsedScopeId || mRem[2];
              }
              const mNone = /No match(?:es|ing entries) found for "([^"]+)"/i.exec(plainRes);
              if (mNone) {
                parsedRemovedCount = 0;
                parsedQuery = mNone[1];
              }
            }
          }
        }
      }

      if (isError) continue;

      const settledDone =
        rawStatus === 3 ||
        /^(?:CORTEX_STEP_STATUS_)?DONE$/i.test(statusStr) ||
        (rawStatus == null && hasParsedResult);
      if (!isStepRunning && !settledDone) anyUnsettled = true;

      const id = String(meta?.stepId || meta?.toolCall?.id || st.id || `mem-${i}`);
      const scope = pickStr(args.scope);
      const scopeId = pickStr(structured?.scopeId, parsedScopeId, args.scopeId);
      const projectTitle = pickStr(structured?.projectTitle, structured?.project);

      if (kind === 'save') {
        const fact = pickStr(structured?.fact, args.fact, structured?.text, args.text);
        const type = pickStr(structured?.type, args.type, parsedType);
        const title = pickStr(structured?.title, args.title);
        const why = pickStr(structured?.why, args.why);
        const topic = pickStr(structured?.topic, args.topic);
        const relPath = pickStr(structured?.relPath, parsedRelPath);
        events.push({
          id,
          kind: 'save',
          running: isStepRunning,
          status: isStepRunning ? 'running' : 'done',
          fact,
          type,
          title,
          why,
          topic,
          scope,
          scopeId,
          projectTitle,
          relPath,
        });
      } else {
        const query = pickStr(structured?.query, parsedQuery, args.query);
        const removed = Array.isArray(structured?.removed) ? structured.removed : [];
        let removedCount = 0;
        if (structured && structured.removedCount != null && Number.isFinite(Number(structured.removedCount))) {
          removedCount = Math.max(0, Number(structured.removedCount));
        } else if (removed.length > 0) {
          removedCount = removed.length;
        } else if (parsedRemovedCount !== null && Number.isFinite(parsedRemovedCount)) {
          removedCount = Math.max(0, parsedRemovedCount);
        }
        const relPathSet = new Set();
        if (typeof structured?.relPath === 'string' && structured.relPath.trim()) {
          relPathSet.add(structured.relPath.trim());
        }
        if (Array.isArray(structured?.relPaths)) {
          for (let r = 0; r < structured.relPaths.length; r++) {
            const rp = String(structured.relPaths[r] || '').trim();
            if (rp) relPathSet.add(rp);
          }
        }
        for (let r = 0; r < removed.length; r++) {
          const rp = String(removed[r]?.relPath || '').trim();
          if (rp) relPathSet.add(rp);
        }
        events.push({
          id,
          kind: 'forget',
          running: isStepRunning,
          status: isStepRunning ? 'running' : 'done',
          query,
          scope,
          scopeId,
          projectTitle,
          removedCount,
          removed,
          relPaths: Array.from(relPathSet),
        });
      }
    }

    const out = events.length ? events : EMPTY_MEM_EVENTS;
    if (!anyRunning && !anyUnsettled) {
      memEventsMemo.set(steps, { len: steps.length, events: out });
    }
    return out;
  }

  function createMemoryLayersSvg(doc) {
    const svg = createSvgEl(doc, 'svg', {
      viewBox: '0 0 24 24',
      width: 15,
      height: 15,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.7,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      class: 'ag-viz-mem-ico',
    });
    svg.appendChild(createSvgEl(doc, 'path', { d: 'M12 3 3.5 7.5 12 12l8.5-4.5L12 3Z' }));
    svg.appendChild(createSvgEl(doc, 'path', { d: 'M3.5 12 12 16.5 20.5 12' }));
    svg.appendChild(createSvgEl(doc, 'path', { d: 'M3.5 16.5 12 21l8.5-4.5' }));
    return svg;
  }

  function buildMemEventsSig(events, langKey) {
    const bits = [langKey];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.kind === 'save') {
        bits.push(
          `s:${ev.id}:${ev.running ? 1 : 0}:${ev.type}:${ev.title}:${ev.fact}:${ev.why}:${ev.scopeId}:${ev.projectTitle}:${ev.scope}:${ev.relPath}`
        );
      } else {
        const snippet = ev.removed?.[0]?.text || '';
        const paths = (ev.relPaths || []).join(',');
        bits.push(
          `f:${ev.id}:${ev.running ? 1 : 0}:${ev.removedCount}:${ev.query}:${snippet}:${ev.scopeId}:${ev.projectTitle}:${ev.scope}:${paths}`
        );
      }
    }
    return bits.join('|');
  }

  function renderMemoryHost(doc, host, events, ui, langKey) {
    const sig = buildMemEventsSig(events, langKey);
    if (host.__agVizMemSig === sig && host.childElementCount === events.length) return;
    host.__agVizMemSig = sig;
    host.textContent = '';

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const card = markNoTranslate(doc.createElement('div'));
      card.className = 'ag-viz-mem-card';
      card.setAttribute('data-mem-kind', ev.kind);
      if (ev.running) card.setAttribute('data-live', '1');
      const scopeHint = ev.scopeId || ev.projectTitle || ev.scope || '';
      if (scopeHint) card.setAttribute('data-scope-id', scopeHint);
      card.title = ui.memOpenTitle;

      const head = doc.createElement('div');
      head.className = 'ag-viz-mem-head';
      const headLeft = doc.createElement('div');
      headLeft.className = 'ag-viz-mem-head-l';
      headLeft.appendChild(createMemoryLayersSvg(doc));

      const titleEl = doc.createElement('div');
      titleEl.className = 'ag-viz-mem-title';
      if (ev.kind === 'save') {
        if (ev.running) {
          titleEl.textContent = ev.title ? `${ui.memSaving} · ${ev.title}` : ui.memSaving;
        } else {
          const suffix = ev.title || ev.type;
          titleEl.textContent = suffix ? `${ui.memRemembered} · ${suffix}` : ui.memRemembered;
        }
      } else if (ev.running) {
        titleEl.textContent = ui.memSearching;
      } else if (ev.removedCount > 0) {
        titleEl.textContent = ui.memForgot(ev.removedCount);
      } else {
        titleEl.textContent = ui.memNotFound;
      }
      headLeft.appendChild(titleEl);
      head.appendChild(headLeft);

      if (ev.kind === 'save' && ev.type) {
        const badge = doc.createElement('span');
        badge.className = 'ag-viz-mem-badge';
        badge.textContent = ev.type;
        head.appendChild(badge);
      }
      card.appendChild(head);

      const primaryText = ev.kind === 'save' ? ev.fact : ev.query;
      const secondaryText =
        ev.kind === 'save'
          ? (ev.why ? `${ui.memWhy}${ev.why}` : '')
          : String(ev.removed?.[0]?.text || '').trim();

      if (primaryText || secondaryText) {
        const body = doc.createElement('div');
        body.className = 'ag-viz-mem-body';
        if (primaryText) {
          const p = doc.createElement('div');
          p.className = 'ag-viz-mem-fact';
          p.textContent = primaryText;
          body.appendChild(p);
        }
        if (secondaryText) {
          const s = doc.createElement('div');
          s.className = 'ag-viz-mem-why';
          s.textContent = secondaryText;
          body.appendChild(s);
        }
        card.appendChild(body);
      }

      const footBits = [];
      const scopeLabel = ev.projectTitle || ev.scopeId || ev.scope;
      if (scopeLabel) footBits.push(scopeLabel);
      if (ev.kind === 'save') {
        if (ev.relPath) footBits.push(ev.relPath);
      } else if (Array.isArray(ev.relPaths) && ev.relPaths.length) {
        for (let r = 0; r < ev.relPaths.length; r++) footBits.push(ev.relPaths[r]);
      }
      if (footBits.length) {
        const foot = doc.createElement('div');
        foot.className = 'ag-viz-mem-foot';
        foot.textContent = footBits.join(' · ');
        card.appendChild(foot);
      }

      host.appendChild(card);
    }
  }

  const memTgMemo = typeof WeakMap === 'function' ? new WeakMap() : null;

  function syncMemoryToolCards(doc) {
    if (!doc?.querySelectorAll) return false;
    let anyRunning = false;
    const tgs = doc.querySelectorAll('[data-testid="tool-group-collapsible"]') || [];
    const activeHosts = new Set();
    const ui = getUi(doc);
    const langKey = isRuLang(doc) ? 'ru' : 'en';

    for (let i = 0; i < tgs.length; i++) {
      const tg = tgs[i];
      const parent = tg.parentElement;
      if (!parent) continue;
      if (tg.closest?.('aside, [data-testid="conversation-list-sidebar"], [data-testid="overview-panel"]')) continue;

      let existingHost = null;
      const nextEl = tg.nextElementSibling;
      if (nextEl && nextEl.classList?.contains('ag-viz-mem-host')) {
        existingHost = nextEl;
      } else {
        for (const ch of parent.children || []) {
          if (ch.classList?.contains('ag-viz-mem-host') && ch.__agVizMemTargetTg === tg) {
            existingHost = ch;
            break;
          }
        }
      }

      const tgLive = Boolean(tg.querySelector?.('.animate-shimmer-text, [data-testid="tool-group-elapsed"]'));
      const cached = memTgMemo?.get(tg);
      if (cached && cached.settled && !tgLive) {
        if (!cached.events.length) {
          if (existingHost) existingHost.remove?.();
          continue;
        }
        if (existingHost && tg.nextElementSibling === existingHost && existingHost.__agVizMemLang === langKey) {
          activeHosts.add(existingHost);
          continue;
        }
      }

      const steps = findStepsFromFiber(tg);
      const stepLen = Array.isArray(steps) ? steps.length : -1;
      let events;
      let tgRunning = false;
      if (cached && cached.stepsRef === steps && cached.stepLen === stepLen && !cached.anyRunning && !tgLive) {
        events = cached.events;
        cached.settled = true;
      } else {
        events = extractMemoryEventsFromSteps(steps);
        for (let e = 0; e < events.length; e++) {
          if (events[e].running) {
            tgRunning = true;
            break;
          }
        }
        memTgMemo?.set(tg, {
          stepsRef: steps,
          stepLen,
          events,
          anyRunning: tgRunning,
          settled: !tgLive && !tgRunning,
        });
      }
      if (!events.length) {
        if (existingHost) existingHost.remove?.();
        continue;
      }
      if (tgRunning) anyRunning = true;

      let host = existingHost;
      if (!host) {
        host = markNoTranslate(doc.createElement('div'));
        host.className = 'ag-viz-mem-host ag-viz-root';
        host.setAttribute('data-ag-owned', '1');
        host.setAttribute('data-ag-cs-exec-viz', '1');
        if (tg.nextSibling && typeof parent.insertBefore === 'function') {
          parent.insertBefore(host, tg.nextSibling);
        } else {
          parent.appendChild(host);
        }
      } else if (tg.nextElementSibling !== host && typeof parent.insertBefore === 'function') {
        parent.insertBefore(host, tg.nextSibling);
      }
      host.__agVizMemTargetTg = tg;
      host.__agVizMemLang = langKey;
      activeHosts.add(host);
      renderMemoryHost(doc, host, events, ui, langKey);
    }

    const allMemHosts = doc.querySelectorAll('.ag-viz-mem-host') || [];
    for (let i = 0; i < allMemHosts.length; i++) {
      if (!activeHosts.has(allMemHosts[i])) allMemHosts[i].remove?.();
    }
    return anyRunning;
  }

  const hookCardMemo = typeof WeakMap === 'function' ? new WeakMap() : null;

  function syncMemoryHookCards(doc) {
    if (!doc?.querySelectorAll) return;
    const candidates = doc.querySelectorAll('[data-testid="autoscroll-viewport"] div.w-full.my-0\\.5.px-2') || [];
    const desired = new Map();

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (!el || el.closest?.(HOOK_CARD_SKIP_SEL)) continue;
      const strongEl = el.querySelector?.('strong, b');
      if (!strongEl) {
        if (hookCardMemo) hookCardMemo.delete(el);
        continue;
      }
      const strongTxt = (strongEl.textContent || '').trim();
      const cached = hookCardMemo?.get(el);
      if (cached && cached.strongTxt === strongTxt) {
        if (cached.info) desired.set(el, cached.info);
        continue;
      }
      const sm = HOOK_CARD_STRONG_RE.exec(strongTxt);
      if (!sm) {
        if (hookCardMemo) hookCardMemo.set(el, { strongTxt, info: null });
        continue;
      }
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length >= 700 || !HOOK_CARD_TEXT_RE.test(txt)) {
        if (hookCardMemo) hookCardMemo.set(el, { strongTxt, info: null });
        continue;
      }
      const cardKind = sm[1] === 'Память' ? 'session' : 'recall';
      const projectTitle = (sm[2] || '').trim();
      const info = { cardKind, projectTitle };
      if (hookCardMemo) hookCardMemo.set(el, { strongTxt, info });
      desired.set(el, info);
    }

    const existing = doc.querySelectorAll('[data-ag-mem-card]') || [];
    for (let i = 0; i < existing.length; i++) {
      if (!desired.has(existing[i])) {
        removeAttrIfPresent(existing[i], 'data-ag-mem-card');
        removeAttrIfPresent(existing[i], 'data-ag-mem-project');
      }
    }

    for (const [el, info] of desired.entries()) {
      setAttrIfChanged(el, 'data-ag-mem-card', info.cardKind);
      if (info.projectTitle) setAttrIfChanged(el, 'data-ag-mem-project', info.projectTitle);
      else removeAttrIfPresent(el, 'data-ag-mem-project');
    }
  }

  function syncToolWaterfalls(doc, nowMs) {
    let anyRunning = false;
    const tgs = Array.from(doc.querySelectorAll?.('[data-testid="tool-group-collapsible"]') || []);
    const activeHosts = new Set();

    const lastTgByCv = new Map();
    for (let i = 0; i < tgs.length; i++) {
      const cv = tgs[i].closest?.('[data-testid="conversation-view"]') || doc;
      lastTgByCv.set(cv, tgs[i]);
    }
    const runningCvCache = new Map();

    for (let i = 0; i < tgs.length; i++) {
      const tg = tgs[i];
      const parent = tg.parentElement;
      if (!parent) continue;
      if (tg.closest?.('aside, [data-testid="conversation-list-sidebar"], [data-testid="overview-panel"]')) continue;

      const cv = tg.closest?.('[data-testid="conversation-view"]') || doc;
      let cvRun = runningCvCache.get(cv);
      if (cvRun === undefined) {
        cvRun = isCvRunning(cv, doc);
        runningCvCache.set(cv, cvRun);
      }
      const tgRun = Boolean(
        tg.getAttribute?.('data-ag-cs-live-spin') === '1' ||
        tg.querySelector?.('.animate-shimmer-text') ||
        tg.querySelector?.('[data-testid="status-loading-spinner"]') ||
        (cvRun && lastTgByCv.get(cv) === tg)
      );

      const steps = findStepsFromFiber(tg);
      let data = !tgRun && steps ? wfDataMemo.get(steps) : null;
      if (!data) {
        data = extractWaterfallData(steps, tgRun, nowMs);
        if (!tgRun && steps && !data.hasRunning) wfDataMemo.set(steps, data);
      }
      let existingHost = null;
      for (const ch of parent.children || []) {
        if (ch.classList?.contains('ag-viz-wf-host')) {
          existingHost = ch;
          break;
        }
      }

      if (!data.items.length || (data.items.length < 2 && !data.hasRunning)) {
        if (existingHost) existingHost.remove();
        continue;
      }

      if (data.hasRunning) anyRunning = true;
      let host = existingHost;
      if (!host) {
        host = markNoTranslate(doc.createElement('span'));
        host.className = 'ag-viz-wf-host ag-viz-root';
        host.setAttribute('data-ag-owned', '1');
        host.setAttribute('data-ag-cs-exec-viz', '1');
        if (tg.nextSibling && typeof parent.insertBefore === 'function') {
          parent.insertBefore(host, tg.nextSibling);
        } else {
          parent.appendChild(host);
        }
      }
      host.__agVizTargetTg = tg;
      activeHosts.add(host);
      const isOpen = Boolean(wfOpenMap.get(tg));
      renderWaterfallHost(doc, host, data, isOpen, getUi(doc));
    }

    const allWfHosts = doc.querySelectorAll?.('.ag-viz-wf-host') || [];
    for (let i = 0; i < allWfHosts.length; i++) {
      if (!activeHosts.has(allWfHosts[i])) allWfHosts[i].remove();
    }
    return anyRunning;
  }

  function syncSubagentGraphs(doc, nowMs) {
    let anyRunning = false;
    const store = getStore(doc);
    let storeState = null;
    try {
      storeState = store?.getState?.() || null;
    } catch {}
    const traj = storeState?.trajectorySummaries || null;
    const ui = getUi(doc);

    const activeHosts = new Set();
    const sgs = Array.from(doc.querySelectorAll?.('[data-testid="subagent-group-collapsible"]') || []);
    for (let i = 0; i < sgs.length; i++) {
      const sg = sgs[i];
      const parent = sg.parentElement;
      if (!parent) continue;
      if (sg.closest?.('aside, [data-testid="conversation-list-sidebar"], [data-testid="overview-panel"]')) continue;

      const steps = findStepsFromFiber(sg);
      let inlineAgents;
      if (Array.isArray(steps)) {
        const cached = inlineAgentsMemo.get(steps);
        if (cached && cached.len === steps.length) {
          inlineAgents = cached.list;
        } else {
          inlineAgents = extractInlineAgentsFromSteps(steps);
          const sgRunning = Boolean(
            sg.getAttribute?.('data-ag-cs-live-spin') === '1' ||
            sg.querySelector?.('.animate-shimmer-text, [data-testid="status-loading-spinner"]')
          );
          const hasLiveInline = inlineAgents.some((a) => {
            const st = mapInlineWorkerStatus(a.status);
            return st === 'running' || st === 'waiting';
          });
          if (!sgRunning && !hasLiveInline) {
            inlineAgentsMemo.set(steps, { len: steps.length, list: inlineAgents });
          }
        }
      } else {
        inlineAgents = [];
      }
      let existingHost = null;
      for (const ch of parent.children || []) {
        if (ch.classList?.contains('ag-viz-graph-inline')) {
          existingHost = ch;
          break;
        }
      }

      if (!inlineAgents.length) {
        if (existingHost) existingHost.remove();
        continue;
      }

      const cv = sg.closest?.('[data-testid="conversation-view"]') || null;
      const cvCid = resolveActiveCascadeId(cv, storeState, doc);
      const scopedIds = inlineAgents.map((a) => a.conversationId).filter(Boolean);
      const scopedKey = cvCid || '__inline_group__';
      const scopedTraj = {
        summaries: traj?.summaries || {},
        indexes: { byParent: { [scopedKey]: scopedIds } },
      };
      const data = extractSubagentGraphData(scopedKey, scopedTraj, inlineAgents, nowMs);
      if (!data.totalCount) {
        if (existingHost) existingHost.remove();
        continue;
      }
      if (data.activeCount > 0 || data.waitingCount > 0) anyRunning = true;

      let host = existingHost;
      if (!host) {
        host = markNoTranslate(doc.createElement('span'));
        host.className = 'ag-viz-graph-host ag-viz-graph-inline ag-viz-root';
        host.setAttribute('data-ag-owned', '1');
        host.setAttribute('data-ag-cs-exec-viz', '1');
        if (sg.nextSibling && typeof parent.insertBefore === 'function') {
          parent.insertBefore(host, sg.nextSibling);
        } else {
          parent.appendChild(host);
        }
      }
      activeHosts.add(host);
      const isOpen = Boolean(subInlineOpenMap.get(sg));
      renderGraphHost(doc, host, data, isOpen, ui, false);
    }

    const cvs = Array.from(doc.querySelectorAll?.('[data-testid="conversation-view"]') || []);
    for (let i = 0; i < cvs.length; i++) {
      const cv = cvs[i];
      if (cv.closest?.('[data-testid="subagent-tab-conversation"]') || cv.closest?.('.agy-home') || cv.querySelector?.('.agy-home')) {
        continue;
      }
      const parentCid = resolveActiveCascadeId(cv, storeState, doc);
      if (!parentCid || !traj) continue;
      const data = extractSubagentGraphData(parentCid, traj, null, nowMs);
      if (data.totalCount < 1) continue;

      if (data.activeCount > 0 || data.waitingCount > 0) anyRunning = true;
      const vp = cv.querySelector?.('[data-testid="autoscroll-viewport"]');
      const dockParent = vp?.parentElement && cv.contains?.(vp.parentElement) ? vp.parentElement : cv;

      let dock = null;
      const existingDocks = cv.querySelectorAll?.('.ag-viz-graph-dock') || [];
      for (let j = 0; j < existingDocks.length; j++) {
        if (existingDocks[j].parentElement === dockParent && !dock) dock = existingDocks[j];
        else existingDocks[j].remove();
      }
      if (!dock) {
        dock = markNoTranslate(doc.createElement('div'));
        dock.className = 'ag-viz-graph-host ag-viz-graph-dock ag-viz-root';
        dock.setAttribute('data-ag-owned', '1');
        dock.setAttribute('data-ag-cs-exec-viz', '1');
        dockParent.appendChild(dock);
      }
      dock.setAttribute('data-parent-cid', parentCid);
      activeHosts.add(dock);

      const pref = dockPrefByParent.get(parentCid);
      const isOpen = Boolean(pref?.expandedByUser);
      renderGraphHost(doc, dock, data, isOpen, ui, true);
    }

    const allGraphHosts = doc.querySelectorAll?.('.ag-viz-graph-host') || [];
    for (let i = 0; i < allGraphHosts.length; i++) {
      if (!activeHosts.has(allGraphHosts[i])) allGraphHosts[i].remove();
    }

    return anyRunning;
  }

  function findExpandedToolBody(tg) {
    const parent = tg?.parentElement;
    if (!parent) return null;
    for (const ch of parent.children || []) {
      if (ch !== tg && ch.tagName === 'DIV' && ch.classList?.contains('bleed-contain')) return ch;
    }
    let cur = tg.nextElementSibling;
    while (cur) {
      if (cur.tagName === 'DIV' && !cur.classList?.contains('ag-viz-wf-host')) return cur;
      cur = cur.nextElementSibling;
    }
    return null;
  }

  function jumpToToolStep(tg, idx, stepId) {
    if (!tg || destroyed) return;
    const body = findExpandedToolBody(tg);
    if (!body) return;
    let target = null;
    if (stepId) {
      const stepEls = body.querySelectorAll?.('[data-step-id]') || [];
      for (let i = 0; i < stepEls.length; i++) {
        if (stepEls[i].getAttribute?.('data-step-id') === stepId) {
          target = stepEls[i];
          break;
        }
      }
    }
    if (!target) {
      let listBox = body;
      for (let d = 0; d < 2; d++) {
        if (listBox.children?.length === 1 && listBox.firstElementChild?.tagName === 'DIV') {
          listBox = listBox.firstElementChild;
        } else {
          break;
        }
      }
      const rows = Array.from(listBox.children || []).filter((el) => el.tagName === 'DIV' || el.tagName === 'BUTTON');
      if (rows.length > 0) {
        const clamped = Math.max(0, Math.min(rows.length - 1, Number(idx) || 0));
        target = rows[clamped];
      }
    }
    if (!target) return;
    try {
      target.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    } catch {
      try {
        target.scrollIntoView?.(false);
      } catch {}
    }
    target.classList?.add('ag-viz-jump-flash');
    const win = getWin();
    const st = typeof win?.setTimeout === 'function' ? win.setTimeout : setTimeout;
    const tid = st(() => {
      jumpTimers.delete(tid);
      if (!destroyed) target.classList?.remove('ag-viz-jump-flash');
    }, 900);
    tid?.unref?.();
    jumpTimers.add(tid);
  }

  function findCidInFiber(el, cid) {
    try {
      let f = findFiber(el);
      for (let d = 0; f && d < 8; d++, f = f.return) {
        const p = f.memoizedProps;
        if (!p) continue;
        if (p.cascadeId === cid || p.conversationId === cid || p.subagent?.conversationId === cid || p.agent?.conversationId === cid) {
          return true;
        }
      }
    } catch {}
    return false;
  }

  function openWorkerConversation(cid, anchorEl) {
    const doc = getDoc();
    if (!doc || !cid) return false;

    const subNodes = doc.querySelectorAll?.('[data-testid="subagent-node"]') || [];
    for (let i = 0; i < subNodes.length; i++) {
      const node = subNodes[i];
      if (node.getAttribute?.('data-cascade-id') === cid || findCidInFiber(node, cid)) {
        node.click?.();
        return true;
      }
    }

    const sgs = doc.querySelectorAll?.('[data-testid="subagent-group-collapsible"]') || [];
    for (let i = 0; i < sgs.length; i++) {
      const body = findExpandedToolBody(sgs[i]);
      if (!body) continue;
      const btns = body.querySelectorAll?.('button, [role="button"], a') || [];
      for (let j = 0; j < btns.length; j++) {
        const b = btns[j];
        if (
          b.getAttribute?.('data-cascade-id') === cid ||
          b.getAttribute?.('data-conversation-id') === cid ||
          findCidInFiber(b, cid)
        ) {
          b.click?.();
          return true;
        }
      }
    }

    const anchors = [
      anchorEl,
      anchorEl?.closest?.('[data-testid="conversation-view"]'),
      doc.querySelector?.('[data-testid="conversation-view"]'),
      doc.getElementById?.('root'),
    ].filter(Boolean);

    const readViewSubFn = (f) => {
      if (!f || typeof f !== 'object') return null;
      const p = f.memoizedProps;
      if (typeof p?.onViewSubagent === 'function') return p.onViewSubagent;
      if (typeof p?.value?.onViewSubagent === 'function') return p.value.onViewSubagent;
      for (let c = f.dependencies?.firstContext; c; c = c.next) {
        const v = c.memoizedValue;
        if (typeof v?.onViewSubagent === 'function') return v.onViewSubagent;
      }
      return null;
    };

    for (let a = 0; a < anchors.length; a++) {
      try {
        let f = findFiber(anchors[a]);
        for (let d = 0; f && d < 50; d++, f = f.return) {
          const fn = readViewSubFn(f);
          if (fn) {
            fn(cid);
            return true;
          }
        }
      } catch {}
    }

    const rootFiber = findFiber(doc.getElementById?.('root') || doc.body?.firstElementChild);
    if (rootFiber) {
      try {
        const q = [rootFiber];
        let visited = 0;
        while (q.length > 0 && visited < 400) {
          const f = q.shift();
          visited++;
          const fn = readViewSubFn(f);
          if (fn) {
            fn(cid);
            return true;
          }
          if (f.child) q.push(f.child);
          if (f.sibling) q.push(f.sibling);
        }
      } catch {}
    }

    const sbRows = doc.querySelectorAll?.('[data-testid="conversation-row-sidebar"]') || [];
    for (let i = 0; i < sbRows.length; i++) {
      if (sbRows[i].getAttribute?.('data-cascade-id') === cid) {
        sbRows[i].click?.();
        return true;
      }
    }

    const ovSub = doc.querySelector?.('[data-testid="overview-panel-row-subagents"]');
    if (ovSub) {
      ovSub.click?.();
      return true;
    }

    return false;
  }

  function afterRaf(fn) {
    const win = getWin();
    if (typeof win?.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(() => fn());
    } else {
      const st = typeof win?.setTimeout === 'function' ? win.setTimeout : setTimeout;
      st(fn, 16);
    }
  }

  function openMemoryPanelFromEl(hint) {
    const api = getWin()?.__agPrismMemoryPanel || G?.__agPrismMemoryPanel;
    if (api && typeof api.open === 'function') {
      api.open(hint || '');
      return true;
    }
    return false;
  }

  function hasActiveSelectionIn(el) {
    try {
      const sel = getWin()?.getSelection?.();
      const txt = sel ? String(sel).trim() : '';
      if (!txt) return false;
      if (sel.anchorNode && typeof el?.contains === 'function') {
        return el.contains(sel.anchorNode);
      }
      return true;
    } catch {
      return false;
    }
  }

  function onDocClick(ev) {
    if (destroyed || !mounted) return;
    const tgt = ev?.target;
    if (!tgt || typeof tgt.closest !== 'function') return;
    const rootViz = tgt.closest('.ag-viz-root');
    if (!rootViz) {
      const hookCard = tgt.closest('[data-ag-mem-card]');
      if (hookCard) {
        if (tgt.closest('a, button, input, textarea, select') || hasActiveSelectionIn(hookCard)) return;
        ev.preventDefault?.();
        ev.stopPropagation?.();
        openMemoryPanelFromEl(hookCard.getAttribute('data-ag-mem-project') || '');
        return;
      }
      const doc = getDoc();
      const openDocks = doc?.querySelectorAll?.('.ag-viz-graph-dock[data-open="1"]') || [];
      if (openDocks.length) {
        runSelfMut(() => {
          for (let i = 0; i < openDocks.length; i++) {
            const d = openDocks[i];
            const pcid = d.getAttribute('data-parent-cid') || '';
            if (pcid) dockPrefByParent.set(pcid, { collapsedByUser: true, expandedByUser: false });
            setAttrIfChanged(d, 'data-open', '0');
            const p = d.querySelector?.('.ag-viz-graph-pill');
            const c = d.querySelector?.('.ag-viz-graph-card');
            if (p) setAttrIfChanged(p, 'aria-expanded', 'false');
            if (c) c.hidden = true;
          }
        });
      }
      return;
    }

    const memCard = tgt.closest('.ag-viz-mem-card');
    if (memCard) {
      if (tgt.closest('a, button') || hasActiveSelectionIn(memCard)) return;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      openMemoryPanelFromEl(memCard.getAttribute('data-scope-id') || '');
      return;
    }

    const wfPill = tgt.closest('.ag-viz-wf-pill');
    const wfClose = tgt.closest('.ag-viz-wf-close');
    if (wfPill || wfClose) {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      const host = rootViz.classList?.contains('ag-viz-wf-host') ? rootViz : tgt.closest('.ag-viz-wf-host');
      const tg = host?.__agVizTargetTg || host?.parentElement?.querySelector?.('[data-testid="tool-group-collapsible"]');
      const next = host?.getAttribute('data-open') !== '1';
      if (tg) wfOpenMap.set(tg, next);
      runSelfMut(() => {
        if (!host) return;
        setAttrIfChanged(host, 'data-open', next ? '1' : '0');
        const p = host.querySelector?.('.ag-viz-wf-pill');
        const pnl = host.querySelector?.('.ag-viz-wf-panel');
        if (p) setAttrIfChanged(p, 'aria-expanded', next ? 'true' : 'false');
        if (pnl) pnl.hidden = !next;
      });
      if (next && (!host?.querySelector?.('.ag-viz-wf-panel') || host.__agVizPanelSig !== host.__agVizPillSig)) {
        runScanNow();
      }
      return;
    }

    const wfRow = tgt.closest('.ag-viz-wf-row');
    if (wfRow) {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      const host = tgt.closest('.ag-viz-wf-host');
      const tg = host?.__agVizTargetTg || host?.parentElement?.querySelector?.('[data-testid="tool-group-collapsible"]');
      if (!tg) return;
      const idx = Number(wfRow.getAttribute('data-viz-idx') || '0') || 0;
      const stepId = wfRow.getAttribute('data-viz-step-id') || '';
      if (tg.getAttribute?.('aria-expanded') !== 'true') {
        tg.click?.();
        afterRaf(() => {
          if (findExpandedToolBody(tg)) jumpToToolStep(tg, idx, stepId);
          else afterRaf(() => jumpToToolStep(tg, idx, stepId));
        });
      } else {
        jumpToToolStep(tg, idx, stepId);
      }
      return;
    }

    const gPill = tgt.closest('.ag-viz-graph-pill');
    const gClose = tgt.closest('.ag-viz-graph-close');
    if (gPill || gClose) {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      const host = rootViz.classList?.contains('ag-viz-graph-host') ? rootViz : tgt.closest('.ag-viz-graph-host');
      if (!host) return;
      const next = host.getAttribute('data-open') !== '1';
      if (host.classList?.contains('ag-viz-graph-dock')) {
        const parentCid = host.getAttribute('data-parent-cid') || '';
        const isLive = host.getAttribute('data-live') === '1';
        if (parentCid) {
          dockPrefByParent.set(parentCid, {
            collapsedByUser: isLive ? !next : false,
            expandedByUser: !isLive ? next : Boolean(next),
          });
        }
      } else {
        const sg = host.parentElement?.querySelector?.('[data-testid="subagent-group-collapsible"]');
        if (sg) subInlineOpenMap.set(sg, next);
      }
      runSelfMut(() => {
        setAttrIfChanged(host, 'data-open', next ? '1' : '0');
        const p = host.querySelector?.('.ag-viz-graph-pill');
        const c = host.querySelector?.('.ag-viz-graph-card');
        if (p) setAttrIfChanged(p, 'aria-expanded', next ? 'true' : 'false');
        if (c) c.hidden = !next;
      });
      if (next && (!host.querySelector?.('.ag-viz-graph-card') || host.__agVizPanelSig !== host.__agVizPillSig)) {
        runScanNow();
      }
      return;
    }

    const workerBtn = tgt.closest('.ag-viz-worker');
    if (workerBtn) {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      const cid = workerBtn.getAttribute('data-cid') || '';
      if (cid) openWorkerConversation(cid, workerBtn);
    }
  }

  function stopLiveTimer() {
    if (liveTimer) {
      const clearFn = getWin()?.clearInterval || clearInterval;
      clearFn(liveTimer);
      liveTimer = 0;
    }
  }

  function syncLiveTimer() {
    const doc = getDoc();
    const shouldRun = mounted && !destroyed && hasAnyLiveRunning && !isDocInactive(doc) && !isFeatureDisabled(doc);
    if (!shouldRun) {
      stopLiveTimer();
      return;
    }
    if (liveTimer) return;
    const setInt = getWin()?.setInterval || setInterval;
    liveTimer = setInt(() => {
      const curDoc = getDoc();
      if (destroyed || !mounted || isDocInactive(curDoc) || !hasAnyLiveRunning || isFeatureDisabled(curDoc)) {
        stopLiveTimer();
        return;
      }
      runScanNow(true);
    }, 1000);
    liveTimer?.unref?.();
  }

  function cleanupDom(doc) {
    if (!doc) return;
    runSelfMut(() => {
      const nodes = doc.querySelectorAll?.('[data-ag-cs-exec-viz], .ag-viz-wf-host, .ag-viz-graph-host, .ag-viz-mem-host') || [];
      for (let i = 0; i < nodes.length; i++) nodes[i].remove?.();
      const spins = doc.querySelectorAll?.('[data-ag-cs-live-spin]') || [];
      for (let i = 0; i < spins.length; i++) spins[i].removeAttribute?.('data-ag-cs-live-spin');
      const qcards = doc.querySelectorAll?.('[data-ag-cs-qcard]') || [];
      for (let i = 0; i < qcards.length; i++) qcards[i].removeAttribute?.('data-ag-cs-qcard');
      const memCards = doc.querySelectorAll?.('[data-ag-mem-card]') || [];
      for (let i = 0; i < memCards.length; i++) {
        memCards[i].removeAttribute?.('data-ag-mem-card');
        memCards[i].removeAttribute?.('data-ag-mem-project');
      }
      const memProj = doc.querySelectorAll?.('[data-ag-mem-project]') || [];
      for (let i = 0; i < memProj.length; i++) memProj[i].removeAttribute?.('data-ag-mem-project');
      const flashes = doc.querySelectorAll?.('.ag-viz-jump-flash') || [];
      for (let i = 0; i < flashes.length; i++) flashes[i].classList?.remove('ag-viz-jump-flash');
    });
  }

  function runScanNow(fromTimer = false) {
    if (destroyed || !mounted) return;
    const doc = getDoc();
    if (isDocInactive(doc)) {
      stopLiveTimer();
      return;
    }
    lastScanAt = Date.now();
    if (isFeatureDisabled(doc)) {
      hasAnyLiveRunning = false;
      stopLiveTimer();
      cleanupDom(doc);
      return;
    }
    let liveSpin = false;
    let liveWf = false;
    let liveSub = false;
    let liveMem = false;
    runSelfMut(() => {
      if (!didPurgeLegacyWf) {
        const staleWf = doc.querySelectorAll?.('.ag-viz-wf-host, .ag-viz-graph-host') || [];
        for (let i = 0; i < staleWf.length; i++) staleWf[i].remove?.();
        didPurgeLegacyWf = true;
      }
      liveSpin = syncLiveSpinAndQCards(doc);
      liveMem = syncMemoryToolCards(doc);
      if (!fromTimer) syncMemoryHookCards(doc);
    });
    hasAnyLiveRunning = Boolean(liveSpin || liveWf || liveSub || liveMem);
    syncLiveTimer();
  }

  function cancelScheduledScan() {
    const win = getWin();
    if (scanRaf) {
      try {
        (win?.cancelAnimationFrame || cancelAnimationFrame)(scanRaf);
      } catch {}
      scanRaf = 0;
    }
    if (scanTimer) {
      const clearFn = win?.clearTimeout || clearTimeout;
      clearFn(scanTimer);
      scanTimer = 0;
    }
  }

  function scheduleScan(delayMs = 0) {
    if (destroyed || !mounted || isDocInactive(getDoc())) return;
    const now = Date.now();
    const wait = Math.max(delayMs, lastScanAt ? Math.max(0, 64 - (now - lastScanAt)) : 0);
    if (wait > 0) {
      if (scanTimer || scanRaf) return;
      const st = getWin()?.setTimeout || setTimeout;
      scanTimer = st(() => {
        scanTimer = 0;
        scheduleScan(0);
      }, wait);
      scanTimer?.unref?.();
      return;
    }
    if (scanRaf) return;
    const win = getWin();
    if (typeof win?.requestAnimationFrame === 'function') {
      scanRaf = win.requestAnimationFrame(() => {
        scanRaf = 0;
        runScanNow();
      });
    } else {
      const st = win?.setTimeout || setTimeout;
      scanTimer = st(() => {
        scanTimer = 0;
        runScanNow();
      }, 0);
      scanTimer?.unref?.();
    }
  }

  function onVisibilityChange() {
    if (destroyed || !mounted) return;
    if (isDocInactive(getDoc())) stopLiveTimer();
    else runScanNow();
  }

  const IGNORED_ZONE_SEL =
    '[data-testid="agent-input-box"], [data-testid="conversation-list-sidebar"], aside, .agy-overlay, [data-hover-card-popup], [data-base-ui-portal], #ag-cs-settings-sec, #ag-prism-chat-veil, [data-testid="overlay-scrollbar"], .ag-cs-smooth-caret';
  const CONV_SUBTREE_SEL =
    '[data-testid="conversation-view"], [data-testid="subagent-group-collapsible"], [data-testid="tool-group-collapsible"], [data-testid="worked-for-collapsible"]';

  let cachedCompEl = null, cachedSbEl = null;

  function isOwnVizNode(node) {
    if (!node || node.nodeType !== 1) return false;
    return Boolean(node.closest?.('[data-ag-cs-exec-viz="1"], .ag-viz-root'));
  }

  function isIgnoredZone(node) {
    if (!node || node.nodeType !== 1) return true;
    if (node.isContentEditable || node.getAttribute?.('contenteditable') === 'true') return true;
    const cl = node.classList;
    if (cl && (cl.contains('ag-cs-smooth-caret') || cl.contains('ag-v2-mascot-actor'))) return true;
    if (cachedCompEl && cachedCompEl.isConnected !== false && cachedCompEl.contains?.(node)) return true;
    if (cachedSbEl && cachedSbEl.isConnected !== false && cachedSbEl.contains?.(node)) return true;
    if (isOwnVizNode(node)) return true;
    const id = node.id;
    if (id === 'ag-cs-settings-sec' || id === 'ag-prism-chat-veil') return true;
    const tid = node.getAttribute?.('data-testid');
    if (tid === 'agent-input-box') { cachedCompEl = node; return true; }
    if (tid === 'conversation-list-sidebar') { cachedSbEl = node; return true; }
    if (tid === 'overlay-scrollbar') return true;
    const hit = node.closest?.(IGNORED_ZONE_SEL);
    if (hit) {
      const htid = hit.getAttribute?.('data-testid');
      if (htid === 'agent-input-box') cachedCompEl = hit;
      else if (htid === 'conversation-list-sidebar') cachedSbEl = hit;
      return true;
    }
    return false;
  }

  function isRelevantChildList(nodes, inConv) {
    if (!nodes || !nodes.length) return false;
    for (let j = 0; j < nodes.length; j++) {
      const n = nodes[j];
      if (!n || n.nodeType !== 1 || isIgnoredZone(n)) continue;
      if (inConv) return true;
      if (n.matches?.(CONV_SUBTREE_SEL) || Boolean(n.querySelector?.(CONV_SUBTREE_SEL))) {
        return true;
      }
    }
    return false;
  }

  function onMutations(records) {
    if (destroyed || !mounted || isSelfMutating || !Array.isArray(records)) return;
    const doc = getDoc();
    const de = doc?.documentElement;
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (r && r.type === 'attributes' && de && r.target === de && r.attributeName === 'data-ag-cs-win-blur') {
        if (de.getAttribute?.('data-ag-cs-win-blur') === '1') {
          cancelScheduledScan();
          stopLiveTimer();
        } else {
          scheduleScan(16);
        }
        return;
      }
    }
    if (isDocInactive(doc)) return;

    let relevant = false;
    let docHasConvView;
    const hasConvView = () => {
      if (docHasConvView === undefined) {
        docHasConvView = Boolean(doc?.querySelector?.('[data-testid="conversation-view"]'));
      }
      return docHasConvView;
    };

    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (!r) continue;
      if (r.type === 'attributes') {
        if (de && r.target === de && (r.attributeName === 'data-ag-cs-exec-viz' || r.attributeName === 'data-ag-cs-lang')) {
          relevant = true;
          break;
        }
        if (isIgnoredZone(r.target)) continue;
        if (hasConvView() && !r.target.closest?.('[data-testid="conversation-view"]')) continue;
        if (r.attributeName === 'class') {
          const cl = r.target.classList;
          if (
            r.target.hasAttribute?.('data-testid') ||
            cl?.contains('animate-shimmer-text') ||
            cl?.contains('animate-spin') ||
            r.target.getAttribute?.('role') === 'button' ||
            Boolean(r.target.closest?.('[data-ag-cs-live-spin="1"]'))
          ) {
            relevant = true;
            break;
          }
          continue;
        }
        if (r.attributeName === 'aria-expanded' || r.attributeName === 'data-cascade-id') {
          relevant = true;
          break;
        }
        continue;
      }
      if (r.type === 'childList') {
        if (r.target && r.target.nodeType === 1 && isIgnoredZone(r.target)) continue;
        const inConv = !hasConvView() || (r.target?.nodeType === 1 && Boolean(r.target.closest?.('[data-testid="conversation-view"]')));
        if (isRelevantChildList(r.addedNodes, inConv) || isRelevantChildList(r.removedNodes, inConv)) {
          relevant = true;
          break;
        }
      }
    }
    if (relevant) scheduleScan(40);
  }

  function mount(opts = null) {
    if (opts && typeof opts === 'object') {
      if (opts.doc) activeDoc = opts.doc;
      if (opts.win) activeWin = opts.win;
      if (typeof opts.lang === 'string') explicitLang = opts.lang;
      if (typeof opts.enabled === 'boolean') explicitEnabled = opts.enabled;
      else if (opts.execVizModule === 'off') explicitEnabled = false;
      else if (opts.execVizModule === 'on') explicitEnabled = true;
    }

    const doc = getDoc();
    if (!doc) return exportedApi;

    destroyed = false;
    didPurgeLegacyWf = false;
    if (!mounted) {
      mounted = true;
      if (typeof doc.addEventListener === 'function') {
        doc.addEventListener('click', onDocClick, true);
        doc.addEventListener('visibilitychange', onVisibilityChange);
      }
    }
    const rootTarget = doc.documentElement || doc.body;
    if (!observer && rootTarget && typeof MutationObserver === 'function') {
      observer = new MutationObserver(onMutations);
      try {
        observer.observe(rootTarget, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'aria-expanded', 'data-cascade-id', 'data-ag-cs-exec-viz', 'data-ag-cs-lang', 'data-ag-cs-win-blur'],
        });
      } catch {}
    }

    runScanNow();
    return exportedApi;
  }

  function refresh() {
    if (destroyed || !mounted) return false;
    scheduleScan(0);
    return true;
  }

  function destroy() {
    destroyed = true;
    mounted = false;
    hasAnyLiveRunning = false;
    didPurgeLegacyWf = false;
    cancelScheduledScan();
    stopLiveTimer();

    const clearTo = getWin()?.clearTimeout || clearTimeout;
    for (const tid of jumpTimers) {
      try {
        clearTo(tid);
      } catch {}
    }
    jumpTimers.clear();

    if (observer) {
      try {
        observer.disconnect();
      } catch {}
      observer = null;
    }
    if (storeUnsub) {
      try {
        storeUnsub();
      } catch {}
      storeUnsub = null;
    }
    cachedCompEl = null;
    cachedSbEl = null;
    cachedStore = null;
    lastTrajSlice = undefined;
    lastConvSlice = undefined;

    const doc = getDoc();
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('click', onDocClick, true);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
    }
    cleanupDom(doc);
    dockPrefByParent.clear();
    explicitLang = '';
    explicitEnabled = null;
    activeDoc = null;
    activeWin = null;
  }

  const exportedApi = {
    toTimestampMs,
    classifyToolKind,
    extractStepLabel,
    formatDurationMs,
    extractWaterfallData,
    cleanWorkerLabel,
    extractSubagentGraphData,
    extractMemoryEventsFromSteps,
    mount,
    refresh,
    destroy,
  };

  if (typeof module === 'object' && module.exports) module.exports = exportedApi;
  G.__agPrismExecViz = exportedApi;
  if (typeof window !== 'undefined' && window !== G) window.__agPrismExecViz = exportedApi;
})(typeof globalThis !== 'undefined' ? globalThis : window);
