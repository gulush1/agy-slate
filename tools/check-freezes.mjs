import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_FREEZES_FILE = path.join(
  os.homedir(),
  '.gemini',
  'config',
  'plugins',
  'slate-v2',
  'telemetry',
  'freezes.jsonl',
);

const KNOWN_KINDS = ['loaf', 'longtask', 'frame-drop', 'input', 'cls'];

const DURATION_MULTIPLIERS = Object.freeze({
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
});

const SLATE_TOKEN_RE = /^(.+):(\d+(?:\.\d+)?)(?:ms)?$/i;

export function parseDurationMs(spec) {
  if (typeof spec === 'number' && Number.isFinite(spec)) {
    return Math.max(0, Math.round(spec));
  }
  if (typeof spec !== 'string') return null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)?\s*$/i.exec(spec);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const unit = (match[2] || 'ms').toLowerCase();
  const mult = DURATION_MULTIPLIERS[unit];
  if (!mult) return null;
  return Math.round(num * mult);
}

export function parseSlateAttribution(slateStr) {
  if (typeof slateStr !== 'string' || !slateStr.trim()) return [];
  const parts = slateStr.split(',');
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const token = parts[i].trim();
    if (!token) continue;
    const match = SLATE_TOKEN_RE.exec(token);
    if (!match) continue;
    const id = match[1].trim();
    const ms = Number(match[2]);
    if (!id || !Number.isFinite(ms) || ms < 0) continue;
    out.push({ id, ms });
  }
  return out;
}

export function expandRecordEntries(records) {
  const out = [];
  if (!Array.isArray(records)) return out;
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec || typeof rec !== 'object') continue;
    if (Array.isArray(rec.events)) {
      const batchUrl = typeof rec.url === 'string' ? rec.url : '';
      const batchTarget = typeof rec.targetId === 'string' ? rec.targetId : '';
      for (let j = 0; j < rec.events.length; j += 1) {
        const ev = rec.events[j];
        if (!ev || typeof ev !== 'object') continue;
        const merged = { ...ev };
        if (merged.url === undefined && batchUrl) merged.url = batchUrl;
        if (merged.targetId === undefined && batchTarget) merged.targetId = batchTarget;
        out.push(merged);
      }
    } else if (typeof rec.k === 'string') {
      out.push(rec);
    }
  }
  return out;
}

function readJsonlFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  let raw = '';
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }
  if (!raw) return [];
  const parsed = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    try {
      parsed.push(JSON.parse(trimmed));
    } catch {
      void 0;
    }
  }
  return parsed;
}

export function readFreezeFiles(logPath = DEFAULT_FREEZES_FILE) {
  const resolved = path.resolve(logPath || DEFAULT_FREEZES_FILE);
  const rotated = `${resolved}.1`;
  const filesRead = [];
  const records = [];
  if (fs.existsSync(rotated)) {
    filesRead.push(rotated);
    records.push(...readJsonlFile(rotated));
  }
  if (fs.existsSync(resolved)) {
    filesRead.push(resolved);
    records.push(...readJsonlFile(resolved));
  }
  return { file: resolved, filesRead, records };
}

function percentile(sortedNums, p) {
  if (sortedNums.length === 0) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil(sortedNums.length * p) - 1));
  return sortedNums[idx];
}

function computeStats(durs) {
  if (durs.length === 0) return { count: 0, p50: 0, p95: 0, max: 0 };
  const sorted = durs.slice().sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted[sorted.length - 1],
  };
}

function formatLocalTime(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '--:--:--.---';
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return '--:--:--.---';
  const pad2 = (v) => String(v).padStart(2, '0');
  const pad3 = (v) => String(v).padStart(3, '0');
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`;
}

function resolveKindSet(kindOpt) {
  if (!kindOpt) return null;
  if (kindOpt instanceof Set) {
    const s = new Set(Array.from(kindOpt, (v) => String(v).trim().toLowerCase()).filter(Boolean));
    return s.size > 0 ? s : null;
  }
  if (Array.isArray(kindOpt)) {
    const s = new Set(kindOpt.map((v) => String(v).trim().toLowerCase()).filter(Boolean));
    return s.size > 0 ? s : null;
  }
  const s = new Set(
    String(kindOpt)
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean),
  );
  return s.size > 0 ? s : null;
}

export function analyzeFreezeRecords(records, opts = {}) {
  const events = expandRecordEntries(records);
  const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now();
  const sinceMs =
    opts.sinceMs !== undefined ? parseDurationMs(opts.sinceMs) : parseDurationMs(opts.since);
  const cutoffTs = sinceMs !== null && sinceMs > 0 ? now - sinceMs : 0;
  const rawMin = opts.min !== undefined ? opts.min : opts.minMs;
  const minMs = Math.max(0, Number(rawMin) || 0);
  const tailLimit =
    opts.tail === undefined ? 20 : Math.max(0, Math.floor(Number(opts.tail) || 0));
  const kindFilter = resolveKindSet(opts.kind);

  const filtered = [];
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    const k = String(ev.k || '').trim().toLowerCase();
    if (!k) continue;
    if (kindFilter && !kindFilter.has(k)) continue;
    const ts = Number(ev.ts) || 0;
    if (cutoffTs > 0 && ts < cutoffTs) continue;
    const dur = Number(ev.dur) || 0;
    if (dur < minMs) continue;
    filtered.push({ ...ev, k, ts, dur });
  }

  filtered.sort((a, b) => a.ts - b.ts);

  const byKindBuckets = Object.create(null);
  for (let i = 0; i < KNOWN_KINDS.length; i += 1) {
    byKindBuckets[KNOWN_KINDS[i]] = [];
  }
  const clsScores = [];
  let minTs = Infinity;
  let maxTs = -Infinity;

  const scriptMap = new Map();
  const slateJobMap = new Map();
  const targetMap = new Map();

  for (let i = 0; i < filtered.length; i += 1) {
    const ev = filtered[i];
    if (ev.ts > 0) {
      if (ev.ts < minTs) minTs = ev.ts;
      if (ev.ts > maxTs) maxTs = ev.ts;
    }
    if (!byKindBuckets[ev.k]) byKindBuckets[ev.k] = [];
    byKindBuckets[ev.k].push(ev.dur);
    if (ev.k === 'cls') {
      clsScores.push(Number(ev.score) || 0);
    }

    if (typeof ev.slate === 'string' && ev.slate) {
      const jobs = parseSlateAttribution(ev.slate);
      for (let j = 0; j < jobs.length; j += 1) {
        const job = jobs[j];
        let cur = slateJobMap.get(job.id);
        if (!cur) {
          cur = { id: job.id, count: 0, totalMs: 0, maxMs: 0 };
          slateJobMap.set(job.id, cur);
        }
        cur.count += 1;
        cur.totalMs += job.ms;
        if (job.ms > cur.maxMs) cur.maxMs = job.ms;
      }
    }

    if (ev.k === 'loaf' && Array.isArray(ev.scripts)) {
      for (let j = 0; j < ev.scripts.length; j += 1) {
        const s = ev.scripts[j];
        if (!s || typeof s !== 'object') continue;
        const src = String(s.src || '<unknown>');
        const pos = Number.isFinite(Number(s.pos)) ? Number(s.pos) : -1;
        const fn = String(s.fn || '(anon)');
        const inv = String(s.inv || '');
        const label = `${src}:${pos} ${fn}${inv ? ` [${inv}]` : ''}`;
        const ms =
          s.ms !== undefined
            ? Math.max(0, Number(s.ms) || 0)
            : Math.max(0, Number(ev.block ?? ev.dur) || 0);
        const fsl = Math.max(0, Number(s.fsl) || 0);
        const block = Math.max(0, Number(ev.block) || 0);
        let cur = scriptMap.get(label);
        if (!cur) {
          cur = {
            label,
            src,
            pos,
            fn,
            inv,
            count: 0,
            totalMs: 0,
            maxMs: 0,
            totalFslMs: 0,
            totalBlockMs: 0,
          };
          scriptMap.set(label, cur);
        }
        cur.count += 1;
        cur.totalMs += ms;
        if (ms > cur.maxMs) cur.maxMs = ms;
        cur.totalFslMs += fsl;
        cur.totalBlockMs += block;
      }
    }

    if (ev.k === 'input' || ev.k === 'frame-drop' || ev.k === 'cls' || ev.tgt) {
      const tgt = String(ev.tgt || '').trim();
      const action = String(ev.ev || ev.act || ev.k);
      if (tgt || action) {
        const key = `${tgt || '(unknown)'} (${action})`;
        let cur = targetMap.get(key);
        if (!cur) {
          cur = {
            key,
            tgt: tgt || '(unknown)',
            action,
            kind: ev.k,
            count: 0,
            maxMs: 0,
            totalMs: 0,
            maxScore: 0,
          };
          targetMap.set(key, cur);
        }
        cur.count += 1;
        cur.totalMs += ev.dur;
        if (ev.dur > cur.maxMs) cur.maxMs = ev.dur;
        if (ev.k === 'cls') {
          const sc = Number(ev.score) || 0;
          if (sc > cur.maxScore) cur.maxScore = sc;
        }
      }
    }
  }

  const byKind = {};
  for (const k of Object.keys(byKindBuckets)) {
    byKind[k] = computeStats(byKindBuckets[k]);
    if (k === 'cls') {
      let sum = 0;
      let maxScore = 0;
      for (let i = 0; i < clsScores.length; i += 1) {
        const s = clsScores[i];
        sum += s;
        if (s > maxScore) maxScore = s;
      }
      byKind[k].totalScore = Math.round(sum * 10000) / 10000;
      byKind[k].maxScore = Math.round(maxScore * 10000) / 10000;
    }
  }

  const topScripts = Array.from(scriptMap.values())
    .sort((a, b) => b.totalMs - a.totalMs || b.maxMs - a.maxMs || b.count - a.count)
    .slice(0, 10);

  const topSlateJobs = Array.from(slateJobMap.values())
    .map((j) => ({
      ...j,
      totalMs: Math.round(j.totalMs * 10) / 10,
      maxMs: Math.round(j.maxMs * 10) / 10,
      avgMs: Math.round((j.totalMs / Math.max(1, j.count)) * 10) / 10,
    }))
    .sort((a, b) => b.totalMs - a.totalMs || b.maxMs - a.maxMs || b.count - a.count)
    .slice(0, 10);

  const topTargets = Array.from(targetMap.values())
    .map((t) => ({
      ...t,
      totalMs: Math.round(t.totalMs * 10) / 10,
      maxMs: Math.round(t.maxMs * 10) / 10,
      avgMs: Math.round((t.totalMs / Math.max(1, t.count)) * 10) / 10,
    }))
    .sort((a, b) => b.maxMs - a.maxMs || b.count - a.count || b.totalMs - a.totalMs)
    .slice(0, 10);

  const tail = tailLimit > 0 ? filtered.slice(-tailLimit) : [];
  const window =
    minTs <= maxTs
      ? {
          startTs: minTs,
          endTs: maxTs,
          startIso: new Date(minTs).toISOString(),
          endIso: new Date(maxTs).toISOString(),
          spanMs: Math.max(0, maxTs - minTs),
        }
      : null;

  return {
    total: filtered.length,
    rawTotal: events.length,
    window,
    byKind,
    topScripts,
    topSlateJobs,
    topTargets,
    tail,
  };
}

export function formatTailLine(ev) {
  const ts = formatLocalTime(ev.ts);
  const kind = String(ev.k || 'unknown').toUpperCase();
  const durStr = `${ev.dur}ms`;
  const slateSuffix = typeof ev.slate === 'string' && ev.slate ? ` slate=${ev.slate}` : '';
  const streamSuffix = ev.streaming ? ' streaming=1' : '';

  if (ev.k === 'loaf') {
    const scripts =
      Array.isArray(ev.scripts) && ev.scripts.length > 0
        ? ev.scripts
            .map(
              (s) =>
                `${s.src || '?'}:${s.pos ?? -1} ${s.fn || '(anon)'}${s.inv ? ` [${s.inv}]` : ''} (${s.ms || 0}ms${s.fsl ? `, fsl=${s.fsl}ms` : ''})`,
            )
            .join('; ')
        : 'no-scripts';
    return `${ts} [${kind}] ${durStr} block=${ev.block || 0}ms style=${ev.styleMs || 0}ms uiWait=${ev.uiWaitMs || 0}ms${streamSuffix}${slateSuffix} | ${scripts}`;
  }
  if (ev.k === 'longtask') {
    return `${ts} [${kind}] ${durStr} block=${ev.block || 0}ms${streamSuffix}${slateSuffix}`;
  }
  if (ev.k === 'input') {
    return `${ts} [${kind}] ${durStr} ev=${ev.ev || '?'} delay=${ev.delayMs || 0}ms proc=${ev.procMs || 0}ms paint=${ev.paintMs || 0}ms tgt=${ev.tgt || '-'}${streamSuffix}${slateSuffix}`;
  }
  if (ev.k === 'frame-drop') {
    return `${ts} [${kind}] ${durStr} drop=${ev.dropped || 0} @${ev.hzEst || 0}Hz act=${ev.act || '?'} tgt=${ev.tgt || '-'}${streamSuffix}${slateSuffix}`;
  }
  if (ev.k === 'cls') {
    return `${ts} [${kind}] ${durStr} score=${ev.score || 0} tgt=${ev.tgt || '-'}`;
  }
  return `${ts} [${kind}] ${durStr}${slateSuffix}`;
}

export function formatFreezeReport(analysis, meta = {}) {
  const lines = [];
  const fileLabel = meta.file || DEFAULT_FREEZES_FILE;
  lines.push(`Slate v2 Freeze Report (${fileLabel})`);
  if (analysis.total === 0) {
    lines.push(`Total events: 0 (raw=${analysis.rawTotal})`);
    return lines.join('\n');
  }
  const winSpanSec = analysis.window ? Math.round(analysis.window.spanMs / 1000) : 0;
  const winStr = analysis.window
    ? `${formatLocalTime(analysis.window.startTs)} .. ${formatLocalTime(analysis.window.endTs)} (${winSpanSec}s)`
    : 'n/a';
  lines.push(`Total events: ${analysis.total} (raw=${analysis.rawTotal}) | Window: ${winStr}`);
  lines.push('');
  lines.push('Breakdown by kind:');
  for (const k of Object.keys(analysis.byKind)) {
    const st = analysis.byKind[k];
    if (!st.count && !KNOWN_KINDS.includes(k)) continue;
    const extra = k === 'cls' ? ` cls total=${st.totalScore ?? 0} max=${st.maxScore ?? 0}` : '';
    lines.push(
      `  ${k.padEnd(11)} count=${String(st.count).padEnd(5)} p50=${String(`${st.p50}ms`).padEnd(8)} p95=${String(`${st.p95}ms`).padEnd(8)} max=${st.max}ms${extra}`,
    );
  }
  if (analysis.topScripts.length > 0) {
    lines.push('');
    lines.push('Top Scripts (LoAF):');
    for (let i = 0; i < analysis.topScripts.length; i += 1) {
      const s = analysis.topScripts[i];
      lines.push(
        `  ${String(`${s.totalMs}ms`).padEnd(8)} max=${String(`${s.maxMs}ms`).padEnd(7)} fsl=${String(`${s.totalFslMs}ms`).padEnd(7)} n=${String(s.count).padEnd(4)} ${s.label}`,
      );
    }
  }
  if (analysis.topSlateJobs && analysis.topSlateJobs.length > 0) {
    lines.push('');
    lines.push('Top Slate v2 Jobs:');
    for (let i = 0; i < analysis.topSlateJobs.length; i += 1) {
      const j = analysis.topSlateJobs[i];
      lines.push(
        `  ${String(`${j.totalMs}ms`).padEnd(8)} max=${String(`${j.maxMs}ms`).padEnd(7)} avg=${String(`${j.avgMs}ms`).padEnd(7)} n=${String(j.count).padEnd(4)} ${j.id}`,
      );
    }
  }
  if (analysis.topTargets.length > 0) {
    lines.push('');
    lines.push('Top Targets:');
    for (let i = 0; i < analysis.topTargets.length; i += 1) {
      const t = analysis.topTargets[i];
      const scoreStr = t.kind === 'cls' ? ` maxScore=${t.maxScore}` : '';
      lines.push(
        `  max=${String(`${t.maxMs}ms`).padEnd(8)} avg=${String(`${t.avgMs}ms`).padEnd(8)} n=${String(t.count).padEnd(4)} ${t.key}${scoreStr}`,
      );
    }
  }
  if (analysis.tail.length > 0) {
    lines.push('');
    lines.push(`Recent tail (${analysis.tail.length}):`);
    for (let i = 0; i < analysis.tail.length; i += 1) {
      lines.push(`  ${formatTailLine(analysis.tail[i])}`);
    }
  }
  return lines.join('\n');
}

export function clearFreezeFiles(logPath = DEFAULT_FREEZES_FILE) {
  const resolved = path.resolve(logPath || DEFAULT_FREEZES_FILE);
  const rotated = `${resolved}.1`;
  let clearedRotated = false;
  let truncatedMain = false;
  if (fs.existsSync(rotated)) {
    fs.unlinkSync(rotated);
    clearedRotated = true;
  }
  if (fs.existsSync(resolved)) {
    fs.truncateSync(resolved, 0);
    truncatedMain = true;
  }
  return { file: resolved, truncatedMain, clearedRotated };
}

export function parseCliArgs(argv) {
  const opts = {
    file: DEFAULT_FREEZES_FILE,
    since: undefined,
    tail: 20,
    min: 0,
    kind: undefined,
    json: false,
    clear: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--clear') opts.clear = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--file' && i + 1 < argv.length) opts.file = argv[++i];
    else if (arg.startsWith('--file=')) opts.file = arg.slice(7);
    else if (arg === '--since' && i + 1 < argv.length) opts.since = argv[++i];
    else if (arg.startsWith('--since=')) opts.since = arg.slice(8);
    else if (arg === '--tail' && i + 1 < argv.length) opts.tail = Number(argv[++i]);
    else if (arg.startsWith('--tail=')) opts.tail = Number(arg.slice(7));
    else if ((arg === '--min' || arg === '--min-ms') && i + 1 < argv.length) opts.min = Number(argv[++i]);
    else if (arg.startsWith('--min=')) opts.min = Number(arg.slice(6));
    else if (arg.startsWith('--min-ms=')) opts.min = Number(arg.slice(9));
    else if (arg === '--kind' && i + 1 < argv.length) opts.kind = argv[++i];
    else if (arg.startsWith('--kind=')) opts.kind = arg.slice(7);
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }
  if (opts.since !== undefined && parseDurationMs(opts.since) === null) {
    throw new Error(`Invalid --since duration: ${opts.since}`);
  }
  if (!Number.isFinite(opts.tail) || opts.tail < 0) {
    throw new Error(`Invalid --tail value: ${opts.tail}`);
  }
  if (!Number.isFinite(opts.min) || opts.min < 0) {
    throw new Error(`Invalid --min value: ${opts.min}`);
  }
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    process.stdout.write(
      'Usage: node tools/check-freezes.mjs [--file <path>] [--since 10m|1h|24h] [--min <ms>] [--kind loaf,input,frame-drop,cls] [--tail <n>] [--json] [--clear]\n',
    );
    return;
  }
  if (opts.clear) {
    const cleared = clearFreezeFiles(opts.file);
    if (opts.json) process.stdout.write(`${JSON.stringify(cleared, null, 2)}\n`);
    else process.stdout.write(`Cleared freeze logs: ${cleared.file}\n`);
    return;
  }
  const { file, filesRead, records } = readFreezeFiles(opts.file);
  const analysis = analyzeFreezeRecords(records, opts);
  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ file, filesRead, ...analysis }, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatFreezeReport(analysis, { file, filesRead })}\n`);
  }
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}
