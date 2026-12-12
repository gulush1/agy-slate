import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const updater = require('../lib/auto-updater.cjs');
const installer = require('../tools/install-plugin.cjs');
const { PrismDaemon, USAGE_BINDING } = await import('../sidecars/daemon/main.mjs');

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entriesInput, { defaultMethod = 0 } = {}) {
  const entries = Array.isArray(entriesInput)
    ? entriesInput
    : Object.entries(entriesInput).map(([name, data]) => ({ name, data }));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const ent of entries) {
    const nameBuf = Buffer.from(ent.rawName ? ent.name : ent.name.replace(/\\/g, '/'), 'utf8');
    const dataBuf = Buffer.isBuffer(ent.data) ? ent.data : Buffer.from(String(ent.data ?? ''), 'utf8');
    const method = ent.method ?? defaultMethod;
    const payload = method === 8 ? zlib.deflateRawSync(dataBuf) : dataBuf;
    const crc = crc32(dataBuf);
    const flags = 0x0800 | (ent.flags || 0);
    const externalAttr = (ent.externalAttr ?? 0) >>> 0;
    const versionMadeBy = externalAttr >>> 16 ? (3 << 8) | 20 : 20;

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(flags, 6);
    localHdr.writeUInt16LE(method, 8);
    localHdr.writeUInt16LE(0, 10);
    localHdr.writeUInt16LE(0, 12);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(payload.length, 18);
    localHdr.writeUInt32LE(dataBuf.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);
    localParts.push(localHdr, nameBuf, payload);

    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(versionMadeBy, 4);
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(flags, 8);
    centralHdr.writeUInt16LE(method, 10);
    centralHdr.writeUInt16LE(0, 12);
    centralHdr.writeUInt16LE(0, 14);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(payload.length, 20);
    centralHdr.writeUInt32LE(dataBuf.length, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30);
    centralHdr.writeUInt16LE(0, 32);
    centralHdr.writeUInt16LE(0, 34);
    centralHdr.writeUInt16LE(0, 36);
    centralHdr.writeUInt32LE(externalAttr, 38);
    centralHdr.writeUInt32LE(offset, 42);
    centralParts.push(centralHdr, nameBuf);

    offset += localHdr.length + nameBuf.length + payload.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function createStoredZipBuffer(filesMap) {
  return createZipBuffer(filesMap, { defaultMethod: 0 });
}

function listTreeSync(dir) {
  const out = [];
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      out.push(path.relative(dir, full).replace(/\\/g, '/'));
      if (ent.isDirectory()) walk(full);
    }
  };
  walk(dir);
  return out.sort();
}

const GH_API = 'https://api.github.com/repos/gulush1/agy-slate/releases/latest';
const GH_ZIP = 'https://github.com/gulush1/agy-slate/releases/download/v1.1.0/agy-slate-v1.1.0.zip';
const GH_SUMS = 'https://github.com/gulush1/agy-slate/releases/download/v1.1.0/SHA256SUMS.txt';

function makeReleaseMockFetch(zipBuf, { hang = null, tag = 'v1.1.0' } = {}) {
  const digest = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (hang && hang(url)) {
      return new Promise(() => {});
    }
    if (url === GH_API) {
      return new Response(
        JSON.stringify({
          tag_name: tag,
          html_url: 'https://github.com/gulush1/agy-slate/releases/tag/v1.1.0',
          assets: [
            { name: 'agy-slate-v1.1.0.zip', browser_download_url: GH_ZIP },
            { name: 'SHA256SUMS.txt', browser_download_url: GH_SUMS },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url === GH_SUMS) {
      return new Response(`${digest}  agy-slate-v1.1.0.zip\n`, { status: 200 });
    }
    if (url === GH_ZIP) {
      return new Response(zipBuf, { status: 200, headers: { 'Content-Type': 'application/zip' } });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls };
}

function makeTempPluginRoot(version = '1.0.8-beta.2') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-slate-upd-test-'));
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'agy-slate', version }, null, 2) + '\n',
    'utf8'
  );
  return dir;
}

function buildValidReleaseFiles(version = '1.1.0', prefix = '') {
  return {
    [`${prefix}package.json`]: JSON.stringify({ name: 'agy-slate', version }, null, 2) + '\n',
    [`${prefix}plugin.json`]: JSON.stringify({ name: 'agy-slate', displayName: 'Slate', version }, null, 2) + '\n',
    [`${prefix}tools/install-plugin.cjs`]: '"use strict";\nmodule.exports = {};\n',
    [`${prefix}style.css`]: '/* slate */\n',
    [`${prefix}cdp.js`]: '"use strict";\nmodule.exports = {};\n',
  };
}

async function startMockServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('exports required constants and frozen allowlist', () => {
  assert.equal(updater.UPDATE_REPO, 'gulush1/agy-slate');
  assert.equal(updater.RELEASES_API_URL, 'https://api.github.com/repos/gulush1/agy-slate/releases/latest');
  assert.equal(updater.DEFAULT_CHECK_INTERVAL_MS, 6 * 60 * 60 * 1000);
  assert.equal(updater.MAX_ASSET_BYTES, 25 * 1024 * 1024);
  assert.ok(updater.ALLOWED_UPDATE_HOSTS instanceof Set);
  assert.equal(Object.isFrozen(updater.ALLOWED_UPDATE_HOSTS), true);
  assert.deepEqual(
    [...updater.ALLOWED_UPDATE_HOSTS].sort(),
    [
      'api.github.com',
      'github.com',
      'objects.githubusercontent.com',
      'release-assets.githubusercontent.com',
    ].sort()
  );
});

test('compareSemver handles leading v, prereleases, and numeric segments', () => {
  assert.equal(updater.compareSemver('1.1.0', '1.0.8-beta.2'), 1);
  assert.equal(updater.compareSemver('1.0.8-beta.2', '1.1.0'), -1);
  assert.equal(updater.compareSemver('v1.1.0', '1.1.0'), 0);
  assert.equal(updater.compareSemver('1.2.0-rc.1', '1.2.0'), -1);
  assert.equal(updater.compareSemver('1.2.0', '1.2.0-rc.1'), 1);
  assert.equal(updater.compareSemver('1.10.0', '1.2.0'), 1);
  assert.equal(updater.compareSemver('1.2.0-beta.10', '1.2.0-beta.2'), 1);
  assert.equal(updater.compareSemver('1.2.0-1', '1.2.0-alpha'), -1);
});

test('isAllowedUpdateUrl enforces strict HTTPS allowlist and blocks untrusted redirects', async () => {
  assert.equal(updater.isAllowedUpdateUrl('https://api.github.com/repos/gulush1/agy-slate/releases/latest'), true);
  assert.equal(updater.isAllowedUpdateUrl('https://github.com/gulush1/agy-slate/releases/download/v1.1.0/a.zip'), true);
  assert.equal(updater.isAllowedUpdateUrl('https://objects.githubusercontent.com/file.zip'), true);
  assert.equal(updater.isAllowedUpdateUrl('https://release-assets.githubusercontent.com/file.zip'), true);

  assert.equal(updater.isAllowedUpdateUrl('http://github.com/gulush1/agy-slate'), false);
  assert.equal(updater.isAllowedUpdateUrl('http://github.com/gulush1/agy-slate', true), false);
  assert.equal(updater.isAllowedUpdateUrl('https://evil.example.com/payload.zip'), false);
  assert.equal(updater.isAllowedUpdateUrl('https://evil.example.com/payload.zip', true), false);
  assert.equal(updater.isAllowedUpdateUrl('https://user:pass@github.com/foo'), false);
  assert.equal(updater.isAllowedUpdateUrl('http://127.0.0.1:8080/latest', false), false);
  assert.equal(updater.isAllowedUpdateUrl('http://127.0.0.1:8080/latest', true), true);
  assert.equal(updater.isAllowedUpdateUrl('https://github.com:8443/gulush1/agy-slate'), false);
  assert.equal(updater.isAllowedUpdateUrl('https://api.github.com:444/repos'), false);
  assert.equal(updater.isAllowedUpdateUrl('https://github.com:443/gulush1/agy-slate'), true);

  const rootDir = makeTempPluginRoot('1.0.8-beta.2');
  const srv = await startMockServer((req, res) => {
    res.writeHead(302, { Location: 'https://evil.example.com/malicious.zip' });
    res.end();
  });
  try {
    const check = await updater.checkForUpdate({
      rootDir,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
    });
    assert.equal(check.ok, false);
    assert.match(check.error, /Disallowed update URL/i);
  } finally {
    await srv.close();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('parseSha256Sums validates hashes and matches filenames accurately', () => {
  const validHex = 'A'.repeat(64);
  const otherHex = 'b'.repeat(64);
  const raw = [
    '# comment line',
    `${otherHex}  other-file.zip`,
    `${validHex} *./agy-slate-v1.1.0.zip`,
    'not-a-hash  agy-slate-v1.1.0.zip',
    `${'g'.repeat(64)}  agy-slate-v1.1.0.zip`,
  ].join('\n');

  assert.equal(updater.parseSha256Sums(raw, 'agy-slate-v1.1.0.zip'), validHex.toLowerCase());
  assert.equal(updater.parseSha256Sums(raw, 'other-file.zip'), otherHex);
  assert.equal(updater.parseSha256Sums(raw, 'missing.zip'), null);
  assert.equal(updater.parseSha256Sums('short-hex  agy-slate-v1.1.0.zip', 'agy-slate-v1.1.0.zip'), null);
  assert.equal(updater.parseSha256Sums(raw, '../agy-slate-v1.1.0.zip'), null);
});

test('checkForUpdate persists state on 200 and handles 304 ETag cache hit', async () => {
  const rootDir = makeTempPluginRoot('1.0.8-beta.2');
  let requests = 0;
  let seenIfNoneMatch = null;
  const srv = await startMockServer((req, res) => {
    requests += 1;
    seenIfNoneMatch = req.headers['if-none-match'] || null;
    if (seenIfNoneMatch === '"etag-v110"') {
      res.writeHead(304);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      ETag: '"etag-v110"',
    });
    res.end(
      JSON.stringify({
        tag_name: 'v1.1.0',
        html_url: 'https://github.com/gulush1/agy-slate/releases/tag/v1.1.0',
        published_at: '2026-12-12T10:00:00Z',
        body: 'Release notes body',
        assets: [
          {
            name: 'agy-slate-v1.1.0.zip',
            browser_download_url: `${srv.baseUrl}/download/agy-slate-v1.1.0.zip`,
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url: `${srv.baseUrl}/download/SHA256SUMS.txt`,
          },
        ],
      })
    );
  });

  try {
    const first = await updater.checkForUpdate({
      rootDir,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
    });
    assert.equal(first.ok, true);
    assert.equal(first.currentVersion, '1.0.8-beta.2');
    assert.equal(first.latestVersion, '1.1.0');
    assert.equal(first.updateAvailable, true);
    assert.equal(first.assetName, 'agy-slate-v1.1.0.zip');
    assert.equal(first.releaseNotes, 'Release notes body');
    assert.equal(seenIfNoneMatch, null);

    const statePath = path.join(rootDir, 'updater-state.json');
    const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(saved.etag, '"etag-v110"');

    const second = await updater.checkForUpdate({
      rootDir,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
    });
    assert.equal(requests, 2);
    assert.equal(seenIfNoneMatch, '"etag-v110"');
    assert.equal(second.ok, true);
    assert.equal(second.latestVersion, '1.1.0');
    assert.equal(second.updateAvailable, true);
    assert.equal(second.assetUrl, `${srv.baseUrl}/download/agy-slate-v1.1.0.zip`);
  } finally {
    await srv.close();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('applyUpdate aborts on SHA-256 mismatch and missing checksum, and extracts valid wrapped zip', async () => {
  const rootDir = makeTempPluginRoot('1.0.8-beta.2');
  const validZip = createStoredZipBuffer(buildValidReleaseFiles('1.1.0', 'agy-slate-v1.1.0/'));
  const validDigest = crypto.createHash('sha256').update(validZip).digest('hex');

  let mode = 'mismatch';
  let runnerCalls = 0;

  const srv = await startMockServer((req, res) => {
    if (req.url === '/releases/latest') {
      const assets = [
        {
          name: 'agy-slate-v1.1.0.zip',
          browser_download_url: `${srv.baseUrl}/download/agy-slate-v1.1.0.zip`,
        },
      ];
      if (mode !== 'missing-checksum') {
        assets.push({
          name: 'SHA256SUMS.txt',
          browser_download_url: `${srv.baseUrl}/download/SHA256SUMS.txt`,
        });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          tag_name: 'v1.1.0',
          html_url: 'https://github.com/gulush1/agy-slate/releases/tag/v1.1.0',
          assets,
        })
      );
      return;
    }
    if (req.url === '/download/SHA256SUMS.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      const digest = mode === 'mismatch' ? '0'.repeat(64) : validDigest;
      res.end(`${digest}  agy-slate-v1.1.0.zip\n`);
      return;
    }
    if (req.url === '/download/agy-slate-v1.1.0.zip') {
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      res.end(validZip);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  try {
    const mismatchRes = await updater.applyUpdate({
      rootDir,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
      installRunner: async () => {
        runnerCalls += 1;
      },
    });
    assert.equal(mismatchRes.ok, false);
    assert.match(mismatchRes.error, /SHA-256 verification failed/i);
    assert.equal(runnerCalls, 0);

    mode = 'missing-checksum';
    const missingSumRes = await updater.applyUpdate({
      rootDir,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
      installRunner: async () => {
        runnerCalls += 1;
      },
    });
    assert.equal(missingSumRes.ok, false);
    assert.equal(missingSumRes.error, 'missing_checksum_asset');
    assert.equal(runnerCalls, 0);

    mode = 'valid';
    let capturedRoot = null;
    let capturedInfo = null;
    let seenPackageJson = null;
    let concurrentRes = null;

    const validRes = await updater.applyUpdate({
      rootDir,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
      installRunner: async (stagedRoot, info) => {
        runnerCalls += 1;
        capturedRoot = stagedRoot;
        capturedInfo = info;
        seenPackageJson = JSON.parse(fs.readFileSync(path.join(stagedRoot, 'package.json'), 'utf8'));
        const stateBeforeRunner = JSON.parse(fs.readFileSync(path.join(rootDir, 'updater-state.json'), 'utf8'));
        assert.equal(stateBeforeRunner.lastAppliedVersion, '1.1.0');
        assert.ok(stateBeforeRunner.lastCheckedAt);
        concurrentRes = await updater.applyUpdate({
          rootDir,
          apiUrl: `${srv.baseUrl}/releases/latest`,
          allowLoopbackForTest: true,
        });
      },
    });

    assert.equal(validRes.ok, true);
    assert.equal(validRes.applying, true);
    assert.equal(validRes.currentVersion, '1.0.8-beta.2');
    assert.equal(validRes.latestVersion, '1.1.0');
    assert.equal(runnerCalls, 1);
    assert.ok(capturedRoot && path.basename(capturedRoot) === 'agy-slate-v1.1.0');
    assert.equal(capturedInfo.latestVersion, '1.1.0');
    assert.equal(seenPackageJson.version, '1.1.0');
    assert.deepEqual(concurrentRes, { ok: false, error: 'apply_in_progress' });

    const savedState = JSON.parse(fs.readFileSync(path.join(rootDir, 'updater-state.json'), 'utf8'));
    assert.equal(savedState.lastAppliedVersion, '1.1.0');
  } finally {
    await srv.close();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('applyUpdate rejects archives missing required files', async () => {
  const rootDir = makeTempPluginRoot('1.0.8-beta.2');
  const incompleteFiles = buildValidReleaseFiles('1.1.0');
  delete incompleteFiles['cdp.js'];
  const badZip = createStoredZipBuffer(incompleteFiles);
  const badDigest = crypto.createHash('sha256').update(badZip).digest('hex');

  const srv = await startMockServer((req, res) => {
    if (req.url === '/releases/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          tag_name: 'v1.1.0',
          assets: [
            { name: 'agy-slate-v1.1.0.zip', browser_download_url: `${srv.baseUrl}/bad.zip` },
            { name: 'SHA256SUMS.txt', browser_download_url: `${srv.baseUrl}/sums.txt` },
          ],
        })
      );
      return;
    }
    if (req.url === '/sums.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(`${badDigest}  agy-slate-v1.1.0.zip\n`);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/zip' });
    res.end(badZip);
  });

  try {
    let called = false;
    const res = await updater.applyUpdate({
      rootDir,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
      installRunner: async () => {
        called = true;
      },
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /Missing required file.*cdp\.js/i);
    assert.equal(called, false);
  } finally {
    await srv.close();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('tools/install-plugin.cjs parses --preserve-repo-meta and PrismDaemon exposes updater binding', async () => {
  const cli = installer.parseCliArgs(['node', 'install-plugin.cjs', '--install', '--preserve-repo-meta', '--target', '/opt/slate']);
  assert.equal(cli.action, 'install');
  assert.equal(cli.preserveRepoMeta, true);
  assert.equal(cli.targetDir, '/opt/slate');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-daemon-updater-'));
  try {
    const daemon = new PrismDaemon({
      rootDir: path.resolve('.'),
      bundleCachePath: path.join(tmpDir, 'bundle.json'),
      usageCachePath: path.join(tmpDir, 'usage.json'),
      portFile: path.join(tmpDir, 'DevToolsActivePort'),
      silent: true,
      enabledCheck: () => false,
    });
    assert.equal(typeof daemon._isAutoUpdateEnabled, 'function');
    assert.equal(daemon._isAutoUpdateEnabled({ autoUpdate: false }), false);
    assert.equal(daemon._isAutoUpdateEnabled({ autoUpdate: 'off' }), false);
    assert.equal(daemon._isAutoUpdateEnabled({}), true);

    const responses = [];
    const mockEntry = {
      hostDomVerified: true,
      session: {
        closed: false,
        send: async (_method, params) => {
          responses.push(params.expression);
          return {};
        },
      },
    };

    await daemon.handleBindingCall(mockEntry, {
      name: USAGE_BINDING,
      payload: JSON.stringify({ id: 1, action: 'updater', op: 'status' }),
    });
    await daemon.handleBindingCall(mockEntry, {
      name: USAGE_BINDING,
      payload: JSON.stringify({ id: 2, action: 'updater', op: 'unknown' }),
    });

    assert.equal(responses.length, 2);
    const statusMatch = /window\.__agPrismUsageResolve\(1,\s*(.*)\)$/.exec(responses[0]);
    assert.ok(statusMatch);
    const statusPayload = JSON.parse(statusMatch[1]);
    assert.equal(statusPayload.ok, true);
    assert.equal(statusPayload.repo, 'gulush1/agy-slate');
    assert.equal(statusPayload.autoUpdate, true);
    assert.ok(responses[1].includes('"error":"invalid_op"'));

    const unverifiedResponses = [];
    const unverifiedEntry = {
      hostDomVerified: false,
      session: {
        closed: false,
        send: async (_method, params) => {
          unverifiedResponses.push(params.expression);
          return {};
        },
      },
    };
    let applyCalled = false;
    let checkCalled = false;
    const realUpdater = daemon._autoUpdater;
    daemon._autoUpdater = {
      ...realUpdater,
      applyNow: async () => {
        applyCalled = true;
        return { ok: true };
      },
      checkNow: async () => {
        checkCalled = true;
        return { ok: true };
      },
    };
    for (const [id, op] of [[10, 'status'], [11, 'check'], [12, 'apply']]) {
      await daemon.handleBindingCall(unverifiedEntry, {
        name: USAGE_BINDING,
        payload: JSON.stringify({ id, action: 'updater', op }),
      });
    }
    assert.equal(unverifiedResponses.length, 3);
    for (const expr of unverifiedResponses) {
      assert.ok(expr.includes('"error":"unverified_host"'), expr);
    }
    assert.equal(applyCalled, false);
    assert.equal(checkCalled, false);

    let seenCheckOpts = null;
    daemon._autoUpdater = {
      ...realUpdater,
      checkNow: async (callOpts) => {
        seenCheckOpts = callOpts;
        return { ok: true, forced: true };
      },
    };
    await daemon.handleBindingCall(mockEntry, {
      name: USAGE_BINDING,
      payload: JSON.stringify({ id: 13, action: 'updater', op: 'check' }),
    });
    assert.deepEqual(seenCheckOpts, { force: true });
    daemon._autoUpdater = realUpdater;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createAutoUpdater triggers applyNow only when autoUpdate is enabled and supports stop()', async () => {
  const rootDir = makeTempPluginRoot('1.0.8-beta.2');
  const validZip = createStoredZipBuffer(buildValidReleaseFiles('1.1.0'));
  const validDigest = crypto.createHash('sha256').update(validZip).digest('hex');

  const srv = await startMockServer((req, res) => {
    if (req.url === '/releases/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          tag_name: 'v1.1.0',
          html_url: 'https://github.com/gulush1/agy-slate/releases/tag/v1.1.0',
          assets: [
            { name: 'agy-slate-v1.1.0.zip', browser_download_url: `${srv.baseUrl}/pkg.zip` },
            { name: 'SHA256SUMS.txt', browser_download_url: `${srv.baseUrl}/sums.txt` },
          ],
        })
      );
      return;
    }
    if (req.url === '/sums.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(`${validDigest}  agy-slate-v1.1.0.zip\n`);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/zip' });
    res.end(validZip);
  });

  try {
    let applied = 0;
    const disabledInstance = updater.createAutoUpdater({
      rootDir,
      getAutoUpdateEnabled: () => false,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
      startupDelayMs: 10,
      intervalMs: 60000,
      installRunner: async () => {
        applied += 1;
      },
    });
    assert.equal(disabledInstance.getStatus().autoUpdate, false);
    disabledInstance.start();
    await new Promise((r) => setTimeout(r, 80));
    disabledInstance.stop();
    assert.equal(applied, 0);

    const enabledInstance = updater.createAutoUpdater({
      rootDir,
      getAutoUpdateEnabled: () => true,
      apiUrl: `${srv.baseUrl}/releases/latest`,
      allowLoopbackForTest: true,
      startupDelayMs: 10,
      intervalMs: 60000,
      installRunner: async () => {
        applied += 1;
      },
    });
    assert.equal(enabledInstance.getStatus().autoUpdate, true);
    enabledInstance.start();
    await new Promise((r) => setTimeout(r, 150));
    enabledInstance.stop();
    assert.equal(applied, 1);
  } finally {
    await srv.close();
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('extractZipSafe extracts STORE and DEFLATE entries in pure Node', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zip-ok-'));
  const extractDir = path.join(base, 'out');
  fs.mkdirSync(extractDir);
  try {
    const bigText = 'slate '.repeat(5000);
    const zipBuf = createZipBuffer([
      { name: 'pkg/', data: '', externalAttr: (0o040755 << 16) >>> 0 },
      { name: 'pkg/stored.txt', data: 'stored-content', method: 0 },
      { name: 'pkg/deflated.txt', data: bigText, method: 8, externalAttr: (0o100644 << 16) >>> 0 },
      { name: 'pkg/nested/empty.bin', data: Buffer.alloc(0), method: 8 },
    ]);
    const res = updater.extractZipSafe(zipBuf, extractDir);
    assert.equal(res.files, 3);
    assert.equal(fs.readFileSync(path.join(extractDir, 'pkg', 'stored.txt'), 'utf8'), 'stored-content');
    assert.equal(fs.readFileSync(path.join(extractDir, 'pkg', 'deflated.txt'), 'utf8'), bigText);
    assert.equal(fs.readFileSync(path.join(extractDir, 'pkg', 'nested', 'empty.bin')).length, 0);
    assert.equal(updater.MAX_EXTRACTED_BYTES, 60 * 1024 * 1024);
    assert.equal(updater.MAX_ZIP_ENTRIES, 2000);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('extractZipSafe rejects zip-slip entries before writing anything', () => {
  const malicious = [
    '../evil.txt',
    'pkg/../../evil.txt',
    'pkg\\..\\..\\evil.txt',
    '/abs-evil.txt',
    '\\abs-evil.txt',
    'C:/evil.txt',
    'C:evil.txt',
    'pkg/evil\0.txt',
  ];
  for (const badName of malicious) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zip-slip-'));
    const extractDir = path.join(base, 'out');
    fs.mkdirSync(extractDir);
    try {
      const zipBuf = createZipBuffer([
        { name: 'pkg/first.txt', data: 'written-first?' },
        { name: badName, data: 'pwned', rawName: true },
      ]);
      assert.throws(() => updater.extractZipSafe(zipBuf, extractDir), /zip entry|escapes/i, badName);
      assert.deepEqual(listTreeSync(extractDir), [], `nothing written for ${JSON.stringify(badName)}`);
      assert.equal(fs.existsSync(path.join(base, 'evil.txt')), false);
      assert.deepEqual(fs.readdirSync(base), ['out']);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('extractZipSafe rejects Unix symlinks, encrypted entries, and unsupported methods pre-write', () => {
  const cases = [
    {
      entry: { name: 'pkg/link', data: '../../etc/passwd', externalAttr: (0o120777 << 16) >>> 0 },
      re: /Symbolic link/i,
    },
    { entry: { name: 'pkg/secret.txt', data: 'x', flags: 0x1 }, re: /Encrypted/i },
    { entry: { name: 'pkg/bzip.txt', data: 'x', method: 12 }, re: /Unsupported zip compression method 12/i },
    { entry: { name: 'pkg/fifo', data: '', externalAttr: (0o010644 << 16) >>> 0 }, re: /Unsupported file type/i },
  ];
  for (const { entry, re } of cases) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zip-type-'));
    const extractDir = path.join(base, 'out');
    fs.mkdirSync(extractDir);
    try {
      const zipBuf = createZipBuffer([{ name: 'pkg/first.txt', data: 'first' }, entry]);
      assert.throws(() => updater.extractZipSafe(zipBuf, extractDir), re);
      assert.deepEqual(listTreeSync(extractDir), []);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('extractZipSafe rejects corrupt CRC, duplicate entries, and non-zip input pre-write', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-zip-corrupt-'));
  const extractDir = path.join(base, 'out');
  fs.mkdirSync(extractDir);
  try {
    const good = createZipBuffer([{ name: 'a.txt', data: 'hello world' }, { name: 'b.txt', data: 'second' }]);
    const corrupt = Buffer.from(good);
    const idx = corrupt.indexOf(Buffer.from('second'));
    corrupt[idx] = 'X'.charCodeAt(0);
    assert.throws(() => updater.extractZipSafe(corrupt, extractDir), /CRC-32 mismatch/i);
    assert.deepEqual(listTreeSync(extractDir), []);

    const dup = createZipBuffer([{ name: 'a.txt', data: '1' }, { name: 'A.txt', data: '2' }, { name: 'a.txt', data: '3' }]);
    assert.throws(() => updater.extractZipSafe(dup, extractDir), /Duplicate zip entry/i);
    assert.deepEqual(listTreeSync(extractDir), []);

    assert.throws(() => updater.extractZipSafe(Buffer.from('definitely not a zip archive at all'), extractDir), /Invalid zip/i);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('applyUpdate rejects staged package version that does not match the release tag', async () => {
  const rootDir = makeTempPluginRoot('1.0.8-beta.2');
  const zipBuf = createZipBuffer(buildValidReleaseFiles('1.0.9', 'agy-slate-v1.1.0/'), { defaultMethod: 8 });
  const { fetchImpl } = makeReleaseMockFetch(zipBuf);
  let runnerCalls = 0;
  try {
    const res = await updater.applyUpdate({
      rootDir,
      fetchImpl,
      installRunner: async () => {
        runnerCalls += 1;
      },
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /Staged version mismatch: expected 1\.1\.0, got 1\.0\.9/);
    assert.equal(runnerCalls, 0);
    const state = JSON.parse(fs.readFileSync(path.join(rootDir, 'updater-state.json'), 'utf8'));
    assert.notEqual(state.lastAppliedVersion, '1.1.0');

    const okZip = createZipBuffer(buildValidReleaseFiles('1.1.0', 'agy-slate-v1.1.0/'), { defaultMethod: 8 });
    const okRes = await updater.applyUpdate({
      rootDir,
      fetchImpl: makeReleaseMockFetch(okZip).fetchImpl,
      installRunner: async () => {
        runnerCalls += 1;
      },
    });
    assert.equal(okRes.ok, true);
    assert.equal(runnerCalls, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('fetch timeouts abort hung requests and release the apply mutex', async () => {
  const rootDir = makeTempPluginRoot('1.0.8-beta.2');
  const zipBuf = createZipBuffer(buildValidReleaseFiles('1.1.0'));
  try {
    const hungAsset = makeReleaseMockFetch(zipBuf, { hang: (url) => url === GH_ZIP });
    const t0 = Date.now();
    const res = await updater.applyUpdate({
      rootDir,
      fetchImpl: hungAsset.fetchImpl,
      timeoutMs: 200,
      assetTimeoutMs: 150,
      installRunner: async () => {
        throw new Error('runner must not be called');
      },
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /timed out/i);
    assert.ok(Date.now() - t0 < 5000);
    assert.ok(hungAsset.calls.includes(GH_ZIP));

    const hungApi = makeReleaseMockFetch(zipBuf, { hang: (url) => url === GH_API });
    const res2 = await updater.applyUpdate({
      rootDir,
      fetchImpl: hungApi.fetchImpl,
      timeoutMs: 120,
    });
    assert.equal(res2.ok, false);
    assert.match(res2.error, /timed out/i);

    let ran = 0;
    const res3 = await updater.applyUpdate({
      rootDir,
      fetchImpl: makeReleaseMockFetch(zipBuf).fetchImpl,
      installRunner: async () => {
        ran += 1;
      },
    });
    assert.notEqual(res3.error, 'apply_in_progress');
    assert.equal(res3.ok, true);
    assert.equal(ran, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('cleanupStaleUpdateTempDirsSync removes only stale agy-slate-upd-* directories', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-cleanup-root-'));
  try {
    const stale = path.join(tmpDir, 'agy-slate-upd-stale');
    const fresh = path.join(tmpDir, 'agy-slate-upd-fresh');
    const unrelated = path.join(tmpDir, 'other-stale');
    for (const d of [stale, fresh, unrelated]) {
      fs.mkdirSync(path.join(d, 'extracted'), { recursive: true });
    }
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
    fs.utimesSync(stale, old, old);
    fs.utimesSync(unrelated, old, old);
    const removed = updater.cleanupStaleUpdateTempDirsSync({ tmpDir });
    assert.equal(removed, 1);
    assert.equal(fs.existsSync(stale), false);
    assert.equal(fs.existsSync(fresh), true);
    assert.equal(fs.existsSync(unrelated), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
