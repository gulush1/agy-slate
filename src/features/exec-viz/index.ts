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

const DS = 'data-slate-v2-';
const SPARK_CLASS = 'sv2-thinking-spark';
const MEM_CARD_CLASS = 'sv2-mem-card';
const TG_LABEL_CLASS = 'sv2-tg-label';
const SHIMMER_CLASS = 'animate-shimmer-text';
const ATTR_SPARK_STREAM = `${DS}spark-streaming`;
const ATTR_MEM_CARD = `${DS}mem-card`;
const ATTR_MEM_HOOK = `${DS}mem-hook`;
const ATTR_QCARD = `${DS}qcard`;
const ATTR_LIVE_SPIN = `${DS}live-spin`;
const ATTR_TG_LABEL = `${DS}tg-label`;
const ROW_SEL = 'div.w-full';
const EXCLUDED_SPARK_SEL = `${HOST_SEL.homeRoot}, ${HOST_SEL.subagentTabConversation}`;
const MEM_HOOK_RE = /^(Память|Вспомнил|Memory|Recalled)\s*[·•]\s*/i;
const MEM_RECALL_RE = /^(Вспомнил|Recalled)\s*[·•]/i;
const MEM_HOOK_EXCLUDE_INNER_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}, ${HOST_SEL.toolGroup}, [data-testid="user-input-step"]`;
const QCARD_TAKEOVER_SEL = '[data-testid="interaction-takeover-card"]';
const QCARD_READONLY_ENTRY_SEL = '[data-testid="ask-question-entry-readonly"]';
const QCARD_READONLY_FORBIDDEN_SEL = `${HOST_SEL.autoscrollViewport}, ${HOST_SEL.conversationView}`;
const CONV_OR_TAKEOVER_SEL = `${HOST_SEL.conversationView}, ${QCARD_TAKEOVER_SEL}`;
const DOM_STREAMING_SEL = `${HOST_SEL.inputCancelButton}:not([hidden]), ${HOST_SEL.stopButton}:not([hidden]), ${HOST_SEL.conversationView} ${RUNNING_STATUS_SEL}, ${HOST_SEL.sidebarRow}[data-selected="true"] ${RUNNING_STATUS_SEL}`;
const LIVE_GROUP_SEL = `${HOST_SEL.toolGroup}, [data-testid="subagent-group-collapsible"]`;
const LIVE_INDICATOR_SEL = `.${SHIMMER_CLASS}:not(.${TG_LABEL_CLASS})`;
const RESPONSE_SCOPE_SEL = `${HOST_SEL.plannerResponse}, ${HOST_SEL.agentResponse}`;
const ERROR_HINT_SEL = '[data-testid*="error"], .text-destructive, [role="alert"]';
const MEM_TOOL_RE = /memory_save|memory_forget/i;
const GENERIC_TG_LABEL_RE =
  /^(?:Explor(?:ing|ed)(?:\s+(?:\d+\s+)?files?)?(?:,\s*(?:edited\s+(?:\d+\s+)?files?|ran\s+(?:\d+\s+)?commands?))*|Edited\s+(?:\d+\s+)?files?|Search(?:ed|ing)(?:\s+(?:codebase|(?:\d+\s+)?files?))?|Working|(?:Running|Ran)\s+(?:\d+\s+)?(?:tools?|commands?))(?:\s*(?:\.{3}|…))?$/i;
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

type Rec = Record<string, unknown>;

interface FiberNodeLike {
  memoizedProps?: Rec | null;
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

interface ParsedToolCall {
  label: string;
  readFile: string;
  isNoisyBoard: boolean;
}

interface ParsedStepInfo extends ParsedToolCall {
  isRunning: boolean;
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

const ks = (s: string): string[] => s.split(' ');
const pks = (s: string): string[] => {
  const out: string[] = [];
  for (const k of ks(s)) out.push(k, k[0]!.toLowerCase() + k.slice(1));
  return out;
};

const K_TC_NAME = ks('name toolName function');
const K_VAL_TOOL = ks('toolName name tool function');
const K_TOOL = ks('toolName name tool');
const K_MCP_TOOL = ks('ToolName toolName tool');
const K_MCP_SERVER = ks('ServerName serverName server');
const K_SERVER = ks('serverName mcpServerName server');
const K_MEM_STEP = ks('toolName name tool action kind type');
const K_MEM_FACT = ks('fact content text summary memory note query key value');
const K_MEM_FALLBACK = ks('summary title message text content result output');
const K_MEM_META = ks('scope category domain namespace id');
const K_CMD = ks('CommandLine commandLine cmd command');
const K_CMD_BATCH = ks('label toolSummary cmd command CommandLine');
const K_URI = ks('uri path filePath targetFile');
const K_URI_SHORT = ks('uri path filePath');
const K_TEXT = ks('text value label');
const K_PART_TEXT = ks('text label title url');
const K_PATH = pks('Path AbsolutePath TargetFile FilePath Uri DirectoryPath SearchPath ScriptPath');
const K_QUERY = pks('Query SearchQuery Pattern Url');
const K_DESC = ks('TaskName Description label');
const K_VAL_URI = ks('uri path filePath absolutePath targetFile');
const K_VAL_CMD = ks('toolSummary commandLine command cmd');
const K_VAL_QUERY = ks('query pattern searchQuery');
const FALLBACK_ARG_KEYS = [
  ...pks('ToolName ServerName Path AbsolutePath TargetFile FilePath DirectoryPath Uri Query Pattern CommandLine Action Name'),
  ...ks('tool server toolSummary focus cmd command TaskName Description label'),
];

const MEM_COPY = {
  forget: ['exec.memForgot', 'exec.memBadgeForgot'],
  mixed: ['exec.memUpdated', 'exec.memBadgeOps'],
  save: ['exec.memSaved', 'exec.memBadgeSaved'],
} as const;

const TOOL_RULES: readonly (readonly [RegExp, string, string, string, number])[] = [
  [/(?:^|_)read_board$/, 'Read board', '', '', 5],
  [/(?:^|_)swarm_wait$/, 'Waiting on board', '', '', 5],
  [/(?:^|_)post_message$/, 'Posted board update', '', '', 4],
  [/^(?:read_file|view_file(?:_outline)?|view_code_item)$|^mcp_fastsh_read/, 'Reading', 'Analyzed', 'file', 10],
  [/^(?:edit_file|write_file|(?:multi_)?replace_file_content)$|^mcp_fastsh_(?:write|edit)/, 'Editing', 'Edited', 'file', 8],
  [/^(?:mcp_fastsh_run|run_command|execute_command)/, 'Running', 'Executed', 'command', 144],
  [/(?:^|_)search_web$/, 'Searching', '', 'web', 32],
  [/grep|^mcp_fastsh_search/, 'Searching', 'Searched', 'codebase', 64],
  [/^find_by_name$/, 'Finding', '', 'files', 64],
  [/^list_dir(?:ectory)?$|^mcp_fastsh_list/, 'Listing', '', 'directory', 8],
  [/memory_forget/, 'Forgetting', 'Forgot', 'memory', 4],
  [/memory_save/, 'Saving', 'Saved', 'memory', 4],
];

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const asRec = (v: unknown): Rec | null => (isRecord(v) ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
const textOf = (el: Element): string => (el.textContent ?? '').trim();
const isSfx = (name: string, tail: string): boolean => name === tail || name.endsWith(`_${tail}`);
const mkTc = (label: string, readFile = '', isNoisyBoard = false): ParsedToolCall => ({ label, readFile, isNoisyBoard });
const hitsSel = (el: Element | null, sel: string): boolean => !!el && (el.matches(sel) || el.closest(sel) !== null);
const setAttrs = (el: Element, attrs: Record<string, string>): void => {
  for (const k in attrs) el.setAttribute(k, attrs[k]!);
};
const syncFlagAttr = (el: Element, attr: string, on: boolean): void => {
  if (on) {
    if (el.getAttribute(attr) !== '1') el.setAttribute(attr, '1');
  } else if (el.hasAttribute(attr)) el.removeAttribute(attr);
};
const mkEl = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};
const someNode = (nodes: NodeList, fn: (n: Node) => boolean): boolean => {
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n && fn(n)) return true;
  }
  return false;
};

function clipText(raw: string, maxLen: number): string {
  const clean = norm(raw);
  return clean.length <= maxLen ? clean : `${clean.slice(0, maxLen - 1)}…`;
}

function rf(obj: Rec, keys: readonly string[]): string {
  for (let i = 0; i < keys.length; i += 1) {
    const s = str(obj[keys[i]!]);
    if (s) return s;
  }
  return '';
}

function parseJsonObj(raw: string): Rec | null {
  try {
    return asRec(JSON.parse(raw));
  } catch {
    return null;
  }
}

function parseMaybeJsonObject(value: unknown): Rec | null {
  const r = asRec(value);
  if (r) return r;
  const trimmed = str(value);
  return trimmed.startsWith('{') ? parseJsonObj(trimmed) : null;
}

function getRawArgs(o: Rec | null, withInput = true): unknown {
  return o ? (o.argumentsJson ?? o.arguments ?? o.args ?? (withInput ? o.input : undefined)) : undefined;
}

function unwrapStep(s: Rec): { meta: Rec | null; step: Rec | null; val: Rec | null; tc: Rec | null } {
  const meta = asRec(s.metadata);
  const step = asRec(s.step);
  const val = step ? asRec(step.value) : null;
  const tc = (meta && asRec(meta.toolCall)) || asRec(s.toolCall) || (val && asRec(val.toolCall));
  return { meta, step, val, tc };
}

function detectMemoryStepKind(step: Rec): 'save' | 'forget' | null {
  const tc = asRec(step.toolCall);
  const meta = asRec(step.metadata);
  const probe = `${rf(step, K_MEM_STEP)} ${(tc && rf(tc, K_TC_NAME)) || (meta && rf(meta, K_TOOL)) || ''}`;
  return MEM_TOOL_RE.test(probe) ? (/memory_forget/i.test(probe) ? 'forget' : 'save') : null;
}

function extractMemoryFact(step: Rec): { fact: string; meta: string } {
  const tc = asRec(step.toolCall);
  let argObj: Rec | null = null;
  for (const v of [step.args, step.arguments, step.input, step.parameters, tc?.args, tc?.arguments, tc?.input]) {
    if ((argObj = parseMaybeJsonObject(v))) break;
  }
  const fact = (argObj && rf(argObj, K_MEM_FACT)) || rf(step, K_MEM_FALLBACK);
  const meta = rf(argObj ?? step, K_MEM_META);
  return { fact: fact ? clipText(fact, MAX_MEM_FACT_LEN) : '', meta: meta ? clipText(meta, 80) : '' };
}

function findToolGroupSteps(toolGroup: HTMLElement): readonly unknown[] | null {
  let fiber = getReactFiber(toolGroup) as FiberNodeLike | null;
  for (let hop = 0; hop < MAX_FIBER_HOPS && fiber; hop += 1) {
    const steps = fiber.memoizedProps?.steps;
    if (Array.isArray(steps)) return steps;
    fiber = fiber.return ?? null;
  }
  return null;
}

function inspectToolGroupMemorySteps(steps: readonly unknown[] | null): MemoryToolSummary | null {
  if (!steps?.length) return null;
  let saveCount = 0;
  let forgetCount = 0;
  let fact = '';
  let meta = '';
  for (let i = 0; i < steps.length; i += 1) {
    const rawStep = asRec(steps[i]);
    if (!rawStep) continue;
    const kind = detectMemoryStepKind(rawStep);
    if (!kind) continue;
    if (kind === 'save') saveCount += 1;
    else forgetCount += 1;
    if (!fact || !meta) {
      const info = extractMemoryFact(rawStep);
      fact ||= info.fact;
      meta ||= info.meta;
    }
  }
  const count = saveCount + forgetCount;
  if (!count) return null;
  return {
    kind: saveCount && forgetCount ? 'mixed' : forgetCount ? 'forget' : 'save',
    count,
    fact,
    meta,
  };
}

export function isGenericToolGroupLabel(raw: string): boolean {
  const clean = norm(raw);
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
  return (slashIdx !== -1 ? clean.slice(slashIdx + 1) : clean).trim();
}

function extractJsonStringProp(sample: string, key: string): string {
  const needle = `"${key}"`;
  let from = 0;
  while (from < sample.length) {
    const keyIdx = sample.indexOf(needle, from);
    if (keyIdx === -1) return '';
    let i = keyIdx + needle.length;
    while (i < sample.length && /\s/.test(sample[i] ?? '')) i += 1;
    if (sample[i] !== ':') {
      from = i;
      continue;
    }
    i += 1;
    while (i < sample.length && /\s/.test(sample[i] ?? '')) i += 1;
    if (sample[i] !== '"') {
      from = i;
      continue;
    }
    i += 1;
    let out = '';
    while (i < sample.length && out.length < 240) {
      const ch = sample[i];
      if (!ch || ch === '"') break;
      if (ch === '\\') {
        const next = sample[i + 1];
        if (!next) break;
        out += next === 'n' || next === 'r' || next === 't' ? ' ' : next;
        i += 2;
        continue;
      }
      out += ch;
      i += 1;
    }
    const trimmed = out.trim();
    if (trimmed) return trimmed;
    from = i + 1;
  }
  return '';
}

function parseStepArguments(value: unknown): Rec | null {
  const r = asRec(value);
  if (r) return r;
  const trimmed = str(value);
  if (!trimmed) return null;
  if (trimmed.startsWith('{') && trimmed.length <= MAX_ARGS_JSON_LEN) {
    const parsed = parseJsonObj(trimmed);
    if (parsed) return parsed;
  }
  const sample =
    trimmed.length > MAX_ARGS_SAMPLE_LEN * 2
      ? `${trimmed.slice(0, MAX_ARGS_SAMPLE_LEN)}\n${trimmed.slice(-MAX_ARGS_SAMPLE_LEN)}`
      : trimmed;
  let extracted: Rec | null = null;
  for (let i = 0; i < FALLBACK_ARG_KEYS.length; i += 1) {
    const key = FALLBACK_ARG_KEYS[i]!;
    const found = extractJsonStringProp(sample, key);
    if (found) (extracted ??= {})[key] = found;
  }
  return extracted;
}

function extractCommandFromArgs(args: Rec): string {
  const direct = rf(args, K_CMD);
  if (direct) return direct;
  const batch = Array.isArray(args.commands) ? args.commands : Array.isArray(args.calls) ? args.calls : null;
  const first = batch?.[0];
  return typeof first === 'string' ? first.trim() : isRecord(first) ? rf(first, K_CMD_BATCH) : '';
}

function humanizeToolIdentifier(shortName: string): string {
  const words = shortName.replace(/^mcp_[a-z0-9-]+_/, '').replace(/^mcp_/, '').replace(/[_-]+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Tool';
}

function extractStepRenderInfo(rawStep: Rec): Rec | null {
  const val = asRec(asRec(rawStep.step)?.value);
  return (
    asRec(asRec(val?.result)?.stepRenderInfo) ||
    asRec(val?.stepRenderInfo) ||
    asRec(asRec(rawStep.result)?.stepRenderInfo) ||
    asRec(rawStep.stepRenderInfo)
  );
}

function joinTitleSegments(segments: readonly string[]): string {
  let acc = '';
  for (const raw of segments) {
    if (!raw) continue;
    acc = !acc
      ? raw
      : acc + (/[\s([/]$/.test(acc) || /^[\s,.:;!?)#\]]/.test(raw) ? raw : ` ${raw}`);
  }
  return norm(acc);
}

const isDisjoint = (a: string, b: string): boolean => {
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  return !al.includes(bl) && !bl.includes(al);
};

function parseFromStepRenderInfo(renderInfo: Rec): { label: string; file: string; isPureRead: boolean } {
  const title = str(renderInfo.title);
  const titlePrefix = str(renderInfo.titlePrefix);
  const segments: string[] = [];
  let firstFile = '';
  let fileCount = 0;

  if (Array.isArray(renderInfo.titleParts)) {
    for (const entry of renderInfo.titleParts) {
      const er = asRec(entry);
      if (!er) continue;
      const part = asRec(er.part) ?? er;
      const partCase = str(part.case) || str(part.type);
      const pv = part.value;
      const vr = asRec(pv);
      if (partCase === 'text') {
        const txt = typeof pv === 'string' ? pv : vr ? rf(vr, K_TEXT) : '';
        if (txt) segments.push(txt);
      } else if (partCase === 'file') {
        const base = extractBasename(typeof pv === 'string' ? pv : vr ? rf(vr, K_URI) : '');
        if (base) {
          firstFile ||= base;
          fileCount += 1;
          segments.push(base);
        }
      } else if (typeof pv === 'string' && pv.trim()) {
        const val = /^file:/i.test(pv.trim()) ? extractBasename(pv) : pv;
        if (val) segments.push(val);
      } else if (vr) {
        const rawUri = rf(vr, K_URI_SHORT);
        const val = rawUri ? extractBasename(rawUri) : rf(vr, K_PART_TEXT);
        if (val) segments.push(val);
      }
    }
  }

  const seen = new Set<string>();
  const uniq: string[] = [];
  for (const raw of segments) {
    const seg = raw.trim();
    const key = seg.toLowerCase();
    if (seg && !seen.has(key)) {
      seen.add(key);
      uniq.push(seg);
    }
  }
  const partsText = joinTitleSegments(uniq);
  const combined = norm(
    partsText
      ? titlePrefix && isDisjoint(partsText, titlePrefix)
        ? `${titlePrefix} ${partsText}`
        : !titlePrefix && title && /^[A-Za-z]+$/.test(title) && isDisjoint(partsText, title)
          ? `${title} ${partsText}`
          : partsText
      : titlePrefix && title && isDisjoint(title, titlePrefix)
        ? `${titlePrefix} ${title}`
        : title || titlePrefix,
  );

  let isPureRead = firstFile.length > 0 && fileCount === 1 && READ_PREFIX_RE.test(combined);
  if (!isPureRead && !firstFile && combined) {
    const cand = extractBasename(PURE_READ_LABEL_RE.exec(combined)?.[1] ?? '');
    if (cand.includes('.')) {
      firstFile = cand;
      isPureRead = true;
    }
  }
  return { label: combined, file: firstFile, isPureRead };
}

function extractRawToolName(rawStep: Rec): string {
  const { meta, val } = unwrapStep(rawStep);
  for (const c of [meta && asRec(meta.toolCall), asRec(rawStep.toolCall), val && asRec(val.toolCall)]) {
    const n = c && rf(c, K_TC_NAME);
    if (n) return n;
  }
  if (val) {
    const n = rf(val, K_VAL_TOOL);
    if (n) {
      const srv = rf(val, K_SERVER);
      return srv && !/^mcp_/i.test(n) ? `mcp_${srv}_${n}` : n;
    }
  }
  return (meta && rf(meta, K_TOOL)) || rf(rawStep, K_TOOL);
}

function parseFromToolCall(rawStep: Rec, isRunning: boolean): ParsedToolCall | null {
  const { meta, val, tc } = unwrapStep(rawStep);
  let shortName = extractRawToolName(rawStep).replace(/^default_api:/i, '').trim().toLowerCase();
  let args = parseStepArguments(getRawArgs(tc) ?? getRawArgs(val) ?? getRawArgs(meta, false) ?? getRawArgs(rawStep, false));
  if (isSfx(shortName, 'call_mcp_tool') && args) {
    const mcpTool = rf(args, K_MCP_TOOL);
    const mcpServer = rf(args, K_MCP_SERVER);
    const nested = parseStepArguments(args.Arguments ?? args.arguments ?? args.input ?? args.args);
    if (mcpTool) shortName = (mcpServer ? `mcp_${mcpServer}_${mcpTool}` : mcpTool).toLowerCase();
    if (nested) args = { ...args, ...nested };
  }

  const toolSummary = args ? str(args.toolSummary) : '';
  const focus = args ? str(args.focus) : '';
  const file = args ? extractBasename(rf(args, K_PATH)) : '';
  const query = args ? rf(args, K_QUERY) : '';
  const cmd = args ? extractCommandFromArgs(args) : '';
  const action = args ? (str(args.action) || str(args.Action)) : '';
  const targetName = args ? (str(args.name) || str(args.Name)) : '';

  if (isSfx(shortName, 'swarm')) {
    const detail = action && targetName ? `${action} ${targetName}` : action;
    return mkTc(detail ? `Swarm ${detail}` : 'Swarm');
  }
  if (isSfx(shortName, 'update_focus')) return mkTc(focus || 'Updated focus');

  for (const [re, runVerb, doneVerb, noun, mode] of TOOL_RULES) {
    if (!re.test(shortName)) continue;
    if (mode & 128 && toolSummary) return mkTc(toolSummary);
    const verb = isRunning || !doneVerb ? runVerb : doneVerb;
    const arg =
      mode & 8
        ? file
        : mode & 16
          ? clipText(cmd, MAX_CMD_SNIPPET_LEN)
          : mode & 32
            ? clipText(query, MAX_CMD_SNIPPET_LEN)
            : mode & 64
              ? query
                ? clipText(query, 44)
                : file
              : '';
    return mkTc(
      mode & 4 ? (noun ? `${verb} ${noun}` : verb) : `${verb} ${arg || noun}`,
      mode & 2 ? file : '',
      !!(mode & 1),
    );
  }

  if (toolSummary || focus) return mkTc(toolSummary || focus);
  if (!shortName || isSfx(shortName, 'call_mcp_tool')) return null;
  const humanTool = humanizeToolIdentifier(shortName);
  if (!humanTool || BARE_TOOL_NAME_RE.test(humanTool)) return null;
  const hint =
    file ||
    (query ? clipText(query, 36) : '') ||
    (cmd ? clipText(cmd, 36) : '') ||
    (args ? rf(args, K_DESC) : '');
  return mkTc(hint ? `${humanTool} ${hint}` : humanTool);
}

function describeSingleStep(rawStep: Rec): ParsedStepInfo | null {
  const stepObj = asRec(rawStep.step);
  const stepCase = stepObj ? str(stepObj.case) : '';
  if (stepCase === 'plannerResponse' || stepCase === 'userInput') return null;
  const isRunning = rawStep.status === STEP_STATUS_RUNNING;
  const toolIsNoisyBoard = /(?:^|:|_)(?:read_board|swarm_wait)$/.test(extractRawToolName(rawStep).toLowerCase());

  const renderInfo = extractStepRenderInfo(rawStep);
  if (renderInfo) {
    const ri = parseFromStepRenderInfo(renderInfo);
    if (ri.label && !isGenericToolGroupLabel(ri.label) && !BARE_TOOL_NAME_RE.test(ri.label)) {
      return {
        label: ri.label,
        isRunning,
        isNoisyBoard: toolIsNoisyBoard || BOARD_READ_LABEL_RE.test(ri.label),
        readFile: ri.isPureRead ? ri.file : '',
      };
    }
  }

  const tc = parseFromToolCall(rawStep, isRunning);
  if (tc && tc.label && !isGenericToolGroupLabel(tc.label)) {
    return { ...tc, isRunning, isNoisyBoard: tc.isNoisyBoard || toolIsNoisyBoard };
  }

  const stepVal = stepObj ? asRec(stepObj.value) : null;
  if (stepVal) {
    const file = extractBasename(rf(stepVal, K_VAL_URI));
    const cmd = rf(stepVal, K_VAL_CMD);
    const query = rf(stepVal, K_VAL_QUERY);
    if ((stepCase === 'viewFile' || stepCase === 'readFile') && file) {
      return { label: `${isRunning ? 'Reading' : 'Analyzed'} ${file}`, isRunning, isNoisyBoard: false, readFile: file };
    }
    if ((stepCase === 'codeAction' || stepCase === 'editFile' || stepCase === 'writeFile') && file) {
      return { label: `${isRunning ? 'Editing' : 'Edited'} ${file}`, isRunning, isNoisyBoard: false, readFile: '' };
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
      return { label: `${isRunning ? 'Searching' : 'Searched'} ${clipText(query, 44)}`, isRunning, isNoisyBoard: false, readFile: '' };
    }
  }
  return null;
}

function formatLabelWithSuffix(base: string, suffix: string): string {
  const cleanBase = norm(base);
  if (!cleanBase) return '';
  return suffix ? `${clipText(cleanBase, Math.max(20, MAX_TG_LABEL_LEN - suffix.length))}${suffix}` : clipText(cleanBase, MAX_TG_LABEL_LEN);
}

export function computeToolGroupLabel(steps: readonly unknown[] | null | undefined): string {
  if (!steps?.length) return '';
  const parsed: ParsedStepInfo[] = [];
  for (const s of steps) {
    const r = asRec(s);
    const info = r ? describeSingleStep(r) : null;
    if (info?.label) parsed.push(info);
  }
  if (!parsed.length) return '';
  const nonNoisy = parsed.filter((s) => !s.isNoisyBoard);
  const sub = nonNoisy.length ? nonNoisy : parsed;
  const stepSuffix = sub.length > 1 ? ` · ${sub.length} steps` : '';

  for (let i = sub.length - 1; i >= 0; i -= 1) {
    const item = sub[i]!;
    if (item.isRunning) return formatLabelWithSuffix(item.label, stepSuffix);
  }

  const uniqueFiles: string[] = [];
  let allPureReads = true;
  for (const item of sub) {
    if (!item.readFile) {
      allPureReads = false;
      break;
    }
    if (!uniqueFiles.includes(item.readFile)) uniqueFiles.push(item.readFile);
  }
  if (allPureReads && uniqueFiles.length) {
    if (uniqueFiles.length === 1) {
      return formatLabelWithSuffix(sub.length === 1 ? sub[0]!.label : `Analyzed ${uniqueFiles[0]}`, stepSuffix);
    }
    return formatLabelWithSuffix(
      `Analyzed ${uniqueFiles[0]}, ${uniqueFiles[1]}`,
      uniqueFiles.length > 2 ? ` · +${uniqueFiles.length - 2}` : sub.length > 2 ? stepSuffix : '',
    );
  }
  return formatLabelWithSuffix(sub[sub.length - 1]!.label, stepSuffix);
}

function findGroupSpan(toolGroup: HTMLElement, injected: boolean): HTMLElement | null {
  for (let i = 0; i < toolGroup.children.length; i += 1) {
    const c = toolGroup.children[i];
    if (!(c instanceof HTMLElement)) continue;
    const isInj = c.classList.contains(TG_LABEL_CLASS);
    if (injected ? isInj : c.tagName === 'SPAN' && !isInj && c.getAttribute('data-testid') !== 'tool-group-elapsed') {
      return c;
    }
  }
  return null;
}

function measureStepArgsLen(rawStep: Rec): number {
  const { val, tc } = unwrapStep(rawStep);
  const raw = getRawArgs(tc, false) ?? getRawArgs(val, false) ?? rawStep.argumentsJson;
  if (typeof raw === 'string') return raw.length;
  const rr = asRec(raw);
  if (!rr) return 0;
  const nested = rr.Arguments ?? rr.arguments ?? rr.input ?? rr.args;
  return Object.keys(rr).length + (typeof nested === 'string' ? nested.length : isRecord(nested) ? Object.keys(nested).length : 0);
}

function measureStepsKey(steps: readonly unknown[] | null): { key: string; runningCount: number } {
  if (!steps?.length) return { key: '0|0|-1|0|0', runningCount: 0 };
  let runningCount = 0;
  let lastStatus = -1;
  let lastHasRi = 0;
  let lastArgsLen = 0;
  for (let i = 0; i < steps.length; i += 1) {
    const s = asRec(steps[i]);
    if (!s) continue;
    const st = typeof s.status === 'number' ? s.status : 0;
    if (st === STEP_STATUS_RUNNING) {
      runningCount += 1;
      lastArgsLen += measureStepArgsLen(s);
    }
    if (i === steps.length - 1) {
      lastStatus = st;
      lastHasRi = extractStepRenderInfo(s) ? 1 : 0;
      if (st !== STEP_STATUS_RUNNING) lastArgsLen += measureStepArgsLen(s);
    }
  }
  return { key: `${steps.length}|${runningCount}|${lastStatus}|${lastHasRi}|${lastArgsLen}`, runningCount };
}

function createMemoryIconSvg(): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  setAttrs(svg, {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    class: 'sv2-mem-ico',
  });
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z');
  svg.append(path);
  return svg;
}

function buildMemoryCard(lang: ResolvedLang, summary: MemoryToolSummary): HTMLDivElement {
  const [titleKey, badgeKey] = MEM_COPY[summary.kind];
  const titleStr = t(lang, titleKey);
  const openLabel = t(lang, 'exec.memOpen');
  const card = mkEl('div', MEM_CARD_CLASS);
  setAttrs(card, {
    [ATTR_MEM_CARD]: '1',
    role: 'button',
    tabindex: '0',
    'aria-label': `${titleStr} — ${openLabel}`,
  });
  card.title = openLabel;

  const head = mkEl('div', 'sv2-mem-head');
  const title = mkEl('span', 'sv2-mem-title');
  title.append(createMemoryIconSvg(), mkEl('span', '', titleStr));
  head.append(title, mkEl('span', 'sv2-mem-badge', t(lang, badgeKey, { n: summary.count })));
  card.append(head);
  if (summary.fact) card.append(mkEl('div', 'sv2-mem-fact', summary.fact));
  if (summary.meta) card.append(mkEl('div', 'sv2-mem-meta', summary.meta));
  return card;
}

function detectLastTurnHasError(): boolean {
  const cv = document.querySelector(HOST_SEL.conversationView);
  if (!cv) return false;
  const responses = cv.querySelectorAll(RESPONSE_SCOPE_SEL);
  return Boolean(
    responses[responses.length - 1]?.querySelector(ERROR_HINT_SEL) ||
      cv.querySelector(HOST_SEL.autoscrollViewport)?.lastElementChild?.querySelector(ERROR_HINT_SEL),
  );
}

const isOwnInjectedElement = (node: Node): boolean =>
  node instanceof Element &&
  (node.classList.contains(SPARK_CLASS) ||
    node.classList.contains(MEM_CARD_CLASS) ||
    node.classList.contains(TG_LABEL_CLASS));

const isEmptyOrOwn = (nodes: NodeList): boolean => nodes.length === 0 || !someNode(nodes, (n) => !isOwnInjectedElement(n));
const isExcludedHookNode = (el: Element): boolean => hitsSel(el, MEM_HOOK_EXCLUDE_INNER_SEL);
const isSafeReadonlyQcardContainer = (el: HTMLElement): boolean =>
  !el.matches(QCARD_READONLY_FORBIDDEN_SEL) && !el.querySelector(QCARD_READONLY_FORBIDDEN_SEL);

function resolveReadonlyQuestionCard(entry: HTMLElement): HTMLElement | null {
  const parent = entry.parentElement;
  const outer = parent?.classList.contains('divide-y') && parent.parentElement instanceof HTMLElement ? parent.parentElement : null;
  if (outer && isSafeReadonlyQcardContainer(outer)) return outer;
  const card = parent?.closest<HTMLElement>('.rounded-xl.border, .rounded-lg.border') ?? null;
  return card && isSafeReadonlyQcardContainer(card) ? card : null;
}

function recordTouchesConversation(rec: MutationRecord): boolean {
  const target = rec.target instanceof Element ? rec.target : rec.target.parentElement;
  if (hitsSel(target, CONV_OR_TAKEOVER_SEL)) return true;
  if (rec.type !== 'childList') return false;
  const hit = (n: Node): boolean => n instanceof Element && (n.matches(CONV_OR_TAKEOVER_SEL) || n.querySelector(CONV_OR_TAKEOVER_SEL) !== null);
  return someNode(rec.addedNodes, hit) || someNode(rec.removedNodes, hit);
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
  let tgLabelCache = new WeakMap<Element, { key: string; label: string }>();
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
  const hookTargets = new Set<HTMLElement>();

  const clr = (id: number): number => {
    if (id !== 0) window.clearTimeout(id);
    return 0;
  };
  const resetScanFlags = (streaming: boolean): void => {
    hookScanDirty = true;
    needsSeedChangedFiles = true;
    wasStreaming = streaming;
    streamStartMs = streaming ? Date.now() : 0;
  };

  const openMemoryOverlay = (ev: Event): void => {
    if (!ctx || !mounted) return;
    ev.preventDefault();
    ev.stopPropagation();
    ctx.portal.open('memory');
  };
  const onMemoryKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Enter' || ev.key === ' ') openMemoryOverlay(ev);
  };
  const bindMemoryTarget = (el: HTMLElement): void => {
    if (hookTargets.has(el)) return;
    el.addEventListener('click', openMemoryOverlay);
    el.addEventListener('keydown', onMemoryKeyDown);
    hookTargets.add(el);
  };
  const unbindMemoryTarget = (el: HTMLElement): void => {
    if (!hookTargets.delete(el)) return;
    el.removeEventListener('click', openMemoryOverlay);
    el.removeEventListener('keydown', onMemoryKeyDown);
  };

  const isSparkLive = (trigger: Element, spark: Element | null): boolean =>
    Boolean(spark?.hasAttribute('data-streaming') || trigger.hasAttribute(ATTR_SPARK_STREAM));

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

    for (const card of document.querySelectorAll<HTMLElement>(QCARD_TAKEOVER_SEL)) {
      if (seenQcards.has(card)) continue;
      seenQcards.add(card);
      if (card.getAttribute(ATTR_QCARD) !== 'takeover') qcards.push({ el: card, kind: 'takeover' });
    }

    if (cv) {
      const eligible: HTMLElement[] = [];
      for (const trigger of cv.querySelectorAll<HTMLElement>(HOST_SEL.thinkingTrigger)) {
        if (!trigger.closest(EXCLUDED_SPARK_SEL)) eligible.push(trigger);
      }
      for (let i = 0; i < eligible.length; i += 1) {
        const trigger = eligible[i]!;
        const isLast = i === eligible.length - 1;
        const opState =
          trigger.getAttribute('data-op-thought-state') ??
          trigger.closest('[data-op-thought-state]')?.getAttribute('data-op-thought-state') ??
          '';
        let sparkStreaming = opState === 'streaming';
        const existingSpark = trigger.querySelector<HTMLElement>(`.${SPARK_CLASS}`);
        if (!sparkStreaming && !isLast && existingSpark) {
          if (isSparkLive(trigger, existingSpark)) sparks.push({ trigger, brand: modelBrand, streaming: false });
          continue;
        }
        if (!sparkStreaming && streaming && isLast) {
          const text = textOf(trigger);
          sparkStreaming = text.endsWith('...') || text.endsWith('…');
        }
        if (!sparkStreaming && existingSpark && !isSparkLive(trigger, existingSpark)) continue;
        sparks.push({ trigger, brand: modelBrand, streaming: sparkStreaming });
      }

      for (const group of cv.querySelectorAll<HTMLElement>(LIVE_GROUP_SEL)) {
        const isLive = group.querySelector(LIVE_INDICATOR_SEL) !== null;
        if (isLive !== (group.getAttribute(ATTR_LIVE_SPIN) === '1')) {
          liveSpins.push({ el: group, active: isLive });
        }
        if (!group.matches(HOST_SEL.toolGroup)) continue;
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
          if (summary) memCards.push({ toolGroup: group, summary });
          else if (!isLive) memChecked.add(group);
        }

        const origSpan = findGroupSpan(group, false);
        const existingInjected = findGroupSpan(group, true);
        const hasAttr = group.getAttribute(ATTR_TG_LABEL) === '1';
        if (!origSpan) {
          if (hasAttr || existingInjected) tgLabels.push({ toolGroup: group, label: '', shimmer: false });
          continue;
        }
        const origText = norm(origSpan.textContent ?? '');
        const shimmer = origSpan.classList.contains(SHIMMER_CLASS);
        const curSteps = getSteps();
        const sig = measureStepsKey(curSteps);
        if (sig.runningCount > 0) hasLiveToolGroup = true;
        const cacheKey = `${sig.key}|${shimmer ? 1 : 0}|${origText}`;
        const cached = tgLabelCache.get(group);
        let label = '';
        if (cached?.key === cacheKey) {
          label = cached.label;
        } else {
          const computed =
            isGenericToolGroupLabel(origText) || BARE_TOOL_NAME_RE.test(origText)
              ? computeToolGroupLabel(curSteps)
              : '';
          label = computed && computed !== origText ? computed : '';
          tgLabelCache.set(group, { key: cacheKey, label });
        }

        if (label) {
          const domSynced =
            hasAttr &&
            existingInjected !== null &&
            existingInjected.textContent === label &&
            existingInjected.classList.contains(SHIMMER_CLASS) === shimmer;
          if (!domSynced) tgLabels.push({ toolGroup: group, label, shimmer });
        } else if (hasAttr || existingInjected) {
          tgLabels.push({ toolGroup: group, label: '', shimmer: false });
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
              return node instanceof HTMLElement &&
                node.tagName === 'DIV' &&
                node.classList.contains('w-full') &&
                !hookChecked.has(node)
                ? NodeFilter.FILTER_ACCEPT
                : NodeFilter.FILTER_SKIP;
            },
          });
          for (let cur = walker.nextNode(); cur; cur = walker.nextNode()) {
            if (cur instanceof HTMLElement) candidates.push(cur);
          }
        } else {
          for (const r of vp.querySelectorAll<HTMLElement>(ROW_SEL)) {
            if (!hookChecked.has(r) && !r.hasAttribute(ATTR_MEM_HOOK)) candidates.push(r);
          }
        }

        for (const row of candidates) {
          if (hookChecked.has(row) || row.hasAttribute(ATTR_MEM_HOOK)) continue;
          if (isExcludedHookNode(row) || row.closest(`[${ATTR_MEM_HOOK}]`) || row.querySelector(MEM_HOOK_EXCLUDE_INNER_SEL)) {
            hookChecked.add(row);
            continue;
          }
          const text = textOf(row);
          if (!text || text.length > MAX_HOOK_TEXT_LEN || !MEM_HOOK_RE.test(text)) {
            hookChecked.add(row);
            continue;
          }
          let hasMatchingInner = false;
          for (const inner of row.querySelectorAll<HTMLElement>(ROW_SEL)) {
            if (!isExcludedHookNode(inner) && MEM_HOOK_RE.test(textOf(inner))) {
              hasMatchingInner = true;
              break;
            }
          }
          hookChecked.add(row);
          if (!hasMatchingInner) memHooks.push({ el: row, kind: MEM_RECALL_RE.test(text) ? 'recall' : 'session' });
        }
      }

      for (const entry of cv.querySelectorAll<HTMLElement>(QCARD_READONLY_ENTRY_SEL)) {
        if (entry.hasAttribute(ATTR_QCARD)) staleQcardEntries.push(entry);
        const outer = resolveReadonlyQuestionCard(entry);
        if (outer && !seenQcards.has(outer)) {
          seenQcards.add(outer);
          if (outer.getAttribute(ATTR_QCARD) !== 'readonly') qcards.push({ el: outer, kind: 'readonly' });
        }
      }

      for (const header of cv.querySelectorAll<HTMLElement>(HOST_SEL.changedFilesHeader)) {
        if (seenChangedFiles.has(header)) continue;
        seenChangedFiles.add(header);
        if (!needsSeedChangedFiles) newChangedFilesCount += 1;
      }
      needsSeedChangedFiles = false;
    }

    let streamDone: { durationMs: number; hasError: boolean } | null = null;
    if (!wasStreaming && streaming) {
      wasStreaming = true;
      streamStartMs = Date.now();
    } else if (wasStreaming && !streaming) {
      streamDone = { durationMs: streamStartMs > 0 ? Math.max(0, Date.now() - streamStartMs) : 0, hasError: detectLastTurnHasError() };
      wasStreaming = false;
      streamStartMs = 0;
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

    for (const set of [injectedSparks, injectedMemCards, injectedTgLabels, hookTargets]) {
      for (const el of set) {
        if (el.isConnected) continue;
        if (set === injectedMemCards || set === hookTargets) unbindMemoryTarget(el);
        set.delete(el);
      }
    }

    for (const { trigger, brand, streaming } of snap.sparks) {
      if (!trigger.isConnected) continue;
      let spark = trigger.querySelector<HTMLElement>(`.${SPARK_CLASS}`);
      if (!spark) {
        spark = createBrandGlyphElement(brand, 13, SPARK_CLASS);
        trigger.prepend(spark);
        injectedSparks.add(spark);
      }
      syncFlagAttr(spark, 'data-streaming', streaming);
      syncFlagAttr(trigger, ATTR_SPARK_STREAM, streaming);
    }

    for (const { toolGroup, summary } of snap.memCards) {
      if (!toolGroup.isConnected || memRendered.has(toolGroup)) continue;
      if (toolGroup.nextElementSibling?.classList.contains(MEM_CARD_CLASS)) {
        memRendered.add(toolGroup);
        continue;
      }
      const card = buildMemoryCard(lang, summary);
      bindMemoryTarget(card);
      toolGroup.after(card);
      injectedMemCards.add(card);
      memRendered.add(toolGroup);
    }

    for (const { el, kind } of snap.memHooks) {
      if (!el.isConnected) continue;
      el.setAttribute(ATTR_MEM_HOOK, kind);
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      bindMemoryTarget(el);
    }

    for (const el of snap.staleQcardEntries) el.removeAttribute(ATTR_QCARD);
    for (const { el, kind } of snap.qcards) if (el.isConnected) el.setAttribute(ATTR_QCARD, kind);
    for (const { el, active } of snap.liveSpins) if (el.isConnected) syncFlagAttr(el, ATTR_LIVE_SPIN, active);

    for (const { toolGroup, label, shimmer } of snap.tgLabels) {
      if (!toolGroup.isConnected) continue;
      let labelEl = findGroupSpan(toolGroup, true);
      if (!label) {
        if (labelEl) {
          injectedTgLabels.delete(labelEl);
          labelEl.remove();
        }
        syncFlagAttr(toolGroup, ATTR_TG_LABEL, false);
        continue;
      }
      if (!labelEl) {
        labelEl = mkEl('span', `${TG_LABEL_CLASS} truncate min-w-0`);
        const origSpan = findGroupSpan(toolGroup, false);
        if (origSpan) toolGroup.insertBefore(labelEl, origSpan);
        else toolGroup.prepend(labelEl);
        injectedTgLabels.add(labelEl);
      }
      if (labelEl.textContent !== label) labelEl.textContent = label;
      labelEl.classList.toggle(SHIMMER_CLASS, shimmer);
      syncFlagAttr(toolGroup, ATTR_TG_LABEL, true);
    }

    if (snap.hasLiveToolGroup && !document.hidden) {
      if (livePollTimer === 0) {
        livePollTimer = window.setTimeout(() => {
          livePollTimer = 0;
          if (mounted) requestScan(false);
        }, LIVE_TG_POLL_MS);
      }
    } else {
      livePollTimer = clr(livePollTimer);
    }

    if (snap.newChangedFilesCount > 0) ctx.events.emit('files-changed');
    if (snap.streamDone) ctx.events.emit('stream-done', snap.streamDone);
  };

  const runScheduledScan = (): void => {
    if (!ctx || !mounted) return;
    lastScanMs = Date.now();
    pendingRescan = false;
    ctx.scheduler.schedule<ScanSnapshot | null>({ id: JOB_SCAN, read: readScan, write: applyScan });
  };

  const requestScan = (forceImmediate = false): void => {
    if (!ctx || !mounted) return;
    const elapsed = Date.now() - lastScanMs;
    if (forceImmediate || elapsed >= STREAM_THROTTLE_MS || (!wasStreaming && !document.querySelector(DOM_STREAMING_SEL))) {
      throttleTimer = clr(throttleTimer);
      runScheduledScan();
      return;
    }
    pendingRescan = true;
    if (throttleTimer === 0) {
      throttleTimer = window.setTimeout(() => {
        throttleTimer = 0;
        if (mounted && (pendingRescan || wasStreaming)) runScheduledScan();
      }, Math.max(16, STREAM_THROTTLE_MS - elapsed));
    }
  };

  const handleMutations = (records: readonly MutationRecord[]): void => {
    if (!mounted) return;
    let relevant = false;
    const seenChildTargets = records.length > 8 ? new Set<Element>() : null;
    for (const rec of records) {
      if (relevant && rec.type !== 'childList') continue;
      const recTarget = rec.target instanceof Element ? rec.target : rec.target.parentElement;
      if (recTarget && seenChildTargets && relevant && hookScanDirty && seenChildTargets.has(recTarget)) continue;
      if (recTarget && (recTarget.classList.contains(TG_LABEL_CLASS) || recTarget.closest(`.${TG_LABEL_CLASS}`))) continue;
      if (!recordTouchesConversation(rec)) continue;
      if (
        rec.type === 'childList' &&
        rec.addedNodes.length + rec.removedNodes.length > 0 &&
        isEmptyOrOwn(rec.removedNodes) &&
        isEmptyOrOwn(rec.addedNodes)
      ) {
        continue;
      }
      if (rec.type === 'childList' && rec.addedNodes.length > 0 && recTarget && !seenChildTargets?.has(recTarget)) {
        let cacheTarget = true;
        const hostGroup = recTarget.closest(HOST_SEL.toolGroup);
        if (hostGroup) memChecked.delete(hostGroup);
        if (recTarget.closest(HOST_SEL.autoscrollViewport)) {
          if (!recTarget.closest(MEM_HOOK_EXCLUDE_INNER_SEL)) {
            if (someNode(rec.addedNodes, (n) => n instanceof Element && !isOwnInjectedElement(n) && !n.matches(MEM_HOOK_EXCLUDE_INNER_SEL))) {
              hookScanDirty = true;
              for (let anc: Element | null = recTarget.closest(ROW_SEL); anc; anc = anc.parentElement?.closest(ROW_SEL) ?? null) {
                hookChecked.delete(anc);
              }
            } else {
              cacheTarget = false;
            }
          }
        } else if (!hookScanDirty) {
          if (someNode(rec.addedNodes, (n) => n instanceof Element && (n.matches(HOST_SEL.autoscrollViewport) || n.querySelector(HOST_SEL.autoscrollViewport) !== null))) {
            hookScanDirty = true;
          } else {
            cacheTarget = false;
          }
        }
        if (cacheTarget) seenChildTargets?.add(recTarget);
      }
      relevant = true;
    }
    if (relevant) requestScan(false);
  };

  const handleRouteChange = (): void => {
    resetScanFlags(isHostStreaming());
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
      resetScanFlags(isHostStreaming());
      requestScan(true);
      unsubMutation = nextCtx.scheduler.onMutation(MUTATION_ID, handleMutations);
      unsubRoute = nextCtx.scheduler.onRouteChange(ROUTE_ID, handleRouteChange);
    },

    destroy(): void {
      if (!mounted) return;
      mounted = false;
      throttleTimer = clr(throttleTimer);
      livePollTimer = clr(livePollTimer);
      pendingRescan = false;
      lastScanMs = 0;
      unsubMutation?.();
      unsubMutation = null;
      unsubRoute?.();
      unsubRoute = null;
      ctx?.scheduler.cancel(JOB_SCAN);
      for (const el of hookTargets) unbindMemoryTarget(el);
      hookTargets.clear();
      for (const set of [injectedSparks, injectedMemCards, injectedTgLabels]) {
        for (const el of set) el.remove();
        set.clear();
      }
      document.querySelectorAll(`.${SPARK_CLASS},.${MEM_CARD_CLASS},.${TG_LABEL_CLASS}`).forEach((el) => el.remove());
      for (const attr of [ATTR_SPARK_STREAM, ATTR_MEM_HOOK, ATTR_QCARD, ATTR_LIVE_SPIN, ATTR_TG_LABEL]) {
        document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
      }
      memRendered = new WeakSet<Element>();
      memChecked = new WeakSet<Element>();
      hookChecked = new WeakSet<Element>();
      seenChangedFiles = new WeakSet<Element>();
      tgLabelCache = new WeakMap<Element, { key: string; label: string }>();
      resetScanFlags(false);
      ctx = null;
    },
  };
}
