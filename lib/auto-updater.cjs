'use strict';

/**
 * Obsidian Prism / Slate GitHub Releases Auto-Updater (lib/auto-updater.cjs)
 * Zero-dependency release checker, fail-closed SHA-256 verifier, pure-Node zip extractor
 * (pre-write zip-slip / symlink rejection), and detached installer.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');

const UPDATE_REPO = 'gulush1/agy-slate';
const RELEASES_API_URL = 'https://api.github.com/repos/gulush1/agy-slate/releases/latest';
const ALLOWED_UPDATE_HOSTS = Object.freeze(
  new Set([
    'api.github.com',
    'github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
  ])
);
const DEFAULT_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const MAX_METADATA_BYTES = 2 * 1024 * 1024;
const MAX_CHECKSUM_BYTES = 256 * 1024;
const MAX_REDIRECT_HOPS = 5;
const MAX_EXTRACTED_BYTES = 60 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2000;
const DEFAULT_FETCH_TIMEOUT_MS = 15000;
const DEFAULT_ASSET_TIMEOUT_MS = 30000;
const STAGE_DIR_PREFIX = 'agy-slate-upd-';
const STALE_STAGE_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CDH_SIG = 0x02014b50;
const ZIP_LFH_SIG = 0x04034b50;
const ZIP_EOCD_MAX_SCAN = 65557;
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
const S_IFLNK = 0o120000;
const ASSET_NAME_RE = /^agy-slate-v[\d.]+(?:-[a-z0-9.]+)?\.zip$/i;
const REQUIRED_STAGE_FILES = Object.freeze([
  'package.json',
  'plugin.json',
  'tools/install-plugin.cjs',
  'style.css',
  'cdp.js',
]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

let applyMutexActive = false;

function parseSemverParts(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i.exec(trimmed);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = match[2] !== undefined ? Number(match[2]) : 0;
  const patch = match[3] !== undefined ? Number(match[3]) : 0;
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }
  const pre = match[4] ? match[4].split('.').filter((s) => s.length > 0) : [];
  return { major, minor, patch, pre };
}

function compareSemver(a, b) {
  const pa = parseSemverParts(String(a || ''));
  const pb = parseSemverParts(String(b || ''));
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  const aHasPre = pa.pre.length > 0;
  const bHasPre = pb.pre.length > 0;
  if (!aHasPre && !bHasPre) return 0;
  if (!aHasPre && bHasPre) return 1;
  if (aHasPre && !bHasPre) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= pa.pre.length) return -1;
    if (i >= pb.pre.length) return 1;
    const idA = pa.pre[i];
    const idB = pb.pre[i];
    if (idA === idB) continue;
    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const nA = Number(idA);
      const nB = Number(idB);
      if (nA !== nB) return nA > nB ? 1 : -1;
      continue;
    }
    if (numA !== numB) return numA ? -1 : 1;
    return idA > idB ? 1 : -1;
  }
  return 0;
}

function parseSha256Sums(rawText, assetName) {
  if (typeof rawText !== 'string' || typeof assetName !== 'string') return null;
  const target = assetName.trim();
  if (!target || target.includes('/') || target.includes('\\')) return null;
  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match) continue;
    const fileField = match[2].trim();
    const normalized = fileField.replace(/\\/g, '/').replace(/^\.\//, '');
    if (normalized === target || path.posix.basename(normalized) === target) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

function isAllowedUpdateUrl(rawUrl, allowLoopbackForTest = false) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (allowLoopbackForTest === true && LOOPBACK_HOSTS.has(host)) {
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.port) return false;
  return ALLOWED_UPDATE_HOSTS.has(host);
}

function readPackageVersionSync(rootDir) {
  if (!rootDir) return '0.0.0';
  try {
    const pkgPath = path.join(path.resolve(rootDir), 'package.json');
    const st = fs.lstatSync(pkgPath);
    if (st.isSymbolicLink() || !st.isFile()) return '0.0.0';
    const raw = fs.readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.version === 'string' && parsed.version.trim()) {
      return parsed.version.trim().replace(/^v/i, '');
    }
  } catch {}
  return '0.0.0';
}

function resolveStatePath(rootDir, statePath) {
  if (typeof statePath === 'string' && statePath.trim()) {
    return path.resolve(statePath.trim());
  }
  return path.join(path.resolve(rootDir), 'updater-state.json');
}

function readUpdaterStateSync(resolvedStatePath) {
  if (!resolvedStatePath) return {};
  try {
    const st = fs.lstatSync(resolvedStatePath);
    if (st.isSymbolicLink() || !st.isFile()) return {};
    const raw = fs.readFileSync(resolvedStatePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {}
  return {};
}

function writeUpdaterStateAtomicSync(resolvedStatePath, nextState) {
  if (!resolvedStatePath) return;
  const dir = path.dirname(resolvedStatePath);
  fs.mkdirSync(dir, { recursive: true });
  try {
    const existing = fs.lstatSync(resolvedStatePath);
    if (existing.isSymbolicLink()) {
      throw new Error('Refusing symlink updater state file');
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  const tmpPath = `${resolvedStatePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(nextState, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, resolvedStatePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

function getHeaderValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      return headers[key];
    }
  }
  return null;
}

function normalizeTimeoutMs(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

const RESPONSE_SIGNALS = new WeakMap();

function raceAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    Promise.resolve(promise).catch(() => {});
    return Promise.reject(signal.reason || new Error('aborted'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason || new Error('aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function fetchWithSafeRedirects(fetchImpl, initialUrl, {
  headers = {},
  allowLoopbackForTest = false,
  maxHops = MAX_REDIRECT_HOPS,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch implementation unavailable');
  }
  const controller = new AbortController();
  const signal = controller.signal;
  const resolvedTimeoutMs = normalizeTimeoutMs(timeoutMs, DEFAULT_FETCH_TIMEOUT_MS);
  const timer = setTimeout(() => {
    controller.abort(new Error(`Update request timed out after ${resolvedTimeoutMs}ms`));
  }, resolvedTimeoutMs);
  const cleanup = () => clearTimeout(timer);
  let currentUrl = initialUrl;
  try {
    for (let hop = 0; hop <= maxHops; hop += 1) {
      if (!isAllowedUpdateUrl(currentUrl, allowLoopbackForTest)) {
        throw new Error(`Disallowed update URL: ${currentUrl}`);
      }
      const reqHeaders = hop === 0
        ? { ...headers }
        : { 'User-Agent': headers['User-Agent'] || 'agy-slate-updater' };
      if (signal.aborted) {
        throw new Error(`Update request timed out: ${currentUrl}`);
      }
      let res;
      try {
        res = await raceAbort(fetchImpl(currentUrl, {
          method: 'GET',
          headers: reqHeaders,
          redirect: 'manual',
          signal,
        }), signal);
      } catch (err) {
        if (signal.aborted) {
          throw new Error(`Update request timed out: ${currentUrl}`);
        }
        throw err;
      }
      if (REDIRECT_STATUSES.has(res.status)) {
        const location = getHeaderValue(res.headers, 'location');
        if (res.body && typeof res.body.cancel === 'function') {
          await res.body.cancel().catch(() => {});
        }
        if (!location) {
          throw new Error(`Redirect (${res.status}) missing location header`);
        }
        if (hop >= maxHops) {
          throw new Error(`Exceeded maximum redirect hops (${maxHops})`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      if (res && typeof res === 'object' && res.status === 200) {
        RESPONSE_SIGNALS.set(res, { signal, cleanup });
      } else {
        cleanup();
      }
      return res;
    }
    throw new Error(`Exceeded maximum redirect hops (${maxHops})`);
  } catch (err) {
    cleanup();
    throw err;
  }
}

async function readResponseBufferBounded(res, maxBytes) {
  const entry = res && typeof res === 'object' ? RESPONSE_SIGNALS.get(res) || null : null;
  const signal = entry && entry.signal ? entry.signal : entry;
  const cleanup = entry && typeof entry.cleanup === 'function' ? entry.cleanup : null;
  try {
    return await raceAbort(readResponseBufferBoundedInner(res, maxBytes), signal);
  } catch (err) {
    if (signal && signal.aborted) {
      if (res.body && typeof res.body.cancel === 'function') {
        try {
          await res.body.cancel();
        } catch {}
      }
      throw new Error('Update response body timed out');
    }
    throw err;
  } finally {
    if (cleanup) cleanup();
  }
}

async function readResponseBufferBoundedInner(res, maxBytes) {
  const contentLengthRaw = getHeaderValue(res.headers, 'content-length');
  if (contentLengthRaw !== null && contentLengthRaw !== undefined && contentLengthRaw !== '') {
    const contentLength = Number(contentLengthRaw);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error(`Response exceeds size limit (${contentLength} > ${maxBytes})`);
    }
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
        total += buf.length;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {}
          throw new Error(`Response exceeds size limit (${total} > ${maxBytes})`);
        }
        chunks.push(buf);
      }
    }
    return Buffer.concat(chunks, total);
  }
  if (typeof res.arrayBuffer === 'function') {
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length > maxBytes) {
      throw new Error(`Response exceeds size limit (${buf.length} > ${maxBytes})`);
    }
    return buf;
  }
  if (typeof res.text === 'function') {
    const txt = await res.text();
    const buf = Buffer.from(txt, 'utf8');
    if (buf.length > maxBytes) {
      throw new Error(`Response exceeds size limit (${buf.length} > ${maxBytes})`);
    }
    return buf;
  }
  throw new Error('Unsupported response body');
}

function normalizeReleaseMetadata(release) {
  const tagRaw = typeof release?.tag_name === 'string' ? release.tag_name.trim() : '';
  const latestVersion = tagRaw ? tagRaw.replace(/^v/i, '') : null;
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const zipAsset = assets.find((a) => a && typeof a.name === 'string' && ASSET_NAME_RE.test(a.name)) || null;
  const shaAsset = assets.find((a) => a && a.name === 'SHA256SUMS.txt') || null;
  return {
    latestVersion,
    releaseUrl: typeof release?.html_url === 'string' ? release.html_url : null,
    publishedAt: typeof release?.published_at === 'string' ? release.published_at : null,
    releaseNotes: typeof release?.body === 'string' ? release.body : null,
    assetName: zipAsset ? zipAsset.name : null,
    assetUrl: zipAsset && typeof zipAsset.browser_download_url === 'string' ? zipAsset.browser_download_url : null,
    sha256Url: shaAsset && typeof shaAsset.browser_download_url === 'string' ? shaAsset.browser_download_url : null,
  };
}

function buildCheckResult({
  ok,
  currentVersion,
  latestVersion,
  updateAvailable,
  releaseUrl,
  publishedAt,
  releaseNotes,
  assetName,
  assetUrl,
  sha256Url,
  checkedAt,
  error,
}) {
  return {
    ok,
    repo: UPDATE_REPO,
    currentVersion,
    latestVersion: latestVersion || null,
    updateAvailable: Boolean(updateAvailable),
    releaseUrl: releaseUrl || null,
    publishedAt: publishedAt || null,
    releaseNotes: releaseNotes || null,
    assetName: assetName || null,
    assetUrl: assetUrl || null,
    sha256Url: sha256Url || null,
    checkedAt,
    applying: false,
    error: error || null,
  };
}

async function checkForUpdate(opts = {}) {
  const rootDir = path.resolve(opts.rootDir || process.cwd());
  const resolvedStatePath = resolveStatePath(rootDir, opts.statePath);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const force = Boolean(opts.force);
  const allowLoopbackForTest = Boolean(opts.allowLoopbackForTest);
  const apiUrl = typeof opts.apiUrl === 'string' && opts.apiUrl.trim() ? opts.apiUrl.trim() : RELEASES_API_URL;
  const currentVersion = readPackageVersionSync(rootDir);
  const prevState = readUpdaterStateSync(resolvedStatePath);
  const checkedAt = new Date().toISOString();

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'agy-slate-updater',
  };
  if (!force && typeof prevState.etag === 'string' && prevState.etag.trim()) {
    headers['If-None-Match'] = prevState.etag.trim();
  }

  try {
    const res = await fetchWithSafeRedirects(fetchImpl, apiUrl, {
      headers,
      allowLoopbackForTest,
      timeoutMs: normalizeTimeoutMs(opts.timeoutMs, DEFAULT_FETCH_TIMEOUT_MS),
    });

    if (res.status === 304) {
      const cachedLatest = typeof prevState.latestVersion === 'string' ? prevState.latestVersion : null;
      const updateAvailable = Boolean(cachedLatest && compareSemver(cachedLatest, currentVersion) > 0);
      const nextState = {
        ...prevState,
        lastCheckedAt: checkedAt,
        lastError: null,
      };
      writeUpdaterStateAtomicSync(resolvedStatePath, nextState);
      return buildCheckResult({
        ok: true,
        currentVersion,
        latestVersion: cachedLatest,
        updateAvailable,
        releaseUrl: prevState.releaseUrl,
        publishedAt: prevState.publishedAt,
        releaseNotes: prevState.releaseNotes,
        assetName: prevState.assetName,
        assetUrl: prevState.assetUrl,
        sha256Url: prevState.sha256Url,
        checkedAt,
        error: null,
      });
    }

    if (!res.ok) {
      const errMsg = `HTTP ${res.status}`;
      try {
        writeUpdaterStateAtomicSync(resolvedStatePath, {
          ...prevState,
          lastCheckedAt: checkedAt,
          lastError: errMsg,
        });
      } catch {}
      return buildCheckResult({
        ok: false,
        currentVersion,
        latestVersion: prevState.latestVersion || null,
        updateAvailable: false,
        releaseUrl: prevState.releaseUrl,
        publishedAt: prevState.publishedAt,
        releaseNotes: prevState.releaseNotes,
        assetName: prevState.assetName,
        assetUrl: prevState.assetUrl,
        sha256Url: prevState.sha256Url,
        checkedAt,
        error: errMsg,
      });
    }

    const bodyBuf = await readResponseBufferBounded(res, MAX_METADATA_BYTES);
    const release = JSON.parse(bodyBuf.toString('utf8'));
    const meta = normalizeReleaseMetadata(release);
    const etagRaw = getHeaderValue(res.headers, 'etag');
    const etag = typeof etagRaw === 'string' && etagRaw.trim() ? etagRaw.trim() : null;
    const updateAvailable = Boolean(meta.latestVersion && compareSemver(meta.latestVersion, currentVersion) > 0);

    const nextState = {
      ...prevState,
      etag,
      lastCheckedAt: checkedAt,
      latestVersion: meta.latestVersion,
      releaseUrl: meta.releaseUrl,
      publishedAt: meta.publishedAt,
      releaseNotes: meta.releaseNotes,
      assetName: meta.assetName,
      assetUrl: meta.assetUrl,
      sha256Url: meta.sha256Url,
      lastError: null,
    };
    writeUpdaterStateAtomicSync(resolvedStatePath, nextState);

    return buildCheckResult({
      ok: true,
      currentVersion,
      latestVersion: meta.latestVersion,
      updateAvailable,
      releaseUrl: meta.releaseUrl,
      publishedAt: meta.publishedAt,
      releaseNotes: meta.releaseNotes,
      assetName: meta.assetName,
      assetUrl: meta.assetUrl,
      sha256Url: meta.sha256Url,
      checkedAt,
      error: null,
    });
  } catch (err) {
    const errMsg = err?.message ? String(err.message) : String(err || 'check_failed');
    try {
      writeUpdaterStateAtomicSync(resolvedStatePath, {
        ...prevState,
        lastCheckedAt: checkedAt,
        lastError: errMsg,
      });
    } catch {}
    return buildCheckResult({
      ok: false,
      currentVersion,
      latestVersion: prevState.latestVersion || null,
      updateAvailable: false,
      releaseUrl: prevState.releaseUrl,
      publishedAt: prevState.publishedAt,
      releaseNotes: prevState.releaseNotes,
      assetName: prevState.assetName,
      assetUrl: prevState.assetUrl,
      sha256Url: prevState.sha256Url,
      checkedAt,
      error: errMsg,
    });
  }
}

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

function crc32Buffer(buf) {
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(buf) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function findZipEocdOffset(buf) {
  if (buf.length < 22) {
    throw new Error('Invalid zip: archive too small');
  }
  const minPos = Math.max(0, buf.length - ZIP_EOCD_MAX_SCAN);
  for (let i = buf.length - 22; i >= minPos; i -= 1) {
    if (buf.readUInt32LE(i) !== ZIP_EOCD_SIG) continue;
    const commentLen = buf.readUInt16LE(i + 20);
    if (i + 22 + commentLen <= buf.length) {
      return i;
    }
  }
  throw new Error('Invalid zip: end of central directory not found');
}

function normalizeZipEntryName(rawName) {
  if (typeof rawName !== 'string' || rawName.length === 0) {
    throw new Error('Invalid zip entry: empty name');
  }
  if (rawName.includes('\0')) {
    throw new Error('Invalid zip entry: NUL byte in name');
  }
  if (rawName.includes(':')) {
    throw new Error(`Invalid zip entry: drive letter or stream in name: ${rawName}`);
  }
  if (rawName.startsWith('/') || rawName.startsWith('\\')) {
    throw new Error(`Invalid zip entry: absolute path: ${rawName}`);
  }
  const unified = rawName.replace(/\\/g, '/');
  const isDirectory = unified.endsWith('/');
  const rawSegments = unified.split('/');
  const segments = [];
  for (const seg of rawSegments) {
    if (seg === '..') {
      throw new Error(`Invalid zip entry: parent traversal: ${rawName}`);
    }
    if (seg === '' || seg === '.') continue;
    segments.push(seg);
  }
  return { segments, isDirectory, relPath: segments.join('/') };
}

function isPathStrictlyInside(baseDir, candidate) {
  const base = process.platform === 'win32' ? baseDir.toLowerCase() : baseDir;
  const cand = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  return cand.length > prefix.length && cand.startsWith(prefix);
}

function parseZipCentralDirectory(buf, extractRoot) {
  const eocd = findZipEocdOffset(buf);
  const diskNum = buf.readUInt16LE(eocd + 4);
  const cdDisk = buf.readUInt16LE(eocd + 6);
  const entriesOnDisk = buf.readUInt16LE(eocd + 8);
  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (diskNum !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new Error('Invalid zip: multi-disk archives are not supported');
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('Invalid zip: ZIP64 archives are not supported');
  }
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Zip has too many entries (${totalEntries} > ${MAX_ZIP_ENTRIES})`);
  }
  if (cdOffset + cdSize > eocd) {
    throw new Error('Invalid zip: central directory out of bounds');
  }

  const entries = [];
  const seen = new Set();
  let totalDeclared = 0;
  let pos = cdOffset;
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (pos + 46 > cdOffset + cdSize || buf.readUInt32LE(pos) !== ZIP_CDH_SIG) {
      throw new Error('Invalid zip: corrupt central directory header');
    }
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const externalAttr = buf.readUInt32LE(pos + 38);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd + extraLen + commentLen > cdOffset + cdSize) {
      throw new Error('Invalid zip: central directory entry out of bounds');
    }
    const rawName = buf.toString((flags & 0x800) ? 'utf8' : 'latin1', nameStart, nameEnd);
    pos = nameEnd + extraLen + commentLen;

    if (flags & 0x1) {
      throw new Error(`Encrypted zip entries are not supported: ${rawName}`);
    }
    if (method !== 0 && method !== 8) {
      throw new Error(`Unsupported zip compression method ${method}: ${rawName}`);
    }
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      throw new Error(`ZIP64 entries are not supported: ${rawName}`);
    }
    const unixType = (externalAttr >>> 16) & S_IFMT;
    if (unixType === S_IFLNK) {
      throw new Error(`Symbolic link forbidden in update archive: ${rawName}`);
    }
    if (unixType !== 0 && unixType !== S_IFREG && unixType !== S_IFDIR) {
      throw new Error(`Unsupported file type in update archive: ${rawName}`);
    }

    const { segments, isDirectory: nameIsDir, relPath } = normalizeZipEntryName(rawName);
    const isDirectory = nameIsDir || unixType === S_IFDIR;
    if (segments.length === 0) {
      if (isDirectory) continue;
      throw new Error(`Invalid zip entry: empty path: ${rawName}`);
    }
    const targetPath = path.resolve(extractRoot, ...segments);
    if (!isPathStrictlyInside(extractRoot, targetPath)) {
      throw new Error(`Zip entry escapes extraction root: ${rawName}`);
    }
    const dedupeKey = process.platform === 'win32' || process.platform === 'darwin' ? relPath.toLowerCase() : relPath;
    if (seen.has(dedupeKey)) {
      if (isDirectory) continue;
      throw new Error(`Duplicate zip entry: ${rawName}`);
    }
    seen.add(dedupeKey);

    if (!isDirectory) {
      totalDeclared += uncompSize;
      if (totalDeclared > MAX_EXTRACTED_BYTES) {
        throw new Error(`Zip exceeds extracted size limit (${totalDeclared} > ${MAX_EXTRACTED_BYTES})`);
      }
      if (method === 0 && compSize !== uncompSize) {
        throw new Error(`Invalid stored zip entry size: ${rawName}`);
      }
      if (localHeaderOffset + 30 > cdOffset) {
        throw new Error(`Invalid zip: local header out of bounds: ${rawName}`);
      }
    }

    entries.push({
      rawName,
      relPath,
      targetPath,
      isDirectory,
      method,
      crc,
      compSize,
      uncompSize,
      localHeaderOffset,
    });
  }
  return { entries, cdOffset };
}

function readZipEntryData(buf, entry, cdOffset) {
  const off = entry.localHeaderOffset;
  if (buf.readUInt32LE(off) !== ZIP_LFH_SIG) {
    throw new Error(`Invalid zip: bad local header signature: ${entry.rawName}`);
  }
  const nameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compSize;
  if (dataEnd > cdOffset) {
    throw new Error(`Invalid zip: entry data out of bounds: ${entry.rawName}`);
  }
  const raw = buf.subarray(dataStart, dataEnd);
  let data;
  if (entry.method === 0) {
    data = raw;
  } else {
    try {
      data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.uncompSize) });
    } catch (err) {
      throw new Error(`Failed to inflate zip entry ${entry.rawName}: ${err?.message || err}`);
    }
  }
  if (data.length !== entry.uncompSize) {
    throw new Error(`Zip entry size mismatch: ${entry.rawName}`);
  }
  if (crc32Buffer(data) !== entry.crc) {
    throw new Error(`Zip entry CRC-32 mismatch: ${entry.rawName}`);
  }
  return data;
}

function extractZipSafe(zipBuffer, extractDir) {
  if (!Buffer.isBuffer(zipBuffer)) {
    throw new Error('extractZipSafe requires a Buffer');
  }
  const dirStat = fs.lstatSync(extractDir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error('Extraction root must be a real directory');
  }
  const extractRoot = fs.realpathSync(path.resolve(extractDir));
  const { entries, cdOffset } = parseZipCentralDirectory(zipBuffer, extractRoot);
  const payloads = entries.map((entry) => (entry.isDirectory ? null : readZipEntryData(zipBuffer, entry, cdOffset)));

  let files = 0;
  let dirs = 0;
  let totalBytes = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.isDirectory) {
      fs.mkdirSync(entry.targetPath, { recursive: true });
      dirs += 1;
      continue;
    }
    fs.mkdirSync(path.dirname(entry.targetPath), { recursive: true });
    fs.writeFileSync(entry.targetPath, payloads[i], { flag: 'wx', mode: 0o644 });
    files += 1;
    totalBytes += payloads[i].length;
  }
  return { files, dirs, totalBytes };
}

function cleanupStaleUpdateTempDirsSync({ tmpDir = os.tmpdir(), maxAgeMs = STALE_STAGE_MAX_AGE_MS, now = Date.now() } = {}) {
  let removed = 0;
  let names = [];
  try {
    names = fs.readdirSync(tmpDir);
  } catch {
    return removed;
  }
  for (const name of names) {
    if (!name.startsWith(STAGE_DIR_PREFIX)) continue;
    const fullPath = path.join(tmpDir, name);
    try {
      const st = fs.lstatSync(fullPath);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      if (now - st.mtimeMs <= maxAgeMs) continue;
      fs.rmSync(fullPath, { recursive: true, force: true });
      removed += 1;
    } catch {}
  }
  return removed;
}

function validateExtractedTreeSync(extractDir, canonicalExtractDir) {
  const queue = [extractDir];
  while (queue.length > 0) {
    const dir = queue.pop();
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      const fullPath = path.join(dir, ent.name);
      const rel = path.relative(extractDir, fullPath);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Extracted path escapes staging root: ${fullPath}`);
      }
      const st = fs.lstatSync(fullPath);
      if (st.isSymbolicLink() || ent.isSymbolicLink()) {
        throw new Error(`Symbolic link forbidden in update archive: ${rel}`);
      }
      const realEntry = fs.realpathSync(fullPath);
      const cmpBase = process.platform === 'win32' ? canonicalExtractDir.toLowerCase() : canonicalExtractDir;
      const cmpEntry = process.platform === 'win32' ? realEntry.toLowerCase() : realEntry;
      const prefix = cmpBase.endsWith(path.sep) ? cmpBase : cmpBase + path.sep;
      if (!cmpEntry.startsWith(prefix)) {
        throw new Error(`Realpath escapes staging root: ${rel}`);
      }
      if (st.isDirectory()) {
        queue.push(fullPath);
      } else if (!st.isFile()) {
        throw new Error(`Unsupported file type in update archive: ${rel}`);
      }
    }
  }
}

function resolveAndVerifyStagedRootSync(extractDir, expectedVersion = null) {
  const canonicalExtract = fs.realpathSync(extractDir);
  validateExtractedTreeSync(extractDir, canonicalExtract);
  const topEntries = fs
    .readdirSync(extractDir, { withFileTypes: true })
    .filter((ent) => ent.name !== '__MACOSX');
  let stagedRoot = extractDir;
  if (topEntries.length === 1 && topEntries[0].isDirectory()) {
    stagedRoot = path.join(extractDir, topEntries[0].name);
  }
  const stagedStat = fs.lstatSync(stagedRoot);
  if (stagedStat.isSymbolicLink() || !stagedStat.isDirectory()) {
    throw new Error('Invalid staged update root directory');
  }
  for (const rel of REQUIRED_STAGE_FILES) {
    const filePath = path.join(stagedRoot, ...rel.split('/'));
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required file in update: ${rel}`);
    }
    const fileStat = fs.lstatSync(filePath);
    if (fileStat.isSymbolicLink() || !fileStat.isFile()) {
      throw new Error(`Invalid required file in update: ${rel}`);
    }
  }
  if (expectedVersion !== null && expectedVersion !== undefined) {
    const want = String(expectedVersion).trim().replace(/^v/i, '');
    const got = readPackageVersionSync(stagedRoot);
    if (!want || got !== want) {
      throw new Error(`Staged version mismatch: expected ${want || '(none)'}, got ${got}`);
    }
  }
  return stagedRoot;
}

function safeRmSync(dirPath) {
  if (!dirPath) return;
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
  } catch {}
}

async function applyUpdate(opts = {}) {
  if (applyMutexActive) {
    return { ok: false, error: 'apply_in_progress' };
  }
  applyMutexActive = true;
  const rootDir = path.resolve(opts.rootDir || process.cwd());
  const resolvedStatePath = resolveStatePath(rootDir, opts.statePath);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const allowLoopbackForTest = Boolean(opts.allowLoopbackForTest);
  const allowUnsignedForTest = opts.allowUnsignedForTest === true;
  const apiUrl = typeof opts.apiUrl === 'string' && opts.apiUrl.trim() ? opts.apiUrl.trim() : RELEASES_API_URL;
  const timeoutMs = normalizeTimeoutMs(opts.timeoutMs, DEFAULT_FETCH_TIMEOUT_MS);
  const assetTimeoutMs = normalizeTimeoutMs(opts.assetTimeoutMs, DEFAULT_ASSET_TIMEOUT_MS);
  let stageBase = null;
  let keepStageForDetached = false;
  let lastCheck = null;
  let appliedStateSnapshot = null;

  try {
    cleanupStaleUpdateTempDirsSync();
    lastCheck = await checkForUpdate({
      rootDir,
      statePath: resolvedStatePath,
      fetchImpl,
      force: true,
      allowLoopbackForTest,
      apiUrl,
      timeoutMs,
    });
    if (!lastCheck.ok) {
      return {
        ok: false,
        error: lastCheck.error || 'check_failed',
        currentVersion: lastCheck.currentVersion,
        latestVersion: lastCheck.latestVersion,
      };
    }
    if (!lastCheck.updateAvailable) {
      return {
        ok: true,
        alreadyLatest: true,
        currentVersion: lastCheck.currentVersion,
        latestVersion: lastCheck.latestVersion,
      };
    }
    if (!lastCheck.assetUrl || !lastCheck.assetName) {
      return {
        ok: false,
        error: 'missing_release_asset',
        currentVersion: lastCheck.currentVersion,
        latestVersion: lastCheck.latestVersion,
      };
    }
    if (!allowUnsignedForTest && !lastCheck.sha256Url) {
      return {
        ok: false,
        error: 'missing_checksum_asset',
        currentVersion: lastCheck.currentVersion,
        latestVersion: lastCheck.latestVersion,
      };
    }

    let expectedHex = null;
    if (lastCheck.sha256Url) {
      const shaRes = await fetchWithSafeRedirects(fetchImpl, lastCheck.sha256Url, {
        headers: { 'User-Agent': 'agy-slate-updater' },
        allowLoopbackForTest,
        timeoutMs,
      });
      if (!shaRes.ok) {
        throw new Error(`Checksum download failed: HTTP ${shaRes.status}`);
      }
      const shaBuf = await readResponseBufferBounded(shaRes, MAX_CHECKSUM_BYTES);
      expectedHex = parseSha256Sums(shaBuf.toString('utf8'), lastCheck.assetName);
      if (!allowUnsignedForTest && !expectedHex) {
        throw new Error(`Checksum missing entry for ${lastCheck.assetName}`);
      }
    } else if (!allowUnsignedForTest) {
      throw new Error('Checksum asset missing');
    }

    const zipRes = await fetchWithSafeRedirects(fetchImpl, lastCheck.assetUrl, {
      headers: { 'User-Agent': 'agy-slate-updater' },
      allowLoopbackForTest,
      timeoutMs: assetTimeoutMs,
    });
    if (!zipRes.ok) {
      throw new Error(`Asset download failed: HTTP ${zipRes.status}`);
    }
    const zipBuf = await readResponseBufferBounded(zipRes, MAX_ASSET_BYTES);

    if (!allowUnsignedForTest || expectedHex) {
      if (!expectedHex) {
        throw new Error('Missing expected SHA-256 digest');
      }
      const actualDigest = crypto.createHash('sha256').update(zipBuf).digest();
      const expectedDigest = Buffer.from(expectedHex, 'hex');
      if (
        actualDigest.length !== expectedDigest.length ||
        !crypto.timingSafeEqual(actualDigest, expectedDigest)
      ) {
        throw new Error('SHA-256 verification failed');
      }
    }

    stageBase = fs.mkdtempSync(path.join(os.tmpdir(), STAGE_DIR_PREFIX));
    const extractDir = path.join(stageBase, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });

    extractZipSafe(zipBuf, extractDir);
    const stagedRoot = resolveAndVerifyStagedRootSync(extractDir, lastCheck.latestVersion);

    const installInfo = {
      currentVersion: lastCheck.currentVersion,
      latestVersion: lastCheck.latestVersion,
      releaseUrl: lastCheck.releaseUrl,
      assetName: lastCheck.assetName,
      rootDir,
    };

    const prevState = readUpdaterStateSync(resolvedStatePath);
    appliedStateSnapshot = {
      lastAppliedVersion: prevState.lastAppliedVersion ?? null,
      lastAppliedAt: prevState.lastAppliedAt ?? null,
    };
    writeUpdaterStateAtomicSync(resolvedStatePath, {
      ...prevState,
      lastCheckedAt: lastCheck.checkedAt || new Date().toISOString(),
      lastAppliedVersion: lastCheck.latestVersion,
      lastAppliedAt: new Date().toISOString(),
      lastError: null,
    });

    if (typeof opts.installRunner === 'function') {
      await opts.installRunner(stagedRoot, installInfo);
    } else {
      const installerPath = path.join(stagedRoot, 'tools', 'install-plugin.cjs');
      const child = spawn(
        process.execPath,
        [installerPath, '--install', '--preserve-repo-meta', '--target', rootDir],
        {
          cwd: stagedRoot,
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
          shell: false,
        }
      );
      child.unref();
      keepStageForDetached = true;
    }

    return {
      ok: true,
      applying: true,
      currentVersion: lastCheck.currentVersion,
      latestVersion: lastCheck.latestVersion,
      releaseUrl: lastCheck.releaseUrl,
    };
  } catch (err) {
    const errMsg = err?.message ? String(err.message) : String(err || 'apply_failed');
    try {
      const prevState = readUpdaterStateSync(resolvedStatePath);
      const revert = appliedStateSnapshot && !keepStageForDetached ? appliedStateSnapshot : {};
      writeUpdaterStateAtomicSync(resolvedStatePath, {
        ...prevState,
        ...revert,
        lastError: errMsg,
      });
    } catch {}
    return {
      ok: false,
      error: errMsg,
      currentVersion: lastCheck?.currentVersion || readPackageVersionSync(rootDir),
      latestVersion: lastCheck?.latestVersion || null,
    };
  } finally {
    if (stageBase && !keepStageForDetached) {
      safeRmSync(stageBase);
    }
    applyMutexActive = false;
  }
}

function createAutoUpdater({
  rootDir,
  statePath,
  getAutoUpdateEnabled,
  log,
  apiUrl = RELEASES_API_URL,
  fetchImpl = globalThis.fetch,
  installRunner,
  allowLoopbackForTest = false,
  allowUnsignedForTest = false,
  startupDelayMs = 45000,
  intervalMs = DEFAULT_CHECK_INTERVAL_MS,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  assetTimeoutMs = DEFAULT_ASSET_TIMEOUT_MS,
} = {}) {
  const resolvedRootDir = path.resolve(rootDir || process.cwd());
  const resolvedStatePath = resolveStatePath(resolvedRootDir, statePath);
  let startupTimer = null;
  let intervalTimer = null;
  let started = false;
  let checking = false;
  let applying = false;
  let lastFailedVersion = null;

  function emitLog(msg) {
    if (typeof log === 'function') {
      try {
        log(msg);
      } catch {}
    }
  }

  function isAutoEnabled() {
    if (typeof getAutoUpdateEnabled === 'function') {
      try {
        return Boolean(getAutoUpdateEnabled());
      } catch {
        return true;
      }
    }
    return true;
  }

  async function checkNow(callOpts = {}) {
    checking = true;
    try {
      const res = await checkForUpdate({
        rootDir: resolvedRootDir,
        statePath: resolvedStatePath,
        fetchImpl,
        force: Boolean(callOpts?.force),
        allowLoopbackForTest,
        apiUrl,
        timeoutMs,
      });
      if (res.ok && res.updateAvailable) {
        emitLog(`[updater] Update available: v${res.latestVersion} (current v${res.currentVersion})`);
      }
      return res;
    } finally {
      checking = false;
    }
  }

  async function applyNow() {
    if (applying) {
      return { ok: false, error: 'apply_in_progress' };
    }
    applying = true;
    try {
      const res = await applyUpdate({
        rootDir: resolvedRootDir,
        statePath: resolvedStatePath,
        fetchImpl,
        installRunner,
        allowLoopbackForTest,
        allowUnsignedForTest,
        apiUrl,
        timeoutMs,
        assetTimeoutMs,
      });
      if (res.ok) {
        lastFailedVersion = null;
        if (res.applying) {
          emitLog(`[updater] Applying update v${res.latestVersion}`);
        }
      } else if (res.error !== 'apply_in_progress' && res.latestVersion) {
        lastFailedVersion = res.latestVersion;
        emitLog(`[updater] Update apply failed for v${res.latestVersion}: ${res.error}`);
      }
      return res;
    } finally {
      applying = false;
    }
  }

  async function runAutoCycle() {
    if (!started) return;
    const res = await checkNow();
    if (!started) return;
    if (
      res &&
      res.ok &&
      res.updateAvailable &&
      isAutoEnabled() &&
      res.latestVersion &&
      res.latestVersion !== lastFailedVersion
    ) {
      await applyNow();
    }
  }

  function start() {
    if (started) return;
    started = true;
    try {
      cleanupStaleUpdateTempDirsSync();
    } catch {}
    const delay = Math.max(0, Number(startupDelayMs) || 0);
    const interval = Math.max(1000, Number(intervalMs) || DEFAULT_CHECK_INTERVAL_MS);
    startupTimer = setTimeout(() => {
      startupTimer = null;
      void runAutoCycle();
    }, delay);
    if (typeof startupTimer.unref === 'function') {
      startupTimer.unref();
    }
    intervalTimer = setInterval(() => {
      void runAutoCycle();
    }, interval);
    if (typeof intervalTimer.unref === 'function') {
      intervalTimer.unref();
    }
  }

  function stop() {
    started = false;
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    if (intervalTimer) {
      clearInterval(intervalTimer);
      intervalTimer = null;
    }
  }

  function getStatus() {
    const currentVersion = readPackageVersionSync(resolvedRootDir);
    const state = readUpdaterStateSync(resolvedStatePath);
    const latestVersion = typeof state.latestVersion === 'string' && state.latestVersion.trim()
      ? state.latestVersion.trim()
      : null;
    const updateAvailable = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0);
    return {
      ok: true,
      repo: UPDATE_REPO,
      currentVersion,
      latestVersion,
      updateAvailable,
      autoUpdate: isAutoEnabled(),
      checking,
      applying,
      releaseUrl: state.releaseUrl || null,
      publishedAt: state.publishedAt || null,
      releaseNotes: state.releaseNotes || null,
      assetName: state.assetName || null,
      assetUrl: state.assetUrl || null,
      sha256Url: state.sha256Url || null,
      lastCheckedAt: state.lastCheckedAt || null,
      lastAppliedVersion: state.lastAppliedVersion || null,
      lastAppliedAt: state.lastAppliedAt || null,
      error: state.lastError || null,
    };
  }

  return {
    start,
    stop,
    getStatus,
    checkNow,
    applyNow,
  };
}

module.exports = Object.freeze({
  UPDATE_REPO,
  RELEASES_API_URL,
  ALLOWED_UPDATE_HOSTS,
  DEFAULT_CHECK_INTERVAL_MS,
  MAX_ASSET_BYTES,
  MAX_EXTRACTED_BYTES,
  MAX_ZIP_ENTRIES,
  DEFAULT_FETCH_TIMEOUT_MS,
  DEFAULT_ASSET_TIMEOUT_MS,
  compareSemver,
  parseSha256Sums,
  isAllowedUpdateUrl,
  extractZipSafe,
  cleanupStaleUpdateTempDirsSync,
  resolveAndVerifyStagedRootSync,
  checkForUpdate,
  applyUpdate,
  createAutoUpdater,
});
