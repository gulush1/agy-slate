import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  DEFAULT_CONTEXT_METER_DIR,
  handleOverviewNativeCall,
} = require('../lib/overview-bridge.cjs');

function makeTempDir(prefix = 'prism-overview-bridge-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeStubMeterDir(dir, { latestId = '11111111-2222-3333-4444-555555555555', contextWindowTokens = 512000 } = {}) {
  const transcriptPath = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, '{"type":"USER_INPUT","content":"hello"}\n', 'utf8');

  fs.writeFileSync(
    path.join(dir, 'config.json'),
    JSON.stringify({ contextWindowTokens }, null, 2) + '\n',
    'utf8'
  );

  fs.writeFileSync(
    path.join(dir, 'locator.mjs'),
    `import fs from 'node:fs';
import path from 'node:path';

const TRANSCRIPT = ${JSON.stringify(transcriptPath)};
const LATEST = ${JSON.stringify(latestId)};

export function findLatestConversation() {
  return LATEST;
}

export function locateTranscript(conv, maxBytes) {
  if (conv === '00000000-0000-0000-0000-000000000000') return null;
  const st = fs.statSync(TRANSCRIPT);
  return {
    appData: path.dirname(TRANSCRIPT),
    path: TRANSCRIPT,
    stat: { mtime: st.mtimeMs, size: st.size },
    mode: st.size <= maxBytes ? 'full' : 'compact',
  };
}
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(dir, 'analyzer.mjs'),
    `let calls = 0;
export function analyzeTranscript(rawText, appData, cfg) {
  calls += 1;
  return {
    empty: false,
    activeTokens: 12000,
    systemTokens: 3000,
    breakdown: [
      { id: 'system', tokens: 3000 },
      { id: 'tools', tokens: 4000 },
      { id: 'model', tokens: 3500 },
      { id: 'user', tokens: 1500 },
    ],
    subagents: [
      { conversationId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', promptTokens: 500, steps: calls },
    ],
  };
}
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(dir, 'swarm.mjs'),
    `export function getSwarmSummary(conv, prevEtag) {
  const etag = 'sw2|' + conv + '|1';
  if (prevEtag && prevEtag === etag) {
    return { unchanged: true, etag };
  }
  return {
    etag,
    swarm: {
      id: conv,
      title: 'Test Swarm',
      counts: { done: 1, running: 1, blocked: 0, queued: 0, total: 2 },
    },
  };
}
`,
    'utf8'
  );
}

test('exports expected default constants', () => {
  assert.equal(DEFAULT_CONTEXT_WINDOW_TOKENS, 512000);
  assert.equal(
    DEFAULT_CONTEXT_METER_DIR,
    path.join(os.homedir(), '.gemini', 'config', 'plugins', 'context', 'sidecars', 'context_meter')
  );
});

test('rejects invalid conversationId values cleanly', async () => {
  for (const badId of ['../etc', 'bad id!', 'short', 'a'.repeat(65), 12345678]) {
    const res = await handleOverviewNativeCall({ conversationId: badId });
    assert.deepEqual(res, {
      ok: false,
      error: 'invalid_conversation_id',
      ctx: null,
      swm: null,
    });
  }
});

test('returns missing when meterDir does not exist', async () => {
  const missingDir = path.join(os.tmpdir(), `prism-missing-meter-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const res = await handleOverviewNativeCall(
    { conversationId: '11111111-2222-3333-4444-555555555555' },
    { meterDir: missingDir }
  );
  assert.deepEqual(res, {
    ok: false,
    missing: true,
    ctx: null,
    swm: null,
  });
});

test('returns ctx breakdown, contextWindowTokens, etag unchanged fast-path, and swm summary', async () => {
  const tmpDir = makeTempDir();
  try {
    const cid = '11111111-2222-3333-4444-555555555555';
    writeStubMeterDir(tmpDir, { latestId: cid, contextWindowTokens: 512000 });

    const first = await handleOverviewNativeCall({}, { meterDir: tmpDir });
    assert.equal(first.ok, true);
    assert.equal(first.ctx.conversationId, cid);
    assert.equal(first.ctx.config.contextWindowTokens, 512000);
    assert.equal(first.ctx.activeTokens, 12000);
    assert.equal(first.ctx.systemTokens, 3000);
    assert.deepEqual(first.ctx.breakdown, [
      { id: 'system', tokens: 3000 },
      { id: 'tools', tokens: 4000 },
      { id: 'model', tokens: 3500 },
      { id: 'user', tokens: 1500 },
    ]);
    assert.equal(typeof first.ctx.etag, 'string');
    assert.ok(first.ctx.etag.startsWith(`v2|${cid}|`));
    assert.equal(first.swm.swarm.id, cid);
    assert.equal(first.swm.swarm.title, 'Test Swarm');
    assert.equal(first.swm.etag, `sw2|${cid}|1`);

    const second = await handleOverviewNativeCall(
      {
        conversationId: cid,
        ctxEtag: first.ctx.etag,
        swmEtag: first.swm.etag,
      },
      { meterDir: tmpDir }
    );
    assert.equal(second.ok, true);
    assert.deepEqual(second.ctx, {
      conversationId: cid,
      unchanged: true,
      etag: first.ctx.etag,
    });
    assert.deepEqual(second.swm, {
      unchanged: true,
      etag: first.swm.etag,
    });

    const emptyConv = await handleOverviewNativeCall(
      {
        conversationId: '00000000-0000-0000-0000-000000000000',
        wantSwm: false,
      },
      { meterDir: tmpDir }
    );
    assert.equal(emptyConv.ok, true);
    assert.equal(emptyConv.ctx.empty, true);
    assert.equal(emptyConv.ctx.config.contextWindowTokens, 512000);
    assert.equal(emptyConv.swm, null);

    const emptyFastPath = await handleOverviewNativeCall(
      {
        conversationId: '00000000-0000-0000-0000-000000000000',
        ctxEtag: emptyConv.ctx.etag,
        wantSwm: false,
      },
      { meterDir: tmpDir }
    );
    assert.equal(emptyFastPath.ok, true);
    assert.deepEqual(emptyFastPath.ctx, {
      conversationId: '00000000-0000-0000-0000-000000000000',
      unchanged: true,
      etag: emptyConv.ctx.etag,
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
