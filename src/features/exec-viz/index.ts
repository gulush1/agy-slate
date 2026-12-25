import {
  HOST_SEL,
  RUNNING_STATUS_SEL,
  getActiveModelLabel,
  getReactFiber,
  isHostStreaming,
} from '../../core/host-dom';
import type { ModelBrand } from '../../core/model-meta';
import { createBrandGlyphElement, parseModelLabelInfo } from '../../core/model-meta';
import type { RuntimeContext, SlateModule } from '../../core/module';
import type { SlateConfig } from '../../shared/config';
import type { ResolvedLang } from '../../shared/i18n';
import { t } from '../../shared/i18n';

const JOB_SCAN = 'exec-viz:scan';
const MUTATION_ID = 'exec-viz:mut';
const ROUTE_ID = 'exec-viz:route';

const SPARK_CLASS = 'sv2-thinking-spark';
const MEM_CARD_CLASS = 'sv2-mem-card';
const TG_LABEL_CLASS = 'sv2-tg-label';
const SHIMMER_CLASS = 'animate-shimmer-text';
const ATTR_SPARK_STREAM = 'data-slate-v2-spark-streaming';
const ATTR_MEM_CARD = 'data-slate-v2-mem-card';
const ATTR_MEM_HOOK = 'data-slate-v2-mem-hook';
const ATTR_QCARD = 'data-slate-v2-qcard';
const ATTR_LIVE_SPIN = 'data-slate-v2-live-spin';
const ATTR_TG_LABEL = 'data-slate-v2-tg-label';

const EXCLUDED_SPARK_SEL = `${HOST_SEL.homeRoot}, ${HOST_SEL.subagentTabConversation}`;
const MEM_HOOK_RE = /^(Память|Вспомнил|Memory|Recalled)\s*[·•]\s*/i;
const MEM_RECALL_RE = /^(Вспомнил|Recalled)\s*[·•]/i;
const MEM_HOOK_EXCLUDE_INNER_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}, ${HOST_SEL.toolGroup}, [data-testid="user-input-step"]`;
const QCARD_TAKEOVER_SEL = '[data-testid="interaction-takeover-card"]';
const QCARD_READONLY_ENTRY_SEL = '[data-testid="ask-question-entry-readonly"]';
const QCARD_READONLY_FORBIDDEN_SEL = `${HOST_SEL.autoscrollViewport}, ${HOST_SEL.conversationView}`;
const DOM_STREAMING_SEL = `${HOST_SEL.inputCancelButton}:not([hidden]), ${HOST_SEL.stopButton}:not([hidden]), ${HOST_SEL.conversationView} ${RUNNING_STATUS_SEL}, ${HOST_SEL.sidebarRow}[data-selected="true"] ${RUNNING_STATUS_SEL}`;
const LIVE_GROUP_SEL = `${HOST_SEL.toolGroup}, [data-testid="subagent-group-collapsible"]`;
const LIVE_INDICATOR_SEL = `.${SHIMMER_CLASS}:not(.${TG_LABEL_CLASS})`;
const RESPONSE_SCOPE_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}`;
const ERROR_HINT_SEL = '[data-testid*="error"], .text-destructive, [role="alert"]';
const MEM_TOOL_RE = /memory_save|memory_forget/i;
const GENERIC_TG_LABEL_RE =
  /^(?:Explor(?:ing|ed)(?:\s+\d+\s+files?|\s+files?)?(?:,\s*(?:edited\s+(?:\d+\s+)?files?|ran\s+(?:\d+\s+)?commands?))*|Edited\s+(?:\d+\s+)?files?|Search(?:ed|ing)(?:\s+(?:codebase|\d+\s+files?|files?))?|Working|Running\s+(?:\d+\s+)?(?:tools?|commands?)|Ran\s+(?:\d+\s+)?(?:commands?|tools?))(?:\s*(?:\.{3}|…))?$/i;
const BARE_TOOL_NAME_RE =
  /^(?:(?:(?:Ran|Executed|Called|Used|Running|Invoked)\s+)?(?:default_api:)?[a-z][a-z0-9]*(?:_[a-z0-9]+)+|call(?:ed|ing)?\s+mcp\s+tool|mcp\s+tool)$/i;
const READ_PREFIX_RE = /^(?:Analyzed|Read|Reading|Viewed|Viewing)\b/i;
const PURE_READ_LABEL_RE = /^(?:Analyzed|Read|Reading|Viewed|Viewing)\s+([^\s,;#]+)(?:#L\d+(?:-L?\d+)?)?$/i;
const BOARD_READ_LABEL_RE = /^(?:Read(?:ing)?\s+board|Waiting\s+on\s+board)$/i;
const STEP_STATUS_RUNNING = 2;
const MAX_FIBER_HOPS = 12;
const MAX_MEM_FACT_LEN = 220;
const MAX_HOOK_TEXT_LEN = 600;
const MAX_TG_LABEL_LEN = 68;
const MAX_CMD_SNIPPET_LEN = 48;
const MAX_ARGS_JSON_LEN = 32_768;
const MAX_ARGS_SAMPLE_LEN = 4096;
const STREAM_THROTTLE_MS = 250;
const LIVE_TG_POLL_MS = 350;
const SVG_NS = 'http://www.w3.org/2000/svg';

interface FiberNodeLike {
  memoizedProps?: Record<string, unknown> | null;
  return?: FiberNodeLike | null;
}

interface MemoryToolSummary {
  kind: 'save' | 'forget' | 'mixed';
  count: number;
  fact: string;
  meta: string;
}

interface SparkPlan {
  trigger: HTMLElement;
  brand: ModelBrand;
  streaming: boolean;
}

interface MemCardPlan {
  toolGroup: HTMLElement;
  summary: MemoryToolSummary;
}

interface MemHookPlan {
  el: HTMLElement;
  kind: 'session' | 'recall';
}

interface QCardPlan {
  el: HTMLElement;
  kind: 'takeover' | 'readonly';
}

interface LiveSpinPlan {
  el: HTMLElement;
  active: boolean;
}

interface TgLabelPlan {
  toolGroup: HTMLElement;
  label: string;
  shimmer: boolean;
}

interface TgLabelCacheEntry {
  stepsLen: number;
  runningCount: number;
  lastStepStatus: number;
  lastStepHasRenderInfo: boolean;
  lastArgsLen: number;
  origText: string;
  shimmer: boolean;
  label: string;
}

interface ParsedStepInfo {
  label: string;
  isRunning: boolean;
  isNoisyBoard: boolean;
  readFile: string;
}

interface ScanSnapshot {
  sparks: SparkPlan[];
  memCards: MemCardPlan[];
  memHooks: MemHookPlan[];
  qcards: QCardPlan[];
  staleQcardEntries: HTMLElement[];
  liveSpins: LiveSpinPlan[];
  tgLabels: TgLabelPlan[];
  hasLiveToolGroup: boolean;
  newChangedFilesCount: number;
  streamDone: { durationMs: number; hasError: boolean } | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clipText(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function readStringField(obj: Record<string, unknown>, keys: readonly string[]): string {
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (!k) continue;
    const v = obj[k];
    if (typeof v === 'string' && v.trim().length > 0) {
      return v.trim();
    }
  }
  return '';
}

function parseMaybeJsonObject(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function detectMemoryStepKind(step: Record<string, unknown>): 'save' | 'forget' | null {
  const direct = readStringField(step, ['toolName', 'name', 'tool', 'action', 'kind', 'type']);
  const toolCall = isRecord(step.toolCall) ? step.toolCall : null;
  const metadata = isRecord(step.metadata) ? step.metadata : null;
  const nestedName =
    (toolCall ? readStringField(toolCall, ['name', 'toolName', 'function']) : '') ||
    (metadata ? readStringField(metadata, ['toolName', 'name', 'tool']) : '');
  const probe = `${direct} ${nestedName}`;
  if (!MEM_TOOL_RE.test(probe)) return null;
  return /memory_forget/i.test(probe) ? 'forget' : 'save';
}

function extractMemoryFact(step: Record<string, unknown>): { fact: string; meta: string } {
  const argObj =
    parseMaybeJsonObject(step.args) ??
    parseMaybeJsonObject(step.arguments) ??
    parseMaybeJsonObject(step.input) ??
    parseMaybeJsonObject(step.parameters) ??
    (isRecord(step.toolCall)
      ? (parseMaybeJsonObject(step.toolCall.args) ??
          parseMaybeJsonObject(step.toolCall.arguments) ??
          parseMaybeJsonObject(step.toolCall.input))
      : null);
  const factKeys = ['fact', 'content', 'text', 'summary', 'memory', 'note', 'query', 'key', 'value'];
  const metaKeys = ['scope', 'category', 'domain', 'namespace', 'id'];
  let fact = argObj ? readStringField(argObj, factKeys) : '';
  if (!fact) {
    fact = readStringField(step, ['summary', 'title', 'message', 'text', 'content', 'result', 'output']);
  }
  const meta = argObj ? readStringField(argObj, metaKeys) : readStringField(step, metaKeys);
  return {
    fact: fact ? clipText(fact, MAX_MEM_FACT_LEN) : '',
    meta: meta ? clipText(meta, 80) : '',
  };
}

function findToolGroupSteps(toolGroup: HTMLElement): readonly unknown[] | null {
  let fiber = getReactFiber(toolGroup) as FiberNodeLike | null;
  for (let hop = 0; hop < MAX_FIBER_HOPS && fiber; hop += 1) {
    const steps = fiber.memoizedProps?.steps;
    if (Array.isArray(steps)) {
      return steps;
    }
    fiber = fiber.return ?? null;
  }
  return null;
}

function inspectToolGroupMemorySteps(steps: readonly unknown[] | null): MemoryToolSummary | null {
  if (!steps || steps.length === 0) return null;
  let saveCount = 0;
  let forgetCount = 0;
  let fact = '';
  let meta = '';
  for (let i = 0; i < steps.length; i += 1) {
    const rawStep = steps[i];
    if (!isRecord(rawStep)) continue;
    const kind = detectMemoryStepKind(rawStep);
    if (!kind) continue;
    if (kind === 'save') saveCount += 1;
    else forgetCount += 1;
    if (!fact || !meta) {
      const info = extractMemoryFact(rawStep);
      if (!fact && info.fact) fact = info.fact;
      if (!meta && info.meta) meta = info.meta;
    }
  }
  const total = saveCount + forgetCount;
  if (total === 0) return null;
  const kind = saveCount > 0 && forgetCount > 0 ? 'mixed' : forgetCount > 0 ? 'forget' : 'save';
  return { kind, count: total, fact, meta };
}

export function isGenericToolGroupLabel(raw: string): boolean {
  const clean = raw.replace(/\s+/g, ' ').trim();
  return clean.length > 0 && GENERIC_TG_LABEL_RE.test(clean);
}

export function extractBasename(rawUriOrPath: string): string {
  let clean = rawUriOrPath.trim();
  if (!clean) return '';
  if (/^file:/i.test(clean)) {
    clean = clean.replace(/^file:\/+/i, '');
    const qIdx = clean.search(/[?#]/);
    if (qIdx !== -1) clean = clean.slice(0, qIdx);
  } else {
    clean = clean.replace(/#L\d+(?:-L?\d+)?$/i, '');
  }
  if (clean.includes('%')) {
    try {
      clean = decodeURIComponent(clean);
    } catch {
      void 0;
    }
  }
  clean = clean.replace(/[\\/]+$/, '');
  const slashIdx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  const base = slashIdx !== -1 ? clean.slice(slashIdx + 1) : clean;
  return base.trim();
}

const FALLBACK_ARG_KEYS = [
  'ToolName',
  'toolName',
  'tool',
  'ServerName',
  'serverName',
  'server',
  'toolSummary',
  'focus',
  'Path',
  'path',
  'AbsolutePath',
  'absolutePath',
  'TargetFile',
  'targetFile',
  'FilePath',
  'filePath',
  'DirectoryPath',
  'directoryPath',
  'Uri',
  'uri',
  'Query',
  'query',
  'Pattern',
  'pattern',
  'CommandLine',
  'commandLine',
  'cmd',
  'command',
  'action',
  'Action',
  'name',
  'Name',
  'TaskName',
  'Description',
  'label',
] as const;

function extractJsonStringProp(sample: string, key: string): string {
  const needle = `"${key}"`;
  let searchFrom = 0;
  while (searchFrom < sample.length) {
    const keyIdx = sample.indexOf(needle, searchFrom);
    if (keyIdx === -1) return '';
    let idx = keyIdx + needle.length;
    while (idx < sample.length && /\s/.test(sample[idx] ?? '')) idx += 1;
    if (sample[idx] !== ':') {
      searchFrom = idx;
      continue;
    }
    idx += 1;
    while (idx < sample.length && /\s/.test(sample[idx] ?? '')) idx += 1;
    if (sample[idx] !== '"') {
      searchFrom = idx;
      continue;
    }
    idx += 1;
    let out = '';
    while (idx < sample.length && out.length < 240) {
      const ch = sample[idx];
      if (!ch || ch === '"') break;
      if (ch === '\\') {
        const next = sample[idx + 1];
        if (!next) break;
        if (next === 'n' || next === 'r' || next === 't') out += ' ';
        else out += next;
        idx += 2;
        continue;
      }
      out += ch;
      idx += 1;
    }
    const trimmed = out.trim();
    if (trimmed.length > 0) return trimmed;
    searchFrom = idx + 1;
  }
  return '';
}

function parseStepArguments(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{') && trimmed.length <= MAX_ARGS_JSON_LEN) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isRecord(parsed)) return parsed;
    } catch {
      void 0;
    }
  }
  const sample =
    trimmed.length > MAX_ARGS_SAMPLE_LEN * 2
      ? `${trimmed.slice(0, MAX_ARGS_SAMPLE_LEN)}\n${trimmed.slice(-MAX_ARGS_SAMPLE_LEN)}`
      : trimmed;
  let extracted: Record<string, unknown> | null = null;
  for (let i = 0; i < FALLBACK_ARG_KEYS.length; i += 1) {
    const key = FALLBACK_ARG_KEYS[i];
    if (!key) continue;
    const found = extractJsonStringProp(sample, key);
    if (found) {
      if (!extracted) extracted = {};
      extracted[key] = found;
    }
  }
  return extracted;
}

function extractCommandFromArgs(args: Record<string, unknown>): string {
  const direct = readStringField(args, ['CommandLine', 'commandLine', 'cmd', 'command']);
  if (direct) return direct;
  const batch = Array.isArray(args.commands)
    ? args.commands
    : Array.isArray(args.calls)
      ? args.calls
      : null;
  if (batch && batch.length > 0) {
    const first = batch[0];
    if (typeof first === 'string' && first.trim()) return first.trim();
    if (isRecord(first)) {
      return readStringField(first, ['label', 'toolSummary', 'cmd', 'command', 'CommandLine']);
    }
  }
  return '';
}

function humanizeToolIdentifier(shortName: string): string {
  const stripped = shortName.replace(/^mcp_[a-z0-9-]+_/, '').replace(/^mcp_/, '');
  const words = stripped.replace(/[_-]+/g, ' ').trim();
  if (!words) return 'Tool';
  return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
}

function extractStepRenderInfo(rawStep: Record<string, unknown>): Record<string, unknown> | null {
  const stepObj = isRecord(rawStep.step) ? rawStep.step : null;
  const stepVal = stepObj && isRecord(stepObj.value) ? stepObj.value : null;
  const stepRes = stepVal && isRecord(stepVal.result) ? stepVal.result : null;
  if (stepRes && isRecord(stepRes.stepRenderInfo)) return stepRes.stepRenderInfo;
  if (stepVal && isRecord(stepVal.stepRenderInfo)) return stepVal.stepRenderInfo;
  const directRes = isRecord(rawStep.result) ? rawStep.result : null;
  if (directRes && isRecord(directRes.stepRenderInfo)) return directRes.stepRenderInfo;
  if (isRecord(rawStep.stepRenderInfo)) return rawStep.stepRenderInfo;
  return null;
}

function joinTitleSegments(segments: readonly string[]): string {
  let acc = '';
  for (let i = 0; i < segments.length; i += 1) {
    const raw = segments[i];
    if (!raw) continue;
    if (!acc) {
      acc = raw;
      continue;
    }
    const prevEndsSpace = /[\s([/]$/.test(acc);
    const nextStartsSpaceOrPunct = /^[\s,.:;!?)#\]]/.test(raw);
    acc += prevEndsSpace || nextStartsSpaceOrPunct ? raw : ` ${raw}`;
  }
  return acc.replace(/\s+/g, ' ').trim();
}

function parseFromStepRenderInfo(renderInfo: Record<string, unknown>): {
  label: string;
  file: string;
  isPureRead: boolean;
} {
  const title = readStringField(renderInfo, ['title']);
  const titlePrefix = readStringField(renderInfo, ['titlePrefix']);
  const segments: string[] = [];
  let firstFile = '';
  let fileCount = 0;

  if (Array.isArray(renderInfo.titleParts)) {
    for (let i = 0; i < renderInfo.titleParts.length; i += 1) {
      const entry = renderInfo.titleParts[i];
      if (!isRecord(entry)) continue;
      const part = isRecord(entry.part) ? entry.part : entry;
      const partCase = readStringField(part, ['case', 'type']);
      const partVal = part.value;
      if (partCase === 'text') {
        if (typeof partVal === 'string' && partVal.length > 0) {
          segments.push(partVal);
        } else if (isRecord(partVal)) {
          const txt = readStringField(partVal, ['text', 'value', 'label']);
          if (txt) segments.push(txt);
        }
      } else if (partCase === 'file') {
        const rawUri =
          typeof partVal === 'string'
            ? partVal
            : isRecord(partVal)
              ? readStringField(partVal, ['uri', 'path', 'filePath', 'targetFile'])
              : '';
        const base = extractBasename(rawUri);
        if (base) {
          if (!firstFile) firstFile = base;
          fileCount += 1;
          segments.push(base);
        }
      } else if (typeof partVal === 'string' && partVal.trim().length > 0) {
        const val = /^file:/i.test(partVal.trim()) ? extractBasename(partVal) : partVal;
        if (val) segments.push(val);
      } else if (isRecord(partVal)) {
        const rawUri = readStringField(partVal, ['uri', 'path', 'filePath']);
        if (rawUri) {
          const base = extractBasename(rawUri);
          if (base) segments.push(base);
        } else {
          const txt = readStringField(partVal, ['text', 'label', 'title', 'url']);
          if (txt) segments.push(txt);
        }
      }
    }
  }

  const uniqueSegments: string[] = [];
  const seenSeg = new Set<string>();
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]?.trim() ?? '';
    if (!seg) continue;
    const key = seg.toLowerCase();
    if (seenSeg.has(key)) continue;
    seenSeg.add(key);
    uniqueSegments.push(seg);
  }
  const partsText = joinTitleSegments(uniqueSegments);
  const partsLower = partsText.toLowerCase();
  const prefixLower = titlePrefix.toLowerCase();
  const titleLower = title.toLowerCase();
  let combined = '';
  if (partsText) {
    if (
      titlePrefix &&
      !partsLower.includes(prefixLower) &&
      !prefixLower.includes(partsLower)
    ) {
      combined = `${titlePrefix} ${partsText}`;
    } else if (
      !titlePrefix &&
      title &&
      /^[A-Za-z]+$/.test(title) &&
      !partsLower.includes(titleLower) &&
      !titleLower.includes(partsLower)
    ) {
      combined = `${title} ${partsText}`;
    } else {
      combined = partsText;
    }
  } else if (
    titlePrefix &&
    title &&
    !titleLower.includes(prefixLower) &&
    !prefixLower.includes(titleLower)
  ) {
    combined = `${titlePrefix} ${title}`;
  } else {
    combined = title || titlePrefix;
  }
  combined = combined.replace(/\s+/g, ' ').trim();

  let isPureRead = firstFile.length > 0 && fileCount === 1 && READ_PREFIX_RE.test(combined);
  if (!isPureRead && !firstFile && combined) {
    const m = PURE_READ_LABEL_RE.exec(combined);
    const candidate = m?.[1] ? extractBasename(m[1]) : '';
    if (candidate && candidate.includes('.')) {
      firstFile = candidate;
      isPureRead = true;
    }
  }

  return { label: combined, file: firstFile, isPureRead };
}

function extractRawToolName(rawStep: Record<string, unknown>): string {
  const metadata = isRecord(rawStep.metadata) ? rawStep.metadata : null;
  const metaTc = metadata && isRecord(metadata.toolCall) ? metadata.toolCall : null;
  if (metaTc) {
    const n = readStringField(metaTc, ['name', 'toolName', 'function']);
    if (n) return n;
  }
  const directTc = isRecord(rawStep.toolCall) ? rawStep.toolCall : null;
  if (directTc) {
    const n = readStringField(directTc, ['name', 'toolName', 'function']);
    if (n) return n;
  }
  const stepObj = isRecord(rawStep.step) ? rawStep.step : null;
  const stepVal = stepObj && isRecord(stepObj.value) ? stepObj.value : null;
  const stepTc = stepVal && isRecord(stepVal.toolCall) ? stepVal.toolCall : null;
  if (stepTc) {
    const n = readStringField(stepTc, ['name', 'toolName', 'function']);
    if (n) return n;
  }
  if (stepVal) {
    const n = readStringField(stepVal, ['toolName', 'name', 'tool', 'function']);
    if (n) {
      const srv = readStringField(stepVal, ['serverName', 'mcpServerName', 'server']);
      return srv && !/^mcp_/i.test(n) ? `mcp_${srv}_${n}` : n;
    }
  }
  if (metadata) {
    const n = readStringField(metadata, ['toolName', 'name', 'tool']);
    if (n) return n;
  }
  return readStringField(rawStep, ['toolName', 'name', 'tool']);
}

function parseFromToolCall(
  rawStep: Record<string, unknown>,
  isRunning: boolean,
): { label: string; readFile: string; isNoisyBoard: boolean } | null {
  const metadata = isRecord(rawStep.metadata) ? rawStep.metadata : null;
  const stepObj = isRecord(rawStep.step) ? rawStep.step : null;
  const stepVal = stepObj && isRecord(stepObj.value) ? stepObj.value : null;
  const toolCall =
    (metadata && isRecord(metadata.toolCall) ? metadata.toolCall : null) ??
    (isRecord(rawStep.toolCall) ? rawStep.toolCall : null) ??
    (stepVal && isRecord(stepVal.toolCall) ? stepVal.toolCall : null);

  const rawName = extractRawToolName(rawStep);
  let shortName = rawName.replace(/^default_api:/i, '').trim().toLowerCase();
  const rawArgs =
    toolCall?.argumentsJson ??
    toolCall?.arguments ??
    toolCall?.args ??
    toolCall?.input ??
    stepVal?.argumentsJson ??
    stepVal?.arguments ??
    stepVal?.args ??
    stepVal?.input ??
    metadata?.argumentsJson ??
    metadata?.arguments ??
    metadata?.args ??
    rawStep.argumentsJson ??
    rawStep.arguments ??
    rawStep.args;
  let args = parseStepArguments(rawArgs);
  if ((shortName === 'call_mcp_tool' || shortName.endsWith('_call_mcp_tool')) && args) {
    const mcpTool = readStringField(args, ['ToolName', 'toolName', 'tool']);
    const mcpServer = readStringField(args, ['ServerName', 'serverName', 'server']);
    const nested = parseStepArguments(
      args.Arguments ?? args.arguments ?? args.input ?? args.args,
    );
    if (mcpTool) {
      shortName = mcpServer
        ? `mcp_${mcpServer}_${mcpTool}`.toLowerCase()
        : mcpTool.toLowerCase();
    }
    if (nested) {
      args = { ...args, ...nested };
    }
  }

  const toolSummary = args ? readStringField(args, ['toolSummary']) : '';
  const focus = args ? readStringField(args, ['focus']) : '';
  const rawPath = args
    ? readStringField(args, [
        'Path',
        'path',
        'AbsolutePath',
        'absolutePath',
        'TargetFile',
        'targetFile',
        'FilePath',
        'filePath',
        'Uri',
        'uri',
        'DirectoryPath',
        'directoryPath',
        'SearchPath',
        'searchPath',
        'ScriptPath',
        'scriptPath',
      ])
    : '';
  const file = rawPath ? extractBasename(rawPath) : '';
  const query = args
    ? readStringField(args, ['Query', 'query', 'SearchQuery', 'searchQuery', 'Pattern', 'pattern', 'Url', 'url'])
    : '';
  const cmd = args ? extractCommandFromArgs(args) : '';
  const action = args ? readStringField(args, ['action', 'Action']) : '';
  const targetName = args ? readStringField(args, ['name', 'Name']) : '';

  if (shortName === 'read_board' || shortName.endsWith('_read_board')) {
    return { label: 'Read board', readFile: '', isNoisyBoard: true };
  }
  if (shortName === 'swarm_wait' || shortName.endsWith('_swarm_wait')) {
    return { label: 'Waiting on board', readFile: '', isNoisyBoard: true };
  }
  if (shortName === 'post_message' || shortName.endsWith('_post_message')) {
    return { label: 'Posted board update', readFile: '', isNoisyBoard: false };
  }
  if (shortName === 'swarm' || shortName.endsWith('_swarm')) {
    const detail = action && targetName ? `${action} ${targetName}` : action;
    return { label: detail ? `Swarm ${detail}` : 'Swarm', readFile: '', isNoisyBoard: false };
  }
  if (shortName === 'update_focus' || shortName.endsWith('_update_focus')) {
    return { label: focus || 'Updated focus', readFile: '', isNoisyBoard: false };
  }
  if (
    shortName === 'read_file' ||
    shortName === 'view_file' ||
    shortName === 'view_file_outline' ||
    shortName === 'view_code_item' ||
    /^mcp_fastsh_read/.test(shortName)
  ) {
    const verb = isRunning ? 'Reading' : 'Analyzed';
    return {
      label: file ? `${verb} ${file}` : `${verb} file`,
      readFile: file,
      isNoisyBoard: false,
    };
  }
  if (
    shortName === 'edit_file' ||
    shortName === 'write_file' ||
    shortName === 'replace_file_content' ||
    shortName === 'multi_replace_file_content' ||
    /^mcp_fastsh_(?:write|edit)/.test(shortName)
  ) {
    const verb = isRunning ? 'Editing' : 'Edited';
    return { label: file ? `${verb} ${file}` : `${verb} file`, readFile: '', isNoisyBoard: false };
  }
  if (/^(?:mcp_fastsh_run|run_command|execute_command)/.test(shortName)) {
    if (toolSummary) return { label: toolSummary, readFile: '', isNoisyBoard: false };
    if (cmd) {
      return {
        label: `${isRunning ? 'Running' : 'Executed'} ${clipText(cmd, MAX_CMD_SNIPPET_LEN)}`,
        readFile: '',
        isNoisyBoard: false,
      };
    }
    return {
      label: isRunning ? 'Running command' : 'Executed command',
      readFile: '',
      isNoisyBoard: false,
    };
  }
  if (shortName === 'search_web' || shortName.endsWith('_search_web')) {
    return {
      label: query ? `Searching ${clipText(query, MAX_CMD_SNIPPET_LEN)}` : 'Searching web',
      readFile: '',
      isNoisyBoard: false,
    };
  }
  if (
    shortName === 'grep_search' ||
    shortName.includes('grep') ||
    /^mcp_fastsh_search/.test(shortName)
  ) {
    const verb = isRunning ? 'Searching' : 'Searched';
    const target = query ? clipText(query, 44) : file;
    return {
      label: target ? `${verb} ${target}` : `${verb} codebase`,
      readFile: '',
      isNoisyBoard: false,
    };
  }
  if (shortName === 'find_by_name') {
    const target = query ? clipText(query, 44) : file;
    return {
      label: target ? `Finding ${target}` : 'Finding files',
      readFile: '',
      isNoisyBoard: false,
    };
  }
  if (
    shortName === 'list_dir' ||
    shortName === 'list_directory' ||
    /^mcp_fastsh_list/.test(shortName)
  ) {
    return {
      label: file ? `Listing ${file}` : 'Listing directory',
      readFile: '',
      isNoisyBoard: false,
    };
  }
  if (/memory_forget/i.test(shortName)) {
    return {
      label: isRunning ? 'Forgetting memory' : 'Forgot memory',
      readFile: '',
      isNoisyBoard: false,
    };
  }
  if (/memory_save/i.test(shortName)) {
    return {
      label: isRunning ? 'Saving memory' : 'Saved memory',
      readFile: '',
      isNoisyBoard: false,
    };
  }
  if (toolSummary || focus) {
    return { label: toolSummary || focus, readFile: '', isNoisyBoard: false };
  }
  if (!shortName || shortName === 'call_mcp_tool' || shortName.endsWith('_call_mcp_tool')) {
    return null;
  }
  const humanTool = humanizeToolIdentifier(shortName);
  if (!humanTool || BARE_TOOL_NAME_RE.test(humanTool)) {
    return null;
  }
  const hint =
    file ||
    (query ? clipText(query, 36) : '') ||
    (cmd ? clipText(cmd, 36) : '') ||
    (args ? readStringField(args, ['TaskName', 'Description', 'label']) : '');
  return {
    label: hint ? `${humanTool} ${hint}` : humanTool,
    readFile: '',
    isNoisyBoard: false,
  };
}

function describeSingleStep(rawStep: Record<string, unknown>): ParsedStepInfo | null {
  const stepObj = isRecord(rawStep.step) ? rawStep.step : null;
  const stepCase = stepObj ? readStringField(stepObj, ['case']) : '';
  if (stepCase === 'plannerResponse' || stepCase === 'userInput') {
    return null;
  }
  const status = typeof rawStep.status === 'number' ? rawStep.status : 0;
  const isRunning = status === STEP_STATUS_RUNNING;
  const rawTool = extractRawToolName(rawStep).toLowerCase();
  const toolIsNoisyBoard = /(?:^|:|_)(?:read_board|swarm_wait)$/.test(rawTool);

  const renderInfo = extractStepRenderInfo(rawStep);
  if (renderInfo) {
    const ri = parseFromStepRenderInfo(renderInfo);
    if (ri.label && !isGenericToolGroupLabel(ri.label)) {
      if (BARE_TOOL_NAME_RE.test(ri.label)) {
        const tc = parseFromToolCall(rawStep, isRunning);
        if (tc && tc.label && !isGenericToolGroupLabel(tc.label)) {
          return {
            label: tc.label,
            isRunning,
            isNoisyBoard: tc.isNoisyBoard || toolIsNoisyBoard,
            readFile: tc.readFile,
          };
        }
      } else {
        return {
          label: ri.label,
          isRunning,
          isNoisyBoard: toolIsNoisyBoard || BOARD_READ_LABEL_RE.test(ri.label),
          readFile: ri.isPureRead ? ri.file : '',
        };
      }
    }
  }

  const tc = parseFromToolCall(rawStep, isRunning);
  if (tc && tc.label && !isGenericToolGroupLabel(tc.label)) {
    return {
      label: tc.label,
      isRunning,
      isNoisyBoard: tc.isNoisyBoard || toolIsNoisyBoard,
      readFile: tc.readFile,
    };
  }

  const stepVal = stepObj && isRecord(stepObj.value) ? stepObj.value : null;
  if (stepVal) {
    const rawUri = readStringField(stepVal, ['uri', 'path', 'filePath', 'absolutePath', 'targetFile']);
    const file = rawUri ? extractBasename(rawUri) : '';
    const cmd = readStringField(stepVal, ['toolSummary', 'commandLine', 'command', 'cmd']);
    const query = readStringField(stepVal, ['query', 'pattern', 'searchQuery']);
    if ((stepCase === 'viewFile' || stepCase === 'readFile') && file) {
      const verb = isRunning ? 'Reading' : 'Analyzed';
      return { label: `${verb} ${file}`, isRunning, isNoisyBoard: false, readFile: file };
    }
    if ((stepCase === 'codeAction' || stepCase === 'editFile' || stepCase === 'writeFile') && file) {
      const verb = isRunning ? 'Editing' : 'Edited';
      return { label: `${verb} ${file}`, isRunning, isNoisyBoard: false, readFile: '' };
    }
    if (stepCase === 'runCommand' && cmd) {
      return {
        label: `${isRunning ? 'Running' : 'Executed'} ${clipText(cmd, MAX_CMD_SNIPPET_LEN)}`,
        isRunning,
        isNoisyBoard: false,
        readFile: '',
      };
    }
    if (stepCase === 'grepSearch' && query) {
      const verb = isRunning ? 'Searching' : 'Searched';
      return { label: `${verb} ${clipText(query, 44)}`, isRunning, isNoisyBoard: false, readFile: '' };
    }
  }

  return null;
}

function formatLabelWithSuffix(base: string, suffix: string): string {
  const cleanBase = base.replace(/\s+/g, ' ').trim();
  if (!cleanBase) return '';
  if (!suffix) return clipText(cleanBase, MAX_TG_LABEL_LEN);
  const maxBase = Math.max(20, MAX_TG_LABEL_LEN - suffix.length);
  return `${clipText(cleanBase, maxBase)}${suffix}`;
}

export function computeToolGroupLabel(steps: readonly unknown[] | null | undefined): string {
  if (!steps || steps.length === 0) return '';
  const parsed: ParsedStepInfo[] = [];
  for (let i = 0; i < steps.length; i += 1) {
    const rawStep = steps[i];
    if (!isRecord(rawStep)) continue;
    const info = describeSingleStep(rawStep);
    if (info && info.label) {
      parsed.push(info);
    }
  }
  if (parsed.length === 0) return '';

  let hasNonNoisy = false;
  for (let i = 0; i < parsed.length; i += 1) {
    if (!parsed[i]?.isNoisyBoard) {
      hasNonNoisy = true;
      break;
    }
  }
  const substantive = hasNonNoisy ? parsed.filter((s) => !s.isNoisyBoard) : parsed;
  if (substantive.length === 0) return '';

  let latestRunning: ParsedStepInfo | null = null;
  for (let i = substantive.length - 1; i >= 0; i -= 1) {
    const item = substantive[i];
    if (item?.isRunning) {
      latestRunning = item;
      break;
    }
  }
  if (latestRunning) {
    const suffix = substantive.length > 1 ? ` · ${substantive.length} steps` : '';
    return formatLabelWithSuffix(latestRunning.label, suffix);
  }

  let allPureReads = true;
  const uniqueFiles: string[] = [];
  for (let i = 0; i < substantive.length; i += 1) {
    const f = substantive[i]?.readFile ?? '';
    if (!f) {
      allPureReads = false;
      break;
    }
    if (!uniqueFiles.includes(f)) {
      uniqueFiles.push(f);
    }
  }

  if (allPureReads && uniqueFiles.length > 0) {
    if (uniqueFiles.length === 1) {
      const f0 = uniqueFiles[0] ?? '';
      const firstLabel = substantive[0]?.label ?? `Analyzed ${f0}`;
      const base = substantive.length === 1 ? firstLabel : `Analyzed ${f0}`;
      const suffix = substantive.length > 1 ? ` · ${substantive.length} steps` : '';
      return formatLabelWithSuffix(base, suffix);
    }
    const pair = `Analyzed ${uniqueFiles[0]}, ${uniqueFiles[1]}`;
    if (uniqueFiles.length > 2) {
      return formatLabelWithSuffix(pair, ` · +${uniqueFiles.length - 2}`);
    }
    if (substantive.length > 2) {
      return formatLabelWithSuffix(pair, ` · ${substantive.length} steps`);
    }
    return formatLabelWithSuffix(pair, '');
  }

  const latest = substantive[substantive.length - 1];
  if (!latest) return '';
  const suffix = substantive.length > 1 ? ` · ${substantive.length} steps` : '';
  return formatLabelWithSuffix(latest.label, suffix);
}

function findOriginalLabelSpan(toolGroup: HTMLElement): HTMLElement | null {
  const children = toolGroup.children;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (
      child instanceof HTMLElement &&
      child.tagName === 'SPAN' &&
      !child.classList.contains(TG_LABEL_CLASS) &&
      child.getAttribute('data-testid') !== 'tool-group-elapsed'
    ) {
      return child;
    }
  }
  return null;
}

function findInjectedLabelSpan(toolGroup: HTMLElement): HTMLElement | null {
  const children = toolGroup.children;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child instanceof HTMLElement && child.classList.contains(TG_LABEL_CLASS)) {
      return child;
    }
  }
  return null;
}

function measureStepArgsLen(rawStep: Record<string, unknown>): number {
  const meta = isRecord(rawStep.metadata) ? rawStep.metadata : null;
  const stepObj = isRecord(rawStep.step) ? rawStep.step : null;
  const stepVal = stepObj && isRecord(stepObj.value) ? stepObj.value : null;
  const tc =
    (meta && isRecord(meta.toolCall) ? meta.toolCall : null) ??
    (isRecord(rawStep.toolCall) ? rawStep.toolCall : null) ??
    (stepVal && isRecord(stepVal.toolCall) ? stepVal.toolCall : null);
  const raw =
    tc?.argumentsJson ??
    tc?.arguments ??
    tc?.args ??
    stepVal?.argumentsJson ??
    stepVal?.arguments ??
    stepVal?.args ??
    rawStep.argumentsJson;
  if (typeof raw === 'string') return raw.length;
  if (!isRecord(raw)) return 0;
  const nested = raw.Arguments ?? raw.arguments ?? raw.input ?? raw.args;
  const nestedLen =
    typeof nested === 'string'
      ? nested.length
      : isRecord(nested)
        ? Object.keys(nested).length
        : 0;
  return Object.keys(raw).length + nestedLen;
}

function measureStepsSignature(steps: readonly unknown[] | null): {
  stepsLen: number;
  runningCount: number;
  lastStepStatus: number;
  lastStepHasRenderInfo: boolean;
  lastArgsLen: number;
} {
  if (!steps || steps.length === 0) {
    return {
      stepsLen: 0,
      runningCount: 0,
      lastStepStatus: -1,
      lastStepHasRenderInfo: false,
      lastArgsLen: 0,
    };
  }
  let runningCount = 0;
  let lastStepStatus = -1;
  let lastStepHasRenderInfo = false;
  let lastArgsLen = 0;
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    if (!isRecord(s)) continue;
    const st = typeof s.status === 'number' ? s.status : 0;
    if (st === STEP_STATUS_RUNNING) {
      runningCount += 1;
      lastArgsLen += measureStepArgsLen(s);
    }
    if (i === steps.length - 1) {
      lastStepStatus = st;
      lastStepHasRenderInfo = extractStepRenderInfo(s) !== null;
      if (st !== STEP_STATUS_RUNNING) {
        lastArgsLen += measureStepArgsLen(s);
      }
    }
  }
  return {
    stepsLen: steps.length,
    runningCount,
    lastStepStatus,
    lastStepHasRenderInfo,
    lastArgsLen,
  };
}

function formatMemCardCopy(
  lang: ResolvedLang,
  summary: MemoryToolSummary,
): { title: string; badge: string } {
  if (summary.kind === 'forget') {
    return {
      title: t(lang, 'exec.memForgot'),
      badge: t(lang, 'exec.memBadgeForgot', { n: summary.count }),
    };
  }
  if (summary.kind === 'mixed') {
    return {
      title: t(lang, 'exec.memUpdated'),
      badge: t(lang, 'exec.memBadgeOps', { n: summary.count }),
    };
  }
  return {
    title: t(lang, 'exec.memSaved'),
    badge: t(lang, 'exec.memBadgeSaved', { n: summary.count }),
  };
}

function createMemoryIconSvg(): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('sv2-mem-ico');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z');
  svg.appendChild(path);
  return svg;
}

function buildMemoryCard(lang: ResolvedLang, summary: MemoryToolSummary): HTMLDivElement {
  const copy = formatMemCardCopy(lang, summary);
  const openLabel = t(lang, 'exec.memOpen');
  const card = document.createElement('div');
  card.className = MEM_CARD_CLASS;
  card.setAttribute(ATTR_MEM_CARD, '1');
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', `${copy.title} — ${openLabel}`);
  card.title = openLabel;

  const head = document.createElement('div');
  head.className = 'sv2-mem-head';
  const title = document.createElement('span');
  title.className = 'sv2-mem-title';
  title.appendChild(createMemoryIconSvg());
  const titleText = document.createElement('span');
  titleText.textContent = copy.title;
  title.appendChild(titleText);
  const badge = document.createElement('span');
  badge.className = 'sv2-mem-badge';
  badge.textContent = copy.badge;
  head.appendChild(title);
  head.appendChild(badge);
  card.appendChild(head);

  if (summary.fact) {
    const factEl = document.createElement('div');
    factEl.className = 'sv2-mem-fact';
    factEl.textContent = summary.fact;
    card.appendChild(factEl);
  }
  if (summary.meta) {
    const metaEl = document.createElement('div');
    metaEl.className = 'sv2-mem-meta';
    metaEl.textContent = summary.meta;
    card.appendChild(metaEl);
  }
  return card;
}

function detectLastTurnHasError(): boolean {
  const cv = document.querySelector(HOST_SEL.conversationView);
  if (!cv) return false;
  const responses = cv.querySelectorAll<HTMLElement>(RESPONSE_SCOPE_SEL);
  const lastResp = responses[responses.length - 1];
  if (lastResp && lastResp.querySelector(ERROR_HINT_SEL) !== null) {
    return true;
  }
  const vp = cv.querySelector(HOST_SEL.autoscrollViewport);
  const lastChild = vp?.lastElementChild;
  return Boolean(lastChild && lastChild.querySelector(ERROR_HINT_SEL) !== null);
}

function isOwnInjectedElement(node: Node): boolean {
  return (
    node instanceof Element &&
    (node.classList.contains(SPARK_CLASS) ||
      node.classList.contains(MEM_CARD_CLASS) ||
      node.classList.contains(TG_LABEL_CLASS))
  );
}

function isOnlyOwnMutationNodes(nodes: NodeList): boolean {
  if (nodes.length === 0) return false;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (!n || !isOwnInjectedElement(n)) {
      return false;
    }
  }
  return true;
}

function isSafeReadonlyQcardContainer(el: HTMLElement): boolean {
  return (
    !el.matches(QCARD_READONLY_FORBIDDEN_SEL) &&
    el.querySelector(QCARD_READONLY_FORBIDDEN_SEL) === null
  );
}

function resolveReadonlyQuestionCard(entry: HTMLElement): HTMLElement | null {
  const parent = entry.parentElement;
  if (parent?.classList.contains('divide-y') && parent.parentElement instanceof HTMLElement) {
    const outer = parent.parentElement;
    if (isSafeReadonlyQcardContainer(outer)) {
      return outer;
    }
  }
  const closestCard = parent?.closest<HTMLElement>('.rounded-xl.border, .rounded-lg.border') ?? null;
  if (closestCard && isSafeReadonlyQcardContainer(closestCard)) {
    return closestCard;
  }
  return null;
}

function recordTouchesConversation(rec: MutationRecord): boolean {
  const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
  if (
    target &&
    (target.matches(HOST_SEL.conversationView) ||
      target.closest(HOST_SEL.conversationView) !== null ||
      target.matches(QCARD_TAKEOVER_SEL) ||
      target.closest(QCARD_TAKEOVER_SEL) !== null)
  ) {
    return true;
  }
  if (rec.type === 'childList') {
    const sel = `${HOST_SEL.conversationView}, ${QCARD_TAKEOVER_SEL}`;
    for (let i = 0; i < rec.addedNodes.length; i += 1) {
      const n = rec.addedNodes[i];
      if (n instanceof Element && (n.matches(sel) || n.querySelector(sel) !== null)) {
        return true;
      }
    }
    for (let i = 0; i < rec.removedNodes.length; i += 1) {
      const n = rec.removedNodes[i];
      if (n instanceof Element && (n.matches(sel) || n.querySelector(sel) !== null)) {
        return true;
      }
    }
  }
  return false;
}

export function createExecVizModule(): SlateModule {
  let ctx: RuntimeContext | null = null;
  let mounted = false;

  let unsubMutation: (() => void) | null = null;
  let unsubRoute: (() => void) | null = null;

  let memRendered = new WeakSet<Element>();
  let memChecked = new WeakSet<Element>();
  let hookChecked = new WeakSet<Element>();
  let seenChangedFiles = new WeakSet<Element>();
  let tgLabelCache = new WeakMap<Element, TgLabelCacheEntry>();
  let hookScanDirty = true;
  let needsSeedChangedFiles = true;
  let wasStreaming = false;
  let streamStartMs = 0;
  let throttleTimer = 0;
  let livePollTimer = 0;
  let pendingRescan = false;
  let lastScanMs = 0;

  const injectedSparks = new Set<HTMLElement>();
  const injectedMemCards = new Set<HTMLElement>();
  const injectedTgLabels = new Set<HTMLElement>();
  const hookListeners = new Map<
    HTMLElement,
    { onClick: (ev: MouseEvent) => void; onKeyDown: (ev: KeyboardEvent) => void }
  >();

  const clearThrottleTimer = (): void => {
    if (throttleTimer !== 0) {
      window.clearTimeout(throttleTimer);
      throttleTimer = 0;
    }
  };

  const clearLivePollTimer = (): void => {
    if (livePollTimer !== 0) {
      window.clearTimeout(livePollTimer);
      livePollTimer = 0;
    }
  };

  const openMemoryOverlay = (ev: Event): void => {
    if (!ctx || !mounted) return;
    ev.preventDefault();
    ev.stopPropagation();
    ctx.portal.open('memory');
  };

  const onMemoryKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    openMemoryOverlay(ev);
  };

  const bindMemoryTarget = (el: HTMLElement): void => {
    if (hookListeners.has(el)) return;
    const onClick = (ev: MouseEvent): void => {
      openMemoryOverlay(ev);
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      onMemoryKeyDown(ev);
    };
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKeyDown);
    hookListeners.set(el, { onClick, onKeyDown });
  };

  const unbindMemoryTarget = (el: HTMLElement): void => {
    const handlers = hookListeners.get(el);
    if (!handlers) return;
    el.removeEventListener('click', handlers.onClick);
    el.removeEventListener('keydown', handlers.onKeyDown);
    hookListeners.delete(el);
  };

  const readScan = (): ScanSnapshot | null => {
    if (!mounted) return null;
    const streaming = isHostStreaming();
    const modelBrand = parseModelLabelInfo(getActiveModelLabel()).brand;
    const cv = document.querySelector<HTMLElement>(HOST_SEL.conversationView);

    const sparks: SparkPlan[] = [];
    const memCards: MemCardPlan[] = [];
    const liveSpins: LiveSpinPlan[] = [];
    const tgLabels: TgLabelPlan[] = [];
    const memHooks: MemHookPlan[] = [];
    const qcards: QCardPlan[] = [];
    const staleQcardEntries: HTMLElement[] = [];
    const seenQcards = new Set<HTMLElement>();
    let hasLiveToolGroup = false;
    let newChangedFilesCount = 0;

    const takeoverCards = document.querySelectorAll<HTMLElement>(QCARD_TAKEOVER_SEL);
    for (let i = 0; i < takeoverCards.length; i += 1) {
      const card = takeoverCards[i];
      if (!card || seenQcards.has(card)) continue;
      seenQcards.add(card);
      if (card.getAttribute(ATTR_QCARD) !== 'takeover') {
        qcards.push({ el: card, kind: 'takeover' });
      }
    }

    if (cv) {
      const rawTriggers = cv.querySelectorAll<HTMLElement>(HOST_SEL.thinkingTrigger);
      const eligible: HTMLElement[] = [];
      for (let i = 0; i < rawTriggers.length; i += 1) {
        const trigger = rawTriggers[i];
        if (!trigger || trigger.closest(EXCLUDED_SPARK_SEL)) continue;
        eligible.push(trigger);
      }
      for (let i = 0; i < eligible.length; i += 1) {
        const trigger = eligible[i];
        if (!trigger) continue;
        const isLast = i === eligible.length - 1;
        const opState =
          trigger.getAttribute('data-op-thought-state') ??
          trigger.closest('[data-op-thought-state]')?.getAttribute('data-op-thought-state') ??
          '';
        let sparkStreaming = opState === 'streaming';
        const existingSpark = trigger.querySelector<HTMLElement>(`.${SPARK_CLASS}`);
        if (!sparkStreaming && !isLast && existingSpark !== null) {
          if (
            existingSpark.hasAttribute('data-streaming') ||
            trigger.hasAttribute(ATTR_SPARK_STREAM)
          ) {
            sparks.push({ trigger, brand: modelBrand, streaming: false });
          }
          continue;
        }
        if (!sparkStreaming && streaming && isLast) {
          const text = (trigger.textContent ?? '').trim();
          sparkStreaming = text.endsWith('...') || text.endsWith('…');
        }
        if (
          !sparkStreaming &&
          existingSpark !== null &&
          !existingSpark.hasAttribute('data-streaming') &&
          !trigger.hasAttribute(ATTR_SPARK_STREAM)
        ) {
          continue;
        }
        sparks.push({ trigger, brand: modelBrand, streaming: sparkStreaming });
      }

      const groupNodes = cv.querySelectorAll<HTMLElement>(LIVE_GROUP_SEL);
      for (let i = 0; i < groupNodes.length; i += 1) {
        const group = groupNodes[i];
        if (!group) continue;
        const isLive = group.querySelector(LIVE_INDICATOR_SEL) !== null;
        const markedLive = group.getAttribute(ATTR_LIVE_SPIN) === '1';
        if (isLive !== markedLive) {
          liveSpins.push({ el: group, active: isLive });
        }
        if (group.matches(HOST_SEL.toolGroup)) {
          if (isLive) hasLiveToolGroup = true;
          let stepsResolved = false;
          let steps: readonly unknown[] | null = null;
          const getSteps = (): readonly unknown[] | null => {
            if (!stepsResolved) {
              steps = findToolGroupSteps(group);
              stepsResolved = true;
            }
            return steps;
          };

          if (!memRendered.has(group) && !memChecked.has(group)) {
            const summary = inspectToolGroupMemorySteps(getSteps());
            if (summary) {
              memCards.push({ toolGroup: group, summary });
            } else if (!isLive) {
              memChecked.add(group);
            }
          }

          const origSpan = findOriginalLabelSpan(group);
          const existingInjected = findInjectedLabelSpan(group);
          const hasAttr = group.getAttribute(ATTR_TG_LABEL) === '1';
          if (!origSpan) {
            if (hasAttr || existingInjected !== null) {
              tgLabels.push({ toolGroup: group, label: '', shimmer: false });
            }
          } else {
            const origText = (origSpan.textContent ?? '').replace(/\s+/g, ' ').trim();
            const shimmer = origSpan.classList.contains(SHIMMER_CLASS);
            const curSteps = getSteps();
            const sig = measureStepsSignature(curSteps);
            if (sig.runningCount > 0) hasLiveToolGroup = true;
            const cached = tgLabelCache.get(group);
            let label = '';
            if (
              cached &&
              cached.stepsLen === sig.stepsLen &&
              cached.runningCount === sig.runningCount &&
              cached.lastStepStatus === sig.lastStepStatus &&
              cached.lastStepHasRenderInfo === sig.lastStepHasRenderInfo &&
              cached.lastArgsLen === sig.lastArgsLen &&
              cached.origText === origText &&
              cached.shimmer === shimmer
            ) {
              label = cached.label;
            } else {
              const shouldCompute =
                isGenericToolGroupLabel(origText) || BARE_TOOL_NAME_RE.test(origText);
              const computed = shouldCompute ? computeToolGroupLabel(curSteps) : '';
              label = computed && computed !== origText ? computed : '';
              tgLabelCache.set(group, {
                stepsLen: sig.stepsLen,
                runningCount: sig.runningCount,
                lastStepStatus: sig.lastStepStatus,
                lastStepHasRenderInfo: sig.lastStepHasRenderInfo,
                lastArgsLen: sig.lastArgsLen,
                origText,
                shimmer,
                label,
              });
            }

            if (label.length > 0) {
              const domSynced =
                hasAttr &&
                existingInjected !== null &&
                existingInjected.textContent === label &&
                existingInjected.classList.contains(SHIMMER_CLASS) === shimmer;
              if (!domSynced) {
                tgLabels.push({ toolGroup: group, label, shimmer });
              }
            } else if (hasAttr || existingInjected !== null) {
              tgLabels.push({ toolGroup: group, label: '', shimmer: false });
            }
          }
        }
      }

      const vp = cv.querySelector<HTMLElement>(HOST_SEL.autoscrollViewport);
      if (vp && hookScanDirty) {
        hookScanDirty = false;
        const candidates: HTMLElement[] = [];
        if (typeof document.createTreeWalker === 'function' && typeof NodeFilter !== 'undefined') {
          const walker = document.createTreeWalker(vp, NodeFilter.SHOW_ELEMENT, {
            acceptNode(node: Node): number {
              if (!(node instanceof Element)) return NodeFilter.FILTER_SKIP;
              if (node.hasAttribute(ATTR_MEM_HOOK) || node.matches(MEM_HOOK_EXCLUDE_INNER_SEL)) {
                return NodeFilter.FILTER_REJECT;
              }
              if (
                node instanceof HTMLElement &&
                node.tagName === 'DIV' &&
                node.classList.contains('w-full') &&
                !hookChecked.has(node)
              ) {
                return NodeFilter.FILTER_ACCEPT;
              }
              return NodeFilter.FILTER_SKIP;
            },
          });
          let cur = walker.nextNode();
          while (cur) {
            if (cur instanceof HTMLElement) {
              candidates.push(cur);
            }
            cur = walker.nextNode();
          }
        } else {
          const fallbackRows = vp.querySelectorAll<HTMLElement>('div.w-full');
          for (let i = 0; i < fallbackRows.length; i += 1) {
            const r = fallbackRows[i];
            if (r && !hookChecked.has(r) && !r.hasAttribute(ATTR_MEM_HOOK)) {
              candidates.push(r);
            }
          }
        }

        for (let i = 0; i < candidates.length; i += 1) {
          const row = candidates[i];
          if (!row || hookChecked.has(row) || row.hasAttribute(ATTR_MEM_HOOK)) continue;
          if (
            row.matches(MEM_HOOK_EXCLUDE_INNER_SEL) ||
            row.closest(MEM_HOOK_EXCLUDE_INNER_SEL) !== null ||
            row.closest(`[${ATTR_MEM_HOOK}]`) !== null ||
            row.querySelector(MEM_HOOK_EXCLUDE_INNER_SEL) !== null
          ) {
            hookChecked.add(row);
            continue;
          }
          const text = (row.textContent ?? '').trim();
          if (!text || text.length > MAX_HOOK_TEXT_LEN || !MEM_HOOK_RE.test(text)) {
            hookChecked.add(row);
            continue;
          }
          const innerRows = row.querySelectorAll<HTMLElement>('div.w-full');
          let hasMatchingInner = false;
          for (let j = 0; j < innerRows.length; j += 1) {
            const inner = innerRows[j];
            if (
              inner &&
              !inner.matches(MEM_HOOK_EXCLUDE_INNER_SEL) &&
              inner.closest(MEM_HOOK_EXCLUDE_INNER_SEL) === null &&
              MEM_HOOK_RE.test((inner.textContent ?? '').trim())
            ) {
              hasMatchingInner = true;
              break;
            }
          }
          hookChecked.add(row);
          if (hasMatchingInner) {
            continue;
          }
          memHooks.push({
            el: row,
            kind: MEM_RECALL_RE.test(text) ? 'recall' : 'session',
          });
        }
      }

      const readonlyEntries = cv.querySelectorAll<HTMLElement>(QCARD_READONLY_ENTRY_SEL);
      for (let i = 0; i < readonlyEntries.length; i += 1) {
        const entry = readonlyEntries[i];
        if (!entry) continue;
        if (entry.hasAttribute(ATTR_QCARD)) {
          staleQcardEntries.push(entry);
        }
        const outer = resolveReadonlyQuestionCard(entry);
        if (outer && !seenQcards.has(outer)) {
          seenQcards.add(outer);
          if (outer.getAttribute(ATTR_QCARD) !== 'readonly') {
            qcards.push({ el: outer, kind: 'readonly' });
          }
        }
      }

      const cfHeaders = cv.querySelectorAll<HTMLElement>(HOST_SEL.changedFilesHeader);
      for (let i = 0; i < cfHeaders.length; i += 1) {
        const header = cfHeaders[i];
        if (!header || seenChangedFiles.has(header)) continue;
        seenChangedFiles.add(header);
        if (!needsSeedChangedFiles) {
          newChangedFilesCount += 1;
        }
      }
      needsSeedChangedFiles = false;
    }

    let streamDone: { durationMs: number; hasError: boolean } | null = null;
    if (!wasStreaming && streaming) {
      wasStreaming = true;
      streamStartMs = Date.now();
    } else if (wasStreaming && !streaming) {
      const durationMs = streamStartMs > 0 ? Math.max(0, Date.now() - streamStartMs) : 0;
      wasStreaming = false;
      streamStartMs = 0;
      streamDone = { durationMs, hasError: detectLastTurnHasError() };
    }

    return {
      sparks,
      memCards,
      memHooks,
      qcards,
      staleQcardEntries,
      liveSpins,
      tgLabels,
      hasLiveToolGroup,
      newChangedFilesCount,
      streamDone,
    };
  };

  const applyScan = (snap: ScanSnapshot | null): void => {
    if (!ctx || !mounted || !snap) return;
    const lang = ctx.getLanguage();

    for (const spark of Array.from(injectedSparks)) {
      if (!spark.isConnected) injectedSparks.delete(spark);
    }
    for (const card of Array.from(injectedMemCards)) {
      if (!card.isConnected) {
        unbindMemoryTarget(card);
        injectedMemCards.delete(card);
      }
    }
    for (const tgLabel of Array.from(injectedTgLabels)) {
      if (!tgLabel.isConnected) injectedTgLabels.delete(tgLabel);
    }
    for (const el of Array.from(hookListeners.keys())) {
      if (!el.isConnected) {
        unbindMemoryTarget(el);
      }
    }

    for (let i = 0; i < snap.sparks.length; i += 1) {
      const item = snap.sparks[i];
      if (!item || !item.trigger.isConnected) continue;
      let spark = item.trigger.querySelector<HTMLElement>(`.${SPARK_CLASS}`);
      if (!spark) {
        spark = createBrandGlyphElement(item.brand, 13, SPARK_CLASS);
        item.trigger.prepend(spark);
        injectedSparks.add(spark);
      }
      if (item.streaming) {
        if (spark.getAttribute('data-streaming') !== '1') {
          spark.setAttribute('data-streaming', '1');
        }
        if (item.trigger.getAttribute(ATTR_SPARK_STREAM) !== '1') {
          item.trigger.setAttribute(ATTR_SPARK_STREAM, '1');
        }
      } else {
        if (spark.hasAttribute('data-streaming')) {
          spark.removeAttribute('data-streaming');
        }
        if (item.trigger.hasAttribute(ATTR_SPARK_STREAM)) {
          item.trigger.removeAttribute(ATTR_SPARK_STREAM);
        }
      }
    }

    for (let i = 0; i < snap.memCards.length; i += 1) {
      const item = snap.memCards[i];
      if (!item || !item.toolGroup.isConnected || memRendered.has(item.toolGroup)) continue;
      const nextEl = item.toolGroup.nextElementSibling;
      if (nextEl?.classList.contains(MEM_CARD_CLASS)) {
        memRendered.add(item.toolGroup);
        continue;
      }
      const card = buildMemoryCard(lang, item.summary);
      bindMemoryTarget(card);
      item.toolGroup.after(card);
      injectedMemCards.add(card);
      memRendered.add(item.toolGroup);
    }

    for (let i = 0; i < snap.memHooks.length; i += 1) {
      const item = snap.memHooks[i];
      if (!item || !item.el.isConnected) continue;
      item.el.setAttribute(ATTR_MEM_HOOK, item.kind);
      if (!item.el.hasAttribute('tabindex')) {
        item.el.setAttribute('tabindex', '0');
      }
      bindMemoryTarget(item.el);
    }

    for (let i = 0; i < snap.staleQcardEntries.length; i += 1) {
      snap.staleQcardEntries[i]?.removeAttribute(ATTR_QCARD);
    }

    for (let i = 0; i < snap.qcards.length; i += 1) {
      const q = snap.qcards[i];
      if (q && q.el.isConnected) {
        q.el.setAttribute(ATTR_QCARD, q.kind);
      }
    }

    for (let i = 0; i < snap.liveSpins.length; i += 1) {
      const item = snap.liveSpins[i];
      if (!item || !item.el.isConnected) continue;
      if (item.active) {
        item.el.setAttribute(ATTR_LIVE_SPIN, '1');
      } else {
        item.el.removeAttribute(ATTR_LIVE_SPIN);
      }
    }

    for (let i = 0; i < snap.tgLabels.length; i += 1) {
      const item = snap.tgLabels[i];
      if (!item || !item.toolGroup.isConnected) continue;
      if (!item.label) {
        const existing = findInjectedLabelSpan(item.toolGroup);
        if (existing) {
          injectedTgLabels.delete(existing);
          existing.remove();
        }
        if (item.toolGroup.hasAttribute(ATTR_TG_LABEL)) {
          item.toolGroup.removeAttribute(ATTR_TG_LABEL);
        }
        continue;
      }
      let labelEl = findInjectedLabelSpan(item.toolGroup);
      if (!labelEl) {
        labelEl = document.createElement('span');
        labelEl.className = `${TG_LABEL_CLASS} truncate min-w-0`;
        const origSpan = findOriginalLabelSpan(item.toolGroup);
        if (origSpan) {
          item.toolGroup.insertBefore(labelEl, origSpan);
        } else {
          item.toolGroup.prepend(labelEl);
        }
        injectedTgLabels.add(labelEl);
      }
      if (labelEl.textContent !== item.label) {
        labelEl.textContent = item.label;
      }
      const hasShimmer = labelEl.classList.contains(SHIMMER_CLASS);
      if (item.shimmer && !hasShimmer) {
        labelEl.classList.add(SHIMMER_CLASS);
      } else if (!item.shimmer && hasShimmer) {
        labelEl.classList.remove(SHIMMER_CLASS);
      }
      if (item.toolGroup.getAttribute(ATTR_TG_LABEL) !== '1') {
        item.toolGroup.setAttribute(ATTR_TG_LABEL, '1');
      }
    }

    if (snap.hasLiveToolGroup && !document.hidden) {
      if (livePollTimer === 0) {
        livePollTimer = window.setTimeout(() => {
          livePollTimer = 0;
          if (mounted) requestScan(false);
        }, LIVE_TG_POLL_MS);
      }
    } else {
      clearLivePollTimer();
    }

    if (snap.newChangedFilesCount > 0) {
      ctx.events.emit('files-changed');
    }
    if (snap.streamDone) {
      ctx.events.emit('stream-done', snap.streamDone);
    }
  };

  const runScheduledScan = (): void => {
    if (!ctx || !mounted) return;
    lastScanMs = Date.now();
    pendingRescan = false;
    ctx.scheduler.schedule<ScanSnapshot | null>({
      id: JOB_SCAN,
      read: readScan,
      write: applyScan,
    });
  };

  const requestScan = (forceImmediate: boolean = false): void => {
    if (!ctx || !mounted) return;
    if (forceImmediate) {
      clearThrottleTimer();
      runScheduledScan();
      return;
    }
    const elapsed = Date.now() - lastScanMs;
    if (elapsed >= STREAM_THROTTLE_MS) {
      clearThrottleTimer();
      runScheduledScan();
      return;
    }
    const streamingActive = wasStreaming || document.querySelector(DOM_STREAMING_SEL) !== null;
    if (!streamingActive) {
      clearThrottleTimer();
      runScheduledScan();
      return;
    }
    pendingRescan = true;
    if (throttleTimer === 0) {
      throttleTimer = window.setTimeout(() => {
        throttleTimer = 0;
        if (!mounted) return;
        if (pendingRescan || wasStreaming) {
          runScheduledScan();
        }
      }, Math.max(16, STREAM_THROTTLE_MS - elapsed));
    }
  };

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted) return;
    let relevant = false;
    const seenChildTargets = records.length > 8 ? new Set<Element>() : null;
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec) continue;
      if (relevant && rec.type !== 'childList') continue;
      const recTarget = rec.target instanceof Element ? rec.target : rec.target.parentElement;
      if (
        recTarget &&
        seenChildTargets &&
        relevant &&
        hookScanDirty &&
        seenChildTargets.has(recTarget)
      ) {
        continue;
      }
      if (recTarget && (recTarget.classList.contains(TG_LABEL_CLASS) || recTarget.closest(`.${TG_LABEL_CLASS}`))) {
        continue;
      }
      if (!recordTouchesConversation(rec)) continue;
      if (
        rec.type === 'childList' &&
        (rec.removedNodes.length === 0 || isOnlyOwnMutationNodes(rec.removedNodes)) &&
        (rec.addedNodes.length === 0 || isOnlyOwnMutationNodes(rec.addedNodes)) &&
        rec.addedNodes.length + rec.removedNodes.length > 0
      ) {
        continue;
      }
      if (
        rec.type === 'childList' &&
        rec.addedNodes.length > 0 &&
        recTarget &&
        !seenChildTargets?.has(recTarget)
      ) {
        let cacheTarget = true;
        const hostGroup = recTarget.closest(HOST_SEL.toolGroup);
        if (hostGroup) {
          memChecked.delete(hostGroup);
        }
        const inVp = recTarget.closest(HOST_SEL.autoscrollViewport) !== null;
        if (inVp) {
          if (!recTarget.closest(MEM_HOOK_EXCLUDE_INNER_SEL)) {
            let addedOutsideExcluded = false;
            for (let j = 0; j < rec.addedNodes.length; j += 1) {
              const n = rec.addedNodes[j];
              if (
                n instanceof Element &&
                !isOwnInjectedElement(n) &&
                !n.matches(MEM_HOOK_EXCLUDE_INNER_SEL)
              ) {
                addedOutsideExcluded = true;
                break;
              }
            }
            if (addedOutsideExcluded) {
              hookScanDirty = true;
              let anc: Element | null = recTarget.closest('div.w-full');
              while (anc) {
                hookChecked.delete(anc);
                anc = anc.parentElement?.closest('div.w-full') ?? null;
              }
            } else {
              cacheTarget = false;
            }
          }
        } else if (!hookScanDirty) {
          for (let j = 0; j < rec.addedNodes.length; j += 1) {
            const n = rec.addedNodes[j];
            if (
              n instanceof Element &&
              (n.matches(HOST_SEL.autoscrollViewport) ||
                n.querySelector(HOST_SEL.autoscrollViewport) !== null)
            ) {
              hookScanDirty = true;
              break;
            }
          }
          if (!hookScanDirty) {
            cacheTarget = false;
          }
        }
        if (cacheTarget) {
          seenChildTargets?.add(recTarget);
        }
      }
      relevant = true;
    }
    if (relevant) {
      requestScan(false);
    }
  };

  const handleRouteChange = (): void => {
    hookScanDirty = true;
    needsSeedChangedFiles = true;
    wasStreaming = isHostStreaming();
    streamStartMs = wasStreaming ? Date.now() : 0;
    requestScan(true);
  };

  return {
    id: 'exec-viz',

    isEnabled(config: SlateConfig): boolean {
      return config.execViz;
    },

    mount(nextCtx: RuntimeContext): void {
      if (mounted) return;
      ctx = nextCtx;
      mounted = true;
      hookScanDirty = true;
      needsSeedChangedFiles = true;
      wasStreaming = isHostStreaming();
      streamStartMs = wasStreaming ? Date.now() : 0;
      requestScan(true);
      unsubMutation = nextCtx.scheduler.onMutation(MUTATION_ID, handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange(ROUTE_ID, handleRouteChange);
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      clearThrottleTimer();
      clearLivePollTimer();
      pendingRescan = false;
      lastScanMs = 0;
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      ctx?.scheduler.cancel(JOB_SCAN);
      for (const el of Array.from(hookListeners.keys())) {
        unbindMemoryTarget(el);
      }
      hookListeners.clear();
      for (const set of [injectedSparks, injectedMemCards, injectedTgLabels]) {
        set.forEach((el) => el.remove());
        set.clear();
      }
      for (const cls of [SPARK_CLASS, MEM_CARD_CLASS, TG_LABEL_CLASS]) {
        document.querySelectorAll(`.${cls}`).forEach((el) => el.remove());
      }
      for (const attr of [
        ATTR_SPARK_STREAM,
        ATTR_MEM_HOOK,
        ATTR_QCARD,
        ATTR_LIVE_SPIN,
        ATTR_TG_LABEL,
      ]) {
        document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
      }
      memRendered = new WeakSet<Element>();
      memChecked = new WeakSet<Element>();
      hookChecked = new WeakSet<Element>();
      seenChangedFiles = new WeakSet<Element>();
      tgLabelCache = new WeakMap<Element, TgLabelCacheEntry>();
      hookScanDirty = true;
      needsSeedChangedFiles = true;
      wasStreaming = false;
      streamStartMs = 0;
      ctx = null;
    },
  };
}
