import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  MEMORY_BINDING,
  DEFAULT_API_INFO_PATH,
  ALLOWED_ROUTES,
  readApiInfo,
  handleMemoryBridgeCall,
} = require('../lib/memory-bridge.cjs');

function makeTempDir(prefix = 'prism-mem-bridge-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeJsonFile(filePath, value, { bom = false } = {}) {
  const payload = `${bom ? '\uFEFF' : ''}${JSON.stringify(value, null, 2)}\n`;
  fs.writeFileSync(filePath, payload, 'utf8');
}

function createMockResponse(status, body, { ok } = {}) {
  const resOk = ok !== undefined ? ok : status >= 200 && status < 300;
  const rawText = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: resOk,
    status,
    text: async () => rawText,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
  };
}

test('exports contract constants and deeply frozen ALLOWED_ROUTES allowlist', () => {
  assert.equal(MEMORY_BINDING, '__agPrismMemoryCall');
  assert.equal(
    DEFAULT_API_INFO_PATH,
    path.join(os.homedir(), '.gemini', 'config', 'plugins', 'memory', 'data', 'api.json')
  );

  assert.equal(Object.isFrozen(ALLOWED_ROUTES), true);
  assert.deepEqual(Object.keys(ALLOWED_ROUTES).sort(), ['GET', 'POST']);
  assert.equal(Object.isFrozen(ALLOWED_ROUTES.GET), true);
  assert.equal(Object.isFrozen(ALLOWED_ROUTES.POST), true);

  assert.deepEqual(Array.from(ALLOWED_ROUTES.GET).sort(), [
    '/api/health',
    '/api/overview',
    '/api/scope',
    '/api/search',
  ]);
  assert.deepEqual(Array.from(ALLOWED_ROUTES.POST).sort(), [
    '/api/config',
    '/api/doc/delete',
    '/api/doc/save',
    '/api/job/trigger',
    '/api/save-fact',
  ]);

  assert.throws(() => ALLOWED_ROUTES.GET.add('/api/evil'), TypeError);
  assert.throws(() => ALLOWED_ROUTES.POST.delete('/api/config'), TypeError);
  assert.throws(() => ALLOWED_ROUTES.GET.clear(), TypeError);
});

test('readApiInfo parses valid loopback api.json (with optional BOM), supports env fallback, and respects mtime cache + forceReload', () => {
  const tmpDir = makeTempDir();
  const prevEnv = process.env.AGY_MEMORY_API_JSON;
  try {
    const missingPath = path.join(tmpDir, 'missing-api.json');
    assert.equal(readApiInfo(missingPath), null);

    const apiPath = path.join(tmpDir, 'api.json');
    writeJsonFile(
      apiPath,
      {
        url: 'http://127.0.0.1:43123/',
        token: 'secret-token-alpha',
        pid: 4242,
        startedAt: '2026-12-10T10:00:00.000Z',
      },
      { bom: true }
    );

    const fixedTime = new Date(Math.floor(Date.now() / 1000) * 1000);
    fs.utimesSync(apiPath, fixedTime, fixedTime);

    const info1 = readApiInfo(apiPath);
    assert.deepEqual(info1, {
      url: 'http://127.0.0.1:43123',
      port: 43123,
      token: 'secret-token-alpha',
      pid: 4242,
      startedAt: '2026-12-10T10:00:00.000Z',
    });

    // Verify env fallback when explicit apiInfoPath is omitted
    process.env.AGY_MEMORY_API_JSON = apiPath;
    const fromEnv = readApiInfo();
    assert.equal(fromEnv?.port, 43123);
    assert.equal(fromEnv?.token, 'secret-token-alpha');

    // Preserve exact mtime to verify in-module mtime cache hit, then forceReload bypasses it
    writeJsonFile(apiPath, {
      url: 'http://127.0.0.1:43124',
      port: 43124,
      token: 'secret-token-beta',
      pid: 4243,
      startedAt: '2026-12-10T10:05:00.000Z',
    });
    fs.utimesSync(apiPath, fixedTime, fixedTime);

    const cachedHit = readApiInfo(apiPath);
    assert.equal(cachedHit?.port, 43123);
    assert.equal(cachedHit?.token, 'secret-token-alpha');

    const reloaded = readApiInfo(apiPath, true);
    assert.equal(reloaded?.port, 43124);
    assert.equal(reloaded?.token, 'secret-token-beta');

    // Bumping mtime invalidates cache automatically without forceReload
    writeJsonFile(apiPath, {
      url: 'http://127.0.0.1:43125',
      port: 43125,
      token: 'secret-token-gamma',
    });
    const bumpedTime = new Date(fixedTime.getTime() + 5000);
    fs.utimesSync(apiPath, bumpedTime, bumpedTime);

    const autoReloaded = readApiInfo(apiPath);
    assert.equal(autoReloaded?.port, 43125);
    assert.equal(autoReloaded?.token, 'secret-token-gamma');
    assert.equal(autoReloaded?.pid, null);
    assert.equal(autoReloaded?.startedAt, null);

    // Deleting file immediately invalidates cache and returns null
    fs.unlinkSync(apiPath);
    assert.equal(readApiInfo(apiPath), null);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.AGY_MEMORY_API_JSON;
    } else {
      process.env.AGY_MEMORY_API_JSON = prevEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readApiInfo enforces strict loopback SSRF guard and rejects malformed api.json', () => {
  const tmpDir = makeTempDir();
  try {
    const apiPath = path.join(tmpDir, 'api.json');

    const badPayloads = [
      { url: 'http://localhost:43123', token: 'tok-valid' },
      { url: 'https://127.0.0.1:43123', token: 'tok-valid' },
      { url: 'http://0.0.0.0:43123', token: 'tok-valid' },
      { url: 'http://[::1]:43123', token: 'tok-valid' },
      { url: 'http://169.254.169.254:80', token: 'tok-valid' },
      { url: 'http://127.0.0.1.evil.com:43123', token: 'tok-valid' },
      { url: 'http://127.0.0.1:43123@evil.com', token: 'tok-valid' },
      { url: 'http://127.0.0.1:43123/evil', token: 'tok-valid' },
      { url: 'http://127.0.0.1:43123?leak=1', token: 'tok-valid' },
      { url: 'http://127.0.0.1:0', token: 'tok-valid' },
      { url: 'http://127.0.0.1:65536', token: 'tok-valid' },
      { url: 'http://127.0.0.1:notaport', token: 'tok-valid' },
      { url: 'http://127.0.0.1:43123', port: 9999, token: 'tok-valid' },
      { url: 'http://127.0.0.1:43123', token: '' },
      { url: 'http://127.0.0.1:43123', token: '   ' },
      { url: 'http://127.0.0.1:43123', token: 'bad\nheader' },
      { url: 'http://127.0.0.1:43123', token: 12345 },
      ['not', 'an', 'object'],
    ];

    for (const payload of badPayloads) {
      writeJsonFile(apiPath, payload);
      assert.equal(
        readApiInfo(apiPath, true),
        null,
        `Expected null for invalid payload: ${JSON.stringify(payload)}`
      );
    }

    fs.writeFileSync(apiPath, '{broken json', 'utf8');
    assert.equal(readApiInfo(apiPath, true), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('handleMemoryBridgeCall rejects disallowed methods/paths and reports offline when api.json is missing', async () => {
  const tmpDir = makeTempDir();
  try {
    const missingApi = path.join(tmpDir, 'missing.json');
    let fetchCalled = false;
    const mockFetch = async () => {
      fetchCalled = true;
      return createMockResponse(200, { ok: true });
    };

    const badRequests = [
      null,
      {},
      { method: 'DELETE', path: '/api/doc/delete' },
      { method: 'PUT', path: '/api/config' },
      { method: 'GET', path: '/api/evil' },
      { method: 'GET', path: '../secret' },
      { method: 'GET', path: '/api/health/../evil' },
      { method: 'GET', path: '/api/health?extra=1' },
      { method: 'GET', path: '/api/health#frag' },
      { method: 'POST', path: '/api/health' },
      { method: 'GET', path: '/api/doc/save' },
      { method: '__proto__', path: '/api/health' },
    ];

    for (const req of badRequests) {
      const res = await handleMemoryBridgeCall(req, {
        apiInfoPath: missingApi,
        fetchImpl: mockFetch,
      });
      assert.deepEqual(res, {
        ok: false,
        status: 400,
        data: null,
        error: 'Route not allowed',
      });
    }
    assert.equal(fetchCalled, false);

    const offlineRes = await handleMemoryBridgeCall(
      { method: 'GET', path: '/api/health' },
      { apiInfoPath: missingApi, fetchImpl: mockFetch }
    );
    assert.deepEqual(offlineRes, {
      ok: false,
      status: 503,
      data: null,
      error: 'Memory daemon offline',
    });
    assert.equal(fetchCalled, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('handleMemoryBridgeCall passes X-Memory-Token, encodes primitive query params on GET, sends JSON body on POST, and enforces timeoutMs', async () => {
  const tmpDir = makeTempDir();
  try {
    const apiPath = path.join(tmpDir, 'api.json');
    writeJsonFile(apiPath, {
      url: 'http://127.0.0.1:45555',
      port: 45555,
      token: 'bridge-secret-token-01',
    });

    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, init });
      if (url.includes('/api/search')) {
        return createMockResponse(200, {
          query: 'prism',
          memoryHits: [{ title: 'Core' }],
          chatHits: [],
        });
      }
      if (url.includes('/api/save-fact')) {
        return createMockResponse(200, {
          ok: true,
          scopeId: 'obsidian-prism',
          relPath: 'learned.md',
        });
      }
      if (url.includes('/api/doc/save')) {
        return createMockResponse(200, { ok: false, error: 'MEMORY.md too large' });
      }
      return createMockResponse(500, 'not-json-body');
    };

    // GET /api/search with mixed query values
    const searchRes = await handleMemoryBridgeCall(
      {
        method: 'get',
        path: '/api/search',
        query: {
          q: 'prism memory',
          limit: 20,
          zero: 0,
          includePastChats: true,
          disabled: false,
          skipNull: null,
          skipUndef: undefined,
          skipObj: { nested: true },
          skipArr: [1, 2],
          skipNaN: Number.NaN,
          skipInf: Number.POSITIVE_INFINITY,
        },
      },
      { apiInfoPath: apiPath, fetchImpl: mockFetch }
    );

    assert.equal(searchRes.ok, true);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.error, null);
    assert.equal(searchRes.data.query, 'prism');

    assert.equal(calls.length, 1);
    const parsedUrl = new URL(calls[0].url);
    assert.equal(parsedUrl.origin, 'http://127.0.0.1:45555');
    assert.equal(parsedUrl.pathname, '/api/search');
    assert.equal(parsedUrl.searchParams.get('q'), 'prism memory');
    assert.equal(parsedUrl.searchParams.get('limit'), '20');
    assert.equal(parsedUrl.searchParams.get('zero'), '0');
    assert.equal(parsedUrl.searchParams.get('includePastChats'), 'true');
    assert.equal(parsedUrl.searchParams.get('disabled'), 'false');
    assert.equal(parsedUrl.searchParams.has('skipNull'), false);
    assert.equal(parsedUrl.searchParams.has('skipUndef'), false);
    assert.equal(parsedUrl.searchParams.has('skipObj'), false);
    assert.equal(parsedUrl.searchParams.has('skipArr'), false);
    assert.equal(parsedUrl.searchParams.has('skipNaN'), false);
    assert.equal(parsedUrl.searchParams.has('skipInf'), false);
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.headers['X-Memory-Token'], 'bridge-secret-token-01');
    assert.equal(calls[0].init.headers['Content-Type'], undefined);
    assert.equal(calls[0].init.body, undefined);
    assert.ok(calls[0].init.signal instanceof AbortSignal);

    // POST /api/save-fact
    const factPayload = {
      scopeId: 'obsidian-prism',
      fact: 'Use matte graphite surfaces in Prism modals',
      type: 'project',
      title: 'Prism Style',
    };
    const saveFactRes = await handleMemoryBridgeCall(
      {
        method: 'POST',
        path: '/api/save-fact',
        body: factPayload,
      },
      { apiInfoPath: apiPath, fetchImpl: mockFetch }
    );
    assert.equal(saveFactRes.ok, true);
    assert.equal(saveFactRes.status, 200);
    assert.equal(saveFactRes.error, null);
    assert.equal(calls[1].init.method, 'POST');
    assert.equal(calls[1].init.headers['X-Memory-Token'], 'bridge-secret-token-01');
    assert.equal(calls[1].init.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(calls[1].init.body), factPayload);

    // HTTP 200 with data.ok === false must return ok: false
    const logicalErrRes = await handleMemoryBridgeCall(
      {
        method: 'POST',
        path: '/api/doc/save',
        body: { scopeId: 's', relPath: 'MEMORY.md', content: 'x' },
      },
      { apiInfoPath: apiPath, fetchImpl: mockFetch }
    );
    assert.deepEqual(logicalErrRes, {
      ok: false,
      status: 200,
      data: { ok: false, error: 'MEMORY.md too large' },
      error: 'MEMORY.md too large',
    });

    // Non-JSON 500 body parses safely to data: null
    const badJsonRes = await handleMemoryBridgeCall(
      { method: 'GET', path: '/api/overview' },
      { apiInfoPath: apiPath, fetchImpl: mockFetch }
    );
    assert.deepEqual(badJsonRes, {
      ok: false,
      status: 500,
      data: null,
      error: 'HTTP 500',
    });

    // Timeout via AbortController
    const hangingFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          'abort',
          () => reject(init.signal.reason || new Error('Aborted')),
          { once: true }
        );
      });
    const timeoutRes = await handleMemoryBridgeCall(
      { method: 'GET', path: '/api/health' },
      { apiInfoPath: apiPath, fetchImpl: hangingFetch, timeoutMs: 25 }
    );
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutRes.status, 504);
    assert.equal(timeoutRes.data, null);
    assert.match(timeoutRes.error, /timed out/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('handleMemoryBridgeCall survives daemon restart on 401 and ECONNREFUSED, avoids infinite loops, and redacts tokens', async () => {
  const tmpDir = makeTempDir();
  try {
    const apiPath = path.join(tmpDir, 'api.json');
    const oldToken = 'old-super-secret-token-111';
    const newToken = 'new-super-secret-token-222';

    // 1) Recovery after 401 (even if api.json mtime stays identical, forceReload=true must reload)
    writeJsonFile(apiPath, {
      url: 'http://127.0.0.1:41001',
      port: 41001,
      token: oldToken,
    });
    const fixedTime401 = new Date(Math.floor(Date.now() / 1000) * 1000);
    fs.utimesSync(apiPath, fixedTime401, fixedTime401);

    const seen401 = [];
    const fetch401ThenOk = async (url, init) => {
      seen401.push({ url, token: init.headers['X-Memory-Token'] });
      if (seen401.length === 1) {
        writeJsonFile(apiPath, {
          url: 'http://127.0.0.1:41002',
          port: 41002,
          token: newToken,
        });
        fs.utimesSync(apiPath, fixedTime401, fixedTime401);
        return createMockResponse(401, { ok: false, error: 'Unauthorized' });
      }
      return createMockResponse(200, { ok: true, recovered: true });
    };

    const res401 = await handleMemoryBridgeCall(
      { method: 'GET', path: '/api/overview' },
      { apiInfoPath: apiPath, fetchImpl: fetch401ThenOk }
    );
    assert.equal(res401.ok, true);
    assert.equal(res401.status, 200);
    assert.deepEqual(res401.data, { ok: true, recovered: true });
    assert.equal(seen401.length, 2);
    assert.equal(seen401[0].url, 'http://127.0.0.1:41001/api/overview');
    assert.equal(seen401[0].token, oldToken);
    assert.equal(seen401[1].url, 'http://127.0.0.1:41002/api/overview');
    assert.equal(seen401[1].token, newToken);

    // 2) Recovery after ECONNREFUSED network error
    const thirdToken = 'third-super-secret-token-333';
    const seenConn = [];
    const fetchConnThenOk = async (url, init) => {
      seenConn.push({ url, token: init.headers['X-Memory-Token'] });
      if (seenConn.length === 1) {
        writeJsonFile(apiPath, {
          url: 'http://127.0.0.1:41003',
          port: 41003,
          token: thirdToken,
        });
        const err = new TypeError('fetch failed');
        err.cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:41002'), {
          code: 'ECONNREFUSED',
        });
        throw err;
      }
      return createMockResponse(200, { ok: true, pid: 9999 });
    };

    const resConn = await handleMemoryBridgeCall(
      { method: 'GET', path: '/api/health' },
      { apiInfoPath: apiPath, fetchImpl: fetchConnThenOk }
    );
    assert.equal(resConn.ok, true);
    assert.equal(resConn.status, 200);
    assert.equal(seenConn.length, 2);
    assert.equal(seenConn[0].url, 'http://127.0.0.1:41002/api/health');
    assert.equal(seenConn[1].url, 'http://127.0.0.1:41003/api/health');
    assert.equal(seenConn[1].token, thirdToken);

    // 3) No infinite retry if api.json did NOT change
    let unchangedCalls = 0;
    const fetchAlways401 = async () => {
      unchangedCalls += 1;
      return createMockResponse(401, {
        ok: false,
        error: `Rejected token ${thirdToken}`,
      });
    };
    const unchangedRes = await handleMemoryBridgeCall(
      { method: 'GET', path: '/api/overview' },
      { apiInfoPath: apiPath, fetchImpl: fetchAlways401 }
    );
    assert.equal(unchangedCalls, 1);
    assert.equal(unchangedRes.ok, false);
    assert.equal(unchangedRes.status, 401);
    assert.equal(JSON.stringify(unchangedRes).includes(thirdToken), false);
    assert.match(unchangedRes.error, /\[REDACTED\]/);

    // 4) Token redaction across thrown network error + retry error
    const fourthToken = 'fourth-secret-token-444';
    let retryCalls = 0;
    const fetchLeakError = async () => {
      retryCalls += 1;
      if (retryCalls === 1) {
        writeJsonFile(apiPath, {
          url: 'http://127.0.0.1:41004',
          port: 41004,
          token: fourthToken,
        });
        throw new Error(`connect ECONNREFUSED using ${thirdToken}`);
      }
      throw new Error(`retry failed for ${fourthToken} and ${thirdToken}`);
    };

    const leakedRes = await handleMemoryBridgeCall(
      { method: 'POST', path: '/api/config', body: { patch: { paused: true } } },
      { apiInfoPath: apiPath, fetchImpl: fetchLeakError }
    );
    assert.equal(retryCalls, 2);
    assert.equal(leakedRes.ok, false);
    assert.equal(leakedRes.status, 503);
    assert.equal(leakedRes.data, null);
    const serialized = JSON.stringify(leakedRes);
    assert.equal(serialized.includes(thirdToken), false);
    assert.equal(serialized.includes(fourthToken), false);
    assert.match(leakedRes.error, /\[REDACTED\]/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('end-to-end loopback HTTP server integration with real globalThis.fetch and port+token rotation', async () => {
  const tmpDir = makeTempDir();
  const token1 = 'live-loopback-token-one-987654';
  const token2 = 'live-loopback-token-two-123456';
  let server1 = null;
  let server2 = null;

  const startTestServer = (expectedToken, handler) =>
    new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => {
        const got = String(req.headers['x-memory-token'] || '');
        if (got !== expectedToken) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
          return;
        }
        handler(req, res);
      });
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        resolve({ srv, port: addr.port });
      });
    });

  try {
    const apiPath = path.join(tmpDir, 'api.json');

    const s1 = await startTestServer(token1, (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && u.pathname === '/api/scope') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ scopeId: u.searchParams.get('id'), docs: [] }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Not found' }));
    });
    server1 = s1.srv;

    const fixedTimeLive = new Date(Math.floor(Date.now() / 1000) * 1000);
    writeJsonFile(apiPath, {
      url: `http://127.0.0.1:${s1.port}`,
      port: s1.port,
      token: token1,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    });
    fs.utimesSync(apiPath, fixedTimeLive, fixedTimeLive);

    const scopeRes = await handleMemoryBridgeCall(
      { method: 'GET', path: '/api/scope', query: { id: 'prism-scope' } },
      { apiInfoPath: apiPath }
    );
    assert.equal(scopeRes.ok, true);
    assert.equal(scopeRes.status, 200);
    assert.deepEqual(scopeRes.data, { scopeId: 'prism-scope', docs: [] });

    // Simulate daemon restart on new port + token: shut down server1, start server2, update api.json
    await new Promise((resolve) => server1.close(resolve));
    server1 = null;

    const s2 = await startTestServer(token2, (req, res) => {
      if (req.method === 'POST' && req.url === '/api/job/trigger') {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, action: parsed.action, scopeId: parsed.scopeId }));
        });
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Not found' }));
    });
    server2 = s2.srv;

    writeJsonFile(apiPath, {
      url: `http://127.0.0.1:${s2.port}`,
      port: s2.port,
      token: token2,
      pid: process.pid + 1,
      startedAt: new Date().toISOString(),
    });
    // Keep same mtime deliberately so recovery relies on forceReload=true after ECONNREFUSED
    fs.utimesSync(apiPath, fixedTimeLive, fixedTimeLive);

    const triggerRes = await handleMemoryBridgeCall(
      {
        method: 'POST',
        path: '/api/job/trigger',
        body: { action: 'dream_now', scopeId: 'prism-scope' },
      },
      { apiInfoPath: apiPath }
    );
    assert.equal(triggerRes.ok, true);
    assert.equal(triggerRes.status, 200);
    assert.deepEqual(triggerRes.data, {
      ok: true,
      action: 'dream_now',
      scopeId: 'prism-scope',
    });
  } finally {
    if (server1) await new Promise((resolve) => server1.close(resolve));
    if (server2) await new Promise((resolve) => server2.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
