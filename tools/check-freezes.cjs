'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function resolveDefaultFreezesFile(homedir = os.homedir()) {
  const pluginsDir = path.join(homedir, '.gemini', 'config', 'plugins');
  const slateFile = path.join(pluginsDir, 'agy-slate', 'telemetry', 'freezes.jsonl');
  if (fs.existsSync(slateFile) || fs.existsSync(path.join(pluginsDir, 'agy-slate'))) {
    return slateFile;
  }
  const legacyFile = path.join(pluginsDir, 'obsidian-prism', 'telemetry', 'freezes.jsonl');
  if (fs.existsSync(legacyFile)) {
    return legacyFile;
  }
  return slateFile;
}

const DEFAULT_FREEZES_FILE = resolveDefaultFreezesFile();

const KNOWN_KINDS = ['loaf', 'frame-drop', 'input', 'cls'];
const DURATION_MULTIPLIERS = Object.freeze({
  ms: 1,
  s: 1000,
  m: 60000,
  h: 3600000,
  d: 86400000,
});

function parseDurationMs(spec) {
  if (typeof spec === 'number' && Number.isFinite(spec)) return Math.max(0, spec);
  if (typeof spec !== 'string') return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)?\s*$/i.exec(spec);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  const unit = (m[2] || 'ms').toLowerCase();
  return Math.round(num * (DURATION_MULTIPLIERS[unit] || 1));
}

function expandRecordEntries(records) {
  const out = [];
  if (!Array.isArray(records)) return out;
  for (const rec of records) {
    if (!rec || typeof rec !== 'object') continue;
    if (Array.isArray(rec.events)) {
      const batchUrl = typeof rec.url === 'string' ? rec.url : '';
      for (const ev of rec.events) {
        if (!ev || typeof ev !== 'object') continue;
        out.push(ev.url === undefined && batchUrl ? { ...ev, url: batchUrl } : ev);
      }
    } else if (typeof rec.k === 'string') {
      out.push(rec);
    }
  }
  return out;
}

function readJsonlFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  if (!raw) return [];
  const parsed = [];
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      parsed.push(JSON.parse(trimmed));
    } catch {}
  }
  return parsed;
}

function readFreezeFiles(logPath = DEFAULT_FREEZES_FILE) {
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
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil(sortedNums.length * p) - 1));
  return sortedNums[idx];
}

function computeStats(durs) {
  if (!durs.length) return { count: 0, p50: 0, p95: 0, max: 0 };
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

function analyzeFreezeRecords(records, opts = {}) {
  const events = expandRecordEntries(records);
  const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now();
  const sinceMs = opts.sinceMs !== undefined ? parseDurationMs(opts.sinceMs) : parseDurationMs(opts.since);
  const cutoffTs = sinceMs !== null && sinceMs > 0 ? now - sinceMs : 0;
  const minMs = Math.max(0, Number(opts.minMs) || 0);
  const tailLimit = opts.tail === undefined ? 20 : Math.max(0, Math.floor(Number(opts.tail) || 0));
  const kindFilter = opts.kind
    ? new Set(String(opts.kind).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
    : null;

  const filtered = [];
  for (const ev of events) {
    const k = String(ev.k || '').toLowerCase();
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
  for (const k of KNOWN_KINDS) byKindBuckets[k] = [];
  const clsScores = [];
  let minTs = Infinity;
  let maxTs = -Infinity;

  const scriptMap = new Map();
  const targetMap = new Map();

  for (const ev of filtered) {
    if (ev.ts > 0) {
      if (ev.ts < minTs) minTs = ev.ts;
      if (ev.ts > maxTs) maxTs = ev.ts;
    }
    if (!byKindBuckets[ev.k]) byKindBuckets[ev.k] = [];
    byKindBuckets[ev.k].push(ev.dur);
    if (ev.k === 'cls') clsScores.push(Number(ev.score) || 0);

    if (ev.k === 'loaf' && Array.isArray(ev.scripts)) {
      for (const s of ev.scripts) {
        if (!s || typeof s !== 'object') continue;
        const src = String(s.src || '<unknown>');
        const pos = Number.isFinite(Number(s.pos)) ? Number(s.pos) : -1;
        const fn = String(s.fn || '(anon)');
        const inv = String(s.inv || '');
        const label = `${src}:${pos} ${fn}${inv ? ` [${inv}]` : ''}`;
        const ms = s.ms !== undefined ? Math.max(0, Number(s.ms) || 0) : Math.max(0, Number(ev.block ?? ev.dur) || 0);
        const fsl = Math.max(0, Number(s.fsl) || 0);
        const block = Math.max(0, Number(ev.block) || 0);
        let cur = scriptMap.get(label);
        if (!cur) {
          cur = { label, src, pos, fn, inv, count: 0, totalMs: 0, maxMs: 0, totalFslMs: 0, totalBlockMs: 0 };
          scriptMap.set(label, cur);
        }
        cur.count += 1;
        cur.totalMs += ms;
        if (ms > cur.maxMs) cur.maxMs = ms;
        cur.totalFslMs += fsl;
        cur.totalBlockMs += block;
      }
    }

    if (ev.k === 'input' || ev.k === 'frame-drop' || ev.k === 'cls') {
      const tgt = String(ev.tgt || '').trim();
      const action = String(ev.ev || ev.act || (ev.k === 'cls' ? 'cls' : ev.k));
      if (tgt || action) {
        const key = `${tgt || '(unknown)'} (${action})`;
        let cur = targetMap.get(key);
        if (!cur) {
          cur = { key, tgt: tgt || '(unknown)', action, kind: ev.k, count: 0, maxMs: 0, totalMs: 0, maxScore: 0 };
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
    if (k === 'cls' && clsScores.length) {
      let sum = 0;
      let maxScore = 0;
      for (const s of clsScores) {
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

  const topTargets = Array.from(targetMap.values())
    .map((t) => ({ ...t, avgMs: Math.round((t.totalMs / Math.max(1, t.count)) * 10) / 10 }))
    .sort((a, b) => b.maxMs - a.maxMs || b.count - a.count || b.totalMs - a.totalMs)
    .slice(0, 10);

  const tail = tailLimit > 0 ? filtered.slice(-tailLimit) : [];
  const window = minTs <= maxTs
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
    topTargets,
    tail,
  };
}

function formatTailLine(ev) {
  const ts = formatLocalTime(ev.ts);
  const kind = String(ev.k || 'unknown').toUpperCase();
  const durStr = `${ev.dur}ms`;
  if (ev.k === 'loaf') {
    const scripts = Array.isArray(ev.scripts) && ev.scripts.length
      ? ev.scripts
          .map((s) => `${s.src || '?'}:${s.pos ?? -1} ${s.fn || '(anon)'}${s.inv ? ` [${s.inv}]` : ''} (${s.ms || 0}ms${s.fsl ? `, fsl=${s.fsl}ms` : ''})`)
          .join('; ')
      : 'no-scripts';
    const prismStr = typeof ev.prism === 'string' && ev.prism ? ` prism=${ev.prism}` : '';
    return `${ts} [${kind}] ${durStr} block=${ev.block || 0}ms style=${ev.styleMs || 0}ms uiWait=${ev.uiWaitMs || 0}ms${prismStr} | ${scripts}`;
  }
  if (ev.k === 'input') {
    return `${ts} [${kind}] ${durStr} ev=${ev.ev || '?'} delay=${ev.delayMs || 0}ms proc=${ev.procMs || 0}ms paint=${ev.paintMs || 0}ms tgt=${ev.tgt || '-'}`;
  }
  if (ev.k === 'frame-drop') {
    return `${ts} [${kind}] ${durStr} drop=${ev.dropped || 0} @${ev.hzEst || 0}Hz act=${ev.act || '?'} tgt=${ev.tgt || '-'}`;
  }
  if (ev.k === 'cls') {
    return `${ts} [${kind}] ${durStr} score=${ev.score || 0} tgt=${ev.tgt || '-'}`;
  }
  return `${ts} [${kind}] ${durStr}`;
}

function formatTextReport(analysis, meta = {}) {
  const lines = [];
  const fileLabel = meta.file || DEFAULT_FREEZES_FILE;
  lines.push(`Slate (agy-slate) Freeze Report (${fileLabel})`);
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
    const extra = k === 'cls' && st.count ? ` totalScore=${st.totalScore} maxScore=${st.maxScore}` : '';
    lines.push(`  ${k.padEnd(11)} count=${String(st.count).padEnd(5)} p50=${String(st.p50 + 'ms').padEnd(8)} p95=${String(st.p95 + 'ms').padEnd(8)} max=${st.max}ms${extra}`);
  }
  if (analysis.topScripts.length) {
    lines.push('');
    lines.push('Top culprit scripts (LoAF):');
    for (const s of analysis.topScripts) {
      lines.push(`  ${String(s.totalMs + 'ms').padEnd(8)} max=${String(s.maxMs + 'ms').padEnd(7)} fsl=${String(s.totalFslMs + 'ms').padEnd(7)} n=${String(s.count).padEnd(4)} ${s.label}`);
    }
  }
  if (analysis.topTargets.length) {
    lines.push('');
    lines.push('Top affected UI targets:');
    for (const t of analysis.topTargets) {
      const scoreStr = t.kind === 'cls' ? ` maxScore=${t.maxScore}` : '';
      lines.push(`  max=${String(t.maxMs + 'ms').padEnd(8)} avg=${String(t.avgMs + 'ms').padEnd(8)} n=${String(t.count).padEnd(4)} ${t.key}${scoreStr}`);
    }
  }
  if (analysis.tail.length) {
    lines.push('');
    lines.push(`Recent tail (${analysis.tail.length}):`);
    for (const ev of analysis.tail) lines.push(`  ${formatTailLine(ev)}`);
  }
  return lines.join('\n');
}

function clearFreezeFiles(logPath = DEFAULT_FREEZES_FILE) {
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

function parseCliArgs(argv) {
  const opts = {
    file: DEFAULT_FREEZES_FILE,
    since: undefined,
    tail: 20,
    minMs: 0,
    kind: undefined,
    json: false,
    clear: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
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
    else if (arg === '--min-ms' && i + 1 < argv.length) opts.minMs = Number(argv[++i]);
    else if (arg.startsWith('--min-ms=')) opts.minMs = Number(arg.slice(9));
    else if (arg === '--kind' && i + 1 < argv.length) opts.kind = argv[++i];
    else if (arg.startsWith('--kind=')) opts.kind = arg.slice(7);
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }
  if (opts.since !== undefined && parseDurationMs(opts.since) === null) {
    throw new Error(`Invalid --since duration: ${opts.since}`);
  }
  if (!Number.isFinite(opts.tail) || opts.tail < 0) throw new Error(`Invalid --tail value: ${opts.tail}`);
  if (!Number.isFinite(opts.minMs) || opts.minMs < 0) throw new Error(`Invalid --min-ms value: ${opts.minMs}`);
  return opts;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    process.stdout.write(
      'Usage: node tools/check-freezes.cjs [--file <path>] [--since <N[s|m|h|d]>] [--tail <N>] [--min-ms <N>] [--kind <loaf|input|frame-drop|cls>] [--json] [--clear]\n'
    );
    return;
  }
  if (opts.clear) {
    const cleared = clearFreezeFiles(opts.file);
    if (opts.json) process.stdout.write(JSON.stringify(cleared, null, 2) + '\n');
    else process.stdout.write(`Cleared freeze logs: ${cleared.file}\n`);
    return;
  }
  const { file, filesRead, records } = readFreezeFiles(opts.file);
  const analysis = analyzeFreezeRecords(records, opts);
  if (opts.json) {
    process.stdout.write(JSON.stringify({ file, filesRead, ...analysis }, null, 2) + '\n');
  } else {
    process.stdout.write(formatTextReport(analysis, { file, filesRead }) + '\n');
  }
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`Error: ${err && err.message ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  DEFAULT_FREEZES_FILE,
  resolveDefaultFreezesFile,
  parseDurationMs,
  expandRecordEntries,
  readFreezeFiles,
  analyzeFreezeRecords,
  formatTailLine,
  formatTextReport,
  clearFreezeFiles,
  parseCliArgs,
  main,
};
