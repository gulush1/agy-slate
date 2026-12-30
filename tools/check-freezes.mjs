import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function resolveSlateDataDir() {
  const override = process.env.SLATE_V2_DATA_DIR?.trim();
  if (override) return path.resolve(override);
  if (process.platform === 'win32') {
    return path.join(
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
      'agy-slate',
    );
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Caches', 'agy-slate');
  }
  return path.join(
    process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'),
    'agy-slate',
  );
}

export const DEFAULT_FREEZES_FILE = path.join(resolveSlateDataDir(), 'telemetry', 'freezes.jsonl');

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
      const batchHostVer =
        typeof rec.hostVer === 'string' && rec.hostVer ? sanitizeBundleVersion(rec.hostVer) : '';
      for (let j = 0; j < rec.events.length; j += 1) {
        const ev = rec.events[j];
        if (!ev || typeof ev !== 'object') continue;
        const merged = { ...ev };
        if (merged.url === undefined && batchUrl) merged.url = batchUrl;
        if (merged.targetId === undefined && batchTarget) merged.targetId = batchTarget;
        if (merged.hostVer === undefined && batchHostVer) merged.hostVer = batchHostVer;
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

function round1(n) {
  return Math.round(n * 10) / 10;
}

function isSlateScript(src) {
  const lower = String(src || '').toLowerCase();
  return lower.includes('slate-v2') || lower.includes('agy-slate');
}

const HOST_VER_ALLOW_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const HOST_VER_SECRET_RE = /\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|xai-[A-Za-z0-9_-]{8,})\b/;

export function sanitizeBundleVersion(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  if (raw.includes('..') || !HOST_VER_ALLOW_RE.test(raw) || HOST_VER_SECRET_RE.test(raw)) {
    return '';
  }
  return raw;
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
}

function isRegularFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function classifyHostSnippet(snippet, inv = '', fn = '') {
  const text = typeof snippet === 'string' ? snippet : '';
  const invStr = typeof inv === 'string' ? inv : '';
  const fnStr = typeof fn === 'string' ? fn : '';

  if (!text) {
    if (invStr === 'DOMWebSocket.onmessage') return 'StreamWS.onmessage';
    if (invStr === 'MessagePort.onmessage') return 'React.Scheduler';
    if (invStr === 'DOMWindow.onpopstate') return 'Router.popstate';
    return null;
  }

  if (
    text.includes('data-overlay-scrollbar-track') ||
    text.includes('WZc(') ||
    text.includes('PZc(') ||
    text.includes('M4b(') ||
    text.includes('OZc') ||
    text.includes('NZc') ||
    text.includes('UZc') ||
    text.includes('KZc') ||
    text.includes('LZc') ||
    (text.includes('DY(') &&
      (text.includes('pointerover') ||
        text.includes('pointerenter') ||
        text.includes('pointerleave') ||
        text.includes('scrollHeight') ||
        text.includes('TZc')))
  ) {
    const invLower = invStr.toLowerCase();
    if (invLower.includes('pointerover')) return 'OverlayScrollbar.pointerover';
    if (invLower.includes('pointerenter')) return 'OverlayScrollbar.pointerenter';
    if (invLower.includes('pointerleave')) return 'OverlayScrollbar.pointerleave';
    if (invLower.includes('scroll')) return 'OverlayScrollbar.scroll';
    return 'OverlayScrollbar.observer';
  }

  if (
    text.includes('ht.transition=null') ||
    text.includes('dispatchDiscreteEvent') ||
    fnStr.includes('dispatchDiscreteEvent')
  ) {
    return 'React.dispatchDiscreteEvent';
  }

  if (
    invStr.includes('MessagePort') &&
    (text.includes('MessageChannel') ||
      text.includes('isInputPending') ||
      text.includes('postMessage(null)'))
  ) {
    return 'React.Scheduler';
  }

  if (
    invStr.includes('WebSocket') ||
    text.includes('lastInboundAt') ||
    text.includes('activeStreams')
  ) {
    return 'StreamWS.onmessage';
  }

  if (text.includes('startStepIndexByElement') || text.includes('rootMargin:"-48px')) {
    return invStr.includes('IntersectionObserver') ? 'TurnTracker.IO' : 'TurnTracker.scroll';
  }

  if (
    text.includes('innerRadiusPx') ||
    text.includes('itemsVersion') ||
    text.includes('retryDelayMs') ||
    (text.includes('requestAnimationFrame') &&
      text.includes('IntersectionObserver') &&
      text.includes('visibilityState'))
  ) {
    return 'ChatWindowing.rAF';
  }

  if (
    invStr.toLowerCase().includes('onscroll') &&
    text.includes('clientHeight') &&
    text.includes('scrollHeight')
  ) {
    return 'AutoScroll.onscroll';
  }

  if (text.includes('_lexicalHandled')) {
    return 'Lexical.input';
  }

  if (text.includes('pointer-drag-shield') || text.includes('use2dThreshold')) {
    return 'PointerDragReorder';
  }

  if (text.includes('addEventListener("focus"') && text.includes('visibilitychange')) {
    return 'WindowFocusHub';
  }

  if (text.includes('summaries_flush')) {
    return 'SummariesFlush';
  }

  if (invStr.includes('popstate')) {
    return 'Router.popstate';
  }

  return null;
}

function findLatestCachedBundle(cacheDir) {
  if (!fs.existsSync(cacheDir)) return null;
  let entries;
  try {
    entries = fs.readdirSync(cacheDir);
  } catch {
    return null;
  }
  let best = null;
  for (let i = 0; i < entries.length; i += 1) {
    const name = entries[i];
    const m = /^main-([A-Za-z0-9._-]+)\.js$/.exec(name);
    if (!m || !sanitizeBundleVersion(m[1])) continue;
    const full = path.join(cacheDir, name);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      if (!best || st.mtimeMs > best.mtimeMs) {
        best = { ver: m[1], full, mtimeMs: st.mtimeMs };
      }
    } catch {
      void 0;
    }
  }
  if (!best) return null;
  try {
    return { ver: best.ver, text: fs.readFileSync(best.full, 'utf8') };
  } catch {
    return null;
  }
}

export async function resolveHostBundleText(opts = {}) {
  try {
    const logPath = path.resolve(opts.file || DEFAULT_FREEZES_FILE);
    const cacheDir = path.join(path.dirname(logPath), 'host-cache');
    const hostVer = sanitizeBundleVersion(opts.hostVer);

    if (hostVer) {
      const cached = path.join(cacheDir, `main-${hostVer}.js`);
      if (isRegularFile(cached)) {
        return { ver: hostVer, text: fs.readFileSync(cached, 'utf8') };
      }
    }

    try {
      const devToolsPortPath = path.join(
        process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
        'Antigravity',
        'DevToolsActivePort',
      );
      if (isRegularFile(devToolsPortPath)) {
        const firstLine = fs.readFileSync(devToolsPortPath, 'utf8').split(/\r?\n/)[0]?.trim() || '';
        const port = Number(firstLine);
        if (Number.isInteger(port) && port > 0 && port < 65536) {
          const listRes = await fetch(`http://127.0.0.1:${port}/json/list`, {
            signal: AbortSignal.timeout(1500),
          });
          if (listRes.ok) {
            const targets = await listRes.json();
            const target = Array.isArray(targets)
              ? targets.find((t) => {
                  if (
                    !t ||
                    t.type !== 'page' ||
                    !/\bantigravity\b/i.test(t.title || '') ||
                    /launchpad/i.test(t.url || '') ||
                    typeof t.url !== 'string'
                  ) {
                    return false;
                  }
                  try {
                    const u = new URL(t.url);
                    return (u.protocol === 'http:' || u.protocol === 'https:') && isLoopbackHost(u.hostname);
                  } catch {
                    return false;
                  }
                })
              : null;
            if (target) {
              const targetOrigin = new URL(target.url).origin;
              const htmlRes = await fetch(target.url, { signal: AbortSignal.timeout(1500) });
              if (htmlRes.ok) {
                const html = await htmlRes.text();
                const match =
                  /(?:src|href)=["']([^"']*\/main\.js(?:\?v=([A-Za-z0-9._-]+))?[^"']*)["']/i.exec(
                    html,
                  ) || /(?:^|["'/])(main\.js(?:\?v=([A-Za-z0-9._-]+))?)/i.exec(html);
                if (match) {
                  const rawRef = match[1];
                  const matchedVer = sanitizeBundleVersion(match[2]);
                  const liveVer = matchedVer || hostVer || 'latest';
                  const liveCache = path.join(cacheDir, `main-${liveVer}.js`);
                  if (matchedVer && isRegularFile(liveCache)) {
                    return { ver: liveVer, text: fs.readFileSync(liveCache, 'utf8') };
                  }
                  const mainUrl = new URL(rawRef, target.url);
                  if (mainUrl.origin !== targetOrigin) {
                    return findLatestCachedBundle(cacheDir);
                  }
                  const jsRes = await fetch(mainUrl.href, { signal: AbortSignal.timeout(2500) });
                  if (jsRes.ok) {
                    const text = await jsRes.text();
                    try {
                      fs.mkdirSync(cacheDir, { recursive: true });
                      fs.writeFileSync(liveCache, text, 'utf8');
                    } catch {
                      void 0;
                    }
                    return { ver: liveVer, text };
                  }
                }
              }
            }
          }
        }
      }
    } catch {
      void 0;
    }

    return findLatestCachedBundle(cacheDir);
  } catch {
    return null;
  }
}

function buildCompactSnippet(bundleText, pos) {
  const start = Math.max(0, pos - 40);
  const end = Math.min(bundleText.length, pos + 100);
  return bundleText.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, 120);
}

export function annotateAnalysisWithHostBundle(analysis, bundleText) {
  if (!analysis || typeof analysis !== 'object') return analysis;
  const hasBundle = typeof bundleText === 'string' && bundleText.length > 0;
  const lists = [analysis.topScripts, analysis.topHostFsl, analysis.topHostJs];
  const seen = new Set();

  for (let l = 0; l < lists.length; l += 1) {
    const list = lists[l];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i += 1) {
      const s = list[i];
      if (!s || typeof s !== 'object' || seen.has(s)) continue;
      seen.add(s);
      if (isSlateScript(s.src)) continue;
      const pos = Number(s.pos);
      if (hasBundle && s.src === 'main.js' && Number.isFinite(pos) && pos >= 0 && pos < bundleText.length) {
        const slice = bundleText.slice(Math.max(0, pos - 750), pos + 750);
        const subsystem = classifyHostSnippet(slice, s.inv, s.fn) || classifyHostSnippet('', s.inv, s.fn);
        if (subsystem) s.subsystem = subsystem;
        s.snippet = buildCompactSnippet(bundleText, pos);
      } else {
        const subsystem = classifyHostSnippet('', s.inv, s.fn);
        if (subsystem) s.subsystem = subsystem;
      }
    }
  }
  return analysis;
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
  const attributionRaw = {
    slate: { totalMs: 0, fslMs: 0, maxMs: 0, count: 0 },
    hostViaAccel: { totalMs: 0, fslMs: 0, maxMs: 0, count: 0 },
    hostFsl: { totalMs: 0, maxMs: 0, count: 0 },
    hostJs: { totalMs: 0, maxMs: 0, count: 0 },
  };
  const chatClickEvents = [];
  const loafFslEvents = [];
  let latestHostVer = null;

  for (let i = 0; i < filtered.length; i += 1) {
    const ev = filtered[i];
    if (typeof ev.hostVer === 'string' && ev.hostVer) {
      const cleanVer = sanitizeBundleVersion(ev.hostVer);
      if (cleanVer) latestHostVer = cleanVer;
    }
    if (ev.ts > 0) {
      if (ev.ts < minTs) minTs = ev.ts;
      if (ev.ts > maxTs) maxTs = ev.ts;
    }
    if (!byKindBuckets[ev.k]) byKindBuckets[ev.k] = [];
    byKindBuckets[ev.k].push(ev.dur);
    if (ev.k === 'cls') {
      clsScores.push(Number(ev.score) || 0);
    }

    if (
      ev.k === 'input' &&
      String(ev.ev || '').toLowerCase() === 'click' &&
      String(ev.tgt || '').includes('conversation-row-sidebar')
    ) {
      chatClickEvents.push(ev);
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
      let loafFslSum = 0;
      let ownSlateBudgetMs = 0;
      if (typeof ev.slate === 'string' && ev.slate) {
        const loafJobs = parseSlateAttribution(ev.slate);
        for (let j = 0; j < loafJobs.length; j += 1) ownSlateBudgetMs += loafJobs[j].ms;
      }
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
        loafFslSum += fsl;

        const js = Math.max(0, ms - fsl);
        let slateSub = undefined;
        if (isSlateScript(src)) {
          const isWsProxy = inv === 'DOMWebSocket.onmessage';
          const isAnonAccelProxy =
            pos < 0 &&
            (!fn || fn === '(anon)') &&
            (inv === 'FrameRequestCallback' || inv === 'TimerHandler:setTimeout');
          if (isWsProxy) {
            attributionRaw.hostViaAccel.totalMs += ms;
            attributionRaw.hostViaAccel.fslMs += fsl;
            if (ms > attributionRaw.hostViaAccel.maxMs) attributionRaw.hostViaAccel.maxMs = ms;
            attributionRaw.hostViaAccel.count += 1;
            slateSub = 'HostAccel -> StreamWS';
          } else if (isAnonAccelProxy) {
            const ownMs = Math.min(ms, ownSlateBudgetMs);
            ownSlateBudgetMs = Math.max(0, ownSlateBudgetMs - ownMs);
            const ownFsl = Math.min(fsl, ownMs);
            const proxiedMs = ms - ownMs;
            const proxiedFsl = Math.max(0, fsl - ownFsl);
            if (ownMs > 0) {
              attributionRaw.slate.totalMs += ownMs;
              attributionRaw.slate.fslMs += ownFsl;
              if (ownMs > attributionRaw.slate.maxMs) attributionRaw.slate.maxMs = ownMs;
              attributionRaw.slate.count += 1;
            }
            if (proxiedMs > 0) {
              attributionRaw.hostViaAccel.totalMs += proxiedMs;
              attributionRaw.hostViaAccel.fslMs += proxiedFsl;
              if (proxiedMs > attributionRaw.hostViaAccel.maxMs) attributionRaw.hostViaAccel.maxMs = proxiedMs;
              attributionRaw.hostViaAccel.count += 1;
            }
            slateSub = inv === 'TimerHandler:setTimeout' ? 'HostAccel -> StreamWS.bgTm' : 'HostAccel -> StreamWS.rAF / Slate';
          } else {
            attributionRaw.slate.totalMs += ms;
            attributionRaw.slate.fslMs += fsl;
            if (ms > attributionRaw.slate.maxMs) attributionRaw.slate.maxMs = ms;
            attributionRaw.slate.count += 1;
          }
        } else {
          attributionRaw.hostFsl.totalMs += fsl;
          if (fsl > 0) attributionRaw.hostFsl.count += 1;
          if (fsl > attributionRaw.hostFsl.maxMs) attributionRaw.hostFsl.maxMs = fsl;
          attributionRaw.hostJs.totalMs += js;
          if (js > 0) attributionRaw.hostJs.count += 1;
          if (js > attributionRaw.hostJs.maxMs) attributionRaw.hostJs.maxMs = js;
        }

        let cur = scriptMap.get(label);
        if (!cur) {
          cur = {
            label,
            src,
            pos,
            fn,
            inv,
            ...(slateSub ? { subsystem: slateSub } : {}),
            count: 0,
            totalMs: 0,
            maxMs: 0,
            totalFslMs: 0,
            totalJsMs: 0,
            totalBlockMs: 0,
          };
          scriptMap.set(label, cur);
        }
        cur.count += 1;
        cur.totalMs += ms;
        if (ms > cur.maxMs) cur.maxMs = ms;
        cur.totalFslMs += fsl;
        cur.totalJsMs += js;
        cur.totalBlockMs += block;
      }
      if (loafFslSum > 0) {
        loafFslEvents.push({ ts: ev.ts, fslSum: loafFslSum });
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

  if (!latestHostVer && Array.isArray(records)) {
    for (let i = records.length - 1; i >= 0; i -= 1) {
      const rec = records[i];
      if (rec && typeof rec.hostVer === 'string' && rec.hostVer) {
        const cleanVer = sanitizeBundleVersion(rec.hostVer);
        if (cleanVer) {
          latestHostVer = cleanVer;
          break;
        }
      }
    }
  }

  let lo = 0;
  let hi = 0;
  let runningFsl = 0;
  let sumCorrelatedFsl = 0;
  let sumProcMs = 0;
  let sumPaintMs = 0;
  const clickDurs = [];
  for (let i = 0; i < chatClickEvents.length; i += 1) {
    const c = chatClickEvents[i];
    const winStart = c.ts - 50;
    const winEnd = c.ts + 800;
    while (hi < loafFslEvents.length && loafFslEvents[hi].ts <= winEnd) {
      runningFsl += loafFslEvents[hi].fslSum;
      hi += 1;
    }
    while (lo < hi && loafFslEvents[lo].ts < winStart) {
      runningFsl -= loafFslEvents[lo].fslSum;
      lo += 1;
    }
    clickDurs.push(c.dur);
    sumProcMs += Math.max(0, Number(c.procMs) || 0);
    sumPaintMs += Math.max(0, Number(c.paintMs) || 0);
    sumCorrelatedFsl += Math.max(0, runningFsl);
  }
  const chatClickStats = computeStats(clickDurs);
  const chatSwitches =
    chatClickStats.count > 0
      ? {
          ...chatClickStats,
          avgProcMs: round1(sumProcMs / chatClickStats.count),
          avgPaintMs: round1(sumPaintMs / chatClickStats.count),
          avgCorrelatedFslMs: round1(sumCorrelatedFsl / chatClickStats.count),
        }
      : {
          count: 0,
          p50: 0,
          p95: 0,
          max: 0,
          avgProcMs: 0,
          avgPaintMs: 0,
          avgCorrelatedFslMs: 0,
        };

  const attribution = {
    slate: {
      totalMs: round1(attributionRaw.slate.totalMs),
      fslMs: round1(attributionRaw.slate.fslMs),
      maxMs: round1(attributionRaw.slate.maxMs),
      count: attributionRaw.slate.count,
    },
    hostViaAccel: {
      totalMs: round1(attributionRaw.hostViaAccel.totalMs),
      fslMs: round1(attributionRaw.hostViaAccel.fslMs),
      maxMs: round1(attributionRaw.hostViaAccel.maxMs),
      count: attributionRaw.hostViaAccel.count,
    },
    hostFsl: {
      totalMs: round1(attributionRaw.hostFsl.totalMs),
      maxMs: round1(attributionRaw.hostFsl.maxMs),
      count: attributionRaw.hostFsl.count,
    },
    hostJs: {
      totalMs: round1(attributionRaw.hostJs.totalMs),
      maxMs: round1(attributionRaw.hostJs.maxMs),
      count: attributionRaw.hostJs.count,
    },
  };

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

  const allScripts = Array.from(scriptMap.values()).map((s) => ({
    ...s,
    totalJsMs: Math.round(s.totalJsMs * 10) / 10,
  }));

  const topScripts = allScripts
    .slice()
    .sort((a, b) => b.totalMs - a.totalMs || b.maxMs - a.maxMs || b.count - a.count)
    .slice(0, 10);

  const hostScripts = allScripts.filter((s) => !isSlateScript(s.src));
  const topHostFsl = hostScripts
    .filter((s) => s.totalFslMs > 0)
    .sort((a, b) => b.totalFslMs - a.totalFslMs || b.maxMs - a.maxMs || b.count - a.count)
    .slice(0, 10);
  const topHostJs = hostScripts
    .filter((s) => s.totalJsMs > 0)
    .sort((a, b) => b.totalJsMs - a.totalJsMs || b.maxMs - a.maxMs || b.count - a.count)
    .slice(0, 10);

  const topSlateJobs = Array.from(slateJobMap.values())
    .map((j) => ({
      ...j,
      totalMs: round1(j.totalMs),
      maxMs: round1(j.maxMs),
      avgMs: round1(j.totalMs / Math.max(1, j.count)),
    }))
    .sort((a, b) => b.totalMs - a.totalMs || b.maxMs - a.maxMs || b.count - a.count)
    .slice(0, 10);

  const topTargets = Array.from(targetMap.values())
    .map((t) => ({
      ...t,
      totalMs: round1(t.totalMs),
      maxMs: round1(t.maxMs),
      avgMs: round1(t.totalMs / Math.max(1, t.count)),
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
    latestHostVer,
    attribution,
    chatSwitches,
    byKind,
    topScripts,
    topHostFsl,
    topHostJs,
    topSlateJobs,
    topTargets,
    tail,
  };
}

export function formatTailLine(ev) {
  const ts = formatLocalTime(ev.ts);
  const kind = String(ev.k || 'unknown').toUpperCase();
  const durStr = `${ev.dur}ms`;
  const viewSuffix = typeof ev.view === 'string' && ev.view ? ` view=${ev.view}` : '';
  const actSuffix = typeof ev.act === 'string' && ev.act ? ` act=${ev.act}` : '';
  const tgtSuffix = typeof ev.tgt === 'string' && ev.tgt ? ` tgt=${ev.tgt}` : '';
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
    return `${ts} [${kind}] ${durStr} block=${ev.block || 0}ms style=${ev.styleMs || 0}ms uiWait=${ev.uiWaitMs || 0}ms${viewSuffix}${actSuffix}${tgtSuffix}${streamSuffix}${slateSuffix} | ${scripts}`;
  }
  if (ev.k === 'longtask') {
    return `${ts} [${kind}] ${durStr} block=${ev.block || 0}ms${viewSuffix}${actSuffix}${tgtSuffix}${streamSuffix}${slateSuffix}`;
  }
  if (ev.k === 'input') {
    return `${ts} [${kind}] ${durStr} ev=${ev.ev || '?'} delay=${ev.delayMs || 0}ms proc=${ev.procMs || 0}ms paint=${ev.paintMs || 0}ms tgt=${ev.tgt || '-'}${viewSuffix}${streamSuffix}${slateSuffix}`;
  }
  if (ev.k === 'frame-drop') {
    return `${ts} [${kind}] ${durStr} drop=${ev.dropped || 0} @${ev.hzEst || 0}Hz act=${ev.act || '?'} tgt=${ev.tgt || '-'}${viewSuffix}${streamSuffix}${slateSuffix}`;
  }
  if (ev.k === 'cls') {
    return `${ts} [${kind}] ${durStr} score=${ev.score || 0} tgt=${ev.tgt || '-'}${viewSuffix}`;
  }
  return `${ts} [${kind}] ${durStr}${viewSuffix}${slateSuffix}`;
}

export function formatFreezeReport(analysis, meta = {}) {
  const lines = [];
  const fileLabel = meta.file || DEFAULT_FREEZES_FILE;
  const hostMode = Boolean(meta.hostMode);
  lines.push(`Slate v2 Freeze Report (${fileLabel})`);
  if (analysis.total === 0) {
    lines.push(`Total events: 0 (raw=${analysis.rawTotal})`);
    return lines.join('\n');
  }
  const winSpanSec = analysis.window ? Math.round(analysis.window.spanMs / 1000) : 0;
  const winStr = analysis.window
    ? `${formatLocalTime(analysis.window.startTs)} .. ${formatLocalTime(analysis.window.endTs)} (${winSpanSec}s)`
    : 'n/a';
  const hostVerPart = analysis.latestHostVer ? ` | hostVer=${analysis.latestHostVer}` : '';
  lines.push(`Total events: ${analysis.total} (raw=${analysis.rawTotal}) | Window: ${winStr}${hostVerPart}`);
  if (meta.hostBundleMismatch && meta.hostBundleMismatch.expected && meta.hostBundleMismatch.found) {
    lines.push(
      `Host bundle mismatch: logs=${meta.hostBundleMismatch.expected}, cache=${meta.hostBundleMismatch.found} (skipped offset resolution)`,
    );
  }

  if (analysis.attribution) {
    const a = analysis.attribution;
    const accelMs = a.hostViaAccel ? a.hostViaAccel.totalMs : 0;
    const totalAttr = a.slate.totalMs + accelMs + a.hostFsl.totalMs + a.hostJs.totalMs;
    const pct = (ms) => (totalAttr > 0 ? Math.round((ms / totalAttr) * 100) : 0);
    const accelPart = accelMs > 0 ? ` | Host via Accel ${round1(accelMs)}ms (${pct(accelMs)}%)` : '';
    lines.push(
      `Attribution: Slate v2 ${round1(a.slate.totalMs)}ms (${pct(a.slate.totalMs)}%)${accelPart} | Host FSL/Layout ${round1(a.hostFsl.totalMs)}ms (${pct(a.hostFsl.totalMs)}%) | Host Pure JS ${round1(a.hostJs.totalMs)}ms (${pct(a.hostJs.totalMs)}%)`,
    );
  }

  if (analysis.chatSwitches && analysis.chatSwitches.count > 0) {
    const cs = analysis.chatSwitches;
    lines.push(
      `Chat Switches: n=${cs.count} p50=${cs.p50}ms p95=${cs.p95}ms max=${cs.max}ms proc=${cs.avgProcMs}ms paint=${cs.avgPaintMs}ms fsl=${cs.avgCorrelatedFslMs}ms`,
    );
  }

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

  if (hostMode) {
    if (Array.isArray(analysis.topHostFsl) && analysis.topHostFsl.length > 0) {
      lines.push('');
      lines.push('Top Host FSL Hotspots (fixable via perf-guard):');
      for (let i = 0; i < analysis.topHostFsl.length; i += 1) {
        const s = analysis.topHostFsl[i];
        const sub = s.subsystem ? ` {${s.subsystem}}` : '';
        lines.push(
          `  fsl=${String(`${s.totalFslMs}ms`).padEnd(7)} total=${String(`${s.totalMs}ms`).padEnd(7)} max=${String(`${s.maxMs}ms`).padEnd(7)} n=${String(s.count).padEnd(4)} ${s.label}${sub}`,
        );
        if (!s.subsystem && s.snippet) {
          lines.push(`      snippet: ${s.snippet}`);
        }
      }
    }
    if (Array.isArray(analysis.topHostJs) && analysis.topHostJs.length > 0) {
      lines.push('');
      lines.push('Top Host Pure JS Hotspots:');
      for (let i = 0; i < analysis.topHostJs.length; i += 1) {
        const s = analysis.topHostJs[i];
        const sub = s.subsystem ? ` {${s.subsystem}}` : '';
        lines.push(
          `  js=${String(`${s.totalJsMs}ms`).padEnd(7)} total=${String(`${s.totalMs}ms`).padEnd(7)} max=${String(`${s.maxMs}ms`).padEnd(7)} n=${String(s.count).padEnd(4)} ${s.label}${sub}`,
        );
        if (!s.subsystem && s.snippet) {
          lines.push(`      snippet: ${s.snippet}`);
        }
      }
    }
  } else if (analysis.topScripts.length > 0) {
    lines.push('');
    lines.push('Top Scripts (LoAF):');
    for (let i = 0; i < analysis.topScripts.length; i += 1) {
      const s = analysis.topScripts[i];
      const sub = s.subsystem ? ` {${s.subsystem}}` : '';
      lines.push(
        `  ${String(`${s.totalMs}ms`).padEnd(8)} max=${String(`${s.maxMs}ms`).padEnd(7)} fsl=${String(`${s.totalFslMs}ms`).padEnd(7)} n=${String(s.count).padEnd(4)} ${s.label}${sub}`,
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
    host: false,
    noResolve: false,
    json: false,
    clear: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--host') opts.host = true;
    else if (arg === '--no-resolve') opts.noResolve = true;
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

export async function main(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    process.stdout.write(
      'Usage: node tools/check-freezes.mjs [--file <path>] [--since 10m|1h|24h] [--min <ms>] [--kind loaf,input,frame-drop,cls] [--tail <n>] [--host] [--no-resolve] [--json] [--clear]\n',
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
  const hasMainScript =
    analysis.total > 0 &&
    [analysis.topScripts, analysis.topHostFsl, analysis.topHostJs].some(
      (list) => Array.isArray(list) && list.some((s) => s && s.src === 'main.js' && s.pos >= 0),
    );
  let resolved = null;
  if (!opts.noResolve && hasMainScript) {
    resolved = await resolveHostBundleText({ file, hostVer: analysis.latestHostVer });
  }
  const hostBundleVer = resolved ? resolved.ver : null;
  const hostBundleMismatch =
    analysis.latestHostVer && resolved && resolved.ver && resolved.ver !== analysis.latestHostVer
      ? { expected: analysis.latestHostVer, found: resolved.ver }
      : null;
  annotateAnalysisWithHostBundle(analysis, hostBundleMismatch || !resolved ? null : resolved.text);
  if (opts.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          file,
          filesRead,
          hostBundleVer,
          ...(hostBundleMismatch ? { hostBundleMismatch } : {}),
          ...analysis,
        },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(
      `${formatFreezeReport(analysis, {
        file,
        filesRead,
        hostMode: opts.host,
        hostBundleVer,
        hostBundleMismatch,
      })}\n`,
    );
  }
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
