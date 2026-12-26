import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import { loadTs } from './_load-ts.mjs';

const {
  UPDATE_REPO,
  RELEASES_API_URL,
  MAX_EXTRACTED_BYTES,
  STAGE_DIR_PREFIX,
  compareSemver,
  parseSha256Sums,
  isAllowedUpdateUrl,
  extractZipSafe,
  cleanupStaleUpdateTempDirsSync,
  resolveAndVerifyStagedRootSync,
  readCurrentVersionSync,
  checkForUpdate,
  applyUpdate,
  createAutoUpdater,
} = await loadTs('src/daemon/auto-updater.ts');

const { createSwarmReader } = await loadTs('src/daemon/swarm-reader.ts');

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = (CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeTempDir(prefix = 'agy-slate-updater-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildTestZip(entries) {
  const localParts = [];
  const cdParts = [];
  let localOffset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content ?? '', 'utf8');
    const method = entry.method ?? 8;
    const compBuf = method === 0 ? rawBuf : zlib.deflateRawSync(rawBuf);
    const entryCrc = entry.crcOverride !== undefined ? entry.crcOverride : crc32(rawBuf);
    const uncompSize = entry.uncompSizeOverride !== undefined ? entry.uncompSizeOverride : rawBuf.length;
    const unixMode = entry.unixMode !== undefined ? entry.unixMode : entry.name.endsWith('/') ? 0o040755 : 0o100644;
    const extAttr = ((unixMode & 0xffff) << 16) >>> 0;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0, 12);
    lfh.writeUInt32LE(entryCrc >>> 0, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(uncompSize >>> 0, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE((3 << 8) | 20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(entryCrc >>> 0, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(uncompSize >>> 0, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(extAttr, 38);
    cdh.writeUInt32LE(localOffset, 42);

    localParts.push(lfh, nameBuf, compBuf);
    cdParts.push(cdh, nameBuf);
    localOffset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildValidReleaseZip(version = '2.0.1', prefix = '') {
  const p = prefix ? `${prefix.replace(/\/+$/, '')}/` : '';
  return buildTestZip([
    { name: `${p}package.json`, content: JSON.stringify({ name: 'agy-slate', version }), method: 0 },
    { name: `${p}plugin.json`, content: JSON.stringify({ name: 'agy-slate', version }), method: 8 },
    { name: `${p}dist/runtime.js`, content: 'window.__slateV2 = true;\n', method: 8 },
    { name: `${p}dist/agy-slate-daemon.mjs`, content: 'export const daemon = true;\n', method: 8 },
    { name: `${p}tools/install-plugin.mjs`, content: 'console.log("installed");\n', method: 0 },
  ]);
}

describe('auto-updater pure helpers', () => {
  it('compareSemver orders stable, v-prefixed, and prerelease versions accurately', () => {
    assert.equal(compareSemver('2.0.0', '2.0.0'), 0);
    assert.equal(compareSemver('v2.0.0', '2.0.0'), 0);
    assert.equal(compareSemver('v2.0.1', '2.0.0'), 1);
    assert.equal(compareSemver('1.9.9', '2.0.0'), -1);
    assert.equal(compareSemver('2.0.0-alpha.1', '2.0.0'), -1);
    assert.equal(compareSemver('2.0.0', '2.0.0-rc.1'), 1);
    assert.equal(compareSemver('2.0.0-alpha.2', '2.0.0-alpha.1'), 1);
    assert.equal(compareSemver('2.0.0-alpha.10', '2.0.0-alpha.2'), 1);
    assert.equal(compareSemver('2.0.0-beta.1', '2.0.0-alpha.9'), 1);
    assert.equal(compareSemver('2.0.0+build.1', '2.0.0+build.2'), 0);
    assert.throws(() => compareSemver('not-a-version', '2.0.0'));
  });

  it('parseSha256Sums validates 64-hex digests, normalizes ./ and backslashes, and rejects conflicting entries', () => {
    const hashA = 'a'.repeat(64);
    const hashB = 'B'.repeat(64);
    const sums = [
      '# release checksums',
      `${hashA}  ./agy-slate-v2.0.1.zip`,
      `${hashB} *release\\other.zip`,
    ].join('\n');

    assert.equal(parseSha256Sums(sums, 'agy-slate-v2.0.1.zip'), hashA);
    assert.equal(parseSha256Sums(sums, './release/other.zip'), hashB.toLowerCase());
    assert.equal(parseSha256Sums('12345  agy-slate-v2.0.1.zip', 'agy-slate-v2.0.1.zip'), null);
    assert.equal(parseSha256Sums(`${'z'.repeat(64)}  agy-slate-v2.0.1.zip`, 'agy-slate-v2.0.1.zip'), null);
    assert.equal(
      parseSha256Sums(`${hashA}  agy-slate-v2.0.1.zip\n${'c'.repeat(64)}  agy-slate-v2.0.1.zip`, 'agy-slate-v2.0.1.zip'),
      null,
    );
  });

  it('isAllowedUpdateUrl enforces HTTPS, allowlisted GitHub hosts, and no URL credentials', () => {
    assert.equal(isAllowedUpdateUrl(RELEASES_API_URL), true);
    assert.equal(isAllowedUpdateUrl('https://github.com/gulush1/agy-slate/releases/download/v2.0.1/agy-slate-v2.0.1.zip'), true);
    assert.equal(isAllowedUpdateUrl('https://objects.githubusercontent.com/github-production-release-asset/123'), true);
    assert.equal(isAllowedUpdateUrl('https://release-assets.githubusercontent.com/github-production-release-asset/123'), true);
    assert.equal(isAllowedUpdateUrl('https://codeload.github.com/gulush1/agy-slate/zip/refs/tags/v2.0.1'), true);

    assert.equal(isAllowedUpdateUrl('http://api.github.com/repos/gulush1/agy-slate/releases/latest'), false);
    assert.equal(isAllowedUpdateUrl('https://evil.example.com/agy-slate-v2.0.1.zip'), false);
    assert.equal(isAllowedUpdateUrl('https://token@api.github.com/repos/gulush1/agy-slate/releases/latest'), false);
    assert.equal(isAllowedUpdateUrl('https://user:pass@github.com/gulush1/agy-slate'), false);
    assert.equal(isAllowedUpdateUrl('https://api.github.com:8443/repos/gulush1/agy-slate/releases/latest'), false);
    assert.equal(isAllowedUpdateUrl('http://127.0.0.1:9999/release.zip', false), false);
    assert.equal(isAllowedUpdateUrl('http://127.0.0.1:9999/release.zip', true), true);
  });
});

describe('extractZipSafe & staged root verification', () => {
  it('extracts valid stored + deflate entries and verifies flat and single-folder staged roots', () => {
    const tmp = makeTempDir();
    try {
      const flatDir = path.join(tmp, 'flat');
      extractZipSafe(buildValidReleaseZip('2.0.1'), flatDir);
      const resolvedFlat = resolveAndVerifyStagedRootSync(flatDir, '2.0.1');
      assert.equal(resolvedFlat, flatDir);
      assert.equal(fs.readFileSync(path.join(resolvedFlat, 'dist', 'runtime.js'), 'utf8'), 'window.__slateV2 = true;\n');

      const wrappedDir = path.join(tmp, 'wrapped');
      extractZipSafe(buildValidReleaseZip('2.0.1', 'agy-slate'), wrappedDir);
      const resolvedWrapped = resolveAndVerifyStagedRootSync(wrappedDir, 'v2.0.1');
      assert.equal(resolvedWrapped, path.join(wrappedDir, 'agy-slate'));
      assert.throws(() => resolveAndVerifyStagedRootSync(wrappedDir, '2.0.2'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('rejects ../ zip-slip, absolute/drive paths, symlink mode 0o120000, corrupted CRC-32, and oversized archives before writing', () => {
    const tmp = makeTempDir();
    try {
      const badCases = [
        buildTestZip([
          { name: 'ok.txt', content: 'safe' },
          { name: '../escaped.txt', content: 'pwn' },
        ]),
        buildTestZip([{ name: '..\\escaped-win.txt', content: 'pwn' }]),
        buildTestZip([{ name: '/etc/passwd', content: 'pwn' }]),
        buildTestZip([{ name: 'C:/Windows/win.ini', content: 'pwn' }]),
        buildTestZip([
          { name: 'ok.txt', content: 'safe' },
          { name: 'link.js', content: '../secret', unixMode: 0o120777 },
        ]),
        buildTestZip([
          { name: 'ok.txt', content: 'safe' },
          { name: 'bad-crc.txt', content: 'tampered', crcOverride: 0x12345678 },
        ]),
        buildTestZip([{ name: 'huge.bin', content: 'abc', method: 8, uncompSizeOverride: MAX_EXTRACTED_BYTES + 10 }]),
      ];

      badCases.forEach((zipBuf, idx) => {
        const dest = path.join(tmp, `case-${idx}`);
        assert.throws(() => extractZipSafe(zipBuf, dest));
        assert.equal(fs.existsSync(dest), false, `case ${idx} should not have created destination files`);
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('cleans up stale agy-slate-upd-* temp directories and resolves current version fallbacks', () => {
    const tmp = makeTempDir();
    try {
      const staleDir = fs.mkdtempSync(path.join(tmp, STAGE_DIR_PREFIX));
      const freshDir = fs.mkdtempSync(path.join(tmp, STAGE_DIR_PREFIX));
      const oldTime = new Date(Date.now() - 10_000);
      fs.utimesSync(staleDir, oldTime, oldTime);

      cleanupStaleUpdateTempDirsSync(tmp, 2_000);
      assert.equal(fs.existsSync(staleDir), false);
      assert.equal(fs.existsSync(freshDir), true);

      const pluginRoot = path.join(tmp, 'plugin-root');
      fs.mkdirSync(path.join(pluginRoot, 'dist'), { recursive: true });
      fs.writeFileSync(path.join(pluginRoot, 'dist', 'build-meta.json'), JSON.stringify({ version: '2.0.3' }));
      assert.equal(readCurrentVersionSync(pluginRoot), '2.0.3');
      fs.writeFileSync(path.join(pluginRoot, 'plugin.json'), JSON.stringify({ version: '2.0.4' }));
      assert.equal(readCurrentVersionSync(pluginRoot), '2.0.4');
      fs.writeFileSync(path.join(pluginRoot, 'package.json'), JSON.stringify({ version: '2.0.5' }));
      assert.equal(readCurrentVersionSync(pluginRoot), '2.0.5');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('checkForUpdate, applyUpdate & createAutoUpdater', () => {
  it('fails closed on SHA-256 mismatch and blocks redirects to untrusted hosts', async () => {
    const tmp = makeTempDir();
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'agy-slate', version: '2.0.0' }));
      const zipBuf = buildValidReleaseZip('2.0.1');
      const wrongSha = `${'f'.repeat(64)}  agy-slate-v2.0.1.zip\n`;

      const releasePayload = {
        tag_name: 'v2.0.1',
        draft: false,
        prerelease: false,
        html_url: 'https://github.com/gulush1/agy-slate/releases/tag/v2.0.1',
        published_at: '2026-12-26T15:00:00Z',
        assets: [
          {
            name: 'agy-slate-v2.0.1.zip',
            browser_download_url: 'https://github.com/gulush1/agy-slate/releases/download/v2.0.1/agy-slate-v2.0.1.zip',
            size: zipBuf.length,
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url: 'https://github.com/gulush1/agy-slate/releases/download/v2.0.1/SHA256SUMS.txt',
            size: Buffer.byteLength(wrongSha),
          },
        ],
      };

      let installerCalled = false;
      const fetchMismatch = async (url) => {
        if (url === RELEASES_API_URL) return new Response(JSON.stringify(releasePayload), { status: 200 });
        if (String(url).endsWith('SHA256SUMS.txt')) return new Response(wrongSha, { status: 200 });
        if (String(url).endsWith('agy-slate-v2.0.1.zip')) return new Response(zipBuf, { status: 200 });
        return new Response('not found', { status: 404 });
      };

      const checkRes = await checkForUpdate({ rootDir: tmp, fetchImpl: fetchMismatch });
      assert.equal(checkRes.ok, true);
      assert.equal(checkRes.repo, UPDATE_REPO);
      assert.equal(checkRes.updateAvailable, true);
      assert.equal(checkRes.latestVersion, '2.0.1');

      const applyRes = await applyUpdate({
        rootDir: tmp,
        tmpRoot: path.join(tmp, 'tmp'),
        fetchImpl: fetchMismatch,
        installRunner: () => {
          installerCalled = true;
        },
      });
      assert.equal(applyRes.ok, false);
      assert.equal(installerCalled, false);
      assert.match(applyRes.error ?? '', /SHA-256/i);

      const fetchEvilRedirect = async (url) => {
        if (url === RELEASES_API_URL) {
          return new Response(null, {
            status: 302,
            headers: { Location: 'https://evil.example.com/releases/latest' },
          });
        }
        return new Response('{}', { status: 200 });
      };
      const redirectRes = await checkForUpdate({ rootDir: tmp, fetchImpl: fetchEvilRedirect });
      assert.equal(redirectRes.ok, false);
      assert.match(redirectRes.error ?? '', /redirect/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('completes happy-path check + apply via safe GitHub redirect and createAutoUpdater controller', async () => {
    const tmp = makeTempDir();
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'agy-slate', version: '2.0.0' }));
      const zipBuf = buildValidReleaseZip('2.0.1', 'agy-slate');
      const realHash = crypto.createHash('sha256').update(zipBuf).digest('hex');
      const sumsText = `${realHash}  agy-slate-v2.0.1.zip\n`;

      const releasePayload = {
        tag_name: 'v2.0.1',
        draft: false,
        prerelease: false,
        html_url: 'https://github.com/gulush1/agy-slate/releases/tag/v2.0.1',
        published_at: '2026-12-26T15:00:00Z',
        assets: [
          {
            name: 'agy-slate-v2.0.1.zip',
            browser_download_url: 'https://github.com/gulush1/agy-slate/releases/download/v2.0.1/agy-slate-v2.0.1.zip',
            size: zipBuf.length,
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url: 'https://github.com/gulush1/agy-slate/releases/download/v2.0.1/SHA256SUMS.txt',
            size: Buffer.byteLength(sumsText),
          },
        ],
      };

      const cdnAssetUrl = 'https://release-assets.githubusercontent.com/github-production-release-asset/999/agy-slate-v2.0.1.zip';
      const fetchHappy = async (url) => {
        if (url === RELEASES_API_URL) return new Response(JSON.stringify(releasePayload), { status: 200 });
        if (String(url).endsWith('SHA256SUMS.txt')) return new Response(sumsText, { status: 200 });
        if (String(url).endsWith('/releases/download/v2.0.1/agy-slate-v2.0.1.zip')) {
          return new Response(null, { status: 302, headers: { Location: cdnAssetUrl } });
        }
        if (url === cdnAssetUrl) return new Response(zipBuf, { status: 200 });
        return new Response('not found', { status: 404 });
      };

      const installedCalls = [];
      const updater = createAutoUpdater({
        rootDir: tmp,
        tmpRoot: path.join(tmp, 'stage-tmp'),
        getAutoUpdateEnabled: () => true,
        fetchImpl: fetchHappy,
        installRunner: (stagedRoot, info) => {
          assert.equal(fs.existsSync(path.join(stagedRoot, 'tools', 'install-plugin.mjs')), true);
          assert.equal(fs.existsSync(path.join(stagedRoot, 'dist', 'agy-slate-daemon.mjs')), true);
          installedCalls.push(info);
        },
      });

      const checked = await updater.checkNow({ force: true });
      assert.equal(checked.ok, true);
      assert.equal(checked.currentVersion, '2.0.0');
      assert.equal(checked.latestVersion, '2.0.1');
      assert.equal(checked.updateAvailable, true);

      const applied = await updater.applyNow();
      assert.equal(applied.ok, true);
      assert.equal(applied.applying, true);
      assert.equal(applied.latestVersion, '2.0.1');
      assert.equal(installedCalls.length, 1);
      assert.equal(installedCalls[0].targetVersion, '2.0.1');
      assert.equal(installedCalls[0].rootDir, tmp);

      const statusAfter = updater.getStatus();
      assert.equal(statusAfter.lastAppliedVersion, '2.0.1');
      assert.equal(statusAfter.error, null);
      updater.stop();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('swarm-reader active worker filtering', () => {
  it('hides done/waiting/stopped/killed workers, counts only working in liveCount, and recognizes natural Done:/Готово: posts', () => {
    const brainRoot = makeTempDir('agy-slate-swarm-test-');
    try {
      const convId = '11111111-2222-3333-4444-555555555555';
      const swarmDir = path.join(brainRoot, convId, '.system_generated', 'swarm');
      fs.mkdirSync(swarmDir, { recursive: true });

      fs.writeFileSync(
        path.join(swarmDir, 'plan.json'),
        JSON.stringify({
          title: 'Release Wave',
          groups: [
            {
              id: 'wave-1',
              title: 'Wave 1',
              items: [
                { owner: 'worker-active', title: 'Active slice' },
                { owner: 'worker-done-natural', title: 'Done slice' },
                { owner: 'worker-killed', title: 'Killed slice' },
              ],
            },
          ],
        }),
      );

      fs.writeFileSync(
        path.join(swarmDir, 'members.json'),
        JSON.stringify({
          members: {
            coordinator: { role: 'coordinator', state: 'working' },
            'worker-active': { state: 'working', model: 'gemini-4-carbon-high', summary: 'Editing daemon' },
            'worker-waiting': { state: 'waiting', model: 'gemini-3.1-pro' },
            'worker-done-natural': { state: 'waiting', model: 'gemini-3.1-pro' },
            'worker-killed': { state: 'working', killed: true, model: 'gemini-3.1-pro' },
            'worker-error': { state: 'error', model: 'claude-sonnet-4-6', summary: 'Build error' },
          },
        }),
      );

      const boardLines = [
        JSON.stringify({ seq: 1, agent: 'worker-done-natural', text: '@coordinator **Done:** Edited 4 files cleanly' }),
      ];
      fs.writeFileSync(path.join(swarmDir, 'board.jsonl'), `${boardLines.join('\n')}\n`);

      const reader = createSwarmReader(brainRoot);
      const res = reader.read({ conversationId: convId });
      assert.ok(res.swarm);
      assert.equal(res.swarm.liveCount, 1);
      assert.equal(res.swarm.totalTasks, 3);
      assert.equal(res.swarm.doneTasks, 2);
      assert.deepEqual(
        res.swarm.workers.map((w) => w.name),
        ['worker-error', 'worker-active'],
      );
    } finally {
      fs.rmSync(brainRoot, { recursive: true, force: true });
    }
  });
});
