import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  analyzeFreezeRecords,
  annotateAnalysisWithHostBundle,
  classifyHostSnippet,
  formatFreezeReport,
  formatTailLine,
  parseCliArgs,
  parseDurationMs,
  readFreezeFiles,
  resolveHostBundleText,
  sanitizeBundleVersion,
} from '../tools/check-freezes.mjs';
import { loadTs } from './_load-ts.mjs';

const { createFreezeLogWriter } = await loadTs('src/daemon/freeze-log.ts');
const { createDomScheduler } = await loadTs('src/core/scheduler.ts');
const { createBridgeClient } = await loadTs('src/core/bridge-client.ts');
const { createFreezeRecorder } = await loadTs('src/core/freeze-recorder.ts');
const { BRIDGE_BINDING, BRIDGE_RESOLVE_FN } = await loadTs('src/shared/protocol.ts');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'slate-v2-freeze-test-'));
}

describe('freeze-log writer (daemon)', () => {
  it('writes validated JSONL batches, caps string lengths/batches, drops invalid events, and redacts secrets', async () => {
    const tmp = makeTempDir();
    try {
      const writer = createFreezeLogWriter(tmp);
      assert.equal(writer.getLogPath(), path.join(tmp, 'telemetry', 'freezes.jsonl'));

      const secretBearer = 'Bearer sk_live_super_secret_token_123456789';
      const secretHeader = 'x-memory-token=mem_secret_987654321';
      const longTgt = `div#box-${'a'.repeat(140)}`;

      const oversizedEvents = [];
      oversizedEvents.push({ k: 'invalid-kind', ts: 1000, dur: 50 });
      oversizedEvents.push({ k: 'loaf', ts: Number.NaN, dur: 50 });
      oversizedEvents.push({ k: 'loaf', ts: 1000, dur: -5 });
      oversizedEvents.push(null);

      for (let i = 0; i < 40; i += 1) {
        oversizedEvents.push({
          k: i === 0 ? 'loaf' : 'frame-drop',
          ts: 1_700_000_000_000 + i * 10,
          dur: 55 + i,
          block: i === 0 ? 40 : undefined,
          tgt: i === 0 ? `${secretHeader} ${longTgt}` : 'div[autoscroll-viewport]',
          slate: i === 0 ? `exec-viz:scan:14ms,${secretBearer}:4ms` : undefined,
          scripts:
            i === 0
              ? [
                  {
                    fn: 'renderChat',
                    inv: `http://127.0.0.1:4123/app.js?token=url_query_secret_555 ${secretBearer}`,
                    invType: 'event-listener',
                    src: 'workbench.desktop.main.js',
                    pos: 4120,
                    ms: 48,
                    fsl: 12,
                  },
                ]
              : undefined,
        });
      }

      await writer.enqueue(
        {
          v: 2,
          url: '/c/123?token=top_secret_query_token',
          events: oversizedEvents,
        },
        { targetId: 'target-1' },
      );

      await writer.enqueue({ v: 2, url: '/empty', events: [{ k: 'bad', ts: -1, dur: -1 }] }, { targetId: 't2' });

      const raw = fs.readFileSync(writer.getLogPath(), 'utf8');
      assert.equal(raw.includes('sk_live_super_secret_token_123456789'), false);
      assert.equal(raw.includes('mem_secret_987654321'), false);
      assert.equal(raw.includes('url_query_secret_555'), false);
      assert.equal(raw.includes('top_secret_query_token'), false);
      assert.equal(raw.includes('[REDACTED]'), true);

      const lines = raw.trim().split('\n');
      assert.equal(lines.length, 1);
      const parsed = JSON.parse(lines[0]);
      assert.equal(parsed.v, 2);
      assert.equal(parsed.targetId, 'target-1');
      assert.equal(parsed.events.length, 32);
      assert.ok(parsed.events[0].tgt.length <= 80);
      assert.equal(parsed.events[0].scripts.length, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('rotates freezes.jsonl to freezes.jsonl.1 when exceeding maxBytes', async () => {
    const tmp = makeTempDir();
    try {
      const logPath = path.join(tmp, 'freezes.jsonl');
      const writer = createFreezeLogWriter(tmp, { logPath, maxBytes: 260 });

      await writer.enqueue(
        {
          v: 2,
          url: '/c/first',
          events: [{ k: 'input', ts: 1_700_000_000_100, dur: 42, delayMs: 20, procMs: 14, paintMs: 8, ev: 'keydown', tgt: 'div[agent-input-box]' }],
        },
        { targetId: 't-first' },
      );

      assert.equal(fs.existsSync(logPath), true);
      assert.equal(fs.existsSync(`${logPath}.1`), false);

      await writer.enqueue(
        {
          v: 2,
          url: '/c/second',
          events: [{ k: 'loaf', ts: 1_700_000_000_500, dur: 96, block: 46, styleMs: 15, uiWaitMs: 12, slate: 'exec-viz:scan:18ms' }],
        },
        { targetId: 't-second' },
      );

      assert.equal(fs.existsSync(logPath), true);
      assert.equal(fs.existsSync(`${logPath}.1`), true);

      const rotatedObj = JSON.parse(fs.readFileSync(`${logPath}.1`, 'utf8').trim());
      const activeObj = JSON.parse(fs.readFileSync(logPath, 'utf8').trim());
      assert.equal(rotatedObj.url, '/c/first');
      assert.equal(activeObj.url, '/c/second');

      const combined = readFreezeFiles(logPath);
      assert.equal(combined.filesRead.length, 2);
      const analysis = analyzeFreezeRecords(combined.records);
      assert.equal(analysis.total, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('preserves valid view and hostVer and drops invalid view values', async () => {
    const tmp = makeTempDir();
    try {
      const writer = createFreezeLogWriter(tmp);
      await writer.enqueue(
        {
          v: 2,
          url: '/c/view-test',
          hostVer: 'ab5ba791',
          events: [
            { k: 'loaf', ts: 1_700_000_000_100, dur: 64, view: 'chat', act: 'click', tgt: 'div[conversation-row-sidebar]' },
            { k: 'input', ts: 1_700_000_000_200, dur: 40, view: 'home', ev: 'click' },
            { k: 'longtask', ts: 1_700_000_000_300, dur: 55, view: 'other' },
            { k: 'input', ts: 1_700_000_000_400, dur: 42, view: 'settings-invalid', ev: 'click' },
          ],
        },
        { targetId: 't-view' },
      );

      const line = fs.readFileSync(writer.getLogPath(), 'utf8').trim();
      const parsed = JSON.parse(line);
      assert.equal(parsed.hostVer, 'ab5ba791');
      assert.equal(parsed.events[0].view, 'chat');
      assert.equal(parsed.events[0].act, 'click');
      assert.equal(parsed.events[0].tgt, 'div[conversation-row-sidebar]');
      assert.equal(parsed.events[1].view, 'home');
      assert.equal(parsed.events[2].view, 'other');
      assert.equal(parsed.events[3].view, undefined);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('enforces strict hostVer allowlist in freeze-log and rejects traversal, spaces, secrets, and >32 chars', async () => {
    const tmp = makeTempDir();
    try {
      const writer = createFreezeLogWriter(tmp);
      const invalidVersions = ['../x', 'a/b', 'has space', ' ab5ba791 ', 'sk-secret123456', 'a'.repeat(33)];
      for (const hostVer of invalidVersions) {
        await writer.enqueue(
          {
            v: 2,
            url: '/c/hostver-bad',
            hostVer,
            events: [{ k: 'longtask', ts: 1_700_000_000_100, dur: 60 }],
          },
          { targetId: 't-ver' },
        );
      }
      await writer.enqueue(
        {
          v: 2,
          url: '/c/hostver-ok',
          hostVer: 'a'.repeat(32),
          events: [{ k: 'longtask', ts: 1_700_000_000_200, dur: 60 }],
        },
        { targetId: 't-ver' },
      );

      const lines = fs.readFileSync(writer.getLogPath(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      assert.equal(lines.length, invalidVersions.length + 1);
      for (let i = 0; i < invalidVersions.length; i += 1) {
        assert.equal(lines[i].hostVer, undefined, `expected rejected hostVer: ${invalidVersions[i]}`);
      }
      assert.equal(lines[invalidVersions.length].hostVer, 'a'.repeat(32));

      for (const hostVer of invalidVersions) {
        assert.equal(sanitizeBundleVersion(hostVer), '', `expected rejected sanitizeBundleVersion: ${hostVer}`);
      }
      assert.equal(sanitizeBundleVersion('ab5ba791'), 'ab5ba791');
      assert.equal(sanitizeBundleVersion('1.2.3-rc_1'), '1.2.3-rc_1');
      assert.equal(sanitizeBundleVersion('a'.repeat(32)), 'a'.repeat(32));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('tools/check-freezes.mjs CLI & analyzer', () => {
  it('parses duration strings accurately', () => {
    assert.equal(parseDurationMs('250'), 250);
    assert.equal(parseDurationMs('250ms'), 250);
    assert.equal(parseDurationMs('10s'), 10_000);
    assert.equal(parseDurationMs('10m'), 600_000);
    assert.equal(parseDurationMs('1.5h'), 5_400_000);
    assert.equal(parseDurationMs('1d'), 86_400_000);
    assert.equal(parseDurationMs(500), 500);
    assert.equal(parseDurationMs('bad'), null);
    assert.equal(parseDurationMs(''), null);
  });

  it('aggregates LoAF scripts, Slate v2 job attribution, frame-drop/input/cls stats, and filters by --since/--min/--kind', () => {
    const baseNow = 1_700_001_000_000;
    const records = [
      {
        v: 2,
        url: '/c/alpha',
        events: [
          {
            k: 'loaf',
            ts: baseNow - 120_000,
            dur: 140,
            block: 90,
            styleMs: 28,
            uiWaitMs: 18,
            streaming: true,
            slate: 'exec-viz:scan:22ms,perf-guard:unfold:8ms',
            scripts: [
              { src: 'workbench.js', pos: 120, fn: 'reconcile', inv: 'TimerHandler:setTimeout', invType: 'classic-script', ms: 85, fsl: 24 },
              { src: 'runtime.js', pos: 44, fn: 'flush', inv: 'FrameRequestCallback', invType: 'user-callback', ms: 30, fsl: 4 },
            ],
          },
          {
            k: 'loaf',
            ts: baseNow - 60_000,
            dur: 80,
            block: 30,
            styleMs: 12,
            uiWaitMs: 0,
            slate: 'exec-viz:scan:14ms,scheduler:mutations:6ms',
            scripts: [
              { src: 'workbench.js', pos: 120, fn: 'reconcile', inv: 'TimerHandler:setTimeout', invType: 'classic-script', ms: 55, fsl: 10 },
            ],
          },
          {
            k: 'frame-drop',
            ts: baseNow - 45_000,
            dur: 28.4,
            dropped: 7,
            hzEst: 300,
            act: 'wheel',
            tgt: 'div[autoscroll-viewport]',
            slate: 'perf-guard:unfold:5ms',
          },
          {
            k: 'input',
            ts: baseNow - 30_000,
            dur: 46,
            delayMs: 22,
            procMs: 16,
            paintMs: 8,
            ev: 'keydown',
            tgt: 'div[lexical-editor]',
          },
          {
            k: 'cls',
            ts: baseNow - 15_000,
            dur: 0,
            score: 0.0425,
            tgt: 'div.message-card[@conversation-view]',
          },
          {
            k: 'loaf',
            ts: baseNow - 7_200_000,
            dur: 300,
            block: 250,
            slate: 'old:job:99ms',
          },
        ],
      },
    ];

    const recent = analyzeFreezeRecords(records, { now: baseNow, since: '10m', tail: 10 });
    assert.equal(recent.rawTotal, 6);
    assert.equal(recent.total, 5);
    assert.equal(recent.byKind.loaf.count, 2);
    assert.equal(recent.byKind.loaf.max, 140);
    assert.equal(recent.byKind['frame-drop'].count, 1);
    assert.equal(recent.byKind.input.count, 1);
    assert.equal(recent.byKind.cls.count, 1);
    assert.equal(recent.byKind.cls.totalScore, 0.0425);
    assert.equal(recent.byKind.cls.maxScore, 0.0425);

    assert.equal(recent.topScripts[0].src, 'workbench.js');
    assert.equal(recent.topScripts[0].count, 2);
    assert.equal(recent.topScripts[0].totalMs, 140);
    assert.equal(recent.topScripts[0].totalFslMs, 34);

    assert.equal(recent.topSlateJobs[0].id, 'exec-viz:scan');
    assert.equal(recent.topSlateJobs[0].count, 2);
    assert.equal(recent.topSlateJobs[0].totalMs, 36);
    assert.equal(recent.topSlateJobs[1].id, 'perf-guard:unfold');
    assert.equal(recent.topSlateJobs[1].totalMs, 13);

    assert.ok(recent.topTargets.some((t) => t.key === 'div[lexical-editor] (keydown)'));
    assert.ok(recent.topTargets.some((t) => t.key === 'div[autoscroll-viewport] (wheel)'));

    const reportText = formatFreezeReport(recent, { file: 'test.jsonl' });
    assert.ok(reportText.includes('Top Scripts (LoAF):'));
    assert.ok(reportText.includes('Top Slate v2 Jobs:'));
    assert.ok(reportText.includes('exec-viz:scan'));
    assert.ok(reportText.includes('Top Targets:'));
    assert.ok(reportText.includes('Recent tail (5):'));

    const filteredMinKind = analyzeFreezeRecords(records, {
      now: baseNow,
      since: '10m',
      min: 40,
      kind: 'loaf,input',
    });
    assert.equal(filteredMinKind.total, 3);
    assert.equal(filteredMinKind.byKind['frame-drop'].count, 0);
    assert.equal(filteredMinKind.byKind.cls.count, 0);

    const parsedCli = parseCliArgs(['--since', '1h', '--min', '30', '--kind', 'loaf,cls', '--tail', '5', '--json']);
    assert.equal(parsedCli.since, '1h');
    assert.equal(parsedCli.min, 30);
    assert.equal(parsedCli.kind, 'loaf,cls');
    assert.equal(parsedCli.tail, 5);
    assert.equal(parsedCli.json, true);
  });

  it('handles missing and empty freeze log files gracefully', () => {
    const tmp = makeTempDir();
    try {
      const missingPath = path.join(tmp, 'nonexistent', 'freezes.jsonl');
      const missing = readFreezeFiles(missingPath);
      assert.deepEqual(missing.filesRead, []);
      assert.deepEqual(missing.records, []);
      const missingAnalysis = analyzeFreezeRecords(missing.records);
      assert.equal(missingAnalysis.total, 0);
      assert.equal(missingAnalysis.window, null);
      assert.ok(formatFreezeReport(missingAnalysis, { file: missingPath }).includes('Total events: 0'));

      const emptyPath = path.join(tmp, 'empty.jsonl');
      fs.writeFileSync(emptyPath, '\n  \n{corrupt-json\n', 'utf8');
      const emptyRead = readFreezeFiles(emptyPath);
      assert.equal(emptyRead.filesRead.length, 1);
      assert.deepEqual(emptyRead.records, []);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('computes 3-bucket attribution, chat-switch latency with O(N) correlated FSL, latestHostVer, and --host/--no-resolve formatting', () => {
    const base = 1_700_005_000_000;
    const records = [
      {
        v: 2,
        hostVer: 'old001',
        url: '/c/one',
        events: [
          {
            k: 'loaf',
            ts: base + 100,
            dur: 120,
            block: 70,
            view: 'chat',
            act: 'click',
            tgt: 'div[conversation-row-sidebar]',
            scripts: [
              { src: 'main.js', pos: 100, fn: 'a', inv: 'DIV.onpointerover', ms: 60, fsl: 40 },
              { src: 'slate-v2-runtime.js', pos: 20, fn: 'tick', inv: 'FrameRequestCallback', ms: 25, fsl: 5 },
            ],
          },
          {
            k: 'input',
            ts: base + 80,
            dur: 90,
            delayMs: 10,
            procMs: 50,
            paintMs: 30,
            ev: 'click',
            view: 'chat',
            tgt: 'div[conversation-row-sidebar]',
          },
          {
            k: 'loaf',
            ts: base + 950,
            dur: 110,
            block: 60,
            scripts: [
              { src: 'main.js', pos: 1100, fn: 'outside', inv: 'DOMWindow.onpopstate', ms: 50, fsl: 30 },
            ],
          },
        ],
      },
      {
        v: 2,
        hostVer: 'ab5ba791',
        url: '/',
        events: [
          {
            k: 'input',
            ts: base + 2000,
            dur: 150,
            delayMs: 20,
            procMs: 80,
            paintMs: 50,
            ev: 'click',
            view: 'home',
            tgt: 'div[conversation-row-sidebar]',
          },
          {
            k: 'loaf',
            ts: base + 2200,
            dur: 100,
            block: 50,
            view: 'home',
            scripts: [
              { src: 'main.js', pos: 2100, fn: 'b', inv: 'DOMWebSocket.onmessage', ms: 80, fsl: 20 },
              { src: 'main.js', pos: 3100, fn: 'c', inv: 'DIV.onclick', ms: 40, fsl: 0 },
            ],
          },
          {
            k: 'loaf',
            ts: base + 2500,
            dur: 75,
            block: 25,
            scripts: [
              { src: 'main.js', pos: 4100, fn: 'd', inv: 'MessagePort.onmessage', ms: 30, fsl: 10 },
            ],
          },
          {
            k: 'input',
            ts: base + 2600,
            dur: 40,
            delayMs: 10,
            procMs: 20,
            paintMs: 10,
            ev: 'click',
            tgt: 'button[send-btn]',
          },
        ],
      },
    ];

    const analysis = analyzeFreezeRecords(records, { now: base + 5000, tail: 10 });
    assert.equal(analysis.latestHostVer, 'ab5ba791');

    assert.deepEqual(analysis.attribution.slate, { totalMs: 25, fslMs: 5, maxMs: 25, count: 1 });
    assert.deepEqual(analysis.attribution.hostFsl, { totalMs: 100, maxMs: 40, count: 4 });
    assert.deepEqual(analysis.attribution.hostJs, { totalMs: 160, maxMs: 60, count: 5 });

    assert.equal(analysis.topHostFsl.length, 4);
    assert.equal(analysis.topHostFsl[0].pos, 100);
    assert.equal(analysis.topHostFsl[0].totalFslMs, 40);
    assert.equal(analysis.topHostFsl[0].totalJsMs, 20);
    assert.ok(analysis.topHostFsl.every((s) => !s.src.includes('slate-v2')));

    assert.equal(analysis.topHostJs[0].pos, 2100);
    assert.equal(analysis.topHostJs[0].totalJsMs, 60);
    assert.ok(analysis.topHostJs.every((s) => s.totalJsMs > 0 && !s.src.includes('slate-v2')));

    // Click 1 at base+80 matches loaf at base+100 (fsl=45, NOT base+950 which is +870ms away).
    // Click 2 at base+2000 matches loaves at base+2200 (fsl=20) and base+2500 (fsl=10) => fsl=30.
    // Avg correlated FSL = (45 + 30) / 2 = 37.5.
    assert.deepEqual(analysis.chatSwitches, {
      count: 2,
      p50: 90,
      p95: 150,
      max: 150,
      avgProcMs: 65,
      avgPaintMs: 40,
      avgCorrelatedFslMs: 37.5,
    });

    const mkChunk = (marker, len = 1000) => marker.padEnd(len, ' ');
    const patchedBundle =
      ' '.repeat(100) +
      mkChunk('WZc(el)') +
      mkChunk('/*router*/') +
      mkChunk('const ws={lastInboundAt:1}') +
      mkChunk('mysteryHostCall(1,2,3)') +
      mkChunk('new MessageChannel().port1.postMessage(null)');

    annotateAnalysisWithHostBundle(analysis, patchedBundle);
    assert.equal(analysis.topHostFsl.find((s) => s.pos === 100).subsystem, 'OverlayScrollbar.pointerover');
    assert.equal(analysis.topHostFsl.find((s) => s.pos === 1100).subsystem, 'Router.popstate');
    assert.equal(analysis.topHostFsl.find((s) => s.pos === 2100).subsystem, 'StreamWS.onmessage');
    assert.equal(analysis.topHostFsl.find((s) => s.pos === 4100).subsystem, 'React.Scheduler');
    const unclassified = analysis.topHostJs.find((s) => s.pos === 3100);
    assert.equal(unclassified.subsystem, undefined);
    assert.ok(unclassified.snippet.includes('mysteryHostCall'));

    const hostReport = formatFreezeReport(analysis, { file: 'host.jsonl', hostMode: true });
    assert.ok(hostReport.includes('hostVer=ab5ba791'));
    assert.ok(hostReport.includes('Attribution: Slate v2 25ms'));
    assert.ok(hostReport.includes('Chat Switches: n=2 p50=90ms p95=150ms max=150ms proc=65ms paint=40ms fsl=37.5ms'));
    assert.ok(hostReport.includes('Top Host FSL Hotspots (fixable via perf-guard):'));
    assert.ok(hostReport.includes('{OverlayScrollbar.pointerover}'));
    assert.ok(hostReport.includes('Top Host Pure JS Hotspots:'));
    assert.ok(hostReport.includes('snippet: '));
    assert.equal(hostReport.includes('Top Slate v2 Jobs:'), false);

    const normalReport = formatFreezeReport(analysis, { file: 'normal.jsonl' });
    assert.ok(normalReport.includes('Top Scripts (LoAF):'));
    assert.ok(normalReport.includes('{OverlayScrollbar.pointerover}'));

    const tailLine = formatTailLine(records[0].events[0]);
    assert.ok(tailLine.includes('view=chat'));
    assert.ok(tailLine.includes('act=click'));
    assert.ok(tailLine.includes('tgt=div[conversation-row-sidebar]'));

    const parsedFlags = parseCliArgs(['--host', '--no-resolve', '--tail', '3']);
    assert.equal(parsedFlags.host, true);
    assert.equal(parsedFlags.noResolve, true);
    assert.equal(parsedFlags.tail, 3);
  });

  it('keeps attribution.hostJs.totalMs consistent with topHostJs when fsl exceeds ms', () => {
    const base = 1_700_006_000_000;
    const records = [
      {
        v: 2,
        hostVer: 'ab5ba791',
        events: [
          {
            k: 'loaf',
            ts: base + 100,
            dur: 100,
            block: 50,
            scripts: [{ src: 'main.js', pos: 50, fn: 'x', inv: 'DIV.onclick', ms: 10, fsl: 30 }],
          },
          {
            k: 'loaf',
            ts: base + 300,
            dur: 80,
            block: 30,
            scripts: [{ src: 'main.js', pos: 50, fn: 'x', inv: 'DIV.onclick', ms: 50, fsl: 0 }],
          },
        ],
      },
    ];
    const analysis = analyzeFreezeRecords(records, { now: base + 1000 });
    assert.equal(analysis.attribution.hostJs.totalMs, 50);
    assert.equal(analysis.topHostJs.length, 1);
    assert.equal(analysis.topHostJs[0].totalJsMs, 50);
  });

  it('classifies host main.js snippets, offline invoker fallbacks, mismatch warnings, and reads cached host bundles without throwing', async () => {
    assert.equal(classifyHostSnippet('foo data-overlay-scrollbar-track bar', 'DIV.onpointerover'), 'OverlayScrollbar.pointerover');
    assert.equal(classifyHostSnippet('OZc(n)', 'DIV.onpointerover'), 'OverlayScrollbar.pointerover');
    assert.equal(classifyHostSnippet('DY(a);pointerenter', 'DIV.onpointerenter'), 'OverlayScrollbar.pointerenter');
    assert.equal(classifyHostSnippet('NZc(n)', 'DIV.onpointerenter'), 'OverlayScrollbar.pointerenter');
    assert.equal(classifyHostSnippet('WZc(n)', 'DIV.onpointerleave'), 'OverlayScrollbar.pointerleave');
    assert.equal(classifyHostSnippet('PZc(n)', 'DIV.onscroll'), 'OverlayScrollbar.scroll');
    assert.equal(classifyHostSnippet('DY(a);scrollHeight', 'ResizeObserver'), 'OverlayScrollbar.observer');
    assert.equal(classifyHostSnippet('ht.transition=null;run()', 'DIV.onclick'), 'React.dispatchDiscreteEvent');
    assert.equal(classifyHostSnippet('const ch=new MessageChannel();isInputPending()', 'MessagePort.onmessage'), 'React.Scheduler');
    assert.equal(classifyHostSnippet('state.activeStreams.clear()', 'Function'), 'StreamWS.onmessage');
    assert.equal(classifyHostSnippet('startStepIndexByElement.get(el)', 'IntersectionObserver'), 'TurnTracker.IO');
    assert.equal(classifyHostSnippet('rootMargin:"-48px 0px"', 'DIV.onscroll'), 'TurnTracker.scroll');
    assert.equal(classifyHostSnippet('innerRadiusPx+10', 'FrameRequestCallback'), 'ChatWindowing.rAF');
    assert.equal(classifyHostSnippet('retryDelayMs:50', 'FrameRequestCallback'), 'ChatWindowing.rAF');
    assert.equal(
      classifyHostSnippet('requestAnimationFrame(f);new IntersectionObserver(cb);document.visibilityState', 'FrameRequestCallback'),
      'ChatWindowing.rAF',
    );
    assert.equal(classifyHostSnippet('const d=el.scrollHeight-el.clientHeight', 'DIV.onscroll'), 'AutoScroll.onscroll');
    assert.equal(classifyHostSnippet('startStepIndexByElement;el.scrollHeight;el.clientHeight', 'DIV.onscroll'), 'TurnTracker.scroll');
    assert.equal(classifyHostSnippet('ev._lexicalHandled=!0', 'DIV.oninput'), 'Lexical.input');
    assert.equal(classifyHostSnippet('use2dThreshold:!0', 'DIV.onpointermove'), 'PointerDragReorder');
    assert.equal(classifyHostSnippet('window.addEventListener("focus",fn);document.addEventListener("visibilitychange",fn)', ''), 'WindowFocusHub');
    assert.equal(classifyHostSnippet('track("summaries_flush")', ''), 'SummariesFlush');
    assert.equal(classifyHostSnippet('navigate()', 'DOMWindow.onpopstate'), 'Router.popstate');

    assert.equal(classifyHostSnippet('', 'DOMWebSocket.onmessage'), 'StreamWS.onmessage');
    assert.equal(classifyHostSnippet('', 'MessagePort.onmessage'), 'React.Scheduler');
    assert.equal(classifyHostSnippet('', 'DOMWindow.onpopstate'), 'Router.popstate');
    assert.equal(classifyHostSnippet('', 'DIV.onpointerover'), null);
    assert.equal(classifyHostSnippet('', 'DIV'), null);

    const offlineAnalysis = {
      topScripts: [
        { src: 'main.js', pos: 12, inv: 'DOMWebSocket.onmessage', fn: 'a' },
        { src: 'workbench.js', pos: 20, inv: 'MessagePort.onmessage', fn: 'b' },
      ],
      topHostFsl: [],
      topHostJs: [],
    };
    annotateAnalysisWithHostBundle(offlineAnalysis, null);
    assert.equal(offlineAnalysis.topScripts[0].subsystem, 'StreamWS.onmessage');
    assert.equal(offlineAnalysis.topScripts[1].subsystem, 'React.Scheduler');

    const withBundleFallback = {
      topScripts: [{ src: 'workbench.js', pos: 0, inv: 'DOMWebSocket.onmessage', fn: 'ws' }],
      topHostFsl: [],
      topHostJs: [],
    };
    annotateAnalysisWithHostBundle(withBundleFallback, '/*bundle*/');
    assert.equal(withBundleFallback.topScripts[0].subsystem, 'StreamWS.onmessage');

    const mismatchReport = formatFreezeReport(
      {
        total: 1,
        rawTotal: 1,
        window: { startTs: 1_700_000_000_000, endTs: 1_700_000_001_000, spanMs: 1000 },
        latestHostVer: 'ab5ba791',
        byKind: { loaf: { count: 1, p50: 80, p95: 80, max: 80 } },
        topScripts: [],
        topTargets: [],
        tail: [],
      },
      { file: 'm.jsonl', hostBundleMismatch: { expected: 'ab5ba791', found: 'v99' } },
    );
    assert.ok(mismatchReport.includes('Host bundle mismatch: logs=ab5ba791, cache=v99 (skipped offset resolution)'));

    const tmp = makeTempDir();
    const savedAppData = process.env.APPDATA;
    try {
      process.env.APPDATA = tmp;
      const logFile = path.join(tmp, 'freezes.jsonl');
      const miss = await resolveHostBundleText({ file: logFile, hostVer: '../x' });
      assert.equal(miss, null);

      const cacheDir = path.join(tmp, 'host-cache');
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, 'main-v99.js'), '/*cached-bundle*/', 'utf8');
      const hit = await resolveHostBundleText({ file: logFile, hostVer: 'v99' });
      assert.deepEqual(hit, { ver: 'v99', text: '/*cached-bundle*/' });
    } finally {
      if (savedAppData === undefined) delete process.env.APPDATA;
      else process.env.APPDATA = savedAppData;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('DomScheduler getRecentTasks & freeze recorder lifecycle', () => {
  it('records slow scheduled tasks and mutations (>=1.5ms) in a 64-entry ring and clears on stop()', () => {
    class MockElement {
      matches() {
        return false;
      }
      closest() {
        return null;
      }
      querySelector() {
        return null;
      }
    }

    let nowCursor = 100;
    let mutationCb = null;
    const rafQueue = [];

    const saved = {
      Element: globalThis.Element,
      MutationObserver: globalThis.MutationObserver,
      performance: globalThis.performance,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
      document: globalThis.document,
      location: globalThis.location,
      history: globalThis.history,
      window: globalThis.window,
    };

    try {
      globalThis.Element = MockElement;
      globalThis.MutationObserver = class {
        constructor(cb) {
          mutationCb = cb;
        }
        observe() {}
        disconnect() {}
      };
      globalThis.performance = { now: () => nowCursor };
      globalThis.requestAnimationFrame = (cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
      };
      globalThis.cancelAnimationFrame = () => {};
      globalThis.document = { body: new MockElement(), hidden: false };
      globalThis.location = { pathname: '/c/123' };
      globalThis.history = { pushState() {}, replaceState() {} };
      globalThis.window = { addEventListener() {}, removeEventListener() {} };

      const scheduler = createDomScheduler();
      scheduler.start();

      scheduler.schedule({
        id: 'fast:job',
        read: () => {
          nowCursor += 0.4;
          return 1;
        },
        write: () => {
          nowCursor += 0.5;
        },
      });
      scheduler.schedule({
        id: 'exec-viz:scan',
        read: () => {
          nowCursor += 4.0;
          return 2;
        },
        write: () => {
          nowCursor += 2.5;
        },
      });

      const flushFrame = rafQueue.shift();
      assert.ok(flushFrame);
      flushFrame(nowCursor);

      scheduler.onMutation('heavy-mut', () => {
        nowCursor += 3.2;
      });
      mutationCb([{ type: 'childList', target: new MockElement(), addedNodes: [], removedNodes: [] }]);

      const tasks = scheduler.getRecentTasks(0);
      assert.equal(tasks.length, 2);
      assert.equal(tasks[0].id, 'exec-viz:scan');
      assert.equal(tasks[0].ms, 6.5);
      assert.equal(tasks[1].id, 'scheduler:mutations');
      assert.ok(tasks[1].ms >= 3.2);

      const onlyRecent = scheduler.getRecentTasks(tasks[1].startMs);
      assert.equal(onlyRecent.length, 1);
      assert.equal(onlyRecent[0].id, 'scheduler:mutations');

      for (let i = 0; i < 70; i += 1) {
        scheduler.schedule({
          id: `ring:${i}`,
          write: () => {
            nowCursor += 2.0;
          },
        });
        const cb = rafQueue.shift();
        cb(nowCursor);
      }
      const capped = scheduler.getRecentTasks(0);
      assert.equal(capped.length, 64);
      assert.equal(capped[0].id, 'ring:6');
      assert.equal(capped[63].id, 'ring:69');

      scheduler.stop();
      assert.deepEqual(scheduler.getRecentTasks(0), []);
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('uses fire-and-forget bridge reporting, cancels rAF probe on blur, and tears down cleanly', () => {
    const winListeners = new Map();
    const docListeners = new Map();
    const bindingCalls = [];
    const observers = [];
    const rafMap = new Map();
    let rafSeq = 0;
    let nowCursor = 500;
    let active = true;
    const activeSubs = new Set();

    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };

    try {
      const mockWin = {
        addEventListener(type, fn) {
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          winListeners.get(type)?.delete(fn);
        },
        [BRIDGE_BINDING](raw) {
          bindingCalls.push(JSON.parse(raw));
        },
      };
      const mockDoc = {
        hidden: false,
        addEventListener(type, fn) {
          if (!docListeners.has(type)) docListeners.set(type, new Set());
          docListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          docListeners.get(type)?.delete(fn);
        },
        querySelector() {
          return null;
        },
        querySelectorAll() {
          return [];
        },
        getElementById() {
          return null;
        },
      };

      class MockPerformanceObserver {
        static supportedEntryTypes = ['long-animation-frame', 'event', 'layout-shift'];
        constructor(cb) {
          this.cb = cb;
          this.disconnected = false;
          this.opts = null;
        }
        observe(opts) {
          this.opts = opts;
          observers.push(this);
        }
        disconnect() {
          this.disconnected = true;
        }
      }

      globalThis.window = mockWin;
      globalThis.document = mockDoc;
      globalThis.location = { pathname: '/c/abc-123' };
      globalThis.performance = { now: () => nowCursor };
      globalThis.PerformanceObserver = MockPerformanceObserver;
      globalThis.requestAnimationFrame = (cb) => {
        const id = ++rafSeq;
        rafMap.set(id, cb);
        return id;
      };
      globalThis.cancelAnimationFrame = (id) => {
        rafMap.delete(id);
      };

      const bridge = createBridgeClient();
      assert.equal(typeof mockWin[BRIDGE_RESOLVE_FN], 'function');

      const fakeScheduler = {
        getRecentTasks: () => [{ id: 'exec-viz:scan', startMs: 510, ms: 14.2 }],
      };

      const recorder = createFreezeRecorder({
        scheduler: fakeScheduler,
        bridge,
        isWindowActive: () => active,
        subscribeWindowActive: (cb) => {
          activeSubs.add(cb);
          return () => activeSubs.delete(cb);
        },
      });

      recorder.start();
      assert.equal(rafMap.size, 0);
      assert.ok(mockWin.__slateV2Freezes);

      const loafObs = observers.find((o) => o.opts?.type === 'long-animation-frame');
      assert.ok(loafObs);
      loafObs.cb({
        getEntries: () => [
          {
            startTime: 500,
            duration: 72,
            blockingDuration: 22,
            styleAndLayoutStart: 560,
            firstUIEventTimestamp: 490,
            scripts: [
              {
                sourceFunctionName: 'heavyWork',
                invoker: 'DOMWindow.onclick',
                invokerType: 'event-listener',
                sourceURL: 'vscode-file://vscode-app/out/workbench.js?secret=123',
                sourceCharPosition: 88,
                duration: 54,
                forcedStyleAndLayoutDuration: 9,
              },
            ],
          },
        ],
      });

      const recent = recorder.getRecent();
      assert.equal(recent.length, 1);
      assert.equal(recent[0].k, 'loaf');
      assert.equal(recent[0].slate, 'exec-viz:scan:14ms');
      assert.equal(recent[0].scripts[0].src, 'workbench.js');

      for (const fn of winListeners.get('wheel') ?? []) {
        fn({ target: { tagName: 'DIV', getAttribute: (n) => (n === 'data-testid' ? 'autoscroll-viewport' : null) } });
      }
      assert.equal(rafMap.size, 1);

      const step1 = Array.from(rafMap.values())[0];
      rafMap.clear();
      nowCursor = 503.33;
      step1(503.33);
      const step2 = Array.from(rafMap.values())[0];
      rafMap.clear();
      nowCursor = 506.66;
      step2(506.66);
      const step3 = Array.from(rafMap.values())[0];
      rafMap.clear();
      nowCursor = 531.66;
      step3(531.66);

      assert.equal(recorder.getRecent().length, 2);
      assert.equal(recorder.getRecent()[1].k, 'frame-drop');
      assert.equal(recorder.getRecent()[1].hzEst, 300);
      assert.ok(rafMap.size === 1);

      active = false;
      for (const cb of activeSubs) cb(false);
      assert.equal(rafMap.size, 0);

      recorder.destroy();
      assert.equal(mockWin.__slateV2Freezes, undefined);
      assert.equal(observers.every((o) => o.disconnected), true);
      assert.equal(bindingCalls.length, 1);
      assert.equal(bindingCalls[0].method, 'telemetry:freeze');
      assert.ok(bindingCalls[0].id.startsWith('ff_'));
      assert.equal(bindingCalls[0].payload.v, 2);
      assert.equal(bindingCalls[0].payload.events.length, 2);

      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('falls back to longtask when LoAF is unsupported and captures input + cls events', () => {
    const observers = [];
    const bindingCalls = [];
    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
    };

    try {
      const mockWin = {
        addEventListener() {},
        removeEventListener() {},
        [BRIDGE_BINDING](raw) {
          bindingCalls.push(JSON.parse(raw));
        },
      };
      globalThis.window = mockWin;
      globalThis.document = {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      globalThis.location = { pathname: '/c/fallback' };
      globalThis.performance = { now: () => 1000 };
      globalThis.PerformanceObserver = class {
        static supportedEntryTypes = ['longtask', 'event', 'layout-shift'];
        constructor(cb) {
          this.cb = cb;
        }
        observe(opts) {
          this.opts = opts;
          observers.push(this);
        }
        disconnect() {}
      };

      const bridge = createBridgeClient();
      const recorder = createFreezeRecorder({
        scheduler: { getRecentTasks: () => [] },
        bridge,
        isWindowActive: () => true,
        subscribeWindowActive: () => () => {},
      });
      recorder.start();

      assert.equal(observers.some((o) => o.opts?.type === 'long-animation-frame'), false);
      const ltObs = observers.find((o) => o.opts?.type === 'longtask');
      const evObs = observers.find((o) => o.opts?.type === 'event');
      const clsObs = observers.find((o) => o.opts?.type === 'layout-shift');
      assert.ok(ltObs && evObs && clsObs);

      ltObs.cb({ getEntries: () => [{ startTime: 200, duration: 84 }] });
      evObs.cb({
        getEntries: () => [
          { name: 'keydown', startTime: 300, processingStart: 318, processingEnd: 330, duration: 40, target: { tagName: 'DIV', id: 'editor' } },
          { name: 'mousemove', startTime: 350, processingStart: 380, processingEnd: 390, duration: 50 },
        ],
      });
      clsObs.cb({
        getEntries: () => [
          { value: 0.05, hadRecentInput: true, sources: [] },
          { value: 0.025, hadRecentInput: false, sources: [{ node: { tagName: 'SECTION', getAttribute: (k) => (k === 'class' ? 'chat-pane extra' : null) } }] },
        ],
      });

      const recent = recorder.getRecent();
      assert.equal(recent.length, 3);
      assert.equal(recent[0].k, 'longtask');
      assert.equal(recent[0].block, 34);
      assert.equal(recent[1].k, 'input');
      assert.equal(recent[1].delayMs, 18);
      assert.equal(recent[1].procMs, 12);
      assert.equal(recent[1].paintMs, 10);
      assert.equal(recent[1].tgt, 'div#editor');
      assert.equal(recent[2].k, 'cls');
      assert.equal(recent[2].score, 0.025);
      assert.equal(recent[2].tgt, 'section.chat-pane');

      recorder.flush();
      assert.equal(bindingCalls.length, 1);
      assert.equal(bindingCalls[0].payload.events.length, 3);

      recorder.destroy();
      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('attaches view, recent act/tgt within 2s on loaf, and hostVer on report payload', () => {
    const winListeners = new Map();
    const observers = [];
    const bindingCalls = [];
    let nowCursor = 2000;

    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };

    try {
      globalThis.window = {
        addEventListener(type, fn) {
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          winListeners.get(type)?.delete(fn);
        },
        [BRIDGE_BINDING](raw) {
          bindingCalls.push(JSON.parse(raw));
        },
      };
      globalThis.document = {
        hidden: false,
        scripts: [{ src: 'https://127.0.0.1:1234/assets/main.js?v=ab5ba791' }],
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      globalThis.location = { pathname: '/c/chat-42' };
      globalThis.performance = { now: () => nowCursor };
      globalThis.PerformanceObserver = class {
        static supportedEntryTypes = ['long-animation-frame', 'event'];
        constructor(cb) {
          this.cb = cb;
        }
        observe(opts) {
          this.opts = opts;
          observers.push(this);
        }
        disconnect() {}
      };
      globalThis.requestAnimationFrame = () => 1;
      globalThis.cancelAnimationFrame = () => {};

      const bridge = createBridgeClient();
      const recorder = createFreezeRecorder({
        scheduler: { getRecentTasks: () => [] },
        bridge,
        isWindowActive: () => true,
        subscribeWindowActive: () => () => {},
      });
      recorder.start();

      for (const fn of winListeners.get('click') ?? []) {
        fn({
          target: {
            tagName: 'DIV',
            getAttribute: (name) => (name === 'data-testid' ? 'conversation-row-sidebar' : null),
          },
        });
      }

      const loafObs = observers.find((o) => o.opts?.type === 'long-animation-frame');
      const evObs = observers.find((o) => o.opts?.type === 'event');
      assert.ok(loafObs && evObs);

      nowCursor = 2500;
      loafObs.cb({ getEntries: () => [{ startTime: 2400, duration: 70, blockingDuration: 20 }] });

      nowCursor = 4600;
      globalThis.location.pathname = '/';
      loafObs.cb({ getEntries: () => [{ startTime: 4500, duration: 80, blockingDuration: 30 }] });

      globalThis.location.pathname = '/settings';
      evObs.cb({
        getEntries: () => [
          { name: 'click', startTime: 4600, processingStart: 4620, processingEnd: 4640, duration: 50 },
        ],
      });

      const recent = recorder.getRecent();
      assert.equal(recent.length, 3);
      assert.equal(recent[0].view, 'chat');
      assert.equal(recent[0].act, 'click');
      assert.equal(recent[0].tgt, 'div[conversation-row-sidebar]');

      assert.equal(recent[1].view, 'home');
      assert.equal(recent[1].act, undefined);
      assert.equal(recent[1].tgt, undefined);

      assert.equal(recent[2].view, 'other');

      recorder.flush();
      assert.equal(bindingCalls.length, 1);
      assert.equal(bindingCalls[0].payload.hostVer, 'ab5ba791');

      recorder.destroy();
      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('attributes recent act using entry startTime/duration instead of observer delivery time', () => {
    const winListeners = new Map();
    const observers = [];
    let nowCursor = 1000;

    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };

    try {
      globalThis.window = {
        addEventListener(type, fn) {
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          winListeners.get(type)?.delete(fn);
        },
        [BRIDGE_BINDING]() {},
      };
      globalThis.document = {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      globalThis.location = { pathname: '/c/timing' };
      globalThis.performance = { now: () => nowCursor };
      globalThis.PerformanceObserver = class {
        static supportedEntryTypes = ['long-animation-frame'];
        constructor(cb) {
          this.cb = cb;
        }
        observe(opts) {
          this.opts = opts;
          observers.push(this);
        }
        disconnect() {}
      };
      globalThis.requestAnimationFrame = () => 1;
      globalThis.cancelAnimationFrame = () => {};

      const bridge = createBridgeClient();
      const recorder = createFreezeRecorder({
        scheduler: { getRecentTasks: () => [] },
        bridge,
        isWindowActive: () => true,
        subscribeWindowActive: () => () => {},
      });
      recorder.start();

      const fireClick = (tid) => {
        for (const fn of winListeners.get('click') ?? []) {
          fn({ target: { tagName: 'BUTTON', getAttribute: (n) => (n === 'data-testid' ? tid : null) } });
        }
      };

      const loafObs = observers.find((o) => o.opts?.type === 'long-animation-frame');
      assert.ok(loafObs);

      // Click at 1000, LoAF starts at 1100 and lasts 3000ms (delivered at 4200 > 2s later): keeps act.
      fireClick('go-btn');
      nowCursor = 4200;
      loafObs.cb({ getEntries: () => [{ startTime: 1100, duration: 3000, blockingDuration: 500 }] });

      // Earlier LoAF ends at 6100; click happens 200ms later at 6300 before observer fires: must not mis-attribute.
      nowCursor = 6300;
      fireClick('later-btn');
      nowCursor = 6350;
      loafObs.cb({ getEntries: () => [{ startTime: 6000, duration: 100, blockingDuration: 50 }] });

      const recent = recorder.getRecent();
      assert.equal(recent.length, 2);
      assert.equal(recent[0].act, 'click');
      assert.equal(recent[0].tgt, 'button[go-btn]');
      assert.equal(recent[1].act, undefined);
      assert.equal(recent[1].tgt, undefined);

      recorder.destroy();
      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('registers capture-phase probe listeners, arms on pointerup and active pointermove drags, and records 14ms and 75ms frame-drops', () => {
    const added = [];
    const removed = [];
    const winListeners = new Map();
    const rafMap = new Map();
    let rafSeq = 0;
    let nowCursor = 100;

    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };

    try {
      globalThis.window = {
        addEventListener(type, fn, opts) {
          added.push({ type, fn, opts });
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn, opts) {
          removed.push({ type, fn, opts });
          winListeners.get(type)?.delete(fn);
        },
        [BRIDGE_BINDING]() {},
      };
      globalThis.document = {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      globalThis.location = { pathname: '/c/full-spectrum' };
      globalThis.performance = { now: () => nowCursor };
      globalThis.PerformanceObserver = class {
        static supportedEntryTypes = [];
        observe() {}
        disconnect() {}
      };
      globalThis.requestAnimationFrame = (cb) => {
        const id = ++rafSeq;
        rafMap.set(id, cb);
        return id;
      };
      globalThis.cancelAnimationFrame = (id) => {
        rafMap.delete(id);
      };

      const bridge = createBridgeClient();
      const recorder = createFreezeRecorder({
        scheduler: { getRecentTasks: () => [] },
        bridge,
        isWindowActive: () => true,
        subscribeWindowActive: () => () => {},
      });
      recorder.start();

      const expectedTypes = ['wheel', 'pointerdown', 'pointerup', 'click', 'keydown', 'scroll', 'pointermove'];
      for (const type of expectedTypes) {
        const reg = added.find((e) => e.type === type);
        assert.ok(reg, `missing listener for ${type}`);
        assert.equal(reg.opts?.capture, true, `expected capture: true for ${type}`);
        assert.equal(reg.opts?.passive, true, `expected passive: true for ${type}`);
      }
      assert.equal(rafMap.size, 0);

      const emit = (type, ev) => {
        for (const fn of winListeners.get(type) ?? []) fn(ev);
      };
      const target = { tagName: 'DIV', getAttribute: (n) => (n === 'data-testid' ? 'drag-handle' : null) };

      emit('pointermove', { buttons: 0, target });
      assert.equal(rafMap.size, 0);

      emit('pointermove', { buttons: 1, target });
      assert.equal(rafMap.size, 1);

      const flushStep = (ts) => {
        const cb = Array.from(rafMap.values())[0];
        assert.ok(cb);
        rafMap.clear();
        nowCursor = ts;
        cb(ts);
      };

      flushStep(103.33);
      flushStep(106.66);
      flushStep(120.66);
      flushStep(195.66);

      nowCursor = 210;
      emit('pointerup', { target });
      flushStep(235);

      nowCursor = 260;
      emit('pointermove', { buttons: 1, target });
      flushStep(285);

      nowCursor = 300;
      emit('pointermove', { buttons: 1, target });
      flushStep(325);

      nowCursor = 340;
      emit('scroll', { target });
      flushStep(365);

      nowCursor = 380;
      emit('pointerup', { target });
      flushStep(405);

      nowCursor = 450;
      emit('scroll', { target });
      flushStep(475);

      nowCursor = 540;
      emit('scroll', { target });
      flushStep(565);

      const drops = recorder.getRecent().filter((e) => e.k === 'frame-drop');
      assert.equal(drops.length, 9);
      assert.equal(drops[0].dur, 14);
      assert.equal(drops[0].hzEst, 300);
      assert.equal(drops[0].act, 'pointermove');
      assert.equal(drops[1].dur, 75);
      assert.equal(drops[1].hzEst, 300);
      assert.equal(drops[1].act, 'pointermove');
      assert.equal(drops[2].act, 'pointerup');
      assert.equal(drops[3].act, 'pointerup');
      assert.equal(drops[4].act, 'pointermove');
      assert.equal(drops[5].act, 'scroll');
      assert.equal(drops[6].act, 'pointerup');
      assert.equal(drops[7].act, 'pointerup');
      assert.equal(drops[8].act, 'scroll');

      recorder.destroy();
      for (const type of expectedTypes) {
        const rem = removed.find((e) => e.type === type);
        assert.ok(rem, `missing removeEventListener for ${type}`);
        assert.equal(rem.opts, true, `expected capture remove flag for ${type}`);
      }
      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('filters healthy 16ms quantized input entries while recording 16ms inputs with real delay/processing stalls', () => {
    const observers = [];
    let nowCursor = 200;

    const saved = {
      window: globalThis.window,
      document: globalThis.document,
      location: globalThis.location,
      performance: globalThis.performance,
      PerformanceObserver: globalThis.PerformanceObserver,
    };

    try {
      globalThis.window = {
        addEventListener() {},
        removeEventListener() {},
        [BRIDGE_BINDING]() {},
      };
      globalThis.document = {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
      };
      globalThis.location = { pathname: '/c/input-filter' };
      globalThis.performance = { now: () => nowCursor };
      globalThis.PerformanceObserver = class {
        static supportedEntryTypes = ['event'];
        constructor(cb) {
          this.cb = cb;
        }
        observe(opts) {
          observers.push({ opts, cb: this.cb });
        }
        disconnect() {}
      };

      const bridge = createBridgeClient();
      const recorder = createFreezeRecorder({
        scheduler: { getRecentTasks: () => [] },
        bridge,
        isWindowActive: () => true,
        subscribeWindowActive: () => () => {},
      });
      recorder.start();

      const evObs = observers.find((o) => o.opts?.type === 'event');
      assert.ok(evObs);
      const tgt = { tagName: 'INPUT', getAttribute: (n) => (n === 'data-testid' ? 'prompt-box' : null) };

      evObs.cb({
        getEntries: () => [
          { name: 'keydown', startTime: 100, processingStart: 101, processingEnd: 102, duration: 16, target: tgt },
          { name: 'keydown', startTime: 150, processingStart: 160, processingEnd: 161, duration: 16, target: tgt },
          { name: 'pointercancel', startTime: 190, processingStart: 191, processingEnd: 201, duration: 16, target: tgt },
        ],
      });

      const inputs = recorder.getRecent().filter((e) => e.k === 'input');
      assert.equal(inputs.length, 2);
      assert.equal(inputs[0].ev, 'keydown');
      assert.equal(inputs[0].delayMs, 10);
      assert.equal(inputs[1].ev, 'pointercancel');
      assert.equal(inputs[1].procMs, 10);

      recorder.destroy();
      bridge.destroy();
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  it('separates host-accel proxied StreamWS LoAF scripts from real Slate v2 own work', () => {
    const base = 1_700_009_000_000;
    const records = [
      {
        v: 2,
        hostVer: 'ab5ba791',
        events: [
          {
            k: 'loaf',
            ts: base + 100,
            dur: 120,
            block: 60,
            slate: 'scheduler:flush:7ms,icons:scan:3ms',
            scripts: [
              { src: 'slate-v2-runtime.js', pos: -1, fn: '(anon)', inv: 'FrameRequestCallback', ms: 100, fsl: 20 },
              { src: 'slate-v2-runtime.js', pos: -1, fn: '(anon)', inv: 'DOMWebSocket.onmessage', ms: 80, fsl: 50 },
            ],
          },
        ],
      },
    ];
    const analysis = analyzeFreezeRecords(records, { now: base + 5000, tail: 5 });
    assert.equal(analysis.attribution.slate.totalMs, 10);
    assert.equal(analysis.attribution.hostViaAccel.totalMs, 170);
    assert.equal(analysis.attribution.hostViaAccel.fslMs, 60);
    const report = formatFreezeReport(analysis, { file: 'accel.jsonl' });
    assert.ok(report.includes('Attribution: Slate v2 10ms (6%) | Host via Accel 170ms (94%)'));
    assert.ok(report.includes('{HostAccel -> StreamWS}'));
  });
});
